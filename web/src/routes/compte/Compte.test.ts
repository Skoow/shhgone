// @vitest-environment happy-dom
// Page Compte (/account ; conception du compte par passkey §3.5 à §3.8) avec le vrai module de compte, contre un faux
// serveur et un faux authentificateur (passkey.test-helper.ts) : ce que la personne voit et peut faire, dans chaque cas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compteDeLApp, ecrireParLApp, FauxAuthentificateur, fauxServeur, rnd } from "../../account/passkey.test-helper";
import { configurerNavigateur } from "../../account/webauthn";
import { b64u } from "../../engine/pure";
import { setLang } from "../../i18n/i18n.svelte";
import { fakeIndexedDB } from "../../storage/fake-idb.test-helper";
import { appareil, attendre, demonter, erreurDe, monter, presser, PREUVE, saisir } from "./pages.test-helper";

vi.mock("../../ui/motion", async (orig) => ({ ...(await orig<object>()), reducedMotion: () => true }));
vi.mock("../../engine/source", async () => {
  const { readFile } = await import("node:fs/promises");
  return { wasmBytes: async () => new Uint8Array(await readFile("src/engine/pkg/shhdrop_wasm_bg.wasm")).buffer };
});
vi.mock("./preuve", () => ({ preparerPreuve: () => undefined, preuvePrete: () => true, obtenirPreuve: async () => PREUVE }));
const C = await import("../../account/session.svelte");
const { account } = C;
const { default: Compte } = await import("./Compte.svelte");
const { default: Recuperation } = await import("./Recuperation.svelte");
const { dire } = await import("./message.svelte");

const texte = () => document.body.textContent!.replace(/\s+/g, " ");
const el = (s: string) => document.querySelector<HTMLElement>(s);
const clic = async (s: string) => {
  const e = el(s);
  if (!e) throw new Error(`${s} absent : ${texte()}`);
  e.click();
  await attendre();
};
const preuve = async () => PREUVE;
let srv: ReturnType<typeof fauxServeur>;
let auth: FauxAuthentificateur;
let cle: string;
let maintenant: number;
const compte = () => [...srv.comptes.values()][0]!;
const envois = (r: string) => srv.requetes.filter((x) => x.path === `/api/account/${r}`);

beforeEach(async () => {
  setLang("fr");
  appareil("telephone");
  srv = fauxServeur();
  auth = new FauxAuthentificateur({ prf: "creation" });
  maintenant = Date.UTC(2026, 11, 30, 12);
  const idb = fakeIndexedDB();
  C.configurerCompte({ net: { origin: "https://shh.test", fetch: srv.fetch }, idb: () => idb, agent: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", rpId: () => "shh.test", maintenant: () => maintenant });
  configurerNavigateur(() => auth.navigateur([]));
  cle = await compteDeLApp(srv, "Lea");
  srv.reglages.telephone = { depuis: "2026-11", passkey: compte().passkeys[0]!.credId };
});
afterEach(async () => {
  demonter();
  await C.seDeconnecter();
  account.supprime = false;
  account.sessionFermee = false;
  dire("");
  configurerNavigateur(null);
  vi.useRealTimers();
});

/** Le téléphone, tel que l'app le déclare ; sa passkey : la première du compte. */
const declarer = async (o: object = {}) => ecrireParLApp(compte(), { telephone: { marque: "Google", modele: "Pixel 9", systeme: "Android 16", app: "1.2.0", vu: new Date(maintenant).toISOString().slice(0, 16) + "Z", ...o } });
async function parPasskey() {
  await C.preparerConnexion();
  await C.seConnecter("defaut", preuve);
  await monter(Compte);
}
async function parCle() {
  await C.ouvrirAvecCle(cle, preuve);
  await monter(Compte);
}
/** Passkey de plus, posée au serveur comme par un autre appareil. */
const autrePasskey = () => void compte().passkeys.push({ credId: b64u(rnd(16)), userHandle: "", envs: [], etiquette: "", be: true });
const taperCle = async (v = cle) => {
  saisir("Clé de récupération", v);
  await presser("Confirmer avec ma clé");
};

describe("profil", () => {
  it("nom, date ; rien à modifier ici : ni champ, ni crayon, ni photo à choisir", async () => {
    await parPasskey();
    expect(el("[data-pseudo-lu]")!.textContent).toBe("Lea");
    expect(el("[data-membre-depuis]")!.textContent).toBe("Membre depuis le 14 novembre 2026");
    expect(document.querySelectorAll("input, [data-profil] button")).toHaveLength(0);
  });

  it("nom changé dans l'app pendant que la page est ouverte : affiché seul", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await parPasskey();
    await ecrireParLApp(compte(), { pseudo: "Zoe" });
    vi.advanceTimersByTime(20_000);
    await attendre();
    expect(el("[data-pseudo-lu]")!.textContent).toBe("Zoe");
  });
});

describe("« Ton téléphone »", () => {
  it("marque et modèle, versions, dernière connexion ; rien de déclaré : « Téléphone »", async () => {
    await parPasskey();
    expect(el("[data-telephone-nom]")!.textContent).toBe("Téléphone");
    expect(el("[data-telephone-versions]")).toBeNull();
    await declarer();
    demonter();
    await monter(Compte);
    expect(el("[data-telephone-nom]")!.textContent).toBe("Google Pixel 9");
    expect(el("[data-telephone-versions]")!.textContent).toBe("Android 16 · Shhgone 1.2.0");
    expect(el("[data-telephone-vu]")!.textContent).toMatch(/^Dernière connexion\s: .+ à \d{1,2}:\d\d$/u);
    expect(el("[data-telephone-etat]")!.textContent).toContain("Connecté depuis novembre 2026");
  });

  it("champs hostiles : du texte, jamais du balisage ; un champ faux est ignoré", async () => {
    await declarer({ marque: "<img src=x onerror=alert(1)>", modele: "a".repeat(61) });
    await parPasskey();
    expect(el("[data-telephone-nom]")!.textContent).toBe("<img src=x onerror=alert(1)>");
    expect(el("[data-telephone] img")).toBeNull();
  });

  it("déconnecter, attente du téléphone : annoncée, demandée, annulée ; acceptée, l'écran le dit seul", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    srv.reglages.attend = true;
    await parPasskey();
    await clic("[data-telephone-fermer]");
    expect(el("[data-attend]")!.textContent).toContain("c'est fait dans 24");
    await clic("[data-telephone-confirmer]");
    expect(el("[data-demande]")!.textContent).toContain("Déconnexion du téléphone");
    expect(envois("phone/close")).toHaveLength(0);
    expect(el("dialog[open]")).toBeNull();
    await clic("[data-demande-annuler]");
    expect(el("[data-demande]")).toBeNull();
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-confirmer]");
    srv.reglages.demande = srv.reglages.telephone = null;
    srv.reglages.attend = false;
    vi.advanceTimersByTime(5000);
    await attendre();
    expect(el("[data-telephone-etat]")!.textContent).toContain("Aucun téléphone connecté");
    expect(el("[data-telephone] [data-allure]"), "pas de téléphone dessiné quand il n'y en a pas").toBeNull();
    expect(el("[data-telephone]")!.textContent).not.toContain("Ton téléphone");
    expect(el("[data-message]")!.textContent).toBe("Téléphone déconnecté.");
  });

  it("demande annulée ailleurs : dite ; faite, ou accord déjà utilisé : rien de tel", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    srv.reglages.attend = true;
    autrePasskey();
    await parPasskey();
    const disparue = async (demande: { geste: string; accord: boolean; passkey: string }, avant = () => {}) => {
      dire("");
      srv.reglages.demande = { fin: 1_798_000_020, ...demande };
      vi.advanceTimersByTime(20_000);
      await attendre();
      expect(el("[data-demande]")).not.toBeNull();
      avant();
      srv.reglages.demande = null;
      vi.advanceTimersByTime(20_000);
      await attendre();
      expect(el("[data-demande]")).toBeNull();
      return el("[data-message]")?.textContent ?? "";
    };
    expect(await disparue({ geste: "code", accord: false, passkey: "" })).toBe("Demande annulée.");
    expect(await disparue({ geste: "code", accord: true, passkey: "" })).toBe("");
    const visee = compte().passkeys[1]!.credId;
    expect(await disparue({ geste: "passkey_retrait", accord: false, passkey: visee }, () => void compte().passkeys.pop())).toBe("");
  });

  it("« Ne pas attendre » : la clé en plus de la passkey ; fausse, dite sous le champ ; puis « Continuer »", async () => {
    srv.reglages.attend = true;
    await parPasskey();
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-confirmer]");
    await clic("[data-demande-vite]");
    await taperCle("AAAA");
    expect(erreurDe("Clé de récupération")).toContain("Il manque");
    await taperCle();
    expect(el('[data-demande="prete"]')).not.toBeNull();
    await clic("[data-demande-faire]");
    expect(el("[data-message]")!.textContent).toBe("Téléphone déconnecté.");
  });

  it("vendu : déconnecté sans sa passkey ; elle se retire ensuite d'ici, avec la clé puisque c'est la seule", async () => {
    await declarer();
    await parPasskey();
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-confirmer]");
    expect(el("[data-telephone-reste]")!.textContent).toMatch(/ouvre encore ton compte.*C'est la seule/u);
    await clic("[data-telephone-reste-retirer]");
    expect(texte()).toContain("ta clé de récupération est demandée");
    await taperCle();
    expect(compte().passkeys).toHaveLength(0);
    expect(el("[data-telephone-reste]")).toBeNull();
    expect(el("[data-passkeys-aucune]")!.textContent).toContain("seule ta clé de récupération ouvre ce compte");
  });

  it("volé : sa passkey retirée du même geste ; app qui ne la déclare pas : le serveur demande la clé", async () => {
    await parPasskey();
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-passkey]");
    await clic("[data-telephone-confirmer]");
    await taperCle();
    expect(envois("phone/close").at(-1)!.body).toEqual({ passkey: true });
    expect(compte().passkeys).toHaveLength(0);
    expect(el("[data-message]")!.textContent).toBe("Téléphone déconnecté, passkey retirée.");
  });

  it("code : 10 min depuis qu'il est reçu, quelle que soit l'heure de l'appareil", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date", "performance"], now: 1_600_000_000_000 });
    await parPasskey();
    await clic("[data-telephone-connecter]");
    expect(el('[role="timer"]')!.textContent).toBe("10:00");
    vi.setSystemTime(1_900_000_000_000);
    vi.advanceTimersByTime(60_000);
    await attendre();
    expect(el('[role="timer"]')!.textContent).toBe("9:00");
    vi.advanceTimersByTime(539_000);
    await attendre();
    expect(el('[role="timer"]')!.textContent).toBe("0:01");
    vi.advanceTimersByTime(1000);
    await attendre();
    expect(el("[data-telephone-code]")).toBeNull();
  });

  it("code : affiché, puis fermé dès que le téléphone entre", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    srv.reglages.telephone = null;
    await parPasskey();
    await clic("[data-telephone-connecter]");
    expect(el("[data-telephone-code]")!.textContent).toMatch(/^0123\s4567$/u);
    srv.reglages.telephone = { depuis: "2026-12", passkey: "" };
    vi.advanceTimersByTime(5000);
    await attendre();
    expect(el("[data-telephone-code]")).toBeNull();
    expect(el("[data-message]")!.textContent).toBe("Téléphone connecté.");
  });

  it("session de l'app fermée : le téléphone reste celui du compte, et se déconnecte", async () => {
    srv.reglages.telephone = { depuis: null, passkey: "" };
    await declarer();
    await parPasskey();
    expect(el("[data-telephone-nom]")!.textContent).toBe("Google Pixel 9");
    expect(el("[data-telephone-etat]")!.textContent).toContain("Session fermée");
    await clic("[data-telephone-fermer]");
    expect(el("[data-telephone-passkey]")).toBeNull();
    await clic("[data-telephone-confirmer]");
    expect(el("[data-telephone-etat]")!.textContent).toContain("Aucun téléphone connecté");
  });

  it("refus du téléphone : la session se ferme, avec la raison", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    srv.reglages.attend = true;
    await parPasskey();
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-confirmer]");
    srv.fermer("refus");
    vi.advanceTimersByTime(5000);
    await attendre();
    expect([account.etat, account.sessionFermee]).toEqual(["absent", "refus"]);
  });
});

describe("confirmation", () => {
  it("session ancienne : la passkey dans le même clic ; annulée : la fenêtre propose la clé ; fermée : rien n'est fait", async () => {
    await parPasskey();
    maintenant += 300_000;
    srv.vieillir();
    await clic("[data-telephone-connecter]");
    expect(el("[data-telephone-code]")).not.toBeNull();
    maintenant += 300_000;
    srv.vieillir();
    const nav = auth.navigateur([]);
    const refus = async () => Promise.reject(new DOMException("", "NotAllowedError"));
    configurerNavigateur(() => ({ ...nav, credentials: { ...nav.credentials!, get: refus } }));
    await clic("[data-telephone-fermer]");
    await clic("[data-telephone-confirmer]");
    expect(el("[data-preuve]")).not.toBeNull();
    [...document.querySelectorAll<HTMLElement>('[aria-label="Fermer"]')].at(-1)!.click();
    await attendre();
    expect(el("[data-preuve]")).toBeNull();
    expect(envois("phone/close")).toHaveLength(0);
    await clic("[data-telephone-confirmer]");
    await taperCle();
    expect(envois("phone/close")).toHaveLength(1);
  });

  it("session par la clé, rechargée (ordinateur sans la passkey) : la fenêtre s'ouvre, aucune passkey demandée d'office", async () => {
    await parCle();
    maintenant += 300_000;
    srv.vieillir();
    await clic("[data-telephone-connecter]");
    expect(el('[data-preuve="une"]')).not.toBeNull();
    expect(el("[data-preuve-passkey]")).not.toBeNull();
    await taperCle();
    expect(el("[data-telephone-code]")).not.toBeNull();
  });
});

describe("passkeys", () => {
  it("fiche : nom changé ; retirer, avec confirmation ; celle d'ici marquée", async () => {
    autrePasskey();
    await parPasskey();
    expect(document.querySelectorAll("[data-passkeys] > li")).toHaveLength(2);
    expect(el("[data-passkeys] > li")!.textContent).toContain("Utilisée ici");
    await clic("[data-passkeys] button");
    saisir("Nom de la passkey", "Mon Pixel");
    await presser("Enregistrer");
    expect(el("[data-passkeys] > li")!.textContent).toContain("Mon Pixel");
    await clic("[data-passkeys] li:last-child button");
    await clic("[data-passkey-retirer]");
    expect(compte().passkeys).toHaveLength(2);
    await clic("[data-passkey-retirer-oui]");
    expect(compte().passkeys).toHaveLength(1);
    expect(el("dialog[open]")).toBeNull();
  });

  it("la seule : dit que seule la clé ouvrira le compte, la clé est exigée", async () => {
    await parPasskey();
    await clic("[data-passkeys] button");
    await clic("[data-passkey-retirer]");
    expect(texte()).toContain("est ta seule passkey");
    await clic("[data-passkey-retirer-oui]");
    expect(el('[data-preuve="cle"]')).not.toBeNull();
    expect(el("[data-preuve-passkey]")).toBeNull();
    expect(compte().passkeys).toHaveLength(1);
    await taperCle();
    expect(compte().passkeys).toHaveLength(0);
  });

  it("ajouter : après la preuve, la cérémonie est chargée avant le clic qui crée ; refus du navigateur : on recommence", async () => {
    auth = new FauxAuthentificateur({ prf: "creation" });
    await parCle();
    await clic("[data-passkey-ajouter]");
    expect(envois("passkeys/begin")).toHaveLength(1);
    const n = srv.requetes.length;
    const nav = auth.navigateur([]);
    configurerNavigateur(() => ({ ...nav, credentials: { ...nav.credentials!, create: async () => (expect(srv.requetes).toHaveLength(n), Promise.reject(new DOMException("", "NotAllowedError"))) } }));
    await presser("Créer la passkey");
    expect(envois("passkeys/begin")).toHaveLength(2);
    configurerNavigateur(() => nav);
    await presser("Créer la passkey");
    expect(compte().passkeys).toHaveLength(2);
    expect(el("[data-message]")!.textContent).toBe("Passkey ajoutée.");
  });

  it("ajouter, preuve trop vieille au moment de créer : redemandée avant que l'appareil crée la passkey", async () => {
    auth = new FauxAuthentificateur({ prf: "creation" });
    await parCle();
    await clic("[data-passkey-ajouter]");
    maintenant += 300_000;
    srv.vieillir();
    await presser("Créer la passkey");
    expect(auth.passkeys).toHaveLength(0);
    await taperCle();
    expect(auth.passkeys).toHaveLength(1);
    expect(compte().passkeys).toHaveLength(2);
    expect(el("[data-message]")!.textContent).toBe("Passkey ajoutée.");
  });

  it("récupération : passkey créée plus de 5 min après la clé : la clé est redemandée, puis la passkey est ajoutée", async () => {
    auth = new FauxAuthentificateur({ prf: "creation" });
    await monter(Recuperation);
    saisir("Clé de récupération", cle);
    await presser("Ouvrir");
    maintenant += 300_000;
    srv.vieillir();
    await presser("Créer la passkey");
    expect(auth.passkeys).toHaveLength(0);
    await taperCle();
    expect(compte().passkeys).toHaveLength(2);
    expect(texte()).toContain("Passkey ajoutée.");
  });

  it("récupération, geste annulé avec une preuve trop vieille : rien ne s'ouvre, le bouton reste prêt", async () => {
    auth = new FauxAuthentificateur({ prf: "creation" });
    await monter(Recuperation);
    saisir("Clé de récupération", cle);
    await presser("Ouvrir");
    const nav = auth.navigateur([]);
    configurerNavigateur(() => ({ ...nav, credentials: { ...nav.credentials!, create: async () => ((maintenant += 300_000), srv.vieillir(), Promise.reject(new DOMException("", "NotAllowedError"))) } }));
    await presser("Créer la passkey");
    expect(el("[data-preuve]")).toBeNull();
    expect(el("[role=alert]")).toBeNull();
    configurerNavigateur(() => nav);
    await presser("Créer la passkey");
    await taperCle();
    expect(texte()).toContain("Passkey ajoutée.");
  });

  it("ajout et retrait qui attendent : la demande, puis « Continuer » finit le geste une fois accordé", async () => {
    autrePasskey();
    srv.reglages.attend = true;
    await parPasskey();
    await clic("[data-passkeys] li:last-child button");
    await clic("[data-passkey-retirer]");
    await clic("[data-passkey-retirer-oui]");
    expect(el("[data-demande]")!.textContent).toContain("Retrait d'une passkey");
    expect(el("[data-demande-passkey]")!.textContent).toBe("Passkey sans nom");
    demonter(); // rechargée : la demande dit elle-même laquelle retirer
    await monter(Compte);
    srv.reglages.demande = { ...srv.reglages.demande, accord: true };
    await C.etatCompte();
    await attendre();
    await clic("[data-demande-faire]");
    expect(compte().passkeys).toHaveLength(1);
  });
});

describe("clé de récupération", () => {
  it("vérifiée sur l'appareil ; une autre : dite sous le champ", async () => {
    await parPasskey();
    await clic('[data-ouvre="cle"]');
    await presser("Vérifier ma clé");
    saisir("Clé de récupération", (cle[0] === "A" ? "B" : "A") + cle.slice(1));
    await presser("Vérifier");
    expect(erreurDe("Clé de récupération")).not.toBe("");
    saisir("Clé de récupération", cle);
    await presser("Vérifier");
    expect(el("[data-cle-verifiee]")!.textContent).toMatch(/elle ouvre bien ton compte\.$/u);
    expect(srv.requetes.some((r) => r.brut.includes(cle.slice(0, 9)))).toBe(false);
  });

  it("nouvelle : montrée, un groupe retapé, l'ancienne ne sert plus ; quitter avant la fin demande confirmation", async () => {
    await parCle();
    expect(el('[data-ouvre="cle"]')!.textContent).toContain("Déjà utilisée");
    await clic('[data-ouvre="cle"]');
    expect(texte()).not.toContain("Vérifier ma clé");
    await presser("Créer une nouvelle clé");
    const nouvelle = [...document.querySelectorAll("[data-cle] .g")].map((g) => g.textContent!);
    expect(nouvelle).toHaveLength(8);
    const refuser = vi.fn(() => false);
    window.confirm = refuser;
    await clic("[data-compte-retour]");
    expect(refuser).toHaveBeenCalledOnce();
    expect(el("[data-cle]")).not.toBeNull();
    await clic("[data-cle-telecharger]");
    await presser("Je l'ai notée");
    const label = [...document.querySelectorAll("label")].map((l) => l.textContent!.trim()).find((x) => x.startsWith("Tape le groupe"))!;
    saisir(label, nouvelle[Number(/(\d)/.exec(label)![1]) - 1]!);
    const avant = compte().vR;
    await presser("Enregistrer la nouvelle clé");
    expect(compte().vR).not.toBe(avant);
    await clic("[data-compte-retour]");
    expect(refuser).toHaveBeenCalledOnce();
    expect(el('[data-ouvre="cle"]')!.textContent).not.toContain("Déjà utilisée");
  });

  it("nouvelle, réponse perdue : garder les deux clés, jusqu'à ce qu'un nouvel essai le dise", async () => {
    await parCle();
    await clic('[data-ouvre="cle"]');
    await presser("Créer une nouvelle clé");
    const nouvelle = [...document.querySelectorAll("[data-cle] .g")].map((g) => g.textContent!);
    const lire = () => el("[data-pas-encore]")!.textContent;
    expect(lire()).toContain("L'ancienne clé sert encore");
    await clic("[data-cle-telecharger]");
    await presser("Je l'ai notée");
    const label = [...document.querySelectorAll("label")].map((l) => l.textContent!.trim()).find((x) => x.startsWith("Tape le groupe"))!;
    saisir(label, nouvelle[Number(/(\d)/.exec(label)![1]) - 1]!);
    let coupe = true;
    C.configurerCompte({ net: { origin: "https://shh.test", fetch: (async (u: string, i: RequestInit) => {
      const r = await srv.fetch(u, i);
      if (coupe && u.endsWith("recovery/renew")) throw new TypeError("coupure");
      return r;
    }) as never } });
    await presser("Enregistrer la nouvelle clé");
    const GARDER = /On ne sait pas si la nouvelle clé est enregistrée\s: garde les deux/u;
    expect(el('.err[role="alert"]')!.textContent).toMatch(GARDER);
    const quitter = vi.fn((_: string) => false);
    window.confirm = quitter as never;
    await clic("[data-compte-retour]");
    expect(quitter.mock.calls[0]![0]).toMatch(GARDER);
    await presser("Revoir la clé");
    expect(lire()).toMatch(GARDER);
    await presser("Je l'ai notée");
    saisir(label, nouvelle[Number(/(\d)/.exec(label)![1]) - 1]!);
    coupe = false;
    await presser("Enregistrer la nouvelle clé");
    expect(texte()).toContain("Nouvelle clé enregistrée.");
  });
});

const confirmerSuppression = async () => {
  const chiffres = el("[data-delete-chiffres]")!.getAttribute("data-delete-chiffres")!;
  saisir(`Pour confirmer, recopie ${chiffres}`, chiffres);
  await clic("[data-delete-confirm]");
};

describe("suppression", () => {
  it("rien ne part tant que les chiffres affichés ne sont pas recopiés", async () => {
    srv.reglages.telephone = null;
    await parPasskey();
    await clic("[data-supprimer-compte]");
    const bouton = () => el("[data-delete-confirm]") as HTMLButtonElement;
    const chiffres = el("[data-delete-chiffres]")!.getAttribute("data-delete-chiffres")!;
    expect(chiffres).toMatch(/^[1-9]\d{3}$/u);
    expect(bouton().disabled).toBe(true);
    saisir(`Pour confirmer, recopie ${chiffres}`, chiffres === "1234" ? "4321" : "1234");
    await attendre();
    expect(bouton().disabled).toBe(true);
    await clic("[data-delete-confirm]");
    expect(srv.comptes.size).toBe(1);
  });

  it("un geste de passkey à l'instant, puis l'écran de fin, qui reste", async () => {
    srv.reglages.telephone = null;
    await parPasskey();
    await clic("[data-supprimer-compte]");
    expect(texte()).not.toContain("30 jours");
    expect(texte()).toContain("Lus ou non");
    expect(envois("reauth/finish")).toHaveLength(0);
    await confirmerSuppression();
    expect(envois("reauth/finish")).toHaveLength(1);
    expect(srv.comptes.size).toBe(0);
    expect(texte()).toContain("Compte supprimé.");
    expect(el("[data-passkey-gestionnaire]")).not.toBeNull();
  });

  it("sans aucune passkey : la clé suffit", async () => {
    compte().passkeys = [];
    srv.reglages.telephone = null;
    await parCle();
    maintenant += 300_000;
    srv.vieillir();
    await clic("[data-supprimer-compte]");
    await confirmerSuppression();
    expect(el("[data-preuve-passkey]")).toBeNull();
    await taperCle();
    expect(srv.comptes.size).toBe(0);
    expect(el("[data-passkey-gestionnaire]")).toBeNull();
  });

  it("le téléphone doit accepter : la demande part, rien n'est supprimé", async () => {
    srv.reglages.attend = true;
    await parCle();
    await clic("[data-supprimer-compte]");
    await confirmerSuppression();
    expect(el("[data-demande]")!.textContent).toContain("Suppression du compte");
    expect(srv.comptes.size).toBe(1);
  });
});
