"use strict";
/* Shhgone : aucune bibliothèque, aucune requête. */

/* Les morceaux de l'app dans les deux atlas : x, y, largeur, hauteur, rayons, contour de l'heure. « + » : second état. */
const ATLAS={
  heure:[966,1286,243,65,[21,21,21,6],[187.7,36.3,45.7,20]],
  dessert:[1217,1286,249,65,[21,21,6,21],[169.5,36.3,69.7,20]],
  lac:[916,246,296,184,[21,21,6,21],[217.3,154,69.7,20]],
  vocal:[1648,929,264,85,[21,21,21,6],[209.3,57,45.7,20]],
  "vocal+":[4,1033,264,85,[21,21,21,6],[209.3,57,45.7,20]],
  merci:[1834,1126,161,65,[21,21,21,6],[80,36.3,45.7,20]],
  zoe:[1340,636,198,138,[21,21,21,6],[143.3,110,45.7,20]],
  "zoe+":[1546,636,198,138,[21,21,21,6],[143.3,110,45.7,20]],
  code:[1474,1286,219,65,[21,21,21,6],[163.3,36.3,45.7,20]],
  sondage:[4,4,258,234,[21,21,21,6],[203.3,205.8,45.7,20]],
  "sondage+":[270,4,258,234,[21,21,21,6],[203.3,205.8,45.7,20]],
  protege:[796,636,264,143,[21,21,21,6],[209.3,114.1,45.7,20]],
  "protege+":[1068,636,264,143,[21,21,21,6],[209.3,113.7,45.7,20]],
  scelle:[446,929,264,92,[21,21,21,6],[209.3,63.9,45.7,20]],
  rdv:[912,453,268,167,[21,21,6,21],[189.3,138.1,69.7,20]],
  devis:[1752,636,226,138,[21,21,21,6],[171,110,45.7,20]],
  lmax:[1262,1033,358,72,[24,24,24,24]],
  llina:[1628,1033,358,72,[24,24,24,24]],
  lfam:[4,1126,358,72,[24,24,24,24]],
  lawa:[370,1126,358,72,[24,24,24,24]],
  lclub:[736,1126,358,72,[24,24,24,24]],
  llacw:[1102,1126,358,72,[24,24,24,24]],
  lnoe:[1468,1126,358,72,[24,24,24,24]],
  lines:[4,1206,358,72,[24,24,24,24]],
  lpapa:[370,1206,358,72,[24,24,24,24]],
  duree:[472,1512,340,46,[22,22,22,22]],
  "duree+":[820,1512,340,46,[22,22,22,22]],
  instant:[1758,4,256,189,[21,21,21,6],[198.3,160,45.7,20]],
  pain:[276,1033,148,83,[21,21,21,6],[93.2,54.8,45.7,20]],
  occupe:[1816,1206,201,65,[21,21,6,21],[121.4,36.3,69.7,20]],
  mange:[432,1033,154,83,[21,21,21,6],[98.4,54.8,45.7,20]],
  dossier:[1701,1286,169,65,[21,21,6,21],[89.5,36.3,69.7,20]],
  libre15:[1878,1286,152,65,[21,21,21,6],[97.2,36.3,45.7,20]],
  envoyer:[4,1366,171,65,[21,21,21,6],[115.4,36.3,45.7,20]],
  relu:[183,1366,216,65,[21,21,6,21],[136.4,36.3,69.7,20]],
  decale:[594,1033,201,83,[21,21,21,6],[151.9,54.8,39.1,20]],
  dispo:[407,1366,198,65,[21,21,21,6],[142.9,36.3,45.7,20]],
  oui:[613,1366,225,65,[21,21,6,21],[145.3,36.3,69.7,20]],
  prix:[846,1366,210,65,[21,21,21,6],[154.6,36.3,45.7,20]],
  musique:[803,1033,241,83,[21,21,21,6],[186.1,54.8,45.7,20]],
  moi1:[1064,1366,191,65,[21,21,6,21],[111.4,36.3,69.7,20]],
  porte:[1052,1033,202,83,[21,21,21,6],[146.8,54.8,45.7,20]],
  rentre:[1263,1366,148,65,[21,21,21,6],[67.2,36.3,45.7,20]],
  rentre2:[1419,1366,145,65,[21,21,6,21],[65.8,36.3,69.7,20]],
  ecrit:[1920,929,66,38,[19,19,19,6]],
  saisie:[631,1439,340,60,[30,30,30,30]],
  alina:[1278,794,96,96,[35,35,35,35]],
  amax:[1382,794,96,96,[35,35,35,35]],
  asarah:[1486,794,96,96,[35,35,35,35]],
  apapa:[1590,794,96,96,[35,35,35,35]],
  h1:[1694,794,96,96,[35,35,35,35]],
  h2:[1798,794,96,96,[35,35,35,35]],
  h3:[1902,794,96,96,[35,35,35,35]],
  h4:[4,929,96,96,[35,35,35,35]],
  heure2:[1572,1366,243,65,[21,21,6,21],[163.7,36.3,69.7,20]],
  dessert2:[4,1439,249,65,[21,21,21,6],[193.5,36.3,45.7,20]],
  lac2:[1188,453,256,156,[21,21,21,6],[201.3,126,45.7,20]],
  lac1:[1452,453,256,156,[21,21,6,21],[177.3,126,69.7,20]],
  merci2:[1823,1366,135,65,[21,21,6,21],[56,36.3,69.7,20]],
  merci1:[261,1439,135,65,[21,21,21,6],[80,36.3,45.7,20]],
  code2:[404,1439,219,65,[21,21,6,21],[139.3,36.3,69.7,20]],
  galerie:[652,246,256,189,[21,21,21,6],[198.3,160,45.7,20]],
  g1:[1868,246,150,150,[26,26,26,26]],
  g2:[1716,453,150,150,[26,26,26,26]],
  g3:[1874,453,150,150,[26,26,26,26]],
  g4:[4,636,150,150,[26,26,26,26]],
  g5:[162,636,150,150,[26,26,26,26]],
  g6:[320,636,150,150,[26,26,26,26]],
  essais:[640,453,264,171,[21,21,21,6],[209.3,142.4,45.7,20]],
  echec:[718,1286,240,68,[21,21,21,6]],
  ouvert:[1366,929,274,89,[21,21,21,6],[218.8,60.1,45.7,20]],
  tout:[652,794,300,120,[28,28,28,28]],
  jetable:[736,1206,358,72,[24,24,24,24]],
  cnom:[108,929,330,96,[32,32,32,10]],
  ct1:[1102,1206,230,72,[24,24,24,24]],
  ct2:[1340,1206,230,72,[24,24,24,24]],
  ct3:[1578,1206,230,72,[24,24,24,24]],
  ct4:[4,1286,230,72,[24,24,24,24]],
  ct5:[242,1286,230,72,[24,24,24,24]],
  ct6:[480,1286,230,72,[24,24,24,24]],
  fnum:[4,453,310,175,[26,26,26,26]],
  fmail:[322,453,310,175,[26,26,26,26]],
  fsms:[960,794,310,113,[26,26,26,26]],
  facces:[478,636,310,146,[26,26,26,26]],
  fk1:[979,1439,226,54,[20,20,20,20]],
  fk2:[1213,1439,226,54,[20,20,20,20]],
  fk3:[1447,1439,226,54,[20,20,20,20]],
  fk4:[1681,1439,226,54,[20,20,20,20]],
  fk5:[4,1512,226,54,[20,20,20,20]],
  fk6:[238,1512,226,54,[20,20,20,20]],
  k1:[536,4,566,217,[20,20,20,6]],
  k2:[4,794,640,127,[20,20,20,6]],
  k3:[1220,246,640,181,[20,20,20,6]],
  k4:[718,929,640,91,[20,20,20,6]],
  k5:[1110,4,640,217,[20,20,20,6]],
  k6:[4,246,640,199,[20,20,20,6]],
  toi:[4,1574,338,92,[21,21,6,21],[0,0,73,20]],
  toi2:[350,1574,338,92,[21,21,21,6],[0,0,47,20]],
  nomv:[700,1574,330,96,[32,32,32,10]]
};

const IMAGES={lina:"img/lina.webp",max:"img/max.webp",papa:"img/papa.webp",awa:"img/awa.webp",sarah:"img/sarah.webp",noe:"img/noe.webp",ines:"img/ines.webp",zoe:"img/zoe.webp",hugo:"img/hugo.webp",hugo2:"img/hugo2.webp",hugo3:"img/hugo3.webp",lac:"img/lac.webp",coeur:"img/coeur.webp",rire:"img/rire.webp"};
// Briques de l'app (mêmes formes que la maquette).
const ic=(n,c="")=>`<svg class="ic ${c}" aria-hidden="true" viewBox="0 0 256 256"><use href="#i-${n}"/></svg>`;
const NOM={lina:"Lina",max:"Max",papa:"Papa",awa:"Awa",sarah:"Sarah",noe:"Noé",hugo:"Hugo",zoe:"Zoé",ines:"Inès"};
const av=(k,l)=>`<span class="av"><img src="${IMAGES[k]}" alt=""><b>${l||NOM[k][0]}</b></span>`;
const grp=(a,b)=>`<span class="av grp">${av(a)}${av(b)}</span>`;
const VF=ic("ok","vf");
const co=lu=>`<svg class="co ${lu?"lu":""}" viewBox="0 0 19 12" aria-hidden="true"><path d="M1.500 6.500 5 10l7-8M8.500 9.500 9 10l8-8"/></svg>`;
const mince=(k,d)=>`<svg class="mince ${d?"va":""}" aria-hidden="true" style="${d?`--d:${d}s`:`--k:${k}`}"><rect pathLength="1"/></svg>`;
const pied=(h,{moi,k,d,vu=1,plus=""}={})=>`<div class="pied"><span>${plus}${h}${moi?co(vu):""}${k!=null||d?mince(k,d):""}</span></div>`;
const bulle=(t,h,o={})=>`<div class="b ${o.moi?"moi":""} ${o.c||""}"><div class="peau">${o.de?`<b class="de ${o.de=="Papa"?"v":""}">${o.de}</b>`:""}${t}${pied(h,o)}${o.r?reaction(o.r):""}</div></div>`;
const reaction=r=>`<span class="reaction"><span><svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0C0 3 10 .8 10 5S0 7 0 10Z"/></svg><img src="${IMAGES[r]}" alt=""></span></span>`;
const ONDE="M0 17L0.0 12.8C3.5 12.8 3.5 12.4 6.9 12.4C10.4 12.4 10.4 7.3 13.8 7.3C17.3 7.3 17.3 14.0 20.7 14.0C24.1 14.0 24.1 13.4 27.6 13.4C31.1 13.4 31.1 14.9 34.5 14.9C38.0 14.9 38.0 6.0 41.4 6.0C44.8 6.0 44.8 11.5 48.3 11.5C51.8 11.5 51.8 7.6 55.2 7.6C58.7 7.6 58.7 14.0 62.1 14.0C65.5 14.0 65.5 11.2 69.0 11.2C72.5 11.2 72.5 6.8 75.9 6.8C79.3 6.8 79.3 8.0 82.8 8.0C86.3 8.0 86.3 6.7 89.7 6.7C93.2 6.7 93.2 14.4 96.6 14.4C100.0 14.4 100.0 9.5 103.4 9.5C106.8 9.5 106.8 14.3 110.3 14.3C113.8 14.3 113.8 2.4 117.2 2.4C120.7 2.4 120.7 13.5 124.1 13.5C127.5 13.5 127.5 13.2 131.0 13.2C134.4 13.2 134.4 12.9 137.9 12.9C141.4 12.9 141.4 6.4 144.8 6.4C148.3 6.4 148.3 8.0 151.7 8.0C155.1 8.0 155.1 10.1 158.6 10.1C162.1 10.1 162.1 13.9 165.5 13.9C168.9 13.9 168.9 13.2 172.4 13.2C175.9 13.2 175.9 7.7 179.3 7.7C182.8 7.7 182.8 13.4 186.2 13.4C189.6 13.4 189.6 9.9 193.1 9.9C196.6 9.9 196.6 15.2 200.0 15.2L200.0 18.8C196.6 18.8 196.6 24.1 193.1 24.1C189.6 24.1 189.6 20.6 186.2 20.6C182.8 20.6 182.8 26.3 179.3 26.3C175.9 26.3 175.9 20.8 172.4 20.8C168.9 20.8 168.9 20.1 165.5 20.1C162.1 20.1 162.1 23.9 158.6 23.9C155.1 23.9 155.1 26.0 151.7 26.0C148.3 26.0 148.3 27.6 144.8 27.6C141.4 27.6 141.4 21.1 137.9 21.1C134.4 21.1 134.4 20.8 131.0 20.8C127.5 20.8 127.5 20.5 124.1 20.5C120.7 20.5 120.7 31.6 117.2 31.6C113.8 31.6 113.8 19.7 110.3 19.7C106.8 19.7 106.8 24.5 103.4 24.5C100.0 24.5 100.0 19.6 96.6 19.6C93.2 19.6 93.2 27.3 89.7 27.3C86.3 27.3 86.3 26.0 82.8 26.0C79.3 26.0 79.3 27.2 75.9 27.2C72.5 27.2 72.5 22.8 69.0 22.8C65.5 22.8 65.5 20.0 62.1 20.0C58.7 20.0 58.7 26.4 55.2 26.4C51.8 26.4 51.8 22.5 48.3 22.5C44.8 22.5 44.8 28.0 41.4 28.0C38.0 28.0 38.0 19.1 34.5 19.1C31.1 19.1 31.1 20.6 27.6 20.6C24.1 20.6 24.1 20.0 20.7 20.0C17.3 20.0 17.3 26.7 13.8 26.7C10.4 26.7 10.4 21.6 6.9 21.6C3.5 21.6 3.5 21.2 0.0 21.2Z";
const onde=()=>`<div class="onde"><svg viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"><path d="${ONDE}"/></svg><svg class="lu" viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"><path d="${ONDE}"/></svg></div>`;
const vocal=(h,o={})=>bulle(`<div class="voc"><button type="button" data-a="ecoute" aria-label="Écouter le vocal">${ic("play")}</button>${onde()}</div>`,h,o);
const ETAT=`<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.8 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div>`;
const fige=matchMedia("(prefers-reduced-motion:reduce)").matches;
const VITE="cubic-bezier(.22,1,.36,1)";
const sonde=(q,l,moi)=>{const m=Math.max(...l.map(x=>x[1]));return `<div class="sond"><b>${q}</b>${l.map(([t,n],i)=>`<button type="button" data-a="vote" data-n="${n}" aria-pressed="${i===moi}" style="--p:${n/m}"><span>${t}</span><em>${n||""}</em></button>`).join("")}</div>`};
function voter(b){const l=[...b.parentNode.querySelectorAll("button")],a=l.find(x=>x.getAttribute("aria-pressed")=="true");if(a){a.dataset.n--;a.setAttribute("aria-pressed","false")}if(a!==b){b.dataset.n++;b.setAttribute("aria-pressed","true")}const m=Math.max(1,...l.map(x=>+x.dataset.n));l.forEach(x=>{x.style.setProperty("--p",x.dataset.n/m);x.querySelector("em").textContent=+x.dataset.n||""})}
function lireVocal(b,ms=5200){const o=b.parentNode.querySelector(".onde");if(b._r){cancelAnimationFrame(b._r);b._r=0;b.innerHTML=ic("play");b.setAttribute("aria-label","Écouter le vocal");return}const t0=performance.now()-(b._p||0)*ms;b.innerHTML=ic("pause");b.setAttribute("aria-label","Mettre en pause");(function f(t){const p=Math.min(1,Math.max(0,(t-t0)/ms));b._p=p;o.style.setProperty("--p",p*100);if(p<1&&b.isConnected)b._r=requestAnimationFrame(f);else{b._r=0;b._p=0;b.innerHTML=ic("play");setTimeout(()=>o.style.setProperty("--p",0),400)}})(performance.now())}
const fini=(a,ms)=>Promise.race([a.finished.catch(()=>{}),new Promise(r=>setTimeout(r,ms+120))]);
// Un message s'efface sur lui-même, de gauche à droite, puis la place se referme.
function efface(b){if(!b||b._e)return Promise.resolve();b._e=1;const h=b.offsetHeight;if(fige){b.remove();return Promise.resolve()}
  const m="linear-gradient(90deg,transparent 33%,#000 60%)";b.style.webkitMaskImage=b.style.maskImage=m;b.style.webkitMaskSize=b.style.maskSize="300% 100%";
  return fini(b.animate([{maskPosition:"100% 0",webkitMaskPosition:"100% 0"},{maskPosition:"0 0",webkitMaskPosition:"0 0"}],{duration:620,easing:"ease-in-out",fill:"forwards"}),620).then(()=>{b.style.overflow="hidden";return fini(b.animate([{height:h+"px",marginBottom:0},{height:0,marginBottom:"-6px"}],{duration:260,easing:VITE,fill:"forwards"}),260)}).then(()=>b.remove())}

// L'app essayable : une seule instance, qui passe d'un emplacement à l'autre.
const attend=ms=>new Promise(r=>setTimeout(r,ms));
const DUREES=[["Dès lu",5],["1 h",12],["1 jour",22],["7 jours",40]];
const REPONSES=["Ça marche, à tout à l'heure !","Oui, je m'en occupe.","Haha, d'accord.","Parfait, merci !"];
class Mini{
  constructor(el){this.el=el;this.d=1;this.id=0;this.n=0;this.fils={};this.tempo=0;this.quand=()=>{};
    el.addEventListener("click",e=>{const b=e.target.closest("[data-a]");if(b&&el.contains(b)&&this[b.dataset.a])this[b.dataset.a](b)});
    el.addEventListener("submit",e=>{e.preventDefault();if(e.target.matches(".motc"))this.repond(e.target);else this.envoie()});
    el.addEventListener("input",e=>{if(e.target.matches(".saisie input"))this.boutons()});
    this.va("liste")}
  $(s){return this.el.querySelector(`:scope>${s}:not(.part)`)||this.el.querySelector(`:scope>:not(.part) ${s}`)}
  h(){return "18:06"}
  // Écrans
  va(v,q,sens=1){clearInterval(this.chr);cancelAnimationFrame(this.pouls);if(this.ec=="conv")this.fils[this.qui]=this.$(".fil");
    this.ec=v;if(q)this.qui=q;const a=this.$(".vue"),n=document.createElement("div");n.className="vue"+(v=="appel"||v=="entrant"?" appel":"")+(this.video&&v=="appel"?" film":"");n.innerHTML=this["v_"+v]();
    this.el.dataset.ec=v;if(!this.$(".etat"))this.el.insertAdjacentHTML("beforeend",ETAT);
    this.el.insertBefore(n,this.$(".etat"));
    if(v=="conv"){const f=this.fils[this.qui];if(f)n.querySelector(".fil").replaceWith(f);this.bas(1)}
    if(a){a.inert=true;a.classList.add("part");setTimeout(()=>a.remove(),fige?0:230);if(!fige){const x=v=="appel"||v=="entrant"?0:sens;n.animate([{transform:x?`translateX(${60*x}px)`:"scale(.96)",opacity:0},{}],{duration:300,easing:VITE});a.animate([{},{transform:x?`translateX(${-40*x}px)`:"none",opacity:0}],{duration:200,fill:"forwards"})}}
    if(v=="appel"){this.bat();this.quand("appel")}if(v=="entrant")this.bat();if(v=="conv")this.quand("conv")}
  v_liste(){const l=(k,p,n,t,h,nb,c="")=>`<button type="button" class="li ${nb?"nl":""}" ${c}>${p}<span class="m"><b>${n}</b><span>${t}</span></span><span class="f">${h}${nb?`<span class="past">${nb}</span>`:""}</span></button>`;
    const lu=k=>this.fils[k]?0:1;
    return `<div class="papier"></div><div class="tete"><h3>Discussions</h3><span class="dem">${av("ines")}<b>1</b></span></div><div class="cherche">${ic("loupe")}Rechercher</div><div class="filtres"><button type="button" data-a="filtre" data-f="" aria-pressed="true">Toutes</button><button type="button" data-a="filtre" data-f="c" aria-pressed="false">Conversations</button><button type="button" data-a="filtre" data-f="g" aria-pressed="false">Groupes</button></div><div class="liste">${
      l("max",av("max"),`Max ${VF}`,"Message protégé","16:20",lu("max"),'data-a="ouvre" data-q="max" data-t="c"')+
      l("lina",av("lina"),`Lina ${VF}`,"<span>Tu arrives à quelle heure ?</span>","18:05",lu("lina"),'data-a="ouvre" data-q="lina" data-t="c"')+
      l("fam",grp("papa","max"),"Famille","Papa : on mange à 20 h","17:48",lu("famille")*2,'data-a="ouvre" data-q="famille" data-t="g"')+
      l("awa",av("awa"),"Awa",`${ic("camera")}Photo à vue unique`,"Hier",0,'data-a="non" data-t="c"')+
      l("club",grp("sarah","max"),"Club photo","Sarah : sortie samedi à 9 h","Hier",0,'data-a="non" data-t="g"')+
      l("noe",av("noe"),"Noé",`On se voit demain ? ${co(0)}`,"Hier",0,'data-a="non" data-t="c"')}</div>${this.barre(1)}`}
  v_contacts(){const l=["awa","lina","max","noe","sarah"],p={awa:"awa",lina:"lina",max:"max34",noe:"noer",sarah:"sarahb"};return `<div class="papier"></div><div class="tete"><h3>Contacts</h3></div><div class="cherche">${ic("loupe")}Rechercher ou ajouter</div><div class="liste">${l.map(k=>`<button type="button" class="li" data-a="${k=="lina"||k=="max"?"ouvre":"non"}" data-q="${k}">${av(k)}<span class="m"><b>${NOM[k]} ${k=="noe"?"":VF}</b><span>@${p[k]}</span></span></button>`).join("")}</div>${this.barre(2)}`}
  barre(i){return `<nav class="onglets" aria-label="Onglets de l'app"><button type="button" data-a="non">${ic("tel")}Appels</button><button type="button" data-a="liste" ${i==1?"aria-current=page":""}>${ic(i==1?"bulle-p":"bulle")}Discussions</button><button type="button" data-a="contacts" ${i==2?"aria-current=page":""}>${ic("gens")}Contacts</button><button type="button" data-a="identites" aria-label="Mes identités">${av("hugo")}<span class="past">3</span></button></nav>`}
  v_conv(){const q=this.qui,g=q=="famille";
    const f={lina:`<span class="jour">Aujourd'hui</span>`+bulle("Tu as les billets&nbsp;?","17:58",{k:.35})+bulle("Oui, dans mon sac","18:01",{moi:1,k:.3})+bulle("Tu arrives à quelle heure&nbsp;?","18:05",{k:.1}),
      max:`<span class="jour">Aujourd'hui</span><div class="b prot"><div class="peau"><div class="scelle"><span class="cad">${ic("cadenas")}${ic("cadenas-o")}</span><b class="sc"><small>Prouve que c'est toi</small><em>Où s'est-on rencontrés ?</em></b></div><form class="motc"><input autocomplete="off" placeholder="Ta réponse" aria-label="Ta réponse"><button aria-label="Envoyer ma réponse">${ic("fleche")}</button></form>${pied("15:57",{k:.1})}</div></div><div class="b prot" data-secret><div class="peau"><div class="scelle"><span class="cad">${ic("cadenas")}${ic("cadenas-o")}</span><b class="sc"><span class="sil"><i></i><i></i></span><span>Toucher pour ouvrir</span></b></div><button type="button" class="toucher" data-a="descelle" aria-label="Ouvrir le message protégé"></button>${pied("15:58",{k:.12})}</div></div>`+bulle("Regarde quand tu es seul","16:20",{k:.4}),
      famille:`<span class="jour">Aujourd'hui</span>`+bulle("Je m'occupe du dessert","17:40",{moi:1,k:.2})+bulle("J'apporte le pain","17:44",{de:"Max",k:.2})+bulle(sonde("Dimanche, on fait quoi ?",[["Le lac",2],["Un ciné",1],["Rien du tout",0]],-1),"17:45",{de:"Max",k:.15})+bulle("On mange à 20 h","17:48",{de:"Papa",k:.1})}[q];
    return `<div class="papier motif"></div><div class="fil">${f}</div><div class="haut"></div><div class="bas"></div><div class="ctete"><button type="button" class="rond" data-a="liste" data-r="1" aria-label="Retour aux discussions">${ic("gauche")}</button><button type="button" class="qui" data-a="fiche">${g?grp("papa","max"):av(q)}<span><b>${NOM[q]||"Famille"} ${g?"":VF}</b><small class="${q=="lina"?"la":""}">${g?"4 membres":q=="lina"?"En ligne":"Vu il y a 14 min"}</small></span></button><div class="paire"><button type="button" data-a="appelle" aria-label="Appel vocal">${ic("tel-p")}</button><i></i><button type="button" data-a="filme" aria-label="Appel vidéo">${ic("video-p")}</button></div></div><form class="saisie"><button type="button" data-a="non" aria-label="Joindre">${ic("plus")}</button><input placeholder="Message" aria-label="Écrire un message" autocomplete="off" enterkeyhint="send" maxlength="120"><button type="button" data-a="photo" aria-label="Envoyer une photo">${ic("camera")}</button><button type="button" class="fort" data-a="micro" aria-label="Envoyer un vocal">${ic("micro-p")}</button></form>`}
  // Gestes
  liste(b){this.va("liste",0,b&&b.dataset.r?-1:1)} contacts(){this.va("contacts")}
  ouvre(b){this.va("conv",b.dataset.q)}
  filtre(b){this.el.querySelectorAll(".filtres button").forEach(x=>x.setAttribute("aria-pressed",x===b));this.el.querySelectorAll(".liste .li").forEach(x=>x.hidden=!!b.dataset.f&&x.dataset.t!=b.dataset.f)}
  non(){this.dit("Pas dans cette démo")}
  dit(t){this.$(".dit")?.remove();const d=document.createElement("div");d.className="dit";d.setAttribute("role","status");d.textContent=t;this.el.append(d);if(!fige)d.animate([{opacity:0,transform:"translateY(8px)"},{}],200);setTimeout(()=>d.remove(),1900)}
  bas(net){const f=this.$(".fil");if(f)f.scrollTo({top:f.scrollHeight,behavior:net||fige?"auto":"smooth"})}
  boutons(){const s=this.$(".saisie"),plein=!!s.querySelector("input").value.trim(),b=s.querySelector(".fort");s.querySelector("[data-a=photo]").hidden=plein;if(plein!=(b.dataset.a=="envoie")){b.dataset.a=plein?"envoie":"micro";b.setAttribute("aria-label",plein?"Envoyer":"Envoyer un vocal");b.innerHTML=ic(plein?"avion-p":"micro-p")}}
  pose(html,net){const f=this.$(".fil");f.insertAdjacentHTML("beforeend",html);const b=f.lastElementChild;if(!fige&&!net)b.animate([{opacity:0,transform:"translateY(14px) scale(.96)",transformOrigin:b.classList.contains("moi")?"100% 100%":"0 100%"},{}],{duration:320,easing:VITE});this.bas();return b}
  envoie(t){const i=this.$(".saisie input");if(typeof t!="string"){t=i.value.trim();if(!t)return;i.value="";this.boutons()}const d=document.createElement("i");d.textContent=t;const q=this.qui,b=this.pose(bulle(d.innerHTML,this.h(),{moi:1,vu:0}));this.suite(b,q);return b}
  photo(){const q=this.qui;this.suite(this.pose(`<div class="b moi photo"><div class="peau"><img src="img/lac.webp" alt="Photo d'un lac au coucher du soleil">${pied(this.h(),{moi:1,vu:0})}</div></div>`),q)}
  micro(){const q=this.qui;this.suite(this.pose(vocal(this.h(),{moi:1,vu:0})),q)}
  // Vu, le contour de l'heure se vide, puis le message s'efface chez les deux.
  minute(b,s=DUREES[this.d][1]){if(!b)return;b.querySelector(".mince")?.remove();b.querySelector(".pied>span").insertAdjacentHTML("beforeend",mince(0,s));setTimeout(()=>{efface(b).then(()=>this.quand("efface"))},s*1000)}
  async suite(b,q){await attend(900);b.querySelector(".co")?.classList.add("lu");this.minute(b);this.quand("envoi",b);if(q!="lina")return;await attend(500);if(this.ec!="conv"||this.qui!=q)return;const e=this.pose(`<div class="b ecrit"><div class="peau"><i></i><i></i><i></i></div></div>`);await attend(1500);if(!e.isConnected)return;e.remove();if(this.ec!="conv"||this.qui!=q)return;const r=this.pose(bulle(REPONSES[this.n++%REPONSES.length],this.h()));await attend(700);this.minute(r);this.quand("reponse",r)}
  ecoute(b){lireVocal(b)} vote(b){voter(b)}
  devoile(m,t){m.classList.add("libre");const s=m.querySelector(".sc");s.outerHTML=`<div class="dedans">${t}</div>`;if(!fige)m.querySelector(".dedans").animate([{opacity:0,filter:"blur(8px)"},{}],{duration:400,easing:VITE});this.minute(m,12);this.quand("ouvert",m)}
  async repond(f){const v=f.querySelector("input").value.trim();if(!v)return;const m=f.closest(".b");f.outerHTML=`<div class="visage">Max lit ta réponse…</div>`;await attend(1700);m.querySelector(".visage")?.remove();this.devoile(m,"Au lac, oui. Voilà l'adresse : 14 rue des Tilleuls.")}
  feuille(h){this.ferme();this.el.insertAdjacentHTML("beforeend",`<button type="button" class="voile" data-a="ferme" aria-label="Fermer"></button><div class="feuille" role="dialog" aria-label="Feuille de l'app">${h}</div>`);const f=this.$(".feuille");if(!fige){f.animate([{transform:"translateY(100%)"},{}],{duration:340,easing:VITE});this.$(".voile").animate([{opacity:0},{}],200)}return f}
  ferme(){const f=this.$(".feuille"),v=this.$(".voile");if(!f)return;v.remove();f.inert=true;f.classList.add("part");setTimeout(()=>f.remove(),fige?0:220);if(!fige)f.animate([{},{transform:"translateY(105%)"}],{duration:200,easing:"cubic-bezier(.4,0,1,1)",fill:"forwards"})}
  fiche(){const q=this.qui;if(q=="famille")return this.non();this.feuille(`<div class="fiche">${av(q)}<div><h3>${NOM[q]} ${VF}</h3><small>@${q=="max"?"max34":q}</small></div></div><div class="duree"><p>Effacer mes messages</p><div class="seg" role="radiogroup" aria-label="Effacer mes messages après lecture" style="--k:${this.d}">${DUREES.map(([n],i)=>`<button type="button" role="radio" aria-checked="${i==this.d}" data-a="choisit" data-i="${i}">${n}</button>`).join("")}</div></div><button type="button" class="ligne" role="switch" aria-checked="true" data-a="inter"><span>Notifications</span><i class="int"></i></button><button type="button" class="ligne" data-a="vrai"><span>C'est bien toi ?</span><small>${ic("droite")}</small></button><div class="ligne"><span>Code de sécurité</span><small class="vert">${VF}Vérifié</small></div>`)}
  inter(b){b.setAttribute("aria-checked",b.getAttribute("aria-checked")!="true")}
  choisit(b){this.d=+b.dataset.i;const s=b.parentNode;s.style.setProperty("--k",this.d);[...s.children].forEach((x,i)=>x.setAttribute("aria-checked",i==this.d));this.quand("duree",this.d)}
  identites(){const l=(n,p,i,s,k,j)=>`<div class="idr"><button type="button" class="li" data-a="idchoix" aria-pressed="${!i}"><span class="idav">${av(k,"H")}${j?`<svg viewBox="0 0 54 54" aria-hidden="true"><rect x="1.500" y="1.500" width="51" height="51" rx="18"/><rect x="1.500" y="1.500" width="51" height="51" rx="18" pathLength="1" stroke-dasharray=".78 1"/></svg>`:""}</span><span class="m"><b>${n}</b><span>${p}</span></span>${i?"":ic("coche")}</button><button type="button" class="idb" data-a="non" aria-label="${i?"Hors ligne":"Ne pas déranger"}">${ic("lune")}</button>${i?`<button type="button" class="idb" data-a="non" aria-label="Supprimer">${ic("corbeille")}</button>`:""}</div>`;
    this.feuille(`<h3>Mes identités</h3>${l("Hugo","@hugom · Perso",0,0,"hugo")+l("Hugo Martin","@h.martin · Travail",1,0,"hugo2")+l("Vélo à vendre","@velo-7k2 · 6 j",2,0,"hugo3",1)}<div class="deux"><button type="button" data-a="non">Jetable</button><button type="button" class="p" data-a="non">Nouvelle</button></div>`)}
  idchoix(b){this.el.querySelectorAll(".idr .li").forEach(x=>{x.setAttribute("aria-pressed",x===b);x.querySelector(":scope>.ic")?.remove()});b.insertAdjacentHTML("beforeend",ic("coche"))}
  bat(){if(fige)return;const f=t=>{const v=this.ec=="entrant"?(1+Math.sin(t/330))/2:Math.max(0,Math.sin(t/210)*.5+Math.sin(t/90)*.35+.25);this.el.querySelectorAll(".anneau").forEach(a=>a.style.setProperty("--v",v.toFixed(3)));this.pouls=requestAnimationFrame(f)};this.pouls=requestAnimationFrame(f)}
  bascule(b){b.setAttribute("aria-pressed",b.getAttribute("aria-pressed")!="true")}
  // Mène le téléphone à un écran
  mene(k){this.ferme();this.video=0;const c=(q)=>{this.fils[q]=null;if(this.ec!="conv"||this.qui!=q)this.va("conv",q)};
    ({ecrire:()=>{c("lina")},effacer:()=>{c("lina");this.d=0;setTimeout(()=>this.envoie("Le code de la porte : 4817"),450)},protege:()=>{if(this.ec=="conv")this.va("liste");this.fils.max=null;this.va("conv","max")},identites:()=>{this.va("liste");setTimeout(()=>this.identites(),350)},groupe:()=>c("famille"),photo:()=>{c("lina");setTimeout(()=>this.photo(),450)},vocal:()=>{c("lina");setTimeout(()=>this.micro(),450)},liste:()=>this.va("liste")})[k]()}
}
// La démo qui tourne seule : un doigt touche l'écran, jusqu'à ce que quelqu'un prenne la main.
class Auto{
  constructor(m,etape){this.m=m;this.etape=etape;this.jeton=0;this.pause=false}
  async dort(ms,j){for(let t=0;t<ms;t+=100){await attend(100);while(this.pause&&j==this.jeton)await attend(200);if(j!=this.jeton)throw 0}}
  async touche(s,j){const e=this.m.el.querySelector(`.vue:not([inert]) ${s}`)||this.m.el.querySelector(s);if(!e)throw 0;const d=this.d||(this.m.el.insertAdjacentHTML("beforeend",'<i class="doigt" style="transform:translate(300px,640px)"></i>'),this.d=this.m.el.lastElementChild,this.d.offsetWidth,this.d),r=e.getBoundingClientRect(),z=this.m.el.getBoundingClientRect(),k=z.width/390;const x=(r.left+r.width/2-z.left)/k,y=(r.top+r.height/2-z.top)/k;d.style.opacity=1;d.style.transform=`translate(${x}px,${y}px)`;await this.dort(650,j);d.animate([{scale:1},{scale:.72},{scale:1}],260);await this.dort(160,j);e.click();setTimeout(()=>{if(this.d)this.d.style.opacity=0},260)}
  arrete(){this.jeton++;this.d?.remove();this.d=null}
}

/* ------------------------------------------------------------------
   L'app de cette page : la même que la démonstration commune, avec les
   fonctions que le site raconte (question, code, photo, Tout effacer).
   ------------------------------------------------------------------ */
const CODE="4817";
class App extends Mini{
  v_conv(){let h=super.v_conv();if(this.qui==="lina"&&this.vierge)h=h.replace(/<div class="fil">.*?<\/div><div class="haut">/s,'<div class="fil"></div><div class="haut">');return h}
  v_question(){return `${this.v_liste()}<div class="voile pris"></div><div class="feuille demande" role="group" aria-label="Tout effacer"><h3>Tout effacer&nbsp;?</h3><p>Tes discussions ici, et ce que tu as envoyé chez les autres.</p><div class="deux"><button type="button" data-a="annule">Annuler</button><button type="button" class="p" data-a="confirme">Confirmer</button></div></div>`}
  v_vide(){return `<div class="papier"></div><div class="tete"><h3>Discussions</h3></div><div class="cherche">${ic("loupe")}Rechercher</div><div class="rien">${av("hugo")}<b>@hugom</b><p>Plus aucune discussion.<br>Tes contacts sont toujours là.</p><button type="button" data-a="contacts">Voir mes contacts</button></div>${this.barre(1)}`}
  v_nom(){return `<div class="papier"></div><div class="nommer">${av("hugo")}<h3>Choisis un nom</h3><p>C'est tout ce qu'on te demande.</p><div class="chnom"><span>@</span><b>hugom</b></div><span class="cree">Créer mon compte</span></div>`}
  v_viseur(){return `<img class="visee" src="img/lac.webp" alt=""><div class="obj"><span class="mini-ph"><img src="img/lac.webp" alt=""></span><i></i><span class="rond2">${ic("fleche")}</span></div><p class="visee-mot">${ic("camera")}Photo prise à l'instant</p>`}
  v_max(){this.qui="max";return this.v_conv()}
  // Un message protégé : quatre chiffres, trois essais
  descelle(b){const m=b.closest(".b");b.remove();m._essai=1;m.querySelector(".sc").innerHTML="<small>Message protégé</small><em>Entre le code</em>";
    m.querySelector(".pied").insertAdjacentHTML("beforebegin",`<div class="cases" role="group" aria-label="Code à quatre chiffres"><i></i><i></i><i></i><i></i></div><p class="ess" role="status">Essai 1 sur 3</p>`);
    const s=this.$(".saisie");s.insertAdjacentHTML("afterend",`<div class="pave" role="group" aria-label="Clavier du code">${[1,2,3,4,5,6,7,8,9,"",0,"x"].map(n=>n===""?"<i></i>":`<button type="button" data-a="chiffre" data-n="${n}" aria-label="${n==="x"?"Effacer un chiffre":n}">${n==="x"?ic("gauche"):n}</button>`).join("")}</div>`);
    if(!fige)this.$(".pave").animate([{transform:"translateY(100%)"},{}],{duration:320,easing:VITE});this.el.querySelector(".fil").classList.add("remonte");this.secret=m;m._code="";this.bas();this.quand("essai",1)}
  async chiffre(b){const m=this.secret;if(!m||m._fini||m._attend)return;const n=b.dataset.n;m._code=n==="x"?m._code.slice(0,-1):(m._code+n).slice(0,4);[...m.querySelectorAll(".cases i")].forEach((c,i)=>c.textContent=m._code[i]?"•":"");if(m._code.length<4)return;
    m._attend=1;await attend(260);m._attend=0;if(!m.isConnected)return;if(m._code===CODE){m._fini=1;this.rangePave();m.querySelector(".cases").remove();m.querySelector(".ess").remove();this.quand("juste");return this.devoile(m,"Le cadeau de Lina est caché dans le placard de l'entrée.")}
    m._code="";m._essai++;m.querySelectorAll(".cases i").forEach(c=>c.textContent="");if(!fige)m.querySelector(".cases").animate([{transform:"translateX(-8px)"},{transform:"translateX(7px)"},{transform:"translateX(-4px)"},{}],{duration:320});
    if(m._essai>3){m._fini=1;this.rangePave();this.quand("perdu",m);const e=document.createElement("div");e.innerHTML=`<div class="b rate"><div class="peau"><b>${ic("x")}Mauvais code</b><span>Troisième essai, message effacé</span></div></div>`;if(this.detruit)await this.detruit(m);else await efface(m);const f=this.$(".fil");if(f){f.append(e.firstChild);this.bas()}return}
    m.querySelector(".ess").textContent=`Mauvais code. Essai ${m._essai} sur 3`;this.quand("essai",m._essai)}
  rangePave(){const p=this.$(".pave");if(!p)return;this.el.querySelector(".fil").classList.remove("remonte");this.secret=null;if(fige)return p.remove();p.animate([{},{transform:"translateY(105%)"}],{duration:220,fill:"forwards"}).finished.then(()=>p.remove())}
  devoile(m,t){m.classList.add("libre");const s=m.querySelector(".sc");s.outerHTML=`<div class="dedans">${t}</div>`;if(!fige)m.querySelector(".dedans").animate([{opacity:0,filter:"blur(8px)"},{}],{duration:400,easing:VITE});this.bas();this.minute(m,12);this.quand("ouvert",m)}
  // Une photo prise par l'app porte sa marque ; le temps d'un éclair, puis elle part
  photo(){const q=this.qui,e=document.createElement("i");e.className="eclair";this.el.append(e);setTimeout(()=>e.remove(),420);this.suite(this.pose(`<div class="b moi photo inst"><div class="peau"><img src="img/lac.webp" alt="Photo d'un lac au coucher du soleil"><span class="pris">${ic("camera")}Prise à l'instant</span>${pied(this.h(),{moi:1,vu:0})}</div></div>`),q)}
  fiche(){super.fiche();const f=this.$(".feuille");f?.querySelector("[data-a=vrai]")?.remove();f?.querySelector(".vert")?.parentNode.remove()}
  appelle(){this.non()} filme(){this.non()}
  // Tout effacer
  confirme(b){const r=b.getBoundingClientRect();this.fils={};this.quand("tout",[r.left+r.width/2,r.top+r.height/2]);if(!this.gardeEcran)this.va("vide")}
  annule(){this.quand("annule");this.va("liste")}
  mene(k){if(k==="tout"){this.ferme();return this.va("question")}super.mene(k)}
}
class Demo extends Auto{
  // La place d'un bouton, mesurée dans l'app : le téléphone peut être tourné dans l'espace
  async touche(s,j){const m=this.m.el,e=m.querySelector(`.vue:not([inert]) ${s}`)||m.querySelector(s);if(!e)throw 0;if(!this.d){m.insertAdjacentHTML("beforeend",'<i class="doigt" style="transform:translate(300px,640px)"></i>');this.d=m.lastElementChild;this.d.offsetWidth}
    let x=e.offsetWidth/2,y=e.offsetHeight/2;for(let q=e;q&&q!==m;q=q.offsetParent){x+=q.offsetLeft;y+=q.offsetTop-(q.offsetParent&&q.offsetParent!==m?q.offsetParent.scrollTop:0)}
    const d=this.d;d.style.opacity=1;d.style.transform=`translate(${x}px,${y}px)`;await this.dort(650,j);d.animate([{scale:1},{scale:.72},{scale:1}],260);await this.dort(160,j);e.click();setTimeout(()=>{if(this.d)this.d.style.opacity=0},260)}
  async lance(){const j=++this.jeton,m=this.m;try{for(;;){
    m.ferme();m.fils={};m.d=1;m.va("liste");this.etape("ecrire");await this.dort(1300,j);await this.touche('[data-q=lina]',j);await this.dort(700,j);
    const i=m.el.querySelector(".vue:not([inert]) .saisie input");for(const c of "Vers 20 h, je prends le dessert"){if(j!==this.jeton)throw 0;i.value+=c;m.boutons();await this.dort(c===" "?100:0,j);await attend(38)}
    await this.touche(".saisie .fort",j);await this.dort(4200,j);
    this.etape("effacer");await this.touche(".ctete .qui",j);await this.dort(700,j);await this.touche(".seg button:first-child",j);await this.dort(700,j);await this.touche(".voile",j);await this.dort(400,j);m.envoie("Le code de la porte : 4817");await this.dort(7800,j);
    this.etape("photo");await this.touche("[data-a=photo]",j);await this.dort(4200,j);
    this.etape("protege");await this.touche(".ctete .rond",j);await this.dort(800,j);await this.touche("[data-q=max]",j);await this.dort(900,j);await this.touche(".toucher",j);await this.dort(500,j);for(const n of CODE){await this.touche(`[data-n="${n}"]`,j);await this.dort(100,j)}await this.dort(4200,j);
    this.etape("identites");await this.touche(".ctete .rond",j);await this.dort(700,j);await this.touche("[data-a=identites]",j);await this.dort(3600,j);m.ferme();
    this.etape("tout");await this.dort(300,j);m.va("question");await this.dort(1700,j);await this.touche("[data-a=confirme]",j);await this.dort(3400,j)
  }}catch(e){if(e)console.error(e)}}
}

const PETIT0=matchMedia("(max-width:860px)").matches;
/* ------------------------------------------------------------------
   Le moteur : WebGL2 écrit à la main.
   Une seule texture décrit chaque morceau (position, taille, rotation,
   temps restant, effacement...) ; les bulles et leurs grains la lisent
   tous les deux. Le téléphone partage leur espace et leur profondeur :
   un morceau peut sortir de son écran, passer derrière, y rentrer.
   ------------------------------------------------------------------ */
const COLS=13,LIGNES=PETIT0?300:460;   // 13 texels par morceau

const GLSL_COMMUN=`#version 300 es
precision highp float;precision highp int;precision highp sampler2DArray;
uniform sampler2D uEtat;uniform sampler2DArray uAtlas;uniform vec2 uEcran;uniform float uD,uT;uniform vec2 uTailleAtlas;
uniform float uJ;uniform vec4 uCalme[5];uniform float uCalmeF[5];
vec4 lit(int l,int c){return texelFetch(uEtat,ivec2(c,l),0);}
vec3 tourne(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
vec4 projette(vec3 p){float w=max(.02,(uD-p.z)/uD);return vec4(p.x/(uEcran.x*.5),-p.y/(uEcran.y*.5),(1.0689655*(uD-p.z)-.2068966*uD)/uD,w);}
float alea(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float bruit(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(alea(i),alea(i+vec2(1,0)),f.x),mix(alea(i+vec2(0,1)),alea(i+1.),f.x),f.y);}
float boite(vec2 p,vec2 b,vec4 r){vec2 c=p.x>0.?r.yz:r.xw;float q=p.y>0.?c.y:c.x;vec2 d=abs(p)-b+q;return min(max(d.x,d.y),0.)+length(max(d,0.))-q;}
/* Autour d'un texte à lire, les morceaux s'effacent : rien ne passe devant. */
float calme(vec2 s){float c=1.;for(int i=0;i<5;i++){if(uCalmeF[i]<=0.)continue;vec4 b=uCalme[i];float d=boite(s-(b.xy+b.zw)*.5,(b.zw-b.xy)*.5,vec4(20.));c*=1.-uCalmeF[i]*smoothstep(64.,2.,d);}return c;}
/* L'instant où chaque grain d'une bulle se détache. */
float depart(vec2 cel,vec2 nb,float graine){vec2 u=cel/nb;return .5*u.x+.34*bruit(cel*.11+graine*9.)+.16*alea(cel+graine);}
float vie(float d,float dep){return clamp((d*1.62-dep)/.62,0.,1.);}
`;

const VS_FOND=`${GLSL_COMMUN}void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const FS_FOND=`${GLSL_COMMUN}uniform float uRatio;uniform vec3 uFond1,uFond2;uniform vec2 uFoyer;uniform float uEclair;out vec4 o;
void main(){vec2 s=vec2(gl_FragCoord.x,0.)/uRatio;s.y=uEcran.y-gl_FragCoord.y/uRatio;vec2 u=(s-uFoyer)/max(uEcran.x,uEcran.y);
vec3 c=mix(uFond1,uFond2,smoothstep(0.,1.,length(u)*1.7));c=mix(c,vec3(.93,.97,1.),uEclair*exp(-dot(u,u)*5.));
o=vec4(c+(alea(gl_FragCoord.xy)-.5)/255.,1.);}`;

const VS_MORCEAU=`${GLSL_COMMUN}layout(location=0) in uint ligne;
out vec2 vP;out float vZ;flat out int vL;flat out vec3 vN;
void main(){int l=int(ligne);vec4 a=lit(l,0),b=lit(l,1);vec4 q=lit(l,2);vL=l;
vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;float marge=lit(l,9).x>0.?52.+b.w*2.2:b.w*2.2+4.;
vP=c*(b.xy*.5+marge);vec3 p=tourne(q,vec3(vP,0.));vN=tourne(q,vec3(0,0,1));vZ=a.z;
gl_Position=a.w<.004?vec4(9,9,9,1):projette(a.xyz+p);}`;
const FS_MORCEAU=`${GLSL_COMMUN}in vec2 vP;in float vZ;flat in int vL;flat in vec3 vN;uniform float uRatio;uniform vec2 uPointeur;uniform vec2 uServeur;uniform sampler2D uSignes;out vec4 o;
const float PI=3.14159265;
float tour(vec2 q,float L,float r){float T=4.*L+2.*PI*r;float s;
 if(abs(q.x)<=L)s=q.y<0.?q.x+L:2.*L+PI*r+(L-q.x);else if(q.x>0.)s=2.*L+atan(q.x-L,-q.y)*r;else s=4.*L+PI*r+atan(-(q.x+L),q.y)*r;return s/T;}
void main(){
 vec4 t0=lit(vL,0),t1=lit(vL,1),t3=lit(vL,3),t4=lit(vL,4),t5=lit(vL,5),t6=lit(vL,6),t7=lit(vL,7),t8=lit(vL,8),t9=lit(vL,9),t10=lit(vL,10),t11=lit(vL,11),t12=lit(vL,12);
 vec2 s=vec2(gl_FragCoord.x/uRatio,uEcran.y-gl_FragCoord.y/uRatio);
 float bas=max(calme(s),t12.w);if(t10.z>t10.x)bas*=smoothstep(t10.y,t10.y+9.,s.y)*smoothstep(t10.w,t10.w-9.,s.y)*step(t10.x,s.x)*step(s.x,t10.z);
 if(bas<.004)discard;
 vec2 dem=t1.xy*.5;float flou=t1.w,plein=t1.z;
 float px=max(fwidth(vP.x),fwidth(vP.y));
 /* ombre ou plaque : pas d'image, une forme unie */
 vec2 nat=t9.xy;float couv=nat.x>0.?max(t1.x/nat.x,t1.y/nat.y):1.;
 vec4 ray=min(t8*couv,vec4(min(dem.x,dem.y)));
 float d=boite(vP,dem,ray);float aa=px*.75+flou;
 float j=uJ;
 if(nat.x<=0.){float m=smoothstep(aa,-aa,d);vec3 c=t3.rgb;if(flou<=0.){c*=t3.r>.8?1.:1.13-.3*(vP.y/t1.y+.5);c+=.10*smoothstep(1.6*px,0.,abs(d+px))*step(t3.r,.8);}o=vec4(c,1.)*m*t0.w*bas;return;}
 vec2 loc=vP/couv+nat*.5;
 /* effacement : la bulle perd ses grains, les mêmes que ceux qui s'envolent */
 float garde=1.;if(t7.y>0.){vec2 cel=floor(loc/t12.x);garde=vie(t7.y,depart(cel,nat/t12.x,t7.z))>0.?0.:1.;}
 float m=smoothstep(aa,-aa,d)*garde;
 vec2 uv=(t4.xy+clamp(loc,vec2(.6),nat-.6));
 float biais=flou*.55;
 vec4 a=texture(uAtlas,vec3(uv/uTailleAtlas,j),biais);
 if(t5.z>0.){float k=t5.w>.5?step(loc.x,mix(66.,nat.x-14.,t5.z)):t5.z;a=mix(a,texture(uAtlas,vec3((t5.xy+clamp(loc,vec2(.6),nat-.6))/uTailleAtlas,j),biais),k);}
 vec3 carte=mix(vec3(.075,.106,.169),vec3(1.),j);
 vec3 c=a.a>.02?a.rgb/a.a:carte;
 /* le contour de l'heure se vide */
 if(t6.z>0.&&t7.x>=0.&&plein<.5){vec2 q=loc-(t6.xy+t6.zw*.5);float r=t6.w*.5-.7,L=t6.z*.5-t6.w*.5;vec2 e=vec2(max(abs(q.x)-L,0.),q.y);float dd=abs(length(e)-r)-.72;
  float trait=smoothstep(px/couv,-px/couv*.2,dd)*step(t7.x,tour(q,L,r));
  vec3 tc=t9.z>.5?vec3(1.):mix(vec3(.78,.83,.91),vec3(.30,.38,.51),j);vec3 fin=t9.z>.5?vec3(1.,.66,.66):mix(vec3(1.,.42,.42),vec3(.84,.14,.18),j);
  c=mix(c,mix(tc,fin,smoothstep(.45,.9,t7.x)),trait);}
 /* chez le serveur, on ne lit que des octets */
 if(t7.w>0.&&s.x>uServeur.x&&s.x<uServeur.y){float bord=min(s.x-uServeur.x,uServeur.y-s.x);vec2 g=vec2(8.6,14.);vec2 cel=floor((loc-vec2(5.,4.))/g),f=fract((loc-vec2(5.,4.))/g);
  float vif=floor(uT*14.)*step(bord,46.);float n=floor(alea(cel+t7.z*31.+vif)*16.);
  float sg=texture(uSignes,vec2((n+clamp(f.x,.04,.96))/16.,f.y)).r;bool dedans=all(greaterThan(loc,vec2(6.,5.)))&&all(lessThan(loc,nat-vec2(4.,3.)));
  vec3 fd=vec3(.075,.135,.285);c=mix(fd,mix(vec3(.38,.55,.88),vec3(.80,.89,1.),alea(cel+3.)),dedans?sg:0.);
  c+=vec3(.35,.55,.95)*smoothstep(3.,0.,bord);}
 if(t11.w>0.){float lum=dot(c,vec3(.3,.59,.11));c=mix(c,t11.rgb*(.42+1.75*lum)+max(lum-.55,0.)*.9,t11.w);}
 c=mix(c,t3.rgb,plein);
 /* lumière : bord haut éclairé, reflet qui suit le pointeur, face qui se tourne */
 float pt=exp(-dot(s-uPointeur,s-uPointeur)/52000.);
 float bord=smoothstep(2.2*px,.0,abs(d+px));float haut=clamp(.5-vP.y/t1.y,0.,1.);
 float nuit=1.-j;c*=mix(1.,.80+.24*clamp(dot(vN,normalize(vec3(-.35,-.55,.75)))*1.1,0.,1.),nuit*(1.-plein));
 c+=bord*(nuit*(.05+.13*haut)+nuit*pt*.42)*(1.-plein*.6)+nuit*pt*.035;
 c=mix(c,c*vec3(.86,.90,.97),bord*j*(1.-plein)*.55);
 c*=t9.w;
 /* tranche : une épaisseur du côté où le morceau se détourne */
 vec2 ep=-vN.xy/max(vN.z,.3)*5.5;float dt=boite(vP-ep,dem,ray);float tr=smoothstep(aa,-aa,dt)*(1.-m)*garde*step(t7.y,0.);
 vec3 ct=mix(carte*.55+vec3(.02,.04,.08),vec3(.72,.80,.92),j);
 /* ombre portée */
 float os=smoothstep(34.,-20.,boite(vP-vec2(0.,14.),dem-4.,ray))*(1.-step(.001,t7.y))*t3.w*mix(.42,.17,j);vec3 co=mix(vec3(0),vec3(.05,.14,.36),j);
 vec4 r=vec4(co*os,os);r=mix(r,vec4(ct*t9.w,1.),tr);r=mix(r,vec4(c,1.),m);
 o=r*t0.w*bas;}`;

/* Les grains des bulles qui s'effacent : toutes en un seul appel, chacune son exemplaire */
const VS_GRAIN=`${GLSL_COMMUN}layout(location=0) in uint ligne;uniform float uRatio;out vec4 vC;
void main(){int l=int(ligne);gl_Position=vec4(9,9,9,1);gl_PointSize=0.;vC=vec4(0);vec4 t9=lit(l,9),t12=lit(l,12);float G=t12.x;ivec2 nb=ivec2(ceil(t9.xy/G));if(gl_VertexID>=nb.x*nb.y)return;
 vec4 t7=lit(l,7);vec2 cel=vec2(gl_VertexID%nb.x,gl_VertexID/nb.x);float v=vie(t7.y,depart(cel,t9.xy/G,t7.z));if(v<=0.||v>=1.)return;
 vec4 a=lit(l,0),b=lit(l,1),q=lit(l,2),t4=lit(l,4),t5=lit(l,5),t10=lit(l,10),t11=lit(l,11);
 vec2 loc=(cel+.5)*G;float couv=b.x/t9.x;vec3 p=a.xyz+tourne(q,vec3((loc-t9.xy*.5)*couv,0.));
 float w=1.-pow(1.-v,2.2);float r1=alea(cel+7.),r2=alea(cel+19.);vec2 n=vec2(bruit(cel*.07+v*1.7+3.),bruit(cel*.07-v*1.3+31.))-.5;
 p+=vec3(t12.y*w+n.x*150.*w+(r1-.5)*26.*w,t12.z*w*w+n.y*130.*w+(r2-.5)*26.*w,(r1*170.-20.)*w)*max(couv,.6);
 vec4 e=projette(p);vec2 s=(e.xy/e.w*vec2(.5,-.5)+.5)*uEcran;
 vec2 base=t5.z>.5?t5.xy:t4.xy;vec4 t=textureLod(uAtlas,vec3((base+loc)/uTailleAtlas,uJ),1.2);vec3 c=t.a>.05?t.rgb/t.a:vec3(1);
 if(t11.w>0.){float lum=dot(c,vec3(.3,.59,.11));c=mix(c,t11.rgb*(.42+1.75*lum),t11.w);}
 c=mix(c,mix(vec3(.50,.70,1.),vec3(.72,.84,1.),uJ),min(1.,v*1.15)*.6);
 float op=a.w*step(.05,t.a)*smoothstep(1.,.45,v)*calme(s);if(t10.z>t10.x)op*=step(t10.y,s.y)*step(s.y,t10.w);
 vC=vec4(c*op,op);gl_Position=e;gl_PointSize=G*couv/e.w*uRatio*mix(1.35,.6,v);}`;
const FS_GRAIN=`#version 300 es
precision mediump float;in vec4 vC;out vec4 o;void main(){vec2 p=gl_PointCoord-.5;o=vC*smoothstep(.5,.36,length(p));}`;

/* ------------------------------------------------------------------
   Le téléphone : un vrai volume (cadre, dos, verre, objectifs, circuit).
   Même unité que les morceaux : le pixel de la page, à la profondeur zéro.
   ------------------------------------------------------------------ */
const RAD=Math.PI/180;
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++)
    o[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
  return o;
}
/* Position, rotations (lacet, tangage, roulis, en degrés), échelle. */
function pose(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const [a, b, c] = [rx * RAD, ry * RAD, rz * RAD];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return new Float32Array([
    (cb * cc + sb * sa * sc) * sx, ca * sc * sx, (-sb * cc + cb * sa * sc) * sx, 0,
    (-cb * sc + sb * sa * cc) * sy, ca * cc * sy, (sb * sc + cb * sa * cc) * sy, 0,
    sb * ca * sz, -sa * sz, cb * ca * sz, 0, x, y, z, 1]);
}
/* Unité : le décimètre. Un téléphone de 72 × 150 × 8,2 mm ; écran 390 × 844. */
const L = 0.722, H = 1.5, E = 0.082, EL = 0.668, EH = EL * 844 / 390, PX = EL / 390, RC = 0.118;
const vide = () => ({ p: [], n: [], i: [] });

/* Rectangle arrondi, rayons par coin (haut gauche, haut droit, bas droit, bas gauche). */
function contour(l, h, r, seg = 9) {
  const R = Array.isArray(r) ? r : [r, r, r, r], o = [];
  [[1, 1, R[1], 0], [-1, 1, R[0], 90], [-1, -1, R[3], 180], [1, -1, R[2], 270]].forEach(([sx, sy, ray, a0]) => {
    const cx = sx * (l / 2 - ray), cy = sy * (h / 2 - ray);
    for (let k = 0; k <= seg; k++) { const a = (a0 + 90 * k / seg) * RAD; o.push([cx + ray * Math.cos(a), cy + ray * Math.sin(a), Math.cos(a), Math.sin(a)]); }
  });
  return o;
}
/* Fait courir un profil [retrait, z, normale dehors, normale z] le long du contour, puis ferme devant et derrière. */
function tour(g, c, profil, { devant = true, derriere = true, place = (x, y, z) => [x, y, z], tourne = place } = {}) {
  const n = c.length, base = g.p.length / 3;
  profil.forEach(([ret, z, no, nz]) => c.forEach(([x, y, nx, ny]) => {
    const l = Math.hypot(no, nz) || 1;
    g.p.push(...place(x - nx * ret, y - ny * ret, z)); g.n.push(...tourne(nx * no / l, ny * no / l, nz / l));
  }));
  for (let r = 0; r < profil.length - 1; r++) for (let k = 0; k < n; k++) {
    const a = base + r * n + k, b = base + r * n + (k + 1) % n;
    g.i.push(a, a + n, b, b, a + n, b + n);
  }
  const bouche = (pr, s) => {
    const o = g.p.length / 3; g.p.push(...place(0, 0, pr[1])); g.n.push(...tourne(0, 0, s));
    c.forEach(([x, y, nx, ny]) => { g.p.push(...place(x - nx * pr[0], y - ny * pr[0], pr[1])); g.n.push(...tourne(0, 0, s)); });
    for (let k = 0; k < n; k++) g.i.push(o, o + 1 + k, o + 1 + (k + 1) % n);
  };
  if (devant) bouche(profil[0], 1);
  if (derriere) bouche(profil[profil.length - 1], -1);
  return g;
}
/* Bord adouci : face avant à z1, arrière à z0, arrondi de rayon a. */
function profilDoux(z0, z1, a, pas = 4) {
  const o = [];
  for (let k = 0; k <= pas; k++) { const t = 90 * k / pas * RAD; o.push([a * (1 - Math.sin(t)), z1 - a * (1 - Math.cos(t)), Math.sin(t), Math.cos(t)]); }
  for (let k = 0; k <= pas; k++) { const t = 90 * k / pas * RAD; o.push([a * (1 - Math.cos(t)), z0 + a * (1 - Math.sin(t)), Math.cos(t), -Math.sin(t)]); }
  return o;
}
const bloc = (g, x, y, z0, z1, l, h, r, a = 0.004, seg = 5) =>
  tour(g, contour(l, h, r, seg), profilDoux(z0, z1, a, 3), { place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });

function formesTelephone() {
  const f = {};
  /* Cadre : lèvre polie, chanfrein, flanc très légèrement bombé, chanfrein, puis la cuve intérieure. */
  f.cadre = vide();
  tour(f.cadre, contour(L, H, RC, 14), [
    [.016, -.026, -1, .1], [.016, .037, -1, .1], [.0155, .0385, -.4, 1], [.0060, .0385, 0, 1], [.0050, .0383, .5, 1], [.0014, .0350, 1, .8], [.0006, .0338, 1, .35],
    [0, .022, 1, .16], [0, 0, 1, 0], [0, -.022, 1, -.16], [.0006, -.0338, 1, -.35], [.0014, -.0350, 1, -.8], [.0050, -.0383, .5, -1], [.0060, -.0385, 0, -1], [.0160, -.0385, 0, -1]],
    { devant: true, derriere: false });
  f.dos = tour(vide(), contour(L - .024, H - .024, RC - .012, 14), [[0, -.030, 1, 0], [0, -.0385, 1, -.1], [.0015, -.0405, 1, -.6], [.005, -.0418, .5, -1], [.010, -.0422, 0, -1]], { devant: false });
  f.verre = tour(vide(), contour(L - .024, H - .024, RC - .012, 14), [[.012, .0415, 0, 1], [.007, .0412, .25, 1], [.0025, .0398, .7, 1], [.0004, .0380, 1, .3], [0, .0350, 1, 0]], { derriere: false });
  f.ecran = tour(vide(), contour(EL + .010, EH + .010, .092, 12), profilDoux(.0262, .0345, .0014, 2));
  /* Boutons, sur les deux tranches. */
  f.boutons = vide();
  const bouton = (cote, y, h) => tour(f.boutons, contour(.030, h, .0149, 6), profilDoux(0, .0095, .003, 3),
    { derriere: false, place: (x, yy, z) => [cote * (L / 2 - .001 + z), y + yy, -x], tourne: (x, yy, z) => [cote * z, yy, -x] });
  bouton(-1, .455, .075); bouton(-1, .285, .145); bouton(-1, .105, .145); bouton(1, .235, .235);
  /* Bloc photo : un plateau, deux objectifs, un flash. */
  f.photo = bloc(vide(), .175, .565, -.0580, -.040, .285, .285, .080, .006, 9);
  f.bagues = vide(); f.lentilles = vide();
  [[.235, .625], [.115, .505]].forEach(([x, y]) => {
    tour(f.bagues, contour(.112, .112, .0559, 9), [[.010, -.0560, -1, -.2], [.010, -.0690, -1, -.2], [.0085, -.0705, -.2, -1], [.003, -.0705, .2, -1], [0, -.068, 1, -.3], [0, -.056, 1, 0]],
      { devant: false, derriere: false, place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });
    tour(f.lentilles, contour(.094, .094, .0469, 9), [[0, -.0655, 1, 0], [0, -.0670, 0, -1]], { devant: false, place: (X, Y, Z) => [X + x, Y + y, Z], tourne: (X, Y, Z) => [X, Y, Z] });
  });
  f.flash = bloc(vide(), .115, .625, -.0600, -.057, .040, .040, .0199, .001, 6);
  /* L'intérieur : platine, batterie, carte, blindages, puce. */
  f.platine = bloc(vide(), 0, 0, -.022, -.014, L - .046, H - .046, .092, .002, 9);
  f.batterie = bloc(vide(), .105, -.155, -.014, .014, .400, .930, .030, .005, 5);
  f.carte = vide();
  bloc(f.carte, -.215, -.075, -.014, -.006, .195, 1.12, .022, .0015); bloc(f.carte, 0, .520, -.014, -.006, .625, .250, .030, .0015);
  f.blocs = vide();
  [[-.215, -.300, .150, .250], [-.215, -.030, .150, .170], [-.225, -.530, .120, .130], [.080, .530, .170, .150], [-.075, .560, .080, .080], [-.075, .465, .080, .070]].forEach(([x, y, l, h]) => bloc(f.blocs, x, y, -.006, .010, l, h, .012, .0025));
  bloc(f.blocs, .235, .530, -.014, .018, .115, .150, .040, .004);
  bloc(f.blocs, 0, -.672, -.014, .006, .560, .070, .018, .003);
  f.puce = bloc(vide(), PUCE[0], PUCE[1], -.006, .016, .160, .160, .014, .0030);
  return f;
}
const PUCE = [-.215, .215];

/* Le décor réfléchi est calculé : ciel et sol du plateau, une grande boîte à lumière, deux bandes, un contre-jour, un drapeau noir. */
const GL_LUMIERE = `
uniform vec3 uCiel, uSol, uBoite, uBande, uOeil; uniform float uDrap;
float cadre(vec2 q, vec2 h, float e){ q=abs(q); return smoothstep(h.x+e,h.x-e,q.x)*smoothstep(h.y+e,h.y-e,q.y); }
vec3 decor(vec3 d, float r){
  float e=.02+r*.9;
  vec3 c=mix(uSol,uCiel,smoothstep(-.35-r*.4,.45+r*.5,d.y));
  c*=1.-uDrap*(1.-smoothstep(.04,.24+r*.6,abs(d.y-.05)));
  if(d.y>.02) c+=uBoite*cadre(d.xz/d.y-vec2(-.35,.45),vec2(1.05,.62),e/max(d.y,.25));
  if(d.x<-.02) c+=uBande*cadre(d.yz/-d.x-vec2(.35,.25),vec2(1.2,.20),e/max(-d.x,.3));
  if(d.x>.02) c+=uBande*.7*cadre(d.yz/d.x-vec2(.30,-.15),vec2(1.0,.10),e/max(d.x,.3));
  if(d.z<-.02) c+=uBande*.8*cadre(d.xy/-d.z-vec2(0.,.75),vec2(1.7,.12),e/max(-d.z,.3));
  return c;
}
vec3 gamma(vec3 c){ return pow(max(c,0.),vec3(1./2.2)); }
float grain(vec2 p){ return (fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))))-.5)/255.; }
float bte(vec2 p, vec2 h, float r){ vec2 q=abs(p)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }`;
const SOMMET = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
uniform mat4 uVP,uM; out vec3 vL,vW,vN,vNl;
void main(){ vL=aP; vNl=aN; vec4 w=uM*vec4(aP,1.); vW=w.xyz; vN=mat3(uM)*aN; gl_Position=uVP*w; }`;
const ENTETE = `#version 300 es
precision highp float; in vec3 vL,vW,vN,vNl; out vec4 o;` + GL_LUMIERE;
const GLSL={
  matiere: [SOMMET, ENTETE + `
uniform vec3 uCouleur; uniform float uMetal,uRug; uniform int uGenre; uniform sampler2D uImage;
void main(){
  vec3 n=normalize(vN), v=normalize(uOeil-vW), base=uCouleur; float met=uMetal,rug=uRug,occ=1.; vec3 lueur=vec3(0.);
  if(uGenre==1){ /* cadre : bandes d'antenne, prise, haut-parleurs, cuve sombre */
    float ay=abs(abs(vL.y)-.585), ax=abs(abs(vL.x)-.215);
    if(vNl.z*vNl.z<.6){
      if((abs(vL.x)>.355&&ay<.006)||(abs(vL.y)>.744&&ax<.006)){ base*=.72; met=.3; rug=.5; }
      if(vL.y<-.744){ if(bte(vL.xz,vec2(.046,.0155),.0155)<0.){ base=vec3(.012); met=0.; occ=.25; }
        vec2 q=vec2(abs(vL.x)-.145,vL.z); q.x-=clamp(floor(q.x/.022+.5),-2.,2.)*.022; if(length(q)<.0072){ base=vec3(.012); met=0.; occ=.25; } }
    }
    if(vNl.z>.95&&vL.z<.0){ base=texture(uImage,vec2(vL.x/L_+.5,.5-vL.y/H_)).rgb; base*=base*1.3; met=.05; rug=.55; }
    if(abs(vL.x)<.346&&abs(vL.y)<.735&&abs(vNl.z)<.3) { base*=.16; rug=.5; }
  } else if(uGenre==2){ /* dos : le S poli dans le verre dépoli */
    if(vNl.z<-.9){ float m=texture(uImage,vec2(.5-vL.x/.30,.5-(vL.y+.02)/.30)).r*step(max(abs(vL.x),abs(vL.y+.02)),.15); base=mix(base,uCouleur*3.2+.10,m); rug=mix(rug,.10,m); met=mix(met,.9,m); }
  } else if(uGenre==3){ vec3 t=texture(uImage,vec2(vL.x/L_+.5,.5-vL.y/H_)).rgb; if(vNl.z>.6) base=t*sqrt(t)*(met>.5?1.5:1.25); }
  else if(uGenre==5){ if(vNl.z>.6){ base=texture(uImage,vec2(vL.x-PX_,PY_-vL.y)/.150+.5).rgb; lueur=base*base*.9; } }
  else if(uGenre==4){ vec2 c=vL.x>.175?vec2(.235,.625):vec2(.115,.505); float r=length(vL.xy-c); base=mix(vec3(.02,.035,.09),vec3(.004),smoothstep(.010,.030,r)); base+=vec3(.02,.05,.13)*smoothstep(.003,0.,abs(r-.024)); base*=1.-.8*smoothstep(.034,.036,r); rug=.03; }
  float nv=max(dot(n,v),.001); vec3 f0=mix(vec3(.045),base,met), f=f0+(max(vec3(1.-rug),f0)-f0)*pow(1.-nv,5.);
  vec3 irr=mix(uSol,uCiel,n.y*.5+.5)*.80+uBoite*.20*max(dot(n,normalize(vec3(-.42,1.,.50))),0.);
  vec3 c=(base*(1.-met)*irr+decor(reflect(-v,n),rug)*f)*occ+lueur;
  o=vec4(gamma(c)+grain(gl_FragCoord.xy),1.);
}`.replaceAll("L_", "0.722").replaceAll("H_", "1.5").replace("PX_", "(-.215)").replace("PY_", ".215")],
  /* La dalle : deux écrans, le passage de l'un à l'autre, la lumière d'un éclair. */
  dalle: [SOMMET, ENTETE + `
uniform sampler2D uA,uB; uniform float uPasse,uLum,uEclair;
vec3 image(sampler2D s, vec2 q){ return pow(texture(s,q).rgb,vec3(2.2)); }
void main(){
  vec2 p=vL.xy, q=vec2(p.x/${EL}+.5,.5-p.y/${EH.toFixed(5)});
  if(vNl.z<.7){ o=vec4(gamma(vec3(.02)+decor(reflect(-normalize(uOeil-vW),normalize(vN)),.3)*.1),1.); return; }
  float s=uPasse*uPasse*(3.-2.*uPasse); vec3 c=mix(image(uA,q),image(uB,q),s);
  o=vec4(gamma(mix(c*uLum,vec3(1.),uEclair)),1.);
}`],
  /* Verre de façade : bord noir, îlot, reflets du studio. */
  facade: [SOMMET, ENTETE + `
uniform float uVerre;
void main(){
  vec3 n=normalize(vN), v=normalize(uOeil-vW); float nv=abs(dot(n,v)); float f=.042+.958*pow(1.-nv,5.);
  /* seul ce qui dépasse l'ambiance se voit : le noir reste noir */
  vec3 r=max(decor(reflect(-v,n),.015)-uCiel*.82*nv,0.)*f; float d=bte(vL.xy,vec2(${EL / 2},${(EH / 2).toFixed(5)}),${(51 * PX).toFixed(5)}); float aa=max(fwidth(d),1e-5);
  float noir=smoothstep(-aa,aa,d); vec2 il=vL.xy-vec2(0.,${((422 - 27) * PX).toFixed(5)}); float di=bte(il,vec2(${(56 * PX).toFixed(5)},${(16 * PX).toFixed(5)}),${(16 * PX).toFixed(5)});
  noir=max(noir,smoothstep(aa,-aa,di)); vec3 c=vec3(.0012); float ob=length(il-vec2(.066,0.)); c+=vec3(.012,.022,.060)*smoothstep(.013,.006,ob);
  if(vNl.z<.5) noir=mix(1.,.35,uVerre);
  float a=max(noir,f*.9); r+=uVerre*(uCiel*.10+vec3(.10,.17,.34)*(smoothstep(-.012,-.001,d)+.35*smoothstep(.16,.0,abs(vL.x*.9+vL.y*.55-.12)))); c+=uVerre*vec3(.010,.020,.050);
  vec3 g=gamma(c*noir+r); o=vec4(g*max(a,1e-3),a);
  if(noir<.5){ vec3 k=gamma(r); float al=clamp(max(k.r,max(k.g,k.b)),0.,1.)*.2; al=max(al,uVerre*.20); o=vec4(min(k,vec3(1.))*al,al); }
}`],
};
const LUMIERES = {
  bleu: { haut: "#153f9f", bas: "#1f56cf", plateau: "#1b4fc2", ciel: "#6f9bf5", sol: "#0f2f7a", boite: [2.3, 2.5, 2.9], bande: [1.5, 1.8, 2.5], drap: .45, ombre: .62, reflet: .16, couronne: 1.75 },
  nuit: { haut: "#040916", bas: "#0c1a38", plateau: "#0b1833", ciel: "#1d3158", sol: "#060d1c", boite: [1.25, 1.45, 1.9], bande: [1.1, 1.5, 2.4], drap: .3, ombre: .75, reflet: .16, couronne: 3.2 },
};
const plat = (l) => [...lin(l.haut), ...lin(l.bas), ...lin(l.plateau), ...lin(l.ciel), ...lin(l.sol), ...l.boite, ...l.bande, l.drap, l.ombre, l.reflet, l.couronne];
const lin=hex=>[1,3,5].map(i=>Math.pow(parseInt(hex.slice(i,i+2),16)/255,2.2));
const L_BLEU=plat(LUMIERES.bleu),L_NUIT=plat(LUMIERES.nuit);

class Moteur{
  constructor(toile,nuit,jourImg){
    const gl=this.gl=toile.getContext("webgl2",{alpha:false,antialias:true,depth:true,stencil:false,powerPreference:"high-performance"});
    if(!gl)throw new Error("WebGL2 absent");
    this.toile=toile;this.ech=1;this.etat=new Float32Array(COLS*LIGNES*4);this.ordre=new Uint32Array(LIGNES);
    this.fond=this.programme(VS_FOND,FS_FOND);this.morceau=this.programme(VS_MORCEAU,FS_MORCEAU);this.grain=this.programme(VS_GRAIN,FS_GRAIN);
    // Le téléphone
    this.prog={};for(const k in GLSL)this.prog[k]=this.programme(...GLSL[k]);this.aniso=gl.getExtension("EXT_texture_filter_anisotropic");
    this.tel={};const f=formesTelephone();for(const k in f)this.tel[k]=this.maille(f[k]);this.tex={};this.dessine3();
    this.tampG=gl.createBuffer();this.vaoG=gl.createVertexArray();gl.bindVertexArray(this.vaoG);gl.bindBuffer(gl.ARRAY_BUFFER,this.tampG);gl.bufferData(gl.ARRAY_BUFFER,LIGNES*4,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);gl.vertexAttribDivisor(0,1);
    // État des morceaux
    this.tEtat=this.texture(gl.TEXTURE_2D,gl.NEAREST);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,COLS,LIGNES);
    // Atlas : une couche pour la nuit, une pour le jour
    this.tAtlas=this.texture(gl.TEXTURE_2D_ARRAY,gl.LINEAR);const L=nuit.naturalWidth,H=nuit.naturalHeight;this.atlas=[L/2,H/2];
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY,Math.floor(Math.log2(Math.max(L,H)))+1,gl.RGBA8,L,H,2);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    [nuit,jourImg].forEach((im,i)=>gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,L,H,1,gl.RGBA,gl.UNSIGNED_BYTE,im));
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    const an=gl.getExtension("EXT_texture_filter_anisotropic");if(an)gl.texParameterf(gl.TEXTURE_2D_ARRAY,an.TEXTURE_MAX_ANISOTROPY_EXT,4);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    this.tSignes=this.signes();
    this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.tampon=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.tampon);gl.bufferData(gl.ARRAY_BUFFER,LIGNES*4,gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);gl.vertexAttribDivisor(0,1);
    this.vide=gl.createVertexArray();gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  texture(type,filtre){const gl=this.gl,t=gl.createTexture();gl.bindTexture(type,t);for(const[p,v]of[[gl.TEXTURE_MIN_FILTER,filtre],[gl.TEXTURE_MAG_FILTER,filtre],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(type,p,v);return t}
  programme(vs,fs){const gl=this.gl,p=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(o));gl.attachShader(p,o)}
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));const u={},type={};for(let i=0,n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i<n;i++){const a=gl.getActiveUniform(p,i),nom=a.name.replace("[0]","");u[nom]=gl.getUniformLocation(p,a.name);type[nom]=a.type}return{p,u,type}}
  // Les seize signes de l'hexadécimal, pour les octets chiffrés
  signes(){const c=document.createElement("canvas"),k=c.getContext("2d");c.width=16*36;c.height=60;k.fillStyle="#000";k.fillRect(0,0,c.width,60);k.fillStyle="#fff";k.font="500 44px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";k.textAlign="center";k.textBaseline="middle";[..."0123456789abcdef"].forEach((s,i)=>k.fillText(s,i*36+18,31));
    const gl=this.gl,t=this.texture(gl.TEXTURE_2D,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);return t}
  // Une bulle écrite par le visiteur entre dans l'atlas
  remplace(x,y,nuit,jourC){const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.tAtlas);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);[nuit,jourC].forEach((c,i)=>gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,x*2,y*2,i,c.width,c.height,1,gl.RGBA,gl.UNSIGNED_BYTE,c));gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)}
  taille(){const l=this.toile.clientWidth,h=this.toile.clientHeight,r=Math.min(devicePixelRatio||1,2)*this.ech,a=Math.round(l*r),b=Math.round(h*r);if(this.toile.width!==a||this.toile.height!==b){this.toile.width=a;this.toile.height=b}this.l=l;this.h=h;this.r=a/l;this.D=Math.max(1150,l*.95)}
  communs(g,v){const gl=this.gl,u=g.u;gl.useProgram(g.p);gl.uniform1i(u.uEtat,0);gl.uniform1i(u.uAtlas,1);gl.uniform2f(u.uEcran,this.l,this.h);gl.uniform1f(u.uD,this.D);gl.uniform1f(u.uT,v.t);gl.uniform2f(u.uTailleAtlas,...this.atlas);gl.uniform1f(u.uJ,v.j);gl.uniform4fv(u.uCalme,v.calme);gl.uniform1fv(u.uCalmeF,v.calmeF);gl.uniform1f(u.uRatio,this.r);return u}
  /* ----- le téléphone ----- */
  met(P, v) {
    const gl = this.gl;
    for (const k in v) {
      const l = P.u[k]; if (l == null) continue; const t = P.type[k], x = v[k];
      if (t === gl.FLOAT) gl.uniform1f(l, x); else if (t === gl.INT || t === gl.SAMPLER_2D) gl.uniform1i(l, x);
      else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, x); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, x); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, x);
      else gl.uniformMatrix4fv(l, false, x);
    }
  }
  maille(g) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
    [g.p, g.n].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.i), gl.STATIC_DRAW);
    return { v, n: g.i.length };
  }
  trace(m) { const gl = this.gl; gl.bindVertexArray(m.v); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); }
  reglages(mip) {
    const gl = this.gl; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) { gl.generateMipmap(gl.TEXTURE_2D); if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  }
  image(src) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); this.reglages(true); return t; }
  dessin(l, h, f) { const c = document.createElement("canvas"); c.width = l; c.height = h; f(c.getContext("2d")); return this.image(c); }
  dessine3() {
    const S = new Path2D("M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47");
    const logo = (x, k, coul, pt) => { x.save(); x.scale(k, k); x.lineWidth = 10.5; x.lineCap = x.lineJoin = "round"; x.strokeStyle = coul; x.stroke(S); x.fillStyle = pt; x.beginPath(); x.arc(23.5, 78, 5.6, 0, 7); x.fill(); x.restore(); };
    this.tex.logo = this.dessin(256, 256, (x) => { x.fillStyle = "#000"; x.fillRect(0, 0, 256, 256); logo(x, 2.56, "#fff", "#fff"); });
    /* hasard reproductible : la même carte à chaque visite */
    let g = 7; const al = () => (g = (g * 16807) % 2147483647) / 2147483647;
const X = (v) => (v / L + .5) * 722, Y = (v) => (.5 - v / H) * 1500;
    const pave = (x, cx, cy, l, h, ray, plein, bord) => { x.beginPath(); x.roundRect(X(cx - l / 2), Y(cy + h / 2), l * 1000, h * 1000, ray); if (plein) { x.fillStyle = plein; x.fill(); } if (bord) { x.strokeStyle = bord; x.stroke(); } };
    const vis = (x, cx, cy) => { x.fillStyle = "#8c9ab4"; x.beginPath(); x.arc(X(cx), Y(cy), 8, 0, 7); x.fill(); x.strokeStyle = "#2a3448"; x.lineWidth = 2; x.beginPath(); x.moveTo(X(cx) - 4, Y(cy)); x.lineTo(X(cx) + 4, Y(cy)); x.moveTo(X(cx), Y(cy) - 4); x.lineTo(X(cx), Y(cy) + 4); x.stroke(); };
    this.tex.carte = this.dessin(722, 1500, (x) => {
      x.fillStyle = "#39455d"; x.fillRect(0, 0, 722, 1500);
      [[-.305, .695], [.305, .695], [-.305, -.62], [.315, .34], [.315, -.645]].forEach(([a, b]) => vis(x, a, b));
      /* circuit : deux plaques, leurs pistes, leurs composants */
      x.save(); x.beginPath(); x.rect(X(-.3125), Y(.645), 625, 250); x.rect(X(-.3125), Y(.485), 195, 1120); x.clip(); x.fillStyle = "#10264d"; x.fillRect(0, 0, 722, 1500); x.lineWidth = 1.6; x.lineJoin = "round";
      for (let k = 0; k < 260; k++) {
        const haut = k % 3 === 0; let a = haut ? X(-.29 + al() * .58) : X(-.305 + al() * .18), b = haut ? Y(.40 + al() * .24) : Y(-.62 + al() * 1.1);
        x.strokeStyle = ["#2d5596", "#3b70bd", "#254579"][k % 3]; x.beginPath(); x.moveTo(a, b);
        for (let s = 0; s < 3; s++) { const d = (al() - .5) * 90; if (s % 2) { a += d; b += Math.abs(d) * (al() > .5 ? 1 : -1); } else if (al() > .5) a += d; else b += d; x.lineTo(a, b); }
        x.stroke(); x.fillStyle = "#e0bd6c"; x.beginPath(); x.arc(a, b, 2.3, 0, 7); x.fill();
      }
      x.strokeStyle = "#8fb4ff"; x.lineWidth = 2.2; for (let k = 0; k < 9; k++) { const a = X(PUCE[0]) - 48 + k * 12; x.beginPath(); x.moveTo(a, Y(PUCE[1])); x.lineTo(a, Y(PUCE[1] - .10)); x.lineTo(a + (k - 4) * 3, Y(PUCE[1] - .16)); x.stroke(); }
      for (let k = 0; k < 230; k++) { const haut = k % 2; x.fillStyle = ["#c6d0e0", "#3a4252", "#b08a4c"][k % 3]; const a = haut ? X(-.30 + al() * .59) : X(-.305 + al() * .175), b = haut ? Y(.40 + al() * .235) : Y(-.62 + al() * 1.05), v = al() > .5; x.fillRect(a, b, v ? 5 : 10, v ? 10 : 5); }
      x.restore();
      /* blindages : tôle percée et liseré */
      x.lineWidth = 2; for (const [cx, cy, l, h] of [[-.215, -.300, .150, .250], [-.215, -.030, .150, .170], [-.225, -.530, .120, .130], [.080, .530, .170, .150], [-.075, .560, .080, .080], [-.075, .465, .080, .070]]) {
        pave(x, cx, cy, l, h, 12, "#a9b4c8"); pave(x, cx, cy, l - .022, h - .022, 7, "#97a3ba", "#6d7a94"); x.fillStyle = "#6d7a94";
        for (let a = -l / 2 + .026; a < l / 2 - .02; a += .016) for (let b = h / 2 - .026; b > h / 2 - .06; b -= .012) { x.beginPath(); x.arc(X(cx + a), Y(cy + b), 2.2, 0, 7); x.fill(); }
      }
      pave(x, .235, .530, .115, .150, 30, "#4a566e", "#8b99b4"); [.045, -.035].forEach((d) => { x.fillStyle = "#0a1020"; x.beginPath(); x.arc(X(.235), Y(.530 + d), 27, 0, 7); x.fill(); x.strokeStyle = "#7f93bb"; x.stroke(); });
      pave(x, 0, -.672, .560, .070, 18, "#7e8aa2", "#5a667f"); for (let k = 0; k < 24; k++) { x.fillStyle = "#4a566e"; x.fillRect(X(-.24) + k * 20, Y(-.655), 9, 34); }
      /* batterie : film, étiquette, languettes, nappe */
      pave(x, .105, -.155, .400, .930, 26, "#2a3347"); pave(x, .105, -.155, .350, .880, 12, null, "#56637f"); x.save(); x.translate(X(.105), Y(-.10)); x.save(); x.translate(-62, -200); logo(x, 1.24, "#7f8eae", "#8fb4ff"); x.restore();
      x.fillStyle = "#7f8eae"; x.font = "600 22px Texte, sans-serif"; x.textAlign = "center"; x.fillText("Batterie", 0, -30); x.fillStyle = "#56637f"; for (let k = 0; k < 5; k++) x.fillRect(-120, 10 + k * 18, [240, 200, 226, 150, 190][k], 5); x.restore();
      x.fillStyle = "#c98f3a"; x.fillRect(X(-.02), Y(.325), 60, 24); for (let k = 0; k < 6; k++) { x.fillStyle = "#f2cf86"; x.fillRect(X(-.012) + k * 8, Y(.319), 4, 12); }
    });
    /* fond de la coque : bobine de charge, aimants, nervures */
    this.tex.cuve = this.dessin(722, 1500, (x) => {
      x.fillStyle = "#3d4a66"; x.fillRect(0, 0, 722, 1500); x.strokeStyle = "#4d5c7c"; x.lineWidth = 3; for (let k = 1; k < 9; k++) { x.beginPath(); x.moveTo(40, k * 168); x.lineTo(682, k * 168); x.stroke(); }
      x.save(); x.translate(361, 780); x.fillStyle = "#2b3650"; x.beginPath(); x.arc(0, 0, 232, 0, 7); x.fill(); x.strokeStyle = "#c98f3a"; x.lineWidth = 4; for (let k = 0; k < 13; k++) { x.beginPath(); x.arc(0, 0, 90 + k * 7.5, 0, 7); x.stroke(); }
      for (let k = 0; k < 26; k++) { x.save(); x.rotate(k / 26 * 6.2832); x.fillStyle = "#93a2bf"; x.fillRect(-22, -224, 44, 22); x.restore(); } x.restore();
      x.fillStyle = "#c98f3a"; x.fillRect(340, 995, 14, 250); x.fillRect(366, 995, 14, 250); pave(x, 0, -.545, .16, .06, 8, "#1b2436", "#7f8eae");
      pave(x, .175, .565, .27, .27, 60, "#28324a", "#6b7a99"); [[.235, .625], [.115, .505]].forEach(([a, b]) => { x.fillStyle = "#0a1020"; x.beginPath(); x.arc(X(a), Y(b), 52, 0, 7); x.fill(); x.stroke(); }); [[-.29, .68], [-.29, -.68], [.29, -.68], [-.29, 0], [.29, 0]].forEach(([a, b]) => vis(x, a, b));
    });
    this.tex.puce = this.dessin(256, 256, (x) => {
      x.fillStyle = "#10203f"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "#5b8df0"; x.lineWidth = 3; x.strokeRect(16, 16, 224, 224); x.strokeStyle = "#2c4f92"; x.lineWidth = 2; x.strokeRect(28, 28, 200, 200);
      x.save(); x.translate(60, 52); logo(x, 1.36, "#dbe7ff", "#8fb4ff"); x.restore(); x.fillStyle = "#8fb4ff"; x.beginPath(); x.arc(42, 214, 6, 0, 7); x.fill();
    });
  }
  lie(n,t){const gl=this.gl;gl.activeTexture(gl.TEXTURE0+n);gl.bindTexture(gl.TEXTURE_2D,typeof t==="string"?this.tex[t]:t)}
  lumiere(P,VP){const l=this.lum;this.gl.useProgram(P.p);this.met(P,{uVP:VP,uOeil:[0,0,this.D],uCiel:l.slice(9,12),uSol:l.slice(12,15),uBoite:l.slice(15,18),uBande:l.slice(18,21),uDrap:l[21]});return P}
  /* Un téléphone, en parties opaques. */
  corps(t, VP, leger) {
    const P=this.lumiere(this.prog.matiere,VP), e = t.eclate, T = this.tel;
    const a = (dz) => dz ? mul(t.M, pose(0, 0, dz)) : t.M;
    const m = (nom, M, c, met, rug, genre = 0, tex) => { if (tex) this.lie(3, tex); this.met(P, { uM: M, uCouleur: c, uMetal: met, uRug: rug, uGenre: genre, uImage: 3 }); this.trace(T[nom]); };
    const bas = a(-.42 * e);
    m("cadre", bas, [.50, .56, .68], 1, .20, 1, "cuve"); m("boutons", bas, [.52, .58, .70], 1, .22);
    m("dos", bas, [.030, .085, .270], .15, .42, 2, "logo");
    if (!leger) { m("photo", bas, [.040, .105, .310], .2, .20); m("bagues", bas, [.45, .52, .66], 1, .16); m("lentilles", bas, [0, 0, 0], 0, .03, 4); m("flash", bas, [.9, .86, .74], 0, .3); }
    if (e > .002) {
      for (const [n, c, met, rug] of [["platine", [.10, .12, .16], .05, .50], ["batterie", [.02, .024, .034], .05, .50], ["carte", [.02, .05, .11], .05, .50], ["blocs", [.40, .44, .52], .30, .40]]) m(n, t.M, c, met, rug, 3, "carte");
      this.lie(3, "puce"); this.met(P, { uM: t.M, uCouleur: [.06, .12, .27], uMetal: .2, uRug: .22, uGenre: 5, uImage: 3 }); this.trace(T.puce);
    }
    const D=this.lumiere(this.prog.dalle,VP),s=t.ecran;this.lie(3,s.a);this.lie(4,s.b||s.a);this.met(D,{uM:a(.36*e),uA:3,uB:4,uPasse:s.passe||0,uLum:s.lum??1,uEclair:s.eclair||0});this.trace(T.ecran);
  }
  facade(t,VP){const P=this.lumiere(this.prog.facade,VP);this.met(P,{uM:t.eclate?mul(t.M,pose(0,0,.78*t.eclate)):t.M,uVerre:t.eclate});this.trace(this.tel.verre)}

  // v : { t, j, fonds, foyer, eclair, calme, calmeF, pointeur, serveur, n et nbas (lignes triées), effaces, tels }
  dessine(v){const gl=this.gl;gl.viewport(0,0,this.toile.width,this.toile.height);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.tEtat);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,COLS,LIGNES,gl.RGBA,gl.FLOAT,this.etat);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.tAtlas);this.lie(2,this.tSignes);
    let u=this.communs(this.fond,v);gl.uniform3fv(u.uFond1,v.fonds[0]);gl.uniform3fv(u.uFond2,v.fonds[1]);gl.uniform2fv(u.uFoyer,v.foyer);gl.uniform1f(u.uEclair,v.eclair);gl.bindVertexArray(this.vide);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.drawArrays(gl.TRIANGLES,0,3);
    // 1. les ombres portées des téléphones  2. les téléphones  3. les morceaux, du plus loin au plus près  4. les grains
    gl.enable(gl.BLEND);gl.bindBuffer(gl.ARRAY_BUFFER,this.tampon);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.ordre,0,v.nbas+v.n);
    this.quads(v,0,v.nbas);
    const D=this.D,VP=new Float32Array([2/this.l,0,0,0, 0,2/this.h,0,0, 0,0,-1.0689655/D,-1/D, 0,0,.862069,1]);gl.enable(gl.DEPTH_TEST);
    for(const t of v.tels){gl.disable(gl.BLEND);gl.depthMask(true);this.corps(t,VP,t.leger);gl.enable(gl.BLEND);gl.depthMask(false);this.facade(t,VP)}
    gl.depthMask(false);this.quads(v,v.nbas,v.n);
    if(v.effaces.length){u=this.communs(this.grain,v);gl.bindVertexArray(this.vaoG);gl.bindBuffer(gl.ARRAY_BUFFER,this.tampG);
      // Regroupées par taille, pour ne pas compter des grains qui n'existent pas
      const e=v.effaces.sort((a,b)=>a.n-b.n);for(let i=0;i<e.length;){let k=i;while(k<e.length&&e[k].n<=e[i].n*1.6)k++;gl.bufferSubData(gl.ARRAY_BUFFER,0,new Uint32Array(e.slice(i,k).map(x=>x.l)));gl.drawArraysInstanced(gl.POINTS,0,e[k-1].n,k-i);i=k}}
    gl.bindVertexArray(null)}
  quads(v,de,n){if(!n)return;const gl=this.gl,u=this.communs(this.morceau,v);gl.uniform1i(u.uSignes,2);gl.uniform2f(u.uPointeur,v.pointeur[0],v.pointeur[1]);gl.uniform2f(u.uServeur,v.serveur[0],v.serveur[1]);
    gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.tampon);gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,de*4);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n)}
}

/* ------------------------------------------------------------------
   Les morceaux, le téléphone, et leurs places dans chaque scène.
   Chaque scène donne une place à chaque morceau ; le défilement mêle la
   place d'avant et la place d'après. Un morceau sans rôle attend dans
   l'écran du téléphone : c'est de là qu'il sort, et là qu'il rentre.
   ------------------------------------------------------------------ */
const $=(s,p=document)=>p.querySelector(s),$$=(s,p=document)=>[...p.querySelectorAll(s)];
const borne=(x,a=0,b=1)=>x<a?a:x>b?b:x,doux=x=>{x=borne(x);return x*x*(3-2*x)},mel=(a,b,t)=>a+(b-a)*t;
const hasard=i=>{const x=Math.sin(i*91.7+13.1)*43758.5453;return x-Math.floor(x)};
const PETIT=()=>innerWidth<=860;
const ACCUEIL=0,NOM_SEUL=1,EFFACER=2,TOUT=3,PHOTO=4,PROTEGE=5,IDENTITES=6,BANC=7,VOIT=8,OUVERT=9,QUESTIONS=10,FIN=11;

// Sept colonnes du mur, de haut en bas
const MUR=["llina dessert instant pain lnoe code occupe essais lmax prix rentre2 merci",
"lfam heure lac lawa relu merci lpapa jetable oui tout libre15 galerie",
"sondage occupe lclub scelle rentre dossier lines envoyer moi1 instant saisie amax",
"echec lmax vocal dessert zoe llacw musique relu protege dispo asarah porte",
"ouvert mange protege lpapa rentre2 instant heure lclub duree oui pain apapa",
"lawa code vocal moi1 lnoe devis rentre lac libre15 scelle dossier llina",
"llacw prix occupe sondage lines dessert essais porte lfam rdv jetable mange"].map(c=>c.split(" "));
const NOMS=MUR.flat(),NB=NOMS.length;
const ajoute=l=>{const n=NOMS.length;NOMS.push(...l);return l.map((_,i)=>n+i)};
// Les morceaux qui n'ont qu'une scène
const FORMES=ajoute("fnum fmail facces fsms fk1 fk2 fk3 fk4 fk5 fk6 fmail fnum fsms facces fk3 fk1 fk6 fk2 fk5 fk4".split(" "));
const [NOMV]=ajoute(["nomv"]),CONTACTS=ajoute("ct1 ct2 ct3 ct4 ct5 ct6".split(" "));
const ICI=ajoute("heure dessert lac1 code merci1".split(" ")),LABAS=ajoute("heure2 dessert2 lac2 code2 merci2".split(" "));
const [TOI,TOI2]=ajoute(["toi","toi2"]);
const [PRISE,GALERIE]=ajoute(["instant","galerie"]),VIGNETTES=ajoute("g1 g2 g3 g4 g5 g6 g2 g4 g1 g6 g3 g5 g6 g1 g4 g2 g3 g1".split(" "));
const RONDE=ajoute("protege scelle essais ouvert scelle echec protege essais scelle ouvert".split(" ")),[DETRUIT]=ajoute(["essais"]);
const FEUILLES=ajoute("k1 k2 k3 k4 k5 k6".split(" "));
const VRAC="llina dessert code pain lmax occupe heure lfam prix relu merci lawa oui dispo scelle rentre moi1 lpapa dossier libre15 vocal envoyer lnoe porte musique instant lclub mange rentre2 lines decale protege".split(" ");
const NUEE=ajoute(Array.from({length:PETIT0?72:218},(_,i)=>VRAC[(i*7+(i>>5))%VRAC.length]));
const TOTAL=NOMS.length,PLAQUES=TOTAL;
const role=new Array(TOTAL).fill(null);[[FORMES,"formes"],[[NOMV],"nom"],[CONTACTS,"contact"],[ICI,"ici"],[LABAS,"labas"],[[TOI],"toi"],[[TOI2],"toi2"],[[PRISE],"prise"],[[GALERIE],"galerie"],[VIGNETTES,"vignette"],[RONDE,"ronde"],[[DETRUIT],"detruit"],[FEUILLES,"feuille"],[NUEE,"nuee"]].forEach(([l,r])=>l.forEach((i,n)=>role[i]=[r,n]));
const premier={};NOMS.forEach((n,i)=>premier[n]??=i);
const A_MOI=new Set("dessert lac lac1 rdv relu dossier occupe oui moi1 rentre2 toi heure2 merci2 code2".split(" "));
const CLAIRS=new Set([...A_MOI].filter(n=>n!=="rdv"));   // heure écrite en blanc
const GLISSE=new Set(["vocal"]);
// La conversation, de haut en bas : ce qui part, et quand (part du défilement)
const FIL=[{moi:0,part:.36},{moi:1,part:.46},{moi:1,part:.84},{moi:0,part:.66},{moi:0,part:.17}];
const HEURES=[[0,"18:06"],[.14,"18:06, lu"],[.24,"18:40"],[.34,"19:06"],[.52,"Demain, 9:00"],[.62,"Demain, 18:06"],[.72,"Dans 4 jours"],[.8,"Dans 7 jours"]];
const MONDES=[["heure","dessert","mange","occupe","merci","rentre","rentre2","llina","lfam","vocal","lac"],["envoyer","relu","decale","devis","libre15","dossier","lmax","lines","tout","duree"],["dispo","oui","prix","instant","lpapa","lnoe","jetable","galerie"],["musique","moi1","zoe","porte","pain","sondage","lclub","lawa","llacw"]];
const TEINTES=[[.16,.62,.76],[.86,.27,.56],[.36,.70,.42],[.95,.58,.22]];
const mondeDe=NOMS.slice(0,NB).map((n,i)=>{const j=MONDES.findIndex(l=>l.includes(n));return j<0?i%4:j});
const TAPIS="heure dessert code occupe prix relu merci oui dispo rentre moi1 envoyer rentre2 libre15 dossier pain vocal mange".split(" ").map(n=>premier[n]);
const PILE="llina sondage lfam protege lawa scelle lclub zoe lpapa lnoe llacw jetable".split(" ").map(n=>premier[n]);

// Rotations en quaternions : on peut les mêler sans à-coup
const quat=(rx,ry,rz)=>{const a=Math.cos(rx/2),b=Math.sin(rx/2),c=Math.cos(ry/2),d=Math.sin(ry/2),e=Math.cos(rz/2),f=Math.sin(rz/2);return[b*c*e-a*d*f,a*d*e+b*c*f,a*c*f-b*d*e,a*c*e+b*d*f]};
const fois=(p,q)=>[p[3]*q[0]+p[0]*q[3]+p[1]*q[2]-p[2]*q[1],p[3]*q[1]-p[0]*q[2]+p[1]*q[3]+p[2]*q[0],p[3]*q[2]+p[0]*q[1]-p[1]*q[0]+p[2]*q[3],p[3]*q[3]-p[0]*q[0]-p[1]*q[1]-p[2]*q[2]];
const tourne=(q,v)=>{const[x,y,z,w]=q,a=2*(y*v[2]-z*v[1]),b=2*(z*v[0]-x*v[2]),c=2*(x*v[1]-y*v[0]);return[v[0]+w*a+y*c-z*b,v[1]+w*b+z*a-x*c,v[2]+w*c+x*b-y*a]};
const DROIT=[0,0,0,1];
// L'orientation du téléphone (lacet, tangage, roulis en degrés, y vers le haut) dans le repère de la page (y vers le bas)
const qTel=t=>{const a=t.ry*RAD/2,b=t.rx*RAD/2,c=t.rz*RAD/2,q=fois(fois([0,Math.sin(a),0,Math.cos(a)],[Math.sin(b),0,0,Math.cos(b)]),[0,0,Math.sin(c),Math.cos(c)]);return[-q[0],q[1],-q[2],q[3]]};

const T3=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
// Pour chaque scène : fond (centre, bord), peau des morceaux (0 foncée, 1 claire), lumière du téléphone (0 nuit, 1 bleu)
const AMBIANCES=[["#0b1838","#050a1a",0,.15],["#1f5ad6","#0f327f",1,1],["#122a5e","#060c1d",1,.55],["#081128","#02050f",0,0],["#125a68","#06222f",1,.6],["#1a48ad","#0a2260",1,1],["#0d4f63","#072a38",0,.3],["#0c1c42","#050a1a",0,.2],["#0a1838","#040817",0,.1],["#14408f","#071a45",0,.8],["#0f2450","#060c1d",0,.3],["#1f5ad6","#0f327f",1,1]].map(([a,b,j,l])=>({a:T3(a),b:T3(b),j,l}));
const FONDS_ID=[["#0f6277","#062a36"],["#8a2058","#3a0b26"],["#2c5b33","#0f2615"],["#96530f","#3f2104"]].map(l=>l.map(T3)),ETEINT=["#0a1530","#040817"].map(T3);

class Orchestre{
  constructor(m){
    this.m=m;this.t=0;this.pointeur=[-9999,-9999];this.vise=[-9999,-9999];this.etats={};this.voulu={};this.inc=[0,0];
    this.toi={t0:-1,duree:6,vu:false};this.effac={t0:-1};this.pris={t0:-9};this.perte={t0:-1};this.secousse=-9;
    this.sections=$$("section.sc");this.cadres=this.sections.map(s=>$(".cadre",s)??s);this.contenus=this.cadres.map(c=>$(":scope>.large",c));
    this.poses=NOMS.map(()=>({p:[0,0,-600],q:DROIT.slice(),w:10,h:10,a:0,neuf:true,leve:0,tire:[0,0],elan:[0,0]}));
    this.cycles=NOMS.map((_,i)=>({t0:-hasard(i)*26,d:20+hasard(i+50)*22,ote:-1}));
    this.places=this.sections.map(s=>[0,1].map(n=>$(`[data-tel="${n}"]`,s)));this.calmes=this.sections.map(s=>$$("[data-calme]",s));
    this.zone=$(".z-serveur");this.tels=[0,1].map(()=>({x:0,y:0,z:0,e:.7,rx:0,ry:0,rz:0,eclate:0,neuf:true,q:DROIT}));
    this.effaces=[];this.wmur=this.colonnes(MUR.map((c,k)=>c.map((_,j)=>k*12+j)),20);
    const n=PETIT0?6:12,tous=[...Array(NB).keys(),...NUEE].sort((a,b)=>hasard(a+3)-hasard(b+3)),cols=Array.from({length:n},()=>[]);tous.forEach((i,k)=>cols[k%n].push(i));this.wnuee=this.colonnes(cols,18);this.nuage={};this.wnuee.forEach((c,k)=>c.l.forEach(e=>this.nuage[e.i]=[k,e.y]));
    this.coul=[AMBIANCES[0].a.slice(),AMBIANCES[0].b.slice()];
    this.slots={};$$("[data-f]").forEach(e=>this.slots[e.dataset.f]=e);
    this.restes={};$$("[data-r]").forEach(e=>{this.restes[e.dataset.r]=e});
  }
  colonnes(cols,ecart){return cols.map(c=>{let y=0;const l=c.map(i=>{const s=ATLAS[NOMS[i]],r={i,y,s};y+=s[3]+ecart;return r});return{l,h:y}})}
  cache(e){let r=this.releves.get(e);if(!r)this.releves.set(e,r=e.getBoundingClientRect());return r}
  // La place d'un repère quand sa scène est posée, quel que soit le défilement
  posee(e,k){let r=this.posees.get(e);if(!r){const a=this.cache(e),b=this.cache(this.cadres[k]),s=this.rects[k];let d=0;if(this.cadres[k]===this.sections[k])d=Math.min(0,s.top);if(k===FIN)d+=Math.min(0,s.bottom-this.m.h);r={left:a.left,top:a.top-b.top+d,width:a.width,height:a.height};this.posees.set(e,r)}return r}

  /* ----- Le téléphone ----- */
  // La pose voulue dans la scène k ; n = 0 : le tien, n = 1 : celui de Lina
  telephone(k,n){
    const e=this.places[k][n],p=this.avance[k],W=this.m.l,H=this.m.h,petit=PETIT();
    if(!e){const b=this.places[k][0],r=this.posee(b,k),d=k<BANC?1:1.15;return{x:W*.5*d+r.height*.42,y:r.top+r.height/2-H/2,z:-80,e:r.height/868,rx:0,ry:-70,rz:0,eclate:0}}
    const r=this.posee(e,k),t={x:r.left+r.width/2-W/2,y:r.top+r.height/2-H/2,z:0,e:r.height/868,rx:0,ry:0,rz:0,eclate:0},i=this.inc;
    switch(k){
      case ACCUEIL:t.ry=(petit?-9:-17)+i[0]*3;t.rx=3-i[1]*2;t.rz=petit?1.5:1.2;break;
      case NOM_SEUL:t.ry=mel(30,-14,doux(p*1.1))+i[0]*3;t.rx=4;t.rz=-2;break;
      case EFFACER:{const s=n?-1:1;t.ry=s*mel(petit?26:34,petit?18:22,p)+i[0]*2;t.rx=3;t.rz=-s*1.5;break}
      case TOUT:{const a=this.t-this.secousse;t.ry=i[0]*2;if(a<.55)t.x+=Math.sin(a*95)*4*(1-a/.55);if(petit)t.y+=H*.37*this.parti();break}
      case PHOTO:t.ry=mel(196,344,doux((p-.10)/.36))+i[0]*3;t.rx=mel(-5,3,doux((p-.1)/.36));t.rz=mel(7,-1.5,doux((p-.1)/.36));break;
      case PROTEGE:t.ry=360+(petit?0:9)+i[0]*2;t.rx=2;break;
      case IDENTITES:{const c=this.identite;t.ry=360+360*c+(petit?0:-12)+i[0]*3;t.rx=3;break}
      case BANC:{const s=n?-1:1;t.ry=1440+s*(petit?30:42);t.rx=4;if(n)t.ry-=1440;break}
      case VOIT:t.ry=1440+Math.sin(this.t*.4)*7+i[0]*3;t.rx=2;break;
      case OUVERT:{const o=doux((p-.02)/.55);t.eclate=o*(1-doux((p-.93)/.07)*0);t.ry=1440-mel(24,petit?50:56,o)+i[0]*4;t.rx=mel(4,13,o);t.rz=mel(0,-3,o);break}
      case QUESTIONS:t.ry=1440+26+i[0]*4;t.rx=4;t.rz=-3;break;
      case FIN:t.ry=1440+(petit?-7:-13)+i[0]*3;t.rx=3;t.rz=1}
    return t}
  // Ce que montre l'écran : une image, ou le passage d'une image à l'autre
  ecran(k,n){const p=this.avance[k];switch(k){
    case ACCUEIL:return["liste"];case NOM_SEUL:return["nom"];case EFFACER:return[n?"convh":"conv"];
    case TOUT:return[this.effac.t0<0?"question":"vide"];case PHOTO:{const a=this.t-this.pris.t0;return["viseur",null,0,a>=0&&a<.5?1-doux(a/.5):p>.44&&p<.52?1-Math.abs(p-.48)/.04:0]}
    case PROTEGE:return["max"];case IDENTITES:return["id"+(Math.round(this.identite)+1)];case BANC:return[n?"convh-n":"conv-n"];case VOIT:return["liste"];case OUVERT:return["liste"];case QUESTIONS:return["liste"];default:return["liste-j"]}}
  // Une place sur l'écran du téléphone, en pixels de l'app (390 par 844)
  surTel(o,t,x,y,w,h,leve=0,ech=1){const k=t.e,v=tourne(t.q,[(x+w/2-195)*k,(y+h/2-422)*k,.044*k/PX+3+leve]);o.x=t.x+v[0];o.y=t.y+v[1];o.z=t.z+v[2];o.w=w*k*ech;o.h=h*k*ech;o.q=t.q;o.a=1;o.flou=0;o.colle=1}

  /* ----- Les places ----- */
  repos(o,i){const s=ATLAS[NOMS[i]],t=this.tels[0],k=Math.min(1,300/s[2])*.8;this.surTel(o,t,40+hasard(i)*310-s[2]*k/2+20,150+hasard(i+9)*520,s[2]*k,s[3]*k);o.a=0;o.rentre=1;o.plein=0;o.k=-1;o.d=0;o.teinte=0;o.chiffre=0;o.clip=null;o.lum=1;o.monde=-1;o.ombre=.5;o.grain=PETIT0?3.4:2.6;o.dir=null;o.net=0;return o}
  dansRect(o,r,z=0){const f=1-z/this.m.D;o.x=(r.left+r.width/2-this.m.l/2)*f;o.y=(r.top+r.height/2-this.m.h/2)*f;o.z=z;o.w=r.width*f;o.h=r.height*f;o.q=DROIT;o.a=1;o.flou=0;o.rentre=0;o.colle=0;o.ombre=1;o.net=1}
  // Léger relief qui répond au pointeur
  penche(o,f){const dx=o.x+this.m.l/2-this.pointeur[0],dy=o.y+this.m.h/2-this.pointeur[1],g=Math.exp(-(dx*dx+dy*dy)/60000);o.z+=g*26;return quat(borne(dy/300,-1,1)*-f*g*4,borne(dx/300,-1,1)*f*g*4,0)}
  libre(o,x,y,z,w,h,q){o.x=x;o.y=y;o.z=z;o.w=w;o.h=h;o.q=q;o.a=1;o.rentre=0;o.colle=0;o.ombre=1;o.flou=borne((Math.abs(z)-330)/170,0,3)}

  /* Le mur : sept colonnes sur une scène courbe, qui avancent ensemble, d'un pas */
  mur(o,i){
    const col=Math.floor(i/12),c=this.wmur[col],e=c.l[i%12],s=e.s,L=this.m.l,H=this.m.h,petit=PETIT();
    const pas=3.4,n=Math.floor(this.t/pas),av=(n+doux((this.t-n*pas)/1.25))*88,sens=col%2?1:-1;
    const ech=petit?.62:1,R=2100,long=c.h;let y=((e.y+s[3]/2+sens*av+col*137)%long+long)%long-long/2;
    const u=(col-3)*392+(A_MOI.has(NOMS[i])?(358-s[2])/2:s[2]<330?-(358-s[2])/2:0),th=u/R;
    let v=[R*Math.sin(th),y,R*(1-Math.cos(th))*1.15-90*(1-Math.cos(y/520))];
    const G=quat(-.10+this.inc[1]*.05,-.34+this.inc[0]*.07,.075);v=tourne(G,v);
    // le mur se soulève sous le pointeur
    const X=v[0]*ech,Y=v[1]*ech,Z=v[2]*ech-(petit?330:300),f=this.m.D/(this.m.D-Z),dx=X*f+L/2-this.pointeur[0],dy=Y*f+H/2-this.pointeur[1],g=Math.exp(-(dx*dx+dy*dy)/42000);
    this.libre(o,X,Y,Z+g*95,s[2]*ech,s[3]*ech,fois(quat(-dy*g*.0011,dx*g*.0011,0),fois(G,quat(0,-th*1.05,0))));
    o.a=borne((long/2-Math.abs(y))/90);o.flou=borne((Math.abs(o.z)-330)/170,0,3.2)*(g>.3?.2:1);o.lum=mel(.62,1,borne(1-(Math.abs(o.z+120)-80)/620));
    this.vivre(o,i)}
  // Sur le mur, chaque message vit : son heure se vide, il s'efface, un autre arrive
  vivre(o,i){const c=this.cycles[i],s=ATLAS[NOMS[i]];if(!s[5])return;const a=this.t-c.t0;if(c.ote>=0){const d=(this.t-c.ote)/1.9;o.k=1;o.d=borne(d);if(d>1.5){c.ote=-1;c.t0=this.t}return}
    o.k=borne(a/c.d);if(o.k>=1&&this.scene<TOUT-.4)c.ote=this.t;const e=doux(a/.6);if(a>=0&&a<.6){o.a*=e;o.w*=.86+.14*e;o.h*=.86+.14*e}}

  /* Ce qu'on demande ailleurs : les formulaires tombent en poussière, le nom de compte reste */
  formes(o,i,n){
    const L=this.m.l,H=this.m.h,petit=PETIT(),p=this.avance[NOM_SEUL],t=this.tels[0],s=ATLAS[NOMS[i]],r=this.posee(this.places[NOM_SEUL][0],NOM_SEUL),cx=r.left+r.width/2-L/2,cy=r.top+r.height/2-H/2;
    const G=petit?[[-.27,-.33,70,.62],[.27,-.13,90,.62],[-.26,.16,110,.60],[.26,.36,80,.6]]:[[-.265,-.30,120,1],[.245,-.20,170,1],[-.25,.24,190,.98],[.25,.30,130,1]];
    let x,y,z,e;if(n<4){[x,y,z,e]=G[n];x=cx+x*(petit?L:L*.82);y=cy+y*(petit?r.height:H)}else{const m=n-4,a=m*2.4,R=.34+.16*(m%3)/2;x=cx+Math.cos(a)*R*L*(petit?.9:.86);y=cy+Math.sin(a)*R*H*(petit?.55:1.05);z=-120-60*(m%4);e=(petit?.5:.86)*(m%2?.92:1)}
    y+=Math.sin(this.t*.6+n*1.7)*7;const ar=doux(borne((this.scene-.45-n*.012)/.35));
    this.libre(o,x,y,z,s[2]*e,s[3]*e,quat(Math.sin(n*1.3)*.10,-(x-cx)/L*.75+Math.sin(this.t*.3+n)*.05,Math.sin(n*2.1)*.05));o.lum=z<0?.78:1;o.a=ar;
    const rang=n<4?[.10,.25,.40,.55][n]:.12+.56*((n*7)%16)/16;o.d=borne((p-rang)/.17);if(o.d>=1)o.a=0;o.dir=[(x-cx)*.35,-90]}
  nom(o,i){const s=ATLAS.nomv;if(this.cote===TOUT)return this.reste(o,"nomv");const p=this.avance[NOM_SEUL],r=this.posee(this.slots.nomv,NOM_SEUL),e=doux((p-.60)/.24);if(e<=0)return;const a={...o};this.dansRect(o,r,70);
    for(const k of["x","y","z","w","h"])o[k]=mel(a[k],o[k],e);o.z+=Math.sin(e*3.14)*90;o.a=borne(e*5);o.q=this.melQ(a.q,fois(this.penche(o,.05),quat(0,-.10,0)),e)}
  // Une fois les formulaires tombés, les proches arrivent : eux aussi n'ont qu'un nom
  proche(o,i,n){const p=this.avance[NOM_SEUL],e=doux((p-.66-n*.025)/.16);if(e<=0)return;const a={...o},t=this.tels[0],s=ATLAS[NOMS[i]],L=this.m.l,H=this.m.h,petit=PETIT(),c=n%2?1:-1,l=Math.floor(n/2),k=petit?.52:1.12;
    this.libre(o,t.x+c*(petit?L*.355:Math.min(312,L*.205)+l%2*20),t.y+(l-1)*H*(petit?.13:.21)-H*(petit?.10:.13)+Math.sin(this.t*.7+n)*6,-60+l*40,s[2]*k,s[3]*k,quat(0,-c*.34,c*.02));for(const q of["x","y","z","w","h"])o[q]=mel(a[q],o[q],e);o.q=this.melQ(a.q,o.q,e);o.a=borne(e*5)}
  // Au fond, le mur continue de vivre, loin et dans l'ombre
  fond(o,i,lum){this.mur(o,i);o.z-=PETIT()?120:190;o.lum=lum;o.flou=1.6;o.ombre=0;o.a*=.9}
  // Ce qui reste après « Tout effacer »
  reste(o,n){const e=this.restes[n];if(!e)return;this.dansRect(o,this.posee(e,TOUT),30);o.q=this.penche(o,.06);if(PETIT())o.a=this.parti()}
  // Sur téléphone, l'appareil descend une fois tout effacé et laisse la place à ce qui reste
  parti(){const E=this.effac;return E.t0<0?0:doux((this.t-E.t0-1.1)/.9)*(E.revient>=0?1-doux((this.t-E.revient)/.8):1)}

  /* Deux téléphones : la même conversation, et le même effacement */
  conversation(o,n,labas){
    const t=this.tels[labas],p=this.avance[EFFACER],petit=PETIT(),noms=labas?LABAS:ICI,m=petit?1.34:1,bas=petit?720:742;let y=bas;
    // Les messages du dessous partis, ceux du dessus descendent
    for(let k=FIL.length-1;k>=n;k--){const h=ATLAS[NOMS[noms[k]]][3]*m+9;y-=h*(1-doux((p-FIL[k].part-.12)/.05))}
    y-=(this.hToi??0);const f=FIL[n],s=ATLAS[NOMS[noms[n]]],moi=labas?!f.moi:f.moi,w=s[2]*m,h=s[3]*m;
    o.k=borne((p-.03)/(f.part-.03));o.d=borne((p-f.part)/.12);const l=doux((o.k-.72)/.28)*(petit?26:44);
    this.surTel(o,t,moi?390-12-w:12,y,w,h,6+l);o.rentre=0;o.ombre=.9;if(petit&&n===0)o.a=0;if(o.d>=1)o.a=0;o.dir=[labas?40:-40,-110]}
  mienne(o,labas){const T=this.toi;if(T.t0<0)return;const a=this.t-T.t0,s=ATLAS.toi,m=PETIT()?1.34:1,t=this.tels[labas],w=s[2]*m,h=s[3]*m;const v=borne((a-(labas?1.3:0))/.75),g=doux(v);if(v<=0){o.a=0;return}
    this.surTel(o,t,labas?12:390-12-w,(PETIT()?720:742)-h-6,w,h,8);const r=this.posee($(".composer .champ"),EFFACER);
    const dx=labas?this.tels[0].x:r.left+r.width/2-this.m.l/2,dy=labas?this.tels[0].y+t.e*260:r.top+r.height/2-this.m.h/2;o.x=mel(dx,o.x,g);o.y=mel(dy,o.y,g)-Math.sin(g*3.14)*46;o.z+=Math.sin(g*3.14)*150;o.rentre=0;
    const b=(a-2.2)/T.duree;o.k=borne(b);o.d=borne((a-2.2-T.duree)/1.7);if(o.d>=1){o.a=0;if(labas&&T.vu){T.vu=false;finDuMessage()}}}

  /* « Tout effacer » : des centaines de messages, puis une vague qui part du doigt */
  nuee(o,i,k){
    const c=this.nuage[i];if(!c)return;const s=ATLAS[NOMS[i]],petit=PETIT(),L=this.m.l,H=this.m.h,C=this.wnuee.length,col=this.wnuee[c[0]],ech=petit?.46:Math.max(.68,L/2100),long=col.h*ech,lar=petit?150:ech*336;
    let y=(((c[1]+s[3]/2)*ech+this.t*(c[0]%2?9:-9)+c[0]*71)%long+long)%long-long/2;const x=(c[0]-(C-1)/2)*lar,u=x/(L*.5);
    this.libre(o,x*(1+.05*Math.sin(this.t*.2)),y,-210+190*u*u-50*Math.cos(y/310)+30*Math.sin(c[0]*2.1+y*.004),s[2]*ech,s[3]*ech,quat(-y/H*.22,-u*.42,Math.sin(i)*.018));
    const g=Math.exp(-((o.x+L/2-this.pointeur[0])**2+(o.y+H/2-this.pointeur[1])**2)/26000);o.z+=g*70;o.a=borne((long/2-Math.abs(y))/60);o.lum=mel(.72,1,borne(Math.abs(u)*.9+g));o.k=.1+.7*hasard(i+40);o.flou=0;o.ombre=.7;o.grain=petit?6.5:5.2;
    if(k===VOIT){o.chiffre=1;o.lum*=.92;return}
    const E=this.effac;if(E.t0>=0){const f=this.m.D/(this.m.D-o.z),dx=o.x*f-E.x,dy=o.y*f-E.y,d=Math.hypot(dx,dy),a=this.t-E.t0-d/(petit?620:980)-.08*hasard(i),R=E.revient>=0?this.t-E.revient-hasard(i)*.7:-1;
      if(R>0){const e=doux(R/.8);o.a*=e;o.z-=(1-e)*500;return}
      const pousse=Math.exp(-Math.pow((a+.10)/.12,2));o.z+=pousse*110;o.lum+=pousse*.5;o.d=borne(a/1.35);o.dir=[dx/d*170,dy/d*150-40];if(o.d>=1)o.a=0}}

  /* La photo prise à l'instant sort de l'écran ; celle de la galerie, du tas de photos */
  prise(o,i){const p=this.avance[PHOTO],s=ATLAS.instant,R=this.t-this.pris.t0,e=this.pris.t0>0&&R<9?doux((R-.25)/1.1):doux((p-.5)/.17);const t=this.tels[0];if(e<=0)return;const a={};this.surTel(a,t,8,210,374,374*s[3]/s[2],4);this.dansRect(o,this.posee(this.slots.instant,PHOTO),90);for(const k of["x","y","z","w","h"])o[k]=mel(a[k],o[k],e);o.z+=Math.sin(e*3.14)*120;o.q=this.melQ(t.q,fois(this.penche(o,.05),quat(.03,-.10,-.012)),e);o.a=borne(e*8);o.k=.12}
  vignette(o,i,n){const L=this.m.l,H=this.m.h,petit=PETIT(),r=this.posee(this.slots.galerie,PHOTO),C=petit?5:6,x0=r.left+r.width/2-L/2,y0=r.top+r.height/2-H/2,c=n%C,l=Math.floor(n/C),pas=petit?88:172,ech=petit?.54:1.04;
    const x=x0+(c-(C-1)/2)*pas+(l%2)*pas*.5+((this.t*7)%pas)-pas/2,y=y0+(l-1)*pas*(petit?.95:.98);this.libre(o,x,y,-170-40*l,150*ech,150*ech,quat(.10,-.26,.05));o.flou=0;o.lum=.62;const q=(x-x0)/(C*pas*.5);o.a=borne((1-Math.abs(q))*4)*doux((this.scene-PHOTO+.45)/.4)}
  galerie(o,i){const p=this.avance[PHOTO],r=this.posee(this.slots.galerie,PHOTO),e=doux((p-.62)/.16);this.dansRect(o,r,60);if(e<=0){o.a=0;return}o.z=mel(-190,70,e);o.w*=mel(.5,1,e);o.h*=mel(.5,1,e);o.q=quat(.02,-.10*e-.26*(1-e),.012);o.a=borne(e*3);o.k=.1}

  /* Autour du téléphone, les messages protégés dans tous leurs états */
  ronde(o,i,n){const t=this.tels[0],s=ATLAS[NOMS[i]],L=this.m.l,H=this.m.h,petit=PETIT(),N=RONDE.length,a=n/N*6.2832+this.t*.07,Rx=petit?L*.62:Math.min(560,L*.37),z=Math.sin(a)*330-150,e=petit?.6:.95;this.libre(o,t.x+Math.cos(a)*Rx,t.y+Math.sin(a*2+n)*H*.26,z,s[2]*e,s[3]*e,quat(Math.sin(a*2)*.08,-Math.cos(a)*.55,Math.sin(n)*.05));
    // devant l'écran, ils laissent la place
    const dev=borne((Math.sin(a)-.15)/.3)*borne((.62-Math.abs(Math.cos(a)))/.2);o.a=1-dev;o.lum=mel(.6,1,borne((z+480)/480));o.flou=borne((-z-300)/130,0,2.4);o.k=((this.t*.02+hasard(i))%1)*.8}
  detruit(o){const P=this.perte;if(P.t0<0)return;const a=this.t-P.t0,r=P.r;this.surTel(o,this.tels[0],r[0],r[1],r[2],r[3],2);o.rentre=0;o.k=1;o.d=borne(a/1.5);o.dir=[90,-120];if(a>1.5)o.a=0}

  /* Les identités : un manège de mondes qui tourne avec le téléphone */
  mondes(o,i){
    const j=mondeDe[i],c=this.identite,t=this.tels[0],s=ATLAS[NOMS[i]],petit=PETIT(),L=this.m.l,H=this.m.h,voie=Math.floor(hasard(i+7)*4),off=[-1.0,-.60,.60,1.0][voie],th=(j-c)*1.5708+off,R=petit?300:620,Rx=petit?L*.62:L*.40;
    const ordre=(hasard(i+21)+this.t*.012*(voie%2?1:-1)*(petit?1:1)),y=((ordre%1+1)%1-.5)*H*1.24,e=petit?.56:.94,z=R*Math.cos(th)-R*.80;
    this.libre(o,t.x*.6+Math.sin(th)*Rx,y,z,s[2]*e,s[3]*e,quat(0,-th*.55,0));o.monde=j;o.teinte=.62;const loin=Math.abs(j-c);o.a=borne(1.25-loin*.95)*borne((H*.62-Math.abs(y))/70);o.lum=mel(1,.5,borne(loin));o.flou=borne(loin*3-.4,0,2.6);o.k=(this.t*.03+hasard(i))%1*.8;if(z>-20&&Math.abs(o.x-t.x)<t.e*250)o.z=Math.min(o.z,-90);
    // La dernière est jetable : son temps finit, elle s'éteint
    const p=this.avance[IDENTITES];if(j===3){o.d=borne((p-.80-hasard(i)*.07)/.12);if(o.d>=1)o.a=0;o.dir=[Math.sin(th)*90,-120]}}
  get identite(){const p=this.avance[IDENTITES]*4.7,n=Math.floor(p);return Math.min(3,n+doux((p-n-.62)/.38))}

  /* D'un téléphone à l'autre, à travers le serveur */
  tapis(o,i){
    const n=TAPIS.indexOf(i);if(n<0)return;const[a,b]=this.tels,s=ATLAS[NOMS[i]],petit=PETIT(),u=(n/TAPIS.length+this.t*.034)%1,v=n%3,e0=petit?.5:.92,e=doux(u/.13),f=doux((1-u)/.13),g=Math.min(e,f);
    const x=mel(a.x+a.e*30,b.x-b.e*30,u),y=mel(a.y,b.y,u)+(v-1)*(petit?52:92)*g+Math.sin(u*6.28+n)*10*g,ech=e0*mel(.45,1,g);
    this.libre(o,x,y,60+Math.sin(u*3.1416)*90,s[2]*ech,s[3]*ech,this.melQ(u<.5?a.q:b.q,quat(0,(.5-u)*.35,0),g));o.a=borne(Math.min(u,1-u)*22);o.chiffre=1;o.k=.2}

  /* Le code : de vraies feuilles, autour du téléphone ouvert */
  feuille(o,i,n){const t=this.tels[0],s=ATLAS[NOMS[i]],p=this.avance[OUVERT],L=this.m.l,H=this.m.h,petit=PETIT(),P=petit?[[-.30,-.20,-240],[.34,-.24,-330],[-.36,.20,-300],[.36,.16,-220],[0,-.33,-420],[.02,.33,-260]]:[[-.25,-.36,-230],[.26,-.34,-330],[-.30,.36,-300],[.27,.34,-160],[.02,-.52,-430],[.36,.02,-420]],[x,y,z]=P[n],e=(petit?.5:.84)*doux((this.scene-OUVERT+.5+p-n*.05)/.5);
    this.libre(o,t.x+x*L*(petit?1:.9),t.y+y*H+Math.sin(this.t*.4+n)*8,z,s[2]*e,s[3]*e,quat(.06,-.42,.02));o.flou=borne((-z-260)/120,0,1.6);o.lum=mel(1,.7,borne((-z-150)/280));o.a=borne(e*4)}

  /* Une pile de discussions qui sort du téléphone, à côté des questions */
  pile(o,i){
    const n=PILE.indexOf(i);if(n<0)return;const t=this.tels[0],s=ATLAS[NOMS[i]],N=PILE.length,petit=PETIT(),u=((n/N+this.t*.028)%1+1)%1,g=doux(u/.16),e=t.e*(petit?1.25:1.18)*mel(.8,1,g);
    this.libre(o,t.x+Math.sin(u*5.2)*t.e*150*g,t.y+mel(330,-470,u)*t.e*1.15,mel(40,130+60*Math.sin(u*7),g),s[2]*e,s[3]*e,fois(this.melQ(t.q,quat(-.08,.22,-.03),g*.6),DROIT));o.a=borne(u*9)*borne((1-u)*6);o.k=.2+.5*u;o.d=borne((u-.80)/.20)*(s[5]?1:0)}

  /* Tout rentre dans le téléphone */
  retour(o,i){
    const t=this.tels[0],s=ATLAS[NOMS[i]],p=this.avance[FIN],petit=PETIT(),cx=t.x,cy=t.y,an=i/NB*31.4+this.t*.10,rang=i%5,R=(petit?170:330)+rang*(petit?46:92),part=hasard(i+3)<.42?0:doux((p*1.5-.06-hasard(i)*.62)/.42),ray=R*(1-part),a2=an+part*2.2,e=(petit?.46:.84)*mel(1,.3,part);
    this.libre(o,cx+Math.cos(a2)*ray*1.18,cy+Math.sin(a2)*ray*.82,mel(Math.sin(a2+1)*150-150,30,part),s[2]*e,s[3]*e,quat(Math.sin(a2)*.28*(1-part),-Math.cos(a2)*.5*(1-part),0));if(o.z>-80&&Math.abs(o.x-cx)<t.e*260&&part<.4)o.z=-110;
    o.a=1-doux((part-.86)/.14);o.flou=borne(Math.abs(o.z+40)/110-.5,0,2.6)*(1-part);o.lum=mel(.78,1,borne((o.z+260)/300));o.k=.2}

  place(k,o,i){this.repos(o,i);this.cote=k;const r=role[i];
    if(!r)switch(k){case ACCUEIL:this.mur(o,i);break;case TOUT:case VOIT:this.nuee(o,i,k);break;case IDENTITES:this.mondes(o,i);break;case BANC:this.tapis(o,i);break;case QUESTIONS:this.pile(o,i);break;case EFFACER:this.fond(o,i,.30);break;case PROTEGE:this.fond(o,i,.42);break;case FIN:this.retour(o,i)}
    else{const[q,n]=r;if(q==="nuee"){if(k===TOUT||k===VOIT)this.nuee(o,i,k)}
      else if(k===NOM_SEUL){if(q==="formes")this.formes(o,i,n);else if(q==="nom")this.nom(o,i);else if(q==="contact")this.proche(o,i,n)}
      else if(k===EFFACER){if(q==="ici")this.conversation(o,n,0);else if(q==="labas")this.conversation(o,n,1);else if(q==="toi")this.mienne(o,0);else if(q==="toi2")this.mienne(o,1)}
      else if(k===TOUT){if(q==="nom")this.reste(o,"nomv");else if(q==="contact")this.reste(o,NOMS[i])}
      else if(k===PHOTO){if(q==="prise")this.prise(o,i);else if(q==="galerie")this.galerie(o,i);else if(q==="vignette")this.vignette(o,i,n)}
      else if(k===PROTEGE){if(q==="ronde")this.ronde(o,i,n);else if(q==="detruit")this.detruit(o)}
      else if(k===OUVERT&&q==="feuille")this.feuille(o,i,n)}
    return o}

  mesure(){this.releves=new Map;this.posees=new Map;const h=this.m.h,R=this.rects=this.sections.map(s=>this.cache(s));let k=0;R.forEach((r,i)=>{if(r.top<=.5)k=i});
    this.avance=R.map(r=>r.height>h+1?borne(-r.top/(r.height-h)):r.top<=0?1:0);this.de=k;this.vers=Math.min(k+1,R.length-1);this.fondu=k<R.length-1?borne(1-R[k+1].top/h):0;this.scene=k+this.fondu;
    if(this.fixerScene!==undefined){this.de=this.vers=this.fixerScene;this.fondu=0;this.scene=this.de;this.avance[this.de]=this.fixerPart}}
  // Les textes s'éteignent avant que la scène suivante ne se compose
  textes(){const T=this.fondu;this.vis=this.contenus.map((c,i)=>i===this.de?1-doux(T/.36):i===this.vers?doux((T-.58)/.36):0);this.contenus.forEach((c,i)=>{const v=this.vis[i]<.01?0:+this.vis[i].toFixed(3);if(c._v!==v){c._v=v;c.style.opacity=v;c.style.pointerEvents=v>.5?"":"none"}})}

  image(dt){
    const m=this.m;m.taille();this.t+=dt;this.mesure();this.textes();const P=this.pointeur,V=this.vise,f=1-Math.exp(-dt*11);if(P[0]<-999||V[0]<-999){P[0]=V[0];P[1]=V[1]}else{P[0]+=(V[0]-P[0])*f;P[1]+=(V[1]-P[1])*f}
    const vis=V[0]>-999?[(V[0]/m.l-.5)*2,(V[1]/m.h-.5)*2]:[0,0];this.inc[0]+=(vis[0]-this.inc[0])*(1-Math.exp(-dt*3));this.inc[1]+=(vis[1]-this.inc[1])*(1-Math.exp(-dt*3));
    for(const n in this.voulu){const v=this.voulu[n];let e=this.etats[n]??0;if(typeof v==="object"){e=(this.t-v.t0)/v.d;if(e>=1){e=0;delete this.voulu[n]}}else e+=(v-e)*(1-Math.exp(-dt*9));this.etats[n]=e}
    const de=this.de,vers=this.vers,T=this.fondu,a=this.oa??={},b=this.ob??={};
    const ht=this.toi.t0>=0&&this.t-this.toi.t0<2.2+this.toi.duree+1.6?ATLAS.toi[3]*(PETIT()?1.34:1)+9:0;this.hToi=(this.hToi??0)+(ht-(this.hToi??0))*(1-Math.exp(-dt*7));

    // Les deux téléphones, mêlés puis lissés
    const tm=doux(T),tels=[];this.tels.forEach((t,n)=>{const A=this.telephone(de,n),B=T>0&&de!==vers?this.telephone(vers,n):A;const g=t.neuf?1:1-Math.exp(-dt*13);t.neuf=false;for(const k of["x","y","z","e","rx","ry","rz","eclate"])t[k]+=(mel(A[k],B[k],tm)-t[k])*g;
      const arc=Math.sin(tm*Math.PI);t.dz=-arc*60;t.q=qTel(t);const S=t.e/PX;t.M=pose(t.x,-t.y,t.z+t.dz,t.rx,t.ry,t.rz,S);
      const E=this.ecran(de,n),F=T>0?this.ecran(vers,n):E;t.ecran=T>0&&E[0]!==F[0]?{a:E[0],b:F[0],passe:borne((T-.4)/.25),eclair:Math.max(E[3]||0,F[3]||0)}:{a:E[0],eclair:E[3]||0};
      const demi=t.e*240;if(Math.abs(t.x)-demi<m.l/2+40&&t.y-t.e*470<m.h/2)tels.push(t)});
    tels.sort((x,y)=>x.z-y.z);

    this.effaces.length=0;const ordre=[],E=m.etat,vit=1-Math.exp(-dt*15);
    for(let i=0;i<TOTAL;i++){
      const o=this.poses[i],nom=NOMS[i],s=ATLAS[nom];let c;
      if(T<=0||de===vers)c=this.place(de,a,i);
      else{this.place(de,a,i);this.place(vers,b,i);if(a.a<.004&&b.a<.004&&o.a<.004){o.a=0;continue}
        const rg=.55*hasard(i*3+1)+.45*borne((a.x/m.l)+.5),e=doux(borne(T*1.5-.5*rg)),arc=Math.sin(e*Math.PI);c=a;const pa=a.a,pb=b.a;
        for(const k of["x","y","z","w","h","teinte"])c[k]=mel(a[k],b[k],e);c.z+=arc*(pa+pb>.05?120:0);c.q=this.melQ(a.q,b.q,e);c.flou=mel(a.flou,b.flou,e);c.lum=mel(a.lum,b.lum,e);c.ombre=mel(a.ombre,b.ombre,e);
        // Rentrer dans l'écran, en sortir, ou glisser d'une place à l'autre
        c.a=pa>.01&&pb>.01?mel(pa,pb,e):pb>.01?pb*doux((e-.04)/.22):pa*(1-doux((e-.74)/.22));
        c.net=0;if(e>.5){c.k=b.k;c.d=b.d;c.dir=b.dir;c.chiffre=b.chiffre;c.monde=b.monde}c.grain=Math.max(a.grain,b.grain);c.colle=0}
      if(c.a<.004&&o.a<.004){o.a=0;o.neuf=true;continue}
      const saut=o.neuf||o.a<.01||c.colle,g=saut?1:vit;o.neuf=false;
      // Survol, prise en main
      o.leve+=((this.survol===i?1:0)-o.leve)*(1-Math.exp(-dt*12));if(this.prise_?.i!==i){for(let q=0;q<2;q++){o.elan[q]+=(-120*o.tire[q]-13*o.elan[q])*Math.min(dt,.033);o.tire[q]+=o.elan[q]*Math.min(dt,.033)}}
      o.p[0]+=(c.x-o.p[0])*g;o.p[1]+=(c.y-o.p[1])*g;o.p[2]+=(c.z-o.p[2])*g;o.w+=(c.w-o.w)*g;o.h+=(c.h-o.h)*g;o.a+=(c.a-o.a)*(saut?1:1-Math.exp(-dt*22));o.q=saut?c.q:this.melQ(o.q,c.q,g);
      const z=o.p[2]+o.leve*34+(o.tire[0]||o.tire[1]?Math.min(60,Math.hypot(...o.tire)*.4):0),L=i*COLS*4,q=o.leve>.01&&V[0]>-999?fois(quat((o.p[1]+m.h/2-V[1])*.0011*o.leve,-(o.p[0]+m.l/2-V[0])*.0008*o.leve,0),o.q):o.q;
      o.vz=z;if(o.a<=.004)continue;
      E.set([o.p[0]+o.tire[0],o.p[1]+o.tire[1],z,o.a, o.w,o.h,0,c.flou*(1-o.leve), q[0],q[1],q[2],q[3], 0,0,0,c.ombre, s[0],s[1],s[2],s[3]],L);
      const B=ATLAS[nom+"+"],pl=s[5];E[L+20]=B?B[0]:0;E[L+21]=B?B[1]:0;E[L+22]=B?(this.etats[nom]??0):0;E[L+23]=GLISSE.has(nom)?1:0;
      if(pl){E[L+24]=pl[0];E[L+25]=pl[1];E[L+26]=pl[2];E[L+27]=pl[3]}else E[L+26]=0;E[L+28]=c.k;E[L+29]=c.d;E[L+30]=hasard(role[i]?.[0]==="labas"?ICI[role[i][1]]:i);E[L+31]=c.chiffre;
      E[L+32]=s[4][0];E[L+33]=s[4][1];E[L+34]=s[4][2];E[L+35]=s[4][3];E[L+36]=s[2];E[L+37]=s[3];E[L+38]=CLAIRS.has(nom)?1:0;E[L+39]=c.lum;
      if(c.clip)E.set(c.clip,L+40);else E.fill(0,L+40,L+44);const tt=TEINTES[Math.max(0,c.monde)];E[L+44]=tt[0];E[L+45]=tt[1];E[L+46]=tt[2];E[L+47]=c.teinte;
      const D=c.dir??[60,-88];E[L+48]=c.grain;E[L+49]=D[0];E[L+50]=D[1];E[L+51]=c.net??0;
      ordre.push(i);if(c.d>0&&c.d<1)this.effaces.push({l:i,n:Math.ceil(s[2]/c.grain)*Math.ceil(s[3]/c.grain)})}

    // Ombres des téléphones et plaque du serveur
    let l=PLAQUES;const bas=[],plaque=(x,y,z,w,h,ray,c,al,fl,q)=>{const L=l*COLS*4;E.fill(0,L,L+COLS*4);E.set([x,y,z,al, w,h,1,fl, q[0],q[1],q[2],q[3], c[0],c[1],c[2],0],L);E.fill(ray,L+32,L+36);E[L+39]=1;E[L+48]=3;bas.push(l++)};
    for(const t of tels){const v=t.e;plaque(t.x+38*v,t.y+74*v,t.z-170,414*v,868*v,60*v,[0,.012,.05],.58,58*v,t.q);plaque(t.x+10*v,t.y+24*v,t.z-60,414*v,868*v,62*v,[0,.008,.03],.5,22*v,t.q)}
    let serveur=[-9999,-9999];const kb=de===BANC?1-doux(T/.4):vers===BANC?doux((T-.5)/.45):0;
    if(kb>0){const r=this.posee(this.zone,BANC);serveur=[r.left,r.left+r.width];plaque(r.left+r.width/2-m.l/2,r.top+r.height/2-m.h/2,-40,r.width,r.height,30,[.045,.095,.21],kb,0,DROIT)}
    if(de===VOIT||vers===VOIT&&T>.5||de===BANC&&T>.4)serveur=[-9999,9999];
    ordre.sort((x,y)=>this.poses[x].vz-this.poses[y].vz);m.ordre.set(bas);m.ordre.set(ordre,bas.length);

    // Ambiance de la scène
    const amb=k=>{const A=AMBIANCES[k];if(k!==IDENTITES)return A;const c=this.identite,n=Math.min(2,Math.floor(c)),u=c-n,fin=doux((this.avance[k]-.82)/.14),F=q=>[0,1,2].map(i=>mel(mel(FONDS_ID[n][q][i],FONDS_ID[n+1][q][i],u),ETEINT[q][i],fin));return{a:F(0),b:F(1),j:0,l:A.l}};
    const A=amb(de),B=T>0?amb(vers):A,u=doux((T-.15)/.7),mm=(x,y)=>x.map((v,i)=>mel(v,y[i],u));m.lum=L_NUIT.map((v,i)=>mel(v,L_BLEU[i],mel(A.l,B.l,u)));
    const calme=new Float32Array(20),calmeF=new Float32Array(5);let nc=1;calme.set([-60,-60,m.l+60,PETIT()?40:52]);calmeF[0]=.96;for(const k of T>0?[de,vers]:[de])for(const e of this.calmes[k]){const r=this.cache(e);if(nc<5&&this.vis[k]>.01&&r.bottom>0&&r.top<m.h){const g=+(e.dataset.calme||.95);calme.set([r.left,r.top,r.right,r.bottom],nc*4);calmeF[nc++]=g*this.vis[k]}}
    const fl=this.ecran(de,0)[3]||0,t0=this.tels[0];
    m.dessine({t:this.t,j:doux((mel(A.j,B.j,T)-.25)/.5),fonds:[mm(A.a,B.a),mm(A.b,B.b)],foyer:[t0.x+m.l/2,t0.y+m.h/2],eclair:fl*.5,calme,calmeF,pointeur:P,serveur,nbas:bas.length,n:ordre.length,effaces:this.effaces,tels:this.sansTel?tels.filter(t=>t!==t0):tels});this.surPose?.()}

  melQ(a,b,t){let d=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],s=d<0?-1:1;const r=[0,1,2,3].map(i=>a[i]*(1-t)+b[i]*s*t),n=Math.hypot(...r)||1;return r.map(x=>x/n)}
  // La transformation CSS qui pose un écran de 390 par 844 sur la dalle du téléphone
  matrice(){const t=this.tels[0],m=this.m,k=t.e,D=m.D,a=tourne(t.q,[k,0,0]),b=tourne(t.q,[0,k,0]),z=tourne(t.q,[-195*k,-422*k,.0352*k/PX]),c=[t.x+z[0],t.y+z[1],t.z+t.dz+z[2]],X=m.l/2,Y=m.h/2,w=[-a[2]/D,-b[2]/D,1-c[2]/D];
    return`matrix3d(${[a[0]+X*w[0],a[1]+Y*w[0],0,w[0], b[0]+X*w[1],b[1]+Y*w[1],0,w[1], 0,0,1,0, c[0]+X*w[2],c[1]+Y*w[2],0,w[2]].map(v=>v.toFixed(7)).join()})`}

  // Quel morceau est sous le pointeur ?
  sous(x,y){let best=-1,bz=-1e9;const m=this.m;for(let i=0;i<TOTAL;i++){const o=this.poses[i];if(o.a<.5)continue;const f=m.D/(m.D-o.vz),X=(o.p[0]+o.tire[0])*f+m.l/2,Y=(o.p[1]+o.tire[1])*f+m.h/2;if(Math.abs(x-X)<o.w*f/2&&Math.abs(y-Y)<o.h*f/2&&o.vz>bz){bz=o.vz;best=i}}
    // Le téléphone cache ce qui est derrière lui
    const t=this.tels[0];if(best>=0&&bz<t.z&&Math.abs(x-m.l/2-t.x)<t.e*200&&Math.abs(y-m.h/2-t.y)<t.e*430)return-1;return best}
  touche(i){const n=NOMS[i],s=ATLAS[n];if(n==="vocal"){if(typeof this.voulu.vocal==="object"){delete this.voulu.vocal;this.etats.vocal=0}else this.voulu.vocal={t0:this.t,d:5.2}}
    else if(ATLAS[n+"+"])this.voulu[n]=(this.voulu[n]??0)>.5?0:1;
    else if(this.scene<.5&&i<NB&&s[5]&&this.cycles[i].ote<0)this.cycles[i].ote=this.t;
    else this.poses[i].elan[1]=-260}
}

/* ------------------------------------------------------------------
   La page
   ------------------------------------------------------------------ */
const racine=document.documentElement;
// Les emplacements des morceaux prennent leur taille
$$("[data-f],[data-r]").forEach(e=>{const s=ATLAS[e.dataset.f??e.dataset.r];e.style.setProperty("--w",s[2]);e.style.setProperty("--h",s[3])});
let orchestre=null;

/* ----- Le téléphone utilisable : une seule app, posée sur la dalle ----- */
const vif=$("#vif"),app=new App($("#vif .ecr"));app.gardeEcran=false;
const marque=k=>$$(".choix button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.k===k));
const auto=new Demo(app,marque);let main=false,vive=ACCUEIL;
const prend=()=>{if(main||vive!==ACCUEIL)return;main=true;auto.arrete();marque("");$(".choix .note").textContent="À toi. Les réponses sont préparées, le temps est accéléré."};
vif.addEventListener("pointerdown",prend);vif.addEventListener("keydown",e=>{prend();if(vive===PROTEGE&&app.secret&&/^\d$|^Backspace$/.test(e.key)&&!e.target.matches("input"))app.chiffre({dataset:{n:e.key==="Backspace"?"x":e.key}})});
$$(".choix button").forEach(b=>b.onclick=()=>{prend();marque(b.dataset.k);app.mene(b.dataset.k)});
// À chaque scène qui s'en sert, l'app se met au bon endroit
const VIVES=[ACCUEIL,TOUT,PROTEGE,FIN];
function installe(k){if(vive===k)return;vive=k;auto.arrete();app.ferme();app.ec="";app.fils={};app.secret=null;app.el.classList.toggle("nuit",k===ACCUEIL||k===TOUT);
  if(k===ACCUEIL){app.va("liste");if(!main)auto.lance()}
  if(k===TOUT)app.va(orchestre?.effac.t0>=0?"vide":"question");
  if(k===PROTEGE){montreEssais([]);app.va("conv","max");dit("#protege-etat","Dans le téléphone, ouvre le message. Le code est 4817, ou trompe-toi.")}
  if(k===FIN)app.va("liste")}
function colleEcran(){
  const o=orchestre,T=o.fondu;let k=-1,v=0;if(VIVES.includes(o.de)&&T<.12){k=o.de;v=1-T/.12}else if(T>.88&&VIVES.includes(o.vers)){k=o.vers;v=(T-.88)/.12}
  if(k===TOUT&&o.t-o.secousse<.02)v=1;
  if(k>=0)installe(k);v=v<.02?0:+v.toFixed(2);if(vif._v!==v){vif._v=v;vif.style.opacity=v;vif.style.visibility=v?"visible":"hidden";vif.style.pointerEvents=v>.9?"auto":"none"}
  if(v){const m=o.matrice();if(vif._m!==m)vif.style.transform=vif._m=m}}
document.addEventListener("visibilitychange",()=>auto.pause=document.hidden);
const dit=(s,t)=>{const e=$(s);if(e.textContent!==t)e.textContent=t};

/* ----- Tout effacer ----- */
const etatTout="Touche « Confirmer » sur le téléphone.";
app.quand=(q,x)=>{
  if(q==="tout"&&orchestre){const o=orchestre,X=x[0]-o.m.l/2,Y=x[1]-o.m.h/2;if(vive===TOUT){o.effac={t0:o.t,x:X,y:Y,revient:-1};dit("#tout-etat","Tout est parti. Il reste ton nom de compte et tes contacts.");setTimeout(()=>{if(o.effac.t0>=0)$("#revoir").hidden=false},2300)}
    else if(vive===ACCUEIL)for(let i=0;i<NB;i++){const p=o.poses[i],c=o.cycles[i];if(ATLAS[NOMS[i]][5]&&c.ote<0)c.ote=o.t+Math.hypot(p.p[0]-X,p.p[1]-Y)/1100}}
  if(q==="annule"&&vive===TOUT){dit("#tout-etat","Annulé, rien n'a bougé.");setTimeout(()=>{if(vive===TOUT&&app.ec==="liste"){orchestre.secousse=orchestre.t;app.va("question");dit("#tout-etat",etatTout)}},2200)}
  if(vive!==PROTEGE)return;
  if(q==="essai")montreEssais(Array(x-1).fill("rate")),dit("#protege-etat",x===1?"Quatre chiffres. Le bon est 4817.":x===2?"Raté. Il reste deux essais.":"Encore raté. Dernier essai.");
  if(q==="juste"){const l=$$("#tentatives li.rate").length;montreEssais([...Array(l).fill("rate"),"bon"]);dit("#protege-etat","Ouvert. Il s'efface après lecture.")}
  if(q==="perdu")montreEssais(["rate","rate","rate"]),dit("#protege-etat","Trois ratés, le message n'existe plus.")};
const montreEssais=l=>$$("#tentatives li").forEach((e,i)=>e.className=l[i]??"");
const remet=()=>{const o=orchestre;if(!o||o.effac.t0<0)return;o.effac={t0:-1};$("#revoir").hidden=true;dit("#tout-etat",etatTout)};
$("#revoir").onclick=()=>{const o=orchestre;if(!o)return;$("#revoir").hidden=true;o.effac.revient=o.t;setTimeout(()=>{remet();if(vive===TOUT){o.secousse=o.t;app.va("question")}},1700)};

/* ----- Message protégé : le même message, en grains ----- */
app.detruit=async m=>{const o=orchestre;if(!o||vive!==PROTEGE)return efface(m);let x=0,y=0;for(let q=m;q&&q!==app.el;q=q.offsetParent){x+=q.offsetLeft;y+=q.offsetTop-(q.offsetParent&&q.offsetParent!==app.el?q.offsetParent.scrollTop:0)}
  o.perte={t0:o.t,r:[x,y,m.offsetWidth,m.offsetHeight]};o.poses[DETRUIT].neuf=true;m.style.visibility="hidden";await attend(1350);m.remove()};
$("#rejouer").onclick=()=>{vive=-1;installe(PROTEGE)};

/* ----- Photo ----- */
// Si le téléphone montre encore son dos, la page avance d'abord jusqu'à l'écran
$("#prendre").onclick=()=>{const o=orchestre;if(!o)return;const s=$(".sc.photo"),avant=o.avance[PHOTO]<.5;if(avant)scrollTo({top:s.getBoundingClientRect().top+scrollY+(s.offsetHeight-innerHeight)*.56,behavior:"smooth"});o.pris={t0:o.t+(avant?.8:0)}};

/* ----- Ce que le visiteur écrit entre dans la scène ----- */
const DUREES_BULLE=[["Dès lu",2.6],["1 h",4.5],["1 jour",7],["7 jours",10]];
const toile=()=>{const c=document.createElement("canvas"),k=c.getContext("2d");c.width=676;c.height=184;k.scale(2,2);return[c,k]};
function dessineBulle(texte,cle,moi){
  const A=ATLAS[cle],mes=toile()[1];mes.font="400 16.5px Texte";
  const lignes=[""];for(const mot of texte.split(" ")){const essai=(lignes.at(-1)+" "+mot).trim();if(mes.measureText(essai).width>290&&lignes.at(-1))lignes.push(mot);else lignes[lignes.length-1]=essai}lignes.length=Math.min(lignes.length,2);
  const w=Math.ceil(Math.max(96,...lignes.map(l=>mes.measureText(l).width))+30),h=Math.round(36+22.3*lignes.length+3),lp=moi?73:47,ray=moi?[21,21,6,21]:[21,21,21,6],pl=[w-lp-9,h-28,lp,20];
  const peint=nuit=>{const[c,k]=toile();if(moi){const g=k.createLinearGradient(w*.2,0,w*.8,h);g.addColorStop(0,nuit?"#0058a8":"#2368d8");g.addColorStop(1,nuit?"#11307c":"#1c4dba");k.fillStyle=g}else k.fillStyle=nuit?"#131b2b":"#fff";k.beginPath();k.roundRect(0,0,w,h,ray);k.fill();
    const e=moi||nuit?"#fff":"#0a1a38";k.fillStyle=e;k.font="400 16.5px Texte";lignes.forEach((l,i)=>k.fillText(l,14,26+i*22.3));k.font="400 12px Texte";k.globalAlpha=.86;k.fillText("18:06",pl[0]+8,pl[1]+14);k.globalAlpha=.22;k.strokeStyle=e;k.beginPath();k.roundRect(pl[0]+.5,pl[1]+.5,pl[2]-1,pl[3]-1,10);k.stroke();k.globalAlpha=1;
    if(moi){k.strokeStyle="#8FD0FF";k.lineWidth=2.2;k.lineCap=k.lineJoin="round";k.translate(pl[0]+45,pl[1]+4);k.stroke(new Path2D("M1.500 6.500 5 10l7-8M8.500 9.500 9 10l8-8"))}return c};
  ATLAS[cle]=[A[0],A[1],w,h,ray,pl];return[A[0],A[1],peint(true),peint(false)]}
let imgNom;function dessineNom(nom){const A=ATLAS.nomv,peint=nuit=>{const[c,k]=toile();k.fillStyle=nuit?"#131b2b":"#fff";k.beginPath();k.roundRect(0,0,A[2],A[3],A[4]);k.fill();k.save();k.beginPath();k.roundRect(20,14,64,64,23);k.clip();k.drawImage(imgNom,20,14,64,64);k.restore();
    k.fillStyle="#fff";k.font="600 27px Titre";k.textAlign="center";k.fillText((nom[0]||"h").toUpperCase(),52,56);k.textAlign="left";k.fillStyle=nuit?"#a9b6cd":"#4a5c7c";k.font="400 15px Texte";k.fillText("Ton nom de compte",100,36);k.fillStyle=nuit?"#fff":"#0a1a38";let t=31;do k.font=`600 ${t--}px Titre`;while(k.measureText("@"+nom).width>214);k.fillText("@"+nom,100,67);return c};
  return[A[0],A[1],peint(true),peint(false)]}
let attNom;$("#nom").oninput=e=>{const v=e.target.value.toLowerCase().normalize("NFD").replace(/[^a-z0-9._-]/g,"");e.target.value=v;clearTimeout(attNom);attNom=setTimeout(()=>{if(orchestre){orchestre.m.remplace(...dessineNom(v||"hugom"));const p=orchestre.poses[NOMV];p.elan[1]=-160}},90)};
const etatComposer=$("#composer-etat");
function finDuMessage(){etatComposer.textContent="Effacé, chez toi et chez Lina."}
$("#composer").onsubmit=e=>{e.preventDefault();const i=$("#mot"),texte=i.value.trim()||i.placeholder,d=+$("#composer input:checked").value;i.value="";etatComposer.textContent="Lu. Le contour de l'heure se vide des deux côtés.";
  if(!orchestre){setTimeout(finDuMessage,DUREES_BULLE[d][1]*1000);return}
  const o=orchestre;o.m.remplace(...dessineBulle(texte,"toi",true));o.m.remplace(...dessineBulle(texte,"toi2",false));o.toi={t0:o.t,duree:DUREES_BULLE[d][1],vu:true};o.poses[TOI].neuf=o.poses[TOI2].neuf=true};
$("#composer").addEventListener("change",e=>{if(e.target.name==="duree"&&$("#mot").value.trim())$("#composer").requestSubmit()});

/* ----- Identités ----- */
const ids=$$("#ids li");ids.forEach((l,i)=>$("button",l).onclick=()=>{const s=$(".identites"),h=s.offsetHeight-innerHeight;scrollTo({top:s.getBoundingClientRect().top+scrollY+h*[.05,.30,.52,.74][i],behavior:"smooth"})});

/* ----- Le banc d'essai : AES-256-GCM, avec le WebCrypto du navigateur ----- */
const hexa=n=>n.toString(16).padStart(2,"0"),clair=$("#clair"),boiteC=$("#oct-clair"),boiteS=$("#oct-chiffre");let cle,envoi=null,avantC=[],avantS=[],tourC=0;
async function chiffre(){const moi=++tourC,octets=new TextEncoder().encode(clair.value),iv=crypto.getRandomValues(new Uint8Array(12));
  if(!crypto.subtle){dit("#mesure","Le chiffrement demande une page sécurisée (https).");return}
  cle??=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);const s=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},cle,octets));if(moi!==tourC)return;
  envoi={iv,s};
  // Sous chaque octet, sa lettre (un accent occupe deux octets)
  const lettres=[];for(const c of clair.value){const n=new TextEncoder().encode(c).length;lettres.push(c===" "?"\u00a0":c);for(let i=1;i<n;i++)lettres.push("")}
  let changeC=0,changeS=0;boiteC.innerHTML=[...octets].map((o,i)=>{const n=avantC.length&&avantC[i]!==o;if(n)changeC++;return`<span class="${n?"neuf":""}"><b>${(lettres[i]??"").replace(/[<&]/g,m=>m==="<"?"&lt;":"&amp;")}</b>${hexa(o)}</span>`}).join("");
  boiteS.innerHTML=[...s].map((o,i)=>{const n=avantS.length&&avantS[i]!==o;if(n)changeS++;return`<button type="button" class="${n?"neuf":""}${i>=octets.length?" sceau":""}" data-i="${i}" aria-label="Octet ${i+1}, ${hexa(o)}">${hexa(o)}</button>`}).join("");
  dit("#mesure",avantS.length?`${changeC} octet${changeC>1?"s":""} changé${changeC>1?"s":""} chez toi, ${changeS} sur ${s.length} ici`:`${s.length} octets, rien de lisible`);
  avantC=[...octets];avantS=[...s];lit()}
async function lit(){const r=$("#recu");try{const t=new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:envoi.iv},cle,envoi.s)),i=document.createElement("i");i.textContent=t||"…";r.innerHTML=bulle(i.innerHTML,"18:06",{k:.2});dit("#recu-etat","Ouvert avec une clé qui n'est jamais passée par nous.")}catch{r.innerHTML=bulle("Message refusé","18:06",{k:.2});dit("#recu-etat","Il a été modifié en route, son téléphone s'en aperçoit.")}}
let attente;clair.oninput=()=>{clearTimeout(attente);attente=setTimeout(chiffre,60)};
boiteS.onclick=e=>{const b=e.target.closest("button");if(!b||!envoi)return;const i=+b.dataset.i;envoi.s[i]^=1<<Math.floor(Math.random()*8);b.textContent=hexa(envoi.s[i]);b.classList.add("abime");b.classList.remove("neuf");dit("#mesure","Un octet abîmé en route");lit()};
$("#lettre").onclick=()=>{const t=[...clair.value],l=t.map((c,i)=>/[a-z0-9]/.test(c)?i:-1).filter(i=>i>=0);if(!l.length){clair.value="Salut";return chiffre()}const i=l[Math.floor(Math.random()*l.length)],c=t[i],jeu=/\d/.test(c)?"0123456789":"abcdefghijklmnopqrstuvwxyz";let n;do n=jeu[Math.floor(Math.random()*jeu.length)];while(n===c);t[i]=n;clair.value=t.join("");chiffre()};
chiffre();

/* ----- Les extraits du code ----- */
const onglets=$$(".onglets-code button"),montreCode=i=>onglets.forEach((b,k)=>{b.setAttribute("aria-selected",k===i);b.tabIndex=k===i?0:-1;$("#"+b.getAttribute("aria-controls")).hidden=k!==i});
onglets.forEach((b,i)=>{b.onclick=()=>montreCode(i);b.onkeydown=e=>{const d=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;if(d){const k=(i+d+onglets.length)%onglets.length;montreCode(k);onglets[k].focus()}}});montreCode(0);

/* ----- Fin de page ----- */
$("#bientot").onclick=()=>dit("#bientot-etat","Les apps ne sont pas encore sorties. On ne te demande pas ton adresse : repasse ici.");
let ta;$$("[data-page]").forEach(b=>b.onclick=()=>{const a=$(".annonce");a.textContent=`« ${b.textContent} » arrive avec la mise en ligne.`;a.classList.add("la");clearTimeout(ta);ta=setTimeout(()=>a.classList.remove("la"),2600)});

/* ----- En-tête et menu ----- */
const tete=$(".tete-site"),burger=$(".burger");
const menu=o=>{tete.classList.toggle("ouvert",o);burger.setAttribute("aria-expanded",o);burger.setAttribute("aria-label",o?"Fermer le menu":"Ouvrir le menu");burger.innerHTML=ic(o?"x":"menu");racine.style.overflow=o?"hidden":"";$("main").inert=o;$("footer").inert=o;vif.inert=o};
burger.onclick=()=>menu(!tete.classList.contains("ouvert"));$("#menu").onclick=e=>{if(e.target.closest("a"))menu(false)};addEventListener("keydown",e=>{if(e.key==="Escape")menu(false)});
matchMedia("(min-width:861px)").addEventListener("change",e=>{if(e.matches)menu(false)});

/* ----- Ce que la page affiche suit la scène ----- */
let dernier={};const ecrit=(k,v,f)=>{if(dernier[k]!==v){dernier[k]=v;f(v)}};
function accorde(o){
  colleEcran();ecrit("pose",scrollY>30,v=>tete.classList.toggle("pose",v));
  const p=o.avance[EFFACER];let h=HEURES[0][1];for(const[s,t]of HEURES)if(p>=s)h=t;ecrit("heure",h,v=>$("#horloge").textContent=v);const R=[[0,0],[.17,.02],[.36,.27],[.66,.52],[.84,.78],[.95,1]];let x=1;for(let i=1;i<R.length;i++)if(p<R[i][0]){x=mel(R[i-1][1],R[i][1],(p-R[i-1][0])/(R[i][0]-R[i-1][0]));break}ecrit("rep",x.toFixed(3),v=>$(".reperes").style.setProperty("--p",v));
  ecrit("arrive",o.scene>TOUT-.05&&o.scene<TOUT+.9,v=>{if(v&&o.effac.t0<0)o.secousse=o.t+.15});if(o.scene<TOUT-.9||o.scene>TOUT+1.4)remet();
  ecrit("id",Math.round(o.identite),v=>ids.forEach((l,i)=>l.classList.toggle("la",i===v)));ecrit("eteinte",o.avance[IDENTITES]>.93,v=>{ids[3].classList.toggle("eteinte",v);dit("#fin-jetable",v?"Terminée, tout a disparu":"Jetable, encore 1 jour")})}

/* ----- Pointeur : survoler, toucher, déplacer un morceau ----- */
const libre=e=>!e.target.closest("a,button,input,label,summary,pre,#vif,header,footer,.champ,.choix");
addEventListener("pointermove",e=>{if(!orchestre||e.pointerType==="touch")return;const o=orchestre;o.vise=[e.clientX,e.clientY];if(o.prise_){const p=o.poses[o.prise_.i];p.tire=[e.clientX-o.prise_.x,e.clientY-o.prise_.y];p.elan=[e.movementX*30,e.movementY*30];if(Math.hypot(...p.tire)>5)o.prise_.bouge=true;return}
  o.survol=libre(e)?o.sous(e.clientX,e.clientY):-1;document.body.classList.toggle("sur",o.survol>=0)},{passive:true});
addEventListener("pointerdown",e=>{const o=orchestre;if(!o||e.pointerType==="touch"||e.button||!libre(e)||e.target.closest("p,h1,h2,li"))return;const i=o.sous(e.clientX,e.clientY);if(i<0)return;e.preventDefault();o.prise_={i,x:e.clientX,y:e.clientY};document.body.classList.add("tire")});
addEventListener("pointerup",()=>{const o=orchestre;if(!o?.prise_)return;const{i,bouge}=o.prise_;o.prise_=null;document.body.classList.remove("tire");if(!bouge)o.touche(i)});
addEventListener("click",e=>{const o=orchestre;if(!o||e.pointerType!=="touch"||!libre(e))return;const i=o.sous(e.clientX,e.clientY);if(i>=0)o.touche(i)});
racine.addEventListener("pointerleave",()=>{if(orchestre){orchestre.vise=[-9999,-9999];orchestre.survol=-1}});

/* Version posée : la même scène, photographiée, et l'app utilisable dans la première */
const POSES=["img/pose-accueil.webp","img/pose-seul.webp","img/pose-effacer.webp","img/pose-tout.webp","img/pose-photo.webp","img/pose-protege.webp","img/pose-identites.webp","img/pose-banc.webp","img/pose-voit.webp","img/pose-ouvert.webp","img/pose-questions.webp","img/pose-fin.webp"];
const POSES_TEL=["img/tel-accueil.webp","img/tel-seul.webp","img/tel-effacer.webp","img/tel-tout.webp","img/tel-photo.webp","img/tel-protege.webp","img/tel-identites.webp","img/tel-banc.webp","img/tel-voit.webp","img/tel-ouvert.webp","img/tel-questions.webp","img/tel-fin.webp"];
function versionPosee(){
  orchestre=null;racine.classList.add("fixe");auto.arrete();const met=()=>$$("section.sc").forEach((s,i)=>s.style.backgroundImage=`url(${(PETIT()?POSES_TEL:POSES)[i]})`);met();matchMedia("(max-width:860px)").addEventListener("change",met);
  // L'app sort de la scène et prend place dans un cadre simple, à l'accueil
  const p=$(".accueil .place"),t=document.createElement("div");t.className="tel";t.innerHTML='<div class="coq"></div>';t.firstChild.append(vif.firstElementChild);p.append(t);p.classList.add("app");const e=()=>t.style.transform=`scale(${p.clientHeight/868})`;e();addEventListener("resize",e);app.va("liste");
  $("#tout-etat").textContent="Sur le premier écran, choisis « Tout effacer » pour essayer.";$("#protege-etat").textContent="À essayer sur le premier écran. Le code est 4817.";$("#rejouer").hidden=true;$("#prendre").hidden=true;
  const d=()=>tete.classList.toggle("pose",scrollY>30);addEventListener("scroll",d,{passive:true});d()}

/* Départ : une seule boucle, arrêtée quand l'onglet est caché */
async function demarre(){
  const nuit=$("#atlas-nuit"),jourI=$("#atlas-jour"),ecrans=$$("[data-ecran]");imgNom=$("#photo-nom");
  await Promise.all([nuit.decode(),jourI.decode(),...ecrans.map(e=>e.decode()),document.fonts.load("600 20px Titre","@é"),document.fonts.load("400 16px Texte","é")]);
  if(fige)return versionPosee();
  try{const m=new Moteur($("#scene"),nuit,jourI);for(const e of ecrans)m.tex[e.dataset.ecran]=m.image(e);orchestre=new Orchestre(m)}catch(e){console.warn(e.message);return versionPosee()}
  const o=orchestre;auto.lance();dessineDebut(o);$("#scene").addEventListener("webglcontextlost",e=>{e.preventDefault();cancelAnimationFrame(boucle);versionPosee()});
  let avant=0,boucle=0,lent=0,vite=0;const f=t=>{boucle=requestAnimationFrame(f);const dt=Math.min(.05,(t-avant)/1000||.016);
    // La définition baisse si l'appareil ne suit pas, et remonte s'il respire
    if(avant&&t-avant<200){if(t-avant>24)lent++;else if(t-avant<17.5)vite++;if(lent+vite>90){if(lent>45&&o.m.ech>.62)o.m.ech=Math.max(.62,o.m.ech-.17);else if(lent<3&&o.m.ech<1)o.m.ech=Math.min(1,o.m.ech+.08);lent=vite=0}}avant=t;
    o.image(dt);accorde(o)};
  const joue=()=>{cancelAnimationFrame(boucle);if(!document.hidden&&orchestre){avant=0;boucle=requestAnimationFrame(f)}};document.addEventListener("visibilitychange",joue);joue()}
const dessineDebut=o=>{const pose=()=>o.m.remplace(...dessineNom($("#nom").value||"hugom"));imgNom.decode().then(pose,()=>{})};
demarre();
