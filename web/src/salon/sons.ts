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

function jouerNotes(notes: [number, number, number][], volume = 0.12): void {
  try {
    const AC = globalThis.AudioContext;
    if (!AC) return;
    ctx ??= new AC();
    // Pas encore permis : rien n'est programmé (voir son.ts).
    if (ctx.state !== "running") return void ctx.resume().catch(() => undefined);
    const t0 = ctx.currentTime + 0.02;
    for (const [f, debut, duree] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t0 + debut);
      gain.gain.setValueAtTime(0.0001, t0 + debut);
      gain.gain.exponentialRampToValueAtTime(volume, t0 + debut + 0.015);
      gain.gain.setValueAtTime(volume, t0 + debut + duree - 0.03);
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

/**
 * Sonneries (D42-67), répétées jusqu'à l'arrêt : « entrant », quatre notes vives toutes les
 * 2,5 s (et une vibration du téléphone, où le navigateur le permet) ; « sortant », la tonalité de
 * retour d'appel, une note douce d'une seconde toutes les 4 s. Sons originaux, synthétisés ici.
 */
export const SONNERIES: Record<"entrant" | "sortant", { notes: [number, number, number][]; tous: number; volume: number }> = {
  entrant: {
    notes: [
      [784, 0, 0.16],
      [988, 0.2, 0.16],
      [784, 0.4, 0.16],
      [988, 0.6, 0.28],
    ],
    tous: 2500,
    volume: 0.14,
  },
  sortant: { notes: [[440, 0, 1]], tous: 4000, volume: 0.06 },
};

let boucle: ReturnType<typeof setInterval> | null = null;

/** Lance (ou arrête, avec null) la sonnerie de l'appel. */
export function sonnerieAppel(mode: "entrant" | "sortant" | null): void {
  if (boucle !== null) clearInterval(boucle);
  boucle = null;
  try {
    globalThis.navigator?.vibrate?.(0);
  } catch {
    // pas de vibration
  }
  if (mode === null) return;
  const s = SONNERIES[mode];
  const un = () => {
    jouerNotes(s.notes, s.volume);
    if (mode === "entrant") {
      try {
        globalThis.navigator?.vibrate?.([300, 150, 300]);
      } catch {
        // pas de vibration
      }
    }
  };
  un();
  boucle = setInterval(un, s.tous);
}
