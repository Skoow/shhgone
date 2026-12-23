// @vitest-environment happy-dom
// Écran de messagerie (conception du 9 décembre, §1) : ouvrir un salon de la liste confie son lien
// en mémoire (jamais dans l'adresse) ; l'entrée d'historique ne garde que l'identifiant local de
// l'entrée de la liste, pour que « Suivant » après « Précédent » rouvre le salon.
import { afterEach, describe, expect, it } from "vitest";
import { reprendreFragment } from "../../salon/liens";
import type { Partage } from "../../storage/partages";
import { brouillons, marquerEntree, noterApercu, apercus, purgerApercus, oublierApercus, sourdines, ouvrable, ouvrirSalon, prendreIdConfie, salonDeLEntree, salonOuvert } from "./ouvert.svelte";

const FRAG = "#c" + "c".repeat(43);
const salon = (x: Partial<Partage>): Partage => ({ id: "p1", sorte: "salon", invitation: "https://x.test/room" + FRAG, creeLe: 1, echeance: Date.now() + 3_600_000, nom: "Club" , ...x }) as Partage;

afterEach(() => {
  oublierApercus();
  reprendreFragment();
  prendreIdConfie();
  history.replaceState(null, "", "/rooms");
});

describe("ouvrir un salon de la liste", () => {
  it("créé avec son invitation, ou rejoint avec un retour : ouvrable ; rejoint sans retour : non", () => {
    expect(ouvrable(salon({}))).toBe(true);
    expect(ouvrable(salon({ sorte: "rejoint", retour: undefined }))).toBe(false);
    expect(ouvrable(salon({ sorte: "rejoint", retour: {} as Partage["retour"] }))).toBe(true);
    expect(ouvrable(salon({ invitation: "" }))).toBe(false);
  });

  it("le lien est confié en mémoire, l'adresse n'a ni « # » ni clé ; l'identifiant est lu une fois", () => {
    const n = salonOuvert.n;
    expect(ouvrirSalon(salon({}))).toBe(true);
    expect(location.pathname).toBe("/room");
    expect(location.hash).toBe("");
    expect(location.href).not.toContain("c".repeat(43));
    expect(salonOuvert).toMatchObject({ id: "p1", n: n + 1 });
    expect(reprendreFragment()).toBe(FRAG);
    expect(prendreIdConfie()).toBe("p1");
    expect(prendreIdConfie()).toBeNull();
  });

  it("Suivant : l'entrée d'historique garde l'identifiant (jamais le lien)", () => {
    history.pushState(null, "", "/room");
    expect(salonDeLEntree()).toBeNull();
    marquerEntree("p1");
    expect(salonDeLEntree()).toBe("p1");
    expect(JSON.stringify(history.state)).not.toContain("#");
    history.pushState(null, "", "/rooms");
    expect(salonDeLEntree()).toBeNull();
  });

  it("aperçu d'un message effacé ou retiré : il quitte la liste", () => {
    noterApercu("p1", { texte: "Lina : secret", ms: 5, nonLus: 0, finMs: 1000 });
    noterApercu("p2", { texte: "Noé : reste", ms: 5, nonLus: 0, finMs: null });
    purgerApercus(999);
    expect(apercus.p1?.texte).toBe("Lina : secret");
    purgerApercus(1000);
    expect(Object.keys(apercus)).toEqual(["p2"]);
    noterApercu("p2", null);
    expect(apercus.p2).toBeUndefined();
  });

  it("aperçus : en mémoire, oubliés quand la liste se ferme", () => {
    noterApercu("p1", { texte: "Lina : salut", ms: 5, nonLus: 2, finMs: null });
    expect(apercus.p1?.nonLus).toBe(2);
    salonOuvert.id = "p1";
    oublierApercus();
    expect(apercus.p1).toBeUndefined();
    expect(salonOuvert.id).toBeNull();
  });
});

describe("brouillon et son coupé (13 décembre)", () => {
  it("gardés en mémoire seulement, oubliés quand la liste se ferme", () => {
    brouillons.p1 = "À demain";
    sourdines.p1 = Date.now() + 3_600_000;
    const avant = JSON.stringify({ ...localStorage });
    expect(avant).not.toContain("À demain");
    oublierApercus();
    expect(brouillons.p1).toBeUndefined();
    expect(sourdines.p1).toBeUndefined();
  });
});
