// Conversations à deux sur les boîtes (plan du transport, tâche 10) : deux comptes contre le faux
// serveur des contacts et ses boîtes (faux-serveur.test-helper.ts, faux-boites.test-helper.ts),
// vrai moteur, vrai transport, vrai état de l'appareil (base simulée). Les coupures (décision 29)
// sont faites sans point d'arrêt dans le code servi : écriture d'état retenue, dépôts perdus,
// échos retenus par le faux serveur.
import { afterEach, describe, expect, it, vi } from "vitest";
import { chargerMoteurContacts } from "../contacts/moteur";
import { compte, FauxServeur, hex, JOUR, recharger, rouvrir, type Compte } from "../contacts/faux-serveur.test-helper";
import type { ConvGardee } from "./etat";

const M = await chargerMoteurContacts();
vi.setConfig({ testTimeout: 20_000 });
const HEURE = 3_600_000;
/** Attente d'une condition ; large, la machine de test pouvant être chargée. */
const attendre = (f: () => void) => vi.waitFor(f, { timeout: 5000 });
const octetsDe = (s: string) => new TextEncoder().encode(s);
const egal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A envoie une demande à B (par pseudo, ou par son QR), B la relève et l'accepte. */
async function lier(a: Compte, b: Compte, qr = false) {
  const f = qr ? await a.c.chercherQr(b.c.monQr()) : await a.c.chercher("bob");
  await a.c.envoyerDemande(f!, "Salut");
  const [r] = await b.c.releverDemandes();
  await b.c.accepter(r!);
}

const boite = (x: Compte, y: Compte) => [...x.etat.conversations].find(([, g]) => egal(g.ikAutre, y.ik()))?.[0];
const gardee = (x: Compte, y: Compte): ConvGardee => x.etat.conversations.get(boite(x, y)!)!;

/** Époque de la conversation de x avec y, telle qu'elle est gardée. */
function epoque(x: Compte, y: Compte): number {
  const c = M.importerConversation(gardee(x, y).mls);
  try {
    return c.epoque();
  } finally {
    c.free();
  }
}

const contactDe = (x: Compte, y: Compte) => x.coffre.valeur.contacts?.find((c) => c.ik === hex(y.ik()));

/** Les deux à l'époque `ep`, boîtes d'envoi vides. */
async function calme(a: Compte, b: Compte, ep: number) {
  await attendre(() => {
    expect([epoque(a, b), epoque(b, a)]).toEqual([ep, ep]);
    expect([gardee(a, b).envois, gardee(b, a).envois]).toEqual([[], []]);
  });
}

/** Un message de x à y, reçu une fois. */
async function dire(x: Compte, y: Compte, texte: string) {
  await x.c.messagerie().ecrire(y.ik(), octetsDe(texte), 6);
  await attendre(() => expect(y.recus.filter((t) => t === texte)).toHaveLength(1));
}

const pointDe = (srv: FauxServeur, x: Compte, y: Compte) => srv.boites.boites.get(boite(x, y)!)!.point?.epoque;

/** Page de x fermée (appareil perdu ou onglet tué) : transport, puis état. */
function tuer(x: Compte) {
  x.c.fermer();
  x.etat.fermer();
}

afterEach(() => {
  vi.useRealTimers();
});

describe("messagerie/conversations : demande et acceptation", () => {
  it("acceptation_ecrit_le_contact_chez_A : profil de B reçu par la boîte, contact écrit chez A au jour du serveur, conversation acceptée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await attendre(() => expect(contactDe(a, b)).toEqual({ ik: hex(b.ik()), pseudo: "bob", verifie: false, depuis: JOUR }));
    await attendre(() => expect(gardee(a, b).accepte).toBe(true));
    expect(contactDe(b, a)).toMatchObject({ pseudo: "alice", verifie: false });
    await dire(a, b, "bonjour Bob");
    await dire(b, a, "bonjour Alice");
  });

  it("qr_verifie_des_deux_cotes : demande par le QR de B, « vérifié » chez B et chez A", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob", "introuvable");
    await lier(a, b, true);
    expect(contactDe(b, a)!.verifie).toBe(true);
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob", verifie: true }));
  });

  it("rien_avant_acceptation : A ne dépose rien dans la boîte avant le profil de B, et ne peut pas écrire", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    expect(srv.boites.boites.size).toBe(1);
    await expect(a.c.messagerie().ecrire(b.ik(), octetsDe("trop tôt"), 6)).rejects.toThrow("non_acceptee");
    expect(await b.c.releverDemandes()).toHaveLength(1);
    expect(srv.boites.depots).toEqual([]);
    // Point de l'époque 1 posé par A (retour possible avant même l'acceptation).
    await attendre(() => expect(pointDe(srv, a, b)).toBe(1));
    expect(gardee(a, b)).toMatchObject({ accepte: false, curseur: 0, envois: [] });
    expect(srv.boites.requetes.filter((r) => r === "POST boxes")).toHaveLength(1);
    // Un autre appareil de A ne revient pas dans une demande en cours (son commit externe passerait avant).
    await rouvrir(srv, a, "alice");
    await new Promise((x) => setTimeout(x, 50));
    expect(srv.boites.depots).toEqual([]);
    expect(srv.boites.requetes.filter((r) => r.startsWith("POST boxes"))).toHaveLength(1);
  });

  it("s_conv_au_coffre_avant_depot : S_conv au coffre de A avant la création de la boîte, au coffre de B avant son premier dépôt", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const vus: string[] = [];
    const http = srv.boites.http.bind(srv.boites);
    srv.boites.http = (route, init) => {
      if (route === "boxes" && init.body && (JSON.parse(init.body as string) as { jeton?: string }).jeton) vus.push(`creation ${a.coffre.valeur.conversations?.length}`);
      return http(route, init);
    };
    const push = srv.boites.depots.push.bind(srv.boites.depots);
    srv.boites.depots.push = (...x) => (vus.push(`depot ${b.coffre.valeur.conversations?.length}`), push(...x));
    await lier(a, b);
    await calme(a, b, 2);
    expect(vus.slice(0, 2)).toEqual(["creation 1", "depot 1"]);
    // Le S_conv gardé est bien celui de la boîte.
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const c = x.coffre.valeur.conversations!.find((v) => v.ik === hex(y.ik()))!;
      expect(hex(M.clesBoite(Buffer.from(c.sConv, "hex")).boite)).toBe(boite(x, y));
    }
    // Ni S_conv ni le clair d'un message ne partent vers le serveur.
    await dire(a, b, "secret de la gare");
    const corps = srv.corps.join("");
    for (const c of a.coffre.valeur.conversations!) {
      expect(corps).not.toContain(c.sConv);
      expect(corps).not.toContain(Buffer.from(c.sConv, "hex").toString("base64url"));
    }
    expect(srv.sessionsVues.filter((r) => r.startsWith("boxes"))).toEqual([]);
  });

  it("mise_a_jour_apres_acceptation et point_apres_chaque_commit : B dépose son profil puis un Commit ; époque 2 des deux côtés, point de l'époque 2", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    // Profil (une trame) puis Commit (trames de contrôle, d'un bloc).
    expect(srv.boites.depots).toHaveLength(2);
    expect(srv.boites.depots[0]!.trames).toHaveLength(1);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
  });
});

describe("messagerie/conversations : envois et mises à jour", () => {
  it("message_pendant_commit_lu : B écrit avant l'écho de son Commit, A lit le message après le Commit", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    srv.boites.sansEcho = true;
    await lier(a, b);
    await b.c.messagerie().ecrire(a.ik(), octetsDe("écrit pendant le Commit"), 6);
    expect(epoque(b, a)).toBe(1);
    srv.boites.sansEcho = false;
    srv.boites.couper();
    await attendre(() => expect(a.recus).toContain("écrit pendant le Commit"));
    await calme(a, b, 2);
  });

  it("mise_a_jour_horaire_seulement_si_actif : aucun Commit sans message ; après un message, Commit dans l'heure ; point à chaque époque", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    // A a reçu le profil (un message) depuis son dernier Commit : le sien, dans l'heure.
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await calme(a, b, 3);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(3));
    const depots = srv.boites.depots.length;
    await vi.advanceTimersByTimeAsync(3 * HEURE);
    expect(srv.boites.depots).toHaveLength(depots);
    expect(epoque(a, b)).toBe(3);
    await dire(b, a, "actif");
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    // Les deux sont actifs : deux Commits (le perdant refait le sien).
    await calme(a, b, 5);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(5));
  });

  it("mise_a_jour_refaite_si_perdue : deux Commits de la même époque, celui de l'autre passe, le nôtre est refait et passe", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await calme(a, b, 3);
    await dire(a, b, "un");
    await dire(b, a, "deux");
    // Échos retenus : chacun fait son Commit à l'époque 3 sans voir celui de l'autre.
    srv.boites.sansEcho = true;
    const avant = srv.boites.depots.length;
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await attendre(() => expect(srv.boites.depots.length - avant).toBe(2));
    expect([epoque(a, b), epoque(b, a)]).toEqual([3, 3]);
    srv.boites.sansEcho = false;
    srv.boites.couper();
    await vi.advanceTimersByTimeAsync(60_000);
    // Le premier passe ; l'autre, abandonné, est refait à l'époque 4.
    await calme(a, b, 5);
    expect(srv.boites.depots.length - avant).toBe(3);
    await dire(a, b, "trois");
    await dire(b, a, "quatre");
  });

  it("rechiffre_apres_deux_commits : message de A non déposé, B fait deux Commits, A revient : rechiffré, lu une fois", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await calme(a, b, 3);
    srv.boites.perdreDepots = true;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("en attente"), 6);
    expect(gardee(a, b).envois).toMatchObject([{ epoque: 3 }]);
    tuer(a);
    srv.boites.perdreDepots = false;
    for (const m of ["m1", "m2"]) {
      await b.c.messagerie().ecrire(a.ik(), octetsDe(m), 6);
      await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    }
    await attendre(() => expect(epoque(b, a)).toBe(5));
    const p = recharger(srv, a, "alice");
    await vi.advanceTimersByTimeAsync(0);
    a = await p;
    await attendre(() => expect(b.recus.filter((t) => t === "en attente")).toHaveLength(1));
    expect(a.recus).toEqual(expect.arrayContaining(["m1", "m2"]));
    // A, actif depuis son dernier Commit (« en attente »), fait aussi le sien.
    await calme(a, b, 6);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(b.recus.filter((t) => t === "en attente")).toHaveLength(1);
  });

  it("contacts_apres_rechargement_continuent : pages rechargées des deux côtés, la conversation continue ; plus de redemande", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    a = await recharger(srv, a, "alice");
    b = await recharger(srv, b, "bob");
    await dire(a, b, "après rechargement");
    await dire(b, a, "toujours là");
    await expect(a.c.envoyerDemande((await a.c.chercher("bob"))!, "")).rejects.toThrow("deja_demande");
  });
});

describe("messagerie/conversations : retours par le point de reprise", () => {
  it("retour_apres_trou : B absent, trames effacées par l'âge ; B revient par le point, la conversation reprend", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("perdu dans le trou"), 6);
    srv.boites.purger(boite(a, b)!);
    b = await recharger(srv, b, "bob");
    // Commit externe de B, appliqué par A : époque 3, point reposé.
    await calme(a, b, 3);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(3));
    await dire(a, b, "après le trou");
    await dire(b, a, "de retour");
    expect(b.recus).not.toContain("perdu dans le trou");
  });

  it("retour_sans_etat : base de B vidée (nouvel appareil), coffre gardé ; même identité d'appareil, la conversation reprend", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const appareil = b.coffre.valeur.appareil;
    expect(appareil).toMatch(/^[0-9a-f]+$/);
    tuer(b);
    b = await rouvrir(srv, b, "bob");
    expect(b.coffre.valeur.appareil).toBe(appareil);
    await calme(a, b, 3);
    await dire(a, b, "nouvel appareil");
    await dire(b, a, "bien reçu");
  });

  it("état illisible : la conversation revient par le point", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    for (const [k, v] of b.appareil.idb.raw().get("shhdrop-compte")!.get("entries")!) if (String(k).startsWith("messagerie/conv/")) (v as { ct: Uint8Array }).ct[0]! ^= 1;
    b = await recharger(srv, b, "bob");
    await calme(a, b, 3);
    await dire(b, a, "revenu");
  });
});

describe("messagerie/conversations : coupures (décision 29)", () => {
  it("coupure_avant_ecriture : page de B tuée après mettreAJour, avant l'écriture de l'état ; le Commit n'est pas parti, reprise à la même époque, nouveau Commit", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    const ecrire = b.etat.ecrire;
    let retenue = false;
    // L'écriture qui ajoute un Commit à la boîte d'envoi ne se fait jamais (page tuée).
    b.etat.ecrire = (x, maj) => {
      const avant = b.etat.conversations.get(x)?.envois.length ?? 0;
      const apres = maj(b.etat.conversations.get(x));
      if (apres.envois.length > avant && apres.envois.at(-1)!.clair === null) {
        retenue = true;
        return new Promise(() => undefined);
      }
      return ecrire(x, () => apres);
    };
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const [r] = await b.c.releverDemandes();
    void b.c.accepter(r!);
    await attendre(() => expect(retenue).toBe(true));
    await new Promise((x) => setTimeout(x, 50));
    // Au plus le profil est parti ; B est resté à l'époque 1, son profil gardé.
    expect(srv.boites.depots.length).toBeLessThanOrEqual(1);
    expect(epoque(b, a)).toBe(1);
    expect(gardee(b, a).envois.map((e) => e.clair === null)).toEqual([false]);
    tuer(b);
    b = await recharger(srv, b, "bob");
    await calme(a, b, 2);
    expect(srv.boites.depots).toHaveLength(2);
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob" }));
    await dire(a, b, "après la coupure");
  });

  it("coupure_apres_accuse_avant_fusion : Commit de B accusé, page tuée avant son écho ; relu par le flux, fusionné à la reprise", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    srv.boites.sansEcho = true;
    await lier(a, b);
    await attendre(() => expect(gardee(b, a).envois).toEqual([]));
    expect(srv.boites.depots).toHaveLength(2);
    expect(epoque(b, a)).toBe(1);
    tuer(b);
    srv.boites.sansEcho = false;
    b = await recharger(srv, b, "bob");
    srv.boites.couper();
    await attendre(() => expect([epoque(a, b), epoque(b, a)]).toEqual([2, 2]));
    // Aucun nouveau Commit : celui d'avant la coupure a été fusionné.
    expect(srv.boites.depots).toHaveLength(2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    await dire(a, b, "fusionné");
    await dire(b, a, "oui");
  });
});
