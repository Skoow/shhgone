// @vitest-environment happy-dom
// Barre de téléchargement : sans octet, « Connexion perdue, nouvel essai… » à la place du débit et
// du temps restant ; aux lecteurs d'écran, le début, la fin et l'échec, jamais les chiffres.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "../flows/downloads.svelte";
import { setLang } from "../i18n/i18n.svelte";
import { onAnnounce, resetAnnounce } from "./announce";
import DownloadBar from "./DownloadBar.svelte";

const noop = () => undefined;
let c: Record<string, unknown> | null = null;
const all = $state({ n: 2, finished: 0, bytes: 0, total: 10_000, rate: 0, stalled: false, active: 0, paused: 0, running: 0 });
const z = $state<{ row: Row | null }>({ row: null });
let dits: string[] = [];
let off: () => void;

beforeEach(() => {
  setLang("fr");
  vi.useFakeTimers();
  resetAnnounce();
  dits = [];
  off = onAnnounce((s) => dits.push(s));
  Object.assign(all, { finished: 0, bytes: 0, rate: 0, stalled: false, active: 0, running: 0 });
  z.row = null;
  c = mount(DownloadBar as never, {
    target: document.body,
    props: {
      get all() {
        return all;
      },
      get zip() {
        return z.row;
      },
      zipTooBig: false,
      risky: [],
      multi: false,
      disabled: false,
      onall: noop,
      onzip: noop,
      onpause: noop,
      onresume: noop,
      onstop: noop,
      onpausezip: noop,
      onresumezip: noop,
      onstopzip: noop,
    },
  }) as Record<string, unknown>;
  flushSync();
});
afterEach(() => {
  off();
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const ligne = (quoi: "all" | "zip") => document.querySelector(`[data-progress=${quoi}] .line`)!.textContent!;
const entendu = () => {
  flushSync();
  vi.advanceTimersByTime(5000);
  return dits.splice(0);
};

describe("DownloadBar", () => {
  it("connexion perdue : dite pour l'ensemble et pour l'archive, sans débit ni temps restant", () => {
    Object.assign(all, { bytes: 1000, rate: 500, active: 1, running: 1 });
    z.row = { state: "downloading", done: 100, total: 1000, rate: 50, retryable: false };
    flushSync();
    expect(ligne("all")).toContain("encore");
    expect(ligne("zip")).toContain("encore");
    Object.assign(all, { rate: 0, stalled: true });
    z.row = { ...z.row, rate: 0, stalled: true };
    flushSync();
    for (const q of ["all", "zip"] as const) {
      expect(ligne(q)).toContain("Connexion perdue, nouvel essai…");
      expect(ligne(q)).not.toMatch(/encore|\/s/u);
    }
  });

  it("lecteurs d'écran : début et fin annoncés une fois ; les chiffres ne sont pas dans une région vivante", () => {
    Object.assign(all, { active: 2, running: 2 });
    z.row = { state: "queued", done: 0, total: 1000, rate: 0, retryable: false };
    expect(entendu()).toEqual(["Téléchargement en cours", "Archive .zip en attente"]);
    all.bytes = 4000;
    z.row = { ...z.row, state: "downloading", done: 10 };
    expect(entendu()).toEqual([]);
    expect(document.querySelector("[role=status], [aria-live]")).toBeNull();
    Object.assign(all, { active: 0, running: 0, finished: 2 });
    z.row = { ...z.row, state: "failed" };
    expect(entendu()).toEqual(["Téléchargé", "Archive interrompue\u202f: le fichier incomplet a été supprimé."]);
  });
});
