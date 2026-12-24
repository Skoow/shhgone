// Petits sons d'envoi et de réception, calculés par le téléphone (aucun fichier). « ambient » : muets quand l'iPhone est en silencieux.
const SONS = {
  // Une navette qui passe : un souffle qui monte et une note qui glisse.
  Navette(c, s, t, r) { souffle(c, s, t, .34, r ? 2200 : 380, r ? 420 : 2600, .5); note(c, s, t, .3, r ? 620 : 210, r ? 230 : 640, .22); },
  // Une comète : une note claire qui file, avec deux échos.
  "Comète"(c, s, t, r) { [0, .09, .18].forEach((d, i) => note(c, s, t + d, .2, r ? 620 : 1250, r ? 1180 : 560, .3 / 3 ** i)); },
  // Quelqu'un entre dans l'appel : deux notes qui montent.
  "Arrivée"(c, s, t) { note(c, s, t, .12, 523, 523, .22); note(c, s, t + .11, .22, 784, 784, .22); },
  // Un satellite : deux petites notes rondes.
  Satellite(c, s, t, r) { note(c, s, t, .13, r ? 988 : 659, r ? 988 : 659, .26); note(c, s, t + .085, .22, r ? 659 : 988, r ? 659 : 988, .24); },
};
function enveloppe(c, s, t, d, v) { const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + d * .22); g.gain.exponentialRampToValueAtTime(.0001, t + d); g.connect(s); return g; }
function note(c, s, t, d, de, a, v) { const o = c.createOscillator(); o.frequency.setValueAtTime(de, t); o.frequency.exponentialRampToValueAtTime(a, t + d); o.connect(enveloppe(c, s, t, d, v)); o.start(t); o.stop(t + d); }
function souffle(c, s, t, d, de, a, v) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), x = b.getChannelData(0), n = c.createBufferSource(), f = c.createBiquadFilter(); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
  f.type = "bandpass"; f.Q.value = 2.4; f.frequency.setValueAtTime(de, t); f.frequency.exponentialRampToValueAtTime(a, t + d); n.buffer = b; n.connect(f); f.connect(enveloppe(c, s, t, d, v)); n.start(t);
}
let audio;
function son(nom, recu) {
  if (!SONS[nom]) return; if (!audio) { if (navigator.audioSession) navigator.audioSession.type = "ambient"; audio = new AudioContext(); }
  audio.resume(); const g = audio.createGain(); g.gain.value = recu ? .3 : .45; g.connect(audio.destination); SONS[nom](audio, g, audio.currentTime + .01, recu);
}
