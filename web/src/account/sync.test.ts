// « Partages » ↔ coffre privé du compte (spec §33, D42-30) : format des listes `envois` et
// `salons` (celui d'avant le 25 novembre), lien de partage d'un envoi compris (5 décembre), jamais de
// mot de passe ; fusion à
// l'ouverture ; anciens formats de `recus` et `rejoints` retirés ; reçus (D42-75) au format f: 2 ; entrée finie depuis 7 jours retirée du coffre.
import { describe, expect, it } from "vitest";
import { GARDE_APRES_FIN_MS, nettoyer, type Partage } from "../storage/partages";
import { RECENT_MS, ajouterEntree, clesDuCoffre, deCoffre, fusionner, remplacerEntree, retirerEntree, versCoffre } from "./sync";
import { priveVide, type CoffrePrive } from "./vaults";

const T0 = Date.UTC(2026, 10, 26, 9, 0);
const G = (c: string) => "https://shh.test/s#m" + c.repeat(43);
function envoi(c: string, o: Partial<Partage> = {}): Partage {
  return nettoyer({ id: c.repeat(22), sorte: "envoi", origine: "local", gestion: G(c), invitation: "", nom: "Devis", taille: 9, elements: 2, creeLe: T0, echeance: T0 + 3600_000, ouvertures: 1, ouverturesMax: 3, etat: "actif", vuLe: T0, finLe: 0, detruitIci: false, ...o })!;
}
const salon = (c: string): Partage =>
  nettoyer({ id: c.repeat(22), sorte: "salon", origine: "local", gestion: "https://shh.test/room#s" + c.repeat(43), invitation: "https://shh.test/room#c" + c.repeat(43), nom: "", taille: 0, elements: 0, creeLe: T0, echeance: T0 + 3600_000, ouvertures: 0, ouverturesMax: 0, etat: "actif", vuLe: T0, finLe: 0, detruitIci: false })!;

const RETOUR = { jeton: "j".repeat(43), siege: 4, kMaitre: "k".repeat(43), pseudo: "Lou", couleur: 3 };
const INV = (c: string) => "https://shh.test/room#c" + c.repeat(43);
const rejoint = (c: string, o: Partial<Partage> = {}): Partage =>
  nettoyer({ id: c.repeat(22), sorte: "rejoint", origine: "local", gestion: "", invitation: INV(c), nom: "Famille", taille: 0, elements: 0, creeLe: T0, echeance: T0 + 3600_000, ouvertures: 0, ouverturesMax: 0, etat: "actif", vuLe: T0, finLe: 0, detruitIci: false, retour: RETOUR, ...o })!;

describe("Partages ↔ coffre privé", () => {
  it("salons rejoints (D42-69) : liste rejoints, nom et retour d'un clic, jamais de lien de gestion ni de mot de passe ; aller-retour", () => {
    const v = versCoffre(rejoint("e"));
    expect(v).toEqual({ id: "e".repeat(22), cree: T0, expire: T0 + 3600_000, invitation: INV("e"), libelle: "Famille", jeton: RETOUR.jeton, siege: 4, k_maitre: RETOUR.kMaitre, pseudo: "Lou", couleur: 3 });
    expect(deCoffre("rejoints", v, T0)).toMatchObject({ sorte: "rejoint", origine: "compte", gestion: "", invitation: INV("e"), nom: "Famille", retour: RETOUR });
    // Salon créé : son retour aussi.
    expect(deCoffre("salons", versCoffre({ ...salon("b"), retour: RETOUR, nom: "Projet" }), T0)).toMatchObject({ sorte: "salon", nom: "Projet", retour: RETOUR });
    // Retour mal formé : l'entrée reste, sans retour.
    expect(deCoffre("rejoints", { ...v, jeton: "court" }, T0)!.retour).toBeUndefined();
    let c = ajouterEntree(priveVide(), rejoint("e"));
    expect(c.rejoints).toHaveLength(1);
    expect(ajouterEntree(c, { ...rejoint("e"), id: "z".repeat(22) })).toBe(c);
    c = retirerEntree(c, rejoint("e"));
    expect(c.rejoints).toEqual([]);
  });

  it("remplacerEntree : nouveau nom ou retour oublié remplacent l'entrée ; entrée scellée fermée ici : le coffre garde la sienne", () => {
    const c = ajouterEntree(priveVide(), rejoint("e"));
    const renomme = remplacerEntree(c, rejoint("e", { nom: "Amis" }));
    expect(renomme.rejoints.map((v) => v.libelle)).toEqual(["Amis"]);
    const oublie = remplacerEntree(c, rejoint("e", { retour: undefined }));
    expect(oublie.rejoints[0]).not.toHaveProperty("jeton");
    const ferme = { ...rejoint("e", { retour: undefined, nom: "" }), scelle: { iv: "aaaa", ct: "bbbb" } };
    expect(remplacerEntree(c, ferme)).toBe(c);
  });

  it("fusion : un salon gardé ici sans retour reprend celui du coffre (completer) ; les rejoints valides restent", () => {
    const coffre: CoffrePrive = { ...priveVide(), rejoints: [versCoffre(rejoint("e")), { id: "ancien" }] };
    const r = fusionner([rejoint("e", { retour: undefined, nom: "" })], coffre, T0);
    expect(r.completer).toHaveLength(1);
    expect(r.completer[0]).toMatchObject({ nom: "Famille", retour: RETOUR });
    expect(r.importer).toEqual([]);
    expect(r.coffre!.rejoints).toHaveLength(1);
    // Scellé ici (verrou) : rien à compléter.
    expect(fusionner([{ ...rejoint("e", { retour: undefined }), scelle: { iv: "aaaa", ct: "bbbb" } }], coffre, T0).completer).toEqual([]);
  });

  it("format du coffre : envoi et salon (champs fixés) ; aller-retour sans perte des champs gardés", () => {
    expect(versCoffre(envoi("a"))).toEqual({ id: "a".repeat(22), cree: T0, expire: T0 + 3600_000, gestion: G("a"), taille: 9, elements: 2, ouvertures_max: 3, libelle: "Devis" });
    expect(versCoffre(envoi("a", { nom: "" }))).not.toHaveProperty("libelle");
    expect(versCoffre(salon("b"))).toEqual({ id: "b".repeat(22), cree: T0, expire: T0 + 3600_000, gestion: salon("b").gestion, invitation: salon("b").invitation, libelle: "" });
    expect(deCoffre("envois", versCoffre(envoi("a")), T0)).toMatchObject({ origine: "compte", gestion: G("a"), nom: "Devis", taille: 9, elements: 2, ouverturesMax: 3, ouvertures: 0 });
    expect(deCoffre("salons", versCoffre(salon("b")), T0)).toMatchObject({ origine: "compte", sorte: "salon", invitation: salon("b").invitation });
    // Lien de partage de l'envoi : « Copier le lien » marche aussi sur les autres appareils.
    const lien = "https://shh.test/s#" + "p".repeat(43);
    expect(deCoffre("envois", versCoffre(envoi("a", { lien })), T0)).toMatchObject({ lien });
    // Mal formée (lien de partage à la place du lien de gestion) : null.
    expect(deCoffre("envois", { ...versCoffre(envoi("a")), gestion: "https://shh.test/s#" + "k".repeat(43) }, T0)).toBeNull();
  });

  it("ajout et retrait par lien de gestion (pas de doublon)", () => {
    let c: CoffrePrive = priveVide();
    c = ajouterEntree(c, envoi("a"));
    expect(ajouterEntree(c, { ...envoi("a"), id: "z".repeat(22) })).toBe(c);
    c = ajouterEntree(c, salon("b"));
    expect(c.envois).toHaveLength(1);
    expect(c.salons).toHaveLength(1);
    c = retirerEntree(c, { ...envoi("a"), id: "z".repeat(22) });
    expect(c.envois).toEqual([]);
  });

  it("fusion : l'appareil reçoit le coffre, le coffre reçoit l'appareil ; retiré ailleurs → retiré ici ; recus vidé, ancien rejoints mal formé retiré ; pass gardé", () => {
    const local = [envoi("a"), { ...envoi("c"), origine: "compte" as const }];
    const coffre: CoffrePrive = { ...priveVide(), envois: [versCoffre(envoi("b"))], salons: [versCoffre(salon("d"))], recus: [{ id: "r" }], rejoints: [{ id: "j" }], pass: [{ id: "p" }], cleVerifiee: "2026-11" };
    // Envoi local créé il y a plus de RECENT_MS (PG-3) : écrit tout de suite.
    const r = fusionner(local, coffre, T0 + RECENT_MS);
    expect(r.importer.map((p) => p.gestion)).toEqual([G("b"), salon("d").gestion]);
    expect(r.retirer).toEqual(["c".repeat(22)]);
    expect(r.coffre!.envois.map((v) => v.gestion)).toEqual([G("b"), G("a")]);
    expect(r.coffre!.recus).toEqual([]);
    expect(r.coffre!.rejoints).toEqual([]);
    expect(r.coffre!.pass).toEqual([{ id: "p" }]);
    expect(r.coffre!.cleVerifiee).toBe("2026-11"); // mois de la clé vérifiée gardé (rappel des 6 mois)
    // Rien de changé : pas d'écriture.
    expect(fusionner([envoi("a")], { ...priveVide(), envois: [versCoffre(envoi("a"))] }, T0).coffre).toBeNull();
  });

  // Partages reçus (D42-75) : liste `recus` au format `f: 2` (lien de partage, jamais le mot de
  // passe) ; une entrée d'un ancien format est retirée ; un reçu de la page « /s » (origine
  // « local ») entre dans le coffre par l'écriture DIFFÉRÉE, jamais par l'écriture immédiate.
  it("reçus (D42-75) : aller-retour au format f: 2 ; ancien format retiré ; reçu local → différé", () => {
    const LIEN = "https://shh.test/s#" + "k".repeat(43);
    const r0 = nettoyer({ id: "r".repeat(22), sorte: "recu", origine: "local", gestion: "", invitation: "", lien: LIEN, nom: "Photos", taille: 10, elements: 2, creeLe: T0, echeance: T0 + 3600_000, ouvertures: 4, ouverturesMax: 0, etat: "actif", vuLe: T0, finLe: 0, detruitIci: false })!;
    const v = versCoffre(r0);
    expect(v).toEqual({ id: "r".repeat(22), f: 2, cree: T0, expire: T0 + 3600_000, lien: LIEN, taille: 10, elements: 2, restantes: 4, libelle: "Photos" });
    expect(JSON.stringify(v)).not.toMatch(/mot|pass|gestion|invitation/);
    expect(deCoffre("recus", v, T0)).toMatchObject({ sorte: "recu", origine: "compte", lien: LIEN, nom: "Photos", ouvertures: 4, vuLe: T0 });
    // Ancien format (historique retiré le 25 novembre), lien avec mot de passe : refusés.
    expect(deCoffre("recus", { ...v, f: undefined }, T0)).toBeNull();
    expect(deCoffre("recus", { ...v, lien: LIEN + ".mdp" }, T0)).toBeNull();
    const c = ajouterEntree(priveVide(), r0);
    expect(c.recus).toEqual([v]);
    expect(retirerEntree(c, r0).recus).toEqual([]);
    // Fusion : reçu du coffre importé ; reçu local absent du coffre → différé, pas dans l'écriture immédiate.
    const autre = { ...r0, id: "s".repeat(22), lien: "https://shh.test/s#l" + "q".repeat(43) };
    const f = fusionner([autre], { ...priveVide(), recus: [v, { id: "vieux", lien: "x" }] }, T0);
    expect(f.importer.map((p) => p.lien)).toEqual([LIEN]);
    expect(f.differer.map((p) => p.lien)).toEqual([autre.lien]);
    expect(f.coffre!.recus).toEqual([v]); // ancien retiré, local pas encore écrit
    expect(fusionner([autre], { ...priveVide(), recus: [v] }, T0).coffre).toBeNull();
    // Déjà dans le coffre : rien à différer.
    expect(fusionner([r0], { ...priveVide(), recus: [v] }, T0).differer).toEqual([]);
  });

  // Campagne d'essais du 6 décembre.
  it("PG-3 : envoi créé ici depuis moins de RECENT_MS → différé, pas écrit aussitôt ; au-delà → écrit", () => {
    const r = fusionner([envoi("a")], priveVide(), T0 + RECENT_MS - 1);
    expect(r.coffre).toBeNull();
    expect(r.differer.map((p) => p.gestion)).toEqual([G("a")]);
    const s = fusionner([envoi("a")], priveVide(), T0 + RECENT_MS);
    expect(s.differer).toEqual([]);
    expect(s.coffre!.envois.map((v) => v.gestion)).toEqual([G("a")]);
  });

  it("PG-2 : entrée retirée ici, encore dans le coffre (retrait pas encore écrit) : retirée du coffre, jamais réimportée", () => {
    const coffre: CoffrePrive = { ...priveVide(), envois: [versCoffre(envoi("a")), versCoffre(envoi("b"))] };
    expect([...clesDuCoffre(coffre)].sort()).toEqual(["#m" + "a".repeat(43), "#m" + "b".repeat(43)]);
    const r = fusionner([], coffre, T0, ["#m" + "a".repeat(43)]);
    expect(r.importer.map((p) => p.gestion)).toEqual([G("b")]);
    expect(r.coffre!.envois.map((v) => v.gestion)).toEqual([G("b")]);
    // Sans retrait en attente : les deux reviennent.
    expect(fusionner([], coffre, T0).importer).toHaveLength(2);
  });

  it("salon changé ici et pas encore écrit : écriture différée ; identique, ou scellé : rien", () => {
    const coffre: CoffrePrive = { ...priveVide(), rejoints: [versCoffre(rejoint("e"))] };
    expect(fusionner([rejoint("e")], coffre, T0).differer).toEqual([]);
    const r = fusionner([rejoint("e", { nom: "Amis" })], coffre, T0);
    expect(r.differer.map((p) => p.nom)).toEqual(["Amis"]);
    expect(r.coffre).toBeNull();
    expect(fusionner([{ ...rejoint("e", { retour: undefined, nom: "" }), scelle: { iv: "aaaa", ct: "bbbb" } }], coffre, T0).differer).toEqual([]);
  });

  it("fini depuis 7 jours à l'heure du serveur : retiré du coffre, pas importé ; horloge de l'appareil seule : gardé", () => {
    const vieux = versCoffre(envoi("a", { echeance: T0 }));
    expect(fusionner([], { ...priveVide(), envois: [vieux] }, T0 + 9 * GARDE_APRES_FIN_MS).coffre).toBeNull();
    const r = fusionner([], { ...priveVide(), envois: [vieux] }, T0, [], T0 + GARDE_APRES_FIN_MS);
    expect(r.importer).toEqual([]);
    expect(r.coffre!.envois).toEqual([]);
  });

  it("entrée libre (D42-113) : graine de retour gardée dans les deux listes ; mot de passe (créateur) dans « salons » seulement, jamais dans « rejoints »", () => {
    const graine = "g".repeat(43);
    const avecGraine = { ...RETOUR, graineRetour: graine };
    const v = versCoffre(rejoint("e", { retour: { ...avecGraine, mdp: "Kq7!mP2#x?a" } }));
    expect(v.graine_retour).toBe(graine);
    expect(v.mdp).toBeUndefined();
    expect(deCoffre("rejoints", v, T0)!.retour).toEqual(avecGraine);
    const s2 = versCoffre({ ...salon("b"), retour: { ...avecGraine, mdp: "Kq7!mP2#x?a" } });
    expect(s2).toMatchObject({ graine_retour: graine, mdp: "Kq7!mP2#x?a" });
    expect(deCoffre("salons", s2, T0)!.retour).toEqual({ ...avecGraine, mdp: "Kq7!mP2#x?a" });
    // Ancienne entrée sans ces champs : relue telle quelle ; valeurs mal formées : ignorées.
    expect(deCoffre("salons", versCoffre({ ...salon("b"), retour: RETOUR }), T0)!.retour).toEqual(RETOUR);
    expect(deCoffre("salons", { ...s2, graine_retour: "court", mdp: "a\u0000b" }, T0)!.retour).toEqual(RETOUR);
  });
});
