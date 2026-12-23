// @vitest-environment happy-dom
// Contenu ouvert : « Télécharger » depuis la visionneuse après un échec réessayable reprend le
// téléchargement commencé (aucun second fichier choisi) ; temps estimé d'une catégorie : ce que
// son bouton télécharge, sans les vocaux.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import type { Row } from "../flows/downloads.svelte";

const h = vi.hoisted(() => ({ rows: [] as Row[], measured: null as number | null, retry: vi.fn(), start: vi.fn(), viewer: {} as { ondownload?: (i: number) => void } }));
vi.mock("../flows/downloads.svelte", async (orig) => ({
  ...(await orig<object>()),
  createDownloads: () => ({ rows: h.rows, zip: null, measured: h.measured, busy: false, paused: false, readerHeld: false, canStart: () => true, retry: h.retry, start: h.start, dispose: () => undefined }),
}));
vi.mock("../viewers/ViewerPanel.svelte", () => ({ default: (_: unknown, p: { ondownload: (i: number) => void }) => void (h.viewer = p) }));
const { default: Content } = await import("./Content.svelte");

const Mo = 1048576;
const items = [
  { kind: "file", name: "a.mp3", mime: "audio/mpeg", size: 10 * Mo, offset: 0 },
  { kind: "file", name: "vocal.m4a", mime: "audio/mp4", size: 50 * Mo, offset: 10 * Mo, clean: "vocal" },
];
const opened = { manifest: { rights: "enregistrer", items }, safeName: (i: number) => items[i]!.name, previewKind: () => "audio", isRiskyFile: () => false, saveItem: vi.fn(), bucket: 0, opensLeft: 1, lastOpen: false, watch: () => () => undefined, wipe: () => undefined };
const picker = vi.fn(() => new Promise(() => undefined));
let app: Record<string, unknown>;
const montrer = () => {
  app = mount(Content as never, { target: document.body, props: { opened, expired: false, onend: () => undefined, gone: { closed: false, closedNow: () => false, begin: vi.fn() } } }) as Record<string, unknown>;
  flushSync();
};
beforeEach(() => {
  setLang("fr");
  (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = picker;
});
afterEach(() => {
  void unmount(app);
  document.body.innerHTML = "";
  Reflect.deleteProperty(window, "showSaveFilePicker");
});

it("échec réessayable : le téléchargement commencé est repris, sans nouveau choix d'emplacement", () => {
  h.rows = items.map((x) => ({ state: "failed", done: 5, total: x.size, rate: 0, retryable: true, reason: "network" }));
  montrer();
  h.viewer.ondownload!(0);
  expect(h.retry).toHaveBeenCalledWith(0);
  expect(picker).not.toHaveBeenCalled();
  expect(h.start).not.toHaveBeenCalled();
});

it("temps estimé d'une catégorie : sans le vocal, jamais téléchargé", () => {
  h.rows = items.map((x) => ({ state: "idle", done: 0, total: x.size, rate: 0, retryable: false }));
  h.measured = Mo;
  montrer();
  expect(document.querySelector("[data-group=audio] .eta")!.textContent!.replace(/\s/g, " ")).toContain("11 s");
});
