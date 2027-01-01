// Pages d'information : Sécurité, Confidentialité, Conditions d'utilisation, Mentions légales,
// Signaler un abus, Contact. Elles décrivent le site et le compte, seuls. Règles : jamais « 100 % »,
// aucune allégation d'audit, aucune identité d'éditeur ni d'hébergeur inventée, aucun emplacement
// entre crochets à compléter (décision du propriétaire, 2 décembre 2026), aucune adresse e-mail
// hors des pages Contact et Mentions légales (CONTACT_EMAIL).
// Sécurité et Confidentialité au minimum légal (décision du propriétaire, 9 décembre 2026) :
// phrases courtes et générales. « tu » comme dans l'app, « vous » dans les textes juridiques
// (Confidentialité, Conditions, Mentions légales). Confidentialité : RGPD art. 13. Éditeur : LCEN art. 1-1, I ;
// C. com. R526-26 ; CGI art. 293 B. Tous ces textes sont à relire par le juriste.
import { BUILD_ID, VERSION } from "../../app/build";
import type { Lang } from "../../i18n/format";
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
export type InfoPage = { title: string; lede: string; blocks: Block[]; tech?: Tech };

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

export function infoPage(name: InfoName, lang: Lang): InfoPage {
  return (lang === "fr" ? FR : EN)[name];
}

/** Date des conditions : à changer à chaque changement de ces conditions. */
export const CONDITIONS_MAJ = { fr: "30 décembre 2026", en: "30 December 2026" } as const;

/**
 * « Vérifier cette version » (spec §28.4), section de la page Sécurité (ancienne page « /verify », qui y mène
 * encore) : comment n'importe qui vérifie que le site servi est le build public signé. Ses détails
 * techniques et ses liens s'ajoutent à ceux de la page.
 */
const VERIFIER_FR: { block: Block; tech: string[]; links: Tech["links"] } = {
  block: {
    id: "verifier",
    h: "Vérifier cette version",
    p: ["Tu n'as pas à nous croire sur parole : n'importe qui peut vérifier que les fichiers servis par ce site sont exactement ceux construits depuis notre code public."],
    sub: [
      {
        id: "pourquoi",
        h: "Pourquoi vérifier",
        p: [
          "Les données de ton compte sont chiffrées dans ton navigateur, par le code que ce site t'envoie. Si ce code était modifié, par exemple sur un serveur piraté, il pourrait voler les clés. Le chiffrement ne vaut donc que ce que vaut le code servi.",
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
                "Sur la page des versions publiées (lien dans les détails techniques, en bas de cette page), cherche la version « web-v… » dont le commit commence ainsi : son numéro (par exemple 1.0.0) est celui à vérifier.",
              ]),
        ],
      },
      {
        id: "commandes",
        h: "Vérifier toi-même",
        p: [
          VERSION
            ? `Sur un ordinateur, avec cosign (l'outil de Sigstore), Node.js et git. Le code du vérificateur se télécharge depuis GitHub, jamais depuis ce site. Les commandes vérifient la version ${VERSION} ; pour une autre, change le numéro de la première ligne :`
            : "Sur un ordinateur, avec cosign (l'outil de Sigstore), Node.js et git. Le code du vérificateur se télécharge depuis GitHub, jamais depuis ce site. Remplace 1.0.0 par le numéro de la version :",
        ],
        code: verifyCommands(VERSION ?? "1.0.0"),
        after: [
          "La commande cosign prouve que le manifeste vient de notre publication : elle doit répondre « Verified OK ». Le vérificateur télécharge ensuite chaque fichier du site et compare sa taille et son empreinte au manifeste : il doit répondre « conforme ». Toute autre réponse est un écart : écris-nous (page Contact).",
        ],
      },
      {
        id: "verif-limites",
        h: "Ce que la vérification ne prouve pas",
        list: [
          "Cette page ne peut pas prouver sa propre intégrité : un serveur piégé pourrait la modifier aussi. Vérifie avec un outil qui ne vient pas de ce site.",
          "Un serveur compromis pourrait servir un code piégé à une seule personne, choisie selon son adresse ou son navigateur, et le bon code à tous les autres, contrôle automatique compris. La vérification ne protège vraiment que la personne qui la fait elle-même, avant d'utiliser le site.",
          "La signature prouve d'où vient le code, pas qu'il est sans défaut : c'est la relecture du code public qui peut le dire.",
          "Les réglages de sécurité envoyés avec les pages (les en-têtes du serveur) ne sont pas vérifiés : seul le contenu des fichiers l'est.",
        ],
      },
    ],
  },
  tech: [
    "Manifeste : release.json (schéma 1) donne la version, le commit, et pour chaque fichier servi, variantes .br et .gz comprises, son chemin, sa taille et son SHA-256 ; écrit par web/scripts/release-manifest.mjs, publié avec SHA256SUMS et dist.tar.gz.",
    "Signature : cosign sign-blob, sans clé, par le workflow release.yml sur une étiquette web-v<x.y.z> (identité OIDC de GitHub Actions, certificat Fulcio, journal Rekor). Vérifie toujours avec l'identité exacte, jamais avec une expression ouverte, et jamais sans le journal de transparence.",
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
          "Your account's data is encrypted in your browser, by the code this site sends you. If that code were modified, for example on a hacked server, it could steal the keys. Encryption is only as good as the code that is served.",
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

const FR: Record<InfoName, InfoPage> = {
  securite: {
    title: "Sécurité",
    lede: "Ce que Shhgone protège, et ce qu'il ne peut pas faire.",
    blocks: [
      {
        id: "chiffrement",
        h: "Chiffré sur ton appareil",
        p: [
          "Ta photo et les données gardées dans ton compte sont chiffrées sur tes appareils, avant de partir. Nous ne pouvons pas les lire. Ton nom de compte nous est lisible si on peut te trouver par lui ; sinon, nous n'en gardons qu'un code.",
          "Ta clé de récupération et la partie secrète de tes passkeys ne nous sont jamais envoyées.",
        ],
      },
      {
        id: "serveur",
        h: "Ce que voit notre serveur",
        list: [
          "Des données chiffrées et leur taille. Jamais leur clé.",
          "Ton adresse IP pendant la connexion, comme tout site web.",
          "L'heure des demandes.",
        ],
      },
      {
        id: "messagerie",
        h: "Et dans l'app",
        p: [
          "L'app arrive sur iPhone et Android. Tes messages et tes appels y seront chiffrés de bout en bout : seuls ton téléphone et celui de l'autre pourront les ouvrir.",
          "Notre serveur gardera chaque message, chiffré, le temps de le livrer : 7 jours au plus.",
        ],
      },
      {
        id: "limites",
        h: "Ce que Shhgone ne peut pas faire",
        list: [
          "Protéger ton compte si quelqu'un utilise ton appareil déverrouillé : verrouille-le.",
          "Te protéger si notre site était piégé : c'est pour cela que le code est public et vérifiable.",
          "Cacher ton adresse IP au serveur et à l'hébergeur pendant la connexion.",
        ],
        link: { label: "Vérifier que ce site sert bien le code public", path: "/verify", section: "verifier" },
      },
      {
        id: "compte",
        h: "Ce que le compte ne protège pas",
        list: [
          "Ta clé de récupération est la clé du compte : qui la lit peut prendre le compte. Range-la hors ligne ; si elle a pu être vue, crée-en une nouvelle.",
          "Qui peut utiliser une de tes passkeys (téléphone déverrouillé, gestionnaire de mots de passe) a aussi ton compte.",
          "Sans passkey ni clé de récupération, le compte et ses données sont perdus.",
          "Un nom de compte ne prouve pas une identité.",
        ],
      },
      VERIFIER_FR.block,
    ],
    tech: {
      h: "Détails techniques (pour les experts)",
      list: VERIFIER_FR.tech,
      links: [
        { label: "Code source public (GitHub)", url: SOURCE_URL },
        { label: "Spécification publique", url: SPEC_URL },
        ...VERIFIER_FR.links,
      ],
    },
  },
  confidentialite: {
    title: "Confidentialité",
    lede: "Le site se visite sans compte. Aucun traceur, aucune mesure d'audience, aucune publicité.",
    blocks: [
      {
        id: "donnees",
        h: "Ce que nous gardons",
        p: ["Cette page décrit le site et le compte. Elle sera complétée avant la sortie de l'app."],
        list: ["Si vous avez un compte : ce qui est décrit plus bas.", "Messages que vous nous écrivez : votre message et votre adresse e-mail."],
      },
      {
        id: "pas",
        h: "Ce que nous ne gardons pas",
        list: [
          "Votre adresse IP n'est pas enregistrée : le serveur la voit le temps de chaque demande, comme tout site web. Seule exception : si nous pensons que nos serveurs ont été piratés, les traces de l'incident sont gardées pour l'enquête (voir plus bas).",
          "Aucun cookie de notre part, aucune mesure d'audience, aucune publicité. Ce que le site garde sur votre appareil (stockage du navigateur) sert seulement au service : il ne demande donc pas de consentement (loi Informatique et Libertés, article 82).",
          "La vérification anti-robot se fait dans votre navigateur, sans service extérieur.",
        ],
      },
      {
        id: "compte",
        h: "Si vous avez un compte",
        list: [
          "Le compte s'ouvre par passkey, sans e-mail ni mot de passe. Nous ne demandons ni adresse, ni numéro de téléphone, ni nom.",
          "Nous gardons la clé publique de chaque passkey et le mois de son ajout, un code à sens unique tiré de votre clé de récupération et de votre nom de compte, la date de création (au jour) et de dernière connexion (au mois), votre session en cours. Ce sont des données pseudonymes, mais personnelles.",
          "Pour reconnaître votre téléphone : une clé publique, le mois de son ajout, et, le temps d'y répondre, la demande faite depuis le site. Pour un téléphone déconnecté depuis le site : un code à sens unique, sans lien avec le compte, jusqu'à ce qu'il se soit effacé.",
          "Nom de compte changé ou compte supprimé : un code à sens unique de l'ancien nom de compte reste 30 jours, pour que personne ne le reprenne aussitôt.",
          "Votre photo, le modèle de votre téléphone et les données gardées dans votre compte sont chiffrés sur vos appareils : le service ne peut pas les lire. Il peut lire votre nom de compte si on peut vous trouver par lui ; sinon, il n'en garde qu'un code.",
          "Apple, Google ou votre gestionnaire de mots de passe gardent la passkey : ils apprennent que vous avez un compte Shhgone et votre nom de compte.",
          "Bannissement : le compte est bloqué 7 jours, puis effacé. Le bannissement reste, sans durée, sauf si nous le levons ; nous gardons sa date, sa catégorie, un code à sens unique du nom de compte exact et la clé publique des passkeys, pour empêcher leur retour.",
          "Copies de sécurité : un compte supprimé peut y rester, chiffré, 30 jours au plus ; il n'en revient jamais.",
        ],
      },
      {
        id: "appareil",
        h: "Sur votre appareil",
        list: [
          "Votre choix de thème clair ou sombre est gardé sur l'appareil.",
          "Avec un compte, vous restez connecté jusqu'à « Se déconnecter », qui efface ce que le compte garde sur l'appareil.",
        ],
      },
      {
        id: "bases",
        h: "Pourquoi, et combien de temps",
        p: ["Pour chaque traitement, ce qui le permet (RGPD, article 6) et sa durée :"],
        list: [
          "Compte : l'exécution du service (article 6.1.b). Jusqu'à sa suppression, ou effacé entre 13 et 14 mois après la dernière connexion.",
          "Bannissements : notre intérêt légitime à protéger le service et ses utilisateurs (article 6.1.f). Gardés tant que le bannissement n'est pas levé.",
          "Protection contre les abus : notre intérêt légitime (article 6.1.f) ; en mémoire seulement, 48 heures au plus.",
          "Signalements : notre obligation légale (règlement européen sur les services numériques, article 16 ; RGPD, article 6.1.c) ; le temps de leur traitement.",
          "Copies de sécurité des comptes : notre intérêt légitime à rétablir le service (article 6.1.f) ; 30 jours au plus.",
          "Traces d'un piratage présumé, adresses IP comprises : notre intérêt légitime à enquêter et à porter plainte (article 6.1.f) ; 6 mois au plus ou, si une plainte est déposée, jusqu'à la fin de la procédure.",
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
          "les autorités, seulement sur demande légale ;",
          "après un piratage présumé, la police ou la gendarmerie, notre avocat et la CNIL, pour les traces de l'incident.",
        ],
      },
      { id: "transferts", h: "Transferts hors de l'Union européenne", p: ["Aucun."] },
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
          "Sans compte, et hors d'un message que vous nous écrivez, nous ne gardons rien qui permette de vous identifier.",
          "Avec un compte : la page Compte montre ce que nous gardons ; vous y supprimez votre compte à tout moment.",
          "Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, la limitation de leur traitement ou leur portabilité, vous opposer à un traitement fondé sur notre intérêt légitime, et donner des directives pour après votre décès. Écrivez-nous (page Contact) : nous répondons sous un mois.",
          "Vous pouvez aussi adresser une réclamation à la CNIL : 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07 (cnil.fr).",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
    ],
  },
  conditions: {
    title: "Conditions d'utilisation",
    lede: `Les règles d'usage du site et du compte Shhgone. Mise à jour le ${CONDITIONS_MAJ.fr}.`,
    blocks: [
      { h: "Objet", p: ["Ces conditions s'appliquent à toute utilisation du site et du compte Shhgone. En les utilisant, vous les acceptez. Elles seront complétées avant la sortie de l'app."] },
      {
        id: "compte",
        h: "Compte",
        p: [
          "Le compte est gratuit. Il faut avoir au moins 15 ans.",
          "Le compte s'ouvre par une passkey ou par la clé de récupération montrée à sa création. Sans passkey ni clé de récupération, le compte ne peut pas être récupéré : nous n'avons aucun moyen de vous le rendre.",
          "Un compte qui sert à nuire, ou qui ne respecte pas ces conditions, peut être banni ; c'est toujours une personne qui le décide. Le compte est bloqué tout de suite, puis effacé après 7 jours. Son nom de compte exact et ses passkeys ne peuvent plus servir à un compte.",
          "En se connectant, le titulaire d'un compte banni lit le motif, le numéro du bannissement et la date d'effacement. Pour contester un bannissement, écrivez-nous (page Contact) avec son numéro : une personne réexamine la décision et vous répond. Levé dans les 7 jours, le compte est rendu ; après, le bannissement peut encore être levé, mais le compte ne revient pas.",
          "Vous pouvez supprimer votre compte à tout moment. Un compte resté sans connexion est effacé entre 13 et 14 mois après la dernière.",
        ],
      },
      {
        h: "Usage autorisé",
        p: ["Il est interdit d'utiliser Shhgone pour :"],
        list: [
          "diffuser un contenu illégal : abus sexuels sur mineurs, apologie ou provocation au terrorisme, incitation à la haine ou à la violence, contenu intime diffusé sans accord ;",
          "harceler, menacer, escroquer ou usurper l'identité de quelqu'un ;",
          "diffuser un logiciel malveillant ou une page d'hameçonnage ;",
          "partager un contenu sans en avoir le droit (droits d'auteur, vie privée, données personnelles d'autrui) ;",
          "gêner le fonctionnement du service (demandes automatisées en masse, contournement des limites ou de la vérification anti-robot).",
        ],
      },
      {
        h: "Signalement et modération",
        p: [
          "Un abus se signale par écrit (voir « Signaler un abus »). Nous n'utilisons aucun outil automatique de modération.",
          "Toute décision peut être contestée en écrivant à l'adresse de la page Contact : elle est réexaminée par une personne.",
        ],
      },
      { h: "Disponibilité", p: ["Le service est fourni tel quel, sans garantie de disponibilité. Il peut être interrompu pour maintenance ou après un incident."] },
      {
        h: "Responsabilité",
        p: ["Dans les limites permises par la loi, nous ne sommes pas responsables de l'usage que vous faites du service ni de la perte d'un compte dont vous n'avez plus ni passkey ni clé de récupération. Rien dans ces conditions ne limite les droits que la loi vous garantit, notamment comme consommateur."],
      },
      { h: "Données personnelles", p: ["Ce que nous gardons, et surtout ce que nous ne gardons pas, est décrit dans la page Confidentialité."] },
      { h: "Propriété intellectuelle", p: ["Vos contenus restent les vôtres : nous n'acquérons aucun droit sur eux. Le code de Shhgone est public, sous licence AGPL-3.0."] },
      {
        h: "Modifications",
        p: ["Nous pouvons modifier ces conditions. La date de mise à jour est indiquée en haut de cette page ; la version en vigueur est celle affichée au moment de votre utilisation."],
      },
      {
        h: "Droit applicable",
        p: ["Ces conditions sont soumises au droit français. En cas de litige, une solution amiable est d'abord recherchée en nous écrivant (page Contact) ; à défaut, les tribunaux français sont compétents, sous réserve des règles qui protègent le consommateur."],
      },
    ],
  },
  mentions: {
    title: "Mentions légales",
    lede: "Qui édite Shhgone, qui l'héberge, et comment nous joindre.",
    blocks: [
      {
        id: "editeur",
        h: "Éditeur",
        list: ["Shhgone est édité par un entrepreneur individuel (EI).", "Contact : contact@shhgone.com (en français ou en anglais).", "Directeur de la publication : l'éditeur."],
      },
      {
        h: "Hébergeur",
        list: ["OVH SAS", "2 rue Kellermann, 59100 Roubaix, France", "Téléphone : +33 9 72 10 10 07", "Serveur dédié en France. Le nom de domaine, ses DNS et la messagerie sont aussi chez OVH SAS."],
      },
      {
        h: "Contact et contenus illicites",
        p: [
          "Point de contact unique pour les autorités et pour les utilisateurs (règlement européen sur les services numériques, articles 11 et 12), y compris pour les demandes de retrait des autorités : contact@shhgone.com, en français ou en anglais. Chaque message est lu par une personne, jamais par un robot seul.",
          "Pour signaler un contenu illicite : par écrit à contact@shhgone.com (voir « Signaler un abus » pour ce qu'il faut joindre) ; vous pouvez aussi le signaler aux autorités (en France : PHAROS, internet-signalement.gouv.fr).",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
      { h: "Données personnelles", p: ["Voir la page Confidentialité. Pour exercer vos droits, écrivez à contact@shhgone.com ; vous pouvez aussi saisir la CNIL (cnil.fr)."] },
      { h: "Propriété intellectuelle et code source", p: ["Le nom et le logo Shhgone appartiennent à l'éditeur. Le code de Shhgone est public, sous licence AGPL-3.0."] },
    ],
  },
  signaler: {
    title: "Signaler un abus",
    lede: "Un contenu illégal, un harcèlement, une arnaque\u202f: écris-nous.",
    blocks: [
      {
        id: "ecrit",
        h: "Ce qu'il faut joindre",
        list: [
          "Ce qui te paraît illégal, où, quand et pourquoi.",
          "Ton nom et ton adresse e-mail (facultatifs pour un contenu d'abus sexuel sur mineur).",
          "Une phrase qui confirme que tu signales de bonne foi et que ces informations sont exactes.",
          "Si tu le peux, une capture d'écran. Jamais de capture d'un contenu d'abus sexuel sur mineur : décris-le seulement.",
        ],
        link: { label: "Page Contact", path: "/contact" },
      },
      {
        id: "suite",
        h: "Ce que nous en faisons",
        p: [
          "Nous accusons réception, une personne examine ton signalement (jamais un robot seul), puis nous te répondons avec notre décision et les recours possibles.",
          "Si la vie ou la sécurité de quelqu'un est menacée, nous prévenons les autorités.",
        ],
      },
      {
        id: "autorites",
        h: "Prévenir les autorités",
        p: ["En France, tu peux aussi signaler un contenu illégal à PHAROS (internet-signalement.gouv.fr). En cas de danger immédiat, appelle le 17 ou le 112."],
      },
    ],
  },
  contact: {
    title: "Contact",
    lede: "Une question, un contenu à signaler, une demande légale ou une faille de sécurité\u202f: écris-nous.",
    blocks: [
      { id: "adresse", h: "Notre adresse", mail: true, p: ["En français ou en anglais. Chaque message est lu par une personne, jamais par un robot seul."] },
      {
        id: "pourquoi",
        h: "Pour quoi nous écrire",
        list: [
          "Une question ou de l'aide pour ton compte.",
          "Un contenu illégal\u202f: la page «\u00a0Signaler un abus\u00a0» dit ce qu'il faut joindre.",
          "Les autorités et les demandes légales, y compris les demandes de retrait\u202f: cette adresse est notre point de contact unique (règlement européen sur les services numériques, articles 11 et 12).",
          "L'exercice de tes droits sur tes données personnelles (RGPD)\u202f: accès, rectification, effacement, limitation, opposition, portabilité, directives pour après ton décès. Tu peux aussi saisir la CNIL (cnil.fr).",
        ],
        link: { label: "Signaler un abus", path: "/report" },
      },
      {
        id: "faille",
        h: "Signaler une faille",
        list: [
          "Écris-nous en privé, avec «\u00a0sécurité\u00a0» dans l'objet\u202f: ce que tu as vu, ce qu'un attaquant peut en faire, comment le reproduire. Tu n'as pas à dire qui tu es.",
          "Essaie seulement sur tes propres comptes, sans saturer le site ni envoyer en masse.",
          "Si tu tombes sur les données de quelqu'un d'autre, arrête-toi, ne garde rien et dis-le-nous.",
          "Laisse-nous corriger avant de publier\u202f: nous convenons de la date avec toi. Il n'y a pas de prime.",
        ],
      },
      { id: "jamais", h: "Ce qu'il ne faut jamais nous envoyer", p: ["Un mot de passe ou ta clé de récupération de compte\u202f: nous ne te les demanderons jamais."] },
      {
        id: "message",
        h: "Ce que devient ton message",
        p: ["Ton message et ton adresse e-mail arrivent dans notre messagerie, hébergée par OVH. Nous les gardons le temps de traiter ta demande, puis nous les effaçons, sauf obligation légale."],
        link: { label: "Confidentialité", path: "/privacy" },
      },
    ],
  },
};

const EN: Record<InfoName, InfoPage> = {
  securite: {
    title: "Security",
    lede: "What Shhgone protects, and what it cannot do.",
    blocks: [
      {
        id: "chiffrement",
        h: "Encrypted on your device",
        p: [
          "Your photo and the data kept in your account are encrypted on your devices, before they leave. We cannot read them. We can read your username if people can find you by it; otherwise we keep only a code of it.",
          "Your recovery key and the secret part of your passkeys are never sent to us.",
        ],
      },
      {
        id: "serveur",
        h: "What our server sees",
        list: ["Encrypted data and its size. Never its key.", "Your IP address during the connection, like any website.", "The time of requests."],
      },
      {
        id: "messagerie",
        h: "And in the app",
        p: [
          "The app is coming to iPhone and Android. Your messages and calls will be end-to-end encrypted there: only your phone and the other person's will be able to open them.",
          "Our server will keep each message, encrypted, for as long as it takes to deliver it: 7 days at most.",
        ],
      },
      {
        id: "limites",
        h: "What Shhgone cannot do",
        list: [
          "Protect your account if someone uses your unlocked device: lock your device.",
          "Protect you if our site were tampered with: that is why the code is public and verifiable.",
          "Hide your IP address from the server and the host during the connection.",
        ],
        link: { label: "Check that this site serves the public code", path: "/verify", section: "verifier" },
      },
      {
        id: "compte",
        h: "What the account does not protect",
        list: [
          "Your recovery key is the key to the account: whoever reads it can take over the account. Keep it offline; if it may have been seen, create a new one.",
          "Whoever can use one of your passkeys (unlocked phone, password manager) also has your account.",
          "Without a passkey or the recovery key, the account and its data are lost.",
          "A username does not prove an identity.",
        ],
      },
      VERIFIER_EN.block,
    ],
    tech: {
      h: "Technical details (for experts)",
      list: VERIFIER_EN.tech,
      links: [
        { label: "Public source code (GitHub)", url: SOURCE_URL },
        { label: "Public specification", url: SPEC_URL },
        ...VERIFIER_EN.links,
      ],
    },
  },
  confidentialite: {
    title: "Privacy",
    lede: "You can visit the site without an account. No trackers, no audience measurement, no ads.",
    blocks: [
      {
        id: "donnees",
        h: "What we keep",
        p: ["This page covers the site and the account. It will be completed before the app is released."],
        list: ["If you have an account: what is described below.", "Messages you write to us: your message and your email address."],
      },
      {
        id: "pas",
        h: "What we don't keep",
        list: [
          "Your IP address is not recorded: the server sees it for the time of each request, like any website. The only exception: if we believe our servers have been hacked, traces of the incident are kept for the investigation (see below).",
          "No cookies of ours, no audience measurement, no ads. What the site keeps on your device (browser storage) only serves the service: so it asks for no consent (French Data Protection Act, article 82).",
          "The anti-robot check runs in your browser, with no outside service.",
        ],
      },
      {
        id: "compte",
        h: "If you have an account",
        list: [
          "The account opens with a passkey, with neither email nor password. We ask for no address, no phone number and no name.",
          "We keep each passkey's public key and the month it was added, a one-way code derived from your recovery key and from your username, the creation date (to the day) and the last sign-in (to the month), your current session. This is pseudonymous data, but personal.",
          "To recognise your phone: one public key, the month it was added and, until it is answered, the request made from the website. For a phone disconnected from the website: a one-way code, not linked to the account, until it has erased itself.",
          "Username changed or account deleted: a one-way code of the old username stays for 30 days, so that nobody takes it right away.",
          "Your photo, your phone's model and the data kept in your account are encrypted on your devices: the service cannot read them. It can read your username if people can find you by it; otherwise it keeps only a code of it.",
          "Apple, Google or your password manager keep the passkey: they learn that you have a Shhgone account and your username.",
          "Bans: the account is blocked for 7 days, then erased. The ban stays, with no end date, unless we lift it; we keep the date, the category, a one-way code of the exact username and the public key of the passkeys, to prevent their return.",
          "Safety copies: a deleted account can stay in them, encrypted, for 30 days at most; it never comes back from them.",
        ],
      },
      {
        id: "appareil",
        h: "On your device",
        list: [
          "Your light or dark theme choice is kept on the device.",
          "With an account, you stay signed in until “Sign out”, which erases what the account keeps on the device.",
        ],
      },
      {
        id: "bases",
        h: "Why, and for how long",
        p: ["For each processing, what allows it (GDPR, article 6) and how long:"],
        list: [
          "Account: performing the service (article 6.1.b). Until it is deleted, or erased between 13 and 14 months after the last sign-in.",
          "Bans: our legitimate interest in protecting the service and its users (article 6.1.f). Kept as long as the ban is not lifted.",
          "Protection against abuse: our legitimate interest (article 6.1.f); in memory only, 48 hours at most.",
          "Reports: our legal obligation (EU Digital Services Act, article 16; GDPR, article 6.1.c); for the time they are handled.",
          "Safety copies of accounts: our legitimate interest in restoring the service (article 6.1.f); 30 days at most.",
          "Traces of a suspected hack, IP addresses included: our legitimate interest in investigating and filing a complaint (article 6.1.f); 6 months at most or, if a complaint is filed, until the proceedings end.",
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
          "authorities, only on lawful request;",
          "after a suspected hack, the police, our lawyer and the CNIL, for the traces of the incident.",
        ],
      },
      { id: "transferts", h: "Transfers outside the European Union", p: ["None."] },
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
          "Without an account, and apart from a message you write to us, we keep nothing that could identify you.",
          "With an account: the Account page shows what we keep; you can delete your account there at any time.",
          "You can ask for access to your data, its rectification, its erasure, the restriction of its processing or its portability, object to processing based on our legitimate interest, and give instructions for after your death. Write to us (Contact page): we answer within one month.",
          "You can also complain to the CNIL: 3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07, France (cnil.fr).",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
    ],
  },
  conditions: {
    title: "Terms of use",
    lede: `The rules for using the Shhgone site and account. Updated on ${CONDITIONS_MAJ.en}.`,
    blocks: [
      { h: "Purpose", p: ["These terms apply to any use of the Shhgone site and account. By using them, you accept these terms. They will be completed before the app is released."] },
      {
        id: "compte",
        h: "Account",
        p: [
          "The account is free. You must be at least 15.",
          "The account opens with a passkey or with the recovery key shown when it is created. Without a passkey or the recovery key, the account cannot be recovered: we have no way to give it back to you.",
          "An account used to do harm, or that does not comply with these terms, can be banned; a person always makes that decision. The account is blocked at once, then erased after 7 days. Its exact username and its passkeys can no longer be used for an account.",
          "When signing in, the holder of a banned account reads the reason, the ban's number and the erasure date. To appeal a ban, write to us (Contact page) with its number: a person reviews the decision and replies. If the ban is lifted within the 7 days, the account is given back; after that, the ban can still be lifted, but the account does not come back.",
          "You can delete your account at any time. An account that is no longer used is erased between 13 and 14 months after the last sign-in.",
        ],
      },
      {
        h: "Allowed use",
        p: ["You may not use Shhgone to:"],
        list: [
          "spread illegal content: child sexual abuse, glorifying or inciting terrorism, inciting hatred or violence, intimate content shared without consent;",
          "harass, threaten, defraud or impersonate anyone;",
          "spread malware or a phishing page;",
          "share content you have no right to share (copyright, privacy, other people's personal data);",
          "disrupt the service (mass automated requests, getting around the limits or the anti-robot check).",
        ],
      },
      {
        h: "Reporting and moderation",
        p: [
          "Abuse is reported in writing (see “Report abuse”). We use no automated moderation tool.",
          "Any decision can be challenged by writing to the address on the Contact page: a person reviews it again.",
        ],
      },
      { h: "Availability", p: ["The service is provided as is, with no guarantee of availability. It may be interrupted for maintenance or after an incident."] },
      {
        h: "Liability",
        p: ["To the extent permitted by law, we are not liable for how you use the service, nor for the loss of an account for which you no longer have a passkey or the recovery key. Nothing in these terms limits the rights the law gives you, in particular as a consumer."],
      },
      { h: "Personal data", p: ["What we keep, and above all what we don't, is described on the Privacy page."] },
      { h: "Intellectual property", p: ["Your content stays yours: we acquire no rights over it. Shhgone's code is public, under the AGPL-3.0 license."] },
      { h: "Changes", p: ["We may change these terms. The update date is shown at the top of this page; the version in force is the one shown when you use the service."] },
      {
        h: "Governing law",
        p: ["These terms are governed by French law. In case of a dispute, an amicable solution is sought first by writing to us (Contact page); failing that, the French courts have jurisdiction, subject to the rules that protect consumers."],
      },
    ],
  },
  mentions: {
    title: "Legal notice",
    lede: "Who publishes Shhgone, who hosts it, and how to reach us.",
    blocks: [
      {
        id: "editeur",
        h: "Publisher",
        list: ["Shhgone is published by a sole trader (entrepreneur individuel, EI).", "Contact: contact@shhgone.com (in French or English).", "Publication director: the publisher."],
      },
      { h: "Host", list: ["OVH SAS", "2 rue Kellermann, 59100 Roubaix, France", "Phone: +33 9 72 10 10 07", "Dedicated server in France. The domain name, its DNS and the mailbox are also with OVH SAS."] },
      {
        h: "Contact and illegal content",
        p: [
          "Single point of contact for authorities and users (EU Digital Services Act, articles 11 and 12), including removal requests from authorities: contact@shhgone.com, in French or English. Every message is read by a person, never by a bot alone.",
          "To report illegal content: in writing to contact@shhgone.com (see “Report abuse” for what to include); you can also report it to the authorities (in France: PHAROS, internet-signalement.gouv.fr).",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
      { h: "Personal data", p: ["See the Privacy page. To exercise your rights, write to contact@shhgone.com; you can also complain to the CNIL (cnil.fr)."] },
      { h: "Intellectual property and source code", p: ["The Shhgone name and logo belong to the publisher. Shhgone's code is public, under the AGPL-3.0 license."] },
    ],
  },
  signaler: {
    title: "Report abuse",
    lede: "Illegal content, harassment, a scam: write to us.",
    blocks: [
      {
        id: "ecrit",
        h: "What to include",
        list: [
          "What seems illegal to you, where, when and why.",
          "Your name and email address (optional for child sexual abuse material).",
          "A sentence confirming that you report in good faith and that this information is accurate.",
          "If you can, a screenshot. Never take a screenshot of child sexual abuse material: just describe it.",
        ],
        link: { label: "Contact page", path: "/contact" },
      },
      {
        id: "suite",
        h: "What we do with it",
        p: [
          "We acknowledge receipt, a person reviews your report (never a bot alone), then we reply with our decision and the possible remedies.",
          "If someone's life or safety is threatened, we alert the authorities.",
        ],
      },
      {
        id: "autorites",
        h: "Alert the authorities",
        p: ["In France, you can also report illegal content to PHAROS (internet-signalement.gouv.fr). In immediate danger, call 17 or 112."],
      },
    ],
  },
  contact: {
    title: "Contact",
    lede: "A question, content to report, a legal request or a security flaw: write to us.",
    blocks: [
      { id: "adresse", h: "Our address", mail: true, p: ["In French or English. Every message is read by a person, never by a bot alone."] },
      {
        id: "pourquoi",
        h: "What to write to us about",
        list: [
          "A question, or help with your account.",
          "Illegal content: the “Report abuse” page says what to include.",
          "Authorities and legal requests, including removal requests: this address is our single point of contact (EU Digital Services Act, articles 11 and 12).",
          "Exercising your rights over your personal data (GDPR): access, rectification, erasure, restriction, objection, portability, instructions for after your death. You can also complain to the CNIL (cnil.fr).",
        ],
        link: { label: "Report abuse", path: "/report" },
      },
      {
        id: "faille",
        h: "Report a security flaw",
        list: [
          "Write to us privately, with \u201csecurity\u201d in the subject: what you saw, what an attacker could do with it, how to reproduce it. You do not have to say who you are.",
          "Test only on your own accounts, without flooding the site or sending in bulk.",
          "If you come across someone else's data, stop, keep nothing and tell us.",
          "Let us fix it before you publish: we agree on the date with you. There is no bounty.",
        ],
      },
      { id: "jamais", h: "What you should never send us", p: ["A password or your account recovery key: we will never ask you for them."] },
      {
        id: "message",
        h: "What happens to your message",
        p: ["Your message and your email address arrive in our mailbox, hosted by OVH. We keep them while we handle your request, then erase them, unless the law requires otherwise."],
        link: { label: "Privacy", path: "/privacy" },
      },
    ],
  },
};
