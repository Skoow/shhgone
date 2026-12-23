// @vitest-environment happy-dom
// « Lien prêt » : les garde-fous (avertissement à la fermeture, confirmation de « Nouveau
// partage », confirmation du Retour et des menus) ne servent qu'à ne pas perdre le lien et le
// mot de passe avant de les avoir copiés. Ils tombent dès que les deux l'ont été (copie de chacun ;
// « Envoyer vers une app » ne porte que le lien : plus de copie groupée, campagne d'essais, n° 19) ;
// une copie refusée ou un partage annulé ne comptent pas. Rien n'est stocké.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import { NOTHING_COPIED, confirmLeave, noteCopy, secured, warnOnUnload } from "./ready-copies";

describe("ready-copies : logique", () => {
  it("rien de copié : avertissement et confirmation", () => {
    expect(secured(NOTHING_COPIED)).toBe(false);
    expect(warnOnUnload(NOTHING_COPIED, false)).toBe(true);
    expect(confirmLeave(NOTHING_COPIED)).toBe(true);
  });
  it("le lien seul, ou le mot de passe seul : toujours avertissement et confirmation", () => {
    for (const c of [noteCopy(NOTHING_COPIED, "link"), noteCopy(NOTHING_COPIED, "password")]) {
      expect(secured(c)).toBe(false);
      expect(warnOnUnload(c, false)).toBe(true);
      expect(confirmLeave(c)).toBe(true);
    }
    expect(noteCopy(NOTHING_COPIED, "link")).toEqual({ link: true, password: false, manage: false });
    expect(noteCopy(NOTHING_COPIED, "password")).toEqual({ link: false, password: true, manage: false });
  });
  it("les deux, gestion gardée : plus rien ; une copie ne s'oublie pas", () => {
    const kept = noteCopy(NOTHING_COPIED, "manage");
    const both = noteCopy(noteCopy(kept, "password"), "link");
    for (const c of [both, noteCopy(both, "link"), noteCopy(both, "password")]) {
      expect(c).toEqual({ link: true, password: true, manage: true });
      expect(warnOnUnload(c, false)).toBe(false);
      expect(confirmLeave(c)).toBe(false);
    }
  });
  // D42-30 : la gestion gardée dans « Partages » compte ; sans elle (stockage refusé), le
  // lien de gestion est à copier comme le lien et le mot de passe.
  it("lien et mot de passe copiés, gestion ni gardée ni copiée : toujours avertissement et confirmation", () => {
    const c = noteCopy(noteCopy(NOTHING_COPIED, "link"), "password");
    expect(c).toEqual({ link: true, password: true, manage: false });
    expect(secured(c)).toBe(false);
    expect(warnOnUnload(c, false)).toBe(true);
    expect(confirmLeave(c)).toBe(true);
    expect(secured(noteCopy(c, "manage"))).toBe(true);
  });
  it("fini (Nouveau partage, Supprimer) : plus d'avertissement, même sans copie", () => {
    expect(warnOnUnload(NOTHING_COPIED, true)).toBe(false);
  });
});

// ---------- Composant ----------
let svelte: typeof import("svelte");
let Ready: unknown;
let clip: "copied" | "manual";
let shared: "shared" | "cancelled";
const copies: string[] = [];
/** Textes donnés à la feuille de partage native. */
const natifs: string[] = [];
const mounted: Record<string, unknown>[] = [];
const LINK = "https://x.example/s#" + "k".repeat(43);
const PW = "Abcdef-1234";
const props = (over: Record<string, unknown> = {}) => ({
  result: { link: LINK, manage: "https://x.example/s#m" + "m".repeat(43), expiresInS: 3600, password: PW },
  summary: "1 élément",
  maxOpens: 1,
  itemsCount: 1,
  sizeBytes: 10,
  ondone: () => undefined,
  onforget: () => undefined,
  onnew: () => undefined,
  ...over,
});
const settle = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
  svelte.flushSync();
};
const show = async (p = props()) => {
  mounted.push(svelte.mount(Ready as never, { target: document.body, props: p }) as Record<string, unknown>);
  await settle();
};
const armed = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
const button = (re: RegExp, root: ParentNode = document) => [...root.querySelectorAll("button")].find((b) => re.test((b.textContent ?? "").replace(/\s+/g, " ").trim()))!;
// Plus de bouton de copie dans les champs du ticket (« sansCopie », 12 décembre, 9f9f34c3) : la copie
// passe par les boutons sous les valeurs (« Copier le lien », « Copier le mot de passe »).
const copyIn = (cls: "lien" | "mdp") => button(cls === "lien" ? /^Copier le lien$/ : /^Copier le mot de passe$/, document.querySelector(".ready .send")!);
const marks = () => [...document.querySelectorAll(".ticket [data-ready-copied]")].map((m) => m.closest(".cell")!.classList.contains("lien") ? "lien" : "mdp");
const click = async (b: HTMLButtonElement) => {
  b.click();
  await settle();
};
/** « Nouveau partage » : confirmation demandée (InlineConfirm) ou départ direct. */
const newShare = () => button(/^Nouveau partage/, document.querySelector(".ready .done")!);

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", fakeIndexedDB());
  clip = "copied";
  shared = "shared";
  copies.length = 0;
  natifs.length = 0;
  vi.doMock("../ui/clipboard", () => ({
    copyText: async (s: string) => {
      if (clip === "copied") copies.push(s);
      return clip;
    },
  }));
  vi.doMock("../ui/native", async (orig) => ({ ...(await orig<typeof import("../ui/native")>()), canShareLink: () => true, shareText: async (x: string) => (natifs.push(x), shared) }));
  svelte = await import("svelte");
  (await import("../i18n/i18n.svelte")).setLang("fr");
  Ready = (await import("./Ready.svelte")).default;
  // Sans compte (D42-73) : la liste vit dans l'onglet.
  sessionStorage.clear();
  await (await import("../storage/partages.svelte")).passerSansCompte();
});
afterEach(() => {
  while (mounted.length) void svelte.unmount(mounted.pop()!);
  document.body.innerHTML = "";
  vi.doUnmock("../ui/clipboard");
  vi.doUnmock("../ui/native");
  vi.unstubAllGlobals();
});

describe("Lien prêt : copié ou non", () => {
  it("page laissée ouverte : la durée restante suit l'heure, puis « Terminé »", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      await show(props({ result: { ...props().result, expiresInS: 7200 } }));
      const reste = () => document.querySelector("[data-ready-left]")!.textContent!.replace(/\s/g, " ");
      expect(reste()).toContain("Actif encore 2 h");
      vi.advanceTimersByTime(3600_000);
      await settle();
      expect(reste()).toContain("Actif encore 1 h");
      vi.advanceTimersByTime(3600_000);
      await settle();
      expect(reste()).toMatch(/^Terminé le/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("à l'arrivée : plus de phrase au-dessus des boutons, « Copier » avant « Partager », mot de passe masqué, temps restant ; avertissement armé, aucune coche ; « Nouveau partage » discret", async () => {
    await show();
    expect(document.querySelector("[data-ready-works]")).toBeNull();
    const send = [...document.querySelectorAll(".send .btn")].map((b) => b.textContent!.trim());
    expect(send).toEqual(["Copier le lien", "Copier le mot de passe", "Partager"]);
    expect(document.querySelector("[data-ready-advice]")!.textContent).toContain("Envoyez le mot de passe par un autre moyen que le lien");
    expect(document.querySelector("[data-masked]")).not.toBeNull(); // mot de passe masqué à l'arrivée (l'œil l'affiche)
    // Échéance en haut, à côté de « Lien prêt » (12 décembre) : « Actif encore 1 h · jusqu'au … ».
    expect(document.querySelector("[data-ready-left]")!.textContent).toMatch(/^Actif encore \d+\u202f(h|min) · jusqu\u2019au .+$/u);
    // Les champs du ticket n'ont plus leur propre bouton « Copier » (un seul endroit pour copier).
    expect(document.querySelector(".ticket .lien button, .ticket .mdp button[aria-label^='Copi']")).toBeNull();
    expect(armed()).toBe(true);
    expect(marks()).toEqual([]);
    expect(newShare().className).toMatch(/\bghost\b/);
    expect(document.querySelector(".ready .done .btn.primary")).toBeNull();
  });

  it("le lien seul : sa coche ; toujours l'avertissement et la confirmation (texte clair, « Continuer »)", async () => {
    const ondone = vi.fn();
    await show(props({ ondone }));
    await click(copyIn("lien"));
    expect(copies).toEqual([LINK]);
    expect(marks()).toEqual(["lien"]);
    expect(armed()).toBe(true);
    await click(newShare());
    expect(ondone).not.toHaveBeenCalled();
    // Campagne d'essais, n° 20 : le lien se retrouve dans Partages ; le mot de passe, jamais.
    expect(document.body.textContent).toContain("Vous n'avez pas encore copié le mot de passe. Le mot de passe ne pourra plus être affiché. Continuer\u202f?");
    await click(button(/^Continuer$/));
    expect(ondone).toHaveBeenCalledTimes(1);
    expect(armed()).toBe(false);
  });

  it("le lien puis le mot de passe : deux coches, plus d'avertissement, « Nouveau partage » sans confirmation ; onsecured une fois", async () => {
    const ondone = vi.fn();
    const onsecured = vi.fn();
    await show(props({ ondone, onsecured }));
    await click(copyIn("lien"));
    await click(copyIn("mdp"));
    expect(copies).toEqual([LINK, PW]);
    expect(marks()).toEqual(["lien", "mdp"]);
    expect(armed()).toBe(false);
    expect(onsecured).toHaveBeenCalledTimes(1);
    await click(copyIn("lien"));
    expect(onsecured).toHaveBeenCalledTimes(1);
    await click(newShare());
    expect(ondone).toHaveBeenCalledTimes(1);
  });

  it("deux boutons séparés (campagne d'essais, n° 19) : « Copier le lien », puis « Copier le mot de passe », jamais ensemble", async () => {
    const onsecured = vi.fn();
    await show(props({ onsecured }));
    expect(button(/^Copier le lien et le mot de passe$/)).toBeUndefined();
    await click(button(/^Copier le lien$/, document.querySelector(".ready .send")!));
    expect(onsecured).not.toHaveBeenCalled();
    await click(button(/^Copier le mot de passe$/, document.querySelector(".ready .send")!));
    expect(copies).toEqual([LINK, PW]);
    expect(marks()).toEqual(["lien", "mdp"]);
    expect(armed()).toBe(false);
    expect(onsecured).toHaveBeenCalledTimes(1);
  });

  it("« Envoyer vers une app » : le lien seul ; annulé ne compte pas ; réussi vaut pour le lien", async () => {
    await show();
    await click(button(/^Partager$/, document.querySelector(".ready .send")!));
    shared = "cancelled";
    await click(button(/^Envoyer vers une app$/));
    expect(marks()).toEqual([]);
    expect(armed()).toBe(true);
    shared = "shared";
    await click(button(/^Envoyer vers une app$/));
    expect(natifs).toEqual([LINK, LINK]);
    expect(marks()).toEqual(["lien"]);
    expect(armed()).toBe(true);
  });

  it("presse-papier refusé (copie à la main) : rien ne compte, on ne peut pas la constater", async () => {
    clip = "manual";
    await show();
    await click(copyIn("lien"));
    await click(copyIn("mdp"));
    await click(button(/^Copier le lien$/, document.querySelector(".ready .send")!));
    await click(button(/^Copier le mot de passe$/, document.querySelector(".ready .send")!));
    expect(marks()).toEqual([]);
    expect(armed()).toBe(true);
  });

  it("secrets oubliés (result à null, sortie confirmée par la garde) : plus d'avertissement, même sans copie", async () => {
    const p = liveProps();
    await show(p as never);
    expect(armed()).toBe(true);
    p.result = null;
    await settle();
    expect(armed()).toBe(false);
  });
});

// D42-30 : le partage est gardé d'office dans « Partages » ; plus de lien de gestion affiché.
describe("Lien prêt : Partages", () => {
  const MANAGE = "https://x.example/s#m" + "m".repeat(43);
  it("gardé : « Retrouvez le lien dans Partages tant que le partage est actif » (campagne d'essais, n° 20), lien vers /shares, aucun lien de gestion ; l'entrée garde le lien de partage (n° 20), jamais le mot de passe", async () => {
    await show(props({ result: { link: LINK, manage: MANAGE, expiresInS: 3600, password: PW, title: "Devis" }, maxOpens: 2, itemsCount: 3, sizeBytes: 4096 }));
    expect(document.querySelector("[data-manage]")).toBeNull();
    expect(document.body.textContent).not.toContain(MANAGE);
    const k = document.querySelector("[data-kept]")!;
    // « Partages » puis un retour à la ligne (<br>, 49675c28) : lu comme un espace.
    const kc = k.cloneNode(true) as Element;
    kc.querySelectorAll("br").forEach((b) => b.replaceWith(" "));
    expect(kc.textContent!.replace(/\s+/g, " ")).toContain("Retrouvez le lien dans Partages tant que le partage est actif.");
    expect(k.querySelector("a[data-shares-link]")!.getAttribute("href")).toBe("/shares");
    // Sans compte : la liste ne vit que dans cet onglet (D42-73 ; texte du 6 décembre, « cet onglet ») ; rien dans IndexedDB.
    // Une seule phrase depuis le 12 décembre (9f9f34c3), avec la consigne « ne l'envoyez à personne ».
    expect(document.querySelector("[data-deletion=avant] [data-deletion-warn]")!.textContent).toBe("Gardez-le pour supprimer le partage plus tard (sans compte, la liste s'efface avec l'onglet)\u202f; ne l'envoyez à personne.");
    const idb = globalThis.indexedDB as unknown as { raw(): Map<string, unknown> };
    expect([...idb.raw().keys()]).not.toContain("shhdrop-partages");
    const { tousLesPartages } = await import("../storage/partages.svelte");
    const [p] = await tousLesPartages();
    expect(p).toMatchObject({ sorte: "envoi", gestion: MANAGE, nom: "Devis", elements: 3, taille: 4096, ouverturesMax: 2 });
    expect(JSON.stringify(p)).not.toContain(PW);
    // Décision du propriétaire n° 20 (campagne d'essais du 6 décembre ; « Copier le lien » dans
    // Partages) : le lien de partage est gardé, chiffré, sans le mot de passe (forme « #K »).
    expect(p!.lien).toBe(LINK);
  });

  it("stockage refusé : lien de gestion montré, et la garde de sortie l'attend aussi", async () => {
    vi.stubGlobal("indexedDB", undefined);
    vi.stubGlobal("sessionStorage", undefined);
    const ondone = vi.fn();
    const onsecured = vi.fn();
    await show(props({ ondone, onsecured }));
    const m = document.querySelector("[data-manage]")!;
    expect(m.textContent).toContain("Ce navigateur ne peut rien garder");
    await click(button(/^Copier le lien$/, document.querySelector(".ready .send")!));
    await click(button(/^Copier le mot de passe$/, document.querySelector(".ready .send")!));
    expect(armed()).toBe(true);
    expect(onsecured).not.toHaveBeenCalled();
    await click(newShare());
    expect(document.body.textContent).toContain("Vous n'avez pas encore copié le lien de gestion. Rien ne pourra plus être affiché.");
    await click(button(/^Annuler$/));
    await click(button(/^Copi/, m as HTMLElement));
    expect(armed()).toBe(false);
    expect(onsecured).toHaveBeenCalledTimes(1);
  });

  it("Supprimer : l'entrée de Partages est notée détruite", async () => {
    vi.doMock("../index", async (orig) => ({ ...(await orig<typeof import("../index")>()), destroyShare: async () => undefined }));
    try {
      vi.resetModules();
      svelte = await import("svelte");
      (await import("../i18n/i18n.svelte")).setLang("fr");
      Ready = (await import("./Ready.svelte")).default;
      await (await import("../storage/partages.svelte")).passerSansCompte();
      await show();
      await click(button(/^Supprimer ce partage/));
      await click(button(/^Supprimer$/));
      const { tousLesPartages } = await import("../storage/partages.svelte");
      await vi.waitFor(async () => expect((await tousLesPartages())[0]).toMatchObject({ etat: "detruit", detruitIci: true }));
    } finally {
      vi.doUnmock("../index");
    }
  });
});

/** Props réactives (un objet $state n'est pas disponible ici : un accesseur suffit, lu à l'événement). */
function liveProps() {
  const base = props();
  let result: unknown = base.result;
  return Object.defineProperty({ ...base }, "result", {
    get: () => result,
    set: (v) => (result = v),
    enumerable: true,
  }) as Omit<ReturnType<typeof props>, "result"> & { result: unknown };
}

// D42-74 (amende D42-30) : « Copier le lien de suppression », à part, jamais dans Partager.
describe("Lien prêt : lien de suppression", () => {
  const MANAGE = "https://x.example/s#m" + "m".repeat(43);
  it("copie le lien de gestion seul, distinct du lien à partager ; avertissement ; jamais dans Partager ni dans la copie du lien", async () => {
    await show();
    const zone = document.querySelector<HTMLElement>("[data-deletion]")!;
    expect(zone.dataset.deletion).toBe("avant"); // sans compte : mis en avant
    // Sans compte : la consigne et la garde du lien en une phrase (12 décembre, 9f9f34c3).
    expect(zone.querySelector("[data-deletion-warn]")!.textContent).toBe("Gardez-le pour supprimer le partage plus tard (sans compte, la liste s'efface avec l'onglet)\u202f; ne l'envoyez à personne.");
    // Jamais affiché en clair.
    expect(document.body.textContent).not.toContain(MANAGE);
    await click(button(/^Copier le lien de gestion$/, zone));
    expect(copies).toEqual([MANAGE]);
    expect(zone.querySelector("[data-deletion-note]")!.textContent).toBe("Lien de gestion copié. Ne l'envoyez à personne."); // TEXTES (6 décembre) : « lien de gestion »
    // Pas dans le même bouton que le lien à partager, ni dans la feuille Partager (aperçu natif compris).
    await click(button(/^Copier le lien$/, document.querySelector(".ready .send")!));
    await click(button(/^Partager$/, document.querySelector(".ready .send")!));
    await click(button(/^Envoyer vers une app/));
    expect(copies.slice(1).join(" ")).not.toContain("#m");
    expect(natifs.length).toBe(1);
    expect(natifs.join(" ")).not.toContain("#m");
    expect(copies[1]).toContain(LINK);
  });

  it("avec un compte : bouton discret, sans la phrase « sans compte »", async () => {
    const P = await import("../storage/partages.svelte");
    P.configurerPartages((await import("../storage/idb")).memoryBackend());
    await show();
    const zone = document.querySelector<HTMLElement>("[data-deletion]")!;
    expect(zone.dataset.deletion).toBe("discret");
    expect(zone.querySelector("[data-deletion-keep]")).toBeNull();
    expect(zone.querySelector("[data-deletion-warn]")).not.toBeNull();
  });
});
