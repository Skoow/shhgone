// @vitest-environment happy-dom
// Connexion par passkey et récupération par la clé (/account/sign-in, /account/recovery ;
// conception du compte par passkey §3.2 à §3.4, §5.5) : un clic et un geste ; repli par la clé de
// récupération, jamais silencieux (raison dite) ; erreurs de la clé sur le champ ; écran
// « Créez une passkey sur cet appareil » après la clé. Le module de compte est remplacé par un double.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { appareil, attendre, bouton, demonter, erreurDe, monter, presser, PREUVE, saisir } from "./pages.test-helper";

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const C = vi.hoisted(() => ({
  preparerConnexion: vi.fn(),
  seConnecter: vi.fn(),
  ouvrirAvecCle: vi.fn(),
  annulerCle: vi.fn(),
  annulerAttente: vi.fn(),
  abandonnerAjout: vi.fn(),
  cleRequise: vi.fn(),
  etatCompte: vi.fn(),
  passkeysDisponibles: vi.fn(),
  preparerAjout: vi.fn(),
  ajouterPasskey: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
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
  for (const f of Object.values(PV)) f.mockReset();
  PV.preuvePrete.mockReturnValue(true);
  PV.obtenirPreuve.mockResolvedValue(PREUVE);
});
afterEach(() => {
  demonter();
  account.etat = "absent";
  account.recupere = account.cleLocale = false;
  account.sessionFermee = account.sessionGardee = false;
});

describe("connexion par passkey", () => {
  it("session gardée en cours de réouverture : « Vérification… », pas de bouton ; réseau absent : dit ; session échue : le bouton", async () => {
    account.etat = "verrouille";
    account.sessionGardee = true;
    await monter(Connexion);
    expect(texte()).toContain("Vérification…");
    expect(texte()).not.toContain("Se connecter avec une passkey");
    account.etat = "absent";
    await attendre();
    expect(texte()).toContain("Connexion perdue.");
    expect(texte()).toContain("Se connecter avec une passkey");
    account.sessionGardee = false;
    await attendre();
    expect(texte()).not.toContain("Connexion perdue.");
  });

  it("écran : bouton, liens, plus de case « Rester connecté » (D42-65) ; cérémonie chargée à l'ouverture ; un clic ouvre", async () => {
    await monter(Connexion);
    expect(document.querySelector("input[type=checkbox]")).toBeNull();
    expect(texte()).not.toMatch(/Rester connecté|vous déconnecte/);
    expect(C.preparerConnexion).toHaveBeenCalledTimes(1);
    expect(texte()).toContain("J'ai ma clé de récupération");
    expect(texte()).not.toContain("Créer un compte"); // seulement dans l'app
    expect(texte()).not.toMatch(/Mot de passe|Adresse e-mail/);
    await presser("Se connecter avec une passkey");
    expect(C.seConnecter).toHaveBeenCalledWith("defaut", expect.any(Function));
    expect(texte()).toContain("Connexion réussie"); // carte de réussite (4 décembre)
  });

  it("connexion réussie (4 décembre) : coche, puis « Mon compte » en 1,5 s ; déjà connecté : redirection directe", async () => {
    const { navigate } = await import("../../app/router.svelte");
    navigate("/account/sign-in");
    await monter(Connexion);
    expect(texte()).not.toContain("Continuer");
    await presser("Se connecter avec une passkey");
    expect(document.querySelector("[data-coche]")).not.toBeNull();
    expect(document.querySelector("[data-scene]")).toBeNull(); // plus le panneau « Un compte sans e-mail… »
    expect(location.pathname).toBe("/account/sign-in");
    await new Promise((r) => setTimeout(r, 1600));
    expect(location.pathname).toBe("/account");
    demonter();
    // Déjà connecté en ouvrant la page : aucune carte, redirection tout de suite.
    navigate("/account/sign-in");
    await monter(Connexion);
    await attendre();
    expect(location.pathname).toBe("/account");
    expect(document.querySelector("[data-coche]")).toBeNull();
  });

  it("nouvel appareil (D42-119) : attente de l'accord affichée ; « Annuler » ramène au formulaire", async () => {
    C.seConnecter.mockResolvedValue("attente");
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(document.querySelector("h1")!.textContent).toBe("En attente d'accord");
    expect(document.querySelector("[data-attente-accord]")).not.toBeNull();
    await presser("Annuler");
    expect(document.querySelector("[data-attente-accord]")).toBeNull();
    expect(bouton("Se connecter avec une passkey").disabled).toBe(false);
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

  // Décision du propriétaire du 15 décembre : 20 échecs par heure gardés ; sous la limite, un
  // nouvel essai part tout de suite ; au-delà, l'écran dit l'heure du prochain essai.
  it("echec_connexion_sous_la_limite_reessai_immediat : passkey refusée, le bouton reste actif et un second clic repart aussitôt", async () => {
    C.seConnecter.mockRejectedValueOnce(new CompteError(403, "identifiants"));
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    expect(texte()).toContain("Cette passkey n'est liée à aucun compte.");
    expect(texte()).not.toContain("Réessayez");
    expect(bouton("Se connecter avec une passkey").disabled).toBe(false);
    await presser("Se connecter avec une passkey");
    expect(C.seConnecter).toHaveBeenCalledTimes(2);
    expect(account.etat).toBe("ouvert");
  });

  it("echec_connexion_au_dela_dit_l_heure : 429 limit, « Trop d'essais manqués. Réessayez à 15 h 00. » (minute au-dessus), en français et en anglais", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, 14, 23, 30));
    try {
      C.seConnecter.mockRejectedValue(new CompteError(429, "limit", { retryAfterS: 2190 }));
      await monter(Connexion);
      await presser("Se connecter avec une passkey");
      expect(texte()).toContain("Trop d'essais manqués. Réessayez à 15 h 00.");
      demonter();
      setLang("en");
      await monter(Connexion);
      await presser("Sign in with a passkey");
      expect(texte()).toContain("Too many failed attempts. Try again at 3:00 PM.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("compte banni (403 banni, D42-167) : motif, numéro, adresse pour contester ; date d'effacement tant qu'il est bloqué", async () => {
    const ban = { id: "B-7KQ2-M9XA-00001", motif: 8 };
    const lire = async (extra: { efface?: string }, bouton: string) => {
      C.seConnecter.mockRejectedValue(new CompteError(403, "banni", { ban: { ...ban, ...extra } }));
      await monter(Connexion);
      await presser(bouton);
      expect(document.querySelector("[data-connecte]")).toBeNull();
      const vu = texte();
      demonter();
      return vu;
    };
    const fr = "Se connecter avec une passkey";
    expect(await lire({ efface: "2031-01-03" }, fr)).toContain(
      "Ce compte a été banni pour non-respect des conditions d'utilisation (motif : Arnaque). Il est bloqué, puis sera effacé le 3 janvier 2031. Pour contester avant, écrivez à contact@shhgone.com avec le numéro B-7KQ2-M9XA-00001 : une personne vous répondra.",
    );
    expect(await lire({}, fr)).toContain(
      "Ce compte a été banni pour non-respect des conditions d'utilisation (motif : Arnaque), puis effacé. Pour contester, écrivez à contact@shhgone.com avec le numéro B-7KQ2-M9XA-00001 : une personne vous répondra.",
    );
    setLang("en");
    expect(await lire({ efface: "2031-01-03" }, "Sign in with a passkey")).toContain(
      "This account has been banned for breaching the terms of use (reason: Scam). It is blocked, and will be erased on January 3, 2031. To appeal before then, write to contact@shhgone.com with the number B-7KQ2-M9XA-00001: a person will reply.",
    );
    expect(await lire({}, "Sign in with a passkey")).toContain("(reason: Scam), then erased. To appeal, write to contact@shhgone.com");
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
    expect(texte()).toContain("Connexion réussie"); // carte de réussite (4 décembre)
  });

  it("session fermée pendant que la clé est demandée (401) : retour à « Se connecter avec une passkey », pas d'écran bloqué sur la clé", async () => {
    C.seConnecter.mockResolvedValue("cle_requise");
    C.cleRequise.mockReturnValue(true);
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    saisir("Clé de récupération", "abcd");
    C.ouvrirAvecCle.mockImplementationOnce(async () => {
      C.cleRequise.mockReturnValue(false);
      throw new CompteError(401, "session");
    });
    await presser("Ouvrir");
    expect(texte()).toContain("Se connecter avec une passkey");
    expect(texte()).not.toContain("Entrez votre clé de récupération une fois");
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

  it.each(["ouvert", "cle_requise", "attente"])("page quittée avant la réponse (%s) : la personne reste où elle est, rien n'est gardé", async (r) => {
    const { navigate } = await import("../../app/router.svelte");
    navigate("/account/sign-in");
    let repondre = (_: string) => undefined as void;
    C.seConnecter.mockReturnValue(new Promise((ok) => (repondre = ok)));
    await monter(Connexion);
    await presser("Se connecter avec une passkey");
    demonter();
    navigate("/send");
    repondre(r);
    await attendre();
    await new Promise((f) => setTimeout(f, 1600));
    expect(location.pathname).toBe("/send");
    expect(C.annulerCle).toHaveBeenCalledOnce();
    expect(C.annulerAttente).toHaveBeenCalledOnce();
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

  // Campagne d'essais du 6 décembre (COMPTE-7, 22) : session fermée par le serveur, dite ici.
  it("session fermée par le serveur (401) : bandeau sur la page de connexion", async () => {
    account.sessionFermee = true;
    await monter(Connexion);
    expect(texte()).toContain("Session fermée : votre compte a été ouvert sur un autre appareil (un seul à la fois), ou elle a expiré. Reconnectez-vous.");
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
    account.recupere = true;
    await presser("Ouvrir");
    expect(C.ouvrirAvecCle).toHaveBeenCalledWith("AB12-…", expect.any(Function));
    expect(texte()).toContain("Créez une passkey sur cet appareil");
    expect(C.preparerAjout).toHaveBeenCalled();
    await presser("Créer la passkey");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("");
    expect(texte()).toContain("Passkey ajoutée.");
    expect(texte()).toContain("Votre clé de récupération a servi.");
  });

  it("passkey pas préparée (réseau) : l'erreur est dite, « Réessayer » la prépare", async () => {
    C.preparerAjout.mockRejectedValueOnce(new CompteError(0, "reseau"));
    await monter(Recuperation);
    saisir("Clé de récupération", "AB12-…");
    await presser("Ouvrir");
    expect(document.querySelector("[role=alert]")).not.toBeNull();
    await presser("Réessayer");
    expect(document.querySelector("[role=alert]")).toBeNull();
    await presser("Créer la passkey");
    expect(texte()).toContain("Passkey ajoutée.");
  });

  it("deuxième geste refusé par le serveur : nouvelle cérémonie, jamais un écran sans issue", async () => {
    C.ajouterPasskey.mockResolvedValue("second");
    C.deuxiemeGesteAjout.mockRejectedValue(new CompteError(404, "not_found"));
    await monter(Recuperation);
    saisir("Clé de récupération", "AB12-CD34-EF56-GH78-JK90-MN12-PQ3");
    await presser("Ouvrir");
    await presser("Créer la passkey");
    await presser("Confirmer");
    expect(texte()).toContain("La vérification a expiré");
    expect(C.preparerAjout).toHaveBeenCalledTimes(2);
    expect(bouton("Créer la passkey").disabled).toBe(false);
  });

  it("« Plus tard » : aucune passkey créée ; clé mal recopiée : erreur sur le champ", async () => {
    C.ouvrirAvecCle.mockRejectedValueOnce(new Error("cle_recup_longueur"));
    await monter(Recuperation);
    saisir("Clé de récupération", "x");
    await presser("Ouvrir");
    expect(erreurDe("Clé de récupération")).toBe("Il manque 31\u202fcaractères."); // COMPTE-18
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
    // Encadré court (D42-65) : titre, deux étapes numérotées (liste ordonnée), note Bluetooth.
    expect(document.querySelector("[data-indice-titre]")).toBeNull(); // plus de titre (audit visuel B2)
    expect([...document.querySelectorAll("[data-indice-etapes] li")].map((l) => l.textContent!.replace(/\s+/g, " ").trim())).toEqual(["1Scannez le QR code qui va s'afficher", "2Confirmez sur votre téléphone"]);
    expect(document.querySelector("[data-indice-note]")!.textContent).toBe("Bluetooth activé sur les deux appareils");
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

  it("« Se connecter avec mon téléphone » (hybride), le QR expliqué ; plus de passkey de cet ordinateur", async () => {
    await monter(Connexion);
    // Encadré court (D42-65) : titre, deux étapes numérotées (liste ordonnée), note Bluetooth.
    expect(document.querySelector("[data-indice-titre]")).toBeNull(); // plus de titre (audit visuel B2)
    expect([...document.querySelectorAll("[data-indice-etapes] li")].map((l) => l.textContent!.replace(/\s+/g, " ").trim())).toEqual(["1Scannez le QR code qui va s'afficher", "2Confirmez sur votre téléphone"]);
    expect(document.querySelector("[data-indice-note]")!.textContent).toBe("Bluetooth activé sur les deux appareils");
    expect(() => bouton("Se connecter avec une passkey")).toThrow();
    await presser("Se connecter avec mon téléphone");
    expect(C.seConnecter).toHaveBeenLastCalledWith("hybride", expect.any(Function));
    expect(C.preparerConnexion).toHaveBeenCalledTimes(1);
    expect(texte()).not.toContain("passkey de cet ordinateur");
  });
});

// Depuis le 2 décembre (décision du propriétaire) : sur ordinateur, toujours par le téléphone ;
// aucun bouton « cet ordinateur ».
describe("connexion sur ordinateur : plus de passkey de cet ordinateur", () => {
  beforeEach(() => appareil("ordinateur"));

  it("aucun bouton « Utiliser une passkey de cet ordinateur », un seul chemin : le téléphone", async () => {
    await monter(Connexion);
    expect(texte()).not.toContain("passkey de cet ordinateur");
    expect(texte()).toContain("Scannez le QR code qui va s'afficher");
    await presser("Se connecter avec mon téléphone");
    expect(C.seConnecter).toHaveBeenLastCalledWith("hybride", expect.any(Function));
  });
});

describe("preuve anti-robot (connexion, clé de récupération)", () => {
  it("calculée dès l'ouverture ; passée à seConnecter comme fonction, appelée par lui seulement", async () => {
    await monter(Connexion);
    expect(PV.preparerPreuve).toHaveBeenCalled();
    expect(PV.obtenirPreuve).not.toHaveBeenCalled();
    C.seConnecter.mockImplementation(async (_p: string, f: () => Promise<unknown>) => {
      expect(PV.obtenirPreuve).not.toHaveBeenCalled(); // rien avant la cérémonie
      expect(await f()).toEqual(PREUVE);
      account.etat = "ouvert";
      return "ouvert";
    });
    await presser("Se connecter avec une passkey");
    expect(PV.obtenirPreuve).toHaveBeenCalledTimes(1);
    expect(texte()).not.toContain("Vérification en cours");
    expect(texte()).toContain("Connexion réussie"); // carte de réussite (4 décembre)
  });

  it("calcul pas fini après la cérémonie : « Vérification en cours… » (annoncé), puis plus rien", async () => {
    PV.preuvePrete.mockReturnValue(false);
    let finir!: (p: unknown) => void;
    PV.obtenirPreuve.mockReturnValue(new Promise((r) => (finir = r)));
    let fin!: Promise<unknown>;
    C.seConnecter.mockImplementation((_p: string, f: () => Promise<unknown>) => {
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
    expect(texte()).toContain("Connexion réussie"); // carte de réussite (4 décembre)
  });

  it("récupération : preuve calculée à l'ouverture, passée à ouvrirAvecCle ; calcul impossible : message", async () => {
    await monter(Recuperation);
    expect(PV.preparerPreuve).toHaveBeenCalled();
    C.ouvrirAvecCle.mockRejectedValue(new Error("pow_indisponible"));
    saisir("Clé de récupération", "AB12");
    await presser("Ouvrir");
    expect(C.ouvrirAvecCle).toHaveBeenLastCalledWith("AB12", expect.any(Function));
    expect(texte()).toContain("La vérification anti-robot n'a pas pu se faire sur cet appareil.");
  });
});
