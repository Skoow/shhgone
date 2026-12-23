// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { swipeAxis, swipeEnd, swipeToRemove } from "./swipe";

describe("glisser vers la gauche pour retirer (composeur, téléphone)", () => {
  it("axe : rien sous 10 px ; horizontal seulement s'il domine nettement le vertical (le défilement gagne)", () => {
    expect(swipeAxis(6, 2)).toBe(null);
    expect(swipeAxis(-30, 5)).toBe("x");
    expect(swipeAxis(-20, 18)).toBe("y");
    expect(swipeAxis(4, 40)).toBe("y");
  });
  it("fin : au-delà de 35 % de la largeur vers la gauche → retirer ; sinon retour ; vers la droite jamais", () => {
    expect(swipeEnd(-140, 390)).toBe("remove");
    expect(swipeEnd(-100, 390)).toBe("back");
    expect(swipeEnd(200, 390)).toBe("back");
  });
  it("attache : toucher seulement (pas la souris, qui sert au glisser-déposer) ; retire après un geste franc", () => {
    const node = document.createElement("div");
    Object.defineProperty(node, "offsetWidth", { value: 390 });
    node.setPointerCapture = vi.fn();
    const onremove = vi.fn();
    const off = swipeToRemove(onremove, { reduced: true })(node);
    const ev = (type: string, x: number, y = 0, pointerType = "touch") => {
      const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>;
      Object.assign(e, { clientX: x, clientY: y, pointerType, pointerId: 1, isPrimary: true });
      node.dispatchEvent(e);
    };
    ev("pointerdown", 300, 0, "mouse");
    ev("pointermove", 100);
    ev("pointerup", 100);
    expect(onremove).not.toHaveBeenCalled();
    ev("pointerdown", 300);
    ev("pointermove", 280);
    ev("pointermove", 120);
    ev("pointerup", 120);
    expect(onremove).toHaveBeenCalledOnce();
    // Annulé par le système, défilement vertical, geste trop court : la ligne reste.
    const geste = (fin: string, ...points: [number, number][]) => {
      ev("pointerdown", 300);
      for (const [x, y] of points) ev("pointermove", x, y);
      ev(fin, ...points.at(-1)!);
    };
    geste("pointercancel", [280, 0], [120, 0]);
    geste("pointerup", [298, 30], [120, 60]);
    geste("pointerup", [280, 0], [250, 0]);
    off();
    geste("pointerup", [280, 0], [120, 0]);
    expect(onremove).toHaveBeenCalledOnce();
  });
  it("second doigt posé à gauche : ignoré, la ligne ne part pas", () => {
    const node = document.createElement("div");
    Object.defineProperty(node, "offsetWidth", { value: 390 });
    const onremove = vi.fn();
    swipeToRemove(onremove, { reduced: true })(node);
    const ev = (type: string, x: number, pointerId: number) => node.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: 0, pointerType: "touch", pointerId, isPrimary: pointerId === 1 }));
    ev("pointerdown", 300, 1);
    ev("pointermove", 285, 1);
    ev("pointerdown", 60, 2);
    ev("pointermove", 58, 2);
    ev("pointerup", 58, 2);
    ev("pointerup", 285, 1);
    expect(onremove).not.toHaveBeenCalled();
  });
});
