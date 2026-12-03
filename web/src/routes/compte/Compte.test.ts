// @vitest-environment happy-dom
// Page Compte (/account ; Profil et Paramètres réunis le 25 novembre ; conception du compte par
// passkey §3.4 à §3.6, conception compte §21.5, §21.15.3) : profil (photo ré-encodée sur
// l'appareil, pseudo unique, carte « Votre compte » qui dit aussi ses erreurs), sections (plus d'adresse, de mot de passe ni de double authentification), « Passkeys » (libellé,
// mois, « liée à cet appareil », « ouvre vos données », « cette passkey », ajout, renommage,
// retrait jamais de la dernière, confirmation par passkey si la session n'est plus récente),
// « Clé de récupération » (nouvelle clé), suppression par un geste de passkey. Le module de compte
// est remplacé par un double.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { attendre, bouton, demonter, erreurDe, monter, presser, saisir } from "./pages.test-helper";

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const CLE = "AB12-CD34-EF56-GH78-JK90-MN12-PQ3";
const PK = (o: object = {}) => ({ id: "AQID", ajoutee: "2026-11", nom: "iPhone", synchronisable: true, ouvre: true, courante: true, ...o });
const C = vi.hoisted(() => ({
  etatCompte: vi.fn(),
  listePasskeys: vi.fn(),
  preparerReauth: vi.fn(),
  confirmerParPasskey: vi.fn(),
  preparerAjout: vi.fn(),
  ajouterPasskey: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
  nommerPasskey: vi.fn(),
  retirerPasskey: vi.fn(),
  preparerNouvelleCle: vi.fn(),
  enregistrerNouvelleCle: vi.fn(),
  groupeAVerifier: vi.fn(),
  appareils: vi.fn(),
  supprimerTout: vi.fn(),
  seDeconnecter: vi.fn(),
  ecrireProfil: vi.fn(),
  pseudoLibre: vi.fn(),
  changerPseudo: vi.fn(),
  verifierSaisie: vi.fn(),
  offresDuCompte: vi.fn(),
  goDuCompte: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
// « Mes capacités » (D42-82) : reste gratuit du jour de la connexion (GET /api/shares/day-left).
const J = vi.hoisted(() => ({ freeDayToday: vi.fn() }));
vi.mock("../../index", async (orig) => ({ ...(await orig<object>()), ...J }));
// L'illustration de fin ne s'anime pas ici (happy-dom rejette les animations annulées au démontage).
vi.mock("../../ui/motion", async (orig) => ({ ...(await orig<object>()), reducedMotion: () => true }));
const AV = vi.hoisted(() => ({ reencoder: vi.fn() }));
vi.mock("../../ui/avatar", async (orig) => ({ ...(await orig<object>()), ...AV }));
const { CompteError, account, REGLAGES_DEFAUT } = await import("../../account/session.svelte");
const { default: Compte } = await import("./Compte.svelte");
const ETAT = { creeLe: "2026-11-14", palier: "neuf", confirmeLe: "2026-11-21", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 1, salonsJour: 1, offre: 0, salonsMois: null };

beforeEach(() => {
  setLang("fr");
  for (const f of [...Object.values(C), ...Object.values(AV), ...Object.values(J)]) f.mockReset();
  J.freeDayToday.mockResolvedValue({ octets: 3 * 1024 ** 3, creations: 2 });
  C.goDuCompte.mockResolvedValue(null);
  C.etatCompte.mockResolvedValue(ETAT);
  C.listePasskeys.mockResolvedValue([PK(), PK({ id: "BAUG", nom: null, synchronisable: false, ouvre: false, courante: false })]);
  C.preparerReauth.mockResolvedValue(undefined);
  C.confirmerParPasskey.mockResolvedValue(undefined);
  C.preparerAjout.mockResolvedValue("pret");
  C.ajouterPasskey.mockResolvedValue("ajoutee");
  C.retirerPasskey.mockResolvedValue(true);
  C.preparerNouvelleCle.mockResolvedValue(CLE);
  C.enregistrerNouvelleCle.mockResolvedValue(undefined);
  C.groupeAVerifier.mockReturnValue(1);
  C.appareils.mockResolvedValue([]);
  C.ecrireProfil.mockImplementation(async (p: object) => void (account.profil = { ...account.profil!, ...p }));
  C.pseudoLibre.mockResolvedValue(true);
  C.verifierSaisie.mockResolvedValue({});
  C.offresDuCompte.mockResolvedValue([]);
  account.etat = "ouvert";
  account.profil = { pseudo: "Lea", photo: null, langue: "fr", reglages: { ...REGLAGES_DEFAUT }, pass: null };
});
afterEach(() => {
  demonter();
  account.etat = "absent";
  account.profil = undefined;
  account.cleLocale = account.recupere = false;
});

describe("page Compte : une seule page, sans doublon", () => {
  it("titre « Compte » ; sections dans l'ordre, sans Offre à part ; « Se déconnecter » une seule fois ; ni export, ni « Garder les liens »", async () => {
    await monter(Compte);
    expect(document.querySelector("h1")!.textContent).toBe("Compte");
    const titres = [...document.querySelectorAll("h2")].map((h) => h.textContent);
    // 2 décembre (D42-65) : Appareils et Passkeys réunis ; plus de Confidentialité (ni « Proposer
    // mon pseudo et ma photo », ni « Rester connecté ») ; plus de « Effacer les données de cet appareil ».
    expect(titres).toEqual(["Profil", "Mes capacités", "Appareils et passkeys", "Clé de récupération", "Vos données"]);
    expect(texte()).not.toMatch(/Proposer mon pseudo|Rester connecté|Effacer les données de cet appareil/);
    expect([...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Se déconnecter")).toHaveLength(1);
    expect(texte()).not.toMatch(/Exporter|Garder les liens|historique des liens|Paramètres/);
    // Offre dite une fois (carte « Votre compte »).
    expect(texte().match(/Voir les offres/g)).toHaveLength(1);
  });

  it("« Se déconnecter » : session fermée, puis la page de connexion", async () => {
    C.seDeconnecter.mockResolvedValue(undefined);
    await monter(Compte);
    await presser("Se déconnecter");
    expect(C.seDeconnecter).toHaveBeenCalledOnce();
    expect(location.pathname).toBe("/account/sign-in");
  });
});

// Bug du 25 novembre : « le rectangle n'affiche rien, comme s'il restait en chargement ». La carte
// « Votre compte » restait en squelette (aria-busy) quand GET /api/account échouait ou ne répondait
// pas : l'erreur partait dans un bandeau en haut de page. Elle est dite dans la carte, avec
// « Réessayer » ; une requête sans réponse échoue au bout de 15 s.
describe("carte « Votre compte »", () => {
  it("réponse : date, palier, offre ; plus de squelette", async () => {
    await monter(Compte);
    const carte = document.querySelector("[data-carte-compte]")!;
    expect(carte.getAttribute("aria-busy")).toBeNull();
    expect(carte.textContent!.replace(/\s+/g, " ")).toContain("Membre depuis le 14 novembre 2026");
    expect(carte.textContent).toContain("Gratuit");
  });

  it("échec de GET /api/account : l'erreur est dans la carte (plus de squelette), « Réessayer » recharge", async () => {
    C.etatCompte.mockRejectedValueOnce(new CompteError(0, "reseau"));
    await monter(Compte);
    const carte = () => document.querySelector("[data-carte-compte]")!;
    expect(carte().getAttribute("aria-busy")).toBeNull();
    expect(carte().querySelector(".sq")).toBeNull();
    expect(carte().querySelector("[data-carte-erreur]")!.textContent!.length).toBeGreaterThan(0);
    await presser("Réessayer");
    expect(C.etatCompte).toHaveBeenCalledTimes(2);
    expect(carte().textContent!.replace(/\s+/g, " ")).toContain("Membre depuis le 14 novembre 2026");
  });

  it("aucune réponse : au bout de 15 s, l'erreur réseau au lieu d'un chargement sans fin", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      C.etatCompte.mockReturnValueOnce(new Promise(() => undefined));
      await monter(Compte);
      expect(document.querySelector("[data-carte-compte]")!.getAttribute("aria-busy")).toBe("true");
      await vi.advanceTimersByTimeAsync(15_000);
      await attendre();
      expect(document.querySelector("[data-carte-compte]")!.getAttribute("aria-busy")).toBeNull();
      expect(document.querySelector("[data-carte-erreur]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("palier confirmé ; plus de bandeau de bannissement (compte banni effacé, D42-60)", async () => {
    C.etatCompte.mockResolvedValue({ ...ETAT, palier: "confirme", confirmeLe: null, limites: { salons: 3, places: 10, heures: 24 } });
    await monter(Compte);
    expect(texte()).toContain("Confirmé : 3 salons à la fois, 10 places.");
    expect(texte()).not.toMatch(/banni|ne peut plus créer de salon/i);
  });
});

// Bug du 28 novembre : la carte disait toujours « Gratuit » (elle lisait `profil.pass`, que rien
// n'écrit). Elle lit l'offre comme la suppression du compte (offresDuCompte() : coffre privé et
// appareil, lecture locale). Rien à gérer dans la carte (D42-44) : un achat = une période.
describe("carte « Votre compte » : offre", () => {
  const AB = (o: object = {}) => ({ id: "p1", offre: "plus", fin: "2026-12-27", offert: false, ...o });
  const offre = () => document.querySelector("[data-carte-offre-texte]")!.textContent!.replace(/\s+/g, " ").trim();

  it("offre rangée dans le coffre, profil.pass vide : l'offre et sa date, plus « Gratuit » ; aucun bouton d'arrêt", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    account.profil = { ...account.profil!, pass: null };
    await monter(Compte);
    expect(offre()).toBe("Plus jusqu'au 26 décembre 2026");
    expect(document.querySelector("[data-carte-compte]")!.textContent).not.toContain("Gratuit");
    expect(document.querySelector("[data-carte-offre]")!.getAttribute("data-carte-offre")).toBe("plus");
    // Encadré « Votre offre » (D42-65) : nom en grand, ce qu'elle donne ; Plus : « Changer d'offre ».
    expect(document.querySelector("[data-votre-offre]")!.getAttribute("data-votre-offre")).toBe("plus");
    expect(document.querySelector("[data-votre-offre]")!.textContent).toContain("Appels audio et vidéo sans limite");
    expect(texte().match(/Changer d'offre/g)).toHaveLength(1);
    expect(texte()).not.toContain("Voir les offres");
    // Paiement unique : ni renouvellement ni abonnement à l'écran, rien à arrêter.
    expect(document.querySelector("[data-carte-arret], [data-carte-arret-fait]")).toBeNull();
    expect(document.querySelector("[data-carte-compte]")!.textContent).not.toMatch(/renouvel|abonnement|Arrêter/i);
  });

  it("accès offert : « Pro offert jusqu'au… » ; date de fin inconnue ici : dit", async () => {
    C.offresDuCompte.mockResolvedValue([AB({ offre: "pro", offert: true })]);
    await monter(Compte);
    expect(offre()).toBe("Pro offert jusqu'au 26 décembre 2026");
    demonter();
    C.offresDuCompte.mockResolvedValue([AB({ fin: null })]);
    await monter(Compte);
    expect(offre()).toBe("Plus (date de fin inconnue sur cet appareil)");
  });
});

describe("Mes capacités (D42-82, cadrans D42-84)", () => {
  const AB = (o: object = {}) => ({ id: "p1", offre: "pro", fin: "2027-12-27", offert: false, ...o });
  const cap = (id: string) => document.querySelector(`[data-cap="${id}"]`);
  const val = (id: string) => cap(id)?.querySelector("[data-cap-val]")?.textContent?.replace(/\s+/g, " ").trim();
  const cadran = (id: string) => document.querySelector(`[data-cadran="${id}"]`);
  const meter = (id: string) => cadran(id)?.querySelector('[role="meter"]');
  const centre = (id: string) => cadran(id)?.querySelector("[data-cadran-reste]")?.textContent?.replace(/\s+/g, " ").trim();
  const det = (id: string) => [...(cadran(id)?.querySelectorAll(".det") ?? [])].map((e) => e.textContent!.replace(/\s+/g, " ").trim());
  const cadrans = () => [...document.querySelectorAll("[data-cadran]")].map((e) => e.getAttribute("data-cadran"));
  const pastilles = () => [...document.querySelectorAll("[data-cap]")].map((e) => e.getAttribute("data-cap"));

  it("Gratuit : un cadran par limite qui se consomme (utilisé, reste, limite, retour), limites fixes en pastilles ; pas de Go", async () => {
    await monter(Compte);
    await attendre();
    expect(document.querySelector("[data-capacites]")!.getAttribute("data-capacites")).toBe("free");
    expect(cadrans()).toEqual(["partages", "octets", "salons-jour", "salons"]);
    expect(pastilles()).toEqual(["taille", "duree", "ouvertures", "elements", "places", "salon-duree", "appels", "renouveler"]);
    // Partages : 2 restants sur 3 → 1 utilisé ; meter nommé, valeur = utilisé.
    expect(centre("partages")).toBe("2");
    expect(det("partages")[0]).toBe("1 utilisés sur 3");
    expect(det("partages")[1]).toMatch(/^De nouveau à \d{1,2}\sh\s\d\d$/u);
    const m = meter("partages")!;
    expect(m.getAttribute("aria-valuenow")).toBe("1");
    expect(m.getAttribute("aria-valuemax")).toBe("3");
    expect(m.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toMatch(/^Partages gratuits du jour : encore 2 sur 3\. De nouveau à /u);
    expect(document.getElementById(m.getAttribute("aria-labelledby")!)!.textContent).toBe("Partages gratuits du jour");
    expect(centre("octets")).toBe("3 Go");
    expect(det("octets")[0]).toBe("3 utilisés sur 6 Go".replace("3 utilisés", det("octets")[0]!.split(" utilisés")[0]! + " utilisés"));
    expect(centre("salons-jour")).toBe("1");
    // 1 salon ouvert sur 1 : plein (alerte).
    expect(centre("salons")).toBe("0");
    expect(cadran("salons")!.classList.contains("plein")).toBe(true);
    expect(val("taille")).toBe("2 Go");
    expect(val("duree")).toMatch(/^24\sh$/u);
    expect(val("ouvertures")).toBe("5");
    expect(val("elements")).toBe("200");
    expect(val("places")).toBe("4");
    expect(val("appels")).toBe("2 min par appel");
    expect(val("renouveler")).toBe("Non inclus");
    expect(document.querySelector("[data-cap-go-note]")).toBeNull();
    // Aucun long texte : ni l'ancienne introduction ni la note sur l'anonymat.
    expect(document.querySelector("#sec-capacites")?.closest("section")?.textContent).not.toContain("UTC");
    // Comparaison discrète, fermée.
    const cmp = document.querySelector<HTMLDetailsElement>("[data-cap-cmp]")!;
    expect(cmp.open).toBe(false);
    expect(cmp.querySelectorAll("thead th")).toHaveLength(3);
    expect(C.goDuCompte).not.toHaveBeenCalled();
    expect(J.freeDayToday).toHaveBeenCalledTimes(1);
  });

  it("Pro : cadran des Go (estimés sur l'appareil, aucune requête), salons du mois lus au serveur ; partages épuisés : en alerte", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    C.goDuCompte.mockResolvedValue({ reste: 2170, recharge: "2027-01-03", prochaine: "2027-01-03" });
    C.etatCompte.mockResolvedValue({ ...ETAT, limites: { salons: 10, places: 10, heures: 24 }, offre: 2, salonsMois: { reste: 190, max: 200, recharge: "2027-01-03" } });
    J.freeDayToday.mockResolvedValue({ octets: 0, creations: 0 });
    await monter(Compte);
    await attendre();
    expect(cadrans()).toEqual(["go", "partages", "octets", "salons-mois", "salons"]);
    expect(centre("go")).toBe("211,9");
    expect(det("go")).toEqual(["88,1 Go utilisés sur 300 Go", "Remis à neuf le 3 janv."]);
    expect(meter("go")!.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toBe("Go ce mois-ci : encore 211,9 Go sur 300 Go. Remis à neuf le 3 janv.");
    expect(C.goDuCompte).toHaveBeenCalledWith("pro");
    expect(centre("salons-mois")).toBe("190");
    expect(det("salons-mois")).toEqual(["10 utilisés sur 200", "Remis à neuf le 3 janv."]);
    expect(centre("salons")).toBe("9");
    expect(val("taille")).toBe("20 Go");
    expect(val("ouvertures")).toBe("20");
    expect(val("duree")).toMatch(/^7\sjours$/u);
    expect(val("appels")).toBe("Sans limite");
    expect(val("renouveler")).toBe("Inclus");
    expect(cadran("partages")!.classList.contains("plein")).toBe(true);
    expect(document.querySelector("[data-cap-go-note]")!.textContent).toBe("Go restants estimés sur cet appareil.");
  });

  it("restes inconnus (serveur plus ancien, état jamais lu) : « — » et la limite seule, dite", async () => {
    C.offresDuCompte.mockResolvedValue([AB({ offre: "plus" })]);
    J.freeDayToday.mockResolvedValue(null);
    C.etatCompte.mockResolvedValue({ ...ETAT, salonsJour: null });
    await monter(Compte);
    await attendre();
    expect(centre("go")).toBe("—");
    expect(det("go")).toEqual(["Limite : 100 Go"]);
    expect(meter("go")!.hasAttribute("aria-valuenow")).toBe(false);
    expect(meter("go")!.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toBe("Go ce mois-ci : reste inconnu, limite 100 Go.");
    expect(centre("partages")).toBe("—");
    expect(centre("salons-jour")).toBe("—");
    expect(val("taille")).toBe("10 Go");
  });

  it("anglais", async () => {
    setLang("en");
    await monter(Compte);
    await attendre();
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toContain("My allowances");
    expect(meter("partages")!.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toMatch(/^Today's free shares: 2 left of 3\. Again at /u);
    expect(det("partages")[0]).toBe("1 used of 3");
  });
});

describe("profil", () => {
  async function apres400() {
    await new Promise((r) => setTimeout(r, 450));
    await attendre();
  }

  it("avatar (initiale), pseudo actuel en texte (crayon pour le modifier, aucun champ ni règle avant), note de confidentialité et son lien", async () => {
    await monter(Compte);
    expect(document.querySelector("[data-pseudo-lu]")!.textContent).toContain("Lea");
    expect(document.querySelector('input[autocomplete="nickname"]')).toBeNull();
    expect(document.querySelector("[data-pseudo-regles]")).toBeNull();
    expect(() => bouton("Enregistrer")).toThrow();
    await presser("Modifier le pseudo");
    expect((document.querySelector('input[autocomplete="nickname"]') as HTMLInputElement).value).toBe("Lea");
    expect(document.activeElement).toBe(document.querySelector('input[autocomplete="nickname"]'));
    expect(document.querySelector("[data-pseudo-regles]")).not.toBeNull();
    // « Annuler » : retour à l'affichage, le crayon reprend le focus.
    saisir("Pseudo", "Zoe");
    await presser("Annuler");
    expect(document.querySelector('input[autocomplete="nickname"]')).toBeNull();
    expect(document.querySelector("[data-pseudo-lu]")!.textContent).toContain("Lea");
    expect(document.activeElement).toBe(document.querySelector("[data-pseudo-crayon]"));
    expect(texte()).toContain("Votre pseudo, votre photo et votre offre sont chiffrés sur vos appareils : le service ne peut pas les lire.");
    const liens = [...document.querySelectorAll("a")].map((a) => [a.textContent!.trim(), a.getAttribute("href")]);
    expect(liens).toContainEqual(["En savoir plus", "/security"]);
    expect(liens).toContainEqual(["Voir les offres", "/pricing"]);
  });

  it("photo : changée (ré-encodée sur l'appareil) puis retirée, écrite dans le coffre de profil", async () => {
    const octets = new Uint8Array(40_000).fill(7);
    AV.reencoder.mockResolvedValue(octets);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x/p");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    await monter(Compte);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File(["x"], "moi.jpg", { type: "image/jpeg" })], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await attendre();
    expect(C.ecrireProfil).toHaveBeenCalledWith({ photo: octets });
    expect(texte()).not.toContain("moi.jpg"); // le nom du fichier n'est jamais gardé ni montré
    const retirer = [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Retirer")[0]!;
    retirer.click();
    await attendre();
    expect(C.ecrireProfil).toHaveBeenLastCalledWith({ photo: null });
  });

  it("pseudo libre : « Disponible » puis enregistré ; pris : « Ce pseudo est déjà pris » ; limite : date du prochain changement", async () => {
    await monter(Compte);
    await presser("Modifier le pseudo");
    saisir("Pseudo", "LeaB");
    await apres400();
    expect(C.pseudoLibre).toHaveBeenCalledWith("LeaB");
    expect(texte()).toContain("Disponible");
    await presser("Enregistrer");
    expect(C.changerPseudo).toHaveBeenCalledWith("LeaB");
    expect(texte()).toContain("Pseudo enregistré.");
    // Enregistré : l'édition se ferme.
    expect(document.querySelector('input[autocomplete="nickname"]')).toBeNull();
    C.changerPseudo.mockRejectedValueOnce(new CompteError(409, "pseudo_pris"));
    await presser("Modifier le pseudo");
    saisir("Pseudo", "Max");
    await apres400();
    await presser("Enregistrer");
    expect(erreurDe("Pseudo")).toBe("Ce pseudo est déjà pris");
  });

  it("pseudo inchangé : aucune vérification ni enregistrement", async () => {
    await monter(Compte);
    await presser("Modifier le pseudo");
    await apres400();
    expect(C.pseudoLibre).not.toHaveBeenCalled();
    await presser("Enregistrer");
    expect(C.changerPseudo).not.toHaveBeenCalled();
  });
});

// Passkeys, clé de récupération et suppression : Compte.passkeys.test.ts.
