// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "./en";
import { fr } from "./fr";
import { formatDuration, plural } from "./format";
import * as i18n from "./i18n.svelte";
import { detectLang, getLang, setLang, t } from "./i18n.svelte";

const NNBSP = " ";

describe("dictionnaires", () => {
  it("mêmes clés en FR et EN, aucune valeur vide", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const [k, v] of Object.entries(fr)) expect(v.trim(), `fr ${k}`).not.toBe("");
    for (const [k, v] of Object.entries(en)) expect(v.trim(), `en ${k}`).not.toBe("");
  });

  it("aucune promesse plus forte que le modèle de menaces (spec §2, §18)", () => {
    // Le serveur voit l'adresse IP, les tailles et les heures ; un site piégé reste une limite assumée.
    const banned = [/100\s*%/u, /ne voit rien/iu, /can'?t see/iu, /ne peuvent les lire/iu, /ne lit rien/iu, /reads nothing/iu, /rien n'a été exposé/iu, /nothing was exposed/iu, /pour toujours/iu, /\bforever\b/iu, /nous ne pouvons rien lire/iu, /can'?t read anything/iu];
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d))
        for (const re of banned) expect(re.test(v), `${lang} ${k} : « ${v} » contient ${re}`).toBe(false);
  });

  it("aucun nom d'algorithme ni terme technique (UI §20.8)", () => {
    const technical = /argon|\baes\b|gcm|hkdf|hmac|sha-?\d|stream|webcrypto|libsodium|ml-?kem|x25519|\d[\s\u00a0\u202f]*bits?\b|entropie|entropy/iu;
    // Le motif lui-même : « bits » seulement après un nombre (l'anglais « a bit » reste permis).
    for (const bad of ["Argon2id", "AES-256", "SHA-256", "sha256", "HKDF", "STREAM", "ML-KEM", "52\u202fbits", "52 bits", "entropie"])
      expect(technical.test(bad), bad).toBe(true);
    for (const ok of ["a bit longer", "Préparation des clés", "chiffré de bout en bout"])
      expect(technical.test(ok), ok).toBe(false);
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d)) expect(technical.test(v), `${lang} ${k} : « ${v} »`).toBe(false);
  });

  it("titre de l'accueil", () => {
    expect(fr["accueil.h1"]).toBe("Parlez. Puis ça s'efface.");
    expect(en["accueil.h1"]).toBe("Talk. Then it's gone.");
  });

  it("ancien service arrêté : ses textes sont partis", () => {
    for (const d of [fr, en])
      for (const k of Object.keys(d)) expect(k, k).not.toMatch(/^(?:salon|rooms|shares|send|seal|open|compose|options|offers|quota|demo|invite|dl|files|manage|verrou|account\.signup)\./);
    for (const [k, v] of Object.entries(fr)) if (!k.startsWith("arrete.")) expect(v, k).not.toMatch(/partages?\b(?! (?:avec|entre))|\bsalons?\b|\boffres?\b/i);
    for (const [k, v] of Object.entries(en)) if (!k.startsWith("arrete.")) expect(v, k).not.toMatch(/\bshares?\b|\bchat rooms?\b|\bpricing\b/i);
  });

  // Textes exacts de la conception (§12.1, §12.2, §21.2.4, §21.3, §21.15).
  it("compte : textes exacts de la conception", () => {
    const N = NNBSP;
    const exacts: Record<string, string> = {
      "account.second.body": "Une deuxième confirmation est nécessaire pour chiffrer vos données.",
      "account.key.body": "Elle remplace vos passkeys si vous les perdez toutes. Sans elle ni passkey, le compte est perdu.",
      "account.key.copy": "Copier",
      "account.key.download": "Télécharger (.txt)",
      "account.key.noted": "Je l'ai notée",
      "account.verify.back": "Revoir la clé",
      "account.login.title": "Se connecter",
      "account.login.passkey": "Se connecter avec une passkey",
      "account.login.key": "J'ai ma clé de récupération",
      "account.fallback.body": `Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois${N}: cet appareil s'en souviendra.`,
      "account.err.cle": `Clé mal recopiée${N}: vérifiez chaque groupe.`,
      "account.nopasskey": `Ce navigateur ne gère pas les passkeys. Ouvrez Shhgone dans un navigateur récent ou sur votre téléphone.`,
      "account.localKey": "Sur cet appareil, vos données s'ouvrent grâce à une clé gardée ici, protégée par le verrouillage de l'appareil.",
      "account.recover.passkey.title": "Créez une passkey sur cet appareil",
      "account.recovered.banner": "Votre clé de récupération a servi. Si elle a pu être vue, créez-en une nouvelle\u202f: page Compte, section « Clé de récupération ».",
      "account.passkeys.remove.confirm": `Retirer cette passkey${N}? Elle ne pourra plus ouvrir ce compte.`,
      "account.passkeys.last": `Ajoutez d'abord une autre passkey${N}: la seule passkey du compte ne peut pas être retirée.`,
      "account.passkeys.removed.manual": "Passkey retirée. Supprimez-la aussi de votre gestionnaire.",
      "account.delete.passkey": "Supprimez aussi la passkey « {pseudo} » de votre gestionnaire si elle y est encore.",
      // 7 décembre : chaque refus dit ce qui bloque (plus de « Trop de tentatives »).
      "account.err.limit": "Trop de modifications du compte depuis votre connexion. Réessayez dans {duration}.",
      "account.err.limit.connexion": "Trop d'essais manqués. Réessayez à {heure}.",
      "account.err.limit.cle": `Trop d'essais de clé de récupération depuis votre connexion. Réessayez dans {duration}.`,
      "account.err.reseau": "Connexion perdue. Vérifiez votre réseau et réessayez.",
      "account.err.coffre": "Vos données chiffrées ne s'ouvrent pas sur cet appareil. Reconnectez-vous.",
    };
    for (const [k, v] of Object.entries(exacts)) expect((fr as Record<string, string>)[k], k).toBe(v);
    // Aucune étape ni promesse de code de secours (décision 1, §21.2).
    for (const [k, v] of Object.entries(fr)) if (k.startsWith("account.")) expect(v, k).not.toMatch(/secours/i);
  });

  // Textes exacts de la conception (§21.10, §21.15.3, §21.15.4,
  // §21.15.7).
  it("profil, paramètres et suppression : textes exacts", () => {
    const N = NNBSP;
    const exacts: Record<string, string> = {
      "account.profile.limit": "Vous pourrez changer de pseudo le {date} (3\u202fchangements sur 12\u202fmois au plus).",
      "account.card.since": "Membre depuis le {date}",
      "account.recovery.body": "Elle remplace vos passkeys si vous les perdez toutes. Sans passkey ni clé, le compte ne peut pas être récupéré.",
      "account.data.inactive": `Après 13${N}mois au moins sans connexion, ce compte est effacé, sans préavis${N}: nous n'avons aucun moyen de vous joindre.`,
      "account.delete.done": "Compte supprimé.",
      // 2 décembre (D42-65) : deux étapes, un seul bouton de confirmation.
      "account.delete.confirm": "Confirmer la suppression de mon compte",
    };
    for (const [k, v] of Object.entries(exacts)) expect((fr as Record<string, string>)[k], k).toBe(v);
  });

  it("mêmes paramètres {…} dans les deux langues", () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(fr) as (keyof typeof fr)[]) expect(params(en[k]), k).toEqual(params(fr[k]));
  });

  it("FR : espace fine insécable avant : ; ! ? (jamais d'espace ordinaire ni rien)", () => {
    for (const [k, v] of Object.entries(fr)) {
      for (const m of v.matchAll(/(.)([:;!?])/g)) {
        // « : » dans une heure ou un paramètre n'existe pas ici ; toute ponctuation haute est précédée de U+202F
        expect(m[1], `${k} : « ${v} »`).toBe(NNBSP);
      }
    }
  });

  it("un nombre et son unité ne se séparent pas : espace insécable (U+202F en FR, U+00A0 en EN)", () => {
    const re = /(\d|\{(?:n|i|u|max)\}) \p{L}/u;
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d)) expect(v, `${lang} ${k}`).not.toMatch(re);
  });

  it("jamais « ≈ »", () => {
    for (const d of [fr, en])
      for (const [k, v] of Object.entries(d)) expect(v, k).not.toContain("≈");
  });
});

describe("t et langue", () => {
  afterEach(() => setLang("fr"));

  it("remplace les paramètres nommés", () => {
    setLang("fr");
    expect(t("foot.version", { v: "1.0" })).toBe("Version 1.0");
    setLang("en");
    expect(t("account.card.since", { date: "May 5" })).toBe("Member since May 5");
  });

  it("ne réinterprète pas les accolades d'une valeur (pseudo)", () => {
    setLang("en");
    expect(t("foot.version", { v: "{v}$&" })).toBe("Version {v}$&");
  });

  it("pluriel : suffixe .one / .other selon n et la langue", () => {
    setLang("fr");
    expect(t("account.err.cle.manque", { n: 1 })).toContain("1\u202fcaractère.");
    expect(t("account.err.cle.manque", { n: 3 })).toContain("3\u202fcaractères.");
    setLang("en");
    expect(t("account.err.cle.manque", { n: 1 })).toContain("1\u00a0character ");
    expect(t("account.err.cle.manque", { n: 2 })).toContain("2\u00a0characters ");
  });

  it("setLang met à jour <html lang> et ne stocke rien", () => {
    setLang("en");
    expect(document.documentElement.lang).toBe("en");
    expect(getLang()).toBe("en");
    setLang("fr");
    expect(document.documentElement.lang).toBe("fr");
    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });

  it("plus de liste de langues à choisir : la langue suit le navigateur", () => {
    expect("LANGS" in i18n).toBe(false);
  });

  it("detectLang : la première langue fr ou en décide ; sinon français", () => {
    expect(detectLang(["en-US", "fr"])).toBe("en");
    expect(detectLang(["fr-FR", "en"])).toBe("fr");
    expect(detectLang(["de", "fr-CH", "en"])).toBe("fr");
    expect(detectLang(["de", "EN-gb"])).toBe("en");
    expect(detectLang(["FR-be"])).toBe("fr");
    expect(detectLang(["de"])).toBe("fr");
    expect(detectLang([])).toBe("fr");
    expect(detectLang(["frobnicate", "en"])).toBe("en");
    expect(detectLang(["english"])).toBe("fr");
  });

  it("les clés héritées d'Object ne se résolvent jamais", () => {
    for (const k of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
      expect(t(k as never)).toBe(k);
      expect(t(k as never, { n: 1 })).toBe(k);
    }
    expect(t("foot.version", { v: "x", __proto__: "y", constructor: "z" } as never)).toBe("Version x");
  });

  it("une clé inconnue se voit (jamais de texte vide)", () => {
    expect(t("nope.nope" as never)).toBe("nope.nope");
  });
});

describe("formats", () => {
  const N = "\u202f"; // FR : espace fine insécable entre nombre et unité
  const B = "\u00a0"; // EN : espace insécable

  it("durées FR (U+202F)", () => {
    expect(formatDuration(4 * 3600 + 15 * 60, "fr")).toBe(`4${N}h${N}15`);
    expect(formatDuration(4 * 3600, "fr")).toBe(`4${N}h`);
    expect(formatDuration(4 * 3600 + 5 * 60, "fr")).toBe(`4${N}h${N}05`);
    expect(formatDuration(12 * 60, "fr")).toBe(`12${N}min`);
    expect(formatDuration(45, "fr")).toBe(`45${N}s`);
    expect(formatDuration(0, "fr")).toBe("moins d'une minute");
    expect(formatDuration(-3, "fr")).toBe("moins d'une minute");
  });

  it("durées EN (U+00A0)", () => {
    expect(formatDuration(4 * 3600 + 15 * 60, "en")).toBe(`4h${B}15m`);
    expect(formatDuration(4 * 3600, "en")).toBe("4h");
    expect(formatDuration(12 * 60, "en")).toBe(`12${B}min`);
    expect(formatDuration(45, "en")).toBe(`45${B}s`);
    expect(formatDuration(0, "en")).toBe("less than a minute");
  });

  it("arrondit toujours vers le haut (jamais « 0 » avant l'échéance)", () => {
    expect(formatDuration(0.2, "fr")).toBe(`1${N}s`);
    expect(formatDuration(61, "fr")).toBe(`2${N}min`);
    expect(formatDuration(3601, "fr")).toBe(`1${N}h${N}01`);
  });

  it("aucune espace ordinaire dans un nombre suivi d'une unité", () => {
    for (const lang of ["fr", "en"] as const)
      for (const s of [formatDuration(15300, lang), formatDuration(720, lang), formatDuration(45, lang)])
        expect(s).not.toContain(" ");
  });

  it("pluriels", () => {
    expect(plural("fr", 0)).toBe("one");
    expect(plural("fr", 1)).toBe("one");
    expect(plural("fr", 2)).toBe("other");
    expect(plural("en", 1)).toBe("one");
    expect(plural("en", 0)).toBe("other");
  });
});

describe("annonces", () => {
  it("une annonce par seconde au plus, dans l'ordre", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { announce, onAnnounce, resetAnnounce } = await import("../ui/announce");
    resetAnnounce();
    const got: string[] = [];
    const off = onAnnounce((s) => got.push(s));
    announce("a");
    announce("b");
    announce("c");
    vi.advanceTimersByTime(10);
    expect(got).toEqual(["a"]);
    vi.advanceTimersByTime(1000);
    expect(got).toEqual(["a", "b"]);
    vi.advanceTimersByTime(1000);
    expect(got).toEqual(["a", "b", "c"]);
    off();
    vi.useRealTimers();
  });

  it("la file est bornée : les plus anciennes sont abandonnées", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { announce, onAnnounce, resetAnnounce } = await import("../ui/announce");
    resetAnnounce();
    const got: string[] = [];
    const off = onAnnounce((s) => got.push(s));
    announce("1");
    vi.advanceTimersByTime(10);
    for (const s of ["2", "3", "4", "5", "6"]) announce(s);
    vi.advanceTimersByTime(20_000);
    expect(got[0]).toBe("1");
    expect(got.at(-1)).toBe("6");
    expect(got).toEqual(["1", "4", "5", "6"]);
    off();
    vi.useRealTimers();
  });
});

describe("heures de l'historique (spec §33, UI §9.6.3)", () => {
  it("formatDayTime : « 5 nov. à 21 h 14 » ; « Nov 5 at 9:14 PM » ", async () => {
    const { formatDayTime, formatClock } = await import("./format");
    const at = new Date(2026, 10, 5, 21, 14, 30).getTime();
    expect(formatDayTime(at, "fr")).toBe("5\u00a0nov. à 21\u202fh\u202f14");
    expect(formatClock(at, "fr")).toBe("21\u202fh\u202f14");
    expect(formatDayTime(at, "en").replace(/[\u00a0\u202f]/gu, " ")).toBe("Nov 5 at 9:14 PM");
  });
});

// D42-108 (8 décembre, revient sur la décision n° 16) : langue de départ sans choix gardé.
describe("langueDeDepart (D42-108)", () => {
  const loc = (pathname: string, search = "", hash = "") => ({ pathname, search, hash });
  it("page bilingue : son adresse, quelle que soit la langue du navigateur ; jamais de renvoi", () => {
    expect(i18n.langueDeDepart(loc("/en/security"), ["fr-FR"], "/", true)).toEqual({ lang: "en", adresse: null });
    expect(i18n.langueDeDepart(loc("/security"), ["en-US"], "/", true)).toEqual({ lang: "fr", adresse: null });
    expect(i18n.langueDeDepart(loc("/"), ["en-US"], "/", true)).toEqual({ lang: "fr", adresse: null });
  });
  it("« /en/send », « /en/s » : anglais, « /en » retiré ; ni requête ni « # » gardés", () => {
    expect(i18n.langueDeDepart(loc("/en/send"), ["fr"], "/", true)).toEqual({ lang: "en", adresse: "/send" });
    expect(i18n.langueDeDepart(loc("/en/s", "?x=1", "#abc"), ["fr"], "/", true).adresse).toBe("/s");
  });
  it("ailleurs : la langue du navigateur", () => {
    expect(i18n.langueDeDepart(loc("/send"), ["fr-FR"], "/", true).lang).toBe("fr");
    expect(i18n.langueDeDepart(loc("/send"), ["en-GB"], "/", true).lang).toBe("en");
    expect(i18n.langueDeDepart(loc("/send"), ["de"], "/", true).lang).toBe("fr");
  });
});
