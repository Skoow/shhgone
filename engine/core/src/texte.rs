//! Règle du pseudo (spec §39.4 point 4), commune au compte (conception compte v2 §21.5) et au
//! salon (`shhdrop-salon`, qui l'appelle) : une seule copie, pour qu'un pseudo de compte soit
//! toujours accepté dans un salon. Reprise telle quelle de `engine/salon/src/texte.rs` ;
//! seule différence : trois erreurs au lieu d'une (`pseudo_longueur`,
//! `pseudo_caracteres`, `pseudo_ecritures`), que le salon ramène à `pseudo_invalide`. Les
//! vecteurs `pseudo` de `salon-v3.json` et de `compte-v3.json` le prouvent.
//!
//! **Affichage** (`pseudo_valide`) : 1. NFC ; 2. retrait des contrôles, des inversions de sens et
//! de tout `Default_Ignorable_Code_Point` (l'apostrophe typographique U+2019 devient `'`) ; 3. NFC ;
//! 4. toute espace Unicode (`White_Space`) devient U+0020, regroupées et rognées ; 5. 2 à 24
//! graphèmes (UAX #29), 8 points de code au plus par graphème (contre l'empilement de marques) ;
//! 6. seulement A-Z, a-z, 0-9, et les séparateurs `-` et `_` (décision du propriétaire du
//! 1er décembre, D42-47) ni au début, ni à la fin, ni deux à la suite (ni accent, ni autre
//! écriture, ni espace, ni autre signe) ; 7. une seule écriture (UAX #24 : intersection
//! des `Script_Extension` de tous les caractères, **plus strict** que le niveau « Highly
//! Restrictive » d'UTS #39 ; seuls Han avec hiragana et katakana, avec bopomofo ou avec hangul sont
//! permis) ; 8. pas d'émoji : blocs de pictogrammes refusés par plages (`est_pictogramme`).
//! Écarts connus : « lettre » = propriété `Alphabetic` et « chiffre » = propriété `Numeric` de la
//! bibliothèque standard ; « marque » = caractère qui se lie au précédent dans la segmentation en
//! graphèmes (UAX #29 : Extend, SpacingMark, ZWJ).
//!
//! **Forme canonique** (`pseudo_canon`, clé d'unicité) : NFKC, minuscules, squelette UTS #39
//! (sosies : « А » cyrillique = « A », « 0 » = « o », « 1 » = « l », « m » = « rn »), minuscules,
//! NFKC, puis seuls restent lettres, chiffres et marques non ASCII : `-` et `_` disparaissent de
//! la clé, donc « jean-luc », « jean_luc » et « jeanluc » sont un seul pseudo.
use crate::error::{Error, Result};
use unicode_normalization::UnicodeNormalization;
use unicode_script::{Script, ScriptExtension, UnicodeScript};
use unicode_security::confusable_detection::skeleton;
use unicode_segmentation::UnicodeSegmentation;

/// Graphèmes d'un pseudo, au moins et au plus.
pub const PSEUDO_MIN: usize = 2;
pub const PSEUDO_MAX: usize = 24;
const PSEUDO_POINTS_PAR_GRAPHEME: usize = 8;
/// Séparateurs permis dans un pseudo, entre deux lettres ou chiffres (D42-47).
fn est_separateur(c: char) -> bool {
    c == '-' || c == '_'
}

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

/// Blocs de pictogrammes et de caractères entourés, refusés dans un pseudo : symboles divers et
/// dingbats, chiffres et lettres entourés, flèches et symboles ajoutés, CJK entouré, tout le plan
/// U+1F000–U+1FFFF (émojis, drapeaux, cartes, lettres encadrées), teintes de peau, marques
/// enveloppantes (keycap U+20E3).
fn est_pictogramme(c: char) -> bool {
    matches!(c,
        '\u{2460}'..='\u{24FF}' | '\u{2600}'..='\u{27BF}' | '\u{2B00}'..='\u{2BFF}'
        | '\u{20DD}'..='\u{20E4}' | '\u{3200}'..='\u{33FF}' | '\u{1F000}'..='\u{1FFFF}'
        | '\u{00A9}' | '\u{00AE}' | '\u{203C}' | '\u{2049}' | '\u{2122}' | '\u{2139}'
        | '\u{2190}'..='\u{21FF}' | '\u{2300}'..='\u{23FF}' | '\u{25A0}'..='\u{25FF}'
        | '\u{2900}'..='\u{297F}' | '\u{3030}' | '\u{303D}')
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

fn ecriture_unique(s: &str) -> bool {
    let mut ext = ScriptExtension::default();
    for c in s.chars() {
        if c.script() == Script::Unknown {
            return false;
        }
        ext.intersect_with(c.script_extension());
    }
    if !ext.is_empty() {
        return true;
    }
    // Japonais, chinois lettré, coréen : Han mêlé à une écriture propre à la langue.
    let groupes: [&[Script]; 3] = [
        &[Script::Han, Script::Hiragana, Script::Katakana],
        &[Script::Han, Script::Bopomofo],
        &[Script::Han, Script::Hangul],
    ];
    groupes.iter().any(|g| {
        s.chars().all(|c| {
            let sc = c.script();
            matches!(sc, Script::Common | Script::Inherited) || g.contains(&sc)
        })
    })
}

/// Pseudo nettoyé (affichage), ou `pseudo_longueur` (hors de 2 à 24 graphèmes),
/// `pseudo_caracteres` (caractère refusé, émoji, marque mal placée, aucune lettre ni chiffre) ou
/// `pseudo_ecritures` (plusieurs écritures). Ne dit pas s'il est réservé (`compte::pseudo_reserve`).
/// Toute erreur nouvelle ici doit aussi être traduite par `pseudoValide` (engine/salon-wasm).
pub fn pseudo_valide(s: &str) -> Result<String> {
    if s.len() > PSEUDO_BRUT_MAX {
        return Err(Error::PseudoLongueur);
    }
    let p = pseudo_nettoye(s);
    let n = p.graphemes(true).count();
    if !(PSEUDO_MIN..=PSEUDO_MAX).contains(&n) {
        return Err(Error::PseudoLongueur);
    }
    // A-Z, a-z, 0-9, `-` et `_` seulement : ni accent, ni autre écriture, ni espace, ni autre
    // signe. Les contrôles suivants restent, sans effet sur l'ASCII.
    if !p
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || est_separateur(c))
    {
        return Err(Error::PseudoCaracteres);
    }
    // Séparateur ni au début, ni à la fin, ni deux à la suite (« -a », « a_ », « a--b », « a-_b »).
    let b = p.as_bytes();
    if b.first().is_some_and(|&c| est_separateur(c as char))
        || b.last().is_some_and(|&c| est_separateur(c as char))
        || b.windows(2)
            .any(|w| est_separateur(w[0] as char) && est_separateur(w[1] as char))
    {
        return Err(Error::PseudoCaracteres);
    }
    let mut a_un_signe = false;
    for g in p.graphemes(true) {
        if g.chars().count() > PSEUDO_POINTS_PAR_GRAPHEME {
            return Err(Error::PseudoCaracteres);
        }
        // Une marque doit porter une lettre ou un chiffre (pas une espace, un tiret, un point…).
        if g.chars().count() > 1
            && g.chars()
                .next()
                .is_some_and(|c| !(c.is_alphabetic() || c.is_numeric()))
        {
            return Err(Error::PseudoCaracteres);
        }
        for (i, c) in g.chars().enumerate() {
            if est_pictogramme(c) {
                return Err(Error::PseudoCaracteres);
            }
            let ok = if i == 0 {
                // Lettres, chiffres, `-` et `_` (placés plus haut) : ni espace, ni « . ' ».
                if c.is_ascii() {
                    c.is_ascii_alphanumeric() || est_separateur(c)
                } else {
                    (c.is_alphabetic() || c.is_numeric()) && !se_lie(c)
                }
            } else {
                c.is_alphanumeric() || se_lie(c)
            };
            if !ok {
                return Err(Error::PseudoCaracteres);
            }
            a_un_signe |= c.is_alphanumeric();
        }
    }
    if !a_un_signe {
        return Err(Error::PseudoCaracteres);
    }
    if !ecriture_unique(&p) {
        return Err(Error::PseudoEcritures);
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
/// module du salon, dont le poids est plafonné.)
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
/// reste A-Z, a-z, 0-9, `-` et `_` (D42-47) : [`pseudo_valide`] n'est pas changé.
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

/// Forme canonique (clé d'unicité, `p_canon` du compte) d'un pseudo déjà rendu par
/// [`pseudo_valide`] : voir l'en-tête du module. « Léa », « LÉA » et « lé a » ont la même ;
/// « Léa » et « Lea » non (les marques restent).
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
