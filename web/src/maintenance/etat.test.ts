// @vitest-environment happy-dom
// Maintenance programmée (D42-32) : lecture de /api/status, bandeau à l'heure locale,
// passage en mode imminent par un refus 503 « maintenance ».
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lireEtat, lireFerme, lireServices, maintenance, rafraichir, surveiller, texteBandeau, PERIODE_ANNONCE_MS, PERIODE_FERME_MS, PERIODE_MS } from "./etat.svelte";
// Comme les clients d'API : par le relais sans Svelte (signal.ts), auquel l'état s'abonne.
import { signalerMaintenance } from "./signal";
import { setLang } from "../i18n/i18n.svelte";
import Ferme from "../ui/Ferme.svelte";
import MaintenanceBanner from "../ui/MaintenanceBanner.svelte";

// 2 décembre 2026, 6 h 00 heure locale (le test tourne dans le fuseau de la machine).
const debut = Math.floor(new Date(2026, 11, 2, 6, 0).getTime() / 1000);
const annonce = { debut, duree_min: 30, retour: debut + 1800, imminente: false };
const repondre = (v: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(v), { status })) as unknown as typeof fetch;

afterEach(async () => {
  maintenance.annonce = null;
  maintenance.services = null;
  maintenance.ferme = null;
  maintenance.lu = null;
  await setLang("fr");
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("état du service", () => {
  it("réponse vérifiée champ par champ", () => {
    expect(lireEtat({ maintenance: null })).toBeNull();
    expect(lireEtat({ maintenance: annonce })).toEqual({ debut, dureeMin: 30, retour: debut + 1800, imminente: false });
    for (const faux of [{}, null, "x", { maintenance: { ...annonce, retour: debut } }, { maintenance: { ...annonce, duree_min: 0 } }, { maintenance: { ...annonce, duree_min: 2000, retour: debut + 120000 } }, { maintenance: { ...annonce, imminente: "oui" } }, { maintenance: { ...annonce, debut: -1 } }])
      expect(lireEtat(faux)).toBeNull();
  });

  it("états des services : appels et compte, valeurs connues seulement ; sans services : null", async () => {
    const services = { appels: "ferme", compte: "maintenance" };
    expect(lireServices({ maintenance: null, services })).toEqual(services);
    expect(lireServices({ maintenance: null })).toBeNull();
    expect(lireServices({ services: { ...services, compte: "panne" } })).toBeNull();
    expect(lireServices({ services: { ...services, appels: undefined } })).toBeNull();
    expect(lireServices({ services: [] })).toBeNull();
    await rafraichir(repondre({ maintenance: null, services }));
    expect(maintenance.services).toEqual(services);
    expect(maintenance.lu).toBeTypeOf("number");
  });

  it("rafraichir : GET /api/status sans rien envoyer ; une erreur garde l'état connu", async () => {
    const f = repondre({ maintenance: annonce });
    await rafraichir(f);
    expect(f).toHaveBeenCalledWith("/api/status", expect.objectContaining({ method: "GET", credentials: "same-origin", cache: "no-store" }));
    expect((f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1].body).toBeUndefined();
    expect(maintenance.annonce?.debut).toBe(debut);
    await rafraichir(vi.fn(async () => Promise.reject(new TypeError("x"))) as unknown as typeof fetch);
    expect(maintenance.annonce?.debut).toBe(debut);
    await rafraichir(repondre({ maintenance: null }));
    expect(maintenance.annonce).toBeNull();
  });

  it("serveur muet : la lecture partagée est abandonnée, la suivante part", async () => {
    const ac = new AbortController();
    const delai = vi.spyOn(AbortSignal, "timeout").mockReturnValue(ac.signal);
    const muet = ((_u: unknown, i?: RequestInit) => new Promise((_, ko) => i!.signal!.addEventListener("abort", () => ko(new DOMException("x", "TimeoutError"))))) as unknown as typeof fetch;
    const lecture = rafraichir(muet);
    ac.abort();
    expect(await lecture).toBe(false);
    delai.mockRestore();
    const f = repondre({ maintenance: null });
    await rafraichir(f);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("deux lectures demandées ensemble (site et page État) : une seule requête", async () => {
    const f = repondre({ maintenance: null });
    await Promise.all([rafraichir(f), rafraichir(f)]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("surveiller : au chargement puis toutes les 5 min (2 min pendant une annonce) ; arrêtée, plus rien", async () => {
    vi.useFakeTimers();
    const f = repondre({ maintenance: null });
    const stop = surveiller(window, f);
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(PERIODE_MS);
    expect(f).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(PERIODE_MS * 3);
    expect(f).toHaveBeenCalledTimes(2);
    const g = repondre({ maintenance: annonce });
    const stop2 = surveiller(window, g);
    await vi.advanceTimersByTimeAsync(PERIODE_ANNONCE_MS);
    expect(g).toHaveBeenCalledTimes(2);
    stop2();
    const h = repondre({ maintenance: null, ferme: { texte: "", retour: 0 } });
    const stop3 = surveiller(window, h);
    await vi.advanceTimersByTimeAsync(PERIODE_FERME_MS);
    expect(h).toHaveBeenCalledTimes(2);
    stop3();
  });

  it("surveiller : onglet caché, minuteur non réarmé ; retour sur l'onglet, relecture seulement après 60 s", async () => {
    vi.useFakeTimers();
    let etat: DocumentVisibilityState = "visible";
    const vis = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => etat);
    const changer = (e: DocumentVisibilityState) => {
      etat = e;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const f = repondre({ maintenance: null });
    const stop = surveiller(window, f);
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(1);
    // Retour rapide (moins de 60 s) : aucune requête de plus.
    changer("hidden");
    await vi.advanceTimersByTimeAsync(30_000);
    changer("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(1);
    // La période reprend où elle en était : lecture à 5 min du chargement.
    await vi.advanceTimersByTimeAsync(PERIODE_MS - 30_000);
    expect(f).toHaveBeenCalledTimes(2);
    // Caché : la lecture déjà prévue a lieu, puis plus rien tant que l'onglet reste caché.
    changer("hidden");
    await vi.advanceTimersByTimeAsync(PERIODE_MS * 4);
    expect(f).toHaveBeenCalledTimes(3);
    // Retour après plus de 60 s : relecture tout de suite, puis la période reprend.
    changer("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(PERIODE_MS);
    expect(f).toHaveBeenCalledTimes(5);
    stop();
    vis.mockRestore();
  });

  it("bandeau : date et heure locales, durée ; imminente : réessayer après la maintenance", async () => {
    maintenance.annonce = lireEtat({ maintenance: annonce });
    expect(texteBandeau()).toBe("Maintenance prévue le mercredi 2 décembre à 6 h 00, environ 30 min.");
    await setLang("en");
    expect(texteBandeau()).toBe("Maintenance planned on Wednesday, December 2 at 6:00 AM, about 30 min.");
    await setLang("fr");
    // Serveur récent : l'heure où les nouveaux comptes ferment ; incohérente (après le début) : ignorée.
    maintenance.annonce = lireEtat({ maintenance: { ...annonce, fermeture: debut - 600 } });
    expect(texteBandeau()).toMatch(/^Maintenance prévue le mercredi 2 décembre à 6\sh\s00, environ 30\smin\. Les nouveaux comptes seront fermés à partir de 5\sh\s50\.$/);
    expect(lireEtat({ maintenance: { ...annonce, fermeture: debut + 600 } })).not.toHaveProperty("fermeture");
    maintenance.annonce = lireEtat({ maintenance: { ...annonce, imminente: true } });
    expect(texteBandeau()).toBe("Le serveur va redémarrer : réessaie après la maintenance (vers 6 h 30).");
  });

  it("un refus 503 « maintenance » passe l'annonce en redémarrage imminent ; les autres refus, non", () => {
    signalerMaintenance(503, { error: "busy", retry_after_s: 5 });
    signalerMaintenance(429, { error: "maintenance", retour: debut });
    expect(maintenance.annonce).toBeNull();
    signalerMaintenance(503, { error: "maintenance", retour: debut + 1800, retry_after_s: 60 });
    expect(maintenance.annonce).toMatchObject({ imminente: true });
    expect(texteBandeau()).toContain("vers 6 h 30");
  });

  it("tout fermé : message et retour lus ; mal formés, fermé sans eux", () => {
    expect(lireFerme({ maintenance: null })).toBeNull();
    expect(lireFerme({ ferme: null })).toBeNull();
    expect(lireFerme({ ferme: { texte: "Bientôt", retour: debut } })).toEqual({ texte: "Bientôt", retour: debut });
    for (const f of [{}, "x", { texte: 1, retour: "x" }, { texte: "a".repeat(121), retour: -1 }]) expect(lireFerme({ ferme: f })).toEqual({ texte: "", retour: 0 });
  });

  it("un refus 503 « closed » relit l'état tout de suite", async () => {
    vi.stubGlobal("fetch", repondre({ maintenance: null, ferme: { texte: "", retour: 0 } }));
    signalerMaintenance(503, { error: "closed" });
    await vi.waitFor(() => expect(maintenance.ferme).not.toBeNull());
    vi.unstubAllGlobals();
  });

  it("écran fermé : le message de l'exploitant (jamais du HTML) ou celui du site, l'heure si elle est à venir", () => {
    const voir = (ferme: { texte: string; retour: number }) => {
      const c = mount(Ferme, { target: document.body, props: { ferme } });
      flushSync();
      const s = document.querySelector("[data-ferme]")!, vu = [s.textContent!, s.querySelector("b")] as const;
      void unmount(c);
      return vu;
    };
    const plusTard = Math.floor(Date.now() / 1000) + 3600;
    expect(voir({ texte: "", retour: 0 })[0]).toMatch(/Nous revenons vite.*gardés\.\s*$/);
    expect(voir({ texte: "", retour: 1 })[0]).not.toContain("Retour");
    const [texte, b] = voir({ texte: "<b>Bientôt</b>", retour: plusTard });
    expect(texte).toContain("<b>Bientôt</b>");
    expect(texte).toContain("Retour prévu vers");
    expect(b).toBeNull();
  });

  it("MaintenanceBanner : rien sans annonce ; annonce lue (role=status) ; mode imminent mis en avant", () => {
    const c = mount(MaintenanceBanner, { target: document.body });
    flushSync();
    expect(document.querySelector("[data-maintenance-banner]")).toBeNull();
    maintenance.annonce = lireEtat({ maintenance: annonce });
    flushSync();
    const p = document.querySelector("[data-maintenance-banner]")!;
    expect(p.getAttribute("role")).toBe("status");
    expect(p.textContent).toContain("Maintenance prévue le mercredi 2 décembre");
    expect(p.classList.contains("imminente")).toBe(false);
    maintenance.annonce = lireEtat({ maintenance: { ...annonce, imminente: true } });
    flushSync();
    expect(document.querySelector("[data-maintenance-banner]")!.classList.contains("imminente")).toBe(true);
    void unmount(c);
  });
});
