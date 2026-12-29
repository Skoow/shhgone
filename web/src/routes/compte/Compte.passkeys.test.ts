// @vitest-environment happy-dom
// Page Compte, sections Passkeys, Clé de récupération et suppression (conception du compte par passkey §3.4 à §3.6, §19, §20) :
// sections (plus d'adresse, de mot de passe ni de double authentification), « Passkeys » (libellé,
// mois, « liée à son appareil », « ouvre vos données », « cette passkey », ajout, renommage,
// retrait jamais de la dernière, confirmation par passkey si la session n'est plus récente),
// « Clé de récupération » (nouvelle clé), suppression par un geste de passkey. Le module de compte
// est remplacé par un double.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { appareil, attendre, noterCle, bouton, demonter, monter, presser, saisir, section } from "./pages.test-helper";

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const CLE = "AB12-CD34-EF56-GH78-JK90-MN12-PQ3";
const PK = (o: object = {}) => ({ id: "AQID", ajoutee: "2026-11", nom: "iPhone", synchronisable: true, ouvre: true, courante: true, ...o });
const C = vi.hoisted(() => ({
  etatCompte: vi.fn(),
  listePasskeys: vi.fn(),
  preparerReauth: vi.fn(),
  confirmerParPasskey: vi.fn(),
  sessionRecente: vi.fn(),
  preparerAjout: vi.fn(),
  ajouterPasskey: vi.fn(),
  nommerPasskey: vi.fn(),
  retirerPasskey: vi.fn(),
  preparerNouvelleCle: vi.fn(),
  enregistrerNouvelleCle: vi.fn(),
  groupeAVerifier: vi.fn(),
  appareils: vi.fn(),
  abandonnerAjout: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
  partagesEnCoursDuCompte: vi.fn(),
  supprimerTout: vi.fn(),
  offresDuCompte: vi.fn(),
  repondreDemande: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
// L'illustration de fin ne s'anime pas ici (happy-dom rejette les animations annulées au démontage).
vi.mock("../../ui/motion", async (orig) => ({ ...(await orig<object>()), reducedMotion: () => true }));
const { CompteError, ErreurPartages, ErreurPass, account, REGLAGES_DEFAUT } = await import("../../account/session.svelte");
const { default: Compte } = await import("./Compte.svelte");
// Listes du compte en mémoire ici (code d'accès retiré le 6 décembre : Paramètres ne demande rien).
const { configurerPartages } = await import("../../storage/partages.svelte");
const { memoryBackend } = await import("../../storage/idb");
const ETAT = { creeLe: "2026-11-14", palier: "neuf", confirmeLe: "2026-11-21", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 1 };

beforeEach(() => {
  setLang("fr");
  configurerPartages(memoryBackend());
  appareil("telephone"); // téléphone : parcours inchangé ; ordinateur : tests « sur ordinateur » plus bas
  for (const f of Object.values(C)) f.mockReset();
  C.etatCompte.mockResolvedValue(ETAT);
  C.listePasskeys.mockResolvedValue([PK(), PK({ id: "BAUG", nom: null, synchronisable: false, ouvre: false, courante: false })]);
  C.preparerReauth.mockResolvedValue(undefined);
  C.confirmerParPasskey.mockResolvedValue(undefined);
  C.sessionRecente.mockReturnValue(true);
  C.preparerAjout.mockResolvedValue("pret");
  C.ajouterPasskey.mockResolvedValue("ajoutee");
  C.retirerPasskey.mockResolvedValue(true);
  C.preparerNouvelleCle.mockResolvedValue(CLE);
  C.enregistrerNouvelleCle.mockResolvedValue(undefined);
  C.groupeAVerifier.mockReturnValue(1);
  C.appareils.mockResolvedValue([]);
  C.partagesEnCoursDuCompte.mockResolvedValue(0);
  C.offresDuCompte.mockResolvedValue([]);
  account.etat = "ouvert";
  account.profil = { pseudo: "Lea", photo: null, langue: "fr", reglages: { ...REGLAGES_DEFAUT }, pass: null };
});
afterEach(() => {
  demonter();
  account.etat = "absent";
  account.profil = undefined;
  account.cleLocale = account.recupere = account.supprime = false;
  account.demande = null;
});

// D42-119 : la demande d'un nouvel appareil en tête de la page Compte ; refuser propose une
// nouvelle clé et les passkeys ; accepter sans session récente demande une passkey d'abord.
describe("demande d'un nouvel appareil", () => {
  it("refuser : appareil refusé, puis « Créer une nouvelle clé » mène à sa section", async () => {
    account.demande = { sorte: "cle", fin: Date.UTC(2026, 11, 23) / 1000 };
    C.repondreDemande.mockImplementation(async () => void (account.demande = null));
    await monter(Compte);
    expect(texte()).toMatch(/Un nouvel appareil veut entrer dans votre compte avec votre clé de récupération\. Il entrera le 23\sdéc\. à \d{1,2}\sh\s\d\d si vous ne répondez pas\./u);
    await presser("Refuser");
    expect(C.repondreDemande).toHaveBeenCalledWith(false);
    expect(texte()).toContain("Appareil refusé. Si ce n'était pas vous, créez une nouvelle clé de récupération et vérifiez vos passkeys.");
    await presser("Créer une nouvelle clé");
    expect(document.querySelector("#sec-recovery")).not.toBeNull();
  });

  it("accepter : passkey préparée dès l'affichage, geste annulé : rien, sans message ; puis accepté", async () => {
    account.demande = { sorte: "passkey", fin: Date.UTC(2026, 11, 23) / 1000 };
    C.repondreDemande.mockRejectedValueOnce(Object.assign(new Error("annule"), { code: "annule" })).mockImplementation(async () => void (account.demande = null));
    await monter(Compte);
    expect(C.preparerReauth).toHaveBeenCalledTimes(1);
    expect(texte()).toContain("avec une passkey");
    await presser("Accepter");
    expect(texte()).not.toContain("Appareil accepté.");
    expect(document.querySelector("[data-demande-appareil] [role=alert]")).toBeNull();
    expect(C.preparerReauth).toHaveBeenCalledTimes(2);
    await presser("Accepter");
    expect(C.repondreDemande.mock.calls).toEqual([[true], [true]]);
    expect(texte()).toContain("Appareil accepté.");
  });

  it("acceptée, pas encore entrée : seul « Refuser » reste, sans passkey préparée", async () => {
    account.demande = { sorte: "passkey", fin: Date.UTC(2026, 11, 23) / 1000, acceptee: true };
    C.repondreDemande.mockImplementation(async () => void (account.demande = null));
    await monter(Compte);
    const carte = document.querySelector("[data-demande-appareil]")!;
    expect(carte.textContent).toContain("Appareil accepté, pas encore entré.");
    expect([...carte.querySelectorAll("button")].map((b) => b.textContent!.trim())).toEqual(["Refuser"]);
    expect(C.preparerReauth).not.toHaveBeenCalled();
    await presser("Refuser");
    expect(C.repondreDemande.mock.calls).toEqual([[false]]);
    expect(texte()).toContain("Appareil refusé.");
  });

  it("nouvelle demande après une réponse : elle s'affiche, avec sa passkey préparée", async () => {
    account.demande = { sorte: "cle", fin: 1_800_000_000 };
    C.repondreDemande.mockImplementation(async () => void (account.demande = null));
    await monter(Compte);
    await presser("Refuser");
    expect(texte()).toContain("Appareil refusé.");
    C.preparerReauth.mockClear();
    account.demande = { sorte: "passkey", fin: 1_800_400_000 };
    await attendre();
    expect(texte()).not.toContain("Appareil refusé.");
    expect(bouton("Accepter")).toBeTruthy();
    expect(C.preparerReauth).toHaveBeenCalledTimes(1);
  });

  it("demande laissée affichée : la cérémonie est rechargée avant son échéance, puis plus après la réponse", async () => {
    account.demande = { sorte: "cle", fin: 1_800_000_000 };
    C.repondreDemande.mockImplementation(async () => void (account.demande = null));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await monter(Compte);
      expect(C.preparerReauth).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(240_000);
      expect(C.preparerReauth).toHaveBeenCalledTimes(2);
      await presser("Refuser");
      vi.advanceTimersByTime(480_000);
      expect(C.preparerReauth).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("paramètres", () => {
  it("sections : Appareils et passkeys (une seule section, connexions ouvertes dedans) et Clé de récupération ; plus d'adresse, de mot de passe ni de double authentification", async () => {
    await monter(Compte);
    // Menu (4 décembre) : une section à la fois.
    const menu = [...document.querySelectorAll("[data-onglet]")].map((b) => b.textContent);
    expect(menu).toContain("Appareils et passkeys");
    expect(menu).not.toContain("Appareils");
    expect(menu).not.toContain("Passkeys");
    await section("sec-passkeys");
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Appareils et passkeys"]);
    expect(document.querySelector("#sec-passkeys")!.closest("section")!.querySelector("[data-connexions]")).not.toBeNull();
    expect(menu).toContain("Clé de récupération");
    expect(texte()).not.toMatch(/Adresse e-mail|Mot de passe|Double authentification/);
    expect(C.preparerReauth).toHaveBeenCalled(); // geste de confirmation sans requête avant
  });

  it("pas de choix de langue : la langue suit le navigateur (detectLang)", async () => {
    await monter(Compte);
    const titres = [...document.querySelectorAll("h2")].map((h) => h.textContent);
    expect(titres).not.toContain("Langue");
    expect(document.querySelector("#sec-lang")).toBeNull();
    expect(texte()).not.toMatch(/Langue du site|English/);
  });

  it("passkeys : libellé, mois, « liée à son appareil », « ouvre vos données », « Utilisée ici » (badge neutre)", async () => {
    await monter(Compte);
    await section("sec-passkeys");
    expect(texte()).toContain("iPhoneUtilisée ici");
    expect(texte()).not.toContain("Cette passkey");
    expect(texte()).toContain("Ajoutée en novembre 2026 · ouvre vos données");
    expect(texte()).toContain("Passkey sans nom");
    expect(texte()).toContain("Ajoutée en novembre 2026 · liée à son appareil");
  });

  it("une seule passkey : « Retirer » désactivé, la raison à côté ; toutes liées à un appareil : bandeau", async () => {
    C.listePasskeys.mockResolvedValue([PK({ synchronisable: false })]);
    await monter(Compte);
    await section("sec-passkeys");
    expect(() => bouton("Retirer iPhone")).toThrow();
    const r = document.querySelector<HTMLButtonElement>("[data-retirer-seule]")!;
    expect(r.disabled).toBe(true);
    expect(document.getElementById(r.getAttribute("aria-describedby")!)!.textContent).toBe("Ajoutez d'abord une autre passkey\u202f: la seule passkey du compte ne peut pas être retirée.");
    expect(texte()).toContain("Chacune de vos passkeys ne marche que sur son appareil");
  });

  it("ajouter : « Ajouter une passkey », nom, « Créer la passkey » ; session plus récente : confirmation par passkey d'abord", async () => {
    C.preparerAjout.mockResolvedValueOnce("recent");
    await monter(Compte);
    await section("sec-passkeys");
    await presser("Ajouter une passkey");
    expect(texte()).toContain("Pour continuer, confirmez avec une passkey.");
    await presser("Confirmer avec une passkey");
    expect(C.confirmerParPasskey).toHaveBeenCalled();
    saisir("Nom de la passkey", "YubiKey");
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("YubiKey", "defaut");
    expect(texte()).toContain("Passkey ajoutée.");
  });

  it("retirer : confirmation sur place ; session plus récente : geste de passkey puis retrait ; gestionnaire sans l'API : le dire", async () => {
    C.retirerPasskey.mockRejectedValueOnce(new CompteError(403, "recent")).mockResolvedValueOnce(false);
    await monter(Compte);
    await section("sec-passkeys");
    await presser("Retirer Passkey sans nom");
    expect(texte()).toContain("Retirer cette passkey ? Elle ne pourra plus ouvrir ce compte.");
    const oui = [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Retirer").at(-1)!;
    oui.click();
    await new Promise((r) => setTimeout(r, 50));
    await presser("Confirmer avec une passkey");
    expect(C.retirerPasskey).toHaveBeenLastCalledWith("BAUG");
    expect(texte()).toContain("Passkey retirée. Supprimez-la aussi de votre gestionnaire.");
  });

  it("retirer, réponse perdue : l'erreur reste dite et la liste est relue", async () => {
    C.retirerPasskey.mockRejectedValueOnce(new CompteError(0, "reseau"));
    await monter(Compte);
    await section("sec-passkeys");
    const restantes = (await C.listePasskeys()).slice(0, 1);
    C.listePasskeys.mockResolvedValue(restantes);
    await presser("Retirer Passkey sans nom");
    [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Retirer").at(-1)!.click();
    await attendre();
    expect(document.querySelectorAll("[data-passkeys] li")).toHaveLength(1);
    expect(document.querySelector("#sec-passkeys")!.closest("section")!.querySelector("[role=alert]")).not.toBeNull();
  });

  it("retirer, session pas récente : la confirmation demandée n'est dite qu'une fois", async () => {
    C.retirerPasskey.mockRejectedValueOnce(new CompteError(403, "recent"));
    await monter(Compte);
    await section("sec-passkeys");
    document.querySelectorAll<HTMLButtonElement>("[data-passkeys] li:nth-child(2) .acts button")[1]!.click();
    await attendre();
    [...document.querySelectorAll<HTMLButtonElement>("[data-passkeys] button")].filter((b) => b.textContent!.trim() === "Retirer").at(-1)!.click();
    await attendre();
    expect(bouton("Confirmer avec une passkey")).toBeTruthy();
    expect(document.querySelector("#sec-passkeys")!.closest("section")!.textContent!.split("Pour continuer, confirmez avec une passkey.")).toHaveLength(2);
  });

  it("clé de récupération : nouvelle clé montrée, un groupe retapé, enregistrée ; bandeau après usage de la clé", async () => {
    account.recupere = true;
    await monter(Compte);
    expect(texte()).toContain("Votre clé de récupération a servi.");
    await presser("Créer une nouvelle clé");
    expect([...document.querySelectorAll("[data-cle] .g")].map((g) => g.textContent)).toEqual(CLE.split("-"));
    expect(texte()).toContain("L'ancienne clé sert encore");
    await noterCle();
    saisir("Tapez le groupe n° 1 de la clé", "ab12");
    await presser("Enregistrer la nouvelle clé");
    expect(C.enregistrerNouvelleCle).toHaveBeenCalled();
    expect(texte()).toContain("Nouvelle clé enregistrée. L'ancienne ne sert plus.");
  });

  it("nouvelle clé, session pas récente : passkey demandée avant de montrer la clé ; refusée, aucune clé", async () => {
    C.sessionRecente.mockReturnValue(false);
    C.confirmerParPasskey.mockRejectedValueOnce(Object.assign(new Error("annule"), { code: "annule" }));
    await monter(Compte);
    await section("sec-recovery");
    await presser("Créer une nouvelle clé");
    expect(C.preparerNouvelleCle).not.toHaveBeenCalled();
    expect(document.querySelector("[data-cle]")).toBeNull();
    expect(texte()).toContain("Pour continuer, confirmez avec une passkey.");
    await presser("Créer une nouvelle clé");
    expect(C.confirmerParPasskey).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-cle]")).not.toBeNull();
  });

  it("nouvelle clé notée, pas encore enregistrée : changer de rubrique demande confirmation", async () => {
    const demander = vi.fn(() => false);
    vi.stubGlobal("confirm", demander);
    try {
      await monter(Compte);
      await section("sec-recovery");
      await presser("Créer une nouvelle clé");
      await noterCle();
      await section("sec-data");
      expect(demander).toHaveBeenCalledWith(expect.stringContaining("La nouvelle clé n'est pas encore enregistrée"));
      expect(document.querySelector("#sec-recovery")).not.toBeNull();
      saisir("Tapez le groupe n° 1 de la clé", "ab12");
      await presser("Enregistrer la nouvelle clé");
      await section("sec-data");
      expect(demander).toHaveBeenCalledOnce();
      expect(document.querySelector("#sec-data")).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("téléphone, « ‹ Compte » confirmé pendant une nouvelle clé : la clé est abandonnée, plus aucune confirmation", async () => {
    const demander = vi.fn(() => true);
    const media = globalThis.matchMedia;
    vi.stubGlobal("confirm", demander);
    (globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ ...media(q), matches: q.includes("max-width: 767px") || q === "(pointer: coarse)" });
    try {
      await monter(Compte);
      await section("sec-recovery");
      await presser("Créer une nouvelle clé");
      expect(document.querySelector("[data-cle]")).not.toBeNull();
      document.querySelector<HTMLButtonElement>("[data-compte-retour]")!.click();
      await attendre();
      expect(demander).toHaveBeenCalledOnce();
      expect(document.querySelector("[data-cle]")).toBeNull();
      await section("sec-data");
      expect(demander).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("copie de la clé impossible : l'écran le dit, « Je l'ai notée » reste possible", async () => {
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: undefined } }));
    try {
      await monter(Compte);
      await section("sec-recovery");
      await presser("Créer une nouvelle clé");
      await presser("Copier");
      const ligne = document.querySelector("[data-attente]")!;
      expect(ligne.textContent).toContain("recopiez la clé à la main");
      expect(ligne.getAttribute("aria-hidden")).toBeNull();
      expect(ligne.classList.contains("cache")).toBe(false);
      expect(bouton("Je l'ai notée").getAttribute("aria-disabled")).not.toBe("true");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("connexion ouverte : cet appareil, son nom et son mois", async () => {
    C.appareils.mockResolvedValue([{ sid: "s1", nom: "Ordinateur", ajoutee: "2026-11", courante: true }]);
    await monter(Compte);
    await section("sec-passkeys");
    const t = document.querySelector("[data-connexions]")!.textContent!.replace(/\s+/g, " ");
    expect(t).toContain("Ordinateur");
    expect(t).toContain("Cet appareil");
    expect(t).toContain("Ajouté en novembre 2026");
  });

  it("deuxième geste refusé par le serveur : retour à « Ajouter », jamais un écran sans issue", async () => {
    C.preparerAjout.mockResolvedValue("pret");
    C.ajouterPasskey.mockResolvedValue("second");
    C.deuxiemeGesteAjout.mockRejectedValue(new CompteError(404, "not_found"));
    await monter(Compte);
    await section("sec-passkeys");
    await presser("Ajouter une passkey");
    await presser("Créer la passkey");
    await presser("Confirmer");
    expect(texte()).toContain("La vérification a expiré");
    expect(bouton("Ajouter une passkey")).toBeTruthy();
    // « Annuler » aussi, et la passkey créée est oubliée.
    await presser("Ajouter une passkey");
    await presser("Créer la passkey");
    C.abandonnerAjout.mockClear();
    await presser("Annuler");
    expect(C.abandonnerAjout).toHaveBeenCalledOnce();
    expect(bouton("Ajouter une passkey")).toBeTruthy();
  });

  it("formulaire d'ajout laissé ouvert : la cérémonie est rechargée avant son échéance", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      C.preparerAjout.mockResolvedValue("pret");
      await monter(Compte);
      await section("sec-passkeys");
      await presser("Ajouter une passkey");
      expect(C.preparerAjout).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(240_000);
      expect(C.preparerAjout).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clé locale : dite dans « Passkeys » (« Se déconnecter » n'est plus sur la page, point D du 9 décembre)", async () => {
    account.cleLocale = true;
    await monter(Compte);
    await section("sec-passkeys");
    expect(texte()).toContain("vos données s'ouvrent grâce à une clé gardée ici");
  });
});

describe("suppression du compte", () => {
  it("état du compte pas lu : l'erreur est dite, « Réessayer » le recharge et rend la confirmation possible", async () => {
    C.etatCompte.mockRejectedValueOnce(new CompteError(0, "reseau"));
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    expect(document.querySelector<HTMLButtonElement>("[data-delete-confirm]")).toBeNull();
    expect(document.querySelector("[data-delete-error]")).not.toBeNull();
    await presser("Réessayer");
    expect(document.querySelector("[data-delete-error]")).toBeNull();
    expect(document.querySelector<HTMLButtonElement>("[data-delete-confirm]")!.disabled).toBe(false);
  });

  async function* fin() {
    yield { etape: "compte" as const };
    account.supprime = true;
    yield { etape: "fini" as const, salonsFermes: 1 };
  }
  const AB = (o: object = {}) => ({ id: "p1", offre: "plus", fin: "2026-12-27", offert: false, ...o });

  it("deux étapes (D42-65) : un seul écran dit ce qui part et ce qui ne peut pas être garanti ; « Confirmer la suppression de mon compte » : geste de passkey puis suppression ; données de l'appareil toujours effacées ; fin : supprimer la passkey du gestionnaire", async () => {
    C.supprimerTout.mockImplementation(() => fin());
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    expect(texte()).toContain("Une confirmation par passkey vous sera demandée.");
    expect(texte()).toContain("Supprimé tout de suite, sans retour possible.");
    expect(texte()).not.toContain("sauvegarde");
    expect(texte()).toContain("fermées pour tous leurs membres");
    expect(document.querySelector("[data-delete-device]")!.textContent).toContain("Toutes les données du site sur cet appareil sont aussi effacées");
    expect(texte()).toContain("Ce qui ne peut pas être garanti");
    expect(texte()).not.toMatch(/Mot de passe|adresse bannie|service d'envoi des codes|[Tt]éléchargement/);
    // Plus de case ni de fenêtre de confirmation.
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    expect(texte()).not.toContain("Supprimer définitivement");
    // Sans offre payée, rien sur une offre ni sur un remboursement.
    expect(document.querySelector("[data-delete-sub]")).toBeNull();
    expect(C.confirmerParPasskey).not.toHaveBeenCalled();
    await presser("Confirmer la suppression de mon compte");
    expect(document.querySelector("[data-confirm-dialog]")).toBeNull();
    expect(C.confirmerParPasskey).toHaveBeenCalled();
    // Aucun partage en cours ici : rien d'autre à supprimer avec le compte (campagne d'essais du 6 décembre).
    expect(C.supprimerTout).toHaveBeenCalledWith({ partages: false });
    expect(texte()).toContain("Compte supprimé.");
    expect(texte()).toContain("Supprimez aussi la passkey « Lea » de votre gestionnaire");
  });

  it("partages en cours : case cochée d'office et transmise ; échec dit, « Réessayer » sans nouveau geste ; décochée : ils restent", async () => {
    C.partagesEnCoursDuCompte.mockResolvedValue(2);
    C.supprimerTout.mockImplementationOnce(async function* () {
      yield { etape: "partages" as const };
      throw new ErreurPartages(1);
    });
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    const choix = document.querySelector<HTMLInputElement>("[data-delete-shares] input")!;
    expect(choix.checked).toBe(true);
    expect(document.querySelector("[data-delete-shares-gone]")).not.toBeNull();
    await presser("Confirmer la suppression de mon compte");
    expect(C.supprimerTout).toHaveBeenLastCalledWith({ partages: true });
    expect(document.querySelector("[data-delete-error]")!.textContent).toMatch(/^1\s*partage n'a pas pu être supprimé/u);
    expect(texte()).not.toContain("Compte supprimé.");
    C.supprimerTout.mockImplementation(() => fin());
    await presser("Réessayer");
    expect(C.confirmerParPasskey).toHaveBeenCalledTimes(1);
    expect(C.supprimerTout).toHaveBeenLastCalledWith({ partages: true });
    expect(texte()).toContain("Compte supprimé.");
  });

  it("case décochée : les partages restent, l'écran le dit", async () => {
    C.partagesEnCoursDuCompte.mockResolvedValue(2);
    C.supprimerTout.mockImplementation(() => fin());
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    document.querySelector<HTMLInputElement>("[data-delete-shares] input")!.click();
    await presser("Confirmer la suppression de mon compte");
    expect(C.supprimerTout).toHaveBeenLastCalledWith({ partages: false });
  });

  it("suppression faite dont la réponse s'était perdue, vue au nouvel essai : l'écran de fin, pas une erreur", async () => {
    C.supprimerTout.mockImplementation(async function* () {
      account.supprime = true;
      throw new CompteError(401, "session");
    });
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    expect(texte()).toContain("Compte supprimé.");
    expect(document.querySelector("[data-delete-error]")).toBeNull();
  });

  it("page quittée avant la fin : pas de retour à l'accueil ensuite", async () => {
    let finir = () => undefined as void;
    C.supprimerTout.mockImplementation(async function* () {
      await new Promise<void>((ok) => (finir = ok));
      yield* fin();
    });
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    demonter();
    const { navigate } = await import("../../app/router.svelte");
    navigate("/send");
    vi.useFakeTimers();
    try {
      finir();
      await vi.advanceTimersByTimeAsync(8000);
      expect(location.pathname).toBe("/send");
    } finally {
      vi.useRealTimers();
    }
  });

  it("geste annulé : rien n'est supprimé, aucun message", async () => {
    C.confirmerParPasskey.mockRejectedValue(new Error("annule"));
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    expect(C.supprimerTout).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")).toBeNull();
  });

  it("« Annuler » : rien n'est demandé ni supprimé", async () => {
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Annuler");
    expect(C.confirmerParPasskey).not.toHaveBeenCalled();
    expect(C.supprimerTout).not.toHaveBeenCalled();
  });

  // Décision du 28 novembre : l'offre payée part toujours avec le compte (pass révoqué ; rien
  // d'autre à arrêter, D42-44) ; date de fin = veille de `fin` (exclue) ; sans remboursement.
  it("offre payée : « Votre offre Plus, valable jusqu'au…, est perdue […], sans remboursement », dite une fois ; ni abonnement ni renouvellement", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    const d = texte().replace(/\s+/g, " ");
    expect(d).toContain("Votre offre Plus, valable jusqu'au 26 décembre 2026, est perdue : elle s'arrête aujourd'hui, sans remboursement.");
    expect(d.split("Votre offre Plus").length - 1).toBe(1);
    expect(d).not.toMatch(/renouvellement|abonnement|prélèvement/);
  });

  it("accès offert sans date connue ici : perdu, ni remboursement ni renouvellement", async () => {
    C.offresDuCompte.mockResolvedValue([AB({ offre: "pro", fin: null, offert: true })]);
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    const d = document.querySelector("[data-delete-sub]")!.textContent!.replace(/\s+/g, " ");
    expect(d).toContain("Votre accès offert Pro est perdu : il s'arrête aujourd'hui.");
    expect(d).not.toContain("remboursement");
    expect(d).not.toContain("renouvellement");
  });

  it("pass impossible à révoquer (réseau) : rien n'est supprimé, message clair, « Réessayer » reprend sans nouveau geste", async () => {
    C.offresDuCompte.mockResolvedValue([AB()]);
    let essai = 0;
    C.supprimerTout.mockImplementation(async function* () {
      essai++;
      yield { etape: "pass" as const };
      if (essai === 1) throw new ErreurPass();
      yield* fin();
    });
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    expect(document.querySelector("[data-delete-error]")!.textContent).toContain("Votre offre n'a pas pu être désactivée");
    expect(document.querySelector("[data-delete-error]")!.textContent).toContain("Rien n'a été supprimé");
    expect(texte()).not.toContain("Compte supprimé.");
    await presser("Réessayer");
    expect(C.confirmerParPasskey).toHaveBeenCalledTimes(1);
    expect(C.supprimerTout).toHaveBeenCalledTimes(2);
    expect(texte()).toContain("Compte supprimé.");
  });
});

// Décision du 25 novembre (conception §18) : « Ajouter mon téléphone » = l'ajout de passkey
// standard, demandé au téléphone par le QR du navigateur.
describe("passkeys sur ordinateur", () => {
  beforeEach(() => appareil("ordinateur"));

  it("« Ajouter mon téléphone » : nom proposé « Téléphone », QR expliqué, parcours hybride ; sans PRF : message honnête", async () => {
    C.ajouterPasskey.mockResolvedValue("sans_prf");
    await monter(Compte);
    await section("sec-passkeys");
    await presser("Ajouter mon téléphone");
    expect(texte()).toContain("Scannez le QR code qui va s'afficher");
    expect(texte()).toContain("Bluetooth activé sur les deux appareils");
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("Téléphone", "hybride");
    expect(texte()).toContain("Téléphone ajouté.");
    expect(texte()).toContain("Votre téléphone n'a pas transmis de quoi ouvrir vos données.");
  });

  it("D42-59 : plus d'ajout « sur cet ordinateur » ; « Ajouter mon téléphone » est le seul ajout proposé", async () => {
    await monter(Compte);
    await section("sec-passkeys");
    expect(() => bouton("Ajouter une passkey sur cet ordinateur")).toThrow();
    expect(() => bouton("Ajouter une passkey")).toThrow();
    expect(bouton("Ajouter mon téléphone")).toBeTruthy();
    await presser("Ajouter mon téléphone");
    expect(texte()).toContain("Scannez le QR code qui va s'afficher");
    expect(texte()).toContain("Bluetooth activé sur les deux appareils");
  });
});

describe("renommer une passkey", () => {
  it("refus du serveur : dit, champ toujours ouvert ; puis enregistré et refermé", async () => {
    await monter(Compte);
    await section("sec-passkeys");
    bouton("Renommer iPhone").click();
    await attendre();
    saisir("Nom de la passkey", "Pixel");
    C.nommerPasskey.mockRejectedValueOnce(new Error("reseau"));
    await presser("Enregistrer");
    expect(C.nommerPasskey).toHaveBeenCalledWith("AQID", "Pixel");
    expect(document.querySelector("p.err[role=alert]")).not.toBeNull();
    expect(texte()).toContain("caractères au plus");
    C.nommerPasskey.mockResolvedValue(undefined);
    await presser("Enregistrer");
    expect(C.nommerPasskey).toHaveBeenCalledTimes(2);
    expect(texte()).not.toContain("caractères au plus");
  });
});
