// Barre de saisie du salon (demande du propriétaire du 6 décembre, comme une messagerie connue) :
// relecture de la source de Conversation.svelte. Le comportement dans un vrai navigateur
// (ordre affiché, menu au clavier, feuille du bas, choix de fichiers) est prouvé par
// ui-e2e/salon4.spec.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync(new URL("./Conversation.svelte", import.meta.url), "utf8");
const debut = src.indexOf('<div class="ligne">');
const ligne = src.slice(debut, src.indexOf("</section>", debut));

describe("barre de saisie du salon", () => {
  it("de gauche à droite : « + », champ (émojis dedans), appareil photo, micro ou Envoyer", () => {
    const pos = ["data-joindre-plus", '<div class="champ">', 'class="emo"', "data-joindre-camera", 'class="rond envoi"', "<Micro"].map((m) => ligne.indexOf(m));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    // Le bouton des émojis est dans le champ.
    expect(ligne.indexOf('class="emo"')).toBeLessThan(ligne.indexOf("</div>", ligne.indexOf('<div class="champ">')));
  });

  it("trois sélecteurs de fichiers, un seul chemin d'envoi (nettoyage et limites des pièces)", () => {
    const inputs = [...ligne.matchAll(/<input\b[^\n]*?type="file"[^\n]*?\/>/g)].map((m) => m[0]);
    expect(inputs).toHaveLength(3);
    const de = (n: string) => inputs.find((i) => i.includes(`data-joindre="${n}"`))!;
    expect(de("document")).toMatch(/\bmultiple\b/);
    expect(de("document")).not.toMatch(/accept=/);
    expect(de("galerie")).toContain('accept="image/*,video/*"');
    expect(de("galerie")).toMatch(/\bmultiple\b/);
    expect(de("camera")).toContain('accept="image/*,video/*"');
    expect(de("camera")).toContain('capture="environment"');
    for (const i of inputs) expect(i).toMatch(/onchange=\{\(\) => choisis\((joindre|galerie|camera)\)\}/);
    expect(src).toMatch(/function choisis\(i: HTMLInputElement \| undefined\): void \{[^}]*S\.envoyerFichiers\(l\)/);
  });

  it("appareil photo au téléphone seulement, caché pendant la frappe", () => {
    expect(ligne).toMatch(/\{#if tactile\}<input[^\n]*data-joindre="camera"/);
    expect(ligne).toMatch(/\{#if tactile && !envoiPossible\}\s*<button[^\n]*data-joindre-camera/);
  });

  it("« + » : deux choix seulement (Document, Photos et vidéos), au menu et dans la feuille", () => {
    const choix = [...src.matchAll(/data-joindre-choix="(\w+)"/g)].map((m) => m[1]);
    expect(choix).toEqual(["document", "galerie", "document", "galerie"]);
  });

  it("en-tête (maquette du 13 décembre) : icônes simples, vidéo puis appel vocal à l'écran", () => {
    expect(src.indexOf('aria-label={t("salon.appel.audio")}')).toBeLessThan(src.indexOf('aria-label={t("salon.appel.video")}'));
    expect(src).not.toContain('class="trait-appels"');
    expect(src).toMatch(/\.appels \{[^}]*flex-direction: row-reverse/);
  });
});
