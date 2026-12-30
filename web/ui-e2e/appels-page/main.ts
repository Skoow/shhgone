// Page d'essai des appels des conversations (appels-deux.spec.ts), jamais livrée : deux contacts
// dans la même page, messages remis de l'un à l'autre, vrai WebRTC (e2e/client/appels.ts,
// navigateur-appel.ts tels quels).
import { navigateurAppel } from "../../e2e/client/navigateur-appel";
import type { Relais } from "../../e2e/client/relais";
import { ouvrirAppels, type Appels } from "../../e2e/client/appels";

type Mesure = { octetsSon: number; energie: number; images: number; chemin: string[] };

const cles = [new Uint8Array(32).fill(1), new Uint8Array(32).fill(2)] as const;

function ouvrir(relais: Relais, masque: [boolean, boolean]) {
  const pcs: RTCPeerConnection[][] = [[], []];
  // Le son reçu est joué, comme par l'écran d'appel : Chromium ne décode que ce qui est écouté.
  const lecteurs = cles.map(() => Object.assign(document.body.appendChild(document.createElement("audio")), { autoplay: true }));
  const pistes: MediaStreamTrack[] = [];
  const bouts: Appels[] = cles.map((ik, i) =>
    ouvrirAppels({
      ...navigateurAppel,
      media: async (o) => {
        const flux = await navigateurAppel.media(o);
        pistes.push(...flux.getTracks());
        return flux;
      },
      pair: (cfg) => {
        const pc = navigateurAppel.pair(cfg);
        pcs[i]!.push(pc);
        return pc;
      },
      ik,
      signaler: (_, m) => {
        setTimeout(() => bouts[1 - i]!.recu(ik, m), 20);
        return true;
      },
      relais: async () => relais,
      masquerIp: () => masque[i]!,
      change: () => {
        const son = bouts[i]!.de(cles[1 - i]!)?.participants[0]?.son ?? null;
        if (lecteurs[i]!.srcObject !== son) lecteurs[i]!.srcObject = son;
      },
      manque: () => undefined,
      sonnerie: () => undefined,
    }),
  );
  const appel = (i: number) => bouts[i]!.de(cles[1 - i]!)!;
  return {
    appeler: (video: boolean) => bouts[0]!.appeler(cles[1], video),
    etat: (i: number) => bouts[i]!.de(cles[1 - i]!)?.etat ?? "aucun",
    sonne: () => bouts[1]!.de(cles[0])?.sonnerie != null,
    decrocher: () => appel(1).decrocher(),
    raccrocher: () => appel(0).quitter(),
    camera: (i: number) => appel(i).basculerCamera(),
    async mesurer(i: number): Promise<Mesure> {
      const r: Mesure = { octetsSon: 0, energie: 0, images: 0, chemin: [] };
      const pc = pcs[i]!.at(-1);
      if (!pc) return r;
      const s = new Map([...(await pc.getStats())] as [string, Record<string, unknown>][]);
      for (const x of s.values()) {
        if (x.type === "inbound-rtp" && x.kind === "audio") [r.octetsSon, r.energie] = [Number(x.bytesReceived), Number(x.totalAudioEnergy)];
        if (x.type === "inbound-rtp" && x.kind === "video") r.images = Number(x.framesDecoded);
        if (x.type === "candidate-pair" && x.nominated && x.state === "succeeded") r.chemin = [x.localCandidateId, x.remoteCandidateId].map((c) => String(s.get(String(c))?.candidateType));
      }
      return r;
    },
    pistes: () => pistes.map((p) => p.readyState),
    connexionsFermees: () => pcs.flat().every((pc) => pc.connectionState === "closed"),
  };
}

export type Banc = ReturnType<typeof ouvrir>;
Object.assign(window, { ouvrirBanc: (relais: Relais, masque: [boolean, boolean]) => Object.assign(window, { banc: ouvrir(relais, masque) }) && undefined });
