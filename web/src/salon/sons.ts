// Sons et voix de l'appel (D42-66) : arrivée et départ d'un participant, bips de fin d'un appel
// gratuit, puis le message dit à voix haute. Sons originaux synthétisés dans l'appareil (Web
// Audio, ondes sinusoïdales courtes) : aucun fichier son, aucune ressource tierce.
//
// Voix : synthèse vocale du système (speechSynthesis), voix LOCALES seulement
// (`localService`) : certaines voix des navigateurs (Chrome sur ordinateur) envoient le texte à
// un service en ligne, ce qui serait une ressource tierce. Sans voix locale dans la langue du
// site, rien n'est dit (le message écrit reste).
import { getLang, t } from "../i18n/i18n.svelte";

export type SignalAppel = "arrivee" | "depart" | "fin" | "gratuit";

/** Notes jouées : [fréquence en Hz, début en s, durée en s]. */
export const NOTES: Record<"arrivee" | "depart" | "fin", [number, number, number][]> = {
  arrivee: [
    [660, 0, 0.12],
    [880, 0.14, 0.16],
  ],
  depart: [
    [880, 0, 0.12],
    [587, 0.14, 0.18],
  ],
  // Bips de fin : trois fois 440 Hz, comme une tonalité de fin d'appel, sur les 3 dernières secondes.
  fin: [
    [440, 0, 0.45],
    [440, 1, 0.45],
    [440, 2, 0.45],
  ],
};

let ctx: AudioContext | null = null;

function jouerNotes(notes: [number, number, number][]): void {
  try {
    const AC = globalThis.AudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const t0 = ctx.currentTime + 0.02;
    for (const [f, debut, duree] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t0 + debut);
      gain.gain.setValueAtTime(0.0001, t0 + debut);
      gain.gain.exponentialRampToValueAtTime(0.12, t0 + debut + 0.015);
      gain.gain.setValueAtTime(0.12, t0 + debut + duree - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + debut + duree);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + debut);
      osc.stop(t0 + debut + duree + 0.01);
    }
  } catch {
    // Pas de son : le message écrit suffit.
  }
}

/** Voix locale de la langue `lang` (« fr », « en »), ou null : jamais une voix en ligne. */
export function voixLocale(voix: readonly Pick<SpeechSynthesisVoice, "lang" | "localService" | "default">[], lang: string): number {
  const ok = voix.map((v, i) => [v, i] as const).filter(([v]) => v.localService && v.lang.toLowerCase().replace("_", "-").split("-")[0] === lang);
  return (ok.find(([v]) => v.default) ?? ok[0])?.[1] ?? -1;
}

function dire(texte: string): void {
  try {
    const sy = globalThis.speechSynthesis;
    if (!sy || typeof SpeechSynthesisUtterance !== "function") return;
    const voix = sy.getVoices();
    const i = voixLocale(voix, getLang());
    if (i < 0) return;
    const u = new SpeechSynthesisUtterance(texte);
    u.voice = voix[i]!;
    u.lang = voix[i]!.lang;
    sy.speak(u);
  } catch {
    // Pas de voix : le message écrit reste.
  }
}

/** Joue le signal de l'appel (sons) ou dit le message de fin d'un appel gratuit. */
export function signalAppel(a: SignalAppel): void {
  if (a === "gratuit") return dire(t("salon.appel.voix.gratuit"));
  // Chrome charge la liste des voix plus tard : la demander dès les bips de fin.
  if (a === "fin") void globalThis.speechSynthesis?.getVoices?.();
  jouerNotes(NOTES[a]);
}
