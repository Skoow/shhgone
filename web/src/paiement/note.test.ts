// Note de vente faite sur l'appareil (conception du paiement §9.3, S4).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lignes, nomFichier, noteHtml, prixTTC, reference, ventiler, VENDEUR, type NoteDonnees } from "./note";

const FRANCE = { regime: "france" as const, taux: 2000 };
const d = (over: Partial<NoteDonnees> = {}): NoteDonnees => ({
  id: "Ab-c_DEFghij0123",
  offre: "plus",
  jours: 30,
  moyen: "crypto",
  cree: Date.parse("2026-11-20T10:00:00Z"),
  fin: "2026-12-20",
  tva: FRANCE,
  maintenant: Date.parse("2026-11-20T10:05:00Z"),
  ...over,
});
const champ = (n: NoteDonnees, k: string) => lignes(n).vente.find(([c]) => c === k || c.startsWith(k + " "))?.[1];

describe("note de vente", () => {
  it("ventilation : les mêmes valeurs que le serveur (offres_test.go, TestVentiler)", () => {
    expect(ventiler(700, 2000)).toEqual({ ht: 583, tva: 117 });
    expect(ventiler(7000, 2000)).toEqual({ ht: 5833, tva: 1167 });
    expect(ventiler(2000, 2000)).toEqual({ ht: 1667, tva: 333 });
    expect(ventiler(20000, 2000)).toEqual({ ht: 16667, tva: 3333 });
    expect(ventiler(700, 0)).toEqual({ ht: 700, tva: 0 });
    const go = readFileSync(new URL("../../../server/internal/paiement/offres_test.go", import.meta.url), "utf8");
    // Table du serveur (D42-45) : {régime, TTC, HT, TVA}, un seul taux par régime (france : 2000).
    for (const ttc of [700, 7000, 2000, 20000]) {
      const v = ventiler(ttc, 2000);
      expect(go).toContain(`{France, ${ttc}, ${v.ht}, ${v.tva}}`);
    }
    expect(go).toContain("{Franchise, 700, 700, 0}");
  });

  it("prix : ceux que le serveur facture (offres.go)", () => {
    const go = readFileSync(new URL("../../../server/internal/paiement/offres.go", import.meta.url), "utf8");
    expect(go).toContain(`{Nom: "plus", Libelle: "Shhgone Plus", Mois: ${prixTTC("plus", 30)}, An: ${prixTTC("plus", 365)},`);
    expect(go).toContain(`{Nom: "pro", Libelle: "Shhgone Pro", Mois: ${prixTTC("pro", 30)}, An: ${prixTTC("pro", 365)},`);
  });

  it("France : TVA française au taux reçu (20 %), période, référence, mentions du vendeur à compléter ; aucun pays", () => {
    const n = d();
    expect(champ(n, "Désignation")).toBe("Shhgone Plus, 1 mois, paiement unique");
    expect(champ(d({ jours: 365, fin: "2027-11-20" }), "Désignation")).toBe("Shhgone Plus, 1 an, paiement unique");
    expect(lignes(n).mentions).toContain("Paiement unique : aucune reconduction, rien n'est prélevé ensuite.");
    expect(champ(n, "Période")).toBe("du 20 novembre 2026 au 19 décembre 2026 inclus");
    // De date à date (D42-43) : pris le 31 janvier, le mois finit le 28 février, puis le 31 mars.
    const cree = Date.UTC(2027, 0, 31, 10);
    expect(champ(d({ cree, fin: "2027-02-28" }), "Période")).toBe("du 31 janvier 2027 au 27 février 2027 inclus");
    expect(champ(d({ cree, fin: "2027-03-31" }), "Période")).toBe("du 28 février 2027 au 30 mars 2027 inclus");
    expect(champ(d({ cree, fin: "2028-01-31", jours: 365 }), "Période")).toBe("du 31 janvier 2027 au 30 janvier 2028 inclus");
    expect(champ(n, "Prix unitaire HT")).toBe("5,83 €");
    expect(champ(n, "TVA")).toBe("1,17 €");
    expect(lignes(n).vente.some(([k]) => k === "TVA (20 %)")).toBe(true);
    // D42-45 : ni « Pays déclaré », ni mention du pays du client ou du guichet unique.
    expect(JSON.stringify(lignes(n))).not.toMatch(/pays|OSS|guichet/i);
    expect(noteHtml(n)).not.toMatch(/pays|OSS|guichet/i);
    expect(champ(n, "Total TTC")).toBe("7,00 €");
    expect(champ(n, "Numéro")).toBe(VENDEUR.numero);
    expect(reference(n)).toBe("SG-20261120-ABCDEFGHIJ");
    expect(nomFichier(n)).toBe("note-de-vente-shhgone-2026-11-20.html");
    expect(lignes(n).vendeur).toEqual([VENDEUR.nom, VENDEUR.adresse, `SIREN : ${VENDEUR.siren}`, `TVA intracommunautaire : ${VENDEUR.tva}`]);
    expect(lignes(n).mentions[0]).toBe("TVA française.");
    for (const v of Object.values(VENDEUR)) expect(v.startsWith("[À COMPLÉTER")).toBe(true);
  });

  it("franchise : aucune TVA, mention de l'art. 293 B, pas de numéro de TVA, aucun pays", () => {
    const f = d({ tva: { regime: "franchise", taux: 0 }, offre: "pro", jours: 365 });
    expect(champ(f, "Prix HT")).toBe("200,00 €");
    expect(champ(f, "TVA")).toBe("0,00 €");
    expect(lignes(f).mentions[0]).toBe("TVA non applicable, art. 293 B du CGI.");
    expect(lignes(f).vendeur.some((x) => x.includes("TVA"))).toBe(false);
    expect(champ(f, "Moyen de paiement")).toBe("cryptomonnaie (NOWPayments)");
    expect(champ(f, "Total TTC")).toBe("200,00 €");
    expect(champ(f, "Pays déclaré")).toBeUndefined();
    expect(JSON.stringify(lignes(f))).not.toMatch(/pays|OSS|guichet/i);
  });

  it("pass payé par un moyen retiré (D42-44) : la note dit ce moyen, sans rien affirmer de sa reconduction", () => {
    const c = d({ moyen: "carte" });
    expect(champ(c, "Moyen de paiement")).toBe("carte bancaire");
    expect(champ(c, "Désignation")).toBe("Shhgone Plus, 1 mois");
    expect(lignes(c).mentions.some((m) => m.includes("Paiement unique"))).toBe(false);
    expect(champ(d({ moyen: "paypal" }), "Moyen de paiement")).toBe("PayPal");
  });

  it("régime OSS (plus vendu par le serveur) : TVA à compléter, jamais un taux inventé, aucun pays", () => {
    const n = d({ tva: { regime: "oss", taux: 0 } });
    expect(champ(n, "Prix HT")).toContain("[À COMPLÉTER");
    expect(champ(n, "TVA")).toContain("[À COMPLÉTER");
    expect(champ(n, "Total TTC")).toBe("7,00 €");
    expect(lignes(n).mentions[0]).toBe("TVA : [À COMPLÉTER].");
    expect(JSON.stringify(lignes(n))).not.toMatch(/pays|OSS|guichet/i);
  });

  it("HTML : autonome (rien d'externe, aucun script), valeurs échappées", () => {
    const h = noteHtml(d({ id: "<script>x" }));
    expect(h).not.toMatch(/<script|src=|href=|url\(|http-equiv/i);
    expect(noteHtml(d({ fin: "2026-12-20" })).match(/<[a-z0-9]+/g)!.every((t) => ["<html", "<head", "<meta", "<title", "<style", "<body", "<h1", "<p", "<br", "<table", "<tr", "<th", "<td", "<ul", "<li"].includes(t))).toBe(true);
    expect(h).toContain("Note de vente");
    expect(h).toContain("5,83 €");
    expect(h).toContain("SG-20261120-SCRIPTX");
  });
});
