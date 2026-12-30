// Poste de pilotage. Le jeton reste dans une variable de cet onglet (ni stockage local ni
// cookie) ; la page n'écrit que du texte (textContent), jamais de HTML.
'use strict';

// session : { jeton, fin } de la session ouverte ; fin annule ses requêtes en vol. null : fermée.
let session = null;

const $ = (id) => document.getElementById(id);

function el(nom, texte, classe) {
  const e = document.createElement(nom);
  if (texte !== undefined) e.textContent = texte;
  if (classe) e.className = classe;
  return e;
}

const nombre = new Intl.NumberFormat('fr-FR');

function octets(n) {
  const u = [n < 2 ? 'octet' : 'octets', 'Kio', 'Mio', 'Gio', 'Tio']; // « 0 octet », « 1 octet » (ADMIN-24)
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

function pourcent(a, b) {
  return b > 0 ? Math.round(a / b * 100) + ' %' : 'sans plafond';
}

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

// pluriel : « 1 erreur », « 0 erreur », « 2 erreurs » (ADMIN-11 : plus de « erreur(s) »).
function pluriel(n, un, plusieurs) {
  return nombre.format(n) + '\u00a0' + (Math.abs(n) >= 2 ? plusieurs : un);
}

function fait(dl, nom, valeur) {
  dl.append(el('dt', nom), el('dd', valeur));
}

function chiffre(dl, nom, valeur) {
  const d = el('div');
  d.append(el('dt', nom), el('dd', nombre.format(valeur)));
  dl.append(d);
}

// jauge : valeur face à son plafond. Au-delà de 80 % : ambre ; de 95 % : rouge. Largeur posée
// par CSSOM (style.width), permis par la CSP, qui n'interdit que les attributs style.
function jauge(parent, nom, valeur, max, texte) {
  const j = el('div', undefined, 'jauge');
  const l = el('div', undefined, 'ligne');
  l.append(el('span', nom), el('span', texte));
  j.append(l);
  if (max > 0) {
    const r = Math.min(Math.max(valeur / max, 0), 1);
    const b = el('div', undefined, 'barre-jauge ' + (r >= 0.95 ? 'grave' : r >= 0.8 ? 'attention' : 'ok'));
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

function compte(parent, nom, valeur, max) {
  jauge(parent, nom, valeur, max, nombre.format(valeur) + ' / ' + nombre.format(max));
}

function afficher(e) {
  const s = e.sante;

  // Chaque information une seule fois (D42-72) : gel et erreurs sont dans leurs
  // feux et leurs sections ; Go et le build dans « Ce qui tourne ».
  const d = neuf('sante');
  fait(d, 'En marche depuis', duree(s.en_marche_depuis_s));
  fait(d, 'Site', s.origine || 'origine non configurée');
  poser(d);

  const st = e.stockage, sto = neuf('stockage');
  jauge(sto, 'Plafond : place prise ou réservée aux messages', st.utilise, st.plafond,
    octets(st.utilise) + ' sur ' + octets(st.plafond) + ' (' + pourcent(st.utilise, st.plafond) + ')');
  jauge(sto, 'Disque occupé', st.disque_total - st.disque_libre, st.disque_total,
    octets(st.disque_libre) + ' libres sur ' + octets(st.disque_total));
  // Intitulé au-dessus de la valeur (ADMIN-26) : la carte n'a qu'un tiers de la largeur.
  const sd = el('dl', undefined, 'faits empile');
  fait(sd, 'Messages et fichiers gardés', octets(st.octets_messagerie_occupes));
  fait(sd, 'Place restante sous le plafond', octets(st.restant));
  if (e.historique) {
    fait(sd, 'Avant disque plein', joursRestants(e.historique.jours_disque_restants));
    fait(sd, 'Avant plafond atteint', joursRestants(e.historique.jours_plafond_restants));
  }
  sto.append(sd);
  poser(sto);

  const u = e.usage;
  const ud = neuf('usage-details');
  fait(ud, 'Fichiers chiffrés reçus', octets(u.octets_recus));
  fait(ud, 'Fichiers chiffrés servis', octets(u.octets_servis));
  poser(ud);

  const c = e.capacite, ch = neuf('charge');
  if (s.comptes_actif) {
    jauge(ch, 'Téléphones connectés', Math.max(0, u.telephones), c.telephones_max,
      (u.telephones < 0 ? 'moins de 10' : nombre.format(u.telephones)) + ' / ' + nombre.format(c.telephones_max));
  }
  jauge(ch, 'Fichiers en cours d’envoi', u.envois_en_cours, c.envois_max,
    nombre.format(u.envois_en_cours) + ' / ' + nombre.format(c.envois_max) + ' (pic ' + nombre.format(u.envois_pic) + ')');
  jauge(ch, 'Fichiers en cours de lecture', u.lectures_en_cours, c.lectures_max,
    nombre.format(u.lectures_en_cours) + ' / ' + nombre.format(c.lectures_max) + ' (pic ' + nombre.format(u.lectures_pic) + ')');
  compte(ch, 'Appels disque en cours', c.appels_disque, c.appels_disque_max);
  poser(ch);

  const m = e.memoire, me = neuf('memoire');
  jauge(me, 'Mémoire', m.utilisee, m.limite,
    m.limite > 0 ? octets(m.utilisee) + ' sur ' + octets(m.limite) : octets(m.utilisee) + ' (sans limite)');
  const md = el('dl', undefined, 'faits');
  fait(md, 'Goroutines', nombre.format(m.goroutines));
  fait(md, 'Fils du système', m.fils_systeme > 0 ? nombre.format(m.fils_systeme) : 'illisible ici');
  fait(md, 'Passes du ramasse-miettes', nombre.format(m.passes_gc));
  fait(md, 'Dernière pause', (m.derniere_pause_gc_ns / 1e6).toFixed(2).replace('.', ',') + '\u00a0ms');
  me.append(md);
  poser(me);

  appels(e);
  sections(s);
  afficherAccueil(e); // pose dernierEtat, lu par boutonGel (maintenance)
  for (const q of Object.keys(GELS)) boutonGel(q);
}

// appels : relais (configuration) et identifiants donnés depuis le démarrage. Le serveur ne voit
// pas les appels eux-mêmes.
function appels(e) {
  const s = e.sante;
  $('carte-appels').hidden = !s.comptes_actif;
  const p = neuf('appels-pastilles');
  p.append(s.relais_turn ? el('li', 'Relais configuré', 'badge ok') : el('li', 'Relais non configuré', 'badge'));
  p.append(s.appels_offerts ? el('li', 'Appels proposés', 'badge ok')
    : el('li', 'Appels non proposés', 'badge'));
  poser(p);
  const d = neuf('appels');
  fait(d, 'Identifiants du relais donnés, depuis le démarrage', nombre.format(e.usage.identifiants_turn));
  poser(d);
}

// Gels : chacun son bouton et son état.
const GELS = {
  comptes: { champ: 'comptes_geles', nom: 'Nouveaux comptes',
    gele: 'Gelés : aucune inscription. Les comptes existants gardent tout.' },
  fichiers: { champ: 'fichiers_geles', nom: 'Nouveaux fichiers',
    gele: 'Gelés : aucun nouveau fichier. Messages, appels et fichiers déjà envoyés continuent.' },
};

const estGele = (q) => !!dernierEtat && dernierEtat.sante[GELS[q].champ];

function boutonGel(q) {
  const m = dernierEtat ? dernierEtat.sante.maintenance : 'aucune';
  const b = $('gel-' + q);
  if (!b.dataset.arme) b.textContent = estGele(q) ? 'Rétablir' : 'Geler';
  $('gel-' + q + '-etat').textContent = estGele(q) ? GELS[q].gele
    : q === 'comptes' && m === 'imminente'
      ? 'Refusés par la maintenance imminente (pas par le gel) : ils reviennent seuls après le redémarrage.'
      : 'Ouverts.';
  if (q === 'comptes') maintenanceAnnoncee(m);
}

function maintenanceAnnoncee(m) {
  // ADMIN-4 : la maintenance annoncée se lit ici aussi ; elle s'annonce et s'annule sur la
  // machine (deploy/annonce.sh, README §5).
  const p = $('maint-etat'), e = dernierEtat && dernierEtat.sante;
  p.hidden = !e || m === 'aucune' || !m;
  if (!p.hidden) {
    p.textContent = (m === 'imminente' ? 'Maintenance imminente : nouveaux comptes refusés. '
      : 'Maintenance annoncée (bandeau sur le site). ')
      + 'Début ' + heureFr(e.maintenance_debut) + ', fin prévue ' + heureFr(e.maintenance_fin)
      + '. Annuler : sur la machine (deploy/annonce.sh, README §5).';
  }
}

// ----- Session et lecture en direct -----
//
// La page redemande l'état PAUSE ms après chaque réponse, une seule demande à la fois : pas de
// connexion tenue ouverte, le jeton est vérifié à chaque fois, et rien n'est demandé onglet caché ou
// fermé.
const PAUSE = 100;
const VIEUX = 3000; // sans réponse depuis plus longtemps : chiffres figés, dit clairement
const GRACE = 5 * 60 * 1000; // coupure plus longue : jeton oublié

let lu = 0; // heure du dernier état affiché
let lectures = 0; // lectures d'état lancées
let affichee = 0; // numéro de celle qui est affichée
let reveiller = () => {};

const attendre = (ms) => new Promise((fini) => {
  const t = setTimeout(fini, ms);
  reveiller = () => { clearTimeout(t); fini(); };
});

// CHIFFRES : tout ce que la session a rempli, vidé quand elle ferme.
const CHIFFRES = '#tableau :is(dl, tbody, .feux, .badges, .alertes, .kpis, .courbes, .liste, .resultat, .verdict, #principale, #stockage, #memoire, #charge, #evolution, #bannis-total)';

// fermer : le jeton est oublié, les requêtes en vol annulées, les chiffres effacés, et la page revient
// à la saisie. Appelée dès qu'une réponse refuse le jeton (404 : ce qui répond n'est pas, ou plus, le
// serveur qui le connaît).
function fermer(message) {
  if (session) session.fin.abort();
  session = null;
  dernierEtat = null; dernierEntretien = null; finis = { jours: [], mois: [] }; bannisVus = ''; moisChoisi = 0; page = 0;
  for (const b of document.querySelectorAll('.arme')) desarmer(b);
  for (const e of document.querySelectorAll(CHIFFRES)) vider(e);
  $('tableau').hidden = true;
  $('entree').hidden = false;
  $('jeton').value = '';
  $('bannir-cible').value = '';
  $('entree-erreur').textContent = message;
}

// Onglet fermé, quitté ou mis en cache par le navigateur : le jeton ne survit pas.
addEventListener('pagehide', () => fermer(''));
document.addEventListener('visibilitychange', () => { if (!document.hidden) reveiller(); });
$('quitter').addEventListener('click', () => { fermer(''); $('jeton').focus(); });

async function appel(methode, chemin, corps) {
  const s = session;
  if (!s) throw new Error('session fermée');
  const r = await fetch(chemin, {
    method: methode,
    headers: corps === undefined
      ? { Authorization: 'Bearer ' + s.jeton }
      : { Authorization: 'Bearer ' + s.jeton, 'Content-Type': 'text/plain' },
    body: corps, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    // Tunnel figé : la lecture échoue. Actions : au-delà de l'échéance du serveur (20 s).
    signal: AbortSignal.any([s.fin.signal, AbortSignal.timeout(methode === 'GET' ? 5000 : 30000)]),
  });
  const json = await r.json().catch(() => null);
  if (session !== s) throw new Error('session fermée');
  return { ok: r.ok, statut: r.status, json };
}

// lirePage : le script que sert ce port, demandé sans le jeton : est-ce bien notre serveur, à la même
// version ?
async function lirePage() {
  const r = await fetch('/admin.js', { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('illisible');
  return r.text();
}
let maPage = '';
lirePage().then((t) => { maPage = t; }, () => {});
const AUTRE_PAGE = 'Le tableau de bord servi ici a changé (mise à jour, ou autre programme sur ce port) : recharger la page.';

// rafraichir : 'ok', 'refus' (le serveur a répondu sans accepter le jeton) ou 'injoignable'.
async function rafraichir() {
  const n = ++lectures;
  let r;
  try { r = await appel('GET', '/api/state'); } catch { return 'injoignable'; }
  if (!r.ok || !r.json) return r.statut === 404 ? 'refus' : 'injoignable';
  if (n < affichee) return 'ok'; // dépassée par une lecture plus récente
  try {
    afficher(r.json);
  } catch {
    return 'refus'; // réponse qui n'a pas la forme de l'état : ce n'est pas notre serveur
  }
  affichee = n;
  lu = Date.now();
  fraicheur();
  return 'ok';
}

// fraicheur : « En direct », ou depuis quand les chiffres sont figés (relu chaque seconde).
function fraicheur() {
  if (!session || !lu) return;
  const age = Date.now() - lu, fige = age > VIEUX && !document.hidden;
  const f = $('fraicheur');
  f.textContent = fige ? 'Figé depuis ' + duree(Math.floor(age / 1000)) : 'En direct';
  f.classList.toggle('fige', fige);
  $('perdu').hidden = !fige;
  $('tableau').classList.toggle('fige', fige);
}
setInterval(fraicheur, 1000);

async function suivre(s) {
  for (let tour = 0; session === s; tour++) {
    if (document.hidden) { await attendre(60000); continue; }
    const r = await rafraichir();
    if (session !== s) return;
    if (r === 'refus') {
      fermer('Session fermée : le serveur a refusé le jeton (changé, ou autre programme sur ce port). Le jeton a été oublié.');
      return;
    }
    if (r === 'injoignable') { await reprendre(s); continue; }
    if (tour % 10 === 0) chargerEntretien();
    await attendre(PAUSE);
  }
}

// reprendre : coupure (tunnel, redémarrage). Le jeton n'est pas envoyé tant que le port ne sert pas de
// nouveau cette même page ; au bout de GRACE, il est oublié.
async function reprendre(s) {
  for (const debut = Date.now(); session === s; ) {
    await attendre(1000);
    const t = await lirePage().catch(() => null);
    if (session !== s) return;
    if (t === maPage) { finisVieux = true; return; }
    if (t !== null) { fermer(AUTRE_PAGE); return; }
    if (Date.now() - debut > GRACE) {
      fermer('Session fermée : serveur injoignable depuis 5 minutes. Le jeton a été oublié ; rouvrir le tunnel, puis le saisir de nouveau.');
      return;
    }
  }
}

$('entree').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const saisi = $('jeton').value.trim();
  fermer('');
  const s = session = { jeton: saisi, fin: new AbortController() };
  const t = await lirePage().catch(() => null);
  if (session !== s) return;
  if (t !== null) maPage ||= t;
  const r = t === null ? 'injoignable' : t !== maPage ? 'autre' : await rafraichir();
  if (session !== s) return;
  if (r !== 'ok') {
    fermer({ autre: AUTRE_PAGE, refus: 'Jeton refusé.', injoignable: 'Serveur injoignable : vérifier le tunnel SSH.' }[r]);
    $('jeton').focus();
    return;
  }
  $('entree').hidden = true;
  $('tableau').hidden = false;
  chargerVersions();
  suivre(s);
});

for (const q of Object.keys(GELS)) {
  const b = $('gel-' + q);
  confirmer(b, () => {
    // Décidé au premier appui : un autre onglet peut changer l'état avant le second.
    const gele = estGele(q);
    return [gele ? 'rétablir' : 'geler', async () => {
      const r = await envoyer('POST', (gele ? '/api/unfreeze/' : '/api/freeze/') + q);
      if (!r) return;
      $('resultat').textContent = r.ok ? GELS[q].nom + (gele ? ' rétablis.' : ' gelés.') : 'Non confirmé par le serveur : vérifier l’état ci-dessous.';
      await rafraichir();
    }];
  });
}

// ---------------------------------------------------------------------------------------
// Bannissements et comptes (conception du compte §21.14). La page ne reçoit jamais d'adresse ni
// de pseudo : seulement des nombres et des identifiants de bannissement « B-… ».

const CATEGORIES = ['Terrorisme', 'Abus sexuels sur mineurs', 'Contenu sexuel non consenti', 'Violence ou menaces',
  'Haine ou discrimination', 'Harcèlement', 'Piratage ou logiciel malveillant', 'Arnaque',
  'Données personnelles exposées', 'Autre'];

let comptesActifs = false;
let page = 0;
let bannisVus = ''; // nombre de bannis et jour de la liste affichée
let listesBannis = 0; // listes demandées

function option(select, valeur, texte, choisie) {
  const o = el('option', texte);
  o.value = String(valeur);
  if (choisie) o.selected = true;
  select.append(o);
}

function remplirMotifs(select, choisi) {
  vider(select);
  CATEGORIES.forEach((c, i) => option(select, i + 1, c, i + 1 === choisi));
}

function dateFr(d) {
  if (!d) return '';
  const [a, m, j] = d.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1, j)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  // « 1er décembre », jamais « 1 décembre » (ADMIN-27).
  return j === 1 ? t.replace(/^1 /, '1er ') : t;
}

// sections : onglets et cartes du compte montrés seulement avec SHH_COMPTES=1.
function sections(s) {
  comptesActifs = !!s.comptes_actif;
  for (const id of ['nav-comptes', 'nav-moderation', 'carte-bannir', 'carte-bannis', 'carte-comptes']) {
    $(id).hidden = !comptesActifs;
  }
  montrerVue();
}

// confirmer : second appui sur le même bouton (texte « Confirmer : … ») dans les 5 secondes. preparer
// rend, au premier appui, [texte, action]. Un double-clic ou une touche tenue ne confirme rien.
function confirmer(bouton, preparer) {
  let action = null, dernier = 0;
  bouton.addEventListener('click', async (ev) => {
    ev.preventDefault();
    const presse = Date.now() - dernier < 400;
    dernier = Date.now();
    if (!bouton.dataset.arme) {
      const [texte, a] = preparer();
      action = a;
      bouton.dataset.texte = bouton.textContent;
      bouton.dataset.arme = '1';
      bouton.textContent = 'Confirmer : ' + texte;
      bouton.classList.add('arme');
      bouton.minuterie = setTimeout(() => desarmer(bouton), 5000);
      return;
    }
    if (presse) return;
    desarmer(bouton);
    bouton.disabled = true;
    try { await action(); } finally { bouton.disabled = false; }
  });
}

function desarmer(b) {
  clearTimeout(b.minuterie);
  if (b.dataset.arme) b.textContent = b.dataset.texte;
  delete b.dataset.arme;
  b.classList.remove('arme');
}

// envoyer : corps JSON, ou texte tel quel (jamais dans l'URL). Refus du jeton (404) : session fermée. Rend la
// réponse, ou null si la session vient d'être fermée.
async function envoyer(methode, chemin, objet) {
  const r = await appel(methode, chemin, typeof objet === 'object' ? JSON.stringify(objet) : objet)
    .catch(() => ({ ok: false, statut: 0, json: null }));
  if (r.statut === 404) {
    fermer('Session fermée : le serveur a refusé le jeton. Le jeton a été oublié.');
    return null;
  }
  return session ? r : null;
}

function messageErreur(r) {
  const e = r.json && r.json.error;
  if (r.statut === 429) return 'Refusé : 20 bannissements par heure au plus (garde-fou). Réessayer plus tard.';
  if (e === 'bad_request') return 'Demande refusée : valeur hors des bornes. Rien n’a été fait.';
  return 'Non confirmé par le serveur : vérifier la liste avant de recommencer.';
}

function ligneBan(b) {
  if (!b) return 'effacé';
  return b.id + ', depuis le ' + dateFr(b.debut) + ', motif ' + CATEGORIES[b.motif - 1] + ', ' + etatCompte(b);
}

const etatCompte = (b) => (b.efface ? 'compte bloqué, effacé le ' + dateFr(b.efface) : 'compte effacé');

// ----- Bannissements -----

// suivreBannis : liste relue quand leur nombre ou le jour change, jamais pendant une confirmation.
function suivreBannis(e) {
  if (!e.comptes) return;
  const cle = e.comptes.bannis + ' ' + (e.historique ? e.historique.jour : 0);
  if (cle === bannisVus || document.querySelector('#bannis .arme')) return;
  bannisVus = cle;
  chargerBannis();
}

async function chargerBannis() {
  const n = ++listesBannis;
  const r = await envoyer('POST', '/api/banned', { page });
  if (!r || n !== listesBannis) return;
  if (!r.ok || !r.json) { $('bannis-resultat').textContent = 'Liste illisible.'; bannisVus = ''; return; }
  const total = r.json.total;
  if (page > 0 && r.json.bannis.length === 0) { page--; return chargerBannis(); }
  const debut = page * r.json.par_page;
  $('bannis-total').textContent = total === 0 ? 'Aucun bannissement.'
    : pluriel(total, 'bannissement', 'bannissements') + (total > r.json.bannis.length ? ' ; ' + (debut + 1) + ' à ' + (debut + r.json.bannis.length) + ' ici.' : '.');
  $('bannis-pages').hidden = total <= r.json.par_page;
  $('page-avant').disabled = page === 0;
  $('page-apres').disabled = debut + r.json.bannis.length >= total;
  $('bannis').replaceChildren(...r.json.bannis.map(ligneBanni));
}

function ligneBanni(b) {
  const li = el('li');
  const tete = el('p', undefined, 'tete');
  tete.append(el('span', b.id, 'code'), el('span', b.efface ? 'bloqué' : 'effacé', 'badge grave'));
  li.append(tete);
  li.append(el('p', 'Depuis le ' + dateFr(b.debut) + ' · motif : ' + CATEGORIES[b.motif - 1] +
    ' · ' + etatCompte(b), 'meta'));
  const outils = el('div', undefined, 'outils');
  const lever = el('button', 'Lever le bannissement', 'detruire');
  lever.type = 'button';
  confirmer(lever, () => [b.efface ? 'lever (compte rendu)' : 'lever (pseudo exact et passkeys de nouveau utilisables ; le compte effacé ne revient pas)', async () => {
    const r = await envoyer('POST', '/api/banned/action', { id: b.id, action: 'lever' });
    if (!r) return;
    const res = $('bannis-resultat');
    if (r.ok && r.json && r.json.introuvable) res.textContent = 'Introuvable : déjà levé.';
    else if (r.ok && r.json) res.textContent = 'Levé : ' + ligneBan(r.json.avant) + '.';
    else res.textContent = messageErreur(r);
    chargerBannis();
  }]);
  outils.append(lever);
  li.append(outils);
  return li;
}

$('page-avant').addEventListener('click', () => { if (page > 0) { page--; chargerBannis(); } });
$('page-apres').addEventListener('click', () => { page++; chargerBannis(); });

remplirMotifs($('bannir-motif'), 10);

// Bannir par pseudo exact : le champ est vidé avant l'envoi.
$('bannir-cible').addEventListener('input', () => desarmer($('bannir-bouton')));
$('bannir-motif').addEventListener('change', () => desarmer($('bannir-bouton')));
confirmer($('bannir-bouton'), () => ['bannir : compte bloqué puis effacé', async () => {
  const champ = $('bannir-cible');
  const v = champ.value.trim();
  champ.value = '';
  const res = $('bannir-resultat');
  if (!v) { res.textContent = 'Rien à bannir : champ vide.'; return; }
  const r = await envoyer('POST', '/api/ban', { pseudo: v, motif: Number($('bannir-motif').value) });
  if (!r) return;
  if (r.ok && r.json && r.json.introuvable) {
    res.textContent = 'Introuvable : aucun compte actif avec ce pseudo exact (ou déjà banni). Rien n’a été fait.';
  } else if (r.ok && r.json) res.textContent = 'Compte banni (' + ligneBan(r.json.ban) + ').';
  else if (r.statut === 400) res.textContent = 'Ce n’est pas un pseudo. Rien n’a été fait.';
  else res.textContent = messageErreur(r);
  chargerBannis();
}]);
$('bannir').addEventListener('submit', (ev) => { ev.preventDefault(); $('bannir-bouton').click(); });

// ----- Comptes -----

function afficherComptes(a) {
  $('comptes-absents').hidden = !!a;
  const c = neuf('comptes-chiffres'), u = neuf('comptes-usage');
  if (a) {
    chiffre(c, 'Comptes (plafond ' + nombre.format(a.comptes_max) + ')', a.comptes);
    chiffre(c, 'Passkeys', a.passkeys);
    // ADMIN-10 : plus de « rester connecté » (D42-65 : session toujours gardée) ; intitulés lisibles.
    chiffre(c, 'Passkeys qui ouvrent les données sans clé de récupération', a.passkeys_prf);
    chiffre(c, 'Comptes qui perdraient l’accès avec leur seul appareil (aucune passkey copiée sur un autre)', a.comptes_sans_passkey_synchronisable);
    chiffre(u, 'Comptes créés', a.inscriptions);
    chiffre(u, 'Connexions par passkey', a.connexions);
    chiffre(u, 'Récupérations par la clé', a.recuperations);
    chiffre(u, 'Passkeys ou clés de récupération refusées', a.echecs_connexion);
    chiffre(u, 'Comptes supprimés par leur propriétaire', a.suppressions);
    chiffre(u, 'Comptes effacés par le serveur (inactifs, bannis)', a.effaces_par_le_serveur);
    const att = [['justes', a.attestations_justes], ['absentes', a.attestations_absentes], ['refusées', a.attestations_refusees],
      ["d'une app ancienne", a.attestations_app_ancienne]];
    if (a.telephones_pannes > 0) chiffre(u, 'Téléphones bannis : Apple ou Google en panne', a.telephones_pannes);
    if (att.some(([, n]) => n > 0)) for (const [nom, n] of att) chiffre(u, "Preuves d'app " + nom, n);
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

const SVG = 'http://www.w3.org/2000/svg'; // espace de noms XML, jamais chargé
let dernierEtat = null;
let finis = { jours: [], mois: [] }; // /api/history : jours et mois finis, du plus ancien au plus récent
let finisVieux = false; // serveur retrouvé après une coupure : à relire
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

// Lignes du résumé : libellé, lecture, format (nombre par défaut), condition.
const INDICATEURS = [
  ['Fichiers chiffrés reçus', (c) => c.octets_recus, octets],
  ['Fichiers chiffrés servis', (c) => c.octets_servis, octets],
  ['Pic d’envois de fichiers simultanés', (c) => c.pic_envois],
  ['Pic de lectures de fichiers simultanées', (c) => c.pic_lectures],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES],
  ['Erreurs serveur', erreursServeur, undefined, undefined, -1],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, -1],
];

// Catégories d'« Erreurs » : clé (nom JSON), libellé, condition.
const ERREURS = [
  ['erreurs_5xx_compte', 'Erreurs 5xx : compte', COMPTES],
  ['erreurs_5xx_autres', 'Erreurs 5xx : autres routes'],
  ['erreurs_direct', 'Connexions des téléphones coupées par une erreur', COMPTES],
  ['paniques', 'Paniques récupérées (API, entretien)'],
  ['entretien_rate', 'Tours d’entretien ratés'],
  ['vidages_wal_rates', 'Vidages de la base ratés (WAL)'],
  ['refus_debit', 'Refus : limite de débit (429)'],
];
// Refus de débit : le service qui se protège, pas une panne (hors du feu).
const REFUS = new Set(['refus_debit']);

// Courbes de « Activité » : libellé, lecture d'un jour, format, condition, options
// (barres : valeurs rares, un trait par jour).
const COURBES = [
  ['Fichiers chiffrés reçus', (c) => c.octets_recus, octets],
  ['Fichiers chiffrés servis', (c) => c.octets_servis, octets],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES, { barres: true }],
  ['Erreurs serveur', erreursServeur, undefined, undefined, { barres: true, mauvais: true }],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, { barres: true, mauvais: true }],
];

// Cartes d'indicateurs de la vue d'ensemble : libellé, lecture d'un jour, format, condition
// (monter est toujours bon).
const KPIS = [
  ['Fichiers chiffrés reçus', (c) => c.octets_recus, octets],
  ['Fichiers chiffrés servis', (c) => c.octets_servis, octets],
  ['Inscriptions', (c) => c.inscriptions, undefined, COMPTES],
];

function evolution(a, b) {
  if (b === 0) return a === 0 ? '=' : 'nouveau';
  const p = Math.round((a - b) / b * 100);
  return (p > 0 ? '+' : '') + p + ' %';
}

// variation : pastille « ▲ +12 % » colorée selon que la hausse est bonne ou mauvaise ; le
// sens est aussi dit par la flèche et le signe (pas par la couleur seule).
function variation(a, b, sens) {
  const t = evolution(a, b);
  const fleche = a > b ? '▲ ' : a < b ? '▼ ' : '';
  const v = el('span', fleche + t, 'variation');
  if (a !== b) v.classList.add((a > b) === (sens !== -1) ? 'bonne' : 'mauvaise');
  return v;
}

function cellule(texte, classe, etiquette) {
  const td = el('td', texte, classe);
  if (etiquette) td.dataset.l = etiquette;
  return td;
}

function afficherAccueil(e) {
  dernierEtat = e;
  const s = e.sante, h = e.historique;
  $('historique-absent').hidden = !!h;
  $('carte-resume').hidden = !h;
  majAlertes();
  afficherIndicateurs(e);
  if (s.comptes_actif) { afficherComptes(e.comptes); suivreBannis(e); }
  const dernier = finis.jours.at(-1);
  if (h && (finisVieux || !dernier || dernier.jour + 86400 !== h.jour)) chargerHistorique();
  dessinerKpis();
  dessinerCourbes();
  dessinerEvolution();
  if (!h) return;

  const tb = neuf('resume');
  for (const [nom, lire, format, si, sens] of INDICATEURS) {
    if (si && !si(s)) continue;
    const f = format || ((n) => nombre.format(n));
    const a = lire(h.sept_jours), b = lire(h.sept_jours_avant);
    const tr = el('tr');
    const th = el('th', nom);
    th.scope = 'row';
    const ev = cellule(undefined, 'n', 'Évolution');
    ev.append(variation(a, b, sens));
    tr.append(th, cellule(f(lire(h.aujourdhui)), 'n', 'Aujourd’hui'), cellule(f(lire(h.hier)), 'n', 'Hier'),
      cellule(f(a), 'n', '7 jours'), cellule(f(b), 'n', '7 jours d’avant'), ev);
    tb.append(tr);
  }
  poser(tb);

  const te = neuf('erreurs-table');
  for (const [cle, nom, si] of ERREURS) {
    if (si && !si(s)) continue;
    const x = h.erreurs[cle];
    const tr = el('tr', undefined, x.aujourdhui > 0 ? (REFUS.has(cle) ? 'surveiller' : 'grave') : undefined);
    const th = el('th', nom);
    th.scope = 'row';
    const auj = cellule(undefined, 'n', 'Aujourd’hui');
    auj.append(x.aujourdhui > 0 ? el('span', nombre.format(x.aujourdhui), REFUS.has(cle) ? 'badge attention' : 'badge grave')
      : el('span', '0', 'zero'));
    tr.append(th, cellule(nombre.format(x.depuis_demarrage), 'n', 'Depuis le démarrage'), auj,
      cellule(nombre.format(h.sept_jours[cle]), 'n', '7 jours'),
      cellule(x.derniere_heure > 0 ? heureFr(x.derniere_heure) : '—', 'n', 'Dernière fois'));
    te.append(tr);
  }
  poser(te);
}

function joursRestants(n) {
  if (n === -1) return '—, il faut 7 jours d’historique';
  if (n === -2) return 'ne se remplit pas';
  return nombre.format(n) + ' j';
}

function afficherIndicateurs(e) {
  const d = neuf('indicateurs'), api = e.api;
  // Refus de capacité (503 : place, gel, maintenance) : le service qui se
  // protège, pas une panne ; hors du feu « Erreurs » (ROBUSTESSE-5).
  fait(d, 'Refus faute de place, comptes gelés ou maintenance, depuis le démarrage', nombre.format(e.usage.refus_capacite));
  if (api.requetes_heure > 0) {
    fait(d, 'Temps de réponse de l’API, dernière heure', (api.latence_moyenne_us / 1000).toFixed(1).replace('.', ',') + ' ms en moyenne');
    fait(d, '95 % des requêtes en moins de', api.latence_p95_us < 0 ? 'plus de 60 s' : nombre.format(api.latence_p95_us / 1000) + ' ms');
    fait(d, 'Requêtes mesurées (dernière heure)', nombre.format(api.requetes_heure));
  } else {
    fait(d, 'Temps de réponse de l’API', 'aucune requête dans l’heure');
  }
  poser(d);
}

// categoriesDuJour : catégories d'erreurs (hors refus) qui ont compté aujourd'hui.
function categoriesDuJour(h) {
  return Object.entries(h.erreurs).filter(([cle, x]) => x.aujourdhui > 0 && !REFUS.has(cle)).length;
}

// majAlertes : feux, pastilles de la navigation et, hors de la vue d'ensemble (qui montre déjà les
// feux), une seule ligne qui les résume avec un lien vers chaque section (D42-72 : le détail
// n'est dit qu'une fois, dans son feu et sa section).
function majAlertes() {
  const e = dernierEtat;
  if (!e) return;
  const h = e.historique;
  const n = h ? categoriesDuJour(h) : 0;
  pastilleNav('nav-erreurs-n', n);
  const feux = majFeux();
  const ul = neuf('alertes');
  const li = el('li'), t = el('span'); // un seul enfant : la puce garde son écart
  const groupe = (niveau, mot) => {
    const f = feux.filter((x) => x[1] === niveau);
    if (!f.length) return;
    if (t.firstChild) t.append(' · ');
    t.append(mot + ' : ');
    f.forEach((x, k) => {
      if (k) t.append(', ');
      const a = el('a', x[0]);
      a.href = x[3];
      t.append(a);
    });
  };
  groupe('grave', 'À traiter');
  groupe('attention', 'À surveiller');
  for (const q of Object.keys(GELS).filter(estGele)) {
    if (t.firstChild) t.append(' · ');
    const a = el('a', GELS[q].nom + ' gelés');
    a.href = '#actions';
    t.append(a);
  }
  if (feux.some((x) => x[1] === 'grave')) li.className = 'grave';
  li.append(t);
  if (t.firstChild) ul.append(li);
  poser(ul);
  $('alertes').hidden = !t.firstChild || vueCourante() === 'ensemble';
}

function pastilleNav(id, n) {
  const p = $(id);
  p.hidden = n === 0;
  if (p.textContent !== (n > 0 ? nombre.format(n) : '')) p.textContent = n > 0 ? nombre.format(n) : '';
  p.setAttribute('aria-label', n > 0 ? nombre.format(n) + ' à voir' : '');
}

// Feux : vert (ok), orange (attention), rouge (grave), gris (sans objet). Toujours avec un mot.
const NIVEAUX = { ok: 'Normal', attention: 'À surveiller', grave: 'À traiter', neutre: 'Sans objet' };

function feuDisque(e) {
  const st = e.stockage;
  const occupe = st.disque_total > 0 ? (st.disque_total - st.disque_libre) / st.disque_total : 0;
  const plafond = st.plafond > 0 ? st.utilise / st.plafond : 0;
  const niveau = e.alertes.disque_bas ? 'grave' : (occupe >= 0.8 || plafond >= 0.7 ? 'attention' : 'ok');
  const detail = niveau === 'grave' ? 'moins de 10 % avant refus, ou plein sous 14 j' : niveau === 'attention' ? 'place à surveiller' : 'place suffisante';
  return ['Disque', niveau, detail, '#ensemble'];
}

function feuMemoire(e) {
  const m = e.memoire;
  if (!(m.limite > 0)) return ['Mémoire', 'ok', 'sans limite', '#ensemble'];
  const r = m.utilisee / m.limite;
  return ['Mémoire', r >= 0.95 ? 'grave' : r >= 0.8 ? 'attention' : 'ok',
    r >= 0.95 ? 'plus de 95 % de la limite' : r >= 0.8 ? 'plus de 80 % de la limite' : 'sous la limite', '#ensemble'];
}

function feuErreurs(e) {
  const h = e.historique;
  if (!h) return ['Erreurs', e.sante.vidages_wal_rates > 0 ? 'attention' : 'neutre', 'historique indisponible (stats.db)', '#erreurs'];
  const cinq = erreursServeur(h.aujourdhui), n = categoriesDuJour(h);
  const niveau = cinq >= 10 || h.aujourdhui.paniques > 0 ? 'grave'
    : (n > 0 || e.sante.vidages_wal_rates > 0 || h.ecriture_ratee ? 'attention' : 'ok');
  const detail = n > 0 ? pluriel(cinq, 'erreur serveur', 'erreurs serveur') + ', ' + pluriel(n, 'sorte', 'sortes')
    : h.ecriture_ratee ? 'dernier relevé non écrit (stats.db)'
      : e.sante.vidages_wal_rates > 0 ? 'vidages de la base ratés' : 'aucune aujourd’hui';
  return ['Erreurs', niveau, detail, '#erreurs'];
}

// feuMaintenance : seulement quand une maintenance est annoncée (ADMIN-4).
function feuMaintenance(e) {
  const m = e.sante.maintenance;
  if (m === 'imminente') return ['Maintenance', 'attention', 'imminente : nouveaux comptes refusés', '#actions'];
  if (m === 'annoncee') return ['Maintenance', 'attention', 'annoncée pour le ' + heureFr(e.sante.maintenance_debut), '#actions'];
  return null;
}

function majFeux() {
  const e = dernierEtat;
  if (!e) return [];
  const feux = [feuDisque(e), feuMemoire(e), feuErreurs(e), feuEntretien(), feuMaintenance(e)]
    .filter(Boolean);
  const ul = neuf('feux');
  for (const [nom, niveau, detail, ancre] of feux) {
    const li = el('li', undefined, 'feu ' + niveau);
    const a = el('a');
    a.href = ancre;
    a.append(el('span', undefined, 'lampe'), el('span', nom, 'feu-nom'), el('span', NIVEAUX[niveau], 'feu-niveau'), el('span', detail, 'feu-detail'));
    li.append(a);
    ul.append(li);
  }
  poser(ul);
  const rouges = feux.filter((f) => f[1] === 'grave').length, oranges = feux.filter((f) => f[1] === 'attention').length;
  const v = $('pouls-verdict');
  v.className = 'verdict ' + (rouges ? 'grave' : oranges ? 'attention' : 'ok');
  v.textContent = (rouges ? (rouges === 1 ? 'Un point à traiter' : rouges + ' points à traiter')
    : oranges ? (oranges === 1 ? 'Un point à surveiller' : oranges + ' points à surveiller') : 'Tout va bien')
    + Object.keys(GELS).filter(estGele).map((q) => ', ' + GELS[q].nom.toLowerCase() + ' gelés').join('');
  return feux;
}

// ----- Indicateurs (cartes) -----

// fenetres : la période choisie et celle d'avant (null si l'historique n'est pas assez long :
// 90 jours ne laissent pas de période d'avant pour 90).
function fenetres() {
  const jours = tousLesJours(), js = jours.slice(-periode);
  const avant = jours.length >= 2 * periode ? jours.slice(-2 * periode, -periode) : null;
  return [js, avant];
}

function kpi(nom, valeur, vals, pied, sens) {
  const k = el('div', undefined, 'kpi');
  k.append(el('p', nom, 'kpi-nom'), el('p', valeur, 'kpi-valeur'));
  const p = el('div', undefined, 'kpi-pied');
  for (const x of pied) p.append(x);
  k.append(p);
  k.append(etincelle(vals, sens === -1));
  return k;
}

function dessinerKpis() {
  const box = neuf('kpis');
  const e = dernierEtat;
  if (!e || !e.historique) { poser(box); return; }
  const s = e.sante, h = e.historique;
  const [js, avant] = fenetres();
  $('kpis-note').textContent = js.length
    ? 'Sur les ' + periode + ' derniers jours, aujourd’hui compris'
      + (avant ? ', comparés aux ' + periode + ' jours d’avant.' : ' ; l’historique rendu (90 jours) ne laisse pas de période d’avant à comparer.')
    : 'Courbes en cours de lecture.';
  if (!js.length) return;
  for (const [nom, lire, format, si] of KPIS) {
    if (si && !si(s)) continue;
    const f = format || ((n) => nombre.format(n));
    const vals = js.map(lire), total = somme(vals);
    const pied = [];
    if (avant) {
      pied.push(variation(total, somme(avant.map(lire)), 1), el('span', 'vs ' + periode + ' j d’avant', 'kpi-ref'));
    } else pied.push(el('span', 'aujourd’hui ' + f(lire(h.aujourdhui)), 'kpi-ref'));
    box.append(kpi(nom, f(total), vals, pied, 1));
  }
  // Erreurs du jour : aujourd'hui face à hier (une hausse est mauvaise).
  const auj = erreursServeur(h.aujourdhui), hier = erreursServeur(h.hier);
  const k = kpi('Erreurs serveur aujourd’hui', nombre.format(auj), js.map(erreursServeur),
    [variation(auj, hier, -1), el('span', 'hier ' + nombre.format(hier), 'kpi-ref')], -1);
  if (auj > 0) k.classList.add('alerte');
  box.append(k);
  poser(box);
}

// etincelle : petite courbe sans axe, décorative (la valeur est écrite à côté).
function etincelle(vals, mauvais) {
  const W = 100, H = 30;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'etincelle' + (mauvais ? ' mauvais' : ''));
  if (vals.length < 2) return svg;
  const max = Math.max(1, ...vals);
  const pts = vals.map((v, i) => [i / (vals.length - 1) * W, H - 1 - v / max * (H - 3)]);
  const ligne = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' ');
  svg.append(chemin(ligne + ' L' + W + ' ' + H + ' L0 ' + H + ' Z', 'aire'), chemin(ligne, 'trait'));
  return svg;
}

function chemin(d, classe) {
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', classe);
  p.setAttribute('vector-effect', 'non-scaling-stroke');
  return p;
}

// ----- Courbes -----

// arrondi : plafond « rond » de l'axe (1, 2, 2,5, 5 × 10^n), pour des graduations lisibles.
function arrondi(m) {
  if (m <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= m) return k * p;
  return 10 * p;
}

function boutonsPeriode() {
  for (const id of ['periodes', 'periodes-2']) {
    const g = neuf(id);
    for (const n of [7, 30, 90]) {
      const b = el('button', n + ' jours');
      b.type = 'button';
      b.dataset.jours = String(n);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(n === periode));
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
    boutonsPeriode(); dessinerCourbes(); dessinerKpis();
  });
}

// courbe : une valeur par jour, de la plus ancienne à aujourd'hui. Aire et trait, ou barres
// pour les valeurs rares ; période d'avant en pointillés quand elle existe.
function courbe(nom, lire, format, js, opts, avant) {
  const o = opts || {};
  const f = format || ((n) => nombre.format(n));
  const vals = js.map(lire), prec = avant ? avant.map(lire) : null;
  const total = somme(vals), max = Math.max(0, ...vals);
  const haut = arrondi(Math.max(max, prec ? Math.max(0, ...prec) : 0));
  const n = js.length, W = 600, H = 200;

  const d = el('figure', undefined, 'courbe' + (o.mauvais ? ' mauvais' : ''));
  const t = el('figcaption', undefined, 'courbe-tete');
  t.append(el('span', nom, 'courbe-nom'), el('span', f(total), 'courbe-total'));
  d.append(t);

  const zone = el('div', undefined, 'zone');
  zone.tabIndex = 0;
  zone.setAttribute('role', 'img');
  zone.setAttribute('aria-label', nom + ' par jour, ' + n + ' jours : ' + 'total ' + f(total) + ', ' +
    'au plus ' + f(max) + ' un jour. Flèches gauche et droite : valeur de chaque jour.');
  const graduations = el('div', undefined, 'graduations');
  graduations.setAttribute('aria-hidden', 'true');
  // ADMIN-24 : aucune donnée sur la période (ni avant) : pas d'axe inventé, une phrase.
  const vide = max === 0 && !(prec && Math.max(0, ...prec) > 0);
  if (vide) {
    graduations.append(el('span', 'rien sur cette période'));
  } else {
    // Moitié non entière d'un compte (« 0,5 erreur ») ou graduation qui s'écrit comme sa
    // voisine (« 1 octet ») : pas de graduation du milieu.
    const hautT = f(haut), milieuT = format || Number.isInteger(haut / 2) ? f(haut / 2) : '';
    graduations.append(el('span', hautT), el('span', milieuT === hautT || milieuT === f(0) ? '' : milieuT), el('span', '0'));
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
    bulle.append(el('span', jourLong(js[actif].jour), 'bulle-jour'), el('span', f(vals[actif]), 'bulle-valeur'));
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

// poserCourbes : une courbe n'est redessinée que si ses valeurs changent ; le jour survolé ou choisi au
// clavier reste montré.
function poserCourbes(box, liste) {
  if (!liste.length) {
    box.replaceChildren(el('p', enCours() ? 'Courbes en cours de lecture.' : 'Historique indisponible.', 'note'));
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

function dessinerCourbes() {
  const s = dernierEtat && dernierEtat.sante;
  const [js, avant] = fenetres();
  const vide = !s || !js.length;
  poserCourbes($('principale'), vide ? [] : [['Fichiers chiffrés reçus par jour', (x) => x.octets_recus, octets, js, {}, avant]]);
  poserCourbes($('courbes'), vide ? [] : COURBES.filter(([, , , si]) => !si || si(s))
    .map(([nom, lire, format, , opts]) => [nom, lire, format, js, opts, opts && opts.barres ? null : avant]));
}

// ----- Évolution par mois : douze mois, chacun devant le même mois de l'an dernier. -----

let moisChoisi = 0; // 0 : le dernier mois fini
let mesure = 0;

// Mesures : libellé, clé, précision.
const MESURES = [
  ['Comptes créés', 'inscriptions', ''],
  ['Comptes actifs', 'actifs', 'Comptes utilisés au moins une fois dans le mois ; en dessous de 10, le nombre n’est pas donné.'],
  ['Envois chiffrés', 'depots', 'Messages, mais aussi accusés, réactions et leurres : le serveur ne les distingue pas. Masqués sous 10 comptes actifs.'],
];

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
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(i === mesure));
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
    box.append(el('p', enCours() ? 'Historique en cours de lecture.' : 'Historique indisponible.', 'note'));
    poser(box);
    return;
  }
  const [nom, cle, precision] = MESURES[mesure];
  const parMois = new Map(mois.map((m) => [m.mois, m]));
  const courant = mois[mois.length - 1].mois;
  const lire = (s) => (parMois.has(s) ? parMois.get(s)[cle] : null);
  const dire = (v) => (v === null ? 'aucune donnée' : v < 0 ? (cle === 'actifs' ? 'moins de 10' : 'masqué') : nombre.format(v));
  const choisi = moisChoisi || courant;
  const v = lire(choisi);

  const tete = el('div', undefined, 'evo-tete');
  tete.append(el('p', moisTexte(choisi, 'long') + (choisi === courant ? ', en cours' : ''), 'kpi-nom'), el('p', dire(v), 'kpi-valeur'));
  const pied = el('div', undefined, 'evo-ecarts');
  if (choisi === courant) pied.append(el('span', 'Comparé une fois le mois fini.', 'kpi-ref'));
  else for (const s of [moisPlus(choisi, -1), moisPlus(choisi, -12)]) {
    const avant = lire(s), e = el('span', undefined, 'evo-ecart');
    if (v !== null && v >= 0 && avant !== null && avant >= 0) e.append(variation(v, avant, 1));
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
    fait(d, 'Fichiers chiffrés reçus', octets(m.octets_recus));
    fait(d, 'Identifiants d’appel donnés', nombre.format(m.identifiants_turn));
    box.append(d);
  }
  if (precision) box.append(el('p', precision, 'note'));
  poser(box);
}

let historiqueEnVol = false;

async function chargerHistorique() {
  if (historiqueEnVol) return;
  historiqueEnVol = true;
  const r = await envoyer('GET', '/api/history');
  setTimeout(() => { historiqueEnVol = false; }, 2000); // réponse qui ne suit pas : pas à chaque lecture
  if (!r || !r.ok || !r.json) return;
  finis = r.json;
  finisVieux = false;
  dessinerEvolution();
  dessinerCourbes();
  dessinerKpis();
}

async function chargerVersions() {
  const r = await envoyer('GET', '/api/versions');
  if (!r || !r.ok || !r.json) return;
  const v = r.json, d = neuf('versions-faits');
  revisionBuild = v.revision || '';
  if (dernierEntretien) afficherEntretien(dernierEntretien);
  fait(d, 'Version de Go', v.go);
  fait(d, 'Build du serveur et du site', v.revision || 'identifiant absent');
  fait(d, 'Date du commit', v.date_commit > 0 ? heureFr(v.date_commit) : 'non gravée (construction reproductible)');
  if (v.modifie) fait(d, 'Changements non commités', 'oui');
  poser(d);
}

// ----- Entretien (D42-71) : /api/entretien, relu toutes les 5 s environ. Les niveaux et les états sont
// calculés par le serveur (seuils de deploy/alerte.sh) ; la page les dit, toujours avec un mot. -----

let dernierEntretien = null;
let revisionBuild = ''; // build en service (/api/versions), pour ne pas le redire

// autreBuild : vrai si le commit n'est pas (ou pas sûrement) le build en service.
function autreBuild(c) {
  return !(revisionBuild.length >= 7 && c && c.slice(0, revisionBuild.length) === revisionBuild.slice(0, c.length));
}

const ETATS_ENTRETIEN = {
  sauvegarde: { inconnu: 'Inconnue', reussie: 'Réussie', ancienne: 'Trop ancienne', echec: 'Dernier essai raté', aucune: 'Jamais réussie' },
  deploiement: {
    inconnu: 'Inconnue', reussi: 'Réussie', retour_arriere: 'Retour arrière réussi',
    echec_retour_fait: 'Échec, ancienne version remise', echec: 'Échec, site à vérifier',
  },
  systeme: { inconnu: 'Inconnu', a_jour: 'À jour', en_attente: 'Mises à jour en attente' },
  redemarrage: { inconnu: 'Inconnu', non: 'Non', oui: 'Demandé' },
  horloge: { inconnu: 'Inconnu', non: 'Non', oui: 'Oui' },
  service: { inconnu: 'Inconnu', a_jour: 'À jour', en_retard: 'Nouveaux commits publiés' },
  dependances: {
    inconnu: 'Jamais vérifiées', injoignable: 'OSV injoignable', ancien: 'Contrôle trop ancien',
    failles: 'Failles à traiter', acceptees: 'Exceptions acceptées seulement', aucune: 'Aucune faille connue',
  },
};
const NOMS_ENTRETIEN = {
  sauvegarde: 'sauvegarde', deploiement: 'mise en ligne', systeme: 'paquets du système',
  redemarrage: 'redémarrage', horloge: 'horloge', service: 'nouvelle version', dependances: 'dépendances',
};
const FICHIER_ENTRETIEN = {
  absent: 'État d’entretien absent : pas encore écrit par la machine (deploy.sh crée le dossier ; alerte.sh l’écrit toutes les 15 min). Tout est « inconnu ».',
  invalide: 'État d’entretien illisible ou mal formé : rien n’en est repris, tout est « inconnu » (deploy/README.md, « Tableau de bord d’administration »).',
  non_configure: 'État d’entretien non configuré (SHH_ENTRETIEN_FILE vide, deploy/compose.yaml) : tout est « inconnu ».',
};
const GRAVITES = { LOW: 'Faible', MODERATE: 'Moyenne', MEDIUM: 'Moyenne', HIGH: 'Haute', CRITICAL: 'Critique' };
const ECOSYSTEMES = { go: 'Go (modules et bibliothèque standard)', npm: 'npm (site)', crates: 'Rust (crates)' };

// pastille : badge coloré qui porte toujours son mot (jamais la couleur seule).
function pastille(niveau, mot) {
  return el('span', mot, 'badge' + (niveau === 'neutre' ? '' : ' ' + niveau));
}

function faitPastille(dl, nom, niveau, mot) {
  const dd = el('dd');
  dd.append(pastille(niveau, mot));
  dl.append(el('dt', nom), dd);
}

function ilYa(s) {
  const d = Math.max(0, Math.floor(Date.now() / 1000) - s);
  return heureFr(s) + ' (il y a ' + duree(d) + ')';
}

function quand(s) { return s > 0 ? ilYa(s) : 'jamais'; }
function courtCommit(c) { return c ? c.slice(0, 12) : '—'; }

// pointsEntretien : [nom, niveau] de chaque ligne de l'état.
function pointsEntretien(x) {
  return Object.keys(NOMS_ENTRETIEN).map((k) => [k, x[k].niveau]);
}

function feuEntretien() {
  const x = dernierEntretien;
  if (!x) return ['Entretien', 'neutre', 'lecture en cours', '#entretien'];
  if (x.fichier !== 'lu') return ['Entretien', x.fichier === 'invalide' ? 'attention' : 'neutre', x.fichier === 'invalide' ? 'état illisible' : 'état absent', '#entretien'];
  const pts = pointsEntretien(x);
  const rouges = pts.filter((p) => p[1] === 'grave'), oranges = pts.filter((p) => p[1] === 'attention');
  if (rouges.length) return ['Entretien', 'grave', rouges.map((p) => NOMS_ENTRETIEN[p[0]]).join(', '), '#entretien'];
  if (oranges.length) return ['Entretien', 'attention', oranges.map((p) => NOMS_ENTRETIEN[p[0]]).join(', '), '#entretien'];
  if (pts.some((p) => p[1] === 'neutre')) return ['Entretien', 'neutre', 'en partie inconnu', '#entretien'];
  return ['Entretien', 'ok', 'tout est à jour', '#entretien'];
}

function afficherEntretien(x) {
  dernierEntretien = x;
  const b = $('entretien-fichier');
  b.hidden = x.fichier === 'lu';
  b.textContent = FICHIER_ENTRETIEN[x.fichier] || '';
  b.className = 'bandeau' + (x.fichier === 'invalide' ? ' grave' : '');

  const s = x.sauvegarde, ds = neuf('ent-sauvegarde');
  faitPastille(ds, 'État', s.niveau, ETATS_ENTRETIEN.sauvegarde[s.etat] || s.etat);
  if (s.etat !== 'inconnu') {
    fait(ds, 'Dernière réussite', quand(s.reussite));
    fait(ds, 'Dernier essai', quand(s.tentative));
  }
  fait(ds, 'Rythme attendu', 'chaque jour vers 03:17 UTC ; orange après 26 h, rouge après 50 h');
  poser(ds);

  const d = x.deploiement, dd = neuf('ent-deploiement');
  faitPastille(dd, 'État', d.niveau, ETATS_ENTRETIEN.deploiement[d.etat] || d.etat);
  if (d.etat !== 'inconnu') {
    fait(dd, 'Date', ilYa(d.date));
    fait(dd, 'Version', d.version === 'preprod' ? 'préproduction' : 'web-v' + d.version);
    if (autreBuild(d.commit)) fait(dd, 'Commit (autre que le build en service)', courtCommit(d.commit));
  }
  fait(dd, 'Par', 'deploy.sh ou preprod.sh (contrôle de santé, retour arrière automatique)');
  poser(dd);

  const dm = neuf('ent-machine');
  const sy = x.systeme;
  faitPastille(dm, 'Paquets Debian', sy.niveau, ETATS_ENTRETIEN.systeme[sy.etat] || sy.etat);
  if (sy.etat !== 'inconnu') {
    fait(dm, 'En attente', sy.maj > 0 ? nombre.format(sy.maj) + ' dont ' + nombre.format(sy.maj_securite) + ' de sécurité' : 'aucun');
  }
  faitPastille(dm, 'Redémarrage demandé', x.redemarrage.niveau, ETATS_ENTRETIEN.redemarrage[x.redemarrage.etat] || x.redemarrage.etat);
  faitPastille(dm, 'Horloge synchronisée', x.horloge.niveau, ETATS_ENTRETIEN.horloge[x.horloge.etat] || x.horloge.etat);
  faitPastille(dm, 'Nouvelle version du serveur', x.service.niveau, ETATS_ENTRETIEN.service[x.service.etat] || x.service.etat);
  if (x.service.etat === 'en_retard') {
    fait(dm, 'Commits à installer', nombre.format(x.service.retard_commits) + ' (vérifier la CI, puis deploy.sh)');
  }
  fait(dm, 'Relevé', x.ecrit.systeme ? ilYa(x.ecrit.systeme) : 'aucun depuis 2 h');
  poser(dm);

  const p = x.dependances, dp = neuf('ent-dependances');
  faitPastille(dp, 'État', p.niveau, ETATS_ENTRETIEN.dependances[p.etat] || p.etat);
  if (p.etat !== 'inconnu') fait(dp, 'Dernier contrôle réussi', quand(p.controle));
  if (p.essai_rate) fait(dp, 'Dernier essai', 'raté (OSV injoignable, réponse invalide ou hors délai) ; nouvel essai dans l’heure');
  if (p.commit && autreBuild(p.commit) && p.commit !== x.deploiement.commit) fait(dp, 'Version vérifiée (autre que le build en service)', courtCommit(p.commit));
  // Pas de bouton (D42-72) : une dépendance se corrige dans le code, puis tests, CI et version signée.
  if (p.failles.some((f) => !f.acceptee)) fait(dp, 'Correction', 'à corriger dans le code (dépendance mise à jour, tests, CI, version signée), pas depuis cette page');
  fait(dp, 'Source', 'base publique OSV (avis de Go, RustSec, GitHub, npm…), une fois par jour, sans jeton');
  poser(dp);

  const te = neuf('ent-ecosystemes');
  for (const e of p.ecosystemes) {
    // En rouge seulement s'il y a une faille ouverte (une exception acceptée n'est pas à traiter).
    const ouvertes = p.failles.some((f) => f.eco === e.nom && !f.acceptee);
    const tr = el('tr', undefined, ouvertes ? 'grave' : undefined);
    const th = el('th', ECOSYSTEMES[e.nom] || e.nom);
    th.scope = 'row';
    tr.append(th, cellule(nombre.format(e.paquets), 'n', 'Paquets vérifiés'), cellule(nombre.format(e.failles), 'n', 'Failles'),
      cellule(e.toutes ? 'tous les paquets verrouillés, y compris ceux des essais et des outils' : 'paquets livrés (sans ceux de développement)', undefined, 'Ce qui est vérifié'));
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
    else if (f.accepte_jusqua > 0) etat.append(pastille('grave', 'Exception échue le ' + jourAccepte(f.accepte_jusqua)));
    else etat.append(pastille('grave', 'À traiter'));
    tr.append(th, cellule(f.version, 'code', 'Version'), cellule(f.avis, 'code', 'Avis'),
      cellule(GRAVITES[f.gravite] || 'non précisée', undefined, 'Gravité'), etat);
    tf.append(tr);
  }
  poser(tf);
  $('ent-failles-table').hidden = p.failles.length === 0;

  afficherActions(x.actions);

  const n = x.fichier === 'lu' ? pointsEntretien(x).filter((q) => q[1] === 'grave' || q[1] === 'attention').length : 0;
  pastilleNav('nav-entretien-n', n);
  majAlertes();
}

// ----- Boutons d'action (D42-72) : le serveur dépose une demande (liste fermée), la machine la
// prend dans la minute (deploy/entretien-action.sh), une fois par 15 min au plus. -----

const ETATS_ACTION = {
  aucune: ['neutre', 'Jamais lancée d’ici'], en_cours: ['attention', 'En cours'], interrompue: ['attention', 'Interrompue (machine redémarrée ?)'],
  reussie: ['ok', 'Réussie'], echec: ['grave', 'Échec (détail dans l’e-mail)'], a_jour: ['ok', 'Déjà la plus récente en service'],
  pret: ['attention', 'Vérifiée, à installer par SSH'],
};
const FREQUENCE_ACTION = 15 * 60;

function afficherActions(ac) {
  $('carte-ent-actions').hidden = !ac.possibles;
  if (!ac.possibles) return;
  const maintenant = Math.floor(Date.now() / 1000);
  for (const nom of ['sauvegarde', 'systeme', 'site']) {
    const a = ac[nom], d = neuf('act-' + nom), b = $('btn-' + nom);
    const [niveau, mot] = ETATS_ACTION[a.etat] || ['neutre', a.etat];
    faitPastille(d, 'État', a.en_attente ? 'attention' : niveau, a.en_attente ? 'Demandée, prise dans la minute' : mot);
    if (a.debut > 0) fait(d, 'Dernière', ilYa(a.debut));
    if (nom === 'systeme' && (a.etat === 'reussie' || a.etat === 'echec')) fait(d, 'Paquets mis à jour', nombre.format(a.paquets));
    if (nom === 'site' && a.version) fait(d, 'Version', 'web-v' + a.version);
    if (nom === 'site' && a.etat === 'pret') fait(d, 'Empreinte vérifiée', a.empreinte);
    if (a.refus > a.debut) fait(d, 'Dernière demande refusée', ilYa(a.refus) + ' (moins de 15 min après la précédente)');
    const prochaine = a.debut + FREQUENCE_ACTION;
    const occupe = a.en_attente || a.etat === 'en_cours' || prochaine > maintenant;
    if (!b.dataset.arme) b.disabled = occupe;
    if (!a.en_attente && a.etat !== 'en_cours' && prochaine > maintenant) fait(d, 'De nouveau possible', heureFr(prochaine));
    poser(d);
  }
}

for (const b of document.querySelectorAll('#carte-ent-actions button[data-action]')) {
  const nom = b.dataset.action;
  confirmer(b, () => [b.textContent.toLowerCase(), async () => {
    const r = await envoyer('POST', '/api/entretien/action', nom);
    if (!r) return;
    $('ent-actions-resultat').textContent = r.statut === 202 ? 'Demande déposée : la machine la prend dans la minute ; un e-mail suit.'
      : r.statut === 409 ? 'Déjà demandée : la machine ne l’a pas encore prise.' : 'Non confirmé par le serveur : vérifier l’état ci-dessous avant de recommencer.';
    setTimeout(chargerEntretien, 0); // après la réactivation du bouton par confirmer
  }]);
}

// jourAccepte : date de réexamen d'une exception (minuit UTC de ce jour), en toutes lettres.
function jourAccepte(s) {
  return new Date(s * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

async function chargerEntretien() {
  const r = await envoyer('GET', '/api/entretien');
  if (!r || !r.ok || !r.json) return;
  try { afficherEntretien(r.json); } catch { /* forme inattendue : rien d'affiché */ }
}

// ----- Navigation : une section à la fois, choisie par l'ancre de l'adresse (#activite…). -----

const VUES = ['ensemble', 'activite', 'erreurs', 'comptes', 'moderation', 'actions', 'entretien', 'versions'];

function disponible(v) {
  return (v !== 'comptes' && v !== 'moderation') || comptesActifs;
}

function vueCourante() {
  const v = location.hash.slice(1);
  return VUES.includes(v) && disponible(v) ? v : 'ensemble';
}

function montrerVue() {
  const v = vueCourante();
  for (const x of VUES) $('s-' + x).hidden = x !== v;
  for (const a of document.querySelectorAll('.nav a')) {
    if (a.getAttribute('href') === '#' + v) {
      a.setAttribute('aria-current', 'page');
      a.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    else a.removeAttribute('aria-current');
  }
}

addEventListener('hashchange', () => {
  montrerVue();
  majAlertes();
  scrollTo(0, 0);
  const h = $('s-' + vueCourante()).querySelector('h2');
  h.tabIndex = -1;
  h.focus({ preventScroll: true });
});

boutonsPeriode();
boutonsMesure();
$('minuit').textContent = new Date(Date.UTC(2026, new Date().getMonth(), new Date().getDate())).toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' });
