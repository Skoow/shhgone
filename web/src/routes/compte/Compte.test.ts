// @vitest-environment happy-dom
// Page Compte (/account ; Profil et Paramètres réunis le 25 novembre ; conception du compte par
// passkey §3.4 à §3.6, conception compte §21.5, §21.15.3) : profil (photo ré-encodée sur
// l'appareil, pseudo unique), sections (plus d'adresse, de mot de passe ni de double authentification), « Passkeys » (libellé,
// mois, « liée à son appareil », « ouvre vos données », « cette passkey », ajout, renommage,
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
  retirerPasskey: vi.fn(),
  preparerNouvelleCle: vi.fn(),
  enregistrerNouvelleCle: vi.fn(),
  groupeAVerifier: vi.fn(),
  appareils: vi.fn(),
  supprimerTout: vi.fn(),
  ecrireProfil: vi.fn(),
  pseudoLibre: vi.fn(),
  changerPseudo: vi.fn(),
  verifierSaisie: vi.fn(),
  exporter: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
// L'illustration de fin ne s'anime pas ici (happy-dom rejette les animations annulées au démontage).
vi.mock("../../ui/motion", async (orig) => ({ ...(await orig<object>()), reducedMotion: () => true }));
const AV = vi.hoisted(() => ({ reencoder: vi.fn() }));
vi.mock("../../ui/avatar", async (orig) => ({ ...(await orig<object>()), ...AV }));
const { CompteError, account } = await import("../../account/session.svelte");
const { default: Compte } = await import("./Compte.svelte");
const { REGLAGES_DEFAUT } = await import("../../account/vaults");
const ETAT = { creeLe: "2026-11-14", demande: null };

beforeEach(() => {
  setLang("fr");
  for (const f of [...Object.values(C), ...Object.values(AV)]) f.mockReset();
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
  it("titre « Compte » ; sections dans l'ordre, « Appareils et passkeys » d'abord ; sur ordinateur, pas de « Se déconnecter » (menu du pseudo)", async () => {
    await monter(Compte);
    expect(document.querySelector("h1")!.textContent).toBe("Compte");
    // 2 décembre (D42-65) : Appareils et Passkeys réunis ; plus de Confidentialité (ni « Proposer
    // mon pseudo et ma photo », ni « Rester connecté ») ; plus de « Effacer les données de cet appareil ».
    // 4 décembre : le profil en tête de page ; le menu ouvre une section à la fois.
    const menu = [...document.querySelectorAll("[data-onglet]")].map((b) => b.textContent);
    // Ordre alphabétique (décision du propriétaire du 9 décembre).
    expect(menu).toEqual(["Appareils et passkeys", "Clé de récupération", "Vos données"]);
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Appareils et passkeys"]);
    expect(document.querySelector("[data-onglet][aria-current]")!.textContent).toBe("Appareils et passkeys");
    await section("sec-recovery");
    expect([...document.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Clé de récupération"]);
    expect(document.activeElement!.id).toBe("sec-recovery");
    expect(texte()).not.toMatch(/Proposer mon pseudo|Rester connecté|Effacer les données de cet appareil/);
    // Sur ordinateur, « Se déconnecter » est dans le menu du pseudo, pas sur la page (sur téléphone :
    // en bas de la liste des sections) ; « Supprimer le compte » seulement dans « Vos données ».
    expect([...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Se déconnecter")).toHaveLength(0);
    const supprimer = () => [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Supprimer le compte");
    expect(supprimer()).toHaveLength(0);
    await section("sec-data");
    expect(supprimer()).toHaveLength(1);
    expect(supprimer()[0]!.closest("section")!.querySelector("h2")!.textContent).toBe("Vos données");
    expect(texte()).not.toMatch(/[Oo]ffre|[Pp]artage|[Ss]alon/);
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
});

describe("profil", () => {
  async function apres400() {
    await new Promise((r) => setTimeout(r, 450));
    await attendre();
  }

  it("avatar (initiale), pseudo actuel en texte (crayon pour le modifier, aucun champ ni règle avant), « Membre depuis » ; pas de note de confidentialité", async () => {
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
    expect(document.querySelector("[data-membre-depuis]")!.textContent).toBe("Membre depuis le 14 novembre 2026");
  });

  it("export : le JSON du serveur est enregistré tel quel sur l'appareil ; échec dit", async () => {
    C.exporter.mockResolvedValue('{"h":"x"}');
    let fichier: Blob | undefined;
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => ((fichier = b as Blob), "blob:x/e"));
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const noms: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      noms.push(this.download);
    });
    await monter(Compte);
    await section("sec-data");
    document.querySelector<HTMLButtonElement>("[data-exporter]")!.click();
    await attendre();
    expect(noms).toEqual(["shhgone-compte.json"]);
    expect(await fichier!.text()).toBe('{"h":"x"}');
    C.exporter.mockRejectedValue(new Error("reseau"));
    document.querySelector<HTMLButtonElement>("[data-exporter]")!.click();
    await attendre();
    expect(document.querySelector("p.err[role=alert]")!.textContent).toContain("Connexion perdue");
    vi.restoreAllMocks();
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
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 3, 12), toFake: ["Date"] });
    try {
      C.changerPseudo.mockRejectedValueOnce(new CompteError(429, "limit", { retryAfterS: 5 * 86_400 }));
      await presser("Enregistrer");
      expect(erreurDe("Pseudo")).toMatch(/le 8\sdécembre\s/u);
    } finally {
      vi.useRealTimers();
    }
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
