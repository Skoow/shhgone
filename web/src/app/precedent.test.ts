// « Précédent » comme une application (décision du propriétaire du 6 décembre, n° 9) : une couche
// ouverte pousse une entrée à la même adresse ; « Précédent » la ferme ; fermée par l'interface,
// elle retire son entrée sans effet ; un écran gardé se remet en place et demande.
import { describe, expect, it, vi } from "vitest";
import { CLE_COUCHE, creerPrecedent } from "./precedent";

/**
 * Historique simulé : pile d'états, back() qui appelle surPop comme popstate ; synchrone, ou
 * différé comme dans un navigateur (`asynchrone` : `vider()` livre les popstate en attente).
 */
function faux(asynchrone = false) {
  const attente: (() => void)[] = [];
  const pile: unknown[] = [null];
  // Mode de défilement de chaque entrée, recopié par pushState (comme dans un navigateur).
  const modes: ScrollRestoration[] = ["auto"];
  let i = 0;
  let surPop: () => boolean = () => false;
  const history = {
    get state() {
      return pile[i];
    },
    get scrollRestoration() {
      return modes[i];
    },
    set scrollRestoration(m: ScrollRestoration) {
      modes[i] = m;
    },
    pushState(s: unknown) {
      pile.splice(i + 1);
      modes.splice(i + 1);
      pile.push(s);
      modes.push(modes[i]);
      i++;
    },
    back() {
      const f = () => {
        if (i === 0) return;
        i--;
        surPop();
      };
      if (asynchrone) attente.push(f);
      else f();
    },
  } as unknown as History;
  const vider = () => {
    while (attente.length > 0) attente.shift()!();
  };
  const w = { history, location: { href: "https://x.test/send" } as Location };
  const p = creerPrecedent(w);
  surPop = p.surPop;
  return { p, history, vider, longueur: () => i + 1, precedent: () => history.back(), modes };
}

describe("défilement", () => {
  it("l'entrée sous une couche ne remet pas son défilement au retour (WebKit le remet après le popstate)", () => {
    const { p, history, vider, modes } = faux(true);
    const c = p.ouvrir(vi.fn());
    // Entrée de l'écran (sous la couche) et entrée de la couche : « manual ».
    expect(modes).toEqual(["manual", "manual"]);
    c.fermer();
    vider();
    expect(history.scrollRestoration).toBe("manual");
    // Navigation suivante du routeur : « auto » revient.
    p.retablirDefilement();
    expect(history.scrollRestoration).toBe("auto");
  });

  it("couche encore ouverte : la navigation ne remet pas « auto »", () => {
    const { p, history, precedent } = faux();
    p.ouvrir(vi.fn());
    p.ouvrir(vi.fn());
    precedent();
    p.retablirDefilement();
    expect(history.scrollRestoration).toBe("manual");
    precedent();
    p.retablirDefilement();
    expect(history.scrollRestoration).toBe("auto");
  });
});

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

  // MOBILE-2 : « Quitter » dans la question ferme la feuille de la question ET l'écran gardé dans
  // le même tour ; le retrait de la feuille n'est pas encore arrivé quand l'écran gardé se ferme.
  it("deux couches fermées ensemble (history.back asynchrone) : les deux entrées sont retirées", () => {
    const { p, longueur, vider } = faux(true);
    const quitter = vi.fn();
    const question = vi.fn();
    const garde = p.ouvrir(quitter, { garde: true });
    const feuille = p.ouvrir(question);
    expect(longueur()).toBe(3);
    feuille.fermer();
    garde.fermer();
    vider();
    expect(longueur()).toBe(1);
    expect(p.taille()).toBe(0);
    expect(quitter).not.toHaveBeenCalled();
    expect(question).not.toHaveBeenCalled();
  });

  it("écran gardé fermé avant la feuille posée dessus : son entrée part avec celle de la feuille", () => {
    const { p, longueur, vider } = faux(true);
    const garde = p.ouvrir(vi.fn(), { garde: true });
    const feuille = p.ouvrir(vi.fn());
    garde.fermer();
    expect(longueur()).toBe(3);
    feuille.fermer();
    vider();
    expect(longueur()).toBe(1);
    expect(p.taille()).toBe(0);
  });

  it("départ vers l'autre page HTML (Offres depuis le menu ☰) : la couche fermée ne recule plus, le chargement n'est pas annulé", () => {
    const { p, history, longueur } = faux();
    const back = vi.spyOn(history, "back");
    const c = p.ouvrir(vi.fn());
    // L'entrée en cours est celle de la couche : le départ la remplace (rien à « Précédent »).
    expect(p.partir()).toBe(true);
    c.fermer();
    expect(back).not.toHaveBeenCalled();
    expect(longueur()).toBe(2);
    expect(p.taille()).toBe(0);
    // Retour par le cache (bfcache) : les couches retrouvent leur retrait.
    p.revenir();
    const d = p.ouvrir(vi.fn());
    d.fermer();
    expect(back).toHaveBeenCalledOnce();
  });

  it("autre écran depuis une couche (Partages depuis le menu ☰) : aucun recul, l'écran remplace l'entrée de la couche", () => {
    const { p, history, longueur, vider } = faux(true);
    const back = vi.spyOn(history, "back");
    const c = p.ouvrir(vi.fn());
    p.partir();
    c.fermer();
    // Un recul, asynchrone, pouvait arriver après le pushState de l'écran (WebKit) : l'adresse revenait en arrière.
    expect(back).not.toHaveBeenCalled();
    expect(p.arriver()).toBe(true);
    // L'écran écrit : les couches suivantes retirent de nouveau leur entrée.
    const d = p.ouvrir(vi.fn());
    d.fermer();
    vider();
    expect(back).toHaveBeenCalledOnce();
    expect(longueur()).toBe(2);
  });

  it("autre écran sans couche : une entrée de plus", () => {
    const { p } = faux();
    p.partir();
    expect(p.arriver()).toBe(false);
  });

  it("départ sans couche : l'entrée de l'écran est gardée", () => {
    const { p } = faux();
    expect(p.partir()).toBe(false);
  });

  it("sans couche : le routeur garde la main", () => {
    const { p } = faux();
    expect(p.surPop()).toBe(false);
  });
});
