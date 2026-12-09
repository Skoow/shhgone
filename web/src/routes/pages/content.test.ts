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
  test("bulle du balai d'une photo et confirmation de « Tout nettoyer »", () => {
    for (const k of ["clean.what.photos", "clean.what.all"] as const) {
      expect(fr[k]).toMatch(FR_RE);
      expect(en[k]).toMatch(EN_RE);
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

  test("avec __COMPTES__ : Confidentialité dit ce que garde le compte par passkey (clés publiques pseudonymes, clé de récupération, profil illisible, deux coffres, gestionnaires, salons, catégories, sauvegardes 30 jours, 13 mois)", () => {
    const f = texte("confidentialite", "fr", true);
    for (const re of [
      /Sans compte pour envoyer, recevoir ou rejoindre un salon/u,
      /Pour créer un salon ou acheter une offre, un compte sans e-mail ni mot de passe, par passkey/u,
      /clé publique/u,
      /données pseudonymes/u,
      /restent des données personnelles/u,
      /Votre clé de récupération ne quitte jamais votre appareil/u,
      /Votre pseudo, votre photo et votre offre sont chiffrés sur vos appareils : le service ne peut pas les lire\./u,
      /second coffre/u,
      /Apple, Google ou votre gestionnaire de mots de passe/u,
      /quels salons votre compte a créés/u,
      /jamais quels partages/u,
      /au jour/u,
      /catégorie/u,
      /bannissement/u,
      /copie est effacée après 30 jours/u, // sauvegardes gardées 30 jours (décision du propriétaire, 8 décembre)
      /jusqu'à 30 jours dans ces copies/u,
      /13 mois/u,
      /la page Compte montre ce que nous gardons/u,
    ])
      expect(f).toMatch(re);
    expect(f).not.toMatch(/effacée après 7 jours\. Un compte|jusqu'à 7 jours dans ces copies/u);
    // Le séquestre a disparu (conception §8) : plus rien ne dit que le service peut lire le profil.
    expect(f).not.toMatch(/peut donc les lire|peut lire votre profil|mot de passe oublié|adresse e-mail n'est gardée|fournisseur d'envoi/u);
    const e = texte("confidentialite", "en", true);
    for (const re of [/neither email nor password, using a passkey/u, /public key/u, /pseudonymous data/u, /Your recovery key never leaves your device/u, /the service cannot read them/u, /Apple, Google or your password manager/u, /never which shares/u, /category/u, /erased after 30 days/u, /in these copies for up to 30 days/u, /13 months/u]) expect(e).toMatch(re);
    expect(e).not.toMatch(/can therefore read them|can read your profile|forgotten password|email delivery/u);
    expect(texte("conditions", "fr", true)).toMatch(/au moins 15 ans/u);
    expect(texte("conditions", "fr", true)).toMatch(/Sans passkey ni clé de récupération, le compte ne peut pas être récupéré/u);
    expect(texte("conditions", "en", true)).toMatch(/at least 15/u);
    expect(texte("securite", "fr", true)).toMatch(/Ce que le compte ne protège pas/u);
    expect(texte("securite", "fr", true)).toMatch(/Votre clé de récupération est la clé du compte : qui la lit peut prendre le compte/u);
    expect(texte("securite", "fr", true)).toMatch(/protégée seulement par son verrouillage/u);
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
  test("Confidentialité : cause de la suppression d'un partage (empreinte, cause, jusqu'à l'échéance prévue)", () => {
    for (const comptes of [false, true]) {
      const f = texte("confidentialite", "fr", comptes);
      expect(f).toMatch(/Partage supprimé avant son échéance \(trop de mots de passe faux, son destinataire, des signalements ou son expéditeur\)/u);
      expect(f).toMatch(/une empreinte à sens unique de son code de gestion et la cause de la suppression, rien d'autre/u);
      expect(f).toMatch(/pourquoi son partage a disparu/u);
      // À l'heure exacte de l'échéance (réponses finales du 6 décembre, n° 3), plus « le lendemain ».
      expect(f).toMatch(/Elles sont effacées à l'échéance prévue du partage, à l'heure où il devait expirer\./u);
      expect(f).not.toMatch(/au plus tard le lendemain/u);
      const e = texte("confidentialite", "en", comptes);
      expect(e).toMatch(/A share deleted before its expiry \(too many wrong passwords, its recipient, reports or its sender\)/u);
      expect(e).toMatch(/a one-way hash of its management code and the cause of the deletion, nothing else/u);
      expect(e).toMatch(/why their share disappeared/u);
      expect(e).toMatch(/They are erased at the share's planned expiry, at the time it was due to expire\./u);
      expect(e).not.toMatch(/at the latest the next day/u);
    }
  });

  test("Confidentialité : plus d'historique des téléchargements (D42-33), l'ancien est effacé", () => {
    expect(texte("confidentialite", "fr", false)).toMatch(/Aucun historique des fichiers que vous recevez n'est gardé/u);
    expect(texte("confidentialite", "fr", false)).not.toMatch(/historique des téléchargements est désactivé/u);
    expect(texte("confidentialite", "en", false)).toMatch(/No history of the files you receive is kept/u);
  });

  // 26 novembre (spec §33, D42-30) : « Partages » gardé d'office, ce qui y est (et jamais), la
  // perte sans compte ; aucune liste des liens reçus.
  test("Confidentialité, « Sur votre appareil » : Partages (texte exact, D42-73), jamais le lien d'un partage ni un mot de passe", () => {
    for (const comptes of [false, true]) {
      const fr = infoPage("confidentialite", "fr", comptes).blocks.find((b) => b.h === "Sur votre appareil")!.list!;
      // Décision du propriétaire du 6 décembre (campagne d'essais, n° 18 ; TEXTES-21) : « cet onglet ».
      const partages = fr.find((l) => l.startsWith("Partages : chaque partage"))!;
      expect(partages).toContain("Sans compte, cette liste ne vit que dans cet onglet : elle s'efface quand vous le fermez, et un autre onglet ne la voit pas ; avec elle s'en va la gestion de ces partages, sauf si vous avez gardé leur lien de gestion.");
      expect(partages).toContain("Jamais un mot de passe ni le nom d'un fichier.");
      expect(partages).not.toMatch(/navigateur, et avec elle|lien de suppression/u);
      expect(fr.join(" ")).not.toMatch(/Garder dans mon historique|Garder ce partage/u);
      const en = infoPage("confidentialite", "en", comptes).blocks.find((b) => b.h === "On your device")!.list!;
      expect(en.join(" ")).toMatch(/Shares: every share you send is kept encrypted in this browser/u);
      expect(en.join(" ")).toMatch(/it is erased when you close it, and another tab does not see it/u);
      expect(en.join(" ")).toMatch(/nor any list of the shares you receive/u);
    }
    expect(texte("confidentialite", "fr", true)).toMatch(/Ce second coffre garde aussi « Partages » et « Salons »/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/« Se déconnecter » les efface de l'appareil/u);
    // Partages reçus (D42-75) : lien gardé dans le coffre, jamais le mot de passe, aucune requête de plus.
    // Depuis la décision n° 20 (campagne du 6 décembre, PG-7), les partages envoyés gardent aussi leur lien :
    // la phrase sur le mot de passe vaut pour tout partage, reçu ou envoyé.
    expect(texte("confidentialite", "fr", true)).toMatch(/pour les partages que vous avez reçus et ouverts en étant connecté, leur lien/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/celui d'un partage vous est redemandé à chaque ouverture/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/aucune requête ne relie votre compte à ce partage/u);
    expect(texte("confidentialite", "en", true)).toMatch(/for the shares you received and opened while signed in, their link/u);
    expect(texte("confidentialite", "fr", false)).not.toMatch(/reçus et ouverts en étant connecté/u);
    expect(texte("confidentialite", "fr", true)).not.toMatch(/exporter vos données/u);
    expect(texte("confidentialite", "en", true)).not.toMatch(/export your data/u);
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais, n° 32 ; TEXTES-2, TEXTES-17) : la
  // phrase sur la taille au repos suit CREATION_SANS_BOURRAGE ; une seule puce « Taille ».
  test("Sécurité, détails techniques : taille à 64 Kio près pendant l'envoi ; au repos selon le bourrage", () => {
    const tailles = (lang: "fr" | "en") => infoPage("securite", lang).tech!.list!.filter((l) => l.startsWith(lang === "fr" ? "Taille" : "Size"));
    expect(tailles("fr")).toHaveLength(1);
    expect(tailles("en")).toHaveLength(1);
    const [tf] = tailles("fr"), [te] = tailles("en");
    expect(tf).toMatch(/commence dès qu'un fichier est ajouté, avant « Chiffrer et envoyer »/u);
    expect(tf).toMatch(/pendant l'envoi, le serveur voit la taille de chaque fichier à 64 Kio près/u);
    expect(te).toMatch(/starts as soon as a file is added, before “Encrypt and send”/u);
    expect(te).toMatch(/during the upload, the server sees the size of each file to within 64 KiB/u);
    expect(tf.includes("sans bourrage")).toBe(CREATION_SANS_BOURRAGE);
    expect(tf.includes("taille arrondie (palier)")).toBe(!CREATION_SANS_BOURRAGE);
    expect(te.includes("rounded size (size step)")).toBe(!CREATION_SANS_BOURRAGE);
    expect(fr["options.submit"]).toBe("Chiffrer et envoyer");
    expect(en["options.submit"]).toBe("Encrypt and send");
  });

  // Décision du propriétaire du 6 décembre (campagne d'essais, TEXTES-15) : typographie au rendu.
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
    expect(fr["home.priv.account.p.comptes"]).toMatch(/Créer un salon demande un compte, sans e-mail ni mot de passe\u202f: une passkey suffit\./u);
    expect(en["home.priv.account.p.comptes"]).toMatch(/Creating a room takes an account, without email or password: just a passkey\./u); // jamais « no email » (règle plus haut), comme « sans e-mail » en français
  });
});

// Paiement (conception du paiement §3, §7, §13, S16 à S19). La page Offres est publique, avec ou
// sans compte, et le paiement s'ouvre côté serveur (aucun drapeau de construction) : la section
// est toujours là, écrite au conditionnel « quand il est proposé ».
describe("Confidentialité : section paiement", () => {
  const section = (lang: "fr" | "en", comptes: boolean) => {
    const b = infoPage("confidentialite", lang, comptes).blocks.find((x) => x.id === "paiement");
    return b ? [b.h, ...(b.p ?? []), ...(b.list ?? [])].join("\n") : "";
  };
  test("en français, avec et sans compte", () => {
    for (const comptes of [false, true]) {
      const t = section("fr", comptes);
      for (const re of [
        // D42-54 : par OxaPay, redirection ; ce qu'OxaPay reçoit de nous et voit sur sa page.
        /quand il est proposé/u,
        /paiement unique en cryptomonnaie/u,
        /page du prestataire OxaPay/u,
        /Aucun de ses scripts/iu,
        /jamais votre nom ni votre adresse e-mail/u,
        /OxaPay voit votre adresse IP/u,
        /OxaPay est responsable de ses propres traitements/u,
        /hors de l'Union européenne/u,
        /registre public \(la chaîne de blocs\)/u,
        /code à sens unique tiré du pass/u,
        /Jamais votre nom, votre adresse e-mail, votre pays, le montant ni votre adresse IP/u,
        /jamais à vos partages/u,
        /preuve anonyme/u,
        /sans pouvoir savoir de quel pass elles viennent/u, // pluriel : plusieurs preuves par partage (D42-97, TEXTES de la campagne)
        /jour de sa clé\. Un partage payant ne se cache donc que parmi les pass de la même offre qui ont pris des preuves ce jour-là ou la veille/u, // S19
        /au moment même du partage/u, // S16, résiduel
        /à une heure tirée au hasard/u, // S16, corrigé
        // S17 : clés annoncées 7 jours à l'avance, clé différente refusée, limite du premier contact.
        /annonce ses clés sept jours à l'avance/u,
        /refuse, avec un avertissement, une clé différente pour un jour déjà annoncé/u,
        /dès le premier contact ne serait pas détecté par cet appareil seul/u,
        // Appels (D42-66) : gratuits 2 min par salon, au premier décroché (campagne d'essais n° 8,
        // APPELS-6) ; une preuve d'appel anonyme donne l'appel sans limite de durée dans ce salon,
        // 5 ou 20 par jour (n° 30) ; ce que voit et garde le serveur, y compris quand c'est le
        // créateur (connu par son compte).
        /appels audio et vidéo des salons sont ouverts à tous : en gratuit, 2 minutes d'appel par salon, partagées/u,
        /comptées à partir du premier décroché, puis 30 minutes d'attente après la fin de ces 2 minutes/u,
        /vous appelez alors sans limite de durée dans ce salon jusqu'à sa fin ; les participants sans offre restent soumis à la règle gratuite/u,
        /un pass peut en obtenir jusqu'à un plafond contre les abus, qu'un usage normal n'atteint pas, jusqu'à minuit \(heure de Paris\)/u,
        /le jour et le nombre de preuves d'appel obtenues ce jour-là \(effacés avec le pass\) ; il ne sait pas dans quels salons/u,
        // Accès offert nommé par l'exploitant (noms_offerts, 25 novembre) : dit sur la page.
        /offrir un accès sans paiement et y associer un nom ou une note/u,
        /si c'est le créateur du salon[^.]*ce compte a une offre payante/u,
        /de même pour un appel lancé juste après/u,
      ])
        expect(t).toMatch(re);
    }
  });
  test("en anglais, avec et sans compte", () => {
    for (const comptes of [false, true]) {
      const t = section("en", comptes);
      for (const re of [
        /when it is offered/u,
        /one-time payment in cryptocurrency/u,
        /page of the provider OxaPay/u,
        /None of its scripts/iu,
        /never your name or your email address/u,
        /OxaPay sees your IP address/u,
        /OxaPay is responsible for its own processing/u,
        /outside the European Union/u,
        /public ledger \(the blockchain\)/u,
        /one-way code derived from the pass/u,
        /Never your name, your email address, your country, the amount or your IP address/u,
        /never to your shares/u,
        /anonymous proof/u,
        /without being able to tell which pass they came from/u, // plural: several proofs per share (D42-97)
        /day of its key\. A paid share therefore only hides among the passes of the same plan that took proofs that day or the day before/u,
        /at the very moment of the share/u,
        /at a randomly drawn time/u,
        /announces its keys seven days ahead/u,
        /refuses, with a warning, a different key for a day already announced/u,
        /from the very first contact would not be detected by that device alone/u,
        /calls in rooms are open to everyone: for free, 2 minutes of calls per room, shared/u,
        /counted from the first answer, then a 30-minute wait after those 2 minutes end/u,
        /you then call with no time limit in that room until it ends; participants without a plan still follow the free rule/u,
        /a pass can get them up to an anti-abuse cap that normal use never reaches, until midnight \(Paris time\)/u,
        /the day and the number of call proofs obtained that day \(erased with the pass\); it does not know in which rooms/u,
        /give an access without payment and attach a name or a note to it/u,
        /if it is the room's creator[^.]*this account has a paid plan/u,
        /the same goes for a call started right after/u,
      ])
        expect(t).toMatch(re);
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

  test("Confidentialité : durées du paiement lues dans service.go, appels par le relais, contact, hébergement, CNIL", () => {
    expect(service).toMatch(/gardeAttente = 7 \* jourS/u);
    expect(service).toMatch(/gardeLitiges = 180 \* jourS/u);
    expect(service).toMatch(/gardePass {4}= 31 \* jourS/u);
    for (const comptes of [false, true]) {
      expect(bloc("confidentialite", "fr", "paiement", comptes)).toMatch(/non payée est effacée après 7 jours[^.]*180 jours après la fin de l'offre[^.]*31 jours après la fin/u);
      expect(bloc("confidentialite", "fr", "paiement", comptes)).toMatch(/gardées 10 ans comme la loi l'exige/u);
      expect(bloc("confidentialite", "fr", "appels", comptes)).toMatch(/chiffrés de bout en bout[^.]*DTLS-SRTP/u);
      expect(bloc("confidentialite", "fr", "appels", comptes)).toMatch(/en mémoire seulement ; rien n'est écrit sur disque/u);
      expect(bloc("confidentialite", "fr", "contact", comptes)).toMatch(/hébergée par OVH/u);
      expect(bloc("confidentialite", "fr", "hebergement", comptes)).toMatch(/en France/u);
      expect(bloc("confidentialite", "en", "appels", comptes)).toMatch(/end-to-end encrypted[^.]*DTLS-SRTP/u);
      expect(bloc("confidentialite", "en", "paiement", comptes)).toMatch(/180 days after the plan ends/u);
      for (const lang of ["fr", "en"] as const) {
        expect(texte("confidentialite", lang, comptes)).toMatch(/cnil\.fr/u);
        expect(texte("confidentialite", lang, comptes)).not.toContain("@");
      }
    }
  });

  // Revue juridique du 1er décembre 2026 : éditeur entrepreneur individuel (LCEN art. 1-1, I ;
  // C. com. R526-26) ; emplacements à compléter retirés (décision du propriétaire, 2 décembre 2026).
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
    expect(lire("server/internal/compte/bannir.go")).toMatch(/DELETE FROM comptes WHERE h=\?/u);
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

  test("Confidentialité : responsable, bases légales et durées, destinataires, transferts, droits complets, CNIL (avec et sans compte)", () => {
    for (const comptes of [false, true]) {
      const ids = infoPage("confidentialite", "fr", comptes).blocks.map((b) => b.id);
      expect(ids).toEqual(expect.arrayContaining(["salons", "responsable", "bases", "destinataires", "transferts", "droits"]));
      expect(infoPage("confidentialite", "en", comptes).blocks.map((b) => b.id)).toEqual(ids);
      const resp = bloc("confidentialite", "fr", "responsable", comptes);
      expect(resp).toMatch(/l'éditeur de Shhgone, entrepreneur individuel \(voir les mentions légales\)\./u);
      expect(resp).toMatch(/pas désigné de délégué à la protection des données/u);
      expect(infoPage("confidentialite", "fr", comptes).blocks.find((b) => b.id === "responsable")?.link?.path).toBe("/legal");
      const bases = bloc("confidentialite", "fr", "bases", comptes);
      for (const re of [
        /Partages, salons et appels : l'exécution du service que vous demandez \(article 6\.1\.b\)/u,
        /intérêt légitime à protéger le service \(article 6\.1\.f\)\. Codes à sens unique en mémoire seulement, effacés au plus tard à minuit, heure de Paris ; pour les mots de passe faux à l'entrée d'un salon, 24 heures au plus/u,
        /services numériques, article 16 ; RGPD, article 6\.1\.c/u,
        /Offres payantes : l'exécution de la vente \(article 6\.1\.b\) et nos obligations comptables \(article 6\.1\.c\)/u,
        /les pièces comptables sont gardées 10 ans/u,
        /Messages que vous nous écrivez[^\n]*Gardés le temps de la demande/u,
      ])
        expect(bases).toMatch(re);
      const dest = bloc("confidentialite", "fr", "destinataires", comptes);
      for (const re of [/OVH SAS/u, /sauvegardes chiffrées, un hébergeur établi dans l'Union européenne, qui ne peut pas les lire ;/u, /OxaPay/u, /autorités, seulement sur demande légale/u]) expect(dest).toMatch(re);
      expect(bloc("confidentialite", "fr", "transferts", comptes)).toMatch(/Nous ne transférons aucune donnée hors de l'Union européenne, sauf pour le paiement[^\n]*OxaPay, lui, peut être établi ou traiter des données hors de l'Union européenne\./u);
      expect(bloc("confidentialite", "en", "destinataires", comptes)).toMatch(/encrypted backups, a host established in the European Union, which cannot read them;/u);
      expect(bloc("confidentialite", "en", "transferts", comptes)).toMatch(/We transfer no data outside the European Union, except for payment[^\n]*OxaPay, however, may be established or process data outside the European Union\./u);
      const droits = bloc("confidentialite", "fr", "droits", comptes);
      for (const re of [
        /^Sans compte, et hors des messages que vous nous écrivez, nous ne gardons rien qui permette de vous identifier/mu,
        /accès[^\n]*rectification[^\n]*effacement[^\n]*limitation[^\n]*vous opposer[^\n]*portabilité[^\n]*après votre décès/u,
        /dans un délai d'un mois/u,
        /3 place de Fontenoy, TSA 80715, 75334 Paris Cedex 07/u,
      ])
        expect(droits).toMatch(re);
      const e = bloc("confidentialite", "en", "droits", comptes);
      expect(e).toMatch(/^Without an account, and apart from the messages you write to us, we keep nothing that could identify you/mu);
      expect(e).toMatch(/within one month/u);
      // Plus aucune phrase absolue « nous ne gardons rien qui permette de vous identifier ».
      for (const lang of ["fr", "en"] as const) expect(texte("confidentialite", lang, comptes)).not.toMatch(/^(Nous ne gardons rien|Sans compte, nous ne gardons rien|We keep nothing|Without an account, we keep nothing)/mu);
    }
    // Avec le compte : compte (14e mois) et bannissements (définitifs, D42-60).
    const b = bloc("confidentialite", "fr", "bases", true);
    expect(b).toMatch(/Compte : l'exécution du service \(article 6\.1\.b\)\. Gardé jusqu'à sa suppression, ou effacé au plus tard au début du 14e mois sans connexion/u);
    expect(b).toMatch(/Bannissements :[^\n]*\(article 6\.1\.f\)\. Définitifs : [^\n]*tant que le bannissement n'est pas levé, même après l'effacement du compte/u);
    expect(bloc("confidentialite", "en", "bases", true)).toMatch(/Permanent: [^\n]*as long as the ban is not lifted, even after the account is erased/u);
    for (const lang of ["fr", "en"] as const)
      for (const nom of ["confidentialite", "conditions"] as const)
        expect(texte(nom, lang, true)).not.toMatch(/30 jours, 1 an|3 ans \(par défaut\)|jusqu'à 5 ans|30 days, 1 year|3 years \(by default\)|up to 5 years/u);
    // D42-61 : bannissement définitif, compte et salons supprimés, offre payante perdue sans
    // remboursement (aussi à la suppression) ; plus de recours écrit dans les Conditions.
    expect(bloc("conditions", "fr", "compte", true)).toMatch(/Le bannissement est définitif : ses salons sont fermés et effacés, le compte est supprimé, et l'offre payante \(Plus ou Pro\) rattachée à ce compte est perdue, sans remboursement/u);
    expect(bloc("conditions", "en", "compte", true)).toMatch(/A ban is permanent: its rooms are closed and erased, the account is deleted, and the paid plan \(Plus or Pro\) tied to that account is lost, with no refund/u);
    expect(bloc("conditions", "fr", "compte", true)).toMatch(/Supprimer votre compte arrête aussi l'offre payante \(Plus ou Pro\) rattachée au compte : elle est perdue, sans remboursement/u);
    expect(bloc("conditions", "en", "compte", true)).toMatch(/Deleting your account also stops the paid plan \(Plus or Pro\) tied to it: it is lost, with no refund/u);
    expect(bloc("conditions", "fr", "vente", true)).toMatch(/Compte supprimé ou banni : [^\n]*l'offre est perdue, sans remboursement/u);
    expect(bloc("conditions", "en", "vente", true)).toMatch(/Account deleted or banned: [^\n]*the plan is lost, with no refund/u);
    expect(bloc("conditions", "fr", "vente", false)).not.toMatch(/banni/u);
    for (const lang of ["fr", "en"] as const) expect(texte("conditions", lang, true)).not.toMatch(/recours|appeal/iu);
    // Pass rattaché au compte (D42-61), partages payants toujours anonymes.
    // D42-65 : une offre s'achète avec un compte, rattachée dès la commande ; ce que le serveur peut en déduire est dit.
    expect(texte("confidentialite", "fr", true)).toMatch(/Une offre payante s'achète avec un compte : dès la commande[^\n]*quelle offre votre compte a achetée, et quand[^\n]*rien ne relie un partage à un pass ni à un compte/u);
    expect(texte("confidentialite", "en", true)).toMatch(/A paid plan is bought with an account: from the order[^\n]*which plan your account bought, and when[^\n]*nothing links a share to a pass or to an account/u);
    // Plus de « Sans compte, elle ne vit que sur cet appareil » dans les Conditions de vente.
    for (const c of [true, false]) {
      expect(texte("conditions", "fr", c)).not.toMatch(/ne vit que sur cet appareil/u);
      expect(texte("conditions", "fr", c)).toMatch(/Une offre s'achète avec un compte/u);
      expect(texte("conditions", "en", c)).toMatch(/A plan is bought with an account/u);
    }
    expect(texte("confidentialite", "fr", true)).not.toMatch(/Rester connecté/u);
    expect(texte("confidentialite", "fr", true)).toMatch(/vous restez connecté jusqu'à « Se déconnecter »/u);
    for (const lang of ["fr", "en"] as const) expect(texte("confidentialite", lang, true)).not.toMatch(/rien n'y relie le pass au compte|nothing there links the pass to the account/u);
    expect(bloc("confidentialite", "fr", "droits", true)).toMatch(/Avec un compte : la page Compte montre ce que nous gardons/u);
  });

  test("Confidentialité : ce que le serveur garde d'un salon (sur disque, effacé à la fin, jamais sauvegardé) ; stockage sur l'appareil sans consentement", () => {
    for (const comptes of [false, true]) {
      const f = bloc("confidentialite", "fr", "salons", comptes);
      expect(f).toMatch(/nous gardons sur son disque, le temps de la vie du salon : ces messages, fichiers et vocaux chiffrés, les places de ses membres et leur nombre/u);
      expect(f).toMatch(/Tout est effacé à la fin du salon[^\n]*Les salons ne sont jamais sauvegardés/u);
      expect(bloc("confidentialite", "en", "salons", comptes)).toMatch(/Rooms are never backed up/u);
      // Vie maximale d'un message (décision du propriétaire du 6 décembre), lue dans le code serveur.
      expect(f).toMatch(/Un salon vit 24\sheures au plus \(3\sjours avec Plus, 7\sjours avec Pro\), mais nous ne gardons jamais un message[^\n]*plus de 24\sheures après son arrivée, même s['’]il n['’]a pas été lu/u);
      expect(bloc("confidentialite", "en", "salons", comptes)).toMatch(/A room lasts 24 hours at most \(3 days with Plus, 7 days with Pro\), but we never keep a message[^\n]*more than 24 hours after it arrives, even if it has not been read/u);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/Aucun cookie de notre part[^\n]*IndexedDB[^\n]*sert seulement au service que vous demandez[^\n]*article 82/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/No cookies of ours[^\n]*IndexedDB[^\n]*only serves the service you ask for[^\n]*article 82/u);
      // Journal chiffré gardé par le navigateur d'un membre (décision du propriétaire du 6 décembre,
      // campagne d'essais) : effacé à la fin si la page est ouverte, sinon à la prochaine visite.
      expect(texte("confidentialite", "fr", comptes)).toMatch(/le journal des messages encore en vie[^\n]*s['’]effacent à la fin du salon si sa page est ouverte, sinon à votre prochaine visite du site\s; un appareil qui ne revient jamais sur le site les garde, toujours chiffrés, au-delà/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/the log of the messages still alive[^\n]*erased when the room ends if its page is open, otherwise on your next visit to the site; a device that never comes back to the site keeps them, still encrypted, beyond that/u);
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
    expect(texte("conditions", "fr", false)).toMatch(/discuter dans des salons temporaires \(texte, voix, vidéo\)/u);
    expect(texte("conditions", "en", false)).toMatch(/talk in temporary rooms \(text, voice, video\)/u);
    // D42-77 : suppression par l'éditeur d'un contenu signalé non conforme, visiteur informé (le
    // message exact du site), empreinte et date gardées 30 jours (conditions et confidentialité).
    for (const comptes of [false, true]) {
      expect(texte("conditions", "fr", comptes)).toContain(`la personne qui ouvre ensuite son lien en est informée : « ${fr["moderated.hint"]} »`);
      expect(texte("conditions", "en", comptes)).toContain(`whoever opens its link afterwards is told: “${en["moderated.hint"]}”`);
      expect(texte("confidentialite", "fr", comptes)).toMatch(/30 jours, un code tiré du lien[^\n]*et la date/u);
      expect(texte("confidentialite", "en", comptes)).toMatch(/for 30 days, a code derived from the link[^\n]*and the date/u);
    }
    // Aucune mention de la plateforme européenne de règlement en ligne des litiges (supprimée).
    for (const lang of ["fr", "en"] as const)
      for (const comptes of [false, true]) for (const nom of PAGES) expect(pageTexte(infoPage(nom, lang, comptes))).not.toMatch(/\bRLL\b|\bODR\b|ec\.europa\.eu\/consumers\/odr|règlement en ligne des litiges|online dispute resolution/iu);
  });

  test("Signaler un abus : depuis un salon (« Signaler ce salon », puis « Quitter et signaler ») ; avec le compte, bannir le créateur", () => {
    expect(fr["report.room.confirm"]).toBe("Quitter et signaler");
    expect(fr["salon.report.open"]).toBe("Signaler ce salon");
    const f = bloc("signaler", "fr", "salon", false);
    expect(f).toMatch(/choisissez « Signaler ce salon », dites ce qui se passe, puis « Quitter et signaler » : vous quittez le salon, et nous comptons ce signalement pour ce salon, sans rien qui vous identifie/u);
    // « tout de suite » : alerte dès qu'un salon est signalé (signalements, 5 décembre, campagne d'essais).
    expect(f).toMatch(/lien d'invitation du salon : nous pouvons fermer le salon tout de suite\.$/u);
    expect(bloc("signaler", "fr", "salon", true)).toMatch(/nous pouvons fermer le salon et bannir le compte qui l'a créé\./u);
    expect(bloc("signaler", "en", "salon", false)).toMatch(/choose “Report this room”, say what is happening, then “Leave and report”/u);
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
