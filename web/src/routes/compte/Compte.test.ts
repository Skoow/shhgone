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
import { attendre, bouton, demonter, erreurDe, monter, presser, saisir, section } from "./pages.test-helper";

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
// Listes du compte en mémoire ici. Code d'accès retiré (décision du propriétaire du 6 décembre) :
// Paramètres ne demande rien.
const { configurerPartages } = await import("../../storage/partages.svelte");
const { memoryBackend } = await import("../../storage/idb");
const ETAT = { creeLe: "2026-11-14", palier: "neuf", confirmeLe: "2026-11-21", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 1, offre: 0 };

beforeEach(() => {
  setLang("fr");
  configurerPartages(memoryBackend());
  for (const f of [...Object.values(C), ...Object.values(AV), ...Object.values(J)]) f.mockReset();
  J.freeDayToday.mockResolvedValue({ octets: 3 * 1024 ** 3 });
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
    // 2 décembre (D42-65) : Appareils et Passkeys réunis ; plus de Confidentialité (ni « Proposer
    // mon pseudo et ma photo », ni « Rester connecté ») ; plus de « Effacer les données de cet appareil ».
    // 4 décembre : le profil en tête de page ; le menu ouvre une section à la fois.
    const menu = [...document.querySelectorAll("[data-onglet]")].map((b) => b.textContent);
    // 6 décembre : « Code d'accès » retiré (confirmation par passkey sur Salons seulement).
    expect(menu).toEqual(["Mes capacités", "Appareils et passkeys", "Clé de récupération", "Vos données"]);
    expect(document.querySelector("[data-lock-screen], [data-lock-settings], [data-lock-short-page]")).toBeNull();
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Mes capacités"]);
    expect(document.querySelector("[data-onglet][aria-current]")!.textContent).toBe("Mes capacités");
    // Offre dite une fois (carte « Votre compte »).
    expect(texte().match(/Voir les offres/g)).toHaveLength(1);
    await section("sec-recovery");
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Clé de récupération"]);
    expect(document.activeElement!.id).toBe("sec-recovery");
    expect(texte()).not.toMatch(/Proposer mon pseudo|Rester connecté|Effacer les données de cet appareil/);
    expect([...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Se déconnecter")).toHaveLength(1);
    expect(texte()).not.toMatch(/Exporter|Garder les liens|historique des liens|Paramètres/);
  });

  // Campagne d'essais du 6 décembre (MOBILE-10) : sur téléphone, le titre de la section choisie
  // tombait sous la barre du bas ; la page défile jusqu'à lui, seulement s'il est bas dans l'écran.
  it("section choisie : la page défile jusqu'à son titre s'il est bas dans l'écran, sinon rien", async () => {
    const vers = vi.fn();
    const avant = { rect: HTMLElement.prototype.getBoundingClientRect, scroll: HTMLElement.prototype.scrollIntoView };
    HTMLElement.prototype.scrollIntoView = vers;
    try {
      await monter(Compte);
      HTMLElement.prototype.getBoundingClientRect = () => ({ top: 10 }) as DOMRect;
      await section("sec-data");
      expect(vers).not.toHaveBeenCalled();
      HTMLElement.prototype.getBoundingClientRect = () => ({ top: window.innerHeight - 20 }) as DOMRect;
      await section("sec-recovery");
      expect(vers).toHaveBeenCalledOnce();
      expect(vers.mock.calls[0]![0]).toMatchObject({ block: "start" });
    } finally {
      HTMLElement.prototype.getBoundingClientRect = avant.rect;
      HTMLElement.prototype.scrollIntoView = avant.scroll;
    }
  });

  // Confirmé, comme dans la barre du bas et le menu du haut (campagne d'essais du 6 décembre, COMPTE-15).
  it("« Se déconnecter » : confirmé, session fermée, puis la page de connexion", async () => {
    C.seDeconnecter.mockResolvedValue(undefined);
    await monter(Compte);
    await presser("Se déconnecter");
    expect(C.seDeconnecter).not.toHaveBeenCalled();
    const oui = document.querySelector<HTMLButtonElement>("[data-confirm-dialog] [data-confirm-yes]")!;
    expect(oui.textContent!.trim()).toBe("Se déconnecter");
    oui.click();
    await attendre();
    expect(C.seDeconnecter).toHaveBeenCalledOnce();
    expect(location.pathname).toBe("/account/sign-in");
  });
});

// Bug du 25 novembre : « le rectangle n'affiche rien, comme s'il restait en chargement ». La carte
// « Votre compte » restait en squelette (aria-busy) quand GET /api/account échouait ou ne répondait
// pas : l'erreur partait dans un bandeau en haut de page. Elle est dite dans la carte, avec
// « Réessayer » ; une requête sans réponse échoue au bout de 15 s.
describe("carte « Votre compte »", () => {
  it("réponse : date (sous le pseudo, 4 décembre), offre ; plus de squelette", async () => {
    await monter(Compte);
    const carte = document.querySelector("[data-carte-compte]")!;
    expect(carte.getAttribute("aria-busy")).toBeNull();
    expect(document.querySelector("[data-membre-depuis]")!.textContent).toBe("Membre depuis le 14 novembre 2026");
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
    expect(carte().querySelector("[data-carte-erreur]")).toBeNull();
    expect(document.querySelector("[data-membre-depuis]")!.textContent).toBe("Membre depuis le 14 novembre 2026");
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

  it("limites des salons dites une fois (cadran, pastille, 4 décembre) ; plus de bandeau de bannissement (compte banni effacé, D42-60)", async () => {
    C.etatCompte.mockResolvedValue({ ...ETAT, palier: "confirme", confirmeLe: null, limites: { salons: 5, places: 10, heures: 24 } });
    await monter(Compte);
    expect(document.querySelector("[data-carte-salons]")).toBeNull();
    expect(document.querySelector('[data-cap="places"] [data-cap-val]')!.textContent).toBe("10");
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
    // Encadré « Votre offre » (D42-65) : nom en grand ; ce qu'elle donne est dit une fois, dans les
    // pastilles (4 décembre) ; Plus : « Changer d'offre ».
    expect(document.querySelector("[data-votre-offre]")!.getAttribute("data-votre-offre")).toBe("plus");
    expect(document.querySelector("[data-votre-offre]")!.textContent).not.toContain("Appels audio et vidéo");
    expect(document.querySelector('[data-cap="appels"]')!.textContent).toContain("Sans limite");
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

describe("Mes capacités (D42-82 ; deux cadrans et pastilles, D42-89)", () => {
  const AB = (o: object = {}) => ({ id: "p1", offre: "pro", fin: "2027-12-27", offert: false, ...o });
  const cap = (id: string) => document.querySelector(`[data-cap="${id}"]`);
  const val = (id: string) => cap(id)?.querySelector("[data-cap-val]")?.textContent?.replace(/\s+/g, " ").trim();
  const cadran = (id: string) => document.querySelector(`#sec-capacites ~ * [data-cadran="${id}"], [data-capacites] [data-cadran="${id}"]`);
  const meter = (id: string) => cadran(id)?.querySelector('[role="meter"]');
  const centre = (id: string) => cadran(id)?.querySelector("[data-cadran-reste]")?.textContent?.replace(/\s+/g, " ").trim();
  const det = (id: string) => [...(cadran(id)?.querySelectorAll(".det") ?? [])].map((e) => e.textContent!.replace(/\s+/g, " ").trim());
  const cadrans = () => [...document.querySelectorAll("[data-capacites] [data-cadran]")].map((e) => e.getAttribute("data-cadran"));
  const pastilles = () => [...document.querySelectorAll("[data-cap]")].map((e) => e.getAttribute("data-cap"));

  it("Gratuit : deux cadrans (Go du jour, D42-104, salons ouverts) qui montrent ce qui RESTE ; pastilles ; comparatif replié ; jamais d'octets bruts", async () => {
    await monter(Compte);
    await attendre();
    expect(document.querySelector("[data-capacites]")!.getAttribute("data-capacites")).toBe("free");
    expect(cadrans()).toEqual(["partages", "salons"]);
    // Plus de pastille des ouvertures, identiques pour toutes les offres (5 décembre, Capacites.svelte).
    expect(pastilles()).toEqual(["taille", "duree", "places", "appels"]);
    // Go du jour (D42-104) : 3 Go restants sur 4 ; meter nommé, valeur = reste.
    expect(centre("partages")).toBe("3");
    expect(det("partages")[0]).toBe("1 Go utilisés sur 4 Go");
    expect(det("partages")[1]).toMatch(/^De nouveau à \d{1,2}\sh\s\d\d$/u);
    const m = meter("partages")!;
    expect(m.getAttribute("aria-valuenow")).toBe("3");
    expect(m.getAttribute("aria-valuemin")).toBe("0");
    expect(m.getAttribute("aria-valuemax")).toBe("4");
    expect(m.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toMatch(/^Go du jour : encore 3 Go sur 4 Go\. De nouveau à /u);
    expect(document.getElementById(m.getAttribute("aria-labelledby")!)!.textContent).toBe("Go du jour");
    expect(cadran("partages")!.getAttribute("data-niveau")).toBe("normal");
    // Salons : 1 ouvert sur 1 → reste 0, épuisé.
    expect(centre("salons")).toBe("0");
    expect(det("salons")).toEqual(["1 ouvert sur 1"]);
    expect(cadran("salons")!.getAttribute("data-niveau")).toBe("epuise");
    expect(val("taille")).toBe("2 Go");
    expect(val("duree")).toMatch(/^24\sh$/u);
    expect(cap("ouvertures")).toBeNull(); // D42-90 : 10 pour tous, dit ailleurs
    expect(val("places")).toBe("4");
    // Appels : textes de la campagne d'essais du 6 décembre (zone Appels) : minutes par salon, partagées.
    expect(val("appels")).toBe("2 min par salon, partagées, puis 30 min d'attente après leur fin");
    expect(document.querySelector("[data-cap-go-note]")).toBeNull();
    // Plus de compteurs retirés (D42-87) : ni données du jour, ni nouveaux salons par jour ou par mois.
    const sec = document.querySelector("[data-capacites]")!.closest("section")!.textContent!;
    expect(sec).not.toMatch(/octets|Données du jour|salons du mois|nouveaux salons|UTC/iu);
    expect(sec).not.toMatch(/\d{7,}/u);
    // Plus de comparatif des offres (5 décembre).
    expect(document.querySelector("[data-cap-cmp]")).toBeNull();
    expect(C.goDuCompte).not.toHaveBeenCalled();
    expect(J.freeDayToday).toHaveBeenCalledTimes(1);
  });

  it("Pro : cadran des Go (estimés sur l'appareil, aucune requête) et salons ouverts lus au serveur ; pas de partages du jour", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    // Jetons de 10 Mio depuis D42-97 (décompte à 10 Mo près) : 21 699 jetons = 211,9 Go.
    C.goDuCompte.mockResolvedValue({ reste: 21699, recharge: "2027-01-03", prochaine: "2027-01-03" });
    C.etatCompte.mockResolvedValue({ ...ETAT, limites: { salons: 10, places: 10, heures: 24 }, offre: 2 });
    await monter(Compte);
    await attendre();
    expect(cadrans()).toEqual(["go", "salons"]);
    // OFFRES-8 (campagne d'essais du 6 décembre) : entier inférieur dans le cadran à partir de 10 Go ;
    // n° 3 : limite du jour annoncée.
    expect(centre("go")).toBe("211");
    expect(det("go")).toEqual(["88,1 Go utilisés sur 300 Go", "Rechargé le 3 janv.", "Au plus 30 Go par jour (de nouveau à minuit, heure de Paris)"]);
    expect(meter("go")!.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toBe("Go ce mois-ci : encore 211,9 Go sur 300 Go. Rechargé le 3 janv.");
    expect(C.goDuCompte).toHaveBeenCalledWith("pro");
    expect(centre("salons")).toBe("9");
    expect(det("salons")).toEqual(["1 ouvert sur 10"]);
    expect(cadran("salons")!.getAttribute("data-niveau")).toBe("normal");
    expect(val("taille")).toBe("20 Go");
    expect(cap("ouvertures")).toBeNull();
    expect(val("duree")).toMatch(/^7\sjours$/u);
    expect(val("places")).toBe("10");
    expect(val("appels")).toBe("Sans limite de durée, dans 20 salons par jour"); // APPELS_PAR_JOUR.pro
    expect(document.querySelector("[data-cap-go-note]")!.textContent).toBe("Go restants estimés sur cet appareil.");
    expect(J.freeDayToday).not.toHaveBeenCalled();
  });

  it("OFFRES-8 : plus de remise à neuf avant la fin de l'offre : « Offre jusqu'au … inclus »", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    C.goDuCompte.mockResolvedValue({ reste: 900, recharge: "2027-01-05", prochaine: null });
    C.etatCompte.mockResolvedValue({ ...ETAT, limites: { salons: 10, places: 10, heures: 24 }, offre: 2 });
    await monter(Compte);
    await attendre();
    expect(centre("go")).toBe("8,79");
    expect(det("go")[1]).toBe("Offre jusqu'au 4 janv. inclus");
    expect(det("go").join(" ")).not.toMatch(/Rechargé le/u);
  });

  it("restes inconnus : « — » et la limite seule, dite ; arc vide, sans valeur", async () => {
    C.offresDuCompte.mockResolvedValue([AB({ offre: "plus" })]);
    await monter(Compte);
    await attendre();
    expect(centre("go")).toBe("—");
    expect(det("go")).toEqual(["Limite : 150 Go", "Au plus 15 Go par jour (de nouveau à minuit, heure de Paris)"]);
    // Reste inconnu : pas de « meter » (aria-valuenow y serait obligatoire), une image nommée.
    expect(meter("go")).toBeNull();
    expect(cadran("go")!.querySelector('[role="img"]')!.getAttribute("aria-label")!.replace(/\s+/g, " ")).toBe("Go ce mois-ci : reste inconnu, limite 150 Go.");
    expect(cadran("go")!.getAttribute("data-niveau")).toBe("inconnu");
    expect(val("taille")).toBe("10 Go");
    demonter();
    C.offresDuCompte.mockResolvedValue([]);
    J.freeDayToday.mockResolvedValue(null);
    await monter(Compte);
    await attendre();
    expect(centre("partages")).toBe("—");
    expect(det("partages")).toEqual(["Limite : 4 Go"]);
    // Petit serveur (campagne d'essais, COMPTE-4, ENVOI-1) : plafond réel de 512 Mio, rien
    // d'envoyé → « 0 Go utilisés sur 0,5 Go », jamais « 3,5 Go utilisés sur 4 Go ».
    demonter();
    J.freeDayToday.mockResolvedValue({ octets: 512 * 1024 ** 2, max: 512 * 1024 ** 2 });
    await monter(Compte);
    await attendre();
    expect(centre("partages")).toBe("0,5");
    expect(det("partages")[0]).toBe("0 Go utilisés sur 0,5 Go");
  });

  it("anglais", async () => {
    setLang("en");
    await monter(Compte);
    await attendre();
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toContain("My allowances");
    expect(meter("partages")!.getAttribute("aria-valuetext")!.replace(/\s+/g, " ")).toMatch(/^GB today: 3 GB left of 4 GB\. Resets at /u);
    expect(det("partages")[0]).toBe("1 GB used of 4 GB");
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
    // Plus de texte d'information au milieu de la page (5 décembre) : il est sur la page Sécurité.
    expect(texte()).not.toContain("sont chiffrés sur vos appareils");
    const liens = [...document.querySelectorAll("a")].map((a) => [a.textContent!.trim(), a.getAttribute("href")]);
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

  it("pseudo libre : « Disponible » puis enregistré ; pris : « Ce pseudo n'est pas disponible » ; limite : date du prochain changement", async () => {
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
    expect(erreurDe("Pseudo")).toBe("Ce pseudo n'est pas disponible");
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
