// @vitest-environment happy-dom
// Connexion par passkey et récupération par la clé (/account/sign-in, /account/recovery ;
// conception du compte par passkey §3.2 à §3.4, §5.5) : un clic et un geste ; repli par la clé de
// récupération, jamais silencieux (raison dite) ; erreurs de la clé sur le champ ; écran
// « Créez une passkey sur cet appareil » après la clé. Le module de compte est remplacé par un double.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { appareil, attendre, bouton, cocher, demonter, erreurDe, monter, presser, PREUVE, saisir } from "./pages.test-helper";

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const C = vi.hoisted(() => ({
  preparerConnexion: vi.fn(),
  seConnecter: vi.fn(),
  ouvrirAvecCle: vi.fn(),
  annulerCle: vi.fn(),
  cleRequise: vi.fn(),
  etatCompte: vi.fn(),
  seDeconnecter: vi.fn(),
  passkeysDisponibles: vi.fn(),
  preparerAjout: vi.fn(),
  ajouterPasskey: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
  parcoursRetenu: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
// Preuve anti-robot (routes/compte/preuve.ts) : double ; `pret` : calcul fini ou non au moment de partir.
const PV = vi.hoisted(() => ({ preparerPreuve: vi.fn(), preuvePrete: vi.fn(), obtenirPreuve: vi.fn() }));
vi.mock("./preuve", () => PV);
const { CompteError, account } = await import("../../account/session.svelte");
const { default: Connexion } = await import("./Connexion.svelte");
const { default: Recuperation } = await import("./Recuperation.svelte");
const ETAT = { creeLe: "2026-11-14", palier: "neuf", confirmeLe: null, limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 0 };

beforeEach(() => {
  setLang("fr");
  appareil("telephone"); // téléphone : parcours inchangé ; ordinateur : tests « sur ordinateur » plus bas
  for (const f of Object.values(C)) f.mockReset();
  C.preparerConnexion.mockResolvedValue(undefined);
  C.passkeysDisponibles.mockReturnValue(true);
  C.etatCompte.mockResolvedValue(ETAT);
  C.seConnecter.mockImplementation(async () => {
    account.etat = "ouvert";
    return "ouvert";
  });
  C.ouvrirAvecCle.mockImplementation(async () => {
    account.etat = "ouvert";
    return "recup";
  });
  C.preparerAjout.mockResolvedValue("pret");
  C.ajouterPasskey.mockResolvedValue("ajoutee");
  C.parcoursRetenu.mockResolvedValue(null);
  for (const f of Object.values(PV)) f.mockReset();
  PV.preuvePrete.mockReturnValue(true);
  PV.obtenirPreuve.mockResolvedValue(PREUVE);
});
afterEach(() => {
  demonter();
  account.etat = "absent";
  account.recupere = account.cleLocale = false;
});

describe("connexion par passkey", () => {
  it("écran : bouton, « Rester connecté » décochée, liens ; cérémonie chargée à l'ouverture ; un clic ouvre", async () => {
    await monter(Connexion);
    expect(C.preparerConnexion).toHaveBeenCalledTimes(1);
    expect(texte()).toContain("J'ai ma clé de récupération");
    expect(texte()).toContain("Créer un compte");
    expect(texte()).not.toMatch(/Mot de passe|Adresse e-mail/);
    cocher("Rester connecté sur cet appareil");
    await presser("Se connecter avec une passkey");
    expect(C.seConnecter).toHaveBeenCalledWith(true, "defaut", expect.any(Function));
    expect(texte()).toContain("Vous êtes connecté sur cet appareil.");
  });

  it("feuille annulée : aucun message ; passkey inconnue : message", async () => {
    C.seConnecter.mockRejectedValue(new Error("annule"));
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(document.querySelector(".banner, [role=alert]")).toBeNull();
    C.seConnecter.mockRejectedValue(new CompteError(403, "identifiants"));
    await presser("Se connecter avec une passkey");
    expect(texte()).toContain("Cette passkey n'est liée à aucun compte.");
  });

  it("passkey d'un compte banni (403 banni, signature vérifiée par le serveur, D42-61) : message clair, en français et en anglais", async () => {
    C.seConnecter.mockRejectedValue(new CompteError(403, "banni"));
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(texte()).toContain(
      "Ce compte a été banni définitivement pour non-respect des conditions d'utilisation. Il a été supprimé avec ses salons, et l'offre payante qui y était attachée est perdue, sans remboursement.",
    );
    expect(texte()).not.toContain("Cette passkey n'est liée à aucun compte.");
    expect(document.querySelector("[data-connecte]")).toBeNull();
    demonter();
    setLang("en");
    await monter(Connexion);
    await presser("Sign in with a passkey");
    expect(texte()).toContain("This account has been permanently banned for breaching the terms of use.");
    expect(texte()).toContain("the paid plan attached to it is lost, with no refund.");
    expect(texte()).not.toMatch(/contact@|appeal|contester/u);
  });

  it("données pas ouvertes ici : la raison est dite, la clé est demandée une fois ; erreurs sur le champ ; annuler ferme la session", async () => {
    C.seConnecter.mockResolvedValue("cle_requise");
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(texte()).toContain("Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois");
    C.ouvrirAvecCle.mockRejectedValueOnce(new Error("cle_recup_controle"));
    saisir("Clé de récupération", "abcd");
    await presser("Ouvrir");
    expect(erreurDe("Clé de récupération")).toBe("Clé mal recopiée\u202f: vérifiez chaque groupe.");
    C.ouvrirAvecCle.mockRejectedValueOnce(new CompteError(403, "identifiants"));
    await presser("Ouvrir");
    expect(erreurDe("Clé de récupération")).toBe("Cette clé de récupération n'ouvre aucun compte.");
    C.ouvrirAvecCle.mockRejectedValueOnce(new Error("cle_autre_compte"));
    await presser("Ouvrir");
    expect(erreurDe("Clé de récupération")).toBe("Cette clé ouvre un autre compte que celui de la passkey.");
    await presser("Ouvrir");
    expect(C.ouvrirAvecCle).toHaveBeenLastCalledWith("abcd", expect.any(Function));
    expect(texte()).toContain("Vous êtes connecté sur cet appareil.");
  });

  it("page quittée pendant que la clé est demandée : la session de la passkey est fermée ; sinon rien", async () => {
    await monter(Connexion);
    C.cleRequise.mockReturnValue(false);
    demonter();
    expect(C.annulerCle).not.toHaveBeenCalled();
    C.seConnecter.mockResolvedValue("cle_requise");
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    C.cleRequise.mockReturnValue(true);
    demonter();
    expect(C.annulerCle).toHaveBeenCalledTimes(1);
  });

  it("annuler la clé : la session de la passkey est fermée, retour au bouton", async () => {
    C.seConnecter.mockResolvedValue("cle_requise");
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    await presser("Annuler");
    expect(C.annulerCle).toHaveBeenCalled();
    expect(bouton("Se connecter avec une passkey")).toBeTruthy();
  });

  it("clé locale : dit à l'écran ; plus de bannissement à montrer (compte banni effacé, D42-60)", async () => {
    C.seConnecter.mockImplementation(async () => {
      account.etat = "ouvert";
      account.cleLocale = true;
      return "ouvert";
    });
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(texte()).toContain("vos données s'ouvrent grâce à une clé gardée ici");
    expect(texte()).not.toMatch(/B-|banni/);
  });

  it("navigateur sans passkeys : message, et le lien de la clé de récupération reste", async () => {
    C.passkeysDisponibles.mockReturnValue(false);
    await monter(Connexion);
    expect(texte()).toContain("Ce navigateur ne gère pas les passkeys.");
    expect(texte()).toContain("J'ai ma clé de récupération");
    expect(C.preparerConnexion).not.toHaveBeenCalled();
  });
});

describe("récupération par la clé", () => {
  it("clé, puis « Créez une passkey sur cet appareil » (cérémonie chargée d'avance), puis le bandeau de nouvelle clé", async () => {
    await monter(Recuperation);
    expect(texte()).toContain("Clé de récupération");
    expect(texte()).toContain("Elle n'est jamais envoyée");
    saisir("Clé de récupération", "AB12-…");
    cocher("Rester connecté sur cet appareil");
    account.recupere = true;
    await presser("Ouvrir");
    expect(C.ouvrirAvecCle).toHaveBeenCalledWith("AB12-…", expect.any(Function), true);
    expect(texte()).toContain("Créez une passkey sur cet appareil");
    expect(C.preparerAjout).toHaveBeenCalled();
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("");
    expect(texte()).toContain("Passkey ajoutée.");
    expect(texte()).toContain("Votre clé de récupération a servi.");
  });

  it("« Plus tard » : aucune passkey créée ; clé mal recopiée : erreur sur le champ", async () => {
    C.ouvrirAvecCle.mockRejectedValueOnce(new Error("cle_recup_longueur"));
    await monter(Recuperation);
    saisir("Clé de récupération", "x");
    await presser("Ouvrir");
    expect(erreurDe("Clé de récupération")).toBe("Clé mal recopiée\u202f: vérifiez chaque groupe.");
    await presser("Ouvrir");
    await presser("Plus tard");
    expect(C.ajouterPasskey).not.toHaveBeenCalled();
    expect(bouton("Continuer")).toBeTruthy();
  });

  // D42-59 (2 décembre) : sur ordinateur, la passkey est créée sur le téléphone (QR), jamais sur l'ordinateur.
  it("sur ordinateur : « Créez une passkey sur votre téléphone », QR et Bluetooth expliqués, parcours hybride ; sans PRF : message honnête", async () => {
    appareil("ordinateur");
    C.ajouterPasskey.mockResolvedValue("sans_prf");
    await monter(Recuperation);
    saisir("Clé de récupération", "AB12-…");
    await presser("Ouvrir");
    expect(texte()).toContain("Créez une passkey sur votre téléphone");
    expect(texte()).not.toContain("Créez une passkey sur cet appareil");
    expect(texte()).toContain("Scannez le code avec l'appareil photo de votre téléphone");
    expect(texte()).toContain("Bluetooth");
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("Téléphone", "hybride");
    expect(texte()).toContain("Téléphone ajouté.");
    expect(texte()).toContain("Votre téléphone n'a pas transmis de quoi ouvrir vos données.");
  });
});

// Décision du 25 novembre (conception §18) : sur ordinateur, le téléphone d'abord (QR), puis cet
// ordinateur (passkeys d'ordinateur déjà existantes : toujours utilisables, D42-59).
describe("connexion sur ordinateur", () => {
  beforeEach(() => appareil("ordinateur"));

  it("« Se connecter avec mon téléphone » (hybride), le QR expliqué ; « Utiliser une passkey de cet ordinateur » (local)", async () => {
    await monter(Connexion);
    expect(texte()).toContain("Scannez le code avec l'appareil photo de votre téléphone");
    expect(texte()).toContain("Scannez-le avec l'appareil photo du téléphone qui garde votre passkey");
    expect(texte()).toContain("gardez le Bluetooth activé sur les deux appareils");
    expect(() => bouton("Se connecter avec une passkey")).toThrow();
    await presser("Se connecter avec mon téléphone");
    expect(C.seConnecter).toHaveBeenLastCalledWith(false, "hybride", expect.any(Function));
    expect(C.preparerConnexion).toHaveBeenCalledTimes(1);
    account.etat = "absent";
    demonter();
    await monter(Connexion);
    await presser("Utiliser une passkey de cet ordinateur");
    expect(C.seConnecter).toHaveBeenLastCalledWith(false, "local", expect.any(Function));
  });
});

// Décision du 26 novembre : le chemin qui a marché la dernière fois sur cet ordinateur est proposé
// d'abord (lu sur l'appareil par parcoursRetenu) ; l'autre reste en second.
describe("connexion sur ordinateur : chemin retenu", () => {
  beforeEach(() => appareil("ordinateur"));

  it("« cet ordinateur » retenu : la passkey locale d'abord, sans le QR ; le téléphone en second", async () => {
    C.parcoursRetenu.mockResolvedValue("local");
    await monter(Connexion);
    expect(texte()).not.toContain("Scannez-le avec l'appareil photo");
    const boutons = [...document.querySelectorAll("form.connexion button")].map((b) => b.textContent!.trim());
    expect(boutons.indexOf("Utiliser une passkey de cet ordinateur")).toBeLessThan(boutons.indexOf("Se connecter avec mon téléphone"));
    expect(bouton("Utiliser une passkey de cet ordinateur").getAttribute("type")).toBe("submit");
    await presser("Utiliser une passkey de cet ordinateur");
    expect(C.seConnecter).toHaveBeenLastCalledWith(false, "local", expect.any(Function));
    account.etat = "absent";
    demonter();
    await monter(Connexion);
    await presser("Se connecter avec mon téléphone");
    expect(C.seConnecter).toHaveBeenLastCalledWith(false, "hybride", expect.any(Function));
  });

  it("téléphone retenu ou rien retenu : le téléphone d'abord (QR expliqué)", async () => {
    for (const r of ["hybride", null] as const) {
      C.parcoursRetenu.mockResolvedValue(r);
      await monter(Connexion);
      expect(texte()).toContain("Scannez-le avec l'appareil photo du téléphone");
      expect(bouton("Se connecter avec mon téléphone").getAttribute("type")).toBe("submit");
      demonter();
    }
  });
});

describe("preuve anti-robot (connexion, clé de récupération)", () => {
  it("calculée dès l'ouverture ; passée à seConnecter comme fonction, appelée par lui seulement", async () => {
    await monter(Connexion);
    expect(PV.preparerPreuve).toHaveBeenCalled();
    expect(PV.obtenirPreuve).not.toHaveBeenCalled();
    C.seConnecter.mockImplementation(async (_r: boolean, _p: string, f: () => Promise<unknown>) => {
      expect(PV.obtenirPreuve).not.toHaveBeenCalled(); // rien avant la cérémonie
      expect(await f()).toEqual(PREUVE);
      account.etat = "ouvert";
      return "ouvert";
    });
    await presser("Se connecter avec une passkey");
    expect(PV.obtenirPreuve).toHaveBeenCalledTimes(1);
    expect(texte()).not.toContain("Vérification en cours");
    expect(texte()).toContain("Vous êtes connecté sur cet appareil.");
  });

  it("calcul pas fini après la cérémonie : « Vérification en cours… » (annoncé), puis plus rien", async () => {
    PV.preuvePrete.mockReturnValue(false);
    let finir!: (p: unknown) => void;
    PV.obtenirPreuve.mockReturnValue(new Promise((r) => (finir = r)));
    let fin!: Promise<unknown>;
    C.seConnecter.mockImplementation((_r: boolean, _p: string, f: () => Promise<unknown>) => {
      fin = f().then(() => {
        account.etat = "ouvert";
        return "ouvert";
      });
      return fin;
    });
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(bouton("Vérification en cours…").getAttribute("aria-busy")).toBe("true");
    const statut = document.querySelector("[data-attente-preuve]")!;
    expect(statut.textContent).toBe("Vérification en cours…");
    expect(statut.getAttribute("role")).toBe("status");
    finir(PREUVE);
    await fin;
    await attendre();
    expect(texte()).not.toContain("Vérification en cours");
    expect(texte()).toContain("Vous êtes connecté sur cet appareil.");
  });

  it("récupération : preuve calculée à l'ouverture, passée à ouvrirAvecCle ; calcul impossible : message", async () => {
    await monter(Recuperation);
    expect(PV.preparerPreuve).toHaveBeenCalled();
    C.ouvrirAvecCle.mockRejectedValue(new Error("pow_indisponible"));
    saisir("Clé de récupération", "AB12");
    await presser("Ouvrir");
    expect(C.ouvrirAvecCle).toHaveBeenLastCalledWith("AB12", expect.any(Function), false);
    expect(texte()).toContain("La vérification anti-robot n'a pas pu se faire sur cet appareil.");
  });
});
