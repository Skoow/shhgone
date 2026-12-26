import { describe, expect, it } from "vitest";
import { Conversation, morceaux, oublierDecoupe, oublierDecoupes, type Bulle } from "./conversation";
import type { EnveloppeRecue } from "./client";
import type { Message } from "./engine";

// Clé d'unicité simplifiée pour le test (le site passe cleUnicite du moteur).
const cle = (p: string) => p.toLowerCase().replace(/0/g, "o");
const id = (n: number) => new Uint8Array(16).fill(n);
const hex = (n: number) => Array.from(id(n), (x) => x.toString(16).padStart(2, "0")).join("");
const env = (n: number, message: Message): EnveloppeRecue => ({ id: id(n), heureMs: 1000, regle: 2, message });

function conv(moi = 0, t = { v: 0 }) {
  const c = new Conversation(moi, cle, () => t.v);
  c.liste([0, 1, 2], 0);
  c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: [0, 1, 2] });
  c.elements.length = 0;
  return c;
}
const bulles = (c: Conversation) => c.elements.filter((x): x is Bulle => x.k === "bulle");

describe("conversation", () => {
  it("texte reçu : affiché, accusé « reçu » demandé ; doublon d'identifiant ignoré", () => {
    const c = conv();
    expect(c.message(5, 1, 3, env(1, { k: "texte", x: "salut" }))).toEqual({ recu: id(1) });
    expect(c.message(9, 1, 3, env(1, { k: "texte", x: "autre" }))).toBeNull();
    expect(bulles(c).map((b) => [b.texte, b.seq, b.attendus])).toEqual([["salut", 5, [0, 2]]]);
  });
  it("pièce reçue deux fois avec le même identifiant : une seule bulle", () => {
    const c = conv();
    const piece = { k: "piece", r: new Uint8Array(32), piece: new Uint8Array(16), palier: 0, nom: "a.txt", mime: "text/plain", taille: 1, sorte: "fichier", dureeMs: null } as const;
    expect(c.message(5, 1, 3, env(1, piece))).not.toBeNull();
    expect(c.message(9, 1, 3, env(1, piece))).toBeNull();
    expect(bulles(c)).toHaveLength(1);
  });
  it("sorte d'une version plus récente : son texte de secours affiché comme un texte, sinon ignorée", () => {
    const c = conv();
    expect(c.message(5, 1, 3, env(1, { k: "inconnu", sorte: "sondage", x: "Sondage : pizza ?" }))).toEqual({ recu: id(1) });
    expect(c.message(6, 1, 3, env(1, { k: "inconnu", sorte: "sondage", x: "autre" }))).toBeNull();
    expect(c.message(7, 1, 3, env(2, { k: "inconnu", sorte: "appel_v2" }))).toBeNull();
    expect(bulles(c).map((b) => [b.texte, b.seq, b.attendus])).toEqual([["Sondage : pizza ?", 5, [0, 2]]]);
    c.message(8, 1, 3, env(3, { k: "retrait", cible: id(1) }));
    expect(bulles(c)[0]!.retire).toBe(true);
  });
  it("alerte de fin : ligne du salon, pas une bulle de membre", () => {
    const c = conv();
    c.fermeture(15);
    expect(c.elements).toEqual([expect.objectContaining({ k: "sys", quoi: "fermeture", minutes: 15 })]);
    expect(bulles(c)).toEqual([]);
  });
  it("appel (§3 du 9 décembre) : ligne système locale, jamais une bulle ; durée gardée pour « terminé »", () => {
    const c = conv();
    c.appel("lance", 1, true);
    c.appel("manque", 1, false);
    c.appel("fin", 0, false, 125);
    expect(c.elements).toEqual([
      expect.objectContaining({ k: "sys", quoi: "appel", sorte: "lance", siege: 1, video: true }),
      expect.objectContaining({ k: "sys", quoi: "appel", sorte: "manque", siege: 1, video: false }),
      expect.objectContaining({ k: "sys", quoi: "appel", sorte: "fin", siege: 0, dureeS: 125 }),
    ]);
    expect(c.elements[0]).not.toHaveProperty("dureeS");
    expect(bulles(c)).toEqual([]);
  });
  it("modif et retrait : de l'auteur seulement", () => {
    const c = conv();
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    c.message(6, 2, 3, env(2, { k: "modif", cible: id(1), x: "pirate" }));
    c.message(7, 2, 3, env(3, { k: "retrait", cible: id(1) }));
    expect(bulles(c)[0]).toMatchObject({ texte: "a", modifie: false, retire: false });
    c.message(8, 1, 3, env(4, { k: "modif", cible: id(1), x: "b" }));
    expect(bulles(c)[0]).toMatchObject({ texte: "b", modifie: true });
    c.message(9, 1, 3, env(5, { k: "retrait", cible: id(1) }));
    expect(bulles(c)[0]).toMatchObject({ texte: "", retire: true });
    c.message(10, 1, 3, env(6, { k: "modif", cible: id(1), x: "revenu" }));
    expect(bulles(c)[0]!.texte).toBe("");
  });
  it("réactions : une par siège, la même la retire", () => {
    const c = conv();
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    c.message(6, 2, 3, env(2, { k: "reaction", cible: id(1), emoji: "👍" }));
    c.message(7, 0, 3, env(3, { k: "reaction", cible: id(1), emoji: "👍" }));
    expect(bulles(c)[0]!.reactions).toEqual([{ emoji: "👍", sieges: [2, 0] }]);
    c.message(8, 2, 3, env(4, { k: "reaction", cible: id(1), emoji: "😂" }));
    expect(bulles(c)[0]!.reactions).toEqual([{ emoji: "👍", sieges: [0] }, { emoji: "😂", sieges: [2] }]);
    c.message(9, 2, 3, env(5, { k: "reaction", cible: id(1), emoji: "😂" }));
    expect(bulles(c)[0]!.reactions).toEqual([{ emoji: "👍", sieges: [0] }]);
  });
  it("nos messages : en attente, chiffré, accepté, puis reçu et vu une fois par siège attendu", () => {
    const c = conv();
    c.envoye(1, { sorte: "texte", texte: "moi" }, 2);
    const b = bulles(c)[0]!;
    expect(c.coche(b)).toBe("attente");
    c.chiffre(1, id(7));
    c.accepte(1, 12);
    expect(c.coche(b)).toBe("envoye");
    c.message(13, 1, 3, env(8, { k: "recu", ids: [id(7)] }));
    c.message(14, 1, 3, env(9, { k: "recu", ids: [id(7)] }));
    c.message(15, 3, 3, env(10, { k: "vu", ids: [id(7)] })); // siège non attendu : ignoré
    expect(b.recus).toEqual([1]);
    expect(c.coche(b)).toBe("envoye");
    c.message(16, 2, 3, env(11, { k: "vu", ids: [id(7)] }));
    expect(c.coche(b)).toBe("recu");
    c.message(17, 1, 3, env(12, { k: "vu", ids: [id(7)] }));
    expect(c.coche(b)).toBe("vu");
    expect(b.vus).toEqual([2, 1]);
  });
  it("rechargement : notre message vu reste « Vu », avec ses heures ; un accusé suivant s'y ajoute", () => {
    const c = conv();
    c.envoye(1, { sorte: "texte", texte: "moi" }, 2);
    c.chiffre(1, id(7));
    c.accepte(1, 12);
    c.message(13, 1, 3, env(8, { k: "vu", ids: [id(7)] }));
    c.message(14, 2, 3, env(9, { k: "recu", ids: [id(7)] }));
    const gardes = c.accuses(12)!;
    expect(c.accuses(13)).toBeNull();
    const d = conv();
    d.message(12, 0, 3, env(7, { k: "texte", x: "moi" }));
    const b = bulles(d)[0]!;
    d.remettreAccuses(12, gardes);
    expect(d.coche(b)).toBe("recu");
    expect(d.infos(b)!.lecteurs[0]).toMatchObject({ siege: 1, recu: 1000, vu: 1000 });
    d.message(15, 2, 3, env(10, { k: "vu", ids: [id(7)] }));
    expect(d.coche(b)).toBe("vu");
  });
  it("premier invité : siège 1, seul avec le créateur", () => {
    const c = (moi: number, sieges: number[]) => {
      const x = new Conversation(moi, cle, () => 0);
      x.liste(sieges, 0);
      return x.premierInvite();
    };
    expect(c(1, [0, 1])).toBe(true);
    expect(c(2, [0, 1, 2])).toBe(false);
    expect(c(1, [0, 1, 2])).toBe(false);
    expect(c(0, [0, 1])).toBe(false);
  });
  it("accusés de pièce (v3 §14.2) : ouvert et téléchargé, de nos pièces, d'un lecteur attendu ; valent « vu »", () => {
    const c = conv(0);
    c.pieceEnvoi(-1, { nom: "a.pdf", mime: "application/pdf", taille: 9, sorte: "fichier", dureeMs: null });
    c.rattacher(-1, 1);
    c.chiffre(1, id(7));
    const b = bulles(c)[0]!;
    c.message(20, 1, 3, env(30, { k: "piece_ouverte", ids: [id(7)] }));
    c.message(21, 2, 3, env(31, { k: "piece_telechargee", ids: [id(7)] }));
    c.message(22, 5, 3, env(32, { k: "piece_telechargee", ids: [id(7)] })); // siège non attendu : ignoré
    expect([b.ouverts, b.telecharges, b.vus]).toEqual([[1], [2], [1, 2]]);
    // Un texte (pas une pièce) : ignoré.
    c.message(23, 1, 3, env(2, { k: "texte", x: "x" }));
    c.message(24, 0, 3, env(33, { k: "piece_ouverte", ids: [id(2)] }));
    expect(bulles(c)[1]!.ouverts).toEqual([]);
  });
  it("heure d'un autre membre bornée à l'affichage : 7 jours avant la nôtre au plus, 5 min après ; la nôtre telle quelle", () => {
    const JOUR = 86_400_000;
    const t = { v: 30 * JOUR };
    const c = conv(0, t);
    const a = (n: number, heureMs: number): EnveloppeRecue => ({ id: id(n), heureMs, regle: 0, message: { k: "texte", x: "x" } });
    c.message(1, 1, 3, a(1, 1e15));
    c.message(2, 1, 3, a(2, 0));
    c.message(3, 1, 3, a(3, 30 * JOUR - 3 * JOUR));
    c.message(4, 0, 3, a(4, 1e15));
    expect(bulles(c).map((b) => b.heureMs)).toEqual([30 * JOUR + 300_000, 23 * JOUR, 27 * JOUR, 1e15]);
  });
  it("fiche « Infos » (v3 §14.2) : heure de l'envoi, puis de chaque accusé, par lecteur ; le premier compte", () => {
    const t = { v: 5_000 };
    const c = conv(0, t);
    c.pieceEnvoi(-1, { nom: "a.pdf", mime: "application/pdf", taille: 9, sorte: "fichier", dureeMs: null });
    c.rattacher(-1, 1);
    c.chiffre(1, id(7));
    const b = bulles(c)[0]!;
    expect(c.infos(b)).toEqual({ envoyeMs: null, lecteurs: [{ siege: 1, recu: null, vu: null, ouvert: null, telecharge: null }, { siege: 2, recu: null, vu: null, ouvert: null, telecharge: null }] });
    t.v = 6_000;
    c.accepte(1, 12);
    const a = (n: number, heureMs: number, message: Message): EnveloppeRecue => ({ id: id(n), heureMs, regle: 0, message });
    c.message(13, 1, 3, a(40, 7_000, { k: "recu", ids: [id(7)] }));
    c.message(14, 1, 3, a(41, 8_000, { k: "vu", ids: [id(7)] }));
    c.message(15, 1, 3, a(42, 9_000, { k: "vu", ids: [id(7)] })); // second « vu » : l'heure du premier reste
    c.message(16, 2, 3, a(43, 10_000, { k: "piece_telechargee", ids: [id(7)] })); // vaut aussi reçu et vu
    c.message(17, 1, 3, a(44, 11_000, { k: "piece_ouverte", ids: [id(7)] }));
    c.message(18, 4, 3, a(45, 12_000, { k: "vu", ids: [id(7)] })); // siège non attendu : ignoré
    expect(c.infos(b)).toEqual({
      envoyeMs: 6_000,
      lecteurs: [
        { siege: 1, recu: 7_000, vu: 8_000, ouvert: 11_000, telecharge: null },
        { siege: 2, recu: 10_000, vu: 10_000, ouvert: null, telecharge: 10_000 },
      ],
    });
    // Message d'un autre : pas de fiche.
    c.message(19, 1, 3, env(3, { k: "texte", x: "x" }));
    expect(c.infos(bulles(c)[1]!)).toBeNull();
  });
  it("changerDeSiege (32) : notre pseudonyme suit au siège 0 sans être « pris » par notre ancien siège ; l'ancien occupant garde son nom", () => {
    const c = conv(2);
    c.message(5, 0, 3, env(1, { k: "profil", pseudo: "Lea", couleur: 0, avatar: null }));
    c.message(6, 0, 3, env(2, { k: "texte", x: "de l'ancienne page" }));
    c.monProfil("Leax", 2, 7);
    c.changerDeSiege(0);
    expect(c.moi).toBe(0);
    expect(c.presents.has(2)).toBe(false);
    c.monProfil("Leax", 2);
    expect(c.pseudoRefuse).toBe(false);
    expect(c.nom(0).pseudo).toBe("Leax");
    expect(c.nomDe(bulles(c)[0]!).pseudo).toBe("Lea");
    // Aucune ligne « a changé de pseudonyme » ni « a quitté » ; le départ annoncé ensuite n'en ajoute pas.
    c.depart(2);
    expect(c.elements.filter((e) => e.k === "sys")).toEqual([]);
  });
  it("réponse : citation par identifiant ; efface (0x0E) retire la bulle", () => {
    const c = conv();
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    c.message(6, 2, 3, env(2, { k: "reponse", cible: id(1), x: "b" }));
    expect(bulles(c)[1]!.cite).toBe(hex(1));
    c.efface(5);
    expect(bulles(c).map((b) => b.texte)).toEqual(["b"]);
    expect(c.bulle(hex(1))).toBeUndefined();
  });
  it("pseudonymes : unicité, le premier en ordre seq garde le nom ; changement annoncé", () => {
    const c = conv(2);
    c.message(5, 1, 3, env(1, { k: "profil", pseudo: "Leo", couleur: 1, avatar: null }));
    c.message(6, 2, 3, env(2, { k: "profil", pseudo: "LE0", couleur: 2, avatar: null }));
    expect(c.nom(1).pseudo).toBe("Leo");
    expect(c.nom(2)).toEqual({ pseudo: null, numero: 3 });
    expect(c.pseudoRefuse).toBe(true);
    expect(c.pseudoPris("leo")).toBe(true);
    c.message(7, 2, 3, env(3, { k: "profil", pseudo: "Lou", couleur: 2, avatar: null }));
    expect(c.pseudoRefuse).toBe(false);
    c.message(8, 1, 3, env(4, { k: "profil", pseudo: "Léa", couleur: 1, avatar: null }));
    expect(c.elements.at(-1)).toMatchObject({ k: "sys", quoi: "pseudo", siege: 1, avant: "Leo", apres: "Léa" });
    expect(c.couleurLibre()).toBe(0);
  });
  it("P1 : deux membres déjà là à notre arrivée se disputent un pseudonyme → aucun ne le garde, une seule ligne", () => {
    const c = conv(0); // arrivée : 1 et 2 déjà là
    c.message(5, 2, 3, env(1, { k: "profil", pseudo: "Hugo", couleur: 2, avatar: null })); // tricheur, plus rapide
    expect(c.nom(2).pseudo).toBe("Hugo");
    c.message(6, 1, 3, env(2, { k: "profil", pseudo: "hugo", couleur: 1, avatar: null })); // vrai titulaire
    expect([c.nom(1).pseudo, c.nom(2).pseudo]).toEqual([null, null]);
    expect(c.elements.filter((e) => e.k === "sys" && e.quoi === "double")).toHaveLength(1);
    // Redit plus tard : toujours refusé, sans nouvelle ligne.
    c.message(7, 2, 3, env(3, { k: "profil", pseudo: "HUGO", couleur: 2, avatar: null }));
    expect(c.nom(2).pseudo).toBeNull();
    expect(c.elements.filter((e) => e.k === "sys" && e.quoi === "double")).toHaveLength(1);
    expect(c.pseudoPris("Hugo")).toBe(true); // ni pour nous non plus
    // Un autre pseudonyme reste libre pour chacun.
    c.message(8, 1, 3, env(4, { k: "profil", pseudo: "Inès", couleur: 1, avatar: null }));
    expect(c.nom(1).pseudo).toBe("Inès");
  });
  it("P1 : un membre arrivé après nous garde la règle du premier (nous avons vu l'ordre)", () => {
    const t = { v: 0 };
    const c = new Conversation(0, cle, () => t.v);
    c.liste([0], 0); // seul à l'arrivée
    c.arrivee(1);
    c.arrivee(2);
    c.groupe({ ajoutes: [1, 2], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    c.message(5, 1, 3, env(1, { k: "profil", pseudo: "Hugo", couleur: 1, avatar: null }));
    c.message(6, 2, 3, env(2, { k: "profil", pseudo: "hugo", couleur: 2, avatar: null }));
    expect([c.nom(1).pseudo, c.nom(2).pseudo]).toEqual(["Hugo", null]);
  });
  it("notre profil : appliqué chez nous, puis au rang de notre trame ; perdu contre un rang antérieur", () => {
    const c = conv(0);
    c.monProfil("Ana", 3);
    expect(c.nom(0).pseudo).toBe("Ana");
    expect(c.couleur(0)).toBe(3);
    c.message(4, 1, 3, env(1, { k: "profil", pseudo: "ANA", couleur: 1, avatar: null }));
    expect(c.nom(1).pseudo).toBe("ANA");
    // Notre trame a pris le rang 9 : celle du siège 1 (rang 4) garde le pseudonyme.
    c.monProfil("Ana", 3, 9);
    expect(c.nom(0).pseudo).toBeNull();
    expect(c.pseudoRefuse).toBe(true);
  });
  it("groupe : arrivée, retour (code changé), créateur revenu sans « code changé »", () => {
    const c = conv(1);
    c.groupe({ ajoutes: [2], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    c.groupe({ ajoutes: [2], retires: [2], createurRevenu: false, membres: [0, 1, 2] });
    c.groupe({ ajoutes: [0], retires: [0], createurRevenu: true, membres: [0, 1, 2] });
    expect(c.elements.map((e) => (e.k === "sys" ? `${e.quoi}:${e.siege}` : "b"))).toEqual(["arrivee:2", "retour:2", "code:2", "createur:0", "retour:0"]);
  });
  it("siège libéré puis redonné : l'ancien occupant garde son nom et sa couleur dans le fil", () => {
    const c = conv(0);
    c.message(5, 1, 3, env(1, { k: "profil", pseudo: "Hugo", couleur: 4, avatar: null }));
    c.message(6, 1, 3, env(2, { k: "texte", x: "de Hugo" }));
    c.depart(1, true);
    c.arrivee(1);
    c.groupe({ ajoutes: [1], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    // Avant le profil du nouveau : « Participant 2 », jamais « Hugo ».
    expect(c.nom(1)).toEqual({ pseudo: null, numero: 2 });
    c.message(9, 1, 3, env(3, { k: "profil", pseudo: "Inès", couleur: 6, avatar: null }));
    c.message(10, 1, 3, env(4, { k: "texte", x: "de Inès" }));
    const [hugo, ines] = bulles(c);
    expect([c.nomDe(hugo!).pseudo, c.couleurDe(hugo!)]).toEqual(["Hugo", 4]);
    expect([c.nomDe(ines!).pseudo, c.couleurDe(ines!)]).toEqual(["Inès", 6]);
    const sys = c.elements.filter((e) => e.k === "sys");
    expect(sys.map((e) => `${e.quoi}:${c.nomDe(e).pseudo}`)).toEqual(["exclusion:Hugo", "arrivee:Inès"]);
    // Aucun « Hugo s'appelle maintenant Inès ».
    expect(sys.some((e) => e.quoi === "pseudo")).toBe(false);
  });
  it("écart groupe / serveur : signalé après quelques secondes, avec le nom de l'ancien occupant", () => {
    const t = { v: 1000 };
    const c = conv(0, t);
    c.message(5, 2, 3, env(1, { k: "profil", pseudo: "Zoé", couleur: 2, avatar: null }));
    c.depart(2);
    // Le serveur dit le siège 2 parti, le groupe le contient encore.
    expect(c.encoreDansLeGroupe()).toEqual([]);
    t.v += 8001;
    expect(c.encoreDansLeGroupe()).toEqual([{ siege: 2, pseudo: "Zoé", numero: 3 }]);
    // Le Commit de retrait arrive : plus d'alerte.
    c.groupe({ ajoutes: [], retires: [2], createurRevenu: false, membres: [0, 1] });
    expect(c.encoreDansLeGroupe()).toEqual([]);
  });
  it("règle d'effacement (C-5) : défaut 5 min, la plus récente en ordre seq gagne, ligne affichée", () => {
    const c = conv(0);
    expect(c.regle).toBe(2);
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    c.message(6, 1, 3, { ...env(2, { k: "texte", x: "b" }), regle: 3 });
    expect(c.regle).toBe(3); // sans message « regle » : celle du dernier message reçu
    c.message(9, 2, 3, env(3, { k: "regle", regle: 1 }));
    c.message(8, 1, 3, env(4, { k: "regle", regle: 3 })); // plus ancien : ignoré
    expect(c.regle).toBe(1);
    expect(c.elements.filter((e) => e.k === "sys" && e.quoi === "regle")).toHaveLength(1);
    c.message(10, 1, 3, { ...env(5, { k: "texte", x: "c" }), regle: 3 });
    expect(c.regle).toBe(1);
  });
  it("notre règle : appliquée tout de suite, puis à son rang ; celle d'un autre, plus tard, l'emporte", () => {
    const c = conv(0);
    c.regleLocale(7, 3);
    c.message(8, 1, 3, env(1, { k: "regle", regle: 1 }));
    expect(c.regle).toBe(3);
    c.accepte(7, 9);
    expect(c.regle).toBe(3);
    c.message(10, 1, 3, env(2, { k: "regle", regle: 1 }));
    expect(c.regle).toBe(1);
  });
  it("notre règle refusée : la précédente revient", () => {
    const c = conv(0);
    c.regleLocale(7, 3);
    c.message(8, 1, 3, env(1, { k: "regle", regle: 1 }));
    c.echec(7, "plein");
    expect(c.regle).toBe(1);
  });
  it("code du salon vérifié : oublié au renouvellement", () => {
    const c = conv(0);
    c.verifie = "11111 22222 33333 44444 55555";
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    const partis = c.renouveler(7);
    expect(partis).toEqual([hex(1)]);
    expect(c.verifie).toBeNull();
    expect(c.elements.filter((e) => e.k === "bulle")).toEqual([]);
  });
  it("« écrit » : 6 s, effacé par le message", () => {
    const t = { v: 0 };
    const c = conv(0, t);
    c.message(5, 1, 3, env(1, { k: "ecrit" }));
    expect(c.ecrivent()).toEqual([1]);
    t.v = 7000;
    expect(c.ecrivent()).toEqual([]);
    t.v = 0;
    c.message(6, 1, 3, env(2, { k: "ecrit" }));
    c.message(7, 1, 3, env(3, { k: "texte", x: "x" }));
    expect(c.ecrivent()).toEqual([]);
  });
});

describe("morceaux", () => {
  it("liens https et http seulement, ponctuation finale laissée au texte", () => {
    expect(morceaux("voir https://exemple.fr/a?b=1. puis")).toEqual([
      { lien: false, t: "voir " },
      { lien: true, t: "https://exemple.fr/a?b=1" },
      { lien: false, t: ". puis" },
    ]);
    expect(morceaux("javascript:alert(1) ftp://x data:text/html,x")).toEqual([{ lien: false, t: "javascript:alert(1) ftp://x data:text/html,x" }]);
    expect(morceaux("http://")).toEqual([{ lien: false, t: "http://" }]);
  });
  it("domaine non latin (homographe) : montré sous sa forme réelle « xn--… » (audit du 5 décembre)", () => {
    // « аpple.com » : le premier « а » est cyrillique.
    expect(morceaux("va sur https://\u0430pple.com/login vite")).toEqual([
      { lien: false, t: "va sur " },
      { lien: true, t: "https://xn--pple-43d.com/login" },
      { lien: false, t: " vite" },
    ]);
    // Accent dans le chemin seulement : texte inchangé.
    expect(morceaux("https://exemple.fr/caf\u00e9")).toEqual([{ lien: true, t: "https://exemple.fr/caf\u00e9" }]);
  });
  it("marque de sens dans l'adresse : montrée encodée, l'ordre affiché reste le vrai (audit du 26 décembre)", () => {
    for (const m of ["\u200e", "\u200f", "\u061c"]) {
      const l = morceaux(`${m}https://evil.example/${m}https://banque.fr`).filter((x) => x.lien);
      expect(l).toEqual([{ lien: true, t: `https://evil.example/${encodeURIComponent(m)}https://banque.fr` }]);
    }
  });
  it("texte qui quitte l'écran : retiré du cache (audit du 5 décembre)", () => {
    const r = morceaux("secret qui part");
    expect(morceaux("secret qui part")).toBe(r);
    oublierDecoupe("secret qui part");
    expect(morceaux("secret qui part")).not.toBe(r);
    const r2 = morceaux("autre");
    oublierDecoupes();
    expect(morceaux("autre")).not.toBe(r2);
  });
});

describe("morceaux : messages piégés", () => {
  it("longue ponctuation après un lien : coût linéaire, même découpe", () => {
    const t = "https://a" + ".".repeat(1990) + "x";
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) morceaux(t + i);
    expect((performance.now() - t0) / 20).toBeLessThan(2);
    expect(morceaux("voir https://x.fr. puis")).toEqual([
      { lien: false, t: "voir " },
      { lien: true, t: "https://x.fr" },
      { lien: false, t: ". puis" },
    ]);
  });
  it("même texte : même résultat, sans recalcul", () => {
    expect(morceaux("lien https://y.fr")).toBe(morceaux("lien https://y.fr"));
  });
});

describe("campagne d'essais du 6 décembre : conversation", () => {
  it("CONV-17 : groupe refondé (exclusion, renouvellement), les membres déjà là ne « rejoignent » pas", () => {
    const c = conv(0);
    // Refondation : le nouveau groupe ne contient d'abord que le créateur, sans retrait annoncé.
    c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: [0] });
    c.groupe({ ajoutes: [1, 2], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    expect(c.elements.filter((e) => e.k === "sys")).toEqual([]);
    // Un vrai nouveau venu (siège libre jusque-là) garde sa ligne.
    c.arrivee(3);
    c.groupe({ ajoutes: [3], retires: [], createurRevenu: false, membres: [0, 1, 2, 3] });
    expect(c.elements.map((e) => (e.k === "sys" ? `${e.quoi}:${e.siege}` : "b"))).toEqual(["arrivee:3"]);
  });
  it("CONV-17 : un siège parti puis redonné pendant la refondation est une arrivée", () => {
    const c = conv(0);
    c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: [0] });
    c.depart(2);
    c.arrivee(2);
    c.groupe({ ajoutes: [1, 2], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    expect(c.elements.map((e) => (e.k === "sys" ? `${e.quoi}:${e.siege}` : "b"))).toEqual(["depart:2", "arrivee:2"]);
  });
  it("CONV-18 : renouvellement, les anciennes lignes système partent aussi", () => {
    const c = conv(0);
    c.groupe({ ajoutes: [], retires: [2], createurRevenu: false, membres: [0, 1] });
    c.depart(2);
    c.message(5, 1, 3, env(1, { k: "regle", regle: 1 }));
    c.message(6, 1, 3, env(2, { k: "texte", x: "a" }));
    c.renouveler(7);
    expect(c.elements.map((e) => (e.k === "sys" ? e.quoi : "b"))).toEqual(["renouvellement"]);
  });
  it("CONV-10 : « écrit » effacé aussi par une pièce reçue", () => {
    const c = conv(0);
    c.message(5, 1, 3, env(1, { k: "ecrit" }));
    expect(c.ecrivent()).toEqual([1]);
    c.message(6, 1, 3, env(2, { k: "piece", r: new Uint8Array(32), piece: new Uint8Array(16), palier: 0, nom: "a.txt", mime: "text/plain", taille: 1, sorte: "fichier", dureeMs: null }));
    expect(c.ecrivent()).toEqual([]);
  });
  it("CONV-13 : renommage, une ligne au nom du créateur", () => {
    const c = conv(1);
    c.renomme("Famille");
    expect(c.elements).toEqual([expect.objectContaining({ k: "sys", quoi: "nom", siege: 0, nom: "Famille" })]);
  });
  it("mentions (décision n° 25) : découpe, siège cité par sa clé d'unicité, mise en évidence chez la personne citée seulement", () => {
    expect(morceaux("salut @Bob, et @Lea-")).toEqual([
      { lien: false, t: "salut " },
      { lien: false, t: "@Bob", mention: true },
      { lien: false, t: ", et " },
      { lien: false, t: "@Lea", mention: true },
      { lien: false, t: "-" },
    ]);
    // Adresse e-mail, « @ » seul, « @@x » : pas des mentions ; accents gardés.
    expect(morceaux("a@b.fr @ @@x").some((m) => m.mention)).toBe(false);
    expect(morceaux("@Chloé")).toEqual([{ lien: false, t: "@Chloé", mention: true }]);
    // Dans un lien : jamais une mention.
    expect(morceaux("https://x.fr/@bob")).toEqual([{ lien: true, t: "https://x.fr/@bob" }]);
    const c = conv(0);
    c.monProfil("Ana", 3);
    c.message(4, 1, 3, env(1, { k: "profil", pseudo: "Hugo", couleur: 1, avatar: null }));
    expect(c.siegeMentionne("ANA")).toBe(0);
    expect(c.siegeMentionne("hugo")).toBe(1);
    expect(c.siegeMentionne("Personne")).toBeNull();
    c.message(5, 1, 3, env(2, { k: "texte", x: "@ana tu viens ?" }));
    c.message(6, 1, 3, env(3, { k: "texte", x: "@Hugo moi-même" }));
    const [pourMoi, pasPourMoi] = bulles(c);
    expect(c.mentionneMoi(pourMoi!)).toBe(true);
    expect(c.mentionneMoi(pasPourMoi!)).toBe(false);
  });
});

// Campagne d'essais du 6 décembre (décision n° 5) : carnet des profils et lignes sur l'historique.
describe("carnet des profils et historique", () => {
  const sig = new Uint8Array(64);
  it("carnet : remplit seulement les sièges sans profil ; jamais le nôtre", () => {
    const c = conv(2);
    c.message(5, 1, 3, env(1, { k: "profil", pseudo: "Bruno", couleur: 4, avatar: null }));
    c.message(9, 0, 3, env(2, { k: "carnet", p: [{ siege: 0, pseudo: "Alice", couleur: 1, sig }, { siege: 1, pseudo: "Faux", couleur: 2, sig }, { siege: 2, pseudo: "Moi", couleur: 3, sig }] }));
    expect(c.nom(0).pseudo).toBe("Alice");
    expect(c.nom(1).pseudo).toBe("Bruno");
    expect(c.nom(2).pseudo).toBeNull();
    expect(c.couleur(0)).toBe(1);
  });
  it("carnet : même règle d'unicité qu'un profil (deux membres déjà là, même pseudonyme : aucun ne le garde)", () => {
    const c = conv(2);
    c.message(5, 1, 3, env(1, { k: "profil", pseudo: "Alice", couleur: 4, avatar: null }));
    c.carnet(9, [{ siege: 0, pseudo: "alice", couleur: 1 }]);
    expect(c.nom(0).pseudo).toBeNull();
    expect(c.nom(1).pseudo).toBeNull();
    expect(c.elements.some((e) => e.k === "sys" && e.quoi === "double")).toBe(true);
  });
  const ns = (c: Conversation) => c.elements.filter((e) => e.k === "sys" && e.quoi === "expires").map((e) => (e as { n: number | null }).n);
  it("0x11 : une ligne par accueil, rien pour 0 ; page ouverte après l'accueil précédent : sans nombre", () => {
    const c = conv();
    c.accueil(4);
    c.expires(0);
    c.expires(12);
    expect(c.elements).toEqual([expect.objectContaining({ k: "sys", quoi: "expires", n: null })]);
  });
  it("0x11 : nombre exact quand chaque trame comptée est un message reçu ici sans être vu", () => {
    const c = conv();
    c.accueil(4); // premier accueil de la page : compte de départ inconnu
    c.message(5, 1, 3, env(1, { k: "texte", x: "pas vu" }));
    c.message(6, 2, 3, env(2, { k: "texte", x: "pas vu non plus" }));
    c.message(7, 2, 3, env(3, { k: "texte", x: "vu" }));
    c.message(8, 0, 3, env(4, { k: "texte", x: "le mien" }));
    c.message(9, 2, 3, env(5, { k: "reaction", cible: id(3), emoji: "👍" }));
    c.marquerVu(hex(3), 1);
    // Effacés pendant que l'appareil était là : seuls les deux messages d'autres jamais vus
    // comptent ; le vu, le nôtre et une annexe effacée non.
    for (const s of [5, 6, 7, 8, 9]) c.efface(s);
    c.accueil(9);
    c.expires(2);
    expect(ns(c)).toEqual([2]);
    // Compte remis à zéro à chaque accueil, comme celui du serveur.
    c.accueil(9);
    c.expires(1);
    expect(ns(c)).toEqual([2, null]);
  });
  it("0x11 : trames inconnues (réactions jamais reçues pendant l'absence) → sans nombre", () => {
    const c = conv();
    c.accueil(4);
    c.message(5, 1, 3, env(1, { k: "texte", x: "pas vu" }));
    c.efface(5);
    c.accueil(5);
    c.expires(3);
    expect(ns(c)).toEqual([null]);
  });
  it("0x11 : 0x0E d'un rang déjà vu à l'accueil (renvoi, qu'on ne sait pas rattacher) → sans nombre au suivant", () => {
    const c = conv();
    c.accueil(4);
    c.message(5, 1, 3, env(1, { k: "texte", x: "pas vu" }));
    c.message(6, 1, 3, env(2, { k: "texte", x: "pas vu" }));
    c.accueil(6);
    c.efface(5); // renvoyé après l'accueil : compté par le serveur avant lui
    c.efface(6);
    c.accueil(6);
    c.expires(2);
    expect(ns(c)).toEqual([null]);
  });
  it("historique : une ligne par sorte, une seule fois", () => {
    const c = conv();
    c.historique("arrivee");
    c.historique("arrivee");
    c.historique("retour");
    expect(c.elements).toEqual([expect.objectContaining({ k: "sys", quoi: "historique", sorte: "arrivee" }), expect.objectContaining({ k: "sys", quoi: "historique", sorte: "retour" })]);
  });
});

describe("effacement après lecture, côté expéditeur (9 décembre)", () => {
  const H = 3600_000;
  /** Notre message accepté à t = 1000 ; `membres` : sièges du salon (0 = moi). */
  function envoi(membres = [0, 1, 2]) {
    const t = { v: 0 };
    const c = new Conversation(0, cle, () => t.v);
    c.liste(membres, 0);
    c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres });
    c.elements.length = 0;
    c.envoye(1, { sorte: "texte", texte: "moi" }, 2);
    c.chiffre(1, id(7));
    t.v = 1000;
    c.accepte(1, 12);
    return { c, t, b: bulles(c)[0]! };
  }
  const vu = (c: Conversation, seq: number, siege: number, heureLecteur = 5) => c.message(seq, siege, 3, { id: id(100 + seq), heureMs: heureLecteur, regle: 0, message: { k: "vu", ids: [id(7)] } });

  it("un lecteur : rien avant son « vu », puis l'heure LOCALE de réception (jamais celle du lecteur)", () => {
    const { c, t, b } = envoi([0, 1]);
    t.v = 50_000;
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    expect(c.vuLe.has(b.cle)).toBe(false);
    t.v = 60_000;
    vu(c, 13, 1, 999_999_999);
    expect(c.debutExpediteur(b, 70_000)).toBe(60_000);
  });

  it("trois lecteurs à des moments différents : départ au dernier « vu » ; « 1/3 lu » entre-temps", () => {
    const { c, t, b } = envoi([0, 1, 2, 3]);
    t.v = 10_000;
    vu(c, 13, 2);
    expect([b.vus, b.attendus]).toEqual([[2], [1, 2, 3]]);
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    t.v = 20_000;
    vu(c, 14, 3);
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    t.v = 90_000;
    vu(c, 15, 1);
    expect(c.debutExpediteur(b, t.v)).toBe(90_000);
    // Fixé : un accusé de plus (doublon) ne le repousse jamais.
    t.v = 200_000;
    vu(c, 16, 1);
    expect(c.debutExpediteur(b, t.v)).toBe(90_000);
  });

  it("un lecteur qui ne lit jamais : départ 24 h après l'envoi, pas avant", () => {
    const { c, b } = envoi([0, 1]);
    expect(c.debutExpediteur(b, 1000 + 24 * H - 1)).toBeNull();
    expect(c.debutExpediteur(b, 1000 + 24 * H)).toBe(1000 + 24 * H);
    expect(c.debutExpediteur(b, 1000 + 30 * H)).toBe(1000 + 24 * H);
  });

  it("dernier « vu » arrivé après 24 h : jamais plus tard que le plafond", () => {
    const { c, t, b } = envoi([0, 1]);
    t.v = 1000 + 25 * H;
    vu(c, 13, 1);
    expect(c.debutExpediteur(b, t.v)).toBe(1000 + 24 * H);
  });

  it("un lecteur qui part (ou est exclu) n'est plus attendu ; arrivé après l'envoi : jamais attendu", () => {
    const { c, t, b } = envoi([0, 1, 2]);
    c.groupe({ ajoutes: [3], retires: [], createurRevenu: false, membres: [0, 1, 2, 3] });
    t.v = 10_000;
    vu(c, 13, 1);
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    t.v = 30_000;
    c.depart(2, true);
    expect([b.vus, b.attendus]).toEqual([[1], [1]]);
    expect(c.debutExpediteur(b, t.v)).toBe(10_000); // dans le doute, plus tôt
  });

  it("lecteur revenu avec une autre clé (reprise) : attendu pour les messages envoyés ensuite", () => {
    const { c, t, b } = envoi([0, 1]);
    c.groupe({ ajoutes: [1], retires: [1], createurRevenu: false, membres: [0, 1] });
    expect(b.attendus).toEqual([]); // il ne peut plus lire l'ancien
    c.envoye(2, { sorte: "texte", texte: "après" } as never, 2);
    c.chiffre(2, new Uint8Array(16).fill(77));
    c.accepte(2, 40);
    const b2 = c.bulle("4d".repeat(16))!;
    expect(b2.attendus).toEqual([1]);
    expect(c.debutExpediteur(b2, t.v + 60_000)).toBeNull();
  });

  it("seul lecteur parti sans lire : départ à l'envoi (plus tôt, jamais plus tard)", () => {
    const { c, b } = envoi([0, 1]);
    c.groupe({ ajoutes: [], retires: [1], createurRevenu: false, membres: [0] });
    expect(c.debutExpediteur(b, 5000)).toBe(1000);
  });

  it("vocal et pièce jointe : « ouvert » ou « téléchargé » vaut « vu »", () => {
    const t = { v: 0 };
    const c = new Conversation(0, cle, () => t.v);
    c.liste([0, 1, 2], 0);
    c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: [0, 1, 2] });
    c.elements.length = 0;
    c.pieceEnvoi(-1, { nom: "v.webm", mime: "audio/webm", taille: 9, sorte: "vocal", dureeMs: 3000 });
    c.rattacher(-1, 1);
    c.chiffre(1, id(7));
    t.v = 1000;
    c.accepte(1, 12);
    const b = bulles(c)[0]!;
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    t.v = 4000;
    c.message(13, 1, 3, { id: id(50), heureMs: 1, regle: 0, message: { k: "piece_ouverte", ids: [id(7)] } });
    expect(c.debutExpediteur(b, t.v)).toBeNull();
    t.v = 8000;
    c.message(14, 2, 3, { id: id(51), heureMs: 1, regle: 0, message: { k: "piece_telechargee", ids: [id(7)] } });
    expect(c.debutExpediteur(b, t.v)).toBe(8000);
  });

  it("rechargement : un message dont le compte n'était pas parti part de son heure d'envoi ; un départ gardé ne bouge pas", () => {
    const t = { v: 0 };
    const c = new Conversation(0, cle, () => t.v);
    c.liste([0, 1], 0);
    c.groupe({ ajoutes: [], retires: [], createurRevenu: false, membres: [0, 1] });
    c.elements.length = 0;
    // Journal relu : nos deux messages (heure d'envoi 1000 et 2000), un départ gardé pour le second.
    c.message(12, 0, 3, { id: id(7), heureMs: 1000, regle: 2, message: { k: "texte", x: "a" } });
    c.message(13, 0, 3, { id: id(8), heureMs: 2000, regle: 2, message: { k: "texte", x: "b" } });
    c.message(14, 1, 3, { id: id(9), heureMs: 3000, regle: 2, message: { k: "texte", x: "c" } });
    const [a, b, d] = bulles(c);
    c.marquerVu(b!.cle, 50_000);
    c.departsApresRechargement();
    expect(c.debutExpediteur(a!, 10 ** 9)).toBe(1000);
    expect(c.debutExpediteur(b!, 10 ** 9)).toBe(50_000);
    expect(c.vuLe.has(d!.cle)).toBe(false); // message d'un autre : son propre compte, à l'affichage
  });

  it("message d'un autre : inchangé (jamais par cette règle)", () => {
    const c = conv();
    c.message(5, 1, 3, env(1, { k: "texte", x: "a" }));
    expect(c.debutExpediteur(bulles(c)[0]!, 10 ** 12)).toBeNull();
  });
});
