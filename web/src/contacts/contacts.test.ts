// Flux des contacts contre un faux serveur (faux-serveur.test-helper.ts : mêmes routes et formes que
// handlers_annuaire.go et les boîtes). Un journal commun range les écritures de coffre et les
// requêtes, dans l'ordre.
import { describe, expect, it, vi } from "vitest";
import { b64u, unb64u } from "../engine/pure";
import { ouvrirContacts } from "./contacts";
import { boiteDe, compte, etatDe, fauxCoffre, FauxServeur, hex, JOUR, jsonDe, MAINTENANT, nouvelAppareil, onglet, page, recharger, rouvrir, type Bytes, type Compte } from "./faux-serveur.test-helper";

describe("inscription à l'annuaire", () => {
  it("identité, boîte et QR écrits au coffre avant toute requête ; certificat au jour du serveur ; 20 KeyPackages", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    // Identité, puis trousseau des clés de demandes, gardés avant la publication.
    expect(srv.journal.slice(0, 3)).toEqual(["coffre", "coffre", "PUT directory/entry"]);
    const v = a.coffre.valeur;
    expect(v.demandes).toMatch(/^0101[0-9a-f]{80}$/);
    expect(v.identite).toMatch(/^[0-9a-f]{64}$/);
    expect(v.boite).toMatch(/^[0-9a-f]{64}$/);
    expect(v.qr).toMatch(/^[0-9a-f]{32}$/);
    expect(v.entree).toMatch(/^[0-9a-f]+$/);
    const f = srv.ficheDe("alice");
    expect(f.kps).toHaveLength(20);
    expect(f.dernier).toBe(0);
    // Certificat dans la credential : ik ‖ appareil ‖ jour (u32 BE), jour du serveur (2031).
    const kp = Buffer.from(unb64u(f.kps[1]!));
    const i = kp.indexOf(Buffer.from(unb64u(f.ik)));
    expect(kp.readUInt32BE(i + 64)).toBe(JOUR);
    expect(JOUR).not.toBe(Math.floor(Date.now() / 86_400_000));
    // Rien de secret ne part : ni la graine, ni le secret du QR.
    const tout = srv.corps.join("");
    for (const s of [v.identite!, v.qr!, v.demandes!.slice(4, 68)]) {
      expect(tout).not.toContain(s);
      expect(tout).not.toContain(b64u(Buffer.from(s, "hex") as unknown as Bytes));
    }
    // Une seconde inscription garde la même identité.
    await a.c.inscrireAnnuaire("introuvable");
    expect(a.coffre.valeur.identite).toBe(v.identite);
  });
});

describe("clé de demandes tournante", () => {
  const JOUR_MS = 86_400_000;
  const horloge = (t: number) => vi.spyOn(Date, "now").mockReturnValue(t);

  it("clé du jour de l'appareil ; neuve au 7e jour, gardée au coffre avant d'être publiée ; l'ancienne ouvre encore 31 jours, plus après", async () => {
    const t0 = Date.now();
    const auj = Math.floor(t0 / JOUR_MS);
    const h = horloge(t0);
    try {
      const srv = new FauxServeur();
      const a = await compte(srv, "alice");
      const b = await compte(srv, "bob");
      const cle0 = srv.ficheDe("bob").cle;
      expect(srv.ficheDe("bob").jourCle).toBe(auj);
      const t1 = b.coffre.valeur.demandes!;
      // Avant 7 jours : rien ne change, aucune écriture de coffre pour le trousseau.
      h.mockReturnValue(t0 + 6 * JOUR_MS);
      let n = srv.journal.length;
      await b.c.inscrireAnnuaire("trouvable");
      expect(srv.journal.slice(n, n + 1)).toEqual(["PUT directory/entry"]);
      expect([srv.ficheDe("bob").cle, b.coffre.valeur.demandes]).toEqual([cle0, t1]);
      // Demande d'Alice scellée pour la clé courante de Bob, laissée dans sa boîte.
      await a.c.envoyerDemande((await a.c.chercher("bob"))!, "Salut");
      // 7e jour : clé neuve ; publication perdue : le trousseau du coffre la porte déjà, non publiée.
      h.mockReturnValue(t0 + 7 * JOUR_MS);
      const vrai = srv.net.fetch;
      srv.net.fetch = ((u: string, i: RequestInit) => (u.endsWith("/directory/entry") ? Promise.reject(new Error("reseau")) : vrai(u, i))) as typeof fetch;
      n = srv.journal.length;
      await expect(b.c.inscrireAnnuaire("trouvable")).rejects.toThrow("reseau");
      srv.net.fetch = vrai;
      expect(srv.journal.slice(n)).toEqual(["coffre"]);
      const t2 = b.coffre.valeur.demandes!;
      expect(t2).toMatch(/^0102/);
      expect(srv.ficheDe("bob").cle).toBe(cle0);
      // Publiée à l'essai suivant, sans autre clé neuve ; puis notée publiée au coffre.
      await b.c.inscrireAnnuaire("trouvable");
      expect(srv.ficheDe("bob").cle).not.toBe(cle0);
      expect(srv.ficheDe("bob").jourCle).toBe(auj + 7);
      expect(b.coffre.valeur.demandes!.slice(0, 84)).toBe(t2.slice(0, 84));
      expect(b.coffre.valeur.demandes).not.toBe(t2);
      // La demande scellée pour l'ancienne clé s'ouvre encore 31 jours après.
      h.mockReturnValue(t0 + 38 * JOUR_MS);
      await b.c.inscrireAnnuaire("trouvable");
      const [r] = await b.c.releverDemandes();
      expect(r).toMatchObject({ message: "Salut" });
      expect(r!.ik).toEqual(a.ik());
      // Au-delà, l'ancienne clé est effacée du coffre : il n'en reste que deux (celle du 35e jour et la neuve).
      h.mockReturnValue(t0 + 39 * JOUR_MS);
      await b.c.inscrireAnnuaire("trouvable");
      expect(b.coffre.valeur.demandes).not.toContain(t1.slice(4, 68));
    } finally {
      h.mockRestore();
    }
  });

  it("clé trop vieille, d'un autre jour que le certificat, ou datée de l'avenir : rien n'est scellé ni déposé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    const f = (await a.c.chercher("bob"))!;
    const auj = Math.floor(Date.now() / JOUR_MS);
    expect(f.jourCle).toBe(auj);
    await expect(a.c.envoyerDemande({ ...f, jourCle: auj - 1 }, "")).rejects.toThrow("cle_demandes_invalide");
    const h = horloge(Date.now() + 32 * JOUR_MS);
    try {
      await expect(a.c.envoyerDemande(f, "")).rejects.toThrow("cle_demandes_perimee");
      h.mockReturnValue(Date.now() - 34 * JOUR_MS);
      await expect(a.c.envoyerDemande(f, "")).rejects.toThrow("cle_demandes_perimee");
    } finally {
      h.mockRestore();
    }
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("jour_cle absent ou hors domaine dans la réponse : reponse_invalide", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    const vrai = srv.net.fetch;
    for (const j of [undefined, -1, 1.5, 2 ** 32, "20000"]) {
      srv.net.fetch = (async (u: string, i: RequestInit) => {
        const r = await vrai(u, i);
        return u.endsWith("/directory/search") ? new Response(JSON.stringify({ ...((await r.json()) as object), jour_cle: j }), { status: r.status, headers: r.headers }) : r;
      }) as typeof fetch;
      await expect(a.c.chercher("bob"), String(j)).rejects.toThrow("reponse_invalide");
    }
  });
});

describe("recherche", () => {
  it("« trouvable » trouvé, quelle que soit la casse ; « introuvable » : comme un nom qui n'existe pas", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    await compte(srv, "chloe", "introuvable");
    expect((await a.c.chercher("Bob"))?.ik).toEqual(unb64u(srv.ficheDe("bob").ik));
    expect(await a.c.chercher("chloe")).toBeNull();
    expect(await a.c.chercher("personne")).toBeNull();
  });

  it("recherche sans session ; jetons émis avec la session seulement", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await a.c.chercher("alice");
    expect(new Set(srv.sessionsVues)).toEqual(new Set(["directory/entry", "directory/keypackages", "directory/tokens"]));
  });

  it("clé de jetons mal signée : refusée, aucun jeton demandé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    srv.sigFausse = true;
    await expect(a.c.chercher("alice")).rejects.toThrow("cle_jetons_invalide");
    expect(srv.journal).not.toContain("POST directory/tokens");
  });

  it("réserve vide, recherches simultanées : un seul remplissage", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await Promise.all([a.c.chercher("alice"), a.c.chercher("alice"), a.c.chercher("alice")]);
    expect(srv.journal.filter((x) => x === "POST directory/tokens")).toHaveLength(1);
  });

  it("une_recherche_complete_un_jeton : frappe de 8 caractères, suggestions comprises, puis le pseudo exact", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "albertus");
    const avant = srv.depenses.size;
    for (let i = 3; i <= 8; i++) expect(await a.c.suggerer("albertus".slice(0, i))).toEqual(["albertus"]);
    expect((await a.c.chercher("albertus"))?.ik).toEqual(unb64u(srv.ficheDe("albertus").ik));
    expect(srv.depenses.size - avant).toBe(1);
    expect(srv.journal.filter((x) => x === "POST directory/window")).toHaveLength(1);
    // La fiche ne porte pas de KeyPackage : aucun n'est pris.
    expect(srv.ficheDe("albertus").kps).toHaveLength(20);
  });

  it("fenetre_expiree_rouverte_sans_erreur : la frappe suivante ouvre une autre fenêtre avec un nouveau jeton", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "albert");
    expect(await a.c.suggerer("alb")).toEqual(["albert"]);
    const avant = srv.depenses.size;
    srv.maintenant += 120_000;
    expect(await a.c.suggerer("albe")).toEqual(["albert"]);
    expect(await a.c.chercher("albert")).not.toBeNull();
    expect(srv.depenses.size - avant).toBe(1);
    // Épuisée (10 recherches) : de même.
    for (let i = 0; i < 10; i++) await a.c.chercher("albert");
    expect(srv.depenses.size - avant).toBe(2);
  });

  it("suggestions : 300 ms après la frappe, une requête par rafale, rien sous 3 caractères", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "albert");
    const compter = () => srv.journal.filter((x) => x === "POST directory/suggest").length;
    expect(await a.c.suggerer("al")).toEqual([]);
    const alb = a.c.suggerer("alb");
    await new Promise((r) => setTimeout(r, 100));
    const [x, y] = await Promise.all([alb, a.c.suggerer("albe")]);
    expect(x).toBeNull();
    expect(y).toEqual(["albert"]);
    expect(compter()).toBe(1);
  });

  it("suggestions : réponse arrivée après une frappe plus récente : écartée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "albert");
    const vrai = srv.net.fetch;
    let liberer = () => undefined as void;
    const lente = new Promise<void>((r) => (liberer = r));
    let partie = false;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      if (u.endsWith("/directory/suggest") && !partie) {
        partie = true;
        await lente;
      }
      return vrai(u, i);
    }) as typeof fetch;
    const alb = a.c.suggerer("alb");
    await vi.waitFor(() => expect(partie).toBe(true));
    expect(await a.c.suggerer("albe")).toEqual(["albert"]);
    liberer();
    expect(await alb).toBeNull();
  });

  it("jetons périmés à minuit : la recherche suivante en prend de neufs, sans erreur", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    await a.c.chercher("bob");
    srv.maintenant += 120_000; // fenêtre échue
    const vrai = srv.net.fetch;
    let refus = 0;
    srv.net.fetch = (async (u: string, i: RequestInit) => (u.endsWith("/directory/window") && refus++ === 0 ? new Response('{"error":"jeton"}', { status: 403 }) : vrai(u, i))) as typeof fetch;
    expect(await a.c.chercher("bob")).not.toBeNull();
    expect(refus).toBe(2);
  });

  it("serveur figé : la recherche ne tourne pas sans limite de temps", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    let signal: AbortSignal | null | undefined;
    const vrai = srv.net.fetch;
    srv.net.fetch = (async (u: string, i: RequestInit) => ((signal = i.signal), vrai(u, i))) as never;
    await a.c.chercher("bob");
    expect(signal).toBeDefined();
  });
});

const octetsDe = (s: string) => new TextEncoder().encode(s);

/** A voit l'acceptation de B (profil reçu par la boîte), puis un message passe dans chaque sens. */
async function parler(a: Compte, b: Compte, n = 0) {
  await vi.waitFor(() => expect(a.coffre.valeur.contacts?.map((c) => c.ik)).toContain(hex(b.ik())));
  await b.c.messagerie().ecrire(a.ik(), octetsDe(`bonjour ${n}`), 5);
  await a.c.messagerie().ecrire(b.ik(), octetsDe(`salut ${n}`), 5);
  await vi.waitFor(() => {
    expect(a.recus).toContain(`bonjour ${n}`);
    expect(b.recus).toContain(`salut ${n}`);
  });
}

/** A trouve B par pseudo et lui envoie une demande ; B relève. */
async function demander(srv: FauxServeur, a: Compte, pseudoB: string, b: Compte, message = "Salut") {
  await a.c.envoyerDemande((await a.c.chercher(pseudoB))!, message);
  return b.c.releverDemandes();
}

describe("demande, relève et décisions", () => {
  it("acceptée : coffre écrit avant l'accusé, contact au jour du serveur, conversation prouvée dans les deux sens, même code de sécurité", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r, ...reste] = await demander(srv, a, "bob", b, "  Salut Bob  ");
    expect(reste).toEqual([]);
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: "alice", message: "Salut Bob", qr: false });
    expect(r!.ik).toEqual(a.ik());
    const avant = srv.journal.length;
    await b.c.accepter(r!);
    // Coffre et état de B avant l'accusé ; le coffre de A suit (profil de B reçu par la boîte).
    expect(srv.journal.slice(avant, avant + 2)).toEqual(["coffre", "etat"]);
    expect(srv.journal.indexOf("POST requests/B/ack", avant)).toBeGreaterThan(avant + 1);
    expect(b.coffre.valeur.contacts).toEqual([{ ik: hex(a.ik()), pseudo: "alice", verifie: false, depuis: JOUR }]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
    await parler(a, b);
    expect(a.c.codeSecurite(b.ik())).toBe(b.c.codeSecurite(a.ik()));
    expect(() => a.c.codeSecurite(a.ik())).toThrow("meme_compte");
    await expect(a.c.envoyerDemande((await a.c.chercher("alice"))!, "")).rejects.toThrow("meme_compte");
    await expect(b.c.envoyerDemande((await b.c.chercher("alice"))!, "")).rejects.toThrow("deja_demande");
    // Rien de la demande en clair chez le serveur.
    expect(srv.corps.join("")).not.toContain("Salut Bob");
  });

  it("refusée puis redemandée : « seconde » ; bloquée : la suivante est jetée sans réponse", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r1] = await demander(srv, a, "bob", b);
    const avant = srv.journal.length;
    await b.c.refuser(r1!);
    expect(srv.journal.slice(avant)).toEqual(["coffre", "etat", "POST requests/B/ack"]);
    expect(b.coffre.valeur.refuses).toEqual([hex(a.ik())]);
    // Une demande en cours par contact et par page : la suivante vient de la page rechargée, sur
    // le même appareil.
    await expect(demander(srv, a, "bob", b)).rejects.toThrow("deja_demande");
    const a2 = await recharger(srv, a, "alice");
    const [r2] = await demander(srv, a2, "bob", b);
    expect(r2!.sorte).toBe("seconde");
    await b.c.bloquer(r2!);
    expect(b.coffre.valeur).toMatchObject({ bloques: [hex(a.ik())], refuses: [] });
    expect(await demander(srv, await recharger(srv, a2, "alice"), "bob", b)).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("dépôt copié par le serveur : reconnu (empreinte), jeté, un seul contact ; une copie relevée plus tard : déjà contact", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    // KeyPackage de dernier recours seul : OpenMLS le garde, la copie s'ouvrirait de nouveau.
    const f = srv.ficheDe("bob");
    f.kps = [f.kps[0]!];
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    srv.copier(boiteDe(srv, "bob"));
    const l = await b.c.releverDemandes();
    expect(l).toHaveLength(1);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    expect(await b.c.releverDemandes()).toEqual(l);
    srv.copier(boiteDe(srv, "bob"));
    await b.c.accepter(l[0]!);
    // Autre session de B (empreintes oubliées) : la copie restante vient d'un contact.
    expect(await (await rouvrir(srv, b, "bob")).c.releverDemandes()).toEqual([]);
    expect(b.coffre.valeur.contacts).toHaveLength(1);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("deux demandes du même compte : seconde refusée sur l'appareil ; d'un autre appareil, seule la plus récente reste, acceptée, conversation dans les deux sens", async () => {
    const srv = new FauxServeur();
    const a1 = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await a1.c.envoyerDemande((await a1.c.chercher("bob"))!, "un");
    await expect(a1.c.envoyerDemande((await a1.c.chercher("bob"))!, "deux")).rejects.toThrow("deja_demande");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    expect(await b.c.releverDemandes()).toMatchObject([{ message: "un" }]);
    const a2 = await rouvrir(srv, a1, "alice");
    await a2.c.envoyerDemande((await a2.c.chercher("bob"))!, "trois");
    const l = await b.c.releverDemandes();
    expect(l).toMatchObject([{ message: "trois", sorte: "nouvelle" }]);
    expect(srv.depots.get(boiteDe(srv, "bob"))!.map((x) => x.n)).toEqual([l[0]!.n]);
    await b.c.accepter(l[0]!);
    expect(await b.c.releverDemandes()).toEqual([]);
    await parler(a2, b);
  });

  for (const premier of ["petite", "grande"] as const)
    it(`demandes_croisees (relève d'abord chez la ${premier} ik) : la demande de la plus petite ik gagne, acceptée seule en face ; une seule conversation, dans les deux sens`, async () => {
      const srv = new FauxServeur();
      const x = await compte(srv, "alice");
      const y = await compte(srv, "bob");
      const [p, g] = hex(x.ik()) < hex(y.ik()) ? [x, y] : [y, x];
      const nom = (c: Compte) => (c === x ? "alice" : "bob");
      await p.c.envoyerDemande((await p.c.chercher(nom(g)))!, "de la petite");
      await g.c.envoyerDemande((await g.c.chercher(nom(p)))!, "de la grande");
      const releves = premier === "petite" ? [p, g] : [g, p];
      for (const c of releves) expect(await c.c.releverDemandes()).toEqual([]);
      expect(srv.depots.get(boiteDe(srv, nom(p)))).toEqual([]);
      expect(srv.depots.get(boiteDe(srv, nom(g)))).toEqual([]);
      await parler(p, g, 1);
      await vi.waitFor(() => expect(g.coffre.valeur.contacts?.map((c) => c.ik)).toEqual([hex(p.ik())]));
      expect(p.coffre.valeur.conversations).toEqual(g.coffre.valeur.conversations?.map((c) => ({ ...c, ik: hex(g.ik()) })));
      expect(g.c.messagerie().sortante(p.ik())).toBeNull();
    });

  it("demande croisée dont l'acceptation échoue (coffre) : acceptée seule au relevé suivant, jamais montrée", async () => {
    const srv = new FauxServeur();
    const x = await compte(srv, "alice");
    const y = await compte(srv, "bob");
    const [p, g] = hex(x.ik()) < hex(y.ik()) ? [x, y] : [y, x];
    const nom = (c: Compte) => (c === x ? "alice" : "bob");
    await p.c.envoyerDemande((await p.c.chercher(nom(g)))!, "de la petite");
    await g.c.envoyerDemande((await g.c.chercher(nom(p)))!, "de la grande");
    const ecrire = g.coffre.ecrire;
    g.coffre.ecrire = async () => Promise.reject(new Error("reseau"));
    await expect(g.c.releverDemandes()).rejects.toThrow("reseau");
    g.coffre.ecrire = ecrire;
    expect(await g.c.releverDemandes()).toEqual([]);
    expect(g.coffre.valeur.contacts?.map((c) => c.ik)).toEqual([hex(p.ik())]);
    expect(g.c.messagerie().sortante(p.ik())).toBeNull();
  });

  it("double clic : deux envois simultanés vers le même compte, un seul dépôt, la seconde refusée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = (await a.c.chercher("bob"))!;
    const r = await Promise.allSettled([a.c.envoyerDemande(f, "x"), a.c.envoyerDemande(f, "y")]);
    expect(r.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
    expect((r[1] as PromiseRejectedResult).reason).toEqual(new Error("deja_demande"));
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    const [d] = await b.c.releverDemandes();
    await b.c.accepter(d!);
    await parler(a, b);
  });

  it("demande du même compte pendant une décision : ni montrée ni acquittée, puis jetée (déjà contact)", async () => {
    const srv = new FauxServeur();
    const a1 = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r] = await demander(srv, a1, "bob", b);
    const ecrire = b.coffre.ecrire.bind(b.coffre);
    let lacher!: () => void;
    b.coffre.ecrire = async (p) => {
      await new Promise<void>((x) => (lacher = x));
      return ecrire(p);
    };
    const acceptee = b.c.accepter(r!);
    await expect(b.c.accepter(r!)).rejects.toThrow("demande_inconnue");
    const a2 = await rouvrir(srv, a1, "alice");
    await a2.c.envoyerDemande((await a2.c.chercher("bob"))!, "encore");
    expect(await b.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(2);
    b.coffre.ecrire = ecrire;
    lacher();
    await acceptee;
    expect(await b.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
    expect(b.coffre.valeur.contacts).toHaveLength(1);
    await parler(a1, b);
  });

  it("âge de l'entrée jugé au jour du dépôt : relevée 10 jours plus tard, vérifiée ; déposée 2 jours après l'entrée, vérifiée ; 3 jours, « non vérifié », la demande reste et s'accepte", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const c = await compte(srv, "chloe");
    const d = await compte(srv, "dan");
    // Fiches trouvées le jour de l'entrée d'alice : aucune réécriture avant l'envoi.
    const [fc, fd] = [(await a.c.chercher("chloe"))!, (await a.c.chercher("dan"))!];
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    srv.maintenant = MAINTENANT + 10 * 86_400_000;
    expect(await b.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
    srv.maintenant = MAINTENANT + 2 * 86_400_000;
    await a.c.envoyerDemande(fc, "");
    srv.maintenant = MAINTENANT + 3 * 86_400_000;
    await a.c.envoyerDemande(fd, "");
    expect(srv.journal.filter((x) => x === "PUT directory/entry")).toHaveLength(4);
    srv.maintenant = MAINTENANT + 12 * 86_400_000;
    expect(await c.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
    const [r] = await d.c.releverDemandes();
    expect(r).toMatchObject({ sorte: "nouvelle", pseudo: null });
    await d.c.accepter(r!);
    expect(d.coffre.valeur.contacts).toEqual([{ ik: hex(a.ik()), pseudo: "", verifie: false, depuis: JOUR + 12 }]);
  });

  it("entrée du coffre d'un jour passé, ou illisible : réécrite avant l'envoi, la demande arrive vérifiée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const e0 = a.coffre.valeur.entree;
    srv.maintenant = MAINTENANT + 86_400_000;
    const f = (await a.c.chercher("bob"))!;
    const avant = srv.journal.length;
    await a.c.envoyerDemande(f, "");
    // Entrée réécrite (coffre), puis jetons, KeyPackage, S_conv au coffre, boîte (hors du journal), dépôt.
    expect(srv.journal.slice(avant)).toEqual(["PUT directory/entry", "coffre", "GET directory/token-keys", "POST directory/tokens", "POST requests/B/key", "coffre", "POST requests/B"]);
    expect(a.coffre.valeur.entree).not.toBe(e0);
    srv.maintenant = MAINTENANT + 3 * 86_400_000;
    expect((await b.c.releverDemandes())[0]!.pseudo).toBe("alice");
    // Même jour : rien n'est réécrit.
    const c = await compte(srv, "chloe");
    const g = (await c.c.chercher("bob"))!;
    const n = srv.journal.length;
    await c.c.envoyerDemande(g, "");
    expect(srv.journal.slice(n)).toEqual(["GET directory/token-keys", "POST directory/tokens", "POST requests/B/key", "coffre", "POST requests/B"]);
    // Entrée du coffre abîmée : réécrite.
    const e = c.coffre.valeur.entree!;
    await c.coffre.ecrire((p) => ({ ...p, entree: e.slice(0, -2) + (e.endsWith("00") ? "01" : "00") }));
    const d = await compte(srv, "dan");
    const m = srv.journal.length;
    await c.c.envoyerDemande((await c.c.chercher("dan"))!, "");
    expect(srv.journal.slice(m)).toEqual(["POST directory/search", "PUT directory/entry", "coffre", "GET directory/token-keys", "POST directory/tokens", "POST requests/B/key", "coffre", "POST requests/B"]);
    expect((await d.c.releverDemandes())[0]!.pseudo).toBe("chloe");
  });

  it("niveau au coffre : un ancien onglet « trouvable » ne défait pas « introuvable » choisi ailleurs", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    expect(a.coffre.valeur).toMatchObject({ niveau: "trouvable" });
    const vieux = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("alice"), coffre: onglet(a.coffre), pseudo: () => "alice", etat: await etatDe(nouvelAppareil(), []) });
    await vieux.inscrireAnnuaire("trouvable");
    await a.c.inscrireAnnuaire("introuvable");
    expect(a.coffre.valeur).toMatchObject({ niveau: "introuvable" });
    // Le lendemain, l'ancien onglet (sa copie du coffre dit encore « trouvable ») envoie.
    srv.maintenant = MAINTENANT + 86_400_000;
    const avant = srv.corps.length;
    await vieux.envoyerDemande((await vieux.chercher("bob"))!, "");
    const puts = srv.corps.slice(avant).map(jsonDe).filter((b) => "niveau" in b);
    expect(puts).toMatchObject([{ niveau: "introuvable" }]);
    expect(srv.ficheDe("alice").niveau).toBe("introuvable");
  });

  it("Welcome refusé (KeyPackage d'un autre appareil) : ni montré ni acquitté le jour même ; la relève suivante ne l'acquitte pas", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b1 = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    // Un autre appareil de B republie ses KeyPackages : la demande vise ceux de b1.
    const b2 = await rouvrir(srv, b1, "bob");
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(srv.journal).not.toContain("POST requests/B/ack");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    // L'appareil dont c'était le KeyPackage l'ouvre.
    expect(await b1.c.releverDemandes()).toMatchObject([{ pseudo: "alice" }]);
  });

  it("welcome_refuse_acquitte_apres_la_veille : laissé le jour du dépôt et le lendemain, acquitté ensuite", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b1 = await compte(srv, "bob");
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "");
    const b2 = await rouvrir(srv, b1, "bob");
    for (const jours of [0, 1]) {
      srv.maintenant = MAINTENANT + jours * 86_400_000;
      expect(await b2.c.releverDemandes()).toEqual([]);
      expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
    }
    srv.maintenant = MAINTENANT + 2 * 86_400_000;
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(srv.journal).toContain("POST requests/B/ack");
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });

  it("releve_tous_les_lots : 40 dépôts illisibles avant la demande, relevés par lots de 32 et acquittés par lot", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const l = srv.depots.get(boiteDe(srv, "bob"))!;
    for (let i = 0; i < 40; i++) l.push({ n: srv.n++, blob: b64u(new Uint8Array(16_384).fill(i + 1)), jour: JOUR });
    const lus = () => srv.journal.filter((x) => x === "POST requests/B/read").length;
    const avant = lus();
    expect(await demander(srv, a, "bob", b)).toMatchObject([{ pseudo: "alice", message: "Salut" }]);
    expect(lus() - avant).toBe(2);
    expect(srv.acquittes.map((x) => x.length)).toEqual([32, 8]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toHaveLength(1);
  });

  it("releve_bornee : lot plein toujours le même, ou lots plein sans fin : la relève s'arrête (reponse_invalide)", async () => {
    const srv = new FauxServeur();
    const b = await compte(srv, "bob");
    const lot = (n0: number) => Array.from({ length: 32 }, (_, i) => ({ n: n0 + i, blob: b64u(new Uint8Array(16_384).fill(1)), jour: JOUR }));
    const lus = () => srv.journal.filter((x) => x === "POST requests/B/read").length;
    srv.releve = () => lot(1);
    let avant = lus();
    await expect(b.c.releverDemandes()).rejects.toThrow("reponse_invalide");
    expect(lus() - avant).toBe(2);
    srv.releve = (c) => lot((c?.n ?? 0) + 1);
    avant = lus();
    await expect(b.c.releverDemandes()).rejects.toThrow("reponse_invalide");
    expect(lus() - avant).toBe(8);
    srv.releve = () => lot(1).concat(lot(33));
    await expect(b.c.releverDemandes()).rejects.toThrow("reponse_invalide");
  }, 15_000);

  it("coffre plein : rien n'est acquitté, la demande reste en attente", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const [r] = await demander(srv, a, "bob", b);
    b.coffre.plein = true;
    await expect(b.c.accepter(r!)).rejects.toThrow("coffre_trop_grand");
    expect(srv.journal).not.toContain("POST requests/B/ack");
    expect(await b.c.releverDemandes()).toEqual([r]);
    b.coffre.plein = false;
    const avant = srv.journal.length;
    await b.c.accepter(r!);
    expect(srv.journal.slice(avant, avant + 2)).toEqual(["coffre", "etat"]);
    expect(srv.journal.indexOf("POST requests/B/ack", avant)).toBeGreaterThan(avant + 1);
  });

  it("sans inscription dans cette page : identite_absente", async () => {
    const srv = new FauxServeur();
    const coffre = fauxCoffre(srv.journal);
    const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("x"), coffre, pseudo: () => "x", etat: await etatDe(nouvelAppareil(), []) });
    await expect(c.releverDemandes()).rejects.toThrow("identite_absente");
    await expect(c.afficherQr()).rejects.toThrow("identite_absente");
  });
});

describe("état de l'appareil gardé", () => {
  it("rechargement_garde_identite : même clé d'appareil, aucun KeyPackage republié ; un Welcome d'avant le rechargement s'ouvre, la demande montrée revient", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b1 = await compte(srv, "bob");
    const identite = b1.etat.appareil.identite;
    expect(identite).not.toBeNull();
    expect(b1.etat.appareil.kps).toEqual([]);
    await a.c.envoyerDemande((await a.c.chercher("bob"))!, "avant");
    expect(await b1.c.releverDemandes()).toMatchObject([{ message: "avant" }]);
    const publies = () => srv.journal.filter((x) => x === "POST directory/keypackages").length;
    expect(publies()).toBe(2);
    const b2 = await recharger(srv, b1, "bob");
    expect(publies()).toBe(2);
    expect(b2.etat.appareil.identite).toEqual(identite);
    // Demande montrée mais pas tranchée : montrée de nouveau, puis acceptée.
    const [r] = await b2.c.releverDemandes();
    expect(r).toMatchObject({ message: "avant", pseudo: "alice" });
    await b2.c.accepter(r!);
    await parler(a, b2);
    // Un Welcome fait pour un KeyPackage publié avant le rechargement, envoyé après.
    const c = await compte(srv, "carole");
    const f = (await c.c.chercher("bob"))!;
    const b3 = await recharger(srv, b2, "bob");
    await c.c.envoyerDemande(f, "apres");
    expect(await b3.c.releverDemandes()).toMatchObject([{ message: "apres", pseudo: "carole" }]);
    expect(publies()).toBe(3);
  });

  it("KeyPackages gardés avant leur publication : publication perdue, publiés à la page suivante tels quels", async () => {
    const srv = new FauxServeur();
    srv.kpsEnPanne = true;
    const coffre = fauxCoffre(srv.journal);
    const appareil = nouvelAppareil();
    const e = await etatDe(appareil, []);
    const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("bob"), coffre, pseudo: () => "bob", etat: e });
    await expect(c.inscrireAnnuaire("trouvable")).rejects.toThrow();
    c.fermer();
    const gardes = e.appareil.kps.map((k) => b64u(k as Bytes));
    expect(gardes).toHaveLength(20);
    e.fermer();
    await new Promise((r) => setTimeout(r, 0));
    srv.kpsEnPanne = false;
    const b = await page(srv, "bob", coffre, appareil);
    expect(srv.ficheDe("bob").kps).toEqual(gardes);
    expect(b.etat.appareil.kps).toEqual([]);
    expect(srv.journal.slice(-2)).toEqual(["POST directory/keypackages", "etat"]);
  });

  it("empreinte gardée à la décision : une copie du dépôt relevée après un rechargement est jetée, pas « seconde »", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    // KeyPackage de dernier recours seul : OpenMLS le garde, la copie s'ouvrirait de nouveau.
    const fb = srv.ficheDe("bob");
    fb.kps = [fb.kps[0]!];
    const [r] = await demander(srv, a, "bob", b);
    const depot = srv.depots.get(boiteDe(srv, "bob"))![0]!;
    await b.c.refuser(r!);
    srv.depots.get(boiteDe(srv, "bob"))!.push({ ...depot, n: 999 });
    const b2 = await recharger(srv, b, "bob");
    expect(await b2.c.releverDemandes()).toEqual([]);
    expect(srv.depots.get(boiteDe(srv, "bob"))).toEqual([]);
  });
});

describe("serveur menteur", () => {
  /** Réponses de `route` changées par `f`. */
  const truquer = (srv: FauxServeur, route: string, f: (o: Record<string, unknown>) => Record<string, unknown>) => {
    const vrai = srv.net.fetch;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      const r = await vrai(u, i);
      return u.endsWith(route) ? new Response(JSON.stringify(f((await r.json()) as Record<string, unknown>)), { status: r.status, headers: r.headers }) : r;
    }) as typeof fetch;
  };

  it("KeyPackage d'un autre compte après une recherche par pseudo : refusé, rien déposé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    await compte(srv, "bob");
    await compte(srv, "chloe");
    const f = (await a.c.chercher("bob"))!;
    srv.substitut = "chloe";
    await expect(a.c.envoyerDemande(f, "Salut")).rejects.toThrow("ik_differente");
    expect([srv.depots.get(boiteDe(srv, "bob")), srv.depots.get(boiteDe(srv, "chloe"))]).toEqual([[], []]);
  });

  it("entrée d'annuaire d'un autre compte (signature valable) : refusée", async () => {
    const srv = new FauxServeur();
    let premiere: unknown;
    truquer(srv, "/directory/entry", (o) => ({ ...o, entree: (premiere ??= o.entree) }));
    await compte(srv, "alice");
    await expect(compte(srv, "bob")).rejects.toThrow("reponse_invalide");
  });

  it("émetteur des jetons autre que l'hôte du site : refusé, aucun jeton demandé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    truquer(srv, "/directory/token-keys", (o) => ({ ...o, emetteur: "ailleurs.test" }));
    await expect(a.c.chercher("bob")).rejects.toThrow("reponse_invalide");
    expect(srv.journal).not.toContain("POST directory/tokens");
  });

  it("jeton refusé : la réserve est jetée, de nouveaux jetons sont demandés", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const lots = () => srv.journal.filter((x) => x === "POST directory/tokens").length;
    const vrai = srv.net.fetch;
    srv.net.fetch = (async (u: string, i: RequestInit) => (u.endsWith("/directory/window") ? new Response('{"error":"jeton"}', { status: 403 }) : vrai(u, i))) as typeof fetch;
    await expect(a.c.chercher("bob")).rejects.toThrow("jeton");
    expect(lots()).toBe(2);
    srv.net.fetch = vrai;
    expect(await a.c.chercher("bob")).toBeNull();
    expect(lots()).toBe(3);
  });
});

const couper = (srv: FauxServeur, quoi: (u: string, i: RequestInit) => boolean, apres = true) => {
  const vrai = srv.net.fetch;
  let fait = false;
  srv.net.fetch = (async (u: string, i: RequestInit) => {
    if (fait || !quoi(u, i)) return vrai(u, i);
    fait = true;
    if (apres) await vrai(u, i);
    throw new TypeError("réseau");
  }) as never;
};
const scanner = async (srv: FauxServeur) => {
  const a = await compte(srv, "alice");
  const b = await compte(srv, "bob");
  await a.c.envoyerDemande((await a.c.chercherQr(await b.c.afficherQr()))!, "");
  return { a, b };
};

describe("QR", () => {
  it("scanné : preuve valide, contact « vérifié », secret remplacé ; un ancien QR n'ouvre rien", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob", "introuvable");
    const c = await compte(srv, "chloe");
    expect(await a.c.chercher("bob")).toBeNull();
    const qr = await b.c.afficherQr();
    const secret = b.coffre.valeur.qr;
    await a.c.envoyerDemande((await a.c.chercherQr(qr))!, "");
    const [r] = await b.c.releverDemandes();
    expect(r).toMatchObject({ qr: true, pseudo: "alice" });
    // Remplacé dès qu'il a servi, avant toute décision.
    expect(b.coffre.valeur.qr).not.toBe(secret);
    await b.c.accepter(r!);
    expect(b.coffre.valeur.contacts![0]!.verifie).toBe(true);
    expect(b.coffre.valeur.scannes ?? []).toEqual([]);
    const neuf = await b.c.afficherQr();
    expect(await c.c.chercherQr(qr)).toBeNull();
    expect(await c.c.chercherQr(neuf)).not.toBeNull();
  });

  it("ik rendue par le serveur autre que celle du QR : envoi refusé, rien déposé", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    await compte(srv, "eve");
    srv.substitut = "eve";
    await expect(a.c.chercherQr(await b.c.afficherQr())).rejects.toThrow("ik_differente");
    expect(srv.journal.some((x) => x === "POST requests/B")).toBe(false);
  });

  it("accepter : coffre écrit, réponse perdue, réessai : le contact reste « vérifié »", async () => {
    const srv = new FauxServeur();
    const { b } = await scanner(srv);
    const [r] = await b.c.releverDemandes();
    const ecrire = b.coffre.ecrire.bind(b.coffre);
    b.coffre.ecrire = async (p) => { await ecrire(p); b.coffre.ecrire = ecrire; throw new Error("reseau"); };
    await expect(b.c.accepter(r!)).rejects.toThrow("reseau");
    await b.c.accepter(r!);
    expect(b.coffre.valeur.contacts![0]!.verifie).toBe(true);
  });

  it("deux QR demandés ensemble (double appui) : le dernier affiché donne une demande vérifiée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    // Première pose lente : elle arrive au serveur après la seconde.
    const vrai = srv.net.fetch;
    let n = 0;
    srv.net.fetch = (async (u: string, i: RequestInit) => {
      if (/qr/i.test(u) && i.method !== "GET" && n++ === 0) await new Promise((r) => setTimeout(r, 50));
      return vrai(u, i);
    }) as never;
    const [, qr2] = await Promise.all([b.c.afficherQr(), b.c.afficherQr()]);
    const f = await a.c.chercherQr(qr2);
    expect(f, "QR affiché introuvable").not.toBeNull();
    await a.c.envoyerDemande(f!, "");
    expect((await b.c.releverDemandes())[0]).toMatchObject({ qr: true });
  });

  it("pose du QR en échec : l'ancien QR, encore ouvert au serveur, donne une demande vérifiée", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const qr = await b.c.afficherQr();
    couper(srv, (u, i) => /qr/i.test(u) && i.method !== "GET", false);
    await expect(b.c.afficherQr()).rejects.toThrow("reseau");
    const f = await a.c.chercherQr(qr);
    if (f === null) return; // fermé au serveur : juste
    await a.c.envoyerDemande(f, "");
    expect((await b.c.releverDemandes())[0]).toMatchObject({ qr: true });
  });

  it("deux personnes scannent le même QR affiché, la première acceptée : la seconde n'est pas « non vérifiée » sans le dire", async () => {
    const srv = new FauxServeur();
    const { b } = await scanner(srv);
    const qr = await b.c.afficherQr();
    const [r] = await b.c.releverDemandes();
    await b.c.accepter(r!);
    const c = await compte(srv, "chloe");
    const f = await c.c.chercherQr(qr);
    if (f === null) return;
    await c.c.envoyerDemande(f, "");
    expect((await b.c.releverDemandes())[0]).toMatchObject({ qr: true });
  });

  it("scan fait, envoi en échec après la prise du KeyPackage, réessai : la demande s'ouvre", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const f = (await a.c.chercherQr(await b.c.afficherQr()))!;
    couper(srv, (u, i) => /requests/.test(u) && i.method === "POST");
    await a.c.envoyerDemande(f, "").catch(() => undefined);
    await a.c.envoyerDemande(f, "").catch((e: Error) => { if (e.message !== "deja_demande") throw e; });
    expect(await b.c.releverDemandes()).toHaveLength(1);
  });

  it("demande montrée « vérifiée », puis nouveau QR affiché : le contact accepté reste « vérifié »", async () => {
    const srv = new FauxServeur();
    const { b } = await scanner(srv);
    const [r] = await b.c.releverDemandes();
    expect(r).toMatchObject({ qr: true });
    await b.c.afficherQr();
    const secret = b.coffre.valeur.qr;
    await b.c.accepter(r!);
    expect(b.coffre.valeur.contacts![0]!.verifie).toBe(true);
    expect(b.coffre.valeur.qr).toBe(secret);
  });

  it("relève : remplacement du QR refusé par le réseau, rien n'est montré ; la suivante le remplace, demande « vérifiée »", async () => {
    const srv = new FauxServeur();
    const { b } = await scanner(srv);
    const secret = b.coffre.valeur.qr;
    const ecrire = b.coffre.ecrire.bind(b.coffre);
    b.coffre.ecrire = async () => { throw new Error("reseau"); };
    await expect(b.c.releverDemandes()).rejects.toThrow("reseau");
    b.coffre.ecrire = ecrire;
    expect((await b.c.releverDemandes()).map((r) => r.qr)).toEqual([true]);
    expect(b.coffre.valeur.qr).not.toBe(secret);
  });

  it("deux scans du même QR : un seul « vérifié », même la page rechargée ; refusé, le QR a changé et la preuve s'oublie", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    const b = await compte(srv, "bob");
    const c = await compte(srv, "chloe");
    const qr = await b.c.afficherQr();
    for (const x of [a, c]) await x.c.envoyerDemande((await x.c.chercherQr(qr))!, "");
    const avant = b.coffre.valeur.qr;
    expect((await b.c.releverDemandes()).map((r) => r.qr)).toEqual([true, false]);
    const apres = b.coffre.valeur.qr;
    expect(apres).not.toBe(avant);
    const b2 = await recharger(srv, b, "bob");
    const l = await b2.c.releverDemandes();
    expect(l.map((r) => r.qr)).toEqual([true, false]);
    await b2.c.refuser(l[0]!);
    expect(b2.coffre.valeur.scannes ?? []).toEqual([]);
    expect(b2.coffre.valeur.qr).toBe(apres);
  });
});

describe("fermeture pendant l'ouverture", () => {
  it("fermer() pendant inscrireAnnuaire : refus « ferme », messagerie jamais laissée ouverte", async () => {
    const srv = new FauxServeur();
    const a = await compte(srv, "alice");
    a.c.fermer();
    a.etat.fermer();
    await new Promise((r) => setTimeout(r, 0));
    const etat = await etatDe(a.appareil, srv.journal);
    const c = await ouvrirContacts({ net: srv.net, session: srv.ouvrir("alice"), coffre: a.coffre, pseudo: () => "alice", etat });
    const p = c.inscrireAnnuaire("trouvable");
    c.fermer();
    await expect(p).rejects.toThrow("ferme");
    expect(() => c.messagerie()).toThrow("identite_absente");
  });
});
