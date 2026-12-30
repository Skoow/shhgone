// Poste de pilotage. Le jeton reste dans une variable de cet onglet (ni stockage local ni
// cookie) ; la page n'écrit que du texte (textContent), jamais de HTML.
'use strict';

let jeton = '';
let minuterie = 0;
let echecs = 0; // lectures d'état sans réponse, de suite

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

function vider(e) { while (e.firstChild) e.removeChild(e.firstChild); }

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
  const d = $('sante');
  vider(d);
  fait(d, 'En marche depuis', duree(s.en_marche_depuis_s));
  fait(d, 'Site', s.origine || 'origine non configurée');

  const st = e.stockage, sto = $('stockage');
  vider(sto);
  jauge(sto, 'Plafond de stockage utilisé', st.utilise, st.plafond,
    octets(st.utilise) + ' sur ' + octets(st.plafond) + ' (' + pourcent(st.utilise, st.plafond) + ')');
  jauge(sto, 'Disque occupé', st.disque_total - st.disque_libre, st.disque_total,
    octets(st.disque_libre) + ' libres sur ' + octets(st.disque_total));
  // Intitulé au-dessus de la valeur (ADMIN-26) : la carte n'a qu'un tiers de la largeur.
  const sd = el('dl', undefined, 'faits empile');
  fait(sd, 'Messagerie (messages et fichiers)', octets(st.octets_messagerie_occupes));
  fait(sd, 'Place restante sous le plafond', octets(st.restant));
  if (e.historique) {
    fait(sd, 'Avant disque plein', joursRestants(e.historique.jours_disque_restants));
    fait(sd, 'Avant plafond atteint', joursRestants(e.historique.jours_plafond_restants));
  }
  sto.append(sd);

  const u = e.usage;
  $('usage-note').textContent = 'Compté depuis ' + duree(s.en_marche_depuis_s)
    + ', en mémoire seulement : rien par personne, rien sur disque, et tout repart de zéro au redémarrage.';
  const ud = $('usage-details');
  vider(ud);
  fait(ud, 'Volume chiffré reçu', octets(u.octets_recus));
  fait(ud, 'Volume chiffré servi', octets(u.octets_servis));

  const c = e.capacite, ch = $('charge');
  vider(ch);
  jauge(ch, 'Envois en cours', u.envois_en_cours, c.envois_max,
    nombre.format(u.envois_en_cours) + ' / ' + nombre.format(c.envois_max) + ' (pic ' + nombre.format(u.envois_pic) + ')');
  jauge(ch, 'Lectures en cours', u.lectures_en_cours, c.lectures_max,
    nombre.format(u.lectures_en_cours) + ' / ' + nombre.format(c.lectures_max) + ' (pic ' + nombre.format(u.lectures_pic) + ')');
  compte(ch, 'Appels disque en cours', c.appels_disque, c.appels_disque_max);

  const m = e.memoire, me = $('memoire');
  vider(me);
  jauge(me, 'Mémoire', m.utilisee, m.limite,
    m.limite > 0 ? octets(m.utilisee) + ' sur ' + octets(m.limite) : octets(m.utilisee) + ' (sans limite)');
  const md = el('dl', undefined, 'faits');
  fait(md, 'Goroutines', nombre.format(m.goroutines));
  fait(md, 'Fils du système', m.fils_systeme > 0 ? nombre.format(m.fils_systeme) : 'illisible ici');
  fait(md, 'Passes du ramasse-miettes', nombre.format(m.passes_gc));
  fait(md, 'Dernière pause', (m.derniere_pause_gc_ns / 1e6).toFixed(2).replace('.', ',') + '\u00a0ms');
  me.append(md);

  appels(e);
  sections(s);
  afficherAccueil(e); // pose dernierEtat, lu par boutonGel (maintenance)
  for (const q of Object.keys(GELS)) if (!GELS[q].arme) boutonGel(q);
}

// appels : relais (configuration) et identifiants donnés depuis le démarrage. Le serveur ne voit
// pas les appels eux-mêmes.
function appels(e) {
  const s = e.sante;
  $('carte-appels').hidden = !s.comptes_actif;
  const p = $('appels-pastilles');
  vider(p);
  p.append(s.relais_turn ? el('li', 'Relais configuré', 'badge ok') : el('li', 'Relais non configuré', 'badge'));
  p.append(s.appels_offerts ? el('li', 'Appels proposés', 'badge ok')
    : el('li', 'Appels non proposés', 'badge'));
  const d = $('appels');
  vider(d);
  fait(d, 'Identifiants du relais donnés, depuis le démarrage', nombre.format(e.usage.identifiants_turn));
}

// Gels : chacun son bouton, son état et sa confirmation en cours (arme : minuteur).
const GELS = {
  comptes: { champ: 'comptes_geles', nom: 'Nouveaux comptes', arme: 0,
    gele: 'Gelés : aucune inscription. Les comptes existants gardent tout.' },
  fichiers: { champ: 'fichiers_geles', nom: 'Nouveaux fichiers', arme: 0,
    gele: 'Gelés : aucun nouveau fichier. Messages, appels et fichiers déjà envoyés continuent.' },
};

const estGele = (q) => !!dernierEtat && dernierEtat.sante[GELS[q].champ];

function boutonGel(q) {
  const m = dernierEtat ? dernierEtat.sante.maintenance : 'aucune';
  $('gel-' + q).textContent = estGele(q) ? 'Rétablir' : 'Geler';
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

// fermer : le jeton est oublié, la minuterie arrêtée, et la page revient à la saisie. Appelée
// dès qu'une réponse refuse le jeton (404 : ce qui répond n'est pas, ou plus, le serveur qui le
// connaît) ou après trois lectures d'état sans réponse de suite (tunnel coupé) : sinon l'onglet
// renverrait le jeton toutes les 5 secondes à quiconque répond ensuite sur ce port.
function fermer(message) {
  jeton = '';
  echecs = 0;
  if (minuterie) { clearInterval(minuterie); minuterie = 0; }
  dernierEtat = null; dernierEntretien = null; feuxMontres = ''; jours = []; tours = 0;
  $('tableau').hidden = true;
  $('perdu').hidden = true;
  $('entree').hidden = false;
  $('fraicheur').textContent = '';
  $('bannir-cible').value = '';
  vider($('bannis'));
  $('entree-erreur').textContent = message;
}

// Onglet fermé, quitté ou mis en cache par le navigateur : le jeton ne survit pas.
addEventListener('pagehide', () => fermer(''));

async function appel(methode, chemin, corps) {
  if (!jeton) throw new Error('sans jeton');
  const r = await fetch(chemin, {
    method: methode,
    headers: corps === undefined
      ? { Authorization: 'Bearer ' + jeton }
      : { Authorization: 'Bearer ' + jeton, 'Content-Type': 'text/plain' },
    body: corps, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    // Tunnel figé : la lecture échoue et compte. Actions : au-delà de l'échéance du serveur (20 s).
    signal: AbortSignal.timeout(methode === 'GET' ? 10000 : 30000),
  });
  return { ok: r.ok, statut: r.status, json: await r.json().catch(() => null) };
}

// rafraichir : 'ok', 'refus' (le serveur a répondu sans accepter le jeton) ou 'injoignable'.
async function rafraichir() {
  let r;
  try {
    r = await appel('GET', '/api/state');
  } catch {
    $('perdu').hidden = false;
    return 'injoignable';
  }
  if (!r.ok || !r.json) return r.statut === 404 ? 'refus' : 'injoignable';
  try {
    afficher(r.json);
  } catch {
    return 'refus'; // réponse qui n'a pas la forme de l'état : ce n'est pas notre serveur
  }
  if (comptesActifs) {
    let c;
    try { c = await appel('GET', '/api/accounts'); } catch { return 'injoignable'; }
    if (c.statut === 404) return 'refus';
    if (c.ok && c.json) afficherComptes(c.json);
  }
  $('perdu').hidden = true;
  $('fraicheur').textContent = 'Lu à ' + new Date().toLocaleTimeString('fr-FR') + ', relu toutes les 5 secondes. Rien n’est enregistré.';
  return 'ok';
}

// enLecture : lectures en cours ; la minuterie n'en ajoute pas (tunnel lent).
let enLecture = 0;

// relire : lecture périodique, et après chaque action. Refus : fermeture tout de suite ; trois
// lectures sans réponse de suite : fermeture aussi.
async function relire() {
  if (!jeton) return;
  enLecture++;
  const r = await rafraichir().finally(() => { enLecture--; });
  if (!jeton) return; // fermée entretemps
  if (r === 'ok') {
    echecs = 0;
    // Chaque minute (12 lectures) : courbes et entretien.
    if (++tours % 12 === 0) { chargerHistorique(); chargerEntretien(); }
    return;
  }
  if (r === 'refus') {
    fermer('Session fermée : le serveur a refusé le jeton (redémarré, ou autre programme sur ce port). Le jeton a été oublié.');
    return;
  }
  $('perdu').hidden = false;
  if (++echecs >= 3) fermer('Session fermée : serveur injoignable trois fois de suite. Le jeton a été oublié ; rouvrir le tunnel, puis le saisir de nouveau.');
}

$('entree').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  jeton = $('jeton').value.trim();
  $('jeton').value = '';
  $('entree-erreur').textContent = '';
  if (minuterie) { clearInterval(minuterie); minuterie = 0; }
  echecs = 0;
  if (await rafraichir() === 'ok') {
    $('entree').hidden = true;
    $('tableau').hidden = false;
    minuterie = setInterval(() => { if (!enLecture) relire(); }, 5000);
    if (comptesActifs) chargerBannis();
    chargerHistorique();
    chargerVersions();
    chargerEntretien();
  } else {
    fermer('Refusé : jeton faux, ou serveur injoignable.');
    $('jeton').focus();
  }
});

// Geler demande un second appui dans les 5 secondes.
for (const q of Object.keys(GELS)) {
  const g = GELS[q], b = $('gel-' + q);
  b.addEventListener('click', async () => {
    const gele = estGele(q);
    if (!g.arme) {
      b.textContent = gele ? 'Confirmer : rétablir' : 'Confirmer : geler';
      g.arme = setTimeout(() => { g.arme = 0; boutonGel(q); }, 5000);
      return;
    }
    clearTimeout(g.arme); g.arme = 0;
    b.disabled = true;
    const r = await appel('POST', (gele ? '/api/unfreeze/' : '/api/freeze/') + q).catch(() => ({ ok: false }));
    b.disabled = false;
    $('resultat').textContent = r.ok ? g.nom + (gele ? ' rétablis.' : ' gelés.') : 'Non confirmé par le serveur : vérifier l’état ci-dessous.';
    await relire();
    boutonGel(q);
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
let totalBannis = 0;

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

// confirmer : toute action qui bannit ou lève demande un second appui dans les
// 5 secondes, sur le même bouton (texte « Confirmer : … »).
function confirmer(bouton, texte, action) {
  bouton.addEventListener('click', async (ev) => {
    ev.preventDefault();
    if (!bouton.dataset.arme) {
      bouton.dataset.texte = bouton.textContent;
      bouton.dataset.arme = '1';
      bouton.textContent = 'Confirmer : ' + texte;
      bouton.classList.add('arme');
      bouton.minuterie = setTimeout(() => desarmer(bouton), 5000);
      return;
    }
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

// envoyer : corps JSON (jamais dans l'URL). Refus du jeton (404) : session fermée. Rend la
// réponse, ou null si la session vient d'être fermée.
async function envoyer(methode, chemin, objet) {
  const r = await appel(methode, chemin, objet === undefined ? undefined : JSON.stringify(objet))
    .catch(() => ({ ok: false, statut: 0, json: null }));
  if (r.statut === 404) {
    fermer('Session fermée : le serveur a refusé le jeton. Le jeton a été oublié.');
    return null;
  }
  return r;
}

function messageErreur(r) {
  const e = r.json && r.json.error;
  if (r.statut === 429) return 'Refusé : 20 bannissements par heure au plus (garde-fou). Réessayer plus tard.';
  if (e === 'bad_request') return 'Demande refusée : valeur hors des bornes. Rien n’a été fait.';
  return 'Échec : le serveur n’a pas confirmé. Rien n’est sûr : relire la liste.';
}

function ligneBan(b) {
  if (!b) return 'effacé';
  return b.id + ', depuis le ' + dateFr(b.debut) + ', motif ' + CATEGORIES[b.motif - 1] + ', ' + etatCompte(b);
}

const etatCompte = (b) => (b.efface ? 'compte bloqué, effacé le ' + dateFr(b.efface) : 'compte effacé');

// ----- Bannissements -----

async function chargerBannis() {
  if (!comptesActifs) return;
  const r = await envoyer('POST', '/api/banned', { page });
  if (!r) return;
  const ul = $('bannis');
  vider(ul);
  if (!r.ok || !r.json) { $('bannis-resultat').textContent = messageErreur(r); return; }
  totalBannis = r.json.total;
  if (page > 0 && r.json.bannis.length === 0) { page--; return chargerBannis(); }
  const debut = page * r.json.par_page;
  $('bannis-total').textContent = totalBannis === 0 ? 'Aucun bannissement.'
    : pluriel(totalBannis, 'bannissement', 'bannissements') + (totalBannis > r.json.bannis.length ? ' ; ' + (debut + 1) + ' à ' + (debut + r.json.bannis.length) + ' ici.' : '.');
  $('page-avant').disabled = page === 0;
  $('page-apres').disabled = debut + r.json.bannis.length >= totalBannis;
  for (const b of r.json.bannis) ul.append(ligneBanni(b));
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
  confirmer(lever, b.efface ? 'lever (compte rendu)' : 'lever (pseudo exact et passkeys de nouveau utilisables ; le compte effacé ne revient pas)', async () => {
    const r = await envoyer('POST', '/api/banned/action', { id: b.id, action: 'lever' });
    if (!r) return;
    const res = $('bannis-resultat');
    if (r.ok && r.json && r.json.introuvable) res.textContent = 'Introuvable : déjà levé.';
    else if (r.ok && r.json) res.textContent = 'Levé : ' + ligneBan(r.json.avant) + '.';
    else res.textContent = messageErreur(r);
    chargerBannis();
  });
  outils.append(lever);
  li.append(outils);
  return li;
}

$('page-avant').addEventListener('click', () => { if (page > 0) { page--; chargerBannis(); } });
$('page-apres').addEventListener('click', () => { page++; chargerBannis(); });
$('bannis-actualiser').addEventListener('click', () => chargerBannis());

remplirMotifs($('bannir-motif'), 10);

// Bannir par pseudo exact : le champ est vidé avant l'envoi.
confirmer($('bannir-bouton'), 'bannir : compte bloqué puis effacé', async () => {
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
});
$('bannir').addEventListener('submit', (ev) => { ev.preventDefault(); $('bannir-bouton').click(); });

// ----- Comptes -----

function afficherComptes(a) {
  const c = $('comptes-chiffres');
  vider(c);
  chiffre(c, 'Comptes (plafond ' + nombre.format(a.comptes_max) + ')', a.comptes);
  chiffre(c, 'Inscrits aujourd’hui (UTC)', a.inscrits_aujourdhui);
  chiffre(c, 'Inscrits ces 7 jours', a.inscrits_7_jours);
  chiffre(c, 'Passkeys', a.passkeys);
  // ADMIN-10 : plus de « rester connecté » (D42-65 : session toujours gardée) ; intitulés lisibles.
  chiffre(c, 'Passkeys qui ouvrent les données sans clé de récupération', a.passkeys_prf);
  chiffre(c, 'Comptes qui perdraient l’accès avec leur seul appareil (aucune passkey copiée sur un autre)', a.comptes_sans_passkey_synchronisable);
  chiffre(c, 'Effacés (inactivité, dernier passage)', a.effaces_inactivite_dernier_passage);
  chiffre(c, 'Bannis', a.bannis);
  const u = $('comptes-usage');
  vider(u);
  chiffre(u, 'Comptes créés', a.inscriptions);
  chiffre(u, 'Connexions par passkey', a.connexions);
  chiffre(u, 'Échecs de connexion', a.echecs_connexion);
  chiffre(u, 'Récupérations par la clé', a.recuperations);
  chiffre(u, 'Suppressions de compte', a.suppressions);
  const att = [['justes', a.attestations_justes], ['absentes', a.attestations_absentes], ['refusées', a.attestations_refusees],
    ["d'une app ancienne", a.attestations_app_ancienne]];
  if (a.telephones_pannes > 0) chiffre(u, 'Téléphones bannis : Apple ou Google en panne', a.telephones_pannes);
  if (att.some(([, n]) => n > 0)) for (const [nom, n] of att) chiffre(u, "Preuves d'app " + nom, n);
}

// ---------------------------------------------------------------------------------------
// Vue d'ensemble, alertes, feux, indicateurs, courbes, erreurs et versions (D42-57). Tout vient
// de /api/state (résumé recalculé une fois par minute), /api/history (90 jours, relu chaque
// minute) et /api/versions (une fois). Les jours sont des entiers (minuit UTC en secondes) ;
// les courbes sont du SVG dessiné ici, sans bibliothèque ni ressource externe. Positions des
// info-bulles : propriétés CSSOM (el.style.*), jamais d'attribut style (CSP sans style en ligne).

const SVG = 'http://www.w3.org/2000/svg'; // espace de noms XML, jamais chargé
let dernierEtat = null;
let jours = []; // /api/history, du plus ancien au plus récent (90 jours, aujourd'hui compris)
let periode = 30;
let tours = 0;

function jourFr(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function jourLong(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function heureFr(s) {
  return new Date(s * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
}
function erreurs5xx(c) {
  return c.erreurs_5xx_compte + c.erreurs_5xx_autres;
}
const somme = (t) => t.reduce((a, b) => a + b, 0);

const COMPTES = (s) => s.comptes_actif;

// Lignes du résumé : libellé, lecture, format (nombre par défaut), condition.
const INDICATEURS = [
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Volume chiffré servi', (c) => c.octets_servis, octets],
  ['Pic d’envois simultanés', (c) => c.pic_envois],
  ['Pic de lectures simultanées', (c) => c.pic_lectures],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES],
  ['Erreurs serveur (5xx)', erreurs5xx, undefined, undefined, -1],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, -1],
];

// Catégories d'« Erreurs » : clé (nom JSON), libellé, condition.
const ERREURS = [
  ['erreurs_5xx_compte', 'Erreurs 5xx : compte', COMPTES],
  ['erreurs_5xx_autres', 'Erreurs 5xx : autres routes'],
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
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Volume chiffré servi', (c) => c.octets_servis, octets],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES, { barres: true }],
  ['Erreurs serveur (5xx)', erreurs5xx, undefined, undefined, { barres: true, mauvais: true }],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, { barres: true, mauvais: true }],
];

// Cartes d'indicateurs de la vue d'ensemble : libellé, lecture d'un jour, format, condition
// (monter est toujours bon).
const KPIS = [
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Volume chiffré servi', (c) => c.octets_servis, octets],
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
  dessinerKpis();
  if (!h) return;

  const tb = $('resume');
  vider(tb);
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

  const te = $('erreurs-table');
  vider(te);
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
}

function joursRestants(n) {
  if (n === -1) return '—, il faut 7 jours d’historique';
  if (n === -2) return 'ne se remplit pas';
  return nombre.format(n) + ' j';
}

function afficherIndicateurs(e) {
  const d = $('indicateurs'), api = e.api;
  vider(d);
  fait(d, 'Erreurs serveur depuis le démarrage', nombre.format(somme(e.usage.erreurs_serveur || [])));
  // Refus de capacité (503 : place, gel, maintenance) : le service qui se
  // protège, pas une panne ; hors du feu « Erreurs » (ROBUSTESSE-5).
  fait(d, 'Refus faute de place ou pendant un gel ou une maintenance, depuis le démarrage', nombre.format(e.usage.refus_capacite || 0));
  if (api.requetes_heure > 0) {
    fait(d, 'Temps de réponse de l’API, dernière heure', (api.latence_moyenne_us / 1000).toFixed(1).replace('.', ',') + ' ms en moyenne');
    fait(d, '95 % des requêtes en moins de', api.latence_p95_us < 0 ? 'plus de 60 s' : nombre.format(api.latence_p95_us / 1000) + ' ms');
    fait(d, 'Requêtes mesurées (dernière heure)', nombre.format(api.requetes_heure));
  } else {
    fait(d, 'Temps de réponse de l’API', 'aucune requête dans l’heure');
  }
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
  const ul = $('alertes');
  vider(ul);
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
  ul.hidden = !t.firstChild || vueCourante() === 'ensemble';
}

function pastilleNav(id, n) {
  const p = $(id);
  p.hidden = n === 0;
  p.textContent = n > 0 ? nombre.format(n) : '';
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
  const cinq = erreurs5xx(h.aujourdhui), n = categoriesDuJour(h);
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

let feuxMontres = '';

function majFeux() {
  const e = dernierEtat;
  if (!e) return [];
  const feux = [feuDisque(e), feuMemoire(e), feuErreurs(e), feuEntretien(), feuMaintenance(e)]
    .filter(Boolean);
  // Refaits seulement s'ils changent : le focus du clavier reste sur le feu.
  const cle = JSON.stringify([feux, Object.keys(GELS).map(estGele)]);
  if (cle === feuxMontres) return feux;
  feuxMontres = cle;
  const ul = $('feux');
  vider(ul);
  for (const [nom, niveau, detail, ancre] of feux) {
    const li = el('li', undefined, 'feu ' + niveau);
    const a = el('a');
    a.href = ancre;
    a.append(el('span', undefined, 'lampe'), el('span', nom, 'feu-nom'), el('span', NIVEAUX[niveau], 'feu-niveau'), el('span', detail, 'feu-detail'));
    li.append(a);
    ul.append(li);
  }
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
  const js = jours.slice(-periode);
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
  const box = $('kpis');
  const e = dernierEtat;
  vider(box);
  if (!e || !e.historique) return;
  const s = e.sante, h = e.historique;
  const [js, avant] = fenetres();
  $('kpis-note').textContent = jours.length
    ? 'Sur les ' + periode + ' derniers jours UTC, aujourd’hui compris jusqu’au dernier relevé'
      + (avant ? ', comparés aux ' + periode + ' jours d’avant.' : ' ; l’historique rendu (90 jours) ne laisse pas de période d’avant à comparer.')
    : 'Courbes en cours de lecture.';
  if (!jours.length) return;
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
  const auj = erreurs5xx(h.aujourdhui), hier = erreurs5xx(h.hier);
  const k = kpi('Erreurs serveur aujourd’hui', nombre.format(auj), js.map(erreurs5xx),
    [variation(auj, hier, -1), el('span', 'hier ' + nombre.format(hier), 'kpi-ref')], -1);
  if (auj > 0) k.classList.add('alerte');
  box.append(k);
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
    const g = $(id);
    if (!g) continue;
    vider(g);
    for (const n of [7, 30, 90]) {
      const b = el('button', n + ' jours');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(n === periode));
      b.addEventListener('click', () => { periode = n; boutonsPeriode(); dessinerCourbes(); dessinerKpis(); });
      g.append(b);
    }
  }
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

function dessinerCourbes() {
  const c = $('courbes'), p = $('principale');
  vider(c);
  vider(p);
  const s = dernierEtat && dernierEtat.sante;
  if (!s || jours.length === 0) {
    c.append(el('p', 'Historique indisponible.', 'note'));
    p.append(el('p', 'Historique indisponible.', 'note'));
    return;
  }
  const [js, avant] = fenetres();
  p.append(courbe('Volume chiffré reçu par jour', (x) => x.octets_recus, octets, js, {}, avant));
  for (const [nom, lire, format, si, opts] of COURBES) {
    if (si && !si(s)) continue;
    c.append(courbe(nom, lire, format, js, opts, opts && opts.barres ? null : avant));
  }
}

// ----- Évolution par mois : douze mois, chacun devant le même mois de l'an dernier. -----

let mois = []; // /api/history, du plus ancien au mois en cours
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
  const g = $('mesures');
  vider(g);
  MESURES.forEach(([nom], i) => {
    const b = el('button', nom);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(i === mesure));
    b.addEventListener('click', () => { mesure = i; boutonsMesure(); dessinerEvolution(); });
    g.append(b);
  });
}

function dessinerEvolution() {
  const box = $('evolution');
  const focus = box.contains(document.activeElement) ? document.activeElement.dataset.mois : '';
  vider(box);
  if (!mois.length) { box.append(el('p', 'Historique indisponible.', 'note')); return; }
  const [nom, cle, precision] = MESURES[mesure];
  const parMois = new Map(mois.map((m) => [m.mois, m]));
  const enCours = mois[mois.length - 1].mois;
  const lire = (s) => (parMois.has(s) ? parMois.get(s)[cle] : null);
  const dire = (v) => (v === null ? 'aucune donnée' : v < 0 ? (cle === 'actifs' ? 'moins de 10' : 'masqué') : nombre.format(v));
  const choisi = moisChoisi || (mois.length > 1 ? moisPlus(enCours, -1) : enCours);
  const v = lire(choisi);

  const tete = el('div', undefined, 'evo-tete');
  tete.append(el('p', moisTexte(choisi, 'long') + (choisi === enCours ? ', en cours' : ''), 'kpi-nom'), el('p', dire(v), 'kpi-valeur'));
  const pied = el('div', undefined, 'evo-ecarts');
  if (choisi === enCours) pied.append(el('span', 'Comparé une fois le mois fini.', 'kpi-ref'));
  else for (const s of [moisPlus(choisi, -1), moisPlus(choisi, -12)]) {
    const avant = lire(s), e = el('span', undefined, 'evo-ecart');
    if (v !== null && v >= 0 && avant !== null && avant >= 0) e.append(variation(v, avant, 1));
    else e.append(el('span', '—', 'variation'));
    e.append(el('span', 'face à ' + moisTexte(s, 'long') + ' (' + dire(avant) + ')', 'kpi-ref'));
    pied.append(e);
  }
  tete.append(pied);
  box.append(tete);

  const douze = Array.from({ length: 12 }, (_, i) => moisPlus(enCours, i - 11));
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
    colonne.append(barre('evo-avant', an || 0), barre('evo-barre' + (s === enCours ? ' partiel' : ''), a || 0));
    b.append(colonne, el('span', moisTexte(s, 'short').replace('.', ''), 'evo-nom'));
    b.addEventListener('click', () => { moisChoisi = s; dessinerEvolution(); });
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
    fait(d, choisi === enCours ? 'Comptes' : 'Comptes à la fin du mois', nombre.format(m.comptes));
    fait(d, 'Comptes supprimés', nombre.format(m.suppressions));
    fait(d, 'Fichiers chiffrés reçus', octets(m.octets_recus));
    fait(d, 'Identifiants d’appel donnés', nombre.format(m.identifiants_turn));
    box.append(d);
  }
  if (precision) box.append(el('p', precision, 'note'));
  if (focus) box.querySelector('[data-mois="' + focus + '"]')?.focus();
}

async function chargerHistorique() {
  const r = await envoyer('GET', '/api/history');
  if (!r) return;
  jours = r.ok && r.json && Array.isArray(r.json.jours) ? r.json.jours : [];
  mois = r.ok && r.json && Array.isArray(r.json.mois) ? r.json.mois : [];
  dessinerEvolution();
  dessinerCourbes();
  dessinerKpis();
}

async function chargerVersions() {
  const r = await envoyer('GET', '/api/versions');
  if (!r || !r.ok || !r.json) return;
  const v = r.json, d = $('versions-faits');
  revisionBuild = v.revision || '';
  if (dernierEntretien) afficherEntretien(dernierEntretien);
  vider(d);
  fait(d, 'Version de Go', v.go);
  fait(d, 'Build du serveur et du site', v.revision || 'identifiant absent');
  fait(d, 'Date du commit', v.date_commit > 0 ? heureFr(v.date_commit) : 'non gravée (construction reproductible)');
  if (v.modifie) fait(d, 'Changements non commités', 'oui');
}

// ----- Entretien (D42-71) : /api/entretien, relu chaque minute. Les niveaux et les états sont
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

  const s = x.sauvegarde, ds = $('ent-sauvegarde');
  vider(ds);
  faitPastille(ds, 'État', s.niveau, ETATS_ENTRETIEN.sauvegarde[s.etat] || s.etat);
  if (s.etat !== 'inconnu') {
    fait(ds, 'Dernière réussite', quand(s.reussite));
    fait(ds, 'Dernier essai', quand(s.tentative));
  }
  fait(ds, 'Rythme attendu', 'chaque jour vers 03:17 UTC ; orange après 26 h, rouge après 50 h');

  const d = x.deploiement, dd = $('ent-deploiement');
  vider(dd);
  faitPastille(dd, 'État', d.niveau, ETATS_ENTRETIEN.deploiement[d.etat] || d.etat);
  if (d.etat !== 'inconnu') {
    fait(dd, 'Date', ilYa(d.date));
    fait(dd, 'Version', d.version === 'preprod' ? 'préproduction' : 'web-v' + d.version);
    if (autreBuild(d.commit)) fait(dd, 'Commit (autre que le build en service)', courtCommit(d.commit));
  }
  fait(dd, 'Par', 'deploy.sh ou preprod.sh (contrôle de santé, retour arrière automatique)');

  const dm = $('ent-machine');
  vider(dm);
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

  const p = x.dependances, dp = $('ent-dependances');
  vider(dp);
  faitPastille(dp, 'État', p.niveau, ETATS_ENTRETIEN.dependances[p.etat] || p.etat);
  if (p.etat !== 'inconnu') fait(dp, 'Dernier contrôle réussi', quand(p.controle));
  if (p.essai_rate) fait(dp, 'Dernier essai', 'raté (OSV injoignable, réponse invalide ou hors délai) ; nouvel essai dans l’heure');
  if (p.commit && autreBuild(p.commit) && p.commit !== x.deploiement.commit) fait(dp, 'Version vérifiée (autre que le build en service)', courtCommit(p.commit));
  // Pas de bouton (D42-72) : une dépendance se corrige dans le code, puis tests, CI et version signée.
  if (p.failles.some((f) => !f.acceptee)) fait(dp, 'Correction', 'à corriger dans le code (dépendance mise à jour, tests, CI, version signée), pas depuis cette page');
  fait(dp, 'Source', 'base publique OSV (avis de Go, RustSec, GitHub, npm…), une fois par jour, sans jeton');

  const te = $('ent-ecosystemes');
  vider(te);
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
  $('ent-ecosystemes-table').hidden = p.ecosystemes.length === 0;

  const tf = $('ent-failles');
  vider(tf);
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
    const a = ac[nom], d = $('act-' + nom), b = $('btn-' + nom);
    vider(d);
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
  }
}

for (const b of document.querySelectorAll('#carte-ent-actions button[data-action]')) {
  const nom = b.dataset.action;
  confirmer(b, b.textContent.toLowerCase(), async () => {
    // Corps : le nom seul, en text/plain (aucun paramètre, aucune autre donnée).
    const r = await appel('POST', '/api/entretien/action', nom).catch(() => ({ ok: false, statut: 0, json: null }));
    if (r.statut === 404) {
      fermer('Session fermée : le serveur a refusé le jeton. Le jeton a été oublié.');
      return;
    }
    $('ent-actions-resultat').textContent = r.statut === 202 ? 'Demande déposée : la machine la prend dans la minute ; un e-mail suit.'
      : r.statut === 409 ? 'Déjà demandée : la machine ne l’a pas encore prise.' : 'Échec : aucune demande déposée.';
    setTimeout(chargerEntretien, 0); // après la réactivation du bouton par confirmer
  });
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
    if (a.getAttribute('href') === '#' + v) a.setAttribute('aria-current', 'page');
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
