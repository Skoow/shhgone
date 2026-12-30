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
  abandonnerAjout: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
  supprimerTout: vi.fn(),
  codeTelephone: vi.fn(),
  fermerTelephone: vi.fn(),
  demander: vi.fn(),
  annulerDemande: vi.fn(),
  confirmerParCle: vi.fn(),
  cleProuvee: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
// L'illustration de fin ne s'anime pas ici (happy-dom rejette les animations annulées au démontage).
vi.mock("../../ui/motion", async (orig) => ({ ...(await orig<object>()), reducedMotion: () => true }));
type Geste = import("../../account/session.svelte").Geste;
const { CompteError, account } = await import("../../account/session.svelte");
const { default: Compte } = await import("./Compte.svelte");
const { REGLAGES_DEFAUT } = await import("../../account/vaults");
const ETAT = { creeLe: "2026-11-14", telephone: null, demande: null, attend: false, cleAChanger: false };

beforeEach(() => {
  setLang("fr");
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
  C.demander.mockResolvedValue(true);
  account.etat = "ouvert";
  account.profil = { pseudo: "Lea", photo: null, langue: "fr", reglages: { ...REGLAGES_DEFAUT }, pass: null };
});
afterEach(() => {
  demonter();
  account.etat = "absent";
  account.profil = undefined;
  account.demande = null;
  account.cleLocale = account.recupere = account.supprime = false;
});

describe("« Ton téléphone »", () => {
  const TEL = { depuis: "2026-10", passkey: true };
  const connecte = (telephone: object | null) => C.etatCompte.mockResolvedValue({ ...ETAT, telephone });
  const bloc = () => document.querySelector("[data-telephone]")!.textContent!.replace(/\s+/g, " ");
  beforeEach(() => {
    C.fermerTelephone.mockImplementation(async () => connecte(null));
    C.codeTelephone.mockImplementation(async () => ({ code: "01234567", fin: Math.floor(Date.now() / 1000) + 600 }));
  });

  it("déconnecter : confirmation qui dit l'effet, sa passkey retirée si on le coche, puis « aucun téléphone »", async () => {
    connecte(TEL);
    await monter(Compte);
    expect(bloc()).toContain("Connecté depuis octobre 2026");
    await presser("Déconnecter");
    expect(C.fermerTelephone).not.toHaveBeenCalled();
    expect(bloc()).toContain("il faudra un code affiché ici");
    document.querySelector<HTMLInputElement>("[data-telephone-passkey]")!.click();
    await presser("Déconnecter");
    expect(C.fermerTelephone.mock.calls).toEqual([[true]]);
    expect(C.confirmerParPasskey).not.toHaveBeenCalled(); // session récente
    expect(document.querySelector("[data-telephone-fermer]")).toBeNull();
  });

  it("sa seule passkey : le dire, rien n'est fermé ; sans passkey à lui : pas de case", async () => {
    connecte(TEL);
    C.fermerTelephone.mockRejectedValueOnce(new CompteError(409, "derniere"));
    await monter(Compte);
    await presser("Déconnecter");
    document.querySelector<HTMLInputElement>("[data-telephone-passkey]")!.click();
    await presser("Déconnecter");
    expect(document.querySelector("[data-telephone] [role=alert]")!.textContent).toMatch(/Sa passkey est la seule du compte/u);
    demonter();
    connecte({ ...TEL, passkey: false });
    await monter(Compte);
    await presser("Déconnecter");
    expect(document.querySelector("[data-telephone-passkey]")).toBeNull();
  });

  it("session plus récente : passkey d'abord ; geste annulé : rien n'est fait ni dit", async () => {
    C.sessionRecente.mockReturnValue(false);
    C.confirmerParPasskey.mockRejectedValueOnce(Object.assign(new Error("annule"), { code: "annule" }));
    await monter(Compte);
    await presser("Connecter un téléphone");
    expect(C.codeTelephone).not.toHaveBeenCalled();
    expect(document.querySelector("[data-telephone] [role=alert]")).toBeNull();
    await presser("Connecter un téléphone");
    expect(C.codeTelephone).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-telephone-code]")!.textContent).toBe("0123\u00a04567");
  });

  it("code : durée visible, le bloc se ferme quand le téléphone entre ou que le code finit", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      await monter(Compte);
      await presser("Connecter un téléphone");
      expect(bloc()).toContain("10:00");
      vi.advanceTimersByTime(4000);
      await attendre();
      expect(bloc()).toContain("9:56");
      connecte(TEL);
      vi.advanceTimersByTime(1000);
      await attendre();
      expect(document.querySelector("[data-telephone-code]")).toBeNull();
      expect(bloc()).toContain("Connecté depuis octobre 2026");
      await presser("Changer de téléphone");
      vi.advanceTimersByTime(601_000);
      await attendre();
      expect(document.querySelector("[data-telephone-code]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// D42-225 : une seule preuve, le téléphone doit accepter, ou 24 h passer.
describe("gestes graves", () => {
  const TEL = { depuis: "2026-10", passkey: false };
  const FIN = new Date(2026, 11, 31, 14, 5).getTime() / 1000;
  const bloc = () => document.querySelector("[data-telephone]")!.textContent!.replace(/\s+/g, " ");
  const serveur = (o: object) => C.etatCompte.mockResolvedValue({ ...ETAT, telephone: TEL, attend: true, ...o });
  beforeEach(() => {
    serveur({});
    C.demander.mockImplementation(async (geste: Geste) => ((account.demande = { geste, fin: FIN, accord: false }), false));
    C.annulerDemande.mockImplementation(async () => void (account.demande = null));
  });

  it("déconnecter : l'attente est annoncée avant, puis la demande, son échéance et « Annuler » ; rien n'est fermé", async () => {
    await monter(Compte);
    await presser("Déconnecter");
    expect(bloc()).toContain("Sans refus de sa part, c'est fait dans 24");
    await presser("Déconnecter");
    expect(C.demander).toHaveBeenCalledWith("telephone");
    expect(C.fermerTelephone).not.toHaveBeenCalled();
    expect(bloc()).toMatch(/Déconnexion du téléphone.*24.h d'attente.*31 décembre à 14:05/u);
    expect(document.querySelector("[data-telephone-fermer]")).toBeNull();
    expect(C.etatCompte).toHaveBeenCalledTimes(2); // attend a pu changer
    await presser("Annuler la demande");
    expect(document.querySelector("[data-demande]")).toBeNull();
    expect(document.querySelector("[data-telephone-fermer]")).not.toBeNull();
  });

  it("plus vite : la preuve qui manque, puis le geste ; clé fausse : dite sous le champ", async () => {
    account.demande = { geste: "telephone", fin: FIN, accord: false };
    await monter(Compte);
    expect(bloc()).toContain("ta clé de récupération en plus de ta passkey");
    await presser("Confirmer avec ma clé");
    C.confirmerParCle.mockRejectedValueOnce(new CompteError(403, "identifiants"));
    saisir("Clé de récupération", CLE);
    await presser("Confirmer avec ma clé");
    expect(document.querySelector("[data-confirmer]")!.textContent).toMatch(/clé/u);
    serveur({ attend: false });
    await presser("Confirmer avec ma clé");
    expect(C.confirmerParCle).toHaveBeenLastCalledWith(CLE);
    expect(bloc()).toContain("C'est possible maintenant.");
    await presser("Continuer");
    expect(C.fermerTelephone.mock.calls).toEqual([[false]]);
  });

  it("deux preuves dont l'une ne compte pas : l'attente reste, et c'est dit", async () => {
    C.cleProuvee.mockReturnValue(true);
    account.demande = { geste: "telephone", fin: FIN, accord: false };
    await monter(Compte);
    await presser("Confirmer avec une passkey");
    expect(document.querySelector("[data-telephone] [role=alert]")!.textContent).toContain("L'attente reste");
    expect(bloc()).toContain("24");
  });

  it("ordinateur sans la passkey : dit comment aller plus vite ; session plus récente : la clé redemandée, jamais la passkey d'office", async () => {
    account.recupere = true;
    C.cleProuvee.mockReturnValue(true);
    C.sessionRecente.mockReturnValue(false);
    account.demande = { geste: "code", fin: FIN, accord: false };
    await monter(Compte);
    expect(bloc()).toContain("un téléphone relié au même compte Apple ou Google");
    await presser("Annuler la demande");
    expect(C.confirmerParPasskey).not.toHaveBeenCalled();
    C.sessionRecente.mockReturnValue(true);
    saisir("Clé de récupération", CLE);
    await presser("Confirmer avec ma clé");
    expect(C.annulerDemande).toHaveBeenCalledOnce();
  });

  it("nouvelle clé, ajout, retrait, suppression : la demande part, rien d'autre ; accordée, « Continuer » y mène", async () => {
    await monter(Compte);
    await section("sec-recovery");
    await presser("Créer une nouvelle clé");
    expect(C.preparerNouvelleCle).not.toHaveBeenCalled();
    expect(bloc()).toContain("Nouvelle clé de récupération");
    account.demande = null;
    await section("sec-passkeys");
    C.preparerAjout.mockResolvedValue("attente");
    await presser("Ajouter une passkey");
    expect(bloc()).toContain("Ajout d'une passkey");
    account.demande = null;
    C.retirerPasskey.mockRejectedValue(new CompteError(403, "attente"));
    await presser("Retirer Passkey sans nom");
    [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Retirer").at(-1)!.click();
    await attendre();
    expect(bloc()).toContain("Retrait d'une passkey");
    await section("sec-data");
    await presser("Supprimer le compte");
    expect(texte()).toContain("Sans refus de sa part, c'est fait dans 24");
    await presser("Confirmer la suppression de mon compte");
    expect(C.supprimerTout).not.toHaveBeenCalled();
    expect(C.demander.mock.calls.map((x) => x[0])).toEqual(["cle", "passkey_ajout", "passkey_retrait", "supprimer"]);
    account.demande = { geste: "cle", fin: FIN, accord: true };
    C.demander.mockResolvedValue(true);
    await attendre();
    await presser("Continuer");
    await presser("Créer une nouvelle clé");
    expect(document.querySelector("[data-cle]")).not.toBeNull();
  });

  it("suppression, session ouverte par la clé : aucune passkey demandée", async () => {
    account.recupere = true;
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    expect(C.confirmerParPasskey).not.toHaveBeenCalled();
    expect(bloc()).toContain("Suppression du compte");
  });

  it("autre demande en cours : dite, rien ne part ; clé refusée par le téléphone : à changer", async () => {
    serveur({ cleAChanger: true });
    C.demander.mockRejectedValue(new CompteError(409, "demande"));
    await monter(Compte);
    await presser("Changer de téléphone");
    expect(document.querySelector("[data-telephone] [role=alert]")!.textContent).toContain("Une autre demande est en cours");
    await section("sec-recovery");
    expect(texte()).toContain("Ton téléphone a refusé une demande faite avec cette clé.");
  });
});

describe("paramètres", () => {
  it("sections : Passkeys et Clé de récupération ; plus d'adresse, de mot de passe ni de double authentification", async () => {
    await monter(Compte);
    // Menu (4 décembre) : une section à la fois.
    const menu = [...document.querySelectorAll("[data-onglet]")].map((b) => b.textContent);
    expect(menu).toContain("Passkeys");
    await section("sec-passkeys");
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Ton téléphone", "Passkeys"]);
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

  it("passkeys : libellé, mois, « liée à son appareil », « ouvre tes données », « Utilisée ici » (badge neutre)", async () => {
    await monter(Compte);
    await section("sec-passkeys");
    expect(texte()).toContain("iPhoneUtilisée ici");
    expect(texte()).not.toContain("Cette passkey");
    expect(texte()).toContain("Ajoutée en novembre 2026 · ouvre tes données");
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
    expect(document.getElementById(r.getAttribute("aria-describedby")!)!.textContent).toBe("Ajoute d'abord une autre passkey\u202f: la seule passkey du compte ne peut pas être retirée.");
    expect(texte()).toContain("Chacune de tes passkeys ne marche que sur son appareil");
  });

  it("ajouter : « Ajouter une passkey », nom, « Créer la passkey » ; session plus récente : confirmation par passkey d'abord", async () => {
    C.preparerAjout.mockResolvedValueOnce("recent");
    await monter(Compte);
    await section("sec-passkeys");
    await presser("Ajouter une passkey");
    expect(texte()).toContain("Pour continuer, confirme avec une passkey.");
    await presser("Confirmer avec une passkey");
    expect(C.confirmerParPasskey).toHaveBeenCalled();
    saisir("Nom de la passkey", "YubiKey");
    const avant = C.preparerReauth.mock.calls.length;
    await presser("Créer la passkey");
    expect(C.preparerReauth.mock.calls.length).toBe(avant + 1); // la cérémonie chargée ne la connaît pas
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
    expect(texte()).toContain("Passkey retirée. Supprime-la aussi de ton gestionnaire.");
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
    expect(document.querySelector("#sec-passkeys")!.closest("section")!.textContent!.split("Pour continuer, confirme avec une passkey.")).toHaveLength(2);
  });

  it("clé de récupération : nouvelle clé montrée, un groupe retapé, enregistrée ; bandeau après usage de la clé", async () => {
    account.recupere = true;
    await monter(Compte);
    expect(texte()).toContain("Ta clé de récupération a servi.");
    await presser("Créer une nouvelle clé");
    expect([...document.querySelectorAll("[data-cle] .g")].map((g) => g.textContent)).toEqual(CLE.split("-"));
    expect(texte()).toContain("L'ancienne clé sert encore");
    await noterCle();
    saisir("Tape le groupe n° 1 de la clé", "ab12");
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
    expect(texte()).toContain("Pour continuer, confirme avec une passkey.");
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
      saisir("Tape le groupe n° 1 de la clé", "ab12");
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
      expect(ligne.textContent).toContain("recopie la clé à la main");
      expect(ligne.getAttribute("aria-hidden")).toBeNull();
      expect(ligne.classList.contains("cache")).toBe(false);
      expect(bouton("Je l'ai notée").getAttribute("aria-disabled")).not.toBe("true");
    } finally {
      vi.unstubAllGlobals();
    }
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
    expect(texte()).toContain("tes données s'ouvrent grâce à une clé gardée ici");
  });
});

describe("suppression du compte", () => {
  const fin = async () => {
    account.supprime = true;
  };

  it("deux étapes (D42-65) : un seul écran dit ce qui part et ce qui ne peut pas être garanti ; « Confirmer la suppression de mon compte » : geste de passkey puis suppression ; données de l'appareil toujours effacées ; fin : supprimer la passkey du gestionnaire", async () => {
    C.supprimerTout.mockImplementation(fin);
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    expect(texte()).toContain("Une confirmation par passkey te sera demandée.");
    expect(texte()).toContain("C'est sans retour possible.");
    expect(texte()).not.toContain("sauvegarde");
    expect(document.querySelector("[data-delete-device]")!.textContent).toContain("Toutes les données du site sur cet appareil sont aussi effacées");
    expect(texte()).toContain("Ce qui reste chez les autres");
    expect(texte()).not.toMatch(/Mot de passe|adresse bannie|service d'envoi des codes|[Tt]éléchargement/);
    // Plus de case ni de fenêtre de confirmation.
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    expect(texte()).not.toContain("Supprimer définitivement");
    expect(C.confirmerParPasskey).not.toHaveBeenCalled();
    await presser("Confirmer la suppression de mon compte");
    expect(document.querySelector("[data-confirm-dialog]")).toBeNull();
    expect(C.confirmerParPasskey).toHaveBeenCalled();
    expect(C.supprimerTout).toHaveBeenCalledOnce();
    expect(texte()).toContain("Compte supprimé.");
    expect(texte()).toContain("Supprime aussi la passkey « Lea » de ton gestionnaire");
  });

  it("suppression faite dont la réponse s'était perdue, vue au nouvel essai : l'écran de fin, pas une erreur", async () => {
    C.supprimerTout.mockImplementation(async () => {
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
    C.supprimerTout.mockImplementation(async () => {
      await new Promise<void>((ok) => (finir = ok));
      await fin();
    });
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    await presser("Confirmer la suppression de mon compte");
    demonter();
    const { navigate } = await import("../../app/router.svelte");
    navigate("/account");
    vi.useFakeTimers();
    try {
      finir();
      await vi.advanceTimersByTimeAsync(8000);
      expect(location.pathname).toBe("/account");
    } finally {
      vi.useRealTimers();
    }
  });

  it("suppression refusée après le geste : cérémonie rechargée d'avance pour le nouvel essai (Safari)", async () => {
    C.supprimerTout.mockRejectedValue(new CompteError(0, "reseau"));
    await monter(Compte);
    await section("sec-data");
    await presser("Supprimer le compte");
    const avant = C.preparerReauth.mock.calls.length;
    await presser("Confirmer la suppression de mon compte");
    expect(texte()).toContain("Connexion perdue");
    expect(C.preparerReauth.mock.calls.length).toBe(avant + 1);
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
    expect(texte()).toContain("Scanne le QR code qui va s'afficher");
    expect(texte()).toContain("Bluetooth activé sur les deux appareils");
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("Téléphone", "hybride");
    expect(texte()).toContain("Téléphone ajouté.");
    expect(texte()).toContain("Ton téléphone n'a pas transmis de quoi ouvrir tes données.");
  });

  it("D42-59 : plus d'ajout « sur cet ordinateur » ; « Ajouter mon téléphone » est le seul ajout proposé", async () => {
    await monter(Compte);
    await section("sec-passkeys");
    expect(() => bouton("Ajouter une passkey sur cet ordinateur")).toThrow();
    expect(() => bouton("Ajouter une passkey")).toThrow();
    expect(bouton("Ajouter mon téléphone")).toBeTruthy();
    await presser("Ajouter mon téléphone");
    expect(texte()).toContain("Scanne le QR code qui va s'afficher");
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
