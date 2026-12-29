// Poste de pilotage. Le jeton reste dans une variable de cet onglet (ni stockage local ni
// cookie) ; la page n'écrit que du texte (textContent), jamais de HTML.
'use strict';

let jeton = '';
let minuterie = 0;
let echecs = 0; // lectures d'état sans réponse, de suite
let gele = false;
let armeGel = 0;
let armeDetruire = 0;
let suspendues = false; // ventes des offres suspendues (lu dans /api/payment)
let armeVentes = 0;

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

// pluriel : « 1 salon », « 0 salon », « 2 salons » (ADMIN-11 : plus de « salon(s) »).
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
  gele = s.creations_gelees;

  // Chaque information une seule fois (D42-72) : gel, signalements et erreurs sont dans leurs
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
  // Part gratuite (ROBUSTESSE-5) : au-delà, les partages gratuits sont refusés (« service très
  // demandé »), les payants passent encore.
  if (st.gratuit_max > 0) {
    jauge(sto, 'Part gratuite utilisée', st.gratuit_utilise, st.gratuit_max,
      octets(st.gratuit_utilise) + ' sur ' + octets(st.gratuit_max) + ' (' + pourcent(st.gratuit_utilise, st.gratuit_max) + ')');
  }
  // Intitulé au-dessus de la valeur (ADMIN-26) : la carte n'a qu'un tiers de la largeur.
  const sd = el('dl', undefined, 'faits empile');
  fait(sd, 'Partages', octets(st.octets_partages));
  fait(sd, 'Salons (pièces et conversations)', octets(st.octets_salon));
  if (st.octets_messagerie > 0) fait(sd, 'Messagerie (occupé, sur sa place réservée)', octets(st.octets_messagerie_occupes) + ' sur ' + octets(st.octets_messagerie));
  fait(sd, 'Place restante sous le plafond', octets(st.restant));
  fait(sd, 'Dont réservée aux nouveaux venus', octets(st.reserve_nouveaux_venus));
  if (e.historique) {
    fait(sd, 'Avant disque plein', joursRestants(e.historique.jours_disque_restants));
    fait(sd, 'Avant plafond atteint', joursRestants(e.historique.jours_plafond_restants));
  }
  sto.append(sd);

  const a = $('activite');
  vider(a);
  const pa = e.partages;
  chiffre(a, 'Partages prêts', pa.prets);
  chiffre(a, 'Envois en cours', pa.envois_en_cours);
  chiffre(a, 'En fin de lecture', pa.fin_de_lecture);

  const u = e.usage, us = $('usage-chiffres');
  $('usage-note').textContent = 'Compté depuis ' + duree(s.en_marche_depuis_s)
    + ', en mémoire seulement : rien par personne ni par partage, rien sur disque, et tout repart de zéro au redémarrage.'
    + (s.paiement_actif ? ' Les partages payants ne changent qu’une fois par minute au plus.' : '');
  vider(us);
  chiffre(us, 'Partages créés', u.partages_crees);
  chiffre(us, 'Envois terminés', u.envois_termines);
  chiffre(us, 'Déverrouillages', u.deverrouillages);
  chiffre(us, 'Destructions demandées', u.destructions_demandees);
  chiffre(us, 'Effacés par l’entretien', u.effaces_par_entretien);
  chiffre(us, 'Expéditeurs distincts aujourd’hui', u.expediteurs_du_jour);
  if (s.paiement_actif) {
    chiffre(us, 'Partages payants Plus', u.partages_payants[0]);
    chiffre(us, 'Partages payants Pro', u.partages_payants[1]);
  }
  if (e.salon) {
    chiffre(us, 'Salons créés', u.salons_crees);
    chiffre(us, 'Entrées dans un salon', u.entrees_salon);
  }
  const ud = $('usage-details');
  vider(ud);
  fait(ud, 'Volume chiffré reçu', octets(u.octets_recus));
  fait(ud, 'Volume chiffré servi', octets(u.octets_servis));
  fait(ud, 'Plafond de sortie, par partage', octets(e.capacite.plafond_sortie_partage));

  const c = e.capacite, ch = $('charge');
  vider(ch);
  jauge(ch, 'Envois en cours', u.envois_en_cours, c.envois_max,
    nombre.format(u.envois_en_cours) + ' / ' + nombre.format(c.envois_max) + ' (pic ' + nombre.format(u.envois_pic) + ')');
  jauge(ch, 'Lectures en cours', u.lectures_en_cours, c.lectures_max,
    nombre.format(u.lectures_en_cours) + ' / ' + nombre.format(c.lectures_max) + ' (pic ' + nombre.format(u.lectures_pic) + ')');
  compte(ch, 'Surveillances tenues', c.surveillances, c.surveillances_max);
  compte(ch, 'Appels disque en cours', c.appels_disque, c.appels_disque_max);
  const sc = $('salons-charge');
  vider(sc);
  if (e.salon) {
    compte(sc, 'Salons vivants', e.salon.salons_vivants, e.salon.salons_max);
    compte(sc, 'Connexions du salon', e.salon.connexions, c.websocket_max);
    compte(sc, 'Trames du salon en mémoire', e.salon.trames_en_memoire, e.salon.trames_max);
    const sd = el('dl', undefined, 'faits');
    fait(sd, 'Sièges occupés', nombre.format(e.salon.sieges_occupes));
    fait(sd, 'Conversations en mémoire', octets(e.salon.octets_conversations));
    sc.append(sd);
  }
  const cd = el('dl', undefined, 'faits');
  fait(cd, 'Octrois de lecture actifs', nombre.format(c.octrois_lecture));
  fait(cd, 'Budgets de lecture actifs', nombre.format(c.budgets_lecture));
  ch.append(cd);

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
  categories(u);
  sections(s);
  afficherAccueil(e); // pose dernierEtat, lu par boutonGel (maintenance)
  if (!armeGel) boutonGel();
}

// appels : relais (configuration), salons aux appels ouverts, compteurs depuis le
// démarrage. Le serveur ne voit pas les appels eux-mêmes.
function appels(e) {
  const s = e.sante, u = e.usage;
  $('carte-appels').hidden = !s.salon_actif;
  const p = $('appels-pastilles');
  vider(p);
  p.append(s.relais_turn ? el('li', 'Relais configuré', 'badge ok') : el('li', 'Relais non configuré', 'badge'));
  p.append(s.appels_offerts ? el('li', 'Appels proposés', 'badge ok')
    : el('li', 'Appels non proposés', 'badge'));
  const d = $('appels');
  vider(d);
  if (e.salon) fait(d, 'Salons où l\'on peut appeler en ce moment', nombre.format(e.salon.salons_appels_ouverts));
  fait(d, 'Appels gratuits lancés, depuis le démarrage', nombre.format(u.appels_gratuits ?? 0));
  fait(d, 'Droits d\'appel payants pris (10 jetons de 10 Mo), depuis le démarrage', nombre.format(u.appels_ouverts));
  fait(d, 'Identifiants du relais donnés, depuis le démarrage', nombre.format(u.identifiants_turn));
}

// ----- Paiement (SHH_PAIEMENT=1) -----

// « Non configuré » tant qu'aucun prestataire n'est branché (D42-121).
const PRESTATAIRES = [['carte', 'Carte bancaire']];

function afficherPaiement(a) {
  dernierPaiement = a;
  suspendues = a.ventes_suspendues;
  const p = $('pass');
  vider(p);
  chiffre(p, 'Pass Plus valables', a.pass_plus);
  chiffre(p, 'Pass Pro valables', a.pass_pro);
  chiffre(p, 'Pass révoqués gardés', a.pass_revoques);
  chiffre(p, 'Accès offerts valables (à part)', a.acces_offerts);
  const c = $('commandes');
  vider(c);
  compte(c, 'Commandes récentes en attente (4 h)', a.commandes_recentes, a.commandes_recentes_max);
  const cd = el('dl', undefined, 'faits');
  fait(cd, 'Commandes en attente de paiement (7 j)', nombre.format(a.commandes_en_attente));
  fait(cd, 'Anomalies gardées (montant inattendu)', nombre.format(a.anomalies_gardees));
  c.append(cd);
  if (a.anomalies_gardees > 0) {
    c.append(el('p', 'Anomalie : un paiement confirmé n’avait pas le montant ou la devise attendus ; rien n’a été crédité. Vérifier chez le prestataire.', 'note'));
  }

  const j = $('jetons');
  vider(j);
  chiffre(j, 'Émis Plus', a.jetons_emis[0]);
  chiffre(j, 'Émis Pro', a.jetons_emis[1]);
  chiffre(j, 'Dépensés Plus', a.jetons_depenses[0]);
  chiffre(j, 'Dépensés Pro', a.jetons_depenses[1]);
  const jd = $('jetons-details');
  vider(jd);
  fait(jd, 'Rendus (création refusée après la dépense)', nombre.format(a.jetons_rendus));
  if (!a.jetons_actif) fait(jd, 'Émission', 'non configurée');

  const tb = $('prestataires');
  vider(tb);
  for (const [cle, nom] of PRESTATAIRES) {
    const x = a[cle];
    const tr = el('tr', undefined, x.webhooks_refuses > 0 || x.anomalies > 0 ? 'grave' : undefined);
    const th = el('th', nom);
    th.scope = 'row';
    const etat = cellule(undefined, undefined, 'État');
    etat.append(!x.configure ? el('span', 'non configuré', 'badge') : (x.vendable ? el('span', 'vend', 'badge ok') : el('span', 'webhooks seulement', 'badge attention')));
    tr.append(th, etat, cellule(nombre.format(x.commandes), 'n', 'Pages créées'), cellule(nombre.format(x.paiements_credites), 'n', 'Payés, crédités'),
      cellule(nombre.format(x.anomalies), 'n', 'Anomalies'), cellule(nombre.format(x.revocations), 'n', 'Remboursés, litiges'),
      cellule(nombre.format(x.webhooks_refuses), 'n', 'Webhooks refusés'));
    tb.append(tr);
  }
  $('revocations-main').textContent = 'Révocations à la main (shhdrop admin paiement revoquer) depuis le démarrage : ' +
    nombre.format(a.revocations_a_la_main) + '.';
  if (!armeVentes) boutonVentes();
  majAlertes();
}

// Campagne d'essais du 6 décembre : la suspension est écrite sur disque et gardée au redémarrage
// (n° 35, ADMIN-7) ; sans prestataire vendable, aucune vente n'est
// possible : pas de bouton, sauf pour rétablir une suspension posée avant (ADMIN-8).
function boutonVentes() {
  const vendable = !!(dernierPaiement && dernierPaiement.carte && dernierPaiement.carte.vendable);
  $('ventes').hidden = !vendable && !suspendues;
  $('ventes').textContent = suspendues ? 'Rétablir les ventes' : 'Suspendre les ventes';
  $('ventes-etat').textContent = !vendable && !suspendues
    ? 'Aucune vente possible : aucun prestataire de paiement. Les accès offerts fonctionnent.'
    : suspendues
      ? 'Suspendues, même après un redémarrage : aucune nouvelle commande. Les paiements en cours sont crédités, les pass payés gardent leurs droits. Aussi par SSH : shhdrop admin paiement ventes retablir.'
      : 'Ouvertes. Suspendre refuse les nouvelles commandes, même après un redémarrage, jusqu’à « Rétablir » ; les paiements en cours et les pass payés ne sont pas touchés.';
}

function boutonGel() {
  $('gel').textContent = gele ? 'Rétablir les créations' : 'Geler les créations';
  const m = dernierEtat ? dernierEtat.sante.maintenance : 'aucune';
  $('gel-etat').textContent = gele
    ? 'Gelées : aucun nouveau partage ni salon. Ce qui existe reste lisible.'
    : m === 'imminente'
      ? 'Refusées par la maintenance imminente (pas par le gel) : elles reviennent seules après le redémarrage.'
      : 'Ouvertes. Geler est réversible et ne touche pas ce qui existe.';
  // ADMIN-4 : la maintenance annoncée se lit ici aussi ; elle s'annonce et s'annule sur la
  // machine (deploy/annonce.sh, README §5).
  const p = $('maint-etat'), e = dernierEtat && dernierEtat.sante;
  p.hidden = !e || m === 'aucune' || !m;
  if (!p.hidden) {
    p.textContent = (m === 'imminente' ? 'Maintenance imminente : nouveaux envois, salons, comptes et achats refusés. '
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
  oublierLienOffert();
  dernierEtat = null; dernierPaiement = null; dernierEntretien = null; feuxMontres = ''; jours = []; nbSignales = 0; tours = 0;
  $('tableau').hidden = true;
  $('perdu').hidden = true;
  $('entree').hidden = false;
  $('fraicheur').textContent = '';
  for (const id of ['lien', 'bannir-cible', 'offrir-nom']) $(id).value = '';
  for (const id of ['offerts', 'signales', 'bannis']) vider($(id));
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
  if (paiementActif) {
    let c;
    try { c = await appel('GET', '/api/payment'); } catch { return 'injoignable'; }
    if (c.statut === 404) return 'refus';
    if (c.ok && c.json) afficherPaiement(c.json);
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
    // Chaque minute (12 lectures) : courbes, salons signalés (alerte du bandeau) et entretien.
    if (++tours % 12 === 0) { chargerHistorique(); chargerSignales(true); chargerEntretien(); }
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
    chargerSignales();
    if (comptesActifs) chargerBannis();
    if (paiementActif) chargerOfferts();
    chargerHistorique();
    chargerVersions();
    chargerEntretien();
  } else {
    fermer('Refusé : jeton faux, ou serveur injoignable.');
    $('jeton').focus();
  }
});

// Geler et détruire demandent un second appui dans les 5 secondes.
$('gel').addEventListener('click', async () => {
  const b = $('gel');
  if (!armeGel) {
    b.textContent = gele ? 'Confirmer : rétablir' : 'Confirmer : geler';
    armeGel = setTimeout(() => { armeGel = 0; boutonGel(); }, 5000);
    return;
  }
  clearTimeout(armeGel); armeGel = 0;
  b.disabled = true;
  const r = await appel('POST', gele ? '/api/unfreeze' : '/api/freeze').catch(() => ({ ok: false }));
  b.disabled = false;
  $('resultat').textContent = r.ok ? (gele ? 'Créations rétablies.' : 'Créations gelées.') : 'Non confirmé par le serveur : vérifier l’état ci-dessous.';
  await relire();
  boutonGel();
});

// Suspendre ou rétablir les ventes : second appui dans les 5 secondes, comme le gel.
$('ventes').addEventListener('click', async () => {
  const b = $('ventes');
  if (!armeVentes) {
    b.textContent = suspendues ? 'Confirmer : rétablir' : 'Confirmer : suspendre';
    armeVentes = setTimeout(() => { armeVentes = 0; boutonVentes(); }, 5000);
    return;
  }
  clearTimeout(armeVentes); armeVentes = 0;
  b.disabled = true;
  const r = await appel('POST', suspendues ? '/api/payment/restore' : '/api/payment/suspend').catch(() => ({ ok: false }));
  b.disabled = false;
  $('resultat').textContent = r.ok ? (suspendues ? 'Ventes rétablies.' : 'Ventes suspendues, jusqu’à « Rétablir ».') : 'Non confirmé par le serveur : vérifier l’état ci-dessous.';
  await relire();
  boutonVentes();
});

// formeLien : un seul mot, et après le dernier « # » une clé de 43 caractères (base64url),
// précédée de « c » (salon) ou « l » (partage sans mot de passe) ; même règle que le serveur.
function formeLien(v) {
  const t = v.trim();
  if (/\s/.test(t)) return false;
  return /^[cl]?[A-Za-z0-9_-]{43}$/.test(t.slice(t.lastIndexOf('#') + 1));
}

$('detruire').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const b = $('detruire-bouton');
  // ADMIN-18 : la forme du lien est vérifiée avant de demander la confirmation ; le champ reste
  // rempli pour corriger (le lien n'est jamais réécrit ailleurs).
  if (!formeLien($('lien').value)) {
    $('resultat').textContent = 'Ce n’est pas un lien de partage ou de salon : collez seulement le lien (jusqu’à la fin de la clé, sans le mot de passe). Rien n’a été détruit.';
    return;
  }
  if (!armeDetruire) {
    b.textContent = 'Confirmer la destruction définitive';
    armeDetruire = setTimeout(() => { armeDetruire = 0; b.textContent = 'Détruire ce lien'; }, 5000);
    return;
  }
  clearTimeout(armeDetruire); armeDetruire = 0;
  b.textContent = 'Détruire ce lien';
  const lien = $('lien').value.trim();
  $('lien').value = '';
  b.disabled = true;
  const r = await appel('POST', '/api/destroy', lien).catch(() => ({ ok: false, statut: 0, json: null }));
  b.disabled = false;
  const res = $('resultat');
  if (r.ok && r.json && r.json.detruit === 'partage') res.textContent = '1 partage détruit. Qui ouvre ce lien lit qu’il a été supprimé par Shhgone (30 jours).';
  else if (r.ok && r.json && r.json.detruit === 'salon' && r.json.reste) {
    res.textContent = '1 salon détruit : plus personne ne peut y entrer ni y lire. L’effacement d’un de ses fichiers se termine en arrière-plan (repris chaque seconde).';
  } else if (r.ok && r.json && r.json.detruit === 'salon') res.textContent = '1 salon détruit. Ses membres et qui ouvre ce lien lisent qu’il a été supprimé par Shhgone (30 jours).';
  else if (r.ok && r.json && /^\d{4}-\d{2}-\d{2}$/.test(r.json.modere_le || '')) {
    res.textContent = 'Déjà supprimé par Shhgone le ' + dateFr(r.json.modere_le) + ' (marque gardée 30 jours). Rien de plus à faire.';
  } else if (r.ok) res.textContent = 'Introuvable : déjà détruit, expiré, ou lien inconnu. Rien n’a été détruit.';
  else if (r.statut === 400) res.textContent = 'Ce n’est pas un lien de partage ou de salon. Rien n’a été détruit.';
  else res.textContent = 'Échec : le serveur n’a pas confirmé la destruction.';
  relire();
});

// ---------------------------------------------------------------------------------------
// Signalements, bannissements, comptes (conception du compte §21.14). La page ne
// reçoit jamais d'adresse, de pseudo, de lien ni d'identifiant de salon : seulement des
// nombres, des références de 10 minutes et des identifiants de bannissement « B-… ».

const CATEGORIES = ['Terrorisme', 'Abus sexuels sur mineurs', 'Contenu sexuel non consenti', 'Violence ou menaces',
  'Haine ou discrimination', 'Harcèlement', 'Piratage ou logiciel malveillant', 'Arnaque',
  'Données personnelles exposées', 'Autre'];

let comptesActifs = false;
let salonsActifs = false;
let paiementActif = false;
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
  salonsActifs = s.salon_actif;
  comptesActifs = !!s.comptes_actif;
  for (const id of ['nav-comptes', 'carte-bannir', 'carte-bannis', 'carte-comptes']) {
    $(id).hidden = !comptesActifs;
  }
  $('nav-salons').hidden = !salonsActifs;
  $('carte-signales').hidden = !salonsActifs;
  paiementActif = !!s.paiement_actif;
  for (const id of ['nav-paiement', 'carte-pass', 'carte-jetons', 'carte-prestataires', 'action-ventes', 'carte-offerts']) {
    $(id).hidden = !paiementActif;
  }
  montrerVue();
}

// categories : tableau 10 lignes × partage / salon (compteurs en mémoire, depuis le démarrage).
function categories(u) {
  const tb = $('categories');
  vider(tb);
  const p = u.signalements_partage || [], sa = u.signalements_salon || [];
  CATEGORIES.forEach((c, i) => {
    const tr = el('tr', undefined, i < 2 && (p[i] || sa[i]) ? 'grave' : undefined);
    const th = el('th', c);
    th.scope = 'row';
    tr.append(th, el('td', nombre.format(p[i] || 0), 'n'), el('td', nombre.format(sa[i] || 0), 'n'));
    tb.append(tr);
  });
}

// confirmer : toute action qui détruit, bannit ou lève demande un second appui dans les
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
  if (e === 'lien_invalide') return 'Ce n’est pas un lien d’invitation de salon. Rien n’a été fait.';
  if (e === 'bad_request') return 'Demande refusée : valeur hors des bornes. Rien n’a été fait.';
  return 'Échec : le serveur n’a pas confirmé. Rien n’est sûr : relire la liste.';
}

function ligneBan(b) {
  if (!b) return 'effacé';
  return b.id + ', depuis le ' + dateFr(b.debut) + ', motif ' + CATEGORIES[b.motif - 1] + ', ' + etatCompte(b);
}

const etatCompte = (b) => (b.efface ? 'compte bloqué, effacé le ' + dateFr(b.efface) : 'compte effacé');

// ----- Salons signalés -----

function resume(cats) {
  const p = [];
  cats.forEach((n, i) => { if (n > 0) p.push(n + ' × ' + CATEGORIES[i]); });
  return p.join(', ');
}

function dominante(cats) {
  let m = 9;
  cats.forEach((n, i) => { if (n > cats[m] || (n === cats[m] && n > 0 && i < m)) m = i; });
  return m + 1;
}

// chargerSignales : auto, relecture de la minute : ne refait pas la liste pendant une confirmation ou
// après un motif choisi à la main (il reviendrait au motif dominant).
async function chargerSignales(auto) {
  if (!salonsActifs) return;
  const r = await envoyer('GET', '/api/reports');
  if (!r) return;
  const ul = $('signales');
  if (auto && r.ok && r.json && ul.querySelector('.arme, .choisi')) {
    nbSignales = r.json.salons.length;
    majAlertes();
    return;
  }
  vider(ul);
  if (!r.ok || !r.json) { $('signales-resultat').textContent = 'Lecture impossible.'; return; }
  if (r.json.salons.length === 0) ul.append(el('li', 'Aucun salon signalé en cours.', 'vide'));
  for (const s of r.json.salons) ul.append(ligneSignale(s));
  nbSignales = r.json.salons.length;
  majAlertes();
}

function ligneSignale(s) {
  const li = el('li', undefined, s.categories[0] + s.categories[1] > 0 ? 'grave' : undefined);
  const tete = el('p', undefined, 'tete');
  if (s.categories[0] + s.categories[1] > 0) tete.append(el('span', 'grave', 'badge grave'));
  tete.append(el('span', resume(s.categories)));
  li.append(tete);
  li.append(el('p', s.sieges + ' sur ' + s.places + ' places occupées · s’efface ' +
    (s.efface === 'moins_6h' ? 'dans moins de 6 h' : 'dans plus de 6 h'), 'meta'));
  const c = s.createur;
  // Ni âge ni ancienneté du compte (décision du propriétaire du 6 décembre, campagne d'essais,
  // réponse finale sur ADMIN-3) : la modération garde le bannissement.
  li.append(el('p', c
    ? 'Créateur : un compte · ' + pluriel(s.autres_salons, 'autre salon vivant', 'autres salons vivants')
    : 'Créateur : sans compte', 'meta'));
  const outils = el('div', undefined, 'outils');
  const res = $('signales-resultat');
  const detruire = el('button', 'Détruire le salon', 'detruire');
  detruire.type = 'button';
  confirmer(detruire, 'détruire ce salon pour tous', async () => {
    const r = await envoyer('POST', '/api/rooms/action', { ref: s.ref, action: 'detruire' });
    if (!r) return;
    if (r.ok && r.json && r.json.introuvable) res.textContent = 'Introuvable : déjà fini, ou référence échue (actualiser).';
    else if (r.ok && r.json && r.json.detruit) res.textContent = r.json.reste ? '1 salon détruit ; un fichier s’efface en arrière-plan.' : '1 salon détruit.';
    else res.textContent = messageErreur(r);
    chargerSignales();
    relire();
  });
  outils.append(detruire);
  if (c && comptesActifs) {
    const motif = el('select');
    motif.setAttribute('aria-label', 'Motif');
    remplirMotifs(motif, dominante(s.categories));
    motif.addEventListener('change', () => motif.classList.add('choisi'));
    const bannir = el('button', 'Bannir le créateur', 'detruire');
    bannir.type = 'button';
    confirmer(bannir, 'bannir : salons effacés, compte bloqué puis effacé', async () => {
      const r = await envoyer('POST', '/api/rooms/action', { ref: s.ref, action: 'bannir', motif: Number(motif.value) });
      if (!r) return;
      if (r.ok && r.json && r.json.banni === 'compte') {
        res.textContent = 'Créateur banni (' + ligneBan(r.json.ban) + ') ; ' + pluriel(r.json.salons_fermes || 0, 'salon fermé et effacé', 'salons fermés et effacés') + ', ' + pluriel(r.json.pass_rattaches || 0, 'pass rattaché', 'pass rattachés') + '.';
      } else if (r.ok && r.json && (r.json.banni === 'aucun' || r.json.introuvable)) {
        res.textContent = 'Personne à bannir : salon sans compte, fini, ou référence échue.';
      } else res.textContent = messageErreur(r);
      chargerSignales();
      chargerBannis();
    });
    outils.append(motif, bannir);
    li.append(outils);
    return li;
  }
  li.append(outils);
  return li;
}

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
    ' · ' + pluriel(b.salons_fermes, 'salon fermé', 'salons fermés') + ' · ' + etatCompte(b), 'meta'));
  const outils = el('div', undefined, 'outils');
  const lever = el('button', 'Lever le bannissement', 'detruire');
  lever.type = 'button';
  confirmer(lever, b.efface ? 'lever (compte rendu, sans ses salons)' : 'lever (pseudo exact et passkeys de nouveau utilisables ; le compte effacé ne revient pas)', async () => {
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
$('signales-actualiser').addEventListener('click', () => chargerSignales());

remplirMotifs($('bannir-motif'), 10);

// Bannir par lien d'invitation : le champ est vidé avant l'envoi.
confirmer($('bannir-bouton'), 'bannir : salons effacés, compte bloqué puis effacé', async () => {
  const champ = $('bannir-cible');
  const v = champ.value.trim();
  champ.value = '';
  const res = $('bannir-resultat');
  if (!v) { res.textContent = 'Rien à bannir : champ vide.'; return; }
  const corps = { motif: Number($('bannir-motif').value) };
  corps.lien = v;
  const r = await envoyer('POST', '/api/ban', corps);
  if (!r) return;
  if (r.ok && r.json && r.json.banni === 'compte') {
    res.textContent = 'Compte banni (' + ligneBan(r.json.ban) + ') ; ' + pluriel(r.json.salons_fermes || 0, 'salon fermé et effacé', 'salons fermés et effacés') + ', ' + pluriel(r.json.pass_rattaches || 0, 'pass rattaché', 'pass rattachés') + '.';
  } else if (r.ok && r.json && r.json.banni === 'aucun') {
    res.textContent = 'Salon créé sans compte : personne à bannir. Le détruire dans « Actions ».';
  } else if (r.ok && r.json && r.json.introuvable) {
    res.textContent = 'Introuvable : aucun salon pour ce lien (fini ou inconnu). Rien n’a été fait.';
  } else res.textContent = messageErreur(r);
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
  chiffre(c, 'Sessions ouvertes', a.sessions);
  chiffre(c, 'Effacés (inactivité, dernier passage)', a.effaces_inactivite_dernier_passage);
  chiffre(c, 'Bannis', a.bannis);
  chiffre(c, 'Salons vivants créés par un compte', a.salons_de_comptes);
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

// ----- Accès offerts (conception du paiement, « Accès offerts ») -----
// Le lien (qui porte le pass après « # ») n'est montré qu'une fois : gardé dans le seul champ
// de la page, jamais dans une variable, effacé par « Transmis », par une nouvelle création et à
// la fermeture de la session. La liste ne reçoit que des empreintes.

const ETATS_OFFERT = { actif: ['actif', 'badge ok'], revoque: ['révoqué', 'badge grave'], echu: ['échu', 'badge'] };

// Noms des accès offerts : gardés sur le serveur avec l'accès (décision du propriétaire, 25
// novembre), effacés avec lui. Avant, ils restaient dans ce navigateur (localStorage, clé
// CLE_NOMS) : reprise unique ci-dessous, puis plus aucun stockage dans la page.
const CLE_NOMS = 'shh-admin-noms-offerts';
const NOM_MAX = 40;
// JETON_OCTETS : un jeton anonyme vaut 10 Mio envoyés (paiement/offres.go, D42-97) ; la page dit
// « 300 Gio restants » plutôt que « 30 720 jetons » (ADMIN-11).
const JETON_OCTETS = 10 * 1024 * 1024;

// reprendreNoms : si ce navigateur garde encore des noms sous l'ancienne clé, les envoyer au
// serveur (un par accès encore listé, sans écraser un nom déjà posé sur le serveur), puis
// effacer la clé locale, même si un envoi a échoué (dit dans le résultat : renommer à la main).
// Rend le nombre de noms repris, ou -1 si rien n'était gardé ici.
async function reprendreNoms(offerts) {
  let anciens;
  try {
    const brut = localStorage.getItem(CLE_NOMS);
    if (brut === null) return -1;
    anciens = JSON.parse(brut);
  } catch { anciens = null; }
  let repris = 0, rates = 0;
  if (anciens && typeof anciens === 'object' && !Array.isArray(anciens)) {
    for (const o of offerts) {
      const v = anciens[o.id];
      if (typeof v !== 'string' || !v.trim() || o.nom) continue;
      const r = await envoyer('POST', '/api/payment/gifts/nommer', { id: o.id, nom: v.trim().slice(0, NOM_MAX) });
      if (!r) return repris; // session fermée : la clé reste, la reprise se refera
      if (r.ok && r.json && r.json.nomme) { o.nom = v.trim().slice(0, NOM_MAX); repris++; } else rates++;
    }
  }
  try { localStorage.removeItem(CLE_NOMS); } catch { /* rien d'autre à faire */ }
  if (rates > 0) $('offerts-resultat').textContent = (rates >= 2 ? rates + ' noms de ce navigateur refusés' : '1 nom de ce navigateur refusé') + ' par le serveur : les redonner avec « Nommer ».';
  return repris;
}

function oublierLienOffert() {
  $('offert-champ').value = '';
  $('offert-court').textContent = '';
  $('offert-lien').hidden = true;
}

function ligneOffert(o, autresNoms) {
  const li = el('li');
  const tete = el('p', undefined, 'tete');
  const [etat, classe] = ETATS_OFFERT[o.etat] || [o.etat, ''];
  const nom = typeof o.nom === 'string' ? o.nom : '';
  if (nom) tete.append(el('span', nom, 'nom'));
  tete.append(el('span', o.court, 'code'), el('span', etat, classe || 'badge'));
  li.append(tete);
  // Révoqué : la fin a été ramenée au jour de la révocation (ligne purgée 31 jours après).
  const suite = o.etat === 'actif'
    ? ' · valable jusqu’au ' + dateFr(veille(o.fin)) + ' · ' + octets(o.jetons * JETON_OCTETS) + ' restants sur cette période'
    : o.etat === 'echu' ? ' · terminé le ' + dateFr(veille(o.fin)) : ' · plus aucun jeton émis';
  li.append(el('p', 'Créé le ' + dateFr(o.cree) + suite, 'meta'));
  const outils = el('div', undefined, 'outils');
  const renommer = el('button', nom ? 'Renommer' : 'Nommer', 'discret');
  renommer.type = 'button';
  // Champ dans la ligne (ADMIN-22) : Entrée valide, Échap annule ; plus de boîte prompt().
  renommer.addEventListener('click', () => {
    if (li.querySelector('.renommer')) return;
    const f = el('form', undefined, 'renommer');
    const champ = el('input');
    champ.type = 'text';
    champ.maxLength = NOM_MAX;
    champ.value = nom;
    champ.autocomplete = 'off';
    champ.setAttribute('aria-label', 'Nom pour ' + o.court + ' (' + NOM_MAX + ' caractères au plus ; vide pour effacer)');
    const ok = el('button', 'Enregistrer');
    ok.type = 'submit';
    const non = el('button', 'Annuler', 'discret');
    non.type = 'button';
    const aide = el('p', 'Gardé sur le serveur avec l’accès ; vide pour effacer.', 'meta');
    const fermer = () => { f.remove(); renommer.focus(); };
    non.addEventListener('click', fermer);
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); fermer(); } });
    champ.addEventListener('input', () => {
      const v = champ.value.trim();
      aide.textContent = v && autresNoms.includes(v) ? 'Un autre accès porte déjà ce nom.' : 'Gardé sur le serveur avec l’accès ; vide pour effacer.';
    });
    f.append(champ, ok, non, aide);
    f.addEventListener('submit', (ev) => { ev.preventDefault(); f.remove(); nommer(champ.value); });
    outils.after(f);
    champ.focus();
  });
  async function nommer(v) {
    const r = await envoyer('POST', '/api/payment/gifts/nommer', { id: o.id, nom: v });
    if (!r) return;
    const res = $('offerts-resultat');
    if (r.ok && r.json && r.json.nomme) res.textContent = v.trim() ? 'Accès ' + o.court + ' nommé.' : 'Nom de ' + o.court + ' effacé.';
    else if (r.ok) res.textContent = 'Introuvable : accès purgé entre-temps. Rien n’a changé.';
    else if (r.statut === 400) res.textContent = 'Nom refusé : ' + NOM_MAX + ' caractères au plus, sans saut de ligne ni caractère de contrôle.';
    else res.textContent = 'Échec : le serveur n’a pas confirmé. Relire la liste.';
    chargerOfferts();
  }
  outils.append(renommer);
  li.append(outils);
  if (o.etat === 'actif') {
    const rev = el('button', 'Révoquer', 'detruire');
    rev.type = 'button';
    confirmer(rev, 'révoquer ' + o.court + ' (sans retour)', async () => {
      const r = await envoyer('POST', '/api/payment/gifts/revoke', { id: o.id });
      if (!r) return;
      const res = $('offerts-resultat');
      if (r.ok && r.json && r.json.revoque) res.textContent = 'Accès ' + o.court + ' révoqué : plus aucun jeton émis. Les jetons déjà reçus meurent au plus tard après-demain.';
      else if (r.ok) res.textContent = 'Introuvable ou déjà révoqué : rien n’a changé.';
      else res.textContent = 'Échec : le serveur n’a pas confirmé. Relire la liste.';
      chargerOfferts();
      relire();
    });
    outils.append(rev);
  }
  return li;
}

// veille : dernier jour valable (la fin est exclue), AAAA-MM-JJ.
function veille(d) {
  const [a, m, j] = d.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j) - 86400000).toISOString().slice(0, 10);
}

async function chargerOfferts() {
  if (!paiementActif) return;
  const r = await envoyer('GET', '/api/payment/gifts');
  if (!r) return;
  const ul = $('offerts');
  vider(ul);
  if (!r.ok || !r.json || !Array.isArray(r.json.offerts)) { $('offerts-resultat').textContent = 'Liste illisible : réessayer.'; return; }
  const repris = await reprendreNoms(r.json.offerts);
  if (repris > 0) $('offerts-resultat').textContent = (repris >= 2 ? repris + ' noms gardés' : '1 nom gardé') + ' jusqu’ici dans ce navigateur, repris sur le serveur ; ce navigateur ne les garde plus.';
  if (r.json.offerts.length === 0) ul.append(el('li', 'Aucun accès offert.', 'vide'));
  const noms = r.json.offerts.map((o) => (typeof o.nom === 'string' ? o.nom : '')).filter(Boolean);
  for (const o of r.json.offerts) {
    const nom = typeof o.nom === 'string' ? o.nom : '';
    const autres = noms.slice();
    if (nom) autres.splice(autres.indexOf(nom), 1);
    ul.append(ligneOffert(o, autres));
  }
}

$('offerts-actualiser').addEventListener('click', () => chargerOfferts());
$('offert-oublier').addEventListener('click', () => { oublierLienOffert(); $('offerts-resultat').textContent = 'Lien effacé de la page.'; });
$('offert-copier').addEventListener('click', async () => {
  const v = $('offert-champ').value;
  if (!v) return;
  try {
    await navigator.clipboard.writeText(v);
    $('offerts-resultat').textContent = 'Lien copié. Pensez à vider le presse-papiers après l’avoir transmis.';
  } catch {
    $('offert-champ').select();
    $('offerts-resultat').textContent = 'Copie refusée par le navigateur : le lien est sélectionné, le copier à la main.';
  }
});

confirmer($('offrir-bouton'), 'offrir un accès Pro', async () => {
  oublierLienOffert();
  const duree = $('offrir-duree').value;
  const nom = $('offrir-nom').value.trim();
  const r = await envoyer('POST', '/api/payment/gift', { duree, nom });
  if (!r) return;
  const res = $('offerts-resultat');
  if (r.ok && r.json && typeof r.json.lien === 'string' && r.json.acces) {
    $('offert-champ').value = r.json.lien;
    $('offert-court').textContent = r.json.acces.court;
    $('offrir-nom').value = '';
    $('offert-lien').hidden = false;
    res.textContent = 'Accès ' + r.json.acces.court + ' créé, valable jusqu’au ' + dateFr(veille(r.json.acces.fin)) + '.';
    r.json.lien = '';
  } else if (r.statut === 400) res.textContent = 'Nom refusé : ' + NOM_MAX + ' caractères au plus, sans saut de ligne ni caractère de contrôle. Aucun accès créé.';
  else res.textContent = 'Échec : aucun accès créé (ou le serveur n’a pas confirmé : relire la liste).';
  chargerOfferts();
});
$('offrir').addEventListener('submit', (ev) => { ev.preventDefault(); $('offrir-bouton').click(); });

// ---------------------------------------------------------------------------------------
// Vue d'ensemble, alertes, feux, indicateurs, courbes, erreurs et versions (D42-57). Tout vient
// de /api/state (résumé recalculé une fois par minute), /api/history (90 jours, relu chaque
// minute) et /api/versions (une fois). Les jours sont des entiers (minuit UTC en secondes) ;
// les courbes sont du SVG dessiné ici, sans bibliothèque ni ressource externe. Positions des
// info-bulles : propriétés CSSOM (el.style.*), jamais d'attribut style (CSP sans style en ligne).

const SVG = 'http://www.w3.org/2000/svg'; // espace de noms XML, jamais chargé
let dernierEtat = null;
let dernierPaiement = null; // /api/payment, pour le feu des ventes
let jours = []; // /api/history, du plus ancien au plus récent (90 jours, aujourd'hui compris)
let periode = 30;
let nbSignales = 0; // salons signalés en attente (liste de /api/reports)
let tours = 0;

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
function euro(centimes) { return euros.format(centimes / 100); }
function jourFr(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function jourLong(s) { return new Date(s * 1000).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function heureFr(s) {
  return new Date(s * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
}
function erreurs5xx(c) {
  return c.erreurs_5xx_partages + c.erreurs_5xx_salons + c.erreurs_5xx_compte + c.erreurs_5xx_paiement + c.erreurs_5xx_autres;
}
function passVendus(c) { return c.ventes_plus_mois + c.ventes_plus_an + c.ventes_pro_mois + c.ventes_pro_an; }
const somme = (t) => t.reduce((a, b) => a + b, 0);

const SALON = (s) => s.salon_actif, COMPTES = (s) => s.comptes_actif, PAIEMENT = (s) => s.paiement_actif;

// Lignes du résumé : libellé, lecture, format (nombre par défaut), condition.
const INDICATEURS = [
  ['Partages créés', (c) => c.partages_crees],
  ['Envois terminés', (c) => c.envois_termines],
  ['Ouvertures (mot de passe juste)', (c) => c.ouvertures],
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Volume chiffré servi', (c) => c.octets_servis, octets],
  ['Destructions demandées', (c) => c.destructions],
  ['Expéditeurs distincts (plus haut d’un jour)', (c) => c.expediteurs],
  ['Pic d’envois simultanés', (c) => c.pic_envois],
  ['Pic de lectures simultanées', (c) => c.pic_lectures],
  ['Salons créés', (c) => c.salons_crees, undefined, SALON],
  ['Entrées dans un salon', (c) => c.entrees_salon, undefined, SALON],
  ['Appels gratuits', (c) => c.appels_gratuits ?? 0, undefined, SALON],
  ['Appels payants', (c) => c.appels_ouverts, undefined, SALON],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES],
  ['Partages payants Plus', (c) => c.partages_plus, undefined, PAIEMENT],
  ['Partages payants Pro', (c) => c.partages_pro, undefined, PAIEMENT],
  ['Pass Plus vendus, 1 mois', (c) => c.ventes_plus_mois, undefined, PAIEMENT],
  ['Pass Plus vendus, 1 an', (c) => c.ventes_plus_an, undefined, PAIEMENT],
  ['Pass Pro vendus, 1 mois', (c) => c.ventes_pro_mois, undefined, PAIEMENT],
  ['Pass Pro vendus, 1 an', (c) => c.ventes_pro_an, undefined, PAIEMENT],
  ['Signalements de partages', (c) => c.signalements_partage, undefined, undefined, -1],
  ['Signalements de salons', (c) => c.signalements_salon, undefined, SALON, -1],
  ['Erreurs serveur (5xx)', erreurs5xx, undefined, undefined, -1],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, -1],
];

// Catégories d'« Erreurs » : clé (nom JSON), libellé, condition.
const ERREURS = [
  ['erreurs_5xx_partages', 'Erreurs 5xx : partages'],
  ['erreurs_5xx_salons', 'Erreurs 5xx : salons', SALON],
  ['erreurs_5xx_compte', 'Erreurs 5xx : compte', COMPTES],
  ['erreurs_5xx_paiement', 'Erreurs 5xx : paiement', PAIEMENT],
  ['erreurs_5xx_autres', 'Erreurs 5xx : autres routes'],
  ['paniques', 'Paniques récupérées (API, entretien, salon)'],
  ['entretien_rate', 'Tours d’entretien ratés'],
  ['vidages_wal_rates', 'Vidages de la base ratés (WAL)'],
  ['nettoyages_rates', 'Nettoyages ratés (salon)', SALON],
  ['persistance_ratee', 'Écritures sur disque ratées (reprise des salons)', SALON],
  ['websocket_erreurs', 'WebSocket fermés en erreur (salon)', SALON],
  ['paiement_webhooks_refuses', 'Paiement : webhooks refusés (signature, commande inconnue)', PAIEMENT],
  ['paiement_anomalies', 'Paiement : anomalies (montant ou devise)', PAIEMENT],
  ['paiement_relectures_refusees', 'Paiement : relectures refusées par le prestataire', PAIEMENT],
  ['refus_debit', 'Refus : limite de débit (429)'],
  ['refus_sortie', 'Refus : plafond de sortie d’un partage'],
];
// Refus de débit et de sortie : le service qui se protège, pas une panne (hors du feu).
const REFUS = new Set(['refus_debit', 'refus_sortie']);

// Courbes de « Activité » : libellé, lecture d'un jour, format, condition, options
// (barres : valeurs rares, un trait par jour ; parJour : moyenne au lieu du total).
const COURBES = [
  ['Partages créés', (c) => c.partages_crees],
  ['Ouvertures', (c) => c.ouvertures],
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Volume chiffré servi', (c) => c.octets_servis, octets],
  ['Expéditeurs distincts', (c) => c.expediteurs, undefined, undefined, { parJour: true }],
  ['Salons créés', (c) => c.salons_crees, undefined, SALON, { barres: true }],
  ['Inscriptions au compte', (c) => c.inscriptions, undefined, COMPTES, { barres: true }],
  ['Pass vendus', passVendus, undefined, PAIEMENT, { barres: true }],
  ['Chiffre d’affaires estimé', (c) => c.ca_estime, euro, PAIEMENT, { barres: true }],
  ['Erreurs serveur (5xx)', erreurs5xx, undefined, undefined, { barres: true, mauvais: true }],
  ['Refus par la limite de débit', (c) => c.refus_debit, undefined, undefined, { barres: true, mauvais: true }],
];

// Cartes d'indicateurs de la vue d'ensemble : libellé, lecture d'un jour, format, condition
// (monter est toujours bon).
const KPIS = [
  ['Partages créés', (c) => c.partages_crees],
  ['Ouvertures', (c) => c.ouvertures],
  ['Volume chiffré reçu', (c) => c.octets_recus, octets],
  ['Salons créés', (c) => c.salons_crees, undefined, SALON],
  ['Inscriptions', (c) => c.inscriptions, undefined, COMPTES],
  ['Chiffre d’affaires estimé', (c) => c.ca_estime, euro, PAIEMENT],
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
  $('carte-ca').hidden = !h || !s.paiement_actif;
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

  if (s.paiement_actif) {
    const ca = $('ca');
    vider(ca);
    const d = (nom, v) => { const x = el('div'); x.append(el('dt', nom), el('dd', euro(v))); ca.append(x); };
    d('Aujourd’hui', h.ca_estime_jour);
    d('Ce mois (UTC)', h.ca_estime_mois);
    d('Sur l’historique', h.ca_estime_total);
    const cd = $('ca-details');
    vider(cd);
    fait(cd, 'Pass vendus aujourd’hui', nombre.format(passVendus(h.aujourdhui)));
    fait(cd, 'Pass vendus ces 7 jours', nombre.format(passVendus(h.sept_jours)));
    fait(cd, 'Jours d’historique gardés', nombre.format(h.jours_gardes) + ' (400 au plus)');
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
  const d = $('indicateurs'), h = e.historique, api = e.api;
  vider(d);
  if (h) {
    const c = h.sept_jours;
    const abandon = c.partages_crees > 0 ? Math.max(0, Math.round((c.partages_crees - c.envois_termines) / c.partages_crees * 100)) + ' %' : '—';
    fait(d, 'Envois abandonnés, 7 jours (créés − terminés)', abandon);
  }
  fait(d, 'Erreurs serveur depuis le démarrage', nombre.format(somme(e.usage.erreurs_serveur || [])));
  // Refus de capacité (503 : place, part gratuite, gel, maintenance) : le service qui se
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
  pastilleNav('nav-moderation-n', nbSignales);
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
  if (e.sante.creations_gelees) {
    if (t.firstChild) t.append(' · ');
    const a = el('a', 'Créations gelées');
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

function feuVentes(e) {
  if (!e.sante.paiement_actif) return ['Ventes', 'neutre', 'paiement désactivé', '#paiement'];
  const a = dernierPaiement;
  if (!a) return ['Ventes', 'neutre', 'lecture en cours', '#paiement'];
  if (a.anomalies_gardees > 0 || a.crypto.anomalies > 0 || a.crypto.webhooks_refuses > 0) {
    return ['Ventes', 'grave', 'anomalie ou webhook refusé', '#paiement'];
  }
  // ADMIN-8 : sans clé marchand, aucune vente n'est possible ; une suspension n'y change rien
  // (pas de fausse alerte).
  if (!a.crypto.configure) return ['Ventes', 'neutre', 'clé marchand non posée', '#paiement'];
  if (a.ventes_suspendues) return ['Ventes', 'attention', 'suspendues', '#actions'];
  if (!a.crypto.vendable) return ['Ventes', 'attention', 'webhooks seulement', '#paiement'];
  return ['Ventes', 'ok', 'ouvertes', '#paiement'];
}

// feuMaintenance : seulement quand une maintenance est annoncée (ADMIN-4).
function feuMaintenance(e) {
  const m = e.sante.maintenance;
  if (m === 'imminente') return ['Maintenance', 'attention', 'imminente : créations refusées', '#actions'];
  if (m === 'annoncee') return ['Maintenance', 'attention', 'annoncée pour le ' + heureFr(e.sante.maintenance_debut), '#actions'];
  return null;
}

function feuModeration(e) {
  if (nbSignales > 0 || e.sante.alerte_signalements) {
    return ['Modération', 'grave', nbSignales > 0 ? pluriel(nbSignales, 'salon signalé', 'salons signalés') : '5 signalements dans l’heure', '#moderation'];
  }
  return ['Modération', 'ok', 'rien en attente', '#moderation'];
}

let feuxMontres = '';

function majFeux() {
  const e = dernierEtat;
  if (!e) return [];
  const feux = [feuDisque(e), feuMemoire(e), feuErreurs(e), feuVentes(e), feuModeration(e), feuEntretien(), feuMaintenance(e)]
    .filter(Boolean);
  // Refaits seulement s'ils changent : le focus du clavier reste sur le feu.
  const cle = JSON.stringify([feux, e.sante.creations_gelees]);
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
    + (e.sante.creations_gelees ? ', créations gelées' : '');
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
// pour les valeurs rares ; période d'avant en pointillés quand elle existe. parJour : valeur
// qui ne s'additionne pas d'un jour à l'autre (expéditeurs distincts) : moyenne par jour.
function courbe(nom, lire, format, js, opts, avant) {
  const o = opts || {};
  const f = format || ((n) => nombre.format(n));
  const vals = js.map(lire), prec = avant ? avant.map(lire) : null;
  const total = somme(vals), max = Math.max(0, ...vals);
  const haut = arrondi(Math.max(max, prec ? Math.max(0, ...prec) : 0));
  const n = js.length, W = 600, H = 200;

  const d = el('figure', undefined, 'courbe' + (o.mauvais ? ' mauvais' : ''));
  const t = el('figcaption', undefined, 'courbe-tete');
  t.append(el('span', nom, 'courbe-nom'), el('span', o.parJour ? f(Math.round(total / n)) + ' / jour en moyenne' : f(total), 'courbe-total'));
  d.append(t);

  const zone = el('div', undefined, 'zone');
  zone.tabIndex = 0;
  zone.setAttribute('role', 'img');
  zone.setAttribute('aria-label', nom + ' par jour, ' + n + ' jours : ' + (o.parJour ? '' : 'total ' + f(total) + ', ') +
    'au plus ' + f(max) + ' un jour. Flèches gauche et droite : valeur de chaque jour.');
  const graduations = el('div', undefined, 'graduations');
  graduations.setAttribute('aria-hidden', 'true');
  // ADMIN-24 : aucune donnée sur la période (ni avant) : pas d'axe inventé, une phrase.
  const vide = max === 0 && !(prec && Math.max(0, ...prec) > 0);
  if (vide) {
    graduations.append(el('span', 'rien sur cette période'));
  } else {
    // Moitié non entière d'un compte (« 0,5 erreur ») ou graduation qui s'écrit comme sa
    // voisine (« 1 octet », « 0,01 € ») : pas de graduation du milieu.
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
  p.append(courbe('Partages créés par jour', (x) => x.partages_crees, undefined, js, {}, avant));
  for (const [nom, lire, format, si, opts] of COURBES) {
    if (si && !si(s)) continue;
    c.append(courbe(nom, lire, format, js, opts, opts && opts.barres ? null : avant));
  }
}

async function chargerHistorique() {
  const r = await envoyer('GET', '/api/history');
  if (!r) return;
  jours = r.ok && r.json && Array.isArray(r.json.jours) ? r.json.jours : [];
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
  fait(d, 'Modules Go embarqués', nombre.format(v.modules.length));
  const tb = $('modules');
  vider(tb);
  for (const m of v.modules) {
    const tr = el('tr');
    tr.append(el('td', m.chemin, 'code'), el('td', m.version, 'code'));
    tb.append(tr);
  }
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
  service: { inconnu: 'Inconnu', a_jour: 'À jour', en_retard: 'Nouveaux commits publiés' },
  dependances: {
    inconnu: 'Jamais vérifiées', injoignable: 'OSV injoignable', ancien: 'Contrôle trop ancien',
    failles: 'Failles à traiter', acceptees: 'Exceptions acceptées seulement', aucune: 'Aucune faille connue',
  },
};
const NOMS_ENTRETIEN = {
  sauvegarde: 'sauvegarde', deploiement: 'mise en ligne', systeme: 'paquets du système',
  redemarrage: 'redémarrage', service: 'nouvelle version', dependances: 'dépendances',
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

const VUES = ['ensemble', 'activite', 'erreurs', 'salons', 'comptes', 'paiement', 'moderation', 'actions', 'entretien', 'versions'];

function disponible(v) {
  if (v === 'salons') return salonsActifs;
  if (v === 'comptes') return comptesActifs;
  if (v === 'paiement') return paiementActif;
  return true;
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
