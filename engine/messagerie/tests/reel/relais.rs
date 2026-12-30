//! Le vrai relais des appels (`shhcheck turn`) et ce que le WebRTC d'un téléphone fait avec lui :
//! place prise avec les identifiants rendus par le serveur, canal ouvert vers l'autre, paquets
//! chiffrés par la clé que le moteur donne. UDP seulement (RFC 8656).
use crate::serveur::{alea, hex, unhex};
use shhdrop_messagerie::Relais;
use std::io::Write;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

const COOKIE: u32 = 0x2112_A442;
const CANAL: u16 = 0x4000;
const ALLOUER: u16 = 0x0003;
const LIER: u16 = 0x0009;
const ERREUR: u16 = 0x0110;
const NOM: u16 = 0x0006;
const INTEGRITE: u16 = 0x0008;
const NUMERO: u16 = 0x000C;
const VERS: u16 = 0x0012;
const ROYAUME: u16 = 0x0014;
const NONCE: u16 = 0x0015;
const PLACE: u16 = 0x0016;
const UDP: u16 = 0x0019;

pub struct Turn(Child);

impl Turn {
    pub fn lancer(binaire: &Path, port: u16, secret: &Path) -> Self {
        // Hors des ports que Linux donne au hasard : le sien, choisi ainsi, n'en est jamais.
        let debut = 10_000 + 64 * (u16::from_be_bytes(alea()) % 300);
        let p = Command::new(binaire)
            .arg("turn")
            .env_clear()
            .env("SHH_TURN_SECRET_FILE", secret)
            .env("SHH_TURN_IP", "127.0.0.1")
            .env("SHH_TURN_PORT", port.to_string())
            .env("SHH_TURN_PORTS", format!("{debut}-{}", debut + 63))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("binaire du relais (make test-moteur-serveur)");
        Self(p)
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

type Champs = Vec<(u16, Vec<u8>)>;

/// Place d'un téléphone au relais.
pub struct Place {
    prise: UdpSocket,
    relais: Relais,
    royaume: Vec<u8>,
    nonce: Vec<u8>,
    pub adresse: SocketAddrV4,
}

fn message(sorte: u16, id: &[u8; 12], champs: &[(u16, Vec<u8>)]) -> Vec<u8> {
    let mut m = Vec::new();
    for (k, v) in champs {
        m.extend(k.to_be_bytes());
        m.extend((v.len() as u16).to_be_bytes());
        m.extend(v);
        m.resize(m.len().next_multiple_of(4), 0);
    }
    let n = (m.len() as u16).to_be_bytes();
    [
        &sorte.to_be_bytes()[..],
        &n,
        &COOKIE.to_be_bytes(),
        id,
        &m[..],
    ]
    .concat()
}

/// HMAC-SHA1 de `m`, sous MD5(nom:royaume:mot de passe) : imposés par TURN. Par Python, déjà demandé
/// par l'essai : aucune bibliothèque MD5 ni SHA-1 dans `Cargo.lock`.
fn integrite(cle: &[u8], m: &[u8]) -> Vec<u8> {
    const CALCUL: &str = "
import hashlib, hmac, sys
k, m = (bytes.fromhex(x) for x in sys.stdin.read().split())
print(hmac.new(hashlib.md5(k).digest(), m, 'sha1').hexdigest())
";
    let p = Command::new("python3")
        .args(["-I", "-c", CALCUL])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn();
    let mut p = p.expect("python3");
    let entree = format!("{} {}", hex(cle), hex(m));
    let mut tuyau = p.stdin.take().unwrap();
    tuyau.write_all(entree.as_bytes()).unwrap();
    drop(tuyau);
    let r = p.wait_with_output().unwrap();
    unhex(std::str::from_utf8(&r.stdout).unwrap().trim())
}

fn adresse(a: SocketAddrV4) -> Vec<u8> {
    let port = a.port() ^ (COOKIE >> 16) as u16;
    let ip = u32::from(*a.ip()) ^ COOKIE;
    [&[0, 1][..], &port.to_be_bytes(), &ip.to_be_bytes()].concat()
}

fn lire_adresse(v: &[u8]) -> SocketAddrV4 {
    let port = u16::from_be_bytes([v[2], v[3]]) ^ (COOKIE >> 16) as u16;
    let ip = u32::from_be_bytes(v[4..8].try_into().unwrap()) ^ COOKIE;
    SocketAddrV4::new(Ipv4Addr::from(ip), port)
}

fn champ(l: &Champs, k: u16) -> Option<&[u8]> {
    l.iter().find(|x| x.0 == k).map(|x| &x.1[..])
}

impl Place {
    pub fn prendre(relais: Relais) -> Self {
        let ou = relais.urls[0].strip_prefix("turn:").unwrap();
        let prise = UdpSocket::bind("127.0.0.1:0").unwrap();
        prise.connect(ou.split('?').next().unwrap()).unwrap();
        prise
            .set_read_timeout(Some(Duration::from_millis(200)))
            .unwrap();
        let mut x = Self {
            prise,
            relais,
            royaume: Vec::new(),
            nonce: Vec::new(),
            adresse: SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0),
        };
        let udp = vec![(UDP, vec![17, 0, 0, 0])];
        // Sans identifiants : refusé.
        let (sorte, r) = x.demander(ALLOUER, udp.clone());
        assert_eq!(sorte, ALLOUER | ERREUR);
        x.royaume = champ(&r, ROYAUME).unwrap().to_vec();
        x.nonce = champ(&r, NONCE).unwrap().to_vec();
        let (sorte, r) = x.demander(ALLOUER, udp);
        assert_eq!(
            sorte,
            ALLOUER | 0x0100,
            "identifiants refusés par le relais"
        );
        x.adresse = lire_adresse(champ(&r, PLACE).unwrap());
        x
    }

    fn demander(&self, sorte: u16, mut champs: Champs) -> (u16, Champs) {
        let id = alea();
        if !self.nonce.is_empty() {
            let r = &self.relais;
            champs.push((NOM, r.username.clone().into()));
            champs.push((ROYAUME, self.royaume.clone()));
            champs.push((NONCE, self.nonce.clone()));
            let cle = [
                r.username.as_bytes(),
                &self.royaume,
                r.credential.as_bytes(),
            ];
            // L'empreinte couvre l'en-tête, qui compte déjà sa place.
            champs.push((INTEGRITE, vec![0; 20]));
            let m = message(sorte, &id, &champs);
            let i = integrite(&cle.join(&b":"[..]), &m[..m.len() - 24]);
            champs.last_mut().unwrap().1 = i;
        }
        let m = message(sorte, &id, &champs);
        let mut b = [0; 2048];
        for _ in 0..50 {
            // Relais pas encore prêt : la prise le dit par une erreur.
            let _ = self.prise.send(&m);
            let n = match self.prise.recv(&mut b) {
                Ok(n) => n,
                Err(_) => {
                    std::thread::sleep(Duration::from_millis(20));
                    continue;
                }
            };
            if n < 20 || b[8..20] != id {
                continue;
            }
            let (mut l, mut o) = (Vec::new(), &b[20..n]);
            while let Some((&[a, b, c, d], reste)) = o.split_first_chunk() {
                let n = usize::from(u16::from_be_bytes([c, d]));
                l.push((u16::from_be_bytes([a, b]), reste[..n].to_vec()));
                o = &reste[n.next_multiple_of(4)..];
            }
            return (u16::from_be_bytes([b[0], b[1]]), l);
        }
        panic!("relais muet");
    }

    /// Canal vers la place de l'autre.
    pub fn lier(&self, autre: SocketAddrV4) {
        let numero = [&CANAL.to_be_bytes()[..], &[0, 0]].concat();
        let (sorte, _) = self.demander(LIER, vec![(NUMERO, numero), (VERS, adresse(autre))]);
        assert_eq!(sorte, LIER | 0x0100, "canal refusé");
    }

    pub fn envoyer(&self, o: &[u8]) {
        let n = (o.len() as u16).to_be_bytes();
        let m = [&CANAL.to_be_bytes()[..], &n, o].concat();
        self.prise.send(&m).unwrap();
    }

    pub fn recevoir(&self) -> Option<Vec<u8>> {
        let mut b = [0; 2048];
        let n = self.prise.recv(&mut b).ok()?;
        (b[..2] == CANAL.to_be_bytes()).then(|| b[4..n].to_vec())
    }
}
