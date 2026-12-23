import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveConfig, type Rollup } from "vite";
import { comptesPages, demoGuard } from "../vite.config";

const srcDir = dirname(fileURLToPath(import.meta.url));
const webDir = dirname(srcDir);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const EXCLUDED_DIRS = new Set(["demo"]);

function isScanned(rel: string): boolean {
  if (!/\.(ts|svelte)$/.test(rel)) return false;
  if (/\.test(?:-helper)?\.ts$/.test(rel) || rel.endsWith(".d.ts")) return false;
  if (rel === "index.ts") return false;
  return !rel.split("/").slice(0, -1).some((d) => EXCLUDED_DIRS.has(d));
}

const files = walk(srcDir)
  .map((abs) => ({ abs, rel: relative(srcDir, abs).split(sep).join("/") }))
  .filter((f) => isScanned(f.rel))
  .map((f) => ({ ...f, text: readFileSync(f.abs, "utf8") }));

// Motifs des règles, testés sur des exemples (voir « motifs des règles ») pour ne pas dériver.
const Q = "[\"'`]"; // guillemet simple, double ou accent grave (import() en gabarit)
const NQ = "[^\"'`]";
// Attribut style dans une balise : style="…", style={…}, style=x, raccourci {style}, style nu.
// Les directives style:prop (CSSOM) et data-style ne comptent pas.
const RE_STYLE_ATTR = /<[a-zA-Z][^<>]*?(?<![-\w:.])style(?=\s*[={}/>\s])/;
const RE_FORBIDDEN_IMPORT = new RegExp(
  `(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\/(?:transfer|crypto|engine(?!\\/pure(?:\\.[a-z]+)?${Q}))(?:\\/${NQ}*|\\.[a-z]+)?${Q}`,
);
const RE_DEMO_IMPORT = new RegExp(
  `(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\bdemo(?:\\/${NQ}*|\\.[a-z]+)?${Q}\\s*\\)?`,
  "g",
);

// WebSocket : salon/ (créé par salon/salon.svelte.ts) et la connexion des boîtes,
// messagerie/transport.ts (plan du transport, tâche 9), nulle part ailleurs.
const webSocketPermis = (r: string) => r.startsWith("salon/") || r === "messagerie/transport.ts";
const newWebSocketPermis = (r: string) => r === "salon/salon.svelte.ts" || r === "messagerie/transport.ts";

const UI_DIRS = ["routes", "ui", "flows", "viewers", "media", "captcha", "app", "storage", "open", "pages", "session", "accueil", "maintenance", "zip", "qr", "i18n"];
const inUiDir = (rel: string) => UI_DIRS.includes(rel.split("/")[0]!);

function offenders(
  re: RegExp,
  filter: (rel: string) => boolean = () => true,
): string[] {
  return files.filter((f) => filter(f.rel) && re.test(f.text)).map((f) => f.rel);
}

describe("règles de sources", () => {
  it("analyse bien des fichiers (main.ts, App.svelte)", () => {
    const rels = files.map((f) => f.rel);
    expect(rels).toContain("main.ts");
    expect(rels).toContain("App.svelte");
  });

  it("pas de {@html", () => expect(offenders(/\{@html/)).toEqual([]));
  it("pas d'attribut style (style=\"…\" ni style={…}) dans un .svelte", () =>
    expect(offenders(RE_STYLE_ATTR, (r) => r.endsWith(".svelte"))).toEqual([]));
  // Audit du 5 décembre : une adresse visitée entre dans l'historique du navigateur (et sa
  // synchronisation). Les liens de salon gardés (invitation, gestion) ne sont jamais mis dans un
  // href ni ouverts par location : ils sont remis en mémoire (salon/liens.ts confierFragment).
  it("liens de salon gardés : jamais dans un href ni dans location.assign/replace", () => {
    expect(offenders(/href=\{[^}]*(?:fragmentInvitation|[gG]estion|lienSalon)/)).toEqual([]);
    expect(offenders(/location\.(?:assign|replace)\(\s*(?:l|lien\w*|gestion\w*|invitation\w*)\s*\)/)).toEqual([]);
  });
  it("pas d'eval ni de new Function", () =>
    expect(offenders(/\beval\s*\(|new\s+Function\b/)).toEqual([]));
  // Moteur : les écrans n'en voient que la partie sans clé (engine/pure.ts) ; le reste
  // passe par l'interface publique (index.ts).
  it("pas d'import de transfer/, crypto/ ni engine/ (hors engine/pure) dans les écrans", () =>
    expect(offenders(RE_FORBIDDEN_IMPORT, inUiDir)).toEqual([]));
  // Requêtes : les seuls fichiers qui en font, dans tout src/ hors démo. captcha/pow-source.verified.ts
  // lit le script du Worker anti-robot avec son empreinte (fetch + integrity, comme
  // engine/source.verified.ts), et aucune adresse de l'API.
  it("fetch( et XMLHttpRequest : seulement dans la couche réseau et les lecteurs de fichiers du site", () => {
    expect(offenders(/\bfetch\s*\(|XMLHttpRequest/).sort()).toEqual([
      "account/api.ts",
      "captcha/pow-source.verified.ts",
      "contacts/api.ts",
      "engine/source.ts",
      "engine/source.verified.ts",
      "i18n/en-source.verified.ts",
      "maintenance/etat.svelte.ts",
      "paiement/api.ts",
      "paiement/source.ts",
      "paiement/source.verified.ts",
      "salon/api.ts",
      "salon/onde-vocal.ts",
      "salon/source.ts",
      "salon/source.verified.ts",
      "transfer/api.ts",
      "transfer/upload.ts",
    ]);
    const pow = files.find((f) => f.rel === "captcha/pow-source.verified.ts")!.text;
    expect(pow).toMatch(/fetch\(src, \{ integrity, credentials: "same-origin", redirect: "error" \}\)/);
    expect(pow).not.toMatch(/\/api\/|XMLHttpRequest/);
  });
  // Exception écrite (décisions du propriétaire du 6 décembre, campagne d'essais, n° 16 et 17) :
  // app/preferences.ts garde les seuls mots « light »/« dark » et « fr »/« en » (preferences.test.ts).
  it("aucun stockage navigateur (hors exceptions écrites, ci-dessous)", () =>
    expect(
      offenders(/localStorage|indexedDB|document\.cookie/, (r) => r !== "storage/returns.ts" && r !== "storage/ancien-historique.ts" && r !== "storage/partages.svelte.ts" && r !== "account/persist.ts" && r !== "paiement/pass.ts" && r !== "salon/preuve.ts" && r !== "app/preferences.ts"),
    ).toEqual([]));
  // Spec §33 : historique local des liens retiré (D42-27). Plus de module history/ ; l'ancienne
  // base n'est que supprimée (storage/ancien-historique.ts, deleteDatabase seulement, aucune
  // lecture). De même l'historique des téléchargements (D42-33) : plus de module downloads/, sa
  // base `shhdrop-telechargements` n'est que supprimée. Accès IndexedDB typés seulement dans les
  // modules de stockage écrits.
  it("bases retirées : aucun module history/ ni downloads/, leurs bases ne sont que supprimées ; IDB* seulement dans les modules de stockage", () => {
    expect(files.filter((f) => f.rel.startsWith("history/") || f.rel.startsWith("downloads/"))).toEqual([]);
    const a = files.find((f) => f.rel === "storage/ancien-historique.ts")!.text;
    expect(a).toMatch(/BASES_RETIREES: readonly string\[\] = \[ANCIEN_HISTORIQUE, ANCIENS_TELECHARGEMENTS\]/);
    expect(a).toMatch(/idb\.deleteDatabase\(nom\)/);
    expect(a).not.toMatch(/\.open\(|localStorage|sessionStorage|document\.cookie/);
    expect(offenders(/shhdrop-history|shhdrop-telechargements/, (r) => r !== "storage/ancien-historique.ts")).toEqual([]);
    // Exception écrite (messagerie, 15 décembre) : messagerie/etat.ts reçoit la base du compte
    // (IDBFactory) et la passe à account/persist.ts, sans y toucher (aucun indexedDB).
    expect(offenders(/\bIDB(?:Factory|Database|ObjectStore|Transaction)\b/, (r) => !r.startsWith("storage/") && !r.startsWith("account/") && !r.startsWith("paiement/") && r !== "salon/preuve.ts" && r !== "salon/historique.ts" && r !== "messagerie/etat.ts")).toEqual([]);
    expect(files.find((f) => f.rel === "messagerie/etat.ts")!.text).not.toMatch(/indexedDB|\.open\(|\.transaction\(/);
  });
  // Spec §33, D42-30 : exception écrite, « Partages » (partages envoyés et salons créés,
  // gardés d'office). Seul storage/partages.svelte.ts lit `indexedDB` (base `shhdrop-partages`,
  // chiffrée par storage/partages.ts) ; sans compte (D42-73), la liste vit dans sessionStorage
  // (même chiffrement, effacée à la fermeture de l'onglet) ; jamais localStorage ni cookie. Liste
  // fermée des champs d'une entrée : lien de gestion et, pour un salon, d'invitation ; jamais le
  // lien de partage d'un envoi (K_lien), un mot de passe, un nom d'élément ni un contenu.
  // Exception écrite (D42-75) : un partage REÇU garde son lien (`lien`, sorte « recu », avec un
  // compte seulement), jamais le mot de passe : la forme « #K.mdp » est refusée par nettoyer.
  // Exception écrite (5 décembre ; décision du propriétaire du 6 décembre, campagne d'essais,
  // n° 20 : « Copier le lien » dans Partages) : un ENVOI garde aussi son lien de partage, même
  // forme sans mot de passe (LIEN_RECU), facultatif pour les envois plus anciens.
  // `cause` (PG-6, campagne d'essais du 6 décembre) : cause de destruction d'un envoi, une valeur
  // d'une liste fermée (CAUSES) dite par le serveur au détenteur du lien de gestion ; rien de secret.
  it("Partages : indexedDB lu par storage/partages.svelte.ts seulement, liste fermée des champs, ni mot de passe ni lien de partage", () => {
    const live = files.find((f) => f.rel === "storage/partages.svelte.ts")!;
    expect(live.text).toMatch(/indexedDB/);
    expect(live.text).not.toMatch(/localStorage|document\.cookie/);
    expect(offenders(/shhdrop-partages/, (r) => r !== "storage/partages.ts")).toEqual([]);
    const store = files.find((f) => f.rel === "storage/partages.ts")!.text;
    expect(store).not.toMatch(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket/);
    const type = store.match(/export type Partage = \{([\s\S]*?)\n\};/)![1]!;
    const fields = [...type.matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]);
    expect(fields).toEqual(["id", "sorte", "origine", "gestion", "invitation", "lien", "nom", "retour", "scelle", "taille", "elements", "creeLe", "echeance", "ouvertures", "ouverturesMax", "etat", "vuLe", "finLe", "detruitIci", "cause"]);
    expect(fields.filter((f) => f !== "lien").join(" ")).not.toMatch(/password|motDePasse|mdp|link\b|lien\b|items\b|contenu|content/i);
    // `lien` : partage reçu seulement, sans mot de passe (« #K » ou « #lK », jamais « #K.mdp »).
    expect(store).toMatch(/const recu = o\.sorte === "recu";\n\s+if \(recu && \(typeof o\.lien !== "string" \|\| !LIEN_RECU\.test\(o\.lien\)\)\) return null;/);
    expect(store).toMatch(/const lienEnvoi = o\.sorte === "envoi" && o\.lien !== undefined;\n\s+if \(lienEnvoi && \(typeof o\.lien !== "string" \|\| !LIEN_RECU\.test\(o\.lien\)\)\) return null;/);
    expect(store).toMatch(/export const LIEN_RECU = \/\^https\?:\\\/\\\/\[\^#\\s\]\+\\\/s#l\?\[A-Za-z0-9_-\]\{43\}\$\/;/);
  });
  // D42-22 : exception écrite, l'octroi d'ouverture gardé chiffré pour revenir jusqu'à
  // l'échéance (storage/returns.ts, mécanisme de storage/idb.ts : AES-GCM, clé non
  // extractible, base IndexedDB à part). Il lit `indexedDB` lui-même ; jamais localStorage,
  // sessionStorage ni cookie ;
  // l'entrée n'a que l'étiquette, l'octroi et l'échéance (jamais K_lien ni mot de passe).
  it("retours : indexedDB seulement, entrée sans K_lien ni mot de passe", () => {
    const r = files.find((f) => f.rel === "storage/returns.ts")!;
    expect(r.text).toMatch(/indexedDB/);
    expect(r.text).not.toMatch(/localStorage|document\.cookie|sessionStorage/);
    const type = r.text.match(/export type ReturnEntry = \{([\s\S]*?)\n\};/)![1]!;
    expect([...type.matchAll(/^\s+(\w+):/gm)].map((m) => m[1])).toEqual(["tag", "grant", "expiresAt"]);
  });
  // Conception compte §8.5, §9, §15 : web/src/account/ est le seul détenteur du jeton
  // de session, de K_compte et de s_profil. Une seule couche réseau (account/api.ts) : X-Shh-Session
  // n'est écrit que là ; la base `shhdrop-compte` (session gardée, exception écrite, chiffrée
  // par une clé non extractible) n'est nommée et lue que par account/persist.ts ; aucun cookie.
  it("compte : X-Shh-Session seulement dans account/api.ts, seul fichier du compte qui fait des requêtes", () => {
    expect(offenders(/X-Shh-Session/i, (r) => r !== "account/api.ts")).toEqual([]);
    expect(files.find((f) => f.rel === "account/api.ts")?.text).toMatch(/X-Shh-Session/);
    expect(offenders(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r.startsWith("account/") && r !== "account/api.ts")).toEqual([]);
    expect(offenders(/XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r === "account/api.ts")).toEqual([]);
    // keepalive : seulement pour la déconnexion, pour qu'elle parte même si
    // l'onglet se ferme aussitôt ; aucune autre requête ne survit à la page.
    const apiTs = files.find((f) => f.rel === "account/api.ts")!.text;
    expect([...apiTs.matchAll(/keepalive: true/g)]).toHaveLength(2); // l'option d'appel, et son seul usage
    expect(apiTs).toMatch(/export async function deconnexion[\s\S]{0,160}keepalive: true/);
  });
  // Conception du paiement §5.2, §6.1 : le pass P ne part que dans X-Shh-Pass, écrit seulement par
  // paiement/api.ts (seul fichier du paiement qui fait des requêtes) ; la base `shhdrop-pass`
  // (exception écrite, chiffrée par une clé non extractible) n'est nommée et lue que par
  // paiement/pass.ts ; aucun localStorage, sessionStorage ni cookie.
  it("paiement : X-Shh-Pass seulement dans paiement/api.ts, base shhdrop-pass seulement dans paiement/pass.ts", () => {
    expect(offenders(/X-Shh-Pass/i, (r) => r !== "paiement/api.ts")).toEqual([]);
    expect(files.find((f) => f.rel === "paiement/api.ts")?.text).toMatch(/X-Shh-Pass/);
    // Exception : lecture du module WebAssembly des jetons (source*.ts, avec son empreinte en
    // production, comme le salon), jamais une requête au serveur.
    expect(offenders(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r.startsWith("paiement/") && r !== "paiement/api.ts" && !/^paiement\/source(\.verified)?\.ts$/.test(r))).toEqual([]);
    expect(offenders(/\/api\//, (r) => /^paiement\/source/.test(r))).toEqual([]);
    expect(offenders(/shhdrop-pass/, (r) => r !== "paiement/pass.ts")).toEqual([]);
    expect(files.find((f) => f.rel === "paiement/pass.ts")?.text).toMatch(/indexedDB/);
    expect(offenders(/localStorage|sessionStorage|document\.cookie/, (r) => r.startsWith("paiement/"))).toEqual([]);
  });
  // Conception du compte par passkey §9, §14 : navigator.credentials seulement dans
  // account/navigateur.ts (la démo le remplace par une passkey simulée), utilisé par account/webauthn.ts ;
  // ni l'un ni l'autre ne fait de requête ; et aucune requête entre le geste et l'appel
  // au navigateur (Safari annule la cérémonie) : dans les fonctions de session appelées par un
  // geste, rien de api.* avant creer(/ obtenir(/ prfApresCreation(sauf le rechargement d'une
  // cérémonie échue (« if (!fraiche(c)) »), qui n'arrive que si l'écran ne l'a pas chargée.
  it("compte : navigator.credentials seulement dans account/navigateur.ts ; aucune requête entre le geste et la cérémonie", () => {
    const sansCommentaires = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
    expect(files.filter((f) => f.rel !== "account/navigateur.ts" && /navigator\s*\??\.\s*credentials|\bcredentials\s*\??\.\s*(?:create|get)\s*\(|PublicKeyCredential\b/.test(sansCommentaires(f.text))).map((f) => f.rel)).toEqual([]);
    expect(files.find((f) => f.rel === "account/navigateur.ts")!.text).toMatch(/navigator\?\.credentials/);
    for (const r of ["account/navigateur.ts", "account/navigateur.demo.ts", "account/webauthn.ts"]) expect(files.find((f) => f.rel === r)!.text, r).not.toMatch(/\bfetch\b|api\./);
    const s = files.find((f) => f.rel === "account/session.svelte.ts")!.text;
    const gestes: [string, RegExp][] = [
      ["creerPasskey", /\bcreer\(/],
      ["ajouterPasskey", /\bcreer\(/],
      ["deuxiemeGeste", /prfApresCreation\(/],
      ["deuxiemeGesteAjout", /prfApresCreation\(/],
      ["seConnecter", /\bobtenir\(/],
      ["reauthLien", /\bobtenir\(/],
      // Confirmation de la liste de « Salons » (décision du propriétaire du 6 décembre).
      ["confirmerSalons", /\bobtenir\(/],
    ];
    for (const [nom, appel] of gestes) {
      const debut = s.search(new RegExp(`(?:export )?async function ${nom}\\(`));
      expect(debut, nom).toBeGreaterThan(-1);
      const corps = s.slice(debut, s.indexOf("\n}\n", debut));
      const i = corps.search(appel);
      expect(i, nom).toBeGreaterThan(-1);
      const avant = corps.slice(0, i).replace(/if \(!fraiche\(c\)\) c = \{[^\n]*\n/g, "");
      // Ni requête, ni preuve anti-robot (décision du 26 novembre : demandée après la cérémonie).
      expect(avant, nom).not.toMatch(/\bapi\.|\bfetch\b|preparer[A-Z]|\bpreuve\(|[Pp]reuve\(\)/);
    }
    // seConnecter demande la preuve APRÈS obtenir( et la joint à connexion/fin.
    const sc = s.slice(s.search(/export async function seConnecter\(/));
    const corpsSc = sc.slice(0, sc.indexOf("\n}\n"));
    expect(corpsSc.search(/await preuve\(\)/)).toBeGreaterThan(corpsSc.search(/\bobtenir\(/));
    expect(corpsSc).toMatch(/api\.connexionFin\([^\n]*await preuve\(\)\)/);
    // Écran de connexion : la preuve est passée comme fonction, jamais calculée ou attendue avant
    // seConnecter ; le geste ne fait rien d'autre avant la cérémonie.
    const cx = files.find((f) => f.rel === "routes/compte/Connexion.svelte")!.text;
    const geste = cx.slice(cx.search(/async function connecter\(/));
    const avantSc = geste.slice(0, geste.search(/seConnecter\(/));
    expect(avantSc.replace(/await $/, "")).not.toMatch(/preuve\(|obtenirPreuve|fetch|preparer[A-Z]|await /);
    expect(geste).toMatch(/seConnecter\(mobile \? "defaut" : "hybride", preuve\)/);
  });
  it("compte : s_profil et K_compte seulement dans account/", () => {
    expect(offenders(/s_profil|sProfil|kCompte|K_compte/, (r) => !r.startsWith("account/") && !r.startsWith("engine/"))).toEqual([]);
  });
  it("compte : base shhdrop-compte nommée et lue seulement par account/persist.ts, sans localStorage ni sessionStorage", () => {
    expect(offenders(/shhdrop-compte/, (r) => r !== "account/persist.ts")).toEqual([]);
    const p = files.find((f) => f.rel === "account/persist.ts")!;
    expect(p.text).toMatch(/shhdrop-compte/);
    expect(p.text).toMatch(/indexedDB/);
    expect(offenders(/localStorage|sessionStorage|document\.cookie/, (r) => r.startsWith("account/"))).toEqual([]);
  });
  // D42-119 : la clé d'appareil vit dans sa propre base, nommée seulement par account/appareil.ts,
  // créée non extractible ; jamais effacée par « Se déconnecter » (persist.ts ne la nomme pas).
  it("compte : base shhdrop-appareil nommée seulement par account/appareil.ts, clé ECDSA non extractible", () => {
    expect(offenders(/shhdrop-appareil/, (r) => r !== "account/appareil.ts")).toEqual([]);
    const a = files.find((f) => f.rel === "account/appareil.ts")!.text;
    expect(a).toMatch(/generateKey\(ALGO, false, \["sign"\]\)/);
    expect(a).not.toMatch(/exportKey\("(pkcs8|jwk)"/);
  });
  // Les écrans ne voient du compte que son état (account/session.svelte.ts), et seulement derrière
  // le drapeau de construction __COMPTES__ (faux par défaut : aucun code du compte dans le site).
  // Décision du propriétaire du 6 décembre : code d'accès retiré, confirmation par passkey sur
  // Salons. La confirmation passe par le compte (account/session.svelte seulement), ne fait aucune
  // requête elle-même, et le geste lance la cérémonie sans rien attendre avant. Plus de passkey
  // locale ni de code : aucune trace de l'ancien verrou.
  it("confirmation de Salons : seulement account/session.svelte ; rien attendu entre le geste et la cérémonie ; code d'accès retiré", () => {
    const RE_ACCOUNT = new RegExp(`(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\/account\\/(${NQ}*)${Q}`, "g");
    const v = files.find((f) => f.rel === "salon/confirmation.svelte.ts")!;
    expect([...v.text.matchAll(RE_ACCOUNT)].map((m) => m[1])).toEqual(["session.svelte"]);
    expect(v.text).not.toMatch(/\bfetch\b|\bapi\.|WebSocket/);
    const geste = v.text.slice(v.text.search(/export async function confirmer\(/));
    // Le « await » de la cérémonie elle-même (« r = await deps.compte.confirmer(… ») n'est pas
    // une attente avant elle (même lecture que pour Connexion.svelte).
    const avant = geste.slice(0, geste.search(/deps\.compte\.confirmer\(/));
    expect(avant.replace(/await $/, "")).not.toMatch(/\bawait\b/);
    // Le verrou d'ouverture (16 décembre) n'est pas l'ancien code d'accès : seuls ses deux fichiers.
    expect(files.map((f) => f.rel).filter((r) => /verrou|VerrouEcran|BoutonVerrouiller/.test(r))).toEqual(["app/verrou.svelte.ts"]);
    expect(offenders(/cleVerrouCode|cleVerrouPrf|REGLAGE_VERROU|plateformeDisponible|isUserVerifyingPlatformAuthenticatorAvailable/, () => true)).toEqual([]);
  });
  it("compte : les écrans n'importent que account/session.svelte, et tout import du compte est derrière __COMPTES__", () => {
    const RE_ACCOUNT = new RegExp(`(?:from\\s*|import\\s*\\(\\s*|import\\s+)${Q}${NQ}*\\/account\\/(${NQ}*)${Q}`, "g");
    // Exception écrite (D42-75) : la page « /s » (open/main.ts) lit LOCALEMENT si une session est
    // gardée (account/persist.ts, sessionGardee : rien de déchiffré, aucune requête), pour garder
    // un partage reçu seulement avec un compte connecté ; jamais le reste du compte.
    // Même exception pour les pages d'information et l'accueil (pages/demarrer.ts, 5 décembre) : la
    // barre du haut dit « Mon compte » au lieu de « Se connecter » quand une session est gardée.
    for (const rel of ["open/main.ts", "pages/demarrer.ts"]) {
      const o = files.find((f) => f.rel === rel)!;
      expect([...o.text.matchAll(RE_ACCOUNT)].map((m) => m[1]), rel).toEqual(["persist"]);
      expect(o.text, rel).toMatch(/import \{ idbDuNavigateur, sessionGardee \} from "\.\.\/account\/persist";/);
      expect(o.text, rel).toMatch(/__COMPTES__/);
    }
    // Exception écrite (messagerie, 14 décembre) : contacts/, chargé à la demande depuis le compte
    // (qui lui donne l'en-tête de session et le coffre privé), reprend les erreurs et le Net de
    // account/api.ts et les types du coffre (account/vaults.ts) ; rien d'autre du compte.
    for (const f of files.filter((x) => x.rel.startsWith("contacts/")))
      expect([...f.text.matchAll(RE_ACCOUNT)].map((m) => m[1]).filter((t) => t !== "api" && t !== "vaults"), f.rel).toEqual([]);
    // Exception écrite (messagerie, 15 décembre ; plan du transport, décision 16) : l'état de la
    // messagerie (messagerie/etat.ts) est gardé par les trois fonctions `messagerie/…` de
    // account/persist.ts, seul fichier qui nomme la base du compte, et s'y inscrit pour être fermé
    // avant l'effacement de la déconnexion (revue finale, T8) ; rien d'autre du compte.
    const etat = files.find((f) => f.rel === "messagerie/etat.ts")!;
    expect([...etat.text.matchAll(RE_ACCOUNT)].map((m) => m[1])).toEqual(["persist"]);
    expect(etat.text).toMatch(/import \{ ecrireMessagerie, effacerMessagerie, inscrireAvantEffacer, lireMessagerie \} from "\.\.\/account\/persist";/);
    // Exception écrite (messagerie, 15 décembre ; plan du transport, tâche 9) : la connexion des
    // boîtes (messagerie/transport.ts) reprend le Net de account/api.ts, comme contacts/ ; rien
    // d'autre du compte.
    const reseau = ["messagerie/transport.ts"];
    for (const rel of reseau) expect([...files.find((f) => f.rel === rel)!.text.matchAll(RE_ACCOUNT)].map((m) => m[1]), rel).toEqual(["api"]);
    // Exception écrite (messagerie, 15 décembre ; plan du transport, tâche 10) : les conversations
    // (messagerie/conversations.ts), ouvertes par contacts/, reprennent comme lui le Net de
    // account/api.ts et le coffre privé (account/vaults.ts : S_conv) ; rien d'autre du compte.
    const conversations = files.find((f) => f.rel === "messagerie/conversations.ts")!;
    expect([...new Set([...conversations.text.matchAll(RE_ACCOUNT)].map((m) => m[1]))].sort()).toEqual(["api", "vaults"]);
    for (const f of files.filter((x) => !x.rel.startsWith("account/") && !x.rel.startsWith("contacts/") && x.rel !== "open/main.ts" && x.rel !== "pages/demarrer.ts" && x.rel !== "messagerie/etat.ts" && x.rel !== conversations.rel && !reseau.includes(x.rel))) {
      const targets = [...f.text.matchAll(RE_ACCOUNT)].map((m) => m[1]);
      if (targets.length === 0) continue;
      expect(targets.filter((t) => !/^session\.svelte(?:\.ts|\.js)?$/.test(t!)), f.rel).toEqual([]);
      expect(f.text, f.rel).toMatch(/__COMPTES__/);
    }
  });
  // Messagerie (plan du transport, tâche 9 ; lot du 16 décembre, tâche 7) : aucune requête HTTP,
  // tout passe par le WebSocket de messagerie/transport.ts (création et point compris) ; aucune
  // requête HTTP vers /api/boxes nulle part ; aucun stockage navigateur (l'état passe par
  // account/persist.ts, messagerie/etat.ts).
  it("messagerie : aucun fetch, WebSocket seulement dans messagerie/transport.ts, aucune requête HTTP vers /api/boxes, aucun stockage navigateur", () => {
    expect(offenders(/\bfetch\b|XMLHttpRequest|sendBeacon|EventSource/, (r) => r.startsWith("messagerie/"))).toEqual([]);
    expect(offenders(/\/api\/boxes(?!\/ws\b)/, () => true)).toEqual([]);
    expect(files.filter((f) => f.text.includes("/api/boxes/ws")).map((f) => f.rel)).toEqual(["messagerie/transport.ts"]);
    expect(offenders(/\bWebSocket\b/, (r) => r.startsWith("messagerie/") && !webSocketPermis(r))).toEqual([]);
    expect(offenders(/localStorage|sessionStorage|indexedDB|document\.cookie/, (r) => r.startsWith("messagerie/"))).toEqual([]);
  });

  // Contacts de la messagerie : une seule couche réseau (contacts/api.ts), aucun stockage navigateur
  // (coffre privé du compte seulement ; le reste en mémoire à l'étape 1).
  it("contacts : fetch seulement dans contacts/api.ts, aucun stockage navigateur", () => {
    expect(offenders(/\bfetch\b|XMLHttpRequest|sendBeacon|WebSocket|EventSource/, (r) => r.startsWith("contacts/") && r !== "contacts/api.ts")).toEqual([]);
    expect(offenders(/localStorage|sessionStorage|indexedDB|document\.cookie/, (r) => r.startsWith("contacts/"))).toEqual([]);
  });
  // Salon : une seule couche réseau par sorte. Requêtes HTTP du salon seulement dans
  // salon/api.ts (la création avec session : account/api.ts) ; le WebSocket du salon seulement dans
  // salon/client.ts, nulle part ailleurs dans le site ; aucun stockage navigateur dans salon/.
  it("salon : fetch seulement dans salon/api.ts, WebSocket seulement dans salon/client.ts (et salon.svelte.ts qui le crée)", () => {
    expect(offenders(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|EventSource/, (r) => r.startsWith("salon/") && r !== "salon/api.ts" && r !== "salon/source.ts" && r !== "salon/source.verified.ts" && r !== "salon/onde-vocal.ts")).toEqual([]);
    // Exception écrite (9 décembre, I2) : salon/onde-vocal.ts relit l'adresse blob: d'une pièce déjà
    // déchiffrée en mémoire, jamais le réseau (une seule lecture, gardée par « blob: » ; onde-vocal.test.ts).
    expect(files.find((f) => f.rel === "salon/onde-vocal.ts")!.text).toMatch(/if \(!url\.startsWith\("blob:"\)\) return null;/);
    expect(offenders(/\bnew\s+WebSocket\b/, (r) => !newWebSocketPermis(r))).toEqual([]);
    expect(offenders(/\bWebSocket\b/, (r) => !webSocketPermis(r))).toEqual([]);
    expect(offenders(/localStorage|sessionStorage|indexedDB|document\.cookie/, (r) => (r.startsWith("salon/") && r !== "salon/preuve.ts" && r !== "salon/liens.ts") || r.startsWith("routes/salon/"))).toEqual([]);
    // Lien du salon de l'onglet (décision du propriétaire du 6 décembre, campagne d'essais, n° 4),
    // exception écrite : salon/liens.ts seul, sessionStorage seulement (jamais localStorage,
    // IndexedDB ni cookie), une seule clé, chiffrée (16 décembre : clé non extractible de
    // salon/preuve.ts, cleOnglet ; jamais le lien en clair).
    const li = files.find((f) => f.rel === "salon/liens.ts")!;
    expect(li.text).not.toMatch(/localStorage|indexedDB|document\.cookie/);
    expect(li.text.match(/sessionStorage\.setItem\(/g)?.length).toBe(1);
    expect(li.text).toMatch(/sessionStorage\.setItem\(CLE_ONGLET, b64u\(iv\) \+ "\." \+ b64u\(ct\)\)/);
    // Preuve de membre (D41-26), exception écrite : base `shhdrop-salon` nommée et lue seulement
    // par salon/preuve.ts, jamais localStorage, sessionStorage ni cookie ; aucun mot de passe.
    const pv = files.find((f) => f.rel === "salon/preuve.ts")!;
    expect(pv.text).toMatch(/indexedDB/);
    expect(pv.text).not.toMatch(/localStorage|sessionStorage|document\.cookie|\bmdp\b|motDePasse/);
    expect(offenders(/shhdrop-salon"/, (r) => r !== "salon/preuve.ts")).toEqual([]);
  });
  // La graine R en clair (seedBytes, seedFromBytes) ne sert qu'aux pièces du
  // salon, où elle voyage dans un message MLS ; jamais dans un partage (R y reste dans l'enveloppe).
  // salon/pieces.worker.ts : Worker de chiffrement d'une pièce du salon (décision du propriétaire du
  // 6 décembre, campagne d'essais, SM-1), qui tire la graine et la rend à salon/pieces.ts.
  it("salon : seedBytes et seedFromBytes seulement dans salon/pieces.ts, son Worker salon/pieces.worker.ts (et engine/)", () =>
    expect(offenders(/\bseed(?:Bytes|FromBytes)\b/, (r) => r !== "salon/pieces.ts" && r !== "salon/pieces.worker.ts" && !r.startsWith("engine/"))).toEqual([]));
  // Exigence C-3 33 (spec salon v3 §15.2) : S_gestion n'est jamais montré au serveur, seulement
  // J_gestion (jetonGestion) ; aucun en-tête X-Shh-Manage n'est écrit hors de salon/api.ts et account/api.ts.
  it("salon : X-Shh-Manage du salon écrit seulement par salon/api.ts et account/api.ts", () => {
    expect(offenders(/["']X-Shh-Manage["']\s*:/, (r) => r.startsWith("salon/") && r !== "salon/api.ts")).toEqual([]);
    expect(offenders(/X-Shh-Manage/, (r) => r.startsWith("routes/salon/"))).toEqual([]);
  });
  // ui/section.ts : identifiant de section de l'accueil (lettres, chiffres, tirets), le temps
  // d'un rechargement ; rien de secret. salon/liens.ts : lien du salon de l'onglet (décision du
  // propriétaire du 6 décembre, campagne d'essais, n° 4 ; règle détaillée plus haut, test du salon).
  it("sessionStorage seulement dans session/open-grant.ts, ui/section.ts, storage/partages.svelte.ts (partages sans compte, D42-73) et salon/liens.ts (n° 4)", () =>
    expect(offenders(/sessionStorage/, (r) => r !== "session/open-grant.ts" && r !== "ui/section.ts" && r !== "storage/partages.svelte.ts" && r !== "salon/liens.ts")).toEqual([]));
  it("pas de console.log", () => expect(offenders(/console\.log/)).toEqual([]));
  // Exception démo (UI §14.3) : le faux serveur de la démo garde son état (ce que garderait le
  // vrai serveur : empreintes, segments chiffrés) en IndexedDB, rangé par onglet (identifiant
  // en sessionStorage), pour qu'un rechargement retrouve le partage. Seulement dans
  // demo/persist.ts, jamais dans le build de production (demoGuard, check-dist).
  it("démo : stockage navigateur seulement dans demo/persist.ts", () => {
    const demoFiles = walk(join(srcDir, "demo"))
      .filter((a) => /\.(ts|svelte)$/.test(a) && !/\.test\.ts$/.test(a))
      .map((a) => ({ rel: relative(srcDir, a).split(sep).join("/"), text: readFileSync(a, "utf8") }));
    const bad = demoFiles.filter((f) => f.rel !== "demo/persist.ts" && /localStorage|indexedDB|sessionStorage|document\.cookie/.test(f.text));
    expect(bad.map((f) => f.rel)).toEqual([]);
    const p = demoFiles.find((f) => f.rel === "demo/persist.ts");
    expect(p?.text).not.toMatch(/localStorage|document\.cookie/);
  });

  // UI §20.2 S6 et §20.4 (poussière) : styles par CSSOM et WAAPI seulement, aucune lecture de
  // pixels du contenu hors des visionneuses. Ces deux règles valent pour TOUS les sources.
  const everySource = walk(srcDir)
    .map((abs) => ({ rel: relative(srcDir, abs).split(sep).join("/"), abs }))
    .filter((f) => /\.(ts|svelte)$/.test(f.rel) && !/\.test\.ts$/.test(f.rel) && !f.rel.endsWith(".d.ts"))
    .map((f) => ({ ...f, text: readFileSync(f.abs, "utf8") }));
  it("jamais setAttribute(\"style\") (CSSOM seulement, S6), dans tout src/", () =>
    expect(everySource.filter((f) => /setAttribute\s*\(\s*["'`]style["'`]/.test(f.text)).map((f) => f.rel)).toEqual([]));
  // Préproduction (risque PP1) : toute requête du site porte le témoin __Host-shh_preprod
  // (Caddy le retire avant le serveur Go) ; jamais de cookie vers une autre origine.
  it("credentials: \"same-origin\" seulement (ni omit, ni include), dans tout src/", () =>
    expect(everySource.filter((f) => /credentials:\s*["'`](?!same-origin["'`])|withCredentials\s*=\s*true/.test(f.text)).map((f) => f.rel)).toEqual([]));
  it("aucun document.cookie, dans tout src/ (démo comprise)", () =>
    expect(everySource.filter((f) => /document\.cookie/.test(f.text)).map((f) => f.rel)).toEqual([]));

  // Empreinte de l'appareil : aucune API qui sert surtout à reconnaître
  // un navigateur, dans tout src/ (démo comprise). Seuls les usages de cette liste, relus un par
  // un, sont admis, chacun pour sa raison ; une entrée qui ne sert plus fait échouer le test.
  // Les commentaires de ligne entière sont ignorés ; tout le reste compte (chaînes comprises).
  const FINGERPRINT: Record<string, RegExp> = {
    getBattery: /\bgetBattery\b/,
    hardwareConcurrency: /\bhardwareConcurrency\b/,
    "navigator.plugins": /\bnavigator\s*\??\.\s*plugins\b/,
    deviceMemory: /\bdeviceMemory\b/,
    toDataURL: /\btoDataURL\b/,
    getImageData: /\bgetImageData\b/,
    toBlob: /\.\s*toBlob\s*\(/,
    convertToBlob: /\bconvertToBlob\b/,
  };
  const FINGERPRINT_ALLOWED: Record<string, { apis: string[]; why: string }> = {
    "ui/avatar.ts": { apis: ["toBlob"], why: "réencode la photo de profil choisie par la personne (sans EXIF), jamais une toile de test" },
    "media/capture.ts": { apis: ["toBlob"], why: "photo prise avec la caméra, réencodée en JPEG pour l'envoyer chiffrée" },
    "app/env.ts": { apis: ["deviceMemory"], why: "prévenir avant un fichier de plus de 200 Mio sur un appareil à petite mémoire ; lu sur place, jamais envoyé" },
  };
  const codeOnly = (text: string) =>
    text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !/^\s*\/\//.test(l))
      .join("\n");
  it("API d'empreinte (getBattery, hardwareConcurrency, navigator.plugins, deviceMemory, lecture d'une toile) : seulement les usages admis", () => {
    const found: Record<string, string[]> = {};
    for (const f of everySource) {
      const code = codeOnly(f.text);
      const apis = Object.entries(FINGERPRINT)
        .filter(([, re]) => re.test(code))
        .map(([k]) => k);
      if (apis.length) found[f.rel] = apis;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(FINGERPRINT_ALLOWED).map(([k, v]) => [k, v.apis])));
    for (const v of Object.values(FINGERPRINT_ALLOWED)) expect(v.why.length).toBeGreaterThan(20);
  });
  it("API d'empreinte : la règle voit bien ces appels (témoins)", () => {
    const hit = (s: string) => Object.values(FINGERPRINT).some((re) => re.test(codeOnly(s)));
    for (const s of ["await navigator.getBattery()", "navigator.hardwareConcurrency", "navigator.plugins.length", "navigator?.plugins", "(navigator as any).deviceMemory", "c.toDataURL()", "ctx.getImageData(0, 0, 1, 1)", "canvas.toBlob(cb)", "await off.convertToBlob()"])
      expect(hit(s), s).toBe(true);
    for (const s of ["// navigator.deviceMemory dans un commentaire", "/** canvas.toBlob */", "blob.arrayBuffer()", "cfg.plugins"]) expect(hit(s), s).toBe(false);
  });

  // (spec §28.3, §41.6) : l'écrivain .zip, les visionneuses et les écrans sont importés
  // statiquement ; aucun import() dynamique hors de main.ts (démo).
  it("aucun import() dynamique dans zip/, viewers/, flows/, ui/, routes/", () =>
    expect(
      everySource
        .filter((f) => /^(zip|viewers|flows|ui|routes)\//.test(f.rel) && /\bimport\s*\(/.test(f.text))
        .map((f) => f.rel),
    ).toEqual([]));

  it("demo/ importé seulement par main.ts, pages/demarrer.ts et open/main.ts, sous la forme import(\"…/demo/install\")", () => {
    for (const f of files) {
      const found = f.text.match(RE_DEMO_IMPORT) ?? [];
      if (f.rel === "main.ts") {
        for (const m of found) expect(m).toBe('import("./demo/install")');
      } else if (f.rel === "pages/demarrer.ts" || f.rel === "open/main.ts") {
        // Pages séparées et page « /s » : même installation de la démo, même condition.
        for (const m of found) expect(m).toBe('import("../demo/install")');
      } else {
        expect({ file: f.rel, found }).toEqual({ file: f.rel, found: [] });
      }
    }
  });
});

describe("marque de démo", () => {
  const MARK_RE = /__SHH_DEMO__/;
  const all = walk(srcDir)
    .map((abs) => ({ abs, rel: relative(srcDir, abs).split(sep).join("/") }))
    .filter((f) => /\.(ts|svelte)$/.test(f.rel) && !/\.test\.ts$/.test(f.rel));

  it("chaque module de src/demo/ porte la marque", () => {
    const demo = all.filter((f) => f.rel.startsWith("demo/"));
    expect(demo.length).toBeGreaterThanOrEqual(4);
    for (const f of demo) expect(readFileSync(f.abs, "utf8"), f.rel).toMatch(/const MARK = "__SHH_DEMO__"/);
  });

  it("aucun fichier hors de src/demo/ ne porte la marque (app/demo-hooks.ts compris)", () => {
    const out = all.filter((f) => !f.rel.startsWith("demo/") && MARK_RE.test(readFileSync(f.abs, "utf8"))).map((f) => f.rel);
    expect(out).toEqual([]);
  });
});

describe("motifs des règles", () => {
  const matches = (re: RegExp, text: string) => new RegExp(re.source, re.flags.replace("g", "")).test(text);

  it("WebSocket : un autre fichier de messagerie/ (ou hors de salon/) est refusé", () => {
    for (const r of ["messagerie/transport.ts", "salon/client.ts", "salon/salon.svelte.ts"]) expect(webSocketPermis(r), r).toBe(true);
    for (const r of ["messagerie/conversations.ts", "messagerie/etat.ts", "contacts/contacts.ts", "app/messagerie/transport.ts"]) expect(webSocketPermis(r), r).toBe(false);
    for (const r of ["messagerie/transport.ts", "salon/salon.svelte.ts"]) expect(newWebSocketPermis(r), r).toBe(true);
    for (const r of ["salon/client.ts", "messagerie/conversations.ts"]) expect(newWebSocketPermis(r), r).toBe(false);
  });

  it("style : attribut texte ou expression", () => {
    for (const t of ['<div style="color:red">', "<div style='x'>", "<div style={s}>", "<div style = {`a:${b}`}>", "<div style=`x`>", "<div style=color:red>", "<div {style}>", "<div class=\"a\" {style} id=\"b\">"])
      expect(matches(RE_STYLE_ATTR, t), t).toBe(true);
    for (const t of ["<div class:on={x}>", "<div style:color={c}>", "<style>a{}</style>", "const lifestyle = 1", "const style = { a: 1 };", "let { style } = $props();", "<div data-style=\"a\">"])
      expect(matches(RE_STYLE_ATTR, t), t).toBe(false);
  });

  it("imports interdits dans les écrans : toutes les écritures", () => {
    for (const t of [
      'import { a } from "../transfer/api"',
      "import x from '../crypto/keys'",
      'import("../transfer/api")',
      "import(`../transfer/api`)",
      'import "../crypto/boot"',
      'import { a } from "../transfer"',
      'import("../crypto")',
      "import(`../crypto`)",
      'import { a } from "../transfer.ts"',
      'import("../crypto.js")',
      "import(`../transfer/api.ts`)",
      'import { a } from "../engine"',
      'import { a } from "../engine/index"',
      'import { a } from "../engine/load.ts"',
      'import("../engine/argon2")',
      'import { a } from "../engine/pured"',
    ])
      expect(matches(RE_FORBIDDEN_IMPORT, t), t).toBe(true);
    for (const t of ['import { a } from "../engine/pure"', 'import { a } from "../engine/pure.ts"', 'import { a } from "../ui/transfer-badge"', 'import { a } from "./transferred"', 'import { a } from "node:crypto"'])
      expect(matches(RE_FORBIDDEN_IMPORT, t), t).toBe(false);
  });

  it("demo : import avec ou sans barre finale, guillemets ou gabarit", () => {
    for (const t of [
      'import("./demo/install")',
      "import(`./demo/install`)",
      'import("./demo")',
      "import('./demo')",
      "import(`./demo`)",
      'import { x } from "./demo"',
      'import "../demo/install"',
      'import("./demo.ts")',
      "import(`./demo.js`)",
      'import { x } from "./demo/install.ts"',
    ])
      expect(matches(RE_DEMO_IMPORT, t), t).toBe(true);
    for (const t of ['import { x } from "./demographie"', 'import { x } from "./ui/predemo"'])
      expect(matches(RE_DEMO_IMPORT, t), t).toBe(false);
  });

  it("demo : le motif capture l'import entier (forme exacte exigée dans main.ts)", () => {
    expect("import(`./demo`)".match(RE_DEMO_IMPORT)).toEqual(["import(`./demo`)"]);
    expect('import("./demo/install")'.match(RE_DEMO_IMPORT)).toEqual(['import("./demo/install")']);
  });
});

describe("vite.config.ts résolu", () => {
  it("assetsInlineLimit 0 et pas de polyfill modulepreload", async () => {
    const cfg = await resolveConfig(
      { configFile: join(webDir, "vite.config.ts"), root: webDir },
      "build",
    );
    expect(cfg.build.assetsInlineLimit).toBe(0);
    const mp = cfg.build.modulePreload;
    expect(mp).not.toBe(false);
    expect(typeof mp === "object" && mp.polyfill).toBe(false);
    expect(cfg.build.sourcemap).toBe(false);
  });

  it("production : base /, sortie dist, garde demoGuard, sans demoMeta", async () => {
    const cfg = await resolveConfig({ configFile: join(webDir, "vite.config.ts"), root: webDir }, "build");
    expect(cfg.base).toBe("/");
    expect(cfg.build.outDir).toBe("dist");
    const names = cfg.plugins.map((p) => p.name);
    expect(names).toContain("shh-demo-guard");
    expect(names).not.toContain("shh-demo-meta");
  });

  // Drapeau de construction __COMPTES__, faux par défaut et toujours faux
  // dans la démo (aucun serveur) ; vrai seulement si SHH_SITE_COMPTES=1 au build de production.
  it("__COMPTES__ : false par défaut en production, true avec SHH_SITE_COMPTES=1, toujours dans la démo (compte essayable)", async () => {
    const define = async (mode: string | undefined, env: string | undefined) => {
      const was = process.env.SHH_SITE_COMPTES;
      if (env === undefined) delete process.env.SHH_SITE_COMPTES;
      else process.env.SHH_SITE_COMPTES = env;
      try {
        return (await resolveConfig({ configFile: join(webDir, "vite.config.ts"), root: webDir, mode }, "build")).define?.__COMPTES__;
      } finally {
        if (was === undefined) delete process.env.SHH_SITE_COMPTES;
        else process.env.SHH_SITE_COMPTES = was;
      }
    };
    expect(await define(undefined, undefined)).toBe("false");
    expect(await define(undefined, "0")).toBe("false");
    expect(await define(undefined, "true")).toBe("false");
    expect(await define(undefined, "1")).toBe("true");
    expect(await define("demo", undefined)).toBe("true");
    expect(await define("demo", "1")).toBe("true");
  });

  // App.svelte ne voit les pages du compte que par routes/compte/pages.ts,
  // remplacé par pages.off.ts (aucun import) sans __COMPTES__ : ni le module de compte ni le moteur
  // du salon n'entrent alors dans le graphe du site.
  it("pages du compte : App.svelte → routes/compte/pages seulement ; pages.off.ts sans __COMPTES__", () => {
    const app = files.find((f) => f.rel === "App.svelte")!.text;
    // Aucun module de account/ importé (les adresses de pages « /account/sign-in » ne sont pas des imports).
    expect(app).not.toMatch(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`][^"'`]*\/account\//);
    expect([...app.matchAll(/from\s*"(\.\/routes\/compte\/[^"]*)"/g)].map((m) => m[1])).toEqual(["./routes/compte/pages"]);
    const off = readFileSync(join(srcDir, "routes/compte/pages.off.ts"), "utf8");
    expect(off).not.toMatch(/\bfrom\s*["'`]\.|\bimport\s*\(/); // aucun module du site
    const resolve = (actifs: boolean, source: string, importer: string) =>
      (comptesPages(actifs).resolveId as (this: unknown, s: string, i?: string) => string | null).call({}, source, importer);
    const appPath = join(srcDir, "App.svelte");
    expect(resolve(false, "./routes/compte/pages", appPath)).toBe(join(srcDir, "routes/compte/pages.off.ts"));
    expect(resolve(true, "./routes/compte/pages", appPath)).toBeNull();
    expect(resolve(false, "./routes/compte/pages", join(srcDir, "main.ts"))).toBeNull();
  });

  it("mode demo : base /shhgone/, sortie dist-demo, demoMeta", async () => {
    const cfg = await resolveConfig({ configFile: join(webDir, "vite.config.ts"), root: webDir, mode: "demo" }, "build");
    expect(cfg.base).toBe("/shhgone/");
    expect(cfg.build.outDir).toBe("dist-demo");
    const names = cfg.plugins.map((p) => p.name);
    expect(names).toContain("shh-demo-meta");
    expect(names).not.toContain("shh-demo-guard");
  });

  it("demoGuard fait échouer le build si un module de src/demo/ est dans un morceau", () => {
    const hook = demoGuard().generateBundle as (this: unknown, o: unknown, b: Rollup.OutputBundle) => void;
    const ctx = { error: (m: string) => { throw new Error(m); } };
    const chunk = (ids: string[]) => ({ "a.js": { type: "chunk", modules: Object.fromEntries(ids.map((i) => [i, {}])) } }) as unknown as Rollup.OutputBundle;
    expect(() => hook.call(ctx, {}, chunk(["/w/src/main.ts", "/w/src/app/demo-hooks.ts"]))).not.toThrow();
    expect(() => hook.call(ctx, {}, chunk(["/w/src/main.ts", "/w/src/demo/fake-server.ts"]))).toThrow(/code de démo/);
    expect(() => hook.call(ctx, {}, chunk(["C:\\w\\src\\demo\\install.ts"]))).toThrow(/code de démo/);
  });
});

// Le client de transfert (interface publique src/index.ts) reste sans interface : aucun module
// Svelte (« .svelte » ou runes « .svelte.ts ») n'est atteint depuis lui. Sinon il ne se charge plus
// hors du site (tests ui-e2e sous Node : « $state is not defined », D42-32).
describe("src/index.ts sans Svelte", () => {
  it("aucun import (hors « import type ») ne mène à un module Svelte", () => {
    const vus = new Map<string, string | null>();
    const file = [[join(srcDir, "index.ts"), null]] as [string, string | null][];
    const resoudre = (de: string, spec: string): string | null => {
      if (!spec.startsWith(".")) return null;
      const b = join(dirname(de), spec);
      for (const c of [b, b + ".ts", b + "/index.ts"]) if (statSync(c, { throwIfNoEntry: false })?.isFile()) return c;
      return null;
    };
    while (file.length) {
      const [f, parent] = file.shift()!;
      if (vus.has(f)) continue;
      vus.set(f, parent);
      for (const m of readFileSync(f, "utf8").matchAll(/(?:^|\n)\s*(?:import|export)\s(?!type\s)[^;]*?from\s+"([^"]+)"/g)) {
        const r = resoudre(f, m[1]!);
        if (r) file.push([r, f]);
      }
    }
    const svelte = [...vus.keys()].filter((f) => /\.svelte(\.ts)?$/.test(f)).map((f) => relative(srcDir, f));
    expect(svelte).toEqual([]);
  });
});
