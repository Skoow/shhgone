// @vitest-environment happy-dom
// Inscription par passkey (/account/sign-up ; conception du compte par passkey §3.1) : pseudo
// vérifié pendant la saisie, « Créer avec une passkey » (cérémonie chargée d'avance : le clic
// n'attend aucune requête), deuxième confirmation si besoin, clé de récupération (« Copier »,
// « Télécharger (.txt) », « Je l'ai notée »), un groupe à retaper, « Terminer ». Annuler la feuille
// n'affiche rien. Le module de compte est remplacé par un double.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { appareil, noterCle, attendre, bouton, champ, demonter, erreurDe, monter, presser, saisir, PREUVE } from "./pages.test-helper";
/** Texte de la page, espaces insécables comprises ramenées à une espace (les textes FR en ont). */
const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const LG = "Tapez le groupe n°\u00a02 de la clé";

const CLE = "AB12-CD34-EF56-GH78-JK90-MN12-PQ3";
const C = vi.hoisted(() => ({
  preparerInscription: vi.fn(),
  inscriptionPrete: vi.fn(),
  creerPasskey: vi.fn(),
  cleAffichee: vi.fn(),
  deuxiemeGeste: vi.fn(),
  terminerInscription: vi.fn(),
  abandonnerInscription: vi.fn(),
  pseudoLibre: vi.fn(),
  verifierSaisie: vi.fn(),
  passkeysDisponibles: vi.fn(),
  groupeAVerifier: vi.fn(),
  passkeyCreee: vi.fn(),
  preparerAjout: vi.fn(),
  ajouterPasskey: vi.fn(),
  deuxiemeGesteAjout: vi.fn(),
  parcoursRetenu: vi.fn(),
}));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
vi.mock("./preuve", () => ({ obtenirPreuve: async () => PREUVE }));
const N = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("../../app/router.svelte", async (orig) => ({ ...(await orig<object>()), navigate: N.navigate }));
const { leaveGuard } = await import("../../app/router.svelte");
const { CompteError, account } = await import("../../account/session.svelte");
const { default: Inscription } = await import("./Inscription.svelte");
const { onAnnounce, resetAnnounce } = await import("../../ui/announce");

beforeEach(() => {
  resetAnnounce(); // une annonce en attente du test précédent retiendrait les suivantes
  setLang("fr");
  appareil("telephone"); // téléphone : parcours inchangé ; ordinateur : tests « sur ordinateur » plus bas
  for (const f of Object.values(C)) f.mockReset();
  N.navigate.mockReset();
  C.preparerInscription.mockResolvedValue(undefined);
  C.inscriptionPrete.mockReturnValue(true);
  C.creerPasskey.mockResolvedValue("cle");
  C.cleAffichee.mockReturnValue(CLE);
  C.terminerInscription.mockResolvedValue(undefined);
  C.abandonnerInscription.mockResolvedValue(true);
  C.pseudoLibre.mockResolvedValue(true);
  C.verifierSaisie.mockResolvedValue({});
  C.passkeysDisponibles.mockReturnValue(true);
  C.groupeAVerifier.mockReturnValue(2);
  C.passkeyCreee.mockReturnValue("ici");
  C.preparerAjout.mockResolvedValue("pret");
  C.ajouterPasskey.mockResolvedValue("ajoutee");
  C.parcoursRetenu.mockResolvedValue(null);
});
afterEach(() => {
  demonter();
  account.cleLocale = false;
});

async function jusquALaCle(nom = "Créer avec une passkey") {
  await monter(Inscription);
  saisir("Pseudo", "Lea");
  await presser(nom);
}

describe("inscription par passkey", () => {
  it("écran 1 : textes de la conception ; cérémonie chargée à l'ouverture avec la preuve anti-robot", async () => {
    await monter(Inscription);
    expect(texte()).toContain("Créer un compte");
    // Audit visuel B2 (16 décembre) : plus de sous-titre, la scène le dit déjà (une seule mention).
    expect(texte()).not.toContain("Votre téléphone vous reconnaît");
    expect(texte()).toContain("En créant un compte, vous confirmez avoir au moins 15");
    expect(texte()).toContain("J'ai déjà un compte");
    // Même forme que les autres chemins de « Se connecter » : séparateur « ou », bouton secondaire avec icône.
    const deja = document.querySelector<HTMLAnchorElement>("a.autre[data-have]")!;
    expect(deja.textContent!.trim()).toBe("J'ai déjà un compte");
    expect(deja.getAttribute("href")).toMatch(/\/account\/sign-in$/);
    expect(deja.querySelector("svg[aria-hidden='true']")).toBeTruthy();
    expect(document.querySelector(".ou")).toBeTruthy();
    expect(C.preparerInscription).toHaveBeenCalledWith(PREUVE);
    expect(champ("Pseudo")).toBeTruthy();
    expect(bouton("Créer avec une passkey").disabled).toBe(false);
    expect(texte()).not.toMatch(/e-mail\b.*Adresse|Mot de passe/);
  });

  it("pseudo vérifié pendant la saisie : « Disponible » / « Ce pseudo n'est pas disponible » ; pris : refus avant la feuille", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const etat = () => document.querySelector("[data-field-status]")?.getAttribute("data-field-status") ?? null;
    try {
      await monter(Inscription);
      expect(etat()).toBe("vide");
      saisir("Pseudo", "Lea");
      // Anti-rebond : rond qui tourne, aucune requête avant 400 ms.
      expect(etat()).toBe("verif");
      expect(C.pseudoLibre).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(600);
      await attendre();
      expect(C.pseudoLibre).toHaveBeenCalledTimes(1);
      // Disponible : coche dans le champ, texte pour les lecteurs d'écran seulement.
      expect(etat()).toBe("ok");
      expect(document.querySelector("[data-dispo]")!.textContent).toBe("Disponible");
      expect(document.querySelector("[data-dispo]")!.classList.contains("sr-only")).toBe(true);
      expect(document.querySelector("[data-dispo]")!.getAttribute("role")).toBe("status");
      expect(champ("Pseudo").getAttribute("aria-invalid")).toBeNull();
      C.pseudoLibre.mockResolvedValue(false);
      saisir("Pseudo", "Zoe");
      await vi.advanceTimersByTimeAsync(600);
      await attendre();
      // Pris : croix dans le champ, raison visible et reliée au champ.
      expect(etat()).toBe("ko");
      expect(document.querySelector("[data-dispo]")!.textContent).toBe("");
      expect(erreurDe("Pseudo")).toBe("Ce pseudo n'est pas disponible");
      await presser("Créer avec une passkey");
      expect(C.creerPasskey).not.toHaveBeenCalled();
      expect(erreurDe("Pseudo")).toBe("Ce pseudo n'est pas disponible");
    } finally {
      vi.useRealTimers();
    }
  });

  // Audit visuel M1 : « a » ne dit « trop court » qu'une fois à l'écran, par la règle rouge.
  it("pseudo_court_une_seule_erreur", async () => {
    await monter(Inscription);
    saisir("Pseudo", "a");
    expect(document.querySelector("[data-regle=longueur]")!.getAttribute("data-etat")).toBe("ko");
    const err = document.querySelector("[data-pseudo-err]")!;
    expect(err.querySelector(".err-ic")).toBeNull();
    expect(err.querySelector(".sr-only")!.textContent).toBe("2\u202fcaractères au moins"); // lecteurs d'écran seulement
  });

  it("pseudo invalide : croix dans le champ, raison visible, aucune requête de disponibilité", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      C.verifierSaisie.mockResolvedValue({ pseudo: "pseudo_caracteres" });
      await monter(Inscription);
      saisir("Pseudo", "Léa !");
      await vi.advanceTimersByTimeAsync(600);
      await attendre();
      expect(document.querySelector("[data-field-status]")!.getAttribute("data-field-status")).toBe("ko");
      // La règle non tenue est barrée dans la liste reliée au champ, sans requête.
      expect(champ("Pseudo").getAttribute("aria-invalid")).toBe("true");
      expect(document.querySelector("[data-regle=lettres]")!.getAttribute("data-etat")).toBe("ko");
      expect(C.pseudoLibre).not.toHaveBeenCalled();
      await presser("Créer avec une passkey");
      expect(C.creerPasskey).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("le clic appelle creerPasskey sans autre requête ; clé, vérification d'un groupe, « Terminer »", async () => {
    await jusquALaCle();
    expect(C.creerPasskey).toHaveBeenCalledWith("Lea", "fr", "defaut");
    expect(C.preparerInscription).toHaveBeenCalledTimes(1);
    expect(texte()).toContain("Votre clé de récupération");
    // Audit visuel B3 : un seul paragraphe ; le reste, avertissement compris, dans le composant « i ».
    expect([...document.querySelectorAll("p.note")].filter((p) => !p.hasAttribute("data-attente")).map((p) => p.textContent)).toEqual(["Elle remplace vos passkeys si vous les perdez toutes. Sans elle ni passkey, le compte et son offre sont perdus."]);
    const info = document.querySelector("p.info-note")!;
    expect(info.textContent).toContain("Nous ne pouvons pas la retrouver");
    expect(info.querySelector("[data-pas-encore]")!.textContent!.replace(/\s+/g, " ")).toBe("Le compte n'existe qu'après « Terminer ».");
    expect([...document.querySelectorAll("[data-cle] .g")].map((g) => g.textContent)).toEqual(CLE.split("-"));
    expect(bouton("Copier")).toBeTruthy();
    expect(bouton("Télécharger (.txt)")).toBeTruthy();
    // « Copier » et « Télécharger » côte à côte sous la clé, même style (audit visuel B3).
    const champ = document.querySelector("[data-cle-champ]")!;
    expect(champ.querySelector("button")).toBeNull();
    expect(bouton("Copier").parentElement).toBe(bouton("Télécharger (.txt)").parentElement);
    expect(bouton("Copier").className).toBe(bouton("Télécharger (.txt)").className);
    expect(champ.compareDocumentPosition(bouton("Copier")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Demande du 25 novembre : « Je l'ai notée » grisé (aria-disabled, focalisable) tant que la clé
    // n'a été ni copiée ni téléchargée ; cliqué quand même : la raison (annoncée, à la place de la
    // ligne d'attente), focus sur « Copier ».
    const note = bouton("Je l'ai notée");
    expect(note.getAttribute("aria-disabled")).toBe("true");
    expect(note.disabled).toBe(false);
    const attente = document.querySelector("[data-attente]")!;
    expect(attente.textContent).toBe("« Je l'ai notée » s'active une fois la clé copiée ou téléchargée.");
    const annonces: string[] = [];
    const fin = onAnnounce((m) => annonces.push(m));
    await presser("Je l'ai notée");
    fin();
    expect(document.querySelector("#compte-titre")!.textContent).toBe("Votre clé de récupération"); // on reste sur la clé
    expect(attente.textContent).toBe("Copiez ou téléchargez d'abord votre clé : sans elle, le compte peut être perdu.");
    expect(annonces).toContain(attente.textContent);
    expect(document.activeElement).toBe(bouton("Copier"));
    // 8 décembre (propriétaire) : plus de « Je l'ai recopiée à la main ».
    expect(texte()).not.toContain("recopiée à la main");
    await presser("Télécharger (.txt)");
    expect(bouton("Je l'ai notée").getAttribute("aria-disabled")).toBeNull();
    // La phrase d'attente garde sa place (la carte ne change pas de taille), masquée et non annoncée.
    expect(document.querySelector("[data-attente]")!.classList.contains("cache")).toBe(true);
    expect(document.querySelector("[data-attente]")!.getAttribute("aria-hidden")).toBe("true");
    await presser("Je l'ai notée");
    expect(texte()).toContain("Vérification");
    saisir(LG, "cd35");
    await presser("Terminer");
    expect(erreurDe(LG)).toBe("Ce groupe ne correspond pas. Revoyez la clé.");
    expect(C.terminerInscription).not.toHaveBeenCalled();
    // COMPTE-19 (6 décembre) : après « Revoir la clé », le même groupe est redemandé.
    C.groupeAVerifier.mockReturnValue(5);
    await presser("Revoir la clé");
    expect(texte()).toContain("Votre clé de récupération");
    expect(bouton("Je l'ai notée").getAttribute("aria-disabled")).toBeNull(); // déjà téléchargée : reste active
    await presser("Je l'ai notée");
    expect(texte()).toContain("Tapez le groupe n° 2");
    saisir(LG, "cd34");
    await presser("Terminer");
    expect(C.terminerInscription).toHaveBeenCalledWith(); // session toujours gardée (D42-65)
    expect(texte()).toContain("Compte créé.");
    expect(texte()).not.toMatch(/Rester connecté|sur cette page seulement/);
    // Écran final (D42-65) : sans barre d'étapes, centré ; connecté sur cet appareil ;
    // « Continuer » mène aux Discussions (sans salons, comme ici : la page d'envoi).
    expect(document.querySelector("[data-etapes]")).toBeNull();
    expect(document.querySelector("[data-fin-inscription]")).not.toBeNull();
    expect(document.querySelector("[data-session-note]")!.textContent).toBe("Vous êtes connecté sur cet appareil.");
    // « Continuer » : arrivee(), router.test.ts ; boutons de la carte de message commune (.act).
    expect(document.querySelector("[data-fin-inscription] .act")!.textContent).toContain("Continuer");
  });

  // Demande du propriétaire (8 décembre) : « Compte créé » part seul après 2 s vers la même suite
  // que « Continuer » (les Discussions, décision du 17 décembre ; ici, sans salons, la page d'envoi),
  // sauf geste attendu ou note à lire.
  it("« Compte créé » : départ seul après 2 s vers l'écran d'arrivée", async () => {
    await jusquALaCle();
    await noterCle();
    saisir(LG, "CD34");
    await presser("Terminer");
    expect(texte()).toContain("Compte créé.");
    await new Promise((r) => setTimeout(r, 1500));
    expect(N.navigate).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(N.navigate).toHaveBeenCalledWith("/send", { replace: true }), { timeout: 2000 });
    expect(N.navigate).toHaveBeenCalledTimes(1);
  });

  it("« Compte créé » avec une note à lire (clé gardée sur l'appareil) : reste affiché", async () => {
    C.terminerInscription.mockImplementation(async () => void (account.cleLocale = true));
    await jusquALaCle();
    await noterCle();
    saisir(LG, "CD34");
    await presser("Terminer");
    expect(texte()).toContain("Compte créé.");
    await new Promise((r) => setTimeout(r, 2500));
    expect(N.navigate).not.toHaveBeenCalled();
    expect(bouton("Continuer")).toBeTruthy();
  });

  it("deuxième confirmation quand le gestionnaire annonce PRF sans le rendre", async () => {
    C.creerPasskey.mockResolvedValue("second");
    C.deuxiemeGeste.mockResolvedValue(true);
    await jusquALaCle();
    expect(texte()).toContain("Une deuxième confirmation est nécessaire pour chiffrer vos données.");
    await presser("Confirmer");
    expect(C.deuxiemeGeste).toHaveBeenCalled();
    expect(texte()).toContain("Votre clé de récupération");
  });

  it("feuille de passkey annulée : aucun message, on reste sur l'écran 1", async () => {
    C.creerPasskey.mockRejectedValue(new Error("annule"));
    await jusquALaCle();
    expect(document.querySelector("[role=alert], .banner")).toBeNull();
    expect(bouton("Créer avec une passkey")).toBeTruthy();
  });

  it("étape échue à « Terminer » : la passkey est signalée ; sans l'API, l'écran dit de la supprimer", async () => {
    C.terminerInscription.mockRejectedValue(new CompteError(404, "not_found"));
    C.abandonnerInscription.mockResolvedValue(false);
    await jusquALaCle();
    await noterCle();
    saisir(LG, "CD34");
    await presser("Terminer");
    expect(C.abandonnerInscription).toHaveBeenCalled();
    expect(texte()).toContain("La vérification a expiré. Recommencez.");
    expect(texte()).toContain("Vous pouvez supprimer la passkey « Lea » de votre gestionnaire.");
    await presser("Recommencer");
    expect(C.preparerInscription).toHaveBeenCalledTimes(2);
  });

  it("page quittée après la création de la passkey : le gestionnaire est prié de l'oublier", async () => {
    await jusquALaCle();
    demonter();
    await attendre();
    expect(C.abandonnerInscription).toHaveBeenCalled();
  });

  it("clé montrée, compte pas encore créé : la sortie demande confirmation", async () => {
    const question = vi.fn((_: string) => false);
    vi.stubGlobal("confirm", question);
    await monter(Inscription);
    expect(leaveGuard!.demander()).toBe(true);
    demonter();
    await jusquALaCle();
    expect(leaveGuard!.demander()).toBe(false);
    expect(question.mock.calls.map(([q]) => q)).toEqual([expect.stringContaining("Votre compte n'est pas encore créé")]);
    vi.unstubAllGlobals();
  });

  it("coupure pendant la préparation : le bandeau part dès que l'essai suivant réussit", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      C.preparerInscription.mockRejectedValueOnce(new Error("reseau"));
      C.inscriptionPrete.mockReturnValue(false);
      await monter(Inscription);
      expect(document.querySelector(".banner")).toBeTruthy();
      await vi.advanceTimersByTimeAsync(15_000);
      await attendre();
      expect(C.preparerInscription).toHaveBeenCalledTimes(2);
      expect(document.querySelector(".banner")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  // Décision du propriétaire du 6 décembre (n° 15 ; COMPTE-6) : connecté, on propose d'abord de se
  // déconnecter ; aucun formulaire, le compte ouvert n'est pas remplacé en silence.
  it("déjà connecté : « Se déconnecter pour créer un autre compte ? », sans formulaire", async () => {
    const avant = { etat: account.etat, profil: account.profil };
    account.etat = "ouvert";
    account.profil = { pseudo: "Un501932" } as typeof account.profil;
    try {
      await monter(Inscription);
      expect(texte()).toContain("Vous êtes connecté en Un501932. Se déconnecter pour créer un autre compte ?");
      expect(document.querySelector("[data-deja-connecte]")).toBeTruthy();
      expect(document.querySelector("form")).toBeNull();
      expect(texte()).toContain("Revenir à mon compte");
      // Rien n'est préparé pour rien ; la préparation part après la déconnexion.
      expect(C.preparerInscription).not.toHaveBeenCalled();
      account.etat = "absent";
      await attendre();
      expect(C.preparerInscription).toHaveBeenCalledTimes(1);
    } finally {
      account.etat = avant.etat;
      account.profil = avant.profil;
    }
  });

  // COMPTE-13 (6 décembre) : limite des comptes de la connexion, bandeau seul, sans formulaire.
  it("limite de comptes atteinte : bandeau avec l'heure, plus de formulaire ni de bouton", async () => {
    C.preparerInscription.mockRejectedValue(new CompteError(429, "limit", { retryAfterS: 3600 }));
    await monter(Inscription);
    expect(texte()).toContain("Trop de comptes créés depuis cette connexion");
    expect(document.querySelector("form")).toBeNull();
    expect(document.querySelector("[data-inscription-limite] a[data-have]")).toBeTruthy();
  });

  // « À vérifier » de l'audit visuel : le délai est celui du serveur, tel quel, et la préparation
  // n'est pas réessayée avant (sinon chaque essai, preuve anti-robot comprise, use la limite).
  it("meme_delai_telephone_et_ordinateur", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const vus: string[] = [];
      for (const a of ["telephone", "ordinateur"] as const) {
        appareil(a);
        C.preparerInscription.mockReset();
        C.inscriptionPrete.mockReturnValue(false);
        C.preparerInscription.mockRejectedValue(new CompteError(429, "limit", { retryAfterS: 8460 }));
        await monter(Inscription);
        const bandeau = document.querySelector("[role=alert]")!.textContent!;
        expect(bandeau).toContain("Réessayez dans 2\u202fh\u202f21");
        vus.push(bandeau);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(C.preparerInscription).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(8460_000);
        expect(C.preparerInscription).toHaveBeenCalledTimes(2);
        demonter();
      }
      expect(vus[0]).toBe(vus[1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("navigateur sans passkeys : message de la conception §9, aucune cérémonie", async () => {
    C.passkeysDisponibles.mockReturnValue(false);
    await monter(Inscription);
    expect(texte()).toContain("Ce navigateur ne gère pas les passkeys. Les partages marchent sans compte");
    expect(C.preparerInscription).not.toHaveBeenCalled();
  });
});

// Décision du 25 novembre (conception §18) et D42-59 (2 décembre) : sur ordinateur, la passkey est
// TOUJOURS créée sur le téléphone (QR du navigateur) ; plus de « Créer avec cet ordinateur » ; si le
// navigateur l'a quand même gardée sur l'ordinateur, « Ajouter mon téléphone » est proposé à la fin.
describe("inscription sur ordinateur", () => {
  beforeEach(() => appareil("ordinateur"));

  async function terminer() {
    await noterCle();
    saisir(LG, "CD34");
    await presser("Terminer");
  }

  it("écran : « Créer avec mon téléphone » (parcours hybride), consigne du QR mise en avant, Bluetooth expliqué, aucun repli « cet ordinateur »", async () => {
    await monter(Inscription);
    // Encadré court (D42-65) : deux étapes numérotées (liste ordonnée) ; plus de titre, il redisait le
    // bouton ; l'autre chemin sans Bluetooth dans la note « i » (audit visuel B2).
    expect(document.querySelector("[data-indice-titre]")).toBeNull();
    expect([...document.querySelectorAll("[data-indice-etapes] li")].map((l) => l.textContent!.replace(/\s+/g, " ").trim())).toEqual(["1Scannez le QR code qui va s'afficher", "2Confirmez sur votre téléphone"]);
    const note = document.querySelector("[data-indice-note]")!;
    expect(note.textContent).toBe("Bluetooth activé sur les deux appareils. Sinon, créez le compte depuis votre téléphone.");
    expect(note.classList.contains("info-note")).toBe(true);
    expect(() => bouton("Créer avec une passkey")).toThrow();
    expect(() => bouton("Créer avec cet ordinateur")).toThrow();
    expect(document.querySelector("[data-autre]")).toBeNull();
    expect(C.parcoursRetenu).not.toHaveBeenCalled();
    saisir("Pseudo", "Lea");
    await presser("Créer avec mon téléphone");
    expect(C.creerPasskey).toHaveBeenLastCalledWith("Lea", "fr", "hybride");
    expect(C.preparerInscription).toHaveBeenCalledTimes(1); // aucune requête de plus avant la cérémonie
  });

  it("passkey gardée sur l'ordinateur malgré la demande (navigateur) : à la fin, « Ajouter mon téléphone » (ajout standard par le QR)", async () => {
    C.passkeyCreee.mockReturnValue("ici");
    await monter(Inscription);
    saisir("Pseudo", "Lea");
    await presser("Créer avec mon téléphone");
    expect(C.creerPasskey).toHaveBeenLastCalledWith("Lea", "fr", "hybride");
    await terminer();
    expect(texte()).toContain("Compte créé.");
    expect(C.preparerAjout).toHaveBeenCalledTimes(1);
    expect(texte()).toContain("Votre passkey est gardée sur cet ordinateur.");
    expect(bouton("Plus tard")).toBeTruthy();
    // Geste attendu (« Ajouter mon téléphone ») : aucun départ seul.
    await new Promise((r) => setTimeout(r, 2500));
    expect(N.navigate).not.toHaveBeenCalled();
    await presser("Ajouter mon téléphone");
    expect(C.ajouterPasskey).toHaveBeenCalledWith("Téléphone", "hybride");
    expect(texte()).toContain("Téléphone ajouté.");
    expect(bouton("Continuer")).toBeTruthy();
  });

  it("téléphone ajouté sans sortie PRF : message honnête (clé de récupération une fois sur le téléphone)", async () => {
    C.ajouterPasskey.mockResolvedValue("sans_prf");
    C.passkeyCreee.mockReturnValue("ici");
    await jusquALaCle("Créer avec mon téléphone");
    await terminer();
    await presser("Ajouter mon téléphone");
    expect(texte()).toContain("Votre téléphone n'a pas transmis de quoi ouvrir vos données. Sur le téléphone, votre clé de récupération sera demandée une fois");
  });

  it("passkey créée sur le téléphone : aucune offre ; sans PRF, le message dit où la clé sert", async () => {
    C.passkeyCreee.mockReturnValue("telephone");
    C.terminerInscription.mockImplementation(async () => void (account.cleLocale = true));
    await jusquALaCle("Créer avec mon téléphone");
    await terminer();
    expect(C.preparerAjout).not.toHaveBeenCalled();
    expect(() => bouton("Ajouter mon téléphone")).toThrow();
    expect(texte()).toContain("Sur cet ordinateur, elles s'ouvrent grâce à une clé gardée ici. Sur le téléphone, votre clé de récupération sera demandée une fois.");
  });

  it("session plus récente à la fin : pas d'offre (elle reste dans Paramètres → Passkeys)", async () => {
    C.preparerAjout.mockResolvedValue("recent");
    C.passkeyCreee.mockReturnValue("ici");
    await jusquALaCle("Créer avec mon téléphone");
    await terminer();
    expect(() => bouton("Ajouter mon téléphone")).toThrow();
    expect(bouton("Continuer")).toBeTruthy();
  });
});

// Décision du 26 novembre : anti-robot invisible ; un clic avant la fin de la préparation ne lance
// aucune cérémonie (Safari refuserait une feuille ouverte après une attente) et le dit.
describe("anti-robot de l'inscription", () => {
  it("clic avant la fin : « Vérification en cours… », aucune feuille ; prête : annoncé, le clic suivant crée", async () => {
    const annonces: string[] = [];
    const stop = onAnnounce((x) => annonces.push(x));
    let finir!: () => void;
    C.preparerInscription.mockReturnValue(new Promise<void>((r) => (finir = r)));
    C.inscriptionPrete.mockReturnValue(false);
    await monter(Inscription);
    // Rien de visible avant le clic : le bouton garde son texte.
    expect(bouton("Créer avec une passkey").disabled).toBe(false);
    expect(texte()).not.toContain("Vérification en cours");
    saisir("Pseudo", "Lea");
    await presser("Créer avec une passkey");
    expect(C.creerPasskey).not.toHaveBeenCalled();
    expect(bouton("Vérification en cours…").getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector("[data-attente-preuve]")!.getAttribute("role")).toBe("status");
    C.inscriptionPrete.mockReturnValue(true);
    finir();
    await attendre();
    expect(texte()).not.toContain("Vérification en cours");
    await vi.waitFor(() => expect(annonces).toContain("Vérification terminée. Appuyez de nouveau sur le bouton."), { timeout: 5000 });
    stop();
    await presser("Créer avec une passkey");
    expect(C.creerPasskey).toHaveBeenCalledWith("Lea", "fr", "defaut");
  });
});

// D42-59 : un « cet ordinateur » retenu (écrit avant le 2 décembre, ou par une connexion avec une
// passkey d'ordinateur) ne change rien à l'inscription : toujours le téléphone.
describe("inscription sur ordinateur : chemin retenu ignoré", () => {
  beforeEach(() => appareil("ordinateur"));

  it("« cet ordinateur » retenu : toujours « Créer avec mon téléphone », QR expliqué", async () => {
    C.parcoursRetenu.mockResolvedValue("local");
    await monter(Inscription);
    await attendre();
    expect(texte()).toContain("Scannez le QR code qui va s'afficher");
    expect(bouton("Créer avec mon téléphone").getAttribute("type")).toBe("submit");
    expect(() => bouton("Créer avec cet ordinateur")).toThrow();
    saisir("Pseudo", "Lea");
    await presser("Créer avec mon téléphone");
    expect(C.creerPasskey).toHaveBeenLastCalledWith("Lea", "fr", "hybride");
  });
});
