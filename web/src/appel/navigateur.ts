// Micro, caméra, WebRTC et horloge du navigateur pour un appel (salon/appel.ts), communs au salon et
// aux conversations.
import type { DepsAppel } from "../salon/appel";

/** Écran tenu en hauteur (téléphone droit) : orientation de l'écran, sinon forme de la fenêtre. */
function debout(): boolean {
  const o = typeof screen !== "undefined" ? screen.orientation?.type : undefined;
  return o !== undefined ? o.startsWith("portrait") : matchMedia("(orientation: portrait)").matches;
}

export const navigateurAppel = {
  media: (o) =>
    navigator.mediaDevices.getUserMedia({
      audio: o.audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
      // Image dans le sens de l'écran : téléphone tenu droit, en hauteur (360 × 640). Demander une
      // image en largeur à une caméra qui filme en hauteur la fait découper en carré au milieu,
      // tête et menton coupés (bogue du 11 décembre).
      video: o.video ? { ...(debout() ? { width: { ideal: 360 }, height: { ideal: 640 } } : { width: { ideal: 640 }, height: { ideal: 360 } }), frameRate: { ideal: 24, max: 30 }, facingMode: o.face } : false,
    }),
  pair: (cfg) => new RTCPeerConnection(cfg),
  // Codecs que l'appareil sait recevoir : Opus avec redondance préféré quand il est connu (appel.ts).
  codecsAudio: () => (typeof RTCRtpReceiver !== "undefined" ? (RTCRtpReceiver.getCapabilities?.("audio")?.codecs ?? null) : null),
  flux: () => new MediaStream(),
  alea: () => crypto.getRandomValues(new Uint8Array(16)),
  // Horloge monotone : changer l'heure de l'appareil ne change ni la durée ni l'attente.
  maintenant: () => performance.now(),
  plusTard: (ms, f) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  },
  liberer: (pistes) => {
    for (const el of document.querySelectorAll<HTMLMediaElement>("audio, video"))
      if (el.srcObject instanceof MediaStream && el.srcObject.getTracks().some((t) => pistes.includes(t))) el.srcObject = null;
  },
} satisfies Partial<DepsAppel>;
