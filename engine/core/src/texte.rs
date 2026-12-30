//! Règle du pseudo (spec §39.4 point 4), commune au compte (conception compte v2 §21.5) et au
//! salon (`shhdrop-salon`, qui l'appelle) : une seule copie, pour qu'un pseudo de compte soit
//! toujours accepté dans un salon. Deux erreurs (`pseudo_longueur`, `pseudo_caracteres`), que le
//! salon ramène à `pseudo_invalide`. Vecteurs `pseudo` de `salon-v4.json` et de `compte-v3.json`.
//!
//! **Affichage** (`pseudo_valide`) : 1. NFC ; 2. retrait des contrôles, des inversions de sens et
//! de tout `Default_Ignorable_Code_Point` (l'apostrophe typographique U+2019 devient `'`) ; 3. NFC ;
//! 4. toute espace Unicode (`White_Space`) devient U+0020, regroupées et rognées ; 5. 2 à 24
//! graphèmes (UAX #29) ; 6. seulement A-Z, a-z, 0-9, `_` et `-`, une lettre ou un chiffre en
//! premier, deux au moins en tout (ni accent, ni autre écriture, ni espace, ni autre signe).
//! **Pseudo choisi** (`pseudo_nouveau`, D42-159, D42-188) : la même règle, 3 caractères au moins et
//! sans `-`, gardés seulement par les pseudos déjà pris.
//!
//! **Forme canonique** (`pseudo_canon` : noms réservés du compte, clé d'unicité dans un salon ; l'unicité
//! d'un compte ne regarde que la casse, D42-183) : NFKC, minuscules, squelette UTS #39
//! (sosies : « А » cyrillique = « A », « 0 » = « o », « 1 » = « l », « m » = « rn »), minuscules,
//! NFKC, i = l (donc i, l et 1 sont une seule lettre), puis seuls restent lettres, chiffres et marques non ASCII : `-` et `_` disparaissent de
//! la clé, donc « jean-luc », « jean_luc » et « jeanluc » sont un seul pseudo.
use crate::error::{Error, Result};
use unicode_normalization::UnicodeNormalization;
use unicode_security::confusable_detection::skeleton;
use unicode_segmentation::UnicodeSegmentation;

/// Graphèmes d'un pseudo, au moins et au plus.
pub const PSEUDO_MIN: usize = 2;
pub const PSEUDO_NOUVEAU_MIN: usize = 3;
pub const PSEUDO_MAX: usize = 24;

/// Entrée brute au-delà de laquelle un pseudo est refusé sans l'examiner (24 graphèmes).
const PSEUDO_BRUT_MAX: usize = 4096;

/// `Default_Ignorable_Code_Point` (UCD 15.1/16) : largeur nulle, remplissages, sélecteurs de
/// variante, étiquettes, contrôles de format. Partagée avec le salon (texte, noms de fichier).
pub fn est_ignorable(c: char) -> bool {
    matches!(c,
        '\u{00AD}' | '\u{034F}' | '\u{061C}' | '\u{115F}'..='\u{1160}' | '\u{17B4}'..='\u{17B5}'
        | '\u{180B}'..='\u{180F}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}'
        | '\u{2060}'..='\u{206F}' | '\u{3164}' | '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}' | '\u{FFA0}'
        | '\u{FFF0}'..='\u{FFF8}' | '\u{1BCA0}'..='\u{1BCA3}' | '\u{1D173}'..='\u{1D17A}'
        | '\u{E0000}'..='\u{E0FFF}')
}

/// Vrai si `c` se lie au caractère précédent dans un graphème (marque, signe voyelle). Partagée
/// avec le salon.
pub fn se_lie(c: char) -> bool {
    let mut t = String::with_capacity(5);
    t.push('a');
    t.push(c);
    t.graphemes(true).count() == 1
}

/// Normalisation + retrait des invisibles + espaces regroupées et rognées.
fn pseudo_nettoye(s: &str) -> String {
    let nfc: String = s.nfc().collect();
    let sans: String = nfc
        .chars()
        .filter(|&c| !c.is_control() && !est_ignorable(c))
        .map(|c| if c == '\u{2019}' { '\'' } else { c })
        .collect();
    let mut out = String::new();
    let mut espace = false;
    for c in sans.nfc() {
        if c.is_whitespace() {
            espace = true;
        } else {
            if espace && !out.is_empty() {
                out.push(' ');
            }
            espace = false;
            out.push(c);
        }
    }
    out
}

/// Pseudo nettoyé (affichage), ou `pseudo_longueur` (hors de 2 à 24 graphèmes) ou
/// `pseudo_caracteres` (caractère refusé, ou pas de lettre ni de chiffre en premier). Accepte les
/// pseudos déjà pris avec un `-` ; pour en choisir un : [`pseudo_nouveau`]. Ne dit pas s'il est réservé
/// (`compte::pseudo_reserve`).
/// Toute erreur nouvelle ici doit aussi être traduite par `erreur_pseudo` (engine/salon-wasm, pseudo de salon).
pub fn pseudo_valide(s: &str) -> Result<String> {
    if s.len() > PSEUDO_BRUT_MAX {
        return Err(Error::PseudoLongueur);
    }
    let p = pseudo_nettoye(s);
    let n = p.graphemes(true).count();
    if !(PSEUDO_MIN..=PSEUDO_MAX).contains(&n) {
        return Err(Error::PseudoLongueur);
    }
    let alnum = |c: char| c.is_ascii_alphanumeric();
    if !p.starts_with(alnum) || !p.chars().all(|c| alnum(c) || c == '_' || c == '-') {
        return Err(Error::PseudoCaracteres);
    }
    // « a_ » : `_` ne compte pas dans la clé d'unicité, qui n'aurait qu'une lettre.
    if p.chars().filter(|&c| alnum(c)).count() < PSEUDO_MIN {
        return Err(Error::PseudoLongueur);
    }
    Ok(p)
}

/// [`pseudo_valide`] pour un pseudo choisi maintenant (création, changement) : 3 caractères au
/// moins, sans `-`.
pub fn pseudo_nouveau(s: &str) -> Result<String> {
    let p = pseudo_valide(s)?;
    if p.len() < PSEUDO_NOUVEAU_MIN {
        return Err(Error::PseudoLongueur);
    }
    if p.contains('-') {
        return Err(Error::PseudoCaracteres);
    }
    Ok(p)
}

/// Accent permis dans un pseudo de SALON : marque combinante de U+0300 à U+036F (diacritiques
/// latins : aigu, grave, circonflexe, tréma, cédille, tilde…).
fn est_accent(c: char) -> bool {
    ('\u{0300}'..='\u{036F}').contains(&c)
}

/// Pseudo sans ses accents (décomposition canonique, retrait des marques U+0300 à U+036F). Sans
/// effet sur l'ASCII. (`decompose_canonical` : la table déjà liée par NFC, rien de plus dans le
/// module du salon.)
pub fn sans_accents(p: &str) -> String {
    let mut out = String::with_capacity(p.len());
    for c in p.chars() {
        unicode_normalization::char::decompose_canonical(c, |d| {
            if !est_accent(d) {
                out.push(d);
            }
        });
    }
    out
}

/// Pseudo de SALON (décision du propriétaire du 6 décembre, campagne d'essais, n° 27) : la règle
/// de [`pseudo_valide`], et en plus les lettres latines accentuées précomposées (« Chloé »,
/// « Noël », « François ») : après nettoyage (NFC), chaque caractère non ASCII doit se
/// décomposer (NFD) en une lettre ASCII suivie d'accents U+0300 à U+036F seulement, et le pseudo
/// sans ses accents doit suivre [`pseudo_valide`]. Rendu : la forme NFC, accents gardés. « ø »,
/// « ß », « œ » (sans décomposition) et toute marque isolée restent refusés. Le pseudo du COMPTE
/// reste sans accent : [`pseudo_valide`] n'est pas changé.
pub fn pseudo_salon_valide(s: &str) -> Result<String> {
    if s.len() > PSEUDO_BRUT_MAX {
        return Err(Error::PseudoLongueur);
    }
    let p = pseudo_nettoye(s);
    for c in p.chars().filter(|c| !c.is_ascii()) {
        // Décomposition canonique : une lettre ASCII, puis des accents seulement.
        let (mut n, mut ok) = (0usize, true);
        unicode_normalization::char::decompose_canonical(c, |d| {
            ok &= if n == 0 {
                d.is_ascii_alphabetic()
            } else {
                est_accent(d)
            };
            n += 1;
        });
        if !ok || n < 2 {
            return Err(Error::PseudoCaracteres);
        }
    }
    // Un accent ne change pas le nombre de graphèmes : longueur, séparateurs, écriture comme
    // pour le compte, sur la forme sans accents.
    pseudo_valide(&sans_accents(&p))?;
    Ok(p)
}

/// Clé d'unicité d'un pseudo de SALON (n° 27) : celle de [`pseudo_canon`] sur le pseudo sans
/// ses accents ; « Chloé », « CHLOE » et « Chloe » ont la même. Pour un pseudo ASCII, c'est
/// exactement [`pseudo_canon`] (donc le `p_canon` du compte et `CanonPseudo` du serveur).
pub fn pseudo_salon_canon(pseudo: &str) -> String {
    pseudo_canon(&sans_accents(pseudo))
}

/// Forme canonique (`p_canon` du compte) d'un pseudo déjà rendu par
/// [`pseudo_valide`] : voir l'en-tête du module. « Lea », « LEA » et « le_a » ont la même.
pub fn pseudo_canon(pseudo: &str) -> String {
    let bas: String = pseudo.nfkc().collect::<String>().to_lowercase();
    // Squelette UTS #39, puis minuscules de nouveau (le squelette peut redonner des majuscules).
    let sq: String = skeleton(&bas).collect::<String>().to_lowercase();
    // P2 : « I » majuscule et « l » minuscule se confondent à l'écran, et
    // la clé ignore la casse (I = i) : i, l et 1 sont donc une seule lettre (le squelette donne
    // déjà « l » pour « 1 », et « o » pour « 0 »). « AIice » = « Alice » ; prix : « Lia » = « Lla ».
    sq.nfkc()
        .map(|c| if c == 'i' { 'l' } else { c })
        .filter(|&c| c.is_alphanumeric() || (!c.is_whitespace() && !c.is_ascii() && se_lie(c)))
        .collect()
}
