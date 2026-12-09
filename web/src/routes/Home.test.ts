// @vitest-environment happy-dom
import { GO_PAR_JOUR, MAX_OPENS, PAID, PW_TRIES, PW_TRIES_TOTAL, TTL_HOURS } from "../limits";
import { formatDuration } from "../i18n/format";
import { createRawSnippet, flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../i18n/i18n.svelte";
import Home from "./Home.svelte";

let c: Record<string, unknown> | null = null;
function show(props: Record<string, unknown> = {}) {
  c = mount(Home as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
}

beforeEach(() => setLang("fr"));
/** Nom lu par les lecteurs d'écran : le texte hors des parties aria-hidden (K8). */
function title(h1: Element): string {
  const c = h1.cloneNode(true) as Element;
  c.querySelectorAll('[aria-hidden="true"]').forEach((e) => e.remove());
  return c.textContent!.trim();
}
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  document.body.innerHTML = "";
});

describe("Home (UI §9.1)", () => {
  it("lot 2 : chiffres clés et vie d'un lien lus dans limits.ts, aucun nom d'algorithme ; lien en deux, ce que voit le serveur ; vérification", () => {
    show();
    const n = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
    // Plus de bande de chiffres clés : chaque chiffre n'est dit qu'une fois (offres, vie d'un lien).
    expect(document.querySelector(".stats")).toBeNull();
    expect(document.body.textContent).not.toMatch(/AES|GCM|ne voit rien/u);
    const rules = n(document.querySelector(".life .rules")!.textContent);
    for (const h of TTL_HOURS) expect(rules).toContain(n(formatDuration(h * 3600, "fr")));
    expect(rules).toContain(`à ${MAX_OPENS}.`);
    // Le compte à rebours part dès que le lien est prêt (retour du propriétaire, 2 décembre).
    expect(rules).toContain("Le compte à rebours démarre dès que le lien est prêt.");
    expect(n(document.querySelector(".life .ends")!.textContent)).toMatch(/^Lien prêt/);
    // Campagne d'essais, n° 22 : 50 essais faux au total suppriment le partage ; 5 bloquent une connexion.
    expect(rules).toContain(`après ${PW_TRIES_TOTAL} mots de passe faux au total`);
    expect(rules).toContain(`se trompe ${PW_TRIES} fois est bloquée`);
    // Après la dernière ouverture, le contenu reste jusqu'à l'échéance (pages « Confidentialité ») :
    // jamais « effacé après l'ouverture ».
    expect(rules).toContain("Le contenu chiffré reste jusqu'à l'échéance");
    // Schéma : décoratif rangée par rangée, sauf le choix du nombre d'ouvertures (vrais boutons).
    expect(document.querySelector(".life .track")!.getAttribute("aria-hidden")).toBeNull();
    const ops = [...document.querySelectorAll<HTMLButtonElement>(".life [data-ouvertures] button")];
    expect(ops.map((b) => b.textContent)).toEqual(Array.from({ length: MAX_OPENS }, (_, i) => String(i + 1)));
    expect(ops.map((b) => b.getAttribute("aria-pressed"))).toEqual(Array.from({ length: MAX_OPENS }, () => "false"));
    expect(ops.every((b) => !b.closest("[aria-hidden]"))).toBe(true);
    expect([...document.querySelectorAll(".sees .sv-col li")].map((l) => l.textContent)).toEqual([
      "des données chiffrées", "leur taille approximative", "l'échéance, au quart d'heure près", "les ouvertures et les essais restants",
      "votre adresse IP", "l'heure des envois et des ouvertures",
      "le contenu", "les noms des fichiers", "le mot de passe", "la clé",
    ]);
    const links = [...document.querySelectorAll(".tcards a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://github.com/Skoow/shhgone", "/verify"]);
    expect(links[0]!.getAttribute("rel")).toBe("noopener noreferrer");
    // Mini-schémas de « Comment ça marche » : animés en CSS seulement, aucun SMIL.
    expect(document.querySelectorAll("#comment animate, #comment animateTransform")).toHaveLength(0);
  });

  it("accueil : sur-titre, titre, phrase, deux boutons, méta, infographie, composeur, sections", () => {
    show();
    const h1 = document.querySelector("h1")!;
    expect(title(h1)).toBe("Un lien chiffré, puis ça s'efface.");
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    expect(h1.getAttribute("tabindex")).toBe("-1");
    expect(h1.classList.contains("compact")).toBe(false);
    // Plus de sur-titre. Cadre d'envoi (« Le chiffré ») :
    // « Choisir des fichiers », puis Photo ou vidéo, Vocal, Salon.
    expect(document.querySelector("[data-eyebrow]")).toBeNull();
    expect(document.querySelector("[data-ctas] [data-pick]")).not.toBeNull();
    expect([...document.querySelectorAll("[data-ctas] [data-make]")].map((b) => b.getAttribute("data-make"))).toEqual(["media", "vocal", "room"]);
    expect(document.querySelectorAll("[data-ctas] button")).toHaveLength(4);
    expect(document.querySelector("[data-room]")).toBeNull();
    expect(document.querySelector("[data-more]")).toBeNull();
    // Phrase : les fonctions moins visibles mises en avant.
    const lede = document.querySelector("[data-lede]")!;
    expect(lede.textContent).toMatch(/^Vos fichiers, mais aussi des messages vocaux, des notes et bientôt un salon de discussion\u202f: /);
    expect([...lede.querySelectorAll("b.hl")].map((b) => b.textContent)).toEqual(["messages vocaux", "notes", "salon de discussion"]);
    const pick = document.querySelector<HTMLButtonElement>("[data-pick]")!;
    expect(pick.textContent!.trim()).toBe("Choisir des fichiers");
    expect(pick.querySelector("svg")).not.toBeNull();
    expect(document.querySelector("[data-ctas] .bx-s")!.textContent).toMatch(/^200\séléments · 2\sGo au total$/);
    expect(document.querySelector('[data-make="room"]')!.textContent).toContain("bientôt");
    const meta = [...document.querySelectorAll("[data-meta] li")].map((l) => l.textContent!.trim());
    expect(meta).toEqual(["Gratuit", "Partage sans compte", "Effacement automatique"]);
    expect(document.querySelector("[data-demo]")).not.toBeNull();
    const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.trim() === "Tous les détails de sécurité")!;
    expect(a.getAttribute("href")).toBe("/security");
    expect([...document.querySelectorAll("a")].some((x) => x.getAttribute("href")?.includes("#"))).toBe(false);
    // Sections sous le pli, chacune titrée.
    const h2 = [...document.querySelectorAll("h2")].map((h) => h.textContent!.trim());
    expect(h2).toEqual([
      "Comment ça marche",
      "La vie d'un lien",
      "Ce qui reste hors de notre portée",
      "Vous n'avez pas à nous croire sur parole.",
      "Offres",
      "Vos questions",
    ]);
    // « Comment ça marche » : l'infographie seule (sept étapes), titrée par le h2 de la section ;
    // plus de frise en quatre étapes qui disait la même chose.
    expect(document.querySelector("[data-how-card]")).toBeNull();
    expect(document.querySelector(".hero [data-demo]")).toBeNull();
    expect(document.querySelector("#comment [data-demo]")!.getAttribute("aria-labelledby")).toBe("how-title");
    const priv = [...document.querySelectorAll("[data-priv-card]")];
    expect(priv).toHaveLength(3);
    expect(priv.map((c) => c.querySelector("h3")!.textContent!.trim())).toEqual(["Aucune identité demandée", "Fichiers nettoyés", "Salon éphémère"]);
    // Salon : avec une personne ou à plusieurs (retour du propriétaire, 2 décembre).
    expect(priv[2]!.querySelector("p")!.textContent).toMatch(/avec une personne ou à plusieurs/);
    // « Comment ça marche » : titre centré au-dessus de l'infographie, à toutes les largeurs.
    expect(document.querySelector("#comment > .head")!.classList.contains("centre")).toBe(true);
    // Questions : seulement ce qui n'est dit nulle part ailleurs sur la page.
    expect([...document.querySelectorAll("#faq details")].map((d) => d.id)).toEqual(["faq-lost", "faq-copy", "faq-liste"]); // sans __COMPTES__ (tests) : pas la question du compte
    expect(document.getElementById("serveur")!.querySelector("h2")!.id).toBe("priv-title");
    for (const c of [...document.querySelectorAll("[data-priv-card]")]) expect(c.querySelector(".tile-ic svg")).not.toBeNull();

    // Le lien en deux : l'adresse au serveur,
    // la clé après le « # » dans le navigateur ; un exemple, jamais une vraie clé.
    expect(document.querySelector("[data-key-note] figcaption")!.textContent).toMatch(/^La clé du lien est après le «\s#\s»/);
    expect([...document.querySelectorAll("[data-offer]")].map((o) => o.getAttribute("data-offer"))).toEqual(["free", "plus", "pro"]);
    // Prix prévu et sens de chaque chiffre dans les cartes (lus dans PAID).
    const card = (x: string) => document.querySelector(`[data-offer="${x}"]`)!;
    const norm = (s: string | null | undefined) => (s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
    expect(norm(card("free").querySelector("[data-price]")!.textContent)).toBe("0 € sans compte"); // « Gratuit » une seule fois par carte (8 décembre)
    expect(norm(card("plus").querySelector("[data-price]")!.textContent)).toBe(`${PAID.plus.month} € pour 1 mois ou ${PAID.plus.year} € pour 1 an`);
    // D42-104 : prix en tête, puis les lignes (taille, durée, volume, salons ouverts, appels) ; durée
    // d'un salon par offre ajoutée le 6 décembre (décision du propriétaire).
    expect([...card("pro").querySelectorAll(".dk")].map((d) => d.textContent)).toEqual(["Taille d'un partage", "Durée d'un partage", "Envois par jour", "Salons", "Durée d'un salon", "Appels"]);
    // Volume : Go par mois pour les offres payantes (D42-81), Go par jour en gratuit (D42-104).
    expect(norm(card("pro").querySelectorAll(".dv")[2]!.textContent)).toBe(`${PAID.pro.goMois / 10} Go au total, ${PAID.pro.goMois} Go par mois`);
    expect(norm(card("plus").querySelectorAll(".dv")[2]!.textContent)).toBe(`${PAID.plus.goMois / 10} Go au total, ${PAID.plus.goMois} Go par mois`);
    expect(norm(card("free").querySelectorAll(".dv")[2]!.textContent)).toBe(`${GO_PAR_JOUR} Go au total`);
    expect(["free", "plus", "pro"].map((x) => norm(card(x).querySelectorAll(".dv")[3]!.textContent))).toEqual(["1 salon créé par jour", "Illimité", "Illimité"]); // D42-109 : rejoindre sans limite
    // Durée d'un salon par offre (décision du propriétaire du 6 décembre).
    expect(["free", "plus", "pro"].map((x) => norm(card(x).querySelectorAll(".dv")[4]!.textContent))).toEqual(["24 h", "3 jours", "7 jours"]);
    expect(card("pro").textContent).not.toMatch(/ouverture/iu);
    // Appels (D42-66, D42-91) : 2 min par salon en gratuit (APPELS-6) ; sans limite de durée avec
    // Plus et Pro (D42-111 : plafond anti-abus seulement, jamais affiché).
    expect(norm(card("free").querySelector("[data-calls] .dv")!.textContent)).toBe("2 min");
    // Ce qui est le même pour tous : une phrase sous les cartes.
    expect(norm(document.querySelector("[data-offers-all]")!.textContent)).toBe("Pour tous : chiffrement de bout en bout, 10 ouvertures et 200 éléments par partage, salons de 20 places, rejoindre un salon sans limite.");
    // Espace des fichiers envoyés dans les salons (décision du propriétaire du 6 décembre).
    expect(norm(document.querySelector("[data-offers-pieces]")!.textContent)).toBe("Fichiers dans les salons : 2 Go (Gratuit), 6 Go (Plus), 10 Go (Pro) par compte, 2 Go au plus par salon. Messages et vocaux sans limite.");
    expect(["plus", "pro"].map((x) => norm(card(x).querySelector("[data-calls] .dv")!.textContent))).toEqual(["Illimité", "Illimité"]);
    expect(document.querySelectorAll("details[name=faq]")).toHaveLength(3);
    expect(document.querySelector('[data-slot="compose"]')).toBeNull(); // composeur : page d'envoi seulement
  });

  it("compact (page d'envoi) : plus le slogan de l'accueil, un h1 « Nouveau partage » pour les lecteurs d'écran (« Votre envoi » est le titre visible) ; phrase et schéma retirés", () => {
    show({ compact: true });
    const h1 = document.querySelector("h1")!;
    expect(h1.textContent).toBe("Nouveau partage");
    expect(h1.classList.contains("sr-only")).toBe(true);
    expect(h1.id).toBe("hero-title");
    // Assurances dites une seule fois, sous le héros de l'accueil (pas en mode compact ni dans le composeur).
    expect(document.querySelector("[data-assure]")).toBeNull();
    expect(document.querySelector("[data-demo]")).toBeNull();
    expect(document.querySelector("[data-pick]")).toBeNull();
    expect(document.querySelector("[data-eyebrow]")).toBeNull();
    expect(document.querySelector("a")).toBeNull();
  });

  it("le composeur fourni remplace l'emplacement réservé", () => {
    const children = createRawSnippet(() => ({ render: () => `<div id="composeur">c</div>` }));
    show({ children });
    expect(document.getElementById("composeur")).not.toBeNull();
    expect(document.querySelector('[data-slot="compose"] #composeur')).not.toBeNull();
  });

  it("titre (K1, K8) : phrase entière lisible, copie mot par mot cachée, respiration avant « puis »", () => {
    show();
    const h1 = document.querySelector("h1")!;
    expect(h1.querySelector(".sr-only")!.textContent).toBe("Un lien chiffré, puis ça s'efface.");
    const copy = h1.querySelector('[aria-hidden="true"]')!;
    const words = [...copy.querySelectorAll<HTMLElement>(".w")];
    expect(words.map((w) => w.textContent)).toEqual(["Un", "lien", "chiffré,", "puis", "ça", "s'efface."]);
    // Titre affiché d'emblée dans son état final : aucun délai d'entrée par mot.
    expect(words.map((w) => w.style.getPropertyValue("--d"))).toEqual(words.map(() => ""));
    // « plus rien. » (« La trame » ; « puis » reste plein) : chaque lettre a son rang, qui décale son
    // effacement en trame de points.
    const letters = [...copy.querySelectorAll<HTMLElement>(".l")];
    expect(letters.map((l) => l.textContent).join("")).toBe("ças'efface.");
    // Figé : « p » en trame serrée, « lus » blanc, « rie » menthe, « n. » qui s'envole.
    expect(letters.map((l) => [...l.classList].find((c) => /^s\d$/.test(c)))).toEqual(["s1", "s1", "s2", "s2", "s2", "s3", "s3", "s3", "s4", "s4", "s4"]);
  });

  it("plus d'entrée animée (accueil écrit au build, affiché avant le script)", () => {
    show();
    expect(document.querySelector(".home")!.classList.contains("reveal")).toBe(false);
  });


  it("« Choisir des fichiers » ouvre le sélecteur du composeur (onpick) ; Photo ou vidéo, Vocal, Salon appellent onmake ; plus de carte de dépôt sur l'accueil", () => {
    const onfiles = vi.fn();
    const onmake = vi.fn();
    const onpick = vi.fn();
    show({ onfiles, onmake, onpick });
    // Plus de sélecteur propre à l'accueil : le composeur tient le seul champ fichier.
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
    (document.querySelector("[data-pick]") as HTMLButtonElement).click();
    expect(onpick).toHaveBeenCalledTimes(1);
    for (const g of ["media", "vocal", "room"]) (document.querySelector(`[data-make="${g}"]`) as HTMLButtonElement).click();
    expect(onmake.mock.calls).toEqual([["media"], ["vocal"], ["room"]]);
    // Ni « Commencer », ni carte « Glissez vos fichiers ici » : doublons des deux boutons du héros.
    expect([...document.querySelectorAll("button")].some((b) => b.textContent!.trim().startsWith("Commencer"))).toBe(false);
    expect(document.querySelector('[data-slot="compose"]')).toBeNull();
    expect(onfiles).not.toHaveBeenCalled();
  });

  it("dépôt : les fichiers vont à onfiles, les dossiers sont remis à part (refusés, pas aplatis)", async () => {
    const onfiles = vi.fn();
    show({ onfiles });
    const a = new File(["a"], "a.txt");
    const dir = new File([], "Vacances");
    const items = [
      { kind: "file", getAsFile: () => a, webkitGetAsEntry: () => ({ isDirectory: false, name: "a.txt" }) },
      { kind: "file", getAsFile: () => null, webkitGetAsEntry: () => ({ isDirectory: true, name: dir.name }) },
    ];
    const e = new Event("drop", { bubbles: true, cancelable: true }) as unknown as DragEvent;
    Object.defineProperty(e, "dataTransfer", { value: { types: ["Files"], items, files: [] } });
    window.dispatchEvent(e as unknown as Event);
    await Promise.resolve();
    expect(e.defaultPrevented).toBe(true);
    expect(onfiles).toHaveBeenCalledWith([a], "depot", ["Vacances"]);
  });

  it("démo (GitHub Pages, hors d'Europe) : jamais « Europe », en français comme en anglais", () => {
    vi.stubEnv("MODE", "demo");
    try {
      show();
      expect(document.body.textContent).not.toMatch(/Europe/);
      if (c) void unmount(c);
      document.body.innerHTML = "";
      setLang("en");
      show();
      expect(document.body.textContent).not.toMatch(/Europe/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("anglais", () => {
    setLang("en");
    show();
    expect(title(document.querySelector("h1")!)).toBe("One encrypted link, then it's gone.");
    expect(document.querySelector("#hero-make")!.textContent).toBe("Or create something here");
    expect([...document.querySelectorAll("[data-lede] b.hl")].map((b) => b.textContent)).toEqual(["voice messages", "notes", "chat room"]);
    expect(document.querySelector("[data-pick]")!.textContent!.trim()).toBe("Choose files");
    expect([...document.querySelectorAll("[data-meta] li")].map((l) => l.textContent!.trim())).toEqual(["Free", "Share without an account", "Erased automatically"]);
  });
});
