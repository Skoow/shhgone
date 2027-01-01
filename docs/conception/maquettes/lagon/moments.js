// Moments : photo, vidéo (1 min au plus) ou texte, visible 3, 7 ou 15 jours selon l'offre, pris à l'instant dans l'app.
// Identités fixes seulement. En public, la clé est donnée à qui la demande, et la fenêtre le dit. Aucun compteur public ;
// seul l'auteur sait qui a regardé.
const dureeM = () => premium() ? "15 jours" : confortOn ? "7 jours" : "3 jours", MOMENTS_JOUR = 10, VUSM = [["lina", "il y a 5 min"], ["awa", "il y a 1 h"], ["ines24", "il y a 20 min"], ["leo_v", "il y a 2 h"]];
const vusDe = (m) => { const l = LISTES.filter((z) => [].concat(m[5]).includes(z.n)); return VUSM.filter(([k]) => !caches.has(k)).filter(([k]) => m[5] === "Public" || (l.length ? l.some((z) => z.m.includes(k)) : CONTACTS.includes(k))); };
const MOMENTS = [["lina", [[0, "Enfin arrivés", "il y a 1 jour", 1], [285, "", "il y a 1 jour", 1]]], ["sarah", [[140, "Le jardin", "il y a 2 jours", 0]]]], MESMOMENTS = [], momentsVus = new Set();
// Les Moments publics d'une personne hors contacts se voient sur son profil.
const PUBLICSM = { leo_v: [[200, "Lever du jour", "il y a 3 h", 1], [60, "", "il y a 1 h", 0]] }, mesM = () => MESMOMENTS.filter((m) => (m[8] || IDS[0]) === IDS[idc]), momentsDe = (k) => k === "moi" ? mesM() : MOMENTS.find(([q]) => q === k)?.[1] || PUBLICSM[k] || [];
const imageM = (m) => `<img src="${m[4] || paysage}" alt="" style="filter:hue-rotate(${m[0]}deg)">`;
// Comme un message : le contour se vide avec le temps, puis le Moment s'efface de droite à gauche et les autres se rapprochent.
const FINM = {}, VIEM = { lina: [216e6, 165e6], sarah: [6e4, 25e3] }, msM = () => parseInt(dureeM()) * 864e5;
const finM = (k) => FINM[k] ||= VIEM[k] ? [Date.now() + VIEM[k][1], VIEM[k][0]] : [Date.now() + msM(), msM()];
const contourM = (k) => { const [f, d] = finM(k); return `<svg class="mince finm" style="--duree:${d / 1000}s;--deja:${Math.round((f - Date.now() - d) / 1000)}s" aria-hidden="true"><rect pathLength="1"/></svg>`; };
const resteM = (k) => `<small data-rebours="${finM(k)[0]}">${resteT(finM(k)[0])}</small>`;
const effaceM = (b) => {
  if (b.matches(".passe")) return; b.classList.add("passe"); b.disabled = true; const calme = CALME(), w = b.offsetWidth;
  if (!calme) b.animate([{ maskPosition: "0% 0", transform: "none" }, { maskPosition: "100% 0", transform: "translateX(-34px)" }], { duration: 520, easing: "cubic-bezier(.4,0,.5,1)", fill: "forwards" });
  setTimeout(() => { b.style.visibility = "hidden"; const a = b.animate([{ width: w + "px" }, { width: 0, margin: "5px 0", marginLeft: "-10px" }], { duration: calme ? 1 : 300, easing: "cubic-bezier(.3,.9,.3,1)", fill: "forwards" }); a.onfinish = () => b.remove(); }, calme ? 0 : 520);
};
setInterval(() => Object.entries(FINM).forEach(([k, [f]]) => {
  if (f > Date.now()) return; delete FINM[k]; if (k === "moi") MESMOMENTS.splice(0); else { const i = MOMENTS.findIndex(([q]) => q === k); if (i >= 0) MOMENTS.splice(i, 1); }
  $$(`.moments [data-k="${k}"]`).forEach(effaceM);
}), 500);
const moments = () => `<section class="moments" aria-label="Moments"><h3 class="titreg">Moments</h3><div><button data-a="momentneuf" class="vide"><i>${ic("plus")}</i><span>Ajouter</span></button>${mesM().length ? `<button data-a="moment" data-k="moi">${imageM(mesM().at(-1))}${contourM("moi")}<span>Le mien${resteM("moi")}</span></button>` : ""}${MOMENTS.filter(([k]) => !partis.has(k) && !caches.has(k)).map(([k, l]) => `<button data-a="moment" data-k="${k}" class="${momentsVus.has(k) ? "dejavu" : ""}" aria-label="Moment de ${NOMS[k]}${momentsVus.has(k) ? ", déjà vu" : ""}, encore ${resteT(finM(k)[0])}">${imageM(l.at(-1))}${contourM(k)}<span>${NOMS[k]}${resteM(k)}</span></button>`).join("")}</div></section>`;
const publicsM = () => [["Mes contacts", vus(CONTACTS).length], ["Public", ""], ...LISTES.filter((l) => !l.auto).map((l) => [esc(l.n), vus(l.m).length])];
const icPour = (n) => ic(n === "Public" ? "globe-simple" : "users");
// Public ou privé ; en privé, tous mes contacts ou une catégorie.
const choixM = (a, c) => { const pub = c === "Public", pris = [].concat(c).map(esc); return `${seg(["Privé", "Public"], +pub, "mportee").replace('role="radiogroup"', 'role="radiogroup" aria-label="Visibilité"')}<div class="mqui" role="group" aria-label="Visible par" ${pub ? "hidden" : ""}>${publicsM().filter(([n]) => n !== "Public").map(([n, q]) => { const l = LISTES.find((z) => esc(z.n) === n); return `<button role="checkbox" class="${l ? "cat" : ""}" style="${l ? teinteC(l.c) : ""}" aria-checked="${pris.includes(n)}" data-a="${a}" data-n="${n}" aria-label="${n}, ${q}">${l ? `${ic(l.i)}<span>${dessineEmo(n)}</span>` : "Tous"}</button>`; }).join("")}</div><p class="pubm" ${pub ? "" : "hidden"}>Visible par toute personne sur Shhgone. S'il est signalé, Shhgone le regarde.</p>`; };
// Qui publie : les identités fixes, côte à côte ; la choisie montre son nom. Une jetable n'y est jamais.
const modesM = (i, n = 3) => `<div class="modesm" role="radiogroup" aria-label="Mode" style="--k:${i};--n:${n}">${["Photo", "Vidéo", "Texte"].slice(0, n).map((t, j) => `<button role="radio" aria-checked="${i === j}" data-a="modem" data-r="mode" data-i="${j}">${t}</button>`).join("")}</div>`;
[[[40, 216], [72, 184], [56, 200]], [[40, 216], [40, 152], [40, 184]], [[40, 216], [104, 216], [72, 216]]].forEach(([a, b, c], i) => { ICONES["align" + i] = `<path fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" d="M${a[0]} 72H${a[1]}M${b[0]} 128H${b[1]}M${c[0]} 184H${c[1]}"/>`; });
const RETARDS = [0, 3, 10], FILM_MAX = 180, mnS = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
// Un seul viseur pour les Moments et les discussions. En vidéo, un toucher lance, un autre arrête ; le temps et sa limite s'écrivent sous le bouton.
const viseur = (x, { nom, c = "", tete, avant = "", gauche, modes, max }) => {
  x.selfie = false; x.film = 0; x.mecrit = false; x.ferme(); $(".prisevue", x.el)?.remove();
  x.el.insertAdjacentHTML("beforeend", `<div class="prisevue vmoment ${c}" data-m="0" data-max="${max}" role="dialog" aria-label="${nom}"><img src="${paysage}" alt=""><header><button class="rond verre" data-a="fermeviseur" aria-label="Fermer">${ic("x")}</button>${tete}<button class="rond verre flash" data-a="flash" aria-pressed="false" aria-label="Flash, ou lampe pour filmer">${ic("flashlight")}${ic("flashlight!")}</button></header><b class="decompte" aria-hidden="true"></b>${avant}<div>${gauche}<button class="prise" data-a="declenchem" aria-label="Prendre la photo"><svg viewBox="0 0 82 82" aria-hidden="true"><circle cx="41" cy="41" r="39" pathLength="1"/></svg><i></i></button><button class="rond verre" data-a="tournevis" aria-label="Retourner la caméra">${ic("camera-rotate")}</button></div><p class="mot" role="timer"><b class="chronof"><i></i><span>0:00</span><small>/ ${mnS(max)}</small></b></p>${modesM(0, modes)}</div>`);
  const v = $(".prisevue", x.el), img = $("img", v); img.style.touchAction = "none"; img.draggable = false;
  img.onpointerdown = (e) => { e.preventDefault(); suis(e, () => {}, (f) => { const d = f.clientX - e.clientX, b = Math.abs(d) > 60 && $(`.modesm [data-i="${+v.dataset.m + (d < 0 ? 1 : -1)}"]`, v); if (b) ACT.modem(x, b); }); };
};
// Âge de cette identité (jamais du compte), au mois près, donné par le serveur : un astre à côté du nom. Pas sur une
// identité jetable.
const NEELE = { leo_v: [2025, 9], karim7: [2026, 11], awa: [2023, 2], lina: [2024, 3], max: [2021, 12], sarah: [2025, 1], papa: [2024, 11], noe: [2026, 2], ines24: [2026, 6] };
// Âge : les années au centre, six traits autour, un de plus tous les deux mois ; au sixième passé, l'année change.
const COULAGE = ["#5B7FD6", "#2F7DF0", "#0E8F9C", "#1E9E62", "#8C5BFF", "#E0559A", "#E06A26"];
const dessinAge = (n) => { const a = n / 12 | 0, p = (n % 12) / 2 | 0, c = a > 9 ? "#C88A00" : COULAGE[Math.min(a, 6)]; return `<g fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round">${[0, 1, 2, 3, 4, 5].map((i) => `<circle class="${i < p ? "" : "vide"}" cx="16" cy="16" r="12.5" pathLength="60" stroke-dasharray="5.6 54.4" transform="rotate(${i * 60 - 77} 16 16)"/>`).join("")}</g>${a ? `<text x="16" y="${a > 9 ? 20.3 : 20.9}" text-anchor="middle" font-size="${a > 9 ? 12 : 14}" font-weight="750" fill="${c}">${a}</text>` : LOGO.replace("<svg ", `<svg x="9.5" y="9.5" width="13" height="13" style="--cl:${c}" `)}`; };
const depuisM = (n) => { const a = Math.floor(n / 12), m = n % 12; return !n ? "moins d'un mois" : [a && `${a}\u00a0an${a > 1 ? "s" : ""}`, m && `${m}\u00a0mois`].filter(Boolean).join(" et "); };
const ageDe = (k) => { const [a, m] = k === "moi" ? IDS[idc].ne : NEELE[k] || [2026, 12], d = new Date(); return [Math.max(0, (d.getFullYear() - a) * 12 + d.getMonth() + 1 - m), a, m]; };
const astre = (k) => { if (GROUPES[k] || (k === "moi" ? IDS[idc].fin : JETABLES.has(k))) return ""; const [n] = ageDe(k); return `<button class="astre" data-a="agevu" data-k="${k}" aria-label="Sur Shhgone depuis ${depuisM(n)}"><svg viewBox="0 0 32 32" aria-hidden="true">${dessinAge(n)}</svg></button>`; };
const MOTIFSM = ["Contenu sexuel", "Violence ou menaces", "Haine ou harcèlement", "Danger pour un enfant", "Photo de moi sans mon accord", "Autre"], ECRANM = 5;
Object.assign(ACT, {
  agevu(x, b) { const [, a, m] = ageDe(b.dataset.k); x.dit(`Sur Shhgone depuis ${new Date(a, m - 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`); if (!fige()) b.animate([{ transform: "scale(.6) rotate(-40deg)" }, { transform: "none" }], { duration: T3, easing: VITE }); },
  momentneuf(x) { ACT.fermemoment(x); if (!IDS[idc].fin) { x.mid = idc; x.moment = true; return ACT.photo(x); } x.feuille(`<h2>Publier un Moment</h2><p class="aide">Une identité jetable ne publie pas de Moments. Publier avec :</p>${gr(...IDS.map((d, i) => d.fin ? "" : `<button data-a="momentavec" data-i="${i}">${idav(i)}<span>${esc(d.n)}<small>@${d.p}</small></span>${ic("caret-right")}</button>`))}`); },
  momentavec(x, b) { x.mid = +b.dataset.i; x.moment = true; ACT.photo(x); },
  // L'appareil photo d'un Moment : Photo, Vidéo, Texte, rien d'autre. Pas de galerie, donc un retardateur, pour être soi-même sur la photo.
  viseurm(x) { viseur(x, { nom: "Nouveau Moment", tete: "<span></span>", gauche: `<button class="rond verre retard" data-a="retardm" data-i="0" aria-label="Retardateur : non">${ic("timer")}<i></i></button>`, modes: 3, max: FILM_MAX }); },
  modem(x, b) { const v = $(".prisevue", x.el), i = +b.dataset.i; if (!v || v.classList.contains("enfilm")) return; b.parentNode.style.setProperty("--k", i); x.coche(b); if (i === 2) return ACT.momenttexte(x); v.dataset.m = i; $(".prise", v).setAttribute("aria-label", i ? "Filmer" : "Prendre la photo"); },
  retardm(x, b) { const i = (+b.dataset.i + 1) % 3, s = RETARDS[i]; b.dataset.i = i; $("i", b).textContent = s || ""; b.setAttribute("aria-label", `Retardateur : ${s ? `${s} secondes` : "non"}`); },
  // Vidéo : un toucher lance, un autre arrête ; l'anneau se remplit jusqu'à la limite, puis s'arrête seul.
  declenchem(x) {
    const v = $(".prisevue", x.el), mot = $(".mot", v), n = $(".decompte", v); if (v.stop) return v.stop();
    const film = v.dataset.m === "1", max = +v.dataset.max, finit = () => { v.stop = null; v.classList.remove("enfilm", "attend"); }, part = () => { if (!film) { finit(); return ACT.declenche(x); }
      const t0 = performance.now(), c = $("circle", v); v.classList.remove("attend"); v.classList.add("enfilm"); $(".prise", v).setAttribute("aria-label", "Arrêter");
      const tic = (t) => { if (!v.isConnected || !v.stop) return; const s = Math.max(0, t - t0) / 1000; $("span", mot).textContent = mnS(s); c.style.strokeDashoffset = 1 - s / max; if (s >= max) return v.stop(); requestAnimationFrame(tic); };
      v.stop = () => { const s = Math.min(max, Math.round((performance.now() - t0) / 1000)); if (s < 1) return; finit(); x.film = s; ACT.declenche(x); }; requestAnimationFrame(tic); };
    let s = RETARDS[$(".retard", v)?.dataset.i || 0]; if (!s) return part();
    const compte1 = () => { if (!v.isConnected) return; if (!s) { n.textContent = ""; return part(); } n.textContent = s--; if (!fige()) n.animate([{ opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1 }], { duration: 220, easing: VITE }); h = setTimeout(compte1, 1000); }; let h; v.classList.add("attend"); v.stop = () => { clearTimeout(h); n.textContent = ""; finit(); }; compte1();
  },
  // Avant de publier à tous, un visage visible se floute d'un geste. Trouvé et flouté sur le téléphone.
  visagem(x, b) { const i = $(".apercum img", x.el); flouteVisage(x.photo).then((u) => { x.mgarde[4] = x.photo = i.src = u; x.selfie = false; b.classList.add("faitb"); b.disabled = true; b.innerHTML = `${ic("check")}<span>Visage flouté</span>`; }); },
  // La visibilité vient des réglages ; on ne la change ici que pour faire une exception.
  momentqui(x) { x.mdeja = false; x.mpour = OPT.moments[2][OPT.moments[3]]; x.mgarde = [0, "", "À l'instant", x.mecrit ? 0 : 1, x.photo]; const reste = MOMENTS_JOUR - MESMOMENTS.length; x.feuille(`<h2>Partager${reste < 4 ? `<small>Encore ${reste} aujourd'hui</small>` : ""}</h2><div class="apercum"><img src="${x.photo || paysage}" alt="Aperçu">${x.mecrit ? `<p>Moment écrit</p>` : `<input class="legende" data-s="legende" placeholder="Ajouter une légende" aria-label="Légende" maxlength="80" autocomplete="off">`}</div><p class="etiq">Visible par</p>${choixM("momentpour", x.mpour)}${x.selfie && !x.film ? `<button class="visagem" data-a="visagem" ${x.mpour === "Public" ? "" : "hidden"}>${ic("user-focus")}<span>1 visage visible</span><b>Flouter</b></button>` : ""}${gros(x.mpour === "Public" ? "Publier pour tout le monde" : "Partager", "momentok")}`); },
  mportee(x, b) { ACT.segm(x, b); const pub = b.dataset.i === "1", q = $(".mqui", x.el); q.hidden = pub; $(".pubm", x.el).hidden = !pub; const vi = $(".visagem", x.el); if (vi) vi.hidden = !pub; x.mpour = pub ? "Public" : "Mes contacts"; const ok = $("[data-a=momentok]", x.el); if (ok) ok.textContent = pub ? "Publier pour tout le monde" : "Partager"; $$("button", q).forEach((z, n) => z.setAttribute("aria-checked", !pub && !n)); if (x.mdeja) ACT.momentpose(x); },
  momentpour(x, b) { const [tous, ...l] = $$("button", b.parentNode), on = (z, v) => z.setAttribute("aria-checked", v); if (b === tous) l.forEach((z) => on(z, false)); else on(b, b.getAttribute("aria-checked") !== "true"); const n = l.filter((z) => z.getAttribute("aria-checked") === "true").map((z) => z.dataset.n); on(tous, !n.length); x.mpour = n.length ? n : "Mes contacts"; },
  coche(x, b) { x.coche(b); },
  momentok(x) { x.mgarde[1] = esc($("[data-s=legende]", x.el)?.value.trim() || ""); x.mgarde[5] = x.mpour; x.mgarde[6] = dureeM(); x.mgarde[7] = x.film || ECRANM; x.mgarde[8] = IDS[x.mid ?? 0]; MESMOMENTS.push(x.mgarde); x.moment = false; x.selfie = false; x.film = 0; x.ferme(); x.va("contacts"); x.dit(`Partagé pour ${x.mgarde[6]} : ${dessineEmo(esc([].concat(x.mgarde[5]).join(", ")))}${(x.mid ?? 0) !== idc ? `, avec ${esc(IDS[x.mid].n)}` : ""}`); },
  // Un Moment déjà partagé change de public d'un geste.
  momentpasse(x) { const m = mesM()[$(".moment", x.el).i]; x.mpour = m[5]; x.mdeja = true; x.feuille(`<h2>Visible par</h2>${choixM("momentpasseok", m[5])}${gros("Terminé", "ferme")}`); },
  momentpose(x) { const v = $(".moment", x.el); mesM()[v.i][5] = x.mpour; v.montre(); },
  momentpasseok(x, b) { ACT.momentpour(x, b); ACT.momentpose(x); },
  // Signaler un Moment public : l'image est déjà lisible par Shhgone, rien d'autre ne part. Il disparaît tout de suite chez la personne qui signale.
  momentsig(x, b) { const k = b.dataset.k; if (SIGNALES.size >= 3) return ACT.pausesig(x, k); x.vise = k; x.feuille(`<h2>Signaler ce Moment</h2><p class="aide">Shhgone reçoit ce Moment et le motif. ${NOMS[k]} ne sait pas qui l'a signalé.</p><div role="radiogroup" aria-label="Motif">${MOTIFSM.map((t) => `<button class="ligne motif" role="radio" aria-checked="false" data-a="motifm"><span>${t}</span><i class="rad">${ic("check")}</i></button>`).join("")}</div>${gros("Signaler", "momentsigok", "", "disabled")}`); },
  motifm(x, b) { x.coche(b); $("[data-a=momentsigok]", x.el).disabled = false; },
  momentsigok(x) { const k = x.vise, v = $(".moment", x.el), enfant = /enfant/.test($(".motif[aria-checked=true]", x.el).textContent), l = PUBLICSM[k]; l.splice(v.i, 1); SIGNALES.add(k); ACT.fermemoment(x); x.ferme(); if (enfant) return x.plus(() => x.feuille(`<h2>Signalement envoyé</h2><p class="aide">Examiné en priorité. Ce Moment ne vous sera plus montré.</p><div class="recours">${ic("warning-circle")}<span>En cas de danger immédiat<b>Police : 17</b><b>Enfance en danger : 119</b></span></div>${gros("Terminé", "ferme")}`), 450); x.dit("Signalé, ce Moment ne vous sera plus montré", 0, 0, "flag"); },
  moment(x, b) {
    const k = b.dataset.k, l = momentsDe(k), mien = k === "moi"; let i = +(b.dataset.i || 0), passe = 0, t0, dernier;
    x.el.insertAdjacentHTML("beforeend", `<div class="moment" role="dialog" aria-label="Moment de ${NOMS[k]}"><div class="vuem"></div><p class="barres">${l.map(() => "<i><b></b></i>").join("")}</p><header>${mien ? av(k) : `<button class="quim" data-a="vuprofil" data-k="${k}" aria-label="Fiche de ${NOMS[k]}">${av(k)}</button>`}<span><b>${mien ? "Mon Moment" : NOMS[k]}</b><small></small></span>${PUBLICSM[k] ? `<button class="rond verre" data-a="momentsig" data-k="${k}" aria-label="Signaler ce Moment">${ic("flag")}</button>` : ""}<button class="rond verre" data-a="fermemoment" aria-label="Fermer">${ic("x")}</button></header>${mien ? `<p class="mpuces"></p>` : ""}<p class="motm"></p><footer>${mien ? `<button class="vupar" data-a="momentvus"></button><button class="supm" data-a="momentsup">${ic("trash")}Supprimer</button>` : !CONTACTS.includes(k) ? `<button class="vupar" data-a="vuajoute" data-k="${k}">${ic("plus")}Ajouter</button>` : `<input placeholder="Répondre à ${NOMS[k]}" aria-label="Répondre à ${NOMS[k]}" enterkeyhint="send" autocomplete="off">`}</footer></div>`);
    const v = $(".moment", x.el), champ = $("input", v); if (k !== "moi") momentsVus.add(k); let arret = false;
    const montre = () => { const m = l[i]; $(".vuem", v).innerHTML = imageM(m); $("small", v).innerHTML = m[2] + (m[3] === 2 && !mien ? ", modifiée" : "") + (VIEM[k] ? `, encore <em data-rebours="${finM(k)[0]}">${resteT(finM(k)[0])}</em>` : ""); $(".motm", v).innerHTML = m[1]; v.i = i; if (mien) { const u = vusDe(m), q = $(".vupar", v); q.dataset.i = i; q.innerHTML = u.length ? `<span class="rangv">${u.slice(0, 3).map(([k]) => av(k)).join("")}</span><span>Vu par <b>${u.length}</b></span>${ic("caret-right")}` : `${ic("eye")}Aucune vue`; q.disabled = !u.length; $(".mpuces", v).innerHTML = `<button data-a="momentpasse" aria-label="Visible par ${esc(m[5])}. Changer">${icPour(m[5])}${dessineEmo([].concat(m[5]).join(", "))}${ic("caret-right")}</button><span>${ic("hourglass-medium")}Encore ${m[6]}</span>`; } passe = 0; $$(".barres b", v).forEach((q, n) => { q.style.scale = `${n < i ? 1 : 0} 1`; }); };
    v.montre = montre; const va = (n) => { if (n < 0) { passe = 0; return; } if (n >= l.length) return ACT.fermemoment(x); i = n; montre(); };
    const tic = (t) => { if (!v.isConnected) return; if (dernier && !arret && !$(".feuille", x.el) && document.activeElement !== champ) passe += t - dernier; dernier = t; const q = $$(".barres b", v)[i], D = (l[i][7] || 5) * 1000; q.style.scale = `${Math.min(1, passe / D)} 1`; if (passe >= D) va(i + 1); requestAnimationFrame(tic); };
    $(".vuem", v).onpointerdown = (e) => { arret = true; t0 = e.timeStamp; }; $(".vuem", v).onpointerup = (e) => { arret = false; if (document.activeElement === champ) return champ.blur(); if (e.timeStamp - t0 > 260) return; const r = v.getBoundingClientRect(); va(i + (e.clientX - r.left < r.width / 3 ? -1 : 1)); }; $(".vuem", v).onpointercancel = () => { arret = false; };
    if (champ) champ.onkeydown = (e) => { e.stopPropagation(); if (e.key !== "Enter" || !champ.value.trim()) return; const m = esc(champ.value.trim()); v.remove(); x.va("conversation", { qui: k }); x.ajoute(`<span class="citation"><b>Son Moment</b>${l[i][1] || "Photo"}</span>${m}`); };
    montre(); requestAnimationFrame(tic);
  },
  // Qui a vu : toucher ouvre la fiche ; tirer à gauche écrit à tous, à droite ajoute un hors-contact (montré une fois).
  momentvus(x, b) {
    const u = vusDe(mesM()[b.dataset.i]), ami = ([k]) => CONTACTS.includes(k), c = u.filter(ami), a = u.filter((z) => !ami(z));
    const li = ([k, t]) => { const oui = CONTACTS.includes(k); return `<div class="vuq" data-k="${k}"><span class="vua g aj">${oui ? "" : ic("plus") + "Ajouter"}</span><span class="vua dr">Écrire${ic("chat-circle-dots!")}</span><div class="vuf"><button class="vup" data-a="vuprofil" data-k="${k}" aria-label="Profil de ${NOMS[k]}">${oui ? avs(k) : av(k)}<span><b>${NOMS[k]}</b><small>${t}</small></span>${ic("caret-right")}</button></div></div>`; };
    x.feuille(`<h2>Vu par ${u.length}</h2>${c.length ? section(`Contacts<em>${c.length}</em>`, ...c.map(li)) : ""}${a.length ? section(`Hors contacts<em>${a.length}</em>`, ...a.map(li)) : ""}`); $$(".vuq", x.el).forEach((r) => { const oui = CONTACTS.includes(r.dataset.k); r.onpointerdown = (e) => tireLigne(x, r, e, { d: () => ACT.vuecrit(x, r), g: oui ? 0 : () => ACT.vuajoute(x, r) }); });
    const p = $(".vuq .vua.aj:not(:empty)", x.el)?.parentNode; if (p && !x.vumontre && !fige()) { x.vumontre = true; x.plus(() => { if (!p.isConnected) return; const c = $(".vuf", p); p.dataset.vers = "g"; c.animate([{}, { transform: "translateX(64px)", offset: .25 }, { transform: "none", offset: .5 }, { transform: "translateX(-64px)", offset: .75 }, {}], { duration: 1500, easing: "ease-in-out" }); x.plus(() => (p.dataset.vers = "d"), 750); }, 600); }
  },
  vuecrit(x, b) { const k = b.dataset.k; if (!CONTACTS.includes(k)) return ACT.ajouter(x, b); ACT.fermemoment(x); x.ferme(); x.va("conversation", { qui: k }); },
  vuajoute(x, b) { const k = b.dataset.k; if (CONTACTS.includes(k)) return ACT.vuecrit(x, b); const s = $(`.vuq[data-k="${k}"] .vup small`, x.el), r = b.matches?.("button") && b; if (s) s.textContent = "Demande envoyée"; if (r) { r.disabled = true; $(".ic", r).outerHTML = ic("check"); r.lastChild.data = "Demandé"; } x.dit(`Demande envoyée à ${NOMS[k]}`, 0, 0, "demande"); },
  // La fiche d'une personne hors contacts : l'âge de son identité, ses Moments publics en cours, et l'ajouter, la signaler ou la bloquer.
  vuprofil(x, b) {
    const k = b.dataset.k; if (CONTACTS.includes(k)) { ACT.fermemoment(x); x.qui = k; return x.lafiche(); } const l = momentsDe(k);
    x.feuille(`${hautFiche(k, { actes: [["plus", "Ajouter", `data-a="vuajoute" data-k="${k}"`], ["flag", "Signaler", `data-a="signaler" data-k="${k}"`], ["prohibit", "Bloquer", `data-a="vubloque" data-k="${k}"`]] })}${l.length ? `<h3 class="titreg">Moments publics</h3><div class="mprofil n${Math.min(3, l.length)}">${l.map((m, i) => `<button data-a="momentde" data-k="${k}" data-i="${i}" aria-label="Moment ${i + 1}">${imageM(m)}<span>${m[1] ? `<b>${m[1]}</b>` : ""}${m[2]}</span></button>`).join("")}</div>` : ""}`);
  },
  vubloque(x, b) { x.vise = b.dataset.k; x.sur(`Bloquer ${NOMS[x.vise]} ?`, "Cette personne ne peut plus écrire, avec aucune de ses identités, et ses Moments ne s'affichent plus.", "Bloquer", "vubloqueoui", "ferme"); },
  vubloqueoui(x) { const k = x.vise; BLOQUES.unshift([k, new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "short" })]); x.ferme(); ACT.fermemoment(x); x.dit("Personne bloquée", 0, 0, "prohibit"); },
  momentde(x, b) { ACT.fermemoment(x); x.ferme(); ACT.moment(x, b); },
  fermemoment(x) { const v = $(".moment", x.el); if (!v) return; v.remove(); if (x.nom === "contacts") relit(x); },
  momentsup(x) { MESMOMENTS.splice(MESMOMENTS.indexOf(mesM()[$(".moment", x.el).i]), 1); ACT.fermemoment(x); x.dit("Moment supprimé partout"); },
});
SAISIE.legende = () => {};
// Le même flou que « Flouter » dans la retouche : les pixels sont remplacés, l'original ne part pas.
const flouteVisage = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => { const s = document.createElement("canvas"), g = s.getContext("2d"), p = document.createElement("canvas"); s.width = i.width; s.height = i.height; p.width = 26; p.height = Math.round(26 * i.height / i.width); p.getContext("2d").drawImage(i, 0, 0, p.width, p.height); g.drawImage(i, 0, 0); g.ellipse(i.width * .513, i.height * .455, i.width * .23, i.width * .31, 0, 0, 7); g.clip(); g.imageSmoothingEnabled = false; g.drawImage(p, 0, 0, s.width, s.height); ok(s.toDataURL("image/jpeg", .92)); }; i.src = src; });

// Depuis n'importe quel onglet : tirer la poignée de la barre du bas vers le haut ouvre l'appareil photo d'un Moment.
addEventListener("pointerdown", (e) => {
  const n = e.target.closest?.(".onglets"), x = n && apps.find((a) => a.el.contains(n)); if (!x || $(".prisevue,.feuille", x.el)) return;
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width; let d = 0, r;
  suis(e, (f) => {
    const dy = (e.clientY - f.clientY) * k; if (!r && (dy < 10 || Math.abs(f.clientX - e.clientX) * k > dy)) return;
    clearTimeout(x.appui); r ||= (n.insertAdjacentHTML("beforebegin", `<i class="hisse">${ic("camera")}</i>`), n.previousElementSibling); d = Math.max(0, dy);
    const p = Math.min(1, d / 70); n.style.transform = `translateY(${-resiste(d, 90)}px)`; r.style.cssText = `opacity:${p};scale:${.6 + .4 * p};translate:0 ${-resiste(d, 90)}px`; r.classList.toggle("pret", p === 1);
  }, (f) => {
    if (!r) return; avale(x); r.remove(); const de = n.style.transform; n.style.transform = ""; n.animate([{ transform: de }, { transform: "none" }], elan(d, 0, .9));
    if (d >= 70 && f.type === "pointerup") ACT.momentneuf(x);
  });
});
