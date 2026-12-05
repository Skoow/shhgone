// @vitest-environment happy-dom
// Barre de téléchargement : plus aucun octet depuis 3 s → « Connexion perdue, nouvel essai… »,
// sans débit ni temps restant figés (campagne d'essais du 6 décembre 2026, ROBUSTESSE-11, OUV-12).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import DownloadBar from "./DownloadBar.svelte";

const noop = () => undefined;
let c: Record<string, unknown> | null = null;

beforeEach(() => {
  setLang("fr");
  vi.useFakeTimers();
});
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("DownloadBar : connexion perdue", () => {
  it("3 s sans octet pendant un téléchargement : le débit figé laisse place à « Connexion perdue, nouvel essai… »", () => {
    const all = $state({ n: 2, finished: 0, bytes: 1000, total: 10_000, rate: 500, active: 1, paused: 0, running: 1 });
    c = mount(DownloadBar as never, {
      target: document.body,
      props: {
        get all() {
          return all;
        },
        zip: null,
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
    const line = () => document.querySelector("[data-progress=all] .line")!.textContent!;
    expect(line()).toContain("encore");
    vi.advanceTimersByTime(4000);
    flushSync();
    expect(line()).toContain("Connexion perdue, nouvel essai…");
    expect(line()).not.toContain("encore");
    // Les octets reviennent : la progression normale aussi.
    all.bytes = 2000;
    flushSync();
    expect(line()).toContain("encore");
  });
});
