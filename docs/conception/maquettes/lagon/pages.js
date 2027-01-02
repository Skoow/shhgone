// Les quatre onglets : en-tête commun, menu du compte, feuilles « + », page Moments, Aide.
ICONES.moments = '<g fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><rect x="84" y="44" width="128" height="168" rx="28"/><path d="M52 76v104M130 104l36 24-36 24z"/></g>';
ICONES["moments!"] = '<path fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round" d="M50 78v100"/><path fill-rule="evenodd" d="M112 36h72a36 36 0 0 1 36 36v112a36 36 0 0 1-36 36h-72a36 36 0 0 1-36-36V72a36 36 0 0 1 36-36zm20 58v68l50-34z"/>';

// Le compte à gauche, le titre, une capsule à droite. La loupe s'ouvre vers la gauche et prend toute la ligne.
const tetep = (t, champ = "", gestes = "", sous = "") => `<div class="zoneh"><header class="hp"><button class="moic" data-a="moncompte" aria-haspopup="menu" aria-label="Mon compte${ailleurs() ? `, ${ailleurs()} messages non lus sur les autres identités` : ""}">${idav(idc, 0, 0)}${ailleurs() ? `<b class="nb">${nbMax(ailleurs())}</b>` : ""}</button><h1>${t}</h1>${champ || gestes ? `<div class="vp">${champ ? `<label class="cherche">${ic("magnifying-glass")}<input data-s="${champ}" enterkeyhint="search" placeholder="Rechercher" aria-label="Rechercher dans ${t}" autocomplete="off"></label><button class="fincherche" data-a="fincherche" aria-label="Fermer la recherche">${ic("x")}</button>` : ""}${gestes}</div>` : ""}</header>${sous}</div>${horsReseau()}`;
// Ajouter un contact, et le nombre de demandes reçues.
const boutonAjout = () => { const n = demandes.length; return `<button class="ajoutb" data-a="ajoutct" aria-label="Ajouter un contact${n ? `, ${n} demande${n > 1 ? "s" : ""}` : ""}">${ic("user-circle-plus")}${n ? `<b class="nb">${n}</b>` : ""}</button>`; };
// Deux grandes touches qui remplissent la ligne.
const duoF = (l) => `<div class="duof">${l.map(([i, t, d]) => `<button ${d}><i>${ic(i)}</i><b>${t}</b></button>`).join("")}</div>`;
const rondsF = (l) => `<div class="ronds4">${l.map(([i, t, d]) => `<button ${d}><i>${ic(i)}</i>${t}</button>`).join("")}</div>`;
const chercheF = (s, t) => `<label class="cherche">${ic("magnifying-glass")}<input data-s="${s}" placeholder="${t}" aria-label="${t}" autocapitalize="off" autocomplete="off" spellcheck="false"></label>`;
const gesteCt = { msg: (k) => `<button class="rond" data-va="conversation" data-q="${k}" aria-label="Écrire à ${NOMS[k]}">${ic("chat-circle-dots")}</button>`, tel: (k) => `<button class="rond" data-va="appel" data-q="${k}" aria-label="Appeler ${NOMS[k]}">${ic("phone")}</button>`, vid: (k) => `<button class="rond" data-va="appel" data-q="${k}" data-video="1" aria-label="Appel vidéo avec ${NOMS[k]}">${ic("video-camera")}</button>` };
// Nouvelle discussion : appeler, puis écrire. Nouvel appel : les trois.
const gestesCt = (k, appel) => (appel ? ["msg", "tel", "vid"] : ["tel", "msg"]).map((g) => gesteCt[g](k)).join("");
const mesCt = () => vus(CONTACTS).filter((k) => !partis.has(k));
const titreCt = () => `<h3 class="titreg nbc">Contacts<em>${mesCt().length}</em></h3>`;
const listeCt = (q, appel) => mesCt().filter((k) => (plat(NOMS[k]).includes(q) || compte(k).startsWith(q))).map((k) => `<div class="li">${avs(k)}<span class="m"><b>${nomc(k)}</b><span>@${compte(k)}</span></span>${gestesCt(k, appel)}</div>`).join("") || `<p class="rien">Aucun contact</p>`;

// Désactivés, les Moments n'ont plus d'onglet.
let momentsOn = true;
const poseOnglets = () => { momentsOn || $$(".moment").forEach((m) => m.remove()); const i = ONGLETS.findIndex(([n]) => n === "moments"); if (momentsOn && i < 0) ONGLETS.splice(1, 0, ONGLET_M); if (!momentsOn && i >= 0) ONGLETS.splice(i, 1); };
const ONGLET_M = ONGLETS.find(([n]) => n === "moments");
// Les Moments à voir d'abord, puis ceux déjà vus.
const suiteM = () => MOMENTS.map(([k]) => k).filter((k) => !partis.has(k) && !caches.has(k)).sort((a, b) => momentsVus.has(a) - momentsVus.has(b));
const carteM = (k, n) => `<button data-a="moment" data-k="${k}" class="${momentsVus.has(k) ? "dejavu" : ""}" aria-label="${k === "moi" ? "Mon Moment" : `Moment de ${NOMS[k]}`}${momentsVus.has(k) ? ", déjà vu" : ""}, encore ${resteT(finM(k)[0])}">${imageM(momentsDe(k).at(-1))}${contourM(k)}<span>${n}${resteM(k)}</span>${k === "moi" ? `<em>${ic("eye")}${vusDe(mesM().at(-1)).length}</em>` : ""}</button>`;
// Tous, pas encore vus, les miens.
const FILTRESM = ["Tous", "À voir", "Les miens"];
let filtreM = 0;
ECRANS.moments = () => { const mien = mesM().length && filtreM !== 1, l = filtreM === 2 ? [] : suiteM().filter((k) => !filtreM || !momentsVus.has(k)); return `<div class="ecran">${tetep("Moments", "", "", `<div class="filtres fl" role="tablist">${FILTRESM.map((f, i) => `<button role="tab" aria-selected="${i === filtreM}" data-a="filtrem" data-i="${i}">${f}</button>`).join("")}</div>`)}<div class="nappe"><div class="defile"><section class="moments" aria-label="Moments"><div>${filtreM === 1 ? "" : `<button data-a="momentneuf" class="vide"><i>${ic("camera")}</i><span>Créer</span></button>`}${mien ? carteM("moi", "Le mien") : ""}${l.map((k) => carteM(k, NOMS[k])).join("")}</div>${filtreM === 1 && !l.length ? `<p class="rien">Tout est vu</p>` : ""}</section></div></div></div>`; };

// Nous contacter : un seul message à la fois, sans adresse e-mail.
const MOTIFSC = ["Un problème dans l'app", "Mon compte", "Un abonnement", "Une idée", "Autre"];
let contactParti = false;
ECRANS.aide = () => page("Aide", gr(rg("chat-text", "Nous contacter", contactParti ? "Message envoyé" : "", "contacter"), rg("list-checks", "Journal de débogage", "", "journal")) + section("À propos", rg("scales", "Conditions d'utilisation", "", "conditions"), rg("eye-slash", "Données visibles par le serveur", "", "voyons"), rg("export", "Open source", "", "codeouvert"), rg("file", "Licences", "", "licences")) + `<p class="versa">Shhgone 1.0</p>`);

Object.assign(ACT, {
  fincherche(x, b) { const i = $("input", b.closest(".vp")); i.value = ""; SAISIE[i.dataset.s](x, i); i.blur(); },
  moncompte(x) {
    x.ferme(); const choix = { discussions: ["choisirdisc", "Sélectionner des conversations"], appels: ["choisirappels", "Sélectionner des appels"] }[x.nom];
    x.el.insertAdjacentHTML("beforeend", `<div class="voile net clair"></div><div class="menu mapp mcpt" role="menu">${IDS.map((d, i) => `<div role="menuitemradio" tabindex="0" class="idm" aria-checked="${i === idc}" data-a="idchoix" data-i="${i}" style="--ci:${d.c}"><span class="avnb">${idav(i, 0, 0)}${i === idc ? "" : idnb(d)}</span><span><b>${esc(d.n)}</b><small>@${d.p}</small></span>${d.fin ? `<button class="jetc" data-a="jetduree" data-i="${i}" aria-label="Encore ${resteT(d.fin)}. Ajouter du temps" style="--p:${Math.max(.03, (d.fin - Date.now()) / d.dur).toFixed(2)}"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><circle cx="10" cy="10" r="8" pathLength="1"/></svg>${idreste(d)}</button>` : ""}${i === idc ? `<i class="ici">${ic("check")}</i>` : ""}</div>`).join("")}<hr>${choix ? `<button role="menuitem" data-a="${choix[0]}">${ic("check-circle")}<span>${choix[1]}</span></button>` : ""}<button role="menuitem" data-va="reglages">${ic("gear-six")}<span>Paramètres</span></button></div>`);
  },
  // Le temps d'une identité jetable, et la semaine de plus.
  jetduree(x, b) {
    const i = +b.dataset.i, d = IDS[i], fini = (d.prol || 0) >= PROL_MAX; x.ferme();
    x.feuille(`<h2>${esc(d.n)}</h2><div class="jetf">${idav(i, 0, 0)}<b>${resteT(d.fin)}</b>${resteJ(d)}<small>${fini ? "Prolongée. Supprimée à la fin." : "Prolongeable une fois. Supprimée à la fin."}</small></div>${fini ? gros("OK", "ferme") : gros("Ajouter 7 jours", "jetplus", "", `data-i="${i}"`)}`);
  },
  jetplus(x, b) { const d = IDS[b.dataset.i]; if ((d.prol || 0) >= PROL_MAX) return; d.prol = (d.prol || 0) + 1; d.fin += SEMAINE; navigator.vibrate?.(8); d.dur = (d.prol + 1) * SEMAINE; ACT.jetduree(x, b); },
  nouveau(x) { x.feuille(`<h2>Nouvelle discussion</h2>${chercheF("pourappel", "Rechercher")}<div class="horsq0">${duoF([["users-three", "Groupe", 'data-a="nvgroupe"'], ["megaphone-simple", "Canal", 'data-a="nvcanal"']])}${favoris()}${titreCt()}</div><div class="liste">${listeCt("")}</div>`); },
  ajoutct(x) { x.feuille(`<h2>Ajouter un contact</h2>${chercheF("ajoutct", "Nom de compte exact")}<div class="horsq0">${duoF([["scan", "Scanner", 'data-a="scanner"'], ["qr-code", "Mon QR code", 'data-a="moncode"']])}${demandes.length ? `<section class="demc"><h3 class="titreg">Demandes</h3><div class="gr">${demandes.map((d) => ligneDem(d)).join("")}</div></section>` : ""}</div><div class="liste" hidden></div><div class="resul"></div>`); },
  moncode(x) { x.ferme(); $(".menu", x.el)?.remove(); x.feuille(`<h2>Mon QR code</h2><div class="moncode"><div class="qrv"><span>${codeQR()}</span><svg aria-hidden="true"><rect pathLength="1"/><rect pathLength="1"/></svg></div><p><b>${esc(nomMoi)}</b>@${compte("moi")}</p><p class="qrd">${ic("arrows-clockwise")}<b></b></p></div>`); vieQR(x); },
  nvappel(x) { x.feuille(`<h2>Nouvel appel</h2>${chercheF("nvappel", "Rechercher")}<div class="horsq0">${titreCt()}</div><div class="liste">${listeCt("", 1)}</div>`); },
  muetf(x, b) { const m = (x.muet[x.qui] = !x.muet[x.qui]); b.setAttribute("aria-checked", m); $("i", b).innerHTML = ic(m ? "bell-slash" : "bell"); },
  filtrem(x, b) { filtreM = +b.dataset.i; relit(x); },
  momentsoui(x) { momentsOn = !momentsOn; poseOnglets(); relit(x); },
  dureem(x) { x.feuille(`<h2>Suppression des messages</h2>${choixDuree(x)}${dits([["eye", "Après lecture,", "le contour de l'heure montre le temps qui reste"], ["clock", "Jamais ouvert :", "effacé au bout de 7 jours"]], "")}`); },
  contacter(x) {
    if (contactParti) return x.feuille(`<h2>Nous contacter</h2><div class="dessinf">${duo2("hourglass-medium")}<p><b>Message envoyé</b>Réponse dans l'app, sous 2 semaines à 1 mois.</p></div>${gros("OK", "ferme")}`);
    x.feuille(`<h2>Nous contacter</h2><div class="rang motifsc" role="radiogroup" aria-label="Motif">${MOTIFSC.map((m, i) => `<button role="radio" aria-checked="${!i}" data-a="motifc">${m}</button>`).join("")}</div><textarea class="motlibre" data-s="contacttexte" maxlength="1000" placeholder="Que se passe-t-il ?" aria-label="Message"></textarea>${gr(`<button data-a="capturec">${ic("image")}<span>Joindre une capture</span>${ic("plus")}</button>`, inter("file", `Joindre le journal<small>Ni message, ni contact, ni nom</small>`, "journalc", true))}<button class="gros" data-a="contactok" disabled>Envoyer</button>`);
  },
  motifc(x, b) { x.coche(b); },
  capturec(x, b) { b.classList.toggle("jointe"); $("span", b).textContent = b.matches(".jointe") ? "Capture jointe" : "Joindre une capture"; $(".ic:last-child", b).outerHTML = ic(b.matches(".jointe") ? "check" : "plus"); },
  journalc(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); },
  contactok(x) { contactParti = true; if (x.nom === "aide") relit(x); ACT.contacter(x); },
  journal(x) { x.feuille(`<h2>Journal de débogage</h2>${dits([["file", "Il contient :", "version de l'app, modèle du téléphone, erreurs et leur heure"], ["eye-slash", "Jamais :", "messages, contacts, noms, numéros, position"]], "")}<pre class="journal">18:02  App 1.0, iPhone, iOS 26.2
18:02  Connexion établie
18:04  Photo : envoi interrompu, repris
18:04  Photo : envoi terminé</pre>${gros("Envoyer le journal", "journalok")}`); },
  journalok(x) { x.ferme(); x.dit("Journal envoyé", 0, 0, "check"); },
});
Object.assign(SAISIE, {
  nvappel: (x, i) => { const q = plat(i.value.trim()); $(".feuille .horsq0", x.el).hidden = !!q; $(".feuille .liste", x.el).innerHTML = listeCt(q, 1); },
  pourappel: (x, i) => { const q = plat(i.value.trim()), h = $(".feuille .horsq0", x.el); $(".feuille .liste", x.el).innerHTML = listeCt(q); if (h) h.hidden = !!q; },
  ajoutct: (x, i) => SAISIE.contact(x, i),
  appels: (x, i) => { const q = plat(i.value.trim()); $$(".appels .lia", x.el).forEach((l) => (l.hidden = !plat(NOMS[l.dataset.q]).includes(q))); $$(".appels .titreg", x.el).forEach((t) => { let n = t.nextElementSibling, vu = false; for (; n && !n.matches(".titreg"); n = n.nextElementSibling) vu ||= !n.hidden; t.hidden = !vu; }); },
  contacttexte: (x, i) => { $("[data-a=contactok]", x.el).disabled = i.value.trim().length < 3; },
});

// En descendant, le haut tient sur une ligne ; en remontant, ou tout en haut, il redevient entier.
const hautVu = new WeakMap();
document.addEventListener("scroll", (e) => {
  const d = e.target; if (!(d instanceof Element) || !d.matches(".defile") || d.closest(".feuille,.trouve")) return;
  const z = $(".zoneh", d.closest(".ecran")), y = d.scrollTop, v = hautVu.get(d); if (!z) return;
  if (!v) return void hautVu.set(d, { y, pivot: y });
  if (y < 24) return void (z.classList.remove("fine"), hautVu.set(d, { y, pivot: y }));
  if (y >= d.scrollHeight - d.clientHeight) return;
  if ((y - v.y) * (v.y - v.pivot) < 0) v.pivot = v.y;
  v.y = y;
  if (y - v.pivot > 28) z.classList.add("fine"); else if (v.pivot - y > 18) z.classList.remove("fine");
}, { capture: true, passive: true });
document.addEventListener("focusin", (e) => e.target.closest(".zoneh .cherche")?.closest(".zoneh").classList.remove("fine"));
