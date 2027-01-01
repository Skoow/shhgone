// La carte marche par groupes : Famille, Amis… Chacun a ses proches et voit seulement ce que je lui montre.
// Un proche accepte d'entrer et choisit lui-même ce qu'il montre.
const PROCHES = new Map([["papa", ["", 1]], ["sarah", ["", 1]], ["max", [""]], ["lina", ["", 1]], ["awa", ["", 1]]]);
// Un endroit : nom, adresse, point, rayon en mètres (50 par défaut).
const LIEUX = [["Maison", "12 rue des Lilas", null, 50], ["Collège", "61 rue Victor-Hugo", null, 100]], RAYONS = [50, 100, 200], VILLE = "14500 Vire", CERCLES_MAX = 5, PROCHES_MAX = 20;
// Recherche d'urgence : un seul accord, dans les deux sens. Il ne vaut qu'une fois accepté par l'autre (ATTENTE sinon).
const URGENCE = new Set(["papa"]), ATTENTE = new Set();
// Ma position se partage avec des personnes, une par une (directs), qu'elles soient ou non dans un groupe. trajet : mes 72 h, pour ceux du groupe qui la voient ; lieux : où prévenir quand j'arrive ; cherchent : qui peut me chercher en urgence.
const cercleNeuf = (n, m) => ({ n, m, trajet: false, lieux: new Set(), cherchent: URGENCE });
const CERCLES = [cercleNeuf("Famille", ["papa", "sarah", "max"]), cercleNeuf("Amis", ["lina", "awa"])]; CERCLES[0].lieux.add(LIEUX[0]);
// Une personne cachée n'est plus sur la Carte. Une fois les discussions cachées révélées, le groupe « Cachées » montre les partages avec elles, et les arrête.
const CACHEES = { n: "Cachées", cache: true, lieux: new Set(), cherchent: URGENCE, get m() { return [...caches].filter((k) => PROCHES.has(k) && (directs.get(k) & 1 || PROCHES.get(k)[1])); } }, vus = (l) => [...l].filter((k) => !caches.has(k));
let cercle = 0, secours = false; const C = () => CERCLES[cercle] || CACHEES, membres = () => C().cache ? C().m : vus(C().m);
const JECHERCHE = { has: (k) => URGENCE.has(k) && !ATTENTE.has(k) }, noms = (l) => enumere([...l].map((k) => NOMS[k]));
const surCarte = () => membres().filter((k) => PROCHES.get(k)?.[1]);
const voitMoi = () => [...directs].filter(([, d]) => d & 1).map(([k]) => k);
const pinsFamille = () => surCarte().map((k) => pointeur(k, ETEINTS[k] ? "fini" : "vivant")).join("") + (secours || C().m.some((k) => voitMoi().includes(k)) ? pointeur("moi", "vivant") : ""), lieuDe = (k) => k === "moi" ? MOI : ou(k);
// La petite carte se cadre seule sur les photos du groupe.
const poseMini = (x) => {
  const m = $(".minicarte.haute", x.el), l = $$(".pin", m); if (!l.length) return; const P = l.map((p) => lieuDe(p.dataset.k)), b = [0, 1].map((i) => [Math.min(...P.map((q) => q[i])), Math.max(...P.map((q) => q[i]))]), L = m.offsetWidth, H = m.offsetHeight, s = Math.max(L / 390, Math.min(1.5, (L - 80) / (b[0][1] - b[0][0] || 1), (H - 76) / (b[1][1] - b[1][0] || 1))), c = b.map(([a, z], i) => { const d = [L, H][i] / 2 / s; return Math.max(d, Math.min([390, 844][i] - d, (a + z) / 2)); });
  $(".plan", m).style.cssText = `inset:auto;width:${390 * s}px;height:${844 * s}px;left:${L / 2 - c[0] * s}px;top:${H / 2 - c[1] * s}px`; l.forEach((p, i) => { p.style.left = L / 2 + (P[i][0] - c[0]) * s + "px"; p.style.top = H / 2 + (P[i][1] - c[1]) * s + 6 + "px"; });
};
const inter = (i, t, a, v, d = "") => `<button role="switch" aria-checked="${!!v}" data-a="${a}" ${d}>${ic(i)}<span>${t}</span><i class="int"></i></button>`;
const etatUrg = (k) => ATTENTE.has(k) ? "En attente de son accord" : URGENCE.has(k) ? "Activée, dans les deux sens" : "Désactivée";
const peutChercher = (k) => VEILLEURS.has(k) || CERCLES.some((c) => c.cherchent.has(k));
// Adresses : cherchées sur le téléphone, dans la carte de la région déjà téléchargée. Ce qui est tapé ne part nulle part.
const RUESN = NOMSRUES.map(([d, n]) => { const e = document.createElementNS("http://www.w3.org/2000/svg", "path"), p = []; e.setAttribute("d", d); for (let l = 0; l <= e.getTotalLength(); l += 4) { const { x, y } = e.getPointAtLength(l); if (x > 6 && x < 384 && y > 40 && y < 800) p.push([x, y]); } return [n.replace("Av.", "Avenue"), p]; });
const sansAcc = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-',]/g, " ").replace(/\s+/g, " ").trim(), minu = (n) => n[0].toLowerCase() + n.slice(1);
const chercheAdr = (t) => { const [, no, q] = /^(\d*)\s*(?:bis|ter)?\s*(.*)$/.exec(sansAcc(t)); return q.length < 2 ? [] : RUESN.filter(([n]) => q.split(" ").every((m) => sansAcc(n).split(" ").some((z) => z.startsWith(m)))).slice(0, 4).map(([n, p]) => { const k = Math.min(p.length - 1, Math.floor((no || p.length) / 2)); return { r: `${no || 2 * k + 1} ${minu(n)}`, p: p[k] }; }); };
const adresseA = ([x, y]) => { let m = 1e9, r = ""; for (const [n, p] of RUESN) p.forEach(([a, b], i) => { const d = Math.hypot(a - x, b - y); if (d < m) { m = d; r = `${2 * i + 1} ${minu(n)}`; } }); return r; };
const metresA = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 14, distanceA = (p) => { const m = metresA(p, MOI); return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`; };
// Le plan d'un endroit : le repère reste au milieu, c'est la carte que l'on déplace dessous. Sans adresse, « Placer sur la carte » pose le repère.
// Un petit déplacement garde l'adresse écrite (une entrée, un portail) ; au-delà de 60 m, l'adresse suit le repère. Le cercle est à l'échelle ; la carte recule quand il grandit.
const ZOOMS = { 50: 4.4, 100: 2.9, 200: 1.5 }, PAS_PLAN = 4;
const placeAdr = (x) => { const z = $(".placea", x.el), m = $(".pmonde", z), pin = $(".repere", z), rond = $(".p50", z), champ = $("[name=lieur]", x.el); let base = x.lieuP;
  const K = () => ZOOMS[x.lieuM] * z.clientHeight / 250, pose = (anime) => { const c = x.lieuP || MOI, k = K(), t = anime && !fige() ? `${T3}ms ${VITE}` : "0s"; z.classList.toggle("sans", !x.lieuP); m.style.transition = `transform ${t}`; rond.style.transition = `scale ${t}`; m.style.transform = `translate(${z.clientWidth / 2 - c[0] * k}px,${z.clientHeight * .44 - c[1] * k}px) scale(${k / 4.4})`; rond.style.scale = x.lieuM / PAS_PLAN * k / 100; };
  const va = (p) => { x.lieuP = [Math.max(6, Math.min(384, p[0])), Math.max(40, Math.min(800, p[1]))]; if (!base || Math.hypot(base[0] - x.lieuP[0], base[1] - x.lieuP[1]) * PAS_PLAN > 60) { base = x.lieuP; champ.value = x.lieuR = adresseA(x.lieuP); } pin.setAttribute("aria-valuetext", champ.value); SAISIE.lieun(x); };
  x.poseA = (neuf) => { if (neuf) base = x.lieuP; pose(true); };
  x.placeici = () => { va([...MOI]); pose(true); if (!fige()) $("svg", pin).animate([{ translate: "0 -26px", opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: T3, easing: VITE }); };
  z.onpointerdown = (e0) => { if (!x.lieuP) return; e0.preventDefault(); document.activeElement?.blur(); const k = x.el.offsetWidth / x.el.getBoundingClientRect().width / K(), d0 = [...x.lieuP]; pin.classList.add("prise1");
    suis(e0, (e) => { va([d0[0] - (e.clientX - e0.clientX) * k, d0[1] - (e.clientY - e0.clientY) * k]); pose(); }, () => pin.classList.remove("prise1")); };
  pin.onkeydown = (e) => { const v = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]; if (!v || !x.lieuP) return; e.preventDefault(); va([x.lieuP[0] + v[0], x.lieuP[1] + v[1]]); pose(true); };
  requestAnimationFrame(() => pose()); };
// Une icône par endroit connu ; sinon le repère.
const NOMSL = [["house", "Maison"], ["briefcase", "Travail"], ["notebook", "École"], ["heart", "Chez mamie"]], iconeLieu = (n) => /coll[èe]ge|lyc[ée]e|[ée]cole/i.test(n) ? "notebook" : NOMSL.find(([, t]) => t === n)?.[0] || "map-pin";
// L'adresse d'un proche, la même sur la grande carte et dans sa fiche : où, dans quelle ville, à quelle distance, depuis quand.
const adrProche = (k) => `<span class="adrx"><i>${ic("map-pin")}</i><span><b>${ADR[k] || "Adresse inconnue"}</b><small>${VILLE}</small></span><span class="adrd"><b>${ou(k)[3]}</b><small>${ou(k)[2]}</small></span></span>`;
// La Carte ne montre que les groupes : une position partagée à deux se voit dans la discussion et sur la fiche du contact.
// Une ligne : la photo ouvre la fiche, le nom mène sur la carte, l'interrupteur dit si la personne voit ma position.
const mevoit = (k) => `<button role="switch" aria-checked="${!!(directs.get(k) & 1)}" aria-label="${NOMS[k]} voit ma position" data-a="posbascule" data-k="${k}"><i class="int"></i></button>`;
const ligneProche = (k) => `<div class="lpr"><button data-a="proche" data-k="${k}" aria-label="Fiche de ${NOMS[k]}">${av(k)}</button><button data-a="procheici" data-k="${k}"><span>${NOMS[k]}${peutChercher(k) ? `<i class="peut" role="img" aria-label="Recherche d'urgence activée">${ic("shield-check!")}</i>` : ""}<em>${ETEINTS[k] ? `${ic("moon")}Éteint, ${ou(k)[2]}` : ou(k)[2]}</em><small>${ADR[k]}</small></span></button>${mevoit(k)}</div>`;
const ligneMevoit = (k) => `<div class="lpr"><button data-a="proche" data-k="${k}" aria-label="Fiche de ${NOMS[k]}">${av(k)}</button><button data-a="proche" data-k="${k}"><span>${NOMS[k]}<small>${VEILLEURS.has(k) ? "Jusqu'à la fin du rendez-vous sûr" : "Position masquée"}</small></span></button>${mevoit(k)}</div>`;
const glissable = (k, sous, a, d = "") => `<div class="idg pr"><div class="idp"><button data-a="proche" data-k="${k}">${av(k)}<span>${NOMS[k]}${sous ? `<small>${sous}</small>` : ""}</span></button><div class="ida">${glisseSup(a, `data-k="${k}" ${d}`)}</div></div></div>`;
const glisseFeuille = (x) => { const g = $(".feuille .gr", x.el); g?.addEventListener("pointerdown", (e) => glisseId(x, e)); g?.addEventListener("focusin", (e) => { const a = e.target.closest(".ida"); if (a) idouvre(a.closest(".idg"), true); }); };
ECRANS.famille = () => { if (cercle < 0 && !revele) cercle = 0; const c = C(), l = surCarte(), vu = vus(voitMoi()), u = vus(c.cherchent);
  return page("Carte", `<div class="filtres cercles" role="tablist">${CERCLES.map((z, i) => `<button role="tab" aria-selected="${i === cercle}" data-a="cercle" data-i="${i}">${esc(z.n)}</button>`).join("")}${revele && caches.size ? `<button role="tab" class="cachc" aria-selected="${cercle < 0}" data-a="cercle" data-i="-1">${ic("eye-slash")}Cachées</button>` : ""}${CERCLES.length < CERCLES_MAX && !c.cache ? `<button data-a="ajouteproche" aria-label="Ajouter un contact">${ic("plus")}</button>` : ""}</div>${c.cache ? `${l.length ? `<button class="minicarte haute" data-a="cartefamille" aria-label="Agrandir la carte">${PLAN}${pinsFamille()}</button>` : ""}
  ${c.m.length ? `<h3 class="titreg mevoit">Partages cachés<span>Me voit</span></h3>${gr(...c.m.map((k) => l.includes(k) ? ligneProche(k) : ligneMevoit(k)))}` : `<div class="dessinf">${duo2("map-pin")}<p>Aucune position partagée avec une personne cachée.</p></div>`}${gr(rg("eye-slash", "Masquer", "", "refermec"))}` : `
  <button class="minicarte haute" data-a="cartefamille" aria-label="Agrandir la carte">${PLAN}${pinsFamille()}</button>
  ${secours ? gr(`<div class="aider">${ic("lifebuoy")}<span>Position envoyée à la famille</span><button class="sos envoye" data-a="finaide">Je vais bien</button></div>`) : `<button class="aideg" aria-label="Appel à l'aide à la famille : glisser, ou maintenir Entrée"><i>${ic("lifebuoy")}</i><span>Glisser pour appeler à l'aide</span></button>`}
  ${RETOUR ? carteRetour() : gr(rg("house", "Je rentre", "Arrivée ou retard signalés", "rentre"))}
  <h3 class="titreg mevoit">Membres${l.length ? "<span>Me voit</span>" : ""}</h3>
  ${l.length ? gr(...l.map(ligneProche), ...membres().filter((k) => !l.includes(k)).map(ligneMevoit)) : `<div class="dessinf famv">${duo2("users-three")}<p>Chacun accepte avant d'apparaître ici.</p><button class="gros" data-a="ajouteproche">Ajouter un contact</button></div>`}
  ${section(`Pour ${esc(c.n)}`, inter("path", `Mon trajet, 72 h<small>${c.m.some((k) => vu.includes(k)) ? c.trajet ? "Visible par ceux qui voient ma position" : "Personne ne voit où je suis passé" : "Partage de position requis"}</small>`, "ctrajet", c.trajet, c.m.some((k) => vu.includes(k)) ? "" : "disabled"), rg("bell", "Dire quand j'arrive", [...c.lieux].map((z) => esc(z[0])).join(", ") || "Jamais", "arrivees"), rg("binoculars", "Recherche d'urgence", u.length ? noms(u) : "Personne", "quicherche"), rg("users", "Membres", membres().length, "cerclemod"))}
  ${gr(rg("floppy-disk", "Trajets enregistrés", ENREG.length || "Aucun", "trajetsgardes"))}`}`); };
// Glisser jusqu'au bout : ni un appui par erreur, ni une question à lire en plein danger. Au clavier : maintenir Entrée.
window.tientSos = (x) => {
  const b = $(".aideg", x.el); if (!b) return; let x0 = null, part = 0, t; const va = (n) => { part = Math.max(0, Math.min(1, n)); b.style.setProperty("--p", part); }, appelle = () => { secours = true; cercle = 0; navigator.vibrate?.(80); x.va("famille"); };
  const lache = () => { clearTimeout(t); if (x0 !== null && part > .92) { x0 = null; return appelle(); } x0 = null; b.classList.remove("tenu"); va(0); };
  b.onpointerdown = (e) => { if (!e.target.closest("i")) return; x0 = e.clientX; b.setPointerCapture(e.pointerId); b.classList.add("tenu"); }; b.onpointermove = (e) => { if (x0 !== null) va((e.clientX - x0) / (b.clientWidth - 60)); };
  b.onpointerup = lache; b.onpointercancel = () => { part = 0; lache(); }; b.onkeyup = b.onblur = lache; b.oncontextmenu = (e) => e.preventDefault(); b.onkeydown = (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); va(1); t = setTimeout(appelle, 1500); } };
};
// Je rentre : un seul trajet, pour cette fois. Les téléphones des proches connaissent l'heure dès le départ ; ils signalent donc le retard même si le mien
// est éteint. « Dire quand j'arrive » reste le réglage permanent ; une arrivée annoncée ici n'y est pas redite. e : 0 en route, 1 heure passée, 2 retard signalé.
let RETOUR = null; const MARGE = 10, pointLieu = ([, r, p]) => p || chercheAdr(r)[0]?.p || MOI, ALLURES = [["À pied", "person-simple-walk", 70], ["En voiture", "car", 350]];
// L'heure est calculée ici : Plans, Google Maps et Waze ne donnent pas la leur aux autres apps.
const dureeVers = (l, a) => { const p = pointLieu(l); return Math.max(5, Math.ceil(Math.hypot(p[0] - MOI[0], p[1] - MOI[1]) * PAS_PLAN / ALLURES[a][2] / 5) * 5); };
const NAVS = [["Plans", "#2F9E5B", "map-trifold"], ["Google Maps", "#2F6FEB", "map-pin!"], ["Waze", "#0E8FB3", "navigation-arrow!"]];
const carteRetour = () => { const { l, t, q, e } = RETOUR, v = vus(q); return `<div class="retour ${e ? "enretard" : ""}"><header>${ic(iconeLieu(l[0]))}<b>${esc(l[0])}</b><span class="rangv">${v.slice(0, 3).map((k) => av(k)).join("")}</span><button data-a="rentreannule" aria-label="Annuler le trajet">${ic("x")}</button></header><div class="rh"><button data-a="rentreavance" tabindex="-1"><small>${["Arrivée prévue", "Proches prévenus à", "Retard signalé à"][e]}</small><time>${heure(e ? t + MARGE * 6e4 : t)}</time></button><button class="plust" data-a="rentreplus">+ 10 min</button></div><button class="iti" data-a="rentreiti">${ic("navigation-arrow")}Itinéraire</button>${e < 2 ? tempo("J'y suis", "rentrefin", e ? t + MARGE * 6e4 : t, e ? MARGE * 60 : Math.max(60, Math.round((t - RETOUR.de) / 1000))) : gros("J'y suis", "rentrefin")}</div>`; };
// Chez chaque proche : une seule ligne, remplacée à chaque étape.
const ditRetour = (x, t, s) => RETOUR.q.forEach((k) => { const f = x.filDe(k); $("[data-retour]", f)?.remove(); f.insertAdjacentHTML("beforeend", evt(iconeLieu(RETOUR.l[0]), t, s).replace("<div", "<div data-retour")); });
const montreRetour = (x) => { if (x.nom === "famille" && !$(".feuille,.vision", x.el)) relit(x); decompte(); };
const otebandeR = (x) => { const b = $(".rapb.rtr", x.el); if (!b) return; b.classList.add("part"); setTimeout(() => b.remove(), 300); };
const battreRetour = () => { if (!RETOUR) return; const { x, t, e, l, q } = RETOUR, d = Date.now() - t;
  if (!e && d >= 0) { RETOUR.e = 1; if (SW.vibre[2]) navigator.vibrate?.([180, 90, 180]); x.el.insertAdjacentHTML("beforeend", `<div class="rapb rtr" role="alert"><button data-va="famille"><i>${ic("bell-ringing!")}</i><span><b>Arrivée à bon port ?</b><small>Encore <em data-rebours="${t + MARGE * 6e4}"></em></small></span></button><button data-a="rentrefin">J'y suis</button></div>`); montreRetour(x); }
  else if (e === 1 && d >= MARGE * 6e4) { RETOUR.e = 2; otebandeR(x); ditRetour(x, "Retard signalé", `${esc(l[0])}, prévu à ${heure(t)}`); montreRetour(x); if (vus(q).length) x.dit(`Retard signalé à ${noms(vus(q))}`, 0, 0, "bell"); } };
setInterval(battreRetour, 1000);
const partageAvec = (x, l) => { l.forEach((k) => directs.set(k, (directs.get(k) || 0) | 1)); relit(x); x.dit(`${noms(l)} ${l.length > 1 ? "voient" : "voit"} votre position`, 0, 0, "map-pin"); };
Object.assign(ACT, {
  cercle(x, b) { cercle = +b.dataset.i; relit(x); },
  cercleneuf(x) { x.feuille(`<h2>Créer un groupe</h2><p class="aide">Chaque personne accepte ou refuse.</p><div class="champl"><input data-s="nliste" value="" placeholder="Nom : amis, collègues…" aria-label="Nom du groupe" maxlength="20" autocomplete="off"></div><div class="nvqui" role="group" aria-label="Personnes">${CONTACTS.filter((k) => !partis.has(k) && !caches.has(k)).map((k) => `<button role="checkbox" aria-checked="false" data-a="cochel" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${NOMS[k]}</span></button>`).join("")}</div>${gros("Créer", "cercleok", "listeok", "disabled")}`); },
  cercleok(x) { const m = cochees(x).slice(0, PROCHES_MAX); m.forEach((k) => PROCHES.has(k) || PROCHES.set(k, ["Pas encore accepté"])); cercle = CERCLES.push(cercleNeuf($("[data-s=nliste]", x.el).value.trim(), m)) - 1; x.ferme(); relit(x); },
  cerclemod(x) { const c = C(); x.feuille(`<h2>${esc(c.n)}</h2><div class="champl"><input data-s="nliste" value="${esc(c.n)}" aria-label="Nom du groupe" maxlength="20" autocomplete="off"></div>${gr(...membres().map((k) => glissable(k, PROCHES.get(k)[0] || (PROCHES.get(k)[1] ? "" : "Position non partagée"), "retireproche")), c.m.length < PROCHES_MAX ? rg("user-plus", "Ajouter", "", "ajouteproche") : "")}${gros("Enregistrer", "cerclenom", "listeok")}${cercle ? `<button class="ligne d" data-a="cerclesup"><span>Supprimer ce groupe</span></button>` : ""}`); glisseFeuille(x); },
  cerclenom(x) { C().n = $("[data-s=nliste]", x.el).value.trim() || C().n; x.ferme(); relit(x); },
  cerclesup(x) { const i = cercle, [c] = CERCLES.splice(i, 1); cercle = 0; x.defais = () => CERCLES.splice(i, 0, c); x.ferme(); relit(x); x.dit(`${esc(c.n)} n'a plus accès à la position`, true); },
  // Ma position : tout se règle dans la liste de la page, une personne à la fois, quel que soit le groupe.
  posbascule(x, b) { directs.get(b.dataset.k) & 1 ? ACT.posstop(x, b) : partageAvec(x, [b.dataset.k]); },
  posfin(x, b) { const k = b.dataset.k; COURTS.get(k)?.fin(); if (directs.get(k) & 1) return ACT.posstop(x, b); relit(x); x.dit(`${NOMS[k]} ne voit plus votre position`, 0, 0, "map-pin"); },
  posstop(x, b) { const k = b.dataset.k, d = directs.get(k); partage(x, k, d & 2); x.defais = () => directs.set(k, d); relit(x); x.dit(`${NOMS[k]} ne voit plus votre position`, true); },
  rentre(x) {
    x.versRentre = false;
    const l = LIEUX[x.rlieu] ? x.rlieu : 0, libres = [...new Set([...membres(), ...CONTACTS])].filter((k) => !partis.has(k) && !caches.has(k)); x.rlieu = l; x.allure = 0; x.rmin = LIEUX[l] ? dureeVers(LIEUX[l], 0) : 20; x.rde = Math.ceil(Date.now() / 3e5) * 3e5;
    x.feuille(`<h2>Je rentre${PI}</h2>${dits([["house", "Arrivée signalée seule,", "sans rien toucher"], ["bell", `${MARGE} minutes de retard :`, "les proches sont prévenus"], ["device-mobile", "Téléphone éteint :", "ils le sont quand même"]])}<div class="lnoms" role="radiogroup" aria-label="Destination">${LIEUX.map(([n], i) => `<button role="radio" aria-checked="${i === l}" data-a="rlieu" data-i="${i}">${ic(iconeLieu(n))}${esc(n)}</button>`).join("")}<button data-a="rlieuneuf">${ic("plus")}Ajouter</button></div>${seg(ALLURES.map(([t, i]) => ic(i) + t), 0, "rallure")}<div class="rheure"><button data-a="rmin" data-n="-5" aria-label="5 minutes plus tôt">−5</button><span role="status"><small>Arrivée prévue</small><time>${heure(x.rde + x.rmin * 6e4)}</time></span><button data-a="rmin" data-n="5" aria-label="5 minutes plus tard">+5</button></div><p class="etiq">Qui est prévenu ?</p><div class="nvqui" role="group" aria-label="Proches">${libres.map((k) => `<button role="checkbox" aria-checked="${membres().includes(k)}" data-a="rproche" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${NOMS[k]}</span></button>`).join("")}</div>${gros("Commencer", "rentrego")}`); ACT.rproche(x);
  },
  rlieu(x, b) { x.coche(b); x.rlieu = +b.dataset.i; x.rmin = dureeVers(LIEUX[x.rlieu], x.allure); ACT.rmin(x, { dataset: { n: 0 } }); },
  rallure(x, b) { ACT.segm(x, b); x.allure = +b.dataset.i; if (LIEUX[x.rlieu]) x.rmin = dureeVers(LIEUX[x.rlieu], x.allure); ACT.rmin(x, { dataset: { n: 0 } }); },
  // L'app de navigation prend le trajet, à l'écran de la voiture aussi ; Shhgone garde l'arrivée : entrer dans le lieu suffit (dans la maquette, après 6 secondes).
  rentreiti(x) { x.feuille(`<h2>Itinéraire vers ${esc(RETOUR.l[0])}</h2>${gr(...NAVS.map(([n, c, i], j) => `<button data-a="rentrenav" data-i="${j}"><i class="navi" style="--c:${c}">${ic(i)}</i><span>${n}</span>${ic("caret-right")}</button>`))}<p class="aide">L'app choisie reçoit l'adresse. Elle s'affiche aussi sur l'écran de la voiture.</p>`); },
  rentrenav(x, b) { const r = RETOUR; x.ferme(); x.dit(`Itinéraire ouvert dans ${NAVS[b.dataset.i][0]}`, 0, 0, "navigation-arrow"); setTimeout(() => RETOUR === r && ACT.rentrefin(x), 6000); },
  rlieuneuf(x) { x.versRentre = true; ACT.lieumod(x, { dataset: {} }); },
  rmin(x, b) { x.rmin = Math.max(5, Math.min(720, x.rmin + +b.dataset.n)); $(".rheure time", x.el).textContent = heure(x.rde + x.rmin * 6e4); },
  rproche(x, b) { b?.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); $("[data-a=rentrego]", x.el).disabled = !LIEUX.length || !$("[data-a=rproche][aria-checked=true]", x.el); },
  rentrego(x) { RETOUR = { x, l: LIEUX[x.rlieu], t: x.rde + x.rmin * 6e4, de: Date.now(), q: $$("[data-a=rproche][aria-checked=true]", x.el).map((b) => b.dataset.k), e: 0 }; x.ferme(); ditRetour(x, "Retour annoncé", `${esc(RETOUR.l[0])}, vers ${heure(RETOUR.t)}`); montreRetour(x); x.dit(`Retour annoncé à ${noms(RETOUR.q)}`, 0, 0, "house"); },
  rentreplus(x) { RETOUR.t = Math.max(RETOUR.t, Date.now()) + 6e5; RETOUR.de = Date.now(); RETOUR.e = 0; otebandeR(x); ditRetour(x, "Retour annoncé", `${esc(RETOUR.l[0])}, vers ${heure(RETOUR.t)}`); montreRetour(x); },
  rentrefin(x) { const l = vus(RETOUR.q); otebandeR(x); ditRetour(x, "Arrivée signalée", `${esc(RETOUR.l[0])}, ${heure(Date.now())}`); RETOUR = null; montreRetour(x); x.dit(l.length ? `Arrivée signalée à ${noms(l)}` : "Arrivée signalée", 0, 0, "check"); },
  rentreannule(x) { otebandeR(x); ditRetour(x, "Retour annulé", esc(RETOUR.l[0])); RETOUR = null; montreRetour(x); x.dit("Retour annulé, proches prévenus", 0, 0, "x"); },
  // Maquette seulement : toucher l'heure passe à l'étape suivante, sans attendre.
  rentreavance() { if (RETOUR.e < 2) { RETOUR.t = Date.now() - RETOUR.e * MARGE * 6e4; battreRetour(); } },
  ctrajet(x) { C().trajet = !C().trajet; relit(x); },
  // En danger : ce qui se passe, en trois temps, puis à qui je l'accorde, puis un essai pour le voir de ses yeux.
  quicherche(x) { const u = C().cherchent; x.feuille(`<h2>Recherche d'urgence</h2><ol class="etapesu"><li><i>${ic("bell")}</i><span>Choisir une personne de confiance. L'accord vaut dans les deux sens, une fois accepté.</span></li><li><i>${ic("binoculars")}</i><span>En cas de danger ou sans réponse, l'un ouvre la fiche de l'autre et touche <b>Localiser</b>.</span></li><li><i>${ic("map-pin")}</i><span>La position est suivie en direct, 1 h au plus. La personne suivie est informée à la fin.</span></li></ol>${gr(...proches().map((k) => `<button role="switch" aria-checked="${u.has(k)}" data-a="cherchelui" data-k="${k}">${av(k)}<span>${NOMS[k]}<small>${etatUrg(k)}</small></span><i class="int"></i></button>`))}<p class="aide">Cet accord donne aussi accès à la position et au trajet de 72 h.</p><button class="ligne" data-a="chercheessai" ${u.size ? "" : "disabled"}>${ic("play!")}<span>Voir ce qu'elle verra</span>${ic("caret-right")}</button>${gros("Terminé", "arriveesok")}`); },
  cherchelui(x, b) {
    const k = b.dataset.k, oui = !URGENCE.delete(k), voit = () => { const l = $(`[data-a=cherchelui][data-k="${k}"]`, x.el); if (!l) return; l.setAttribute("aria-checked", URGENCE.has(k)); $("small", l).textContent = etatUrg(k); const e = $("[data-a=chercheessai]", x.el); if (e) e.disabled = !URGENCE.size; if (!$(".etapesu", x.el) && $(".feuille", x.el) && !ATTENTE.has(k)) ACT.urgence(x, b); };
    ATTENTE.delete(k); if (oui) { URGENCE.add(k); ATTENTE.add(k); x.dit(`Demande envoyée à ${NOMS[k]}`, 0, 0, "bell"); x.plus(() => { if (!ATTENTE.delete(k)) return; x.filDe(k).insertAdjacentHTML("beforeend", evt("binoculars", "Recherche d'urgence activée", `Avec ${NOMS[k]}, dans les deux sens`, { k })); x.dit(`${NOMS[k]} a accepté`, 0, 0, "check"); voit(); }, 2500); } voit();
  },
  chercheessai(x) { x.ferme(); ACT.rechercheoui(x, { dataset: { k: "moi" } }); const n = NOMS[vus(C().cherchent)[0]]; $(".vision", x.el).insertAdjacentHTML("beforeend", `<p class="titrecarte verre">Essai<small>Ce que ${n} verra</small></p>`); },
  recherche(x, b) { const k = b.dataset.k; x.trajetJoue?.(false); x.feuille(`<h2>Localiser ${NOMS[k]} ?</h2><dl><dd>En cas de danger uniquement. Position reçue toutes les 2 secondes, pendant 1 h.</dd><dd>${NOMS[k]} a donné son accord. Aucune alerte ne s'affiche sur son téléphone pendant la recherche ; ${NOMS[k]} en est informé à la fin.</dd></dl><div class="deux"><button class="p" data-a="rechercheoui" data-k="${k}">Localiser</button><button data-a="ferme">Annuler</button></div>`); },
  // En recherche : tout à la seconde. Même carte, même panneau que le trajet, sans la lecture.
  rechercheoui(x, b) {
    const k = b.dataset.k, r = VOIES.route(VOIES.pres(248, 374), VOIES.pres(ou(k)[0], ou(k)[1])), n = r.length - 1; let s = 0, d = 18 * 3600 + 6 * 60 + 12, cap = 0; x.trajetJoue?.(false); x.ferme(); $$(".vision", x.el).forEach((v) => v.remove());
    carte(x, `<svg class="trait suite" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice"><path/></svg><span class="pin suivi vivant" data-k="${k}" style="--t0:${TEINTE[k]}"><i class="prec"></i><i class="cap"></i><span class="ptp">${av(k)}<i class="mdp">${ic("person-simple-walk")}</i></span></span>`, `<div class="piedtrajet verre pcherche"><div class="tq"><span><b></b><small class="tqh"></small></span><button class="tqe" data-a="infocherche">${reseauChip(["4G", 3])}${pileBat([41, 0])}</button></div><p class="rcv"><i></i><span></span><em class="finr">${ic("hourglass-medium!")}<small></small></em></p><div class="tqb">${k === "moi" ? gros("Fini", "cherchefin", "", `data-k="moi"`) : `${gros("Y aller", "chercheva", "", `data-k="${k}"`)}<button class="bt" data-a="cherchefin" data-k="${k}">Arrêter</button>`}</div></div>`);
    const m = $(".monde", x.el), pin = $(".suivi", m), e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844), p = $(".pcherche", x.el), deux = (v) => String(v).padStart(2, "0"); x.cherche = k;
    const tic = () => { if (!pin.isConnected) return; const i = Math.min(n, Math.floor(s / 2)), q = r[i], z = r[Math.min(n, i + 3)], bouge = i < n, pr = bouge ? 5 + s % 3 : 12; if (bouge) cap = Math.atan2(z[0] - q[0], q[1] - z[1]) * 180 / Math.PI;
      pin.style.transform = `translate(${(q[0] - 195) * e + m.offsetWidth / 2}px,${(q[1] - 422) * e + m.offsetHeight / 2}px)`; pin.style.setProperty("--cap", cap + "deg"); pin.style.setProperty("--r", pr); $(".suite path", m).setAttribute("d", trajetD(r.slice(0, i + 1)));
      const h = d + s, r1 = 3600 - s; $("b", p).textContent = `${deux(h / 3600 | 0)}:${deux((h / 60 | 0) % 60)}:${deux(h % 60)} · ${rueA(q[0], q[1])}`; $(".tqh", p).textContent = bouge ? `À pied · 5 km/h · à ${pr} m près` : `Sur place · à ${pr} m près`; $(".rcv span", p).textContent = `Reçu il y a ${s % 2 + 1} s`; $(".rcv small", p).textContent = `Fin dans ${rebours(r1)}`;
      if (s % 4 === 0) x.vers(q[0], q[1] + 20); s++; setTimeout(tic, 1000); }; tic();
  },
  infocherche(x) { x.feuille(`<h2>Mode recherche</h2><dl><dt>En haut à droite</dt><dd>Réseau et batterie de son téléphone. Les barres sont celles mesurées par ce téléphone. Gris : valeur non fournie.</dd><dt>Précision</dt><dd>Le cercle autour de la photo : la personne est quelque part dedans. En général quelques mètres dehors, plus dans un bâtiment.</dd><dt>Batterie</dt><dd>La recherche consomme davantage : arrêt automatique après 1 h, ralentie sous 15 %.</dd><dt>Dernier signe</dt><dd>Si son téléphone s'éteint, l'heure, l'endroit et la batterie restent affichés.</dd></dl>`); },
  cherchefin(x, b) { x.cherche = null; ACT.fermevision(x); if (b.dataset.k === "moi") return ACT.quicherche(x); x.dit(`Recherche finie. ${NOMS[b.dataset.k]} en est prévenu.`, 0, 0, "cible"); },
  chercheva(x, b) { const k = b.dataset.k, m = $(".monde", x.el); $(".pcherche", x.el).remove(); $(".suivi", m).remove(); $(".suite", m).remove(); m.insertAdjacentHTML("beforeend", pointeur(k, "vivant")); poseSur(m, $(`.pin[data-k="${k}"]`, m), surPlace(ou(k)[0], ou(k)[1])); $(".gcarte", x.el).insertAdjacentHTML("afterend", panneau(k)); ACT.yaller(x, { dataset: { k } }); },
  // Les 30 derniers mètres : la force du Bluetooth dit seulement si je me rapproche. La photo glisse vers le centre.
  toutpres(x, k) {
    $(".adresse", x.el)?.remove(); $(".trait", x.el)?.remove(); $(".gcarte", x.el).insertAdjacentHTML("afterend", `<div class="piedtrajet verre pres"><b class="pm"></b><p class="pd" role="status"></p><div class="visee"><i></i><span>${av(k)}</span></div><div class="tqb"><button class="bt" data-a="infopres">Fonctionnement</button><button class="bt" data-a="cherchefin" data-k="${k}">Arrêter</button></div></div>`);
    const p = $(".pres", x.el), cote = $(".visee span", p); let d = 28;
    const tic = () => { if (!p.isConnected) return; const recule = d > 14 && d < 18 && !p.dataset.r; p.classList.toggle("face", d <= 4); $(".pm", p).textContent = d <= 4 ? "Tout près" : d <= 14 ? "Proche" : "Pas loin"; $(".pd", p).textContent = d <= 4 ? `À proximité immédiate` : recule ? "Distance en hausse" : "Distance en baisse"; cote.style.setProperty("--a", -d / 28);
      if (d <= 4) return; if (recule) { p.dataset.r = 1; d += 5; } else d -= 2; setTimeout(tic, 700); }; tic();
  },
  infopres(x) { x.feuille(`<h2>Les derniers mètres</h2>${dits([["bluetooth", "Plus près ou plus loin,", "sans direction ni mesure"], ["person-simple-walk", "Avancer de quelques pas", "pour voir si ça change"]], "")}`); },
  // En grand : les photos choisissent la personne, la carte y va, et ce qu'on peut faire est dessous.
  cartefamille(x) {
    const l = surCarte();
    carte(x, pinsFamille(), `<div class="piedcercle verre suivip"><div class="quic" role="tablist">${l.map((k) => `<button role="tab" data-a="centre" data-k="${k}" aria-selected="false">${av(k)}<span>${NOMS[k]}</span></button>`).join("")}</div>${l.length ? `<div class="detp"></div>` : "<p>Personne ne partage sa position ici</p>"}</div>`); const m = $(".monde", x.el); $$(".pin", m).forEach((p) => poseSur(m, p, lieuDe(p.dataset.k)));
    if (l.length) ACT.centre(x, { dataset: { k: l[0] } });
  },
  centre(x, b) {
    const k = b.dataset.k, d = $(".detp", x.el), voit = !!PROCHES.get(k)?.[1]; if (voit || !d) x.vers(ou(k)[0], ou(k)[1] + (d ? 60 : 0)); if (!d) return;
    $$(".quic button", x.el).forEach((q) => q.setAttribute("aria-selected", q.dataset.k === k)); $$(".gcarte .pin", x.el).forEach((p) => p.classList.toggle("choisi", p.dataset.k === k));
    d.innerHTML = `<button class="fdp" data-a="proche" data-k="${k}" aria-label="Fiche de ${NOMS[k]}">${adrProche(k)}${ETEINTS[k] ? `<small class="eteint">${ic("moon")}Dernier point avant extinction, batterie à ${ETEINTS[k][1]} %</small>` : ""}</button><div>${aTrajet(k) ? `<button data-a="trajet" data-k="${k}">${ic("path")}Trajet</button>` : ""}<button class="p" data-a="vaproche" data-k="${k}">${ic("navigation-arrow")}Y aller</button></div>`;
  },
  vaproche(x, b) { $(".suivip", x.el).insertAdjacentHTML("beforebegin", panneau(b.dataset.k)); ACT.yaller(x, b); },
  arrivees(x) { x.versRentre = false; x.feuille(`<h2>Dire quand j'arrive</h2>${gr(...LIEUX.map((l, i) => [...l, i, C().lieux.has(l)]).map(([n, r, , l, i, on]) => `<div class="lieu"><button data-a="lieumod" data-i="${i}">${ic(iconeLieu(n))}<span>${esc(n)}<small>${esc(r)}${l > 50 ? ` · ${l} m` : ""}</small></span></button><button role="switch" aria-checked="${!!on}" aria-label="Prévenir à l'arrivée : ${esc(n)}" data-a="lieu" data-i="${i}"><i class="int"></i></button></div>`), `<button data-a="lieumod">${ic("plus")}<span>Ajouter un endroit</span></button>`)}${gros("Terminé", "arriveesok")}`); },
  lieu(x, b) { const l = LIEUX[b.dataset.i], s = C().lieux; if (!s.delete(l)) s.add(l); b.setAttribute("aria-checked", s.has(l)); },
  // Un endroit : le nom, l'adresse, puis le plan. Taper propose les adresses trouvées ; en choisir une pose le repère, que l'on tire jusqu'à la bonne porte.
  lieumod(x, b) { const i = b.dataset.i, [n, r, p] = LIEUX[i] || ["", ""]; x.lieuP = r ? p || chercheAdr(r)[0]?.p || MOI : null; x.lieuR = r; x.lieuM = LIEUX[i]?.[3] || 50;
    x.feuille(`<h2>${i ? "Modifier l'endroit" : "Nouvel endroit"}</h2><div class="lchamps"><label>${ic("pencil-simple")}<span>Nom</span><input data-s="lieun" name="lieun" value="${esc(n)}" placeholder="Maison" maxlength="30" autocomplete="off"></label><label>${ic("map-pin")}<span>Adresse</span><input data-s="lieur" name="lieur" value="${esc(r)}" placeholder="Numéro et rue" maxlength="120" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="adrs"></label><div id="adrs" class="adrs" role="listbox" aria-label="Adresses trouvées"></div></div>${n ? "" : `<div class="lnoms" role="group" aria-label="Noms proposés">${NOMSL.map(([z, t]) => `<button data-a="lieunom" data-n="${t}">${ic(z)}${t}</button>`).join("")}</div>`}<div class="placea"><div class="pmonde">${PLAN}</div><i class="p50"></i><button class="placeici" data-a="placeici">${ic("map-pin")}Placer sur la carte</button><b class="repere" role="slider" tabindex="0" aria-label="Position exacte, à déplacer avec les flèches" aria-valuetext="${esc(r)}"><svg viewBox="0 0 32 42" aria-hidden="true"><path d="M16 1C7.700 1 1 7.700 1 16c0 10.500 11 20 15 25 4-5 15-14.500 15-25C31 7.700 24.300 1 16 1Z"/><circle cx="16" cy="16" r="6"/></svg></b><div class="rayon" role="radiogroup" aria-label="Rayon autour du repère">${RAYONS.map((m) => `<button role="radio" aria-checked="${m === x.lieuM}" data-a="rayon" data-m="${m}">${m} m</button>`).join("")}</div></div>${i ? `<div class="deux"><button class="p" data-a="lieuok" data-i="${i}">Enregistrer</button><button class="supl" data-a="lieusup" data-i="${i}">${ic("trash")}Supprimer</button></div>` : gros("Ajouter", "lieuok", "", "disabled")}`); placeAdr(x); },
  placeici(x) { x.placeici(); },
  rayon(x, b) { x.coche(b); x.lieuM = +b.dataset.m; x.poseA(); },
  lieunom(x, b) { $("[name=lieun]", x.el).value = b.dataset.n; SAISIE.lieun(x); },
  adrchoix(x, b) { const a = x.adrs[b.dataset.i]; x.lieuP = a.p; x.lieuR = a.r; const c = $("[name=lieur]", x.el); c.value = a.r; c.blur(); $(".adrs", x.el).innerHTML = ""; c.setAttribute("aria-expanded", false); x.poseA(true); SAISIE.lieun(x); },
  lieuok(x, b) { const [n, r] = ["lieun", "lieur"].map((s) => $(`[name="${s}"]`, x.el).value.trim()), l = LIEUX[b.dataset.i]; if (!n || !r || !x.lieuP) return $(`[name="${n ? "lieur" : "lieun"}"]`, x.el).focus(); if (l) l.splice(0, 4, n, r, x.lieuP, x.lieuM); else { LIEUX.push([n, r, x.lieuP, x.lieuM]); if (!x.versRentre) C().lieux.add(LIEUX.at(-1)); } if (x.versRentre) { x.versRentre = false; x.rlieu = LIEUX.length - 1; return ACT.rentre(x); } ACT.arrivees(x); },
  lieusup(x, b) { const [l] = LIEUX.splice(b.dataset.i, 1); CERCLES.forEach((c) => c.lieux.delete(l)); ACT.arrivees(x); },
  arriveesok(x) { x.va("famille"); },
  proche(x, b) { const k = b.dataset.k; x.feuille(`${hautFiche(k, PROCHES.get(k)?.[0] ? { sous: `@${compte(k)}, ${PROCHES.get(k)[0].toLowerCase()}` } : {})}${PROCHES.get(k)?.[1] ? `<button class="adrp" data-a="procheici" data-k="${k}" aria-label="Voir sur la carte"><span class="adrm">${PLAN}<i></i></span><span><b>${ADR[k]}</b><small>${VILLE}</small><small>À ${ou(k)[3]}, ${ou(k)[2]}</small></span>${ic("caret-right")}</button>` : ""}${gr(aTrajet(k) ? rg("path", "Revoir son trajet", "Les 72 dernières heures", "trajet", "", `data-k="${k}"`) : "", proches().includes(k) ? rg("binoculars", "Recherche d'urgence", etatUrg(k), "urgence", "", `data-k="${k}"`) : "")}`); },
  // Une seule page : à quoi ça sert, l'accord, et le bouton quand il sert.
  urgence(x, b) { const k = b.dataset.k, on = URGENCE.has(k); x.feuille(`<h2>Recherche d'urgence</h2><p class="aide">En cas de danger, ${NOMS[k]} et moi pouvons suivre en direct la position de l'autre, pendant 1 h au plus. La personne suivie est informée à la fin.</p>${gr(inter("binoculars", `Avec ${NOMS[k]}<small>${etatUrg(k)}</small>`, "cherchelui", on, `data-k="${k}"`))}${JECHERCHE.has(k) ? gros(`Localiser ${NOMS[k]}`, "recherche", "", `data-k="${k}"`) : ""}`); },
  procheici(x, b) { x.ferme(); ACT.cartefamille(x); ACT.centre(x, b); },
  retireproche(x, b) { const k = b.dataset.k, c = C(), avant = c.m, vu = c.cherchent.delete(k); c.m = avant.filter((q) => q !== k); x.defais = () => { c.m = avant; if (vu) c.cherchent.add(k); }; relit(x); x.dit(`${NOMS[k]} n'est plus dans ${esc(c.n)}`, true); },
  ajouteproche(x) { const l = CONTACTS.filter((k) => !C().m.includes(k) && !partis.has(k) && !caches.has(k)), place = PROCHES_MAX - C().m.length;
    x.feuille(`<h2>Ajouter un contact<small>${esc(C().n)}</small></h2><p class="aide">Chaque personne accepte ou refuse.</p>${l.length && place > 0 ? `<div class="nvqui" role="group" aria-label="Contacts">${l.map((k) => `<button role="checkbox" aria-checked="false" data-a="cocheproche" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${NOMS[k]}</span></button>`).join("")}</div>${gros("Envoyer la demande", "demandeproche", "", `data-place="${place}" disabled`)}` : `<p class="vide">${place > 0 ? "Tous les contacts y sont déjà" : `${PROCHES_MAX} personnes au plus`}</p>`}${CERCLES.length < CERCLES_MAX ? `<button class="ligne nvc" data-a="cercleneuf">${ic("plus")}<span>Créer un autre groupe</span></button>` : ""}`); },
  cocheproche(x, b) { const n = $$(".nvqui [aria-checked=true]", x.el).length, on = b.getAttribute("aria-checked") !== "true", g = $("[data-a=demandeproche]", x.el); if (on && n >= +g.dataset.place) return; b.setAttribute("aria-checked", on); const t = n + (on ? 1 : -1); g.disabled = !t; g.textContent = t > 1 ? `Envoyer ${t} demandes` : "Envoyer la demande"; },
  demandeproche(x) { $$(".nvqui [aria-checked=true]", x.el).forEach(({ dataset: { k } }) => { if (!PROCHES.has(k)) PROCHES.set(k, ["Pas encore accepté"]); C().m = [...C().m, k]; }); x.va("famille"); },
  finaide(x) { secours = false; x.va("famille"); },
});

// Trajet des 72 dernières heures d'un proche qui partage sa position : gardé chiffré sur les téléphones, jamais lisible par le serveur,
// effacé après 72 h sauf enregistrement volontaire. Un point : x, y sur le plan, minutes depuis lundi 0 h, mode jusqu'au point suivant.
const MODES = { arret: ["map-pin", "Sur place"], marche: ["person-simple-walk", "À pied"], course: ["person-simple-run", "En courant"], velo: ["bicycle", "À vélo"], voiture: ["car", "En voiture"], train: ["train", "En train, approximatif"] };
// Les adresses que la personne a enregistrées dans « Dire quand j'arrive » : connues, donc vertes, jamais une alerte.
const CONNUS = { papa: { "12 rue des Lilas": "Maison", "Quai du Port": "Travail" }, sarah: { "3 rue du Lac": "Maison", "Lycée": "Lycée" } };
const JOURNEES = { "Lun.": "Lundi", "Mar.": "Mardi", "Mer.": "Mercredi", "Jeu.": "Jeudi", "Ven.": "Vendredi", "Sam.": "Samedi", "Dim.": "Dimanche" };
const T = (j, h, m) => j * 1440 + h * 60 + m, JOURS = ["Lun.", "Mar.", "Mer.", "Jeu."];
const TRAJETS = {
  papa: { bat: [[T(0, 18, 6), 48], [T(0, 23, 0), 31], [T(1, 7, 0), 100], [T(1, 22, 30), 38], [T(2, 7, 0), 100], [T(2, 23, 0), 44], [T(3, 7, 0), 100], [T(3, 18, 6), 41]], coupes: [[T(3, 8, 11), T(3, 8, 17)], [T(3, 16, 59), T(3, 17, 5)]], res: [[T(0, 18, 6), "Wi-Fi"], [T(1, 8, 10), "5G"], [T(1, 8, 22), "4G"], [T(1, 8, 31), "Wi-Fi"], [T(1, 17, 40), "5G"], [T(1, 18, 2), "Wi-Fi"], [T(2, 9, 30), "3G"], [T(2, 9, 46), "4G"], [T(2, 10, 14), "Wi-Fi"], [T(2, 14, 0), "5G"], [T(2, 14, 11), "Wi-Fi"], [T(3, 7, 48), "4G"], [T(3, 8, 0), "3G"], [T(3, 8, 26), "4G"], [T(3, 17, 34), "Wi-Fi"]], lieu: { "248,270": "12 rue des Lilas", "336,430": "Quai du Port", "137,160": "Piscine", "186,350": "Parc des Tilleuls", "338,162": "Gare du Nord", "296,304": "Gare" },
    p: [[248, 270, T(0, 18, 6), "arret"], [248, 270, T(1, 8, 10), "velo"], [248, 374, T(1, 8, 17), "velo"], [337, 371, T(1, 8, 24), "velo"], [336, 430, T(1, 8, 31), "arret"], [336, 430, T(1, 17, 40), "velo"], [337, 371, T(1, 17, 47), "velo"], [248, 374, T(1, 17, 54), "velo"], [248, 270, T(1, 18, 2), "arret"],
      [248, 270, T(2, 9, 30), "marche"], [214, 296, T(2, 9, 37), "course"], [180, 300, T(2, 9, 42), "course"], [186, 350, T(2, 9, 46), "arret", [[184.6, 338], [186, 350], [197, 350.4]]], [186, 350, T(2, 9, 57), "course"], [226, 352, T(2, 10, 3), "course"], [214, 296, T(2, 10, 8), "marche"], [248, 270, T(2, 10, 14), "arret"],
      [248, 270, T(2, 14, 0), "voiture"], [248, 240, T(2, 14, 1), "voiture"], [155, 233, T(2, 14, 5), "voiture"], [157, 160, T(2, 14, 8), "voiture"], [137, 160, T(2, 14, 11), "arret"], [137, 160, T(2, 15, 30), "voiture"], [157, 160, T(2, 15, 33), "voiture"], [155, 233, T(2, 15, 36), "voiture"], [248, 240, T(2, 15, 40), "voiture"], [248, 270, T(2, 15, 41), "arret"],
      [248, 270, T(3, 7, 48), "marche"], [250, 304, T(3, 7, 53), "marche"], [296, 304, T(3, 8, 0), "train"], [338, 162, T(3, 8, 26), "arret"], [338, 162, T(3, 16, 50), "train"], [296, 304, T(3, 17, 16), "arret"], [296, 304, T(3, 17, 22), "marche"], [250, 304, T(3, 17, 29), "marche"], [248, 270, T(3, 17, 34), "arret"], [248, 270, T(3, 18, 6)]] },
  sarah: { bat: [[T(0, 18, 6), 71], [T(1, 7, 0), 100], [T(1, 23, 0), 52], [T(2, 7, 0), 100], [T(3, 18, 6), 23]], coupes: [], res: [[T(0, 18, 6), "Wi-Fi"], [T(1, 7, 45), "5G"], [T(1, 7, 52), "Wi-Fi"], [T(1, 18, 10), "5G"], [T(1, 18, 17), "Wi-Fi"], [T(3, 17, 55), "4G"]], lieu: { "60,440": "3 rue du Lac", "152,374": "Lycée" },
    p: [[60, 440, T(0, 18, 6), "arret"], [60, 440, T(1, 7, 45), "voiture"], [62, 372, T(1, 7, 48), "voiture"], [152, 374, T(1, 7, 52), "arret"], [152, 374, T(1, 18, 10), "voiture"], [62, 372, T(1, 18, 14), "voiture"], [60, 440, T(1, 18, 17), "arret"],
      [60, 440, T(3, 17, 55), "velo"], [64, 516, T(3, 18, 1), "velo"], [109, 511, T(3, 18, 6)]] } };
// Rues : lues par le téléphone sur le plan déjà téléchargé, jamais demandées à un service. Le numéro est estimé d'après la position.
// À un coin, on garde la rue en cours tant que l'autre n'est pas nettement plus proche. Ici : nom, début, fin, premier numéro.
const RUES = [["rue du Lac", 62, 330, 64, 516, 1], ["rue du Pont", 64, 516, 220, 508, 2], ["rue des Écoles", 62, 372, 337, 371, 1], ["rue Pasteur", 337, 371, 336, 430, 38], ["rue des Lilas", 248, 240, 248, 374, 2], ["avenue de la Gare", 248, 304, 296, 304, 4], ["boulevard Nord", 155, 233, 248, 240, 31], ["rue du Marché", 155, 233, 157, 160, 8], ["rue Haute", 128, 160, 157, 160, 5], ["Parc des Tilleuls", 180, 300, 186, 350], ["Parc des Tilleuls", 214, 296, 180, 300], ["Parc des Tilleuls", 186, 350, 226, 352], ["Parc des Tilleuls", 226, 352, 214, 296]];
const rueA = (x, y, deja = "") => { let m = 1e9, r; for (const [nom, a, b, c, d, n0] of RUES) { const l = Math.hypot(c - a, d - b), t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l / l)), e = Math.hypot(x - a - t * (c - a), y - b - t * (d - b)) - (deja.endsWith(nom) ? 6 : 0); if (e < m) { m = e; r = n0 ? `${n0 + 2 * Math.round(t * l / 9)} ${nom}` : nom; } } return r; };
// Le chemin suit les rues (et les rails) ; dans le parc, il coupe à travers. L'heure de chaque point est répartie selon la distance.
Object.values(TRAJETS).forEach((t) => {
  const parc = ([x, y]) => x > 160 && x < 244 && y > 244 && y < 372, gare = (q) => VOIES.pts[VOIES.pres(q[0], q[1], true)].slice(0, 2), lieu = {};
  const place = t.p.map((q, i) => (q[3] === "train" || t.p[i - 1]?.[3] === "train" || t.lieu[q[0] + "," + q[1]]?.startsWith("Gare")) ? gare(q) : parc(q) ? q.slice(0, 2) : surPlace(q[0], q[1]));
  t.p.forEach((q, i) => { const n = t.lieu[q[0] + "," + q[1]]; if (n) lieu[place[i].join(",")] = n; });
  t.p = t.p.flatMap((q, i) => {
    const a = place[i], z = place[i + 1], s = t.p[i + 1]; if (!s || q[3] === "arret") return [[...a, ...q.slice(2)]];
    const train = q[3] === "train", r = parc(a) || parc(z) ? [a, z] : VOIES.route(VOIES.pres(a[0], a[1], train), VOIES.pres(z[0], z[1], train), train).filter((_, w, l) => w % 4 === 0 || w === l.length - 1), n = r.length - 1;
    return n < 1 ? [[...a, ...q.slice(2)]] : r.slice(0, n).map((c, w) => [...(w ? c : a), q[2] + (s[2] - q[2]) * w / n, q[3]]);
  });
  t.lieu = lieu;
});
// Pause courte, longue, très longue : le même quart d'heure est long à pied, banal en voiture. Sous le premier seuil, rien n'est marqué.
// En véhicule : un feu rouge ou une station (moins de 5 min) ne compte pas. Garé puis reparti à pied, la pause finit au premier pas.
const seuils = (mode) => mode === "voiture" || mode === "train" ? [5, 15, 45] : [2, 10, 30];
const gravite = (min, mode) => seuils(mode).filter((s) => min >= s).length;
// Batterie à un moment : entre deux relevés ; en charge quand elle monte.
// Vitesse d'un tronçon, en km/h : mètres d'un pas du plan (le train va bien plus loin que le plan ne le montre).
const metres = (a, z) => Math.hypot(z[0] - a[0], z[1] - a[1]) * (a[3] === "train" ? 210 : 14);
// Précision donnée par le téléphone lui-même : le rayon, en mètres, où la personne se trouve sans doute. Moins bonne dedans et en train.
const PRECIS = { arret: 15, marche: 6, course: 7, velo: 6, voiture: 9, train: 30 }, precisA = (m, i, sans) => sans ? 60 : PRECIS[m] + [0, 2, -1, 3, 1][i % 5];
const batterieA = (l, t) => { const i = Math.max(0, l.findLastIndex((q) => q[0] <= t)), [a, z] = [l[i], l[i + 1] || l[i]]; return [Math.round(a[1] + (z[1] - a[1]) * (z[0] > a[0] ? (t - a[0]) / (z[0] - a[0]) : 0)), z[1] > a[1]]; };
// Pile : le nombre à l'intérieur, la couleur selon le niveau (vert, orange, rouge) ; vert aussi en charge.
const niveauBat = (n, c) => c ? "charge" : n <= 20 ? "bas" : n <= 50 ? "moy" : "haute";
const pileBat = ([n, c]) => `<span class="pilb ${niveauBat(n, c)}" role="img" aria-label="Batterie ${n} %${c ? ", en charge" : ""}"><i style="--f:${n / 100}"><b>${n}</b></i></span>`;
// Réseau capté par le téléphone suivi : son type seulement (Wi-Fi, 5G, 4G, 3G), jamais son nom. La force vient du téléphone lui-même : le niveau de signal sur Android, la qualité de liaison sur iPhone (iOS 26). Non donnée : gris, jamais inventée.
const reseauA = (res, t) => { const q = res.findLast((z) => z[0] <= t) || res[0]; return [q[1], q[2] ?? { "3G": 1, "4G": 2, "5G": 3 }[q[1]] ?? 4]; };
const reseauChip = ([lab, f]) => `<span class="res f${f}" role="img" aria-label="${lab}, ${f ? `${f} barre${f > 1 ? "s" : ""} sur 4` : "force inconnue"}">${lab === "Wi-Fi" ? `<svg viewBox="0 0 22 16" aria-hidden="true"><circle cx="11" cy="13.6" r="1.9"/>${[3.9, 7.4, 10.9].map((r) => `<path d="M${(11 - r * .74).toFixed(1)} ${(13.6 - r * .72).toFixed(1)}A${r + .3} ${r + .3} 0 0 1 ${(11 + r * .74).toFixed(1)} ${(13.6 - r * .72).toFixed(1)}"/>`).join("")}</svg>` : `<svg viewBox="0 0 22 16" aria-hidden="true">${[5, 8.3, 11.6, 15].map((h, i) => `<rect x="${1 + i * 5.3}" y="${15.5 - h}" width="3.9" height="${h}" rx="1.2"/>`).join("")}</svg><b>${lab}</b>`}</span>`;
// Le téléphone de la personne, groupé : nom en haut, réseau et batterie dessous.
const longue = (m) => m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} jour${m >= 2160 ? "s" : ""}`;
const attente = (m) => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`;
// Trajets enregistrés : proche, dates, jours de la semaine.
// Vingt au plus : au-delà, l'app demande lequel supprimer, jamais d'elle-même.
const ENREG_MAX = 20;
const ENREG = [["sarah", "12 au 15 décembre", ["Sam.", "Dim.", "Lun.", "Mar."]]];
const quand = (t, j) => `${j[Math.floor(t / 1440)]} ${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
// Une bulle et sa pointe d'un seul tenant : w, sa demi-largeur ; a et b, le côté où elle se trouve par rapport au point.
const bulleD = (w, a, b) => `M${-w + 8.5} -8.5H${w - 8.5}A8.5 8.5 0 0 1 ${w - 8.5} 8.5H${-w + 8.5}A8.5 8.5 0 0 1 ${-w + 8.5} -8.5Z` + (b ? `M-4.5 ${-b * 7.5}L0 ${-b * 13}L4.5 ${-b * 7.5}Z` : `M${-a * (w - 2)} -4.5L${-a * (w + 4)} 0L${-a * (w - 2)} 4.5Z`);
const picto = (i, t) => `<svg x="${-t / 2}" y="${-t / 2}" width="${t}" height="${t}" viewBox="0 0 256 256">${ICONES[i]}</svg>`;
const proches = () => membres().filter((k) => PROCHES.get(k)?.[0] !== "Pas encore accepté");
SAISIE.trajet = (x, i) => { x.trajetJoue(false); x.trajetVa(+i.value); };
Object.assign(ACT, {
  // Sur la carte, quatre choses : le chemin de la période choisie, son sens (chevrons et onde claire), le point (un rond, le mode du tronçon dedans),
  // et les deux bouts : départ en rond creux, arrivée en vert si la personne s'est arrêtée. Un arrêt est un petit point plein. Le reste se lit
  // dans le panneau, en deux lignes courtes : la rue et le numéro, qui changent en avançant (ou l'arrêt et sa durée), puis l'heure et le mode.
  trajet(x, b) {
    const k = b.dataset.k, g = ENREG[b.dataset.g], { p, lieu, bat, coupes, res } = TRAJETS[k], j = g ? g[2] : JOURS, n = p.length - 1, calme = fige(), arrive = p[n - 1][3] === "arret";
    // Longueur parcourue à chaque point, et durée de relecture de chaque tronçon : un arrêt dure le temps de le lire, un déplacement suit sa longueur.
    const L = [0]; for (let i = 0; i < n; i++) L.push(L[i] + Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]));
    const D = p.slice(0, n).map((q, i) => q[3] === "arret" ? 3200 : Math.max(90, (L[i + 1] - L[i]) * 48));
    // Tracé un peu à droite du sens de marche : l'aller et le retour dans la même rue font deux traits, chacun avec ses chevrons.
    const P = p.map((q, i) => { if (q[3] === "arret" || i === n || (i && p[i - 1][3] === "arret")) return q; const a = p[i - 1] || q, z = p[i + 1], l = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1; return [q[0] - (z[1] - a[1]) / l * 2.4, q[1] + (z[0] - a[0]) / l * 2.4]; });
    L.splice(0, L.length, ...cumul(P)); const d = `d="${trajetD(P)}"`;
    const haltes = [...new Set(p.slice(1, n).filter((q) => q[3] === "arret").map((q) => q[0] + " " + q[1]))].filter((c) => c !== p[n].slice(0, 2).join(" ") || !arrive);
    // Périodes : la dernière heure, 6 h, 24 h, ou tout (72 h au plus). Le curseur part du moment où la période commence.
    const uDe = (t) => { if (t <= p[0][2]) return 0; const i = p.findIndex((q, w) => w < n && p[w + 1][2] > t); return i + (t - p[i][2]) / (p[i + 1][2] - p[i][2]); }, DEBUTS = [1, 6, 24].map((h) => uDe(p[n][2] - h * 60)).concat(0);
    x.ferme(); $$(".vision", x.el).forEach((v) => v.remove());
    carte(x, `<svg class="trace" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path ${d}/><path class="fait" ${d}/><path class="flot"/>${coupes.map(() => `<path class="coupe"/>`).join("")}<g>${chevrons(P, 13, 1.2)}</g><circle class="depart" cx="${p[0][0]}" cy="${p[0][1]}" r="5"/>${haltes.map((c) => `<g class="halte" data-c="${c}" ><path class="aura"/><path class="zone"/><circle class="coeur" r="4.6"/><g class="bul"><path/><text></text></g></g>`).join("")}</svg><span class="pin suivi" data-k="${k}" style="--t0:${TEINTE[k]}"><i class="prec"></i><i class="cap"></i><span class="ptp">${av(k)}<i class="mdp"></i></span></span>`,
      `<p class="titrecarte verre">Trajet de ${NOMS[k]}${g ? `<small>${g[1]}</small>` : ""}</p><div class="piedtrajet verre"><div class="tq"><span><b></b><em class="tqr"></em><small class="tqh"></small></span><button class="tqe" data-a="infotrajet" data-k="${k}"></button></div>${seg(["1 h", "6 h", "24 h", g ? "Tout" : "72 h"], g ? 3 : 2, "trajetperiode").replace('class="seg "', 'class="seg tqp" aria-label="Période"')}<div class="tql"><button class="rond" data-a="trajetjoue" aria-label="Rejouer le trajet" ${calme ? "hidden" : ""}>${ic("play!")}</button><input type="range" class="curseur" min="0" max="${n}" step="0.05" value="${n}" data-s="trajet" aria-label="Moment du trajet"><button class="bt tqv" data-a="trajetvitesse" aria-label="Vitesse de lecture" ${calme ? "hidden" : ""}>1×</button></div><div class="tqb">${g ? gros(ic("export") + "Envoyer", "trajetremet") : gros(ic("floppy-disk") + "Enregistrer", "trajetgarde", "", `data-k="${k}"`)}<button class="bt" data-a="trajetetapes">${ic("flag")}Étapes</button></div></div>`);
    const v = $(".vision", x.el), m = $(".monde", x.el), e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844), pin = $(".suivi", m), cur = $(".curseur", x.el), px = (w) => (w - 195) * e + m.offsetWidth / 2, py = (w) => (w - 422) * e + m.offsetHeight / 2;
    const ecrit = (el, t) => { if (el.dataset.t !== t) { el.dataset.t = t; el.textContent = t; } }, heure = (t) => quand(Math.round(t), j), nomDe = (q) => lieu[q[0] + "," + q[1]], connu = (q) => CONNUS[k]?.[nomDe(q)];
    const fait = $(".trace .fait", m), titre = $(".tq b", x.el), rue1 = $(".tqr", x.el), ligne = $(".tqh", x.el), S = { u0: g ? 0 : DEBUTS[2], vit: 1, doux: 1 }, pale = $(".trace path", m), flot = $(".trace .flot", m), lc = $$(".chev", m), long = (u) => { const i = Math.min(n - 1, Math.floor(u)); return L[i] + (L[i + 1] - L[i]) * (u - i); };
    x.trajetVa = (u) => { u = Math.max(S.u0, Math.min(n, u)); S.u = u; const i = Math.min(n - 1, Math.floor(u)), f = u - i, a = p[i], z = p[i + 1], arret = a[3] === "arret", fin = u === n, [ico, nom] = MODES[a[3]];
      pin.style.transform = `translate(${px(P[i][0] + (P[i + 1][0] - P[i][0]) * f)}px,${py(P[i][1] + (P[i + 1][1] - P[i][1]) * f)}px)`;
      if (pin.dataset.m !== a[3]) { pin.dataset.m = a[3]; $(".mdp", pin).innerHTML = a[3] === "arret" ? "" : ic(ico); }
      if (!arret && S.seg !== i) pin.style.setProperty("--face", z[0] < a[0] ? -1 : 1); S.seg = i; if (!arret) { const c = Math.atan2(P[i + 1][0] - P[i][0], P[i][1] - P[i + 1][1]) * 180 / Math.PI; S.but = c; } const pas = arret ? z[2] - a[2] : 0, long1 = pas >= 60 || fin; pin.classList.toggle("alarret", arret && long1);
      // À l'arrêt, la boussole du téléphone : une direction tenue se montre, un tremblement non. Posé longtemps, plus de pointe.
      const vise = (S.but ?? 0) + (arret && !long1 ? [0, 75, -60][Math.min(2, Math.floor(f * 3))] : 0); S.cap ??= vise; S.cap += (((vise - S.cap) % 360 + 540) % 360 - 180) * (S.joue ? S.doux : 1); pin.style.setProperty("--cap", S.cap + "deg");
      const g1 = arret && !fin ? gravite(f * pas, p[i - 1]?.[3]) : 0; if (pin.dataset.g !== "" + g1) pin.dataset.g = g1;
      v.classList.toggle("arrive", fin && arrive);
      // Le trait plein : du début de la période jusqu'au point.
      const l0 = long(S.u0), lg = long(u) - l0; fait.style.strokeDasharray = `${lg} 9999`; fait.style.strokeDashoffset = -l0; fait.style.display = lg > 0 && !S.joue ? "" : "none"; lc.forEach((c) => { const h = +c.dataset.l < l0 + 4 || +c.dataset.l > l0 + lg - (fin ? 8 : 14) || S.joue && !fin; if (c.h !== h) { c.h = h; c.style.display = h ? "none" : ""; } });
      // En lecture, le trait s'efface derrière la photo : on ne voit que ce qui reste à parcourir. À l'arrêt, tout revient ; les fichiers gardent toujours tout.
      const lp = S.joue ? l0 + lg : l0; pale.style.strokeDasharray = `${Math.max(.01, L[n] - lp)} 9999`; pale.style.strokeDashoffset = -lp; if (S.joue) passees(u); if (!S.joue) onde(l0, l0 + lg);
      // Le panneau raconte l'instant : ce que fait la personne en gras, quand et où dessous.
      const rue = a[3] === "train" ? "En train" : S.rue = rueA(a[0] + (z[0] - a[0]) * f, a[1] + (z[1] - a[1]) * f, S.rue);
      const h1 = a[2] + (z[2] - a[2]) * f, sans = coupes.some(([d, e]) => h1 >= d && h1 < e), et = (sans ? `<span class="res sansr" role="img" aria-label="Sans réseau">${ic("wifi-slash")}</span>` : reseauChip(reseauA(res, h1))) + pileBat(batterieA(bat, h1)); if (S.et !== et) { S.et = et; $(".tqe", x.el).innerHTML = et; }
      const pr = precisA(a[3], i, sans); if (S.pr !== pr) { S.pr = pr; pin.style.setProperty("--r", pr); }
      // L'heure avance avec la personne, pauses comprises : à chaque instant, l'heure et l'endroit.
      const hm = fin && !g && !arrive ? "Maintenant" : heure(h1).slice(-5), jr = heure(h1).slice(0, 4);
      ecrit(titre, fin && arrive ? `Arrivée à ${heure(a[2]).slice(-5)}` : hm);
      ecrit(rue1, arret || (fin && arrive) ? connu(a) || nomDe(a) : rue); rue1.classList.toggle("adrc", !!((arret || fin && arrive) && connu(a)));
      ecrit(ligne, fin && arrive ? jr : arret ? `${jr} · immobile depuis ${attente(h1 - a[2])} · à ${pr} m près` : `${jr} · ${nom.split(",")[0]} · ${S.kmh ??= 0, S.kmhi !== i ? (S.kmhi = i, S.kmh = allure(i)) : S.kmh} km/h · à ${pr} m près`); };
    // Allure moyenne du déplacement en cours : la moyenne du tronçon entier, sans à-coups.
    const allure = (i) => { let d = i, e = i; while (d > 0 && p[d - 1][3] === p[i][3]) d--; while (e < n - 1 && p[e + 1][3] === p[i][3]) e++; let l = 0; for (let w = d; w <= e; w++) l += metres(p[w], p[w + 1]); return Math.round(l * .06 / (p[e + 1][2] - p[d][2])); };
    // À l'arrêt, l'onde claire parcourt le chemin montré, du départ à l'arrivée.
    const passees = (u) => { $$(".halte", m).forEach((h) => h.classList.toggle("vue", +h.dataset.i + 1 < u)); $$(".coupe", m).forEach((c, w) => c.classList.toggle("vue", uDe(coupes[w][1]) < u)); };
    const onde = (a, z) => { const i = L.findIndex((v) => v >= a), k = L.findLastIndex((v) => v <= z); flot.setAttribute("d", k > i ? trajetD(P.slice(i, k + 1)) : ""); };
    const cadre = () => { const l = P.slice(Math.floor(S.u0)), a = l.map((q) => q[0]), c = l.map((q) => q[1]), mi = (w) => (Math.min(...w) + Math.max(...w)) / 2; x.vers(mi(a), mi(c) - 10); };
    // Relecture : le point repart du début de la période et avance tronçon par tronçon.
    x.trajetJoue = (oui) => { clearTimeout(S.att); S.joue = oui; v.classList.toggle("joue", oui); if (!oui) $$(".halte.vue,.coupe.vue", m).forEach((h) => h.classList.remove("vue")); const bj = $("[data-a=trajetjoue]", x.el); bj.innerHTML = ic(oui ? "pause!" : "play!"); bj.setAttribute("aria-label", oui ? "Mettre en pause" : "Rejouer le trajet"); cancelAnimationFrame(x.raf); if (!oui) { x.trajetVa(S.u); return; }
      if (S.u >= n - .001) S.u = S.u0; let t0 = performance.now(), suivi = 0;
      const tic = (t) => { if (!S.joue || !x.el.contains(pin)) return; let u = S.u, r = Math.min(64, t - t0) * S.vit; S.doux = 1 - Math.exp(-r / 150); t0 = t;
        while (r > 0 && u < n) { const i = Math.min(n - 1, Math.floor(u + 1e-9)), reste = (i + 1 - u) * D[i]; if (r < reste) { u += r / D[i]; break; } r -= reste; u = i + 1; }
        cur.value = u; x.trajetVa(u); if (t - suivi > 700) { suivi = t; const i = Math.min(n - 1, Math.floor(u)); x.vers(P[i][0], P[i][1] - 10); } if (u >= n) { x.trajetJoue(false); return cadre(); } x.raf = requestAnimationFrame(tic); };
      x.raf = requestAnimationFrame(tic); };
    const debut = () => { const a = Math.floor(S.u0), f = S.u0 - a, dep = $(".depart", m); dep.setAttribute("cx", P[a][0] + (P[a + 1][0] - P[a][0]) * f); dep.setAttribute("cy", P[a][1] + (P[a + 1][1] - P[a][1]) * f); cur.min = S.u0; 
      // Sans réseau : le même trait, en gris. Le téléphone a gardé le chemin et l'a envoyé au retour du réseau.
      $$(".coupe", m).forEach((c, w) => { const [d, e] = coupes[w].map(uDe); c.style.display = e <= S.u0 ? "none" : ""; c.setAttribute("d", trajetD([lieuA(d), ...P.slice(Math.floor(d) + 1, Math.floor(e) + 1), lieuA(e)])); });
      pauses(); };
    const lieuA = (u) => { const i = Math.min(n - 1, Math.floor(u)), f = u - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f]; };
    // Une pause : un point cerclé de blanc s'il n'a pas bougé, le bout de chemin s'il a tourné sur place, dans une lueur de sa couleur.
    // Sa durée est dans une bulle qui le touche, du côté où elle cache le moins le chemin et les autres bulles.
    const semis = P.slice(0, n).flatMap((q, i) => { const z = P[i + 1], l = Math.ceil(Math.hypot(z[0] - q[0], z[1] - q[1]) / 5); return Array.from({ length: l }, (_, w) => [q[0] + (z[0] - q[0]) * w / l, q[1] + (z[1] - q[1]) * w / l]); });
    const pauses = () => { const prises = [], bouts = [lieuA(S.u0), P[n]], vue = P.slice(Math.floor(S.u0)), cx = vue.reduce((t, q) => t + q[0], 0) / vue.length;
      $$(".halte", m).forEach((h) => { const l = p.flatMap((q, i) => i > S.u0 && i < n && q[3] === "arret" && q[0] + " " + q[1] === h.dataset.c ? [i] : []).sort((a, b) => p[b + 1][2] - p[b][2] - p[a + 1][2] + p[a][2])[0], q = p[l], t = q && p[l + 1][2] - q[2], gr1 = q ? gravite(t, p[l - 1]?.[3]) : 0; h.style.display = gr1 ? "" : "none"; if (!gr1) return;
        const [X, Y] = P[l], e = q[4], [tx] = $$("text", h); h.dataset.i = l; const c1 = connu(q), mot = `${c1 ? c1 + " " : ""}${longue(t)}`, w2 = mot.length * 2.35 + 7; h.dataset.g = c1 ? "c" : gr1; tx.textContent = mot; $(".coeur", h).setAttribute("cx", X); $(".coeur", h).setAttribute("cy", Y);
        $$(".aura,.zone", h).forEach((q) => q.setAttribute("d", e ? trajetD(e) : `M${X} ${Y}h.01`)); h.classList.toggle("point", !e);
        let mieux = 1e9, B; for (const [a, b] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) { const x1 = X + a * (w2 + 11), y1 = Y + b * 19, touche = (z, mx, my) => Math.abs(z[0] - x1) < mx && Math.abs(z[1] - y1) < my, s = semis.filter((z) => touche(z, w2 + 2, 10)).length * 3 + prises.filter((z) => touche(z, w2 + z[2] + 4, 20)).length * 60 + bouts.filter((z) => touche(z, w2 + 14, 24)).length * 12 + (b > 0 ? 1 : a ? 2 : 0); if (s < mieux) { mieux = s; B = [x1, y1, w2, a, b]; } }
        prises.push(B); $(".bul", h).setAttribute("transform", `translate(${B[0]} ${B[1]})`); $(".bul path", h).setAttribute("d", bulleD(B[2], B[3], B[4])); }); };
    // Les étapes de la période, une par ligne : quoi, où, de quelle heure à quelle heure, batterie, réseau.
    x.trajetCentre = (i) => x.vers(P[i][0], P[i][1] - 10);
    x.trajetEtapes = () => { let jour = ""; const l = []; for (let i = Math.floor(S.u0); i < n; i++) { const d = l.at(-1); if (d && d.m === p[i][3] && d.m !== "arret") d.z = i + 1; else l.push({ m: p[i][3], a: i, z: i + 1 }); }
      const ou = (i) => lieu[p[i][0] + "," + p[i][1]] || rueA(p[i][0], p[i][1]), hm = (i) => quand(p[i][2], j).slice(-5);
      // Un fil : les lieux en gras avec leur durée, les trajets entre eux en petit. Toucher une ligne y emmène la carte.
      x.feuille(`<h2>Étapes</h2><div class="lesetapes">${l.map((s) => { const t = p[s.z][2] - p[s.a][2], lieu1 = s.m === "arret", co = lieu1 && connu(p[s.a]), gr1 = co ? "c" : lieu1 ? gravite(t, p[s.a - 1]?.[3]) : 0, jr = j[Math.floor(p[s.a][2] / 1440)], c = coupes.find(([d]) => d >= p[s.a][2] && d < p[s.z][2]), tete = jr === jour ? "" : `<h3>${JOURNEES[jour = jr] || jr}</h3>`; let m1 = 0; for (let w = s.a; w < s.z; w++) m1 += metres(p[w], p[w + 1]);
        return `${tete}<button class="etape ${lieu1 ? "halt" : ""}" data-g="${gr1}" data-a="etapeva" data-u="${s.a}"><time>${hm(s.a)}</time><i>${lieu1 ? "" : ic(MODES[s.m][0])}</i><span>${lieu1 ? `<b>${co || ou(s.a)}</b><small>${co && co !== ou(s.a) ? ou(s.a) + " · " : ""}${attente(t)}</small>` : `<small>${MODES[s.m][1].split(",")[0]} · ${attente(t)} · ${(m1 / 1000).toFixed(1).replace(".", ",")} km</small>${c ? `<small class="sansr">${ic("wifi-slash")}Sans réseau pendant ${attente(c[1] - c[0])}</small>` : ""}`}</span>${lieu1 ? `<span class="bn">${reseauChip(reseauA(res, p[s.a][2]))}${pileBat(batterieA(bat, p[s.a][2]))}</span>` : `<span class="kmh">${allure(s.a)}<small>km/h</small></span>`}</button>`; }).join("")}</div>`); };
    // Changer de période montre tout de suite tout son chemin ; la lecture le rejoue depuis le départ.
    // Le chemin entier se montre un instant, puis la photo le parcourt d'elle-même, du départ à l'arrivée.
    const lance = () => { clearTimeout(S.att); S.att = setTimeout(() => { if (x.el.contains(pin) && !S.joue) x.trajetJoue(true); }, 900); };
    x.trajetPeriode = (i) => { x.trajetJoue(false); S.u0 = DEBUTS[i]; debut(); cur.value = n; x.trajetVa(n); cadre(); if (!calme) lance(); };
    x.trajetVitesse = (bv) => { S.vit = { 1: 2, 2: 4, 4: 1 }[S.vit]; bv.textContent = S.vit + "×"; };
    // Toucher un arrêt : le point y va, le panneau le raconte.
    $(".gcarte", x.el).onclick = (w) => { const h = w.target.closest(".halte"); if (!h) return; x.trajetJoue(false);
      const l = p.flatMap((q, i) => i < n && q[3] === "arret" && q[0] + " " + q[1] === h.dataset.c ? [i] : []), u = l.find((s) => s >= S.u0) ?? l[0]; cur.value = u; x.trajetVa(u); };
    debut(); x.trajetVa(n); cadre(); if (!calme) lance();
  },
  trajetjoue(x) { x.trajetJoue(!$(".vision.joue", x.el)); },
  trajetperiode(x, b) { ACT.segm(x, b); x.trajetPeriode(+b.dataset.i); },
  trajetvitesse(x, b) { x.trajetVitesse(b); },
  infotrajet(x, b) { x.feuille(`<h2>Trajet, 72 h</h2><dl><dt>Réseau et batterie</dt><dd>Ceux du téléphone de ${NOMS[b.dataset.k]}, à l'heure affichée. Gris : information non fournie.</dd><dt>Pauses</dt><dd>À pied ou à vélo : orange dès 2 min, rouge dès 30. En véhicule : orange dès 5 min, rouge dès 45. Un point : immobile. Un trait : sur place. En vert : une adresse enregistrée.</dd><dt>Tracé gris</dt><dd>Sans réseau.</dd><dt>Précision</dt><dd>Le numéro de rue et le moyen de transport sont approximatifs.</dd><dt>Conservation</dt><dd>Chiffré, sur vos téléphones. Effacé après 72 h, sauf enregistrement.</dd></dl>`); },
  trajetgarde(x, b) { const k = b.dataset.k; if (ENREG.length >= ENREG_MAX) { x.dit(`${ENREG_MAX} trajets au plus : supprimes-en un`, 0, 0, "path"); return; } x.feuille(`<h2>Enregistrer ce trajet ?</h2><dl><dd>Conservé chiffré sur ce téléphone après les 72 h, visible par vous seul. ${NOMS[k]} sera informé de l'enregistrement. Le trajet peut être remis à la police.</dd></dl><div class="deux"><button class="p" data-a="trajetgardeoui" data-k="${k}">Enregistrer</button><button data-a="ferme">Annuler</button></div>`); },
  trajetgardeoui(x, b) { ENREG.unshift([b.dataset.k, "21 au 24 décembre", JOURS]); x.ferme(); const g = $("[data-a=trajetgarde]", x.el); g.classList.add("faitb"); g.innerHTML = ic("check") + "Enregistré"; g.dataset.a = ""; const n = $("[data-a=trajetsgardes] small", x.el); if (n) n.textContent = ENREG.length; x.dit("Trajet enregistré : retrouve-le dans Carte", 0, 0, "floppy-disk"); },
  trajetsgardes(x) { x.feuille(`<h2>Trajets enregistrés</h2>${ENREG.length ? "" : `<p class="vide">Aucun trajet enregistré</p>`}<div class="idl">${ENREG.map(([k, d], i) => `<div class="idr"><button class="li" data-a="trajet" data-k="${k}" data-g="${i}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>${d}</span></span></button><button class="idb neutreb" data-a="trajetremet" data-k="${k}" aria-label="Envoyer ce trajet">${ic("export")}</button><button class="idb" data-a="trajetjette" data-i="${i}" aria-label="Supprimer ce trajet">${ic("trash")}</button></div>`).join("")}</div>`); },
  trajetremet(x) { x.feuille(`<h2>Envoyer ce trajet</h2><dl><dt>À lire (PDF)</dt><dd>Carte, étapes, heures, batterie et réseau : pour la police.</dd><dt>À ouvrir (GPX)</dt><dd>Le même trajet pour une app de cartes. Shhgone sait aussi le relire.</dd></dl><p class="aide">Une fois envoyés, ces deux fichiers ne sont plus chiffrés.</p>${gros(ic("export") + "Envoyer", "trajetfichier")}`); },
  etapeva(x, b) { x.ferme(); $(".curseur", x.el).value = b.dataset.u; x.trajetVa(+b.dataset.u); x.trajetCentre(+b.dataset.u); },
  trajetetapes(x) { x.trajetJoue(false); x.trajetEtapes(); },
  trajetfichier(x) { x.ferme(); x.dit("Fichiers prêts : choisir un destinataire", 0, 0, "export"); },
  trajetjette(x, b) { ENREG.splice(b.dataset.i, 1); x.ferme(); relit(x); if (ENREG.length) ACT.trajetsgardes(x); },
});

// Le plan se précise dès qu'une adresse est écrite ; le bouton attend les deux.
SAISIE.lieun = (x) => { const [n, r] = ["lieun", "lieur"].map((s) => $(`[name="${s}"]`, x.el).value.trim()), b = $(".feuille [data-a=lieuok]", x.el); b.disabled = !n || !r || !x.lieuP || r !== x.lieuR; };
SAISIE.lieur = (x, c) => { const l = x.adrs = chercheAdr(c.value), z = $(".adrs", x.el); z.innerHTML = l.length ? l.map((a, i) => `<button role="option" data-a="adrchoix" data-i="${i}">${ic("map-pin")}<span>${esc(a.r)}<small>${VILLE}</small></span><small>${distanceA(a.p)}</small></button>`).join("") : c.value.trim().length > 3 ? `<p>Aucune adresse trouvée</p>` : ""; c.setAttribute("aria-expanded", !!l.length); if (!l.length && c.value.trim().length > 3) { x.lieuP = null; x.poseA(); } SAISIE.lieun(x); };
