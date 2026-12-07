// Refus de la limite générale des requêtes (429 {"error":"rate"}, décision du propriétaire du
// 7 décembre 2026) : un seul texte, en français et en anglais, qui dit ce qui bloque et quand ça
// repart, jamais « Trop de tentatives ».
import { afterEach, describe, expect, it } from "vitest";
import { _oublierDebit, attenteDebitS, CODE_DEBIT, estDebit, noterDebit } from "../debit";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";
import { setLang } from "../i18n/i18n.svelte";
import { texteDebit } from "./debit-texte";

afterEach(() => {
  _oublierDebit();
  setLang("fr");
});

describe("limite générale des requêtes (429 rate)", () => {
  it("code « rate », et seulement avec 429", () => {
    expect(CODE_DEBIT).toBe("rate");
    expect(estDebit(429, "rate")).toBe(true);
    expect(estDebit(429, "limit")).toBe(false);
    expect(estDebit(503, "rate")).toBe(false);
  });

  it("échéance : la plus tardive vue, 60 s sans Retry-After, au moins 1 s", () => {
    const t0 = 1_000_000;
    expect(attenteDebitS(t0)).toBe(1);
    noterDebit(42, t0);
    expect(attenteDebitS(t0)).toBe(42);
    noterDebit(10, t0);
    expect(attenteDebitS(t0)).toBe(42);
    expect(attenteDebitS(t0 + 41_500)).toBe(1);
    _oublierDebit();
    noterDebit(undefined, t0);
    expect(attenteDebitS(t0)).toBe(60);
    _oublierDebit();
    noterDebit(Number.NaN, t0);
    expect(attenteDebitS(t0)).toBe(60);
  });

  it("texte FR et EN, avec la durée, typographie de fr.ts", () => {
    setLang("fr");
    expect(texteDebit(60)).toBe("Trop de requêtes depuis votre connexion. Réessayez dans 1 min.");
    expect(texteDebit(30)).toBe("Trop de requêtes depuis votre connexion. Réessayez dans 30 s.");
    setLang("en");
    expect(texteDebit(60)).toBe("Too many requests from your connection. Try again in 1 min.");
  });

  it("sans délai donné : l'échéance notée", () => {
    noterDebit(45);
    expect(texteDebit()).toMatch(/^Trop de requêtes depuis votre connexion\. Réessayez dans 4[45] s\.$/u);
  });

  it("jamais « Trop de tentatives » pour ce refus", () => {
    expect(fr["err.rate"]).not.toMatch(/tentative/iu);
    expect(en["err.rate"]).not.toMatch(/attempt/iu);
  });
});
