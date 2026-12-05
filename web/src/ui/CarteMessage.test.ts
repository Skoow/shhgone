// @vitest-environment happy-dom
// Carte de message commune (demande du propriétaire du 4 décembre, point 24) : titre, une idée
// par ligne, boutons en bas ; les repères data-* des écrans restent sur la carte ; toutes les
// cartes de message du site passent par elle (plus de copie par page).
import { readFileSync } from "node:fs";
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fr } from "../i18n/fr";
import { en } from "../i18n/en";
import { setLang } from "../i18n/i18n.svelte";
import CarteMessage from "./CarteMessage.svelte";

let c: Record<string, unknown> | null = null;
const show = (props: Record<string, unknown>) => {
  c = mount(CarteMessage as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
};
const bouton = createRawSnippet(() => ({ render: () => "<button type=\"button\">Retour</button>" }));

beforeEach(() => setLang("fr"));
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

describe("CarteMessage", () => {
  it("titre (h1 par défaut), une ligne par idée, boutons après les lignes, repères gardés", () => {
    show({ titre: "Lien incomplet", lignes: ["Une idée.", "Une autre idée."], actions: bouton, "data-salon-message": "incomplet" });
    const carte = document.querySelector("section[data-carte-message]")!;
    expect(carte.getAttribute("data-salon-message")).toBe("incomplet");
    const h = carte.querySelector("h1")!;
    expect(h.textContent).toBe("Lien incomplet");
    expect(carte.getAttribute("aria-labelledby")).toBe(h.id);
    expect([...carte.querySelectorAll("p.ligne")].map((p) => p.textContent)).toEqual(["Une idée.", "Une autre idée."]);
    // Les boutons viennent toujours en dernier, dans leur rangée.
    expect(carte.lastElementChild?.classList.contains("act")).toBe(true);
    expect(carte.lastElementChild?.querySelector("button")?.textContent).toBe("Retour");
    // Taille du titre réglée par sa longueur (une ligne).
    expect(h.style.getPropertyValue("--n")).toBe("14");
  });

  it("niveau 2 dans un écran qui a déjà son h1 ; le focus va au titre à l'arrivée", () => {
    show({ titre: "Ce partage n'existe plus.", niveau: 2 });
    const h = document.querySelector("h2")!;
    expect(h.textContent).toBe("Ce partage n'existe plus.");
    expect(document.querySelector("h1")).toBeNull();
    expect(document.activeElement).toBe(h);
  });

  it("sans lignes ni boutons : ni corps vide ni rangée vide", () => {
    show({ titre: "Connexion réussie" });
    expect(document.querySelector(".corps")).toBeNull();
    expect(document.querySelector(".act")).toBeNull();
  });
});

describe("toutes les cartes de message passent par CarteMessage", () => {
  const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  it.each([
    "../routes/ErrorPage.svelte",
    "../routes/Invalid.svelte",
    "../routes/Ended.svelte",
    "../routes/Manage.svelte",
    "./GoneScreen.svelte",
    "../routes/compte/Supprimer.svelte",
    "../routes/compte/Connexion.svelte",
    "../routes/compte/Inscription.svelte",
    "../routes/salon/Salon.svelte",
    "../routes/salon/Termine.svelte",
    "../routes/salon/Pret.svelte",
  ])("%s", (p) => {
    expect(src(p)).toMatch(/import CarteMessage from "[./]+(ui\/)?CarteMessage\.svelte";/u);
  });
  it("l'ancienne page d'état (StatusPage) n'existe plus", () => {
    expect(() => src("./StatusPage.svelte")).toThrow();
  });
});

describe("« Lien incomplet » du salon : une idée par ligne (4 décembre)", () => {
  it("français", () => {
    expect(fr["salon.join.empty.body"]).toBe("Ouvrez le lien d'invitation complet que l'on vous a envoyé.");
    expect(fr["salon.join.empty.body2"]).toBe("Déjà entré dans ce salon ? Rouvrez son lien d'invitation et redonnez le mot de passe : votre place est gardée sur ce navigateur.");
  });
  it("anglais", () => {
    expect(en["salon.join.empty.body"]).toBe("Open the full invitation link you were sent.");
    expect(en["salon.join.empty.body2"]).toBe("Already in this room? Open its invitation link again and re-enter the password: your seat is kept in this browser.");
  });
});
