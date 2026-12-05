// Note de vente faite sur l'appareil (conception du paiement §9.3, S4).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lignes, nomFichier, noteHtml, prix, reference, VENDEUR, type NoteDonnees } from "./note";

const d = (over: Partial<NoteDonnees> = {}): NoteDonnees => ({
  id: "Ab-c_DEFghij0123",
  offre: "plus",
  jours: 30,
  moyen: "crypto",
  cree: Date.parse("2026-11-20T10:00:00Z"),
  fin: "2026-12-20",
  maintenant: Date.parse("2026-11-20T10:05:00Z"),
  ...over,
});
const champ = (n: NoteDonnees, k: string) => lignes(n).vente.find(([c]) => c === k)?.[1];

describe("note de vente", () => {
  it("prix : ceux que le serveur facture (offres.go)", () => {
    const go = readFileSync(new URL("../../../server/internal/paiement/offres.go", import.meta.url), "utf8");
    expect(go).toContain(`{Nom: "plus", Libelle: "Shhgone Plus", Mois: ${prix("plus", 30)}, An: ${prix("plus", 365)},`);
    expect(go).toContain(`{Nom: "pro", Libelle: "Shhgone Pro", Mois: ${prix("pro", 30)}, An: ${prix("pro", 365)},`);
  });

  it("période, référence, mentions du vendeur à compléter ; aucun pays", () => {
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
    // D42-45 : ni « Pays déclaré », ni mention du pays du client ou du guichet unique.
    expect(JSON.stringify(lignes(n))).not.toMatch(/pays|OSS|guichet/i);
    expect(noteHtml(n)).not.toMatch(/pays|OSS|guichet/i);
    expect(lignes(n).vente.map(([k]) => k)).not.toContain("Numéro");
    expect(reference(n)).toBe("SG-20261120-ABCDEFGHIJ");
    expect(nomFichier(n)).toBe("note-de-vente-shhgone-2026-11-20.html");
    // D42-98 : vendeur désigné comme dans les mentions légales, sans emplacement.
    expect(lignes(n).vendeur).toEqual([VENDEUR, "Mentions légales : https://shhgone.com/legal"]);
    expect(noteHtml(n)).not.toMatch(/COMPL[ÉE]TER|\[/);
  });

  it("OFFRES-12 (campagne d'essais du 6 décembre) : premier jour du serveur imprimé tel quel ; toutes les dates au jour de Paris", () => {
    // Commande le 31 janvier 2027 à 23 h 30 à Paris, paiement confirmé le 1er février à 0 h 20 :
    // le serveur fait commencer le pass le 1er février, fin (exclue) le 1er mars.
    const a = d({ cree: Date.parse("2027-01-31T22:30:00Z"), maintenant: Date.parse("2027-01-31T23:20:00Z"), debut: "2027-02-01", fin: "2027-03-01" });
    expect(champ(a, "Période")).toBe("du 1 février 2027 au 28 février 2027 inclus");
    expect(champ(a, "Date de la commande")).toBe("31 janvier 2027");
    expect(champ(a, "Date de la note")).toBe("1 février 2027");
    expect(reference(a)).toBe("SG-20270131-ABCDEFGHIJ");
    expect(nomFichier(a)).toBe("note-de-vente-shhgone-2027-02-01.html");
    // Commande le 5 décembre 2026 à 0 h 30 à Paris (23 h 30 UTC le 4) : tout est daté du 5,
    // même sans `debut` (serveur plus ancien : quantième du jour de Paris de la commande).
    const b = d({ cree: Date.parse("2026-12-04T23:30:00Z"), maintenant: Date.parse("2026-12-04T23:35:00Z"), fin: "2027-01-05" });
    expect(champ(b, "Date de la commande")).toBe("5 décembre 2026");
    expect(champ(b, "Date de la note")).toBe("5 décembre 2026");
    expect(champ(b, "Période")).toBe("du 5 décembre 2026 au 4 janvier 2027 inclus");
    expect(reference(b)).toBe("SG-20261205-ABCDEFGHIJ");
    expect(champ({ ...b, debut: "2026-12-05" }, "Période")).toBe("du 5 décembre 2026 au 4 janvier 2027 inclus");
    // `debut` mal formé : ignoré.
    expect(champ({ ...b, debut: "5 décembre" }, "Période")).toBe("du 5 décembre 2026 au 4 janvier 2027 inclus");
  });

  it("franchise en base (D42-53) : prix sans TVA, mention de l'art. 293 B ; ni HT, ni TTC, ni taux, ni numéro de TVA", () => {
    for (const [offre, jours, attendu] of [
      ["plus", 30, "10,00 €"],
      ["plus", 365, "100,00 €"],
      ["pro", 30, "25,00 €"],
      ["pro", 365, "250,00 €"],
    ] as const) {
      const f = d({ offre, jours, fin: jours === 30 ? "2026-12-20" : "2027-11-20" });
      expect(champ(f, "Prix")).toBe(attendu);
      expect(champ(f, "Total")).toBe(attendu);
      expect(lignes(f).mentions[0]).toBe("TVA non applicable, art. 293 B du CGI.");
      // La seule mention de la TVA est celle de la franchise.
      const tout = JSON.stringify(lignes(f));
      expect(tout.match(/TVA/g)).toHaveLength(1);
      expect(tout).not.toMatch(/HT|TTC|intracommunautaire|%/);
      expect(lignes(f).vendeur.some((x) => x.includes("TVA"))).toBe(false);
      expect(noteHtml(f)).toContain("TVA non applicable, art. 293 B du CGI.");
    }
  });

  it("paiement unique en cryptomonnaie, par OxaPay (D42-54) ; aucune reconduction", () => {
    const c = d({});
    expect(champ(c, "Moyen de paiement")).toBe("cryptomonnaie, par OxaPay");
    expect(champ(c, "Désignation")).toBe("Shhgone Plus, 1 mois, paiement unique");
    expect(lignes(c).mentions).toContain("Paiement unique : aucune reconduction, rien n'est prélevé ensuite.");
  });

  it("D42-56 : exécution immédiate et renonciation confirmées (support durable), conditions de vente en texte ; ni prorata, ni micro-entreprise", () => {
    const m = lignes(d()).mentions;
    expect(m).toContain("Exécution immédiate demandée et renonciation expresse au droit de rétractation par le client.");
    expect(m).toContain("Conditions de vente : https://shhgone.com/terms");
    expect(m.filter((x) => /rétract|renonc/iu.test(x))).toEqual(["Exécution immédiate demandée et renonciation expresse au droit de rétractation par le client."]);
    expect(JSON.stringify(lignes(d()))).not.toMatch(/prorata|déjà écoulée|micro-entreprise|aucun remboursement/iu);
    expect(noteHtml(d())).toContain("Exécution immédiate demandée et renonciation expresse au droit de rétractation par le client.");
    expect(noteHtml(d())).not.toMatch(/micro-entreprise/iu);
    // Vendeur entrepreneur individuel, « EI » (C. com. R526-26).
    expect(VENDEUR).toMatch(/\(EI\)$/u);
    expect(noteHtml(d())).toContain("Conditions de vente : https://shhgone.com/terms");
  });

  it("HTML : autonome (rien d'externe, aucun script), valeurs échappées", () => {
    const h = noteHtml(d({ id: "<script>x" }));
    expect(h).not.toMatch(/<script|src=|href=|url\(|http-equiv/i);
    expect(noteHtml(d({ fin: "2026-12-20" })).match(/<[a-z0-9]+/g)!.every((t) => ["<html", "<head", "<meta", "<title", "<style", "<body", "<h1", "<p", "<br", "<table", "<tr", "<th", "<td", "<ul", "<li"].includes(t))).toBe(true);
    expect(h).toContain("Note de vente");
    expect(h).toContain("10,00 €");
    expect(h).toContain("SG-20261120-SCRIPTX");
  });
});
