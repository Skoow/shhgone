// Cercle famille : réglage d'un groupe. Chacun choisit ce qu'il montre, et tout le monde voit qui voit quoi.
GROUPES.famille.cercle = { papa: ["À la maison", 63, 30], sarah: ["En route, 12 min", 28, 60] };
const LIEUX = { Maison: 1, École: 0, Travail: 0 }, cercleDe = (q) => GROUPES[q]?.cercle;
const piedCercle = (q) => `<div class="piedcercle verre">${GROUPES[q].m.filter((k) => k !== "moi").map((k) => `<p>${av(k)}<b>${NOMS[k]}</b><span>${cercleDe(q)[k]?.[0] || "Ne partage pas"}</span></p>`).join("")}</div>`;
const pinsCercle = (q) => Object.entries(cercleDe(q)).map(([k, [, l, t]]) => `<span class="pin vivant" style="left:${l}%;top:${t}%">${av(k)}</span>`).join("") + (directs.get(q) & 1 ? `<span class="pin vivant" style="left:46%;top:46%">${av("moi")}</span>` : "");
const carteCercle = (q) => `<button class="minicarte" data-a="cartecercle" aria-label="Agrandir la carte">${PLAN}${pinsCercle(q)}</button>`;
const lieuxChoisis = () => Object.keys(LIEUX).filter((l) => LIEUX[l]).join(", ") || "Aucun lieu";
const lignesCercle = (q) => ligneDirect(q) + `<button class="ligne" data-a="arrivees"><span>Dire quand j'arrive</span><small>${lieuxChoisis()}${ic("caret-right")}</small></button><button class="ligne d" data-a="aide"><span>Appel à l'aide</span>${ic("lifebuoy")}</button>`;
const swCercle = (g) => `<button role="switch" aria-checked="${!!g.cercle}" data-a="cercle">${ic("users-three")}<span>Cercle famille</span><i class="int"></i></button>`;
Object.assign(ACT, {
  cartecercle(x) { carte(x, pinsCercle(x.qui), piedCercle(x.qui)); },
  arrivees(x) { x.feuille(`<h2>Dire quand j'arrive</h2>${gr(...Object.keys(LIEUX).map((l) => `<button role="switch" aria-checked="${!!LIEUX[l]}" data-a="lieu" data-l="${l}">${ic("map-pin")}<span>${l}</span><i class="int"></i></button>`))}<p class="sousgr">Ton téléphone reconnaît le lieu et prévient le groupe. Le trajet n'est pas partagé.</p>`); },
  lieu(x, b) { const l = b.dataset.l; LIEUX[l] ^= 1; b.setAttribute("aria-checked", !!LIEUX[l]); },
  cercle(x, b) { const g = GROUPES[x.qui]; g.cercle = g.cercle ? null : {}; if (!g.cercle) directs.delete(x.qui); b.setAttribute("aria-checked", !!g.cercle); ligneSys(x, g.cercle ? "Tu as ouvert le cercle famille" : "Tu as fermé le cercle famille"); },
  aide(x) {
    x.feuille(`<div class="aide2"><h2>Appel à l'aide</h2><p>Tout le groupe reçoit ta position en direct, et les téléphones sonnent.</p><button class="sos" aria-label="Maintenir pour appeler à l'aide"><i></i><b>Maintenir</b></button><p class="petit">En danger immédiat, appelle le 112.</p></div>`);
    const b = $(".sos", x.el); let t;
    const part = () => { if (b.classList.contains("tenu")) return; b.classList.add("tenu"); t = setTimeout(() => envoieAide(x), 1500); }, lache = () => { clearTimeout(t); b.classList.remove("tenu"); };
    b.onpointerdown = part; b.onpointerup = b.onpointerleave = b.onpointercancel = lache; b.oncontextmenu = (e) => e.preventDefault();
    b.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); part(); } }; b.onkeyup = b.onblur = lache;
  },
  finaide(x, b) { directs.delete(x.qui); b.closest(".b").querySelector(".secours").classList.add("fini"); b.previousElementSibling.textContent = "C'est fini, tout va bien"; b.remove(); ligneSys(x, "Tu ne partages plus ta position"); },
});
function envoieAide(x) {
  x.ferme(); directs.set(x.qui, 1); navigator.vibrate?.(80);
  x.ajoute(`<div class="secours"><button class="minicarte" data-a="cartecercle" aria-label="Ouvrir la carte">${PLAN}<span class="pin vivant">${av("moi")}</span></button><b>${ic("lifebuoy")}Hugo a besoin d'aide</b><span>Position en direct</span><button class="dansb" data-a="finaide">Je vais bien</button></div>`, "riche");
}
