// @vitest-environment happy-dom
// Saisie de la clé de récupération en huit cases : tapée d'un trait, collée n'importe où, corrigée sans rien perdre.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, test } from "vitest";
import ChampCle from "./ChampCle.svelte";

const CLE = "K7QF-3MWX-9RTB-H2VN-6PDZ-4CSE-R3PG-0EFT";
let app: ReturnType<typeof mount>;
const props = $state({ value: "" });
const cases = () => [...document.querySelectorAll("input")];
const lues = () => cases().map((c) => c.value);

function ouvrir(value = "") {
  props.value = value;
  app = mount(ChampCle, { target: document.body, props });
  flushSync();
}
function entrer(i: number, texte: string) {
  const c = cases()[i]!;
  c.focus();
  c.value = texte;
  c.setSelectionRange(texte.length, texte.length);
  c.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}
afterEach(() => unmount(app));

test("collée dans n'importe quelle case, avec ou sans tirets : les huit groupes", () => {
  ouvrir();
  entrer(3, CLE.replaceAll("-", " "));
  expect(lues()).toEqual(CLE.split("-"));
  entrer(0, CLE.replace("K", "B"));
  expect(lues().join("-")).toBe(CLE.replace("K", "B"));
});

test("tapée d'un trait : la case suivante prend le curseur ; effacer une case vide revient en arrière", () => {
  ouvrir();
  entrer(0, "K7QF");
  expect(document.activeElement).toBe(cases()[1]);
  cases()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(cases()[0]);
});

test("corriger un groupe ne touche pas les autres", () => {
  ouvrir(CLE);
  entrer(2, "9RTBA");
  expect(lues()).toEqual(CLE.split("-"));
  entrer(2, "9RT");
  expect(lues()).toEqual(["K7QF", "3MWX", "9RT", "H2VN", "6PDZ", "4CSE", "R3PG", "0EFT"]);
});
