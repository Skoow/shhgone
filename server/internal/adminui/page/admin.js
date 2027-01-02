// Poste de pilotage, servi par le programme du propriétaire (server/cmd/shhlire), qui seul voit la session. La page n'écrit que du
// texte (textContent), jamais de HTML.
'use strict';

// session : { fin } : annule ses requêtes en vol. null : fermée.
let session = null;

const $ = (id) => document.getElementById(id);

function el(nom, texte, classe) {
  const e = document.createElement(nom);
  if (texte !== undefined) e.textContent = texte;
  if (classe) e.className = classe;
  return e;
}

const SVG = 'http://www.w3.org/2000/svg'; // espace de noms XML, jamais chargé

// dessin : une icône de la page (symbole « d-… » d'index.html).
function dessin(nom) {
  const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use');
  s.setAttribute('class', 'dessin');
  s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', '#d-' + nom);
  s.append(u);
  return s;
}

function puce(nom, niveau) {
  const p = el('span', undefined, 'puce ' + niveau);
  p.append(dessin(nom));
  return p;
}

const nombre = new Intl.NumberFormat('fr-FR');

function octets(n) {
  const u = [n < 2 ? 'octet' : 'octets', 'Ko', 'Mo', 'Go', 'To']; // « 0 octet », « 1 octet »
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: i === 0 ? 0 : 1 }).format(n) + '\u00a0' + u[i];
}

function duree(s) {
  const j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  if (j > 0) return j + ' j ' + h + ' h';
  if (h > 0) return h + ' h ' + m + ' min';
  if (m > 0) return m + ' min';
  return s + ' s';
}

const pourcent = (a, b) => Math.floor(a / b * 100) + '\u00a0%';

function vider(e) { e.replaceChildren(); }

// neuf, poser : un conteneur est rempli à part, puis fondu dans la page. Seul ce qui change est
// touché : rien ne saute, le focus, la sélection et le défilement restent.
const neuf = (id) => $(id).cloneNode(false);
const poser = (d) => fondre($(d.id), d);

function fondre(vieux, x) {
  const v = [...vieux.childNodes], n = [...x.childNodes];
  n.forEach((b, i) => {
    const a = v[i];
    if (!a) vieux.append(b);
    else if (a.nodeName !== b.nodeName) a.replaceWith(b);
    else if (b.nodeType !== Node.ELEMENT_NODE) { if (a.data !== b.data) a.data = b.data; }
    else {
      for (const { name, value } of b.attributes) if (name !== 'style' && a.getAttribute(name) !== value) a.setAttribute(name, value);
      for (const { name } of [...a.attributes]) if (name !== 'style' && !b.hasAttribute(name)) a.removeAttribute(name);
      if (a.style.cssText !== b.style.cssText) a.style.cssText = b.style.cssText; // CSSOM : la CSP refuse l'attribut
      fondre(a, b);
    }
  });
  v.slice(n.length).forEach((a) => a.remove());
}

// pluriel : « 1 erreur », « 0 erreur », « 2 erreurs ».
function pluriel(n, un, plusieurs) {
  return nombre.format(n) + '\u00a0' + (Math.abs(n) >= 2 ? plusieurs : un);
}

function fait(dl, nom, valeur) {
  const dd = el('dd');
  dd.append(valeur);
  dl.append(el('dt', nom), dd);
}

function chiffre(dl, nom, valeur) {
  const d = el('div');
  d.append(el('dt', nom), el('dd', nombre.format(valeur)));
  dl.append(d);
}

// jauge : valeur face à son plafond. Au-delà de 80 % : ambre ; de grave : rouge. Largeur posée
// par CSSOM (style.width), permis par la CSP, qui n'interdit que les attributs style.
function jauge(parent, nom, valeur, max, texte, grave = 0.95) {
  const j = el('div', undefined, 'jauge');
  const l = el('div', undefined, 'ligne');
  l.append(el('span', nom), el('span', texte));
  j.append(l);
  if (max > 0) {
    const r = Math.min(Math.max(valeur / max, 0), 1);
    const b = el('div', undefined, 'barre-jauge ' + (r >= grave ? 'grave' : r >= 0.8 ? 'attention' : 'ok'));
    b.setAttribute('role', 'meter');
    b.setAttribute('aria-label', nom);
    b.setAttribute('aria-valuemin', '0');
    b.setAttribute('aria-valuemax', String(max));
    b.setAttribute('aria-valuenow', String(Math.min(valeur, max)));
    b.setAttribute('aria-valuetext', texte);
    const f = el('div', undefined, 'rempli');
    f.style.width = (r * 100).toFixed(1) + '%';
    b.append(f);
    j.append(b);
  }
  parent.append(j);
}

function afficher(e) {
  dernierEtat = e;
  const s = e.sante, h = e.historique;
  for (const x of document.querySelectorAll('.si-fichiers')) x.hidden = !s.fichiers_actif;

  const d = neuf('sante');
  fait(d, 'En marche depuis', duree(s.en_marche_depuis_s));
  fait(d, 'Adresse du site', s.origine || 'pas encore réglée');
  poser(d);

  dessinerMachine(e);
  appels(e);
  sections(s);
  $('historique-absent').hidden = !!h;
  afficherIndicateurs(e);
  if (s.comptes_actif) afficherComptes(e.comptes);
  dessinerKpis();
  dessinerCourbes();
  dessinerEvolution();
  if (h) { afficherResume(s, h); afficherErreurs(s, h); }
  for (const q of Object.keys(PAUSES)) boutonPause(q);
  annoncesEnCours();
  boutonFerme();
  etatRestauration();
  majPoints();
  majBoutons();
}

const dans = (jours) => (jours < 1 ? 'aujourd’hui' : 'dans ' + pluriel(jours, 'jour', 'jours'));

const enCoeurs = (n) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n / 1000);
const coeursSur = (a, b) => enCoeurs(a) + ' sur ' + enCoeurs(b) + '\u00a0' + (b >= 2000 ? 'cœurs' : 'cœur');
// octetsSur : « 3,1 sur 32 Go », tout dans l'unité du total.
function octetsSur(a, b) {
  const u = 1024 ** Math.floor(Math.log2(b) / 10), x = a / u;
  const n = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(Math.max(0.1, x));
  return (x === 0 ? '0' : x < 0.05 ? 'moins de ' + n : n) + ' sur ' + octets(b);
}

// ressources : la machine entière, et dans chacune ce que Shhgone a le droit d'y prendre :
// { nom, pris, max, sur, parts: [nom, pris, max] }. max à 0 : illisible ; pris négatif : pas encore mesuré.
function ressources(e) {
  const st = e.stockage, { processeur: p, memoire: m } = e.machine;
  const part = (nom, pris, max) => (max > 0 ? [[nom, pris, max]] : []);
  return [
    { nom: 'Processeur', pris: p.utilise, max: p.total, sur: coeursSur, parts: p.utilise < 0 ? [] : part('Shhgone', p.service, p.service_max) },
    { nom: 'Mémoire', pris: m.utilise, max: m.total, sur: octetsSur, parts: part('Shhgone', m.service, m.service_max) },
    { nom: 'Disque', pris: st.disque_total - st.disque_libre, max: st.disque_total, sur: octetsSur,
      parts: [...part('Messages en attente', st.messages, st.messages_max), ...(e.sante.fichiers_actif ? part('Fichiers en attente', st.fichiers, st.fichiers_max) : [])] },
  ];
}

const niveauDe = (pris, max) => (pris / max > 0.9 ? 'grave' : pris / max >= 0.8 ? 'attention' : 'ok');

function dessinerMachine(e) {
  const box = neuf('machine'), h = e.historique;
  for (const r of ressources(e)) {
    const c = el('div', undefined, 'ressource'), lisible = r.max > 0 && r.pris >= 0;
    jauge(c, r.nom, Math.max(0, r.pris), r.max, lisible ? r.sur(r.pris, r.max) : r.max > 0 ? 'mesure en cours' : 'illisible', 0.9);
    const dl = el('dl', undefined, 'parts');
    for (const [nom, pris, max] of r.parts) {
      fait(dl, nom, r.sur(pris, max));
      dl.lastChild.className = niveauDe(pris, max);
    }
    if (r.nom === 'Disque' && h) {
      for (const [nom, j] of [['Plein, à ce rythme', h.jours_disque_restants], e.sante.fichiers_actif && ['Fichiers pleins, à ce rythme', h.jours_plafond_restants]].filter(Boolean)) {
        if (j < 0) continue;
        fait(dl, nom, dans(j));
        dl.lastChild.className = j < 14 ? 'grave' : 'ok';
      }
    }
    c.append(dl);
    box.append(c);
  }
  poser(box);
}

// appels : le serveur ne voit pas les appels eux-mêmes, seulement les autorisations qu'il donne.
function appels(e) {
  const s = e.sante, u = e.usage, c = e.capacite;
  const ch = neuf('charge');
  jauge(ch, 'Téléphones connectés', Math.max(0, u.telephones), c.telephones_max,
    (u.telephones < 0 ? 'moins de 10' : nombre.format(u.telephones)) + ' sur ' + nombre.format(c.telephones_max));
  if (s.fichiers_actif) {
    jauge(ch, 'Fichiers en cours d’envoi', u.envois_en_cours, c.envois_max, nombre.format(u.envois_en_cours) + ' sur ' + nombre.format(c.envois_max));
    jauge(ch, 'Fichiers en cours de lecture', u.lectures_en_cours, c.lectures_max, nombre.format(u.lectures_en_cours) + ' sur ' + nombre.format(c.lectures_max));
  }
  poser(ch);
  const d = neuf('appels');
  faitPastille(d, 'Appels', s.appels_offerts ? 'ok' : 'neutre', s.appels_offerts ? 'Ouverts' : s.relais_turn ? 'Fermés' : 'Fermés : relais pas encore réglé');
  fait(d, 'Autorisations d’appel données depuis le démarrage', nombre.format(u.identifiants_turn));
  poser(d);
}

// Fonctions qui se mettent en pause (maintenance.Fonctions) : chacune sa page, son bouton et son état.
const PAUSES = { messages: 'Messages', appels: 'Appels', fichiers: 'Fichiers', position: 'Position', comptes: 'Nouveaux comptes', contacts: 'Nouveaux contacts' };

const enPause = (q) => !!dernierEtat && dernierEtat.sante.pauses.includes(q);

const estFerme = () => !!dernierEtat && dernierEtat.sante.ferme;

function boutonFerme() {
  const b = $('ferme-bouton'), f = estFerme();
  if (!b.dataset.arme) b.textContent = f ? 'Rouvrir' : 'Fermer l’app et le site';
  b.classList.toggle('detruire', !f);
  b.classList.toggle('agir', f);
  $('ferme-bandeau').hidden = !f;
  for (const x of document.querySelectorAll('.si-ouvert')) x.hidden = f;
}

// apercu : ce que l'app et le site affichent (mêmes phrases que web/src/i18n/fr.ts, « ferme.… »).
function apercu() {
  $('apercu-texte').textContent = $('ferme-texte').value.trim() || $('ferme-texte').placeholder;
  $('apercu-retour').textContent = $('ferme-retour').value ? 'Retour prévu vers ' + $('ferme-retour').value + '.' : '';
}

function boutonPause(q) {
  const b = $('pause-' + q);
  if (!b.dataset.arme) b.textContent = enPause(q) ? 'Reprendre' : 'Mettre en pause';
  if (q === 'comptes') maintenanceAnnoncee(dernierEtat ? dernierEtat.sante.maintenance : 'aucune');
}

// Annonces : message à tous et version minimale, sous le nom de leur champ dans l'état.
const ANNONCES = {
  message: { champ: 'message', envoyer: 'envoyer à tout le monde', faite: 'Message affiché.', refus: 'Message refusé : 120 caractères au plus.' },
  version: { champ: 'version_min', envoyer: 'bloquer les versions plus anciennes', faite: 'Mise à jour demandée.', refus: 'Version refusée : trois nombres, comme 1.4.0.' },
};

const annonce = (q) => (dernierEtat ? dernierEtat.sante[ANNONCES[q].champ] : '');

function annoncesEnCours() {
  for (const q of Object.keys(ANNONCES)) $(q + '-retirer').hidden = !annonce(q);
}

// Annoncée et annulée sur la machine (deploy/annonce.sh, README §5).
function maintenanceAnnoncee(m) {
  const p = $('maint-etat'), e = dernierEtat && dernierEtat.sante;
  p.hidden = !e || m === 'aucune' || !m;
  if (!p.hidden) {
    p.textContent = (m === 'imminente' ? 'Nouveaux comptes refusés jusqu’au redémarrage. ' : '') + 'Maintenance ' + (m === 'imminente' ? 'imminente' : 'annoncée') + ' : de ' + heureFr(e.maintenance_debut)
      + ' à ' + heureFr(e.maintenance_fin) + '. Pour l’annuler, sur le serveur : deploy/annonce.sh.';
  }
}

// ----- Session et lecture en direct -----
//
// La page redemande l'état PAUSE ms après chaque réponse, une seule demande à la fois : pas de
// connexion tenue ouverte, la session est vérifiée à chaque fois, et rien n'est demandé onglet caché ou
// fermé. Elle renvoie l'empreinte de ce qu'elle a (suite) : le serveur ne répond que ce qui a changé.
const PAUSE = 100;
const VIEUX = 3000; // sans réponse depuis plus longtemps : chiffres figés, dit clairement

let lu = 0; // heure de la dernière lecture réussie
let coupe = false; // dernière lecture ratée : chiffres figés, plus rien n'est envoyé d'autre
let connu = {}; // par chemin : { v, suite }, la dernière réponse entière et son empreinte
let reveiller = () => {};

const attendre = (ms) => new Promise((fini) => {
  const t = setTimeout(fini, ms);
  reveiller = () => { clearTimeout(t); fini(); };
});

// CHIFFRES : tout ce que la session a rempli, vidé quand elle ferme.
const CHIFFRES = '#tableau :is(dl, tbody, .lignes, .lampes, .nouvelles, .tuiles, .kpis, .courbes, .liste, .resultat, .verdict, #principale, #t-principale, #machine, #charge, #evolution, #bannis-total, #pouls-sous)';

// fermer : les requêtes en vol annulées, les chiffres et les textes lus effacés, et la page revient à l'entrée. Appelée dès que le
// serveur refuse la session.
function fermer(message) {
  if (session) session.fin.abort();
  session = null;
  copie = null; actionsPossibles = false; points = [];
  connu = {}; coupe = false; dernierEtat = null; dernierEntretien = null; entretienRate = false; finis = { jours: [], mois: [] }; finisRates = false;
  oublierVersions();
  bannisVus = ''; gensVus = ''; momentsVus = ''; canauxVus = ''; dossiersVus = ''; numero = ''; leve = null; moisChoisi = 0; page = 0;
  for (const b of document.querySelectorAll('.arme')) desarmer(b);
  for (const e of document.querySelectorAll(CHIFFRES)) vider(e);
  $('tableau').hidden = true;
  $('entree').hidden = false;
  $('lecture').close();
  $('bannir').reset();
  $('ban-numero').reset();
  $('entree-erreur').textContent = message;
}

// Page quittée : rien ne reste à l'écran si le navigateur la garde.
addEventListener('pagehide', () => fermer(''));
addEventListener('pageshow', (ev) => { if (ev.persisted) ouvrir(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) reveiller(); });
$('quitter').addEventListener('click', async () => {
  const r = await appel('POST', '/sortir', '').catch(() => null);
  fermer(r && (r.ok || r.statut === 404) ? 'Session fermée.' : 'Serveur injoignable : la session est fermée ici seulement. Partout : sudo deploy/admin-lien.sh --couper.');
  $('reessayer').focus();
});

// heureServeur : en secondes ; l'horloge de cet appareil peut être fausse.
let decalage = 0; // du serveur, en ms (en-tête Date)
const heureServeur = () => Math.floor((Date.now() + decalage) / 1000);

async function appel(methode, chemin, corps) {
  const s = session;
  if (!s) throw new Error('session fermée');
  const r = await fetch(chemin, {
    method: methode, body: corps, cache: 'no-store', credentials: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer',
    ...(corps === undefined ? {} : { headers: { 'Content-Type': 'text/plain' } }),
    // Tunnel figé : la lecture échoue. Actions : au-delà de l'échéance du serveur (20 s).
    signal: AbortSignal.any([s.fin.signal, AbortSignal.timeout(methode === 'GET' ? 5000 : corps instanceof File ? 3600000 : chemin === '/lire' ? 300000 : 30000)]),
  });
  const date = Date.parse(r.headers.get('Date'));
  if (date) decalage = date - Date.now();
  const lu = await r.json().catch(() => null);
  if (session !== s) throw new Error('session fermée');
  return { ok: r.ok, statut: r.status, json: lu };
}

// relire : ce qui a changé depuis la dernière lecture de chemin, fondu dans ce qu'on a. change : vrai si
// quelque chose a bougé.
async function relire(chemin) {
  const c = connu[chemin] ||= { v: {}, suite: '' };
  const r = await appel('POST', chemin, c.suite);
  if (!r.ok || !r.json) return r;
  r.change = !!r.json.suite || !c.suite;
  const { suite, ...v } = r.json;
  Object.assign(c.v, v);
  c.suite = suite || c.suite;
  return { ...r, json: c.v };
}

// rafraichir : 'ok', 'refus' (session finie ou coupée), 'version' (réponse que cette page ne comprend pas) ou 'injoignable'.
async function rafraichir() {
  let r;
  try { r = await relire('/api/state'); } catch { return 'injoignable'; }
  if (!r.ok || !r.json) return r.statut === 404 ? 'refus' : 'injoignable';
  const reprise = coupe;
  coupe = false;
  try {
    if (r.change || reprise) afficher(r.json);
  } catch {
    return 'version';
  }
  lu = Date.now();
  fraicheur();
  return 'ok';
}

// fraicheur : « En direct », ou depuis quand les chiffres sont figés (relu chaque seconde).
function fraicheur() {
  if (!session || !lu) return;
  const age = Date.now() - lu, f = $('fraicheur');
  if (age > VIEUX && !document.hidden) coupe = true;
  f.textContent = coupe ? 'Figé depuis ' + duree(Math.floor(age / 1000)) : 'En direct';
  f.classList.toggle('fige', coupe);
  $('perdu').hidden = !coupe;
  $('tableau').classList.toggle('fige', coupe);
  if (coupe) for (const b of document.querySelectorAll('.arme')) desarmer(b);
  majBoutons();
}
setInterval(fraicheur, 1000);

// majBoutons : les boutons qui demandent quelque chose au serveur, bloqués pendant une coupure ou tant
// qu'ils sont occupés. aria-disabled plutôt que disabled : le bouton garde le focus.
function majBoutons() {
  for (const b of document.querySelectorAll('.serveur')) {
    const non = String(coupe || !!b.enVol || !!b.occupe);
    if (b.getAttribute('aria-disabled') !== non) b.setAttribute('aria-disabled', non);
  }
}

async function suivre(s) {
  let attente = 500;
  for (let tour = 0; session === s; tour++) {
    if (document.hidden) { await attendre(60000); continue; }
    const r = await rafraichir();
    if (session !== s) return;
    if (r === 'refus' || r === 'version') { fermer(ENTREE[r] || FINIE); return; }
    if (r === 'injoignable') {
      // Le serveur retrouvé a pu redémarrer : historique et version sont à relire.
      coupe = true; finisVieux = true; oublierVersions();
      fraicheur();
      await attendre(attente = Math.min(attente * 2, 10000));
      continue;
    }
    attente = 500;
    suivreHistorique();
    suivreBannis();
    suivreGens();
    suivreMoments();
    suivreCanaux();
    suivreDossiers();
    if (tour % 10 === 0) {
      chargerEntretien();
      if (!versionsLues) chargerVersions();
    }
    await attendre(PAUSE);
  }
}

const ENTREE = {
  refus: '',
  lien: 'Ce lien a déjà servi, ou date de plus de 10 minutes.',
  version: 'Ce programme et le serveur ne sont pas de la même version : reprendre celui de la dernière version publiée.',
  injoignable: 'Serveur injoignable. La fenêtre du programme dit pourquoi.',
};

const FINIE = 'Session finie ou coupée.';

// lienRecu : le lien, retiré aussitôt de l'adresse et de l'historique ; '' : aucun.
function lienRecu() {
  const l = location.hash.slice(1);
  if (!/^[\w-]{43}$/.test(l)) return '';
  history.replaceState(null, '', '/');
  return l;
}

// ouvrir : avec un lien, qui ne sert qu'une fois, ou avec la session que ce navigateur a déjà.
async function ouvrir(lien) {
  fermer('');
  const s = session = { fin: new AbortController() };
  let r = 'ok';
  if (lien) {
    const e = await appel('POST', '/entrer', lien).catch(() => null);
    if (session !== s) return;
    r = !e || e.statut !== 404 && !e.ok ? 'injoignable' : e.ok ? 'ok' : 'lien';
  }
  if (r === 'ok') r = await rafraichir();
  if (session !== s) return;
  if (r !== 'ok') { fermer(ENTREE[r]); return; }
  $('entree').hidden = true;
  $('tableau').hidden = false;
  suivre(s);
}
$('reessayer').addEventListener('click', () => ouvrir(''));

for (const q of Object.keys(PAUSES)) {
  confirmer($('pause-' + q), () => {
    // Décidé au premier appui : un autre onglet peut changer l'état avant le second.
    const pause = !enPause(q);
    return [pause ? 'mettre en pause' : 'reprendre', async () => {
      const r = await envoyer('POST', '/api/pause', { fonction: q, pause });
      if (!r) return;
      $('pause-' + q + '-resultat').textContent = r.ok ? (pause ? 'En pause.' : 'C’est reparti.') : PAS_SUR;
      reveiller();
    }];
  });
}

for (const [q, a] of Object.entries(ANNONCES)) {
  const champ = $(q + '-texte'), poser = async (texte, fait) => {
    const r = await envoyer('POST', '/api/' + q, { texte });
    if (!r) return;
    $(q + '-resultat').textContent = r.ok ? fait : r.statut === 400 ? a.refus : PAS_SUR;
    if (r.ok) champ.value = '';
    reveiller();
  };
  champ.addEventListener('input', () => desarmer($(q + '-poser')));
  confirmer($(q + '-poser'), () => {
    const texte = champ.value.trim();
    if (!champ.reportValidity() || !texte) return null;
    return [a.envoyer, () => poser(texte, a.faite)];
  });
  confirmer($(q + '-retirer'), () => ['retirer', () => poser('', 'Retiré.')]);
  $('dire-' + q).addEventListener('submit', (ev) => { ev.preventDefault(); $(q + '-poser').click(); });
}

// prochaine : secondes Unix de la prochaine fois qu'il sera « HH:MM », ou 0 sans heure.
function prochaine(hm) {
  if (!hm) return 0;
  const d = new Date(), [h, m] = hm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return Math.floor(d.getTime() / 1000);
}

for (const id of ['ferme-texte', 'ferme-retour']) $(id).addEventListener('input', () => { desarmer($('ferme-bouton')); apercu(); });
apercu();
confirmer($('ferme-bouton'), () => {
  const f = estFerme(), texte = $('ferme-texte').value.trim(), hm = $('ferme-retour').value;
  return [f ? 'rouvrir pour tout le monde' : 'fermer pour tout le monde', async () => {
    const r = f ? await envoyer('POST', '/api/open') : await envoyer('POST', '/api/close', { texte, retour: prochaine(hm) });
    if (!r) return;
    $('ferme-resultat').textContent = r.ok ? (f ? 'Tout est rouvert.' : 'App et site fermés.')
      : r.statut === 400 ? 'Message ou heure refusés. Rien n’est fermé.' : PAS_SUR;
    if (r.ok && !f) { $('fermer').reset(); apercu(); }
    reveiller();
  }];
});
$('fermer').addEventListener('submit', (ev) => { ev.preventDefault(); $('ferme-bouton').click(); });

// ---------------------------------------------------------------------------------------
// Bannissements et comptes : des nombres et des identifiants de bannissement « B-… », jamais d'adresse. Un nom
// n'arrive que s'il est public (contenu signalé) ou cherché par le propriétaire.

const CATEGORIES = ['Terrorisme', 'Abus sexuels sur mineurs', 'Contenu sexuel non consenti', 'Violence ou menaces',
  'Haine ou discrimination', 'Harcèlement', 'Piratage ou logiciel malveillant', 'Arnaque',
  'Données personnelles exposées', 'Autre'];

let comptesActifs = false;
let fichiersActifs = false;
let signalementsActifs = false, momentsActifs = false, canauxActifs = false;
let page = 0;
let bannisVus = ''; // nombre de bannis et jour de la liste affichée
let numero = ''; // « B-… » cherché ; vide : toute la liste
let leve = null; // { rang, li } : la ligne du bannissement qu'on vient de lever, laissée à sa place
let listesBannis = 0; // listes demandées

function dateFr(d) {
  if (!d) return '';
  const [a, m, j] = d.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, j)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  // « 1er décembre », jamais « 1 décembre ».
  return j === 1 ? t.replace(/^1 /, '1er ') : t;
}

// sections : rubrique et pages du compte montrées seulement avec SHH_COMPTES=1, celles des fichiers seulement s'ils sont ouverts.
function sections(s) {
  comptesActifs = !!s.comptes_actif;
  fichiersActifs = !!s.fichiers_actif;
  signalementsActifs = !!s.signalements_actif;
  momentsActifs = !!s.moments_actif;
  canauxActifs = !!s.canaux_actif;
  montrerVue();
}

// confirmer : second appui sur le même bouton (texte « Confirmer : … ») dans les 5 secondes. preparer
// rend, au premier appui, [texte, action], ou rien s'il manque quelque chose. Un double-clic ou une touche
// tenue ne confirme rien.
function confirmer(bouton, preparer) {
  let action = null, dernier = 0;
  bouton.addEventListener('click', async (ev) => {
    ev.preventDefault();
    if (bouton.getAttribute('aria-disabled') === 'true') return;
    const presse = Date.now() - dernier < 400;
    dernier = Date.now();
    if (!bouton.dataset.arme) {
      const pret = preparer();
      if (!pret) return;
      const texte = pret[0];
      action = pret[1];
      bouton.dataset.texte = bouton.textContent;
      bouton.dataset.arme = '1';
      bouton.textContent = 'Confirmer : ' + texte;
      bouton.classList.add('arme');
      bouton.minuterie = setTimeout(() => desarmer(bouton), 5000);
      return;
    }
    if (presse) return;
    desarmer(bouton);
    bouton.enVol = true;
    majBoutons();
    try { await action(); } finally { bouton.enVol = false; majBoutons(); }
  });
}

function desarmer(b) {
  clearTimeout(b.minuterie);
  if (b.dataset.arme) b.textContent = b.dataset.texte;
  delete b.dataset.arme;
  b.classList.remove('arme');
}

const PAS_SUR = 'Pas de réponse claire du serveur : mieux vaut lire l’état avant de recommencer.';

// envoyer : corps JSON, ou texte tel quel (jamais dans l'URL). Session refusée (404) : session fermée. Rend la
// réponse, ou null si la session vient d'être fermée. Rien ne part pendant une coupure : ce port peut être
// repris par un autre programme.
async function envoyer(methode, chemin, objet) {
  if (coupe) return { ok: false, statut: 0, json: null };
  const r = await appel(methode, chemin, typeof objet === 'object' && !(objet instanceof File) ? JSON.stringify(objet) : objet)
    .catch(() => ({ ok: false, statut: 0, json: null }));
  if (r.statut === 404) {
    fermer(FINIE);
    return null;
  }
  return session ? r : null;
}

function messageErreur(r) {
  if (r.statut === 429) return 'Refusé : 20 bannissements ou levées par heure au plus, pour limiter les dégâts si la session est volée. À refaire plus tard.';
  return PAS_SUR;
}

const motifBan = (b) => CATEGORIES[b.motif - 1].toLowerCase();

// ----- Bannissements -----

// suivreBannis : liste relue quand leur nombre ou le jour change, jamais pendant une confirmation.
function suivreBannis() {
  const e = dernierEtat;
  if (!e || !e.comptes) return;
  const cle = e.comptes.bannis + ' ' + (e.historique ? e.historique.jour : 0);
  if (cle === bannisVus || document.querySelector('#bannis .arme')) return;
  bannisVus = cle;
  chargerBannis();
}

async function chargerBannis() {
  const n = ++listesBannis;
  const r = await envoyer('POST', '/api/banned', numero ? { id: numero } : { page });
  if (!r || n !== listesBannis) return;
  const box = $('bannis'), dire = (t) => { $('bannis-total').textContent = t; };
  $('ban-tous').hidden = !numero;
  if (numero && (r.statut === 400 || r.ok && r.json && r.json.introuvable)) {
    dire(r.ok ? 'Aucun bannissement avec ce numéro.' : 'Numéro incomplet : il ressemble à B-7KQ2-M9XA-4C1FZ.');
    box.replaceChildren();
    $('bannis-pages').hidden = true;
    return;
  }
  if (!r.ok || !r.json) {
    dire('Lecture impossible, nouvel essai en cours.');
    setTimeout(() => { bannisVus = ''; }, 2000);
    return;
  }
  const { bannis, total, par_page: parPage, dossier } = r.json;
  if (page > 0 && bannis.length === 0) { page--; return chargerBannis(); }
  const debut = page * parPage;
  dire(numero ? '' : total === 0 ? 'Personne' : total > parPage ? (debut + 1) + ' à ' + (debut + bannis.length) + ' sur ' + nombre.format(total) : nombre.format(total));
  $('bannis-pages').hidden = total <= parPage;
  $('page-avant').disabled = page === 0;
  $('page-apres').disabled = debut + bannis.length >= total;
  // Une ligne déjà là est reprise telle quelle : le focus et la sélection restent.
  const la = new Map([...box.children].map((li) => [li.cle, li])), focus = document.activeElement;
  const lignes = bannis.map((b) => la.get(cleBanni(b, dossier)) || ligneBanni(b, dossier));
  if (leve) lignes.splice(Math.min(leve.rang, lignes.length), 0, leve.li);
  box.replaceChildren(...lignes);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  majBoutons();
}

const cleBanni = (b, dossier) => b.id + b.efface + (dossier ? JSON.stringify(dossier) : '');

// ligneBanni : dossier : ses signalements, pour un seul numéro cherché.
function ligneBanni(b, dossier) {
  const li = el('li'), texte = el('div'), tete = el('p', undefined, 'tete');
  li.cle = cleBanni(b, dossier);
  tete.append(el('span', b.id, 'code'), pastille(b.efface ? 'attention' : 'neutre', b.efface ? 'Bloqué' : 'Effacé'));
  texte.append(tete, el('p', 'Banni le ' + dateFr(b.debut) + ' pour ' + motifBan(b)
    + (b.efface ? '. Sera effacé le ' + dateFr(b.efface) + '.' : '. Compte effacé.'), 'meta'));
  if (dossier) {
    texte.append(el('p', 'Signalé par ' + pluriel(dossier.gens, 'personne', 'personnes') + ' : '
      + dossier.motifs.map((m) => MOTIFS[m.motif - 1] + ' (' + m.total + ')').join(', '), 'meta'), ...avantDe(dossier));
  } else if (numero && b.efface && signalementsActifs) texte.append(el('p', 'Aucun signalement gardé : banni par son nom.', 'meta'));
  const lever = el('button', 'Débloquer', 'discret serveur'), resultat = el('p', '', 'resultat');
  lever.type = 'button';
  resultat.setAttribute('role', 'status');
  confirmer(lever, () => [b.efface ? 'rendre le compte' : 'libérer le pseudo et les passkeys', async () => {
    const r = await envoyer('POST', '/api/banned/action', { id: b.id, action: 'lever' });
    if (!r) return;
    if (!r.ok || !r.json) { resultat.textContent = messageErreur(r); return; }
    // La ligne reste à sa place, sans bouton, jusqu'au changement de page.
    const a = r.json.avant;
    leve = { rang: [...$('bannis').children].indexOf(li), li };
    li.className = 'leve';
    li.cle = '';
    li.tabIndex = -1;
    li.replaceChildren(el('p', b.id + (!a ? ' était déjà levé.' : a.efface ? ' levé : le compte est rendu, tel qu’il était.'
      : ' levé : le pseudo et les passkeys peuvent resservir. Le compte, effacé, ne revient pas.')));
    li.focus({ preventScroll: true });
  }]);
  li.append(texte, lever);
  if (dossier) li.append(boutonLire('Lire les textes', 'Signalements de ' + b.id, { n: dossier.n }));
  li.append(resultat);
  return li;
}

// voirPage : autre page ou autre recherche, montrée depuis le haut de la liste.
function voirPage(p) {
  page = p;
  leve = null;
  chargerBannis();
  const t = document.querySelector('#p-moderation-bannis h3');
  t.focus({ preventScroll: true });
  t.scrollIntoView({ block: 'nearest' });
}
$('page-avant').addEventListener('click', () => voirPage(page - 1));
$('page-apres').addEventListener('click', () => voirPage(page + 1));
$('ban-numero').addEventListener('submit', (ev) => {
  ev.preventDefault();
  chercherBan($('ban-id').value.trim());
});
function chercherBan(n) {
  numero = n;
  page = 0;
  leve = null;
  chargerBannis();
}
$('ban-tous').addEventListener('click', () => {
  $('ban-numero').reset();
  numero = '';
  chargerBannis();
  $('ban-id').focus();
});

['Choisir un motif', ...CATEGORIES].forEach((c, i) => {
  const o = el('option', c);
  o.value = i ? String(i) : '';
  $('bannir-motif').append(o);
});

// Bannir par pseudo exact : le champ est vidé avant l'envoi.
$('bannir-cible').addEventListener('input', () => desarmer($('bannir-bouton')));
$('bannir-motif').addEventListener('change', () => desarmer($('bannir-bouton')));
confirmer($('bannir-bouton'), () => {
  const res = $('bannir-resultat'), manque = !$('bannir-cible').value.trim() ? 'bannir-cible' : !$('bannir-motif').value ? 'bannir-motif' : '';
  res.textContent = { 'bannir-cible': 'Écris le pseudo.', 'bannir-motif': 'Choisis un motif.' }[manque] || '';
  if (manque) { $(manque).focus(); return null; }
  return ['bannir ce compte', async () => {
    const pseudo = $('bannir-cible').value.trim(), motif = Number($('bannir-motif').value);
    $('bannir').reset();
    const r = await envoyer('POST', '/api/ban', { pseudo, motif });
    if (!r) return;
    if (r.ok && r.json && r.json.introuvable) res.textContent = 'Aucun compte actif avec ce pseudo exact, ou il est déjà banni. Rien n’a été fait.';
    else if (r.ok && r.json) res.textContent = 'Compte banni. Son numéro : ' + r.json.ban.id + '. Il sera effacé le ' + dateFr(r.json.ban.efface) + '.';
    else if (r.statut === 400) res.textContent = 'Ce n’est pas un pseudo. Rien n’a été fait.';
    else res.textContent = messageErreur(r);
    reveiller();
  }];
});
$('bannir').addEventListener('submit', (ev) => { ev.preventDefault(); $('bannir-bouton').click(); });

// ----- Signalements et blocages (D42-208) -----

const MOTIFS = ['Harcèlement ou menaces', 'Arnaque', 'Se fait passer pour quelqu’un', 'Contenu sexuel non voulu', 'Danger pour un enfant', 'Autre',
  // D'un Moment public seulement.
  'Violence ou menaces', 'Photo de moi sans mon accord'];
const DUREES = ['', '24 heures', '3 jours', '7 jours', '30 jours'];
const VUES = { contestent: 'contestent', decider: 'a_decider', cours: 'en_cours' };
const ETAT_LEVE = 2, ETAT_GARDE = 3;
const PERSONNE = { contestent: 'Personne ne conteste.', decider: 'Personne à juger.', cours: 'Aucun blocage en cours.', nom: 'Aucun signalement en attente ni blocage en cours pour ce nom.' };
const combien = (e, champ) => (!e.moderation ? 'Base illisible' : e.moderation[champ] ? pluriel(e.moderation[champ], 'personne', 'personnes') : 'Personne');

let gensVus = ''; // page, nombres et minute de la liste affichée
let listesGens = 0;

// suivreGens : la liste de la page ouverte, relue quand un nombre change et chaque minute, jamais pendant une confirmation.
function suivreGens() {
  const { r, p } = ici(), m = dernierEtat && dernierEtat.moderation;
  if (r !== 'moderation' || !VUES[p] || !m) return;
  const cle = [p, ...Object.values(m), Math.floor(heureServeur() / 60)].join(' ');
  if (cle === gensVus || document.querySelector('#gens-' + p + ' .arme')) return;
  gensVus = cle;
  chargerGens(p);
}

async function chargerGens(p, pseudo) {
  const n = ++listesGens, r = await envoyer('POST', '/api/limited', p === 'nom' ? { vue: 'nom', pseudo } : { vue: VUES[p] });
  if (!r || n !== listesGens) return;
  const box = $('gens-' + p), etat = $('gens-' + p + '-etat');
  if (p === 'nom' && !r.ok) { box.replaceChildren(); etat.textContent = r.statut === 400 ? 'Ce n’est pas un nom de compte.' : PAS_SUR; return; }
  if (!r.ok || !r.json) {
    etat.textContent = 'Lecture impossible, nouvel essai en cours.';
    setTimeout(() => { gensVus = ''; }, 2000);
    return;
  }
  const { gens, total } = r.json;
  etat.textContent = total === 0 ? PERSONNE[p] : total > gens.length ? 'Les ' + gens.length + ' premières sur ' + nombre.format(total) + '.' : '';
  // Une ligne déjà là est reprise telle quelle ; une ligne décidée reste jusqu'au changement de page.
  const la = new Map([...box.children].map((li) => [li.cle, li])), focus = document.activeElement;
  const lignes = gens.map((g) => la.get(JSON.stringify(g)) || lignePersonne(g));
  [...box.children].forEach((li, i) => { if (li.decidee && li.isConnected) lignes.splice(Math.min(i, lignes.length), 0, li); });
  box.replaceChildren(...lignes);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  majBoutons();
}

// Un nom, ou le numéro « B-… » reçu par e-mail, qui ouvre la fiche du compte banni. Sans « B- », un nom de 13 signes peut
// ressembler à un numéro : il n'est pris pour un numéro que s'il en existe un.
$('chercher').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('gens-nom').replaceChildren();
  $('gens-nom-etat').textContent = '';
  const tape = $('chercher-nom').value.trim(), serre = tape.replace(/[\s\p{Pd}]/gu, '');
  if (/^(B?[0-9A-HJKMNP-TV-Z]{13})$/i.test(serre)) {
    const r = await envoyer('POST', '/api/banned', { id: tape });
    if (!r) return;
    if (r.ok && r.json && r.json.total === 1 || /^b\s*\p{Pd}/iu.test(tape) && serre.length === 14) {
      $('chercher').reset();
      $('ban-id').value = tape;
      location.hash = '#moderation/bannis';
      chercherBan(tape);
      return;
    }
  }
  chargerGens('nom', tape);
});

// avantDe : les blocages d'avant, un par ligne.
const avantDe = (g) => g.avant.map((a) => el('p', jourFr(a.debut) + ' : ' + MOTIFS[a.motif - 1] + ', ' + DUREES[a.niveau]
  + (a.etat === ETAT_LEVE ? ', levé' : a.etat === ETAT_GARDE ? ', maintenu' : ''), 'meta'));

// ----- Lecture : textes, photos et Moments s'ouvrent dans le programme, sur cet ordinateur (D42-289, D42-291) -----

// boutonLire : quoi : { n } une personne, { m } un Moment, { b } un canal, { d } un dossier. La clé est demandée à chaque fois, et rien ne reste une fois fermé.
function boutonLire(nom, titre, quoi) {
  const b = el('button', nom, 'discret serveur');
  b.type = 'button';
  b.addEventListener('click', () => {
    if (b.getAttribute('aria-disabled') === 'true') return;
    const d = $('lecture');
    d.quoi = quoi;
    $('lecture-titre').textContent = titre;
    $('lecture-cle').required = !quoi.m;
    $('lecture-note').hidden = !quoi.m;
    d.showModal();
    if (quoi.m) lire();
  });
  return b;
}

async function lire() {
  const d = $('lecture'), q = d.quoi, res = $('lecture-resultat'), corps = { ...q, cle: $('lecture-cle').value, ancienne: $('lecture-ancienne').value };
  $('lecture-etat').textContent = 'Ouverture…';
  $('lecture-repondre').hidden = true;
  const r = await envoyer('POST', '/lire', corps);
  if (!r || !d.open || d.quoi !== q) return;
  const x = r.json;
  if (r.statut === 400) { $('lecture-etat').textContent = 'Clé mal recopiée.'; return; }
  if (!r.ok || !x) { $('lecture-etat').textContent = PAS_SUR; return; }
  $('lecture-etat').textContent = x.introuvable ? 'Déjà effacé.' : x.illisible ? 'Illisible : autre version du programme, ou contenu abîmé.'
    : x.restent ? pluriel(x.restent, 'texte plus ancien n’est pas montré', 'textes plus anciens ne sont pas montrés') + '.' : '';
  if (x.introuvable || x.illisible) { res.replaceChildren(); return; }
  const textes = x.textes || [], fermes = textes.some((t) => t.illisible);
  $('lecture-cles').hidden = !fermes && (!q.m || !textes.length || !!corps.cle);
  $('lecture-vieille').hidden = !(fermes && corps.cle);
  if ($('lecture-cles').hidden) $('lecture-cles').reset();
  res.replaceChildren(...(q.m ? [x.vu ? boutonVoir(x.vu, x.video) : el('p', 'Image illisible : envoyée par une app modifiée.', 'meta')] : []),
    ...textes.map((t) => (q.d ? messageOuvert : texteOuvert)(t, !!q.m, !!corps.cle)));
  const fin = textes[textes.length - 1];
  $('lecture-repondre').hidden = !(q.d && fin && !fin.nous && !fin.illisible && q.attend);
}

function texteOuvert(t, moment, cle) {
  const li = el('article', undefined, 'texte-lu');
  li.append(el('p', (moment || !t.motif ? 'Contestation' : MOTIFS[t.motif - 1] || 'Motif inconnu') + (t.jour ? ' · ' + jourFr(t.jour * 86400) : ''), 'tete'));
  if (t.canal) li.append(el('p', 'Publié dans un canal.', 'meta'));
  if (t.ecart) li.append(el('p', 'Écrit pour une autre identité ou un autre motif : clé changée depuis, ou texte déplacé.', 'erreur'));
  if (t.illisible) li.append(el('p', cle ? 'Scellé pour une autre clé, ou envoyé par une app modifiée.' : 'La clé de lecture est à taper.', 'meta'));
  else li.append(el('p', t.texte || 'Aucun texte.', t.texte ? 'dit' : 'meta'));
  for (const p of t.photos || []) li.append(p ? boutonVoir(p, false) : el('p', 'Photo jamais arrivée.', 'meta'));
  return li;
}

function messageOuvert(t, _, cle) {
  const li = el('article', undefined, 'texte-lu');
  li.append(el('p', (t.nous ? 'Notre réponse' : MOTIFS_DOSSIER[t.motif - 1] || 'Message') + ' · ' + jourFr(t.jour * 86400), 'tete'));
  if (t.illisible) { li.append(el('p', cle ? 'Scellé pour une autre clé, ou envoyé par une app modifiée.' : 'La clé de lecture est à taper.', 'meta')); return li; }
  if (!t.nous) li.append(el('p', t.nom ? 'Compte déclaré : ' + t.nom : 'Sans nom de compte.', 'meta'));
  li.append(el('p', t.texte, 'dit'));
  for (const p of t.photos || []) li.append(p ? boutonVoir(p, false) : el('p', 'Capture jamais arrivée.', 'meta'));
  if (t.refuse) li.append(el('p', 'Journal refusé : il porte autre chose que la liste permise (app modifiée).', 'erreur'));
  if (t.journal) {
    const j = t.journal;
    li.append(el('p', 'App ' + j.app + ' · ' + (j.systeme === 'ios' ? 'iOS ' : 'Android ') + j.version + ' · ' + j.modele, 'meta'),
      el('p', j.lignes.map((l) => heureFr(l.t) + '  ' + l.c + '  ' + l.e).join('\n') || 'Journal sans erreur.', 'dit'));
  }
  return li;
}

// boutonVoir : l'image peut choquer : jamais montrée d'elle-même.
function boutonVoir(adresse, video) {
  const b = el('button', video ? 'Montrer la vidéo' : 'Montrer la photo', 'discret');
  b.type = 'button';
  b.addEventListener('click', () => {
    const v = el(video ? 'video' : 'img');
    if (video) v.controls = true; else v.alt = 'Photo signalée';
    v.addEventListener('error', () => v.replaceWith(el('p', 'Illisible, ou ouverte depuis plus de 5 minutes : à relire.', 'meta')));
    v.src = adresse;
    b.replaceWith(v);
  });
  return b;
}

$('lecture-cles').addEventListener('submit', (ev) => { ev.preventDefault(); lire(); });
$('lecture-repondre').addEventListener('submit', (ev) => ev.preventDefault());
confirmer($('lecture-envoyer'), () => {
  const d = $('lecture'), q = d.quoi, texte = $('lecture-reponse').value.trim();
  if (!texte) { $('lecture-reponse').focus(); return null; }
  return ['envoyer cette réponse', async () => {
    const r = await envoyer('POST', '/repondre', { d: q.d, texte, fermer: $('lecture-clore').checked });
    if (!r || d.quoi !== q) return;
    if (!r.ok || !r.json) { $('lecture-etat').textContent = r.statut === 400 ? 'Trop longue, ou dossier à relire avant de répondre.' : PAS_SUR; return; }
    d.close();
    dossiersVus = '';
    reveiller();
  }];
});

$('lecture-fermer').addEventListener('click', () => $('lecture').close());
$('lecture').addEventListener('close', () => {
  $('lecture-cles').reset();
  $('lecture-cles').hidden = false;
  $('lecture-vieille').hidden = true;
  $('lecture-etat').textContent = '';
  $('lecture-resultat').replaceChildren();
  $('lecture-repondre').reset();
  $('lecture-repondre').hidden = true;
  $('lecture').quoi = null;
});

function lignePersonne(g) {
  const li = el('li'), texte = el('div'), tete = el('p', undefined, 'tete'), boutons = el('div', undefined, 'choix'), resultat = el('p', '', 'resultat');
  li.cle = JSON.stringify(g);
  resultat.setAttribute('role', 'status');
  const qui = g.nom || (g.compte ? 'Nom non public' : 'Identité sans nom public');
  tete.append(el('span', qui));
  if (g.niveau === 0) tete.append(pastille('attention', 'Aucun blocage'));
  texte.append(tete, el('p', MOTIFS[g.motif - 1] + ' · signalé par ' + pluriel(g.gens, 'personne', 'personnes')
    + (g.niveau ? ' · bloqué jusqu’au ' + heureFr(g.fin) : ''), 'meta'));
  const autres = g.motifs.filter((m) => m.motif !== g.motif);
  if (autres.length) texte.append(el('p', 'Aussi signalé : ' + autres.map((m) => MOTIFS[m.motif - 1] + ' (' + m.total + ')').join(', '), 'meta'));
  if (g.niveau) {
    const ol = el('ol', undefined, 'echelle');
    DUREES.slice(1).forEach((d, i) => {
      const x = el('li', d, i < g.niveau ? 'passe' : '');
      if (i === g.niveau - 1) x.setAttribute('aria-current', 'step');
      ol.append(x);
    });
    texte.append(ol);
  }
  texte.append(...avantDe(g));
  // bouton : deux appuis, puis la ligne dit ce qui a été décidé.
  const bouton = (nom, action, confirme, dit) => {
    const b = el('button', nom, (action === 'bannir' ? 'detruire' : 'discret') + ' serveur');
    b.type = 'button';
    confirmer(b, () => [confirme, async () => {
      const r = await envoyer('POST', '/api/limited/action', { n: g.n, action });
      if (!r) return;
      if (!r.ok || !r.json) { resultat.textContent = messageErreur(r); return; }
      li.className = 'leve';
      li.cle = '';
      li.decidee = true;
      li.tabIndex = -1;
      li.replaceChildren(el('p', qui + ' : ' + (r.json.introuvable ? 'déjà décidé, ou blocage fini.' : dit)));
      li.focus({ preventScroll: true });
      reveiller();
    }]);
    boutons.append(b);
  };
  const aJuger = g.etat === 1 || g.conteste === 1;
  bouton(g.niveau ? 'Débloquer' : 'Écarter', 'lever', g.niveau ? 'effacer ce blocage' : 'ne rien faire', g.niveau ? 'Débloqué, échelle remise à zéro.' : 'Écarté, aucun blocage.');
  if (aJuger) bouton(g.niveau ? 'Maintenir' : 'Bloquer', 'garder', g.niveau ? 'maintenir le blocage' : 'bloquer selon l’échelle', g.niveau ? 'Blocage maintenu.' : 'Bloqué.');
  if (g.compte) bouton('Bannir', 'bannir', 'bannir ce compte', 'Banni. Le compte sera effacé dans 7 jours ; « Comptes bannis » permet de le rendre.');
  if (g.motifs.length || g.conteste) boutons.append(boutonLire('Lire les textes', 'Signalements : ' + qui, { n: g.n }));
  li.append(texte, boutons, resultat);
  return li;
}

// ----- Moments publics signalés (D42-292) -----

let momentsVus = '', listesMoments = 0;

function suivreMoments() {
  const { r, p } = ici(), m = dernierEtat && dernierEtat.moderation;
  if (r !== 'moderation' || p !== 'moments' || !m) return;
  const cle = m.moments + ' ' + Math.floor(heureServeur() / 60);
  if (cle === momentsVus || document.querySelector('#moments-liste .arme')) return;
  momentsVus = cle;
  chargerMoments();
}

async function chargerMoments() {
  const n = ++listesMoments, r = await envoyer('POST', '/api/moments', {});
  if (!r || n !== listesMoments) return;
  const box = $('moments-liste'), etat = $('moments-etat');
  if (!r.ok || !r.json) {
    etat.textContent = 'Lecture impossible, nouvel essai en cours.';
    setTimeout(() => { momentsVus = ''; }, 2000);
    return;
  }
  const { moments, total } = r.json;
  etat.textContent = total === 0 ? 'Aucun Moment à juger.' : total > moments.length ? 'Les ' + moments.length + ' premiers sur ' + nombre.format(total) + '.' : '';
  const la = new Map([...box.children].map((li) => [li.cle, li])), focus = document.activeElement;
  const lignes = moments.map((m) => la.get(JSON.stringify(m)) || ligneMoment(m));
  [...box.children].forEach((li, i) => { if (li.decidee) lignes.splice(Math.min(i, lignes.length), 0, li); });
  box.replaceChildren(...lignes);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  majBoutons();
}

function ligneMoment(m) {
  const li = el('li'), texte = el('div'), tete = el('p', undefined, 'tete'), boutons = el('div', undefined, 'choix'), resultat = el('p', '', 'resultat');
  li.cle = JSON.stringify(m);
  resultat.setAttribute('role', 'status');
  const qui = m.nom || 'Nom non public', quoi = m.video ? 'Vidéo' : 'Photo', retire = m.etat === 3;
  tete.append(el('span', qui));
  if (m.conteste === 1) tete.append(pastille('attention', 'Conteste'));
  texte.append(tete, el('p', quoi + (retire ? ' retirée' : m.etat === 1 ? ' masquée' : m.fin > heureServeur() ? ' en ligne' : '') + ' · ' + MOTIFS[m.motif - 1] + ' (' + (m.motifs.find((x) => x.motif === m.motif) || { total: 0 }).total + ')'
    + (m.fin === 0 ? ' · supprimée par l’auteur' : m.fin <= heureServeur() ? ' · durée finie' : ' · visible jusqu’au ' + heureFr(m.fin) + (m.etat === 0 ? '' : ' si elle est laissée en ligne')), 'meta'));
  const autres = m.motifs.filter((x) => x.motif !== m.motif);
  if (autres.length) texte.append(el('p', 'Aussi signalée : ' + autres.map((x) => MOTIFS[x.motif - 1] + ' (' + x.total + ')').join(', '), 'meta'));
  const bouton = (nom, action, confirme, dit) => {
    const b = el('button', nom, (action === 'bloquer' ? 'detruire' : 'discret') + ' serveur');
    b.type = 'button';
    confirmer(b, () => [confirme, async () => {
      const r = await envoyer('POST', '/api/moments/action', { m: m.m, action });
      if (!r) return;
      if (!r.ok || !r.json) { resultat.textContent = messageErreur(r); return; }
      li.className = 'leve';
      li.cle = '';
      li.decidee = true;
      li.tabIndex = -1;
      li.replaceChildren(el('p', qui + ' : ' + (r.json.introuvable ? 'déjà jugé.' : dit)));
      li.focus({ preventScroll: true });
      reveiller();
    }]);
    boutons.append(b);
  };
  // Plus rien à remettre en ligne : la même décision classe le dossier et efface le Moment.
  if (m.fin <= heureServeur()) bouton('Classer', 'laisser', 'classer et effacer ce Moment', 'Dossier classé, Moment effacé.');
  else bouton('Laisser en ligne', 'laisser', 'laisser ce Moment en ligne', 'Moment laissé en ligne.');
  bouton(retire ? 'Maintenir le retrait' : 'Retirer', 'retirer', retire ? 'maintenir le retrait' : 'retirer ce Moment', retire ? 'Retrait maintenu.' : 'Moment retiré.');
  bouton('Retirer et bloquer', 'bloquer', 'retirer ce Moment et bloquer son auteur', 'Moment retiré, auteur bloqué selon l’échelle.');
  boutons.append(boutonLire('Ouvrir', 'Moment de ' + qui, { m: m.m }));
  li.append(texte, boutons, resultat);
  return li;
}

// ----- « Nous contacter » -----

const MOTIFS_DOSSIER = ['Un problème dans l’app', 'Mon compte', 'Mon abonnement', 'Mes données', 'Une idée', 'Autre'];
let dossiersVus = '', listesDossiers = 0;

function suivreDossiers() {
  const { r, p } = ici(), m = dernierEtat && dernierEtat.moderation;
  if (r !== 'moderation' || p !== 'dossiers' || !m) return;
  const cle = m.dossiers + ' ' + Math.floor(heureServeur() / 60);
  if (cle === dossiersVus || document.querySelector('#dossiers-liste .arme')) return;
  dossiersVus = cle;
  chargerDossiers();
}

async function chargerDossiers() {
  const n = ++listesDossiers, r = await envoyer('POST', '/api/support', {});
  if (!r || n !== listesDossiers) return;
  const box = $('dossiers-liste'), etat = $('dossiers-etat');
  if (!r.ok || !r.json) {
    etat.textContent = 'Lecture impossible, nouvel essai en cours.';
    setTimeout(() => { dossiersVus = ''; }, 2000);
    return;
  }
  const { dossiers, total } = r.json;
  etat.textContent = total ? pluriel(total, 'message attend', 'messages attendent') + ' une réponse.' : 'Aucun message n’attend de réponse.';
  const la = new Map([...box.children].map((li) => [li.cle, li])), focus = document.activeElement;
  box.replaceChildren(...dossiers.map((d) => la.get(JSON.stringify(d)) || ligneDossier(d)));
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  majBoutons();
}

function ligneDossier(d) {
  const li = el('li'), texte = el('div'), tete = el('p', undefined, 'tete'), boutons = el('div', undefined, 'choix'), resultat = el('p', '', 'resultat');
  li.cle = JSON.stringify(d);
  resultat.setAttribute('role', 'status');
  tete.append(el('span', d.numero));
  if (d.etat === 0) tete.append(pastille('attention', 'Attend une réponse'));
  texte.append(tete, el('p', ['Écrit le ', 'Répondu le ', 'Fermé le '][d.etat] + jourFr(d.jour), 'meta'));
  boutons.append(boutonLire(d.etat === 0 ? 'Lire et répondre' : 'Lire', 'Dossier ' + d.numero, { d: d.numero, attend: d.etat === 0 }));
  if (d.etat !== 2) {
    const b = el('button', 'Fermer', 'discret serveur');
    b.type = 'button';
    confirmer(b, () => ['fermer ce dossier sans rien écrire', async () => {
      const r = await envoyer('POST', '/api/support/close', { d: d.numero });
      if (!r) return;
      if (!r.ok || !r.json) { resultat.textContent = messageErreur(r); return; }
      dossiersVus = '';
      reveiller();
    }]);
    boutons.append(b);
  }
  li.append(texte, boutons, resultat);
  return li;
}

// ----- Canaux suspendus : publication signalée, auteur introuvable -----

let canauxVus = '', listesCanaux = 0;

function suivreCanaux() {
  const { r, p } = ici(), m = dernierEtat && dernierEtat.moderation;
  if (r !== 'moderation' || p !== 'canaux' || !m) return;
  const cle = m.canaux + ' ' + Math.floor(heureServeur() / 60);
  if (cle === canauxVus || document.querySelector('#canaux-liste .arme')) return;
  canauxVus = cle;
  chargerCanaux();
}

async function chargerCanaux() {
  const n = ++listesCanaux, r = await envoyer('POST', '/api/channels', {});
  if (!r || n !== listesCanaux) return;
  const box = $('canaux-liste'), etat = $('canaux-etat');
  if (!r.ok || !r.json) {
    etat.textContent = 'Lecture impossible, nouvel essai en cours.';
    setTimeout(() => { canauxVus = ''; }, 2000);
    return;
  }
  const { canaux } = r.json;
  etat.textContent = canaux.length ? '' : 'Aucun canal suspendu.';
  const la = new Map([...box.children].map((li) => [li.cle, li])), focus = document.activeElement;
  const lignes = canaux.map((c) => la.get(JSON.stringify(c)) || ligneCanal(c));
  [...box.children].forEach((li, i) => { if (li.decidee) lignes.splice(Math.min(i, lignes.length), 0, li); });
  box.replaceChildren(...lignes);
  if (box.contains(focus)) focus.focus({ preventScroll: true });
  majBoutons();
}

function ligneCanal(c) {
  const li = el('li'), texte = el('div'), tete = el('p', undefined, 'tete'), boutons = el('div', undefined, 'choix'), resultat = el('p', '', 'resultat');
  li.cle = JSON.stringify(c);
  resultat.setAttribute('role', 'status');
  const qui = 'Canal de ' + pluriel(c.membres, 'membre', 'membres'), motifs = new Map();
  for (const m of c.motifs) motifs.set(m, (motifs.get(m) || 0) + 1);
  tete.append(el('span', qui), pastille('attention', 'Auteur introuvable'));
  texte.append(tete, el('p', 'Ne publie plus depuis le ' + jourFr(c.depuis) + ' · ' + [...motifs].map(([m, n]) => MOTIFS[m - 1] + ' (' + n + ')').join(', '), 'meta'));
  const bouton = (nom, action, confirme, dit) => {
    const b = el('button', nom, (action === 'fermer' ? 'detruire' : 'discret') + ' serveur');
    b.type = 'button';
    confirmer(b, () => [confirme, async () => {
      const r = await envoyer('POST', '/api/channels/action', { b: c.b, action });
      if (!r) return;
      if (!r.ok || !r.json) { resultat.textContent = messageErreur(r); return; }
      li.className = 'leve';
      li.cle = '';
      li.decidee = true;
      li.tabIndex = -1;
      li.replaceChildren(el('p', qui + ' : ' + (r.json.introuvable ? 'déjà jugé, ou fermé par ses administrateurs.' : dit)));
      li.focus({ preventScroll: true });
      reveiller();
    }]);
    boutons.append(b);
  };
  bouton('Laisser publier', 'rouvrir', 'laisser ce canal publier', 'Il publie de nouveau.');
  bouton('Fermer', 'fermer', 'fermer ce canal pour toujours', 'Canal fermé.');
  boutons.append(boutonLire('Lire les textes', qui, { b: c.b }));
  li.append(texte, boutons, resultat);
  return li;
}

// ----- Comptes -----

function afficherComptes(a) {
  $('comptes-absents').hidden = !!a;
  const c = neuf('comptes-chiffres'), u = neuf('comptes-usage');
  if (a) {
    chiffre(c, 'Comptes', a.comptes);
    chiffre(c, 'Passkeys', a.passkeys);
    chiffre(c, 'Passkeys qui ouvrent les messages', a.passkeys_prf);
    chiffre(c, 'Comptes sur un seul appareil', a.comptes_sans_passkey_synchronisable);
    chiffre(c, 'Bannis', a.bannis);
    chiffre(u, 'Comptes créés', a.inscriptions);
    chiffre(u, 'Connexions', a.connexions);
    chiffre(u, 'Connexions refusées', a.echecs_connexion);
    chiffre(u, 'Comptes récupérés avec la clé', a.recuperations);
    chiffre(u, 'Comptes supprimés par la personne', a.suppressions);
    chiffre(u, 'Comptes effacés par le serveur (inactifs ou bannis)', a.effaces_par_le_serveur);
    if (a.telephones_pannes > 0) chiffre(u, 'Téléphones bannis pas vérifiés (panne d’Apple ou de Google)', a.telephones_pannes);
    const att = [['reconnues', a.attestations_justes], ['sans preuve', a.attestations_absentes], ['refusées', a.attestations_refusees],
      ['trop anciennes', a.attestations_app_ancienne]];
    if (att.some(([, n]) => n > 0)) for (const [nom, n] of att) chiffre(u, 'Apps ' + nom, n);
  }
  poser(c);
  poser(u);
}

// ---------------------------------------------------------------------------------------
// Vue d'ensemble, alertes, feux, indicateurs, courbes, erreurs et versions (D42-57). Tout vient
// de /api/state (jour et mois en cours compris), /api/history (jours et mois finis, relus quand le jour
// change) et /api/versions (une fois). Les jours sont des entiers (minuit UTC en secondes) ;
// les courbes sont du SVG dessiné ici, sans bibliothèque ni ressource externe. Positions des
// info-bulles : propriétés CSSOM (el.style.*), jamais d'attribut style (CSP sans style en ligne).

let dernierEtat = null;
let finis = { jours: [], mois: [] }; // /api/history : jours et mois finis, du plus ancien au plus récent
let finisVieux = false; // serveur retrouvé après une coupure : à relire
let finisRates = false; // dernière lecture ratée
const ANNEE = 364; // 52 semaines
let periode = 30;

// tousLesJours, tousLesMois : les finis, puis celui en cours (dernier état).
const enCours = () => (dernierEtat ? dernierEtat.historique : null);
function tousLesJours() {
  const h = enCours();
  return h && finis.jours.length ? [...finis.jours, { jour: h.jour, ...h.aujourdhui }] : [];
}
function tousLesMois() {
  const h = enCours();
  return h && finis.jours.length ? [...finis.mois, h.mois] : [];
}

function jourFr(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function jourLong(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function heureFr(s) {
  return new Date(s * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
// erreursServeur : réponses 5xx, et connexions des téléphones coupées par une erreur.
function erreursServeur(c) {
  return c.erreurs_5xx_compte + c.erreurs_5xx_autres + c.erreurs_direct;
}
const somme = (t) => t.reduce((a, b) => a + b, 0);

const COMPTES = (s) => s.comptes_actif;

const FICHIERS = (s) => s.fichiers_actif;
const enNombre = (n) => nombre.format(n);

// Lignes du résumé : libellé, lecture, format, condition, vrai si monter est mauvais.
const INDICATEURS = [
  ['Comptes créés', (c) => c.inscriptions, enNombre, COMPTES],
  ['Fichiers reçus', (c) => c.octets_recus, octets, FICHIERS],
  ['Fichiers envoyés', (c) => c.octets_servis, octets, FICHIERS],
  ['Demandes ratées', erreursServeur, enNombre, undefined, true],
  ['Demandes trop rapides, refusées', (c) => c.refus_debit, enNombre, undefined, true],
];

// Catégories d'« Erreurs » : clé (nom JSON), libellé, condition.
const ERREURS = [
  ['erreurs_5xx_compte', 'Demandes ratées : comptes', COMPTES],
  ['erreurs_5xx_autres', 'Demandes ratées : reste du service'],
  ['erreurs_direct', 'Téléphones déconnectés par une erreur', COMPTES],
  ['paniques', 'Plantages évités'],
  ['entretien_rate', 'Nettoyages automatiques ratés'],
  ['vidages_wal_rates', 'Nettoyages de la base ratés'],
  ['refus_debit', 'Demandes trop rapides, refusées'],
];
// Refus de débit : le service qui se protège, pas une panne (hors du feu).
const REFUS = new Set(['refus_debit']);
const problemes = (c) => somme(ERREURS.filter(([cle]) => !REFUS.has(cle)).map(([cle]) => c[cle]));

// Courbes : libellé, lecture d'un jour, format, condition, options (barres : valeurs rares, un trait par
// jour). La première possible est aussi celle de la vue d'ensemble.
const COURBES = [
  ['Comptes créés', (c) => c.inscriptions, enNombre, COMPTES, { barres: true }],
  ['Fichiers reçus', (c) => c.octets_recus, octets, FICHIERS],
  ['Fichiers envoyés', (c) => c.octets_servis, octets, FICHIERS],
  ['Demandes ratées', erreursServeur, enNombre, undefined, { barres: true, mauvais: true }],
  ['Demandes trop rapides, refusées', (c) => c.refus_debit, enNombre, undefined, { barres: true, mauvais: true }],
];

// variation : « ▲ +12 % » de b à a ; en couleur seulement pour des erreurs (mauvais).
function variation(a, b, mauvais) {
  const p = b ? Math.round((a - b) / b * 100) : a ? Infinity : 0;
  const v = el('span', p === 0 ? '=' : p === Infinity ? 'nouveau' : (p > 0 ? '▲ +' : '▼ ') + p + ' %', 'variation');
  if (mauvais && p !== 0) v.classList.add(p > 0 ? 'mauvaise' : 'bonne');
  return v;
}

function cellule(texte, classe, etiquette) {
  const td = el('td', texte, classe);
  if (etiquette) td.dataset.l = etiquette;
  return td;
}

function afficherResume(s, h) {
  const tb = neuf('resume');
  for (const [nom, lire, f, si, mauvais] of INDICATEURS) {
    if (si && !si(s)) continue;
    const a = lire(h.sept_jours), b = lire(h.sept_jours_avant);
    const tr = el('tr'), th = el('th', nom), ev = cellule(undefined, 'n', 'Évolution');
    th.scope = 'row';
    ev.append(variation(a, b, mauvais));
    tr.append(th, cellule(f(lire(h.aujourdhui)), 'n', 'Aujourd’hui'), cellule(f(lire(h.hier)), 'n', 'Hier'),
      cellule(f(a), 'n', '7 jours finis'), cellule(f(b), 'n', '7 jours d’avant'), ev);
    tb.append(tr);
  }
  poser(tb);
}

function afficherErreurs(s, h) {
  const te = neuf('erreurs-table');
  for (const [cle, nom, si] of ERREURS) {
    if (si && !si(s)) continue;
    const x = h.erreurs[cle], n = nombre.format(x.aujourdhui);
    const tr = el('tr', undefined, x.aujourdhui > 0 && !REFUS.has(cle) ? 'grave' : undefined);
    const th = el('th', nom), auj = cellule(undefined, 'n', 'Aujourd’hui');
    th.scope = 'row';
    auj.append(x.aujourdhui > 0 ? pastille(REFUS.has(cle) ? 'attention' : 'grave', n) : el('span', n, 'zero'));
    tr.append(th, auj, cellule(nombre.format(h.sept_jours[cle]), 'n', '7 jours finis'),
      cellule(nombre.format(x.depuis_demarrage), 'n', 'Depuis le démarrage'),
      cellule(x.derniere_heure > 0 ? heureFr(x.derniere_heure) : '—', 'n', 'Dernière fois'));
    te.append(tr);
  }
  poser(te);
}

function afficherIndicateurs(e) {
  const d = neuf('indicateurs'), api = e.api;
  if (api.requetes_heure > 0) {
    fait(d, 'Réponse moyenne', (api.latence_moyenne_us / 1000).toFixed(1).replace('.', ',') + ' ms');
    fait(d, '95 % des réponses', api.latence_p95_us < 0 ? 'plus de 60 s' : 'en moins de ' + nombre.format(api.latence_p95_us / 1000) + ' ms');
    fait(d, 'Demandes dans l’heure', nombre.format(api.requetes_heure));
  } else {
    fait(d, 'Demandes dans l’heure', 'aucune');
  }
  fait(d, 'Demandes refusées depuis le démarrage', nombre.format(e.usage.refus_capacite));
  poser(d);
}

// majPoints : l'accueil (verdict, à faire, tout le reste, nouvelles), les listes, les pastilles et « quoi faire » de chaque page.
function majPoints() {
  const e = dernierEtat;
  if (!e) return;
  points = lesPoints(e);
  majVerdict();
  majNouvelles(e);
  const vues = vuesSante(e);
  for (const r of RUBRIQUES) if (PAGES[r.id]) dessinerListe(r.id, vues);
  dessinerTuiles(vues);
  dessinerNav();
}

// Feux : { nom, niveau, detail, ancre }. Vert (ok), orange (attention, ou inconnu : ce qu'on ne sait pas
// n'est jamais dit bon), rouge (grave), gris (première lecture). faire : quoi faire, écrit sur sa page.
const NIVEAUX = { ok: 'Normal', attention: 'À surveiller', grave: 'À traiter', inconnu: 'À vérifier', attente: 'Lecture…' };
const feu = (nom, niveau, detail, ancre, faire = '') => ({ nom, niveau, detail, ancre, faire });
let points = [];

const CONSEILS = { Processeur: 'Si ça dure, il faut une machine plus forte.', Mémoire: 'Si ça dure, relancer le service.', Disque: 'Faire du ménage ou agrandir le disque.' };

// feuMachine : une phrase par ressource qui manque ; les nombres sont dans les jauges, juste dessous.
function feuMachine(e) {
  const vus = { grave: [], inconnu: [], attention: [], attente: [] }, faire = new Set();
  for (const r of ressources(e)) {
    if (!(r.max > 0)) { vus.inconnu.push(r.nom + ' : illisible'); faire.add('Regarde sur le serveur, par SSH.'); continue; }
    if (r.pris < 0) { vus.attente.push('Première mesure en cours'); continue; }
    const parts = r.parts.map(([nom, ...x]) => [nom === 'Shhgone' ? r.nom + ' de Shhgone' : nom, ...x]);
    const [nom, pris, max] = [[r.nom, r.pris, r.max], ...parts].reduce((a, b) => (b[1] / b[2] > a[1] / a[2] ? b : a));
    const n = niveauDe(pris, max);
    if (n !== 'ok') { vus[n].push(nom + ' : ' + pourcent(pris, max)); faire.add(CONSEILS[r.nom]); }
    else if (r.nom === 'Disque' && e.alertes.disque_bas) { vus.grave.push('Disque : bientôt plein'); faire.add(CONSEILS.Disque); }
  }
  const niveau = Object.keys(vus).find((n) => vus[n].length);
  return feu('Machine', niveau || 'ok', niveau ? vus[niveau].join(' · ') : 'De la marge partout', '#sante/machine', [...faire].join(' '));
}

function feuComptes(e) {
  if (!e.sante.comptes_actif) return null;
  return e.comptes ? feu('Comptes', 'ok', 'Base lisible', '#activite/comptes') : feu('Comptes', 'grave', 'Base illisible : personne ne peut se connecter', '#activite/comptes');
}

function feuErreurs(e) {
  const h = e.historique, dire = (niveau, detail) => feu('Erreurs', niveau, detail, '#sante/erreurs', 'Donne le nom, le nombre et l’heure des lignes rouges à la conversation de développement.');
  if (!h) return dire('inconnu', 'Historique illisible : personne ne compte les erreurs');
  const n = problemes(h.aujourdhui);
  if (n > 0) {
    return dire(erreursServeur(h.aujourdhui) >= 10 || h.aujourdhui.paniques > 0 ? 'grave' : 'attention',
      pluriel(n, 'problème', 'problèmes') + ' aujourd’hui');
  }
  if (h.ecriture_ratee) return dire('attention', 'Les totaux du jour ne s’enregistrent plus');
  if (finisRates) return dire('inconnu', 'Historique : lecture impossible, nouvel essai en cours');
  return e.sante.vidages_wal_rates > 0 ? dire('attention', 'Un nettoyage de la base a raté depuis le démarrage') : dire('ok', 'Aucune aujourd’hui');
}

// feuMaintenance : seulement quand tout est fermé, ou qu'une maintenance est annoncée.
function feuMaintenance(e) {
  const m = e.sante.maintenance;
  if (e.sante.ferme) return feu('Maintenance', 'grave', 'App et site fermés', '#commandes/maintenance');
  if (m === 'imminente') return feu('Maintenance', 'attention', 'Imminente : nouveaux comptes refusés', '#commandes/comptes');
  if (m === 'annoncee') return feu('Maintenance', 'attention', 'Annoncée pour le ' + heureFr(e.sante.maintenance_debut), '#commandes/comptes');
  return null;
}

// compter : un point qui vaut n personnes sur sa rubrique.
const compter = (n, ...x) => ({ ...feu(...x), n });

function feuxModeration(e) {
  const m = e.moderation;
  if (!e.sante.signalements_actif) return [];
  if (!m) return [feu('Signalements', 'inconnu', 'Base illisible', '#moderation/decider')];
  return [
    m.canaux > 0 && compter(m.canaux, 'Modération', 'grave', pluriel(m.canaux, 'canal suspendu', 'canaux suspendus'), '#moderation/canaux'),
    m.dossiers > 0 && compter(m.dossiers, 'Modération', 'attention', pluriel(m.dossiers, 'message attend', 'messages attendent') + ' une réponse', '#moderation/dossiers'),
    m.contestent > 0 && compter(m.contestent, 'Modération', 'attention', m.contestent === 1 ? '1 personne conteste son blocage' : nombre.format(m.contestent) + ' personnes contestent leur blocage', '#moderation/contestent'),
    m.a_decider > 0 && compter(m.a_decider, 'Modération', 'grave', pluriel(m.a_decider, 'personne', 'personnes') + ' à juger', '#moderation/decider'),
    m.moments > 0 && compter(m.moments, 'Modération', 'grave', pluriel(m.moments, 'Moment', 'Moments') + ' à juger', '#moderation/moments'),
  ];
}

function lesPoints(e) {
  return [feuMachine(e), feuComptes(e), feuErreurs(e), ...feuxEntretien(), feuMaintenance(e), ...feuxModeration(e),
    ...Object.keys(PAUSES).filter(enPause).map((q) => feu(PAUSES[q], 'attention', 'En pause', '#commandes/' + q))].filter(Boolean);
}

const ORDRE = ['grave', 'inconnu', 'attention', 'attente', 'ok'];
const pire = (l) => ORDRE.find((n) => l.some((f) => f.niveau === n)) || 'ok';
const teinte = (niveau) => ({ inconnu: 'attention', attente: 'neutre' })[niveau] || niveau;

// ligne : une rangée de liste, partout la même : icône colorée, nom, état, et ce qui est au bout.
function ligne(href, icone, niveau, nom, sous, courante) {
  const li = el('li'), a = el('a', undefined, 'ligne-page'), t = el('span', undefined, 'textes');
  a.href = href;
  if (courante) a.setAttribute('aria-current', 'page');
  t.append(el('b', nom), el('span', sous, 'sous'));
  a.append(puce(icone, niveau), t);
  li.append(a);
  return li;
}

function majVerdict() {
  const faire = neuf('feux'), reste = neuf('lampes');
  const triees = points.filter((f) => f.niveau !== 'ok').sort((a, b) => ORDRE.indexOf(a.niveau) - ORDRE.indexOf(b.niveau));
  for (const f of triees) faire.append(ligne(f.ancre, iconeDe(f.ancre), teinte(f.niveau), f.nom, f.detail || NIVEAUX[f.niveau]));
  if (!triees.length) faire.append(el('li', 'Rien pour l’instant.', 'rien'));
  for (const f of points.filter((f) => f.niveau === 'ok')) {
    const li = el('li'), a = el('a', f.nom);
    a.href = f.ancre;
    li.append(a);
    reste.append(li);
  }
  poser(faire);
  poser(reste);
  const n = (niveau) => points.filter((f) => f.niveau === niveau).length;
  const dire = (k, quoi) => (k === 1 ? 'Un point ' : k + ' points ') + quoi;
  const [classe, texte] = n('grave') ? ['grave', dire(n('grave'), 'à traiter')]
    : n('inconnu') ? ['attention', dire(n('inconnu') + n('attention'), 'à vérifier')]
      : n('attention') ? ['attention', dire(n('attention'), 'à surveiller')]
        : n('attente') ? ['', 'Lecture…'] : ['ok', 'Tout va bien'];
  const v = $('pouls-verdict'), u = dernierEtat.usage;
  v.className = 'verdict ' + classe;
  if (v.textContent !== texte) v.textContent = texte;
  const jour = new Date(heureServeur() * 1000).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const sous = jour[0].toUpperCase() + jour.slice(1) + (!comptesActifs ? '' : ', '
    + (u.telephones < 0 ? 'moins de 10 téléphones connectés' : pluriel(u.telephones, 'téléphone connecté', 'téléphones connectés')));
  if ($('pouls-sous').textContent !== sous) $('pouls-sous').textContent = sous;
}

// majNouvelles : les derniers faits datés que le serveur connaît, du plus récent au plus ancien.
function majNouvelles(e) {
  const x = dernierEntretien, ul = neuf('nouvelles'), l = [];
  if (x && x.fichier === 'lu') {
    if (x.sauvegarde.reussite > 0) l.push([x.sauvegarde.reussite, 'Sauvegarde envoyée', 'ok']);
    if (x.sauvegarde.tentative > x.sauvegarde.reussite) l.push([x.sauvegarde.tentative, 'Sauvegarde ratée', 'grave']);
    if (x.deploiement.date > 0) l.push([x.deploiement.date, 'Mise en ligne : ' + ETATS_ENTRETIEN.deploiement[x.deploiement.etat].toLowerCase(), x.deploiement.niveau]);
    if (x.dependances.controle > 0) l.push([x.dependances.controle, 'Recherche de failles finie', x.dependances.niveau]);
  }
  if (x && x.recue.octets > 0) l.push([x.recue.date, 'Sauvegarde reçue pour restauration', 'attention']);
  if (e.sante.en_marche_depuis_s >= 60) l.push([heureServeur() - e.sante.en_marche_depuis_s, 'Serveur démarré', 'ok']);
  for (const [quand, nom, niveau] of l.sort((a, b) => b[0] - a[0])) {
    const li = el('li', undefined, teinte(niveau));
    li.append(el('span', nom), el('time', heureFr(quand)));
    ul.append(li);
  }
  poser(ul);
}

// ----- Indicateurs (cartes) -----

// fenetres : la période choisie et celle d'avant (null si l'historique n'est pas assez long :
// un an ne laisse pas de période d'avant).
function fenetres() {
  const jours = tousLesJours(), js = jours.slice(-periode);
  const avant = jours.length >= 2 * periode ? jours.slice(-2 * periode, -periode) : null;
  return [js, avant];
}

function dessinerKpis() {
  const box = neuf('kpis'), e = dernierEtat;
  if (!e) return;
  const h = e.historique, a = e.comptes, avant = finis.mois.at(-1);
  const kpi = (nom, valeur, pied = '', info = '') => {
    const k = el('div', undefined, 'kpi'), t = el('p', nom, 'kpi-nom');
    if (info) {
      const i = el('button', 'i', 'info');
      i.type = 'button';
      i.setAttribute('popovertarget', info);
      i.setAttribute('aria-label', 'Explication');
      t.append(i);
    }
    k.append(t, el('p', valeur, 'kpi-valeur'), el('p', pied, 'kpi-ref'));
    box.append(k);
  };
  if (e.sante.comptes_actif) {
    // Sous 10 comptes utilisés, le serveur ne dit pas combien (-1).
    const utilises = (n) => (n < 0 ? 'moins de 10' : nombre.format(n)), peu = a && a.actifs < 0;
    kpi('Comptes en tout', a ? nombre.format(a.comptes) : '—', !a ? 'base illisible' : avant && avant.comptes >= 0 ? 'le mois dernier : ' + nombre.format(avant.comptes) : '');
    kpi('Utilisés ce mois', a ? utilises(a.actifs) : '—', avant ? 'le mois dernier : ' + utilises(avant.actifs) : '', 'i-actifs');
    kpi('Pas utilisés ce mois', !a || peu && a.comptes < 10 ? '—' : peu ? 'plus de ' + nombre.format(a.comptes - 10) : nombre.format(a.comptes - a.actifs),
      a && !peu ? pourcent(a.comptes - a.actifs, a.comptes) + ' des comptes' : '');
    if (h) kpi('Créés aujourd’hui', nombre.format(h.aujourdhui.inscriptions), 'hier : ' + nombre.format(h.hier.inscriptions));
  }
  poser(box);
}

function chemin(d, classe) {
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', classe);
  p.setAttribute('vector-effect', 'non-scaling-stroke');
  return p;
}

// ----- Courbes -----

// arrondi : plafond « rond » de l'axe, dont la moitié s'écrit juste ; pour des octets, rond dans l'unité
// affichée (1 Go = 1 024 Mo).
function arrondi(m, enOctets) {
  if (m <= 0) return 1;
  const u = enOctets ? 1024 ** Math.floor(Math.log2(m) / 10) : 1, v = m / u;
  const p = 10 ** Math.floor(Math.log10(v));
  const rond = [1, 2, 4, 6, 8, 10].find((k) => k * p >= v) * p;
  return (u > 1 && rond >= 1000 ? 1024 : rond) * u;
}

function boutonsPeriode() {
  for (const id of ['periodes', 'periodes-2']) {
    const g = neuf(id);
    for (const n of [7, 30, 90, ANNEE]) {
      const b = el('button', n === ANNEE ? '1 an' : n + ' j');
      b.type = 'button';
      b.dataset.jours = String(n);
      b.setAttribute('aria-pressed', String(n === periode));
      g.append(b);
    }
    poser(g);
  }
}
for (const id of ['periodes', 'periodes-2']) {
  $(id).addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-jours]');
    if (!b) return;
    periode = Number(b.dataset.jours);
    boutonsPeriode(); dessinerCourbes();
  });
}

// courbe : une valeur par jour, de la plus ancienne à aujourd'hui. Aire et trait, ou barres
// pour les valeurs rares ; période d'avant en pointillés quand elle existe.
function courbe(nom, lire, f, js, o = {}, avant) {
  const vals = js.map(lire), prec = avant ? avant.map(lire) : null;
  const total = somme(vals), max = Math.max(0, ...vals);
  const haut = arrondi(Math.max(max, ...(prec || [])), f === octets);
  const n = js.length, W = 600, H = 200;

  const d = el('figure', undefined, 'courbe' + (o.mauvais ? ' mauvais' : '') + (f === octets ? ' large' : ''));
  const t = el('figcaption', undefined, 'courbe-tete');
  t.append(el('span', nom, 'courbe-nom'), el('span', f(total), 'courbe-total'));
  d.append(t);

  const zone = el('div', undefined, 'zone');
  zone.tabIndex = 0;
  zone.setAttribute('role', 'img');
  zone.setAttribute('aria-label', nom + (js[0].jours ? ' par semaine, ' + n + ' semaines : ' : ' par jour, ' + n + ' jours : ') + 'total ' + f(total) + ', ' +
    'au plus ' + f(max) + ' d’un coup. Flèches gauche et droite : valeur par valeur.');
  const graduations = el('div', undefined, 'graduations');
  graduations.setAttribute('aria-hidden', 'true');
  // Aucune donnée sur la période (ni avant) : pas d'axe inventé, une phrase.
  const vide = max === 0 && !(prec && Math.max(0, ...prec) > 0);
  if (vide) {
    graduations.append(el('span', 'rien sur cette période', 'rien'));
  } else {
    // Moitié d'un compte impair (« 0,5 erreur ») : pas de graduation du milieu.
    const hautT = f(haut), milieuT = f === octets && haut > 1 || Number.isInteger(haut / 2) ? f(haut / 2) : '';
    graduations.append(el('span', hautT), el('span', milieuT), el('span', '0'));
  }
  zone.append(graduations);

  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const y of [0, H / 2, H]) {
    const g = document.createElementNS(SVG, 'line');
    g.setAttribute('x1', '0'); g.setAttribute('x2', String(W));
    g.setAttribute('y1', String(y === H ? H - 0.5 : y + 0.5)); g.setAttribute('y2', String(y === H ? H - 0.5 : y + 0.5));
    g.setAttribute('class', y === H ? 'base' : 'grille');
    g.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(g);
  }
  const y = (v) => H - v / haut * (H - 2);
  const x = o.barres ? (i) => (i + 0.5) * W / n : (i) => (n === 1 ? W / 2 : i / (n - 1) * W);
  const barres = [];
  if (o.barres) {
    const l = Math.max(1, W / n * 0.62);
    vals.forEach((v, i) => {
      const hb = v > 0 ? Math.max(3, H - y(v)) : 0;
      const r = document.createElementNS(SVG, 'rect');
      r.setAttribute('x', (x(i) - l / 2).toFixed(2));
      r.setAttribute('width', l.toFixed(2));
      r.setAttribute('y', (H - hb).toFixed(2));
      r.setAttribute('height', hb.toFixed(2));
      r.setAttribute('rx', '1.5');
      r.setAttribute('class', 'barre');
      svg.append(r);
      barres.push(r);
    });
  } else {
    if (prec) svg.append(chemin(prec.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2)).join(' '), 'avant'));
    const ligne = vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2)).join(' ');
    svg.append(chemin(ligne + ' L' + x(n - 1).toFixed(2) + ' ' + H + ' L' + x(0).toFixed(2) + ' ' + H + ' Z', 'aire'), chemin(ligne, 'trait'));
  }
  const guide = document.createElementNS(SVG, 'line');
  guide.setAttribute('y1', '0'); guide.setAttribute('y2', String(H));
  guide.setAttribute('class', 'guide');
  guide.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(guide);
  zone.append(svg);

  const point = el('span', undefined, 'point-courbe');
  const bulle = el('div', undefined, 'bulle');
  point.setAttribute('aria-hidden', 'true');
  bulle.setAttribute('aria-hidden', 'true');
  zone.append(point, bulle);

  let actif = -1;
  const montrer = (i) => {
    actif = Math.max(0, Math.min(n - 1, i));
    const px = x(actif) / W * 100;
    guide.setAttribute('x1', x(actif).toFixed(2)); guide.setAttribute('x2', x(actif).toFixed(2));
    zone.classList.add('survol');
    barres.forEach((b, j) => b.classList.toggle('actif', j === actif));
    point.hidden = !!o.barres;
    point.style.left = px + '%';
    point.style.top = (y(vals[actif]) / H * 100) + '%';
    vider(bulle);
    bulle.append(el('span', (js[actif].jours ? 'semaine du ' : '') + jourLong(js[actif].jour), 'bulle-jour'), el('span', f(vals[actif]), 'bulle-valeur'));
    if (prec) bulle.append(el('span', 'période d’avant : ' + f(prec[actif]), 'bulle-avant'));
    bulle.style.left = px + '%';
    bulle.classList.toggle('droite', px > 55);
  };
  const cacher = () => { actif = -1; zone.classList.remove('survol'); barres.forEach((b) => b.classList.remove('actif')); };
  zone.addEventListener('pointermove', (ev) => {
    const r = zone.getBoundingClientRect();
    const u = (ev.clientX - r.left) / r.width;
    montrer(o.barres ? Math.floor(u * n) : Math.round(u * (n - 1)));
  });
  zone.addEventListener('pointerleave', cacher);
  zone.addEventListener('focus', () => montrer(n - 1));
  zone.addEventListener('blur', cacher);
  d.point = () => actif;
  d.montrer = montrer;
  zone.addEventListener('keydown', (ev) => {
    const pas = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (pas) { ev.preventDefault(); montrer((actif < 0 ? n - 1 : actif) + pas); }
    else if (ev.key === 'Home') { ev.preventDefault(); montrer(0); }
    else if (ev.key === 'End') { ev.preventDefault(); montrer(n - 1); }
  });
  d.append(zone);

  const b = el('div', undefined, 'bornes');
  b.setAttribute('aria-hidden', 'true');
  b.append(el('span', jourFr(js[0].jour)), el('span', jourFr(js[Math.floor((n - 1) / 2)].jour)), el('span', jourFr(js[n - 1].jour)));
  d.append(b);
  if (prec) {
    const leg = el('p', undefined, 'legende-courbe');
    leg.append(el('span', 'cette période', 'cle-trait'), el('span', 'période d’avant', 'cle-avant'));
    d.append(leg);
  }
  return d;
}

// attenteFinis : pourquoi rien n'est dessiné.
function attenteFinis() {
  return !enCours() ? 'Historique illisible.' : finisRates ? 'Lecture impossible, nouvel essai en cours.' : 'Lecture en cours.';
}

// poserCourbes : une courbe n'est redessinée que si ses valeurs changent ; le jour survolé ou choisi au
// clavier reste montré.
function poserCourbes(box, liste) {
  if (!liste.length) {
    box.replaceChildren(el('p', attenteFinis(), 'note'));
    return;
  }
  liste.forEach(([nom, lire, format, js, opts, avant], i) => {
    const vieille = box.children[i];
    const cle = JSON.stringify([nom, js[0].jour, js.map(lire), avant && avant.map(lire)]);
    if (vieille && vieille.cle === cle) return;
    const c = courbe(nom, lire, format, js, opts, avant);
    c.cle = cle;
    if (!vieille) { box.append(c); return; }
    const point = vieille.point ? vieille.point() : -1, focus = vieille.contains(document.activeElement);
    vieille.replaceWith(c);
    if (focus) c.querySelector('.zone').focus({ preventScroll: true });
    if (point >= 0) c.montrer(point);
  });
}

// parSemaine : au-delà de 90 jours, une valeur par semaine.
const parSemaine = (js) => Array.from({ length: js.length / 7 }, (_, i) => ({ jour: js[i * 7].jour, jours: js.slice(i * 7, i * 7 + 7) }));
const sommeDe = (lire) => (x) => (x.jours ? somme(x.jours.map(lire)) : lire(x));

function dessinerCourbes() {
  const s = dernierEtat && dernierEtat.sante;
  let [js, avant] = fenetres();
  if (js.length === ANNEE) js = parSemaine(js);
  const vide = !s || !js.length, choix = COURBES.filter(([, , , si]) => !si || si(s || {}));
  const [nom, lire, f, , opts] = choix[0], t = $('t-principale');
  t.textContent = nom + (vide ? '' : ' : ' + f(somme(js.map(sommeDe(lire)))) + (periode === ANNEE ? ' en un an' : ' en ' + periode + ' jours'));
  if (!vide && avant) t.append(' ', variation(somme(js.map(lire)), somme(avant.map(lire)), opts && opts.mauvais));
  poserCourbes($('principale'), vide ? [] : [[nom, sommeDe(lire), f, js, opts]]);
  poserCourbes($('courbes'), vide ? [] : choix.map(([nom, lire, f, , opts]) => [nom, sommeDe(lire), f, js, opts, opts ? null : avant]));
}

// ----- Évolution par mois : douze mois, chacun devant le même mois de l'an dernier. -----

let moisChoisi = 0; // 0 : le mois en cours
let mesure = 0;

// Mesures : libellé, clé.
const MESURES = [['Comptes créés', 'inscriptions'], ['Comptes actifs', 'actifs'], ['Envois', 'depots']];

function moisPlus(s, n) {
  const d = new Date(s * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n) / 1000;
}
function moisTexte(s, forme) { return new Date(s * 1000).toLocaleDateString('fr-FR', { month: forme, year: forme === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }); }

function boutonsMesure() {
  const g = neuf('mesures');
  MESURES.forEach(([nom], i) => {
    const b = el('button', nom);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === mesure));
    b.dataset.mesure = String(i);
    g.append(b);
  });
  poser(g);
}
$('mesures').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-mesure]');
  if (b) { mesure = Number(b.dataset.mesure); boutonsMesure(); dessinerEvolution(); }
});
$('evolution').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-mois]');
  if (b) { moisChoisi = Number(b.dataset.mois); dessinerEvolution(); }
});

function dessinerEvolution() {
  const box = neuf('evolution'), mois = tousLesMois();
  if (!mois.length) {
    box.append(el('p', attenteFinis(), 'note'));
    poser(box);
    return;
  }
  const [nom, cle] = MESURES[mesure];
  const parMois = new Map(mois.map((m) => [m.mois, m]));
  const courant = mois[mois.length - 1].mois;
  const lire = (s) => (parMois.has(s) ? parMois.get(s)[cle] : null);
  const dire = (v) => (v === null ? 'aucune donnée' : v < 0 ? (cle === 'actifs' ? 'moins de 10' : 'caché') : nombre.format(v));
  const choisi = moisChoisi || courant;
  const v = lire(choisi);

  const tete = el('div', undefined, 'evo-tete');
  tete.append(el('p', moisTexte(choisi, 'long') + (choisi === courant ? ', en cours' : ''), 'kpi-nom'), el('p', dire(v), 'kpi-valeur'));
  const pied = el('div', undefined, 'evo-ecarts');
  if (choisi === courant) pied.append(el('span', 'La comparaison viendra à la fin du mois.', 'kpi-ref'));
  else for (const s of [moisPlus(choisi, -1), moisPlus(choisi, -12)]) {
    const avant = lire(s), e = el('span', undefined, 'evo-ecart');
    if (v !== null && v >= 0 && avant !== null && avant >= 0) e.append(variation(v, avant));
    else e.append(el('span', '—', 'variation'));
    e.append(el('span', 'face à ' + moisTexte(s, 'long') + ' (' + dire(avant) + ')', 'kpi-ref'));
    pied.append(e);
  }
  tete.append(pied);
  box.append(tete);

  const douze = Array.from({ length: 12 }, (_, i) => moisPlus(courant, i - 11));
  const haut = arrondi(Math.max(0, ...douze.flatMap((s) => [lire(s), lire(moisPlus(s, -12))])));
  const zone = el('div', undefined, 'evo-zone');
  zone.setAttribute('role', 'group');
  zone.setAttribute('aria-label', nom + ' par mois');
  const barre = (classe, n) => {
    const b = el('span', undefined, classe);
    b.style.height = (n > 0 ? Math.max(1.5, n / haut * 100) : 0) + '%';
    return b;
  };
  for (const s of douze) {
    const a = lire(s), an = lire(moisPlus(s, -12));
    const b = el('button', undefined, 'evo-mois');
    b.type = 'button';
    b.dataset.mois = String(s);
    b.setAttribute('aria-pressed', String(s === choisi));
    b.setAttribute('aria-label', moisTexte(s, 'long') + ' : ' + dire(a) + (an === null ? '' : ' ; un an avant : ' + dire(an)));
    const colonne = el('span', undefined, 'evo-colonne');
    colonne.append(barre('evo-avant', an || 0), barre('evo-barre' + (s === courant ? ' partiel' : ''), a || 0));
    b.append(colonne, el('span', moisTexte(s, 'short').replace('.', ''), 'evo-nom'));
    zone.append(b);
  }
  zone.append(el('span', nombre.format(haut), 'evo-haut'));
  box.append(zone);

  const leg = el('p', undefined, 'legende-courbe evo-legende');
  leg.append(el('span', 'douze derniers mois', 'cle-mois'), el('span', 'même mois un an avant', 'cle-an'));
  box.append(leg);
  const m = parMois.get(choisi);
  if (m) {
    const d = el('dl', undefined, 'faits');
    fait(d, choisi === courant ? 'Comptes' : 'Comptes à la fin du mois', nombre.format(m.comptes));
    fait(d, 'Comptes supprimés ou effacés', nombre.format(m.suppressions));
    if (FICHIERS(dernierEtat.sante)) fait(d, 'Fichiers reçus', octets(m.octets_recus));
    fait(d, 'Autorisations d’appel données', nombre.format(m.identifiants_turn));
    box.append(d);
  }
  poser(box);
}

let historiqueEnVol = false;

// suivreHistorique : jours et mois finis, relus quand le jour change ou après une coupure ; deux secondes au
// moins entre deux lectures.
async function suivreHistorique() {
  const h = enCours(), dernier = finis.jours.at(-1);
  if (historiqueEnVol || !h || !finisVieux && dernier && dernier.jour + 86400 === h.jour) return;
  historiqueEnVol = true;
  const r = await envoyer('GET', '/api/history');
  setTimeout(() => { historiqueEnVol = false; }, 2000);
  if (!r) return;
  finisRates = !r.ok || !r.json;
  if (!finisRates) { finis = r.json; finisVieux = false; }
  majPoints();
  dessinerEvolution();
  dessinerCourbes();
  dessinerKpis();
}

let versionsLues = false; // ou en train de l'être

// oublierVersions : le serveur a pu changer de version ; rien n'est affirmé avant de l'avoir relue.
function oublierVersions() { versionsLues = false; revisionBuild = ''; }

async function chargerVersions() {
  versionsLues = true;
  const r = await envoyer('GET', '/api/versions');
  if (!r) return;
  if (!r.ok || !r.json) { versionsLues = false; return; }
  const v = r.json, d = neuf('versions-faits');
  revisionBuild = v.revision || '';
  if (dernierEntretien) afficherEntretien(dernierEntretien);
  fait(d, 'Empreinte du code', el('span', v.revision || 'absente', 'code'));
  if (v.date_commit > 0) fait(d, 'Code du', heureFr(v.date_commit));
  if (v.modifie) fait(d, 'Code modifié avant la construction', 'oui');
  fait(d, 'Langage Go', v.go.replace('go', ''));
  poser(d);
}

// ----- Entretien (D42-71) : /api/entretien, relu toutes les secondes environ. Les niveaux et les états sont
// calculés par le serveur (seuils de deploy/alerte.sh) ; la page les dit, toujours avec un mot. -----

let dernierEntretien = null;
let entretienRate = false; // dernière lecture ratée
let revisionBuild = ''; // build en service (/api/versions) ; vide : inconnu

// autreBuild : vrai si le commit n'est sûrement pas le build en service.
function autreBuild(c) {
  return revisionBuild.length >= 7 && !!c && c.slice(0, revisionBuild.length) !== revisionBuild.slice(0, c.length);
}

const ETATS_ENTRETIEN = {
  sauvegarde: { inconnu: 'Inconnue', reussie: 'Réussie', ancienne: 'Trop ancienne', echec: 'Ratée', aucune: 'Jamais réussie' },
  deploiement: {
    inconnu: 'Inconnue', reussi: 'Réussie', retour_arriere: 'Ancienne version remise exprès',
    echec_retour_fait: 'Ratée, ancienne version remise', echec: 'Ratée : vérifie le site',
  },
  systeme: { inconnu: 'Inconnu', a_jour: 'À jour', en_attente: 'À installer' },
  redemarrage: { inconnu: 'Inconnu', non: 'Pas besoin', oui: 'À faire' },
  horloge: { inconnu: 'Inconnue', non: 'Pas à l’heure', oui: 'À l’heure' },
  service: { inconnu: 'Inconnue', a_jour: 'Déjà en service', en_retard: 'À installer' },
  dependances: {
    inconnu: 'Jamais vérifiées', injoignable: 'Base publique injoignable', ancien: 'Contrôle trop ancien',
    failles: 'À traiter', acceptees: 'Rien à faire', aucune: 'Aucune',
  },
};
const NOMS_ENTRETIEN = {
  sauvegarde: 'Sauvegarde', deploiement: 'Mise en ligne', systeme: 'Mises à jour du système',
  redemarrage: 'Redémarrage', horloge: 'Horloge', service: 'Nouvelle version', dependances: 'Failles connues',
};
const FICHIER_ENTRETIEN = {
  absent: 'La machine n’a pas encore donné de nouvelles. Elle en écrit toutes les 15 minutes ; si rien ne vient, à lancer sur le serveur : systemctl status shhdrop-alerte.timer.',
  invalide: 'Les nouvelles de la machine sont illisibles : rien n’en est repris. Marche à suivre : deploy/README.md, « Section Entretien ».',
  non_configure: 'Les nouvelles de la machine ne sont pas branchées (SHH_ENTRETIEN_FILE vide dans deploy/compose.yaml).',
};
const GRAVITES = { LOW: 'Faible', MODERATE: 'Moyenne', MEDIUM: 'Moyenne', HIGH: 'Haute', CRITICAL: 'Critique' };
const ECOSYSTEMES = { go: 'Serveur (Go)', npm: 'Site (npm)', crates: 'Moteur de chiffrement (Rust)' };

// pastille : badge coloré qui porte toujours son mot (jamais la couleur seule).
function pastille(niveau, mot) {
  return el('span', mot, 'badge' + (niveau === 'neutre' ? '' : ' ' + niveau));
}

function faitPastille(dl, nom, niveau, mot) {
  const dd = el('dd');
  dd.append(pastille(niveau, mot));
  dl.append(el('dt', nom), dd);
}

// ilYa : « il y a 9 h », et la date exacte dessous.
function ilYa(s) {
  const d = Math.max(0, heureServeur() - s), f = document.createDocumentFragment();
  const [n, u] = d < 60 ? [0] : d < 3600 ? [d / 60, 'min'] : d < 86400 ? [d / 3600, 'h'] : [d / 86400, 'j'];
  f.append(el('span', n ? 'il y a ' + Math.floor(n) + '\u00a0' + u : 'à l’instant'), el('span', heureFr(s), 'date'));
  return f;
}

const quand = (s) => (s > 0 ? ilYa(s) : 'jamais');
function autreCode(c) {
  const f = document.createDocumentFragment();
  f.append(el('span', c.slice(0, 12), 'code'), el('span', 'pas celle du code en service', 'date'));
  return f;
}

// Quoi faire, par point et par état ; rien : rien à faire.
const QUOI = {
  sauvegarde: 'À relancer d’ici. Si elle rate encore, l’e-mail et deploy/README.md, « Sauvegarde quotidienne », disent pourquoi.',
  deploiement: 'Ouvrir le site pour vérifier, puis voir deploy/README.md, « Mise à jour et retour arrière ».',
  systeme: 'À installer d’ici, sans redémarrage.',
  redemarrage: 'Fermer l’app, puis voir deploy/README.md, « Redémarrer la machine ».',
  horloge: 'À voir sur le serveur, par SSH : timedatectl.',
  service: 'À vérifier d’ici, puis à installer par SSH avec la commande de l’e-mail.',
  dependances: 'Les lignes à traiter sont à donner à la conversation de développement.',
};
const PAGE_ENTRETIEN = {
  sauvegarde: 'sauvegarde', deploiement: 'version', systeme: 'systeme', redemarrage: 'systeme', horloge: 'systeme', service: 'version', dependances: 'failles',
};

// feuxEntretien : un point par ligne de l'état écrit par la machine, ou un seul si on n'a pas pu le lire.
function feuxEntretien() {
  const x = dernierEntretien, seul = (niveau, detail) => [feu('Nouvelles de la machine', niveau, detail, '#sante/essentiel')];
  if (entretienRate) return seul('inconnu', 'Lecture impossible, nouvel essai en cours');
  if (!x) return seul('attente', '');
  if (x.fichier !== 'lu') return seul('inconnu', 'Aucune pour l’instant');
  return Object.keys(NOMS_ENTRETIEN).map((k) => {
    const { niveau, etat } = x[k], n = niveau === 'neutre' ? 'inconnu' : niveau;
    return feu(NOMS_ENTRETIEN[k], n, ETATS_ENTRETIEN[k][etat] || etat, '#sante/' + PAGE_ENTRETIEN[k], QUOI[k]);
  });
}

function afficherEntretien(x) {
  dernierEntretien = x;
  const b = $('entretien-fichier');
  b.hidden = x.fichier === 'lu' && !entretienRate;
  b.textContent = entretienRate ? 'Lecture impossible, nouvel essai en cours. Ce qui suit date de la dernière lecture.' : FICHIER_ENTRETIEN[x.fichier] || '';

  const etat = (dl, nom, cle) => faitPastille(dl, nom, x[cle].niveau, ETATS_ENTRETIEN[cle][x[cle].etat] || x[cle].etat);

  const s = x.sauvegarde, ds = neuf('ent-sauvegarde');
  etat(ds, 'État', 'sauvegarde');
  if (s.etat !== 'inconnu') {
    fait(ds, 'Dernière réussie', quand(s.reussite));
    if (s.tentative !== s.reussite) fait(ds, 'Dernier essai', quand(s.tentative));
  }
  poser(ds);

  const d = x.deploiement, dd = neuf('ent-deploiement');
  etat(dd, 'Dernière mise en ligne', 'deploiement');
  if (d.etat !== 'inconnu') {
    fait(dd, 'Date', ilYa(d.date));
    fait(dd, 'Version', d.version === 'preprod' ? 'préproduction' : d.version);
    if (autreBuild(d.commit)) fait(dd, 'Empreinte', autreCode(d.commit));
  }
  etat(dd, 'Dernière version publiée', 'service');
  poser(dd);

  const dm = neuf('ent-machine'), sy = x.systeme;
  etat(dm, 'Mises à jour', 'systeme');
  if (sy.maj > 0) fait(dm, 'En attente', nombre.format(sy.maj) + (sy.maj_securite > 0 ? ', dont ' + nombre.format(sy.maj_securite) + ' de sécurité' : ''));
  etat(dm, 'Redémarrage', 'redemarrage');
  etat(dm, 'Horloge', 'horloge');
  fait(dm, 'Vérifié', x.ecrit.systeme ? ilYa(x.ecrit.systeme) : 'pas depuis 2 h');
  poser(dm);

  const p = x.dependances, dp = neuf('ent-dependances');
  etat(dp, 'Failles à traiter', 'dependances');
  if (p.etat !== 'inconnu') fait(dp, 'Vérifié', quand(p.controle));
  if (p.essai_rate) fait(dp, 'Dernier essai', 'raté ; la machine réessaie dans l’heure');
  if (autreBuild(p.commit) && p.commit !== x.deploiement.commit) fait(dp, 'Code vérifié', autreCode(p.commit));
  poser(dp);

  const te = neuf('ent-ecosystemes');
  for (const e of p.ecosystemes) {
    // En rouge seulement s'il y a une faille ouverte (une exception acceptée n'est pas à traiter).
    const ouvertes = p.failles.some((f) => f.eco === e.nom && !f.acceptee);
    const tr = el('tr', undefined, ouvertes ? 'grave' : undefined);
    const th = el('th', ECOSYSTEMES[e.nom] || e.nom);
    th.scope = 'row';
    tr.append(th, cellule(nombre.format(e.paquets), 'n', 'Bibliothèques vérifiées'), cellule(nombre.format(e.failles), 'n', 'Failles'));
    te.append(tr);
  }
  poser(te);
  $('ent-ecosystemes-table').hidden = p.ecosystemes.length === 0;

  const tf = neuf('ent-failles');
  for (const f of p.failles) {
    const tr = el('tr', undefined, f.acceptee ? undefined : 'grave');
    const th = el('th', f.paquet, 'code');
    th.scope = 'row';
    const etat = cellule(undefined, undefined, 'État');
    if (f.acceptee) etat.append(pastille('ok', 'Acceptée jusqu’au ' + jourAccepte(f.accepte_jusqua)));
    else if (f.accepte_jusqua > 0) etat.append(pastille('grave', 'Plus acceptée depuis le ' + jourAccepte(f.accepte_jusqua)));
    else etat.append(pastille('grave', 'À traiter'));
    tr.append(th, cellule(f.version, 'code', 'Version'), cellule(f.avis, 'code', 'Numéro'),
      cellule(GRAVITES[f.gravite] || 'non précisée', undefined, 'Gravité'), etat);
    tf.append(tr);
  }
  poser(tf);
  $('ent-failles-table').hidden = p.failles.length === 0;

  afficherActions(x.actions);

  etatRestauration();
  majPoints();
}

// ----- Boutons d'action (D42-72) : le serveur dépose une demande (liste fermée), la machine la
// prend dans la minute (deploy/entretien-action.sh), une fois par 15 min au plus. -----

const ETATS_ACTION = {
  aucune: ['neutre', 'Jamais demandé d’ici'], en_cours: ['attention', 'En cours'], interrompue: ['attention', 'Coupé en route, à relancer'],
  reussie: ['ok', 'Réussi'], echec: ['grave', 'Raté : voir l’e-mail'], a_jour: ['ok', 'Déjà la plus récente'],
  pret: ['attention', 'Prête : voir l’e-mail pour l’installer'],
};
const FREQUENCE_ACTION = 15 * 60;
let actionsPossibles = false;

function afficherActions(ac) {
  if (actionsPossibles !== ac.possibles) { actionsPossibles = ac.possibles; montrerVue(); }
  if (!ac.possibles) return;
  const maintenant = heureServeur();
  for (const nom of ['sauvegarde', 'systeme', 'site']) {
    const a = ac[nom], d = neuf('act-' + nom);
    const [niveau, mot] = a.en_attente ? ['attention', 'Demandé, dans la minute'] : ETATS_ACTION[a.etat] || ['neutre', a.etat];
    faitPastille(d, 'État', niveau, mot);
    if (a.debut > 0) fait(d, 'Dernière fois', ilYa(a.debut));
    if (nom === 'systeme' && (a.etat === 'reussie' || a.etat === 'echec')) fait(d, 'Installées', nombre.format(a.paquets));
    if (nom === 'site' && a.version) fait(d, 'Version', a.version);
    if (a.refus > a.debut) fait(d, 'Refusé', 'trop tôt après la fois d’avant');
    const prochaine = a.debut + FREQUENCE_ACTION, tot = !a.en_attente && a.etat !== 'en_cours' && prochaine > maintenant;
    if (tot) fait(d, 'Possible de nouveau', 'dans ' + Math.ceil((prochaine - maintenant) / 60) + '\u00a0min');
    $('btn-' + nom).occupe = a.en_attente || a.etat === 'en_cours' || tot;
    poser(d);
  }
  majBoutons();
}

for (const b of document.querySelectorAll('button[data-action]')) {
  const nom = b.dataset.action;
  confirmer(b, () => [{ sauvegarde: 'sauvegarder', systeme: 'installer', site: 'vérifier' }[nom], async () => {
    const r = await envoyer('POST', '/api/entretien/action', nom);
    if (!r) return;
    $('act-' + nom + '-resultat').textContent = r.statut === 202 ? 'C’est demandé. Le résultat arrivera par e-mail.'
      : r.statut === 409 ? 'Déjà demandé : la machine s’en occupe dans la minute.' : PAS_SUR;
    chargerEntretien();
  }]);
}

// jourAccepte : date de réexamen d'une exception (minuit UTC de ce jour), en toutes lettres.
function jourAccepte(s) {
  return new Date(s * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

let entretienEnVol = false;

async function chargerEntretien() {
  if (entretienEnVol || coupe) return;
  entretienEnVol = true;
  const s = session;
  let bon = false;
  try {
    const r = await relire('/api/entretien');
    if (r.ok && r.json) { entretienRate = false; afficherEntretien(r.json); bon = true; }
  } catch { /* lecture ratée, ou forme inattendue */ }
  entretienEnVol = false;
  if (bon || session !== s) return;
  entretienRate = true;
  if (dernierEntretien) afficherEntretien(dernierEntretien);
  else majPoints();
}

// ----- Restauration d'une sauvegarde (D42-210) : le fichier part chiffré, la clé n'est tapée que dans la fenêtre SSH.
// L'empreinte est calculée ici, sur le fichier de cet ordinateur : la commande refuse tout autre fichier mis à sa place. -----

const RECUE_MAX = 1024 ** 3; // comme adminui.RecueMax
const DEBUT_AGE = 'age-encryption.org/v1\n';
let copie = null; // { nom, empreinte } de la sauvegarde envoyée pendant cette session

const hexa = (t) => [...new Uint8Array(t)].map((o) => o.toString(16).padStart(2, '0')).join('');

function direRecue(t) { $('recue-etat').textContent = t; }

function etatRestauration() {
  const x = dernierEntretien, la = !!x && x.recue.octets > 0, ferme = estFerme();
  if (!la && !$('recue-choisir').enVol) copie = null;
  $('pas-envoi').className = la && copie ? 'fait' : '';
  $('pas-fermer').className = ferme ? 'fait' : '';
  $('pas-fermer-etat').textContent = ferme ? 'C’est fermé : personne n’écrit pendant la restauration.' : 'Personne ne doit écrire pendant la restauration.';
  $('pas-fermer-aller').hidden = ferme;
  $('recue-choisir-texte').textContent = copie ? 'Choisir un autre fichier' : 'Choisir le fichier';
  $('recue-commande').textContent = 'sudo /opt/shhdrop/deploy/restaurer.sh recue ' + (copie ? copie.empreinte : '…');
  $('recue-copier').disabled = !copie || !ferme;
  $('pas-commande').classList.toggle('attend', !copie || !ferme);
  if ($('recue-choisir').enVol || $('recue-etat').dataset.dit) return;
  direRecue(copie ? copie.nom + ' est arrivée. Elle reste chiffrée : le serveur ne peut pas l’ouvrir.'
    : la ? 'Une sauvegarde attend déjà sur le serveur. Choisir de nouveau le fichier donne la commande.'
      : 'Le fichier « comptes-….db.age », pris chez l’hébergeur des sauvegardes.');
}

$('recue-fichier').addEventListener('change', async () => {
  const champ = $('recue-fichier'), f = champ.files[0], b = $('recue-choisir');
  champ.value = '';
  if (!f || coupe || b.enVol) return;
  const dire = (t) => { $('recue-etat').dataset.dit = '1'; direRecue(t); };
  b.enVol = true;
  copie = null;
  majBoutons();
  try {
    if (await f.slice(0, DEBUT_AGE.length).text() !== DEBUT_AGE) return dire('Ce n’est pas une de nos sauvegardes chiffrées (.age). Rien n’est parti.');
    if (f.size > RECUE_MAX) return dire('Plus de 1 Go : à copier par SSH, voir deploy/README.md, « Restauration ».');
    dire('Envoi de ' + octets(f.size) + '…');
    const empreinte = hexa(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()));
    const r = await envoyer('POST', '/api/restauration', f);
    if (!r) return;
    if (r.ok && r.json && r.json.empreinte === empreinte) {
      copie = { nom: f.name, empreinte };
      delete $('recue-etat').dataset.dit;
      if (dernierEntretien) dernierEntretien.recue.octets = f.size;
    } else dire(r.ok ? 'Le fichier est arrivé abîmé : il faut l’envoyer de nouveau.' : r.statut === 507 ? 'Pas assez de place sur le disque du serveur.'
      : r.statut === 409 ? 'Un autre envoi est en cours.' : PAS_SUR);
  } catch {
    dire('Fichier illisible sur cet ordinateur.');
  } finally {
    b.enVol = false;
    majBoutons();
    etatRestauration();
  }
});
$('recue-copier').addEventListener('click', async () => {
  const b = $('recue-copier');
  const ok = await navigator.clipboard.writeText($('recue-commande').textContent).then(() => true, () => false);
  b.textContent = ok ? 'Copiée' : 'À sélectionner à la main';
  setTimeout(() => { b.textContent = 'Copier la commande'; }, 2000);
});

// ----- Navigation : une rubrique à la fois, choisie par l'ancre de l'adresse (#sante/sauvegarde). Partout la même
// façon de faire : la liste à gauche, la page à droite, l'action en bas ; sur téléphone, la page glisse sur la liste. -----

const RUBRIQUES = [
  { id: 'accueil', nom: 'Accueil', icone: 'accueil' },
  { id: 'moderation', nom: 'Modération', icone: 'moderation' },
  { id: 'activite', nom: 'Activité', icone: 'activite' },
  { id: 'sante', nom: 'Santé', icone: 'sante' },
  { id: 'commandes', nom: 'Commandes', icone: 'commandes' },
];

const PAGES = {
  moderation: [
    { id: 'canaux', nom: 'Canaux suspendus', icone: 'faute', g: 'Signalements', si: () => canauxActifs,
      sous: (e) => (!e.moderation ? 'Base illisible' : e.moderation.canaux ? nombre.format(e.moderation.canaux) + ' à juger' : 'Aucun') },
    { id: 'contestent', nom: 'Contestent', icone: 'moderation', g: 'Signalements', si: () => signalementsActifs, sous: (e) => combien(e, 'contestent') },
    { id: 'decider', nom: 'À décider', icone: 'faute', g: 'Signalements', si: () => signalementsActifs, sous: (e) => combien(e, 'a_decider') },
    { id: 'cours', nom: 'En cours', icone: 'temps', g: 'Signalements', si: () => signalementsActifs, sous: (e) => combien(e, 'en_cours') },
    { id: 'moments', nom: 'Moments', icone: 'faute', g: 'Signalements', si: () => momentsActifs,
      sous: (e) => (!e.moderation ? 'Base illisible' : e.moderation.moments ? pluriel(e.moderation.moments, 'Moment', 'Moments') + ' à juger' : 'Aucun') },
    { id: 'nom', nom: 'Chercher un nom', icone: 'compteur', g: 'Signalements', si: () => signalementsActifs, sous: () => 'Signalé, bloqué ou en attente' },
    { id: 'dossiers', nom: 'Nous contacter', icone: 'copie', g: 'Messages', si: () => signalementsActifs,
      sous: (e) => (!e.moderation ? 'Base illisible' : e.moderation.dossiers ? pluriel(e.moderation.dossiers, 'message attend', 'messages attendent') : 'Aucun') },
    { id: 'bannir', nom: 'Bannir un compte', icone: 'moderation', g: 'Bannissements', sous: () => 'Bloqué tout de suite, effacé dans 7 jours' },
    { id: 'bannis', nom: 'Comptes bannis', icone: 'compteur', g: 'Bannissements', sous: (e) => (!e.comptes ? 'Base illisible' : e.comptes.bannis ? nombre.format(e.comptes.bannis) : 'Personne') },
  ],
  activite: [
    { id: 'jours', nom: 'Jour par jour', icone: 'activite', sous: () => 'Des totaux seulement, jamais une personne' },
    { id: 'mois', nom: 'Mois par mois', icone: 'calendrier', sous: () => 'Face à l’an dernier' },
    { id: 'semaine', nom: 'Cette semaine', icone: 'copie', sous: () => '7 jours finis, face aux 7 d’avant' },
    { id: 'direct', nom: 'En ce moment', icone: 'appel', si: () => comptesActifs,
      sous: (e) => (e.usage.telephones < 0 ? 'Moins de 10 téléphones connectés' : pluriel(e.usage.telephones, 'téléphone connecté', 'téléphones connectés')) },
    { id: 'comptes', nom: 'Comptes', icone: 'groupe', si: () => comptesActifs, sous: (e) => (e.comptes ? pluriel(e.comptes.comptes, 'compte', 'comptes') : 'Base illisible') },
  ],
  sante: [
    { id: 'essentiel', nom: 'L’essentiel', icone: 'sante', sous: () => 'Tout d’un coup d’œil' },
    { id: 'machine', nom: 'Machine', icone: 'serveur', g: 'Serveur' },
    { id: 'erreurs', nom: 'Erreurs', icone: 'faute', g: 'Serveur' },
    { id: 'vitesse', nom: 'Vitesse', icone: 'temps', g: 'Serveur' },
    { id: 'sauvegarde', nom: 'Sauvegarde', icone: 'copie', g: 'Entretien' },
    { id: 'systeme', nom: 'Mises à jour du système', icone: 'mise', g: 'Entretien' },
    { id: 'failles', nom: 'Failles connues', icone: 'moderation', g: 'Entretien' },
    { id: 'version', nom: 'Version', icone: 'version', g: 'Entretien' },
  ],
  commandes: [
    { id: 'maintenance', nom: 'Maintenance', icone: 'pause', g: 'Tout fermer', sous: () => (estFerme() ? 'App et site fermés' : 'Tout est ouvert') },
    { id: 'sauvegarder', nom: 'Sauvegarder maintenant', icone: 'copie', g: 'Données', si: () => actionsPossibles, sous: () => dernierePasse() },
    { id: 'restaurer', nom: 'Restaurer une sauvegarde', icone: 'mise', g: 'Données', si: () => !!dernierEntretien && dernierEntretien.recue.possible, sous: () => 'Après une grosse panne' },
    { id: 'messages', nom: PAUSES.messages, icone: 'message', g: 'Fermer une seule fonction', si: () => comptesActifs, sous: () => (enPause('messages') ? 'En pause' : 'Ouverts') },
    { id: 'appels', nom: PAUSES.appels, icone: 'appel', g: 'Fermer une seule fonction', si: () => comptesActifs, sous: (e) => (enPause('appels') ? 'En pause' : e.sante.appels_offerts ? 'Ouverts' : 'Fermés') },
    { id: 'fichiers', nom: PAUSES.fichiers, icone: 'fichier', g: 'Fermer une seule fonction', si: () => fichiersActifs, sous: () => (enPause('fichiers') ? 'En pause' : 'Ouverts') },
    { id: 'position', nom: PAUSES.position, icone: 'carte', g: 'Fermer une seule fonction', si: () => comptesActifs, sous: () => (enPause('position') ? 'En pause' : 'Ouverte') },
    { id: 'comptes', nom: PAUSES.comptes, icone: 'compteur', g: 'Fermer une seule fonction', si: () => comptesActifs, sous: () => (enPause('comptes') ? 'En pause' : 'Ouverts') },
    { id: 'contacts', nom: PAUSES.contacts, icone: 'groupe', g: 'Fermer une seule fonction', si: () => comptesActifs, sous: () => (enPause('contacts') ? 'En pause' : 'Ouverts') },
    { id: 'message', nom: 'Message à tous', icone: 'annonce', g: 'App', si: () => comptesActifs, sous: () => annonce('message') || 'Aucun affiché' },
    { id: 'version', nom: 'Mise à jour obligatoire', icone: 'app', g: 'App', si: () => comptesActifs, sous: () => (annonce('version') ? 'Dès la version ' + annonce('version') : 'Aucune') },
    { id: 'maj', nom: 'Mises à jour du système', icone: 'mise', g: 'Machine', si: () => actionsPossibles, sous: () => ETATS_ENTRETIEN.systeme[dernierEntretien.systeme.etat] },
    { id: 'nouvelle', nom: 'Nouvelle version', icone: 'version', g: 'Machine', si: () => actionsPossibles, sous: () => ETATS_ENTRETIEN.service[dernierEntretien.service.etat] },
  ],
};

function dernierePasse() {
  const s = dernierEntretien.sauvegarde.reussite;
  return s > 0 ? 'Dernière : ' + heureFr(s) : 'Aucune connue';
}

const pagesDe = (r) => PAGES[r].filter((p) => !p.si || p.si());
const disponible = (r) => r === 'accueil' || !!PAGES[r] && (r !== 'moderation' || comptesActifs);

// iconeDe : celle de la page où mène une ancre.
function iconeDe(ancre) {
  const [r, p] = ancre.slice(1).split('/');
  return PAGES[r].find((x) => x.id === p).icone;
}

// ici : { r, p, choisie } ; p vaut la première page de la rubrique quand l'ancre n'en choisit pas.
function ici() {
  const [r, p] = location.hash.slice(1).split('/');
  if (!disponible(r) || r === 'accueil') return { r: 'accueil', p: '', choisie: false };
  const l = pagesDe(r), choisie = l.some((x) => x.id === p);
  return { r, p: choisie ? p : l[0].id, choisie };
}

// En-tête de chaque page : retour (téléphone), icône, nom, état, explication, puis « quoi faire ».
for (const [r, l] of Object.entries(PAGES)) {
  for (const p of l) {
    const a = $('p-' + r + '-' + p.id), t = el('header', undefined, 'tete'), h = el('h3', p.nom), textes = el('div'), sous = el('p', '', 'sous');
    const retour = el('a', '‹', 'retour'), q = el('div', undefined, 'faire'), i = $('i-' + r + '-' + p.id);
    retour.href = '#' + r;
    retour.setAttribute('aria-label', 'Retour à la liste');
    h.tabIndex = -1;
    h.id = 't-' + r + '-' + p.id;
    a.setAttribute('aria-labelledby', h.id);
    textes.append(h, sous);
    t.append(retour, puce(p.icone, 'donnee'), textes);
    if (i) {
      const b = el('button', 'i', 'info');
      b.type = 'button';
      b.setAttribute('popovertarget', i.id);
      b.setAttribute('aria-label', 'Explication');
      t.append(b);
    }
    q.append(el('b', 'Quoi faire'), el('ul'));
    q.hidden = true;
    a.querySelector('.lecture').prepend(t, q);
  }
}

// dessinerListe : la liste d'une rubrique, et l'en-tête de ses pages.
function dessinerListe(r, vues) {
  const ul = neuf('lignes-' + r), ou = ici();
  let groupe;
  for (const p of pagesDe(r)) {
    const ancre = '#' + r + '/' + p.id, siens = points.filter((f) => f.ancre === ancre), n = pire(siens);
    if (p.g && p.g !== groupe) { groupe = p.g; ul.append(el('li', groupe, 'groupe')); }
    const sous = r === 'sante' && vues[p.id] ? vues[p.id].valeur : p.sous(dernierEtat);
    const niveau = r === 'sante' && p.id !== 'essentiel' ? teinte(n) : siens.length ? teinte(n) : 'donnee';
    ul.append(ligne(ancre, p.icone, niveau, p.nom, sous, ou.r === r && ou.p === p.id));
    const a = $('p-' + r + '-' + p.id), s = a.querySelector('.tete .sous'), q = a.querySelector('.faire'), l = el('ul');
    a.querySelector('.tete .puce').className = 'puce ' + niveau;
    const dit = r === 'sante' && vues[p.id] ? vues[p.id].detail : sous;
    if (s.textContent !== dit) s.textContent = dit;
    for (const f of siens) if (f.faire && f.niveau !== 'ok' && f.niveau !== 'attente') l.append(el('li', f.faire));
    q.className = 'faire ' + teinte(n);
    q.hidden = !l.firstChild;
    fondre(q.querySelector('ul'), l);
  }
  poser(ul);
}

// vuesSante : par page, ce qui compte (valeur) et de quoi il s'agit (detail). Inconnu : dit inconnu.
function vuesSante(e) {
  const h = e.historique, api = e.api, x = dernierEntretien && dernierEntretien.fichier === 'lu' ? dernierEntretien : null;
  const lues = ressources(e).filter((m) => m.max > 0 && m.pris >= 0).sort((a, b) => b.pris / b.max - a.pris / a.max);
  const v = {
    machine: e.alertes.disque_bas ? { valeur: 'Disque', detail: 'Bientôt plein' } : lues.length ? { valeur: pourcent(lues[0].pris, lues[0].max), detail: lues[0].nom + ', le plus occupé' } : { valeur: 'Inconnu', detail: 'Mesure en cours' },
    erreurs: h ? { valeur: nombre.format(problemes(h.aujourdhui)) + ' aujourd’hui', detail: nombre.format(problemes(h.sept_jours)) + ' sur les 7 derniers jours finis' }
      : { valeur: 'Inconnu', detail: 'Historique illisible' },
    vitesse: api.requetes_heure > 0 && api.latence_p95_us >= 0 ? { valeur: nombre.format(api.latence_p95_us / 1000) + '\u00a0ms', detail: '95 réponses sur 100, ou mieux' }
      : { valeur: api.requetes_heure > 0 ? 'Plus de 60 s' : 'Au repos', detail: 'Dernière heure' },
  };
  const inconnu = { valeur: 'Inconnu', detail: 'Pas de nouvelles de la machine' };
  if (!x) return Object.assign(v, { sauvegarde: inconnu, systeme: inconnu, failles: inconnu, version: inconnu });
  const { sauvegarde: s, systeme: y, dependances: d, deploiement: p } = x, ouvertes = d.failles.filter((f) => !f.acceptee).length;
  return Object.assign(v, {
    sauvegarde: { valeur: ETATS_ENTRETIEN.sauvegarde[s.etat], detail: s.reussite > 0 ? 'Dernière : ' + heureFr(s.reussite) : 'Aucune connue' },
    systeme: { valeur: y.maj > 0 ? nombre.format(y.maj) + ' à installer' : ETATS_ENTRETIEN.systeme[y.etat],
      detail: x.redemarrage.etat === 'oui' ? 'Redémarrage à faire' : y.maj_securite > 0 ? nombre.format(y.maj_securite) + ' de sécurité' : 'Redémarrage : ' + ETATS_ENTRETIEN.redemarrage[x.redemarrage.etat].toLowerCase() },
    failles: { valeur: ouvertes ? nombre.format(ouvertes) + ' à traiter' : ETATS_ENTRETIEN.dependances[d.etat], detail: d.controle > 0 ? 'Vérifiées : ' + heureFr(d.controle) : 'Jamais vérifiées' },
    version: { valeur: p.version === 'preprod' ? 'Préproduction' : p.version || 'Inconnue', detail: x.service.etat === 'en_retard' ? 'Une plus récente est prête' : 'En service' },
  });
}

function dessinerTuiles(vues) {
  const ul = neuf('tuiles');
  for (const p of PAGES.sante.slice(1)) {
    const ancre = '#sante/' + p.id, li = el('li'), a = el('a', undefined, teinte(pire(points.filter((f) => f.ancre === ancre))));
    a.href = ancre;
    a.append(el('span', p.nom, 'nom'), el('b', vues[p.id].valeur), el('span', vues[p.id].detail, 'sous'));
    li.append(a);
    ul.append(li);
  }
  poser(ul);
}

function dessinerNav() {
  const n = neuf('nav'), ou = ici().r;
  for (const x of RUBRIQUES) {
    if (!disponible(x.id)) continue;
    const a = el('a', undefined), voir = points.filter((f) => f.niveau !== 'ok' && f.niveau !== 'attente' && f.ancre.startsWith('#' + x.id + '/'));
    a.href = '#' + x.id;
    if (x.id === ou) a.setAttribute('aria-current', 'page');
    a.append(dessin(x.icone), el('span', x.nom));
    if (voir.length) {
      const total = somme(voir.map((f) => f.n || 1)), p = el('span', nombre.format(total), 'compte ' + teinte(pire(voir)));
      p.setAttribute('aria-label', total + ' à voir');
      a.append(p);
    }
    n.append(a);
  }
  poser(n);
}

function montrerVue() {
  const { r, p, choisie } = ici();
  for (const x of RUBRIQUES) $('s-' + x.id).hidden = x.id !== r;
  for (const [y, l] of Object.entries(PAGES)) for (const x of l) $('p-' + y + '-' + x.id).hidden = y !== r || x.id !== p;
  if (r !== 'accueil') $('s-' + r).classList.toggle('ouvert', choisie);
  for (const a of document.querySelectorAll('a.bouton')) {
    const [y, x] = a.getAttribute('href').slice(1).split('/');
    if (a.id !== 'pas-fermer-aller') a.hidden = !pagesDe(y).some((q) => q.id === x);
  }
  dessinerNav();
}

addEventListener('hashchange', () => {
  const lien = lienRecu();
  if (lien) { ouvrir(lien); return; }
  montrerVue();
  for (const li of document.querySelectorAll('.gens > li')) if (li.decidee) li.remove();
  gensVus = ''; momentsVus = ''; canauxVus = ''; dossiersVus = '';
  majPoints();
  const { r, p, choisie } = ici(), h = choisie ? $('t-' + r + '-' + p) : $('s-' + r).querySelector('h2');
  if (choisie) $('p-' + r + '-' + p).querySelector('.lecture').scrollTop = 0;
  h.tabIndex = -1;
  h.focus({ preventScroll: true });
});

boutonsPeriode();
boutonsMesure();
$('minuit').textContent = new Date(Date.UTC(2026, new Date().getMonth(), new Date().getDate())).toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' });
ouvrir(lienRecu());
