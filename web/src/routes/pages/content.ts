// Pages d'information : Sécurité, Confidentialité, Conditions
// d'utilisation, Mentions légales, Signaler un abus, Contact. Textes relus sur la spécification
// (docs/conception/specs/2026-11-03-shhdrop-design.md : §2, §5.3, §7, §9, §18, §35, §36, §41.4,
// §41.8, D41-28, D41-29). Règles : jamais « 100 % », aucune allégation d'audit ni de pays
// d'hébergement, aucune identité d'éditeur ni d'hébergeur inventée, aucun emplacement entre
// crochets à compléter (décision du propriétaire, 2 décembre 2026), aucune adresse e-mail hors des pages Contact et Mentions légales (CONTACT_EMAIL).
// Chiffres lus dans les constantes.
// « Vérifier cette version » (spec §28.4), section de la page Sécurité (l'adresse « /verify » y
// mène) : comment n'importe qui vérifie que le site servi est le build public signé ; elle n'affiche aucune empreinte calculée par elle-même (une
// preuve qui se certifierait seule, §28.8 C7) et dit qu'elle ne peut pas prouver sa propre intégrité.
// Compte par passkey (conception 2026-11-22-compte-passkey-design.md §8, §12) : les textes qui
// DÉCRIVENT le compte ne s'ajoutent qu'avec __COMPTES__ (COMPTE_FR, COMPTE_EN) : le site public
// n'annonce pas une fonction absente. Les phrases communes restent vraies dans les deux cas.
// Revue juridique du 1er décembre 2026 : l'éditeur est un entrepreneur individuel (EI) en
// franchise de TVA (LCEN art. 1-1, I ; C. com. R526-26). Emplacements à compléter retirés des pages
// (décision du propriétaire, 2 décembre 2026) : les phrases se passent de l'information manquante,
// sans rien inventer ; content.test.ts échoue si un emplacement réapparaît. Hébergement en
// France chez OVH ; conditions de vente (D42-56) et
// confidentialité (RGPD art. 13 : responsable, bases légales, durées, destinataires, transferts,
// droits) complétées selon le code. Ce qui manque avant la vente réelle :
// docs/juridique/avant-la-vente.md. Tous ces textes sont à relire par l'avocat.
import { CREATION_SANS_BOURRAGE } from "../../engine/pure";
import { BUILD_ID, VERSION } from "../../app/build";
import { CONTENT_MAX, GO_PAR_JOUR, MAX_ITEMS, MAX_OPENS, PAID, PARTAGE_MIN, PW_BLOCK_HOURS, PW_TRIES, PW_TRIES_TOTAL, TTL_MAX_HOURS, SALONS } from "../../limits";
import { formatBytes, type Lang } from "../../i18n/format";
import { SOURCE_URL } from "./depot";

export type InfoName = "securite" | "confidentialite" | "conditions" | "mentions" | "signaler" | "contact";
/** Partie d'une section, sous un titre de niveau 3 (section « Vérifier cette version » de la page Sécurité). */
export type Sub = { id: string; h: string; p?: string[]; list?: string[]; code?: string[]; after?: string[] };
/**
 * Section : paragraphes, liste, puis des lignes de commande à recopier, affichées telles quelles,
 * et des paragraphes après elles ; `sub` : parties sous un titre de niveau 3 ; `mail` : l'adresse
 * de contact, avec « Copier l'adresse » (page Contact seulement) ; `link` : lien vers une autre
 * page du site, ou, avec `section`, vers une section de la même page (sans « # » : le « # » est
 * réservé aux clés).
 */
export type Block = {
  id?: string;
  h: string;
  p?: string[];
  list?: string[];
  code?: string[];
  after?: string[];
  sub?: Sub[];
  mail?: true;
  link?: { label: string; path: string; section?: string };
};
/** Section repliée en bas de page (Sécurité : détails techniques pour les experts, liens publics). */
export type Tech = { h: string; p?: string[]; list?: string[]; links: { label: string; url: string }[] };
export type InfoPage = { title: string; lede: string; draft?: boolean; blocks: Block[]; tech?: Tech };

/** Dépôt public du code (routes/pages/depot.ts). */
export { SOURCE_URL };
export const SPEC_URL = "https://github.com/Skoow/shhgone/blob/main/docs/conception/specs/2026-11-03-shhdrop-design.md";
/** Releases signées (spec §28.2) et mode d'emploi détaillé (deploy/README.md §3.3). */
export const RELEASES_URL = "https://github.com/Skoow/shhgone/releases";
export const VERIFY_DOC_URL = "https://github.com/Skoow/shhgone/blob/main/deploy/README.md";
/** Journal public de transparence de Sigstore (Rekor), consultable par tous. */
export const REKOR_URL = "https://search.sigstore.dev/";
/**
 * Adresse de contact (mentions légales, point de contact unique du règlement européen sur les
 * services numériques). Écrite seulement sur les pages Contact et Mentions légales (test).
 */
export const CONTACT_EMAIL = "contact@shhgone.com";

/**
 * Commandes de vérification (deploy/README.md §3.3) : identité exacte du signataire, jamais une
 * expression ouverte (spec §28.2, §28.8 C1). `v` : texte à la place du numéro de version.
 */
export function verifyCommands(v: string): string[] {
  const rel = "https://github.com/Skoow/shhgone/releases/download/web-v$v";
  return [
    `v=${v}`,
    `curl -fsSLO ${rel}/release.json`,
    `curl -fsSLO ${rel}/release.json.sigstore.json`,
    "cosign verify-blob release.json --bundle release.json.sigstore.json \\",
    "  --certificate-oidc-issuer https://token.actions.githubusercontent.com \\",
    '  --certificate-identity "https://github.com/Skoow/shhgone/.github/workflows/release.yml@refs/tags/web-v$v"',
    "git clone https://github.com/Skoow/shhgone",
    "node shhgone/web/scripts/verify-site.mjs https://shhgone.com release.json",
  ];
}

/** `comptes` : drapeau de construction __COMPTES__ (paramètre pour les tests). */
export function infoPage(name: InfoName, lang: Lang, comptes: boolean = __COMPTES__): InfoPage {
  const size = formatBytes(CONTENT_MAX, lang);
  const v = { size, n: MAX_ITEMS, h: TTL_MAX_HOURS, tries: PW_TRIES, total: PW_TRIES_TOTAL, bloc: PW_BLOCK_HOURS, opens: MAX_OPENS, jour: GO_PAR_JOUR, min: formatBytes(PARTAGE_MIN, lang) };
  const page = (lang === "fr" ? FR : EN)[name](v);
  const f = comptes ? (lang === "fr" ? COMPTE_FR : COMPTE_EN)[name] : undefined;
  return f ? f(page) : page;
}

/** Insère `ajout` après le bloc de titre `apres` (à la fin s'il n'existe pas). */
function inserer(blocks: Block[], apres: string, ajout: Block): Block[] {
  const i = blocks.findIndex((b) => b.h === apres);
  return i < 0 ? [...blocks, ajout] : [...blocks.slice(0, i + 1), ajout, ...blocks.slice(i + 1)];
}
/**
 * Confidentialité avec le compte : « Vos droits » (id droits) prend `droits` après sa première
 * phrase ; « Bases légales et durées » (id bases) prend `bases` après sa première ligne.
 */
function avecCompte(blocks: Block[], ajout: { droits: string; bases: string[] }): Block[] {
  return blocks.map((b) =>
    b.id === "droits" && b.p
      ? { ...b, p: [b.p[0]!, ajout.droits, ...b.p.slice(1)] }
      : b.id === "bases" && b.list
        ? { ...b, list: [b.list[0]!, ...ajout.bases, ...b.list.slice(1)] }
        : b,
  );
}
/** Conditions de vente avec le compte : `ajout` à la fin de la liste « vente » (bannissement, D42-61). */
function venteAvecCompte(blocks: Block[], ajout: string): Block[] {
  return blocks.map((b) => (b.id === "vente" && b.list ? { ...b, list: [...b.list, ajout] } : b));
}
/** Signaler un abus avec le compte : un salon signalé par écrit peut aussi faire bannir son créateur. */
function salonBanni(blocks: Block[], phrase: string): Block[] {
  return blocks.map((b) => (b.id === "salon" && b.list ? { ...b, list: [b.list[0]!, phrase] } : b));
}

/** Go inclus par mois, de date à date (D42-81 ; server/internal/paiement/offres.go, JetonsPeriod ; test). */
export const PLUS_JETONS = PAID.plus.goMois;
/** Limite du jour (Go), un dixième du mois (offres.go, EmisParJour) : décision du propriétaire du
 *  6 décembre (campagne d'essais, n° 3). */
export const PLUS_GO_JOUR = PAID.plus.goMois / 10;
export const PRO_GO_JOUR = PAID.pro.goMois / 10;
/** Date des conditions : à changer à chaque changement des conditions de vente (content.test.ts
 *  la relie aux chiffres de PAID ; OFFRES-20, campagne d'essais du 6 décembre). */
export const CONDITIONS_MAJ = { fr: "6 décembre 2026", en: "6 December 2026" } as const;
export const PRO_JETONS = PAID.pro.goMois;
/** « 2 ou 3 », « 2, 3 ou 7 ». */
function jours(d: readonly number[], ou: string): string {
  return d.length < 2 ? d.join("") : `${d.slice(0, -1).join(", ")} ${ou} ${d[d.length - 1]}`;
}

/**
 * « Vérifier cette version » (spec §28.4), section de la page Sécurité (ancienne page « /verify », qui y mène
 * encore) : comment n'importe qui vérifie que le site servi est le build public signé. Ses détails
 * techniques et ses liens s'ajoutent à ceux de la page.
 */
const VERIFIER_FR: { block: Block; tech: string[]; links: Tech["links"] } = {
  block: {
    id: "verifier",
    h: "Vérifier cette version",
    p: ["Vous n'avez pas à nous croire sur parole : n'importe qui peut vérifier que les fichiers servis par ce site sont exactement ceux construits depuis notre code public."],
    sub: [
      {
        id: "pourquoi",
        h: "Pourquoi vérifier",
        p: [
          "Vos fichiers sont chiffrés dans votre navigateur, par le code que ce site vous envoie. Si ce code était modifié, par exemple sur un serveur piraté, il pourrait voler les clés. Le chiffrement ne vaut donc que ce que vaut le code servi.",
        ],
      },
      {
        id: "preuve",
        h: "Comment c'est prouvé",
        list: [
          "Le code du site est public, et le site se reconstruit à l'identique depuis ce code : deux constructions, sur deux machines différentes, donnent les mêmes octets.",
          "Pour chaque version, GitHub reconstruit le site et publie la liste de tous ses fichiers, avec la taille et l'empreinte de chacun : le manifeste (release.json).",
          "Ce manifeste est signé par Sigstore, un service public de signature, sans clé secrète que nous pourrions perdre ou nous faire voler : la signature dit qu'il vient de notre procédure de publication sur GitHub, à partir d'un commit précis du code public. Elle est inscrite dans un journal public que tout le monde peut consulter.",
          "Notre serveur refuse d'installer une version dont les fichiers ne sont pas exactement ceux d'un manifeste signé. Et toutes les heures, un contrôle automatique, hors de notre serveur, compare le site en ligne au manifeste signé et nous alerte au moindre écart.",
        ],
      },
      {
        id: "version",
        h: "La version de ce site",
        p: [
          ...(VERSION
            ? [
                `Ce site annonce la version ${VERSION}, construite depuis le commit ${BUILD_ID}.`,
                `Sur la page des versions publiées (lien dans les détails techniques, en bas de cette page), la version « web-v${VERSION} » doit nommer ce même commit.`,
              ]
            : [
                `Ce site annonce la version ${BUILD_ID} : c'est le début du commit depuis lequel il a été construit, sans numéro de version publiée.`,
                "Sur la page des versions publiées (lien dans les détails techniques, en bas de cette page), cherchez la version « web-v… » dont le commit commence ainsi : son numéro (par exemple 1.0.0) est celui à vérifier.",
              ]),
        ],
      },
      {
        id: "commandes",
        h: "Vérifier vous-même",
        p: [
          VERSION
            ? `Sur un ordinateur, avec cosign (l'outil de Sigstore), Node.js et git. Le code du vérificateur se télécharge depuis GitHub, jamais depuis ce site. Les commandes vérifient la version ${VERSION} ; pour une autre, changez le numéro de la première ligne :`
            : "Sur un ordinateur, avec cosign (l'outil de Sigstore), Node.js et git. Le code du vérificateur se télécharge depuis GitHub, jamais depuis ce site. Remplacez 1.0.0 par le numéro de la version :",
        ],
        code: verifyCommands(VERSION ?? "1.0.0"),
        after: [
          "La commande cosign prouve que le manifeste vient de notre publication : elle doit répondre « Verified OK ». Le vérificateur télécharge ensuite chaque fichier du site et compare sa taille et son empreinte au manifeste : il doit répondre « conforme ». Toute autre réponse est un écart : écrivez-nous (page Contact).",
        ],
      },
      {
        id: "verif-limites",
        h: "Ce que la vérification ne prouve pas",
        list: [
          "Cette page ne peut pas prouver sa propre intégrité : un serveur piégé pourrait la modifier aussi. Vérifiez avec un outil qui ne vient pas de ce site.",
          "Un serveur compromis pourrait servir un code piégé à une seule personne, choisie selon son adresse ou son navigateur, et le bon code à tous les autres, contrôle automatique compris. La vérification ne protège vraiment que la personne qui la fait elle-même, avant d'utiliser le site.",
          "La signature prouve d'où vient le code, pas qu'il est sans défaut : c'est la relecture du code public qui peut le dire.",
          "Les réglages de sécurité envoyés avec les pages (les en-têtes du serveur) ne sont pas vérifiés : seul le contenu des fichiers l'est.",
          "Les futures applications iOS et Android embarqueront ce code, signé par les magasins d'applications : il ne viendra plus de notre serveur à chaque visite. Ce sera la protection la plus forte contre ce risque.",
        ],
      },
    ],
  },
  tech: [
    "Manifeste : release.json (schéma 1) donne la version, le commit, et pour chaque fichier servi, variantes .br et .gz comprises, son chemin, sa taille et son SHA-256 ; écrit par web/scripts/release-manifest.mjs, publié avec SHA256SUMS et dist.tar.gz.",
    "Signature : cosign sign-blob, sans clé, par le workflow release.yml sur une étiquette web-v<x.y.z> (identité OIDC de GitHub Actions, certificat Fulcio, journal Rekor). Vérifiez toujours avec l'identité exacte, jamais avec une expression ouverte, et jamais sans le journal de transparence.",
    "Vérificateur : web/scripts/verify-site.mjs, sans dépendance. Il refuse les redirections, vérifie les variantes compressées et le repli monopage, et ne répond jamais « conforme » après une erreur réseau.",
    "Limite post-quantique : les signatures de Sigstore sont en ECDSA P-256 ; elles seront remplacées quand Sigstore proposera une signature post-quantique.",
  ],
  links: [
    { label: "Versions publiées et manifestes signés (GitHub)", url: RELEASES_URL },
    { label: "Mode d'emploi détaillé (§3.3)", url: VERIFY_DOC_URL },
    { label: "Journal public de Sigstore", url: REKOR_URL },
  ],
};

/**
 * « Verify this version » (spec §28.4), section de la page Sécurité (ancienne page « /verify », qui y mène
 * encore) : comment n'importe qui vérifie que le site servi est le build public signé. Ses détails
 * techniques et ses liens s'ajoutent à ceux de la page.
 */
const VERIFIER_EN: { block: Block; tech: string[]; links: Tech["links"] } = {
  block: {
    id: "verifier",
    h: "Verify this version",
    p: ["You don't have to take our word for it: anyone can check that the files this site serves are exactly the ones built from our public code."],
    sub: [
      {
        id: "pourquoi",
        h: "Why verify",
        p: [
          "Your files are encrypted in your browser, by the code this site sends you. If that code were modified, for example on a hacked server, it could steal the keys. Encryption is only as good as the code that is served.",
        ],
      },
      {
        id: "preuve",
        h: "How it is proven",
        list: [
          "The site's code is public, and the site can be rebuilt identically from it: two builds, on two different machines, give the same bytes.",
          "For every version, GitHub rebuilds the site and publishes the list of all its files, with the size and fingerprint of each: the manifest (release.json).",
          "This manifest is signed by Sigstore, a public signing service, without any secret key we could lose or have stolen: the signature says it comes from our publishing process on GitHub, built from a precise commit of the public code. It is recorded in a public log that anyone can search.",
          "Our server refuses to install a version whose files are not exactly those of a signed manifest. And every hour, an automatic check, outside our server, compares the live site with the signed manifest and alerts us at the slightest difference.",
        ],
      },
      {
        id: "version",
        h: "The version of this site",
        p: [
          ...(VERSION
            ? [
                `This site announces version ${VERSION}, built from commit ${BUILD_ID}.`,
                `On the page of published versions (link in the technical details, at the bottom of this page), version "web-v${VERSION}" must name this same commit.`,
              ]
            : [
                `This site announces version ${BUILD_ID}: the first characters of the commit it was built from, without a published version number.`,
                'On the page of published versions (link in the technical details, at the bottom of this page), look for the "web-v…" version whose commit starts this way: its number (for example 1.0.0) is the one to verify.',
              ]),
        ],
      },
      {
        id: "commandes",
        h: "Verify it yourself",
        p: [
          VERSION
            ? `On a computer, with cosign (the Sigstore tool), Node.js and git. The verifier's code is downloaded from GitHub, never from this site. The commands verify version ${VERSION}; for another one, change the number on the first line:`
            : "On a computer, with cosign (the Sigstore tool), Node.js and git. The verifier's code is downloaded from GitHub, never from this site. Replace 1.0.0 with the version number:",
        ],
        code: verifyCommands(VERSION ?? "1.0.0"),
        after: [
          "The cosign command proves that the manifest comes from our publishing process: it must answer \"Verified OK\". The verifier then downloads every file of the site and compares its size and fingerprint with the manifest: it must answer \"conforme\" (matches). Any other answer is a difference: write to us (Contact page).",
        ],
      },
      {
        id: "verif-limites",
        h: "What verification does not prove",
        list: [
          "This page cannot prove its own integrity: a tampered server could change it too. Verify with a tool that does not come from this site.",
          "A compromised server could serve tampered code to a single person, chosen by their address or browser, and the right code to everyone else, the automatic check included. Verification only truly protects the person who runs it themselves, before using the site.",
          "The signature proves where the code comes from, not that it is flawless: only reviewing the public code can tell.",
          "The security settings sent with the pages (the server's headers) are not verified: only the content of the files is.",
          "The future iOS and Android apps will embed this code, signed by the app stores: it will no longer come from our server on every visit. That will be the strongest protection against this risk.",
        ],
      },
    ],
  },
  tech: [
    "Manifest: release.json (schema 1) gives the version, the commit, and for every served file, .br and .gz variants included, its path, size and SHA-256; written by web/scripts/release-manifest.mjs, published with SHA256SUMS and dist.tar.gz.",
    "Signature: cosign sign-blob, keyless, by the release.yml workflow on a web-v<x.y.z> tag (GitHub Actions OIDC identity, Fulcio certificate, Rekor log). Always verify with the exact identity, never an open expression, and never without the transparency log.",
    "Verifier: web/scripts/verify-site.mjs, with no dependency. It refuses redirects, checks compressed variants and the single-page fallback, and never answers \"conforme\" after a network error.",
    "Post-quantum limit: Sigstore signatures use ECDSA P-256; they will be replaced when Sigstore offers a post-quantum signature.",
  ],
  links: [
    { label: "Published versions and signed manifests (GitHub)", url: RELEASES_URL },
    { label: "Detailed instructions (§3.3)", url: VERIFY_DOC_URL },
    { label: "Sigstore public log", url: REKOR_URL },
  ],
};

type V = { size: string; n: number; h: number; tries: number; total: number; bloc: number; opens: number; jour: number; min: string };

const FR: Record<InfoName, (v: V) => InfoPage> = {
  // Pages Sécurité et Confidentialité au minimum légal (décision du propriétaire du 9 décembre) :
  // phrases courtes et générales, sans réglage du chiffrement ni mécanisme interne (le code et la
  // spécification publics les donnent) ; Confidentialité : RGPD art. 13 (données, finalités et bases,
  // durées, destinataires par catégorie, transferts, droits, contact) ; l'hébergeur est dans les
  // mentions légales.
  securite: (v) => ({
    title: "Sécurité",
    lede: "Ce que Shhgone protège, et ce qu'il ne peut pas faire.",
    blocks: [
      {
        id: "chiffrement",
        h: "Chiffré de bout en bout",
        p: [
          "Vos fichiers, leurs noms et vos textes sont chiffrés dans votre navigateur, avant de partir. Nous ne pouvons pas lire vos contenus.",
          "La clé est dans le lien, après le signe #. Les navigateurs n'envoient jamais cette partie à un serveur.",
        ],
      },
      {
        id: "lien",
        h: "Le lien et le mot de passe",
        p: [
          "Sans mot de passe, quiconque a le lien peut ouvrir le partage, tant qu'il existe et qu'il reste une ouverture.",
          "Pour plus de sûreté, ajoutez un mot de passe et envoyez-le par un autre moyen que le lien.",
          `Trop de mots de passe faux bloquent l'accès un temps. Une fois les ouvertures prises (${v.opens} au plus), plus personne d'autre ne peut l'ouvrir.`,
        ],
      },
      {
        id: "serveur",
        h: "Ce que voit notre serveur",
        list: [
          `Des données chiffrées et leur taille ${CREATION_SANS_BOURRAGE ? "exacte (sans bourrage)" : "approximative"}. Jamais la clé ni le mot de passe.`,
          "Votre adresse IP pendant la connexion, comme tout site web.",
          "L'heure des envois et des ouvertures.",
        ],
      },
      {
        id: "sortie",
        h: "Après la dernière ouverture",
        p: [
          "Qui a ouvert le partage peut y revenir depuis le même navigateur jusqu'à sa fin. La dernière personne peut le détruire tout de suite ; sinon, il est effacé à la fin de sa durée.",
        ],
      },
      {
        id: "limites",
        h: "Ce que Shhgone ne peut pas faire",
        list: [
          "Empêcher une capture d'écran, une photo de l'écran ou une copie.",
          "Effacer l'historique de votre navigateur : ouvrez le lien en navigation privée pour laisser moins de traces.",
          "Tout effacer dans les fichiers : nettoyez-les avant l'envoi pour retirer les informations cachées (lieu, appareil, auteur). La vignette d'aperçu d'une photo est gardée : elle peut montrer la photo d'avant un recadrage ou une retouche.",
          "Protéger « Partages » et « Discussions » si quelqu'un utilise votre appareil déverrouillé : verrouillez votre appareil.",
          "Vérifier l'expéditeur : un lien peut venir de n'importe qui.",
          "Vous protéger si notre site était piégé : c'est pour cela que le code est public et vérifiable.",
          "Cacher votre adresse IP au serveur et à l'hébergeur pendant la connexion.",
        ],
        link: { label: "Vérifier que ce site sert bien le code public", path: "/verify", section: "verifier" },
      },
      {
        // Écran d'entrée d'un salon (routes/salon/Explication.svelte, « Comment ça marche »).
        id: "dans-un-salon",
        h: "Dans une discussion",
        list: [
          "Messages, photos, fichiers, vocaux et appels sont chiffrés de bout en bout : le serveur les transmet sans pouvoir les lire.",
          `Chaque message s'efface au plus tard 24 heures après son arrivée, et tout le reste à la fin de la discussion (${SALONS.pro.heures / 24} jours au plus).`,
          "L'effacement se fait sur les appareils : une capture ou une app modifiée peuvent garder un message. N'écrivez que ce que vous accepteriez de voir copié.",
          "Vous ne voyez pas les messages envoyés avant votre arrivée.",
          "Le nom affiché est choisi librement : personne n'est vérifié.",
          "Les autres voient quand vous écrivez, lisez et étiez en ligne.",
          "Le créateur peut exclure quelqu'un ; lui seul peut détruire la discussion.",
        ],
      },
      {
        id: "qr",
        h: "QR code et partage en un geste",
        p: ["Le QR code ne contient que le lien. Envoyez le lien et le mot de passe par deux moyens différents."],
      },
      {
        id: "appareil",
        h: "Caméra et micro",
        p: ["Utilisés seulement pour vos propres enregistrements et appels, après votre accord."],
      },
      VERIFIER_FR.block,
    ],
    tech: {
      h: "Détails techniques (pour les experts)",
      list: [...VERIFIER_FR.tech],
      links: [
        { label: "Code source public (GitHub)", url: SOURCE_URL },
        { label: "Spécification publique", url: SPEC_URL },
        ...VERIFIER_FR.links,
      ],
    },
  }),
  confidentialite: (v) => ({
    title: "Confidentialité",
    lede: "Sans compte, ni pour envoyer, ni pour recevoir. Aucun traceur, aucune mesure d'audience, aucune publicité.",
    blocks: [
      {
        id: "donnees",
        h: "Ce que nous gardons",
        list: [
          `Partages : le contenu chiffré, illisible pour nous, sa taille${CREATION_SANS_BOURRAGE ? "" : " arrondie"}, son échéance et ses ouvertures restantes.`,
          "Discussions : les messages et fichiers chiffrés de bout en bout, illisibles pour nous, les places des membres et l'heure des messages.",
          "Partage ou discussion supprimé avant sa fin : un code à sens unique et la raison, pour la dire à son expéditeur ou à qui l'ouvre.",
          "Offres payantes : un code tiré d'un pass anonyme, l'offre, ses dates et le numéro de commande.",
          "Accès offert par l'éditeur à une personne qu'il connaît : le nom ou la note qu'il y associe.",
          "Messages que vous nous écrivez : votre message et votre adresse e-mail.",
        ],
      },
      {
        id: "pas",
        h: "Ce que nous ne gardons pas",
        list: [
          "Votre adresse IP n'est pas enregistrée : le serveur la voit le temps de chaque demande, comme tout site web.",
          "Aucun cookie de notre part, aucune mesure d'audience, aucune publicité. Ce que le site garde sur votre appareil (stockage du navigateur) sert seulement au service : il ne demande donc pas de consentement (loi Informatique et Libertés, article 82).",
          "Aucun journal des partages ni des discussions.",
          "La vérification anti-robot se fait dans votre navigateur, sans service extérieur.",
        ],
      },
      {
        id: "appareil",
        h: "Sur votre appareil",
        list: [
          "Le contenu ouvert reste en mémoire ; il n'est jamais écrit dans le stockage du navigateur.",
          "Sont gardés chiffrés, pour le service : vos partages envoyés (pour les suivre), vos discussions en cours (pour y revenir), votre offre payante.",
          "Sans compte, la liste des partages s'efface quand vous fermez l'onglet.",
          "Votre choix de thème clair ou sombre est gardé sur l'appareil ; la langue suit celle du navigateur.",
        ],
      },
      {
        id: "paiement",
        h: "Paiement",
        list: [
          "Le paiement se fait en cryptomonnaie, sur la page de notre prestataire OxaPay. Aucun de ses scripts n'est chargé sur nos pages.",
          "Nous lui envoyons seulement le numéro de commande, le prix, le nom de l'offre et l'heure de votre demande : jamais votre nom ni votre adresse e-mail.",
          "Sur sa page, OxaPay voit votre adresse IP et ce que vous lui donnez. Il est responsable de ses propres traitements. Une transaction en cryptomonnaie est inscrite dans un registre public.",
          "Nous ne vous demandons pas votre pays.",
          "Les partages payants utilisent des preuves anonymes : rien ne relie un partage à un pass ni à un compte.",
        ],
      },
      {
        id: "bases",
        h: "Pourquoi, et combien de temps",
        p: ["Pour chaque traitement, ce qui le permet (RGPD, article 6) et sa durée :"],
        list: [
          `Partages, discussions et appels : l'exécution du service (article 6.1.b). Un partage, jusqu'à son échéance (${Math.max(...PAID.pro.ttlDays)} jours au plus) ; un message de discussion, 24 heures au plus ; une discussion, jusqu'à sa fin ; un appel, le temps de l'appel.`,
          "Partage ou discussion supprimé avant sa fin : notre intérêt légitime à expliquer la suppression (article 6.1.f) ; 30 jours au plus.",
          "Protection contre les abus : notre intérêt légitime (article 6.1.f) ; en mémoire seulement, 48 heures au plus.",
          "Signalements : notre obligation légale (règlement européen sur les services numériques, article 16 ; RGPD, article 6.1.c) ; le temps de leur traitement.",
          "Offres payantes : l'exécution de la vente (article 6.1.b) et nos obligations comptables (article 6.1.c). Commande non payée : 7 jours ; commande payée : 180 jours après la fin de l'offre ; code du pass : 31 jours après la fin de l'offre ; pièces comptables : 10 ans.",
          "Copies de sécurité des comptes et des paiements : notre intérêt légitime à rétablir le service (article 6.1.f) ; 30 jours au plus.",
          "Messages que vous nous écrivez : notre intérêt légitime à vous répondre (article 6.1.f) ; le temps de la demande.",
        ],
      },
      {
        id: "destinataires",
        h: "Qui reçoit vos données",
        p: ["Personne d'autre que nous, sauf :"],
        list: [
          "notre hébergeur, en France, qui agit pour notre compte (voir les mentions légales) ;",
          "le stockage de nos copies de sécurité chiffrées, dans l'Union européenne, qui ne peut pas les lire ;",
          "OxaPay, pour le paiement des offres payantes ;",
          "les autorités, seulement sur demande légale.",
        ],
      },
      {
        id: "transferts",
        h: "Transferts hors de l'Union européenne",
        p: ["Aucun, sauf pour le paiement : OxaPay peut traiter des données hors de l'Union européenne."],
      },
      {
        id: "responsable",
        h: "Responsable du traitement",
        p: ["L'éditeur de Shhgone, entrepreneur individuel (voir les mentions légales). Pas de délégué à la protection des données : écrivez-nous (page Contact)."],
        link: { label: "Mentions légales", path: "/legal" },
      },
      {
        id: "droits",
        h: "Vos droits",
        p: [
          "Sans compte, et hors d'un achat ou d'un message que vous nous écrivez, nous ne gardons rien qui permette de vous identifier.",
          "Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, la limitation de leur traitement ou leur portabilité, vous opposer à un traitement fondé sur notre intérêt légitime, et donner des directives pour après votre décès. Écrivez-nous (page Contact) : nous répondons sous un mois.",
          "Vous pouvez aussi adresser une réclamation à la CNIL : 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07 (cnil.fr).",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
      {
        id: "autorites",
        h: "Demandes des autorités",
        list: [
          "Le contenu d'un partage ou d'une discussion : jamais, nous n'avons pas la clé.",
          "Sur un lien transmis : nous pouvons détruire le partage ou la discussion tout de suite.",
        ],
      },
    ],
  }),
  conditions: (v) => ({
    title: "Conditions d'utilisation et de vente",
    lede: `Les règles d'usage de Shhgone, et les conditions de vente des offres Plus et Pro. Mise à jour le ${CONDITIONS_MAJ.fr}.`,
    blocks: [
      {
        h: "Objet",
        p: [
          "Shhgone permet d'envoyer des fichiers, des photos et des vidéos, chiffrés sur votre appareil, par un lien (et un mot de passe si vous le voulez), sans compte, et d'échanger dans des discussions temporaires (texte, voix, vidéo), chiffrées de bout en bout. Ces conditions s'appliquent à toute utilisation du site. En utilisant Shhgone, vous les acceptez.",
        ],
      },
      {
        h: "Le service",
        list: [
          "Vos contenus sont chiffrés dans votre navigateur avant de partir : nous ne pouvons ni les lire, ni les retrouver, ni les rendre.",
          `Un partage s'efface à son échéance (${v.h} h au plus en gratuit) ou après ${v.total} mots de passe faux en tout (une connexion qui se trompe ${v.tries} fois est bloquée ${v.bloc} h pour ce partage) ; une fois le nombre d'ouvertures choisi atteint (${v.opens} au plus), plus personne d'autre ne peut l'ouvrir. Limites en gratuit : ${v.n} éléments et ${v.size} par partage, ${v.jour}\u202fGo de partages par jour et par connexion (remis à zéro à minuit, heure de Paris), chaque partage comptant au moins ${v.min}.`,
          "Shhgone n'est pas un service de sauvegarde : gardez vos originaux. Un lien ou un mot de passe perdu ne peut pas être retrouvé, pas même par nous.",
        ],
      },
      {
        // Conditions de vente (conception du paiement §1, §2, §5, §9.4). Chiffres lus dans PAID
        // (web/src/limits.ts) et offres.go (partages inclus).
        id: "vente",
        h: "Offres payantes : conditions de vente",
        p: ["Quand elles sont proposées, les offres Plus et Pro s'achètent sur la page Offres. Elles ajoutent de la place et de la durée, et permettent d'appeler sans limite de durée dans une discussion et de donner une nouvelle durée à une discussion ; aucune n'ajoute de sécurité."],
        list: [
          "Vendeur : l'éditeur de Shhgone, entrepreneur individuel (voir les mentions légales). Pour nous écrire : page Contact.",
          "Pour utiliser une offre : un navigateur récent, sans rien à installer ; pour les appels, un micro, et une caméra pour la vidéo, avec votre accord dans le navigateur.",
          `Prix : Plus ${PAID.plus.month}\u00a0€ pour un mois ou ${PAID.plus.year}\u00a0€ pour un an ; Pro ${PAID.pro.month}\u00a0€ pour un mois ou ${PAID.pro.year}\u00a0€ pour un an. Le même prix pour tous : votre pays n'est ni demandé ni gardé.`,
          `Contenu : Plus, jusqu'à ${formatBytes(PAID.plus.bytes, "fr")} par partage et ${jours(PAID.plus.ttlDays, "ou")} jours ; Pro, jusqu'à ${formatBytes(PAID.pro.bytes, "fr")} et ${jours(PAID.pro.ttlDays, "ou")} jours ; ${MAX_OPENS} ouvertures au plus, comme en gratuit. Données incluses : ${PLUS_JETONS}\u00a0Go (Plus) ou ${PRO_JETONS}\u00a0Go (Pro) par mois (de date à date), sans report ; un partage compte la taille réellement envoyée, à 10\u00a0Mo près. Appels sans limite, sans rien compter des données incluses (un plafond contre les abus, qu'un usage normal n'atteint pas, s'applique par jour). Discussions : sans limite de nombre (en gratuit, 1\u00a0discussion créée par jour ; rejoindre une discussion est toujours sans limite), ${SALONS.plus.places} places par discussion, comme en gratuit ; une discussion vit jusqu'à ${SALONS.plus.heures / 24} jours (Plus) ou ${SALONS.pro.heures / 24} jours (Pro), au lieu de ${SALONS.free.heures} heures, chaque message restant effacé 24 heures au plus après son arrivée ; donner une nouvelle durée à une discussion (« Renouveler la discussion ») ne compte rien.`,
          "Durée : un mois ou un an, de date à date, à partir du jour où le paiement est confirmé. Un mois pris le 5 finit le 5 du mois suivant, un an à la même date l'année suivante ; pris le 31, il finit le dernier jour des mois plus courts.",
          "Paiement unique, sans reconduction : un achat donne une seule période. Ce n'est pas un abonnement : rien n'est prélevé ensuite. À la fin de la période, l'offre s'arrête d'elle-même ; vous pouvez en acheter une nouvelle si vous le souhaitez. Hors garantie légale, une période commencée n'est pas remboursée. Avant de payer, la page Offres vous demande de cocher une case par laquelle vous demandez que l'offre commence dès le paiement et renoncez expressément à votre droit de rétractation (Code de la consommation, article L221-28) : sans cette case, le paiement ne commence pas.",
          // oxapay.go (Creer) : prix en EUR, facture valable 60 min, fee_paid_by_payer 0 (frais
          // d'OxaPay à notre charge), under_paid_coverage 0 (aucune tolérance).
          "Paiement : en cryptomonnaie seulement, sur la page du prestataire OxaPay, vers laquelle nous vous envoyons (tant que la vente n'est pas ouverte, les offres payantes sont marquées « Bientôt »). Le prix est fixé en euros ; la page de paiement le convertit dans la cryptomonnaie que vous choisissez, au cours du moment, et ce montant ne vaut que pour une durée limitée (la page expire au bout d'une heure). Les frais d'OxaPay sont à notre charge ; les frais de réseau de la transaction, que votre portefeuille ajoute à l'envoi, sont à votre charge. L'offre est active quand OxaPay nous confirme le paiement, ce qui peut prendre jusqu'à une heure. Un montant reçu trop faible, ou arrivé après l'expiration de la page de paiement, n'active pas l'offre : écrivez-nous (page Contact) avec le numéro de commande ; nous activons l'offre une fois le paiement complété, ou nous vous remboursons.",
          `Limite du jour : au plus ${PLUS_GO_JOUR}\u00a0Go (Plus) ou ${PRO_GO_JOUR}\u00a0Go (Pro) par jour, pris sur les Go du mois ; de nouveau à minuit (heure de Paris).`,
          // Décisions du propriétaire du 6 décembre (campagne d'essais, n° 14 et n° 34).
          "Une offre s'achète avec un compte : elle est rattachée, dès la commande et pour toujours, au compte qui l'a commandée (elle ne peut pas passer à un autre compte), et vous suit sur les appareils où vous vous connectez. Votre offre est un pass tiré au hasard par votre appareil, gardé chiffré dans votre compte. Sans passkey ni clé de récupération, le compte et son offre sont perdus : l'offre ne peut pas être transférée.",
          "Facture : demandez-la à l'adresse de la page Contact, avec le numéro de commande donné sur la page de paiement. Après le paiement, « Télécharger la note de vente » donne aussi un récapitulatif, fait sur votre appareil.",
          "Garantie légale de conformité : pendant toute la durée de l'offre, nous devons vous fournir un service conforme à ce qui est décrit ici (Code de la consommation, articles L224-25-12 et suivants). En cas de défaut, écrivez-nous (page Contact) : nous mettons le service en conformité ; à défaut, vous avez droit à une réduction du prix ou à la résolution du contrat, avec remboursement.",
        ],
      },
      {
        h: "Usage autorisé",
        p: ["Shhgone sert à transmettre des contenus de façon privée. Il est interdit de l'utiliser pour :"],
        list: [
          "diffuser un contenu illégal : abus sexuels sur mineurs, apologie ou provocation au terrorisme, incitation à la haine ou à la violence, contenu intime diffusé sans accord ;",
          "harceler, menacer, escroquer ou usurper l'identité de quelqu'un ;",
          "diffuser un logiciel malveillant ou une page d'hameçonnage ;",
          "partager un contenu sans en avoir le droit (droits d'auteur, vie privée, données personnelles d'autrui) ;",
          "gêner le fonctionnement du service (envois automatisés en masse, contournement des limites ou de la vérification anti-robot).",
        ],
      },
      {
        h: "Vos responsabilités",
        p: [
          "Vous êtes responsable de ce que vous envoyez et de la personne à qui vous l'envoyez. Transmettez le lien (et le mot de passe, s'il y en a un, par un autre moyen) seulement à qui doit les recevoir.",
        ],
      },
      {
        h: "Signalement",
        p: [
          "Toute personne qui a ouvert un partage peut le signaler, une fois par ouverture. Le partage est supprimé pour tout le monde quand la moitié de ses ouvertures permises l'ont signalé (arrondie au-dessus, deux voix au moins dès deux ouvertures : 1 sur 1, 2 sur 2, 2 sur 3, 3 sur 5). Une seule personne ne peut donc pas supprimer un partage destiné à plusieurs. Voir « Signaler un abus ».",
          "Sur décision d'une autorité, ou quand on nous transmet le lien d'un partage manifestement illégal, nous pouvons aussi le supprimer.",
        ],
      },
      {
        h: "Modération",
        p: [
          "Nous ne lisons pas les partages ni les discussions (ils sont chiffrés sur votre appareil) et n'utilisons aucun outil automatique de modération. Les seules mesures possibles sont la suppression d'un partage ou d'une discussion : par les signalements des personnes qui l'ont ouvert (règle ci-dessus), ou par l'éditeur, en personne, après un signalement écrit qui joint le lien, ou sur demande d'une autorité.",
          // D42-77 : pierre tombale (server/internal/share/moderation.go), 30 à 31 jours.
          "Quand l'éditeur supprime ainsi un contenu signalé et jugé non conforme à ces conditions, la personne qui ouvre ensuite son lien en est informée : « Ce lien a été supprimé par Shhgone pour une utilisation non conforme aux conditions d'utilisation. » Les membres connectés à une discussion à ce moment-là lisent le même message. Pour cela, le serveur garde 30 jours un code tiré du lien, qui ne permet ni de l'ouvrir ni de retrouver le contenu, et la date ; rien d'autre.",
          "Toute décision peut être contestée en écrivant à l'adresse de la page Contact : elle est réexaminée par une personne.",
        ],
      },
      {
        h: "Disponibilité",
        p: [
          "Le service est fourni tel quel, sans garantie de disponibilité. Il peut être interrompu pour maintenance ou après un incident ; un envoi en cours peut alors être perdu et devra être refait.",
        ],
      },
      {
        h: "Responsabilité",
        p: [
          "Dans les limites permises par la loi, nous ne sommes pas responsables des contenus échangés, que nous ne pouvons pas lire, ni de la disparition d'un partage effacé selon ses règles (échéance, ouvertures, mots de passe faux, signalements). Rien dans ces conditions ne limite les droits que la loi vous garantit, notamment comme consommateur.",
        ],
      },
      {
        h: "Données personnelles",
        p: ["Ce que nous gardons, et surtout ce que nous ne gardons pas, est décrit dans la page Confidentialité."],
      },
      {
        h: "Propriété intellectuelle",
        p: [
          "Vos contenus restent les vôtres : nous n'acquérons aucun droit sur eux. Le code de Shhgone est public, sous licence AGPL-3.0.",
        ],
      },
      {
        h: "Modifications",
        p: ["Nous pouvons modifier ces conditions. La date de mise à jour est indiquée en haut de cette page ; la version en vigueur est celle affichée au moment de votre utilisation."],
      },
      {
        h: "Droit applicable",
        p: [
          "Ces conditions sont soumises au droit français. En cas de litige, une solution amiable est d'abord recherchée en nous écrivant (page Contact) ; à défaut, les tribunaux français sont compétents, sous réserve des règles qui protègent le consommateur.",
        ],
      },
    ],
  }),
  mentions: () => ({
    title: "Mentions légales",
    lede: "Qui édite Shhgone, qui l'héberge, et comment nous joindre.",
    blocks: [
      {
        // LCEN (loi n° 2004-575) art. 1-1, I ; C. com. R526-26 (nom précédé ou suivi de « EI ») ;
        // CGI art. 293 B. Sans emplacement à compléter (décision du propriétaire, 2 décembre 2026).
        id: "editeur",
        h: "Éditeur",
        list: [
          "Shhgone est édité par un entrepreneur individuel (EI).",
          "Contact : contact@shhgone.com (en français ou en anglais).",
          "Directeur de la publication : l'éditeur.",
        ],
      },
      {
        h: "Hébergeur",
        list: ["OVH SAS", "2 rue Kellermann, 59100 Roubaix, France", "Téléphone : +33 9 72 10 10 07", "Serveur dédié en France. Le nom de domaine, ses DNS et la messagerie sont aussi chez OVH SAS."],
      },
      {
        h: "Contact et contenus illicites",
        p: [
          "Point de contact unique pour les autorités et pour les utilisateurs (règlement européen sur les services numériques, articles 11 et 12), y compris pour les demandes de retrait des autorités : contact@shhgone.com, en français ou en anglais. Chaque message est lu par une personne, jamais par un robot seul.",
          "Pour signaler un contenu illicite : depuis le partage (« Signaler ce partage »), ou par écrit à contact@shhgone.com (voir « Signaler un abus » pour ce qu'il faut joindre) ; vous pouvez aussi le signaler aux autorités (en France : PHAROS, internet-signalement.gouv.fr).",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
      {
        h: "Données personnelles",
        p: ["Voir la page Confidentialité. Pour exercer vos droits, écrivez à contact@shhgone.com ; vous pouvez aussi saisir la CNIL (cnil.fr)."],
      },
      {
        h: "Propriété intellectuelle et code source",
        p: ["Le nom et le logo Shhgone appartiennent à l'éditeur. Le code de Shhgone est public, sous licence AGPL-3.0."],
      },
    ],
  }),
  signaler: (v) => ({
    title: "Signaler un abus",
    lede: "Un partage illégal ou malveillant ? Si vous l'avez ouvert, vous pouvez le signaler en quelques gestes.",
    blocks: [
      {
        h: "Depuis le partage",
        list: [
          "Ouvrez le partage avec son lien (et son mot de passe s'il en a un).",
          "En bas du contenu, choisissez « Signaler ce partage », dites ce qui se passe, puis « Signaler ».",
          "Chaque ouverture compte pour une voix. Le partage est supprimé pour tout le monde quand la moitié de ses ouvertures permises l'ont signalé (deux voix au moins dès deux ouvertures : 1 sur 1, 2 sur 2, 2 sur 3, 3 sur 5) : les téléchargements en cours sont coupés, plus aucune ouverture n'est possible. Sinon, votre signalement est compté et le partage reste ouvert aux autres.",
          "Terrorisme ou abus sexuels sur mineurs : un seul signalement supprime le partage pour tout le monde.",
          "Pour une suppression immédiate dans les autres cas, écrivez-nous (page Contact) en joignant le lien.",
        ],
      },
      {
        // Salon : « Signaler ce salon » puis « Quitter et signaler » (routes/salon/Gestion.svelte, ui/ReportSheet.svelte, salon/fin.go) ; fermeture
        // par l'administration depuis le lien d'invitation (adminui : Destroy, Bannir).
        id: "salon",
        h: "Depuis une discussion",
        list: [
          "Dans les réglages de la discussion, choisissez « Signaler cette discussion », dites ce qui se passe, puis « Quitter et signaler » : vous quittez la discussion, et nous comptons ce signalement pour cette discussion, sans rien qui vous identifie. Nous ne pouvons pas lire les messages. Le créateur de la discussion n'a pas ce bouton : il peut la détruire.",
          "Nous sommes prévenus dès qu'une discussion est signalée. Pour un contenu illégal, écrivez-nous aussi (page Contact) en joignant le lien d'invitation de la discussion : nous pouvons fermer la discussion tout de suite.",
        ],
      },
      {
        h: "Ce que nous recevons",
        p: [
          "Le signalement ne contient que la catégorie choisie (par exemple « Arnaque ») et la preuve que vous avez ouvert le partage : ni le contenu, ni qui vous êtes. Nous ne pouvons pas lire le partage. Nous comptons, en mémoire seulement, les signalements par catégorie depuis le dernier démarrage du serveur et leur nombre dans l'heure, pour repérer un abus massif ; rien n'est écrit sur disque.",
          `Sans le lien (et le mot de passe, s'il y en a un), rien ne peut être fait sur le partage : il s'effacera seul à son échéance (${v.h} h au plus en gratuit). Pour un contenu illégal, vous pouvez aussi écrire à l'adresse de la page Contact en joignant le lien.`,
        ],
      },
      {
        h: "Par écrit",
        list: [
          "Écrivez à l'adresse de la page Contact en joignant : le lien complet du partage (avec ce qui suit le « # ») et son mot de passe s'il en a un et si vous l'avez, sans lequel personne ne peut voir le contenu d'un partage protégé ; ce qui vous paraît illégal, et pourquoi ; votre nom et votre adresse e-mail (facultatifs pour un contenu d'abus sexuel sur mineur) ; une phrase qui confirme que vous signalez de bonne foi et que ces informations sont exactes.",
          "Si vous le pouvez, joignez une capture d'écran : pour vérifier, nous devrions sinon ouvrir le partage, ce qui compte une ouverture. Jamais de capture d'un contenu d'abus sexuel sur mineur : décrivez-le seulement, le lien suffit.",
          "Nous accusons réception, une personne examine le partage (jamais un robot seul), puis nous vous répondons avec notre décision et les recours possibles.",
          "Un contenu manifestement illégal est détruit tout de suite : plus aucune ouverture, téléchargements en cours coupés. Si la vie ou la sécurité de quelqu'un est menacée, nous prévenons les autorités.",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
    ],
  }),
  contact: () => ({
    title: "Contact",
    lede: "Une question, un contenu à signaler, une demande légale ou une faille de sécurité\u202f: écrivez-nous.",
    blocks: [
      {
        id: "adresse",
        h: "Notre adresse",
        mail: true,
        p: ["En français ou en anglais. Chaque message est lu par une personne, jamais par un robot seul."],
      },
      {
        id: "pourquoi",
        h: "Pour quoi nous écrire",
        list: [
          "Une question ou de l'aide pour utiliser Shhgone.",
          "Un contenu illégal\u202f: le plus simple est de le signaler depuis le partage. Pour un signalement par écrit, la page «\u00a0Signaler un abus\u00a0» dit ce qu'il faut joindre.",
          "Les autorités et les demandes légales, y compris les demandes de retrait\u202f: cette adresse est notre point de contact unique (règlement européen sur les services numériques, articles 11 et 12).",
          "L'exercice de vos droits sur vos données personnelles (RGPD)\u202f: accès, rectification, effacement, limitation, opposition, portabilité, directives pour après votre décès. Vous pouvez aussi saisir la CNIL (cnil.fr).",
          "La sécurité\u202f: une faille ou un comportement anormal du site. Dites ce que vous avez vu et comment le reproduire.",
        ],
        link: { label: "Signaler un abus", path: "/report" },
      },
      {
        id: "jamais",
        h: "Ce qu'il ne faut jamais nous envoyer",
        p: [
          "Le lien complet d'un partage, avec son mot de passe s'il en a un\u202f: qui les a peut ouvrir le partage. Seule exception, un signalement d'abus par écrit, où ils nous sont nécessaires pour voir le contenu, comme le dit la page «\u00a0Signaler un abus\u00a0».",
          "Nous ne vous demanderons jamais un mot de passe.",
        ],
      },
      {
        id: "message",
        h: "Ce que devient votre message",
        p: [
          "Votre message et votre adresse e-mail arrivent dans notre messagerie, hébergée par OVH. Nous les gardons le temps de traiter votre demande, puis nous les effaçons, sauf obligation légale.",
        ],
        link: { label: "Confidentialité", path: "/privacy" },
      },
    ],
  }),
};

const EN: Record<InfoName, (v: V) => InfoPage> = {
  // Security and Privacy pages at the legal minimum (owner's decision of 9 December): see FR.
  securite: (v) => ({
    title: "Security",
    lede: "What Shhgone protects, and what it cannot do.",
    blocks: [
      {
        id: "chiffrement",
        h: "End-to-end encrypted",
        p: [
          "Your files, their names and your texts are encrypted in your browser, before they leave. We cannot read your content.",
          "The key is in the link, after the # sign. Browsers never send that part to a server.",
        ],
      },
      {
        id: "lien",
        h: "The link and the password",
        p: [
          "Without a password, anyone with the link can open the share, as long as it exists and an open is left.",
          "For more safety, add a password and send it another way than the link.",
          `Too many wrong passwords block access for a while. Once the opens are used up (${v.opens} at most), nobody else can open it.`,
        ],
      },
      {
        id: "serveur",
        h: "What our server sees",
        list: [
          `Encrypted data and its ${CREATION_SANS_BOURRAGE ? "exact size (without padding)" : "approximate size"}. Never the key or the password.`,
          "Your IP address during the connection, like any website.",
          "The time of uploads and opens.",
        ],
      },
      {
        id: "sortie",
        h: "After the last open",
        p: [
          "Whoever opened the share can come back to it from the same browser until it ends. The last person can destroy it at once; otherwise it is erased at the end of its lifetime.",
        ],
      },
      {
        id: "limites",
        h: "What Shhgone cannot do",
        list: [
          "Prevent a screenshot, a photo of the screen or a copy.",
          "Clear your browser history: open the link in a private window to leave fewer traces.",
          "Remove everything from files: clean them before sending to remove hidden information (place, device, author). A photo's preview thumbnail is kept: it can show the photo before it was cropped or edited.",
          "Protect “Shares” and “Chats” if someone uses your unlocked device: lock your device.",
          "Check the sender: a link can come from anyone.",
          "Protect you if our site were tampered with: that is why the code is public and verifiable.",
          "Hide your IP address from the server and the host during the connection.",
        ],
        link: { label: "Check that this site serves the public code", path: "/verify", section: "verifier" },
      },
      {
        id: "dans-un-salon",
        h: "In a chat",
        list: [
          "Messages, photos, files, voice notes and calls are end-to-end encrypted: the server passes them on without being able to read them.",
          `Each message is erased at most 24 hours after it arrives, and everything else when the chat ends (${SALONS.pro.heures / 24} days at most).`,
          "Erasing happens on the devices: a screenshot or a modified app can keep a message. Only write what you would accept seeing copied.",
          "You do not see messages sent before you arrived.",
          "The displayed name is freely chosen: nobody is verified.",
          "Others see when you type, read and were last online.",
          "The creator can remove someone; only they can destroy the chat.",
        ],
      },
      {
        id: "qr",
        h: "QR code and one-tap sharing",
        p: ["The QR code only holds the link. Send the link and the password through two different channels."],
      },
      {
        id: "appareil",
        h: "Camera and microphone",
        p: ["Used only for your own recordings and calls, after you agree."],
      },
      VERIFIER_EN.block,
    ],
    tech: {
      h: "Technical details (for experts)",
      list: [...VERIFIER_EN.tech],
      links: [
        { label: "Public source code (GitHub)", url: SOURCE_URL },
        { label: "Public specification", url: SPEC_URL },
        ...VERIFIER_EN.links,
      ],
    },
  }),
  confidentialite: (v) => ({
    title: "Privacy",
    lede: "No account, to send or to receive. No trackers, no audience measurement, no ads.",
    blocks: [
      {
        id: "donnees",
        h: "What we keep",
        list: [
          `Shares: the encrypted content, unreadable to us, its ${CREATION_SANS_BOURRAGE ? "size" : "rounded size"}, its expiry and the opens left.`,
          "Chats: the end-to-end encrypted messages and files, unreadable to us, the members' seats and the time of messages.",
          "A share or chat deleted before its end: a one-way code and the reason, to tell its sender or whoever opens it.",
          "Paid plans: a code derived from an anonymous pass, the plan, its dates and the order number.",
          "Access gifted by the publisher to someone they know: the name or note they attach to it.",
          "Messages you write to us: your message and your email address.",
        ],
      },
      {
        id: "pas",
        h: "What we don't keep",
        list: [
          "Your IP address is not recorded: the server sees it for the time of each request, like any website.",
          "No cookies of ours, no audience measurement, no ads. What the site keeps on your device (browser storage) only serves the service: so it asks for no consent (French Data Protection Act, article 82).",
          "No log of shares or chats.",
          "The anti-robot check runs in your browser, with no outside service.",
        ],
      },
      {
        id: "appareil",
        h: "On your device",
        list: [
          "Opened content stays in memory; it is never written to the browser's storage.",
          "Kept encrypted, for the service: the shares you sent (to follow them), your current chats (to come back to them), your paid plan.",
          "Without an account, the list of shares is erased when you close the tab.",
          "Your light or dark theme choice is kept on the device; the language follows your browser's.",
        ],
      },
      {
        id: "paiement",
        h: "Payment",
        list: [
          "Payment is made in cryptocurrency, on the page of our provider OxaPay. None of its scripts is loaded on our pages.",
          "We only send it the order number, the price, the plan's name and the time of your request: never your name or email address.",
          "On its page, OxaPay sees your IP address and what you give it. It is responsible for its own processing. A cryptocurrency transaction is written to a public ledger.",
          "We do not ask for your country.",
          "Paid shares use anonymous proofs: nothing links a share to a pass or to an account.",
        ],
      },
      {
        id: "bases",
        h: "Why, and for how long",
        p: ["For each processing, what allows it (GDPR, article 6) and how long:"],
        list: [
          `Shares, chats and calls: performing the service (article 6.1.b). A share, until its expiry (${Math.max(...PAID.pro.ttlDays)} days at most); a chat message, 24 hours at most; a chat, until it ends; a call, for the time of the call.`,
          "A share or chat deleted before its end: our legitimate interest in explaining the deletion (article 6.1.f); 30 days at most.",
          "Protection against abuse: our legitimate interest (article 6.1.f); in memory only, 48 hours at most.",
          "Reports: our legal obligation (EU Digital Services Act, article 16; GDPR, article 6.1.c); for the time they are handled.",
          "Paid plans: performing the sale (article 6.1.b) and our accounting obligations (article 6.1.c). Unpaid order: 7 days; paid order: 180 days after the plan ends; pass code: 31 days after the plan ends; accounting records: 10 years.",
          "Safety copies of accounts and payments: our legitimate interest in restoring the service (article 6.1.f); 30 days at most.",
          "Messages you write to us: our legitimate interest in answering you (article 6.1.f); for the time of the request.",
        ],
      },
      {
        id: "destinataires",
        h: "Who receives your data",
        p: ["Nobody but us, except:"],
        list: [
          "our host, in France, acting on our behalf (see the legal notice);",
          "the storage of our encrypted safety copies, in the European Union, which cannot read them;",
          "OxaPay, for paying for paid plans;",
          "authorities, only on lawful request.",
        ],
      },
      {
        id: "transferts",
        h: "Transfers outside the European Union",
        p: ["None, except for payment: OxaPay may process data outside the European Union."],
      },
      {
        id: "responsable",
        h: "Data controller",
        p: ["The publisher of Shhgone, a sole trader (see the legal notice). No data protection officer: write to us (Contact page)."],
        link: { label: "Legal notice", path: "/legal" },
      },
      {
        id: "droits",
        h: "Your rights",
        p: [
          "Without an account, and apart from a purchase or a message you write to us, we keep nothing that could identify you.",
          "You can ask for access to your data, its rectification, its erasure, the restriction of its processing or its portability, object to processing based on our legitimate interest, and give instructions for after your death. Write to us (Contact page): we answer within one month.",
          "You can also complain to the CNIL: 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07, France (cnil.fr).",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
      {
        id: "autorites",
        h: "Requests from authorities",
        list: [
          "The content of a share or a chat: never, we do not have the key.",
          "For a link sent to us: we can destroy the share or the chat at once.",
        ],
      },
    ],
  }),
  conditions: (v) => ({
    title: "Terms of use and sale",
    lede: `The rules for using Shhgone, and the terms of sale of the Plus and Pro plans. Updated on ${CONDITIONS_MAJ.en}.`,
    blocks: [
      {
        h: "Purpose",
        p: [
          "Shhgone lets you send files, photos and videos, encrypted on your device, with a link (and a password if you wish), without an account, and talk in temporary chats (text, voice, video), end-to-end encrypted. These terms apply to any use of the site. By using Shhgone, you accept them.",
        ],
      },
      {
        h: "The service",
        list: [
          "Your content is encrypted in your browser before it leaves: we can neither read it, find it, nor give it back.",
          `A share erases itself when it expires (${v.h} h at most on the free plan) or after ${v.total} wrong passwords in all (a connection that gets it wrong ${v.tries} times is blocked from that share for ${v.bloc} h); once the chosen number of opens is reached (${v.opens} at most), nobody else can open it. Free limits: ${v.n} items and ${v.size} per share, ${v.jour}\u00a0GB of shares per day per connection (reset at midnight, Paris time), each share counting as at least ${v.min}.`,
          "Shhgone is not a backup service: keep your originals. A lost link or password cannot be recovered, not even by us.",
        ],
      },
      {
        id: "vente",
        h: "Paid plans: terms of sale",
        p: ["When they are offered, the Plus and Pro plans are bought on the Plans page. They add space and duration, and let you call without a time limit in a chat and give a chat a new lifetime; neither adds security."],
        list: [
          "Seller: Shhgone's publisher, a sole trader (see the legal notice). To write to us: Contact page.",
          "To use a plan: a recent browser, with nothing to install; for calls, a microphone, and a camera for video, with your consent in the browser.",
          `Prices: Plus €${PAID.plus.month} for one month or €${PAID.plus.year} for one year; Pro €${PAID.pro.month} for one month or €${PAID.pro.year} for one year. The same price for everyone: your country is neither asked for nor kept.`,
          `What you get: Plus, up to ${formatBytes(PAID.plus.bytes, "en")} per share and ${jours(PAID.plus.ttlDays, "or")} days; Pro, up to ${formatBytes(PAID.pro.bytes, "en")} and ${jours(PAID.pro.ttlDays, "or")} days; ${MAX_OPENS} opens at most, as on the free plan. Data included: ${PLUS_JETONS}\u00a0GB (Plus) or ${PRO_JETONS}\u00a0GB (Pro) per month (from date to date), not carried over; a share counts the size actually sent, to the nearest 10\u00a0MB. Unlimited calls, counting nothing from the included data (a daily anti-abuse cap, which normal use never reaches, applies). Chats: no limit on their number (on the free plan, 1\u00a0chat created a day; joining a chat is always unlimited), ${SALONS.plus.places} seats per chat, as on the free plan; a chat lasts up to ${SALONS.plus.heures / 24} days (Plus) or ${SALONS.pro.heures / 24} days (Pro) instead of ${SALONS.free.heures} hours, each message still being erased at most 24 hours after it arrives; giving a chat a new lifetime (“Renew the chat”) counts nothing.`,
          "Length: one month or one year, from date to date, starting the day the payment is confirmed. A month bought on the 5th ends on the 5th of the next month, a year on the same date the next year; bought on the 31st, it ends on the last day of shorter months.",
          "One-time payment, no automatic renewal: one purchase gives a single period. It is not a subscription: nothing is charged afterwards. When the period ends, the plan stops by itself; you can buy a new one if you wish. Apart from the legal guarantee, a period that has started is not refunded. Before you pay, the Plans page asks you to tick a box by which you ask for the plan to start as soon as you pay and expressly waive your right of withdrawal (French Consumer Code, article L221-28): without it, payment does not start.",
          "Payment: in cryptocurrency only, on the page of the provider OxaPay, to which we send you (until sales open, paid plans are marked “Soon”). The price is set in euros; the payment page converts it into the cryptocurrency you choose, at the current rate, and that amount is only valid for a limited time (the page expires after one hour). OxaPay's fees are paid by us; the network fees of the transaction, which your wallet adds when sending, are paid by you. The plan is active once OxaPay confirms the payment to us, which can take up to an hour. An amount received that is too low, or arrives after the payment page has expired, does not activate the plan: write to us (Contact page) with the order number; we activate the plan once the payment is completed, or refund you.",
          `Daily limit: at most ${PLUS_GO_JOUR}\u00a0GB (Plus) or ${PRO_GO_JOUR}\u00a0GB (Pro) per day, taken from the month's GB; available again at midnight (Paris time).`,
          "A plan is bought with an account: from the order and for good, it is tied to the account that ordered it (it cannot move to another account), and it follows you on the devices where you sign in. Your plan is a pass drawn at random by your device, kept encrypted in your account. Without a passkey or recovery key, the account and its plan are lost: the plan cannot be transferred.",
          "Invoice: ask us at the address on the Contact page, quoting the order number given on the payment page. After payment, “Download the sales receipt” also gives a summary, made on your device.",
          "Legal guarantee of conformity: for the whole length of the plan, we must provide a service that matches what is described here (French Consumer Code, articles L224-25-12 onwards). If something is wrong, write to us (Contact page): we bring the service into conformity; failing that, you are entitled to a price reduction or to terminate the contract, with a refund.",
        ],
      },
      {
        h: "Allowed use",
        p: ["Shhgone is for sending content privately. You may not use it to:"],
        list: [
          "spread illegal content: child sexual abuse, glorifying or inciting terrorism, inciting hatred or violence, intimate content shared without consent;",
          "harass, threaten, defraud or impersonate anyone;",
          "spread malware or a phishing page;",
          "share content you have no right to share (copyright, privacy, other people's personal data);",
          "disrupt the service (mass automated sending, getting around the limits or the anti-bot check).",
        ],
      },
      {
        h: "Your responsibilities",
        p: [
          "You are responsible for what you send and for who you send it to. Pass on the link (and the password, if there is one, another way) only to the person who should receive them.",
        ],
      },
      {
        h: "Reporting",
        p: [
          "Anyone who opened a share can report it, once per open. The share is deleted for everyone once half of its allowed opens have reported it (rounded up, at least two votes from two opens: 1 of 1, 2 of 2, 2 of 3, 3 of 5). One person alone therefore cannot delete a share meant for several people. See “Report abuse”.",
          "On the decision of an authority, or when we are sent the link to a share that is clearly illegal, we may also delete it.",
        ],
      },
      {
        h: "Moderation",
        p: [
          "We do not read shares or chats (they are encrypted on your device) and use no automated moderation tool. The only possible measures are deleting a share or a chat: through reports from the people who opened it (rule above), or by the publisher, in person, after a written report that includes the link, or at the request of an authority.",
          "When the publisher deletes in this way a reported content found not to comply with these terms, whoever opens its link afterwards is told: “This link was removed by Shhgone for use that does not comply with the terms of use.” Members connected to a chat at that moment read the same message. To do so, the server keeps for 30 days a code derived from the link, which can neither open it nor recover the content, and the date; nothing else.",
          "Any decision can be challenged by writing to the address on the Contact page: a person reviews it again.",
        ],
      },
      {
        h: "Availability",
        p: [
          "The service is provided as is, with no guarantee of availability. It may be interrupted for maintenance or after an incident; an upload in progress may then be lost and will have to be done again.",
        ],
      },
      {
        h: "Liability",
        p: [
          "To the extent permitted by law, we are not liable for the content exchanged, which we cannot read, nor for a share disappearing under its rules (expiry, opens, wrong passwords, reports). Nothing in these terms limits the rights the law gives you, in particular as a consumer.",
        ],
      },
      {
        h: "Personal data",
        p: ["What we keep, and above all what we don't, is described on the Privacy page."],
      },
      {
        h: "Intellectual property",
        p: ["Your content stays yours: we acquire no rights over it. Shhgone's code is public, under the AGPL-3.0 license."],
      },
      {
        h: "Changes",
        p: ["We may change these terms. The update date is shown at the top of this page; the version in force is the one shown when you use the service."],
      },
      {
        h: "Governing law",
        p: [
          "These terms are governed by French law. In case of a dispute, an amicable solution is sought first by writing to us (Contact page); failing that, the French courts have jurisdiction, subject to the rules that protect consumers.",
        ],
      },
    ],
  }),
  mentions: () => ({
    title: "Legal notice",
    lede: "Who publishes Shhgone, who hosts it, and how to reach us.",
    blocks: [
      {
        id: "editeur",
        h: "Publisher",
        list: [
          "Shhgone is published by a sole trader (entrepreneur individuel, EI).",
          "Contact: contact@shhgone.com (in French or English).",
          "Publication director: the publisher.",
        ],
      },
      { h: "Host", list: ["OVH SAS", "2 rue Kellermann, 59100 Roubaix, France", "Phone: +33 9 72 10 10 07", "Dedicated server in France. The domain name, its DNS and the mailbox are also with OVH SAS."] },
      {
        h: "Contact and illegal content",
        p: [
          "Single point of contact for authorities and users (EU Digital Services Act, articles 11 and 12), including removal requests from authorities: contact@shhgone.com, in French or English. Every message is read by a person, never by a bot alone.",
          "To report illegal content: from the share (“Report this share”), or in writing to contact@shhgone.com (see “Report abuse” for what to include); you can also report it to the authorities (in France: PHAROS, internet-signalement.gouv.fr).",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
      {
        h: "Personal data",
        p: ["See the Privacy page. To exercise your rights, write to contact@shhgone.com; you can also complain to the CNIL (cnil.fr)."],
      },
      { h: "Intellectual property and source code", p: ["The Shhgone name and logo belong to the publisher. Shhgone's code is public, under the AGPL-3.0 license."] },
    ],
  }),
  signaler: (v) => ({
    title: "Report abuse",
    lede: "An illegal or malicious share? If you opened it, you can report it in a few steps.",
    blocks: [
      {
        h: "From the share",
        list: [
          "Open the share with its link (and its password if it has one).",
          "Below the content, choose “Report this share”, say what is going on, then “Report”.",
          "Each open counts as one vote. The share is deleted for everyone once half of its allowed opens have reported it (at least two votes from two opens: 1 of 1, 2 of 2, 2 of 3, 3 of 5): downloads in progress are cut, no open remains possible. Otherwise your report is counted and the share stays open to the others.",
          "Terrorism or child sexual abuse: a single report deletes the share for everyone.",
          "For immediate removal in other cases, write to us (Contact page) with the link.",
        ],
      },
      {
        id: "salon",
        h: "From a chat",
        list: [
          "In the chat's settings, choose “Report this chat”, say what is happening, then “Leave and report”: you leave the chat, and we count this report for that chat, with nothing that identifies you. We cannot read the messages. The chat's creator does not have this button: they can destroy it.",
          "We are notified as soon as a chat is reported. For illegal content, also write to us (Contact page) with the chat's invitation link: we can close the chat right away.",
        ],
      },
      {
        h: "What we receive",
        p: [
          "A report holds only the category you chose (for example “Scam”) and the proof that you opened the share: neither the content nor who you are. We cannot read the share. We count, in memory only, reports per category since the server last started and their number per hour, to spot mass abuse; nothing is written to disk.",
          `Without the link (and the password, if there is one), nothing can be done to the share: it erases itself when it expires (${v.h} h at most on the free plan). For illegal content, you can also write to the address on the Contact page with the link.`,
        ],
      },
      {
        h: "In writing",
        list: [
          "Write to the address on the Contact page with: the full link of the share (including what follows the “#”) and its password if it has one and you have it, without which no one can see the content of a protected share; what seems illegal to you, and why; your name and email address (optional for child sexual abuse material); a sentence confirming that you report in good faith and that this information is accurate.",
          "If you can, attach a screenshot: otherwise, to check, we would have to open the share, which uses up an open. Never take a screenshot of child sexual abuse material: just describe it, the link is enough.",
          "We acknowledge receipt, a person reviews the share (never a bot alone), then we reply with our decision and the possible remedies.",
          "Manifestly illegal content is destroyed at once: no open remains possible, downloads in progress are cut. If someone's life or safety is threatened, we alert the authorities.",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
    ],
  }),
  contact: () => ({
    title: "Contact",
    lede: "A question, content to report, a legal request or a security flaw: write to us.",
    blocks: [
      {
        id: "adresse",
        h: "Our address",
        mail: true,
        p: ["In French or English. Every message is read by a person, never by a bot alone."],
      },
      {
        id: "pourquoi",
        h: "What to write to us about",
        list: [
          "A question, or help using Shhgone.",
          "Illegal content: the simplest way is to report it from the share. To report it in writing, the “Report abuse” page says what to include.",
          "Authorities and legal requests, including removal requests: this address is our single point of contact (EU Digital Services Act, articles 11 and 12).",
          "Exercising your rights over your personal data (GDPR): access, rectification, erasure, restriction, objection, portability, instructions for after your death. You can also complain to the CNIL (cnil.fr).",
          "Security: a flaw or unusual behaviour of the site. Tell us what you saw and how to reproduce it.",
        ],
        link: { label: "Report abuse", path: "/report" },
      },
      {
        id: "jamais",
        h: "What you should never send us",
        p: [
          "The full link of a share, with its password if it has one: whoever has them can open the share. The only exception is a written abuse report, where we need them to see the content, as the “Report abuse” page says.",
          "We will never ask you for a password.",
        ],
      },
      {
        id: "message",
        h: "What happens to your message",
        p: [
          "Your message and your email address arrive in our mailbox, hosted by OVH. We keep them while we handle your request, then erase them, unless the law requires otherwise.",
        ],
        link: { label: "Privacy", path: "/privacy" },
      },
    ],
  }),
};

// --- Avec le compte (__COMPTES__ seulement ; conception du compte par passkey §8, §12, §13 ; à relire par le juriste) ---

const COMPTE_FR: Partial<Record<InfoName, (p: InfoPage) => InfoPage>> = {
  confidentialite: (p) => ({
    ...p,
    lede: "Sans compte pour envoyer, recevoir ou rejoindre une discussion. Aucun traceur, aucune mesure d'audience, aucune publicité.",
    blocks: avecCompte(
      inserer(
        inserer(p.blocks, "Ce que nous ne gardons pas", {
          id: "compte",
          h: "Si vous créez un compte",
          list: [
            "Pour créer une discussion ou acheter une offre, un compte sans e-mail ni mot de passe, par passkey. Nous ne demandons ni adresse, ni numéro de téléphone, ni nom.",
            "Nous gardons la clé publique de chaque passkey et le mois de son ajout, un code à sens unique tiré de votre clé de récupération et de votre pseudo, la date de création (au jour) et de dernière connexion (au mois). Ce sont des données pseudonymes, mais personnelles.",
            "Votre pseudo, votre photo, votre offre et vos listes « Partages » et « Discussions » sont chiffrés sur vos appareils : le service ne peut pas les lire. Jamais un mot de passe de partage.",
            "Nous savons quelles discussions votre compte a créées, le temps de leur vie ; jamais quels partages.",
            "Une offre payante s'achète avec un compte et lui est reliée : nous savons donc quelle offre votre compte a achetée, et quand. Ce lien sert à l'arrêter si le compte est supprimé ou banni.",
            "Sur cet appareil, vous restez connecté jusqu'à « Se déconnecter », qui efface tout ce que le compte y garde.",
            "Apple, Google ou votre gestionnaire de mots de passe gardent la passkey : ils apprennent que vous avez un compte Shhgone et votre pseudo.",
            "Bannissement : définitif ; nous gardons sa date, sa catégorie et des codes à sens unique du pseudo exact et des passkeys, pour empêcher leur retour.",
            "Copies de sécurité : un compte supprimé peut y rester, chiffré, 30 jours au plus ; il n'en revient jamais.",
          ],
        }),
        "Si vous créez un compte",
        {
          id: "messagerie",
          h: "Messagerie",
          list: [
            "L'annuaire garde votre clé publique et de quoi vous envoyer une demande. Trouvable par votre pseudo : le pseudo en clair, pour les suggestions. Avec code ou introuvable : jamais en clair.",
            "Une demande de contact est scellée pour vous seul : nous ne savons ni qui l'envoie, ni ce qu'elle dit. Elle attend votre appareil 30 jours au plus.",
            "Chaque conversation passe par une boîte anonyme, que rien ne relie à un compte. Les messages y sont chiffrés de bout en bout et y restent jusqu'à ce que chacun les ait reçus, 7 jours au plus.",
            "Recherches et demandes utilisent des preuves anonymes : nous savons combien votre compte en prend par jour, pas où il les utilise.",
            "Limite : votre appareil joint vos conversations et votre compte depuis la même adresse, presque au même moment. Un serveur malveillant pourrait ainsi rapprocher de votre compte vos conversations, vos recherches et vos demandes de contact, sans pouvoir les lire.",
          ],
        },
      ),
      {
        droits: "Avec un compte : la page Compte montre ce que nous gardons ; vous y corrigez votre pseudo et votre photo, et vous supprimez votre compte à tout moment.",
        bases: [
          "Compte : l'exécution du service (article 6.1.b). Jusqu'à sa suppression, ou effacé au plus tard au début du 14e mois sans connexion (13 mois).",
          "Messagerie : l'exécution du service (article 6.1.b). Un message, 7 jours au plus ; une demande de contact, 30 jours au plus ; une conversation, 13 mois après sa dernière ouverture ; l'annuaire, jusqu'à la suppression du compte.",
          "Bannissements : notre intérêt légitime à protéger le service et ses utilisateurs (article 6.1.f). Gardés tant que le bannissement n'est pas levé.",
        ],
      },
    ),
  }),
  conditions: (p) => ({
    ...p,
    blocks: venteAvecCompte(
      inserer(p.blocks, "Signalement", {
      id: "compte",
      h: "Compte",
      p: [
        "Un compte gratuit sert à créer des discussions et à acheter une offre payante (Plus ou Pro) ; partager, ouvrir un lien et rejoindre une discussion restent sans compte. Il faut avoir au moins 15 ans.",
        "Le compte s'ouvre par une passkey ou par la clé de récupération montrée à sa création. Sans passkey ni clé de récupération, le compte ne peut pas être récupéré : nous n'avons aucun moyen de vous le rendre.",
        // compte/bannir.go, effacement.go, pass.go (D42-60, D42-61) : pass rattaché révoqué au bannissement et à la suppression.
        "Un compte qui crée des discussions pour nuire, ou qui ne respecte pas ces conditions, peut être banni. Le bannissement est définitif : ses discussions sont fermées et effacées, le compte est supprimé, et l'offre payante (Plus ou Pro) rattachée à ce compte est perdue, sans remboursement. Son pseudo exact et ses passkeys ne peuvent plus servir à un compte ; qui se connecte avec l'une d'elles apprend que le compte a été banni.",
        // compte/effacement.go (D42-61) : le pass rattaché est révoqué à la suppression aussi.
        "Supprimer votre compte arrête aussi l'offre payante (Plus ou Pro) rattachée au compte : elle est perdue, sans remboursement.",
        "Un compte sans connexion pendant 13 mois est effacé, au plus tard au début du 14e mois.",
      ],
    }),
    "Compte supprimé ou banni : l'offre est rattachée au compte avec lequel vous l'avez achetée (ou dans lequel vous l'avez rangée). Si vous supprimez le compte, ou s'il est banni (voir « Compte » ; le bannissement est définitif), le compte et ses discussions sont supprimés et l'offre est perdue, sans remboursement.",
    ),
  }),
  securite: (p) => ({
    ...p,
    blocks: inserer(
      inserer(p.blocks, "Ce que Shhgone ne peut pas faire", {
        id: "compte",
        h: "Ce que le compte ne protège pas",
        list: [
          "Votre clé de récupération est la clé du compte : qui la lit peut prendre le compte. Rangez-la hors ligne ; si elle a pu être vue, créez-en une nouvelle.",
          "Qui peut utiliser une de vos passkeys (téléphone déverrouillé, gestionnaire de mots de passe) a aussi votre compte.",
          "Sans passkey ni clé de récupération, le compte et ses données sont perdus.",
          "Un pseudo ne prouve pas une identité : n'importe qui peut choisir le même dans une discussion.",
        ],
      }),
      "Ce que le compte ne protège pas",
      {
        id: "messagerie",
        h: "Dans les conversations par pseudo",
        list: [
          "Un message non relevé reste chiffré sur le serveur 7 jours au plus, puis il est effacé.",
          "Pas de « en ligne » : personne ne voit quand vous êtes connecté.",
          "Le serveur peut rapprocher, par votre adresse IP et l'heure, votre compte et la connexion anonyme de la messagerie, même si votre adresse change.",
          "Dans une conversation à deux, le serveur sait lequel des deux appareils écrit.",
          "Le serveur connaîtra le nombre de membres d'un groupe.",
        ],
      },
    ),
  }),
  contact: (p) => ({
    ...p,
    blocks: p.blocks.map((b) =>
      b.id === "jamais"
        ? { ...b, p: [b.p![0]!, "Nous ne vous demanderons jamais un mot de passe ni votre clé de récupération de compte."] }
        : b,
    ),
  }),  // adminui (Comptes.Bannir) : le compte créateur du salon d'un lien d'invitation peut être banni.
  signaler: (p) => ({
    ...p,
    blocks: salonBanni(p.blocks, "Pour un contenu illégal, écrivez-nous aussi (page Contact) en joignant le lien d'invitation de la discussion : nous pouvons fermer la discussion et bannir le compte qui l'a créée."),
  }),
};

const COMPTE_EN: Partial<Record<InfoName, (p: InfoPage) => InfoPage>> = {
  confidentialite: (p) => ({
    ...p,
    lede: "No account to send, to receive or to join a chat. No trackers, no audience measurement, no ads.",
    blocks: avecCompte(
      inserer(
        inserer(p.blocks, "What we don't keep", {
          id: "compte",
          h: "If you create an account",
          list: [
            "To create a chat or buy a plan, an account with neither email nor password, using a passkey. We ask for no address, no phone number and no name.",
            "We keep each passkey's public key and the month it was added, a one-way code derived from your recovery key and from your nickname, the creation date (to the day) and the last sign-in (to the month). This is pseudonymous data, but personal.",
            "Your nickname, photo, plan and your “Shares” and “Chats” lists are encrypted on your devices: the service cannot read them. Never a share's password.",
            "We know which chats your account created, for as long as they live; never which shares.",
            "A paid plan is bought with an account and linked to it: we therefore know which plan your account bought, and when. This link is used to stop it if the account is deleted or banned.",
            "On this device, you stay signed in until “Sign out”, which erases everything the account keeps there.",
            "Apple, Google or your password manager keep the passkey: they learn that you have a Shhgone account and your nickname.",
            "Bans: permanent; we keep the date, the category and one-way codes of the exact nickname and of the passkeys, to prevent their return.",
            "Safety copies: a deleted account can stay in them, encrypted, for 30 days at most; it never comes back from them.",
          ],
        }),
        "If you create an account",
        {
          id: "messagerie",
          h: "Messaging",
          list: [
            "The directory keeps your public key and what is needed to send you a request. Findable by your nickname: the nickname in clear, for suggestions. With a code or unfindable: never in clear.",
            "A contact request is sealed for you alone: we know neither who sends it nor what it says. It waits for your device for 30 days at most.",
            "Each conversation goes through an anonymous box that nothing links to an account. Messages there are end-to-end encrypted and stay until everyone has received them, 7 days at most.",
            "Searches and requests use anonymous proofs: we know how many your account takes per day, not where it uses them.",
            "Limit: your device reaches your conversations and your account from the same address, at almost the same time. A malicious server could thus link your conversations, your searches and your contact requests to your account, without being able to read them.",
          ],
        },
      ),
      {
        droits: "With an account: the Account page shows what we keep; you correct your nickname and photo there, and you can delete your account at any time.",
        bases: [
          "Account: performing the service (article 6.1.b). Until it is deleted, or erased at the latest at the start of the 14th month without sign-in (13 months).",
          "Messaging: performing the service (article 6.1.b). A message, 7 days at most; a contact request, 30 days at most; a conversation, 13 months after it was last opened; the directory, until the account is deleted.",
          "Bans: our legitimate interest in protecting the service and its users (article 6.1.f). Kept as long as the ban is not lifted.",
        ],
      },
    ),
  }),
  conditions: (p) => ({
    ...p,
    blocks: venteAvecCompte(
      inserer(p.blocks, "Reporting", {
      id: "compte",
      h: "Account",
      p: [
        "A free account is used to create chats and to buy a paid plan (Plus or Pro); sharing, opening a link and joining a chat need no account. You must be at least 15.",
        "The account opens with a passkey or with the recovery key shown when it is created. Without a passkey or the recovery key, the account cannot be recovered: we have no way to give it back to you.",
        "An account that creates chats to do harm, or that does not comply with these terms, can be banned. A ban is permanent: its chats are closed and erased, the account is deleted, and the paid plan (Plus or Pro) tied to that account is lost, with no refund. Its exact nickname and its passkeys can no longer be used for an account; whoever signs in with one of them is told that the account has been banned.",
        "Deleting your account also stops the paid plan (Plus or Pro) tied to it: it is lost, with no refund.",
        "An account with no sign-in for 13 months is erased, at the latest at the start of the 14th month.",
      ],
    }),
    "Account deleted or banned: the plan is tied to the account you bought it with (or put it in). If you delete the account, or if it is banned (see “Account”; a ban is permanent), the account and its chats are deleted and the plan is lost, with no refund.",
    ),
  }),
  securite: (p) => ({
    ...p,
    blocks: inserer(
      inserer(p.blocks, "What Shhgone cannot do", {
        id: "compte",
        h: "What the account does not protect",
        list: [
          "Your recovery key is the key to the account: whoever reads it can take over the account. Keep it offline; if it may have been seen, create a new one.",
          "Whoever can use one of your passkeys (unlocked phone, password manager) also has your account.",
          "Without a passkey or the recovery key, the account and its data are lost.",
          "A nickname does not prove an identity: anyone can pick the same one in a chat.",
        ],
      }),
      "What the account does not protect",
      {
        id: "messagerie",
        h: "In conversations by nickname",
        list: [
          "A message not yet collected stays encrypted on the server for 7 days at most, then it is erased.",
          "No “online” status: nobody sees when you are connected.",
          "The server can link your account and the anonymous messaging connection by your IP address and the time, even if your address changes.",
          "In a one-to-one conversation, the server knows which of the two devices is writing.",
          "The server will know how many members a group has.",
        ],
      },
    ),
  }),
  contact: (p) => ({
    ...p,
    blocks: p.blocks.map((b) =>
      b.id === "jamais"
        ? { ...b, p: [b.p![0]!, "We will never ask you for a password or for your account recovery key."] }
        : b,
    ),
  }),  signaler: (p) => ({
    ...p,
    blocks: salonBanni(p.blocks, "For illegal content, also write to us (Contact page) with the chat's invitation link: we can close the chat and ban the account that created it."),
  }),
};
