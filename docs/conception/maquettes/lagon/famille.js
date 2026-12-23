// Famille : pas besoin d'un groupe. Chaque proche accepte d'entrer, choisit ce qu'il montre et voit qui partage quoi.
const PROCHES = new Map([["papa", ["À la maison", 63, 30]], ["sarah", ["En route, 12 min", 28, 60]], ["max", ["Ne partage pas"]]]);
const LIEUX = { Maison: 1, École: 0, Travail: 0 }; let montre = false, secours = false;
const pinsFamille = () => [...PROCHES].filter(([, v]) => v[1]).map(([k, [, l, t]]) => `<span class="pin vivant" style="left:${l}%;top:${t}%">${av(k)}</span>`).join("") + (montre || secours ? `<span class="pin vivant" style="left:46%;top:46%">${av("moi")}</span>` : "");
const carteFamille = () => `<button class="famille" data-va="famille"><span class="pile">${[...PROCHES.keys()].slice(0, 3).map((k) => av(k)).join("")}</span><span><b>Famille</b><small>${PROCHES.size} proche${PROCHES.size > 1 ? "s" : ""}</small></span>${ic("caret-right")}</button>`;
const inter = (i, t, a, v, d = "") => `<button role="switch" aria-checked="${!!v}" data-a="${a}" ${d}>${ic(i)}<span>${t}</span><i class="int"></i></button>`;
ECRANS.famille = () => page("Famille", `<button class="minicarte haute" data-a="cartefamille" aria-label="Agrandir la carte">${PLAN}${pinsFamille()}</button>
  ${gr(...[...PROCHES].map(([k, [e]]) => `<button data-a="proche" data-k="${k}">${av(k)}<span>${NOMS[k]}</span><small>${e}</small></button>`), rg("user-plus", "Ajouter un proche", "", "ajouteproche"))}
  ${section("Ce que je montre", inter("map-pin", "Ma position en direct", "montre", montre), rg("bell", "Dire quand j'arrive", Object.keys(LIEUX).filter((l) => LIEUX[l]).join(", ") || "Jamais", "arrivees"))}`, "contacts")
  .replace('class="defile bas"', 'class="defile bas pourSos"') + `<div class="sosfixe">${secours ? `<button class="sos envoye" data-a="finaide">${ic("check")}<b>Je vais bien</b></button><p>Ta famille voit ta position en direct</p>` : `<button class="sos" aria-label="Appel à l'aide, maintenir appuyé"><i></i>${ic("lifebuoy")}<span><b>Appel à l'aide</b><small>Garde le doigt appuyé</small></span></button><p>Danger immédiat : appelle le 112</p>`}</div>`;
window.tientSos = (x) => {
  const b = $(".sos:not(.envoye)", x.el); if (!b) return; let t;
  const part = () => { if (b.classList.contains("tenu")) return; b.classList.add("tenu"); t = setTimeout(() => { secours = true; navigator.vibrate?.(80); x.va("famille"); }, 1500); }, lache = () => { clearTimeout(t); b.classList.remove("tenu"); };
  b.onpointerdown = part; b.onpointerup = b.onpointerleave = b.onpointercancel = b.onblur = b.onkeyup = lache; b.oncontextmenu = (e) => e.preventDefault(); b.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); part(); } };
};
Object.assign(ACT, {
  cartefamille(x) { carte(x, pinsFamille(), `<div class="piedcercle verre">${[...PROCHES].map(([k, [e]]) => `<p>${av(k)}<b>${NOMS[k]}</b><span>${e}</span></p>`).join("")}</div>`); },
  montre(x, b) { montre = !montre; b.setAttribute("aria-checked", montre); $(".haute", x.el).innerHTML = PLAN + pinsFamille(); },
  arrivees(x) { x.feuille(`<h2>Dire quand j'arrive</h2>${gr(...Object.keys(LIEUX).map((l) => inter("map-pin", l, "lieu", LIEUX[l], `data-l="${l}"`)))}<p class="sousgr">Ta famille est prévenue quand tu y es. Ton trajet reste privé.</p>${gros("C'est bon", "arriveesok")}`); },
  lieu(x, b) { const l = b.dataset.l; LIEUX[l] ^= 1; b.setAttribute("aria-checked", !!LIEUX[l]); },
  arriveesok(x) { x.va("famille"); },
  proche(x, b) { const k = b.dataset.k; x.feuille(`<div class="fiche">${av(k)}<h2>${NOMS[k]}<small>${PROCHES.get(k)[0]}</small></h2></div><button class="ligne d" data-a="retireproche" data-k="${k}"><span>Retirer de la famille</span></button>`); },
  retireproche(x, b) { PROCHES.delete(b.dataset.k); x.va("famille"); },
  ajouteproche(x) { const l = CONTACTS.filter((k) => !PROCHES.has(k) && !partis.has(k) && !caches.has(k)); x.feuille(`<h2>Ajouter un proche</h2>${l.length ? gr(...l.map((k) => `<button data-a="demandeproche" data-k="${k}">${av(k)}<span>${NOMS[k]}</span></button>`)) : `<p class="vide">Tous tes contacts y sont déjà</p>`}`); },
  demandeproche(x, b) { PROCHES.set(b.dataset.k, ["Pas encore accepté"]); x.va("famille"); },
  finaide(x) { secours = false; x.va("famille"); },
});
