//! Le vrai binaire du serveur, et ce que le réseau d'un téléphone fait : HTTP et WebSocket.
//!
//! Aucun client HTTP ni WebSocket dans `Cargo.lock` : ces deux-là, écrits sur `TcpStream`, ne font que
//! ce que l'essai demande (HTTP/1.1, une connexion par requête ; RFC 6455, messages binaires). Pas de
//! TLS : le serveur n'en a pas non plus, Caddy est devant lui. Tout ce qui passe est gardé, pour la
//! fouille.
use crate::relais::Turn;
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const FERMEE_NET: u16 = 1006;
/// Ce qu'un proxy ou une bibliothèque HTTP ajoute à une requête : jamais gardé ni redit.
pub const ENTETES: [(&str, &str); 4] = [
    ("X-Shh-Client-IP", "203.0.113.77"),
    ("User-Agent", "ReperUA/1.0"),
    ("Referer", "https://repere-referer.example/ReperRef"),
    ("Accept-Language", "xx-ReperLang"),
];

pub fn alea<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::fill(&mut b).unwrap();
    b
}

/// Une requête et sa réponse, octets du réseau.
pub struct Echange {
    pub chemin: String,
    pub session: bool,
    pub octets: Vec<u8>,
    /// Où commence la réponse.
    reponse: usize,
}

impl Echange {
    /// Corps de la requête.
    pub fn corps(&self) -> &[u8] {
        let o = &self.octets[..self.reponse];
        let fin = o.windows(4).position(|x| x == b"\r\n\r\n").unwrap();
        &o[fin + 4..]
    }

    pub fn a_entete(&self, nom: &str) -> bool {
        let l = [&self.octets[..self.reponse], &self.octets[self.reponse..]];
        l.iter().any(|o| {
            let fin = o.windows(4).position(|x| x == b"\r\n\r\n");
            let tete = String::from_utf8_lossy(&o[..fin.unwrap_or(0)]).to_lowercase();
            tete.contains(&format!("\r\n{nom}:"))
        })
    }

    pub fn reponse(&self) -> Option<Reponse> {
        lire_reponse(&self.octets[self.reponse..])
    }
}

/// Un message d'une connexion WebSocket, dans un sens ou dans l'autre.
pub struct Trame {
    pub connexion: u64,
    pub octets: Vec<u8>,
    /// Requêtes HTTP finies avant elle.
    pub requetes: usize,
}

pub struct Reponse {
    pub statut: u16,
    pub corps: Vec<u8>,
}

impl Reponse {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.corps).unwrap_or(Value::Null)
    }
}

/// Arrivé sur une connexion ; `Err` : finie, avec son code.
pub type Arrivee = (u64, Result<Vec<u8>, u16>);

pub struct Serveur {
    binaire: PathBuf,
    pub port: u16,
    pub donnees: PathBuf,
    secrets: PathBuf,
    proc: Option<Child>,
    port_relais: u16,
    /// Signalements ouverts : pour leur essai seulement.
    signalements: bool,
    _relais: Turn,
    /// `Date` de sa dernière réponse, WebSocket compris.
    pub date_ms: Cell<Option<u64>>,
    /// stdout et stderr de tous les lancements.
    pub sorties: Arc<Mutex<Vec<u8>>>,
    pub http: RefCell<Vec<Echange>>,
    pub trames: RefCell<Vec<Trame>>,
    connexions: RefCell<u64>,
    vers: Sender<Arrivee>,
    arrivees: Receiver<Arrivee>,
    /// Arrivées pour les téléphones pendant l'échange d'un fichier : à prendre avant les suivantes.
    pub cote: RefCell<VecDeque<Arrivee>>,
}

impl Serveur {
    pub fn lancer(binaire: &Path, relais: &Path, signalements: bool) -> Self {
        let dossier = std::env::temp_dir().join(format!("shh-reel-{}", hex(&alea::<8>())));
        let (donnees, secrets) = (dossier.join("donnees"), dossier.join("secrets"));
        for d in [&donnees, &secrets] {
            std::fs::create_dir_all(d).unwrap();
        }
        let secret = |nom: &str, octets: &[u8]| {
            let mut o = std::fs::OpenOptions::new();
            let f = o.write(true).create_new(true).mode(0o400);
            f.open(secrets.join(nom))
                .unwrap()
                .write_all(octets)
                .unwrap();
        };
        secret("cle", &alea::<32>());
        secret("turn", hex(&alea::<32>()).as_bytes());
        // Port libre à cet instant : il doit être connu avant le lancement (origine des passkeys).
        let port = TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr());
        let port = port.unwrap().port();
        let port_relais = UdpSocket::bind("127.0.0.1:0").and_then(|l| l.local_addr());
        let port_relais = port_relais.unwrap().port();
        let turn = Turn::lancer(relais, port_relais, &secrets.join("turn"));
        let (vers, arrivees) = channel();
        let mut s = Self {
            binaire: binaire.to_owned(),
            port,
            donnees,
            secrets,
            proc: None,
            port_relais,
            signalements,
            _relais: turn,
            date_ms: Cell::new(None),
            sorties: Arc::default(),
            http: RefCell::default(),
            trames: RefCell::default(),
            connexions: RefCell::new(0),
            vers,
            arrivees,
            cote: RefCell::default(),
        };
        s.relancer();
        s
    }

    /// Tout ferme, comme le fait le panneau (D42-267).
    pub fn fermer(&self, texte: &str, retour: u64) {
        let f = serde_json::json!({ "texte": texte, "retour": retour });
        std::fs::write(self.donnees.join("ferme"), f.to_string()).unwrap();
    }

    pub fn ouvrir(&self) {
        std::fs::remove_file(self.donnees.join("ferme")).unwrap();
    }

    /// Le propriétaire bannit ce compte à la ligne de commande ; son numéro.
    pub fn bannir(&self, pseudo: &str) -> String {
        let mut p = Command::new(&self.binaire)
            .args(["admin", "bannir", "-", "--motif", "6"])
            .env_clear()
            .env("SHH_DATA_DIR", &self.donnees)
            .env("SHH_ORIGIN", self.origine())
            .env("SHH_COMPTES", "1")
            .env("SHH_COMPTES_CLE_FILE", self.secrets.join("cle"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        p.stdin
            .take()
            .unwrap()
            .write_all(pseudo.as_bytes())
            .unwrap();
        let r = p.wait_with_output().unwrap();
        assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
        let s = String::from_utf8(r.stdout).unwrap();
        let debut = s.find("B-").unwrap();
        s[debut..debut + 17].to_owned()
    }

    /// Même dossier, même port.
    pub fn relancer(&mut self) {
        assert!(self.proc.is_none());
        let mut p = Command::new(&self.binaire);
        p.arg("serve").env_clear();
        if self.signalements {
            p.env("SHH_SIGNALEMENTS", "1")
                .env("SHH_MOMENTS_PUBLICS", "1");
        }
        let mut p = p
            .env("SHH_DATA_DIR", &self.donnees)
            .env("SHH_LISTEN", format!("127.0.0.1:{}", self.port))
            .env("SHH_ORIGIN", self.origine())
            .env("SHH_COMPTES", "1")
            .env("SHH_COMPTES_CLE_FILE", self.secrets.join("cle"))
            .env(
                "SHH_TURN_URLS",
                format!("turn:127.0.0.1:{}?transport=udp", self.port_relais),
            )
            .env("SHH_TURN_SECRET_FILE", self.secrets.join("turn"))
            .env("SHH_FICHIERS", "1")
            .env("SHH_CANAUX", "1")
            .env("SHH_STORAGE_MAX", "1073741824")
            // La fouille lit la mémoire du serveur ; la production garde ce durcissement.
            .env("SHH_DISABLE_DUMPABLE_HARDENING", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("binaire du serveur (make test-moteur-serveur)");
        let debut = self.sorties.lock().unwrap().len();
        let l: [Box<dyn Read + Send>; 2] = [
            Box::new(p.stdout.take().unwrap()),
            Box::new(p.stderr.take().unwrap()),
        ];
        for mut flux in l {
            let sorties = self.sorties.clone();
            std::thread::spawn(move || {
                let mut b = [0; 4096];
                while let Ok(n @ 1..) = flux.read(&mut b) {
                    sorties.lock().unwrap().extend_from_slice(&b[..n]);
                }
            });
        }
        self.proc = Some(p);
        for _ in 0..1000 {
            let pret = String::from_utf8_lossy(&self.sorties.lock().unwrap()[debut..])
                .contains("SHH_LISTENING ");
            if pret {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let sorties = String::from_utf8_lossy(&self.sorties.lock().unwrap()).into_owned();
        panic!("serveur muet : {sorties}");
    }

    /// Arrêt brutal (SIGKILL).
    pub fn tuer(&mut self) {
        let mut p = self.proc.take().unwrap();
        p.kill().unwrap();
        p.wait().unwrap();
    }

    pub fn pid(&self) -> u32 {
        self.proc.as_ref().unwrap().id()
    }

    pub fn origine(&self) -> String {
        format!("http://localhost:{}", self.port)
    }

    /// Une requête, sur sa propre connexion. Aucune réponse : `None`.
    pub fn requete(
        &self,
        methode: &str,
        chemin: &str,
        entetes: &[(&str, String)],
        corps: Option<(&str, &[u8])>,
    ) -> Option<Reponse> {
        let mut m = format!(
            "{methode} {chemin} HTTP/1.1\r\nHost: localhost:{}\r\nConnection: close\r\n",
            self.port
        );
        for (k, v) in ENTETES {
            m += &format!("{k}: {v}\r\n");
        }
        for (k, v) in entetes {
            m += &format!("{k}: {v}\r\n");
        }
        if let Some((sorte, c)) = corps {
            m += &format!("Content-Type: {sorte}\r\nContent-Length: {}\r\n", c.len());
        }
        let mut octets = (m + "\r\n").into_bytes();
        octets.extend_from_slice(corps.map_or(&[], |c| c.1));
        let mut recu = Vec::new();
        let lu = TcpStream::connect(("127.0.0.1", self.port)).and_then(|mut s| {
            s.set_read_timeout(Some(Duration::from_secs(30)))?;
            s.write_all(&octets)?;
            s.read_to_end(&mut recu)
        });
        let reponse = octets.len();
        octets.extend_from_slice(&recu);
        self.http.borrow_mut().push(Echange {
            chemin: chemin.to_owned(),
            session: entetes.iter().any(|(k, _)| *k == "X-Shh-Session"),
            octets,
            reponse,
        });
        lu.ok()?;
        self.date_ms.set(date_ms(&recu));
        lire_reponse(&recu)
    }

    /// Connexion des boîtes, sans `Origin`, comme une app.
    pub fn connecter(&self) -> Option<Ws> {
        let mut flux = TcpStream::connect(("127.0.0.1", self.port)).ok()?;
        flux.set_nodelay(true).ok()?;
        let cle = base64(&alea::<16>());
        let m = format!(
            "GET /api/boxes/ws HTTP/1.1\r\nHost: localhost:{}\r\nUpgrade: websocket\r\n\
             Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {cle}\r\n{}: {}\r\n\r\n",
            self.port, ENTETES[0].0, ENTETES[0].1
        );
        flux.write_all(m.as_bytes()).ok()?;
        // Octet par octet : rien de la première trame n'est pris avec l'en-tête.
        let (mut tete, mut b) = (Vec::new(), [0]);
        while !tete.ends_with(b"\r\n\r\n") {
            flux.read_exact(&mut b).ok()?;
            tete.push(b[0]);
        }
        if tete.starts_with(b"HTTP/1.1 503 ") {
            return None;
        }
        assert!(tete.starts_with(b"HTTP/1.1 101 "), "WebSocket refusé");
        let date = date_ms(&tete);
        assert!(date.is_some(), "WebSocket ouvert sans heure");
        self.date_ms.set(date);
        *self.connexions.borrow_mut() += 1;
        let ws = Ws {
            numero: *self.connexions.borrow(),
            flux,
        };
        let (vers, numero, flux) = (self.vers.clone(), ws.numero, ws.flux.try_clone().ok()?);
        std::thread::spawn(move || {
            let code = lire_trames(flux, |m| drop(vers.send((numero, Ok(m)))));
            let _ = vers.send((numero, Err(code.unwrap_or(FERMEE_NET))));
        });
        Some(ws)
    }

    pub fn recevoir(&self, delai: Duration) -> Option<Arrivee> {
        let (n, m) = self.arrivees.recv_timeout(delai).ok()?;
        if let Ok(o) = &m {
            self.noter(n, o);
        }
        Some((n, m))
    }

    fn noter(&self, connexion: u64, octets: &[u8]) {
        let octets = octets.to_vec();
        self.trames.borrow_mut().push(Trame {
            connexion,
            octets,
            requetes: self.http.borrow().len(),
        });
    }
}

impl Drop for Serveur {
    fn drop(&mut self) {
        if self.proc.is_some() {
            self.tuer();
        }
        let _ = std::fs::remove_dir_all(self.donnees.parent().unwrap());
    }
}

pub struct Ws {
    pub numero: u64,
    flux: TcpStream,
}

impl Ws {
    pub fn envoyer(&mut self, srv: &Serveur, octets: &[u8]) {
        srv.noter(self.numero, octets);
        // Connexion morte : le lecteur le dit.
        let _ = self.flux.write_all(&trame(0x2, octets));
    }
}

impl Drop for Ws {
    fn drop(&mut self) {
        let _ = self.flux.shutdown(std::net::Shutdown::Both);
    }
}

/// Trame entière d'un client : masquée.
fn trame(sorte: u8, octets: &[u8]) -> Vec<u8> {
    let mut t = vec![0x80 | sorte];
    match octets.len() {
        n @ 0..126 => t.push(0x80 | n as u8),
        n @ 126..65536 => {
            t.push(0x80 | 126);
            t.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            t.push(0x80 | 127);
            t.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    let masque = alea::<4>();
    t.extend_from_slice(&masque);
    t.extend(octets.iter().zip(masque.iter().cycle()).map(|(o, m)| o ^ m));
    t
}

/// Messages du serveur, jusqu'à sa fermeture : son code.
fn lire_trames(mut flux: TcpStream, mut message: impl FnMut(Vec<u8>)) -> std::io::Result<u16> {
    let mut entier = Vec::new();
    loop {
        let mut tete = [0; 2];
        flux.read_exact(&mut tete)?;
        let mut n = u64::from(tete[1]);
        if n >= 126 {
            let mut l = [0; 8];
            flux.read_exact(&mut l[if n == 126 { 6 } else { 0 }..])?;
            n = u64::from_be_bytes(l);
        }
        let mut octets = vec![0; n as usize];
        flux.read_exact(&mut octets)?;
        match tete[0] & 0x0F {
            0x8 => {
                let code = octets.first_chunk().map(|c| u16::from_be_bytes(*c));
                return Ok(code.unwrap_or(1005));
            }
            0x9 => flux.write_all(&trame(0xA, &octets))?,
            0xA => {}
            _ => {
                entier.append(&mut octets);
                if tete[0] & 0x80 != 0 {
                    message(std::mem::take(&mut entier));
                }
            }
        }
    }
}

fn lire_reponse(recu: &[u8]) -> Option<Reponse> {
    let fin = recu.windows(4).position(|x| x == b"\r\n\r\n")?;
    let tete = std::str::from_utf8(&recu[..fin]).ok()?;
    let champ = |nom: &str| {
        let l = tete.lines().filter_map(|l| l.split_once(": "));
        let mut l = l.filter(|(k, _)| k.eq_ignore_ascii_case(nom));
        l.next().map(|(_, v)| v)
    };
    let mut corps = recu[fin + 4..].to_vec();
    if champ("Transfer-Encoding").is_some() {
        corps = recoller(&corps)?;
    } else if let Some(n) = champ("Content-Length") {
        (corps.len() == n.parse::<usize>().ok()?).then_some(())?;
    }
    Some(Reponse {
        statut: tete.get(9..12)?.parse().ok()?,
        corps,
    })
}

/// Corps envoyé par blocs.
fn recoller(mut m: &[u8]) -> Option<Vec<u8>> {
    let mut corps = Vec::new();
    loop {
        let fin = m.windows(2).position(|x| x == b"\r\n")?;
        let n = usize::from_str_radix(std::str::from_utf8(&m[..fin]).ok()?, 16).ok()?;
        if n == 0 {
            return Some(corps);
        }
        corps.extend_from_slice(m.get(fin + 2..fin + 2 + n)?);
        m = m.get(fin + 4 + n..)?;
    }
}

/// `Date: Wed, 30 Dec 2026 07:09:12 GMT` d'une réponse.
fn date_ms(recu: &[u8]) -> Option<u64> {
    let fin = recu.windows(4).position(|x| x == b"\r\n\r\n")?;
    let tete = std::str::from_utf8(&recu[..fin]).ok()?;
    let d = tete.lines().find_map(|l| l.strip_prefix("Date: "))?;
    let l: Vec<&str> = d.split([' ', ':']).collect();
    let n = |i: usize| l.get(i)?.parse::<u64>().ok();
    let mois = "JanFebMarAprMayJunJulAugSepOctNovDec".find(l.get(2)?)? as u64 / 3;
    // Jours depuis 1970, années qui commencent en mars.
    let (a, m) = if mois < 2 {
        (n(3)? - 1, mois + 10)
    } else {
        (n(3)?, mois - 2)
    };
    let jours = 365 * a + a / 4 - a / 100 + a / 400 + (153 * m + 2) / 5 + n(1)? - 1 - 719_468;
    Some((((jours * 24 + n(4)?) * 60 + n(5)?) * 60 + n(6)?) * 1000)
}

// ------------------------------------------------------------------------ fouille

pub fn hex(o: &[u8]) -> String {
    o.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn base64(o: &[u8]) -> String {
    let s = shhdrop_core::encoding::b64u(o);
    let s = s.replace('-', "+").replace('_', "/");
    let trous = s.len().next_multiple_of(4) - s.len();
    s + &"=".repeat(trous)
}

/// Ce qu'on cherche, sous toutes ses formes (celles de `web/e2e/scan.ts`).
#[derive(Clone)]
pub struct Aiguille {
    pub nom: String,
    formes: Vec<Vec<u8>>,
}

impl Aiguille {
    pub fn octets(nom: impl Into<String>, o: &[u8]) -> Self {
        assert!(o.len() >= 8, "aiguille trop courte");
        let mut formes = vec![o.to_vec()];
        // Au milieu d'un texte plus long, le base64 ne tombe pas toujours sur le même octet.
        for k in 0..3 {
            let l = &o[k..k + (o.len() - k) / 3 * 3];
            if l.len() >= 9 {
                formes.push(shhdrop_core::encoding::b64u(l).into());
                formes.push(base64(l).into());
            }
        }
        formes.push(hex(o).into());
        formes.push(hex(o).to_uppercase().into());
        let nom = nom.into();
        Self { nom, formes }
    }

    pub fn texte(nom: impl Into<String>, x: &str) -> Self {
        let mut a = Self::octets(nom, x.as_bytes());
        a.formes
            .push(x.encode_utf16().flat_map(u16::to_le_bytes).collect());
        a.formes
            .push(x.encode_utf16().flat_map(u16::to_be_bytes).collect());
        a
    }
}

/// Toutes les formes cherchées en un seul passage : des dizaines de Mio à relire.
pub struct Fouille<'a> {
    /// Deux premiers octets d'une forme.
    debuts: Vec<bool>,
    formes: HashMap<[u8; 8], Vec<(&'a str, &'a [u8])>>,
}

impl<'a> Fouille<'a> {
    pub fn de(l: &'a [Aiguille]) -> Self {
        let (mut debuts, mut formes) = (vec![false; 1 << 16], HashMap::<_, Vec<_>>::new());
        for (a, f) in l.iter().flat_map(|a| a.formes.iter().map(move |f| (a, f))) {
            debuts[usize::from(u16::from_be_bytes([f[0], f[1]]))] = true;
            let tete = *f.first_chunk().unwrap();
            formes.entry(tete).or_default().push((&*a.nom, &f[..]));
        }
        Self { debuts, formes }
    }

    /// Noms de ce qui se trouve dans `foin`.
    pub fn dans(&self, foin: &[u8]) -> BTreeSet<&'a str> {
        let mut vus = BTreeSet::new();
        let mut debut = 0;
        for (i, x) in foin.iter().enumerate() {
            debut = (debut << 8 | usize::from(*x)) & 0xFFFF;
            if !self.debuts[debut] || i == 0 {
                continue;
            }
            let ici = &foin[i - 1..];
            let l = ici.first_chunk().and_then(|t| self.formes.get(t));
            let l = l.into_iter().flatten().filter(|(_, f)| ici.starts_with(f));
            vus.extend(l.map(|(nom, _)| nom));
        }
        vus
    }
}

impl Serveur {
    fn fichiers(&self) -> Vec<PathBuf> {
        let (mut l, mut a_lire) = (Vec::new(), vec![self.donnees.clone()]);
        while let Some(d) = a_lire.pop() {
            for x in std::fs::read_dir(d).unwrap().map(|x| x.unwrap().path()) {
                if x.is_dir() {
                    a_lire.push(x)
                } else {
                    l.push(x)
                }
            }
        }
        l
    }

    /// Tout ce que le serveur a reçu, rendu, écrit ou dit : « où : quoi ».
    pub fn fouiller(&self, l: &[Aiguille]) -> BTreeSet<String> {
        let (fouille, mut vus) = (Fouille::de(l), self.fouiller_garde(l));
        let mut voir = |ou: &str, foin: &[u8]| {
            vus.extend(fouille.dans(foin).iter().map(|x| format!("{ou} : {x}")));
        };
        for e in self.http.borrow().iter() {
            voir(&e.chemin, &e.octets);
        }
        for t in self.trames.borrow().iter() {
            voir("WebSocket", &t.octets);
        }
        vus
    }

    /// Ce que le serveur garde ou dit : ses fichiers et ses sorties.
    pub fn fouiller_garde(&self, l: &[Aiguille]) -> BTreeSet<String> {
        let (fouille, mut vus) = (Fouille::de(l), BTreeSet::new());
        let mut voir = |ou: &str, foin: &[u8]| {
            vus.extend(fouille.dans(foin).iter().map(|x| format!("{ou} : {x}")));
        };
        for f in self.fichiers() {
            // Un fichier passager de SQLite a pu disparaître.
            let octets = std::fs::read(&f).unwrap_or_default();
            voir(
                &f.strip_prefix(&self.donnees).unwrap().to_string_lossy(),
                &octets,
            );
        }
        voir("sorties", &self.sorties.lock().unwrap());
        vus
    }

    /// Mémoire du serveur (`/proc`), zones où il écrit.
    pub fn fouiller_memoire(&self, l: &[Aiguille]) -> BTreeSet<String> {
        use std::os::unix::fs::FileExt;
        let p = format!("/proc/{}", self.pid());
        let mem = std::fs::File::open(format!("{p}/mem")).expect("mémoire du serveur illisible");
        let (fouille, mut vus) = (Fouille::de(l), BTreeSet::new());
        for z in std::fs::read_to_string(format!("{p}/maps"))
            .unwrap()
            .lines()
        {
            let (bornes, droits) = z.split_once(' ').unwrap();
            if !droits.starts_with("rw") {
                continue;
            }
            let (a, b) = bornes.split_once('-').unwrap();
            let n = |s| u64::from_str_radix(s, 16).unwrap();
            let (mut a, b) = (n(a), n(b));
            // Fenêtres qui se recouvrent plus que la plus longue des formes.
            let mut octets = vec![0; 2 << 20];
            while a < b {
                let taille = octets.len().min((b - a) as usize);
                let lu = mem.read_at(&mut octets[..taille], a).unwrap_or(0);
                // Pages jamais touchées.
                if octets[..lu].iter().any(|x| *x != 0) {
                    vus.extend(fouille.dans(&octets[..lu]).iter().map(|x| (*x).to_owned()));
                }
                a += if a + taille as u64 == b {
                    taille
                } else {
                    taille - 4096
                } as u64;
            }
        }
        vus
    }

    /// Lignes d'une requête SQL : nombres, textes, octets en hexadécimal. Par le module `sqlite3` de
    /// Python : aucune bibliothèque SQLite dans `Cargo.lock`.
    pub fn sql(&self, base: &str, requete: &str) -> Vec<Vec<Value>> {
        const LIRE: &str = "
import json, sqlite3, sys
b = sqlite3.connect('file:' + sys.argv[1] + '?mode=ro', uri=True)
v = lambda x: x.hex() if isinstance(x, bytes) else x
print(json.dumps([[v(x) for x in l] for l in b.execute(sys.argv[2])]))
";
        let base = self.donnees.join(base);
        serde_json::from_str(&python(LIRE, &[base.as_os_str(), requete.as_ref()])).unwrap()
    }

    /// Écriture dans une base du serveur en marche : ce qu'il faudrait des jours pour provoquer.
    pub fn sql_ecrire(&self, base: &str, requete: &str) {
        const ECRIRE: &str = "
import sqlite3, sys
b = sqlite3.connect(sys.argv[1], timeout=10)
assert b.execute(sys.argv[2]).rowcount == 1
b.commit()
";
        let base = self.donnees.join(base);
        python(ECRIRE, &[base.as_os_str(), requete.as_ref()]);
    }

    /// Lignes de toutes les bases : table, textes et octets bout à bout, nombres.
    pub fn lignes(&self) -> Vec<(String, Vec<u8>, String)> {
        const LIRE: &str = "
import sqlite3, sys
for f in sys.argv[1:]:
    b = sqlite3.connect('file:' + f + '?mode=ro', uri=True)
    b.text_factory = bytes
    for (t,) in b.execute(\"SELECT name FROM sqlite_master WHERE type = 'table'\").fetchall():
        for l in b.execute('SELECT * FROM \"' + t.decode() + '\"'):
            o, n = (([x for x in l if isinstance(x, bytes) == y]) for y in (True, False))
            print(t.decode(), b'|'.join(o).hex(), n, sep=';')
";
        let l = self.fichiers().into_iter();
        let bases = l.filter(|f| f.extension().is_some_and(|e| e == "db"));
        let bases: Vec<_> = bases.collect();
        let bases: Vec<_> = bases.iter().map(|b| b.as_os_str()).collect();
        let l = python(LIRE, &bases);
        let l = l.lines().map(|l| {
            let mut l = l.splitn(3, ';');
            let mut x = || l.next().unwrap();
            (x().to_owned(), unhex(x()), x().to_owned())
        });
        l.collect()
    }
}

fn python(programme: &str, arguments: &[&std::ffi::OsStr]) -> String {
    let mut p = Command::new("python3");
    let r = p
        .args(["-I", "-c", programme])
        .args(arguments)
        .output()
        .expect("python3");
    assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
    String::from_utf8(r.stdout).unwrap()
}

pub fn unhex(s: &str) -> Vec<u8> {
    let o = |i: usize| u8::from_str_radix(&s[i..i + 2], 16).unwrap();
    (0..s.len()).step_by(2).map(o).collect()
}
