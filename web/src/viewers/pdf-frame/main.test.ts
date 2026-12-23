// @vitest-environment happy-dom
// Cadre PDF : zooms rapides (un seul rendu à la fois par canvas, comme l'impose pdf.js) et mémoire
// des pages sorties de l'écran.
import { expect, it, vi } from "vitest";

type Task = { promise: Promise<void>; cancel: () => void; fin: () => void; scale: number };
const tasks: Task[] = [];
const occupes = new Set<unknown>();
vi.mock("pdfjs-dist/build/pdf.worker.mjs", () => ({}));
vi.mock("pdfjs-dist", () => ({
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale, scale }),
        cleanup: () => undefined,
        render: ({ canvas, viewport }: { canvas: unknown; viewport: { scale: number } }) => {
          if (occupes.has(canvas)) throw new Error("Cannot use the same canvas during multiple render() operations.");
          occupes.add(canvas);
          let fin!: () => void;
          let ko!: (e: Error) => void;
          const promise = new Promise<void>((r, j) => ((fin = r), (ko = j)));
          const libre = (f: () => void) => () => (occupes.delete(canvas), f());
          const t = { promise, fin: libre(() => fin()), cancel: libre(() => ko(new Error("annulé"))), scale: viewport.scale };
          tasks.push(t);
          return t;
        },
      }),
    }),
  }),
}));

let voir: (visible: boolean) => void = () => undefined;
vi.stubGlobal(
  "IntersectionObserver",
  class {
    vues: Element[] = [];
    constructor(f: (e: { isIntersecting: boolean; target: Element }[]) => void) {
      voir = (v) => f(this.vues.map((target) => ({ isIntersecting: v, target })));
    }
    observe(e: Element) {
      this.vues.push(e);
    }
    disconnect() {
      this.vues = [];
    }
  },
);
const pause = () => new Promise((r) => setTimeout(r, 5));

it("deux zooms pendant un rendu : le dernier zoom est dessiné ; page sortie de l'écran : canvas vidé, hauteur gardée, puis redessinée", async () => {
  await import("./main");
  const labels = { zoomIn: "plus", zoomOut: "moins", fit: "ajuster", page: "{k}/{n}" };
  window.dispatchEvent(new MessageEvent("message", { data: { type: "pdf", bytes: new ArrayBuffer(1), labels }, source: window.parent as never }));
  await vi.waitFor(() => expect(document.querySelector("canvas")).not.toBeNull());
  const c = document.querySelector("canvas")!;
  const plus = document.querySelector<HTMLButtonElement>('[aria-label="plus"]')!;
  voir(true);
  await pause();
  plus.click();
  voir(true);
  plus.click();
  voir(true);
  await pause();
  expect(tasks.at(-1)!.scale / tasks[0]!.scale).toBeCloseTo(1.25 ** 2);
  expect(c.width).toBe(Math.floor(100 * tasks.at(-1)!.scale));
  tasks.at(-1)!.fin();
  await pause();

  const hauteur = c.style.height;
  voir(false);
  expect([c.width, c.height, c.style.height]).toEqual([0, 0, hauteur]);
  voir(true);
  await pause();
  expect(c.width).toBeGreaterThan(0);
});
