"use strict";
/* Shhgone : aucune bibliothèque, aucune requête. */

/* Les morceaux de l'app dans les deux atlas : x, y, largeur, hauteur, rayons, contour de l'heure. « + » : second état. */
const ATLAS={
  heure:[736,1163,243,65,[21,21,21,6],[187.7,36.3,45.7,20]],
  dessert:[736,1243,249,65,[21,21,6,21],[169.5,36.3,69.7,20]],
  lac:[534,312,296,184,[21,21,6,21],[217.3,154,69.7,20]],
  vocal:[588,875,264,85,[21,21,21,6],[209.3,57,45.7,20]],
  "vocal+":[4,979,264,85,[21,21,21,6],[209.3,57,45.7,20]],
  merci:[736,1323,161,65,[21,21,21,6],[80,36.3,45.7,20]],
  zoe:[4,729,198,138,[21,21,21,6],[143.3,110,45.7,20]],
  "zoe+":[210,729,198,138,[21,21,21,6],[143.3,110,45.7,20]],
  code:[736,1403,219,65,[21,21,21,6],[163.3,36.3,45.7,20]],
  sondage:[536,4,258,234,[21,21,21,6],[203.3,205.8,45.7,20]],
  "sondage+":[4,312,258,234,[21,21,21,6],[203.3,205.8,45.7,20]],
  protege:[280,554,264,143,[21,21,21,6],[209.3,114.1,45.7,20]],
  "protege+":[552,554,264,143,[21,21,21,6],[209.3,113.7,45.7,20]],
  scelle:[316,875,264,92,[21,21,21,6],[209.3,63.9,45.7,20]],
  rdv:[4,554,268,167,[21,21,6,21],[189.3,138.1,69.7,20]],
  devis:[416,729,226,138,[21,21,21,6],[171,110,45.7,20]],
  lmax:[4,1163,358,72,[24,24,24,24]],
  llina:[370,1163,358,72,[24,24,24,24]],
  lfam:[4,1243,358,72,[24,24,24,24]],
  lawa:[370,1243,358,72,[24,24,24,24]],
  lclub:[4,1323,358,72,[24,24,24,24]],
  llacw:[370,1323,358,72,[24,24,24,24]],
  lnoe:[4,1403,358,72,[24,24,24,24]],
  lines:[370,1403,358,72,[24,24,24,24]],
  lpapa:[4,1483,358,72,[24,24,24,24]],
  appel:[214,1072,340,76,[38,38,38,38]],
  "appel+":[562,1072,340,76,[38,38,38,38]],
  film:[4,4,216,300,[34,34,34,34]],
  film2:[802,4,112,156,[26,26,26,26]],
  camera:[228,4,300,265,[0,0,0,0]],
  bien:[700,1709,176,38,[16,16,16,16]],
  "bien+":[352,1777,176,38,[16,16,16,16]],
  duree:[352,1709,340,46,[22,22,22,22]],
  "duree+":[4,1777,340,46,[22,22,22,22]],
  instant:[270,312,256,189,[21,21,21,6],[198.3,160,45.7,20]],
  touches:[370,1483,302,70,[35,35,35,35]],
  pain:[860,875,148,83,[21,21,21,6],[93.2,54.8,45.7,20]],
  occupe:[680,1483,201,65,[21,21,6,21],[121.4,36.3,69.7,20]],
  mange:[276,979,154,83,[21,21,21,6],[98.4,54.8,45.7,20]],
  dossier:[4,1563,169,65,[21,21,6,21],[89.5,36.3,69.7,20]],
  libre15:[181,1563,152,65,[21,21,21,6],[97.2,36.3,45.7,20]],
  envoyer:[341,1563,171,65,[21,21,21,6],[115.4,36.3,45.7,20]],
  relu:[520,1563,216,65,[21,21,6,21],[136.4,36.3,69.7,20]],
  decale:[438,979,201,83,[21,21,21,6],[151.9,54.8,39.1,20]],
  dispo:[744,1563,198,65,[21,21,21,6],[142.9,36.3,45.7,20]],
  oui:[4,1636,225,65,[21,21,6,21],[145.3,36.3,69.7,20]],
  prix:[237,1636,210,65,[21,21,21,6],[154.6,36.3,45.7,20]],
  musique:[647,979,241,83,[21,21,21,6],[186.1,54.8,45.7,20]],
  moi1:[455,1636,191,65,[21,21,6,21],[111.4,36.3,69.7,20]],
  porte:[4,1072,202,83,[21,21,21,6],[146.8,54.8,45.7,20]],
  rentre:[654,1636,148,65,[21,21,21,6],[67.2,36.3,45.7,20]],
  rentre2:[810,1636,145,65,[21,21,6,21],[65.8,36.3,69.7,20]],
  ecrit:[922,4,66,38,[19,19,19,6]],
  saisie:[4,1709,340,60,[30,30,30,30]],
  alina:[838,312,96,96,[35,35,35,35]],
  amax:[824,554,96,96,[35,35,35,35]],
  asarah:[650,729,96,96,[35,35,35,35]],
  apapa:[754,729,96,96,[35,35,35,35]],
  h1:[858,729,96,96,[35,35,35,35]],
  h2:[4,875,96,96,[35,35,35,35]],
  h3:[108,875,96,96,[35,35,35,35]],
  h4:[212,875,96,96,[35,35,35,35]],
  toi:[4,1831,338,92,[21,21,6,21],[0,0,73,20]]
};

const QR={"n":37,"d":"1111111000001001011000000110001111111100000101101010111000101001010100000110111010111101100000110001000010111011011101010100011111001001101001011101101110101100110110101010011010101110110000010111000010111110010101010000011111111010101010101010101010101111111000000000001011000111011101110000000000100111110000100001111101101101111100101000100101010000110110101101101101000100110111110100001001000111101010110011100111011111100110000101001010111110101111100001101110101001101101011110111011000010101101111011111110010111100110101001110011011111011010111010100000000010100110100110010110101000101101100110011011110110101011110001011001100100000100000000101011011010010010001001111100110001000101000100001110001010111000100011000001101011101001000111111110001011001010011010010101101000100101000111111111101011101001010001110110010110010101100110111010111010000110100001001011101010101010100000111111110010111000111100001000000001001000000000011010010100111110000111000011100101000101001010111110101110011000111100010011011011010111001010111111101110110100000100100111111001000000000100111010110110101001000110011111111010100000101011010000101011101100000101101010110101000101110001100010111010000100010111111100011111100101011101000101110101010100000000011101101110101011111110000111010110001001110000010001100100000011000001110010001111111001000000110111011000110101001"};

const IMAGES={lina:"img/lina.webp",max:"img/max.webp",papa:"img/papa.webp",awa:"img/awa.webp",sarah:"img/sarah.webp",noe:"img/noe.webp",ines:"img/ines.webp",zoe:"img/zoe.webp",hugo:"img/hugo.webp",hugo2:"img/hugo2.webp",hugo3:"img/hugo3.webp",lac:"img/lac.webp",video:"img/video.webp",coeur:"img/coeur.webp",rire:"img/rire.webp"};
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
  v_appel(){return `${this.video?'<img class="cam" src="img/video.webp" alt="">':""}<h3>Lina ${VF}</h3><p class="chrono">${ic("cadenas-p")}<time>Appel…</time></p><button type="button" class="cbt" data-a="vrai">${ic("visage")}C'est bien toi ?</button><div class="voixrond">${this.video?"":`<i class="anneau"></i><i class="anneau"></i>${av("lina")}`}</div><div class="touches"><button type="button" data-a="bascule" aria-pressed="false"><span>${ic("son-p")}</span>Son</button><button type="button" data-a="bascule" aria-pressed="false"><span>${ic("micro-p")}</span>Micro</button><button type="button" data-a="camera" aria-pressed="${!!this.video}"><span>${ic("video-p")}</span>Caméra</button><button type="button" data-a="bascule" aria-pressed="false"><span>${ic("voix")}</span>Voix</button><button type="button" data-a="non"><span>${ic("plus-un")}</span>Ajouter</button><button type="button" class="fin" data-a="raccroche"><span>${ic("tel-x")}Raccrocher</span></button></div>`}
  v_entrant(){return `<h3>Lina ${VF}</h3><p class="chrono">Appel vocal</p><div class="voixrond"><i class="anneau"></i><i class="anneau"></i>${av("lina")}</div><div class="touches duo"><button type="button" class="ok" data-a="decroche"><span>${ic("tel-p")}</span>Décrocher</button><button type="button" class="ko" data-a="raccroche"><span>${ic("tel-x")}</span>Refuser</button></div>`}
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
  async descelle(b){const m=b.closest(".b");b.remove();const p=m.querySelector(".pied");p.insertAdjacentHTML("beforebegin",`<div class="visage">${ic("visage")}Face ID…</div>`);this.bas();await attend(1100);m.querySelector(".visage")?.remove();this.devoile(m,"Le cadeau de Lina est caché dans le placard de l'entrée.")}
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
  appelle(){this.video=0;this.va("appel","lina");this.compte(1800)} filme(){this.video=1;this.va("appel","lina");this.compte(1500)}
  decroche(){this.video=0;this.va("appel","lina");this.compte(0)}
  compte(ms){const t=this.$(".vue:last-of-type .chrono time")||[...this.el.querySelectorAll(".chrono time")].pop(),f=()=>{const d=Date.now(),e=()=>{const s=Math.floor((Date.now()-d)/1000);t.textContent=`${String(s/60|0).padStart(2,0)}:${String(s%60).padStart(2,0)}`};e();this.chr=setInterval(e,1000)};clearInterval(this.chr);if(!ms)return f();const g=setTimeout(()=>{if(t.isConnected)f()},ms)}
  bat(){if(fige)return;const f=t=>{const v=this.ec=="entrant"?(1+Math.sin(t/330))/2:Math.max(0,Math.sin(t/210)*.5+Math.sin(t/90)*.35+.25);this.el.querySelectorAll(".anneau").forEach(a=>a.style.setProperty("--v",v.toFixed(3)));this.pouls=requestAnimationFrame(f)};this.pouls=requestAnimationFrame(f)}
  bascule(b){b.setAttribute("aria-pressed",b.getAttribute("aria-pressed")!="true")}
  camera(){const t=[...this.el.querySelectorAll(".chrono time")].pop().textContent;this.video=!this.video;const v=this.$(".vue"),z=v.querySelector(".voixrond");v.classList.toggle("film",this.video);v.querySelector(".cam")?.remove();if(this.video){v.insertAdjacentHTML("afterbegin",'<img class="cam" src="img/video.webp" alt="">');z.innerHTML=""}else z.innerHTML=`<i class="anneau"></i><i class="anneau"></i>${av("lina")}`;v.querySelector("[data-a=camera]").setAttribute("aria-pressed",!!this.video)}
  raccroche(){this.video=0;this.va("conv","lina",-1)}
  async vrai(){const enAppel=this.ec=="appel",f=this.feuille(`<div class="vrai"><div class="lueur"><svg viewBox="0 0 114 114" aria-hidden="true"><circle cx="57" cy="57" r="54" pathLength="1"/></svg>${av("lina")}<i>${VF}</i></div><h3>C'est bien toi, Lina ?</h3><p role="status">Lina reçoit la question…</p></div>`);await attend(2600);if(!f.isConnected||f.inert)return;f.querySelector(".vrai").classList.add("oui");f.querySelector("h3").textContent="C'est bien Lina";f.querySelector("p").textContent="Confirmé avec Face ID, à l'instant";const c=this.$(".cbt");if(enAppel&&c){c.className="cbt ok";c.innerHTML=ic("ok")+"Vérifié à 18:07"}this.quand("vrai");this.ferme2=setTimeout(()=>{if(f.isConnected&&!f.inert)this.ferme()},2600)}
  // Mène le téléphone à un écran
  mene(k){this.ferme();this.video=0;const c=(q)=>{this.fils[q]=null;if(this.ec!="conv"||this.qui!=q)this.va("conv",q)};
    ({ecrire:()=>{c("lina")},effacer:()=>{c("lina");this.d=0;setTimeout(()=>this.envoie("Le code de la porte : 4817"),450)},protege:()=>{if(this.ec=="conv")this.va("liste");this.fils.max=null;this.va("conv","max")},appel:()=>this.va("entrant","lina"),video:()=>this.filme(),vrai:()=>{this.va("appel","lina");this.compte(0);setTimeout(()=>this.ec=="appel"&&this.vrai(),700)},identites:()=>{this.va("liste");setTimeout(()=>this.identites(),350)},groupe:()=>c("famille"),photo:()=>{c("lina");setTimeout(()=>this.photo(),450)},vocal:()=>{c("lina");setTimeout(()=>this.micro(),450)},liste:()=>this.va("liste")})[k]()}
}
// La démo qui tourne seule : un doigt touche l'écran, jusqu'à ce que quelqu'un prenne la main.
class Auto{
  constructor(m,etape){this.m=m;this.etape=etape;this.jeton=0;this.pause=false}
  async dort(ms,j){for(let t=0;t<ms;t+=100){await attend(100);while(this.pause&&j==this.jeton)await attend(200);if(j!=this.jeton)throw 0}}
  async touche(s,j){const e=this.m.el.querySelector(`.vue:not([inert]) ${s}`)||this.m.el.querySelector(s);if(!e)throw 0;const d=this.d||(this.m.el.insertAdjacentHTML("beforeend",'<i class="doigt" style="transform:translate(300px,640px)"></i>'),this.d=this.m.el.lastElementChild,this.d.offsetWidth,this.d),r=e.getBoundingClientRect(),z=this.m.el.getBoundingClientRect(),k=z.width/390;const x=(r.left+r.width/2-z.left)/k,y=(r.top+r.height/2-z.top)/k;d.style.opacity=1;d.style.transform=`translate(${x}px,${y}px)`;await this.dort(650,j);d.animate([{scale:1},{scale:.72},{scale:1}],260);await this.dort(160,j);e.click();setTimeout(()=>{if(this.d)this.d.style.opacity=0},260)}
  arrete(){this.jeton++;this.d?.remove();this.d=null}
  async lance(){const j=++this.jeton,m=this.m;try{for(;;){
    m.ferme();m.fils={};m.d=1;m.va("liste");this.etape("ecrire");await this.dort(1500,j);
    await this.touche('[data-q=lina]',j);await this.dort(700,j);
    const i=m.el.querySelector(".vue:not([inert]) .saisie input");for(const c of "Vers 20 h, je prends le dessert"){i.value+=c;m.boutons();await this.dort(c==" "?100:0,j);await attend(38)}
    await this.touche(".saisie .fort",j);await this.dort(4400,j);
    this.etape("effacer");await this.touche(".ctete .qui",j);await this.dort(700,j);await this.touche(".seg button:first-child",j);await this.dort(700,j);await this.touche(".voile",j);await this.dort(400,j);
    m.envoie("Le code de la porte : 4817");await this.dort(8200,j);
    this.etape("protege");await this.touche(".ctete .rond",j);await this.dort(800,j);await this.touche("[data-q=max]",j);await this.dort(900,j);await this.touche(".toucher",j);await this.dort(4600,j);
    this.etape("appel");await this.touche(".ctete .rond",j);await this.dort(500,j);m.va("entrant","lina");await this.dort(2200,j);await this.touche(".ok",j);await this.dort(2200,j);
    this.etape("vrai");await this.touche(".cbt",j);await this.dort(6400,j);await this.touche(".fin",j);await this.dort(1200,j)
  }}catch(e){if(e)console.error(e)}}
}

/* ------------------------------------------------------------------
   Le moteur : WebGL2 écrit à la main.
   Une seule texture décrit chaque morceau (position, taille, rotation,
   temps restant, effacement...). Les bulles, leurs grains et les points
   du visage lisent tous cette même texture : c'est ce qui permet de
   passer d'une forme à l'autre sans coupure.
   ------------------------------------------------------------------ */
const COLS=12,LIGNES=112;           // 12 texels par morceau
const RAYON_POINTS=512;             // largeur de la texture des formes
const NB_POINTS=matchMedia("(max-width:860px)").matches?6144:10240;

const GLSL_COMMUN=`#version 300 es
precision highp float;precision highp int;precision highp sampler2DArray;
uniform sampler2D uEtat;uniform sampler2DArray uAtlas;uniform vec2 uEcran;uniform float uD,uT;uniform vec2 uTailleAtlas;
uniform vec4 uJour[3];
vec4 lit(int l,int c){return texelFetch(uEtat,ivec2(c,l),0);}
vec3 tourne(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
vec4 projette(vec3 p){float w=max(.05,(uD-p.z)/uD);return vec4(p.x/(uEcran.x*.5),-p.y/(uEcran.y*.5),0.,w);}
float alea(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float bruit(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(alea(i),alea(i+vec2(1,0)),f.x),mix(alea(i+vec2(0,1)),alea(i+1.),f.x),f.y);}
float boite(vec2 p,vec2 b,vec4 r){vec2 c=p.x>0.?r.yz:r.xw;float q=p.y>0.?c.y:c.x;vec2 d=abs(p)-b+q;return min(max(d.x,d.y),0.)+length(max(d,0.))-q;}
/* Le jour et la nuit se partagent l'écran au pixel près, le long du bord arrondi des sections. */
float jour(vec2 s){float j=0.;for(int i=0;i<3;i++){vec4 b=uJour[i];if(b.y>b.x){vec2 m=vec2(uEcran.x*.5,(b.x+b.y)*.5);float d=boite(s-m,vec2(uEcran.x*.5,(b.y-b.x)*.5),vec4(b.z));j=max(j,smoothstep(.6,-.6,d));}}return j;}
/* L'instant où chaque grain d'une bulle se détache. */
const float GRAIN=2.6;
float depart(vec2 cel,vec2 nb,float graine){vec2 u=cel/nb;return .5*u.x+.34*bruit(cel*.11+graine*9.)+.16*alea(cel+graine);}
float vie(float d,float dep){return clamp((d*1.62-dep)/.62,0.,1.);}
`;

const VS_FOND=`${GLSL_COMMUN}void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const FS_FOND=`${GLSL_COMMUN}uniform float uRatio;out vec4 o;
void main(){vec2 s=vec2(gl_FragCoord.x,0.)/uRatio;s.y=uEcran.y-gl_FragCoord.y/uRatio;vec2 u=s/uEcran;
vec3 nuit=mix(vec3(.027,.052,.122),vec3(.018,.032,.078),smoothstep(0.,1.,length((u-vec2(.5,.46))*vec2(1.2,1.))*1.35));
vec3 clair=mix(vec3(.958,.973,.996),vec3(.890,.932,.985),u.y);
o=vec4(mix(nuit,clair,jour(s))+(alea(gl_FragCoord.xy)-.5)/255.,1.);}`;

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
 vec4 t0=lit(vL,0),t1=lit(vL,1),t3=lit(vL,3),t4=lit(vL,4),t5=lit(vL,5),t6=lit(vL,6),t7=lit(vL,7),t8=lit(vL,8),t9=lit(vL,9),t10=lit(vL,10),t11=lit(vL,11);
 vec2 s=vec2(gl_FragCoord.x/uRatio,uEcran.y-gl_FragCoord.y/uRatio);
 float bas=1.;if(t10.z>t10.x)bas=smoothstep(t10.y,t10.y+9.,s.y)*smoothstep(t10.w,t10.w-9.,s.y)*step(t10.x,s.x)*step(s.x,t10.z);
 if(bas<.004)discard;
 vec2 dem=t1.xy*.5;float flou=t1.w,plein=t1.z;
 float px=max(fwidth(vP.x),fwidth(vP.y));
 /* ombre ou plaque : pas d'image, une forme unie */
 vec2 nat=t9.xy;float couv=nat.x>0.?max(t1.x/nat.x,t1.y/nat.y):1.;
 vec4 ray=min(t8*couv,vec4(min(dem.x,dem.y)));
 float d=boite(vP,dem,ray);float aa=px*.75+flou;
 float j=jour(s);
 if(nat.x<=0.){float m=smoothstep(aa,-aa,d);vec3 c=t3.rgb;if(flou<=0.){c*=t3.r>.8?1.:1.13-.3*(vP.y/t1.y+.5);c+=.10*smoothstep(1.6*px,0.,abs(d+px))*step(t3.r,.8);}o=vec4(c,1.)*m*t0.w*bas;return;}
 vec2 loc=vP/couv+nat*.5;
 /* effacement : la bulle perd ses grains, les mêmes que ceux qui s'envolent */
 float garde=1.;if(t7.y>0.){vec2 cel=floor(loc/GRAIN);garde=vie(t7.y,depart(cel,nat/GRAIN,t7.z))>0.?0.:1.;}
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

/* Les grains d'une bulle qui s'efface */
const VS_GRAIN=`${GLSL_COMMUN}uniform int uLigne;uniform ivec2 uNb;uniform float uRatio;out vec4 vC;
void main(){vec4 a=lit(uLigne,0),b=lit(uLigne,1),q=lit(uLigne,2),t4=lit(uLigne,4),t5=lit(uLigne,5),t7=lit(uLigne,7),t9=lit(uLigne,9),t10=lit(uLigne,10),t11=lit(uLigne,11);
 vec2 cel=vec2(gl_VertexID%uNb.x,gl_VertexID/uNb.x);float dep=depart(cel,t9.xy/GRAIN,t7.z);float v=vie(t7.y,dep);
 if(v<=0.||v>=1.){gl_Position=vec4(9,9,9,1);gl_PointSize=0.;vC=vec4(0);return;}
 vec2 loc=(cel+.5)*GRAIN;float couv=b.x/t9.x;vec3 p=a.xyz+tourne(q,vec3((loc-t9.xy*.5)*couv,0.));
 float w=1.-pow(1.-v,2.2);float r1=alea(cel+7.),r2=alea(cel+19.);vec2 n=vec2(bruit(cel*.07+v*1.7+3.),bruit(cel*.07-v*1.3+31.))-.5;
 p+=vec3(60.*w+n.x*150.*w+(r1-.5)*26.*w,-88.*w*w+n.y*130.*w+(r2-.5)*26.*w,(r1*170.-20.)*w)*couv;
 vec4 e=projette(p);vec2 s=(e.xy/e.w*vec2(.5,-.5)+.5)*uEcran;float j=jour(s);
 vec2 base=t5.z>.5?t5.xy:t4.xy;vec4 t=textureLod(uAtlas,vec3((base+loc)/uTailleAtlas,j),1.2);vec3 c=t.a>.05?t.rgb/t.a:vec3(1);
 if(t11.w>0.){float lum=dot(c,vec3(.3,.59,.11));c=mix(c,t11.rgb*(.42+1.75*lum),t11.w);}
 c=mix(c,mix(vec3(.50,.70,1.),vec3(.16,.36,.80),j),min(1.,v*1.15)*.75);
 float op=a.w*step(.05,t.a)*smoothstep(1.,.45,v);if(t10.z>t10.x)op*=step(t10.y,s.y)*step(s.y,t10.w);
 vC=vec4(c*op,op);gl_Position=e;gl_PointSize=GRAIN*couv/e.w*uRatio*mix(1.35,.55,v);}`;
const FS_GRAIN=`#version 300 es
precision mediump float;in vec4 vC;out vec4 o;void main(){vec2 p=gl_PointCoord-.5;o=vC*smoothstep(.5,.36,length(p));}`;

/* Les points : de chaque morceau vers un visage, une coche, un arobase ou un QR code */
const VS_POINT=`${GLSL_COMMUN}uniform sampler2D uFormes;uniform ivec2 uAB;uniform float uMel,uReunis,uTailleForme,uRatio,uBalaye,uNbM;uniform vec2 uCentre;uniform vec3 uEncre;uniform vec2 uGros;out vec4 vC;
vec4 cible(int f,int i){return texelFetch(uFormes,ivec2(i%${RAYON_POINTS},i/${RAYON_POINTS}+f*${NB_POINTS/RAYON_POINTS}),0);}
void main(){int i=gl_VertexID;float fi=float(i);float r=alea(vec2(fi*.013,fi*.37)),r2=alea(vec2(fi*.71,fi*.029)),r3=alea(vec2(fi*.17,fi*.53));
 int l=int(mod(fi,uNbM));vec4 a=lit(l,0),b=lit(l,1),q=lit(l,2),t3=lit(l,3),t4=lit(l,4),t9=lit(l,9);
 vec3 src=a.xyz+tourne(q,vec3((vec2(r,r2)-.5)*b.xy,0.));
 vec4 A=cible(uAB.x,i),B=cible(uAB.y,i);float m=smoothstep(0.,1.,clamp(uMel*1.5-r3*.5,0.,1.));
 vec2 u=mix(A.xy,B.xy,m)+vec2(cos(r*6.28),sin(r*6.28))*.16*sin(m*3.1416)*(r2+.2);
 vec3 dst=vec3(uCentre+u*uTailleForme,0.);
 float e=clamp(uReunis*1.55-r3*.55,0.,1.);e=e*e*(3.-2.*e);
 float vol=sin(e*3.1416);vec2 n=vec2(bruit(vec2(fi*.004,uT*.12)),bruit(vec2(uT*.13,fi*.005)))-.5;
 vec3 p=mix(src,dst,e)+vec3(n*vol*460.,vol*(r*420.-60.));
 p.xy+=e*vec2(sin(uT*1.3+fi),cos(uT*1.1+fi*1.7))*.7*(1.-max(uGros.x*(1.-m),uGros.y*m));
 vec4 ec=projette(p);
 vec4 t=textureLod(uAtlas,vec3((t4.xy+vec2(r,r2)*t9.xy)/uTailleAtlas,0.),2.);vec3 cs=mix(t.a>.05?t.rgb/t.a:vec3(.3,.5,.9),t3.rgb,b.z);
 float ligne=exp(-pow((u.y+.5-uBalaye)*13.,2.));
 vec3 c=mix(cs,uEncre+ligne*vec3(.30,.38,.25),smoothstep(.35,.95,e));
 float gros=mix(uGros.x,uGros.y,m);float t1=mix(1.7+1.9*r2,uTailleForme/37.*.98,gros);
 gl_PointSize=mix(2.1+r*1.6,t1*(1.+ligne*.5),e)*uRatio/ec.w;float op=smoothstep(0.,.14,uReunis)*mix(.55+.45*r,mix(.62+.38*r,1.,gros),e);vC=vec4(c*op,op);gl_Position=ec;}`;

class Moteur{
  constructor(toile,nuit,jourImg){
    const gl=this.gl=toile.getContext("webgl2",{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:"high-performance"});
    if(!gl)throw new Error("WebGL2 absent");
    this.toile=toile;this.ech=1;this.etat=new Float32Array(COLS*LIGNES*4);this.ordre=new Uint32Array(LIGNES);
    this.fond=this.programme(VS_FOND,FS_FOND);this.morceau=this.programme(VS_MORCEAU,FS_MORCEAU);this.grain=this.programme(VS_GRAIN,FS_GRAIN);this.point=this.programme(VS_POINT,FS_GRAIN);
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
    this.tFormes=this.texture(gl.TEXTURE_2D,gl.NEAREST);
    this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);this.tampon=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.tampon);gl.bufferData(gl.ARRAY_BUFFER,LIGNES*4,gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,0,0);gl.vertexAttribDivisor(0,1);
    this.vide=gl.createVertexArray();gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  texture(type,filtre){const gl=this.gl,t=gl.createTexture();gl.bindTexture(type,t);for(const[p,v]of[[gl.TEXTURE_MIN_FILTER,filtre],[gl.TEXTURE_MAG_FILTER,filtre],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(type,p,v);return t}
  programme(vs,fs){const gl=this.gl,p=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(o));gl.attachShader(p,o)}
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));const u={};for(let i=0,n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i<n;i++){const nom=gl.getActiveUniform(p,i).name.replace("[0]","");u[nom]=gl.getUniformLocation(p,nom)}return{p,u}}
  // Les seize signes de l'hexadécimal, pour les octets chiffrés
  signes(){const c=document.createElement("canvas"),k=c.getContext("2d");c.width=16*36;c.height=60;k.fillStyle="#000";k.fillRect(0,0,c.width,60);k.fillStyle="#fff";k.font="500 44px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";k.textAlign="center";k.textBaseline="middle";[..."0123456789abcdef"].forEach((s,i)=>k.fillText(s,i*36+18,31));
    const gl=this.gl,t=this.texture(gl.TEXTURE_2D,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);return t}
  poseFormes(donnees,n){const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D,this.tFormes);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,RAYON_POINTS,n*NB_POINTS/RAYON_POINTS,0,gl.RGBA,gl.FLOAT,donnees)}
  // Une bulle écrite par le visiteur entre dans l'atlas
  remplace(x,y,nuit,jourC){const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.tAtlas);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);[nuit,jourC].forEach((c,i)=>gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,x*2,y*2,i,c.width,c.height,1,gl.RGBA,gl.UNSIGNED_BYTE,c));gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)}
  taille(){const l=this.toile.clientWidth,h=this.toile.clientHeight,r=Math.min(devicePixelRatio||1,2)*this.ech,a=Math.round(l*r),b=Math.round(h*r);if(this.toile.width!==a||this.toile.height!==b){this.toile.width=a;this.toile.height=b}this.l=l;this.h=h;this.r=a/l;this.D=Math.max(1150,l*.95)}
  communs(g,v){const gl=this.gl,u=g.u;gl.useProgram(g.p);gl.uniform1i(u.uEtat,0);gl.uniform1i(u.uAtlas,1);gl.uniform2f(u.uEcran,this.l,this.h);gl.uniform1f(u.uD,this.D);gl.uniform1f(u.uT,v.t);gl.uniform2f(u.uTailleAtlas,...this.atlas);gl.uniform4fv(u.uJour,v.jours);gl.uniform1f(u.uRatio,this.r);return u}
  // v : { t, jours, pointeur, serveur, ordre (lignes triées), effaces, points }
  dessine(v){const gl=this.gl;gl.viewport(0,0,this.toile.width,this.toile.height);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.tEtat);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,COLS,LIGNES,gl.RGBA,gl.FLOAT,this.etat);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.tAtlas);
    this.communs(this.fond,v);gl.bindVertexArray(this.vide);gl.disable(gl.BLEND);gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.BLEND);
    let u=this.communs(this.morceau,v);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.tSignes);gl.uniform1i(u.uSignes,2);gl.uniform2f(u.uPointeur,v.pointeur[0],v.pointeur[1]);gl.uniform2f(u.uServeur,v.serveur[0],v.serveur[1]);
    gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.tampon);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.ordre,0,v.n);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,v.n);
    gl.bindVertexArray(this.vide);
    if(v.effaces.length){u=this.communs(this.grain,v);for(const e of v.effaces){const a=Math.ceil(e.w/2.6),b=Math.ceil(e.h/2.6);gl.uniform1i(u.uLigne,e.l);gl.uniform2i(u.uNb,a,b);gl.drawArrays(gl.POINTS,0,a*b)}}
    const p=v.points;if(p){u=this.communs(this.point,v);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.tFormes);gl.uniform1i(u.uFormes,2);gl.uniform2i(u.uAB,p.a,p.b);gl.uniform1f(u.uMel,p.mel);gl.uniform1f(u.uReunis,p.reunis);gl.uniform1f(u.uTailleForme,p.taille);gl.uniform2f(u.uCentre,p.x,p.y);gl.uniform1f(u.uBalaye,p.balaye);gl.uniform3f(u.uEncre,...p.encre);gl.uniform2f(u.uGros,p.a===3?1:0,p.b===3?1:0);gl.uniform1f(u.uNbM,p.nb);gl.drawArrays(gl.POINTS,0,NB_POINTS)}
  }
}

/* Quatre formes faites de points : visage, coche, arobase, QR code (coordonnées de -0,5 à 0,5) */
function formes(qr){
  const d=new Float32Array(4*NB_POINTS*4),ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),h=i=>{const x=Math.sin(i*127.1)*43758.5453;return x-Math.floor(x)};
  svg.setAttribute("style","position:absolute;width:0;height:0");document.body.append(svg);
  const trace=(f,chemins,ep)=>{const l=chemins.map(c=>{const p=document.createElementNS(ns,"path");p.setAttribute("d",c);svg.append(p);return[p,p.getTotalLength()]}),T=l.reduce((a,x)=>a+x[1],0);
    for(let i=0;i<NB_POINTS;i++){let s=(i*.61803398875%1)*T,k=0;while(k<l.length-1&&s>l[k][1]){s-=l[k][1];k++}const p=l[k][0].getPointAtLength(s),a=h(i)*6.283,r=Math.sqrt(h(i+.5))*ep;d.set([(p.x+Math.cos(a)*r)/100-.5,(p.y+Math.sin(a)*r)/100-.5,0,0],(f*NB_POINTS+i)*4)}};
  trace(0,VISAGE,1.5);trace(1,COCHE,1.7);
  const c=document.createElement("canvas"),k=c.getContext("2d",{willReadFrequently:true});c.width=c.height=200;k.font="600 190px Titre";k.textAlign="center";k.textBaseline="middle";k.fillText("@",100,96);const px=k.getImageData(0,0,200,200).data,ok=[];for(let i=0;i<40000;i++)if(px[i*4+3]>128)ok.push(i);
  for(let i=0;i<NB_POINTS;i++){const q=ok[Math.floor(h(i+.2)*ok.length)];d.set([(q%200+h(i))/200-.5,(Math.floor(q/200)+h(i+.7))/200-.5,0,0],(2*NB_POINTS+i)*4)}
  const m=[];for(let i=0;i<qr.n*qr.n;i++)if(qr.d[i]==="1")m.push(i);
  for(let i=0;i<NB_POINTS;i++){const q=m[i%m.length];d.set([(q%qr.n+.5)/qr.n-.5,(Math.floor(q/qr.n)+.5)/qr.n-.5,0,0],(3*NB_POINTS+i)*4)}
  svg.remove();return d}
const VISAGE=["M10 30V20a10 10 0 0 1 10-10h10","M70 10h10a10 10 0 0 1 10 10v10","M90 70v10a10 10 0 0 1-10 10H70","M30 90H20a10 10 0 0 1-10-10V70","M34 37v7","M66 37v7","M51 37v16h-5","M35 64c8 8 22 8 30 0"];
const COCHE=["M50 10a40 40 0 1 1 0 80a40 40 0 1 1 0-80","M33 51l12 12 23-25"];

/* ------------------------------------------------------------------
   Les morceaux et leurs dix places.
   Chaque section donne une place à chaque morceau ; le défilement mêle
   la place d'avant et la place d'après, morceau par morceau.
   ------------------------------------------------------------------ */
const $=(s,p=document)=>p.querySelector(s),$$=(s,p=document)=>[...p.querySelectorAll(s)];
const borne=(x,a=0,b=1)=>x<a?a:x>b?b:x,doux=x=>{x=borne(x);return x*x*(3-2*x)},mel=(a,b,t)=>a+(b-a)*t;
const hasard=i=>{const x=Math.sin(i*91.7+13.1)*43758.5453;return x-Math.floor(x)};
const PETIT=()=>innerWidth<=860;

// Sept colonnes du mur, de haut en bas. Un nom répété est un second exemplaire.
const MUR=["llina dessert rdv pain lnoe code occupe film2 lmax prix rentre2 merci",
"lfam heure lac lawa relu merci lpapa decale oui touches libre15 ecrit",
"sondage occupe lclub bien rentre dossier lines envoyer moi1 instant saisie amax",
"film lmax vocal dessert zoe llacw musique relu appel dispo asarah porte",
"appel mange protege lpapa rentre2 instant heure lclub duree oui pain apapa",
"lawa code vocal moi1 lnoe devis rentre lac libre15 scelle dossier llina",
"llacw prix occupe sondage lines dessert touches porte lfam rdv bien mange"].map(c=>c.split(" "));
const NOMS=MUR.flat(),NB=NOMS.length;NOMS.push("toi");const TOI=NB,TOTAL=NB+1,PLAQUES=TOTAL;
const premier={};NOMS.forEach((n,i)=>premier[n]??=i);
const A_MOI=new Set("dessert lac rdv relu dossier occupe oui moi1 rentre2 toi film2".split(" "));
const CLAIRS=new Set("dessert lac relu dossier occupe oui moi1 rentre2 toi".split(" "));   // heure écrite en blanc
const GLISSE=new Set(["vocal"]);
const MONDES=[["heure","dessert","mange","occupe","merci","rentre","rentre2"],["envoyer","relu","decale","devis","libre15","dossier"],["dispo","oui","prix","instant"],["musique","moi1","zoe","porte","pain"]];
const TEINTES=[[.16,.62,.76],[.86,.27,.56],[.60,.76,.20],[.95,.58,.22]];
const TAPIS="heure dessert code occupe prix relu merci oui dispo rentre moi1 envoyer rentre2 libre15 dossier".split(" ");
const PILE="llina sondage lfam appel lawa protege lclub zoe lpapa rdv llacw devis".split(" ");
const TOUR=["instant","vocal","sondage","protege","rdv"];
const mondeDe={},rangMonde={};MONDES.forEach((l,j)=>l.forEach((n,r)=>{mondeDe[premier[n]]=j;rangMonde[premier[n]]=r}));

// Rotations en quaternions : on peut les mêler sans à-coup
const quat=(rx,ry,rz)=>{const a=Math.cos(rx/2),b=Math.sin(rx/2),c=Math.cos(ry/2),d=Math.sin(ry/2),e=Math.cos(rz/2),f=Math.sin(rz/2);return[b*c*e-a*d*f,a*d*e+b*c*f,a*c*f-b*d*e,a*c*e+b*d*f]};
const fois=(p,q)=>[p[3]*q[0]+p[0]*q[3]+p[1]*q[2]-p[2]*q[1],p[3]*q[1]-p[0]*q[2]+p[1]*q[3]+p[2]*q[0],p[3]*q[2]+p[0]*q[1]-p[1]*q[0]+p[2]*q[3],p[3]*q[3]-p[0]*q[0]-p[1]*q[1]-p[2]*q[2]];
const tourne=(q,v)=>{const[x,y,z,w]=q,a=2*(y*v[2]-z*v[1]),b=2*(z*v[0]-x*v[2]),c=2*(x*v[1]-y*v[0]);return[v[0]+w*a+y*c-z*b,v[1]+w*b+z*a-x*c,v[2]+w*c+x*b-y*a]};
const DROIT=[0,0,0,1];

class Orchestre{
  constructor(m){
    this.m=m;this.t=0;this.pointeur=[-9999,-9999];this.vise=[-9999,-9999];this.etats={};this.voulu={};
    this.toi={t0:-1,duree:6,vu:false};this.verif={t0:-1};this.finir={};this.appel="entrant";this.muet=0;this.ampli=0;
    this.sections=$$(".sc");this.jours=$$("[data-jour]");this.jeu=new Float32Array(12);
    this.poses=NOMS.map((_,i)=>({p:[0,0,-600],q:DROIT.slice(),w:10,h:10,a:0,neuf:true,leve:0,tire:[0,0],elan:[0,0]}));
    this.cycles=NOMS.map((_,i)=>({t0:-hasard(i)*26,d:20+hasard(i+50)*22,ote:-1}));
    this.emplacements={};$$("[data-f]").forEach(e=>{const s=ATLAS[e.dataset.f],sc=this.sections.indexOf(e.closest(".sc"));if(s){e.style.setProperty("--w",s[2]);e.style.setProperty("--h",s[3]);e.parentNode.style.setProperty("--rh",s[3])}(this.emplacements[sc]??={})[premier[e.dataset.f]]=e});
    this.plaques=$$("[data-plaque]").map(e=>{const[c,r]=e.dataset.plaque.split(" ");return{e,r:+r,c:[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255)}});this.qr=$(".carteqr");
    this.ombres=$$(".tel");this.centres=$$(".forme");this.effaces=[];this.wmur=this.colonnes();
  }
  colonnes(){let i=0;return MUR.map(c=>{let y=0;const l=c.map(n=>{const s=ATLAS[n],r={i:i++,y,s};y+=s[3]+20;return r});return{l,h:y}})}
  rect(e){return e.getBoundingClientRect()}
  // Une place vide : le morceau attend hors champ
  repos(o,i){const s=ATLAS[NOMS[i]],c=i%2?1:-1;o.x=c*this.m.l*(.62+.2*hasard(i));o.y=(hasard(i+9)-.5)*this.m.h;o.z=-420;o.w=s[2]*.8;o.h=s[3]*.8;o.q=quat(0,-c*.7,0);o.a=0;o.flou=3;o.plein=0;o.k=-1;o.d=0;o.teinte=0;o.chiffre=0;o.clip=null;o.lum=1;o.coin=0;o.monde=-1;o.tranche=null;o.ombre=1;return o}
  dansRect(o,r,z=0){o.x=r.left+r.width/2-this.m.l/2;o.y=r.top+r.height/2-this.m.h/2;o.z=z;o.w=r.width;o.h=r.height;o.q=DROIT;o.a=1;o.flou=0}

  /* 0. Le mur : sept colonnes sur une scène courbe, qui avancent ensemble, d'un pas */
  mur(o,i){
    if(i===TOI)return;const col=Math.floor(i/12),c=this.wmur[col],e=c.l[i%12],s=e.s,L=this.m.l,H=this.m.h,petit=PETIT();
    const pas=3.4,n=Math.floor(this.t/pas),av=(n+doux((this.t-n*pas)/1.25))*88,sens=col%2?1:-1;
    const ech=petit?.62:1,R=2100,long=c.h;let y=((e.y+s[3]/2+sens*av+col*137)%long+long)%long-long/2;
    const u=(col-3)*392+(A_MOI.has(NOMS[i])?(358-s[2])/2:s[2]<330?-(358-s[2])/2:0),th=u/R;
    let v=[R*Math.sin(th),y,R*(1-Math.cos(th))*1.15-90*(1-Math.cos(y/520))];
    const G=quat(-.10+this.inc[1]*.05,-.34+this.inc[0]*.07,.075);v=tourne(G,v);
    // le mur se soulève sous le pointeur
    const X=v[0]*ech,Y=v[1]*ech,Z=v[2]*ech-(petit?330:300),f=this.m.D/(this.m.D-Z),dx=X*f+L/2-this.pointeur[0],dy=Y*f+H/2-this.pointeur[1],g=Math.exp(-(dx*dx+dy*dy)/42000);
    o.x=X;o.y=Y;o.z=Z+g*95;o.w=s[2]*ech;o.h=s[3]*ech;o.q=fois(quat(-dy*g*.0011,dx*g*.0011,0),fois(G,quat(0,-th*1.05,0)));
    const bord=borne((long/2-Math.abs(y))/90);o.a=bord;o.flou=borne((Math.abs(o.z)-330)/170,0,3.2)*(g>.3?.2:1);o.lum=mel(.62,1,borne(1-(Math.abs(o.z+120)-80)/620));o.ombre=1;
    this.vivre(o,i)}
  // Sur le mur, chaque message vit : son heure se vide, il s'efface, un autre arrive
  vivre(o,i){const c=this.cycles[i],s=ATLAS[NOMS[i]];if(!s[5])return;let a=this.t-c.t0;if(c.ote>=0){const d=(this.t-c.ote)/1.9;o.k=1;o.d=borne(d);if(d>1.5){c.ote=-1;c.t0=this.t}return}
    o.k=borne(a/c.d);if(o.k>=1&&this.scene<.4)c.ote=this.t;const e=doux(a/.6);if(a>=0&&a<.6){o.a*=e;o.w*=.86+.14*e;o.h*=.86+.14*e}}

  /* 1. La conversation : l'ordre des départs suit la durée de chacun */
  conversation(o,i){
    const e=this.emplacements[1]?.[i];if(!e)return;this.dansRect(o,this.cache(e));const p=this.avance[1];
    if(i===TOI){const T=this.toi;if(T.t0<0){o.a=0;return}const a=this.t-T.t0,b=borne((a-.9)/T.duree);const r=this.cache($(".composer .champ")),g=doux(a/.7);o.x=mel(r.left+r.width/2-this.m.l/2,o.x,g);o.y=mel(r.top+r.height/2-this.m.h/2,o.y,g)-Math.sin(g*3.14)*46;o.z=Math.sin(g*3.14)*120;o.a=doux(a/.15);o.k=b;o.d=borne((a-.9-T.duree)/1.7);if(o.d>=1){o.a=0;if(T.vu){T.vu=false;finDuMessage()}}return}
    const D=DEPARTS[NOMS[i]];if(!D)return;const cv=this.cache($(".conv"));if(!PETIT()&&this.cache(e).top<cv.top+82)o.clip=[cv.left-60,cv.top+77,cv.right+60,cv.bottom+60];o.k=borne((p-.03)/(D[0]-.03));o.d=borne((p-D[0])/.11);const parti=p>D[0]+.115;if(e._parti!==parti){e._parti=parti;e.parentNode.classList.toggle("parti",parti)}if(o.d>=1)o.a=0;
    o.q=this.penche(o,.05)}
  // Léger relief qui répond au pointeur
  penche(o,f){const dx=(o.x+this.m.l/2-this.pointeur[0]),dy=(o.y+this.m.h/2-this.pointeur[1]),g=Math.exp(-(dx*dx+dy*dy)/60000);o.z+=g*26;return quat(borne(dy/300,-1,1)*-f*g*4,borne(dx/300,-1,1)*f*g*4,0)}

  /* 2. La grille des envois ; au téléphone, une roue qui tourne avec le défilement */
  envois(o,i){
    const e=this.emplacements[2]?.[i];if(!e)return;
    if(PETIT()){const j=TOUR.indexOf(NOMS[i]);if(j<0)return;const p=borne((this.avance[2]-.04)/.9)*4,n=Math.floor(p),pos=n+doux((p-n-.28)/.44),a=(j-pos)*.86,r=this.cache(e),R=Math.min(300,this.m.h*.35);this.dansRect(o,r);const s=Math.min(1.24,(this.m.l-48)/r.width,this.m.h*.29/r.height);o.w*=s;o.h*=s;
      o.y+=Math.sin(a)*R;o.z=(Math.cos(a)-1)*R*1.25;o.q=quat(-a*.9,0,0);o.a=borne(1.95-Math.abs(j-pos))*mel(1,this.m.h<740?.34:.62,borne(Math.abs(j-pos)));o.flou=borne(Math.abs(j-pos)*2.4-.5,0,3);o.lum=1;
    }else{this.dansRect(o,this.cache(e));o.q=this.penche(o,.075)}
    o.k=.12+.3*((this.t*.02+hasard(i))%1)}

  /* 3. L'onde : chaque morceau devient une barre du son */
  onde(o,i){
    if(i===TOI)return;const r=this.cache($("#onde")),L=this.m.l,n=NB,pasX=(L+40)/n,k=i*37%n,x=(k-(n-1)/2)*pasX,u=x/L;let v;const t=this.t;
    const voix=Math.abs(Math.sin(k*.41-t*2.3)*.55+Math.sin(k*.17+t*1.5)*.45+Math.sin(k*1.13-t*4.9)*.28);
    if(this.appel==="entrant"){const f=(t*.62)%1;v=.09+.95*Math.exp(-Math.pow((Math.abs(u)*2.1-f*1.25)*7,2))*(1-f*.6)}else v=.08+voix*(.55+.45*Math.sin(t*.9+k*.05))*(1-.78*this.muet);
    const dx=x+L/2-this.pointeur[0],g=Math.exp(-dx*dx/9000)*Math.exp(-Math.pow((r.top-this.pointeur[1])/260,2));v+=g*.55;
    v=Math.min(v,1.12);const A=Math.min(PETIT()?180:250,this.m.h*.3)*(!PETIT()&&x<0?.42:1);o.x=x;o.y=r.top-this.m.h/2;o.z=-60+g*70;o.w=Math.max(3,pasX*.56);o.h=Math.max(o.w,A*v);o.q=DROIT;o.a=1;o.flou=0;o.plein=1;const c=borne(v);o.c=[mel(.10,.56,c),mel(.30,.76,c),mel(.70,1,c)];o.lum=1;o.ombre=0;o.k=-1;
    // En vidéo, les barres de droite deviennent les tranches de l'image
    const f=this.film,bord=this.cache($("#tel-appel")).right-L/2+6;if(f>.004&&!PETIT()&&x>bord){const m=Math.floor((x-bord)/pasX),de=borne(f*1.7-m/(L/2-bord)*pasX*.7),e=doux(de),tot=Math.ceil((L/2-bord)/pasX),im=ATLAS.camera,larg=im[2]/tot;
      o.tranche=[im[0]+m*larg,im[1],larg,im[3],40*(1-e)];o.plein=1-e;o.w=mel(o.w,pasX+1,e);o.h=mel(o.h,Math.min(440,this.m.h*.485)+voix*26+g*26,e);o.z=mel(o.z,0,e)}}

  /* 5. Quatre mondes de couleur */
  mondes(o,i){
    const j=mondeDe[i]??i%4,e=this.listeMondes[j],r=this.cache(e),petit=PETIT(),s=ATLAS[NOMS[i]];o.monde=j;
    const zone=petit?{l:r.left+r.width*.61,r:r.right-10,h:r.top,b:r.bottom}:{l:r.left+14,r:r.right-14,h:r.top+96,b:r.bottom-84};
    const l=zone.r-zone.l;o.teinte=NOMS[i]==="instant"?.3:.62;o.clip=[r.left,zone.h,r.right,zone.b];
    if(mondeDe[i]===undefined){o.x=zone.l+l/2-this.m.l/2+(hasard(i)-.5)*l*.8;o.y=(zone.h+zone.b)/2-this.m.h/2+(hasard(i+3)-.5)*(zone.b-zone.h)*.8;o.z=0;o.w=s[2]*.5;o.h=s[3]*.5;o.q=DROIT;o.a=0;return}
    const ech=petit?Math.min(.6,l/250):Math.min(1.12,(l-8)/290),noms=MONDES[j];let tot=0,y0=0;const reste=Math.max(zone.b-zone.h+90,0);noms.forEach((n,q)=>{if(q===rangMonde[i])y0=tot;tot+=ATLAS[n][3]*ech+(petit?9:14)});tot=Math.max(tot,reste);
    const vit=(petit?13:20)+j*3,y=((y0-this.t*vit*(j%2?1:-1))%tot+tot)%tot-60;o.w=s[2]*ech;o.h=s[3]*ech;
    o.x=(A_MOI.has(NOMS[i])?zone.r-o.w/2:zone.l+o.w/2)-this.m.l/2;o.y=zone.h+y+o.h/2-this.m.h/2;o.z=0;o.q=DROIT;o.a=1;o.flou=0;o.k=((this.t*.03+hasard(i))%1)*.8;
    const f=this.finir[j];if(f!==undefined){const a=this.t-f-hasard(i)*.7;o.d=borne(a/1.8);if(o.d>=1)o.a=0;if(a>5.2){o.d=0;o.a=doux((a-5.2)/.6)}}}

  /* 6. Le tapis : lisible, chiffré chez le serveur, lisible à l'arrivée */
  tapis(o,i){
    if(i===TOI)return;const r=this.cache($("#tapis")),n=TAPIS.indexOf(NOMS[i]),bon=n>=0&&premier[NOMS[i]]===i,s=ATLAS[NOMS[i]],voies=r.height>130?2:1,ech=Math.min(1.26,(r.height/voies-16)/(PETIT()?88:66));
    if(!bon){o.x=(hasard(i)-.5)*this.m.l;o.y=r.top+r.height/2-this.m.h/2;o.z=0;o.w=s[2]*.4;o.h=s[3]*.4;o.a=0;return}
    const v=n%voies,l=TAPIS.filter((_,q)=>q%voies===v);let tot=0,x0=0;l.forEach(q=>{if(q===NOMS[i])x0=tot;tot+=ATLAS[q][2]*ech+34*ech});
    const x=((x0+this.t*(v?52:66))%tot+tot)%tot;o.w=s[2]*ech;o.h=s[3]*ech;o.x=r.left-300*ech+x+o.w/2-this.m.l/2;if(tot<r.width+340)o.x*=1;o.y=r.top+(v+.5)*r.height/voies-this.m.h/2;o.z=0;o.q=DROIT;o.a=1;o.flou=0;o.chiffre=1;o.k=.2}

  /* 8. La pile de cartes à côté des questions */
  pile(o,i){
    const n=PILE.indexOf(NOMS[i]);if(n<0||premier[NOMS[i]]!==i)return;const r=this.cache($("#pile")),s=ATLAS[NOMS[i]],N=PILE.length,petit=PETIT(),pas=2.8,k=Math.floor(this.t/pas),av=k+doux((this.t-k*pas)/.9);
    let q=((n-av)%N+N)%N;const sort=q>N-1?q-(N-1):0;if(sort)q=0;const ech=(petit?.62:.86)*Math.min(1,360/s[2]);
    o.x=r.left+r.width*(petit?.44:.42)-this.m.l/2+q*(petit?9:16)-sort*170;o.y=r.bottom-(petit?46:80)-this.m.h/2-q*(petit?13:21)+sort*30;o.z=-q*78+sort*90;o.w=s[2]*ech;o.h=s[3]*ech;o.q=quat(-.16,.42-sort*.5,-.04-sort*.12);
    o.a=(q>N-3?borne(N-2-q+1):1)*(1-doux(sort*1.1));o.flou=borne((q-4)*.35,0,3);o.k=.2;o.ombre=.8}

  /* 9. Le retour dans le téléphone */
  retour(o,i){
    if(i===TOI)return;const r=this.cache($("#tel-final")),s=ATLAS[NOMS[i]],p=this.avance[9],petit=PETIT(),cx=r.left+r.width/2-this.m.l/2,cy=Math.min(r.top+r.height/2,this.m.h*.62)-this.m.h/2;
    const an=i/NB*Math.PI*2*5+this.t*.10,rang=i%5,R=(petit?170:330)+rang*(petit?46:92),part=doux((p*1.5-.06-hasard(i)*.62)/.42),ray=R*(1-part);
    const a2=an+part*2.2;o.x=cx+Math.cos(a2)*ray*1.18;o.y=cy+Math.sin(a2)*ray*.82;o.z=mel(Math.sin(a2+1)*150-120,-30,part);const ech=(petit?.42:.62)*mel(1,.30,part);o.w=s[2]*ech;o.h=s[3]*ech;
    o.q=quat(Math.sin(a2)*.28*(1-part),-Math.cos(a2)*.5*(1-part),0);o.a=1-doux((part-.86)/.14);o.flou=borne(Math.abs(o.z+40)/110-.5,0,2.6)*(1-part);o.lum=mel(.72,1,borne((o.z+260)/300));o.k=.2;o.ombre=1}

  place(k,o,i){this.repos(o,i);switch(k){case 0:this.mur(o,i);break;case 1:this.conversation(o,i);break;case 2:this.envois(o,i);break;case 3:this.onde(o,i);break;case 5:this.mondes(o,i);break;case 6:this.tapis(o,i);break;case 8:this.pile(o,i);break;case 9:this.retour(o,i)}return o}
  // Un seul relevé de position par image et par élément
  cache(e){let r=this.releves.get(e);if(!r)this.releves.set(e,r=e.getBoundingClientRect());return r}

  mesure(){this.releves=new Map;const h=this.m.h,R=this.rects=this.sections.map(s=>this.cache(s));let k=0;R.forEach((r,i)=>{if(r.top<=0)k=i});
    this.avance=R.map(r=>r.height>h?borne(-r.top/(r.height-h)):r.top<=0?1:0);this.de=k;this.vers=Math.min(k+1,R.length-1);this.fondu=k<R.length-1?borne(1-R[k+1].top/h):0;this.scene=k+this.fondu;
    this.jeu.fill(0);let n=0;this.surJour=false;for(const e of this.jours){const r=this.cache(e);if(r.bottom>0&&r.top<h&&n<3){this.jeu.set([r.top,r.bottom,44,0],n*4);n++}if(r.top<34&&r.bottom>34)this.surJour=true}}

  image(dt){
    const m=this.m;m.taille();this.t+=dt;this.mesure();const P=this.pointeur,V=this.vise,f=1-Math.exp(-dt*11);if(P[0]<-999||V[0]<-999){P[0]=V[0];P[1]=V[1]}else{P[0]+=(V[0]-P[0])*f;P[1]+=(V[1]-P[1])*f}
    const vis=V[0]>-999?[(V[0]/m.l-.5)*2,(V[1]/m.h-.5)*2]:[Math.sin(this.t*.23)*.5,Math.cos(this.t*.19)*.5];this.inc??=[0,0];this.inc[0]+=(vis[0]-this.inc[0])*(1-Math.exp(-dt*3));this.inc[1]+=(vis[1]-this.inc[1])*(1-Math.exp(-dt*3));
    this.film??=0;this.film+=((this.enVideo?1:0)-this.film)*(1-Math.exp(-dt*3.4));this.muet+=((this.voixMuette?1:0)-this.muet)*(1-Math.exp(-dt*8));
    for(const n in this.voulu){const v=this.voulu[n];let e=this.etats[n]??0;if(typeof v==="object"){e=(this.t-v.t0)/v.d;if(e>=1){e=0;delete this.voulu[n]}}else e+=(v-e)*(1-Math.exp(-dt*9));this.etats[n]=e}
    let de=this.de,vers=this.vers;const T=this.fondu,a=this.oa??={},b=this.ob??={};
    // Aux scènes 4 et 7 tout est en points : les morceaux gardent leur place d'avant, puis celle d'après
    const points=(de===4||vers===4&&T>0)?4:(de===7||vers===7&&T>0)?7:0;let source=-1;
    if(points)source=de===points?points+1:points-1;
    this.effaces.length=0;const ordre=[];const E=m.etat,vit=1-Math.exp(-dt*15);
    for(let i=0;i<TOTAL;i++){
      const o=this.poses[i],nom=NOMS[i],s=ATLAS[nom];let c;
      if(source>=0){c=this.place(source,a,i);c.a*=de===points?doux((T-.72)/.28):1-doux(T*3.4)}
      else if(T<=0||de===vers)c=this.place(de,a,i);
      else{this.place(de,a,i);this.place(vers,b,i);const rg=.55*hasard(i*3+1)+.45*borne((a.x/m.l)+.5),e=doux(borne(T*1.5-.5*rg)),arc=Math.sin(e*Math.PI);c=a;
        const pa=a.a,pb=b.a;for(const k of["x","y","z","w","h","plein","teinte"])c[k]=mel(a[k],b[k],e);c.z+=arc*(a.a*b.a>.05?130:0);c.q=this.melQ(a.q,b.q,e);c.flou=mel(a.flou,b.flou,e);c.lum=mel(a.lum,b.lum,e);c.ombre=mel(a.ombre,b.ombre,e);
        c.a=pa>.01&&pb>.01?mel(pa,pb,e):pb>.01?pb*doux((e-.35)/.5):pa*(1-doux(T*2.7-.5*rg));if(e>.5){c.c=b.c??a.c;c.k=b.k;c.d=b.d;c.chiffre=b.chiffre;c.monde=b.monde;c.tranche=b.tranche}else if(!(a.plein>0)&&b.plein>0)c.c=b.c;c.clip=e>.97?b.clip:e<.03?a.clip:null}
      if(!c.c)c.c=[.3,.5,.9];
      const saut=o.neuf||(o.a<.01&&c.a<.02)||source>=0&&this.derniereSource!==source,g=saut?1:vit;o.neuf=false;
      // survol, prise en main
      const vol=this.survol===i?1:0;o.leve+=(vol-o.leve)*(1-Math.exp(-dt*12));if(this.prise?.i!==i){const kk=120,am=13;for(let q=0;q<2;q++){o.elan[q]+=(-kk*o.tire[q]-am*o.elan[q])*Math.min(dt,.033);o.tire[q]+=o.elan[q]*Math.min(dt,.033)}}
      o.p[0]+=(c.x-o.p[0])*g;o.p[1]+=(c.y-o.p[1])*g;o.p[2]+=(c.z-o.p[2])*g;o.w+=(c.w-o.w)*g;o.h+=(c.h-o.h)*g;o.a+=(c.a-o.a)*(saut?1:1-Math.exp(-dt*22));o.q=saut?c.q:this.melQ(o.q,c.q,g);
      const z=o.p[2]+o.leve*34+(o.tire[0]||o.tire[1]?Math.min(60,Math.hypot(...o.tire)*.4):0),L=i*COLS*4,q=o.leve>.01&&V[0]>-999?fois(quat((o.p[1]+m.h/2-V[1])*.0011*o.leve,-(o.p[0]+m.l/2-V[0])*.0008*o.leve,0),o.q):o.q;
      o.vz=z;const plein=c.plein;
      E.set([o.p[0]+o.tire[0],o.p[1]+o.tire[1],z,o.a, o.w,o.h,plein,c.flou*(1-o.leve), q[0],q[1],q[2],q[3], c.c[0],c.c[1],c.c[2],c.ombre*(1-plein), s[0],s[1],s[2],s[3]],L);
      const B=ATLAS[nom+"+"],pl=s[5];E[L+20]=B?B[0]:0;E[L+21]=B?B[1]:0;E[L+22]=B?(this.etats[nom]??0):0;E[L+23]=GLISSE.has(nom)?1:0;
      if(pl){E[L+24]=pl[0];E[L+25]=pl[1];E[L+26]=pl[2];E[L+27]=pl[3]}else E[L+26]=0;E[L+28]=c.k;E[L+29]=c.d;E[L+30]=hasard(i);E[L+31]=c.chiffre;
      E[L+32]=s[4][0];E[L+33]=s[4][1];E[L+34]=s[4][2];E[L+35]=s[4][3];E[L+36]=s[2];E[L+37]=s[3];E[L+38]=CLAIRS.has(nom)?1:0;E[L+39]=c.lum;
      if(c.clip)E.set(c.clip,L+40);else E.fill(0,L+40,L+44);const tt=c.monde>=0?TEINTES[c.monde]:TEINTES[0];E[L+44]=tt[0];E[L+45]=tt[1];E[L+46]=tt[2];E[L+47]=c.teinte;if(c.tranche){const x=c.tranche;E.set([x[0],x[1],x[2],x[3]],L+16);E[L+22]=0;E[L+26]=0;E.fill(x[4],L+32,L+36);E[L+36]=x[2];E[L+37]=x[3]}c.c=undefined;b.c=undefined;
      if(o.a>.004){ordre.push(i);if(c.d>0&&c.d<1)this.effaces.push({l:i,w:s[2],h:s[3]})}}
    this.derniereSource=source;
    // Plaques et ombres, calées sur la page
    let l=PLAQUES;const bas=[],haut=[],pose=(r,ray,c,al,fl)=>{const L=l*COLS*4;E.fill(0,L,L+COLS*4);E.set([r.left+r.width/2-m.l/2,r.top+r.height/2-m.h/2,0,al,r.width,r.height,1,fl,0,0,0,1,c[0],c[1],c[2],0],L);E.set([ray,ray,ray,ray],L+32);return l++};
    const vu=r=>r.bottom>-60&&r.top<m.h+60&&r.width>0;
    for(const p of this.plaques){const r=this.cache(p.e);if(vu(r))bas.push(pose(r,Math.min(p.r,r.height/3),p.c,1,0))}
    if(this.qr){const r=this.cache(this.qr);if(vu(r)){const a=doux((this.etape-1.35)/.5);if(a>0)bas.push(pose(r,44,[.965,.98,1],a,0))}}
    for(const e of this.ombres){const r=this.cache(e);if(vu(r)){const fond=e===this.ombres[0]?Math.min(r.bottom,this.rects[0].bottom-30):r.bottom;if(fond>r.top+80)haut.push(pose({left:r.left+4,top:r.top+26,width:r.width-8,height:fond-r.top-10},60,[0,.008,.03],.72,46))}}
    ordre.sort((x,y)=>this.poses[x].vz-this.poses[y].vz);const tous=[...bas,...ordre,...haut];m.ordre.set(tous);
    // Les points
    let pts=null;if(points){const r=this.cache(this.centres[points===4?0:1]),reunis=de===points?1-T:T;pts={x:r.left+r.width/2-m.l/2,y:r.top+r.height/2-m.h/2,taille:r.width,nb:NB,reunis:borne(reunis*1.12)};
      if(points===4){const oui=this.coche();pts.a=0;pts.b=1;pts.mel=oui.mel;pts.balaye=oui.balaye;pts.encre=[mel(.09,.06,oui.mel),mel(.31,.50,oui.mel),mel(.78,.29,oui.mel)]}
      else{const e=this.etape;pts.a=e<1?2:0;pts.b=e<1?0:3;pts.mel=doux(((e<1?e:e-1)-.18)/.64);pts.balaye=e<1&&e>.5||e>=1&&e<1.4?((this.t*.55)%1.5)-.2:-1;const n=doux((e-1.3)/.5);pts.encre=[mel(.62,.03,n),mel(.78,.08,n),mel(1,.2,n)]}}
    const sr=this.cache($(".z-serveur"));m.dessine({t:this.t,jours:this.jeu,pointeur:P,serveur:[sr.left,sr.right],n:tous.length,effaces:this.effaces,points:pts})}

  melQ(a,b,t){let d=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],s=d<0?-1:1;const r=[0,1,2,3].map(i=>a[i]*(1-t)+b[i]*s*t),n=Math.hypot(...r)||1;return r.map(x=>x/n)}
  // « C'est bien toi ? » : le défilement pose la question, le bouton la repose
  coche(){const V=this.verif;if(V.t0<0&&this.avance[4]>.42&&this.scene<4.5)V.t0=this.t;if(this.scene<3.2)V.t0=-1;const a=V.t0<0?-1:this.t-V.t0;const pas=a<0?0:a<2.4?1:2;if(pas!==V.pas){V.pas=pas;surVerif(pas)}return{mel:a<0?0:borne((a-2.1)/.9),balaye:a>=0&&a<2.3?((a*.85)%1.15)-.08:-1}}
  get etape(){const p=this.avance[7];return borne((p-.06)/.82)*2}

  // Quel morceau est sous le pointeur ?
  sous(x,y){let best=-1,bz=-1e9;const m=this.m;for(let i=0;i<TOTAL;i++){const o=this.poses[i];if(o.a<.5||this.scene>2.95&&this.scene<4.1)continue;const f=m.D/(m.D-o.vz),X=(o.p[0]+o.tire[0])*f+m.l/2,Y=(o.p[1]+o.tire[1])*f+m.h/2;if(Math.abs(x-X)<o.w*f/2&&Math.abs(y-Y)<o.h*f/2&&o.vz>bz){bz=o.vz;best=i}}return best}
  touche(i){const n=NOMS[i],s=ATLAS[n];if(n==="vocal"){if(typeof this.voulu.vocal==="object"){delete this.voulu.vocal;this.etats.vocal=0}else this.voulu.vocal={t0:this.t,d:5.2}}
    else if(ATLAS[n+"+"])this.voulu[n]=(this.voulu[n]??0)>.5?0:1;
    else if(this.scene<.5&&s[5]&&this.cycles[i].ote<0)this.cycles[i].ote=this.t;
    else{this.poses[i].elan[1]=-260}}
}
// Départs dans la conversation, en part du défilement : [début, repère du temps]
const DEPARTS={code:[.10],merci:[.17],heure:[.33],dessert:[.41],vocal:[.58],lac:[.78]};
const HEURES=[[0,"18:06"],[.09,"18:06, lu"],[.24,"18:40"],[.33,"19:06"],[.48,"Demain, 9:00"],[.58,"Demain, 18:06"],[.68,"Dans 4 jours"],[.77,"Dans 7 jours"]];

/* ------------------------------------------------------------------
   La page
   ------------------------------------------------------------------ */
const racine=document.documentElement;
let orchestre=null;

// Les trois téléphones : la même app, chacun son usage
const COQUE='<div class="coq"><div class="ecr apv nuit" role="group" aria-label="Démonstration de l\'app Shhgone"></div><i class="reflet"></i></div>';
const monte=id=>{const t=$(id);t.innerHTML=COQUE;return new Mini($(".ecr",t))};
const app=monte("#tel-accueil"),appel=monte("#tel-appel"),fin=monte("#tel-final");
appel.va("entrant","lina");

// Accueil : la démonstration tourne jusqu'à ce qu'on prenne la main
const marque=k=>$$(".choix button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.k===k));
const auto=new Auto(app,marque);let main=false;
const prend=()=>{if(main)return;main=true;auto.arrete();marque("");$(".choix .note").textContent="À toi. Les réponses sont préparées, le temps est accéléré."};
$("#tel-accueil").addEventListener("pointerdown",prend);$("#tel-accueil").addEventListener("keydown",prend);
$$(".choix button").forEach(b=>b.onclick=()=>{prend();marque(b.dataset.k);app.mene(b.dataset.k)});
let hautVu=true;const pauses=()=>auto.pause=!hautVu||document.hidden;
new IntersectionObserver(([e])=>{hautVu=e.isIntersecting;pauses()},{threshold:.2}).observe($("#tel-accueil"));document.addEventListener("visibilitychange",pauses);
if(!fige)auto.lance();

// Appels : l'onde suit ce qui se passe dans le téléphone
const suitAppel=()=>{const e=appel.ec;if(orchestre){orchestre.appel=e==="appel"?"voix":"entrant";orchestre.enVideo=e==="appel"&&!!appel.video;orchestre.voixMuette=e==="appel"&&$('[data-a=bascule][aria-pressed=true]',appel.el)?.textContent.trim()==="Micro"}
  $("[data-ap=appel] span").textContent=e==="appel"?"Raccrocher":"Décrocher";$("[data-ap=video] span").textContent=appel.video&&e==="appel"?"Revenir à la voix":"Passer en vidéo"};
appel.raccroche=function(){this.video=0;this.va("entrant","lina")};appel.quand=suitAppel;
let appelLibre=true;$("#tel-appel").addEventListener("click",()=>{appelLibre=false;setTimeout(suitAppel,30)});
// Tant que personne n'y touche, le défilement décroche, puis allume la caméra
const guideAppel=v=>{if(!appelLibre)return;if(v===0&&appel.ec==="appel")appel.raccroche();if(v===1){if(appel.ec!=="appel")appel.decroche();else if(appel.video)appel.camera()}if(v===2){if(appel.ec!=="appel")appel.filme();else if(!appel.video)appel.camera()}suitAppel()};
$("[data-ap=appel]").onclick=()=>{appelLibre=false;appel.ferme();appel.ec==="appel"?appel.raccroche():appel.decroche();suitAppel()};
$("[data-ap=video]").onclick=()=>{appelLibre=false;appel.ferme();if(appel.ec!=="appel")appel.filme();else appel.camera();suitAppel()};suitAppel();

// Écrire : la bulle du visiteur est dessinée, puis entre dans la scène
const DUREES_BULLE=[["Dès lu",2.6],["1 h",4.5],["1 jour",7],["7 jours",10]];
function dessineBulle(texte){
  const reste=ATLAS.toi,X=reste[0],Y=reste[1],c=document.createElement("canvas"),mes=c.getContext("2d");mes.font="400 16.5px Texte";
  const lignes=[""];for(const mot of texte.split(" ")){const essai=(lignes.at(-1)+" "+mot).trim();if(mes.measureText(essai).width>290&&lignes.at(-1))lignes.push(mot);else lignes[lignes.length-1]=essai}lignes.length=Math.min(lignes.length,2);
  const w=Math.ceil(Math.max(96,...lignes.map(l=>mes.measureText(l).width))+30),h=36+22.3*lignes.length+3,pl=[w-14-73+5,h-28,73,20],peint=nuit=>{const c=document.createElement("canvas"),k=c.getContext("2d");c.width=676;c.height=184;k.scale(2,2);const g=k.createLinearGradient(w*.2,0,w*.8,h);g.addColorStop(0,nuit?"#0058a8":"#2368d8");g.addColorStop(1,nuit?"#11307c":"#1c4dba");k.fillStyle=g;k.beginPath();k.roundRect(0,0,w,h,[21,21,6,21]);k.fill();
    k.fillStyle="#fff";k.font="400 16.5px Texte";k.textBaseline="alphabetic";lignes.forEach((l,i)=>k.fillText(l,14,26+i*22.3));k.font="400 12px Texte";k.globalAlpha=.88;k.fillText("18:06",pl[0]+8,pl[1]+14);k.globalAlpha=.22;k.strokeStyle="#fff";k.beginPath();k.roundRect(pl[0]+.5,pl[1]+.5,pl[2]-1,pl[3]-1,10);k.stroke();k.globalAlpha=1;
    k.strokeStyle="#8FD0FF";k.lineWidth=2.2;k.lineCap=k.lineJoin="round";k.translate(pl[0]+45,pl[1]+4);k.stroke(new Path2D("M1.500 6.500 5 10l7-8M8.500 9.500 9 10l8-8"));return c};
  ATLAS.toi=[X,Y,w,Math.round(h),[21,21,6,21],pl];return[X,Y,peint(true),peint(false)]}
const etatComposer=$("#composer-etat"),mien=$(".mien");
function finDuMessage(){mien.classList.remove("la");etatComposer.textContent="Effacé, chez toi et chez Lina."}
$("#composer").onsubmit=e=>{e.preventDefault();const i=$("#mot"),texte=i.value.trim()||i.placeholder,d=+$("#composer input:checked").value;i.value="";
  $("#mien-duree").textContent=DUREES_BULLE[d][0];etatComposer.textContent="Lu. Le contour de l'heure se vide.";
  if(!orchestre){const s=document.createElement("i");s.textContent=texte;$(".conv").insertAdjacentHTML("beforeend",`<div class="apv" style="display:grid;justify-items:end">${bulle(s.innerHTML,"18:06",{moi:1,d:DUREES_BULLE[d][1]})}</div>`);const b=$(".conv").lastElementChild;setTimeout(()=>{b.remove();finDuMessage()},DUREES_BULLE[d][1]*1000);return}
  const f=dessineBulle(texte);orchestre.m.remplace(...f);const s=ATLAS.toi,el=$("[data-f=toi]");el.style.setProperty("--w",s[2]);el.style.setProperty("--h",s[3]);el.parentNode.style.setProperty("--rh",s[3]);mien.classList.add("la");orchestre.toi={t0:orchestre.t,duree:DUREES_BULLE[d][1],vu:true};orchestre.poses[TOI].neuf=true};
$("#composer").addEventListener("change",e=>{if(e.target.name==="duree"&&$("#mot").value.trim())$("#composer").requestSubmit()});

// La grille : les boutons sont dans la page, l'image est dans la scène
$$(".grille [data-f]").forEach(b=>b.onclick=()=>{if(orchestre)orchestre.touche(premier[b.dataset.f]);else if(ATLAS[b.dataset.f+"+"]){b._b=!b._b;sprite(b,b.dataset.f+(b._b?"+":""))}});

// C'est bien toi ?
function surVerif(p){$$("#fil-verif li").forEach((l,i)=>l.classList.toggle("fait",i<=p-(p?0:1)));$("#demande span").textContent=p===1?"Lina regarde son téléphone…":p===2?"Demander encore":"Poser la question à Lina"}
$("#demande").onclick=()=>{if(orchestre)orchestre.verif={t0:orchestre.t,pas:-1};else{surVerif(1);setTimeout(()=>{surVerif(2);$(".verifier .forme").innerHTML=trait(COCHE)},1400)}};

// Identités jetables
$$("[data-finir]").forEach(b=>b.onclick=()=>{const j=+b.dataset.finir;if(b._t)return;if(orchestre)orchestre.finir[j]=orchestre.t;const s=b.parentNode.querySelector("p span"),avant=s.textContent;s.textContent="Disparue";b.style.visibility="hidden";b._t=setTimeout(()=>{s.textContent=avant;b.style.visibility="";b._t=0;if(orchestre)delete orchestre.finir[j]},7600)});

/* Le banc d'essai : AES-256-GCM, avec le WebCrypto du navigateur */
const hexa=n=>n.toString(16).padStart(2,"0"),clair=$("#clair"),boiteC=$("#oct-clair"),boiteS=$("#oct-chiffre");let cle,envoi=null,avantC=[],avantS=[],tour=0;
async function chiffre(){const moi=++tour,octets=new TextEncoder().encode(clair.value),iv=crypto.getRandomValues(new Uint8Array(12));
  if(!crypto.subtle){$("#mesure").textContent="Le chiffrement demande une page sécurisée (https).";return}
  cle??=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);const s=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},cle,octets));if(moi!==tour)return;
  envoi={iv,s};
  // Sous chaque octet, sa lettre (un accent occupe deux octets)
  const lettres=[];for(const c of clair.value){const n=new TextEncoder().encode(c).length;lettres.push(c===" "?"\u00a0":c);for(let i=1;i<n;i++)lettres.push("")}
  let changeC=0,changeS=0;boiteC.innerHTML=[...octets].map((o,i)=>{const n=avantC.length&&avantC[i]!==o;if(n)changeC++;return`<span class="${n?"neuf":""}"><b>${(lettres[i]??"").replace(/[<&]/g,m=>m==="<"?"&lt;":"&amp;")}</b>${hexa(o)}</span>`}).join("");
  boiteS.innerHTML=[...s].map((o,i)=>{const n=avantS.length&&avantS[i]!==o;if(n)changeS++;return`<button type="button" class="${n?"neuf":""}${i>=octets.length?" sceau":""}" data-i="${i}" aria-label="Octet ${i+1}, ${hexa(o)}">${hexa(o)}</button>`}).join("");
  $("#mesure").textContent=avantS.length?`${changeC} octet${changeC>1?"s":""} changé${changeC>1?"s":""} chez toi, ${changeS} sur ${s.length} ici`:`${s.length} octets, rien de lisible`;
  avantC=[...octets];avantS=[...s];lit()}
async function lit(){const r=$("#recu"),e=$("#recu-etat");try{const t=new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:envoi.iv},cle,envoi.s)),i=document.createElement("i");i.textContent=t||"…";r.innerHTML=bulle(i.innerHTML,"18:06",{k:.2});e.textContent="Déchiffré avec la clé, qui n'est jamais passée par nous."}catch{r.innerHTML=bulle("Message refusé","18:06",{k:.2});e.textContent="Il a été modifié en route, le téléphone de Lina s'en aperçoit."}}
let attente;clair.oninput=()=>{clearTimeout(attente);attente=setTimeout(chiffre,60)};
boiteS.onclick=e=>{const b=e.target.closest("button");if(!b||!envoi)return;const i=+b.dataset.i;envoi.s[i]^=1<<Math.floor(Math.random()*8);b.textContent=hexa(envoi.s[i]);b.classList.add("abime");b.classList.remove("neuf");$("#mesure").textContent="Un octet abîmé en route";lit()};
$("#lettre").onclick=()=>{const t=[...clair.value],l=t.map((c,i)=>/[a-z0-9]/.test(c)?i:-1).filter(i=>i>=0);if(!l.length){clair.value="Salut";return chiffre()}const i=l[Math.floor(Math.random()*l.length)],c=t[i],jeu=/\d/.test(c)?"0123456789":"abcdefghijklmnopqrstuvwxyz";let n;do n=jeu[Math.floor(Math.random()*jeu.length)];while(n===c);t[i]=n;clair.value=t.join("");chiffre()};
chiffre();

// Étapes
const pasEtapes=$$("#etapes li");$("#nom").oninput=e=>{const v=e.target.value.toLowerCase().normalize("NFD").replace(/[^a-z0-9._-]/g,"");e.target.value=v;$("#carte-nom").textContent="@"+(v||"tonnom")};
pasEtapes.forEach((l,i)=>l.addEventListener("click",e=>{if(e.target.closest(".champ")||racine.classList.contains("fixe"))return;const s=$(".etapes"),h=s.offsetHeight-innerHeight;scrollTo({top:s.getBoundingClientRect().top+scrollY+h*[.03,.47,.93][i],behavior:"smooth"})}));

// Fin de page
$("#bientot").onclick=()=>$("#bientot-etat").textContent="Les apps ne sont pas encore sorties. On ne te demande pas ton adresse : repasse ici.";
let ta;$$("[data-page]").forEach(b=>b.onclick=()=>{const a=$(".annonce");a.textContent=`« ${b.textContent} » arrive avec la mise en ligne.`;a.classList.add("la");clearTimeout(ta);ta=setTimeout(()=>a.classList.remove("la"),2600)});

// En-tête et menu
const tete=$(".tete-site"),burger=$(".burger");
const menu=o=>{tete.classList.toggle("ouvert",o);burger.setAttribute("aria-expanded",o);burger.setAttribute("aria-label",o?"Fermer le menu":"Ouvrir le menu");burger.innerHTML=ic(o?"x":"menu");racine.style.overflow=o?"hidden":"";$("main").inert=o;$("footer").inert=o};
burger.onclick=()=>menu(!tete.classList.contains("ouvert"));$("#menu").onclick=e=>{if(e.target.closest("a"))menu(false)};addEventListener("keydown",e=>{if(e.key==="Escape")menu(false)});
matchMedia("(min-width:861px)").addEventListener("change",e=>{if(e.matches)menu(false)});

// Ce que la page affiche suit la scène
let dernier={};const ecrit=(k,v,f)=>{if(dernier[k]!==v){dernier[k]=v;f(v)}};
function accorde(o){
  ecrit("pose",scrollY>30,v=>tete.classList.toggle("pose",v));ecrit("jour",o.surJour,v=>tete.classList.toggle("surjour",v));
  const p=o.avance[1];let h=HEURES[0][1];for(const[s,t]of HEURES)if(p>=s)h=t;ecrit("heure",h,v=>$("#horloge").textContent=v);const R=[[0,0],[.10,.02],[.33,.27],[.58,.52],[.78,.78],[.9,1]];let x=1;for(let i=1;i<R.length;i++)if(p<R[i][0]){x=mel(R[i-1][1],R[i][1],(p-R[i-1][0])/(R[i][0]-R[i-1][0]));break}ecrit("rep",x.toFixed(3),v=>$(".reperes").style.setProperty("--p",v));
  ecrit("vide",p>.91&&o.toi.vu===false,v=>$("#vide").classList.toggle("la",v));
  if(PETIT()){const a=Math.round(borne((o.avance[2]-.04)/.9)*4);ecrit("tour",a,v=>$$(".grille li").forEach(l=>l.classList.toggle("la",$("[data-f]",l).dataset.f===TOUR[v])))}
  const pa=o.avance[3];ecrit("appel",pa<.2?0:pa<.56?1:2,guideAppel);
  ecrit("etape",Math.min(2,Math.floor(o.etape+.5)),v=>pasEtapes.forEach((l,i)=>l.classList.toggle("la",i===v)));ecrit("carte",o.etape>1.6,v=>$("#carte-nom").style.opacity=v?1:0);
  const l=$$(".liste .li",fin.el),n=Math.floor(borne((o.avance[9]-.16)/.62)*(l.length+.99));ecrit("retour",n,v=>l.forEach((e,i)=>e.classList.toggle("attend",i>=v)))}

// Pointeur : survoler, toucher, déplacer un morceau
const libre=e=>!e.target.closest("a,button,input,label,summary,.tel,header,.champ,#etapes");
addEventListener("pointermove",e=>{if(!orchestre||e.pointerType==="touch")return;const o=orchestre;o.vise=[e.clientX,e.clientY];if(o.prise){const p=o.poses[o.prise.i];p.tire=[e.clientX-o.prise.x,e.clientY-o.prise.y];p.elan=[e.movementX*30,e.movementY*30];if(Math.hypot(...p.tire)>5)o.prise.bouge=true;return}
  const bouton=e.target.closest?.("button[data-f]");o.survol=bouton?premier[bouton.dataset.f]:libre(e)?o.sous(e.clientX,e.clientY):-1;document.body.classList.toggle("sur",o.survol>=0)},{passive:true});
addEventListener("pointerdown",e=>{const o=orchestre;if(!o||e.pointerType==="touch"||e.button||!libre(e))return;const i=o.sous(e.clientX,e.clientY);if(i<0)return;e.preventDefault();o.prise={i,x:e.clientX,y:e.clientY};document.body.classList.add("tire")});
addEventListener("pointerup",()=>{const o=orchestre;if(!o?.prise)return;const{i,bouge}=o.prise;o.prise=null;document.body.classList.remove("tire");if(!bouge)o.touche(i)});
addEventListener("click",e=>{const o=orchestre;if(!o||e.pointerType!=="touch"||!libre(e))return;const i=o.sous(e.clientX,e.clientY);if(i>=0)o.touche(i)});
racine.addEventListener("pointerleave",()=>{if(orchestre){orchestre.vise=[-9999,-9999];orchestre.survol=-1}});

/* Version posée : les mêmes morceaux, sans WebGL et sans mouvement */
const trait=c=>`<svg viewBox="0 0 100 100" role="img" aria-label="Face ID">${c.map(d=>`<path d="${d}"/>`).join("")}</svg>`;
function sprite(e,n){const s=ATLAS[n],l=e.offsetWidth/s[2],im=$(e.closest("[data-jour]")?"#atlas-jour":"#atlas-nuit");e.style.background=`url(${im.src}) ${-s[0]*l}px ${-s[1]*l}px/${1024*l}px auto no-repeat`;e.style.borderRadius=s[4].map(r=>r*l+"px").join(" ")}
function versionPosee(){
  orchestre=null;racine.classList.add("fixe");const met=(e,n)=>{const s=ATLAS[n];if(!s)return;e.dataset.f=n;e.style.setProperty("--w",s[2]);e.style.setProperty("--h",s[3]);e.parentNode.style.setProperty("--rh",s[3]);sprite(e,n)};
  $$(".mondes li").forEach((l,j)=>{l.style.background=l.dataset.plaque.split(" ")[0];l.querySelector("p").before(...MONDES[j].slice(0,PETIT()?1:3).map(()=>document.createElement("i")));$$(":scope>i",l).forEach((e,i)=>met(e,MONDES[j][i]))});
  $("#tapis").innerHTML='<i></i><b>9f2c41e07ab85d13c6e8042f7b19da5530fe</b><i></i>';$$("#tapis>i").forEach(e=>met(e,"code"));
  $$("[data-f]").forEach(e=>{if(e.dataset.f!=="toi")met(e,e.dataset.f)});
  const f=$$(".forme");f[0].innerHTML=trait(VISAGE);f[1].innerHTML=`<svg viewBox="0 0 ${QR.n} ${QR.n}" role="img" aria-label="QR code d'exemple" style="stroke:none;fill:#0a1a38"><path d="${[...QR.d].map((b,i)=>b==="1"?`M${i%QR.n} ${Math.floor(i/QR.n)}h1v1h-1z`:"").join("")}"/></svg>`;
  pasEtapes.forEach(l=>l.classList.add("la"));surVerif(0);const d=()=>{const y=scrollY;tete.classList.toggle("pose",y>30);tete.classList.toggle("surjour",$$("[data-jour]").some(e=>{const r=e.getBoundingClientRect();return r.top<34&&r.bottom>34}))};addEventListener("scroll",d,{passive:true});d()}

// Départ : une seule boucle, arrêtée quand l'onglet est caché
async function demarre(){
  const nuit=$("#atlas-nuit"),jourI=$("#atlas-jour");await Promise.all([nuit.decode(),jourI.decode(),document.fonts.load("600 20px Titre","@é"),document.fonts.load("400 16px Texte","é")]);
  if(fige)return versionPosee();
  try{const m=new Moteur($("#scene"),nuit,jourI);m.poseFormes(formes(QR),4);orchestre=new Orchestre(m)}catch(e){console.warn(e.message);return versionPosee()}
  const o=orchestre;o.listeMondes=$$(".mondes li");suitAppel();surVerif(0);$("#scene").addEventListener("webglcontextlost",e=>{e.preventDefault();cancelAnimationFrame(boucle);versionPosee()});
  let avant=0,boucle=0,lent=0,vite=0;const f=t=>{boucle=requestAnimationFrame(f);const dt=Math.min(.05,(t-avant)/1000||.016);
    // La définition baisse si l'appareil ne suit pas, et remonte s'il respire
    if(avant&&t-avant<200){if(t-avant>24)lent++;else if(t-avant<17.5)vite++;if(lent+vite>90){if(lent>45&&o.m.ech>.62)o.m.ech=Math.max(.62,o.m.ech-.17);else if(lent<3&&o.m.ech<1)o.m.ech=Math.min(1,o.m.ech+.08);lent=vite=0}}avant=t;
    o.image(dt);accorde(o)};
  const joue=()=>{cancelAnimationFrame(boucle);if(!document.hidden&&orchestre){avant=0;boucle=requestAnimationFrame(f)}};document.addEventListener("visibilitychange",joue);joue()}
demarre();
