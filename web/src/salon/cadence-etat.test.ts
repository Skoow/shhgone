// Cadence d'écriture de l'état gardé (cadence-etat.ts). Défaut reproduit (6 décembre,
// salons-rejoints.spec.ts) : la page quittée moins d'une seconde après l'entrée ne gardait aucun
// état, l'écriture étant différée d'une seconde et celle du départ (asynchrone) abandonnée par le
// navigateur. Fausse horloge : seule la cadence est éprouvée ici.
import { describe, expect, it } from "vitest";
import { cadenceEtat } from "./cadence-etat";
import type { Horloge } from "./client";

function horloge() {
  let t = 0;
  let attentes: { a: number; f: () => void }[] = [];
  const h: Horloge = {
    maintenant: () => t,
    plus_tard: (ms, f) => {
      const e = { a: t + ms, f };
      attentes.push(e);
      return () => {
        attentes = attentes.filter((x) => x !== e);
      };
    },
  };
  const avancer = (ms: number) => {
    const fin = t + ms;
    for (;;) {
      const e = attentes.filter((x) => x.a <= fin).sort((x, y) => x.a - y.a)[0];
      if (!e) break;
      attentes = attentes.filter((x) => x !== e);
      t = e.a;
      e.f();
    }
    t = fin;
  };
  return { h, avancer, enAttente: () => attentes.length };
}

describe("état du salon gardé : cadence d'écriture", () => {
  it("défaut du 6 décembre : premier changement écrit tout de suite, pas une seconde plus tard", () => {
    const { h, avancer } = horloge();
    const ecrits: number[] = [];
    const c = cadenceEtat(() => (ecrits.push(h.maintenant()), true), 1_000, h);
    // Entrée dans le salon (profil accepté) puis page quittée 300 ms après : l'écriture du
    // départ n'aboutit pas (page remplacée), seule compte celle déjà faite.
    c.demander();
    avancer(300);
    c.arreter();
    expect(ecrits).toEqual([0]);
  });

  it("au plus une écriture par seconde : une rafale est regroupée à la fin de la fenêtre", () => {
    const { h, avancer, enAttente } = horloge();
    const ecrits: number[] = [];
    const c = cadenceEtat(() => (ecrits.push(h.maintenant()), true), 1_000, h);
    c.demander(); // t = 0 : écrit
    avancer(200);
    c.demander(); // t = 200 : attend la fin de la fenêtre (t = 1000)
    avancer(300);
    c.demander(); // t = 500 : déjà prévue
    expect(enAttente()).toBe(1);
    avancer(1_000);
    expect(ecrits).toEqual([0, 1_000]);
    avancer(5_000);
    c.demander(); // longtemps après : tout de suite
    expect(ecrits).toEqual([0, 1_000, 6_500]);
  });

  it("rien de sûr à garder (rattrapage pas fini) : la fenêtre ne compte pas, le suivant écrit tout de suite", () => {
    const { h, avancer } = horloge();
    let pret = false;
    const ecrits: number[] = [];
    const c = cadenceEtat(() => (pret ? (ecrits.push(h.maintenant()), true) : false), 1_000, h);
    c.demander();
    avancer(100);
    pret = true;
    c.demander(); // fin du rattrapage : écrit sans attendre
    expect(ecrits).toEqual([100]);
  });

  it("maintenant (page cachée) écrit sans attendre et annule l'écriture prévue ; arrêtée, plus rien", () => {
    const { h, avancer, enAttente } = horloge();
    const ecrits: number[] = [];
    const c = cadenceEtat(() => (ecrits.push(h.maintenant()), true), 1_000, h);
    c.demander();
    avancer(100);
    c.demander();
    c.maintenant();
    expect(ecrits).toEqual([0, 100]);
    expect(enAttente()).toBe(0);
    c.demander();
    c.arreter();
    expect(enAttente()).toBe(0);
    avancer(5_000);
    c.demander();
    c.maintenant();
    expect(ecrits).toEqual([0, 100]);
  });
});
