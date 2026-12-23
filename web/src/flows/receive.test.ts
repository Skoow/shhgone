import { describe, expect, it, vi } from "vitest";
import { AttemptsBlockedError, BadPasswordError, CorruptError, EgressLimitError, GrantInvalidError, LimitError, ModeratedError, NotFoundError, ReadBudgetError, ReopenLimitError, ServerError, type Opened } from "../index";
import type { OpenGrantEntry } from "../session/open-grant";
import { createReceiver, type ReceiverDeps } from "./receive.svelte";

const LINK = "https://x.test/s#" + "A".repeat(43);
const PW = "mot-de-passe-repere-91";
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(over: Partial<ReceiverDeps> = {}, link: string | null = LINK) {
  let t = 1_000_000;
  const clock = { advance: (ms: number) => (t += ms) };
  const fetchMeta = vi.fn(async () => ({ expiresInS: 3600, opensLeft: 3 }));
  const opened = { manifest: { v: 2, rights: "enregistrer", items: [] }, grant: GRANT } as unknown as Opened;
  const openShare = vi.fn(async (): Promise<Opened> => opened);
  const scrub = vi.fn();
  const timers: { ms: number; f: () => void; on: boolean }[] = [];
  const every = (ms: number, f: () => void) => {
    const x = { ms, f, on: true };
    timers.push(x);
    return () => void (x.on = false);
  };
  /** Avance l'horloge et déclenche les minuteries échues (une fois par période franchie). */
  const tick = (ms: number) => {
    for (let k = 0; k < ms; k += 60_000) {
      t += 60_000;
      for (const x of [...timers]) if (x.on && (t - 1_000_000) % x.ms === 0) x.f();
    }
  };
  const store = memStore();
  const returns = memReturns();
  const deps: Partial<ReceiverDeps> = {
    fetchMeta,
    openShare,
    scrub,
    now: () => t,
    inAppBrowser: () => null,
    origin: "https://x.test",
    online: () => true,
    grants: store,
    tag: async () => TAG,
    askTabs: async () => null,
    answerTabs: () => () => undefined,
    every,
    returns,
    recu: { ouvert: () => undefined, fini: () => undefined },
    gestionDe: async () => null,
    ...over,
  };
  const r = createReceiver(link === null ? { kind: "incomplete" } : { kind: "s", link }, deps);
  return { r, fetchMeta: deps.fetchMeta!, openShare: deps.openShare!, scrub: deps.scrub!, clock, opened, store, tick, timers, returns: deps.returns as ReturnType<typeof memReturns> };
}

const GRANT = "G".repeat(54);
const GRANT2 = "H".repeat(54);
const TAG = "T".repeat(22);

function memStore(init: OpenGrantEntry | null = null) {
  let v: OpenGrantEntry | null = init;
  return {
    load: vi.fn(() => v),
    save: vi.fn((e: OpenGrantEntry) => void (v = { ...e })),
    clear: vi.fn(() => void (v = null)),
    get value() {
      return v;
    },
  };
}

/** Retours gardés (storage/returns.ts), en mémoire. */
function memReturns(init: Record<string, string> = {}) {
  const m = new Map<string, { grant: string; expiresAt: number }>(Object.entries(init).map(([k, g]) => [k, { grant: g, expiresAt: 9e15 }]));
  return {
    m,
    find: vi.fn(async (tag: string) => m.get(tag)?.grant ?? null),
    save: vi.fn(async (e: { tag: string; grant: string; expiresAt: number }) => void m.set(e.tag, { grant: e.grant, expiresAt: e.expiresAt })),
    forget: vi.fn(async (tag: string) => void m.delete(tag)),
    sweep: vi.fn(async () => undefined),
    clear: vi.fn(async () => void m.clear()),
  };
}

/** Toute valeur atteignable depuis l'objet exposé (getters lus), en texte. */
function exposed(r: object): string {
  const seen = new Set<unknown>();
  const out: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 4 || seen.has(v)) return;
    seen.add(v);
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object") for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k], depth + 1);
  };
  walk(Object.fromEntries(Object.keys(r).map((k) => [k, (r as Record<string, unknown>)[k]])), 0);
  return out.join("\n");
}

describe("ouverture du créateur (5 décembre 2026)", () => {
  const GESTION = "https://x.test/#m" + "M".repeat(43);
  it("lien envoyé d'ici : meta et déverrouillage avec le lien de gestion ; rien n'est gardé", async () => {
    const ouvert = vi.fn();
    const { r, fetchMeta, openShare, store, returns } = setup({ gestionDe: async () => GESTION, recu: { ouvert, fini: () => undefined } });
    await flush();
    expect(r.state).toBe("locked");
    expect(r.createur).toBe(true);
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test", undefined, GESTION);
    await r.unlock(PW);
    expect(r.state).toBe("open");
    expect(openShare).toHaveBeenCalledWith(LINK, PW, "https://x.test", undefined, GESTION);
    expect(store.save).not.toHaveBeenCalled();
    expect(returns.save).not.toHaveBeenCalled();
    expect(ouvert).not.toHaveBeenCalled();
    expect(exposed(r)).not.toContain("M".repeat(43));
  });

  it("lien d'un autre : chemin ordinaire", async () => {
    const { r, fetchMeta } = setup();
    await flush();
    expect(r.createur).toBe(false);
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test");
  });
});

describe("createReceiver (UI §9.7)", () => {
  it("fetchMeta → locked, scrub une fois, juste après la lecture ; le lien n'est jamais exposé", async () => {
    const { r, fetchMeta, scrub } = setup();
    expect(scrub).toHaveBeenCalledTimes(1);
    expect(r.state).toBe("meta");
    await flush();
    expect(r.state).toBe("locked");
    expect(r.expiresInS).toBe(3600);
    expect(r.opensLeft).toBe(3); // ruling 5 : « encore 3 fois »
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test");
    expect(exposed(r)).not.toContain("A".repeat(43));
  });

  it("NotFoundError ou lien_invalide à fetchMeta → invalid", async () => {
    for (const e of [new NotFoundError(), new Error("lien_invalide")]) {
      const { r } = setup({ fetchMeta: vi.fn(async () => Promise.reject(e)) });
      await flush();
      expect(r.state).toBe("invalid");
    }
  });

  it("réseau à fetchMeta → error/network, puis Réessayer ; LimitError(120) → error/limit", async () => {
    let fail = true;
    const { r } = setup({ fetchMeta: vi.fn(async () => (fail ? Promise.reject(new Error("reseau")) : { expiresInS: 60, opensLeft: 1 })) });
    await flush();
    expect([r.state, r.error]).toEqual(["error", "network"]);
    fail = false;
    await r.retry();
    expect(r.state).toBe("locked");

    const l = setup({ fetchMeta: vi.fn(async () => Promise.reject(new LimitError(120))) });
    await flush();
    expect([l.r.state, l.r.error, l.r.retryAfterS]).toEqual(["error", "limit", 120]);
    const deb = setup({ fetchMeta: vi.fn(async () => Promise.reject(new LimitError(120, "rate"))) });
    await flush();
    expect(deb.r.error).toBe("rate");
  });

  it("5xx à fetchMeta → error/server ; 503 « frozen » → error/maintenance (tâche UP)", async () => {
    const a = setup({ fetchMeta: vi.fn(async () => Promise.reject(new ServerError(false))) });
    await flush();
    expect([a.r.state, a.r.error]).toEqual(["error", "server"]);
    const b = setup({ fetchMeta: vi.fn(async () => Promise.reject(new ServerError(true))) });
    await flush();
    expect([b.r.state, b.r.error]).toEqual(["error", "maintenance"]);
  });

  it("navigateur hors ligne : error/network sans aucune requête ; de retour en ligne, Réessayer relit", async () => {
    let on = false;
    const { r, fetchMeta } = setup({ online: () => on });
    await flush();
    expect([r.state, r.error]).toEqual(["error", "network"]);
    expect(fetchMeta).not.toHaveBeenCalled();
    on = true;
    await r.retry();
    expect(r.state).toBe("locked");
    expect(fetchMeta).toHaveBeenCalledTimes(1);
  });

  it("lien incomplet → incomplete, sans requête", async () => {
    const { r, fetchMeta } = setup({}, null);
    await flush();
    expect(r.state).toBe("incomplete");
    expect(fetchMeta).not.toHaveBeenCalled();
  });

  it("BadPasswordError(3) → locked, attemptsLeft = 3, message ; le champ n'est pas gardé", async () => {
    const { r } = setup({ openShare: vi.fn(async () => Promise.reject(new BadPasswordError(3))) });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.attemptsLeft, r.error]).toEqual(["locked", 3, "bad_password"]);
    expect(exposed(r)).not.toContain(PW);
  });

  it("NotFoundError au déverrouillage → « vanished », jamais « mot de passe incorrect » déduit d'un compteur (campagne d'essais, OUV-1 à 3, n° 22)", async () => {
    const answers: unknown[] = [new BadPasswordError(1), new NotFoundError()];
    const { r } = setup({ openShare: vi.fn(async () => Promise.reject(answers.shift())) });
    await flush();
    await r.unlock(PW);
    expect(r.attemptsLeft).toBe(1);
    await r.unlock(PW);
    expect(r.state).toBe("vanished");

    const o = setup({ openShare: vi.fn(async () => Promise.reject(new NotFoundError())) });
    await flush();
    await o.r.unlock(PW);
    expect(o.r.state).toBe("vanished");
  });

  it("AttemptsBlockedError → connexion bloquée (n° 22) : reste sur le mot de passe, délai gardé, aucun essai envoyé pendant le blocage", async () => {
    const openShare = vi.fn(async (): Promise<Opened> => Promise.reject(new AttemptsBlockedError(24 * 3600)));
    const { r } = setup({ openShare });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.error, r.retryAfterS, r.attemptsLeft]).toEqual(["locked", "attempts_blocked", 24 * 3600, 0]);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledTimes(1);
  });

  it("lien « #l » refusé par le serveur (mot de passe demandé, OUV-10) : le champ apparaît, la marque « l » est retirée", async () => {
    const NOPW = "https://x.test/s#l" + "A".repeat(43);
    const answers: unknown[] = [new BadPasswordError(4), new BadPasswordError(3)];
    const openShare = vi.fn(async (): Promise<Opened> => Promise.reject(answers.shift()));
    const { r } = setup({ openShare }, NOPW);
    await flush();
    expect(r.noPassword).toBe(true);
    await r.unlock("");
    expect([r.state, r.noPassword, r.error]).toEqual(["locked", false, "password_needed"]);
    await r.unlock(PW);
    expect((openShare as ReturnType<typeof vi.fn>).mock.calls[1]!.slice(0, 2)).toEqual(["https://x.test/s#" + "A".repeat(43), PW]);
  });

  it("CorruptError à l'ouverture → « corrupt » (jamais « invalid »), lien oublié", async () => {
    const { r } = setup({ openShare: vi.fn(async () => Promise.reject(new CorruptError())) });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.error]).toEqual(["corrupt", null]);
  });

  it("limite de téléchargement du partage (EgressLimitError) au déverrouillage → « egress », définitif, aucun nouvel essai", async () => {
    const { r, openShare } = setup({ openShare: vi.fn(async () => Promise.reject(new EgressLimitError())) });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.error]).toEqual(["egress", null]);
    await r.unlock(PW);
    await flush();
    expect(openShare).toHaveBeenCalledTimes(1);
  });

  it("déverrouillage : mémoire insuffisante, serveur en panne, maintenance, relectures épuisées : chacun son message, nouvel essai possible", async () => {
    for (const [e, code] of [[new Error("argon2_echec"), "memory"], [new ServerError(false), "server"], [new ServerError(true), "maintenance"], [new ReadBudgetError(), "budget"], [new Error("reseau"), "network"]] as const) {
      const { r, openShare } = setup({ openShare: vi.fn(async () => Promise.reject(e)) });
      await flush();
      await r.unlock(PW);
      expect([r.state, r.error]).toEqual(["locked", code]);
      await r.unlock(PW);
      expect(openShare).toHaveBeenCalledTimes(2);
    }
  });

  it("LimitError(120) à l'ouverture → locked, retryAfterS, aucun appel avant l'échéance", async () => {
    const { r, openShare, clock } = setup({ openShare: vi.fn(async () => Promise.reject(new LimitError(120))) });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.error, r.retryAfterS]).toEqual(["locked", "limit", 120]);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledTimes(1);
    clock.advance(120_000);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledTimes(2);
  });

  it("compte à rebours à zéro en locked → invalid sans appel (expire() ou unlock après l'échéance)", async () => {
    const a = setup();
    await flush();
    a.r.expire();
    expect(a.r.state).toBe("invalid");
    await a.r.unlock(PW);
    expect(a.openShare).not.toHaveBeenCalled();

    const b = setup();
    await flush();
    b.clock.advance(3600_000);
    expect(b.r.remainingS()).toBe(0);
    await b.r.unlock(PW);
    expect(b.r.state).toBe("invalid");
    expect(b.openShare).not.toHaveBeenCalled();
  });

  it("unlock deux fois de suite → un seul openShare", async () => {
    let resolve!: (o: Opened) => void;
    const { r, openShare, opened } = setup({ openShare: vi.fn(() => new Promise<Opened>((res) => (resolve = res))) });
    await flush();
    const p1 = r.unlock(PW);
    const p2 = r.unlock(PW);
    expect(r.state).toBe("unlocking");
    resolve(opened);
    await Promise.all([p1, p2]);
    expect(openShare).toHaveBeenCalledTimes(1);
    expect(r.state).toBe("open");
    expect(r.opened).toBe(opened);
  });

  it("après succès : aucune trace du mot de passe ni du lien dans l'état", async () => {
    const { r } = setup();
    await flush();
    await r.unlock(PW);
    expect(r.state).toBe("open");
    const all = exposed(r);
    expect(all).not.toContain(PW);
    expect(all).not.toContain("A".repeat(43));
  });

  it("unlock(\"\") ou Error(\"mot_de_passe_requis\") → « Entrez le mot de passe. », attemptsLeft inchangé, locked", async () => {
    const answers: unknown[] = [new BadPasswordError(4), new Error("mot_de_passe_requis")];
    const { r, openShare } = setup({ openShare: vi.fn(async () => Promise.reject(answers.shift())) });
    await flush();
    await r.unlock("");
    expect([r.state, r.error, r.attemptsLeft]).toEqual(["locked", "password_required", undefined]);
    expect(openShare).not.toHaveBeenCalled();
    await r.unlock(PW);
    expect(r.attemptsLeft).toBe(4);
    await r.unlock(" ");
    expect([r.state, r.error, r.attemptsLeft]).toEqual(["locked", "password_required", 4]);
  });

  it("partage sans mot de passe (lien « #l », D42-28) : jamais ouvert au chargement ; « Ouvrir » sans mot de passe consomme une ouverture", async () => {
    const NOPW = "https://x.test/s#l" + "A".repeat(43);
    const { r, openShare, store } = setup({}, NOPW);
    await flush();
    // Chargement : meta seulement (compte à rebours, ouvertures), aucune ouverture.
    expect([r.state, r.noPassword]).toEqual(["locked", true]);
    expect(openShare).not.toHaveBeenCalled();
    await r.unlock("");
    expect(openShare).toHaveBeenCalledTimes(1);
    expect((openShare as ReturnType<typeof vi.fn>).mock.calls[0]!.slice(0, 2)).toEqual([NOPW, ""]);
    expect(r.state).toBe("open");
    // Entrée de l'onglet : la marque « l » est gardée avec la clé (rechargement sans mot de passe).
    expect(store.value?.link).toBe("l" + "A".repeat(43));
    // Ancien lien : toujours avec mot de passe.
    const old = setup();
    await flush();
    expect(old.r.noPassword).toBe(false);
    await old.r.unlock("");
    expect([old.r.error, (old.openShare as ReturnType<typeof vi.fn>).mock.calls.length]).toEqual(["password_required", 0]);
  });

  it("rechargement d'un partage sans mot de passe : « reopen » avec la marque reprise de l'onglet, rouvert sans mot de passe", async () => {
    const store = memStore({ v: 1, link: "l" + "A".repeat(43), grant: GRANT, last: 1_000_000 });
    const { r, openShare } = setup({ grants: store, navType: () => "reload" }, null);
    await flush();
    expect([r.state, r.noPassword, r.reopening]).toEqual(["reopen", true, true]);
    await r.unlock("");
    expect((openShare as ReturnType<typeof vi.fn>).mock.calls[0]!.slice(0, 2)).toEqual(["https://x.test/s#l" + "A".repeat(43), ""]);
    expect(r.state).toBe("open");
  });

  it("réseau à l'ouverture → locked/network (rien n'est affirmé sur l'ouverture consommée)", async () => {
    const { r } = setup({ openShare: vi.fn(async () => Promise.reject(new Error("reseau"))) });
    await flush();
    await r.unlock(PW);
    expect([r.state, r.error]).toEqual(["locked", "network"]);
  });

  it("navigateur intégré → inapp, aucune requête ni scrub ; continueHere() → scrub puis locked", async () => {
    const { r, fetchMeta, scrub } = setup({ inAppBrowser: () => "Instagram" });
    await flush();
    expect([r.state, r.app]).toEqual(["inapp", "Instagram"]);
    expect(scrub).not.toHaveBeenCalled();
    expect(fetchMeta).not.toHaveBeenCalled();
    r.continueHere();
    expect(scrub).toHaveBeenCalledTimes(1);
    await flush();
    expect(r.state).toBe("locked");
    r.continueHere(); // sans effet hors de « inapp »
    expect(scrub).toHaveBeenCalledTimes(1);
  });

  it("lien incomplet dans un navigateur intégré : incomplete, le # reste (aucun scrub)", async () => {
    const { r, scrub } = setup({ inAppBrowser: () => "Facebook" }, null);
    expect(r.state).toBe("incomplete");
    expect(scrub).not.toHaveBeenCalled();
  });

  it("forget() : plus aucune référence au contenu ouvert", async () => {
    const { r } = setup();
    await flush();
    await r.unlock(PW);
    expect(r.opened).toBeDefined();
    r.forget();
    expect(r.opened).toBeUndefined();
  });
});

describe("rechargement et autres onglets (spec §41.4, UI §9.7.1)", () => {
  const KEY = "A".repeat(43);
  const entry = (over: Partial<OpenGrantEntry> = {}): OpenGrantEntry => ({ v: 1, link: KEY, grant: GRANT, last: 1_000_000, ...over });

  it("saveOpenGrant seulement après un openShare réussi ; ni mot de passe ni clé dans l'entrée", async () => {
    const store = memStore();
    let fail = true;
    const { r } = setup({
      grants: store,
      openShare: vi.fn(async () => (fail ? Promise.reject(new BadPasswordError(4)) : ({ grant: GRANT } as unknown as Opened))),
    });
    await flush();
    await r.unlock(PW);
    expect(store.save).not.toHaveBeenCalled();
    fail = false;
    await r.unlock(PW);
    expect(store.save).toHaveBeenCalledTimes(1);
    const v = store.value!;
    expect(Object.keys(v).sort()).toEqual(["grant", "last", "link", "v"]);
    expect(v.link).toBe(KEY);
    expect(v.grant).toBe(GRANT);
    expect(JSON.stringify(v)).not.toContain(PW);
  });

  it("rechargement (sans « # ») avec entrée → reopen, mot de passe ressaisi, unlock avec l'octroi", async () => {
    const store = memStore(entry());
    const { r, fetchMeta, openShare } = setup({ grants: store }, null);
    await flush();
    expect(r.state).toBe("reopen");
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test", GRANT);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledWith(LINK, PW, "https://x.test", GRANT);
    expect(r.state).toBe("open");
  });

  it("mauvais mot de passe en reopen : reste en reopen, essais affichés", async () => {
    const { r } = setup({ grants: memStore(entry()), openShare: vi.fn(async () => Promise.reject(new BadPasswordError(4))) }, null);
    await flush();
    await r.unlock("faux");
    expect([r.state, r.error, r.attemptsLeft]).toEqual(["reopen", "bad_password", 4]);
  });

  // Chromium écrit sessionStorage sur le disque et le restaure avec l'onglet
  // fermé (type de navigation « back_forward », constaté par persist.spec.ts). Hors
  // rechargement, l'entrée ne vaut que 2 min après la dernière sortie de page.
  it.each([
    ["back_forward", 3 * 60_000, "incomplete"],
    ["navigate", 3 * 60_000, "incomplete"],
    ["", 2 * 60_000, "incomplete"],
    ["back_forward", 2 * 60_000 - 1, "reopen"],
    ["reload", 10 * 60_000, "reopen"],
  ])("navigation « %s », sortie il y a %i ms → %s", async (nav, ago, want) => {
    const store = memStore(entry({ last: 1_000_000 - ago }));
    const { r } = setup({ grants: store, navType: () => nav }, null);
    await flush();
    expect(r.state).toBe(want);
    if (want === "incomplete") expect(store.value).toBeNull();
  });

  it("pagehide : l'heure de sortie est notée dans l'entrée (last), rien d'autre", async () => {
    let hide: () => void = () => undefined;
    const store = memStore(entry({ last: 0 }));
    const { clock } = setup({ grants: store, navType: () => "reload", onHide: (f) => void (hide = f) }, null);
    await flush();
    clock.advance(5_000);
    hide();
    expect(store.value).toEqual(entry({ last: 1_005_000 }));
    store.clear();
    hide();
    expect(store.value).toBeNull();
  });

  it("un « # » différent du lien gardé efface l'entrée (autre partage)", async () => {
    const store = memStore(entry({ link: "B".repeat(43) }));
    const { r, fetchMeta } = setup({ grants: store });
    await flush();
    expect(store.clear).toHaveBeenCalled();
    expect(r.state).toBe("locked");
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test");
  });

  it("grant_invalid et reopen_limit : entrée effacée, retour à locked avec la phrase, puis déverrouillage sans octroi", async () => {
    for (const [err, code] of [[new GrantInvalidError(), "grant_invalid"], [new ReopenLimitError(), "reopen_limit"]] as const) {
      const store = memStore(entry());
      let first = true;
      const openShare = vi.fn(async () => {
        if (first) {
          first = false;
          throw err;
        }
        return { grant: GRANT2 } as unknown as Opened;
      });
      const { r } = setup({ grants: store, openShare }, null);
      await flush();
      await r.unlock(PW);
      expect([r.state, r.error]).toEqual(["locked", code]);
      expect(store.value).toBeNull();
      await r.unlock(PW);
      expect(openShare).toHaveBeenLastCalledWith(LINK, PW, "https://x.test");
      expect(store.value?.grant).toBe(GRANT2);
    }
  });

  it("NotFoundError, échéance et forget (Terminer, destruction, disparition) effacent l'entrée", async () => {
    const a = memStore(entry());
    const ra = setup({ grants: a, fetchMeta: vi.fn(async () => Promise.reject(new NotFoundError())) }, null).r;
    await flush();
    // D42-22 : un octroi était gardé, le serveur ne connaît plus le partage → « retour impossible ».
    expect([ra.state, a.value]).toEqual(["return_lost", null]);
    const b = memStore(entry());
    const rb = setup({ grants: b }, null).r;
    await flush();
    rb.expire();
    expect(b.value).toBeNull();
    const c = memStore();
    const rc = setup({ grants: c }).r;
    await flush();
    await rc.unlock(PW);
    expect(c.value).not.toBeNull();
    rc.forget();
    expect(c.value).toBeNull();
  });

  it("30 min sans activité : entrée de l'onglet effacée (pas le retour gardé) ; l'activité la garde ; aucun renouvellement (D42-22)", async () => {
    const store = memStore();
    let repondre = (_tag: string): string | null => null;
    const arreter = vi.fn();
    const answerTabs = vi.fn((f: typeof repondre) => ((repondre = f), arreter));
    const { r, tick, returns } = setup({ grants: store, answerTabs });
    await flush();
    await r.unlock(PW);
    expect(repondre(TAG)).toBe(GRANT);
    tick(20 * 60_000);
    await flush();
    expect(store.value?.grant).toBe(GRANT);
    r.touch();
    tick(29 * 60_000);
    expect(store.value).not.toBeNull();
    tick(60_000);
    expect(store.value).toBeNull();
    // Un autre onglet ne reçoit plus l'octroi.
    expect(repondre(TAG)).toBeNull();
    expect(arreter).toHaveBeenCalled();
    expect(returns.m.get(TAG)?.grant).toBe(GRANT);
  });

  // ---------- D42-22 : revenir depuis le même navigateur jusqu'à l'échéance ----------
  it("après un déverrouillage réussi : l'octroi est gardé (étiquette, octroi, échéance), jamais le lien ni le mot de passe", async () => {
    const { r, returns } = setup();
    await flush();
    await r.unlock(PW);
    expect(returns.save).toHaveBeenCalledTimes(1);
    const e = returns.save.mock.calls[0]![0];
    expect(Object.keys(e).sort()).toEqual(["expiresAt", "grant", "tag"]);
    expect(e).toEqual({ tag: TAG, grant: GRANT, expiresAt: 1_000_000 + 3600_000 });
    expect(JSON.stringify(e)).not.toContain("A".repeat(43));
    expect(JSON.stringify(e)).not.toContain(PW);
  });

  it("lien rouvert depuis le message (onglet neuf) avec un retour gardé : écran « Rouvrir », mot de passe ressaisi, unlock avec l'octroi", async () => {
    const returns = memReturns({ [TAG]: GRANT });
    const { r, fetchMeta, openShare } = setup({ returns });
    await flush();
    expect([r.state, r.reopening]).toEqual(["reopen", true]);
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test", GRANT);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledWith(LINK, PW, "https://x.test", GRANT);
    expect(r.state).toBe("open");
  });

  it("un autre onglet qui répond passe avant le retour gardé", async () => {
    const returns = memReturns({ [TAG]: GRANT });
    const { r, fetchMeta } = setup({ returns, askTabs: async () => GRANT2 });
    await flush();
    expect(r.otherTab).toBe(true);
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test", GRANT2);
    expect(returns.find).not.toHaveBeenCalled();
  });

  it("D42-77 : partage supprimé par l'administration (ModeratedError) → « moderated », définitif, même avec un retour gardé ; au déverrouillage aussi", async () => {
    const { r, fetchMeta } = setup({ fetchMeta: vi.fn(async () => Promise.reject(new ModeratedError())) });
    await flush();
    expect([r.state, r.error]).toEqual(["moderated", null]);
    expect(fetchMeta).toHaveBeenCalledTimes(1);
    const returns = memReturns({ [TAG]: GRANT });
    const g = setup({ returns, fetchMeta: vi.fn(async () => Promise.reject(new ModeratedError())) });
    await flush();
    await flush();
    expect(g.r.state).toBe("moderated");
    expect(returns.m.size).toBe(0);
    const o = setup({ openShare: vi.fn(async () => Promise.reject(new ModeratedError())) });
    await flush();
    await o.r.unlock(PW);
    expect([o.r.state, o.r.error]).toEqual(["moderated", null]);
  });

  it("retour gardé mais partage introuvable (détruit, expiré, serveur redémarré) : « retour impossible », retour oublié", async () => {
    const returns = memReturns({ [TAG]: GRANT });
    const { r } = setup({ returns, fetchMeta: vi.fn(async () => Promise.reject(new NotFoundError())) });
    await flush();
    await flush();
    expect(r.state).toBe("return_lost");
    expect(returns.m.size).toBe(0);
  });

  it("« Oublier ce partage sur cet appareil » sur le contenu ouvert : retour gardé et entrée de l'onglet effacés, plus de réponse aux autres onglets ; le contenu reste affiché", async () => {
    const store = memStore();
    const stop = vi.fn();
    const { r, returns } = setup({ grants: store, answerTabs: () => stop });
    await flush();
    await r.unlock(PW);
    expect(r.state).toBe("open");
    expect(returns.m.get(TAG)?.grant).toBe(GRANT);
    expect(store.value).not.toBeNull();
    await r.forgetHere();
    expect(returns.forget).toHaveBeenCalledWith(TAG);
    expect(returns.m.size).toBe(0);
    expect(store.value).toBeNull();
    expect(stop).toHaveBeenCalled();
    expect(r.state).toBe("open");
    expect(r.opened).toBeDefined();
    // Sortie de page ensuite : rien n'est réécrit.
    r.dispose();
    expect(store.value).toBeNull();
    expect(returns.save).toHaveBeenCalledTimes(1);
  });

  it("« Impossible de revenir » (return_lost) a déjà tout oublié : aucun lien d'oubli n'y servirait", async () => {
    const store = memStore();
    const returns = memReturns({ [TAG]: GRANT });
    const { r } = setup({ grants: store, returns, fetchMeta: vi.fn(async () => Promise.reject(new NotFoundError())) });
    await flush();
    await flush();
    expect(r.state).toBe("return_lost");
    expect(returns.forget).toHaveBeenCalledWith(TAG);
    expect(returns.m.size).toBe(0);
    expect(store.value).toBeNull();
  });

  it("sans retour gardé (autre appareil, navigation privée) et introuvable : lien invalide", async () => {
    const { r } = setup({ fetchMeta: vi.fn(async () => Promise.reject(new NotFoundError())) });
    await flush();
    expect(r.state).toBe("invalid");
  });

  it("grant_invalid ou reopen_limit sur un retour gardé : retour oublié, déverrouillage normal ensuite", async () => {
    for (const err of [new GrantInvalidError(), new ReopenLimitError()]) {
      const returns = memReturns({ [TAG]: GRANT });
      let first = true;
      const openShare = vi.fn(async () => {
        if (first) {
          first = false;
          throw err;
        }
        return { grant: GRANT2 } as unknown as Opened;
      });
      const { r } = setup({ returns, openShare });
      await flush();
      await r.unlock(PW);
      await flush();
      expect(r.state).toBe("locked");
      expect(returns.m.size).toBe(0);
      await r.unlock(PW);
      expect(openShare).toHaveBeenLastCalledWith(LINK, PW, "https://x.test");
      expect(returns.m.get(TAG)?.grant).toBe(GRANT2);
    }
  });

  it("D42-22 : refus d'octroi sur un partage sans ouverture restante → return_lost (limite dite), jamais « déverrouiller en utilisera une nouvelle »", async () => {
    for (const [err, code] of [[new ReopenLimitError(), "reopen_limit"], [new GrantInvalidError(), "grant_invalid"]] as const) {
      const returns = memReturns({ [TAG]: GRANT });
      const { r } = setup({ returns, fetchMeta: vi.fn(async () => ({ expiresInS: 3600, opensLeft: 0 })), openShare: vi.fn(async () => Promise.reject(err)) });
      await flush();
      expect(r.state).toBe("reopen");
      await r.unlock(PW);
      await flush();
      expect([r.state, r.error]).toEqual(["return_lost", code]);
      expect(returns.m.size).toBe(0);
    }
  });

  it("D42-22 : l'état « open » n'arrive qu'une fois le retour écrit", async () => {
    let done!: () => void;
    const returns = memReturns();
    returns.save.mockImplementation(() => new Promise<undefined>((ok) => (done = () => ok(undefined))));
    const { r } = setup({ returns });
    await flush();
    const p = r.unlock(PW);
    await flush();
    await flush();
    expect(r.state).toBe("unlocking");
    done();
    await p;
    expect(r.state).toBe("open");
  });

  it("relecture (A) : une lecture du retour bloquée ne fige pas l'écran : délai maximal, écran normal", async () => {
    const returns = memReturns();
    returns.find.mockImplementation(() => new Promise<string | null>(() => undefined));
    const { r } = setup({ returns, wait: () => Promise.resolve() });
    await flush();
    await flush();
    expect(r.state).toBe("locked");
  });

  it("relecture (A) : une écriture du retour bloquée (base tenue par un autre onglet) n'empêche pas l'ouverture : délai maximal", async () => {
    const returns = memReturns();
    returns.save.mockImplementation(() => new Promise<undefined>(() => undefined)); // jamais résolue
    const waits: number[] = [];
    const { r } = setup({ returns, wait: (ms) => (waits.push(ms), Promise.resolve()) });
    await flush();
    await r.unlock(PW);
    expect(r.state).toBe("open");
    expect(waits.every((ms) => ms === 2000)).toBe(true);
  });

  it("D42-22 : un retour qui n'arrive pas à s'écrire n'empêche pas l'ouverture", async () => {
    const returns = memReturns();
    returns.save.mockImplementation(async () => Promise.reject(new Error("idb")));
    const { r } = setup({ returns });
    await flush();
    await r.unlock(PW);
    expect(r.state).toBe("open");
  });

  it("destruction, disparition ou échéance (forget) : retour oublié ; démontage du contenu (dispose) : gardé", async () => {
    const a = setup();
    await flush();
    await a.r.unlock(PW);
    a.r.forget();
    await flush();
    expect(a.returns.m.size).toBe(0);
    const b = setup();
    await flush();
    await b.r.unlock(PW);
    b.r.dispose();
    await flush();
    expect(b.returns.m.get(TAG)?.grant).toBe(GRANT);
  });

  it("entrée de plus de 30 min au chargement : effacée, écran normal", async () => {
    const store = memStore(entry({ last: 1_000_000 - 30 * 60_000 }));
    const { r } = setup({ grants: store }, null);
    await flush();
    expect(r.state).toBe("incomplete");
    expect(store.value).toBeNull();
  });

  it("autre onglet : octroi reçu → même ouverture, phrase « déjà ouvert » ; sans réponse → écran normal", async () => {
    const ask = vi.fn(async () => GRANT2);
    const { r, openShare, fetchMeta } = setup({ askTabs: ask });
    await flush();
    expect(ask).toHaveBeenCalledWith(TAG);
    expect([r.state, r.otherTab]).toEqual(["locked", true]);
    expect(fetchMeta).toHaveBeenCalledWith(LINK, "https://x.test", GRANT2);
    await r.unlock(PW);
    expect(openShare).toHaveBeenCalledWith(LINK, PW, "https://x.test", GRANT2);
    const r2 = setup({ askTabs: vi.fn(async () => null) }).r;
    await flush();
    expect([r2.state, r2.otherTab]).toEqual(["locked", false]);
  });

  it("répond aux autres onglets avec l'octroi en mémoire, pour sa seule étiquette ; plus après forget", async () => {
    let answer: ((tag: string) => string | null) | null = null;
    const { r } = setup({ answerTabs: (g) => ((answer = g), () => void (answer = null)) });
    await flush();
    expect(answer).toBeNull();
    await r.unlock(PW);
    expect(answer!(TAG)).toBe(GRANT);
    expect(answer!("U".repeat(22))).toBeNull();
    r.forget();
    expect(answer).toBeNull();
  });
});


describe("écran quitté pendant le déverrouillage ou la lecture", () => {
  it("forget() pendant unlock : rien n'est gardé (ni octroi, ni contenu, ni minuterie), les clés sont effacées", async () => {
    let release!: (o: Opened) => void;
    const done = vi.fn(async () => undefined);
    const opened = { manifest: { items: [] }, grant: GRANT, done } as unknown as Opened;
    const answer = vi.fn(() => () => undefined);
    const t = setup({ openShare: () => new Promise<Opened>((res) => (release = res)), answerTabs: answer });
    await flush();
    expect(t.r.state).toBe("locked");
    const p = t.r.unlock(PW);
    t.r.forget();
    release(opened);
    await p;
    expect(t.r.opened).toBeUndefined();
    expect(t.r.state).not.toBe("open");
    expect(t.store.save).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    expect(t.timers.filter((x) => x.on)).toEqual([]);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("forget() pendant fetchMeta : aucun état n'est écrit ensuite", async () => {
    let release!: (m: { expiresInS: number; opensLeft: number }) => void;
    const t = setup({ fetchMeta: () => new Promise((res) => (release = res)) });
    await flush();
    t.r.forget();
    release({ expiresInS: 3600, opensLeft: 2 });
    await flush();
    expect(t.r.state).toBe("meta");
    expect(t.r.opensLeft).toBe(0);
  });
});

describe("dispose (écran démonté)", () => {
  it("contenu affiché : entrée de l'onglet gardée (retour, rechargement), minuteries arrêtées", async () => {
    const t = setup();
    await flush();
    await t.r.unlock(PW);
    expect(t.r.state).toBe("open");
    t.r.dispose();
    expect(t.store.load()).not.toBeNull();
    expect(t.timers.filter((x) => x.on)).toEqual([]);
    expect(t.r.opened).toBeUndefined();
  });
  it("avant le déverrouillage : comme forget (rien n'est gardé)", async () => {
    const t = setup();
    await flush();
    t.r.dispose();
    expect(t.store.load()).toBeNull();
    expect(t.timers.filter((x) => x.on)).toEqual([]);
  });
});


// « Partages », onglet « Reçus » (D42-75) : un déverrouillage réussi remet le lien (jamais le mot
// de passe), le nom, la taille, l'échéance et les ouvertures restantes ; un partage introuvable
// au retour est noté fini ; un échec (mauvais mot de passe) ne garde rien.
describe("Reçus (D42-75)", () => {
  it("ouverture réussie : lien, nom, taille, éléments, échéance, restantes ; jamais le mot de passe", async () => {
    const ouvert = vi.fn();
    const fini = vi.fn();
    const opened = { manifest: { v: 2, rights: "enregistrer", title: "Photos", items: [{ size: 3 }, { size: 4 }] }, grant: GRANT, opensLeft: 2 } as unknown as Opened;
    const { r } = setup({ recu: { ouvert, fini }, openShare: vi.fn(async () => opened) });
    await flush();
    await r.unlock(PW);
    expect(r.state).toBe("open");
    expect(ouvert).toHaveBeenCalledTimes(1);
    expect(ouvert.mock.calls[0]![0]).toEqual({ lien: LINK, nom: "Photos", taille: 7, elements: 2, echeance: 1_000_000 + 3600_000, restantes: 2 });
    expect(JSON.stringify(ouvert.mock.calls)).not.toContain(PW);
    expect(fini).not.toHaveBeenCalled();
  });

  it("mauvais mot de passe : rien gardé ; partage introuvable au retour : noté fini", async () => {
    const ouvert = vi.fn();
    const fini = vi.fn();
    const a = setup({ recu: { ouvert, fini }, openShare: vi.fn(async () => Promise.reject(new BadPasswordError(4))) });
    await flush();
    await a.r.unlock("faux");
    expect(ouvert).not.toHaveBeenCalled();
    expect(fini).not.toHaveBeenCalled();
    const b = setup({ recu: { ouvert, fini }, fetchMeta: vi.fn(async () => Promise.reject(new NotFoundError())), returns: memReturns({ [TAG]: GRANT }) });
    await flush();
    await flush();
    expect(b.r.state).toBe("return_lost");
    expect(fini).toHaveBeenCalledWith(LINK);
    expect(ouvert).not.toHaveBeenCalled();
  });
});
