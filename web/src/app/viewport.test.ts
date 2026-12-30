import { describe, expect, it, vi } from "vitest";
import { keyboardOpen, watchKeyboard } from "./viewport";

const vv = (height: number) => ({ height }) as VisualViewport;

describe("keyboardOpen", () => {
  it("vv.height < 0,75 × innerHeight", () => {
    expect(keyboardOpen(vv(500), 844)).toBe(true);
    expect(keyboardOpen(vv(632), 844)).toBe(true); // 0,75 × 844 = 633
    expect(keyboardOpen(vv(633), 844)).toBe(false);
    expect(keyboardOpen(vv(750), 1000)).toBe(false); // égalité : fermé
    expect(keyboardOpen(vv(844), 844)).toBe(false);
  });
  it("sans visualViewport, ou hauteur nulle : fermé", () => {
    expect(keyboardOpen(null, 844)).toBe(false);
    expect(keyboardOpen(vv(0), 0)).toBe(false);
  });
});

// Fenêtre factice : innerWidth/innerHeight modifiables, événements « resize » sur la fenêtre
// et sur visualViewport.
function fakeWindow(width: number, height: number) {
  const viewport = Object.assign(new EventTarget(), { height });
  const w = Object.assign(new EventTarget(), { innerWidth: width, innerHeight: height, visualViewport: viewport, document: { activeElement: null } });
  const resize = (o: { innerWidth?: number; innerHeight?: number; vv?: number }) => {
    if (o.innerWidth !== undefined) w.innerWidth = o.innerWidth;
    if (o.innerHeight !== undefined) w.innerHeight = o.innerHeight;
    if (o.vv !== undefined) viewport.height = o.vv;
    w.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("resize"));
  };
  return { w: w as unknown as Window, resize, viewport };
}
const coarse = () => true;

/** Champ actif : amené au centre une fois par ouverture du clavier. */
function champ() {
  const vers = vi.fn();
  return { vers, actif: () => ({ scrollIntoView: vers, matches: () => true }) as unknown as Element };
}

describe("watchKeyboard", () => {
  it("Safari iOS (innerHeight fixe) : ouvert quand visualViewport rétrécit, le champ actif au centre une fois par ouverture", () => {
    const { w, resize } = fakeWindow(390, 844);
    const { vers, actif } = champ();
    watchKeyboard(w, coarse, actif);
    expect(vers).not.toHaveBeenCalled();
    resize({ vv: 500 });
    resize({ vv: 480 });
    expect(vers.mock.calls).toEqual([[{ block: "center" }]]);
    resize({ vv: 844 });
    resize({ vv: 500 });
    expect(vers).toHaveBeenCalledTimes(2);
  });

  it("Chrome Android avec resizes-content (innerHeight rétrécit aussi) : comparé à la plus grande hauteur vue", () => {
    const { w, resize } = fakeWindow(412, 915);
    const { vers, actif } = champ();
    watchKeyboard(w, coarse, actif);
    resize({ innerHeight: 500, vv: 500 });
    expect(vers).toHaveBeenCalledTimes(1);
  });

  it("rotation (largeur changée) : la référence repart de la nouvelle hauteur", () => {
    const { w, resize } = fakeWindow(412, 915);
    const { vers, actif } = champ();
    watchKeyboard(w, coarse, actif);
    resize({ innerWidth: 915, innerHeight: 412, vv: 412 }); // paysage, clavier fermé
    expect(vers).not.toHaveBeenCalled();
  });

  it("le retrait arrête le suivi ; sans visualViewport : jamais ouvert", () => {
    const { w, resize } = fakeWindow(390, 844);
    const { vers, actif } = champ();
    watchKeyboard(w, coarse, actif)();
    resize({ vv: 500 });
    const bare = Object.assign(new EventTarget(), { innerWidth: 390, innerHeight: 844, visualViewport: null }) as unknown as Window;
    watchKeyboard(bare, coarse, actif);
    expect(vers).not.toHaveBeenCalled();
  });

  it("pointeur fin (ordinateur : fenêtre réduite, outils de développement) : jamais ouvert ; matchMedia relu à chaque mesure", () => {
    const { w, resize } = fakeWindow(390, 844);
    let matches = false;
    const queries: string[] = [];
    Object.assign(w, { matchMedia: (q: string) => (queries.push(q), { matches }) });
    const { vers, actif } = champ();
    watchKeyboard(w, undefined, actif);
    resize({ vv: 500 });
    expect(vers).not.toHaveBeenCalled();
    matches = true;
    resize({ vv: 490 });
    expect(vers).toHaveBeenCalledTimes(1);
    expect(new Set(queries)).toEqual(new Set(["(pointer: coarse)"]));
  });
});
