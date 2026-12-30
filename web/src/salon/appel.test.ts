// Appels du salon : logique sans navigateur (faux RTCPeerConnection, faux flux, horloge à la main).
import { describe, it, expect } from "vitest";
import { Appel, AttenteAppel, TropDAppels, APPEL_MAX, SEUL_MS, avecRedondance, debitVideo, SONNERIE_MS, PRESENCE_PERDUE_MS, candidatRelais, filtrerSdp, sansAdresseLiee, type DepsAppel, type MessageAppel } from "./appel";
import { FauxFlux, FauxPC, HOTE, piste, RELAIS, RELAIS_BRUT, type Piste } from "../appel/faux-pair.test-helper";

/** Salon de test : chaque message envoyé arrive chez tous les autres, comme par le serveur. */
class Monde {
  t = 1_000_000;
  minuteries: { a: number; f: () => void; morte: boolean }[] = [];
  appels = new Map<number, Appel>();
  envoyes: { de: number; m: MessageAppel }[] = [];
  pcs = new Map<number, FauxPC[]>();
  /** Durée de vie des identifiants du relais rendus par le faux serveur. */
  ttlS = 60;
  refuseMedia = new Set<number>();
  refuseRelais = new Set<number>();
  /** Sièges en appel gratuit (identifiants de ttlS, attente de attenteS) ; sièges refusés pendant l'attente. */
  gratuits = new Set<number>();
  attenteS = 32 * 60;
  enAttente = new Set<number>();
  annonces: { de: number; a: string }[] = [];
  sons: { de: number; mode: string | null }[] = [];
  refuseFace = new Set<string>();
  moteurOccupe = false;
  /** Sièges dont plus rien ne sort (onglet fermé sans prévenir). */
  muets = new Set<number>();
  locaux = new Map<number, FauxFlux[]>();
  ids = new Map<number, number>();
  /** Sièges qui ont demandé des identifiants gratuits, dans l'ordre (la fenêtre part au premier décroché, n° 8). */
  demandesGratuites: number[] = [];
  /** Avant la réponse d'une demande d'identifiants gratuits (échec, départ pendant l'attente). */
  avantGratuit: () => void = () => {};
  refusDroit: Error | null = null;
  /** Plafond du jour atteint (n° 30) : secondes jusqu'à minuit rendues par droit(). */
  limiteJour = new Map<number, number>();
  /** « Masquer mon adresse IP » de chaque siège ; absent : salon (relais seulement). */
  masques = new Map<number, boolean>();
  /** Codecs audio de l'appareil (RTCRtpReceiver.getCapabilities) ; null : inconnus. */
  codecs: RTCRtpCodec[] | null = null;
  /** Pistes lâchées par les éléments (liberer) ; `trop tard` : déjà arrêtée, ou sa connexion déjà fermée. */
  liberees: { siege: number; piste: unknown; tropTard: boolean }[] = [];

  identifiants(gratuit: boolean) {
    return { urls: ["turn:turn.example:3478?transport=udp"], username: "1:00", credential: "x", ttlS: this.ttlS, gratuit, attenteS: gratuit ? this.attenteS : 0 };
  }

  membre(siege: number): Appel {
    const d: DepsAppel = {
      moi: siege,
      envoyer: (m) => {
        if (this.moteurOccupe) return false;
        if (this.muets.has(siege)) return true;
        this.envoyes.push({ de: siege, m });
        for (const [s, a] of this.appels) if (s !== siege) a.recu(siege, m);
        return true;
      },
      // Droit : payant (identifiants tout de suite) ou gratuit (sonde : rien d'ouvert).
      droit: async () => {
        if (this.refusDroit) throw this.refusDroit;
        if (this.enAttente.has(siege)) throw new AttenteAppel(this.attenteS);
        if (this.refuseRelais.has(siege)) throw new Error("reseau");
        if (this.gratuits.has(siege)) return { relais: null, ttlS: this.ttlS, limiteJour: this.limiteJour.get(siege) ?? null };
        return { relais: this.identifiants(false), ttlS: 0, limiteJour: null };
      },
      relaisGratuit: async () => {
        this.demandesGratuites.push(siege);
        this.avantGratuit();
        if (this.enAttente.has(siege)) throw new AttenteAppel(this.attenteS);
        return this.identifiants(true);
      },
      media: async (o) => {
        if (this.refuseMedia.has(siege)) throw new Error("NotAllowedError");
        if (o.video && this.refuseFace.has(o.face)) throw new Error("OverconstrainedError");
        const f = new FauxFlux([...(o.audio ? [piste("audio")] : []), ...(o.video ? [piste("video", o.face)] : [])]);
        this.locaux.set(siege, [...(this.locaux.get(siege) ?? []), f]);
        return f as unknown as MediaStream;
      },
      pair: (c) => {
        const pc = new FauxPC(c);
        this.pcs.set(siege, [...(this.pcs.get(siege) ?? []), pc]);
        return pc as unknown as RTCPeerConnection;
      },
      codecsAudio: () => this.codecs,
      ...(this.masques.has(siege) ? { masquerIp: () => this.masques.get(siege)! } : {}),
      flux: () => new FauxFlux() as unknown as MediaStream,
      alea: () => new Uint8Array(16).fill(this.ids.get(siege) ?? siege + 1),
      maintenant: () => this.t,
      plusTard: (ms, f) => {
        const m = { a: this.t + ms, f, morte: false };
        this.minuteries.push(m);
        return () => void (m.morte = true);
      },
      change: () => {},
      liberer: (l) => {
        for (const p of l) {
          const pc = [...this.pcs.values()].flat().find((x) => x.transceivers.some((t) => t.receiver.track === p));
          this.liberees.push({ siege, piste: p, tropTard: (p as unknown as Piste).arretee === true || pc?.fermee === true });
        }
      },
      annonce: (a) => void this.annonces.push({ de: siege, a }),
      sonnerie: (mode) => void this.sons.push({ de: siege, mode }),
    };
    const a = new Appel(d);
    this.appels.set(siege, a);
    return a;
  }
  /** Avance l'horloge en déclenchant les minuteries échues, dans l'ordre. */
  async avancer(ms: number) {
    const fin = this.t + ms;
    for (;;) {
      // Minuteries échues ou annulées retirées : quatre heures de minuteries régulières restent rapides.
      this.minuteries = this.minuteries.filter((x) => !x.morte);
      const m = this.minuteries.filter((x) => x.a <= fin).sort((x, y) => x.a - y.a)[0];
      if (!m) break;
      m.morte = true;
      this.t = Math.max(this.t, m.a);
      m.f();
      await pause();
    }
    this.t = fin;
    await pause();
  }
  pc(siege: number): FauxPC {
    const l = this.pcs.get(siege) ?? [];
    return l[l.length - 1]!;
  }
}
// setImmediate plutôt que setTimeout(0) (au moins 1 ms dans Node) : quatre heures d'appel simulées restent rapides.
const pause = () => new Promise<void>((r) => setImmediate(r));

describe("filtre des candidats", () => {
  it("ne garde que le relais, dans un SDP comme pour un candidat seul", () => {
    const sdp = filtrerSdp(`v=0\na=${HOTE}\r\na=candidate:3 1 udp 1 198.51.100.4 1 typ srflx raddr 10.0.0.1 rport 1\r\na=${RELAIS}\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n`);
    expect(sdp).toBe(`v=0\r\na=${RELAIS}\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n`);
    expect(candidatRelais(RELAIS)).toBe(true);
    expect(candidatRelais(HOTE)).toBe(false);
    expect(candidatRelais("candidate:1 1 udp 1 10.0.0.1 1 typ relayed")).toBe(false);
    // « typ relay » glissé ailleurs dans la ligne : refusé.
    expect(candidatRelais("candidate:1 1 udp 1 10.0.0.5 9 typ host x typ relay")).toBe(false);
    expect(filtrerSdp("v=0\r\na=candidate:1 1 udp 1 10.0.0.5 9 typ host x typ relay\r\n")).toBe("v=0\r\n");
  });

  // Le volume de la voix voyage hors du chiffrement SRTP (RFC 6464 §4) : le relais le lirait.
  it("volume de la voix jamais négocié, tri des pistes gardé", () => {
    const mid = "a=extmap:4 urn:ietf:params:rtp-hdrext:sdes:mid\r\n";
    expect(filtrerSdp(`${mid}a=extmap:1 urn:ietf:params:rtp-hdrext:ssrc-audio-level\r\na=extmap:2/recvonly urn:ietf:params:rtp-hdrext:ssrc-audio-level\r\na=extmap:9\r\n`)).toBe(mid);
  });
  it("adresse liée d'un candidat relais (IP publique vue par le relais) remise à 0.0.0.0 (audit du 5 décembre)", () => {
    const fuite = "candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 198.51.100.77 rport 61234 generation 0";
    expect(sansAdresseLiee(fuite)).toBe("candidate:2 1 udp 41885439 203.0.113.9 49152 typ relay raddr 0.0.0.0 rport 0 generation 0");
    expect(filtrerSdp(`v=0\r\na=${fuite}\r\n`)).not.toContain("198.51.100.77");
    expect(sansAdresseLiee(RELAIS)).toBe(RELAIS);
  });
});

describe("connexion directe (conversations)", () => {
  it("adresses échangées dans les deux sens, relais gardé en secours ; adresse liée toujours retirée", async () => {
    const w = new Monde();
    w.masques = new Map([[0, false], [1, false]]);
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(10_000);
    for (const s of [0, 1]) {
      expect(w.pc(s).config.iceTransportPolicy).toBe("all");
      expect(w.pc(s).config.iceServers).toHaveLength(1);
      expect(w.pc(s).candidats.map((c) => c.candidate)).toEqual([HOTE, RELAIS]);
      expect(w.pc(s).remoteDescription?.sdp).toContain(HOTE);
      expect(w.pc(s).remoteDescription?.sdp).not.toContain("198.51.100.77");
    }
    expect(JSON.stringify(w.envoyes)).not.toContain("198.51.100.77");
  });

  it("un seul des deux masque son adresse : l'autre le voit, et les deux passent par le relais sans envoyer d'adresse directe", async () => {
    for (const masque of [0, 1]) {
      const w = new Monde();
      w.masques = new Map([[0, masque === 0], [1, masque === 1]]);
      const a = w.membre(0);
      const b = w.membre(1);
      await a.rejoindre(false);
      await b.rejoindre(false);
      await w.avancer(10_000);
      expect([a.participants[0]!.masque, b.participants[0]!.masque]).toEqual([masque === 1, masque === 0]);
      for (const s of [0, 1]) {
        expect(w.pc(s).config.iceTransportPolicy).toBe("relay");
        expect(w.pc(s).candidats.map((c) => c.candidate)).toEqual([RELAIS]);
      }
      expect(JSON.stringify(w.envoyes)).not.toContain("typ host");
    }
  });
});

describe("appel à deux", () => {
  it("le premier lance, le second voit l'appel et le rejoint ; le plus petit siège propose, tout passe par le relais", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    expect(a.etat).toBe("aucun");
    await a.rejoindre(false);
    expect(a.etat).toBe("dans");
    expect(b.etat).toBe("sonne");
    expect(b.participants.map((p) => p.siege)).toEqual([0]);
    expect(w.pcs.size).toBe(0); // personne à joindre : aucune connexion ouverte

    await b.rejoindre(true);
    await w.avancer(10_000);
    expect(b.etat).toBe("dans");
    expect(a.participants.map((p) => [p.siege, p.video])).toEqual([[1, true]]);
    expect(b.participants.map((p) => [p.siege, p.video])).toEqual([[0, false]]);

    // Une connexion de chaque côté, en mode relais seulement.
    expect(w.pcs.get(0)?.length).toBe(1);
    expect(w.pcs.get(1)?.length).toBe(1);
    for (const s of [0, 1]) {
      expect(w.pc(s).config.iceTransportPolicy).toBe("relay");
      expect(w.pc(s).config.iceServers?.[0]?.urls).toEqual(["turn:turn.example:3478?transport=udp"]);
    }
    // Le siège 0 a proposé, le siège 1 a répondu.
    expect(w.pc(0).localDescription?.type).toBe("offer");
    expect(w.pc(1).localDescription?.type).toBe("answer");
    expect(w.pc(1).remoteDescription?.type).toBe("offer");
    expect(w.pc(0).remoteDescription?.type).toBe("answer");
    // Offre et réponse en plusieurs morceaux, recollées à l'identique moins les candidats d'hôte.
    const offre = w.envoyes.filter((e) => e.de === 0 && e.m.k === "appel_signal" && e.m.sorte === "offre");
    expect(offre.length).toBeGreaterThan(1);
    expect(w.pc(1).remoteDescription?.sdp).toBe(filtrerSdp(w.pc(0).localDescription!.sdp));
    // Aucune adresse d'hôte n'a quitté un appareil, ni n'a été donnée à une connexion.
    for (const e of w.envoyes) if (e.m.k === "appel_signal") expect(e.m.x).not.toContain("192.168.1.20");
    for (const s of [0, 1]) {
      expect(w.pc(s).remoteDescription?.sdp).not.toContain("typ host");
      expect(w.pc(s).candidats.map((c) => c.candidate)).toEqual([RELAIS]);
    }
    // Les pistes locales sont envoyées : micro des deux côtés, caméra du siège 1 seulement.
    expect(w.pc(0).transceivers.map((t) => (t.sender.track as Piste | null)?.kind ?? null)).toEqual(["audio", null]);
    expect(w.pc(1).transceivers.map((t) => (t.sender.track as Piste | null)?.kind ?? null)).toEqual(["audio", "video"]);
    expect(w.pc(1).transceivers.every((t) => t.direction === "sendrecv")).toBe(true);

    // Connexion établie : débit vidéo borné.
    w.pc(0).etat("connected");
    await pause();
    expect(a.participants[0]?.lien).toBe("lie");
    expect(w.pc(0).transceivers[1]?.sender.debit).toBe(800_000);
  });

  // Bogue du 9 décembre (deux iPhone, aucun son) : WebKit ne joue pas le son d'un flux qui porte
  // aussi une piste vidéo sans image. Son et image reçus : chacun dans son flux neuf, rempli avant
  // d'être donné à l'écran.
  it("pistes reçues : le son dans un flux neuf à lui seul, l'image dans un autre ; une seule de chaque ; arrêtées à la fermeture", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(10_000);
    expect(a.participants.map((p) => [p.son, p.image])).toEqual([[null, null]]);
    const son = piste("audio");
    const image = piste("video");
    w.pc(0).ontrack?.({ track: son });
    const s1 = a.participants[0]!.son as unknown as FauxFlux;
    expect(s1.getTracks()).toEqual([son]);
    expect(a.participants[0]!.image).toBeNull();
    w.pc(0).ontrack?.({ track: image });
    const p = a.participants[0]!;
    // Le flux du son n'a pas bougé (déjà posé sur son élément) et ne porte toujours que le son.
    expect(p.son).toBe(s1 as unknown as MediaStream);
    expect((p.son as unknown as FauxFlux).getTracks()).toEqual([son]);
    expect((p.image as unknown as FauxFlux).getTracks()).toEqual([image]);
    // Une seconde piste du même genre (offre piégée) est ignorée ; une sorte inconnue aussi.
    w.pc(0).ontrack?.({ track: piste("audio") });
    w.pc(0).ontrack?.({ track: { kind: "data" } });
    expect((a.participants[0]!.son as unknown as FauxFlux).getTracks()).toEqual([son]);
    expect(a.participants[0]!.son).toBe(s1 as unknown as MediaStream);
    // Fermeture de la connexion : les pistes reçues sont arrêtées.
    w.pc(0).etat("failed");
    expect([son.arretee, image.arretee]).toEqual([true, true]);
    expect(a.participants[0]?.son ?? null).toBeNull();
  });

  it("qui parle : énergie lue dans les statistiques de la connexion (reçue : inbound-rtp ; notre micro : media-source)", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    // Aucune connexion encore : rien à lire.
    expect(await a.energie(null)).toBeNull();
    expect(await a.energie(1)).toBeNull();
    await b.rejoindre(false);
    await w.avancer(10_000);
    w.pc(0).stats = [
      { type: "inbound-rtp", kind: "video", totalAudioEnergy: 9, totalSamplesDuration: 9 },
      { type: "inbound-rtp", kind: "audio", totalAudioEnergy: 0.5, totalSamplesDuration: 12 },
      { type: "media-source", kind: "audio", totalAudioEnergy: 0.25, totalSamplesDuration: 11 },
    ];
    expect(await a.energie(1)).toEqual({ e: 0.5, d: 12 });
    expect(await a.energie(7)).toBeNull();
    // Notre micro : seulement sur une connexion établie.
    expect(await a.energie(null)).toBeNull();
    w.pc(0).etat("connected");
    expect(await a.energie(null)).toEqual({ e: 0.25, d: 11 });
    // Statistiques sans énergie (navigateur qui ne la donne pas) ou en erreur : null.
    w.pc(0).stats = [{ type: "inbound-rtp", kind: "audio" }];
    expect(await a.energie(1)).toBeNull();
    w.pc(0).statsKo = true;
    expect(await a.energie(1)).toBeNull();
  });

  // Son : Opus avec redondance (mesures du 6 décembre, campagne d'essais).
  it("RED préféré pour le son quand l'appareil le connaît, des deux côtés ; sinon rien ne change", async () => {
    const opus = { mimeType: "audio/opus", clockRate: 48000, channels: 2, sdpFmtpLine: "minptime=10;useinbandfec=1" };
    const red = { mimeType: "audio/red", clockRate: 48000, channels: 2 };
    const pcmu = { mimeType: "audio/PCMU", clockRate: 8000 };
    expect(avecRedondance([opus, red, pcmu])).toEqual([red, opus, pcmu]);
    expect(avecRedondance([opus, pcmu])).toBeNull();
    expect(avecRedondance([red, pcmu])).toBeNull();

    const w = new Monde();
    w.codecs = [opus, red, pcmu];
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(true);
    await b.rejoindre(true);
    await w.avancer(10_000);
    // Offre (siège 0) et réponse (siège 1) : le transceiver audio préfère RED, la vidéo n'est pas touchée.
    for (const s of [0, 1]) {
      const [ta, tv] = w.pc(s).transceivers;
      expect(ta?.receiver.track.kind).toBe("audio");
      expect(ta?.codecs?.map((c) => c.mimeType)).toEqual(["audio/red", "audio/opus", "audio/PCMU"]);
      expect(tv?.codecs).toBeUndefined();
    }
    // Appareil sans RED : aucune préférence posée.
    const w2 = new Monde();
    w2.codecs = [opus, pcmu];
    const c = w2.membre(0);
    const d = w2.membre(1);
    await c.rejoindre(false);
    await d.rejoindre(false);
    await w2.avancer(10_000);
    for (const s of [0, 1]) expect(w2.pc(s).transceivers.every((t) => t.codecs === undefined)).toBe(true);
  });

  // Débit vidéo (mesures du 6 décembre, campagne d'essais).
  it("800 kbit/s par flux jusqu'à 3 autres participants, puis 2,4 Mbit/s partagés", () => {
    expect([0, 1, 2, 3, 4, 5].map(debitVideo)).toEqual([800_000, 800_000, 800_000, 800_000, 600_000, 480_000]);
    // Toujours sous le plafond du relais par allocation (SHH_TURN_KBPS, 2 500 kbit/s).
    for (let n = 1; n < APPEL_MAX; n++) expect(debitVideo(n)).toBeLessThan(2_500_000);
  });

  it("à six, chaque flux est ramené à 480 kbit/s ; un départ rend du débit aux autres", async () => {
    const w = new Monde();
    const l = [0, 1, 2, 3, 4, 5].map((s) => w.membre(s));
    for (const a of l) await a.rejoindre(true);
    await w.avancer(30_000);
    const ouvertes = (s: number) => (w.pcs.get(s) ?? []).filter((p) => !p.fermee);
    for (const pc of [...w.pcs.values()].flat()) if (!pc.fermee) pc.etat("connected");
    await pause();
    expect(ouvertes(0)).toHaveLength(5);
    // Le siège 0 propose à tous : 2e émetteur = vidéo.
    for (const pc of ouvertes(0)) expect(pc.transceivers[1]?.sender.debit).toBe(480_000);
    // Deux partent : trois autres restent pour le siège 0, 800 kbit/s chacun.
    l[5]!.quitter();
    l[4]!.quitter();
    await pause();
    expect(ouvertes(0)).toHaveLength(3);
    for (const pc of ouvertes(0)) expect(pc.transceivers[1]?.sender.debit).toBe(800_000);
  }, 20_000);

  // D42-43 : identifiants du relais de 4 h. Dix minutes avant, l'écran le dit ; à l'échéance on
  // raccroche proprement (« rappelez »). Identifiants plus courts : ni message ni raccroché.
  it("appel de 4 heures : message dix minutes avant, puis raccroché avec « duree » ; rappeler marche", async () => {
    const w = new Monde();
    w.ttlS = 4 * 3600;
    const a = w.membre(0);
    // Un deuxième membre dans l'appel : seul, on raccroche après une minute (décision n° 29).
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer((4 * 3600 - 601) * 1000);
    expect([a.etat, a.finProche, a.erreur]).toEqual(["dans", false, null]);
    await w.avancer(2000);
    expect([a.etat, a.finProche]).toEqual(["dans", true]);
    await w.avancer(600_000);
    expect([a.etat, a.finProche, a.erreur]).toEqual(["aucun", false, "duree"]);
    await a.rejoindre(false);
    expect([a.etat, a.finProche, a.erreur]).toEqual(["dans", false, null]);
    // Raccroché avant : les minuteurs sont annulés.
    a.quitter();
    await w.avancer(5 * 3600 * 1000);
    expect(a.erreur).toBeNull();
    // Identifiants plus courts (appels du salon qui ferment avant) : rien ici.
    const c = new Monde();
    c.ttlS = 3600;
    const m = c.membre(0);
    const n = c.membre(1);
    await m.rejoindre(false);
    await n.rejoindre(false);
    await c.avancer(3600 * 1000);
    expect([m.finProche, m.erreur]).toEqual([false, null]);
  });

  it("raccrocher prévient l'autre, ferme la connexion et éteint micro et caméra", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(true);
    await b.rejoindre(false);
    await w.avancer(5_000);
    const pistes = w.locaux.get(0)![0]!.getTracks();
    a.quitter();
    expect(pistes.every((p) => p.arretee)).toBe(true);
    expect(w.pc(0).fermee).toBe(true);
    expect(w.pc(1).fermee).toBe(true);
    expect([a.etat, b.etat]).toEqual(["aucun", "aucun"]);
  });

  it("micro coupé : la piste reste mais n'envoie rien ; caméra : piste arrêtée puis redemandée", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(true);
    await b.rejoindre(false);
    await w.avancer(5_000);
    a.basculerMicro();
    expect(a.micro).toBe(false);
    expect(w.locaux.get(0)![0]!.getAudioTracks()[0]!.enabled).toBe(false);
    const cam = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    await a.basculerCamera();
    expect(a.camera).toBe(false);
    expect(cam.arretee).toBe(true);
    expect(w.pc(0).transceivers[1]?.sender.track).toBe(null);
    await w.avancer(2_000);
    expect(b.participants[0]?.video).toBe(false);
    await a.basculerCamera();
    await w.avancer(2_000);
    expect(a.camera).toBe(true);
    expect((w.pc(0).transceivers[1]?.sender.track as Piste).kind).toBe("video");
    expect(b.participants[0]?.video).toBe(true);
  });
});

describe("toujours par le relais, pour tout le monde (décision du propriétaire du 6 décembre)", () => {
  it("appel payant comme gratuit : politique « relay », aucune option pour l'éviter", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    w.gratuits.add(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(10_000);
    expect(w.pc(0).config.iceTransportPolicy).toBe("relay");
    expect(w.pc(1).config.iceTransportPolicy).toBe("relay");
    // Plus d'« appels directs » : ni réglage, ni état exposé.
    expect("direct" in a).toBe(false);
    expect("enDirect" in a).toBe(false);
  });

  it("un candidat direct envoyé par un participant payant est jeté à la réception", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(10_000);
    // Rien d'autre que le relais ne part, même pour un participant payant.
    for (const e of w.envoyes) if (e.m.k === "appel_signal") expect(e.m.x).not.toContain("typ host");
    for (const s of [0, 1]) expect(w.pc(s).remoteDescription?.sdp).not.toContain("typ host");
    // Un candidat d'hôte reçu (appareil modifié, ancienne version) n'est jamais donné à la connexion.
    const id = w.envoyes.find((e) => e.m.k === "appel_present")!.m.appel;
    a.recu(1, { k: "appel_signal", appel: id, pour: 0, sorte: "glace", i: 0, n: 1, x: JSON.stringify({ c: HOTE, m: "0", l: 0 }) } as MessageAppel);
    expect(w.pc(0).candidats.some((c) => c.candidate?.includes("typ host"))).toBe(false);
    expect(w.pc(0).candidats.some((c) => c.candidate?.includes("typ relay"))).toBe(true);
  });
});

describe("appareils", () => {
  async function deux() {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(true);
    await b.rejoindre(false);
    await w.avancer(5_000);
    return { w, a, b };
  }

  it("retourner la caméra : de face puis de dos, l'ancienne image arrêtée, la nouvelle envoyée", async () => {
    const { w, a } = await deux();
    const avant = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    expect([a.face, avant.face]).toEqual(["user", "user"]);
    await a.retournerCamera();
    const apres = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    expect(a.face).toBe("environment");
    expect(apres.face).toBe("environment");
    expect(avant.arretee).toBe(true);
    expect(w.locaux.get(0)![0]!.getVideoTracks()).toHaveLength(1);
    expect(w.pc(0).transceivers[1]?.sender.track).toBe(apres);
    // La caméra rallumée plus tard reprend le même côté.
    await a.basculerCamera();
    await a.basculerCamera();
    expect(w.locaux.get(0)![0]!.getVideoTracks()[0]!.face).toBe("environment");
  });

  it("autre caméra absente ou refusée, ou caméra éteinte : rien ne change", async () => {
    const { w, a } = await deux();
    const cam = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    w.refuseFace.add("environment");
    await a.retournerCamera();
    expect(a.face).toBe("user");
    expect(cam.arretee).toBe(false);
    expect(w.pc(0).transceivers[1]?.sender.track).toBe(cam);
    w.refuseFace.clear();
    await a.basculerCamera();
    const demandes = w.locaux.get(0)!.length;
    await a.retournerCamera();
    expect(w.locaux.get(0)!.length).toBe(demandes);
    expect(a.face).toBe("user");
  });

  it("caméra arrêtée d'elle-même : l'appel continue en audio et l'autre le sait", async () => {
    const { w, a, b } = await deux();
    const cam = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    cam.onended?.();
    await w.avancer(2_000);
    expect(a.etat).toBe("dans");
    expect(a.camera).toBe(false);
    expect(w.pc(0).transceivers[1]?.sender.track).toBe(null);
    expect(b.participants[0]?.video).toBe(false);
  });

  it("micro arrêté de lui-même : on quitte l'appel en le disant, tout est éteint", async () => {
    const { w, a, b } = await deux();
    const pistes = w.locaux.get(0)![0]!.getTracks();
    pistes.find((p) => p.kind === "audio")!.onended?.();
    expect([a.etat, a.erreur]).toEqual(["aucun", "perdu"]);
    expect(pistes.every((p) => p.arretee)).toBe(true);
    expect(w.envoyes.some((e) => e.de === 0 && e.m.k === "appel_fin")).toBe(true);
    expect(b.participants).toEqual([]);
  });

  it("chaque piste est retirée des éléments qui la jouent avant de s'arrêter ou que sa connexion se ferme (WebKit sous Linux)", async () => {
    const { w, a, b } = await deux();
    const lachees = (siege: number) => w.liberees.filter((x) => x.siege === siege).map((x) => x.piste);
    const cam = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    const apercu = a.apercu!;
    expect(apercu.getTracks()).toEqual([cam]);
    await a.retournerCamera();
    expect(lachees(0)).toEqual([cam]);
    const dos = w.locaux.get(0)![0]!.getVideoTracks()[0]!;
    // Flux neuf : l'élément reçoit la nouvelle image.
    expect(a.apercu).not.toBe(apercu);
    expect(a.apercu!.getTracks()).toEqual([dos]);
    await a.basculerCamera();
    expect(lachees(0)).toEqual([cam, dos]);
    expect(a.apercu).toBe(null);
    await a.basculerCamera();
    expect(a.apercu!.getVideoTracks()).toHaveLength(1);
    const recuesB = w.pc(1).transceivers.map((t) => t.receiver.track);
    const locales = w.locaux.get(0)![0]!.getTracks();
    a.quitter();
    expect(lachees(0)).toEqual(expect.arrayContaining([...w.pc(0).transceivers.map((t) => t.receiver.track), ...locales]));
    expect(a.apercu).toBe(null);
    await w.avancer(2_000);
    // B voit A partir : ce qu'il recevait de A est lâché avant la fermeture.
    expect(lachees(1)).toEqual(expect.arrayContaining(recuesB));
    expect(w.liberees.filter((x) => x.tropTard)).toEqual([]);
    expect(b.etat).toBe("aucun");
  });

  it("une piste arrêtée par nous (raccrocher) ne déclenche rien après coup", async () => {
    const { w, a } = await deux();
    const pistes = w.locaux.get(0)![0]!.getTracks();
    a.quitter();
    expect(pistes.every((p) => p.onended === null)).toBe(true);
    expect(a.erreur).toBe(null);
  });
});

describe("cas limites", () => {
  it("micro refusé ou relais indisponible : pas d'appel, rien ne reste allumé", async () => {
    const w = new Monde();
    const a = w.membre(0);
    w.refuseMedia.add(0);
    await a.rejoindre(false);
    expect([a.etat, a.erreur]).toEqual(["aucun", "micro"]);
    w.refuseMedia.clear();
    w.refuseRelais.add(0);
    await a.rejoindre(true);
    expect([a.etat, a.erreur]).toEqual(["aucun", "relais"]);
    // Droit demandé avant le média (APPELS-3) : ni micro ni caméra pour un appel refusé.
    expect(w.locaux.size).toBe(0);
    expect(w.envoyes).toEqual([]);
  });

  // D42-66 : appel gratuit de 2 min. Bips 3 s avant, puis raccroché avec « gratuit » et le
  // message dit ; le décompte de l'attente part de la réponse du serveur ; le payant reste.
  it("appel gratuit : bips avant la fin, raccroché à l'échéance, attente décomptée ; le payant reste", async () => {
    const w = new Monde();
    w.ttlS = 120;
    w.gratuits.add(0);
    const a = w.membre(0);
    const b = w.membre(1);
    await b.rejoindre(false);
    await a.rejoindre(false);
    expect(a.temps()).toEqual({ duree: 0, reste: 120, attente: 32 * 60, seul: null, limite: 0 });
    expect(w.annonces).toEqual([{ de: 1, a: "arrivee" }]);
    await w.avancer(116_000);
    expect(a.temps()).toEqual({ duree: 116, reste: 4, attente: 32 * 60 - 116, seul: null, limite: 0 });
    expect(w.annonces.filter((x) => x.de === 0)).toEqual([]);
    await w.avancer(1_000);
    expect(w.annonces.filter((x) => x.de === 0)).toEqual([{ de: 0, a: "fin" }]);
    expect(a.etat).toBe("dans");
    await w.avancer(3_000);
    expect([a.etat, a.erreur]).toEqual(["sonne", "gratuit"]);
    expect(w.annonces.filter((x) => x.de === 0)).toEqual([{ de: 0, a: "fin" }, { de: 0, a: "gratuit" }]);
    expect(w.annonces.filter((x) => x.de === 1)).toEqual([{ de: 1, a: "arrivee" }, { de: 1, a: "depart" }]);
    expect(a.temps()).toEqual({ duree: null, reste: null, attente: 30 * 60, seul: null, limite: 0 });
    expect(w.locaux.get(0)![0]!.getTracks().every((p) => p.arretee)).toBe(true);
    // L'autre (payant) reste dans l'appel, entend le départ et lit pourquoi (APPELS-10).
    expect([b.etat, b.participants]).toEqual(["dans", []]);
    expect(b.departs).toEqual([{ siege: 0, gratuit: true }]);
    // Raccroché avant la fin : ni bips ni message.
    const c = new Monde();
    c.gratuits.add(0);
    const m = c.membre(0);
    await m.rejoindre(false);
    m.quitter();
    await c.avancer(10 * 60_000);
    expect([m.erreur, c.annonces]).toEqual([null, []]);
    // Seul et sans réponse : la fenêtre gratuite n'a jamais été ouverte (n° 8).
    expect([c.demandesGratuites, m.temps().attente]).toEqual([[], 0]);
  });

  it("appel gratuit refusé pendant l'attente : erreur « attente », rien ne reste allumé ni n'est envoyé", async () => {
    const w = new Monde();
    w.enAttente.add(0);
    w.attenteS = 600;
    const a = w.membre(0);
    await a.rejoindre(true);
    expect([a.etat, a.erreur, a.temps().attente]).toEqual(["aucun", "attente", 600]);
    expect(w.locaux.size).toBe(0);
    expect(w.envoyes).toEqual([]);
    await w.avancer(599_500);
    expect(a.temps().attente).toBe(1);
    await w.avancer(500);
    expect(a.temps().attente).toBe(0);
    w.enAttente.clear();
    await a.rejoindre(false);
    expect([a.etat, a.erreur]).toEqual(["dans", null]);
  });

  it("deux appels lancés en même temps : tous se rallient au plus petit identifiant", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    w.ids.set(0, 9);
    w.ids.set(1, 3);
    // Aucun des deux n'a encore entendu l'autre.
    w.appels.delete(1);
    await a.rejoindre(false);
    w.appels.delete(0);
    w.appels.set(1, b);
    await b.rejoindre(false);
    w.appels.set(0, a);
    await w.avancer(20_000);
    expect(a.participants.map((p) => p.siege)).toEqual([1]);
    expect(b.participants.map((p) => p.siege)).toEqual([0]);
    const presences = w.envoyes.filter((e) => e.m.k === "appel_present").slice(-2);
    expect(presences.map((e) => e.m.appel[0])).toEqual([3, 3]);
    expect(w.pc(0).remoteDescription?.type).toBe("answer");
  });

  it("une offre d'un siège plus grand, un signal pour un autre siège ou d'un autre appel sont ignorés", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(false);
    const id = (w.envoyes[0]!.m as { appel: Uint8Array }).appel;
    a.recu(4, { k: "appel_present", appel: id, video: false });
    await pause();
    const avant = w.pcs.get(0)!.length; // le siège 0 a proposé au siège 4
    a.recu(4, { k: "appel_signal", appel: id, pour: 0, sorte: "offre", i: 0, n: 1, x: "v=0\r\n" });
    a.recu(4, { k: "appel_signal", appel: id, pour: 2, sorte: "reponse", i: 0, n: 1, x: "v=0\r\n" });
    a.recu(4, { k: "appel_signal", appel: new Uint8Array(16).fill(7), pour: 0, sorte: "reponse", i: 0, n: 1, x: "v=0\r\n" });
    a.recu(7, { k: "appel_signal", appel: id, pour: 0, sorte: "reponse", i: 0, n: 1, x: "v=0\r\n" }); // siège hors de l'appel
    // Morceaux dans le désordre : jetés.
    a.recu(4, { k: "appel_signal", appel: id, pour: 0, sorte: "reponse", i: 1, n: 2, x: "b" });
    // Candidat qui n'est pas du relais, ou mal formé : jeté.
    a.recu(4, { k: "appel_signal", appel: id, pour: 0, sorte: "glace", i: 0, n: 1, x: JSON.stringify({ c: HOTE, m: "0", l: 0 }) });
    a.recu(4, { k: "appel_signal", appel: id, pour: 0, sorte: "glace", i: 0, n: 1, x: "{" });
    await pause();
    expect(w.pcs.get(0)!.length).toBe(avant);
    expect(w.pc(0).remoteDescription).toBe(null);
    expect(w.pc(0).candidats).toEqual([]);
  });

  it("un siège qui quitte le salon ou en est exclu est coupé aussitôt ; un participant muet est retiré", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await c.rejoindre(false);
    await w.avancer(10_000);
    expect(a.participants.map((p) => p.siege)).toEqual([1, 2]);
    const versB = w.pcs.get(0)![0]!;
    a.parti(1);
    expect(versB.fermee).toBe(true);
    expect(a.participants.map((p) => p.siege)).toEqual([2]);
    // Le siège 2 se tait (onglet fermé sans prévenir) : retiré après le délai.
    w.muets.add(2);
    await w.avancer(PRESENCE_PERDUE_MS + 6_000);
    expect(a.participants.map((p) => p.siege)).toEqual([1]); // le siège 1, toujours là, s'est redit
    expect(w.pcs.get(0)!.find((p) => !p.fermee && p !== versB)).toBeDefined();
  });

  it("appel complet à 6, l'arrivant compris (APPELS-7) : le sixième entre, le septième est refusé sans rien allumer", async () => {
    const w = new Monde();
    const a = w.membre(9);
    const id = new Uint8Array(16).fill(1);
    for (let s = 0; s < APPEL_MAX; s++) a.recu(s, { k: "appel_present", appel: id, video: false });
    await a.rejoindre(true);
    expect([a.etat, a.erreur]).toEqual(["sonne", "complet"]);
    expect(w.locaux.size).toBe(0);
    const v = new Monde();
    const f = v.membre(9);
    for (let s = 0; s < APPEL_MAX - 1; s++) f.recu(s, { k: "appel_present", appel: id, video: false });
    await f.rejoindre(false);
    expect([f.etat, f.erreur, f.places]).toEqual(["dans", null, 0]);
  });

  it("connexion perdue : le plus petit siège propose de nouveau, trois fois vite, puis au rythme des présences", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(3_000);
    for (let i = 0; i < 4; i++) {
      w.pc(0).etat("failed");
      await w.avancer(2_500);
    }
    expect(w.pcs.get(0)!.length).toBe(4); // la première et trois reprises rapides
    // Ensuite : une reprise à chaque présence redite par l'autre, pas plus souvent.
    await w.avancer(20_000);
    expect(w.pcs.get(0)!.length).toBe(5);
    expect(b.etat).toBe("dans");
  });

  it("moteur occupé : les messages attendent, dans l'ordre, sans dépasser la cadence du serveur", async () => {
    const w = new Monde();
    const a = w.membre(0);
    w.moteurOccupe = true;
    await a.rejoindre(false);
    expect(w.envoyes).toEqual([]);
    w.moteurOccupe = false;
    await w.avancer(1_000);
    expect(w.envoyes.map((e) => e.m.k)).toEqual(["appel_present"]);
    // Cinq arrivées d'un coup : plus de messages que la rafale permise, étalés ensuite.
    const id = (w.envoyes[0]!.m as { appel: Uint8Array }).appel;
    for (let s = 1; s <= 5; s++) a.recu(s, { k: "appel_present", appel: id, video: false });
    await pause();
    await pause();
    expect(w.envoyes.length).toBeLessThanOrEqual(13);
    await w.avancer(30_000);
    const offres = w.envoyes.filter((e) => e.m.k === "appel_signal" && e.m.sorte === "offre" && e.m.i === 0);
    expect(offres.map((e) => (e.m as { pour: number }).pour).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("membre malveillant", () => {
  /** Monde à trois en appel et connectés : A (0), V (1), H (2). */
  async function aTrois() {
    const w = new Monde();
    const a = w.membre(0);
    const v = w.membre(1);
    const h = w.membre(2);
    await a.rejoindre(false);
    await v.rejoindre(false);
    await h.rejoindre(false);
    await w.avancer(5_000);
    for (const l of w.pcs.values()) for (const pc of l) if (!pc.fermee) pc.etat("connected");
    await pause();
    return { w, a, v, h };
  }

  it("offres en boucle d'un plus petit siège : la connexion établie n'est pas refaite, la victime reste dans l'appel", async () => {
    const { w, v, h } = await aTrois();
    const id = (w.envoyes.find((e) => e.m.k === "appel_present")!.m as { appel: Uint8Array }).appel;
    const avant = w.pcs.get(1)!.length;
    const offre = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n";
    for (let i = 0; i < 120; i++) {
      v.recu(0, { k: "appel_signal", appel: id, pour: 1, sorte: "offre", i: 0, n: 1, x: offre });
      await w.avancer(500);
    }
    expect(w.pcs.get(1)!.length).toBe(avant);
    expect(h.participants.map((p) => p.siege)).toContain(1);
    // La présence de V est partie régulièrement malgré l'attaque.
    const presences = w.envoyes.filter((e) => e.de === 1 && e.m.k === "appel_present").length;
    expect(presences).toBeGreaterThanOrEqual(4);
  }, 20_000);

  it("identifiants d'appel toujours plus petits : aucune connexion démontée", async () => {
    const { w, a } = await aTrois();
    const ouvertes = () => [...w.pcs.values()].flat().filter((p) => !p.fermee).length;
    const avant = ouvertes();
    await w.avancer(11_000);
    for (let i = 0; i < 60; i++) {
      const id = new Uint8Array(16);
      id[15] = 59 - i; // toujours plus petit
      a.recu(5, { k: "appel_present", appel: id, video: false });
      await w.avancer(500);
    }
    expect(ouvertes()).toBe(avant);
  }, 20_000);

  it("offre piégée (749 lignes m=) : refusée, aucune connexion créée", async () => {
    const w = new Monde();
    const v = w.membre(1);
    await v.rejoindre(false);
    const id = (w.envoyes[0]!.m as { appel: Uint8Array }).appel;
    v.recu(0, { k: "appel_present", appel: id, video: false });
    const avant = w.pcs.get(1)?.length ?? 0;
    const x = Array.from({ length: 300 }, () => "m=video 9 UDP/TLS/RTP/SAVPF 96").join("\r\n");
    const n = Math.ceil(x.length / 3000);
    for (let i = 0; i < n; i++) v.recu(0, { k: "appel_signal", appel: id, pour: 1, sorte: "offre", i, n, x: x.slice(i * 3000, (i + 1) * 3000) });
    await pause();
    expect(w.pcs.get(1)?.length ?? 0).toBe(avant);
  });
});

describe("sonnerie (D42-67)", () => {
  const sonnes = (w: Monde) => w.envoyes.filter((e) => e.m.k === "appel_sonne").map((e) => ({ de: e.de, pour: (e.m as { pour: number[] }).pour, video: (e.m as { video: boolean }).video }));

  it("A appelle B et C : ça sonne chez eux seulement ; B décroche, C refuse ; A entend le retour d'appel jusqu'à la réponse", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    const d = w.membre(3);
    await a.rejoindre(true, [2, 1, 0, 1]);
    expect(sonnes(w)).toEqual([{ de: 0, pour: [1, 2], video: true }]);
    expect([b.sonnerie, c.sonnerie, d.sonnerie]).toEqual([{ de: 0, video: true }, { de: 0, video: true }, null]);
    expect([...a.appeles]).toEqual([
      [1, "sonne"],
      [2, "sonne"],
    ]);
    const parSiege = (n: number) => w.sons.filter((x) => x.de === n).map((x) => x.mode);
    expect([parSiege(0), parSiege(1), parSiege(2), parSiege(3)]).toEqual([["sortant"], ["entrant"], ["entrant"], []]);
    await b.decrocher();
    expect([b.etat, b.sonnerie, b.camera]).toEqual(["dans", null, true]);
    expect(a.appeles.has(1)).toBe(false);
    c.refuser();
    expect(c.sonnerie).toBe(null);
    expect(a.appeles.get(2)).toBe("refus");
    expect([parSiege(0), parSiege(1), parSiege(2)]).toEqual([
      ["sortant", null],
      ["entrant", null],
      ["entrant", null],
    ]);
    // « A refusé » s'efface ; C peut encore rejoindre l'appel lui-même.
    await w.avancer(10_000);
    expect(a.appeles.size).toBe(0);
    expect(c.etat).toBe("sonne");
  });

  it("sans réponse : la sonnerie s'arrête après 30 s des deux côtés, « Pas de réponse » chez qui appelle", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false, [1]);
    expect(b.sonnerie).toEqual({ de: 0, video: false });
    await w.avancer(SONNERIE_MS - 1_000);
    expect(b.sonnerie).not.toBe(null);
    await w.avancer(1_000);
    expect([b.sonnerie, a.appeles.get(1)]).toEqual([null, "absent"]);
    // Les deux sons s'arrêtent à la même échéance, dans un ordre quelconque : chacun est vérifié à part.
    expect(w.sons.filter((x) => x.de === 0)).toEqual([
      { de: 0, mode: "sortant" },
      { de: 0, mode: null },
    ]);
    expect(w.sons.filter((x) => x.de === 1)).toEqual([
      { de: 1, mode: "entrant" },
      { de: 1, mode: null },
    ]);
  });

  it("sonnerie répétée pendant qu'elle dure : ni prolongée, ni changée en vidéo sous le doigt (caméra jamais ouverte par surprise)", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    await a.rejoindre(false, [1, 2]);
    await w.avancer(SONNERIE_MS - 1_000);
    const video = { k: "appel_sonne", appel: new Uint8Array(16).fill(1), video: true, pour: [1, 2] } as const;
    b.recu(0, { ...video, pour: [...video.pour] });
    b.recu(2, { ...video, pour: [...video.pour] });
    c.recu(0, { ...video, pour: [...video.pour] });
    expect(b.sonnerie).toEqual({ de: 0, video: false });
    await b.decrocher();
    expect([b.etat, b.camera]).toEqual(["dans", false]);
    await w.avancer(1_000);
    expect(c.sonnerie).toBe(null);
  });

  it("deux appelants : le premier raccroche, ça sonne encore pour le second, jusqu'à la fin de ses 30 s à lui", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    await a.rejoindre(false, [1]);
    await w.avancer(10_000);
    await c.rejoindre(true, [1]);
    expect(b.sonnerie).toEqual({ de: 0, video: false });
    a.quitter();
    // Le nom change, jamais audio → vidéo sous le doigt ; le son ne s'interrompt pas.
    expect([b.sonnerie, [...c.appeles]]).toEqual([{ de: 2, video: false }, [[1, "sonne"]]]);
    expect(w.sons.filter((x) => x.de === 1)).toEqual([{ de: 1, mode: "entrant" }]);
    await w.avancer(SONNERIE_MS - 1_000);
    expect(b.sonnerie?.de).toBe(2);
    await w.avancer(1_000);
    expect(b.sonnerie).toBe(null);
    expect(w.sons.filter((x) => x.de === 1).at(-1)).toEqual({ de: 1, mode: null });
  });

  it("deux appelants : le premier au bout de ses 30 s, puis le second ; aucun ne prolonge la sienne en la répétant", async () => {
    const w = new Monde();
    const b = w.membre(1);
    const sonne = (de: number) => b.recu(de, { k: "appel_sonne", appel: new Uint8Array(16).fill(1), video: false, pour: [1] });
    sonne(0);
    await w.avancer(20_000);
    sonne(2);
    for (let i = 0; i < 9; i++) {
      await w.avancer(1_000);
      sonne(0);
      sonne(2);
    }
    expect(b.sonnerie?.de).toBe(0);
    await w.avancer(1_000);
    expect(b.sonnerie?.de).toBe(2);
    for (let i = 0; i < 19; i++) {
      await w.avancer(1_000);
      sonne(2);
    }
    expect(b.sonnerie?.de).toBe(2);
    await w.avancer(1_000);
    expect(b.sonnerie).toBe(null);
  });

  it("deux appels lancés en même temps, l'autre appelant attend son tour", async () => {
    const w = new Monde();
    const b = w.membre(1);
    const id = (n: number) => new Uint8Array(16).fill(n);
    const sonne = (de: number, n: number) => (b.recu(de, { k: "appel_present", appel: id(n), video: false }), b.recu(de, { k: "appel_sonne", appel: id(n), video: false, pour: [1] }));
    sonne(0, 1);
    sonne(2, 5);
    b.recu(0, { k: "appel_fin", appel: id(1) });
    expect([b.sonnerie, b.etat]).toEqual([null, "aucun"]);
    b.recu(2, { k: "appel_present", appel: id(5), video: false });
    expect(b.sonnerie).toEqual({ de: 2, video: false });
    b.refuser();
    expect(w.envoyes.filter((e) => e.m.k === "appel_refus")).toEqual([{ de: 1, m: { k: "appel_refus", appel: id(5) } }]);
    await w.avancer(1_000);
    expect(b.sonnerie).toBe(null);
  });

  it("qui appelle raccroche avant la réponse : la sonnerie s'arrête ; un refus d'un non-appelé ou d'un autre appel ne change rien", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    await a.rejoindre(false, [1]);
    c.recu(2, { k: "appel_refus", appel: new Uint8Array(16).fill(1) });
    a.recu(2, { k: "appel_refus", appel: new Uint8Array(16).fill(1) });
    a.recu(1, { k: "appel_refus", appel: new Uint8Array(16).fill(9) });
    expect([...a.appeles]).toEqual([[1, "sonne"]]);
    a.quitter();
    expect([b.sonnerie, b.etat, a.appeles.size]).toEqual([null, "aucun", 0]);
    expect(w.sons.filter((x) => x.de === 1).at(-1)).toEqual({ de: 1, mode: null });
  });

  it("ajouter un participant en cours d'appel : seuls les absents de l'appel sonnent ; rien hors de l'appel ; déjà dans l'appel : pas de sonnerie", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    const c = w.membre(2);
    a.sonner([1]);
    expect(sonnes(w)).toEqual([]);
    await a.rejoindre(false);
    await b.rejoindre(false);
    a.sonner([1, 2, 0]);
    expect(sonnes(w)).toEqual([{ de: 0, pour: [2], video: false }]);
    expect([b.sonnerie, c.sonnerie]).toEqual([null, { de: 0, video: false }]);
    // Déjà dans l'appel au moment où ça sonne : rien.
    w.envoyes = [];
    b.recu(0, { k: "appel_sonne", appel: new Uint8Array(16).fill(1), video: false, pour: [1] });
    expect(b.sonnerie).toBe(null);
    // A seul n'entend pas le retour d'appel : B est déjà là.
    expect(w.sons.filter((x) => x.de === 0)).toEqual([]);
  });

  it("une sonnerie d'un autre appel que celui connu est ignorée", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    b.recu(0, { k: "appel_sonne", appel: new Uint8Array(16).fill(7), video: false, pour: [1] });
    expect(b.sonnerie).toBe(null);
  });
});

// Campagne d'essais du 6 décembre (décisions du propriétaire n° 8, 11, 28, 29, 30).
describe("campagne d'essais : appels", () => {
  it("appelant gratuit : sonne sans identifiants ; la fenêtre part au premier décroché (n° 8)", async () => {
    const w = new Monde();
    w.ttlS = 120;
    w.gratuits.add(0);
    w.gratuits.add(1);
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false, [1]);
    expect([a.etat, b.sonnerie]).toEqual(["dans", { de: 0, video: false }]);
    await w.avancer(20_000);
    // Personne n'a décroché : rien demandé au serveur, aucune connexion, aucun décompte.
    expect([w.demandesGratuites, w.pcs.size, a.temps().reste]).toEqual([[], 0, null]);
    await b.decrocher();
    await w.avancer(1_000);
    // Qui décroche ouvre la fenêtre, puis l'appelant prend ses identifiants et propose.
    expect(w.demandesGratuites).toEqual([1, 0]);
    expect(a.finGratuite).not.toBe(null);
    expect(w.pc(0).localDescription?.type).toBe("offer");
    expect(w.pc(1).remoteDescription?.type).toBe("offer");
  });

  it("appelant gratuit au plus grand siège : l'offre reçue avant ses identifiants est rejouée", async () => {
    const w = new Monde();
    w.gratuits.add(2);
    const a = w.membre(2);
    const b = w.membre(1);
    await a.rejoindre(false, [1]);
    await b.decrocher();
    await w.avancer(2_000);
    expect(w.demandesGratuites).toEqual([2]);
    expect(w.pc(1).localDescription?.type).toBe("offer");
    expect(w.pc(2).localDescription?.type).toBe("answer");
  });

  it("plafond du jour des salons avec appels (n° 30) : retenu pour l'écran, l'appel continue en gratuit", async () => {
    const w = new Monde();
    w.gratuits.add(0);
    w.limiteJour.set(0, 3_600);
    const a = w.membre(0);
    await a.rejoindre(false);
    expect([a.etat, a.limiteJour]).toEqual(["dans", w.t + 3_600_000]);
  });

  it("seul dans l'appel : décompte d'une minute, puis raccroché (n° 29) ; arrêté si quelqu'un arrive", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(false);
    expect(a.temps().seul).toBe(SEUL_MS / 1000);
    await w.avancer(SEUL_MS - 1_000);
    expect([a.etat, a.temps().seul]).toEqual(["dans", 1]);
    await w.avancer(1_000);
    expect([a.etat, a.erreur]).toEqual(["aucun", "seul"]);
    const v = new Monde();
    const c = v.membre(0);
    const d = v.membre(1);
    await c.rejoindre(false);
    await v.avancer(30_000);
    await d.rejoindre(false);
    expect(c.temps().seul).toBe(null);
    await v.avancer(SEUL_MS);
    expect(c.etat).toBe("dans");
  });

  it("à deux, l'autre raccroche : terminé tout de suite ; il disparaît sans prévenir : la minute reste ; on fait sonner quelqu'un : on attend", async () => {
    const w = new Monde();
    const [a, b] = [w.membre(0), w.membre(1)];
    await a.rejoindre(false);
    expect(a.temps().duree).toBeNull();
    await w.avancer(20_000);
    await b.rejoindre(false);
    await w.avancer(30_000);
    // Même durée des deux côtés : la sonnerie ne compte pas.
    expect([a.temps().duree, b.temps().duree]).toEqual([30, 30]);
    b.quitter();
    expect([a.etat, a.erreur]).toEqual(["aucun", null]);

    const v = new Monde();
    const [c, d] = [v.membre(0), v.membre(1)];
    await c.rejoindre(false);
    await d.rejoindre(false);
    v.muets.add(1);
    await v.avancer(PRESENCE_PERDUE_MS + 15_000);
    expect(c.etat).toBe("dans");
    expect(c.temps().seul).toBeGreaterThan(0);

    const u = new Monde();
    const [e, f] = [u.membre(0), u.membre(1)];
    await e.rejoindre(false);
    await f.rejoindre(false);
    e.sonner([2]);
    f.quitter();
    expect(e.etat).toBe("dans");
  });

  it("ne fait sonner que les places restantes (n° 28)", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(false);
    const id = (w.envoyes.find((e) => e.m.k === "appel_present")!.m as { appel: Uint8Array }).appel;
    for (let s = 1; s <= 4; s++) a.recu(s, { k: "appel_present", appel: id, video: false });
    expect(a.places).toBe(1);
    a.sonner([5, 6, 7]);
    expect([...a.appeles.keys()]).toEqual([5]);
    a.sonner([6]);
    expect([...a.appeles.keys()]).toEqual([5]);
  });

  it("membre en attente des appels gratuits : ni sonnerie ni son, refus tout seul, « ne peut pas rejoindre » chez l'appelant (n° 28)", async () => {
    const w = new Monde();
    w.gratuits.add(1);
    w.enAttente.add(1);
    w.attenteS = 600;
    const a = w.membre(0);
    const b = w.membre(1);
    await b.rejoindre(false);
    expect(b.erreur).toBe("attente");
    await a.rejoindre(false, [1]);
    expect([b.sonnerie, b.manque, a.appeles.get(1)]).toEqual([null, { de: 0, video: false }, "attente"]);
    expect(w.sons.filter((x) => x.de === 1)).toEqual([]);
    // Avec un pass sur l'appareil, l'attente ne s'applique pas : ça sonne.
    const v = new Monde();
    v.enAttente.add(1);
    const c = v.membre(0);
    const d = v.membre(1);
    await d.rejoindre(false);
    d.offre = true;
    await c.rejoindre(false, [1]);
    expect(d.sonnerie).toEqual({ de: 0, video: false });
  });

  it("micro coupé : les autres le voient (APPELS-4)", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(2_000);
    expect(b.participants[0]?.muet).toBe(false);
    a.basculerMicro();
    await w.avancer(1_000);
    expect(b.participants[0]?.muet).toBe(true);
    a.basculerMicro();
    await w.avancer(1_000);
    expect(b.participants[0]?.muet).toBe(false);
  });
});

describe("limites et pannes", () => {
  it.each([[8, "offer"], [9, undefined]] as const)("offre reçue en %i morceaux : %s", async (n, recue) => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    w.muets.add(0);
    await b.rejoindre(false);
    await a.rejoindre(false);
    b.recu(0, { k: "appel_present", appel: new Uint8Array(16).fill(2), video: false, muet: false } as MessageAppel);
    for (let i = 0; i < n; i++) b.recu(0, { k: "appel_signal", appel: new Uint8Array(16).fill(2), pour: 1, sorte: "offre", i, n, x: ["v=0\r\n", "m=audio 9 X 1\r\n", "m=video 9 X 2\r\n"][i] ?? "a=x\r\n" } as MessageAppel);
    await w.avancer(1_000);
    expect(w.pcs.get(1)?.at(-1)?.remoteDescription?.type).toBe(recue);
  });

  it("moteur occupé : un signal est gardé, puis abandonné après 20 s", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    w.moteurOccupe = true;
    b.recu(0, { k: "appel_present", appel: new Uint8Array(16).fill(1), video: false, muet: false } as MessageAppel);
    a.recu(1, { k: "appel_present", appel: new Uint8Array(16).fill(1), video: false, muet: false } as MessageAppel);
    await w.avancer(0); // l'offre est prête et attend
    await w.avancer(21_000);
    w.moteurOccupe = false;
    const avant = w.envoyes.length;
    await w.avancer(1_000);
    expect(w.envoyes.slice(avant).filter((x) => x.m.k === "appel_signal")).toEqual([]);
  });

  it("participant muet depuis 20 s : montré « connexion perdue »", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(1_000);
    expect(a.participants.find((p) => p.siege === 1)?.lien).not.toBe("coupe");
    w.muets.add(1);
    await w.avancer(36_000);
    expect(a.participants.find((p) => p.siege === 1)?.lien).toBe("coupe");
  });

  it("trop de requêtes : dit, avec l'heure du prochain essai, sans demander le micro", async () => {
    const w = new Monde();
    const a = w.membre(0);
    w.refusDroit = new TropDAppels(30);
    await a.rejoindre(false);
    expect([a.etat, a.erreur, a.rappelLimite]).toEqual(["aucun", "debit", w.t + 30_000]);
    expect(w.locaux.size).toBe(0);
  });

  it.each(["refus", "quitter"] as const)("identifiants gratuits, %s après l'accord du micro : micro arrêté", async (cas) => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    w.gratuits.add(1);
    await a.rejoindre(false);
    w.avantGratuit = () => {
      if (cas === "refus") throw new Error("reseau");
      b.quitter();
    };
    await b.rejoindre(false);
    expect(b.etat).not.toBe("dans");
    const pistes = (w.locaux.get(1) ?? []).flatMap((f) => f.getTracks()) as unknown as Piste[];
    expect(pistes.map((p) => p.arretee)).toEqual([true]);
  });
});

describe("adresse IP publique", () => {
  it("jamais dans un message envoyé, ni gardée d'un candidat reçu", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    await b.rejoindre(false);
    await w.avancer(5_000);
    const envoye = w.envoyes.map((x) => ("d" in x.m ? new TextDecoder().decode(x.m.d as Uint8Array) : JSON.stringify(x.m))).join("");
    expect(envoye).toContain("203.0.113.9");
    expect(envoye).not.toContain("198.51.100.77");
    const candidat = w.envoyes.find((x) => JSON.stringify(x.m).includes("typ relay") && x.de === 0);
    expect(candidat).toBeDefined();
    expect([...w.pc(0).candidats, ...w.pc(1).candidats].map((c) => c.candidate)).not.toContain(RELAIS_BRUT);
  });
});

describe("appel quitté pendant l'entrée", () => {
  it.each(["quitter", "fermer"] as const)("%s() avant la réponse du micro : jamais dans l'appel, micro arrêté", async (sortie) => {
    const m = new Monde();
    const a = m.membre(1);
    const p = a.rejoindre(false);
    await Promise.resolve();
    a[sortie]();
    await p;
    expect(a.etat).not.toBe("dans");
    expect(a.etat).not.toBe("entree");
    for (const t of (m.locaux.get(1) ?? []).flatMap((f) => f.getTracks())) expect(t.arretee).toBe(true);
    expect(m.minuteries.filter((x) => !x.morte)).toEqual([]);
  });

  it("l'appelant raccroche pendant que le micro s'ouvre : aucun nouvel appel, micro arrêté, « L'appel est terminé »", async () => {
    const m = new Monde();
    const a = m.membre(0);
    const b = m.membre(1);
    await a.rejoindre(false, [1]);
    const p = b.rejoindre(false);
    a.quitter();
    await p;
    expect([b.etat, b.erreur]).toEqual(["aucun", "fini"]);
    expect(m.envoyes.filter((x) => x.de === 1)).toEqual([]);
    for (const t of (m.locaux.get(1) ?? []).flatMap((f) => f.getTracks())) expect(t.arretee).toBe(true);
  });

  it("appel rempli pendant que le micro s'ouvre : « complet », jamais un septième", async () => {
    const m = new Monde();
    const l = Array.from({ length: 7 }, (_, i) => m.membre(i));
    for (const a of l.slice(0, 5)) await a.rejoindre(false);
    await Promise.all([l[5]!.rejoindre(false), l[6]!.rejoindre(false)]);
    expect(l.filter((a) => a.etat === "dans")).toHaveLength(6);
    expect(l[6]!.erreur).toBe("complet");
  });
});

describe("signaux perdus ou retardés", () => {
  it("offre perdue : la connexion jamais établie est refaite, une connexion établie ne l'est pas", async () => {
    const m = new Monde();
    const a = m.membre(0);
    const b = m.membre(1);
    await a.rejoindre(false);
    m.muets.add(0);
    await b.rejoindre(false);
    await m.avancer(1_000);
    m.muets.delete(0);
    expect(m.pcs.get(0)).toHaveLength(1);
    expect(m.pcs.get(1)).toBeUndefined();
    await m.avancer(35_000);
    expect(m.pcs.get(0)).toHaveLength(2);
    expect(m.pcs.get(1)).toHaveLength(1);
    m.pc(0).etat("connected");
    m.pc(1).etat("connected");
    await m.avancer(120_000);
    expect(m.pcs.get(0)).toHaveLength(2);
  });

  it("raccrocher pendant un changement de clés : la fin part dès que l'envoi reprend, avant un nouvel appel", async () => {
    const m = new Monde();
    const a = m.membre(0);
    const b = m.membre(1);
    await a.rejoindre(false, [1]);
    expect(b.etat).toBe("sonne");
    m.moteurOccupe = true;
    a.quitter();
    m.ids.set(0, 9);
    await a.rejoindre(false);
    m.moteurOccupe = false;
    m.envoyes = [];
    await m.avancer(1_000);
    expect(m.envoyes.map((x) => x.m.k)).toEqual(["appel_fin", "appel_present"]);
    expect(b.sonnerie).toBeNull();
  });
});

// Essais croisés du 29 décembre 2026.
describe("sonnerie sans réponse", () => {
  it("personne ne répond en 30 s : l'appelant est raccroché, micro éteint", async () => {
    const w = new Monde();
    const a = w.membre(0);
    w.membre(1);
    await a.rejoindre(false, [1]);
    await w.avancer(SONNERIE_MS + 5_000);
    expect(a.etat).not.toBe("dans");
    expect(w.locaux.get(0)![0]!.getTracks().every((t) => (t as unknown as Piste).arretee)).toBe(true);
  });
  it("le seul appelé refuse : l'appelant est raccroché sans attendre la minute", async () => {
    const w = new Monde();
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false, [1]);
    b.refuser();
    await w.avancer(10_000);
    expect(a.etat).not.toBe("dans");
  });
  it("« Ajouter » pendant que ça sonne ailleurs : pas de raccrochage tant que quelqu'un sonne", async () => {
    const w = new Monde();
    const [a, , c] = [w.membre(0), w.membre(1), w.membre(2)];
    await a.rejoindre(false, [1]);
    await w.avancer(20_000);
    a.sonner([2]);
    await w.avancer(20_000);
    expect([a.etat, a.appeles.get(1), a.temps().seul]).toEqual(["dans", undefined, null]);
    expect(c.sonnerie).not.toBeNull();
    await w.avancer(10_000);
    expect([a.etat, [...a.appeles]]).toEqual(["aucun", [[2, "absent"]]]);
  });
  it("après une conversation, l'autre coupé, quelqu'un d'autre a ses 30 s ; puis la minute seul repart", async () => {
    const w = new Monde();
    const [a, b, c] = [w.membre(0), w.membre(1), w.membre(2)];
    await a.rejoindre(false, [1]);
    await b.decrocher();
    w.muets.add(1);
    a.parti(1);
    await w.avancer(45_000);
    a.sonner([2]);
    await w.avancer(20_000);
    expect(a.etat).toBe("dans");
    expect(c.sonnerie).not.toBeNull();
    await w.avancer(10_000);
    expect([a.etat, a.temps().seul]).toEqual(["dans", 60]);
  });
  it("salon quitté juste après un appel sans réponse : plus aucune issue affichée", async () => {
    const w = new Monde();
    const [a, b] = [w.membre(0), w.membre(1)];
    await a.rejoindre(false, [1]);
    b.refuser();
    expect([...a.appeles]).toEqual([[1, "refus"]]);
    a.fermer();
    expect(a.appeles.size).toBe(0);
  });
});

describe("l'appelant recharge sa page et rappelle", () => {
  for (const [nom, second] of [["identifiant plus petit", 5], ["identifiant plus grand", 200]] as const)
    it(`${nom} : le nouvel appel sonne`, async () => {
      const w = new Monde();
      w.ids.set(0, 100);
      const a = w.membre(0);
      const b = w.membre(1);
      await a.rejoindre(false, [1]);
      expect(b.sonnerie).not.toBeNull();
      await w.avancer(3_000);
      // Onglet tombé : rien n'est dit ; la même personne revient sur sa place et rappelle.
      w.muets.add(0);
      w.appels.delete(0);
      a.fermer(); // onglet mort : plus aucune minuterie
      await w.avancer(SONNERIE_MS); // l'ancienne sonnerie est finie, la présence pas encore oubliée
      expect(b.sonnerie).toBeNull();
      w.muets.delete(0);
      w.ids.set(0, second);
      const a2 = w.membre(0);
      await a2.rejoindre(false, [1]);
      await w.avancer(1_000);
      expect(b.sonnerie).toEqual({ de: 0, video: false });
    });
});

describe("appareils pendant l'entrée ou un double geste", () => {
  it("micro débranché pendant la demande du relais : jamais un appel avec un micro mort, sans le dire", async () => {
    const w = new Monde();
    w.gratuits.add(1);
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false);
    w.avantGratuit = () => {
      const t = w.locaux.get(1)![0]!.getTracks()[0]! as unknown as { readyState: string; onended?: (() => void) | null };
      t.readyState = "ended";
      t.onended?.();
    };
    await b.rejoindre(false);
    expect([b.etat, b.erreur]).toEqual(["sonne", "perdu"]);
  });
  it("caméra touchée deux fois pendant la demande d'autorisation : une seule caméra ouverte", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(false);
    await Promise.all([a.basculerCamera(), a.basculerCamera()]);
    const vives = (w.locaux.get(0) ?? []).flatMap((f) => f.getVideoTracks() as unknown as Piste[]).filter((t) => !t.arretee);
    expect(new Set(vives).size).toBe(1);
    expect(a.camera).toBe(true);
  });
  it("caméra refusée pendant l'appel : il continue, et l'erreur parle de la caméra", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(false);
    w.refuseMedia.add(0);
    await a.basculerCamera();
    expect([a.etat, a.camera, a.erreur]).toEqual(["dans", false, "camera"]);
    w.refuseMedia.delete(0);
    await a.basculerCamera();
    expect([a.camera, a.erreur]).toEqual([true, null]);
  });
  it("retourner la caméra deux fois de suite : une seule caméra reste ouverte", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(true);
    await Promise.all([a.retournerCamera(), a.retournerCamera()]);
    const vives = (w.locaux.get(0) ?? []).flatMap((f) => f.getVideoTracks() as unknown as Piste[]).filter((t) => !t.arretee);
    expect(new Set(vives).size).toBe(1);
  });
  it("éteindre la caméra pendant qu'elle se retourne, puis la rallumer : une seule caméra", async () => {
    const w = new Monde();
    const a = w.membre(0);
    await a.rejoindre(true);
    const r = a.retournerCamera();
    await a.basculerCamera();
    await a.basculerCamera();
    await r;
    const vives = (w.locaux.get(0) ?? []).flatMap((f) => f.getVideoTracks() as unknown as Piste[]).filter((t) => !t.arretee);
    expect(new Set(vives).size).toBe(1);
  });
});

describe("croisements", () => {
  it("présence de l'appelant perdue : sa sonnerie dure 30 s, ou s'arrête quand il raccroche", async () => {
    const appel = new Uint8Array(16).fill(9);
    for (const raccroche of [false, true]) {
      const w = new Monde();
      const b = w.membre(1);
      b.recu(0, { k: "appel_sonne", appel, video: false, pour: [1] });
      await w.avancer(SONNERIE_MS - 1_000);
      expect(b.sonnerie).toEqual({ de: 0, video: false });
      if (raccroche) b.recu(0, { k: "appel_fin", appel });
      else await w.avancer(1_000);
      expect(b.sonnerie).toBeNull();
      if (raccroche) expect(b.etat).toBe("aucun");
    }
  });
  it("l'autre recharge sa page en plein appel et rejoint : la connexion se refait en moins de 10 s", async () => {
    const w = new Monde();
    w.ttlS = 4 * 3600;
    const a = w.membre(0);
    const b = w.membre(1);
    await a.rejoindre(false, [1]);
    await b.decrocher();
    await w.avancer(5_000);
    for (const s of [0, 1]) w.pc(s).etat?.("connected");
    w.muets.add(1);
    w.appels.delete(1);
    b.fermer(); // onglet mort : plus aucune minuterie
    await w.avancer(5_000);
    w.muets.delete(1);
    a.parti(1);
    const b2 = w.membre(1);
    await w.avancer(16_000);
    await b2.rejoindre(false);
    await w.avancer(10_000);
    expect(a.participants.map((p) => p.siege)).toEqual([1]);
    expect(b2.participants.map((p) => p.siege)).toEqual([0]);
    expect(w.pcs.get(1)!.length).toBe(2);
  });
});
