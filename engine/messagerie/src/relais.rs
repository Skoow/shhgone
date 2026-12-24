//! Identifiants du relais d'appel (TURN « REST ») rendus par `0x08` : JSON vérifié champ par
//! champ. Porté de `web/src/appel/relais.ts` (`lireRelais`), mêmes règles.
use crate::protocole::ENTIER_MAX;
use serde_json::Value;

/// `gratuit` et `attente_s` : appel gratuit d'un salon ; absents pour une conversation (faux, 0).
/// `credential` : SECRET de courte durée.
#[derive(Clone, PartialEq, Eq)]
pub struct Relais {
    pub urls: Vec<String>,
    pub username: String,
    pub credential: String,
    pub ttl_s: u64,
    pub gratuit: bool,
    pub attente_s: u64,
}

fn alnum(c: u8) -> bool {
    c.is_ascii_lowercase() || c.is_ascii_digit()
}

/// `turn:` ou `turns:`, hôte (253 au plus, minuscules, chiffres, `.`, `-`, alphanumérique aux
/// bouts), port facultatif (1 à 5 chiffres), `?transport=udp` ou `tcp` facultatif.
fn url_relais(u: &str) -> bool {
    let Some(r) = u.strip_prefix("turns:").or_else(|| u.strip_prefix("turn:")) else {
        return false;
    };
    let (r, transport) = r.split_once('?').map_or((r, None), |(a, q)| (a, Some(q)));
    if !matches!(transport, None | Some("transport=udp" | "transport=tcp")) {
        return false;
    }
    let (hote, port) = r.split_once(':').map_or((r, None), |(h, p)| (h, Some(p)));
    let h = hote.as_bytes();
    port.is_none_or(|p| (1..=5).contains(&p.len()) && p.bytes().all(|c| c.is_ascii_digit()))
        && (1..=253).contains(&h.len())
        && alnum(h[0])
        && alnum(h[h.len() - 1])
        && h.iter().all(|c| alnum(*c) || *c == b'.' || *c == b'-')
}

/// `<1 à 12 chiffres>:<32 hex minuscules>`.
fn username(u: &str) -> bool {
    u.split_once(':').is_some_and(|(n, h)| {
        (1..=12).contains(&n.len())
            && n.bytes().all(|c| c.is_ascii_digit())
            && h.len() == 32
            && h.bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    })
}

/// 27 caractères base64 puis `=` (HMAC-SHA1, 20 octets).
fn credential(c: &str) -> bool {
    c.strip_suffix('=').is_some_and(|x| {
        x.len() == 27
            && x.bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'+' || c == b'/')
    })
}

/// Entier ≥ 0 exact pour le site (`Number.isSafeInteger`) ; `14400.0` compte, comme en JavaScript.
fn entier(v: &Value) -> Option<u64> {
    let f = v.as_f64()?;
    (f >= 0.0 && f.fract() == 0.0 && f <= ENTIER_MAX as f64).then_some(f as u64)
}

pub(crate) fn lire_relais(json: &[u8]) -> Option<Relais> {
    let v: Value = serde_json::from_slice(json).ok()?;
    let o = v.as_object()?;
    let urls: Vec<String> = o
        .get("urls")?
        .as_array()?
        .iter()
        .map(|u| u.as_str().filter(|u| url_relais(u)).map(str::to_owned))
        .collect::<Option<_>>()?;
    let nom = o.get("username")?.as_str().filter(|u| username(u))?;
    let secret = o.get("credential")?.as_str().filter(|c| credential(c))?;
    if !(1..=4).contains(&urls.len()) {
        return None;
    }
    Some(Relais {
        urls,
        username: nom.to_owned(),
        credential: secret.to_owned(),
        ttl_s: entier(o.get("ttl_s")?)?,
        gratuit: o.get("gratuit").map_or(Some(false), Value::as_bool)?,
        attente_s: o.get("attente_s").map_or(Some(0), entier)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const U: &str = "1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const C: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbb=";

    fn json(urls: &str, reste: &str) -> Option<Relais> {
        lire_relais(
            format!(
                r#"{{"urls":{urls},"username":"{U}","credential":"{C}","ttl_s":14400{reste}}}"#
            )
            .as_bytes(),
        )
    }

    #[test]
    fn relais_lu() {
        let r = json(
            r#"["turn:relais.example:3478","turns:a?transport=tcp"]"#,
            "",
        )
        .unwrap();
        assert_eq!(r.urls.len(), 2);
        assert!(r.ttl_s == 14400 && !r.gratuit && r.attente_s == 0);
        let r = json(r#"["turn:a"]"#, r#","gratuit":true,"attente_s":30.0"#).unwrap();
        assert!(r.gratuit && r.attente_s == 30);
    }

    #[test]
    fn relais_refuse() {
        for urls in [
            "[]",
            r#"["turn:a","turn:a","turn:a","turn:a","turn:a"]"#,
            r#"["stun:a"]"#,
            r#"["turn:"]"#,
            r#"["turn:A"]"#,
            r#"["turn:-a"]"#,
            r#"["turn:a-"]"#,
            r#"["turn:a:"]"#,
            r#"["turn:a:123456"]"#,
            r#"["turn:a:1:2"]"#,
            r#"["turn:a?transport=sctp"]"#,
            r#"["turn:a?transport=udp?"]"#,
            r#"["turn:a\n"]"#,
            r#"[1]"#,
            r#""turn:a""#,
        ] {
            assert!(json(urls, "").is_none(), "{urls}");
        }
        let long = format!(r#"["turn:{}"]"#, "a".repeat(254));
        assert!(json(&long, "").is_none());
        assert!(json(&long.replacen('a', "", 1), "").is_some());
        for reste in [
            r#","gratuit":null"#,
            r#","gratuit":1"#,
            r#","attente_s":-1"#,
            r#","attente_s":1.5"#,
            r#","attente_s":9007199254740992"#,
            r#","attente_s":"0""#,
        ] {
            assert!(json(r#"["turn:a"]"#, reste).is_none(), "{reste}");
        }
        for (u, c, ttl) in [
            ("1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", C, "1"),
            ("1234567890123:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", C, "1"),
            (":aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", C, "1"),
            ("1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", C, "1"),
            (U, "bbbbbbbbbbbbbbbbbbbbbbbbbbbb", "1"),
            (U, "bbbbbbbbbbbbbbbbbbbbbbbbbb=", "1"),
            (U, "bbbbbbbbbbbbbbbbbbbbbbbbbb-=", "1"),
            (U, C, "-1"),
            (U, C, "null"),
        ] {
            let j = format!(
                r#"{{"urls":["turn:a"],"username":"{u}","credential":"{c}","ttl_s":{ttl}}}"#
            );
            assert!(lire_relais(j.as_bytes()).is_none(), "{j}");
        }
        for j in ["", "null", "[]", "1", "{", r#"{"urls":["turn:a"]}"#] {
            assert!(lire_relais(j.as_bytes()).is_none(), "{j}");
        }
    }
}
