// Vignette EXIF gardée : elle peut montrer la photo d'avant un
// recadrage ou une retouche ; la bulle du balai, la confirmation et la page Sécurité le disent.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { en } from "../../i18n/en";
import { fr } from "../../i18n/fr";
import { lignes } from "../../paiement/note";
import { PAID } from "../../limits";
import { CONDITIONS_MAJ, CONTACT_EMAIL, infoPage, type Block, type InfoName, type InfoPage } from "./content";
import { typo, typoPage } from "./typo";
import { CREATION_SANS_BOURRAGE } from "../../engine/pure";

/** Tout le texte affiché d'une page : sections, parties, commandes, liens, détails techniques. */
const PAGES: readonly InfoName[] = ["securite", "confidentialite", "conditions", "mentions", "signaler", "contact"];
const blocTexte = (b: Block) => [b.h, ...(b.p ?? []), ...(b.list ?? []), ...(b.code ?? []), ...(b.after ?? []), b.link?.label ?? "", ...(b.sub ?? []).flatMap((s) => [s.h, ...(s.p ?? []), ...(s.list ?? []), ...(s.code ?? []), ...(s.after ?? [])])];
const pageTexte = (p: InfoPage) => [p.title, p.lede, ...p.blocks.flatMap(blocTexte), p.tech?.h ?? "", ...(p.tech?.p ?? []), ...(p.tech?.list ?? [])].join("\n");

// Un abonné a des partages et des appels inclus : le mécanisme anonyme reste interne, jamais le
// mot « jeton » ni « token » dans un texte affiché (la commande de vérification garde l'adresse de
// l'émetteur de GitHub, qui n'est pas un texte).
describe("aucun « jeton » ni « token » affiché", () => {
  test("pages d'information et dictionnaires, en français et en anglais, avec et sans compte", () => {
    for (const comptes of [false, true])
      for (const lang of ["fr", "en"] as const)
        for (const nom of PAGES) {
          // L'adresse de l'émetteur de GitHub (token.actions…) est dans une commande, pas un texte.
          const texte = pageTexte(infoPage(nom, lang, comptes)).replace("https://token.actions.githubusercontent.com", "");
          expect(texte, `${nom} ${lang}`).not.toMatch(/\bjetons?\b|\btokens?\b/iu);
        }
    for (const [lang, d] of [["fr", fr], ["en", en]] as const)
      for (const [k, v] of Object.entries(d)) expect(v, `${lang} ${k}`).not.toMatch(/\bjetons?\b|\btokens?\b/iu);
  });
});

const all = (lang: "fr" | "en") => {
  const p = infoPage("securite", lang);
  return [p.lede, ...p.blocks.flatMap((b) => [...(b.p ?? []), ...(b.list ?? [])])].join("\n");
};
const FR_RE = /vignette[^.]*avant (un )?recadrage ou (une )?retouche/iu;
const EN_RE = /thumbnail[^.]*before (it was )?cropp(ed|ing) or edit(ed|ing)/iu;

describe("vignette d'aperçu gardée : dite honnêtement", () => {
  test("page Sécurité, en français et en anglais", () => {
    expect(all("fr")).toMatch(FR_RE);
    expect(all("en")).toMatch(EN_RE);
  });
  // Plus d'interrupteur dans le pied de page : la bulle
  // du balai d'une photo et la confirmation de « Tout nettoyer » le disent avant de nettoyer.
  // Libellés raccourcis le 12 décembre (« avant une retouche ») : la vignette qui peut garder
  // l'ancienne photo reste dite, avant de nettoyer.
  test("bulle du balai d'une photo et confirmation de « Tout nettoyer »", () => {
    const FR_BULLE = /vignette[^.]*(garder|montrer) la photo d'avant (un recadrage ou )?une retouche/iu;
    const EN_BULLE = /thumbnail[^.]*(keep|show) the photo from before (a crop or )?an edit/iu;
    for (const k of ["clean.what.photos", "clean.what.all"] as const) {
      expect(fr[k]).toMatch(FR_BULLE);
      expect(en[k]).toMatch(EN_BULLE);
    }
  });
});

// Compte par passkey (conception du compte par passkey §8, §12). Règle : les textes
// qui décrivent le compte n'existent qu'avec __COMPTES__ ; les phrases communes restent vraies
// avec ou sans compte (le site public n'annonce pas une fonction absente).
const NOMS = ["securite", "confidentialite", "conditions", "mentions", "signaler"] as const;
const texte = (name: (typeof NOMS)[number], lang: "fr" | "en", comptes: boolean) => {
  const p = infoPage(name, lang, comptes);
  return [p.title, p.lede, ...p.blocks.flatMap((b) => [b.h, ...(b.p ?? []), ...(b.list ?? [])]), ...(p.tech ? [p.tech.h, ...(p.tech.p ?? []), ...(p.tech.list ?? [])] : [])].join("\n");
};
const tout = (lang: "fr" | "en", comptes: boolean) => NOMS.map((n) => texte(n, lang, comptes)).join("\n");

describe("textes publics et compte par passkey", () => {
  test("aucune page ni aucun texte ne promet « ni e-mail » ni « 100 % » ; « Aucun cookie » reste écrit", () => {
    for (const comptes of [false, true]) {
      expect(tout("fr", comptes)).not.toMatch(/ni e-mail|100\s?%/iu);
      expect(tout("en", comptes)).not.toMatch(/no e-?mail|100\s?%/iu);
      expect(texte("confidentialite", "fr", comptes)).toContain("Aucun cookie de notre part");
      expect(texte("confidentialite", "en", comptes)).toContain("No cookies of ours");
    }
    for (const dict of [fr, en] as Record<string, string>[]) for (const [k, v] of Object.entries(dict)) expect(v, k).not.toMatch(/\b(ni e-mail|no e-?mail)\b|100\s?%/iu);
  });

  test("sans __COMPTES__ (site public d'aujourd'hui) : aucune page ne décrit le compte", () => {
    for (const lang of ["fr", "en"] as const) {
      // Les « empreintes » qui ne parlent pas du compte sont retirées avant la recherche : verrou de
      // l'appareil (Face ID ou empreinte), empreinte en mémoire de l'adresse IP (TEXTES de la campagne
      // du 6 décembre), empreinte du code de gestion d'un partage supprimé (causes de fin, PG-6) ;
      // « pseudonymisée » (IPv4, 5 preuves fausses) n'est pas le pseudo du compte.
      const t = tout(lang, false)
        .replace(/Face ID ou empreinte|Face ID or fingerprint/gu, "")
        .replace(/(qu'une|cette) empreinte|(only a|this) fingerprint/gu, "")
        .replace(/une empreinte (à sens unique de son code|de son vérificateur) de gestion/gu, "")
        .replace(/pseudonymisée/gu, "")
        // Profil d'un membre du salon (pseudonyme, photo), gardé chiffré jusqu'à la fin du salon (6 décembre).
        .replace(/profils \(pseudonyme, photo\)|profiles \(pseudonym, photo\)/gu, "");
      const re = lang === "fr" ? /créez un compte|empreinte|séquestr|banni|pseudo/iu : /create an account|fingerprint|banned|nickname/iu;
      const m = re.exec(t);
      expect(m && t.slice(Math.max(0, m.index - 80), m.index + 40)).toBeNull();
      for (const n of NOMS) expect(infoPage(n, lang, false).blocks.some((b) => b.id === "compte"), n).toBe(false);
    }
  });

  test("avec __COMPTES__ : Confidentialité dit ce que garde le compte par passkey, au minimum légal (9 décembre)", () => {
    const f = texte("confidentialite", "fr", true);
    for (const re of [
      /Sans compte pour envoyer, recevoir ou rejoindre une discussion/u,
      /Pour créer une discussion ou acheter une offre, un compte sans e-mail ni mot de passe, par passkey/u,
      /clé publique/u,
      /données pseudonymes, mais personnelles/u,
      /clé de récupération/u,
      /le service ne peut pas les lire/u,
      /Apple, Google ou votre gestionnaire de mots de passe/u,
      /quelles discussions votre compte a créées/u,
      /jamais quels partages/u,
      /au jour/u,
      /catégorie/u,
      /Bannissement/u,
      /30 jours au plus/u,
      /13 mois/u,
      /la page Compte montre ce que nous gardons/u,
    ])
      expect(f).toMatch(re);
    expect(f).not.toMatch(/peut donc les lire|peut lire votre profil|mot de passe oublié|adresse e-mail n'est gardée|fournisseur d'envoi/u);
    const e = texte("confidentialite", "en", true);
    for (const re of [/neither email nor password, using a passkey/u, /public key/u, /pseudonymous data/u, /recovery key/u, /the service cannot read them/u, /Apple, Google or your password manager/u, /never which shares/u, /category/u, /30 days at most/u, /13 months/u]) expect(e).toMatch(re);
    expect(e).not.toMatch(/can therefore read them|can read your profile|forgotten password|email delivery/u);
    expect(texte("conditions", "fr", true)).toMatch(/au moins 15 ans/u);
    expect(texte("conditions", "fr", true)).toMatch(/Sans passkey ni clé de récupération, le compte ne peut pas être récupéré/u);
    expect(texte("conditions", "en", true)).toMatch(/at least 15/u);
    expect(texte("securite", "fr", true)).toMatch(/Ce que le compte ne protège pas/u);
    expect(texte("securite", "fr", true)).toMatch(/Votre clé de récupération est la clé du compte : qui la lit peut prendre le compte/u);
    expect(texte("securite", "en", true)).toMatch(/What the account does not protect/u);
    for (const lang of ["fr", "en"] as const) expect(tout(lang, true)).not.toMatch(/e-?mail\b[^.]*(code|empreinte|fingerprint)|double authentification|two-factor|séquestr|escrow/iu);
  });
  test("Signaler un abus : la catégorie part avec le signalement (feuille, publique)", () => {
    expect(texte("signaler", "fr", false)).toMatch(/ne contient que la catégorie choisie/u);
    expect(texte("signaler", "fr", false)).not.toMatch(/ni le motif/u);
    expect(texte("signaler", "en", false)).toMatch(/only the category you chose/u);
  });

  // Décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 22 et réponse finale) :
  // ce que le serveur garde d'un partage supprimé avant son échéance, pourquoi et combien de temps.
  test("Confidentialité : partage ou salon supprimé avant sa fin (code à sens unique et raison, 30 jours au plus)", () => {
    for (const comptes of [false, true]) {
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Partage ou discussion supprimé avant sa fin : un code à sens unique et la raison, pour la dire à son expéditeur ou à qui l'ouvre\./u);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Partage ou discussion supprimé avant sa fin : notre intérêt légitime[^\n]*30 jours au plus/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/A share or chat deleted before its end: a one-way code and the reason/u);
    }
  });
  test("Confidentialité : le contenu ouvert n'est jamais écrit dans le stockage du navigateur", () => {
    expect(texte("confidentialite", "fr", false)).toMatch(/Le contenu ouvert reste en mémoire ; il n'est jamais écrit dans le stockage du navigateur\./u);
    expect(texte("confidentialite", "en", false)).toMatch(/Opened content stays in memory; it is never written to the browser's storage\./u);
  });
  test("Confidentialité, « Sur votre appareil » : partages et salons chiffrés, liste effacée à la fermeture de l'onglet sans compte, thème gardé (n° 17)", () => {
    for (const comptes of [false, true]) {
      const fr = infoPage("confidentialite", "fr", comptes).blocks.find((b) => b.id === "appareil")!.list!.join("\n");
      expect(fr).toMatch(/Sans compte, la liste des partages s'efface quand vous fermez l'onglet\./u);
      expect(fr).toMatch(/Votre choix de thème clair ou sombre est gardé sur l'appareil ; la langue suit celle du navigateur\./u);
      const en = infoPage("confidentialite", "en", comptes).blocks.find((b) => b.id === "appareil")!.list!.join("\n");
      expect(en).toMatch(/Without an account, the list of shares is erased when you close the tab\./u);
    }
    expect(texte("confidentialite", "fr", true)).toMatch(/vos listes « Partages » et « Discussions » sont chiffrés sur vos appareils/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/Jamais un mot de passe de partage\./u);
    expect(texte("confidentialite", "fr", true)).toMatch(/« Se déconnecter », qui efface tout ce que le compte y garde/u);
  });
  // Décision du propriétaire du 9 décembre : pages Sécurité et Confidentialité au minimum légal,
  // sans réglage du chiffrement ni mécanisme interne (le code et la spécification publics les donnent).
  test("Sécurité et Confidentialité : aucun détail technique de sécurité (9 décembre)", () => {
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true])
        for (const nom of ["securite", "confidentialite"] as const) {
          const t = pageTexte(infoPage(nom, lang, comptes));
          expect(t, `${nom} ${lang}`).not.toMatch(/Argon2|HKDF|AES|64\s?Mio|64\s?MiB|64\s?Kio|64\s?KiB|HMAC|minuit|midnight|volume chiffré|encrypted volume|MLS|X25519|ML-KEM|Ed25519|DTLS|SRTP|Privacy Pass|IndexedDB|toutes les 100 messages|every 100 messages|sept jours à l'avance|seven days ahead|Content-Security-Policy|\/64|IPv4/u);
          expect(t).not.toMatch(/100\s?%/u);
        }
    // Les détails techniques ne gardent que la vérification de la version (spec §28.4).
    for (const lang of ["fr", "en"] as const) expect(infoPage("securite", lang).tech!.list!.join("\n")).toMatch(/cosign/u);
    expect(fr["options.submit"]).toBe("Chiffrer et envoyer");
  });
  test("typographie des pages : fine insécable en français, `code` intact, idempotente", () => {
    for (const nom of ["securite", "confidentialite", "conditions"] as const) {
      const p = typoPage(infoPage(nom, "fr"), "fr");
      const lu = [p.title, p.lede, ...p.blocks.flatMap((b) => [b.h, ...(b.p ?? []), ...(b.list ?? []), ...(b.after ?? [])])].join("\n");
      expect(lu, nom).not.toMatch(/ [;:!?]|« | »/u);
      expect(JSON.stringify(typoPage(p, "fr"))).toBe(JSON.stringify(p));
    }
    expect(typo("24 h ; 10 Mo !", "fr")).toBe("24\u00a0h\u202f; 10\u00a0Mo\u202f!");
    expect(typo("10 MB: ok", "en")).toBe("10\u00a0MB: ok");
  });

  test("accueil : la carte « Aucune identité demandée » ne parle du compte qu'avec __COMPTES__", () => {
    expect(fr["home.priv.account.p"]).not.toMatch(/room|empreinte|en clair/u);
    expect(fr["home.priv.account.p.comptes"]).toMatch(/Créer une discussion demande un compte, sans e-mail ni mot de passe\u202f: une passkey suffit\./u);
    expect(en["home.priv.account.p.comptes"]).toMatch(/Creating a chat takes an account, without email or password: just a passkey\./u); // jamais « no email » (règle plus haut), comme « sans e-mail » en français
  });
});

// Paiement (conception du paiement §3, §7, §13, S16 à S19). La page Offres est publique, avec ou
// sans compte, et le paiement s'ouvre côté serveur (aucun drapeau de construction) : la section
// est toujours là, écrite au conditionnel « quand il est proposé ».
describe("Confidentialité : section paiement (minimum légal, 9 décembre)", () => {
  const section = (lang: "fr" | "en", comptes: boolean) => {
    const b = infoPage("confidentialite", lang, comptes).blocks.find((x) => x.id === "paiement");
    return b ? [b.h, ...(b.p ?? []), ...(b.list ?? [])].join("\n") : "";
  };
  test("en français et en anglais, avec et sans compte", () => {
    for (const comptes of [false, true]) {
      const f = section("fr", comptes);
      for (const re of [/en cryptomonnaie, sur la page de notre prestataire OxaPay/u, /Aucun de ses scripts/u, /jamais votre nom ni votre adresse e-mail/u, /OxaPay voit votre adresse IP/u, /responsable de ses propres traitements/u, /registre public/u, /rien ne relie un partage à un pass ni à un compte/u])
        expect(f).toMatch(re);
      const e = section("en", comptes);
      for (const re of [/in cryptocurrency, on the page of our provider OxaPay/u, /None of its scripts/u, /never your name or email address/u, /OxaPay sees your IP address/u, /responsible for its own processing/u, /public ledger/u, /nothing links a share to a pass or to an account/u])
        expect(e).toMatch(re);
      // Accès offert nommé par l'éditeur (noms_offerts, 25 novembre) : donnée gardée, dite.
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Accès offert par l'éditeur à une personne qu'il connaît : le nom ou la note qu'il y associe\./u);
    }
  });
});

// « Vérifier cette version » (spec §28.4, §28.8 C1 et C7) : section de la page Sécurité (25
// novembre, demande du propriétaire), même contenu que l'ancienne page « /verify ».
describe("section « Vérifier cette version » de la page Sécurité", () => {
  const section = (lang: "fr" | "en", comptes = false) => infoPage("securite", lang, comptes).blocks.find((b) => b.id === "verifier")!;
  const sub = (lang: "fr" | "en", id: string) => section(lang).sub!.find((s) => s.id === id)!;
  const textes = (lang: "fr" | "en") => {
    const p = infoPage("securite", lang);
    return [...blocTexte(section(lang)), ...(p.tech?.list ?? [])].join("\n");
  };

  test("titre exact, dernière section, avec ou sans compte ; ses parties dans l'ordre", () => {
    for (const comptes of [false, true]) {
      expect(section("fr", comptes).h).toBe("Vérifier cette version");
      expect(section("en", comptes).h).toBe("Verify this version");
      for (const lang of ["fr", "en"] as const) expect(infoPage("securite", lang, comptes).blocks.at(-1)?.id).toBe("verifier");
    }
    for (const lang of ["fr", "en"] as const) expect(section(lang).sub!.map((s) => s.id)).toEqual(["pourquoi", "preuve", "version", "commandes", "verif-limites"]);
    expect(section("fr").p).toEqual(["Vous n'avez pas à nous croire sur parole : n'importe qui peut vérifier que les fichiers servis par ce site sont exactement ceux construits depuis notre code public."]);
  });
  // Identité exacte du signataire, lue dans deploy/provenance.sh : la page dit ce que vérifie deploy.sh.
  const provenance = readFileSync(fileURLToPath(new URL("../../../../deploy/provenance.sh", import.meta.url)), "utf8");
  const depot = /^readonly PROVENANCE_DEPOT=(\S+)$/mu.exec(provenance)?.[1];

  test("la phrase imposée par la spec, en français et en anglais", () => {
    expect(textes("fr")).toContain("Cette page ne peut pas prouver sa propre intégrité : un serveur piégé pourrait la modifier aussi. Vérifiez avec un outil qui ne vient pas de ce site.");
    expect(textes("en")).toContain("This page cannot prove its own integrity: a tampered server could change it too. Verify with a tool that does not come from this site.");
  });

  test("limites honnêtes : victime ciblée, contrôle automatique compris ; apps natives ; en-têtes ; jamais « 100 % »", () => {
    expect(textes("fr")).toMatch(/code piégé à une seule personne[^.]*contrôle automatique compris/u);
    expect(textes("fr")).toMatch(/applications iOS et Android/u);
    expect(textes("fr")).toMatch(/en-têtes du serveur\) ne sont pas vérifiés/u);
    expect(textes("en")).toMatch(/tampered code to a single person[^.]*automatic check included/u);
    expect(textes("en")).toMatch(/iOS and Android apps/u);
    for (const lang of ["fr", "en"] as const) expect(textes(lang)).not.toMatch(/100\s?%|garanti|guarantee/iu);
  });

  test("commandes : identité exacte de deploy/provenance.sh, émetteur de GitHub, jamais d'expression ouverte ni sans journal", () => {
    expect(depot).toBe("Skoow/shhgone");
    for (const lang of ["fr", "en"] as const) {
      const code = sub(lang, "commandes").code ?? [];
      const tout = code.join("\n");
      expect(tout).toContain(`--certificate-identity "https://github.com/${depot}/.github/workflows/release.yml@refs/tags/web-v$v"`);
      expect(tout).toContain("--certificate-oidc-issuer https://token.actions.githubusercontent.com");
      expect(tout).toContain(`https://github.com/${depot}/releases/download/web-v$v/release.json.sigstore.json`);
      expect(tout).toMatch(/verify-site\.mjs https:\/\/shhgone\.com release\.json$/mu);
      expect(tout).not.toMatch(/regexp|\.\*|insecure|ignore-tlog/u);
      // Le vérificateur vient de GitHub, pas du site vérifié.
      expect(tout).toContain(`clone https://github.com/${depot}`);
      expect(tout).not.toMatch(/curl[^\n]*shhgone\.com/u);
    }
  });

  test("aucune empreinte calculée ni affichée par la page (C7) ; version du build citée", () => {
    for (const lang of ["fr", "en"] as const) {
      expect(textes(lang)).not.toMatch(/\b[0-9a-f]{40,}\b/u);
      expect(sub(lang, "version").p?.join(" ")).toContain("dev"); // BUILD_ID des tests
    }
  });

  test("liens : seulement le dépôt public et le journal de Sigstore (liens sortants, rien n'est chargé), sans doublon", () => {
    for (const lang of ["fr", "en"] as const) {
      const links = infoPage("securite", lang).tech?.links ?? [];
      for (const l of links) expect(l.url).toMatch(/^https:\/\/(github\.com\/Skoow\/shhgone(\/|$)|search\.sigstore\.dev\/$)/u);
      expect(new Set(links.map((l) => l.url)).size).toBe(links.length);
      expect(links.map((l) => l.url)).toEqual(expect.arrayContaining(["https://github.com/Skoow/shhgone/releases", "https://search.sigstore.dev/"]));
    }
  });

  test("« Ce que Shhgone ne peut pas faire » mène à la section, sans « # » (adresse /verify)", () => {
    for (const lang of ["fr", "en"] as const) expect(infoPage("securite", lang).blocks.find((b) => b.id === "limites")?.link).toMatchObject({ path: "/verify", section: "verifier" });
  });

  test("un écart se signale par la page Contact ; le lien des versions publiées est dit en bas de la page", () => {
    expect(textes("fr")).toMatch(/Toute autre réponse est un écart : écrivez-nous \(page Contact\)\./u);
    expect(textes("en")).toMatch(/Any other answer is a difference: write to us \(Contact page\)\./u);
    expect(textes("fr")).toMatch(/lien dans les détails techniques, en bas de cette page/u);
    expect(textes("en")).toMatch(/link in the technical details, at the bottom of this page/u);
  });
});

// Pages juridiques (mentions simples, éditeur anonyme,
// aucun champ d'identité à compléter sur le site ; conditions de vente et confidentialité
// complétées selon ce que fait le site). Chiffres comparés au code (limits.ts, offres.go,
// service.go).
describe("pages juridiques : conditions de vente, confidentialité, mentions", () => {
  const offres = readFileSync(fileURLToPath(new URL("../../../../server/internal/paiement/offres.go", import.meta.url)), "utf8");
  const service = readFileSync(fileURLToPath(new URL("../../../../server/internal/paiement/service.go", import.meta.url)), "utf8");
  const bloc = (name: "conditions" | "confidentialite" | "mentions", lang: "fr" | "en", id: string, comptes = true) => {
    const b = infoPage(name, lang, comptes).blocks.find((x) => x.id === id);
    return b ? [b.h, ...(b.p ?? []), ...(b.list ?? [])].join("\n") : "";
  };

  test("conditions de vente : aucune mention de TVA sur les pages (décision du propriétaire, 2 décembre), partages inclus et durées lus dans le code, paiement unique sans reconduction ; ni rétractation ni micro-entreprise (D42-56)", () => {
    // D42-103 : Plus 10 € / 100 €, 150 Go (15 360 jetons de 10 Mo, D42-97) ; Pro 25 € / 250 €, 300 Go.
    expect(offres).toMatch(/Nom: "plus"[^\n]*Mois: 1000, An: 10000, JetonsPeriod: 15360,/u);
    expect(offres).toMatch(/Nom: "pro"[^\n]*Mois: 2500, An: 25000, JetonsPeriod: 30720,/u);
    for (const comptes of [false, true]) {
      const f = bloc("conditions", "fr", "vente", comptes);
      for (const re of [
        /Plus 10 € pour un mois ou 100 € pour un an ; Pro 25 € pour un mois ou 250 € pour un an/u,
        // D42-90 : 10 ouvertures pour toutes les offres, dites une fois.
        /Plus, jusqu'à 10\sGo par partage et 2 ou 3 jours ; Pro, jusqu'à 20\sGo et 2, 3 ou 7 jours ; 10 ouvertures au plus, comme en gratuit\./u,
        /Elles ajoutent de la place et de la durée, et permettent/u,
        /150\u00a0Go \(Plus\) ou 300\u00a0Go \(Pro\) par mois \(de date à date\), sans report ; un partage compte la taille réellement envoyée, à 10\u00a0Mo près\. Appels sans limite, sans rien compter des données incluses \(un plafond contre les abus, qu'un usage normal n'atteint pas, s'applique par jour\)/u,
        /de date à date, à partir du jour où le paiement est confirmé/u,
        /Paiement : en cryptomonnaie seulement, sur la page du prestataire OxaPay/u,
        /« Bientôt »/u,
        /Un montant reçu trop faible, ou arrivé après l'expiration de la page de paiement, n'active pas l'offre : écrivez-nous \(page Contact\) avec le numéro de commande ; nous activons l'offre une fois le paiement complété, ou nous vous remboursons/u,
        // Prix en euros converti au cours du moment, pour une durée limitée ; frais (oxapay.go : fee_paid_by_payer 0).
        /Le prix est fixé en euros ; la page de paiement le convertit dans la cryptomonnaie que vous choisissez, au cours du moment/u,
        /Les frais d'OxaPay sont à notre charge ; les frais de réseau de la transaction, que votre portefeuille ajoute à l'envoi, sont à votre charge/u,
        // D42-56 : pas de section de rétractation ; une phrase informe de la renonciation par la case.
        /Hors garantie légale, une période commencée n'est pas remboursée\. Avant de payer, la page Offres vous demande de cocher une case par laquelle vous demandez que l'offre commence dès le paiement et renoncez expressément à votre droit de rétractation \(Code de la consommation, article L221-28\)/u,
        /Garantie légale de conformité : pendant toute la durée de l'offre[^.]*\. En cas de défaut[^.]*mettons le service en conformité ; à défaut, vous avez droit à une réduction du prix ou à la résolution du contrat/u,
        // Vendeur et informations précontractuelles en tête.
        /^Vendeur : l'éditeur de Shhgone, entrepreneur individuel \(voir les mentions légales\)\. Pour nous écrire : page Contact\./mu,
        /un navigateur récent, sans rien à installer ; pour les appels, un micro, et une caméra pour la vidéo/u,
        /Paiement unique, sans reconduction : un achat donne une seule période/u,
        /Ce n'est pas un abonnement : rien n'est prélevé ensuite/u,
        /en cryptomonnaie seulement/u,
        /« Télécharger la note de vente »/u,
        /Le même prix pour tous : votre pays n'est ni demandé ni gardé/u,
        /L224-25-12/u,
      ])
        expect(f).toMatch(re);
      const e = bloc("conditions", "en", "vente", comptes);
      for (const re of [
        /Plus €10 for one month or €100 for one year; Pro €25 for one month or €250 for one year/u,
        /Plus, up to 10\sGB per share and 2 or 3 days; Pro, up to 20\sGB and 2, 3 or 7 days; 10 opens at most, as on the free plan\./u,
        /They add space and duration, and let you/u,
        /150\u00a0GB \(Plus\) or 300\u00a0GB \(Pro\) per month \(from date to date\), not carried over; a share counts the size actually sent, to the nearest 10\u00a0MB\. Unlimited calls, counting nothing from the included data \(a daily anti-abuse cap, which normal use never reaches, applies\)/u,
        /One-time payment, no automatic renewal: one purchase gives a single period/u,
        /It is not a subscription: nothing is charged afterwards/u,
        /in cryptocurrency only/u,
        /Payment: in cryptocurrency only, on the page of the provider OxaPay/u,
        /An amount received that is too low, or arrives after the payment page has expired, does not activate the plan: write to us \(Contact page\) with the order number/u,
        /The price is set in euros; the payment page converts it into the cryptocurrency you choose, at the current rate/u,
        /OxaPay's fees are paid by us; the network fees of the transaction, which your wallet adds when sending, are paid by you/u,
        /Apart from the legal guarantee, a period that has started is not refunded\./u,
        /Legal guarantee of conformity: for the whole length of the plan/u,
        /^Seller: Shhgone's publisher, a sole trader \(see the legal notice\)\. To write to us: Contact page\./mu,
        /“Download the sales receipt”/u,
        /The same price for everyone: your country is neither asked for nor kept/u,
      ])
        expect(e).toMatch(re);
      // Plus de « aucun remboursement possible » ni de « sans frais cachés ».
      for (const lang of ["fr", "en"] as const)
        expect(texte("conditions", lang, comptes) + texte("confidentialite", lang, comptes)).not.toMatch(/aucun remboursement possible|no refund is possible|frais cachés|hidden fees/iu);
      // Décision du propriétaire (2 décembre) : aucune mention de TVA sur les pages (la note de
      // vente, document remis après l'achat, garde la mention légale de la franchise).
      for (const lang of ["fr", "en"] as const)
        for (const nom of PAGES) expect(pageTexte(infoPage(nom, lang, comptes)), `${nom} ${lang}`).not.toMatch(/\bTVA\b|\bVAT\b|293 B/u);
      // D42-56 : ni section ni formulaire de rétractation, ni « micro-entreprise », sur aucune page ;
      // seule la phrase de renonciation des conditions parle de rétractation.
      for (const lang of ["fr", "en"] as const)
        for (const nom of PAGES) {
          const p = infoPage(nom, lang, comptes);
          const t = pageTexte(p).replace(/Avant de payer, la page Offres[^.]*\.|Before you pay, the Plans page[^.]*\./gu, "");
          expect(t, `${nom} ${lang}`).not.toMatch(/rétract|withdraw|R221-1|micro-entreprise|micro-enterprise/iu);
          expect(p.blocks.some((b) => b.id === "retractation"), `${nom} ${lang}`).toBe(false);
        }
      // D42-45 : plus de vente réservée à l'Union européenne, de TVA du pays de l'acheteur ni de pays déclaré.
      for (const lang of ["fr", "en"] as const)
        for (const page of ["conditions", "confidentialite"] as const)
          expect(texte(page, lang, comptes)).not.toMatch(/Union européenne seulement|live in the European Union|TVA de votre pays|your country's VAT|pays que vous déclarez|country you declare|pays déclaré|page sécurisée du prestataire|provider's secure page/iu);
      // D42-53 : franchise en base de TVA ; plus de prix TTC ni de TVA française.
      for (const lang of ["fr", "en"] as const) expect(texte("conditions", lang, comptes)).not.toMatch(/TTC|TVA française|including VAT|French VAT if/u);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Nous ne vous demandons pas votre pays\./u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/We do not ask for your country\./u);
    }
    // Case d'achat (D42-56 : exécution immédiate et renonciation expresse), texte exact ; seule
    // mention de la rétractation et de la renonciation ; plus de « sans frais cachés » sur la page Offres.
    expect(fr["offers.waiver"]).toBe("Je demande que l'offre commence dès le paiement et je renonce expressément à mon droit de rétractation.");
    expect(en["offers.waiver"]).toBe("I ask for the plan to start as soon as I pay and I expressly waive my right of withdrawal.");
    for (const d of [fr, en] as Record<string, string>[])
      for (const k of Object.keys(d).filter((k) => k.startsWith("offers.") && k !== "offers.waiver")) expect(d[k], k).not.toMatch(/rétract|withdraw|renonc|waive|micro-entreprise|micro-enterprise/iu);
    for (const d of [fr, en] as Record<string, string>[]) for (const [k, v] of Object.entries(d)) if (k !== "offers.waiver") expect(v, k).not.toMatch(/renonce|waive|frais cachés|hidden fees/iu);
    // Libellés cités : ceux de l'interface.
    expect([fr["offers.ret.note"], fr["offers.title"]]).toEqual(["Télécharger la note de vente", "Offres"]);
    expect([en["offers.ret.note"], en["offers.title"]]).toEqual(["Download the sales receipt", "Plans"]);
    // D42-44, D42-52, D42-54 : plus de carte, d'ancien prestataire (Stripe, PayPal, NOWPayments,
    // BTCPay Server), d'abonnement ni de renouvellement, sur aucune page, dans aucune langue (seule
    // mention permise : « ce n'est pas un abonnement », « no automatic renewal »).
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true])
        for (const nom of PAGES) {
          const t = pageTexte(infoPage(nom, lang, comptes));
          expect(t, `${nom} ${lang}`).not.toMatch(/Stripe|PayPal|NOWPayments|BTCPay|carte bancaire|bank card|prélèvement automatique|Arrêter le renouvellement|Stop renewal|Arrêter l'abonnement|Stop subscription/iu);
          expect(t.replace(/Ce n'est pas un abonnement|It is not a subscription|no automatic renewal/gu, ""), `${nom} ${lang}`).not.toMatch(/abonnement|subscription|renouvellement de l'offre|se renouvelle|renews/iu);
        }
  });

  test("Conditions : aucune coordonnée ni nom d'hébergeur (ui-e2e/pages.spec.ts), aucune case à compléter", () => {
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true]) expect(texte("conditions", lang, comptes)).not.toMatch(/@|SAS|SARL|OVH|Hetzner|Scaleway|COMPLÉTER|TO BE COMPLETED/u);
  });

  test("Confidentialité : durées du paiement lues dans service.go, sauvegardes, CNIL", () => {
    expect(service).toMatch(/gardeAttente = 7 \* jourS/u);
    expect(service).toMatch(/gardeLitiges = 180 \* jourS/u);
    expect(service).toMatch(/gardePass {4}= 31 \* jourS/u);
    for (const comptes of [false, true]) {
      expect(bloc("confidentialite", "fr", "bases", comptes)).toMatch(/Commande non payée : 7 jours ; commande payée : 180 jours après la fin de l'offre ; code du pass : 31 jours après la fin de l'offre ; pièces comptables : 10 ans\./u);
      expect(bloc("confidentialite", "fr", "bases", comptes)).toMatch(/Copies de sécurité des comptes et des paiements[^\n]*30 jours au plus/u);
      expect(bloc("confidentialite", "en", "bases", comptes)).toMatch(/180 days after the plan ends/u);
      for (const lang of ["fr", "en"] as const) {
        expect(texte("confidentialite", lang, comptes)).toMatch(/cnil\.fr/u);
        expect(texte("confidentialite", lang, comptes)).not.toContain("@");
      }
    }
  });
  test("Mentions légales : éditeur EI, directeur de la publication, hébergeur OVH, bandeau retiré", () => {
    for (const lang of ["fr", "en"] as const) {
      expect(infoPage("mentions", lang).draft).toBeFalsy();
      const t = texte("mentions", lang, true);
      expect(t).not.toMatch(/article 1-1, II|non professionnel|non-professional|ne publie pas son identité|does not publish their identity/u);
      expect(t).toContain("contact@shhgone.com");
      expect(t).toMatch(/OVH SAS/u);
      expect(t).not.toMatch(/Strasbourg/u);
    }
    const f = infoPage("mentions", "fr").blocks.find((b) => b.id === "editeur")!.list!;
    expect(f).toEqual([
      "Shhgone est édité par un entrepreneur individuel (EI).",
      "Contact : contact@shhgone.com (en français ou en anglais).",
      "Directeur de la publication : l'éditeur.",
    ]);
    expect(infoPage("mentions", "en").blocks.find((b) => b.id === "editeur")!.list!).toEqual([
      "Shhgone is published by a sole trader (entrepreneur individuel, EI).",
      "Contact: contact@shhgone.com (in French or English).",
      "Publication director: the publisher.",
    ]);
    for (const lang of ["fr", "en"] as const) {
      const h = infoPage("mentions", lang).blocks.find((b) => b.h === (lang === "fr" ? "Hébergeur" : "Host"))!.list!.join("\n");
      expect(h).toMatch(lang === "fr" ? /^Serveur dédié en France\. Le nom de domaine/mu : /^Dedicated server in France\. The domain name/mu);
    }
  });
});

// Page Contact (25 novembre, demande du propriétaire) : l'adresse de contact n'est écrite que sur
// Contact et sur les Mentions légales (obligation légale) ; aucune autre page ne porte d'adresse.
describe("page Contact et adresses e-mail", () => {
  test("une adresse e-mail seulement sur Contact (bloc « mail ») et Mentions légales, jamais ailleurs", () => {
    expect(CONTACT_EMAIL).toBe("contact@shhgone.com");
    for (const comptes of [false, true])
      for (const lang of ["fr", "en"] as const)
        for (const nom of PAGES) {
          const p = infoPage(nom, lang, comptes);
          const texte = pageTexte(p);
          const mails = p.blocks.filter((b) => b.mail);
          if (nom === "contact") {
            expect(mails.map((b) => b.id), `${nom} ${lang}`).toEqual(["adresse"]);
            expect(texte).not.toContain("@"); // l'adresse vient de CONTACT_EMAIL, rendue par InfoPage
          } else {
            expect(mails, `${nom} ${lang}`).toEqual([]);
            if (nom !== "mentions") expect(texte, `${nom} ${lang}`).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+|mailto/u);
            else expect(texte.match(/[\w.+-]+@[\w.-]+/gu)?.every((m) => m === CONTACT_EMAIL)).toBe(true);
          }
        }
  });

  test("contenu : pour quoi écrire, ce qu'il ne faut jamais envoyer, langues ; ni adresse postale ni délai promis", () => {
    const f = pageTexte(infoPage("contact", "fr", false));
    for (const re of [/En français ou en anglais/u, /Signaler un abus/u, /autorités[^.]*demandes de retrait/u, /RGPD/u, /CNIL/u, /faille/u, /Le lien complet d'un partage, avec son mot de passe s'il en a un/u, /Seule exception, un signalement d'abus par écrit/u, /hébergée par OVH/u])
      expect(f).toMatch(re);
    const e = pageTexte(infoPage("contact", "en", false));
    for (const re of [/In French or English/u, /Report abuse/u, /removal requests/u, /GDPR/u, /flaw/u, /The full link of a share, with its password if it has one/u, /The only exception is a written abuse report/u]) expect(e).toMatch(re);
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true]) {
        const t = pageTexte(infoPage("contact", lang, comptes));
        expect(t).not.toMatch(/\b\d{5}\b|rue |street|BP \d|cedex|\d+\s?(h|heures?|hours?|jours?|days?)\b|sous \d|within \d|délai|promptly|rapidement/iu);
      }
    expect(infoPage("contact", "fr").blocks.find((b) => b.id === "pourquoi")?.link?.path).toBe("/report");
    // Avec le compte : la clé de récupération ne s'envoie jamais non plus.
    expect(pageTexte(infoPage("contact", "fr", true))).toMatch(/jamais un mot de passe ni votre clé de récupération/u);
    expect(pageTexte(infoPage("contact", "fr", false))).not.toMatch(/clé de récupération/u);
    // Plus rien à arrêter après la perte du compte (D42-44 : paiement unique, jamais reconduit).
    for (const lang of ["fr", "en"] as const) for (const comptes of [false, true]) expect(pageTexte(infoPage("contact", lang, comptes))).not.toMatch(/abonnement|subscription|reçu de paiement|payment receipt/iu);
  });

  test("les autres pages renvoient vers la page Contact, plus vers « le contact des mentions légales »", () => {
    for (const comptes of [false, true])
      for (const lang of ["fr", "en"] as const) for (const nom of PAGES) expect(pageTexte(infoPage(nom, lang, comptes))).not.toMatch(/contact des mentions légales|contact in the legal notice|adresse est dans les mentions|address is in the legal notice/u);
    for (const [k, v] of Object.entries({ ...fr, ...en })) expect(v, k).not.toMatch(/contact des mentions légales|contact in the legal notice/u);
    expect(infoPage("mentions", "fr").blocks.some((b) => b.link?.path === "/contact")).toBe(true);
    expect(infoPage("confidentialite", "en", true).blocks.some((b) => b.link?.path === "/contact")).toBe(true);
  });
});

// Revue juridique du 1er décembre 2026 : information du RGPD (art. 13), salons gardés sur disque,
// stockage sur l'appareil sans consentement (loi Informatique et Libertés, art. 82), signalement
// depuis un salon, objet élargi aux salons. Durées lues dans le code.
describe("revue juridique : Confidentialité (RGPD art. 13), Conditions, Signaler", () => {
  const bloc = (name: InfoName, lang: "fr" | "en", id: string, comptes: boolean) => {
    const b = infoPage(name, lang, comptes).blocks.find((x) => x.id === id);
    return b ? [b.h, ...(b.p ?? []), ...(b.list ?? [])].join("\n") : "";
  };
  const lire = (chemin: string) => readFileSync(fileURLToPath(new URL(`../../../../${chemin}`, import.meta.url)), "utf8");

  test("durées et règles citées : lues dans le code serveur", () => {
    // Bannissement définitif (D42-60) : aucune échéance dans le code, compte effacé, levée à la main.
    expect(lire("server/internal/compte/bannir.go")).not.toMatch(/jusqu_jour|dureesBan/u);
    expect(lire("server/internal/compte/bannir.go")).toMatch(/s\.effacerTx\(tx, h\)/u);
    expect(lire("server/internal/compte/effacement.go")).toMatch(/DELETE FROM comptes WHERE h=\?/u);
    // Copies de sécurité : un compte supprimé n'en revient jamais (D42-114) : noté pour la restauration.
    expect(lire("server/internal/compte/effacement.go")).toMatch(/func \(s \*Service\) noter/u);
    expect(lire("server/internal/compte/bannir.go")).toMatch(/func \(s \*Service\) LeverBan/u);
    expect(lire("server/internal/compte/effacement.go")).toMatch(/début du 14e mois/u);
    expect(lire("server/internal/salon/essais.go")).toMatch(/BlocageEssais\s+= 24 \* time\.Hour/u);
    expect(lire("server/internal/paiement/oxapay.go")).toMatch(/oxapayDuree = 60\b/u);
    // Frais d'OxaPay à notre charge, aucune tolérance de paiement insuffisant (ordre des champs du corps).
    expect(lire("server/internal/paiement/oxapay.go")).toMatch(/\{json\.Number\(euros\(d\.Montant\)\), "EUR", oxapayDuree, 0, 0, false,/u);
    // Salons : un message n'est jamais gardé plus de 24 h, lu ou non ; durée d'un salon 24 h en
    // gratuit, 7 jours au plus (Pro), décision du propriétaire du 6 décembre.
    expect(lire("server/internal/salon/effacement.go")).toMatch(/const VieMessageMax = 24 \* time\.Hour/u);
    expect(lire("server/internal/salon/effacement.go")).toMatch(/DureeSalonGratuitHeures = 24\b/u);
    expect(lire("server/internal/salon/effacement.go")).toMatch(/DureeSalonMaxHeures\s+= 7 \* 24\b/u);
    // Salons jamais sauvegardés.
    expect(lire("deploy/sauvegarder.sh")).toMatch(/Rien d'autre n'est sauvegardé : ni shares\.db, ni partages, ni salons/u);
  });

  test("Confidentialité : RGPD art. 13 (données, finalités et bases, durées, destinataires, transferts, droits, CNIL), avec et sans compte", () => {
    for (const comptes of [false, true]) {
      const ids = infoPage("confidentialite", "fr", comptes).blocks.map((b) => b.id);
      expect(ids).toEqual(expect.arrayContaining(["donnees", "responsable", "bases", "destinataires", "transferts", "droits"]));
      expect(infoPage("confidentialite", "en", comptes).blocks.map((b) => b.id)).toEqual(ids);
      expect(bloc("confidentialite", "fr", "responsable", comptes)).toMatch(/L'éditeur de Shhgone, entrepreneur individuel \(voir les mentions légales\)\. Pas de délégué à la protection des données/u);
      expect(infoPage("confidentialite", "fr", comptes).blocks.find((b) => b.id === "responsable")?.link?.path).toBe("/legal");
      const bases = bloc("confidentialite", "fr", "bases", comptes);
      for (const re of [
        /Partages, discussions et appels : l'exécution du service \(article 6\.1\.b\)/u,
        /un message de discussion, 24 heures au plus/u,
        /Protection contre les abus : notre intérêt légitime \(article 6\.1\.f\) ; en mémoire seulement, 48 heures au plus\./u,
        /services numériques, article 16 ; RGPD, article 6\.1\.c/u,
        /Offres payantes : l'exécution de la vente \(article 6\.1\.b\) et nos obligations comptables \(article 6\.1\.c\)/u,
        /Messages que vous nous écrivez[^\n]*le temps de la demande/u,
      ])
        expect(bases).toMatch(re);
      const dest = bloc("confidentialite", "fr", "destinataires", comptes);
      for (const re of [/notre hébergeur, en France/u, /copies de sécurité chiffrées, dans l'Union européenne, qui ne peut pas les lire/u, /OxaPay/u, /autorités, seulement sur demande légale/u]) expect(dest).toMatch(re);
      expect(bloc("confidentialite", "fr", "transferts", comptes)).toMatch(/Aucun, sauf pour le paiement : OxaPay peut traiter des données hors de l'Union européenne\./u);
      const droits = bloc("confidentialite", "fr", "droits", comptes);
      for (const re of [/^Sans compte, et hors d'un achat ou d'un message que vous nous écrivez, nous ne gardons rien/mu, /accès[^\n]*rectification[^\n]*effacement[^\n]*limitation[^\n]*portabilité[^\n]*vous opposer[^\n]*après votre décès/u, /sous un mois/u, /3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07/u]) expect(droits).toMatch(re);
      expect(bloc("confidentialite", "en", "droits", comptes)).toMatch(/within one month/u);
      for (const lang of ["fr", "en"] as const) expect(texte("confidentialite", lang, comptes)).not.toMatch(/^(Nous ne gardons rien|Sans compte, nous ne gardons rien|We keep nothing|Without an account, we keep nothing)/mu);
    }
    const b = bloc("confidentialite", "fr", "bases", true);
    expect(b).toMatch(/Compte : l'exécution du service \(article 6\.1\.b\)\. Jusqu'à sa suppression, ou effacé au plus tard au début du 14e mois sans connexion/u);
    expect(b).toMatch(/Bannissements :[^\n]*\(article 6\.1\.f\)\. Gardés tant que le bannissement n'est pas levé\./u);
    expect(bloc("confidentialite", "en", "bases", true)).toMatch(/Kept as long as the ban is not lifted\./u);
    for (const lang of ["fr", "en"] as const)
      for (const nom of ["confidentialite", "conditions"] as const)
        expect(texte(nom, lang, true)).not.toMatch(/30 jours, 1 an|3 ans \(par défaut\)|jusqu'à 5 ans|30 days, 1 year|3 years \(by default\)|up to 5 years/u);
    expect(bloc("conditions", "fr", "compte", true)).toMatch(/Le bannissement est définitif : ses discussions sont fermées et effacées, le compte est supprimé, et l'offre payante \(Plus ou Pro\) rattachée à ce compte est perdue, sans remboursement/u);
    expect(bloc("conditions", "en", "compte", true)).toMatch(/A ban is permanent: its chats are closed and erased, the account is deleted, and the paid plan \(Plus or Pro\) tied to that account is lost, with no refund/u);
    expect(bloc("conditions", "fr", "compte", true)).toMatch(/Supprimer votre compte arrête aussi l'offre payante \(Plus ou Pro\) rattachée au compte : elle est perdue, sans remboursement/u);
    expect(bloc("conditions", "fr", "vente", true)).toMatch(/Compte supprimé ou banni : [^\n]*l'offre est perdue, sans remboursement/u);
    expect(bloc("conditions", "fr", "vente", false)).not.toMatch(/banni/u);
    for (const lang of ["fr", "en"] as const) expect(texte("conditions", lang, true)).not.toMatch(/recours|appeal/iu);
    // D42-61, D42-65 : offre rattachée au compte dès la commande ; ce que le serveur peut en déduire est dit.
    expect(texte("confidentialite", "fr", true)).toMatch(/Une offre payante s'achète avec un compte et lui est reliée : nous savons donc quelle offre votre compte a achetée, et quand/u);
    expect(texte("confidentialite", "en", true)).toMatch(/A paid plan is bought with an account and linked to it: we therefore know which plan your account bought, and when/u);
    for (const c of [true, false]) {
      expect(texte("conditions", "fr", c)).not.toMatch(/ne vit que sur cet appareil/u);
      expect(texte("conditions", "fr", c)).toMatch(/Une offre s'achète avec un compte/u);
      expect(texte("conditions", "en", c)).toMatch(/A plan is bought with an account/u);
    }
    expect(texte("confidentialite", "fr", true)).not.toMatch(/Rester connecté/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/vous restez connecté jusqu'à « Se déconnecter »/u);
    expect(bloc("confidentialite", "fr", "droits", true)).toMatch(/Avec un compte : la page Compte montre ce que nous gardons/u);
  });
  test("Confidentialité : salons (chiffrés de bout en bout, message 24 h au plus) ; stockage sur l'appareil sans consentement", () => {
    for (const comptes of [false, true]) {
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Discussions : les messages et fichiers chiffrés de bout en bout, illisibles pour nous/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/Chats: the end-to-end encrypted messages and files, unreadable to us/u);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Aucun cookie de notre part[^\n]*stockage du navigateur[^\n]*sert seulement au service[^\n]*article 82/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/No cookies of ours[^\n]*browser storage[^\n]*only serves the service[^\n]*article 82/u);
    }
  });
  test("Conditions de vente (campagne d'essais du 6 décembre) : limite du jour (n° 3), pass rattaché pour toujours (n° 14), compte perdu (n° 34)", () => {
    for (const comptes of [false, true]) {
      expect(texte("conditions", "fr", comptes)).toContain("Limite du jour : au plus 15\u00a0Go (Plus) ou 30\u00a0Go (Pro) par jour, pris sur les Go du mois ; de nouveau à minuit (heure de Paris).");
      expect(texte("conditions", "en", comptes)).toContain("Daily limit: at most 15\u00a0GB (Plus) or 30\u00a0GB (Pro) per day");
      expect(texte("conditions", "fr", comptes)).toContain("elle ne peut pas passer à un autre compte");
      expect(texte("conditions", "fr", comptes)).toContain("Sans passkey ni clé de récupération, le compte et son offre sont perdus");
      expect(texte("conditions", "en", comptes)).toContain("Without a passkey or recovery key, the account and its plan are lost");
    }
  });

  test("Conditions : date, objet élargi aux salons ; aucune plateforme RLL", () => {
    expect(infoPage("conditions", "fr").lede).toMatch(/Mise à jour le 6 décembre 2026\.$/u);
    expect(infoPage("conditions", "en").lede).toMatch(/Updated on 6 December 2026\.$/u);
    // OFFRES-20 (campagne d'essais du 6 décembre) : les chiffres des conditions de vente (PAID)
    // sont liés à leur date. Si ce test casse, PAID a changé : changez CONDITIONS_MAJ (content.ts)
    // à la date du changement, puis recopiez ici les nouveaux chiffres et la nouvelle date.
    expect({ date: CONDITIONS_MAJ.fr, paid: JSON.stringify(PAID) }).toEqual({
      date: "6 décembre 2026",
      paid: JSON.stringify({
        plus: { bytes: 10 * 1024 ** 3, ttlDays: [2, 3], goMois: 150, month: 10, year: 100 },
        pro: { bytes: 20 * 1024 ** 3, ttlDays: [2, 3, 7], goMois: 300, month: 25, year: 250 },
      }),
    });
    expect(texte("conditions", "fr", false)).toMatch(/échanger dans des discussions temporaires \(texte, voix, vidéo\), chiffrées/u);
    expect(texte("conditions", "en", false)).toMatch(/talk in temporary chats \(text, voice, video\)/u);
    // D42-77 : suppression par l'éditeur d'un contenu signalé non conforme, visiteur informé (le
    // message exact du site), empreinte et date gardées 30 jours (conditions et confidentialité).
    for (const comptes of [false, true]) {
      expect(texte("conditions", "fr", comptes)).toContain(`la personne qui ouvre ensuite son lien en est informée : « ${fr["moderated.hint"]} »`);
      expect(texte("conditions", "en", comptes)).toContain(`whoever opens its link afterwards is told: “${en["moderated.hint"]}”`);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Partage ou discussion supprimé avant sa fin[^\n]*30 jours au plus/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/A share or chat deleted before its end[^\n]*30 days at most/u);
    }
    // Aucune mention de la plateforme européenne de règlement en ligne des litiges (supprimée).
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true]) for (const nom of PAGES) expect(pageTexte(infoPage(nom, lang, comptes))).not.toMatch(/\bRLL\b|\bODR\b|ec\.europa\.eu\/consumers\/odr|règlement en ligne des litiges|online dispute resolution/iu);
  });

  test("Signaler un abus : depuis un salon (« Signaler cette discussion », puis « Quitter et signaler ») ; avec le compte, bannir le créateur", () => {
    expect(fr["report.room.confirm"]).toBe("Quitter et signaler");
    expect(fr["salon.report.open"]).toBe("Signaler cette discussion");
    const f = bloc("signaler", "fr", "salon", false);
    expect(f).toMatch(/choisissez « Signaler cette discussion », dites ce qui se passe, puis « Quitter et signaler » : vous quittez la discussion, et nous comptons ce signalement pour cette discussion, sans rien qui vous identifie/u);
    // « tout de suite » : alerte dès qu'un salon est signalé (signalements, 5 décembre, campagne d'essais).
    expect(f).toMatch(/lien d'invitation de la discussion : nous pouvons fermer la discussion tout de suite\.$/u);
    expect(bloc("signaler", "fr", "salon", true)).toMatch(/nous pouvons fermer la discussion et bannir le compte qui l'a créée\./u);
    expect(bloc("signaler", "en", "salon", false)).toMatch(/choose “Report this chat”, say what is happening, then “Leave and report”/u);
    expect(bloc("signaler", "en", "salon", true)).toMatch(/ban the account that created it/u);
  });
});

// Emplacements à compléter : retirés de toutes les pages et de tout texte affiché (décision du
// propriétaire, 2 décembre 2026) ; les phrases se passent de l'information manquante. Note de vente
// aussi depuis le 3 décembre (D42-98). deploy/commun.sh refuse toujours la vente réelle s'il en revient un.
describe("emplacements à compléter : aucun dans les pages, les textes affichés ni la note de vente", () => {
  // Toute forme entre crochets, quelle que soit la casse : « [À COMPLÉTER », « [a completer »,
  // « [TO BE COMPLETED », « [to be appointed », « [à désigner », « [à vérifier », « [to be checked »…
  const EMPLACEMENT = /\[\s*(?:[àa]\s+(?:compl[ée]ter|d[ée]signer|v[ée]rifier|remplir|pr[ée]ciser|confirmer)|to\s+be\s+(?:completed|appointed|checked|confirmed|filled|defined)|todo|tbd)(?![\p{L}])[^\]]*\]/giu;
  const textesAffiches = () => {
    const out: string[] = [];
    for (const comptes of [false, true]) for (const lang of ["fr", "en"] as const) for (const nom of PAGES) out.push(pageTexte(infoPage(nom, lang, comptes)));
    out.push(...Object.values(fr), ...Object.values(en));
    return out;
  };
  const dans = (textes: string[]) => [...new Set(textes.flatMap((t) => [...t.matchAll(EMPLACEMENT)].map((m) => m[0])))].sort();
  const note = () => JSON.stringify(lignes({ id: "x", offre: "plus", jours: 30, moyen: "crypto", cree: 0, fin: "1970-01-31", maintenant: 0 }));

  test("le motif reconnaît les formes connues (garde-fou du test)", () => {
    for (const f of ["[À COMPLÉTER : nom]", "[à compléter]", "[A COMPLETER: x]", "[TO BE COMPLETED: SIREN number]", "[to be appointed, in the EU]", "[À DÉSIGNER]", "[à désigner, dans l'UE]", "[à vérifier : pays]", "[to be checked: country]"])
      expect(dans([`x ${f} y`])).toEqual([f]);
    expect(dans(["[voir plus haut]", "a [b] c", "[à vérifiera]"])).toEqual([]);
  });

  test("aucun emplacement dans les pages (FR, EN, avec et sans compte) ni dans les textes de l'interface", () => {
    expect(dans(textesAffiches())).toEqual([]);
    for (const lang of ["fr", "en"] as const) expect(infoPage("mentions", lang).draft).toBeFalsy(); // bandeau retiré (2 décembre)
  });

  test("aucun emplacement dans la note de vente (D42-98)", () => {
    expect(dans([note()])).toEqual([]);
  });
});
