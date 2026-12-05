// « Précédent » comme une application (décision du propriétaire du 6 décembre, n° 9) : une couche
// ouverte pousse une entrée à la même adresse ; « Précédent » la ferme ; fermée par l'interface,
// elle retire son entrée sans effet ; un écran gardé se remet en place et demande.
import { describe, expect, it, vi } from "vitest";
import { CLE_COUCHE, creerPrecedent } from "./precedent";

/** Historique simulé : pile d'états, back() synchrone qui appelle surPop comme popstate. */
function faux() {
  const pile: unknown[] = [null];
  let i = 0;
  let surPop: () => boolean = () => false;
  const history = {
    get state() {
      return pile[i];
    },
    pushState(s: unknown) {
      pile.splice(i + 1);
      pile.push(s);
      i++;
    },
    back() {
      if (i === 0) return;
      i--;
      surPop();
    },
  } as unknown as History;
  const w = { history, location: { href: "https://x.test/send" } as Location };
  const p = creerPrecedent(w);
  surPop = p.surPop;
  return { p, history, longueur: () => i + 1, precedent: () => history.back() };
}

describe("couches", () => {
  it("Précédent ferme la couche du dessus seulement", () => {
    const { p, longueur, precedent } = faux();
    const menu = vi.fn();
    const feuille = vi.fn();
    p.ouvrir(menu);
    p.ouvrir(feuille);
    expect(longueur()).toBe(3);
    precedent();
    expect(feuille).toHaveBeenCalledOnce();
    expect(menu).not.toHaveBeenCalled();
    precedent();
    expect(menu).toHaveBeenCalledOnce();
    expect(p.taille()).toBe(0);
  });

  it("fermée par ✕ : son entrée est retirée sans rien appeler", () => {
    const { p, longueur } = faux();
    const f = vi.fn();
    const c = p.ouvrir(f);
    c.fermer();
    expect(longueur()).toBe(1);
    expect(f).not.toHaveBeenCalled();
    c.fermer(); // deux fois : sans effet
    expect(longueur()).toBe(1);
  });

  it("écran gardé (salon) : remis en place et question posée, la couche du dessus fermée d'abord", () => {
    const { p, history, precedent } = faux();
    const quitter = vi.fn();
    const menu = vi.fn();
    p.ouvrir(quitter, { garde: true });
    p.ouvrir(menu);
    precedent();
    expect(menu).toHaveBeenCalledOnce();
    expect(quitter).not.toHaveBeenCalled();
    precedent();
    expect(quitter).toHaveBeenCalledOnce();
    expect((history.state as Record<string, unknown>)[CLE_COUCHE]).toBeTypeOf("number");
    expect(p.taille()).toBe(1);
  });

  it("sans couche : le routeur garde la main", () => {
    const { p } = faux();
    expect(p.surPop()).toBe(false);
  });
});
