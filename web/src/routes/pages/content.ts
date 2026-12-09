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
import { BUILD_ID, VERSION } from "../../app/build";
import { APPELS_PAR_JOUR, CONTENT_MAX, GO_PAR_JOUR, MAX_ITEMS, MAX_OPENS, PAID, PARTAGE_MIN, PW_BLOCK_HOURS, PW_TRIES, PW_TRIES_TOTAL, TTL_MAX_HOURS, SALONS } from "../../limits";
import { formatBytes, type Lang } from "../../i18n/format";
import { SOURCE_URL } from "./depot";
import { CREATION_SANS_BOURRAGE } from "../../engine/pure";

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
  securite: (v) => ({
    title: "Sécurité",
    lede: "Ce que Shhgone protège, comment, et ce qu'il ne peut pas faire. Aucune protection n'est parfaite : voici ce qui est vrai aujourd'hui.",
    blocks: [
      {
        id: "chiffrement",
        h: "Chiffré sur votre appareil",
        p: [
          "Vos fichiers et vos textes sont chiffrés dans votre navigateur, avant de partir. Ce qui arrive sur notre serveur est illisible sans la clé, pour nous comme pour n'importe qui d'autre.",
          "Le mot de passe, facultatif et désactivé par défaut, est volontairement lent à vérifier quand vous l'activez : essayer des mots de passe au hasard coûte très cher à qui voudrait le deviner.",
          "Les noms de fichiers, leurs types et vos textes sont chiffrés aussi : nous ne pouvons pas les lire.",
        ],
      },
      {
        id: "lien",
        h: "Le lien et le mot de passe",
        p: [
          "La clé est cachée dans la fin du lien, après le signe #. Les navigateurs n'envoient jamais cette partie à un serveur. Il faut le lien pour ouvrir un partage, et aussi le mot de passe si vous en avez mis un : notre serveur n'a ni l'un ni l'autre.",
          "Sans mot de passe (le réglage par défaut), quiconque a le lien peut ouvrir le partage : une sauvegarde de messagerie ou un historique de navigateur qui garde le lien suffit, tant que le partage existe et qu'il reste une ouverture. Activez le mot de passe et envoyez-le par un autre moyen pour plus de sûreté.",
          // Décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 22).
          `Avec un mot de passe, une connexion qui se trompe ${v.tries} fois est bloquée pour ce partage pendant ${v.bloc} h : le partage n'est pas supprimé, les autres destinataires l'ouvrent toujours. Filet contre un robot qui change d'adresse : au-delà de ${v.total} mots de passe faux en tout, le partage est supprimé, et son expéditeur en voit la cause dans « Partages ». Ce blocage reste en mémoire, comme les autres limites : aucune adresse n'est écrite. Il s'efface aussi à la fin de sa durée (${v.h} h au plus en gratuit). Une fois le nombre d'ouvertures choisi atteint (${v.opens} au plus), plus personne d'autre ne peut l'ouvrir ; il reste lisible jusqu'à sa fin par les personnes qui l'ont déjà ouvert.`,
        ],
      },
      {
        id: "serveur",
        h: "Ce que voit notre serveur",
        list: [
          "Des données chiffrées, et leur taille à 64 Kio près. Jamais la clé ni le mot de passe.",
          "Votre adresse IP pendant la connexion, comme pour tout site web. Notre serveur ne l'écrit nulle part.",
          "L'heure des envois et des ouvertures, et quels morceaux chiffrés sont lus.",
          "Aucune date de création n'est écrite. Mais l'échéance (arrondie au quart d'heure) et la durée choisie sont gardées : l'heure de l'envoi s'en déduit, au quart d'heure près.",
        ],
      },
      {
        id: "sortie",
        h: "Après la dernière ouverture",
        p: [
          "Quand toutes les ouvertures sont prises, personne d'autre ne peut entrer. Chaque personne qui a ouvert le partage peut y revenir depuis le même navigateur jusqu'à la fin de sa durée, sans compter d'ouverture : le contenu chiffré reste donc sur le serveur jusque-là. La dernière personne peut le détruire tout de suite ; sinon, il est effacé à la fin de la durée choisie à l'envoi.",
          "Pour revenir, ce navigateur garde l'autorisation d'ouverture, chiffrée, jamais la clé ni le mot de passe ; il faut rouvrir le lien (et retaper le mot de passe s'il y en a un). Depuis un autre appareil ou en navigation privée, le retour n'est plus possible si toutes les ouvertures sont prises.",
        ],
      },
      {
        id: "limites",
        h: "Ce que Shhgone ne peut pas faire",
        list: [
          "Empêcher une capture d'écran, une photo de l'écran ou une copie : ce que le destinataire voit ou télécharge lui appartient.",
          "Effacer l'historique de votre navigateur. Nous retirons la clé de la barre d'adresse, mais le navigateur a déjà noté l'adresse complète dans son historique (parfois synchronisé). Ouvrez le lien en navigation privée pour laisser moins de traces.",
          "Garantir que la mémoire de l'appareil est vidée : nous l'effaçons du mieux possible. Pour qu'un rechargement ne coûte pas une ouverture, le lien et un code d'ouverture restent dans le stockage de cet onglet le temps de l'ouverture (jamais le mot de passe ni le contenu ; sans mot de passe, ce lien suffit à rouvrir le partage).",
          "Tout effacer dans les fichiers. Photos, PDF et documents bureautiques perdent leurs informations cachées (lieu, appareil, auteur, dates), comme les vidéos et les sons, si vous les nettoyez avant l'envoi (un geste, sur votre appareil ; sans lui, le fichier part tel quel). Les archives et les formats non pris en charge partent tels quels : leur ligne le dit. Ce qui se voit dans l'image ou se lit dans le document reste : la vignette d'aperçu d'une photo est gardée (elle peut montrer la photo d'avant un recadrage ou une retouche), un PDF ne perd que ses propriétés de document (ses pages, leurs miniatures et ses images restent telles quelles), les commentaires d'un document gardent leurs auteurs, et un PDF modifié plusieurs fois peut garder d'anciens passages.",
          "Protéger « Partages » de quelqu'un qui utilise votre appareil déverrouillé : la liste est chiffrée, mais sa clé est sur le même appareil. Elle donne les liens de gestion (suivre, supprimer) et les noms de vos partages, et avec un compte les liens des partages que vous avez reçus (sans mot de passe, un tel lien suffit à ouvrir le partage), jamais leur contenu. Verrouillez votre appareil, ou retirez les entrées ; le navigateur garde aussi ces liens dans son historique.",
          "Protéger tout à fait « Salons » (avec un compte connecté) si quelqu'un utilise votre appareil déverrouillé. Les salons où vous êtes entré s'y rouvrent d'un clic, sans mot de passe, tant qu'ils durent ; la liste ne s'affiche qu'après une confirmation avec la passkey de votre compte, et leurs retours y sont chiffrés par une clé que seule cette confirmation rend. Cette clé est gardée sur l'appareil, chiffrée, tant que vous l'utilisez : une nouvelle page ou un nouvel onglet rouvrent la liste sans passkey si vous avez été actif depuis moins d'une heure (mesurée à l'heure de notre serveur : changer l'heure de l'appareil n'y change rien) ; au-delà d'une heure sans activité, la passkey est redemandée. Qui prend votre appareil déverrouillé dans l'heure voit donc la liste. Cela arrête quelqu'un qui utilise l'écran, pas quelqu'un qui copie les données du navigateur : votre compte, ouvert sur cet appareil, garde aussi ces salons. Retirez de la liste un salon que vous ne voulez pas garder.",
          "Pour une vraie protection, verrouillez votre appareil (code, Face ID ou empreinte du téléphone ou de l'ordinateur).",
          "Vérifier l'expéditeur : un lien peut venir de n'importe qui.",
          "Vous protéger d'un site piégé : si notre serveur ou notre code était compromis, le site servi pourrait voler les clés. C'est pour cela que le code est public et que le site se reconstruit à l'identique depuis ce code.",
          "Cacher votre adresse IP au serveur et à l'hébergeur pendant la connexion.",
        ],
        link: { label: "Vérifier que ce site sert bien le code public", path: "/verify", section: "verifier" },
      },
      {
        // Détail de l'écran d'entrée d'un salon (routes/salon/Explication.svelte, « Comment ça
        // marche ») : ce qui y était écrit jusqu'au 2 décembre.
        id: "dans-un-salon",
        h: "Dans un salon",
        list: [
          "Chaque appareil chiffre et déchiffre : le serveur ne fait que transmettre des messages qu'il ne peut pas lire. Ils sont écrits chiffrés sur son disque, illisibles pour lui, chaque message (texte, vocal, photo ou fichier) s'efface au plus tard 24 heures après son arrivée, lu ou non, et tout le reste à la fin du salon (24 heures au plus, 3 jours avec Plus, 7 jours avec Pro), ou plus tôt s'il est détruit ; une mise à jour, un redémarrage ou une panne du serveur les garde.",
          "Chaque message s'efface 5 minutes après avoir été lu par tous (le salon peut choisir une autre règle). L'effacement se fait sur les appareils des participants : une capture, une photo de l'écran ou une app modifiée peuvent garder un message. N'écrivez que ce que vous accepteriez de voir copié.",
          "« Retirer pour tous » (vos messages seulement) : le message, ses modifications et sa pièce jointe sont écrasés sur notre serveur, qui n'apprend que « retiré par son auteur », et effacés de la base de chaque appareil où il passe, qui ne garde que « message retiré » ; une personne absente ne le reçoit jamais. Ses modifications sont retirées du serveur une à une dans la minute qui suit, pour qu'il ne puisse pas les compter ; si la page se ferme avant, elles s'y effacent selon leur règle (24 heures au plus), illisibles pour lui. Les réactions des autres restent sur le serveur, illisibles pour lui, jusqu'à leur propre effacement (24 heures au plus). Ce que nous ne pouvons pas effacer : une capture ou une photo de l'écran, une copie déjà faite, un appareil ou une app modifiés, une sauvegarde de l'appareil ; et sur un disque SSD, le matériel ne garantit pas que les anciens octets, chiffrés, soient écrasés aussitôt.",
          "Vous ne voyez pas les messages envoyés avant votre arrivée.",
          "Shhgone ne vérifie l'identité de personne : le nom affiché dans un salon est choisi librement.",
          "Les autres voient quand vous écrivez, quand vous avez reçu et lu leurs messages, et quand vous étiez en ligne pour la dernière fois. Le serveur ne peut pas lire vos messages, mais il voit quand vous êtes actif.",
          "Le salon change de clés de chiffrement toutes les 100 messages, toutes les heures et à chaque arrivée ou départ. C'est automatique et invisible : cela ne limite ni le nombre de messages, ni la durée de la conversation.",
          "Le créateur gère les places, peut exclure quelqu'un et lui seul peut détruire le salon. Une personne exclue garde ce qu'elle a déjà vu, mais ne peut plus lire les messages suivants : l'invitation change, avec de nouvelles clés pour tous.",
          "Si vous rechargez ou fermez la page, rouvrez le lien d'invitation et redonnez le mot de passe : vous retrouvez votre place, sur ce même navigateur. Depuis un autre appareil, ou si les données du navigateur ont été effacées, vous entrez sur une nouvelle place.",
        ],
      },
      {
        id: "qr",
        h: "QR code et partage en un geste",
        p: [
          "« Partager » peut envoyer le lien et le mot de passe ensemble. Le QR code, lui, ne contient que le lien : le mot de passe se donne à part. Avec une seule ouverture (le réglage par défaut), personne d'autre ne pourra voir le contenu ensuite, et le destinataire verrait qu'il a déjà été ouvert.",
          "Mais quelqu'un qui lit un message contenant les deux avant le destinataire peut l'ouvrir à sa place. Pour plus de sûreté, envoyez le lien et le mot de passe par deux moyens différents.",
        ],
      },
      {
        id: "appareil",
        h: "Caméra et micro",
        p: [
          "Le site ne peut utiliser la caméra et le micro que pour ses propres enregistrements, après votre accord, et jamais à l'intérieur d'un autre site. Les autres fonctions sensibles du navigateur lui sont fermées.",
        ],
      },
      VERIFIER_FR.block,
    ],
    tech: {
      h: "Détails techniques (pour les experts)",
      list: [
        "Contenu, noms, types et textes : AES-256-GCM (WebCrypto), clés dérivées par HKDF-SHA-256 ; aucune cryptographie maison.",
        "Mot de passe (facultatif) : Argon2id (RustCrypto, dans le moteur WebAssembly du site), 64 Mio de mémoire, 3 passes, combiné à la clé du fragment du lien (après #), jamais transmise au serveur. Sans mot de passe, une clé tirée du fragment par HKDF-SHA-256 prend sa place ; le serveur reçoit les mêmes données et ne sait pas quels partages ont un mot de passe.",
        `Ouverture : le serveur vérifie une preuve dérivée de la clé et du mot de passe (ou de la clé seule), sans recevoir ni l'une ni l'autre. ${v.tries} preuves fausses depuis une même connexion (clé /64 ou IPv4 pseudonymisée, en mémoire, jamais l'adresse) la bloquent pour ce partage pendant ${v.bloc} h ; au-delà de ${v.total} preuves fausses en tout, le partage est supprimé, et le serveur garde, jusqu'à son ancienne échéance, une empreinte de son vérificateur de gestion et la cause, lisibles seulement avec le lien de gestion.`,
        // D42-99 : plus de bourrage jusqu'à un palier ; volume LUKS2 à vérifier sur le serveur
        // (deploy/README.md §2) avant de publier ; les partages ne sont jamais sauvegardés.
        "Taille : l'envoi chiffré commence dès qu'un fichier est ajouté, avant « Chiffrer et envoyer ». Le contenu part en morceaux chiffrés de 64 Kio : pendant l'envoi, le serveur voit la taille de chaque fichier à 64 Kio près. " +
          (CREATION_SANS_BOURRAGE
            ? "Le partage est gardé à sa taille chiffrée, sans bourrage : le serveur la connaît aussi à 64 Kio près, jamais le nombre de fichiers ni leurs noms."
            : "Le partage est gardé à une taille arrondie (palier) : au repos, le serveur ne connaît sa taille qu'à ce palier près, mais il l'a vue à 64 Kio près pendant l'envoi ; jamais le nombre de fichiers ni leurs noms.") +
          " Sur le serveur, elle est sur un volume chiffré, et les partages ne sont jamais sauvegardés.",
        "Salon : messages, photos, fichiers et vocaux chiffrés de bout en bout par MLS (OpenMLS, RustCrypto), avec un échange de clés hybride X25519 + ML-KEM-768, conçu pour résister à un futur ordinateur quantique qui aurait enregistré la conversation aujourd'hui. Signatures Ed25519. Appels : chiffrement DTLS-SRTP du navigateur, de bout en bout ; leur échange de clés est hybride post-quantique quand les deux navigateurs le proposent.",
        "Navigateur : en-têtes stricts (Content-Security-Policy, Permissions-Policy) ; aucun script, police ni traceur d'un autre site.",
        ...VERIFIER_FR.tech,
      ],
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
        h: "Ce que nous gardons",
        list: [
          `Le contenu chiffré et le strict nécessaire pour le servir : ${CREATION_SANS_BOURRAGE ? "sa taille à 64 Kio près" : "sa taille arrondie"}, son échéance arrondie au quart d'heure, le nombre d'ouvertures restantes et d'essais ratés, des codes de contrôle qui ne permettent pas de déchiffrer.`,
          "Rien de cela ne contient votre nom, votre adresse e-mail, votre adresse IP, le nom de vos fichiers ou leur contenu en clair.",
          "Partage ou salon supprimé par l'éditeur pour un contenu non conforme (voir les conditions d'utilisation, « Modération ») : 30 jours, un code tiré du lien, qui ne permet ni de l'ouvrir ni de retrouver le contenu, et la date, pour dire à qui l'ouvre qu'il a été supprimé par Shhgone.",
          // Causes de fin (server/internal/share/fins.go, table fins_partages ; décision du
          // propriétaire du 6 décembre 2026, campagne d'essais, n° 22 et réponse finale).
          "Partage supprimé avant son échéance (trop de mots de passe faux, son destinataire, des signalements ou son expéditeur) : une empreinte à sens unique de son code de gestion et la cause de la suppression, rien d'autre. Elles servent à dire à son expéditeur, et à lui seul (avec le lien de gestion), pourquoi son partage a disparu. Elles sont effacées à l'échéance prévue du partage, à l'heure où il devait expirer.",
          `Tout est effacé à l'échéance (${v.h} h au plus en gratuit), ou plus tôt à la destruction. Après la dernière ouverture, le contenu chiffré reste jusqu'à l'échéance, pour que le destinataire puisse y revenir, sauf s'il le détruit.`,
        ],
      },
      {
        // Salons persistants (server/internal/salon/persistance.go, reprise.go ; jamais dans
        // deploy/sauvegarder.sh).
        id: "salons",
        h: "Ce que nous gardons d'un salon",
        list: [
          "Les messages, photos, fichiers et vocaux d'un salon sont chiffrés de bout en bout sur les appareils de ses membres : nous ne pouvons pas les lire.",
          "Pour qu'un salon survive à un redémarrage ou à une panne de notre serveur, nous gardons sur son disque, le temps de la vie du salon : ces messages, fichiers et vocaux chiffrés, les places de ses membres et leur nombre, et pour chaque message, son heure d'arrivée et la place qui l'a envoyé. Cette copie est chiffrée une seconde fois, par une clé du salon elle-même protégée par une clé gardée sur notre serveur : cette seconde couche ne permet pas de lire les messages, qui restent chiffrés de bout en bout.",
          "Tout est effacé à la fin du salon (échéance ou destruction) ; un renouvellement efface la conversation. Un salon vit 24 heures au plus (3 jours avec Plus, 7 jours avec Pro), mais nous ne gardons jamais un message, une photo, un fichier ou un vocal plus de 24 heures après son arrivée, même s'il n'a pas été lu. Seuls restent jusqu'à la fin du salon, chiffrés, les profils (pseudonyme, photo) et les données du chiffrement du groupe, sans aucun message. Les salons ne sont jamais sauvegardés.",
        ],
      },
      {
        h: "Ce que nous ne gardons pas",
        list: [
          "Votre adresse IP n'est pas enregistrée. Le serveur la voit le temps de traiter chaque demande, comme tout site web, mais ne l'écrit nulle part. Pour les limites anti-abus (dont le volume gratuit du jour), il n'en garde qu'une empreinte, en mémoire seulement, sous une clé tirée au hasard et effacée chaque jour : ensuite, plus rien ne relie cette empreinte à votre adresse.",
          "Aucun cookie de notre part, et aucune mesure d'audience. Ce que le site garde sur votre appareil (dans le stockage du navigateur, IndexedDB, et dans celui de l'onglet ; voir « Sur votre appareil ») sert seulement au service que vous demandez : c'est pourquoi il ne vous demande pas de consentement et n'affiche pas de bandeau (loi Informatique et Libertés, article 82).",
          "Aucun journal des partages. Le serveur tient seulement, en mémoire, des compteurs globaux pour son exploitation (par exemple le nombre de partages créés depuis son dernier démarrage) : rien par personne, par adresse ni par partage, rien sur disque.",
        ],
      },
      {
        h: "Sur votre appareil",
        list: [
          "Le contenu déchiffré reste en mémoire et n'est jamais écrit dans le stockage du navigateur.",
          "Le lien et un code d'ouverture restent dans le stockage de l'onglet le temps de l'ouverture, pour qu'un rechargement ne coûte pas une ouverture.",
          "La langue des pages d'information est celle de leur adresse (« /en » pour l'anglais) ; les autres écrans suivent la langue de votre navigateur. Rien n'est gardé pour cela.",
          "Le thème clair ou sombre suit le réglage de votre appareil. Sans compte, le bouton soleil et lune ne vaut que pour l'onglet ouvert : rien n'est gardé. Avec un compte, votre choix est gardé chiffré dans votre profil, que nous ne pouvons pas lire.",
          "Salon : pour retrouver votre place après un rechargement, votre code de membre, le nom que vous y portez et la clé du salon sont gardés chiffrés sur cet appareil, lisibles seulement avec le mot de passe du salon ; ils s'effacent à la fin du salon.",
          // Journal chiffré du salon (salon/preuve.ts, `etats`) : décision du propriétaire du 6 décembre (campagne d'essais).
          "Salon, conversation : pour que vous retrouviez la conversation en revenant sur ce même appareil, le journal des messages encore en vie (un message retiré par son auteur en part aussitôt, il n'en reste que « message retiré ») et l'état de votre place sont gardés dans ce navigateur, chiffrés par une clé qu'il ne laisse lire à aucun script, mais qui est sur le même appareil. Ils s'effacent à la fin du salon si sa page est ouverte, sinon à votre prochaine visite du site ; un appareil qui ne revient jamais sur le site les garde, toujours chiffrés, au-delà. « Effacer l'historique », dans « Salons », efface de ce navigateur les messages et pièces jointes de tous vos salons ; l'état de votre place reste, pour que vous restiez dans les salons en cours.",
          "Offres payantes : le pass, son état lu le jour même, les preuves anonymes qu'il donne (avec l'heure où chacune a été obtenue) et les clés de signature déjà vues sont gardés chiffrés sur cet appareil.",
          "Partages : chaque partage que vous envoyez est gardé chiffré dans ce navigateur, pour le suivre et le supprimer : le lien de gestion, le lien du partage (pour vérifier son contenu sans consommer d'ouverture, avec son mot de passe s'il en a un), le nom du partage, sa taille, son nombre d'éléments, son échéance et ses ouvertures. Jamais un mot de passe ni le nom d'un fichier. Le lien d'un partage sans mot de passe suffit à l'ouvrir : nous ne pouvons pas le lire, mais quiconque utilise votre navigateur le peut. Sans compte, cette liste ne vit que dans cet onglet : elle s'efface quand vous le fermez, et un autre onglet ne la voit pas ; avec elle s'en va la gestion de ces partages, sauf si vous avez gardé leur lien de gestion. Une entrée s'efface aussi 7 jours après la fin du partage, et vous pouvez la retirer à tout moment. Sans compte, aucun salon n'est gardé dans une liste, ni aucune liste des partages reçus.",
          "Aucun historique des fichiers que vous recevez n'est gardé. L'ancien historique des téléchargements, s'il avait été activé sur cet appareil, est effacé à votre prochaine visite.",
        ],
      },
      {
        // Conception du paiement §3, §7, S16 à S19. Relu sur le code : server/internal/paiement
        // (base.go, jetons.go), web/src/paiement (jetons.ts, pass.ts). D42-44 : paiement unique en cryptomonnaie seulement ;
        // D42-54 : par OxaPay, redirection vers sa page (server/internal/paiement/oxapay.go : ni e-mail
        // ni nom envoyés, seulement la commande, le prix en euros et la description de l'offre).
        id: "paiement",
        h: "Offres payantes : le paiement",
        list: [
          "Le paiement, quand il est proposé, est un paiement unique en cryptomonnaie. Il se fait sur la page du prestataire OxaPay, vers laquelle nous vous envoyons. Aucun de ses scripts n'est chargé sur nos pages.",
          "Nous envoyons à OxaPay seulement un numéro de commande tiré au hasard, le prix en euros et le nom de l'offre (avec l'heure à laquelle vous avez demandé que l'offre commence tout de suite) : jamais votre nom ni votre adresse e-mail. Sur sa page, OxaPay voit votre adresse IP et ce que votre navigateur envoie à tout site, ce que vous lui donnez (par exemple une adresse e-mail, s'il la demande), la cryptomonnaie choisie, la transaction et les adresses de portefeuille ; il le garde selon ses propres règles. Une transaction en cryptomonnaie est inscrite dans un registre public (la chaîne de blocs) : elle peut y être reliée à votre portefeuille. Nous ne vous demandons pas votre pays.",
          "Votre appareil tire au hasard un pass, qui ne dit rien de vous. Nous gardons un code à sens unique tiré du pass, l'offre, le moyen de paiement (cryptomonnaie), les dates au jour, le nombre de Go restants du mois (une preuve par tranche de 10\u00a0Mo), le numéro de commande et un code à sens unique de la référence du paiement chez OxaPay (pour un remboursement). Jamais votre nom, votre adresse e-mail, votre pays, le montant ni votre adresse IP (l'offre et sa durée suffisent pourtant à retrouver le prix).",
          "Qui réunirait les données d'OxaPay et notre base pourrait relier votre identité à votre pass et à son offre, jamais à vos partages.",
          // Décision du propriétaire du 25 novembre (paiements.db, noms_offerts).
          "Exception : pour une personne qu'il connaît, l'exploitant peut offrir un accès sans paiement et y associer un nom ou une note ; ce nom est gardé sur notre serveur avec le code du pass, et effacé avec lui.",
          "Chaque partage payant utilise des preuves anonymes, signées « en aveugle » (Privacy Pass) : quand votre appareil demande des preuves, notre serveur voit le pass et combien il en prend ; quand un partage en utilise, il voit des preuves valables pour Plus ou Pro, sans pouvoir savoir de quel pass elles viennent. Les preuves ne relient pas non plus deux partages entre eux. Une preuve vaut 10 Mo : un partage en utilise une par tranche de 10 Mo envoyée. Notre serveur voit donc que ces preuves vont ensemble, et la taille du partage à 10 Mo près, qu'il connaît déjà par l'envoi ; rien de plus.",
          "Les appels audio et vidéo des salons sont ouverts à tous : en gratuit, 2 minutes d'appel par salon, partagées par les participants sans offre et comptées à partir du premier décroché, puis 30 minutes d'attente après la fin de ces 2 minutes, comptées par notre serveur. Avec Plus ou Pro, votre appareil utilise une preuve anonyme d'appel, au premier appel dans un salon : vous appelez alors sans limite de durée dans ce salon jusqu'à sa fin ; les participants sans offre restent soumis à la règle gratuite. Ces preuves d'appel ne comptent rien de vos données incluses ; un pass peut en obtenir 5 par jour (Plus) ou 20 (Pro), jusqu'à minuit (heure de Paris), et une preuve ne sert que le jour où elle a été obtenue. Pour compter ce plafond, notre serveur garde, à côté du code tiré du pass, le jour et le nombre de preuves d'appel obtenues ce jour-là (effacés avec le pass) ; il ne sait pas dans quels salons elles servent. Notre serveur voit qu'un participant de ce salon a utilisé une preuve d'appel, sans savoir de quel pass elle vient ni si c'est Plus ou Pro ; mais si c'est le créateur du salon, que notre serveur connaît par son compte, il apprend ainsi que ce compte a une offre payante, toujours sans savoir quel pass.",
          "Limite : chaque preuve porte le jour de sa clé. Un partage payant ne se cache donc que parmi les pass de la même offre qui ont pris des preuves ce jour-là ou la veille.",
          "Limite : l'heure. Après chaque partage payant, tant que le site reste ouvert, votre appareil refait sa petite réserve de preuves à une heure tirée au hasard. Mais sans preuve en réserve (premier partage payant, ou après un ou deux jours sans), les preuves sont demandées au moment même du partage ; de même, l'appareil demande l'état du pass au plus une fois par jour (et après un paiement ou un refus), à l'ouverture de l'accueil ou de la page d'envoi. Avec peu d'acheteurs, notre serveur pourrait alors rapprocher par l'heure un partage payant fait juste après de votre pass ; de même pour un appel lancé juste après (et donc pour le salon où il a lieu).",
          "Limite : la même clé pour tous. Un serveur malveillant pourrait donner une clé par personne et reconnaître ainsi ses preuves. Pour le gêner, notre serveur annonce ses clés sept jours à l'avance ; votre appareil garde celles qu'il a vues et refuse, avec un avertissement, une clé différente pour un jour déjà annoncé. Mais un serveur qui donnerait à votre appareil ses propres clés dès le premier contact ne serait pas détecté par cet appareil seul : il faudrait comparer avec une autre source, par exemple entre le site et les futures apps.",
          // service.go (gardeAttente, gardeLitiges, gardePass), jetons.go (depenses), sauvegarder.sh.
          "Durées : une commande non payée est effacée après 7 jours ; une commande payée est gardée jusqu'à 180 jours après la fin de l'offre (délai des contestations de paiement), puis effacée ; le code du pass, 31 jours après la fin de l'offre. Une preuve utilisée n'est gardée que deux jours, sous forme de code à sens unique, pour qu'elle ne serve qu'une fois. Cette base est sauvegardée chaque jour, chiffrée, chez un autre hébergeur ; chaque copie est effacée après 7 jours.",
          "OxaPay est responsable de ses propres traitements (paiement, lutte contre la fraude, obligations légales), selon ses conditions et sa politique de confidentialité ; il peut traiter des données hors de l'Union européenne. Les factures et la comptabilité sont tenues à partir de ses relevés, hors de notre serveur, et gardées 10 ans comme la loi l'exige.",
        ],
      },
      {
        // Conception des appels §5, §6, §7 : relais TURN sur notre machine (deploy/shhcheck/turn.go).
        id: "appels",
        h: "Appels audio et vidéo",
        list: [
          "Le son et l'image sont chiffrés de bout en bout entre les participants (DTLS-SRTP) : notre relais les transmet sans pouvoir les lire.",
          "Ils passent toujours par notre relais, pour tout le monde : les autres participants ne voient pas votre adresse IP. Le relais, lui, la voit pendant l'appel, avec le volume et les horaires, en mémoire seulement ; rien n'est écrit sur disque.",
          "Pour joindre le relais, votre appareil reçoit un identifiant temporaire (2 minutes pour un appel gratuit, 4 heures au plus sinon) qui ne désigne ni le salon, ni la personne ; à son échéance, le relais coupe l'appel. Il porte une étiquette tirée de votre place dans le salon, illisible pour le relais : elle lui sert seulement à limiter le nombre de connexions d'une même place. Pour compter les 2 minutes et les 30 minutes d'attente, notre serveur garde en mémoire seulement l'heure du dernier appel gratuit de chaque salon, effacée avec le salon.",
          "Notre serveur ne sait pas ce qui se dit, ni qui appelle qui. Mais il voit quelles places d'un salon demandent un identifiant pour le relais et envoient des messages chiffrés pendant l'appel : il peut donc savoir quelles places sont en appel, et combien de temps.",
        ],
      },
      {
        id: "contact",
        h: "Si vous nous écrivez",
        p: [
          "Votre message et votre adresse e-mail arrivent dans notre messagerie, hébergée par OVH. Nous les gardons le temps de traiter votre demande, puis nous les effaçons, sauf obligation légale (par exemple une demande d'une autorité). Les alertes techniques que notre serveur nous envoie ne contiennent aucune donnée d'utilisateur.",
        ],
      },
      {
        id: "hebergement",
        h: "Hébergement",
        p: [
          "Le site et ses données sont hébergés en France, sur un serveur dédié loué à OVH. Seules les bases des comptes et des paiements sont sauvegardées, chiffrées, chez un autre hébergeur ; jamais les partages ni les salons.",
        ],
      },
      {
        id: "verification",
        h: "Vérification anti-robot",
        p: [
          "Une petite preuve de calcul est faite par votre navigateur, sans service extérieur.",
        ],
      },
      {
        id: "responsable",
        h: "Responsable du traitement",
        p: [
          "Le responsable de ces traitements est l'éditeur de Shhgone, entrepreneur individuel (voir les mentions légales). Nous n'avons pas désigné de délégué à la protection des données, qui n'est pas obligatoire pour ce service : pour toute question, écrivez-nous (page Contact).",
        ],
        link: { label: "Mentions légales", path: "/legal" },
      },
      {
        // Durées lues dans le code : limits (minuit à Paris, point 14), salon/essais.go (24 h),
        // paiement/service.go ; compte et bannissements : COMPTE_FR.
        id: "bases",
        h: "Bases légales et durées",
        p: ["Pour chaque traitement, ce qui le permet (RGPD, article 6) et combien de temps les données sont gardées :"],
        list: [
          "Partages, salons et appels : l'exécution du service que vous demandez (article 6.1.b). Un partage est gardé jusqu'à son échéance ou sa destruction ; un salon, jusqu'à sa fin ; les données d'un appel, en mémoire, le temps de l'appel.",
          "Limites anti-abus : notre intérêt légitime à protéger le service (article 6.1.f). Codes à sens unique en mémoire seulement, effacés au plus tard à minuit, heure de Paris ; pour les mots de passe faux à l'entrée d'un salon, 24 heures au plus ; à l'ouverture d'un partage, 48 heures au plus.",
          "Signalements : notre obligation légale de les traiter (règlement européen sur les services numériques, article 16 ; RGPD, article 6.1.c). Un signalement fait depuis un partage ou un salon n'est qu'une catégorie comptée en mémoire ; un signalement écrit est gardé le temps de son traitement.",
          "Offres payantes : l'exécution de la vente (article 6.1.b) et nos obligations comptables (article 6.1.c). Durées dites plus haut (« Offres payantes : le paiement ») ; les pièces comptables sont gardées 10 ans.",
          "Sauvegardes des bases des comptes et des paiements : notre intérêt légitime à rétablir le service après un incident (article 6.1.f) ; chaque copie est effacée après 30 jours.",
          "Messages que vous nous écrivez : notre intérêt légitime à vous répondre (article 6.1.f), ou notre obligation légale pour les demandes des autorités (article 6.1.c). Gardés le temps de la demande.",
        ],
      },
      {
        id: "destinataires",
        h: "Qui reçoit vos données",
        p: ["Personne d'autre que nous, sauf :"],
        list: [
          "OVH SAS, notre hébergeur, en France (serveur, nom de domaine, messagerie), qui agit pour notre compte (sous-traitant) ;",
          "le fournisseur du stockage de nos sauvegardes chiffrées, un hébergeur établi dans l'Union européenne, qui ne peut pas les lire ;",
          "OxaPay, pour le paiement des offres payantes, responsable de ses propres traitements (voir « Offres payantes : le paiement ») ;",
          "les autorités, seulement sur demande légale (voir « Demandes des autorités »).",
        ],
      },
      {
        id: "transferts",
        h: "Transferts hors de l'Union européenne",
        p: [
          "Nous ne transférons aucune donnée hors de l'Union européenne, sauf pour le paiement : notre serveur et notre messagerie sont en France, et nos sauvegardes restent dans l'Union européenne ; OxaPay, lui, peut être établi ou traiter des données hors de l'Union européenne. Notre serveur ne lui envoie que le numéro de commande, le prix, le nom de l'offre et l'heure de votre demande d'exécution immédiate ; ce que vous saisissez sur sa page, vous le lui donnez directement.",
        ],
      },
      {
        id: "droits",
        h: "Vos droits",
        p: [
          "Sans compte, et hors des messages que vous nous écrivez, nous ne gardons rien qui permette de vous identifier ni de retrouver vos partages à partir de votre identité (pour un achat ou un accès offert, voir les limites dites plus haut). Un partage peut être détruit à tout moment par son expéditeur (lien de gestion) ou, à la dernière ouverture, par son destinataire.",
          "Vous pouvez demander l'accès à vos données, leur rectification, leur effacement ou la limitation de leur traitement, vous opposer à un traitement fondé sur notre intérêt légitime, recevoir dans un format courant les données que vous nous avez fournies (portabilité), et donner des directives sur leur sort après votre décès. Écrivez-nous (page Contact) : nous répondons dans un délai d'un mois. Comme nous ne gardons presque rien qui vous désigne, nous pourrons vous demander de quoi retrouver ces données (par exemple un numéro de commande).",
          "Vous pouvez aussi adresser une réclamation à la CNIL : 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07 (cnil.fr).",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
      {
        h: "Demandes des autorités",
        p: [
          "Nous répondons aux demandes légales des autorités, qui nous écrivent à l'adresse de la page Contact. Voici ce que nous pouvons leur donner, et ce que nous ne pouvons pas donner, parce que nous ne l'avons pas.",
        ],
        list: [
          "Le contenu d'un partage ou d'un salon : jamais, il est chiffré sur votre appareil et nous n'avons pas la clé.",
          "Qui a envoyé ou ouvert un partage : rien ne permet de le savoir, aucune adresse IP n'est gardée.",
          "Sur un lien transmis : nous pouvons détruire le partage ou le salon tout de suite.",
          "Avec un compte : seulement ce que garde le compte, jamais le contenu ni une adresse IP.",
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
          "Shhgone permet d'envoyer des fichiers, des photos, des vidéos, des messages vocaux et des notes, chiffrés sur votre appareil, par un lien (et un mot de passe si vous le voulez), sans compte, et de discuter dans des salons temporaires (texte, voix, vidéo), chiffrés de bout en bout. Ces conditions s'appliquent à toute utilisation du site. En utilisant Shhgone, vous les acceptez.",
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
        p: ["Quand elles sont proposées, les offres Plus et Pro s'achètent sur la page Offres. Elles ajoutent de la place et de la durée, et permettent d'appeler sans limite de durée dans un salon et de donner une nouvelle durée à un salon ; aucune n'ajoute de sécurité."],
        list: [
          "Vendeur : l'éditeur de Shhgone, entrepreneur individuel (voir les mentions légales). Pour nous écrire : page Contact.",
          "Pour utiliser une offre : un navigateur récent, sans rien à installer ; pour les appels, un micro, et une caméra pour la vidéo, avec votre accord dans le navigateur.",
          `Prix : Plus ${PAID.plus.month}\u00a0€ pour un mois ou ${PAID.plus.year}\u00a0€ pour un an ; Pro ${PAID.pro.month}\u00a0€ pour un mois ou ${PAID.pro.year}\u00a0€ pour un an. Le même prix pour tous : votre pays n'est ni demandé ni gardé.`,
          `Contenu : Plus, jusqu'à ${formatBytes(PAID.plus.bytes, "fr")} par partage et ${jours(PAID.plus.ttlDays, "ou")} jours ; Pro, jusqu'à ${formatBytes(PAID.pro.bytes, "fr")} et ${jours(PAID.pro.ttlDays, "ou")} jours ; ${MAX_OPENS} ouvertures au plus, comme en gratuit. Données incluses : ${PLUS_JETONS}\u00a0Go (Plus) ou ${PRO_JETONS}\u00a0Go (Pro) par mois (de date à date), sans report ; un partage compte la taille réellement envoyée, à 10\u00a0Mo près. Appels sans limite de durée dans ${APPELS_PAR_JOUR.plus}\u00a0salons par jour (Plus) ou ${APPELS_PAR_JOUR.pro} (Pro), de nouveau à minuit (heure de Paris), sans rien compter des données incluses. Salons : sans limite de nombre (en gratuit, 1\u00a0salon créé par jour ; rejoindre un salon est toujours sans limite), ${SALONS.plus.places} places par salon, comme en gratuit ; un salon vit jusqu'à ${SALONS.plus.heures / 24} jours (Plus) ou ${SALONS.pro.heures / 24} jours (Pro), au lieu de ${SALONS.free.heures} heures, chaque message restant effacé 24 heures au plus après son arrivée ; donner une nouvelle durée à un salon (« Renouveler le salon ») ne compte rien.`,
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
          "Nous ne lisons pas les partages ni les salons (ils sont chiffrés sur votre appareil) et n'utilisons aucun outil automatique de modération. Les seules mesures possibles sont la suppression d'un partage ou d'un salon : par les signalements des personnes qui l'ont ouvert (règle ci-dessus), ou par l'éditeur, en personne, après un signalement écrit qui joint le lien, ou sur demande d'une autorité.",
          // D42-77 : pierre tombale (server/internal/share/moderation.go), 30 à 31 jours.
          "Quand l'éditeur supprime ainsi un contenu signalé et jugé non conforme à ces conditions, la personne qui ouvre ensuite son lien en est informée : « Ce lien a été supprimé par Shhgone pour une utilisation non conforme aux conditions d'utilisation. » Les membres connectés à un salon à ce moment-là lisent le même message. Pour cela, le serveur garde 30 jours un code tiré du lien, qui ne permet ni de l'ouvrir ni de retrouver le contenu, et la date ; rien d'autre.",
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
        h: "Depuis un salon",
        list: [
          "Dans les réglages du salon, choisissez « Signaler ce salon », dites ce qui se passe, puis « Quitter et signaler » : vous quittez le salon, et nous comptons ce signalement pour ce salon, sans rien qui vous identifie. Nous ne pouvons pas lire les messages. Le créateur du salon n'a pas ce bouton : il peut le détruire.",
          "Nous sommes prévenus dès qu'un salon est signalé. Pour un contenu illégal, écrivez-nous aussi (page Contact) en joignant le lien d'invitation du salon : nous pouvons fermer le salon tout de suite.",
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
  securite: (v) => ({
    title: "Security",
    lede: "What Shhgone protects, how, and what it cannot do. No protection is perfect: here is what is true today.",
    blocks: [
      {
        id: "chiffrement",
        h: "Encrypted on your device",
        p: [
          "Your files and texts are encrypted in your browser before they leave. What reaches our server is unreadable without the key, for us as for anyone else.",
          "The password, optional and off by default, is deliberately slow to check when you turn it on: trying passwords at random is very expensive for anyone who wants to guess it.",
          "File names, their types and your texts are encrypted too: we can't read them.",
        ],
      },
      {
        id: "lien",
        h: "The link and the password",
        p: [
          "The key is hidden at the end of the link, after the # sign. Browsers never send that part to a server. Opening a share takes the link, and also the password if you set one: our server has neither.",
          "Without a password (the default), anyone who has the link can open the share: a messaging backup or a browser history that keeps the link is enough, as long as the share exists and an open is left. Turn on the password and send it another way to be safer.",
          `With a password, a connection that gets it wrong ${v.tries} times is blocked from that share for ${v.bloc} h: the share is not deleted, and the other recipients can still open it. As a safety net against a robot that changes address: beyond ${v.total} wrong passwords in all, the share is deleted, and its sender sees why in “Shares”. This block stays in memory, like the other limits: no address is written down. It is also erased when its time runs out (${v.h} h at most on the free plan). Once the chosen number of opens is reached (${v.opens} at most), nobody else can open it; it stays readable until it ends for the people who have already opened it.`,
        ],
      },
      {
        id: "serveur",
        h: "What our server sees",
        list: [
          "Encrypted data, and its size to within 64 KiB. Never the key or the password.",
          "Your IP address while you are connected, like any website. Our server never writes it down.",
          "When shares are sent and opened, and which encrypted pieces are read.",
          "No creation date is written. But the expiry (rounded to the quarter hour) and the chosen duration are kept: the time of sending can be worked out from them, to the quarter hour.",
        ],
      },
      {
        id: "sortie",
        h: "After the last open",
        p: [
          "Once all opens are used, nobody else can get in. Each person who opened the share can come back to it from the same browser until its time runs out, without using an open: the encrypted content therefore stays on the server until then. The last person can destroy it right away; otherwise it is erased at the end of the duration chosen when sending.",
          "To come back, this browser keeps the open permission, encrypted, never the key or the password; you reopen the link (and type the password again if there is one). From another device or in a private window, coming back is no longer possible once all opens are used.",
        ],
      },
      {
        id: "limites",
        h: "What Shhgone cannot do",
        list: [
          "Prevent a screenshot, a photo of the screen or a copy: what the recipient sees or downloads is theirs.",
          "Erase your browser history. We remove the key from the address bar, but the browser has already recorded the full address in its history (sometimes synced). Open the link in a private window to leave fewer traces.",
          "Guarantee the device's memory is wiped: we clear it as best we can. So that a reload doesn't cost an open, the link and an open code stay in this tab's storage while the share is open (never the password or the content; without a password, that link is enough to reopen the share).",
          "Remove everything from files. Photos, PDFs and office documents lose their hidden information (location, device, author, dates), as do videos and audio, if you clean them before sending (one tap, on your device; without it, the file is sent as is). Archives and unsupported formats are sent as they are: their row says so. What is visible in the picture or readable in the document stays: a photo keeps its preview thumbnail (it may show the photo as it was before cropping or editing), a PDF only loses its document properties (its pages, their thumbnails and its images stay as they are), comments in a document keep their authors, and a PDF edited several times may keep older passages.",
          "Protect “Shares” from someone using your unlocked device: the list is encrypted, but its key is on the same device. It gives the management links (track, delete) and the names of your shares, and with an account the links of the shares you received (without a password, such a link is enough to open the share), never their content. Lock your device, or remove the entries; the browser also keeps these links in its history.",
          "Fully protect “Rooms” (with an account signed in) if someone uses your unlocked device. The rooms you entered reopen there in one click, without the password, for as long as they last; the list only shows after you confirm with your account's passkey, and their way back in is encrypted there with a key that only this confirmation gives back. This key is kept on the device, encrypted, while you use it: a new page or tab reopens the list without the passkey if you were active less than an hour ago (measured by our server's time: changing the device's clock changes nothing); after an hour without activity, the passkey is asked again. Someone who picks up your unlocked device within the hour therefore sees the list. This stops someone using the screen, not someone who copies the browser's data: your account, open on this device, also keeps these rooms. Remove from the list a room you don't want to keep.",
          "For real protection, lock your device (the passcode, Face ID or fingerprint of your phone or computer).",
          "Verify the sender: a link can come from anyone.",
          "Protect you from a tampered site: if our server or code were compromised, the site could steal keys. That is why the code is public and the site can be rebuilt identically from it.",
          "Hide your IP address from the server and the host while you are connected.",
        ],
        link: { label: "Check that this site serves the public code", path: "/verify", section: "verifier" },
      },
      {
        // Detail of a room's entry screen (routes/salon/Explication.svelte, “How it works”).
        id: "dans-un-salon",
        h: "In a room",
        list: [
          "Each device encrypts and decrypts: the server only passes along messages it cannot read. They are written encrypted on its disk, unreadable to it, each message (text, voice message, photo or file) is erased at the latest 24 hours after it arrives, read or not, and everything else when the room ends (24 hours at most, 3 days with Plus, 7 days with Pro), or sooner if it is destroyed; a server update, restart or crash keeps them.",
          "Each message erases itself 5 minutes after everyone has read it (the room can choose another rule). Erasing happens on the participants' devices: a screenshot, a photo of the screen or a modified app can keep a message. Only write what you would accept to see copied.",
          "“Remove for everyone” (your own messages only): the message, its edits and its attachment are overwritten on our server, which only learns “removed by its author”, and erased from the database of every device it reached, which keeps only “message removed”; someone who is away never receives it. Its edits are removed from the server one by one within the following minute, so that it cannot count them; if the page closes before that, they are erased there by their own rule (24 hours at most), unreadable to it. Other people's reactions stay on the server, unreadable to it, until their own erasure (24 hours at most). What we cannot erase: a screenshot or a photo of the screen, a copy already made, a modified device or app, a backup of the device; and on an SSD, the hardware does not guarantee that the old bytes, encrypted, are overwritten right away.",
          "You do not see messages sent before you arrived.",
          "Shhgone checks nobody's identity: the name shown in a room is freely chosen.",
          "Others see when you are typing, when you received and read their messages, and when you were last online. The server cannot read your messages, but it sees when you are active.",
          "The room changes its encryption keys every 100 messages, every hour and at each arrival or departure. It is automatic and invisible: it limits neither the number of messages nor the length of the conversation.",
          "The creator manages the seats, can remove someone and is the only one who can destroy the room. A removed person keeps what they have already seen, but can no longer read the following messages: the invitation changes, with new keys for everyone.",
          "If you reload or close the page, open the invitation link again and re-enter the password: you get your seat back, in this same browser. From another device, or if the browser's data was cleared, you enter on a new seat.",
        ],
      },
      {
        id: "qr",
        h: "QR code and one-tap sharing",
        p: [
          "“Share” can send the link and the password together. The QR code holds the link only: the password is given separately. With a single open (the default), nobody else can see the content afterwards, and the recipient would see it had already been opened.",
          "But someone who reads a message holding both before the recipient can open it in their place. To be safer, send the link and the password through two different channels.",
        ],
      },
      {
        id: "appareil",
        h: "Camera and microphone",
        p: [
          "The site can only use the camera and microphone for its own recordings, after you agree, and never inside another site. The browser's other sensitive features are closed to it.",
        ],
      },
      VERIFIER_EN.block,
    ],
    tech: {
      h: "Technical details (for experts)",
      list: [
        "Content, names, types and texts: AES-256-GCM (WebCrypto), keys derived with HKDF-SHA-256; no home-made cryptography.",
        "Password (optional): Argon2id (RustCrypto, in the site's WebAssembly engine), 64 MiB of memory, 3 passes, combined with the key in the link fragment (after #), which is never sent to the server. Without a password, a key derived from the fragment by HKDF-SHA-256 takes its place; the server receives the same data and does not know which shares have a password.",
        `Opening: the server checks a proof derived from the key and the password (or the key alone), without receiving either. ${v.tries} wrong proofs from one connection (pseudonymised /64 or IPv4 key, in memory, never the address) block it from that share for ${v.bloc} h; beyond ${v.total} wrong proofs in all, the share is deleted, and the server keeps, until its former expiry, a hash of its management verifier and the reason, readable only with the management link.`,
        "Size: the encrypted upload starts as soon as a file is added, before “Encrypt and send”. The content goes up in encrypted 64 KiB pieces: during the upload, the server sees the size of each file to within 64 KiB. " +
          (CREATION_SANS_BOURRAGE
            ? "The share is kept at its encrypted size, without padding: the server knows it to within 64 KiB too, never the number of files or their names."
            : "The share is kept at a rounded size (size step): at rest, the server only knows its size to within that step, but it saw it to within 64 KiB during the upload; never the number of files or their names.") +
          " On the server, it sits on an encrypted volume, and shares are never backed up.",
        "Rooms: messages, photos, files and voice notes are end-to-end encrypted with MLS (OpenMLS, RustCrypto), with a hybrid X25519 + ML-KEM-768 key exchange, designed to resist a future quantum computer that recorded the conversation today. Ed25519 signatures. Calls: the browser's DTLS-SRTP encryption, end to end; their key exchange is post-quantum hybrid when both browsers offer it.",
        "Browser: strict headers (Content-Security-Policy, Permissions-Policy); no script, font or tracker from another site.",
        ...VERIFIER_EN.tech,
      ],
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
        h: "What we keep",
        list: [
          `The encrypted content and only what is needed to serve it: ${CREATION_SANS_BOURRAGE ? "its size to within 64 KiB" : "its rounded size"}, its expiry rounded to the quarter hour, the opens and failed attempts left, and check codes that cannot decrypt anything.`,
          "None of it holds your name, email address, IP address, file names or readable content.",
          "A share or room deleted by the publisher for non-compliant content (see the terms of use, “Moderation”): for 30 days, a code derived from the link, which can neither open it nor recover the content, and the date, to tell whoever opens it that it was removed by Shhgone.",
          "A share deleted before its expiry (too many wrong passwords, its recipient, reports or its sender): a one-way hash of its management code and the cause of the deletion, nothing else. They are used to tell its sender, and only them (with the management link), why their share disappeared. They are erased at the share's planned expiry, at the time it was due to expire.",
          `Everything is erased when it expires (${v.h} h at most on the free plan), or sooner when destroyed. After the last open, the encrypted content stays until it expires, so the recipient can come back to it, unless they destroy it.`,
        ],
      },
      {
        id: "salons",
        h: "What we keep of a room",
        list: [
          "A room's messages, photos, files and voice notes are end-to-end encrypted on its members' devices: we cannot read them.",
          "So that a room survives a restart or a failure of our server, we keep on its disk, for as long as the room lives: these encrypted messages, files and voice notes, its members' seats and their number, and for each message, the time it arrived and the seat that sent it. This copy is encrypted a second time, with a room key that is itself protected by a key kept on our server: this second layer does not let anyone read the messages, which stay end-to-end encrypted.",
          "Everything is erased when the room ends (expiry or destruction); a renewal erases the conversation. A room lasts 24 hours at most (3 days with Plus, 7 days with Pro), but we never keep a message, photo, file or voice message more than 24 hours after it arrives, even if it has not been read. Only the profiles (pseudonym, photo) and the group's encryption data stay until the room ends, encrypted, with no message. Rooms are never backed up.",
        ],
      },
      {
        h: "What we don't keep",
        list: [
          "Your IP address is not recorded. The server sees it while handling each request, like any website, but never writes it down. For the anti-abuse limits (including the free daily volume), it keeps only a fingerprint of it, in memory only, under a random key erased every day: after that, nothing links this fingerprint to your address.",
          "No cookies of ours, and no analytics. What the site keeps on your device (in the browser's storage, IndexedDB, and in the tab's storage; see “On your device”) only serves the service you ask for: that is why it does not ask for your consent and shows no banner (French Data Protection Act, article 82).",
          "No log of shares. The server only keeps, in memory, global counters for its own operation (for example the number of shares created since it last started): nothing per person, per address or per share, nothing on disk.",
        ],
      },
      {
        h: "On your device",
        list: [
          "Decrypted content stays in memory and is never written to browser storage.",
          "The link and an open code stay in the tab's storage while the share is open, so a reload doesn't cost an open.",
          "The language of the information pages is set by their address (“/en” for English); the other screens follow your browser's language. Nothing is stored for it.",
          "The light or dark theme follows your device's setting. Without an account, the sun and moon button only applies to the open tab: nothing is stored. With an account, your choice is kept encrypted in your profile, which we cannot read.",
          "Room: to get your seat back after a reload, your member code, the name you use there and the room key are kept encrypted on this device, readable only with the room password; they are erased when the room ends.",
          "Room, conversation: so you find the conversation again when you come back on this same device, the log of the messages still alive (a message removed by its author leaves it at once, only “message removed” stays) and the state of your seat are kept in this browser, encrypted with a key it lets no script read, but which is on the same device. They are erased when the room ends if its page is open, otherwise on your next visit to the site; a device that never comes back to the site keeps them, still encrypted, beyond that. “Clear history”, in “Rooms”, erases the messages and attachments of all your rooms from this browser; the state of your seat stays, so you stay in active rooms.",
          "Paid plans: the pass, its status read that same day, the anonymous proofs it gives (with the time each one was obtained) and the signing keys already seen are kept encrypted on this device.",
          "Shares: every share you send is kept encrypted in this browser, so you can track and delete it: the management link, the share's link (to check its content without using an open, with its password if it has one), the share's name, size, number of items, deadline and opens. Never a password or a file name. The link of a share without a password is enough to open it: we cannot read it, but anyone using your browser can. Without an account, this list only lives in this tab: it is erased when you close it, and another tab does not see it; with it goes the management of these shares, unless you kept their management link. An entry is also erased 7 days after the share ends, and you can remove it at any time. Without an account, no room is kept in a list, nor any list of the shares you receive.",
          "No history of the files you receive is kept. The old downloads history, if it had been turned on on this device, is erased on your next visit.",
        ],
      },
      {
        id: "paiement",
        h: "Paid plans: payment",
        list: [
          "Payment, when it is offered, is a one-time payment in cryptocurrency. It takes place on the page of the provider OxaPay, to which we send you. None of its scripts is loaded on our pages.",
          "We send OxaPay only a randomly drawn order number, the price in euros and the plan's name (with the time you asked for the plan to start right away): never your name or your email address. On its page, OxaPay sees your IP address and what your browser sends to any site, what you give it (for example an email address, if it asks for one), the cryptocurrency chosen, the transaction and the wallet addresses; it keeps them under its own rules. A cryptocurrency transaction is written to a public ledger (the blockchain): it can be linked there to your wallet. We do not ask for your country.",
          "Your device draws a random pass, which says nothing about you. We keep a one-way code derived from the pass, the plan, the payment method (cryptocurrency), the dates to the day, the number of GB left for the month (one proof per 10\u00a0MB), the order number and a one-way code of OxaPay's payment reference (for a refund). Never your name, your email address, your country, the amount or your IP address (the plan and its length are enough, though, to work out the price).",
          "Someone who combined OxaPay's data with our database could link your identity to your pass and its plan, never to your shares.",
          "Exception: for someone they know, the operator can give an access without payment and attach a name or a note to it; that name is kept on our server with the pass's code, and erased with it.",
          "Each paid share uses anonymous proofs, signed “blind” (Privacy Pass): when your device asks for proofs, our server sees the pass and how many it takes; when a share uses some, it sees proofs valid for Plus or Pro, without being able to tell which pass they came from. The proofs do not link two shares together either. A proof is worth 10 MB: a share uses one per 10 MB sent. Our server therefore sees that these proofs go together, and the share's size to within 10 MB, which it already knows from the upload; nothing more.",
          "Audio and video calls in rooms are open to everyone: for free, 2 minutes of calls per room, shared by the participants without a plan and counted from the first answer, then a 30-minute wait after those 2 minutes end, counted by our server. With Plus or Pro, your device uses an anonymous call proof at the first call in a room: you then call with no time limit in that room until it ends; participants without a plan still follow the free rule. These call proofs count nothing from your included data; a pass can get 5 a day (Plus) or 20 (Pro), until midnight (Paris time), and a proof only works on the day it was obtained. To count this cap, our server keeps, next to the code derived from the pass, the day and the number of call proofs obtained that day (erased with the pass); it does not know in which rooms they are used. Our server sees that a participant in that room used a call proof, without knowing which pass it came from or whether it is Plus or Pro; but if it is the room's creator, whom our server knows by their account, it thereby learns that this account has a paid plan, still without knowing which pass.",
          "Limit: each proof carries the day of its key. A paid share therefore only hides among the passes of the same plan that took proofs that day or the day before.",
          "Limit: timing. After each paid share, while the site stays open, your device refills its small reserve of proofs at a randomly drawn time. But with no proof in reserve (first paid share, or after one or two days without one), proofs are requested at the very moment of the share; likewise, the device asks for the pass's status at most once a day (and after a payment or a refusal), when the home page or the send page opens. With few buyers, our server could then link a paid share made right after to your pass by its timing; the same goes for a call started right after (and so for the room where it takes place).",
          "Limit: the same key for everyone. A malicious server could give one key per person and so recognise their proofs. To hinder this, our server announces its keys seven days ahead; your device keeps the ones it has seen and refuses, with a warning, a different key for a day already announced. But a server that gave your device its own keys from the very first contact would not be detected by that device alone: that would take a comparison with another source, for example between the site and the future apps.",
          "Retention: an unpaid order is erased after 7 days; a paid order is kept until 180 days after the plan ends (the time limit for payment disputes), then erased; the pass code, 31 days after the plan ends. A used proof is kept for only two days, as a one-way code, so that it can be used only once. This database is backed up every day, encrypted, with another host; each copy is erased after 7 days.",
          "OxaPay is responsible for its own processing (payment, fraud prevention, legal obligations), under its terms and privacy policy; it may process data outside the European Union. Invoices and accounts are kept from its statements, outside our server, for 10 years as the law requires.",
        ],
      },
      {
        id: "appels",
        h: "Audio and video calls",
        list: [
          "Sound and picture are end-to-end encrypted between participants (DTLS-SRTP): our relay passes them on without being able to read them.",
          "They always go through our relay, for everyone: the other participants do not see your IP address. The relay itself sees it during the call, with the volume and timing, in memory only; nothing is written to disk.",
          "To reach the relay, your device gets a temporary identifier (2 minutes for a free call, 4 hours at most otherwise) that names neither the room nor the person; when it expires, the relay ends the call. It carries a tag derived from your place in the room, unreadable by the relay: it only lets the relay limit how many connections one place opens. To count the 2 minutes and the 30-minute wait, our server keeps in memory only the time of each room's last free call, erased with the room.",
          "Our server does not know what is said, nor who calls whom. But it sees which places in a room ask for a relay identifier and send encrypted messages during the call: it can therefore tell which places are in a call, and for how long.",
        ],
      },
      {
        id: "contact",
        h: "If you write to us",
        p: [
          "Your message and your email address arrive in our mailbox, hosted by OVH. We keep them while we handle your request, then erase them, unless the law requires otherwise (for example a request from an authority). The technical alerts our server sends us contain no user data.",
        ],
      },
      {
        id: "hebergement",
        h: "Hosting",
        p: [
          "The site and its data are hosted in France, on a dedicated server rented from OVH. Only the accounts and payments databases are backed up, encrypted, with another host; never shares or rooms.",
        ],
      },
      {
        id: "verification",
        h: "Bot check",
        p: [
          "Your browser solves a small proof of work, with no outside service.",
        ],
      },
      {
        id: "responsable",
        h: "Controller",
        p: [
          "The controller of this processing is Shhgone's publisher, a sole trader (see the legal notice). We have not appointed a data protection officer, which is not required for this service: for any question, write to us (Contact page).",
        ],
        link: { label: "Legal notice", path: "/legal" },
      },
      {
        id: "bases",
        h: "Legal bases and retention",
        p: ["For each processing, what allows it (GDPR, article 6) and how long the data is kept:"],
        list: [
          "Shares, rooms and calls: performance of the service you ask for (article 6.1.b). A share is kept until it expires or is destroyed; a room, until it ends; a call's data, in memory, for the length of the call.",
          "Anti-abuse limits: our legitimate interest in protecting the service (article 6.1.f). One-way codes in memory only, erased at the latest at midnight, Paris time; for wrong passwords when entering a room, 24 hours at most; when opening a share, 48 hours at most.",
          "Reports: our legal obligation to handle them (EU Digital Services Act, article 16; GDPR, article 6.1.c). A report made from a share or a room is only a category counted in memory; a written report is kept while it is handled.",
          "Paid plans: performance of the sale (article 6.1.b) and our accounting obligations (article 6.1.c). Retention given above (“Paid plans: payment”); accounting records are kept for 10 years.",
          "Backups of the accounts and payments databases: our legitimate interest in restoring the service after an incident (article 6.1.f); each copy is erased after 30 days.",
          "Messages you write to us: our legitimate interest in answering you (article 6.1.f), or our legal obligation for requests from authorities (article 6.1.c). Kept while the request is handled.",
        ],
      },
      {
        id: "destinataires",
        h: "Who receives your data",
        p: ["Nobody but us, except:"],
        list: [
          "OVH SAS, our host, in France (server, domain name, mailbox), acting on our behalf (processor);",
          "the provider storing our encrypted backups, a host established in the European Union, which cannot read them;",
          "OxaPay, for the payment of paid plans, responsible for its own processing (see “Paid plans: payment”);",
          "authorities, only on a lawful request (see “Requests from authorities”).",
        ],
      },
      {
        id: "transferts",
        h: "Transfers outside the European Union",
        p: [
          "We transfer no data outside the European Union, except for payment: our server and our mailbox are in France, and our backups stay in the European Union; OxaPay, however, may be established or process data outside the European Union. Our server only sends it the order number, the price, the plan's name and the time you asked for immediate performance; what you enter on its page, you give to it directly.",
        ],
      },
      {
        id: "droits",
        h: "Your rights",
        p: [
          "Without an account, and apart from the messages you write to us, we keep nothing that could identify you or find your shares from your identity (for a purchase or a gifted access, see the limits given above). A share can be destroyed at any time by its sender (management link) or, at the last open, by its recipient.",
          "You can ask for access to your data, its rectification, its erasure or the restriction of its processing, object to processing based on our legitimate interest, receive the data you gave us in a common format (portability), and give instructions on what happens to it after your death. Write to us (Contact page): we answer within one month. Since we keep almost nothing that designates you, we may ask you for something to find this data (for example an order number).",
          "You can also complain to the CNIL: 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07, France (cnil.fr).",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
      {
        h: "Requests from authorities",
        p: [
          "We answer lawful requests from authorities, sent to the address on the Contact page. Here is what we can give them, and what we cannot give, because we do not have it.",
        ],
        list: [
          "The content of a share or a room: never, it is encrypted on your device and we do not have the key.",
          "Who sent or opened a share: nothing lets us know, no IP address is kept.",
          "For a link sent to us: we can destroy the share or the room at once.",
          "With an account: only what the account keeps, never the content or an IP address.",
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
          "Shhgone lets you send files, photos, videos, voice messages and notes, encrypted on your device, with a link (and a password if you wish), without an account, and talk in temporary rooms (text, voice, video), end-to-end encrypted. These terms apply to any use of the site. By using Shhgone, you accept them.",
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
        p: ["When they are offered, the Plus and Pro plans are bought on the Plans page. They add space and duration, and let you call without a time limit in a room and give a room a new lifetime; neither adds security."],
        list: [
          "Seller: Shhgone's publisher, a sole trader (see the legal notice). To write to us: Contact page.",
          "To use a plan: a recent browser, with nothing to install; for calls, a microphone, and a camera for video, with your consent in the browser.",
          `Prices: Plus €${PAID.plus.month} for one month or €${PAID.plus.year} for one year; Pro €${PAID.pro.month} for one month or €${PAID.pro.year} for one year. The same price for everyone: your country is neither asked for nor kept.`,
          `What you get: Plus, up to ${formatBytes(PAID.plus.bytes, "en")} per share and ${jours(PAID.plus.ttlDays, "or")} days; Pro, up to ${formatBytes(PAID.pro.bytes, "en")} and ${jours(PAID.pro.ttlDays, "or")} days; ${MAX_OPENS} opens at most, as on the free plan. Data included: ${PLUS_JETONS}\u00a0GB (Plus) or ${PRO_JETONS}\u00a0GB (Pro) per month (from date to date), not carried over; a share counts the size actually sent, to the nearest 10\u00a0MB. Calls with no time limit in ${APPELS_PAR_JOUR.plus}\u00a0rooms a day (Plus) or ${APPELS_PAR_JOUR.pro} (Pro), again from midnight (Paris time), counting nothing from the included data. Rooms: no limit on their number (on the free plan, 1\u00a0room created a day; joining a room is always unlimited), ${SALONS.plus.places} seats per room, as on the free plan; a room lasts up to ${SALONS.plus.heures / 24} days (Plus) or ${SALONS.pro.heures / 24} days (Pro) instead of ${SALONS.free.heures} hours, each message still being erased at most 24 hours after it arrives; giving a room a new lifetime (“Renew the room”) counts nothing.`,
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
          "We do not read shares or rooms (they are encrypted on your device) and use no automated moderation tool. The only possible measures are deleting a share or a room: through reports from the people who opened it (rule above), or by the publisher, in person, after a written report that includes the link, or at the request of an authority.",
          "When the publisher deletes in this way a reported content found not to comply with these terms, whoever opens its link afterwards is told: “This link was removed by Shhgone for use that does not comply with the terms of use.” Members connected to a room at that moment read the same message. To do so, the server keeps for 30 days a code derived from the link, which can neither open it nor recover the content, and the date; nothing else.",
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
        h: "From a room",
        list: [
          "In the room's settings, choose “Report this room”, say what is happening, then “Leave and report”: you leave the room, and we count this report for that room, with nothing that identifies you. We cannot read the messages. The room's creator does not have this button: they can destroy it.",
          "We are notified as soon as a room is reported. For illegal content, also write to us (Contact page) with the room's invitation link: we can close the room right away.",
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
    lede: "Sans compte pour envoyer, recevoir ou rejoindre un salon. Aucun traceur, aucune mesure d'audience, aucune publicité.",
    blocks: avecCompte(
      inserer(p.blocks, "Ce que nous ne gardons pas", {
        id: "compte",
        h: "Si vous créez un compte (pour créer des salons ou acheter une offre)",
        list: [
          "Pour créer un salon ou acheter une offre, un compte sans e-mail ni mot de passe, par passkey : votre téléphone (ou son gestionnaire de mots de passe) vous reconnaît. Depuis un ordinateur, la passkey est créée sur votre téléphone, par un QR code. Nous ne demandons ni adresse, ni numéro de téléphone, ni nom.",
          "Pour chaque passkey, nous gardons sa clé publique, son identifiant, le mois de son ajout et si elle peut se synchroniser entre vos appareils ; jamais le modèle de votre gestionnaire. Avec l'identifiant tiré au hasard du compte, ce sont des données pseudonymes : elles ne disent pas qui vous êtes, mais restent des données personnelles.",
          "Votre clé de récupération ne quitte jamais votre appareil : le serveur garde seulement un code à sens unique tiré d'elle, qui retrouve le compte quand vous la tapez, et jamais de quoi ouvrir vos données.",
          "Votre pseudo, votre photo et votre offre sont chiffrés sur vos appareils : le service ne peut pas les lire. Pour vérifier qu'il est unique, une forme simplifiée de votre pseudo est aussi gardée, sous forme d'un code à sens unique ; et, pour qu'un compte banni ne puisse pas le reprendre, un code à sens unique du pseudo exact.",
          "Votre offre payée est dans un second coffre, chiffré de la même façon : nous ne pouvons pas la lire. Les deux coffres ne s'ouvrent qu'avec une de vos passkeys ou votre clé de récupération. Ce second coffre garde aussi « Partages » et « Salons » (liens de gestion de vos partages et de vos salons, liens d'invitation de vos salons, noms, tailles et échéances, et pour les salons créés ou rejoints, ce qu'il faut pour y revenir d'un clic sans mot de passe : votre code de membre, le nom que vous y portez et la clé du salon ; pour les partages que vous avez reçus et ouverts en étant connecté, leur lien, leur nom, leur taille, leur échéance et les ouvertures restantes à ce moment-là), pour les retrouver sur vos autres appareils ; pour les partages que vous avez envoyés, leur lien aussi (depuis le 5 décembre 2026) ; jamais un mot de passe : celui d'un partage vous est redemandé à chaque ouverture. Le lien d'un partage reçu sans mot de passe suffit à l'ouvrir : nous ne pouvons pas le lire, mais quiconque utilise votre appareil connecté le peut. Ouvrir un partage depuis la liste ne dit rien de plus au serveur : aucune requête ne relie votre compte à ce partage, et l'état affiché est celui de votre dernier passage. Sur un appareil, ces listes ne restent, chiffrées, que tant que vous y êtes connecté : « Se déconnecter » les efface de l'appareil, et elles reviennent à la connexion. Les partages envoyés sans être connecté y entrent quand vous vous connectez dans le même onglet. Son écriture est retardée de 2 à 12 minutes, pour que son heure ne date pas vos partages.",
          "Sur cet appareil, le compte garde, chiffrés : votre session (vous restez connecté jusqu'à « Se déconnecter »), et le numéro de version de vos deux coffres, pour refuser qu'une version plus ancienne vous soit présentée plus tard. « Se déconnecter » efface tout cela.",
          // Conception du paiement §6.4 (28 novembre) : pass et compte séparés au serveur, liés sur l'appareil.
          // compte/pass.go (D42-61, décision du propriétaire) : lien empreinte du pass → compte ;
          // D42-65 : posé dès la commande (handlers_paiement.go, commande exige une session).
          "Une offre payante s'achète avec un compte : dès la commande, notre serveur relie au compte un code à sens unique tiré du pass. Ce lien ne porte ni montant ni date, mais la commande gardée pour le paiement porte l'offre et sa date : notre serveur peut donc savoir quelle offre votre compte a achetée, et quand. Qui réunirait les données d'OxaPay et notre base pourrait ainsi relier votre identité à votre compte, et aux salons qu'il a créés ; jamais à vos partages. Ce lien sert à arrêter l'offre si le compte est supprimé ou banni : elle est alors perdue, sans remboursement, puis le lien est effacé avec le compte. Les partages payants restent anonymes : les preuves anonymes qui les paient sont signées « en aveugle », et rien ne relie un partage à un pass ni à un compte. Notre serveur sait seulement combien de preuves le pass a demandées, et quand (au jour). Sur vos appareils, l'offre rangée dans le compte le suit : elle part à la déconnexion et revient à la connexion.",
          "Apple, Google ou votre gestionnaire de mots de passe gardent la passkey : ils apprennent que vous avez un compte Shhgone et votre pseudo (c'est le nom de la passkey). C'est leur traitement, selon leurs propres règles.",
          "Nous savons quels salons votre compte a créés, le temps de leur vie, pour pouvoir bannir un compte qui nuit ; jamais quels partages.",
          "Date de création gardée au jour, dernière connexion au mois : aucune heure, aucune adresse IP, aucun nom d'appareil ni de passkey en clair.",
          // compte/bannir.go (D42-60, D42-61) : bannissement définitif, compte et salons effacés, entrée
          // minimale gardée (passkeys : empreinte de l'identifiant et clé publique ; plus de pseudo).
          "Signalements : seulement leur catégorie, comptée en mémoire. Un bannissement est définitif : le compte banni et ses salons sont effacés aussitôt ; nous ne gardons que sa date, sa catégorie et, pour chacune de ses passkeys, un code à sens unique de son identifiant et sa clé publique : elles ne peuvent plus servir à un compte, et qui se connecte avec l'une d'elles apprend que le compte a été banni. Un code à sens unique de son pseudo exact (majuscules comprises) est aussi gardé : ce pseudo exact ne peut plus être pris ; les pseudos qui lui ressemblent restent possibles.",
          "La base des comptes est sauvegardée chaque jour, chiffrée, chez un autre hébergeur ; chaque copie est effacée après 30 jours. Un compte supprimé peut donc rester jusqu'à 30 jours dans ces copies.",
          "Sans connexion pendant 13 mois, le compte est effacé, au plus tard au début du 14e mois. Nous ne pouvons pas vous prévenir : nous n'avons aucun moyen de vous joindre.",
        ],
      }),
      {
        droits: "Avec un compte : la page Compte montre ce que nous gardons (date de création, offre, appareils, passkeys) ; vous y corrigez votre pseudo et votre photo, et vous supprimez votre compte à tout moment.",
        bases: [
          "Compte : l'exécution du service (article 6.1.b). Gardé jusqu'à sa suppression, ou effacé au plus tard au début du 14e mois sans connexion.",
          // compte/bannir.go (D42-60, D42-61) : définitif, gardé après l'effacement du compte, levé seulement à la main (LeverBan).
          "Bannissements : notre intérêt légitime à protéger le service et ses utilisateurs, et à empêcher le retour d'un compte banni (article 6.1.f). Définitifs : la date, la catégorie, un code à sens unique du pseudo exact et, pour chaque passkey, un code à sens unique de son identifiant et sa clé publique sont gardés tant que le bannissement n'est pas levé, même après l'effacement du compte.",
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
        "Un compte gratuit sert à créer des salons et à acheter une offre payante (Plus ou Pro) ; partager, ouvrir un lien et rejoindre un salon restent sans compte. Il faut avoir au moins 15 ans.",
        "Le compte s'ouvre par une passkey ou par la clé de récupération montrée à sa création. Sans passkey ni clé de récupération, le compte ne peut pas être récupéré : nous n'avons aucun moyen de vous le rendre.",
        // compte/bannir.go, effacement.go, pass.go (D42-60, D42-61) : pass rattaché révoqué au bannissement et à la suppression.
        "Un compte qui crée des salons pour nuire, ou qui ne respecte pas ces conditions, peut être banni. Le bannissement est définitif : ses salons sont fermés et effacés, le compte est supprimé, et l'offre payante (Plus ou Pro) rattachée à ce compte est perdue, sans remboursement. Son pseudo exact et ses passkeys ne peuvent plus servir à un compte ; qui se connecte avec l'une d'elles apprend que le compte a été banni.",
        // compte/effacement.go (D42-61) : le pass rattaché est révoqué à la suppression aussi.
        "Supprimer votre compte arrête aussi l'offre payante (Plus ou Pro) rattachée au compte : elle est perdue, sans remboursement.",
        "Un compte sans connexion pendant 13 mois est effacé, au plus tard au début du 14e mois.",
      ],
    }),
    "Compte supprimé ou banni : l'offre est rattachée au compte avec lequel vous l'avez achetée (ou dans lequel vous l'avez rangée). Si vous supprimez le compte, ou s'il est banni (voir « Compte » ; le bannissement est définitif), le compte et ses salons sont supprimés et l'offre est perdue, sans remboursement.",
    ),
  }),
  securite: (p) => ({
    ...p,
    blocks: inserer(p.blocks, "Ce que Shhgone ne peut pas faire", {
      id: "compte",
      h: "Ce que le compte ne protège pas",
      list: [
        "Votre clé de récupération est la clé du compte : qui la lit peut prendre le compte et retirer vos passkeys. Rangez-la hors ligne ou dans votre gestionnaire de mots de passe ; si elle a pu être vue, créez-en une nouvelle dans les paramètres.",
        "Sur un appareil où votre passkey ne peut pas ouvrir vos données, la clé qui les ouvre est gardée sur l'appareil, protégée seulement par son verrouillage ; « Se déconnecter » l'efface.",
        "Qui peut utiliser une de vos passkeys (votre téléphone déverrouillé, votre gestionnaire de mots de passe) a aussi votre compte : pseudo, photo, offre payée, salons à créer.",
        "Sans passkey ni clé de récupération, le compte et ses données sont perdus.",
        "Notre serveur sait quels salons votre compte a créés, le temps de leur vie.",
        "Un pseudo ne prouve pas une identité : dans un salon, n'importe qui peut choisir le même.",
      ],
    }),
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
    blocks: salonBanni(p.blocks, "Pour un contenu illégal, écrivez-nous aussi (page Contact) en joignant le lien d'invitation du salon : nous pouvons fermer le salon et bannir le compte qui l'a créé."),
  }),
};

const COMPTE_EN: Partial<Record<InfoName, (p: InfoPage) => InfoPage>> = {
  confidentialite: (p) => ({
    ...p,
    lede: "No account to send, to receive or to join a room. No trackers, no audience measurement, no ads.",
    blocks: avecCompte(
      inserer(p.blocks, "What we don't keep", {
        id: "compte",
        h: "If you create an account (to create rooms or buy a plan)",
        list: [
          "To create a room or buy a plan, an account with neither email nor password, using a passkey: your phone (or its password manager) recognises you. From a computer, the passkey is created on your phone, through a QR code. We ask for no address, no phone number and no name.",
          "For each passkey, we keep its public key, its identifier, the month it was added and whether it can sync between your devices; never the model of your password manager. With the account's random identifier, this is pseudonymous data: it does not say who you are, but it is still personal data.",
          "Your recovery key never leaves your device: the server keeps only a one-way code derived from it, which finds the account when you type it, and never anything that opens your data.",
          "Your nickname, your photo and your plan are encrypted on your devices: the service cannot read them. To check that your nickname is unique, a simplified form of it is also kept, as a one-way code; and, so that a banned account cannot take it again, a one-way code of the exact nickname.",
          "Your paid plan is in a second vault, encrypted the same way: we cannot read it. Both vaults only open with one of your passkeys or your recovery key. This second vault also keeps “Shares” and “Rooms” (management links of your shares and rooms, invitation links of your rooms, names, sizes and deadlines, and for the rooms you created or joined, what it takes to go back in one click without the password: your member code, the name you use there and the room key; for the shares you received and opened while signed in, their link, name, size, deadline and the opens left at that time), so you find them on your other devices; for the shares you sent, their link too (since 5 December 2026); never a password: a share's password is asked again each time you open it. The link of a received share without a password is enough to open it: we cannot read it, but anyone using your signed-in device can. Opening a share from the list tells the server nothing more: no request links your account to that share, and the status shown is the one from your last visit. On a device, these lists only stay, encrypted, while you are signed in there: “Sign out” erases them from the device, and they come back when you sign in. Shares sent before signing in go into it when you sign in in the same tab. It is written 2 to 12 minutes later, so its time doesn't date your shares.",
          "On this device, the account keeps, encrypted: your session (you stay signed in until “Sign out”), and the version number of your two vaults, so an older version cannot be presented to you later. “Sign out” erases all of it.",
          "A paid plan is bought with an account: from the order, our server links to the account a one-way code derived from the pass. This link carries no amount and no date, but the order kept for the payment carries the plan and its date: our server can therefore know which plan your account bought, and when. Someone who combined OxaPay's data with our database could thus link your identity to your account, and to the rooms it created; never to your shares. This link is used to stop the plan if the account is deleted or banned: the plan is then lost, with no refund, and the link is erased with the account. Paid shares stay anonymous: the anonymous proofs that pay for them are signed “blind”, and nothing links a share to a pass or to an account. Our server only knows how many proofs the pass requested, and when (to the day). On your devices, a plan kept in the account follows it: it leaves when you sign out and comes back when you sign in.",
          "Apple, Google or your password manager keep the passkey: they learn that you have a Shhgone account and your nickname (it is the passkey's name). That is their processing, under their own rules.",
          "We know which rooms your account created, for as long as they live, so that an account that does harm can be banned; never which shares.",
          "Creation date kept to the day, last sign-in to the month: no time of day, no IP address, no readable device or passkey name.",
          "Reports: only their category, counted in memory. A ban is permanent: the banned account and its rooms are erased at once; we keep only its date, its category and, for each of its passkeys, a one-way code of its identifier and its public key: they can no longer be used for an account, and whoever signs in with one of them is told that the account has been banned. A one-way code of its exact nickname (capital letters included) is also kept: that exact nickname can no longer be taken; nicknames that look like it remain possible.",
          "The accounts database is backed up every day, encrypted, with another host; each copy is erased after 30 days. A deleted account can therefore remain in these copies for up to 30 days.",
          "With no sign-in for 13 months, the account is erased, at the latest at the start of the 14th month. We cannot warn you: we have no way to reach you.",
        ],
      }),
      {
        droits: "With an account: the Account page shows what we keep (creation date, plan, devices, passkeys); you correct your nickname and photo there, and delete your account at any time.",
        bases: [
          "Account: performance of the service (article 6.1.b). Kept until it is deleted, or erased at the latest at the start of the 14th month without sign-in.",
          "Bans: our legitimate interest in protecting the service and its users, and in preventing a banned account from coming back (article 6.1.f). Permanent: the date, the category, a one-way code of the exact nickname and, for each passkey, a one-way code of its identifier and its public key are kept as long as the ban is not lifted, even after the account is erased.",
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
        "A free account is used to create rooms and to buy a paid plan (Plus or Pro); sharing, opening a link and joining a room need no account. You must be at least 15.",
        "The account opens with a passkey or with the recovery key shown when it is created. Without a passkey or the recovery key, the account cannot be recovered: we have no way to give it back to you.",
        "An account that creates rooms to do harm, or that does not comply with these terms, can be banned. A ban is permanent: its rooms are closed and erased, the account is deleted, and the paid plan (Plus or Pro) tied to that account is lost, with no refund. Its exact nickname and its passkeys can no longer be used for an account; whoever signs in with one of them is told that the account has been banned.",
        "Deleting your account also stops the paid plan (Plus or Pro) tied to it: it is lost, with no refund.",
        "An account with no sign-in for 13 months is erased, at the latest at the start of the 14th month.",
      ],
    }),
    "Account deleted or banned: the plan is tied to the account you bought it with (or put it in). If you delete the account, or if it is banned (see “Account”; a ban is permanent), the account and its rooms are deleted and the plan is lost, with no refund.",
    ),
  }),
  securite: (p) => ({
    ...p,
    blocks: inserer(p.blocks, "What Shhgone cannot do", {
      id: "compte",
      h: "What the account does not protect",
      list: [
        "Your recovery key is the key to the account: whoever reads it can take over the account and remove your passkeys. Keep it offline or in your password manager; if it may have been seen, create a new one in the settings.",
        "On a device where your passkey cannot open your data, the key that opens it is kept on the device, protected only by its lock; “Sign out” erases it.",
        "Whoever can use one of your passkeys (your unlocked phone, your password manager) also has your account: nickname, photo, paid plan, rooms to create.",
        "Without a passkey or the recovery key, the account and its data are lost.",
        "Our server knows which rooms your account created, for as long as they live.",
        "A nickname does not prove an identity: in a room, anyone can pick the same one.",
      ],
    }),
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
    blocks: salonBanni(p.blocks, "For illegal content, also write to us (Contact page) with the room's invitation link: we can close the room and ban the account that created it."),
  }),
};
