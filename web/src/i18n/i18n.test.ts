// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "./en";
import { fr } from "./fr";
import { formatBytes, formatDuration, formatRate, formatTtlHours, plural } from "./format";
import * as i18n from "./i18n.svelte";
import { detectLang, getLang, setLang, t } from "./i18n.svelte";
import { UPLOAD_WINDOW_MS } from "../flows/send.svelte";

const NNBSP = " ";

describe("dictionnaires", () => {
  // Appels coupés par l'exploitant (SHH_APPELS=0) ou serveur sans relais : le bouton grisé dit
  // que les appels sont fermés, jamais « bientôt » (décision du propriétaire du 6 décembre,
  // campagne d'essais, APPELS-5).
  it("appels fermés : texte du bouton grisé, sans « bientôt »", () => {
    expect(fr["salon.appel.fermes"]).toBe("Les appels sont fermés sur ce service pour le moment.");
    expect(en["salon.appel.fermes"]).toBe("Calls are closed on this service for now.");
    expect(fr).not.toHaveProperty("salon.appel.bientot");
    expect(fr["salon.appel.fermes"]).not.toMatch(/bientôt/iu);
    expect(en["salon.appel.fermes"]).not.toMatch(/soon/iu);
  });

  it("mêmes clés en FR et EN, aucune valeur vide", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const [k, v] of Object.entries(fr)) expect(v.trim(), `fr ${k}`).not.toBe("");
    for (const [k, v] of Object.entries(en)) expect(v.trim(), `en ${k}`).not.toBe("");
  });

  it("fenêtre d'envoi : durée tirée de UPLOAD_WINDOW_MS, jamais écrite en dur", () => {
    const h = UPLOAD_WINDOW_MS / 3600_000;
    for (const k of ["seal.pause.refused", "seal.tooSlow"] as const)
      for (const [lang, d] of [["fr", fr], ["en", en]] as const) {
        expect(d[k], `${lang} ${k}`).toContain("{h}");
        expect(/\d/u.test(d[k]), `${lang} ${k}`).toBe(false);
      }
    setLang("fr");
    expect(t("seal.pause.refused", { h })).toBe(`Pause impossible${NNBSP}: l'envoi doit finir avant la limite de 6${NNBSP}h.`);
    setLang("en");
    expect(t("seal.pause.refused", { h })).toBe("Can't pause: the upload must finish before the 6\u00a0h limit.");
    setLang("fr");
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
    // pages.fr.ts et pages.en.ts rejoindront cette liste.
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d)) {
        // Seule exception : le nom de l'empreinte
        // (SHA-256) dans l'avertissement du nettoyage, pour la comparer avec ses propres outils.
        if (k === "clean.confirm.local") {
          expect(v.replace(/SHA-256/g, ""), `${lang} ${k}`).not.toMatch(technical);
          continue;
        }
        expect(technical.test(v), `${lang} ${k} : « ${v} »`).toBe(false);
        expect(/100\s*%\s*(s[eé]curis|secure)/iu.test(v), `${lang} ${k}`).toBe(false);
        expect(/ne voit rien/iu.test(v), `${lang} ${k}`).toBe(false);
      }
  });

  it("partage détruit : texte honnête K7 (UI §20.2), titre d'accueil intact", () => {
    expect(fr["destroyed.body"]).toBe(
      "Ce partage a été supprimé. Il a été effacé du serveur. Ce que vous avez déjà enregistré sur cet appareil n'est pas concerné.",
    );
    expect(en["destroyed.body"]).toBe(
      "This share has been deleted. It has been erased from the server. Anything you already saved on this device is not affected.",
    );
    expect(fr["hero.title"]).toBe("Un lien chiffré, puis ça s'efface.");
    expect(en["hero.title"]).toBe("One encrypted link, then it's gone.");
  });

  // Textes exacts de la conception (§12.1, §12.2, §21.2.4, §21.3, §21.15).
  it("compte : textes exacts de la conception", () => {
    const N = NNBSP;
    const exacts: Record<string, string> = {
      "account.signup.title": "Créer un compte",
      "account.signup.sub": "Sans e-mail ni mot de passe. Votre téléphone vous reconnaît.",
      "account.signup.passkey": "Créer avec une passkey",
      "account.signup.have": "J'ai déjà un compte",
      "account.second.body": "Une deuxième confirmation est nécessaire pour chiffrer vos données.",
      "account.key.title": "Votre clé de récupération",
      "account.key.body": `Elle remplace vos passkeys si vous les perdez toutes. Nous ne pouvons pas la retrouver${N}: sans elle et sans passkey, le compte et son offre sont perdus.`,
      "account.key.notyet": "Le compte n'existe qu'après « Terminer ».",
      "account.key.copy": "Copier",
      "account.key.download": "Télécharger (.txt)",
      "account.key.noted": "Je l'ai notée",
      "account.verify.back": "Revoir la clé",
      "account.verify.done": "Terminer",
      "account.signup.orphan": "Vous pouvez supprimer la passkey « {pseudo} » de votre gestionnaire.",
      "account.created": "Compte créé.",
      "account.login.title": "Se connecter",
      "account.login.passkey": "Se connecter avec une passkey",
      "account.login.key": "J'ai ma clé de récupération",
      "account.login.create": "Créer un compte",
      "account.fallback.body": `Cet appareil ne permet pas d'ouvrir vos données avec cette passkey. Entrez votre clé de récupération une fois${N}: cet appareil s'en souviendra.`,
      "account.err.cle": `Clé mal recopiée${N}: vérifiez chaque groupe.`,
      // COMPTE-16 (6 décembre) : l'achat d'une offre aussi demande un compte ; une piste est donnée.
      "account.nopasskey": `Ce navigateur ne gère pas les passkeys. Les partages marchent sans compte${N}; pour une discussion ou une offre payante, ouvrez Shhgone dans un navigateur récent ou sur votre téléphone.`,
      "account.localKey": "Sur cet appareil, vos données s'ouvrent grâce à une clé gardée ici, protégée par le verrouillage de l'appareil.",
      "account.recover.passkey.title": "Créez une passkey sur cet appareil",
      "account.recovered.banner": "Votre clé de récupération a servi. Si elle a pu être vue, créez-en une nouvelle\u202f: page Compte, section « Clé de récupération ».",
      "account.passkeys.remove.confirm": `Retirer cette passkey${N}? Elle ne pourra plus ouvrir ce compte.`,
      "account.passkeys.last": `Ajoutez d'abord une autre passkey${N}: la seule passkey du compte ne peut pas être retirée.`,
      "account.passkeys.removed.manual": "Passkey retirée. Supprimez-la aussi de votre gestionnaire.",
      "account.delete.passkey": "Supprimez aussi la passkey « {pseudo} » de votre gestionnaire si elle y est encore.",
      // 7 décembre : chaque refus dit ce qui bloque (plus de « Trop de tentatives »).
      "account.err.limit": "Trop de modifications du compte depuis votre connexion. Réessayez dans {duration}.",
      "account.err.limit.connexion": `Trop d'essais de connexion depuis votre connexion. Réessayez dans {duration}.`,
      "account.err.limit.cle": `Trop d'essais de clé de récupération depuis votre connexion. Réessayez dans {duration}.`,
      "account.err.busy": "Les inscriptions sont momentanément fermées. Réessayez plus tard.",
      "account.err.reseau": "Connexion perdue. Vérifiez votre réseau et réessayez.",
      "account.err.coffre": "Vos données chiffrées ne s'ouvrent pas sur cet appareil. Reconnectez-vous.",
    };
    for (const [k, v] of Object.entries(exacts)) expect((fr as Record<string, string>)[k], k).toBe(v);
    // Aucune étape ni promesse de code de secours (décision 1, §21.2).
    for (const [k, v] of Object.entries(fr)) if (k.startsWith("account.")) expect(v, k).not.toMatch(/secours/i);
  });

  // Textes exacts de la conception (§21.10, §21.15.3, §21.15.4,
  // §21.15.7).
  it("profil, paramètres, suppression et signalement : textes exacts", () => {
    const N = NNBSP;
    const exacts: Record<string, string> = {
      "account.profile.limit": "Vous pourrez changer de pseudo le {date} (3\u202fchangements sur 12\u202fmois au plus).",
      "account.card.since": "Membre depuis le {date}",
      // D42-87 : une ligne des salons, plus de palier « confirmé » différent.
      "account.card.salons.one": `Discussions${N}: {n}${N}ouverte à la fois, {places}${N}places.`,
      "account.card.salons.other": `Discussions${N}: {n}${N}ouvertes à la fois, {places}${N}places.`,
      "account.recovery.body": "Elle remplace vos passkeys si vous les perdez toutes. Sans passkey ni clé, le compte ne peut pas être récupéré.",
      "account.data.inactive": `Sans connexion pendant 13${N}mois, ce compte est effacé, sans préavis${N}: nous n'avons aucun moyen de vous joindre.`,
      "account.delete.done": "Compte supprimé.",
      // 2 décembre (D42-65) : deux étapes, un seul bouton de confirmation.
      "account.delete.confirm": "Confirmer la suppression de mon compte",
      "shares.title": "Partages",
      "rooms.title": "Discussions",
      // Décision n° 18 du 6 décembre : la liste sans compte est propre à l'onglet, et le texte le dit.
      "shares.sub": "Les partages envoyés depuis cet onglet, effacés quand vous le fermez.",
      "shares.history.confirm.one": `Retirer de la liste le seul partage terminé${N}? Ceux en cours restent.`,
      "shares.gone.here": "Supprimé par vous.",
      // 9 décembre : une phrase courte par cas (sans compte, avec compte).
      "shares.sub.compte": "Vos partages envoyés et ceux reçus avec ce compte, sur tous vos appareils.",
      "shares.destroy": "Supprimer le partage",
      "shares.remove": "Retirer de la liste",
      "shares.history.clear": "Effacer l'historique",
      "shares.ends": "Se termine le {date}",
      "shares.ended": "Terminé le {date}",
      "report.question": `Que se passe-t-il${N}?`,
      "report.share.body": "Chaque personne qui a ouvert ce partage compte pour une voix. Il est supprimé pour tout le monde quand la moitié des ouvertures permises l'ont signalé. Nous ne voyons pas le contenu et ne gardons que la catégorie, sans rien qui vous identifie.",
      "report.room.body": `Vous quitterez la discussion. Nous ne voyons pas les messages${N}; nous comptons ce signalement pour cette discussion, sans rien qui vous identifie.`,
      "report.confirm": "Signaler",
      "report.room.confirm": "Quitter et signaler",
      "report.done": "Merci. Signalement envoyé.",
      "report.cat.1.help": "Apologie, menaces ou propagande terroriste",
      "report.cat.9.help": "Adresse, documents d'identité, photos privées d'un tiers",
    };
    for (const [k, v] of Object.entries(exacts)) expect((fr as Record<string, string>)[k], k).toBe(v);
    // Plus de case « Déconnecter mes autres appareils » ; plus de
    // promesse « aucune trace » du signalement (la catégorie est comptée en mémoire).
    for (const [k, v] of Object.entries(fr)) {
      expect(v, k).not.toMatch(/Déconnecter mes autres appareils/);
      expect(v, k).not.toMatch(/aucune trace de votre signalement/);
    }
    expect(Object.keys(fr)).not.toContain("report.body");
    // Dix catégories, chacune avec son aide sauf « Autre ».
    for (let n = 1; n <= 10; n++) expect(Object.hasOwn(fr, `report.cat.${n}.help`), `aide ${n}`).toBe(n !== 10);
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
    // Exceptions explicites : clé -> raison. Toute autre clé doit passer.
    const EXCEPTIONS: Record<string, string> = {
      "compose.moved": "phrase d'ordre (« position 2 sur 5 dans … ») : pas une quantité",
      "quota.sur": "{u} et {max} sont des tailles ou des nombres déjà écrits avec leur unité (capa.go.n, insécable) ; « sur » n'est pas une unité",
      "quota.parJour": "{max} est une taille déjà écrite avec son unité (capa.go.n, insécable) ; « par jour » n'est pas une unité",
      "quota.total": "{max} est une taille déjà écrite avec son unité (capa.go.n, insécable) ; « au total » n'est pas une unité",
    };
    const re = /(\d|\{(?:n|i|u|max)\}) \p{L}/u;
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d)) {
        if (k in EXCEPTIONS) continue;
        expect(v, `${lang} ${k}`).not.toMatch(re);
      }
    // FR : U+202F devant Go, Mo, Gio (comme formatBytes et capa.go.n), jamais U+00A0 (décision du
    // propriétaire du 6 décembre).
    for (const [k, v] of Object.entries(fr)) expect(v, `fr ${k}`).not.toMatch(/\u00a0(?:Go|Mo|Gio|Mio|Ko|Kio|To)\b/u);
    expect(fr["offers.cmp.perPeriod"]).toBe(`{n}${NNBSP}Go par mois`);
    expect(fr["offers.cmp.perPeriodDay"]).toBe(`{j}${NNBSP}Go au total, {n}${NNBSP}Go par mois`);
    expect(en["offers.cmp.perPeriod"]).toBe("{n}\u00a0GB a month"); // anglais inchangé
    // Chiffres lus dans les constantes (benchmark M5). Le nombre d'éléments n'est plus annoncé
    // d'avance : seulement la taille.
    expect(fr["compose.gauge.empty"]).toContain("{size} maximum");
    expect(en["compose.gauge.empty"]).toContain("up to {size}");
    for (const d of [fr, en]) for (const k of ["compose.gauge.empty", "compose.drop.limit"] as const) expect(d[k], k).not.toContain("{n}");
  });

  it("jamais « ≈ » ni « 100 % sécurisé »", () => {
    for (const d of [fr, en])
      for (const [k, v] of Object.entries(d)) {
        expect(v, k).not.toContain("≈");
        expect(v, k).not.toMatch(/100\s*%\s*(s[eé]curis|secure)/i);
      }
  });
});

describe("t et langue", () => {
  afterEach(() => setLang("fr"));

  it("remplace les paramètres nommés", () => {
    setLang("fr");
    expect(t("compose.removed", { name: "a.png" })).toBe("Supprimé\u202f: a.png");
    setLang("en");
    expect(t("compose.removed", { name: "a.png" })).toBe("Deleted: a.png");
  });

  it("ne réinterprète pas les accolades d'une valeur (nom de fichier)", () => {
    setLang("en");
    expect(t("compose.removed", { name: "{name}$&.png" })).toBe("Deleted: {name}$&.png");
  });

  it("pluriel : suffixe .one / .other selon n et la langue", () => {
    setLang("fr");
    expect(t("open.badPw", { n: 1 })).toContain("1\u202fessai restant");
    expect(t("open.badPw", { n: 3 })).toContain("3\u202fessais restants");
    setLang("en");
    expect(t("open.badPw", { n: 1 })).toContain("1\u00a0attempt left");
    expect(t("open.badPw", { n: 2 })).toContain("2\u00a0attempts left");
  });

  it("setLang met à jour <html lang> et ne stocke rien (seul le lien « English / Français » garde le choix, n° 16)", () => {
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
    expect(t("compose.removed", { name: "x", __proto__: "y", constructor: "z" } as never)).toBe("Supprimé\u202f: x");
  });

  it("une clé inconnue se voit (jamais de texte vide)", () => {
    expect(t("nope.nope" as never)).toBe("nope.nope");
  });
});

describe("formats", () => {
  const N = "\u202f"; // FR : espace fine insécable entre nombre et unité
  const B = "\u00a0"; // EN : espace insécable

  it("OFFRES-7 (campagne d'essais du 6 décembre) : durée d'un partage en jours au-delà de 24 h", () => {
    expect([24, 48, 72, 168].map((h) => formatTtlHours(h, "fr"))).toEqual([`24${N}h`, `2${N}jours`, `3${N}jours`, `7${N}jours`]);
    expect([1, 48, 168].map((h) => formatTtlHours(h, "en"))).toEqual([`1h`, `2${B}days`, `7${B}days`]);
    expect(formatTtlHours(36, "fr")).toBe(`36${N}h`);
  });

  it("salons de 3 ou 7 jours (décision du propriétaire du 6 décembre) : temps restant en jours et heures à partir de 48 h, si demandé", () => {
    expect(formatDuration(167 * 3600 + 50 * 60, "fr", { jours: true })).toBe(`6${N}j${N}23${N}h`);
    expect(formatDuration(72 * 3600, "fr", { jours: true })).toBe(`3${N}j`);
    expect(formatDuration(72 * 3600, "en", { jours: true })).toBe(`3d`);
    expect(formatDuration(47 * 3600, "fr", { jours: true })).toBe(`47${N}h`);
    expect(formatDuration(72 * 3600, "fr")).toBe(`72${N}h`);
  });

  it("durées FR (U+202F)", () => {
    expect(formatDuration(4 * 3600 + 15 * 60, "fr")).toBe(`4${N}h${N}15`);
    expect(formatDuration(4 * 3600, "fr")).toBe(`4${N}h`);
    expect(formatDuration(4 * 3600 + 5 * 60, "fr")).toBe(`4${N}h${N}05`);
    expect(formatDuration(12 * 60, "fr")).toBe(`12${N}min`);
    expect(formatDuration(45, "fr")).toBe(`45${N}s`);
    expect(formatDuration(45, "fr", { coarse: true })).toBe("moins d'une minute");
    expect(formatDuration(0, "fr")).toBe("moins d'une minute");
    expect(formatDuration(-3, "fr")).toBe("moins d'une minute");
  });

  it("précision à la seconde sous 5 min (UI §11), format inchangé à partir de 5 min", () => {
    const P = { precise: true };
    expect(formatDuration(245, "fr", P)).toBe(`4${N}min${N}05${N}s`);
    expect(formatDuration(245, "en", P)).toBe(`4${B}min${B}05${B}s`);
    expect(formatDuration(299, "fr", P)).toBe(`4${N}min${N}59${N}s`);
    expect(formatDuration(240, "fr", P)).toBe(`4${N}min`);
    expect(formatDuration(61, "en", P)).toBe(`1${B}min${B}01${B}s`);
    expect(formatDuration(300, "fr", P)).toBe(`5${N}min`);
    expect(formatDuration(301, "fr", P)).toBe(`6${N}min`);
    expect(formatDuration(15300, "fr", P)).toBe(`4${N}h${N}15`);
    expect(formatDuration(45, "fr", P)).toBe(`45${N}s`);
    expect(formatDuration(245, "fr")).toBe(`5${N}min`); // sans l'option : comme avant
  });

  it("durées EN (U+00A0)", () => {
    expect(formatDuration(4 * 3600 + 15 * 60, "en")).toBe(`4h${B}15m`);
    expect(formatDuration(4 * 3600, "en")).toBe("4h");
    expect(formatDuration(12 * 60, "en")).toBe(`12${B}min`);
    expect(formatDuration(45, "en")).toBe(`45${B}s`);
    expect(formatDuration(0, "en")).toBe("less than a minute");
    expect(formatDuration(30, "en", { coarse: true })).toBe("less than a minute");
  });

  it("arrondit toujours vers le haut (jamais « 0 » avant l'échéance)", () => {
    expect(formatDuration(0.2, "fr")).toBe(`1${N}s`);
    expect(formatDuration(61, "fr")).toBe(`2${N}min`);
    expect(formatDuration(3601, "fr")).toBe(`1${N}h${N}01`);
  });

  it("tailles", () => {
    expect(formatBytes(34 * 1024 * 1024, "fr")).toBe(`34${N}Mo`);
    expect(formatBytes(1024 ** 3, "fr")).toBe(`1${N}Go`);
    expect(formatBytes(0, "fr")).toBe(`0${N}octet`);
    expect(formatBytes(1, "fr")).toBe(`1${N}octet`);
    expect(formatBytes(5, "fr")).toBe(`5${N}octets`);
    expect(formatBytes(1536, "fr")).toBe(`1,5${N}Ko`);
    expect(formatBytes(1536, "en")).toBe(`1.5${B}KB`);
    expect(formatBytes(0, "en")).toBe(`0${B}bytes`);
    expect(formatBytes(1, "en")).toBe(`1${B}byte`);
    expect(formatBytes(1024 ** 3, "en")).toBe(`1${B}GB`);
    expect(formatBytes(-5, "fr")).toBe(`0${N}octet`);
    expect(formatBytes(Number.NaN, "fr")).toBe(`0${N}octet`);
  });

  it("débits", () => {
    expect(formatRate(4404019, "fr")).toBe(`4,2${N}Mo/s`);
    expect(formatRate(4404019, "en")).toBe(`4.2${B}MB/s`);
    expect(formatRate(0, "fr")).toBe(`0${N}octet/s`);
  });

  it("aucune espace ordinaire dans un nombre suivi d'une unité", () => {
    for (const lang of ["fr", "en"] as const)
      for (const s of [formatDuration(15300, lang), formatDuration(720, lang), formatDuration(45, lang), formatBytes(35651584, lang), formatRate(4404019, lang)])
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

describe("décompte et échéance (deux lignes, date et heure exactes puis décompte)", () => {
  it("formatEcart (Partages, Salons) : arrondi vers le bas à la minute ; heures, puis jours", async () => {
    const { formatEcart } = await import("./format");
    const f = "\u202f", e = "\u00a0";
    expect(formatEcart(59_999, "fr")).toBe("moins d'une minute");
    expect(formatEcart(-5, "en")).toBe("less than a minute");
    expect(formatEcart(45 * 60_000 + 59_000, "fr")).toBe(`45${f}min`);
    expect(formatEcart((8 * 60 + 26) * 60_000, "fr")).toBe(`8${f}h${f}26${f}min`);
    expect(formatEcart((8 * 60 + 6) * 60_000, "en")).toBe(`8${e}h${e}06${e}min`);
    expect(formatEcart(3 * 3600_000, "fr")).toBe(`3${f}h`);
    expect(formatEcart((51 * 60 + 30) * 60_000, "fr")).toBe(`2${f}j${f}3${f}h`);
    expect(formatEcart(48 * 3600_000, "en")).toBe(`2${e}d`);
  });
  it("formatCountdown : heures et minutes (vers le bas) au-dessus d'une heure, minutes et secondes en dessous", async () => {
    const { formatCountdown } = await import("./format");
    const n = " ";
    expect(formatCountdown(23 * 3600 + 50 * 60, "fr")).toBe(`23${n}h${n}50${n}min`);
    expect(formatCountdown(23 * 3600 + 49 * 60 + 59, "fr")).toBe(`23${n}h${n}49${n}min`); // arrondi vers le bas, comme formatEcart (PG-20)
    expect(formatCountdown(2 * 3600 + 5 * 60, "fr")).toBe(`2${n}h${n}05${n}min`);
    expect(formatCountdown(24 * 3600, "fr")).toBe(`24${n}h`);
    expect(formatCountdown(3600, "fr")).toBe(`1${n}h`);
    expect(formatCountdown(3599, "fr")).toBe(`59${n}min${n}59${n}s`);
    expect(formatCountdown(12 * 60 + 5, "fr")).toBe(`12${n}min${n}05${n}s`);
    expect(formatCountdown(45, "fr")).toBe(`45${n}s`);
    expect(formatCountdown(0, "fr")).toBe(`0${n}s`);
    expect(formatCountdown(12 * 60 + 5, "en")).toBe("12 min 05 s");
    expect(formatCountdown(23 * 3600 + 50 * 60, "en")).toBe("23 h 50 min");
  });
  it("formatEndsAt : « Se termine le 9 nov. à 14 h 32 » (24 h) ; « Ends Nov 9 at 2:32 PM »", async () => {
    const { formatEndsAt } = await import("./format");
    const at = new Date(2026, 10, 9, 14, 32, 10).getTime();
    expect(formatEndsAt(at, "fr")).toBe("Se termine le 9 nov. à 14 h 32");
    expect(formatEndsAt(at, "en").replace(/[  ]/gu, " ")).toBe("Ends Nov 9 at 2:32 PM");
    expect(formatEndsAt(new Date(2026, 0, 3, 9, 5).getTime(), "fr")).toBe("Se termine le 3 janv. à 9 h 05");
  });
});

describe("heures de l'historique (spec §33, UI §9.6.3)", () => {
  it("formatDayTime : « 5 nov. à 21 h 14 » ; « Nov 5 at 9:14 PM » (même format que la fin d'un lien, U15)", async () => {
    const { formatDayTime, formatEndsAt, formatClock } = await import("./format");
    const at = new Date(2026, 10, 5, 21, 14, 30).getTime();
    expect(formatDayTime(at, "fr")).toBe("5\u00a0nov. à 21\u202fh\u202f14");
    expect(formatClock(at, "fr")).toBe("21\u202fh\u202f14");
    expect(formatDayTime(at, "en").replace(/[\u00a0\u202f]/gu, " ")).toBe("Nov 5 at 9:14 PM");
    expect(formatEndsAt(at, "fr")).toBe(`Se termine le ${formatDayTime(at, "fr")}`);
    expect(formatEndsAt(at, "en")).toBe(`Ends ${formatDayTime(at, "en")}`);
  });
});

describe("contenu modifié en route", () => {
  it("texte fixe demandé, distinct de « ce lien n'existe pas »", () => {
    expect(fr["corrupt"]).toBe("Le contenu a été modifié en route ; il n'a pas été ouvert.");
    expect(fr["dl.fail.corrupt"]).toBe(fr["corrupt"]);
    expect(fr["content.corrupt"]).toBe(fr["corrupt"]);
    expect(fr["corrupt"]).not.toBe(fr["invalid"]);
    expect(en["corrupt"]).toBe("The content was modified on the way; it was not opened.");
  });
});

// TRANS-11 : plus de « ouverture(s) permise(s) » ; vrais pluriels.
describe("ouvertures permises (TRANS-11)", () => {
  it("singulier et pluriel, en français et en anglais", async () => {
    await setLang("fr");
    expect(t("home.life.opens.n", { n: 1 })).toBe("1 ouverture permise");
    expect(t("home.life.opens.n", { n: 2 })).toBe("2 ouvertures permises");
    await setLang("en");
    expect(t("home.life.opens.n", { n: 1 })).toBe("1 open allowed");
    expect(t("home.life.opens.n", { n: 3 })).toBe("3 opens allowed");
    await setLang("fr");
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
  it("« /en/send », « /en/s » : anglais, « /en » retiré, fragment et requête gardés", () => {
    expect(i18n.langueDeDepart(loc("/en/send"), ["fr"], "/", true)).toEqual({ lang: "en", adresse: "/send" });
    expect(i18n.langueDeDepart(loc("/en/s", "", "#abc"), ["fr"], "/", true).adresse).toBe("/s#abc");
    expect(i18n.langueDeDepart(loc("/en/account/sign-in", "?next=room"), ["fr"], "/", true).adresse).toBe("/account/sign-in?next=room");
  });
  it("ailleurs : la langue du navigateur", () => {
    expect(i18n.langueDeDepart(loc("/send"), ["fr-FR"], "/", true).lang).toBe("fr");
    expect(i18n.langueDeDepart(loc("/send"), ["en-GB"], "/", true).lang).toBe("en");
    expect(i18n.langueDeDepart(loc("/send"), ["de"], "/", true).lang).toBe("fr");
  });
});
