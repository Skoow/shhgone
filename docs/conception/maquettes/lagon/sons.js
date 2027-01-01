// Petits sons d'envoi et de réception, calculés par le téléphone (aucun fichier). « ambient » : muets quand l'iPhone est en silencieux.
const SONS = {
  // Une navette qui passe : un souffle qui monte et une note qui glisse.
  Navette(c, s, t, r) { souffle(c, s, t, .34, r ? 2200 : 380, r ? 420 : 2600, .5); note(c, s, t, .3, r ? 620 : 210, r ? 230 : 640, .22); },
  // Une comète : une note claire qui file, avec deux échos.
  "Comète"(c, s, t, r) { [0, .09, .18].forEach((d, i) => note(c, s, t + d, .2, r ? 620 : 1250, r ? 1180 : 560, .3 / 3 ** i)); },
  // Quelqu'un entre dans l'appel : deux notes qui montent.
  "Arrivée"(c, s, t) { note(c, s, t, .12, 523, 523, .22); note(c, s, t + .11, .22, 784, 784, .22); },
  // Le rappel d'un rendez-vous sûr : trois appels montants, deux fois, qu'on ne prend pour aucun message.
  Rappel(c, s, t) { [0, .55].forEach((d) => [587, 740, 988].forEach((f, i) => note(c, s, t + d + i * .11, .2, f, f, .42))); },
  // Un satellite : deux petites notes rondes.
  Satellite(c, s, t, r) { note(c, s, t, .13, r ? 988 : 659, r ? 988 : 659, .26); note(c, s, t + .085, .22, r ? 659 : 988, r ? 659 : 988, .24); },
};
function enveloppe(c, s, t, d, v) { const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + d * .22); g.gain.exponentialRampToValueAtTime(.0001, t + d); g.connect(s); return g; }
function note(c, s, t, d, de, a, v) { const o = c.createOscillator(); o.frequency.setValueAtTime(de, t); o.frequency.exponentialRampToValueAtTime(a, t + d); o.connect(enveloppe(c, s, t, d, v)); o.start(t); o.stop(t + d); }
function souffle(c, s, t, d, de, a, v) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), x = b.getChannelData(0), n = c.createBufferSource(), f = c.createBiquadFilter(); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
  f.type = "bandpass"; f.Q.value = 2.4; f.frequency.setValueAtTime(de, t); f.frequency.exponentialRampToValueAtTime(a, t + d); n.buffer = b; n.connect(f); f.connect(enveloppe(c, s, t, d, v)); n.start(t);
}
// Appel. « Retour » : chez moi, tant que ça sonne chez l'autre. « Sonnerie » : chez la personne appelée. « Fin » : l'appel est terminé, micro coupé.
// À plusieurs : un accord, une note par téléphone qui sonne encore.
const ACCORD = [440, 554, 659, 831, 988], sonneurs = { n: 0, bas: false }, accord = (n, bas) => Object.assign(sonneurs, { n, bas });
const TONS = {
  Retour: [4, (c, s, t) => { note(c, s, t, 1.3, 440, 440, .16); note(c, s, t, 1.3, 554, 554, .1); }],
  Sonnerie: [2.6, (c, s, t) => { [523, 659, 784, 659].forEach((f, i) => note(c, s, t + i * .19, .34, f, f, .3)); }],
  Groupe: [3.4, (c, s, t) => { ACCORD.slice(0, sonneurs.n).forEach((f, i) => note(c, s, t + i * .17, 1.2, f, f, sonneurs.bas ? .045 : .11)); }],
  Fin: [0, (c, s, t) => { [523, 440, 349].forEach((f, i) => note(c, s, t + i * .2, .2, f, f, .26)); }],
};
let audio, ton;
const ouvreSon = (type) => { audio ||= new AudioContext(); if (navigator.audioSession) navigator.audioSession.type = type; audio.resume(); };
// Une seule tonalité à la fois ; sans nom, celle en cours s'arrête net.
function tonalite(nom) {
  if (ton) { clearInterval(ton.h); ton.g.gain.setTargetAtTime(0, audio.currentTime, .03); ton = null; } if (!nom) return;
  ouvreSon(nom === "Sonnerie" ? "ambient" : "playback"); const g = audio.createGain(), [tous, joue] = TONS[nom], coup = () => joue(audio, g, audio.currentTime + .02); g.gain.value = .5; g.connect(audio.destination); coup();
  if (tous) ton = { nom, g, h: setInterval(coup, tous * 1000) };
}
function son(nom, recu) {
  if (!SONS[nom]) return; ouvreSon("ambient"); const g = audio.createGain(); g.gain.value = recu ? .3 : .45; g.connect(audio.destination); SONS[nom](audio, g, audio.currentTime + .01, recu);
}
