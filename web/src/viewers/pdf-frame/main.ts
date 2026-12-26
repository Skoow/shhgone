// Cadre PDF isolé (UI §13, retours CLEAN5). Chargé par /pdf-frame.html dans un
// <iframe sandbox="allow-scripts"> SANS allow-same-origin : origine opaque, aucun accès aux
// clés, au stockage ni aux cookies de l'application. pdf.js tourne ici, sur le fil principal
// (pas de Worker : `globalThis.pdfjsWorker`), sans WebAssembly, sans XFA, sans scripts du PDF,
// sans calque d'annotations ni de texte : seulement des <canvas>, page par page, à la demande.
// Messages : → parent { type: "ready" } ; ← parent { type: "pdf", bytes, labels } (une fois) ;
// → parent { type: "rendered", pages } | { type: "error" }. Seule la source window.parent est
// écoutée (origine opaque : la cible « * » est imposée, la vérification porte sur la source).
import { PREVIEW_MAX_PIXELS } from "../../media/dimensions";
import * as worker from "pdfjs-dist/build/pdf.worker.mjs";
import { getDocument, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import "./frame.css";

(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = worker;

type Labels = { zoomIn: string; zoomOut: string; fit: string; page: string; limit: string };
type Msg = { type: "pdf"; bytes: ArrayBuffer; labels: Labels };

const MAX_PAGES = 500;
let started = false;
let doc: PDFDocumentProxy | null = null;
let zoom = 1; // relatif à « ajusté à la largeur »

const send = (m: { type: "ready" } | { type: "rendered"; pages: number } | { type: "error" }) => window.parent.postMessage(m, "*");

function isMsg(d: unknown): d is Msg {
  if (typeof d !== "object" || d === null) return false;
  const o = d as Record<string, unknown>;
  const l = o.labels as Record<string, unknown> | undefined;
  return o.type === "pdf" && o.bytes instanceof ArrayBuffer && !!l && ["zoomIn", "zoomOut", "fit", "page", "limit"].every((k) => typeof l[k] === "string");
}

addEventListener("message", (e: MessageEvent) => {
  if (e.source !== window.parent || started || !isMsg(e.data)) return;
  started = true;
  void open(e.data).catch(() => send({ type: "error" }));
});

function button(label: string, text: string, onclick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.setAttribute("aria-label", label);
  b.title = label;
  b.addEventListener("click", onclick);
  return b;
}

async function open(m: Msg): Promise<void> {
  doc = await getDocument({
    data: new Uint8Array(m.bytes),
    useWasm: false,
    maxImageSize: PREVIEW_MAX_PIXELS, // image géante : laissée blanche, jamais décodée
    enableXfa: false,
    isOffscreenCanvasSupported: false,
    stopAtErrors: false,
  }).promise;
  const n = Math.min(doc.numPages, MAX_PAGES);
  const dire = (s: string, k: number) => s.replace("{k}", String(k)).replace("{n}", String(doc!.numPages));
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.append(
    button(m.labels.zoomOut, "−", () => setZoom(zoom / 1.25)),
    button(m.labels.fit, "↔", () => setZoom(1)),
    button(m.labels.zoomIn, "+", () => setZoom(zoom * 1.25)),
  );
  // Pas d'« Enregistrer l'image » des pages (clic droit, appui long, glisser) : le PDF ne se
  // télécharge que par le bouton « Télécharger », quand l'expéditeur l'autorise.
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("dragstart", (e) => e.preventDefault());
  const pages = document.createElement("div");
  pages.className = "pages";
  document.body.append(bar, pages);
  for (let i = 1; i <= n; i++) {
    const c = document.createElement("canvas");
    c.dataset.page = String(i);
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", dire(m.labels.page, i));
    pages.append(c);
  }
  if (doc.numPages > n) {
    const p = document.createElement("p");
    p.textContent = dire(m.labels.limit, n);
    pages.append(p);
  }
  layout();
  send({ type: "rendered", pages: doc.numPages });
}

let io: IntersectionObserver | null = null;
/** Pages dessinées ou en cours, chacune avec le jeton de son dernier dessin. */
const drawn = new Map<HTMLCanvasElement, symbol>();
const renders = new Map<HTMLCanvasElement, RenderTask>();

function setZoom(z: number) {
  zoom = Math.max(0.5, Math.min(4, z));
  layout();
}

/** Dimensions de chaque page à la largeur courante ; rendu des pages visibles seulement. */
function layout() {
  if (!doc) return;
  io?.disconnect();
  drawn.clear();
  io = new IntersectionObserver((es) => es.forEach((x) => (x.isIntersecting ? void draw(x.target as HTMLCanvasElement) : release(x.target as HTMLCanvasElement))), { rootMargin: "400px" });
  for (const c of document.querySelectorAll<HTMLCanvasElement>("canvas[data-page]")) {
    c.style.width = `${Math.round(widthCss() * zoom)}px`;
    io.observe(c);
  }
}
const widthCss = () => Math.max(200, document.documentElement.clientWidth - 24);

async function draw(c: HTMLCanvasElement) {
  if (!doc || drawn.has(c)) return;
  const turn = Symbol();
  drawn.set(c, turn);
  try {
    const page = await doc.getPage(Number(c.dataset.page));
    // pdf.js refuse deux rendus à la fois sur un canvas : le précédent (autre zoom) est arrêté.
    const before = renders.get(c);
    before?.cancel();
    await before?.promise.catch(() => undefined);
    if (drawn.get(c) !== turn) return;
    const base = page.getViewport({ scale: 1 });
    const cssW = widthCss() * zoom;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const scale = Math.min((cssW / base.width) * dpr, Math.sqrt(PREVIEW_MAX_PIXELS / (base.width * base.height)));
    const vp = page.getViewport({ scale });
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    c.style.width = `${Math.round(cssW)}px`;
    c.style.height = `${Math.round((cssW * base.height) / base.width)}px`;
    const task = page.render({ canvas: c, viewport: vp, annotationMode: 0 });
    renders.set(c, task);
    await task.promise;
    page.cleanup();
  } catch {
    if (drawn.get(c) === turn) drawn.delete(c); // redessinée à son prochain passage à l'écran
  }
}

/** Page sortie de l'écran : mémoire du canvas rendue ; sa hauteur affichée (posée par draw) reste. */
function release(c: HTMLCanvasElement) {
  drawn.delete(c); // un dessin encore en attente s'arrête là
  if (c.style.height === "") return;
  renders.get(c)?.cancel();
  renders.delete(c);
  c.width = c.height = 0;
}

addEventListener("resize", () => layout());
send({ type: "ready" });
