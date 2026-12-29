// Conversations à deux sur les boîtes (plan du transport, tâche 10) : deux comptes contre le faux
// serveur des contacts et ses boîtes (faux-serveur.test-helper.ts, faux-boites.test-helper.ts),
// vrai moteur, vrai transport, vrai état de l'appareil (base simulée). Les coupures (décision 29)
// sont faites sans point d'arrêt dans le code servi : écriture d'état retenue, dépôts perdus,
// échos retenus par le faux serveur.
import { afterEach, describe, expect, it, vi } from "vitest";
import { unb64u } from "../engine/pure";
import { chargerMoteurContacts, Conversation } from "../contacts/moteur";
import { boiteDe, compte, etatDe, FauxServeur, hex, JOUR, recharger, rouvrir, type Compte } from "../contacts/faux-serveur.test-helper";
import { COMPTE_DB, effacer } from "../account/persist";
import { loadSalonEngine } from "../salon/engine";
import type { ConvGardee } from "./etat";
import type { Requete, Retenue } from "./faux-boites.test-helper";
import { ABANDON_DEMANDE_MS, INCONNUE_MAX, RETOUR_MAX_MS } from "./conversations";

const M = await chargerMoteurContacts();
vi.setConfig({ testTimeout: 20_000 });
const HEURE = 3_600_000;
const FAUX: Parameters<typeof vi.useFakeTimers>[0] = { toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] };
/** Attente d'une condition ; large, la machine de test pouvant être chargée. */
const attendre = (f: () => void) => vi.waitFor(f, { timeout: 5000 });
const octetsDe = (s: string) => new TextEncoder().encode(s);
const egal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A envoie une demande à B (par pseudo, ou par son QR), B la relève et l'accepte. */
async function lier(a: Compte, b: Compte, qr = false) {
  const f = qr ? await a.c.chercherQr(await b.c.afficherQr()) : await a.c.chercher("bob");
  await a.c.envoyerDemande(f!, "Salut");
  const [r] = await b.c.releverDemandes();
  await b.c.accepter(r!);
}

/** Boîte de la conversation de x avec y : l'acceptée, sinon la première gardée. */
const boite = (x: Compte, y: Compte) => {
  const l = [...x.etat.conversations].filter(([, g]) => egal(g.ikAutre, y.ik()));
  return (l.find(([, g]) => g.accepte) ?? l[0])?.[0];
};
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
  await x.c.messagerie().ecrire(y.ik(), octetsDe(texte), 5);
  await attendre(() => expect(y.recus.filter((t) => t === texte)).toHaveLength(1));
}

const pointDe = (srv: FauxServeur, x: Compte, y: Compte) => srv.boites.boites.get(boite(x, y)!)!.point?.epoque;

/** Page de x fermée (appareil perdu ou onglet tué) : transport, puis état. */
function tuer(x: Compte) {
  x.c.fermer();
  x.etat.fermer();
}

/** Page de x rechargée sous l'horloge simulée (le rechargement attend un tour de minuterie). */
async function rechargerSimule(srv: FauxServeur, x: Compte, pseudo: string): Promise<Compte> {
  const p = recharger(srv, x, pseudo);
  await vi.advanceTimersByTimeAsync(0);
  return p;
}

/** Requête du WebSocket des boîtes retenue par le faux serveur (FauxBoites.retenir). */
const retenir = (srv: FauxServeur, sorte: Requete, mode: Retenue) => srv.boites.retenir(sorte, mode);

const corrompre = (x: Compte) => {
  for (const [k, v] of x.appareil.idb.raw().get("shhdrop-compte")!.get("entries")!) if (String(k).startsWith("messagerie/conv/")) (v as { ct: Uint8Array }).ct[0]! ^= 1;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

  it("qr_verifie_des_deux_cotes : demande par le QR de B, « vérifié » chez B et chez A ; le pseudo que B déclare n'est pas écrit", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob", "introuvable");
    b.declarer("Imposteur");
    await lier(a, b, true);
    expect(contactDe(b, a)!.verifie).toBe(true);
    // Le QR ne porte pas de pseudo : contact sans pseudo, comme une demande non vérifiée chez B.
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "", verifie: true }));
  });

  it("pseudo_de_l_annuaire_garde_chez_A : B déclare un autre pseudo dans son profil, A garde celui de sa recherche", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    b.declarer("Imposteur");
    await lier(a, b);
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob", verifie: false }));
  });

  it("etat_garde_avant_depot_de_la_demande : la conversation « pas encore acceptée » est écrite avant le dépôt de la demande", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    const vus: boolean[] = [];
    const f = srv.net.fetch;
    srv.net.fetch = ((u: string, i: RequestInit) => {
      if (i.method === "POST" && /\/api\/requests\/[^/]+$/.test(new URL(u).pathname)) vus.push([...a.etat.conversations.values()].some((g) => !g.accepte));
      return f(u, i);
    }) as typeof fetch;
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    expect(vus).toEqual([true]);
  });

  it("minuteur_2_et_6_refuses_a_l_envoi : 5 min et 30 jours ne partent plus (Dès lu, 1 h, 1 jour, 7 jours restent) ; rien de gardé ni de déposé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const depots = srv.boites.depots.length;
    for (const m of [2, 6, 0, 7]) await expect(a.c.messagerie().ecrire(b.ik(), octetsDe("refusé"), m as 1)).rejects.toThrow("minuteur_refuse");
    expect([gardee(a, b).envois, srv.boites.depots.length]).toEqual([[], depots]);
    for (const m of [1, 3, 4, 5] as const) await a.c.messagerie().ecrire(b.ik(), octetsDe(`minuteur ${m}`), m);
    await attendre(() => expect(b.recus).toEqual(["minuteur 1", "minuteur 3", "minuteur 4", "minuteur 5"]));
  });

  it("rien_avant_acceptation : A ne dépose rien dans la boîte avant le profil de B, et ne peut pas écrire", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    expect(srv.boites.boites.size).toBe(1);
    await expect(a.c.messagerie().ecrire(b.ik(), octetsDe("trop tôt"), 5)).rejects.toThrow("non_acceptee");
    expect(await b.c.releverDemandes()).toHaveLength(1);
    expect(srv.boites.depots).toEqual([]);
    // Point de l'époque 1 posé par A (retour possible avant même l'acceptation).
    await attendre(() => expect(pointDe(srv, a, b)).toBe(1));
    expect(gardee(a, b)).toMatchObject({ accepte: false, curseur: 0, envois: [] });
    expect(srv.boites.requetes.filter((r) => r === "creer")).toHaveLength(1);
    // Un autre appareil de A ne revient pas dans une demande en cours (son commit externe passerait avant).
    await rouvrir(srv, a, "alice");
    await new Promise((x) => setTimeout(x, 50));
    expect(srv.boites.depots).toEqual([]);
    expect(srv.boites.requetes.filter((r) => r === "creer")).toHaveLength(1);
  });

  it("s_conv_au_coffre_avant_depot : S_conv au coffre de A avant la création de la boîte, au coffre de B avant son premier dépôt", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const vus: string[] = [];
    const depenser = srv.boites.depenser;
    srv.boites.depenser = (j) => (vus.push(`creation ${a.coffre.valeur.conversations?.length}`), depenser(j));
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
    await b.c.messagerie().ecrire(a.ik(), octetsDe("écrit pendant le Commit"), 5);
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
    await a.c.messagerie().ecrire(b.ik(), octetsDe("en attente"), 5);
    expect(gardee(a, b).envois).toMatchObject([{ epoque: 3 }]);
    tuer(a);
    srv.boites.perdreDepots = false;
    // Chaque Commit attendu avant l'heure suivante : fini hors de l'horloge simulée (WebCrypto), il
    // date le prochain d'une heure après lui (CI chargée : un seul Commit en deux heures).
    for (const [i, m] of ["m1", "m2"].entries()) {
      await b.c.messagerie().ecrire(a.ik(), octetsDe(m), 5);
      await vi.advanceTimersByTimeAsync(HEURE + 60_000);
      await attendre(() => expect(epoque(b, a)).toBe(4 + i));
    }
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
  it("retour_apres_trou : B absent, trames effacées par l'âge ; B revient par le point, la conversation reprend ; le message effacé est renvoyé par A", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("perdu dans le trou"), 5);
    srv.boites.purger(boite(a, b)!);
    b = await recharger(srv, b, "bob");
    // Commit externe de B, appliqué par A : époque 3, point reposé.
    await calme(a, b, 3);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(3));
    await dire(a, b, "après le trou");
    await dire(b, a, "de retour");
    // Message de l'époque que le retour de B quitte : rechiffré par A et renvoyé (recents).
    expect(b.recus.filter((t) => t === "perdu dans le trou")).toHaveLength(1);
  });

  it("retour_renvoie_dans_l_ordre : un message déjà remis et un encore en attente, renvoyés par A dans l'ordre où ils ont été écrits", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("premier"), 5);
    await attendre(() => expect(gardee(a, b).envois).toEqual([]));
    srv.boites.perdreDepots = true;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("second"), 5);
    expect(gardee(a, b).envois).toHaveLength(1);
    tuer(a);
    srv.boites.perdreDepots = false;
    srv.boites.purger(boite(a, b)!);
    b = await recharger(srv, b, "bob");
    await attendre(() => expect(epoque(b, a)).toBe(3));
    a = await recharger(srv, a, "alice");
    await attendre(() => expect(b.recus).toHaveLength(2));
    expect(b.recus).toEqual(["premier", "second"]);
  });

  it("trou_point_borne_par_l_epoque_connue : point en retard de deux époques sur celle que B connaît, refusé ; le bon est attendu, puis sert", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const x = srv.boites.boites.get(boite(a, b)!)!;
    const vieux = x.point;
    // Seul B est là : un Commit par heure, chacun attendu avant l'heure suivante.
    tuer(a);
    for (const ep of [3, 4]) {
      await b.c.messagerie().ecrire(a.ik(), octetsDe(`actif ${ep}`), 5);
      await vi.advanceTimersByTimeAsync(HEURE + 60_000);
      await attendre(() => expect([epoque(b, a), x.point!.epoque]).toEqual([ep, ep]));
    }
    tuer(b);
    a = await rechargerSimule(srv, a, "alice");
    // A fait d'abord son Commit en retard : ce qu'il écrit ensuite est de l'époque courante.
    await vi.advanceTimersByTimeAsync(60_000);
    await attendre(() => expect([epoque(a, b), x.point!.epoque, gardee(a, b).envois]).toEqual([5, 5, []]));
    await a.c.messagerie().ecrire(b.ik(), octetsDe("perdu dans le trou"), 5);
    await attendre(() => expect(gardee(a, b).envois).toEqual([]));
    srv.boites.purger(boite(a, b)!);
    const vrai = x.point;
    x.point = vieux;
    b = await rechargerSimule(srv, b, "bob");
    await vi.advanceTimersByTimeAsync(10_000);
    const creees = () => srv.boites.requetes.filter((r) => r === "creer").length;
    expect([creees(), epoque(b, a)]).toEqual([1, 4]);
    x.point = vrai;
    await vi.advanceTimersByTimeAsync(60_000);
    await attendre(() => expect(b.recus.filter((t) => t === "perdu dans le trou")).toHaveLength(1));
    await dire(b, a, "de retour");
    await dire(a, b, "bien");
  });

  it("trou_dernier_point_jamais_pose : tout est effacé par l'âge ; le point d'une époque de retard sert au retour, la conversation reprend", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    tuer(a);
    const pose = retenir(srv, "poser_point", "inconnue");
    await b.c.messagerie().ecrire(a.ik(), octetsDe("actif"), 5);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await attendre(() => expect([epoque(b, a), pointDe(srv, b, a)]).toEqual([3, 2]));
    tuer(b);
    pose.lacher();
    const x = srv.boites.boites.get(boite(b, a)!)!;
    x.trames.set(++x.rang, new Uint8Array(4140));
    srv.boites.purger(boite(b, a)!);
    b = await rechargerSimule(srv, b, "bob");
    await vi.advanceTimersByTimeAsync(500);
    expect(srv.boites.requetes.filter((r) => r === "creer")).toHaveLength(2);
    a = await rechargerSimule(srv, a, "alice");
    await vi.advanceTimersByTimeAsync(60_000);
    await dire(b, a, "de retour");
    await dire(a, b, "bien");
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
    // Au plus le profil est parti ; B est resté à l'époque 1, aucun Commit gardé.
    expect(srv.boites.depots.length).toBeLessThanOrEqual(1);
    expect(epoque(b, a)).toBe(1);
    expect(gardee(b, a).envois.filter((e) => e.clair === null)).toEqual([]);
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

describe("messagerie/conversations : reprises sûres (relecture 1)", () => {
  it("retour_rechiffre_les_envois_en_attente : message de B en attente d'une époque passée, retour par un point plus récent ; rechiffré après le commit externe, lu une fois", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.perdreDepots = true;
    await b.c.messagerie().ecrire(a.ik(), octetsDe("en attente"), 5);
    tuer(b);
    srv.boites.perdreDepots = false;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("pendant l'absence"), 5);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await attendre(() => expect([epoque(a, b), pointDe(srv, a, b)]).toEqual([3, 3]));
    srv.boites.purger(boite(a, b)!);
    b = await rechargerSimule(srv, b, "bob");
    await attendre(() => expect(a.recus.filter((t) => t === "en attente")).toHaveLength(1));
    await calme(a, b, 4);
    await dire(a, b, "reprise");
  });

  it("entree_perdue_rechiffre_ce_qui_a_ete_ecrit_pendant_le_retour : Commit de A passé avant le commit externe de B ; retour par un point plus haut, message de B rechiffré", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("avant le Commit de A"), 5);
    srv.boites.purger(boite(a, b)!);
    // Le point de l'époque 3 de A ne passe pas encore : B reviendra par celui de l'époque 2.
    const pose = retenir(srv, "poser_point", "echec");
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await attendre(() => expect(epoque(a, b)).toBe(3));
    expect(pointDe(srv, a, b)).toBe(2);
    const lecture = retenir(srv, "lire_point", "attente");
    b = await rechargerSimule(srv, b, "bob");
    await attendre(() => expect(lecture.vues).toBe(1));
    const ecrit = b.c.messagerie().ecrire(a.ik(), octetsDe("pendant le retour"), 5);
    lecture.lacher();
    await ecrit;
    // Le Commit de A (rangé avant le commit externe de B) : entrée perdue, nouveau retour au point 3.
    pose.lacher();
    await vi.advanceTimersByTimeAsync(120_000);
    await attendre(() => expect(a.recus.filter((t) => t === "pendant le retour")).toHaveLength(1));
    await calme(a, b, 4);
    await dire(a, b, "après");
    await dire(b, a, "toujours");
  });

  it("coupure_entre_coffre_et_etat_chez_B : acceptée au coffre, page tuée avant l'état ; au rechargement, retour par le point et profil envoyé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    const ecrire = b.etat.ecrire;
    let retenue = false;
    b.etat.ecrire = (x, maj) => {
      if (b.etat.conversations.get(x) === undefined) {
        retenue = true;
        return new Promise(() => undefined);
      }
      return ecrire(x, maj);
    };
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const [r] = await b.c.releverDemandes();
    void b.c.accepter(r!);
    await attendre(() => expect(retenue).toBe(true));
    expect(contactDe(b, a)).toBeDefined();
    tuer(b);
    b = await recharger(srv, b, "bob");
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob" }));
    await dire(a, b, "enfin");
    await dire(b, a, "oui");
  });

  it("coupure_avant_profil : état d'acceptation écrit, page tuée avant le profil ; profil envoyé au rechargement", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    const ecrire = b.etat.ecrire;
    let retenue = false;
    b.etat.ecrire = (x, maj) => {
      const avant = b.etat.conversations.get(x)?.envois.length ?? 0;
      const apres = maj(b.etat.conversations.get(x));
      if (apres.envois.length > avant) {
        retenue = true;
        return new Promise(() => undefined);
      }
      return ecrire(x, () => apres);
    };
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const [r] = await b.c.releverDemandes();
    void b.c.accepter(r!);
    await attendre(() => expect(retenue).toBe(true));
    expect(srv.boites.depots).toEqual([]);
    tuer(b);
    b = await recharger(srv, b, "bob");
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob" }));
    await calme(a, b, 2);
    await dire(a, b, "enfin");
  });

  it("demande_illisible_sans_retour : état de la demande en cours illisible ; rien déposé, pas de commit externe, la demande peut être refaite", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "un");
    tuer(a);
    corrompre(a);
    const lecture = retenir(srv, "lire_point", "attente");
    a = await recharger(srv, a, "alice");
    await new Promise((x) => setTimeout(x, 100));
    expect(lecture.vues).toBe(0);
    lecture.lacher();
    expect(srv.boites.depots).toEqual([]);
    expect(srv.boites.requetes.filter((r) => r === "creer")).toHaveLength(1);
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "deux");
    expect(await b.c.releverDemandes()).toMatchObject([{ message: "deux" }]);
  });

  it("trou_sur_demande_en_cours_sans_retour : acceptation effacée par l'âge pendant l'absence de A ; aucun commit externe de A", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    tuer(a);
    const [r] = await b.c.releverDemandes();
    await b.c.accepter(r!);
    await attendre(() => expect(srv.boites.depots).toHaveLength(2));
    srv.boites.purger(boite(b, a)!);
    a = await recharger(srv, a, "alice");
    await new Promise((x) => setTimeout(x, 100));
    expect(srv.boites.depots).toHaveLength(2);
    expect(srv.boites.requetes.filter((r) => r === "creer")).toHaveLength(1);
    expect(gardee(a, b).accepte).toBe(false);
  });
});

describe("messagerie/conversations : relecture 2", () => {
  it("acceptation_d_une_demande_remplacee : demande 1, rechargement, demande 2, B accepte la 1 ; le coffre de A porte le S_conv de la boîte 1, le retour après un trou passe", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "un");
    const [r1] = await b.c.releverDemandes();
    a = await recharger(srv, a, "alice");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "deux");
    await b.c.accepter(r1!);
    await attendre(() => expect(gardee(a, b).accepte).toBe(true));
    await attendre(() => expect(contactDe(a, b)).toBeDefined());
    const boite1 = boite(a, b)!;
    const s = a.coffre.valeur.conversations!.find((c) => c.ik === hex(b.ik()))!.sConv;
    expect(hex(M.clesBoite(Buffer.from(s, "hex")).boite)).toBe(boite1);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    // A absent, trames effacées par l'âge : retour par le point de la boîte 1.
    tuer(a);
    await b.c.messagerie().ecrire(a.ik(), octetsDe("pendant l'absence"), 5);
    srv.boites.purger(boite1);
    a = await recharger(srv, a, "alice");
    await calme(a, b, 3);
    await dire(a, b, "revenue");
    await dire(b, a, "bien");
  });

  it("message_rechiffre_deja_lu_pas_rendu_deux_fois : accusé perdu, boîte purgée ; le message rechiffré au retour, déjà lu, n'est rendu qu'une fois", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    const S = await loadSalonEngine();
    const enveloppe = S.encoder({ id: crypto.getRandomValues(new Uint8Array(16)), heureMs: Date.now(), regle: 0, message: { k: "texte", x: "une seule fois" } });
    const texte = new TextDecoder().decode(enveloppe);
    srv.boites.perdreAccuses = true;
    await b.c.messagerie().ecrire(a.ik(), enveloppe, 5);
    await attendre(() => expect(a.recus).toContain(texte));
    tuer(b);
    srv.boites.perdreAccuses = false;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("après"), 5);
    srv.boites.purger(boite(a, b)!);
    b = await recharger(srv, b, "bob");
    await calme(a, b, 3);
    await dire(b, a, "suite");
    expect(a.recus.filter((t) => t === texte)).toHaveLength(1);
  });

  it("depot_de_la_demande_sans_reponse : la demande arrive au serveur, la réponse se perd ; S_conv gardé, dépôt refait, B l'accepte, A le voit", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = srv.net.fetch;
    let perdues = 1;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      const r = await f(u, i);
      if (i.method === "POST" && /\/api\/requests\/[^/]+$/.test(new URL(u).pathname) && perdues-- > 0) throw new TypeError("fetch failed");
      return r;
    }) as typeof fetch;
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(2);
    const [r, ...reste] = await b.c.releverDemandes();
    expect(reste).toEqual([]);
    await b.c.accepter(r!);
    await attendre(() => expect(contactDe(a, b)).toMatchObject({ pseudo: "bob" }));
    await dire(a, b, "reçue");
  });

  it("depot_borne_a_cinq_essais : chaque réponse se perd ; cinq dépôts (cinq jetons) au plus, puis reseau ; S_conv et état gardés, la demande reste en cours et B l'accepte", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = srv.net.fetch;
    let depots = 0;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      const r = await f(u, i);
      if (i.method !== "POST" || !/\/api\/requests\/[^/]+$/.test(new URL(u).pathname)) return r;
      depots++;
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const fiche = (await a.c.chercher("bob"))!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const envoi = a.c.envoyerDemande(fiche, "Salut").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    vi.useRealTimers();
    expect(await envoi).toMatchObject({ message: "reseau" });
    expect(depots).toBe(5);
    expect(a.coffre.valeur.conversations?.map((x) => x.ik)).toEqual([hex(b.ik())]);
    expect(gardee(a, b).accepte).toBe(false);
    srv.net.fetch = f;
    const [r] = await b.c.releverDemandes();
    await b.c.accepter(r!);
    const a2 = await recharger(srv, a, "alice");
    await attendre(() => expect(contactDe(a2, b)).toMatchObject({ pseudo: "bob" }));
    await dire(a2, b, "reçue");
  });

  it("refus_net_apres_depot_ambigu : un dépôt peut-être arrivé, puis un refus net ; S_conv gardé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = srv.net.fetch;
    let depots = 0;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      if (i.method !== "POST" || !/\/api\/requests\/[^/]+$/.test(new URL(u).pathname)) return f(u, i);
      if (++depots === 2) return new Response(JSON.stringify({ error: "jeton" }), { status: 403, headers: { "Content-Type": "application/json" } });
      await f(u, i);
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut")).rejects.toThrow("jeton");
    expect(depots).toBe(2);
    expect(a.coffre.valeur.conversations?.map((x) => x.ik)).toEqual([hex(b.ik())]);
  });
});

describe("messagerie/conversations : règles sûres, une par une (relecture 1)", () => {
  it("identite_reecrite_sans_la_cle_du_kp_consomme : après l'acceptation, l'identité gardée n'ouvre plus un second Welcome pour le même KeyPackage", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const avant = [...srv.ficheDe("bob").kps];
    await lier(a, b);
    const apres = srv.ficheDe("bob").kps;
    const [pris] = avant.filter((k) => !apres.includes(k));
    const x = M.identiteNouvelle();
    const idX = M.identiteCompte(x.graine, JOUR);
    const idB = M.importerIdentite(b.etat.appareil.identite!);
    const ouvre = (kp: string) => {
      const { conversation, welcome } = M.creerConversation(idX, unb64u(kp), b.ik());
      conversation.free();
      try {
        M.rejoindreConversation(idB, welcome, x.ik).free();
        return true;
      } catch {
        return false;
      }
    };
    expect([ouvre(pris!), ouvre(apres.find((k, i) => i !== srv.ficheDe("bob").dernier)!)]).toEqual([false, true]);
    x.graine.fill(0);
    idX.free();
    idB.free();
  });

  it("renouvellement_apres_dix_decisions : 20 KeyPackages neufs publiés ; une demande faite sur le lot précédent s'ouvre encore, une sur le lot d'avant non", async () => {
    const srv = new FauxServeur();
    const b = await compte(srv, "bob");
    /** Dix demandes refusées : dix décisions, puis renouvellement. */
    async function dixDecisions(lot: string) {
      for (let i = 0; i < 10; i++) {
        const x = await compte(srv, `envoyeur${lot}${"abcdefghij"[i]}`);
        await x.c.envoyerDemande((await x.c.chercher("bob"))!, "Salut");
        const [r] = await b.c.releverDemandes();
        await b.c.refuser(r!);
        x.c.fermer();
      }
    }
    const lot0 = [...srv.ficheDe("bob").kps];
    // Fiches avec KeyPackage (QR) servies sur le lot 0, demandes envoyées plus tard.
    const c = await compte(srv, "carole");
    const fc = (await c.c.chercherQr(await b.c.afficherQr()))!;
    const e = await compte(srv, "emile");
    const fe = (await e.c.chercherQr(await b.c.afficherQr()))!;
    await dixDecisions("u");
    const lot1 = srv.ficheDe("bob").kps;
    expect(lot1).toHaveLength(20);
    expect(lot1.some((k) => lot0.includes(k))).toBe(false);
    expect(b.etat.appareil).toMatchObject({ kps: [], decisions: 0 });
    await c.c.envoyerDemande(fc, "lot précédent");
    expect(await b.c.releverDemandes()).toMatchObject([{ message: "lot précédent" }]);
    const [rc] = await b.c.releverDemandes();
    await b.c.accepter(rc!);
    await dixDecisions("v");
    await e.c.envoyerDemande(fe, "lot d'avant");
    expect(await b.c.releverDemandes()).toEqual([]);
    await attendre(() => expect(contactDe(c, b)).toBeDefined());
    await dire(c, b, "toujours");
  });

  it("trame_hostile_n_avance_que_le_curseur : trame de 4 140 octets au hasard rangée dans la boîte ; curseur avancé des deux côtés, époque inchangée, la conversation continue", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const rang = srv.boites.injecter(boite(a, b)!, crypto.getRandomValues(new Uint8Array(4140)));
    await attendre(() => expect([gardee(a, b).curseur, gardee(b, a).curseur]).toEqual([rang, rang]));
    expect([epoque(a, b), epoque(b, a)]).toEqual([2, 2]);
    await dire(a, b, "après la trame");
    await dire(b, a, "rien vu");
  });

  it("refus_imprevu_du_moteur_n_avance_que_le_curseur : code hors des refus connus (mls_interne) ; la trame est passée, la boîte n'est pas bloquée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const rang = srv.boites.boites.get(boite(a, b)!)!.rang + 1;
    const vrai = Conversation.prototype.recevoirTrame;
    vi.spyOn(Conversation.prototype, "recevoirTrame").mockImplementation(function (this: Conversation, r: number, t: Uint8Array) {
      if (r === rang && egal(this.ikAutre(), b.ik())) throw new Error("mls_interne");
      return vrai.call(this, r, t);
    });
    await b.c.messagerie().ecrire(a.ik(), octetsDe("perdu"), 5);
    await dire(b, a, "suivant");
    expect(a.recus).not.toContain("perdu");
    // Le message est remis avant l'écriture de son curseur.
    await attendre(() => expect(gardee(a, b).curseur).toBeGreaterThan(rang));
  });

  it("avant_acceptation_rien_que_le_profil : un message qui n'est pas le profil, reçu avant l'acceptation, n'est ni rendu ni pris pour l'acceptation", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const vrai = Conversation.prototype.recevoirTrame;
    vi.spyOn(Conversation.prototype, "recevoirTrame").mockImplementation(function (this: Conversation, r: number, t: Uint8Array) {
      const x = vrai.call(this, r, t);
      return x?.sorte === "message" && egal(this.ikAutre(), b.ik()) ? { sorte: "message", donnees: octetsDe("intrus"), minuteur: 6 } : x;
    });
    await lier(a, b);
    await attendre(() => expect(gardee(a, b).curseur).toBeGreaterThan(0));
    await new Promise((x) => setTimeout(x, 50));
    expect(a.recus).toEqual([]);
    expect(gardee(a, b).accepte).toBe(false);
    expect(contactDe(a, b)).toBeUndefined();
  });

  it("point_renvoye_apres_echec : la pose du point échoue d'abord, puis passe", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const pose = retenir(srv, "poser_point", "echec");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pose.vues).toBeGreaterThanOrEqual(3));
    expect(pointDe(srv, a, b)).toBeUndefined();
    pose.lacher();
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
  });

  it("point_relance_sur_pleine : pose refusée « pleine » (code 2) par le WebSocket, relancée jusqu'à ce que la place revienne", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const pose = retenir(srv, "poser_point", "pleine");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pose.vues).toBeGreaterThanOrEqual(3));
    expect(pointDe(srv, a, b)).toBeUndefined();
    pose.lacher();
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    await dire(a, b, "après");
  });

  it("point_refuse_definitif : boîte inconnue (code 1) à la pose, jamais relancée", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const pose = retenir(srv, "poser_point", "inconnue");
    await a.c.messagerie().ecrire(b.ik(), octetsDe("actif"), 5);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await attendre(() => expect(pose.vues).toBeGreaterThan(0));
    // Un ou deux Commits selon qui voit l'autre d'abord : seule compte la fin.
    await attendre(() => expect(epoque(a, b)).toBeGreaterThan(2));
    await attendre(() => expect([epoque(b, a), gardee(a, b).envois, gardee(b, a).envois]).toEqual([epoque(a, b), [], []]));
    const n = pose.vues;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(pose.vues).toBe(n);
  });

  it("point_refuse_par_le_moteur_au_renvoi : erreur du moteur dans la minuterie du renvoi ; abandonnée, aucune exception perdue", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const pose = retenir(srv, "poser_point", "echec");
    await lier(a, b);
    await calme(a, b, 2);
    const point = vi.spyOn(Conversation.prototype, "point").mockImplementation(() => {
      throw new Error("mls_interne");
    });
    await attendre(() => expect(point).toHaveBeenCalled());
    pose.lacher();
    await new Promise((x) => setTimeout(x, 100));
    await dire(a, b, "toujours là");
  });

  it("remise_refusee_finale : trame refusée ; envoi retiré avec sa copie en clair, « refuse_trame » rendue (aussi après un rechargement), le message suivant passe ; boîte refusée : « refuse_boite » jusqu'au réabonnement réussi", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.refuserTrames = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("refusé"), 5);
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("refuse_trame"));
    expect([gardee(a, b).envois, gardee(a, b).recents].map((l) => l.some((e) => e.id === id))).toEqual([false, false]);
    srv.boites.refuserTrames = false;
    await dire(a, b, "après");
    expect(b.recus).not.toContain("refusé");
    expect(a.c.messagerie().remise(id)).toBe("refuse_trame");
    const x = srv.boites.boites.get(boite(a, b)!)!;
    const lecteurs = new Map(x.lecteurs);
    x.lecteurs.clear();
    srv.boites.couper();
    const id2 = await a.c.messagerie().ecrire(b.ik(), octetsDe("en attente"), 5);
    await attendre(() => expect(a.c.messagerie().remise(id2)).toBe("refuse_boite"));
    for (const [l, c] of lecteurs) x.lecteurs.set(l, c);
    srv.boites.couper();
    await attendre(() => expect(b.recus).toContain("en attente"));
    await attendre(() => expect(a.c.messagerie().remise(id2)).toBe("depose"));
    const a2 = await recharger(srv, a, "alice");
    expect(a2.c.messagerie().remise(id)).toBe("refuse_trame");
  });

  it("budget_atteint_reste_pas_encore_remis : boîte pleine (budget du serveur) ; le message reste « pas encore remis », gardé, et repart quand la place revient", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.pleine = true;
    const avant = srv.boites.depots.length;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("plus tard"), 5);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(a.c.messagerie().remise(id)).toBe("pas_encore_remis");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(a.c.messagerie().remise(id)).toBe("pas_encore_remis");
    expect(gardee(a, b).envois.map((e) => e.id)).toEqual([id]);
    expect(srv.boites.depots).toHaveLength(avant);
    srv.boites.pleine = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await attendre(() => expect(b.recus.filter((t) => t === "plus tard")).toHaveLength(1));
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("depose"));
  });

  it("boite_suspendue : recu rejeté trois fois de suite ; boîte suspendue jusqu'à la prochaine ouverture, nos envois « boite_suspendue », rien de perdu au rechargement", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    let rejets = 0;
    a.avantRecu = async () => {
      rejets++;
      throw new Error("historique");
    };
    await b.c.messagerie().ecrire(a.ik(), octetsDe("plus tard"), 5);
    await vi.waitFor(() => expect(rejets).toBe(3), { timeout: 10_000 });
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("gardé"), 5);
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("boite_suspendue"));
    await new Promise((r) => setTimeout(r, 4000));
    expect(rejets).toBe(3);
    expect(b.recus).not.toContain("gardé");
    a.avantRecu = undefined;
    const a2 = await recharger(srv, a, "alice");
    await attendre(() => expect(a2.recus).toEqual(["plus tard"]));
    await attendre(() => expect(b.recus).toContain("gardé"));
  });
});

describe("messagerie/conversations : revue finale de la branche", () => {
  it("C1 retour_de_l_autre_rechiffre_nos_envois : B hors ligne avec deux messages en attente, A change d'appareil ; au retour de B, chacun arrive une fois", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    srv.boites.perdreDepots = true;
    await b.c.messagerie().ecrire(a.ik(), octetsDe("hors ligne 1"), 5);
    await b.c.messagerie().ecrire(a.ik(), octetsDe("hors ligne 2"), 5);
    tuer(b);
    srv.boites.perdreDepots = false;
    tuer(a);
    a = await rouvrir(srv, a, "alice");
    await attendre(() => expect([epoque(a, b), gardee(a, b).envois]).toEqual([3, []]));
    b = await recharger(srv, b, "bob");
    await attendre(() => expect(a.recus.filter((t) => t.startsWith("hors ligne"))).toEqual(["hors ligne 1", "hors ligne 2"]));
    await calme(a, b, 3);
    await dire(a, b, "nouvel appareil");
    await dire(b, a, "reçu");
    expect(a.recus.filter((t) => t.startsWith("hors ligne"))).toHaveLength(2);
  });

  it("C1 message_depose_avant_le_retour_de_l_autre : B dépose pendant que A lit le point, avant son commit externe ; renvoyé à la nouvelle époque, lu une fois", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    tuer(a);
    const lecture = retenir(srv, "lire_point", "attente");
    a = await rouvrir(srv, a, "alice");
    await attendre(() => expect(lecture.vues).toBe(1));
    await b.c.messagerie().ecrire(a.ik(), octetsDe("pendant le retour de A"), 5);
    await attendre(() => expect(gardee(b, a).envois).toEqual([]));
    lecture.lacher();
    await attendre(() => expect(a.recus).toEqual(["pendant le retour de A"]));
    await calme(a, b, 3);
    await dire(b, a, "ensuite");
    expect(a.recus.filter((t) => t === "pendant le retour de A")).toHaveLength(1);
  });

  it("I2 commit_manque_retour_par_le_point : Commit de B manqué (erreur passagère du moteur) ; au message suivant (époque à venir), A revient par le point et le lit", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    let manquer = true;
    const vrai = Conversation.prototype.recevoirTrame;
    // Rang 1 : profil de B ; rangs suivants : son Commit (décision 18), manqué par A.
    vi.spyOn(Conversation.prototype, "recevoirTrame").mockImplementation(function (this: Conversation, r: number, t: Uint8Array) {
      if (manquer && r >= 2 && egal(this.ikAutre(), b.ik())) throw new Error("mls_interne");
      return vrai.call(this, r, t);
    });
    await lier(a, b);
    await attendre(() => expect([epoque(a, b), epoque(b, a), gardee(b, a).envois]).toEqual([1, 2, []]));
    await attendre(() => expect(gardee(a, b).curseur).toBe(srv.boites.boites.get(boite(a, b)!)!.rang));
    await attendre(() => expect(pointDe(srv, a, b)).toBe(2));
    manquer = false;
    await b.c.messagerie().ecrire(a.ik(), octetsDe("après le Commit manqué"), 5);
    await attendre(() => expect(a.recus).toEqual(["après le Commit manqué"]));
    await calme(a, b, 3);
    await dire(a, b, "revenue");
    await dire(b, a, "bien");
  });

  it("I2 autre_appareil_statut_puis_reprise : un second appareil de A revient par le point ; le premier s'arrête (« autre_appareil »), sans retour ; rouvert, il reprend la conversation et le second s'arrête", async () => {
    const srv = new FauxServeur();
    let a1 = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a1, b);
    await calme(a1, b, 2);
    await attendre(() => expect(pointDe(srv, a1, b)).toBe(2));
    const a2 = await rouvrir(srv, a1, "alice");
    await attendre(() => expect(a1.c.messagerie().statut()).toBe("autre_appareil"));
    // Le commit externe du second n'est pas passé chez le premier : relu à sa réouverture.
    expect(gardee(a1, b).curseur).toBeLessThan(srv.boites.boites.get(boite(a1, b)!)!.rang);
    expect(epoque(a1, b)).toBe(2);
    await dire(b, a2, "vers le second");
    await dire(a2, b, "du second");
    expect(a1.recus).toEqual([]);
    // Rouvert : même lecteur que le second (même clé d'appareil), donc même curseur au serveur ;
    // le premier ne relit pas le commit externe, il voit la trame suivante d'une époque à venir
    // et revient par le point. Le second s'arrête à son tour.
    a1 = await recharger(srv, a1, "alice");
    await dire(b, a1, "vers le premier");
    await attendre(() => expect(a2.c.messagerie().statut()).toBe("autre_appareil"));
    await dire(a1, b, "du premier");
    await dire(b, a1, "encore");
    expect(a2.recus).not.toContain("encore");
  });

  it("I4 recu_avant_le_curseur : le message est remis (recu attendu) avant l'écriture du curseur ; recu rejeté, la trame est relue et remise de nouveau", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const avant = gardee(a, b).curseur;
    const curseurs: number[] = [];
    let echecs = 1;
    a.avantRecu = async () => {
      curseurs.push(gardee(a, b).curseur);
      if (echecs-- > 0) throw new Error("historique");
    };
    await b.c.messagerie().ecrire(a.ik(), octetsDe("au moins une fois"), 5);
    await attendre(() => expect(a.recus).toEqual(["au moins une fois"]));
    expect(curseurs).toEqual([avant, avant]);
    await attendre(() => expect(gardee(a, b).curseur).toBe(avant + 1));
  });

  it("I5 acceptation_d_une_demande_remplacee_apres_deux_rechargements : demande 1, rechargement, demande 2, rechargement, B accepte la 1 ; A la voit", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "un");
    const [r1] = await b.c.releverDemandes();
    a = await recharger(srv, a, "alice");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "deux");
    a = await recharger(srv, a, "alice");
    await b.c.accepter(r1!);
    await attendre(() => expect(contactDe(a, b)).toBeDefined());
    await attendre(() => expect(gardee(a, b).accepte).toBe(true));
    await calme(a, b, 2);
    await dire(a, b, "vue");
    await dire(b, a, "enfin");
  });

  it("T8 deconnexion_ferme_la_messagerie : « Se déconnecter » (effacer la base) ferme la messagerie avant l'état ; statut « fermee », rien ne revient sur le disque", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await effacer(a.appareil.idb);
    expect(a.c.messagerie().statut()).toBe("fermee");
    await b.c.messagerie().ecrire(a.ik(), octetsDe("après la déconnexion"), 5);
    await new Promise((x) => setTimeout(x, 50));
    expect(a.recus).toEqual([]);
    expect(a.appareil.idb.raw().get(COMPTE_DB)?.get("entries")).toBeUndefined();
  });
});

describe("messagerie/conversations : copies en clair effacées à la fin du minuteur", () => {
  /** Copies gardées par x du message `texte` (boîte d'envoi, récents, retenus). */
  const copies = (x: Compte, y: Compte, texte: string) => {
    const g = gardee(x, y);
    return [...g.envois, ...g.recents, ...(g.retenus ?? [])].filter((e) => e.clair !== null && new TextDecoder().decode(e.clair) === texte);
  };

  it("clair_efface_a_l_echeance_1_h : copie remise gardée dans les récents jusqu'à t + 3 599 999 ms, absente à t + 3 600 000, et de l'état relu", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("une heure"), 3);
    const t = gardee(a, b).envois.find((e) => e.id === id)!.depuis;
    await attendre(() => expect([b.recus, gardee(a, b).envois]).toEqual([["une heure"], []]));
    await vi.advanceTimersByTimeAsync(t + 3_599_999 - Date.now());
    expect(gardee(a, b).recents.map((e) => e.id)).toEqual([id]);
    await vi.advanceTimersByTimeAsync(1);
    await attendre(() => expect(gardee(a, b).recents).toEqual([]));
    tuer(a);
    await vi.advanceTimersByTimeAsync(0);
    const relu = await etatDe(a.appareil, []);
    for (const g of relu.conversations.values()) expect([...g.envois, ...g.recents, ...(g.retenus ?? [])].filter((e) => e.clair !== null)).toEqual([]);
  });

  it("des_lu_jamais_dans_recents : un message « Dès lu » n'entre pas dans les récents, ni avant ni après sa remise", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.perdreDepots = true;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("dès lu"), 1);
    expect(gardee(a, b).recents).toEqual([]);
    srv.boites.perdreDepots = false;
    srv.boites.couper();
    await attendre(() => expect(b.recus).toEqual(["dès lu"]));
    expect(gardee(a, b).recents).toEqual([]);
  });

  it("des_lu_quitte_la_boite_d_envoi_a_l_accuse : gardé avant l'accusé, plus aucune copie en clair après", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.perdreDepots = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("dès lu"), 1);
    expect(copies(a, b, "dès lu").map((e) => e.id)).toEqual([id]);
    srv.boites.perdreDepots = false;
    srv.boites.couper();
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("depose"));
    expect(copies(a, b, "dès lu")).toEqual([]);
  });

  it("envoi_non_remis_perd_son_clair_et_garde_ses_trames : à l'échéance, le clair part, les trames restent et sont remises ensuite", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.perdreDepots = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("pas encore remis"), 3);
    const trames = gardee(a, b).envois.find((e) => e.id === id)!.trames;
    await vi.advanceTimersByTimeAsync(HEURE);
    await attendre(() => expect(gardee(a, b).envois.find((e) => e.id === id)).toMatchObject({ clair: null, trames }));
    expect(copies(a, b, "pas encore remis")).toEqual([]);
    srv.boites.perdreDepots = false;
    srv.boites.couper();
    await attendre(() => expect(b.recus).toEqual(["pas encore remis"]));
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("depose"));
  });

  it("envoi_sans_clair_a_rechiffrer_rend_expire : message échu non remis, deux Commits de l'autre ; retiré, remise « expire », jamais déposé", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await calme(a, b, 3);
    srv.boites.perdreDepots = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("expiré"), 3);
    tuer(a);
    srv.boites.perdreDepots = false;
    // Chaque Commit attendu avant l'heure suivante : fini hors de l'horloge simulée (WebCrypto), il
    // date le prochain d'une heure après lui (CI chargée : un seul Commit en deux heures).
    for (const [i, m] of ["m1", "m2"].entries()) {
      await b.c.messagerie().ecrire(a.ik(), octetsDe(m), 5);
      await vi.advanceTimersByTimeAsync(HEURE + 60_000);
      await attendre(() => expect(epoque(b, a)).toBe(4 + i));
    }
    a = await rechargerSimule(srv, a, "alice");
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("expire"));
    expect(gardee(a, b).envois.some((e) => e.id === id)).toBe(false);
    expect(a.recus).toEqual(expect.arrayContaining(["m1", "m2"]));
    // A, actif depuis « expiré », fait son Commit (au plus tard à l'heure suivante).
    await vi.advanceTimersByTimeAsync(HEURE + 60_000);
    await calme(a, b, 6);
    expect(b.recus).not.toContain("expiré");
    // Gardé dans l'état chiffré : toujours « expire » après un rechargement.
    a = await rechargerSimule(srv, a, "alice");
    expect(a.c.messagerie().remise(id)).toBe("expire");
  });

  it("des_lu_hors_des_retenus_apres_l_accuse : retour par le point en cours (écho attendu), « Dès lu » accusé ; plus aucune copie en clair", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("dans le trou"), 5);
    srv.boites.purger(boite(a, b)!);
    srv.boites.sansEcho = true;
    b = await recharger(srv, b, "bob");
    await attendre(() => expect([gardee(b, a).retenus, gardee(b, a).envois]).toEqual([[], []]));
    const id = await b.c.messagerie().ecrire(a.ik(), octetsDe("dès lu"), 1);
    expect(gardee(b, a).retenus!.map((e) => e.id)).toEqual([id]);
    await attendre(() => expect(gardee(b, a).envois).toEqual([]));
    expect(gardee(b, a).retenus).toEqual([]);
    expect(copies(b, a, "dès lu")).toEqual([]);
  });

  it("purge_ratee_refaite : l'écriture de la purge échoue une fois ; refaite après une attente, le clair est effacé", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    // Échéance à l'écart du Commit horaire, qui écrit aussi l'état ; message gardé dans la boîte
    // d'envoi (pas encore remis) : les récents ne gardent que l'époque courante.
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    srv.boites.perdreDepots = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("une heure"), 3);
    const t = gardee(a, b).envois.find((e) => e.id === id)!.depuis;
    // Première écriture après l'échéance (celle de la purge, ou toute autre : elle purge aussi)
    // refusée.
    const ecrire = a.etat.ecrire;
    let apres = 0;
    a.etat.ecrire = (x, maj) => (Date.now() >= t + 3_600_000 && apres++ === 0 ? Promise.reject(new Error("disque")) : ecrire(x, maj));
    await vi.advanceTimersByTimeAsync(t + 3_600_000 - Date.now());
    await attendre(() => expect(apres).toBeGreaterThan(0));
    await vi.advanceTimersByTimeAsync(1000);
    await attendre(() => expect(copies(a, b, "une heure")).toEqual([]));
    expect(apres).toBeGreaterThan(1);
    expect(a.c.messagerie().statut()).toBe("ouverte");
  });

});


describe("messagerie/conversations : retour borné, conversation perdue, demande abandonnée, fermeture propre", () => {
  const lectures = (srv: FauxServeur) => srv.boites.requetes.filter((r) => r === "lire_point").length;

  /** A et B liés, B avec un message jamais remis ; pages fermées, boîte purgée et sans point. */
  async function sansPoint(srv: FauxServeur) {
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    srv.boites.perdreDepots = true;
    const id = await b.c.messagerie().ecrire(a.ik(), octetsDe("jamais remis"), 5);
    tuer(b);
    srv.boites.perdreDepots = false;
    await a.c.messagerie().ecrire(b.ik(), octetsDe("effacé par l'âge"), 5);
    await attendre(() => expect(gardee(a, b).envois).toEqual([]));
    tuer(a);
    const x = boite(a, b)!;
    srv.boites.purger(x);
    srv.boites.boites.get(x)!.point = null;
    return { a, b, id, x };
  }

  it("retour_sans_point_finit_perdue_apres_24h et ecrire_sur_conversation_perdue_rejette_perdue : trou, aucun point ; essais pendant 24 h, puis perdue (gardée), plus abonnée ; un message écrit pendant l'attente est refusé tout de suite", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const { a, b: b0, id, x } = await sansPoint(srv);
    const b = await rechargerSimule(srv, b0, "bob");
    await vi.advanceTimersByTimeAsync(0);
    expect(lectures(srv)).toBe(1);
    const debut = Date.now();
    await vi.waitFor(() => expect(gardee(b, a).retourDepuis).not.toBeNull());
    // Un message n'est gardé nulle part pendant l'attente : refusé tout de suite.
    await expect(b.c.messagerie().ecrire(a.ik(), octetsDe("pendant le retour"), 5)).rejects.toThrow("retour_en_cours");
    await vi.advanceTimersByTimeAsync(RETOUR_MAX_MS - 2 * HEURE);
    expect(gardee(b, a).perdue).toBe(false);
    expect(b.c.messagerie().remise(id)).not.toBe("perdue");
    await vi.advanceTimersByTimeAsync(Math.max(0, debut + RETOUR_MAX_MS + HEURE - Date.now()));
    await attendre(() => expect(gardee(b, a)).toMatchObject({ perdue: true, accepte: true }));
    expect(b.c.messagerie().remise(id)).toBe("perdue");
    await expect(b.c.messagerie().ecrire(a.ik(), octetsDe("après"), 5)).rejects.toThrow("perdue");
    expect(b.c.messagerie().statut()).toBe("ouverte");
    // Plus de lecture du point ni d'abonnement : une trame déposée ensuite n'est pas reçue.
    const n = lectures(srv);
    const curseur = gardee(b, a).curseur;
    srv.boites.injecter(x, new Uint8Array(4140));
    await vi.advanceTimersByTimeAsync(10 * HEURE);
    expect(lectures(srv)).toBe(n);
    expect(gardee(b, a).curseur).toBe(curseur);
    // Gardée : rien ne repart au rechargement.
    const b2 = await rechargerSimule(srv, b, "bob");
    await vi.advanceTimersByTimeAsync(HEURE);
    expect(lectures(srv)).toBe(n);
    expect(b2.c.messagerie().remise(id)).toBe("perdue");
  });

  it("purge_pendant_un_retour : point attendu ; le message « 1 h » en attente perd sa copie en clair à l'échéance", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b0 = await compte(srv, "bob");
    await lier(a, b0);
    await calme(a, b0, 2);
    srv.boites.perdreDepots = true;
    const id = await b0.c.messagerie().ecrire(a.ik(), octetsDe("une heure"), 3);
    tuer(b0);
    srv.boites.perdreDepots = false;
    await a.c.messagerie().ecrire(b0.ik(), octetsDe("effacé par l'âge"), 5);
    await attendre(() => expect(gardee(a, b0).envois).toEqual([]));
    tuer(a);
    srv.boites.purger(boite(a, b0)!);
    srv.boites.boites.get(boite(a, b0)!)!.point = null;
    const b = await rechargerSimule(srv, b0, "bob");
    await vi.waitFor(() => expect(gardee(b, a).retourDepuis).not.toBeNull());
    const envoi = () => gardee(b, a).envois.find((e) => e.id === id)!;
    expect(envoi().clair).not.toBeNull();
    await vi.advanceTimersByTimeAsync(HEURE);
    await attendre(() => expect(envoi()?.clair ?? null).toBeNull());
    expect(gardee(b, a).perdue).toBe(false);
  });

  it("coupure_ne_compte_pas : point illisible faute de réseau pendant plus de 24 h ; jamais perdue, la borne ne part qu'à une vraie réponse", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const { a, b: b0 } = await sansPoint(srv);
    const coupure = retenir(srv, "lire_point", "echec");
    const b = await rechargerSimule(srv, b0, "bob");
    await attendre(() => expect(coupure.vues).toBeGreaterThan(0));
    await vi.advanceTimersByTimeAsync(RETOUR_MAX_MS + 2 * HEURE);
    expect(coupure.vues).toBeGreaterThan(1);
    expect(gardee(b, a)).toMatchObject({ perdue: false, retourDepuis: null });
    coupure.lacher();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await attendre(() => expect(gardee(b, a).retourDepuis).not.toBeNull());
    expect(gardee(b, a).perdue).toBe(false);
  });

  it("retour_borne_survit_au_rechargement : retour commencé, page rechargée à 23 h (puis nouvel appareil sans état) ; perdue peu après les 24 h comptées du premier échec, jamais 24 h après le rechargement", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const { a, b: b0, x } = await sansPoint(srv);
    let b = await rechargerSimule(srv, b0, "bob");
    await attendre(() => expect(gardee(b, a).retourDepuis).not.toBeNull());
    const debut = gardee(b, a).retourDepuis!;
    expect(debut).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(23 * HEURE - (Date.now() - debut));
    b = await rechargerSimule(srv, b, "bob");
    await vi.advanceTimersByTimeAsync(0);
    expect(gardee(b, a)).toMatchObject({ perdue: false, retourDepuis: debut });
    // Sans la borne gardée, le compte repartirait du rechargement : rien avant 47 h.
    for (let i = 0; i < 12 && !gardee(b, a).perdue; i++) await vi.advanceTimersByTimeAsync(HEURE / 2);
    // L'état est chiffré par WebCrypto (vraies tâches, hors de l'horloge simulée) : écriture attendue.
    await attendre(() => expect(gardee(b, a).perdue).toBe(true));
    expect(Date.now() - debut).toBeLessThanOrEqual(RETOUR_MAX_MS + 6 * HEURE);
    // Sans état ici (nouvel appareil) : enregistrement minimal gardé, la borne survit aussi.
    tuer(b);
    const c0 = await rouvrir(srv, b, "bob");
    await attendre(() => expect(c0.etat.conversations.get(x)?.retourDepuis).toBeTypeOf("number"));
    const g = c0.etat.conversations.get(x)!;
    expect(g).toMatchObject({ perdue: false, mls: new Uint8Array(0), profil: true });
    const t0 = g.retourDepuis!;
    await vi.advanceTimersByTimeAsync(23 * HEURE);
    const c1 = await rechargerSimule(srv, c0, "bob");
    await vi.advanceTimersByTimeAsync(0);
    expect(c1.etat.conversations.get(x)!.retourDepuis).toBe(t0);
    for (let i = 0; i < 12 && !c1.etat.conversations.get(x)!.perdue; i++) await vi.advanceTimersByTimeAsync(HEURE / 2);
    await attendre(() => expect(c1.etat.conversations.get(x)!.perdue).toBe(true));
    expect(Date.now() - t0).toBeLessThanOrEqual(RETOUR_MAX_MS + 6 * HEURE);
  });

  it("boite_inconnue_trois_fois_perdue : boîte effacée, nouvel appareil ; 3 lectures « boîte inconnue » de suite, perdue gardée, plus aucune lecture", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const { a, b: b0, x } = await sansPoint(srv);
    srv.boites.boites.delete(x);
    let b = await rouvrir(srv, b0, "bob");
    await vi.advanceTimersByTimeAsync(0);
    await attendre(() => expect(b.etat.conversations.get(x)?.perdue).toBe(true));
    expect(lectures(srv)).toBe(INCONNUE_MAX);
    expect(b.etat.conversations.get(x)).toMatchObject({ ikAutre: a.ik(), accepte: true, envois: [] });
    await expect(b.c.messagerie().ecrire(a.ik(), octetsDe("trop tard"), 5)).rejects.toThrow("perdue");
    b = await rechargerSimule(srv, b, "bob");
    await vi.advanceTimersByTimeAsync(HEURE);
    expect(lectures(srv)).toBe(INCONNUE_MAX);
  });

  it("deux « boîte inconnue » puis « pas de point » : le compte repart de zéro", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const { a, b: b0, x } = await sansPoint(srv);
    const sauve = srv.boites.boites.get(x)!;
    srv.boites.boites.delete(x);
    const b = await rouvrir(srv, b0, "bob");
    await attendre(() => expect(lectures(srv)).toBe(INCONNUE_MAX - 1));
    srv.boites.boites.set(x, sauve);
    await vi.advanceTimersByTimeAsync(HEURE);
    expect(lectures(srv)).toBeGreaterThan(INCONNUE_MAX);
    expect(b.etat.conversations.get(x)?.perdue).toBe(false);
    srv.boites.boites.delete(x);
    const n = lectures(srv);
    for (let i = 0; i < 6 && !b.etat.conversations.get(x)!.perdue; i++) await vi.advanceTimersByTimeAsync(HEURE);
    // Lectures et état chiffrés par WebCrypto (vraies tâches, hors de l'horloge simulée) : attendus.
    await attendre(() => expect(gardee(b, a).perdue).toBe(true));
    expect(lectures(srv) - n).toBe(INCONNUE_MAX);
  });

  it("demande_abandonnee_apres_30_jours : jamais acceptée ; encore là à 29 jours moins une minute, puis S_conv retiré du coffre, état effacé, « abandonnee » ; une nouvelle demande passe", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const x = boite(a, b)!;
    const cree = gardee(a, b).cree;
    expect(a.c.messagerie().sortante(b.ik())).toBe("en_attente");
    tuer(a);
    vi.setSystemTime(cree + ABANDON_DEMANDE_MS - 60_000);
    a = await rechargerSimule(srv, a, "alice");
    expect(a.coffre.valeur.conversations?.map((c) => c.ik)).toEqual([hex(b.ik())]);
    expect(a.c.messagerie().sortante(b.ik())).toBe("en_attente");
    await vi.advanceTimersByTimeAsync(60_000);
    await attendre(() => expect(a.etat.conversations.has(x)).toBe(false));
    expect(a.coffre.valeur.conversations).toEqual([]);
    expect([...a.appareil.idb.raw().get(COMPTE_DB)!.get("entries")!.keys()].filter((k) => String(k).startsWith("messagerie/conv/"))).toEqual([]);
    expect(a.c.messagerie().sortante(b.ik())).toBe("abandonnee");
    expect(a.c.messagerie().avec(b.ik())).toBe(false);
    // Acceptée trop tard (boîte encore là chez le faux serveur) : A n'écoute plus cette boîte.
    const [r] = await b.c.releverDemandes();
    await b.c.accepter(r!);
    await vi.advanceTimersByTimeAsync(1000);
    expect(a.etat.conversations.has(x)).toBe(false);
    expect(contactDe(a, b)).toBeUndefined();
    // Nouvelle demande au même compte.
    a = await rechargerSimule(srv, a, "alice");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Encore");
    expect(a.c.messagerie().sortante(b.ik())).toBe("en_attente");
  });

  it("demande dont la boîte est inconnue à l'abonnement : abandonnée tout de suite, pas perdue", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const x = boite(a, b)!;
    tuer(a);
    srv.boites.boites.delete(x);
    a = await recharger(srv, a, "alice");
    await attendre(() => expect(a.c.messagerie().sortante(b.ik())).toBe("abandonnee"));
    expect(a.etat.conversations.has(x)).toBe(false);
    expect(a.coffre.valeur.conversations).toEqual([]);
    expect(lectures(srv)).toBe(0);
  });

  it("insister_ne_rappelle_pas_apres_fermeture : création de la boîte coupée par le réseau, messagerie fermée pendant l'attente ; aucun nouvel appel, aucun jeton", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    const f = await a.c.chercher("bob");
    const creation = retenir(srv, "creer", "echec");
    const demande = a.c.envoyerDemande(f!, "Salut");
    const fin = expect(demande).rejects.toThrow("fermee");
    await attendre(() => expect(creation.vues).toBe(1));
    const jetons = srv.journal.filter((l) => l === "POST directory/tokens").length;
    a.c.fermer();
    await fin;
    await new Promise((z) => setTimeout(z, 1500));
    expect(creation.vues).toBe(1);
    expect(srv.journal.filter((l) => l === "POST directory/tokens").length).toBe(jetons);
  });

  it("conversation_ajoutee_apres_fermer_liberee : messagerie fermée pendant l'écriture de l'acceptation ; la conversation est libérée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
    const [r] = await b.c.releverDemandes();
    const free = vi.spyOn(Conversation.prototype, "free");
    const ecrire = b.etat.ecrire;
    let lacher!: () => void;
    const porte = new Promise<void>((z) => (lacher = z));
    let tenue = false;
    b.etat.ecrire = async (x, maj) => {
      tenue = true;
      await porte;
      return ecrire(x, maj);
    };
    const accepte = b.c.accepter(r!);
    const fin = expect(accepte).rejects.toThrow();
    await attendre(() => expect(tenue).toBe(true));
    b.c.fermer();
    const avant = new Set(free.mock.contexts);
    lacher();
    await fin;
    expect(free.mock.contexts.filter((c) => !avant.has(c))).toHaveLength(1);
  });
});

describe("messagerie/conversations : règles vues par la personne", () => {
  it("demande_refusee_net_jamais_arrivee : S_conv retiré du coffre, la demande n'est pas montrée « en attente »", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = srv.net.fetch;
    srv.net.fetch = ((u: string, i: RequestInit) =>
      i.method === "POST" && /\/api\/requests\/[^/]+$/.test(new URL(u).pathname)
        ? Promise.resolve(new Response(JSON.stringify({ error: "jeton" }), { status: 403, headers: { "Content-Type": "application/json" } }))
        : f(u, i)) as typeof fetch;
    await expect(a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut")).rejects.toThrow("jeton");
    expect(a.coffre.valeur.conversations ?? []).toEqual([]);
    expect(a.c.messagerie().sortante(b.ik())).toBeNull();
  });

  it("message_echu_au_retour_de_l_autre : jamais arrivé, minuteur fini quand l'autre revient ; dit « expire »", async () => {
    vi.useFakeTimers(FAUX);
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    srv.boites.perdreDepots = true;
    const id = await a.c.messagerie().ecrire(b.ik(), octetsDe("une heure"), 3);
    await vi.advanceTimersByTimeAsync(HEURE + 1000);
    srv.boites.perdreDepots = false;
    corrompre(b);
    await rechargerSimule(srv, b, "bob");
    await attendre(() => expect(a.c.messagerie().remise(id)).toBe("expire"));
  });

  it("autre_appareil_relu_au_rattrapage : conversation reprise ailleurs pendant l'absence ; l'appareil rouvert la reprend, sans s'arrêter", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(a);
    // L'autre appareil s'arrête avant d'acquitter son commit : le serveur le garde pour ce lecteur.
    const x = srv.boites.boites.get(boite(a, b)!)!;
    const lus = new Map(x.lecteurs);
    const effacer = vi.spyOn(x.trames, "delete").mockReturnValue(false);
    const autre = await rouvrir(srv, a, "alice");
    await attendre(() => expect(gardee(autre, b).envois).toEqual([]));
    tuer(autre);
    effacer.mockRestore();
    for (const [l, rang] of lus) x.lecteurs.set(l, rang);
    a = await recharger(srv, a, "alice");
    await dire(a, b, "de retour");
    expect(a.c.messagerie().statut()).toBe("ouverte");
  });

  it("echecs_d_ecriture_espaces : deux échecs, une réussite, deux échecs ; la messagerie reste ouverte", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    const ecrire = a.etat.ecrire;
    let plein = false;
    a.etat.ecrire = (x, maj) => (plein ? Promise.reject(new Error("quota")) : ecrire(x, maj));
    const rater = () => expect(a.c.messagerie().ecrire(b.ik(), octetsDe("raté"), 5)).rejects.toThrow("quota");
    for (let tour = 0; tour < 2; tour++) {
      plein = true;
      await rater();
      await rater();
      plein = false;
      await dire(a, b, `passé ${tour}`);
    }
    expect(a.c.messagerie().statut()).toBe("ouverte");
  });

  it("trou_sans_S_conv_au_coffre : seul le curseur avance ; la connexion commune n'est pas coupée en boucle", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(a);
    await b.c.messagerie().ecrire(a.ik(), octetsDe("effacé par l'âge"), 5);
    await attendre(() => expect(gardee(b, a).envois).toEqual([]));
    srv.boites.purger(boite(b, a)!);
    await a.coffre.ecrire((p) => ({ ...p, conversations: [] }));
    a = await recharger(srv, a, "alice");
    let ouvertures = 0;
    const Ws = globalThis.WebSocket;
    vi.stubGlobal(
      "WebSocket",
      class extends Ws {
        constructor(u: string) {
          super(u);
          ouvertures++;
        }
      },
    );
    await b.c.messagerie().ecrire(a.ik(), octetsDe("suivant"), 5);
    await attendre(() => expect(gardee(a, b).curseur).toBe(srv.boites.boites.get(boite(a, b)!)!.rang));
    await new Promise((x) => setTimeout(x, 1500));
    expect(ouvertures).toBe(0); // aucune reconnexion
  });

  it("retour_commence_puis_message_recu : la conversation marche de nouveau ; la borne de 24 h ne part plus de l'ancien échec", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    await b.etat.ecrire(boite(a, b)!, (g) => ({ ...g!, retourDepuis: 1 }));
    await dire(a, b, "de nouveau là");
    await attendre(() => expect(gardee(b, a).retourDepuis).toBeNull());
  });

  it("epoque_perdue_sans_S_conv_au_coffre : aucun retour possible, seul le curseur avance", async () => {
    const srv = new FauxServeur();
    let a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(a);
    const autre = await rouvrir(srv, a, "alice");
    await dire(b, autre, "vers l'autre appareil");
    tuer(autre);
    await a.coffre.ecrire((p) => ({ ...p, conversations: [] }));
    a = await recharger(srv, a, "alice");
    await b.c.messagerie().ecrire(a.ik(), octetsDe("illisible"), 5);
    await attendre(() => expect(gardee(a, b).curseur).toBe(srv.boites.boites.get(boite(a, b)!)!.rang));
    expect(a.recus).toEqual([]);
  });

  it("arret_pendant_la_lecture_du_point : page fermée avant la réponse ; le délai de 24 h ne commence pas", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let b = await compte(srv, "bob");
    await lier(a, b);
    await calme(a, b, 2);
    tuer(b);
    await a.c.messagerie().ecrire(b.ik(), octetsDe("effacé par l'âge"), 5);
    await attendre(() => expect(gardee(a, b).envois).toEqual([]));
    srv.boites.purger(boite(a, b)!);
    const lecture = retenir(srv, "lire_point", "attente");
    b = await recharger(srv, b, "bob");
    await attendre(() => expect(lecture.vues).toBe(1));
    b.c.fermer();
    await new Promise((x) => setTimeout(x, 100));
    expect(gardee(b, a).retourDepuis).toBeNull();
    lecture.lacher();
  });
});
