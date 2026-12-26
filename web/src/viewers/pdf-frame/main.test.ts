// @vitest-environment happy-dom
// Cadre PDF : zooms rapides (un seul rendu à la fois par canvas, comme l'impose pdf.js) et mémoire
// des pages sorties de l'écran.
import { beforeEach, expect, it, vi } from "vitest";

type Task = { promise: Promise<void>; cancel: () => void; fin: () => void; scale: number };
const tasks: Task[] = [];
let numPages = 1;
/** Réponse de getPage retenue, si le test en pose une. */
let attente: Promise<void> | null = null;
let illisible = false;
let options: { maxImageSize?: number } = {};
let hauteurPage = 200;
const occupes = new Set<unknown>();
vi.mock("pdfjs-dist/build/pdf.worker.mjs", () => ({}));
vi.mock("pdfjs-dist", () => ({
  getDocument: (o: { maxImageSize?: number }) => ((options = o), {
    promise: illisible ? Promise.reject(new Error("PDF illisible")) : Promise.resolve({
      numPages,
      getPage: async () => (await attente, {
        getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: hauteurPage * scale, scale }),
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
beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = "";
  tasks.length = 0;
});
const PDF = { type: "pdf", bytes: new ArrayBuffer(1), labels: { zoomIn: "plus", zoomOut: "moins", fit: "ajuster", page: "{k}/{n}", limit: "{k} premières sur {n}" } };
const poster = (data: unknown, source: unknown = window.parent) => window.dispatchEvent(new MessageEvent("message", { data, source: source as never }));
async function ouvrir(pages: number) {
  numPages = pages;
  await import("./main");
  poster(PDF);
  await vi.waitFor(() => expect(document.querySelector("canvas")).not.toBeNull());
}
const pause = () => new Promise((r) => setTimeout(r, 5));

it("deux zooms pendant un rendu : le dernier zoom est dessiné ; page sortie de l'écran : canvas vidé, hauteur gardée, puis redessinée", async () => {
  await ouvrir(1);
  expect(document.querySelector(".pages p")).toBeNull();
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

it("501 pages : 500 dessinables, le vrai total dit sur chaque page, et la limite dite à la fin", async () => {
  await ouvrir(501);
  const pages = document.querySelectorAll("canvas");
  expect(pages).toHaveLength(500);
  expect(pages[499]!.getAttribute("aria-label")).toBe("500/501");
  expect(document.querySelector(".pages")!.lastElementChild!.textContent).toBe("500 premières sur 501");
});

it("page sortie de l'écran avant la réponse de pdf.js : jamais dessinée", async () => {
  await ouvrir(1);
  let lire!: () => void;
  attente = new Promise((r) => (lire = r));
  voir(true);
  voir(false);
  lire();
  await pause();
  attente = null;
  expect(tasks).toHaveLength(0);
});

it("message d'une autre source, message mal formé, second PDF : ignorés", async () => {
  await import("./main");
  poster(PDF, null);
  poster({ ...PDF, bytes: "x" });
  poster({ ...PDF, labels: {} });
  await pause();
  expect(document.querySelector("canvas")).toBeNull();
  numPages = 1;
  poster(PDF);
  poster(PDF);
  await pause();
  expect(document.querySelectorAll("canvas")).toHaveLength(1);
});

it("zoom borné de 0,5 à 4 fois la largeur ajustée", async () => {
  await ouvrir(1);
  const c = document.querySelector("canvas")!;
  const largeur = () => parseFloat(c.style.width);
  const ajustee = largeur();
  const presser = (nom: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${nom}"]`)!.click();
  for (let i = 0; i < 10; i++) presser("plus");
  expect(largeur()).toBeCloseTo(ajustee * 4, 0);
  for (let i = 0; i < 20; i++) presser("moins");
  expect(largeur()).toBeCloseTo(ajustee * 0.5, 0);
});

it("PDF illisible : « error » au parent", async () => {
  illisible = true;
  const envoi = vi.spyOn(window.parent, "postMessage");
  await import("./main");
  poster(PDF);
  await vi.waitFor(() => expect(envoi).toHaveBeenCalledWith({ type: "error" }, "*"));
  illisible = false;
});

it("PDF piégé : image géante refusée, page démesurée dessinée plus petite, à la même place", async () => {
  hauteurPage = 100_000;
  await ouvrir(1);
  voir(true);
  await pause();
  const c = document.querySelector("canvas")!;
  expect(options.maxImageSize).toBe(50_000_000);
  expect(c.width * c.height).toBeLessThanOrEqual(50_000_000);
  expect(parseInt(c.style.height) / parseInt(c.style.width)).toBeCloseTo(1000, 0);
  hauteurPage = 200;
});
