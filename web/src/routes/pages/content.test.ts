// Pages d'information : ce qu'elles disent du site et du compte, ce qu'elles ne disent plus de
// l'ancien service, et les règles de rédaction (content.ts). Durées et règles comparées au code.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { en } from "../../i18n/en";
import { fr } from "../../i18n/fr";
import { CONTACT_EMAIL, infoPage, type Block, type InfoName, type InfoPage } from "./content";
import { typo, typoPage } from "./typo";

/** Tout le texte affiché d'une page : sections, parties, commandes, liens, détails techniques. */
const PAGES: readonly InfoName[] = ["securite", "confidentialite", "conditions", "mentions", "signaler", "contact"];
const LANGS = ["fr", "en"] as const;
const blocTexte = (b: Block) => [b.h, ...(b.p ?? []), ...(b.list ?? []), ...(b.code ?? []), ...(b.after ?? []), b.link?.label ?? "", ...(b.sub ?? []).flatMap((s) => [s.h, ...(s.p ?? []), ...(s.list ?? []), ...(s.code ?? []), ...(s.after ?? [])])];
const pageTexte = (p: InfoPage) => [p.title, p.lede, ...p.blocks.flatMap(blocTexte), p.tech?.h ?? "", ...(p.tech?.p ?? []), ...(p.tech?.list ?? [])].join("\n");
const texte = (nom: InfoName, lang: "fr" | "en") => pageTexte(infoPage(nom, lang));
const bloc = (nom: InfoName, lang: "fr" | "en", id: string) => {
  const b = infoPage(nom, lang).blocks.find((x) => x.id === id);
  return b ? [b.h, ...(b.p ?? []), ...(b.list ?? [])].join("\n") : "";
};
const lire = (chemin: string) => readFileSync(fileURLToPath(new URL(`../../../../${chemin}`, import.meta.url)), "utf8");
/** Dictionnaires et pages, dans les deux langues : [où, texte]. */
const partout = (): [string, string][] => [
  ...PAGES.flatMap((nom) => LANGS.map((l): [string, string] => [`${nom} ${l}`, texte(nom, l)])),
  ...[fr, en].flatMap((d) => Object.entries(d) as [string, string][]),
];

describe("règles de rédaction, sur toutes les pages et tous les textes affichés", () => {
  test("ni « 100 % », ni « ni e-mail », ni jeton (la commande de vérification garde l'adresse de l'émetteur de GitHub)", () => {
    for (const [ou, t] of partout()) {
      expect(t, ou).not.toMatch(/100\s?%/u);
      expect(t, ou).not.toMatch(/\bni e-mail\b|\bno e-?mail\b/iu);
      expect(t.replace("https://token.actions.githubusercontent.com", ""), ou).not.toMatch(/\bjetons?\b|\btokens?\b/iu);
    }
  });

  // Retrait de l'ancien service (30 décembre 2026) : partages, discussions du site, offres, vente.
  // Seule la page « Ce service est arrêté » les nomme, pour dire qu'ils n'existent plus.
  test("aucune page ne décrit l'ancien service, ne vend ni ne promet rien", () => {
    const ancien = /\bpartages?\b|\bdiscussions?\b|\bsalons?\b|\boffres?\b|\babonnement|remboursement|rétractation|paiement|\bTVA\b|\bshares?\b|\bchats?\b|\brooms?\b|\bplans?\b|subscription|refund|payment|\bVAT\b/iu;
    for (const nom of PAGES)
      for (const l of LANGS) {
        // « share content you have no right to share » : l'usage interdit, pas la fonction.
        const t = texte(nom, l).replace("share content you have no right to share", "");
        const m = ancien.exec(t);
        expect(m && t.slice(Math.max(0, m.index - 60), m.index + 40), `${nom} ${l}`).toBeNull();
        expect(t, `${nom} ${l}`).not.toMatch(/bientôt|prochainement|\bsoon\b/iu);
      }
  });

  // Décision du propriétaire du 9 décembre : Sécurité et Confidentialité au minimum légal, sans
  // réglage du chiffrement ni mécanisme interne.
  test("Sécurité et Confidentialité : aucun détail technique de sécurité ; la vérification seule en bas de page", () => {
    for (const l of LANGS) {
      for (const nom of ["securite", "confidentialite"] as const)
        expect(texte(nom, l), `${nom} ${l}`).not.toMatch(/Argon2|HKDF|AES|HMAC|minuit|midnight|volume chiffré|encrypted volume|MLS|X25519|ML-KEM|Ed25519|DTLS|SRTP|Privacy Pass|IndexedDB|Content-Security-Policy|\/64|IPv4/u);
      expect(infoPage("securite", l).tech!.list!.join("\n")).toMatch(/cosign/u);
    }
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

});

describe("Confidentialité (RGPD art. 13)", () => {
  test("données, finalités et bases, durées, destinataires, transferts, droits, CNIL ; mêmes sections dans les deux langues", () => {
    const ids = infoPage("confidentialite", "fr").blocks.map((b) => b.id);
    expect(ids).toEqual(expect.arrayContaining(["donnees", "compte", "appareil", "bases", "destinataires", "transferts", "responsable", "droits"]));
    expect(infoPage("confidentialite", "en").blocks.map((b) => b.id)).toEqual(ids);
    expect(bloc("confidentialite", "fr", "responsable")).toMatch(/L'éditeur de Shhgone, entrepreneur individuel \(voir les mentions légales\)\. Pas de délégué à la protection des données/u);
    expect(infoPage("confidentialite", "fr").blocks.find((b) => b.id === "responsable")?.link?.path).toBe("/legal");
    const bases = bloc("confidentialite", "fr", "bases");
    for (const re of [
      /Compte : l'exécution du service \(article 6\.1\.b\)\. Jusqu'à sa suppression, ou effacé entre 13 et 14 mois après la dernière connexion/u,
      /Bannissements :[^\n]*\(article 6\.1\.f\)\. Gardés tant que le bannissement n'est pas levé\./u,
      /Protection contre les abus : notre intérêt légitime \(article 6\.1\.f\) ; en mémoire seulement, 48 heures au plus\./u,
      /services numériques, article 16 ; RGPD, article 6\.1\.c/u,
      /Copies de sécurité des comptes[^\n]*30 jours au plus/u,
      /Messages que vous nous écrivez[^\n]*le temps de la demande/u,
    ])
      expect(bases).toMatch(re);
    const dest = bloc("confidentialite", "fr", "destinataires");
    for (const re of [/notre hébergeur, en France/u, /copies de sécurité chiffrées, dans l'Union européenne, qui ne peut pas les lire/u, /autorités, seulement sur demande légale/u]) expect(dest).toMatch(re);
    expect(bloc("confidentialite", "fr", "transferts")).toMatch(/Aucun\./u);
    const droits = bloc("confidentialite", "fr", "droits");
    for (const re of [/^Sans compte, et hors d'un message que vous nous écrivez, nous ne gardons rien/mu, /accès[^\n]*rectification[^\n]*effacement[^\n]*limitation[^\n]*portabilité[^\n]*vous opposer[^\n]*après votre décès/u, /sous un mois/u, /3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07/u]) expect(droits).toMatch(re);
    expect(bloc("confidentialite", "en", "droits")).toMatch(/within one month/u);
  });

  test("cookies et stockage de l'appareil : aucun cookie, aucun consentement à demander", () => {
    expect(texte("confidentialite", "fr")).toMatch(/Aucun cookie de notre part[^\n]*stockage du navigateur[^\n]*sert seulement au service[^\n]*article 82/u);
    expect(texte("confidentialite", "en")).toMatch(/No cookies of ours[^\n]*browser storage[^\n]*only serves the service[^\n]*article 82/u);
    expect(bloc("confidentialite", "fr", "appareil")).toMatch(/« Se déconnecter », qui efface ce que le compte garde sur l'appareil, sauf la clé/u);
  });

  test("ce que garde le compte par passkey", () => {
    const f = bloc("confidentialite", "fr", "compte");
    for (const re of [/sans e-mail ni mot de passe/u, /clé publique/u, /données pseudonymes, mais personnelles/u, /clé de récupération/u, /le service ne peut pas les lire/u, /Apple, Google ou votre gestionnaire de mots de passe/u, /au jour/u, /au mois/u, /Bannissement/u, /30 jours au plus/u]) expect(f).toMatch(re);
    const e = bloc("confidentialite", "en", "compte");
    for (const re of [/neither email nor password/u, /public key/u, /pseudonymous data/u, /recovery key/u, /the service cannot read them/u, /Apple, Google or your password manager/u, /30 days at most/u]) expect(e).toMatch(re);
  });

  test("durées et règles citées : lues dans le code serveur", () => {
    expect(lire("server/internal/compte/bannir.go")).toMatch(/const BlocageJours = 7\n/u);
    expect(lire("server/internal/compte/bannir.go")).toMatch(/func \(s \*Service\) LeverBan/u);
    expect(lire("server/internal/compte/effacement.go")).toMatch(/const moisInactif = 14\n/u);
    expect(lire("server/internal/compte/effacement.go")).toMatch(/DELETE FROM comptes WHERE h=\?/u);
    // Copies de sécurité : un compte supprimé n'en revient jamais (D42-114) : noté pour la restauration.
    expect(lire("server/internal/compte/effacement.go")).toMatch(/func \(s \*Service\) noter/u);
  });
});

describe("Conditions et Sécurité", () => {
  test("compte : 15 ans, perte sans récupération, bannissement décidé par une personne et contestable", () => {
    const f = bloc("conditions", "fr", "compte");
    for (const re of [/au moins 15 ans/u, /Sans passkey ni clé de récupération, le compte ne peut pas être récupéré/u, /peut être banni ; c'est toujours une personne qui le décide\. Le compte est bloqué tout de suite, puis effacé après 7 jours/u, /Pour contester un bannissement, écrivez-nous \(page Contact\) avec son numéro[^\n]*Levé dans les 7 jours, le compte est rendu/u, /entre 13 et 14 mois/u]) expect(f).toMatch(re);
    const e = bloc("conditions", "en", "compte");
    for (const re of [/at least 15/u, /a person always makes that decision/u, /To appeal a ban, write to us \(Contact page\) with its number[^\n]*lifted within the 7 days, the account is given back/u]) expect(e).toMatch(re);
  });
  test("date en tête, dans les deux langues ; aucune coordonnée d'hébergeur ni plateforme RLL (supprimée)", () => {
    expect(infoPage("conditions", "fr").lede).toMatch(/Mise à jour le 30 décembre 2026\.$/u);
    expect(infoPage("conditions", "en").lede).toMatch(/Updated on 30 December 2026\.$/u);
    for (const l of LANGS) {
      expect(texte("conditions", l)).not.toMatch(/@|SAS|SARL|OVH/u);
      for (const nom of PAGES) expect(texte(nom, l)).not.toMatch(/\bRLL\b|\bODR\b|règlement en ligne des litiges|online dispute resolution/iu);
    }
  });
  test("Sécurité : ce que le compte ne protège pas", () => {
    expect(bloc("securite", "fr", "compte")).toMatch(/Votre clé de récupération est la clé du compte : qui la lit peut prendre le compte/u);
    expect(bloc("securite", "en", "compte")).toMatch(/What the account does not protect/u);
  });
});

// « Vérifier cette version » (spec §28.4, §28.8 C1 et C7) : section de la page Sécurité (25
// novembre, demande du propriétaire), même contenu que l'ancienne page « /verify ».
describe("section « Vérifier cette version » de la page Sécurité", () => {
  const section = (lang: "fr" | "en") => infoPage("securite", lang).blocks.find((b) => b.id === "verifier")!;
  const sub = (lang: "fr" | "en", id: string) => section(lang).sub!.find((s) => s.id === id)!;
  const textes = (lang: "fr" | "en") => {
    const p = infoPage("securite", lang);
    return [...blocTexte(section(lang)), ...(p.tech?.list ?? [])].join("\n");
  };

  test("titre exact, dernière section ; ses parties dans l'ordre", () => {
    expect(section("fr").h).toBe("Vérifier cette version");
    expect(section("en").h).toBe("Verify this version");
    for (const lang of ["fr", "en"] as const) expect(infoPage("securite", lang).blocks.at(-1)?.id).toBe("verifier");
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

  test("limites honnêtes : victime ciblée, contrôle automatique compris ; en-têtes ; jamais « 100 % »", () => {
    expect(textes("fr")).toMatch(/code piégé à une seule personne[^.]*contrôle automatique compris/u);
    expect(textes("fr")).toMatch(/en-têtes du serveur\) ne sont pas vérifiés/u);
    expect(textes("en")).toMatch(/tampered code to a single person[^.]*automatic check included/u);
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

describe("Mentions légales et Contact", () => {
  test("Mentions légales : éditeur EI, directeur de la publication, hébergeur OVH, bandeau retiré", () => {
    for (const lang of ["fr", "en"] as const) {
      const t = texte("mentions", lang);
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

  test("une adresse e-mail seulement sur Contact (bloc « mail ») et Mentions légales, jamais ailleurs", () => {
    expect(CONTACT_EMAIL).toBe("contact@shhgone.com");
    for (const l of LANGS)
      for (const nom of PAGES) {
        expect(infoPage(nom, l).blocks.filter((b) => b.mail).map((b) => b.id), `${nom} ${l}`).toEqual(nom === "contact" ? ["adresse"] : []);
        const mails = texte(nom, l).match(/[\w.+-]+@[\w-]+\.[\w.-]+/gu) ?? [];
        if (nom === "mentions") expect(mails.every((m) => m === CONTACT_EMAIL)).toBe(true);
        else expect(mails, `${nom} ${l}`).toEqual([]);
      }
  });

  test("Contact : pour quoi écrire, ce qu'il ne faut jamais envoyer, langues ; ni adresse postale ni délai promis", () => {
    for (const re of [/En français ou en anglais/u, /Signaler un abus/u, /demandes de retrait/u, /RGPD/u, /CNIL/u, /Signaler une faille/u, /Laissez-nous corriger avant de publier/u, /Un mot de passe ou votre clé de récupération/u, /hébergée par OVH/u]) expect(texte("contact", "fr")).toMatch(re);
    for (const re of [/In French or English/u, /Report abuse/u, /removal requests/u, /GDPR/u, /Report a security flaw/u, /Let us fix it before you publish/u, /A password or your account recovery key/u]) expect(texte("contact", "en")).toMatch(re);
    for (const l of LANGS) expect(texte("contact", l)).not.toMatch(/\b\d{5}\b|rue |street|BP \d|cedex|\d+\s?(h|heures?|hours?|jours?|days?)\b|délai|promptly|rapidement/iu);
    expect(infoPage("contact", "fr").blocks.find((b) => b.id === "pourquoi")?.link?.path).toBe("/report");
    for (const nom of ["mentions", "confidentialite", "signaler"] as const) expect(infoPage(nom, "fr").blocks.some((b) => b.link?.path === "/contact"), nom).toBe(true);
  });

  test("Signaler un abus : par écrit, lu par une personne, autorités et urgences", () => {
    for (const re of [/capture d'un contenu d'abus sexuel sur mineur/u, /une personne examine votre signalement/u, /PHAROS/u, /17 ou le 112/u]) expect(texte("signaler", "fr")).toMatch(re);
    expect(texte("signaler", "en")).toMatch(/a person reviews your report/u);
  });
});

// Emplacements à compléter : retirés de toutes les pages et de tout texte affiché (décision du
// propriétaire, 2 décembre 2026) ; les phrases se passent de l'information manquante.
describe("emplacements à compléter : aucun dans les pages ni les textes affichés", () => {
  // Toute forme entre crochets, quelle que soit la casse : « [À COMPLÉTER », « [a completer »,
  // « [TO BE COMPLETED », « [to be appointed », « [à désigner », « [à vérifier », « [to be checked »…
  const EMPLACEMENT = /\[\s*(?:[àa]\s+(?:compl[ée]ter|d[ée]signer|v[ée]rifier|remplir|pr[ée]ciser|confirmer)|to\s+be\s+(?:completed|appointed|checked|confirmed|filled|defined)|todo|tbd)(?![\p{L}])[^\]]*\]/giu;
  const dans = (textes: string[]) => [...new Set(textes.flatMap((t) => [...t.matchAll(EMPLACEMENT)].map((m) => m[0])))].sort();

  test("le motif reconnaît les formes connues (garde-fou du test)", () => {
    for (const f of ["[À COMPLÉTER : nom]", "[à compléter]", "[A COMPLETER: x]", "[TO BE COMPLETED: SIREN number]", "[to be appointed, in the EU]", "[À DÉSIGNER]", "[à désigner, dans l'UE]", "[à vérifier : pays]", "[to be checked: country]"])
      expect(dans([`x ${f} y`])).toEqual([f]);
    expect(dans(["[voir plus haut]", "a [b] c", "[à vérifiera]"])).toEqual([]);
  });

  test("aucun emplacement dans les pages ni dans les textes de l'interface", () => {
    expect(dans(partout().map(([, t]) => t))).toEqual([]);
  });
});
