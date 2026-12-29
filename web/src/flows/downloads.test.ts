// File de téléchargements (UI §9.8.6) : pause, reprise, arrêt, nouvel essai à l'octet près,
// budget de lecture, archive, fermeture « partage disparu ».
import { describe, expect, it, vi } from "vitest";
import { classify, createDownloads, readSkipping, summarize, type DownloadDeps, type ItemSink } from "./downloads.svelte";
import { createGone } from "./gone.svelte";
import { createReadMeter } from "./read-meter";

const tick = () => new Promise((r) => setTimeout(r, 0));
async function until(f: () => boolean, n = 200) {
  for (let k = 0; k < n && !f(); k++) await tick();
  expect(f()).toBe(true);
}

/** Faux lecteur : l'élément i fait sizes[i] octets, servis en tranches de 10 ; compte les octets lus. */
function fakeReader(sizes: number[]) {
  const served: number[] = sizes.map(() => 0);
  const calls: { i: number; from: number }[] = [];
  let failAt: { i: number; at: number } | null = null;
  let gate: Promise<void> | null = null;
  const saveItem = async (i: number, sink: (c: Uint8Array<ArrayBuffer>) => Promise<void> | void) => {
    for (let p = 0; p < sizes[i]!; p += 10) {
      if (gate) await gate;
      if (failAt && failAt.i === i && p >= failAt.at) {
        failAt = null;
        throw new Error("reseau");
      }
      const c = new Uint8Array(Math.min(10, sizes[i]! - p)).map((_, k) => (p + k) & 0xff);
      served[i]! += c.length;
      await sink(c);
    }
  };
  const read = readSkipping(saveItem);
  return {
    served,
    calls,
    read: ((i, from, on, signal) => {
      calls.push({ i, from });
      return read(i, from, on, signal);
    }) as DownloadDeps["read"],
    failOnce(i: number, at: number) {
      failAt = { i, at };
    },
    hold() {
      let open!: () => void;
      gate = new Promise((r) => (open = r));
      return () => {
        gate = null;
        open();
      };
    },
  };
}

function memSinks() {
  const files = new Map<number, { data: number[]; closed: boolean; aborted: boolean }>();
  const openSink = vi.fn(async (i: number): Promise<ItemSink> => {
    const f = { data: [] as number[], closed: false, aborted: false };
    files.set(i, f);
    return {
      async write(c) {
        f.data.push(...c);
      },
      async close() {
        f.closed = true;
      },
      async abort() {
        f.aborted = true;
        f.data = [];
      },
    };
  });
  return { files, openSink };
}

function setup(sizes: number[], deps: Partial<DownloadDeps> = {}) {
  const r = fakeReader(sizes);
  const s = memSinks();
  let offset = 0;
  const entries = sizes.map((size) => {
    const e = { kind: "file" as const, offset, size };
    offset += size;
    return e;
  });
  const meter = createReadMeter(entries);
  let t = 0;
  const d = createDownloads(sizes, { read: r.read, openSink: s.openSink, meter, now: () => (t += 50), ...deps });
  return { d, r, s, meter };
}
const expected = (n: number) => Array.from({ length: n }, (_, k) => k & 0xff);

describe("file de téléchargements", () => {
  it("tout : à la suite, un à la fois, ordre du manifeste ; contenu exact ; puits fermés", async () => {
    const { d, r, s } = setup([30, 25, 40]);
    d.start([2, 0, 1]);
    expect(d.rows.map((x) => x.state)).toEqual(["queued", "queued", "queued"]);
    await until(() => d.rows.every((x) => x.state === "done"));
    expect(r.calls.map((c) => c.i)).toEqual([0, 1, 2]);
    for (const [i, n] of [[0, 30], [1, 25], [2, 40]] as const) {
      expect(s.files.get(i)!.data).toEqual(expected(n));
      expect(s.files.get(i)!.closed).toBe(true);
    }
    expect(summarize(d.rows, [0, 1, 2])).toMatchObject({ total: 95, done: 95, active: 0 });
  });

  it("débit mesuré : null tant que moins de 2 s de lecture (jamais d'estimation sur un débit supposé)", async () => {
    const small = setup([30, 25]);
    expect(small.d.measured).toBeNull();
    small.d.start([0, 1]);
    await until(() => small.d.rows.every((x) => x.state === "done"));
    expect(small.d.measured).toBeNull(); // 55 octets lus en moins de 2 s : pas assez pour estimer
    const big = setup([1000]);
    big.d.start([0]);
    await until(() => big.d.rows[0]!.state === "done");
    expect(big.d.measured).toBeGreaterThan(0); // plus de 2 s de lecture : débit de cette session
  });

  it("pause puis reprise : aucune relecture, reprise à l'octet exact, les suivants attendent", async () => {
    const { d, r, s } = setup([100, 20]);
    const release = r.hold();
    d.start([0, 1]);
    await until(() => d.rows[0]!.state === "downloading");
    d.pause([0]);
    release();
    await tick();
    await tick();
    expect(d.rows[0]!.state).toBe("paused");
    const before = r.served[0]!;
    expect(before).toBeLessThan(100);
    for (let k = 0; k < 10; k++) await tick();
    expect(r.served[0]).toBe(before); // rien n'est lu pendant la pause
    expect(d.rows[1]!.state).toBe("queued");
    d.resume([0]);
    await until(() => d.rows.every((x) => x.state === "done"));
    expect(r.served[0]).toBe(100); // lu une seule fois
    expect(r.calls.filter((c) => c.i === 0)).toHaveLength(1);
    expect(s.files.get(0)!.data).toEqual(expected(100));
  });

  it("pause d'un élément en attente : sauté ; repris, il revient dans la file", async () => {
    const { d } = setup([20, 20]);
    d.start([0, 1]);
    d.pause([1]);
    await until(() => d.rows[0]!.state === "done");
    for (let k = 0; k < 5; k++) await tick();
    expect(d.rows[1]!.state).toBe("paused");
    d.resume([1]);
    await until(() => d.rows[1]!.state === "done");
  });

  it("arrêt pendant la lecture : partiel supprimé (abort), ligne revenue au départ, la suite continue", async () => {
    const { d, r, s } = setup([100, 20]);
    const release = r.hold();
    d.start([0, 1]);
    await until(() => d.rows[0]!.state === "downloading");
    d.stop([0]);
    release();
    await until(() => d.rows[1]!.state === "done");
    expect(d.rows[0]!.state).toBe("idle");
    expect(s.files.get(0)!.aborted).toBe(true);
    expect(s.files.get(0)!.closed).toBe(false);
  });

  it("arrêt en pause et arrêt d'un élément en attente", async () => {
    const { d, r, s } = setup([100, 20, 20]);
    const release = r.hold();
    d.start([0, 1, 2]);
    await until(() => d.rows[0]!.state === "downloading");
    d.pause([0]);
    release();
    await tick();
    d.stop([0, 1]);
    await until(() => d.rows[2]!.state === "done");
    expect(d.rows[0]!.state).toBe("idle");
    expect(d.rows[1]!.state).toBe("idle");
    expect(s.files.get(0)!.aborted).toBe(true);
    expect(s.files.has(1)).toBe(false); // jamais commencé : aucun fichier créé
  });

  it("coupure : partiel gardé, nouvel essai repris à l'octet écrit, fichier final exact", async () => {
    const { d, r, s } = setup([100]);
    r.failOnce(0, 60);
    d.start([0]);
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]).toMatchObject({ reason: "network", retryable: true, done: 60 });
    expect(s.files.get(0)!.aborted).toBe(false);
    d.retry(0);
    await until(() => d.rows[0]!.state === "done");
    expect(r.calls).toEqual([{ i: 0, from: 0 }, { i: 0, from: 60 }]);
    expect(s.openSink).toHaveBeenCalledTimes(1); // même fichier partiel
    expect(s.files.get(0)!.data).toEqual(expected(100));
  });

  it("budget de lecture épuisé : plus de nouvel essai, rien n'est relu", async () => {
    const { d, r, meter } = setup([100]);
    // Consomme le budget estimé jusqu'au refus.
    while (meter.canRead(0)) {
      meter.charge(0);
      meter.interrupted();
    }
    d.start([0]);
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]).toMatchObject({ reason: "budget", retryable: false });
    expect(r.calls).toHaveLength(0);
  });

  it("refus du serveur (ReadBudgetError) : échec définitif, partiel supprimé", async () => {
    const s = memSinks();
    const meter = createReadMeter([{ kind: "file", offset: 0, size: 10 }]);
    const err = Object.assign(new Error("budget_epuise"), { name: "ReadBudgetError" });
    const d = createDownloads([10], { read: async () => Promise.reject(err), openSink: s.openSink, meter, now: () => 0 });
    d.start([0]);
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]).toMatchObject({ reason: "budget", retryable: false });
    expect(s.files.get(0)!.aborted).toBe(true);
  });

  it("limite de téléchargement du partage (EgressLimitError) pendant l'enregistrement : arrêt, partiel supprimé, aucun nouvel essai", async () => {
    const s = memSinks();
    const meter = createReadMeter([{ kind: "file", offset: 0, size: 10 }]);
    const err = Object.assign(new Error("limite_telechargement"), { name: "EgressLimitError" });
    let reads = 0;
    const d = createDownloads([10], {
      read: async (_i, _from, onChunk) => {
        reads++;
        await onChunk(new Uint8Array(4) as Uint8Array<ArrayBuffer>);
        throw err;
      },
      openSink: s.openSink,
      meter,
      now: () => 0,
    });
    d.start([0]);
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]).toMatchObject({ reason: "egress", retryable: false });
    expect(s.files.get(0)!.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(reads).toBe(1);
    expect(classify(err)).toEqual({ reason: "egress", retryable: false, keepPartial: false });
  });

  it("sélecteur fermé : retour silencieux à l'état de départ", async () => {
    const r = fakeReader([10]);
    const meter = createReadMeter([{ kind: "file", offset: 0, size: 10 }]);
    const d = createDownloads([10], { read: r.read, openSink: async () => null, meter, now: () => 0 });
    d.start([0]);
    await until(() => d.rows[0]!.state === "idle");
    expect(r.calls).toHaveLength(0);
  });

  it("partage disparu : la lecture en cours finit ; l'attente et la pause sont arrêtées ; plus rien ne commence", async () => {
    const { d, r, s } = setup([60, 20, 20]);
    const release = r.hold();
    d.start([0, 1]);
    await until(() => d.rows[0]!.state === "downloading");
    d.close();
    d.start([2]);
    release();
    await until(() => d.rows[0]!.state === "done");
    expect(d.rows[1]).toMatchObject({ state: "failed", reason: "gone" });
    expect(d.rows[2]!.state).toBe("idle");
    expect(s.files.get(0)!.closed).toBe(true);
    expect(s.files.has(2)).toBe(false);
  });

  it("partage disparu pendant une pause : la lecture en pause est arrêtée, partiel supprimé ; l'archive en pause aussi", async () => {
    const { d, r, s } = setup([60]);
    const release = r.hold();
    d.start([0]);
    await until(() => d.rows[0]!.state === "downloading");
    d.pause([0]);
    release();
    await tick();
    d.close();
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]).toMatchObject({ reason: "gone", retryable: false });
    expect(s.files.get(0)!.aborted).toBe(true);

    const z = setup([60]);
    const abort = vi.fn(async () => undefined);
    const rel = z.r.hold();
    z.d.startZip({ total: 60, abort, run: async (pipe) => pipe(0, async () => undefined) });
    await until(() => z.d.zip?.state === "downloading");
    z.d.pauseZip();
    rel();
    await tick();
    z.d.close();
    await until(() => abort.mock.calls.length === 1);
    expect(z.r.served[0]).toBeLessThan(60);
  });

  it("partage disparu, archive encore en attente : jamais commencée", async () => {
    const { d, r } = setup([60, 20]);
    const release = r.hold();
    d.start([0]);
    const run = vi.fn(async () => undefined);
    const abort = vi.fn(async () => undefined);
    d.startZip({ total: 20, abort, run });
    await until(() => d.rows[0]!.state === "downloading");
    d.close();
    release();
    await until(() => d.rows[0]!.state === "done");
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledTimes(1);
    expect(d.zip).toBeNull();
  });

  it("sortie de l'écran (dispose) : lecture en cours arrêtée, partiel supprimé, la suite ne commence pas", async () => {
    const { d, r, s } = setup([60, 20]);
    const release = r.hold();
    d.start([0, 1]);
    await until(() => d.rows[0]!.state === "downloading");
    d.dispose();
    release();
    await until(() => s.files.get(0)!.aborted);
    await tick();
    expect(s.files.get(0)!.closed).toBe(false);
    expect(s.files.has(1)).toBe(false);
  });

  it("le serveur ne connaît plus le partage : l'écran est prévenu (ongone) ; interface déjà fermée (track null) : rien n'est lu", async () => {
    const ongone = vi.fn();
    const err = Object.assign(new Error("x"), { name: "NotFoundError" });
    const a = setup([10], { ongone, read: async () => Promise.reject(err) });
    a.d.start([0]);
    await until(() => a.d.rows[0]!.state === "failed");
    expect(ongone).toHaveBeenCalledTimes(1);

    const b = setup([10], { track: () => null });
    b.d.start([0]);
    await until(() => b.d.rows[0]!.state === "failed");
    expect(b.d.rows[0]!.reason).toBe("gone");
    expect(b.r.calls).toHaveLength(0);
    expect(b.s.files.get(0)!.aborted).toBe(true);
  });

  it("budget de lecture épuisé : archive refusée sans nouvel essai ; élément déjà en mémoire (aperçu) lu quand même, sans rien décompter", async () => {
    const epuise = (m: DownloadDeps["meter"]) => {
      while (m.canRead(0)) {
        m.charge(0);
        m.interrupted();
      }
    };
    const z = setup([100]);
    epuise(z.meter);
    const abort = vi.fn(async () => undefined);
    z.d.startZip({ total: 100, abort, run: async (pipe) => pipe(0, async () => undefined) });
    await until(() => z.d.zip?.state === "failed");
    expect(z.d.zip).toMatchObject({ reason: "budget", retryable: false });
    expect(z.r.calls).toHaveLength(0);
    expect(abort).toHaveBeenCalledTimes(1);

    const c = setup([100], { cached: () => true });
    epuise(c.meter);
    c.d.start([0]);
    await until(() => c.d.rows[0]!.state === "done");
    expect(c.s.files.get(0)!.data).toEqual(expected(100));
  });

  it("disque plein → partiel supprimé, nouvel essai possible ; trop de requêtes (« rate ») → partiel gardé", () => {
    expect(classify(Object.assign(new Error("x"), { name: "QuotaExceededError" }))).toEqual({ reason: "disk_full", retryable: true, keepPartial: false });
    expect(classify(Object.assign(new Error("x"), { name: "LimitError", debit: true }))).toEqual({ reason: "rate", retryable: true, keepPartial: true });
    expect(classify(Object.assign(new Error("x"), { name: "LimitError" }))).toEqual({ reason: "limit", retryable: true, keepPartial: true });
  });

  it("archive : tous les éléments passent par le même lecteur ; pause sans relecture ; arrêt → abort", async () => {
    const { d, r } = setup([30, 30]);
    const got: number[] = [];
    const aborted = vi.fn(async () => undefined);
    const release = r.hold();
    d.startZip({
      total: 60,
      abort: aborted,
      run: async (pipe) => {
        for (const i of [0, 1]) await pipe(i, async (c) => void got.push(...c));
      },
    });
    await until(() => d.zip?.state === "downloading");
    d.pauseZip();
    release();
    for (let k = 0; k < 5; k++) await tick();
    expect(d.zip!.state).toBe("paused");
    const before = r.served[0]! + r.served[1]!;
    for (let k = 0; k < 5; k++) await tick();
    expect(r.served[0]! + r.served[1]!).toBe(before);
    d.resumeZip();
    await until(() => d.zip?.state === "done");
    expect(got).toEqual([...expected(30), ...expected(30)]);
    expect(aborted).not.toHaveBeenCalled();

    const r2 = setup([100]);
    const ab = vi.fn(async () => undefined);
    const rel = r2.r.hold();
    r2.d.startZip({ total: 100, abort: ab, run: async (pipe) => pipe(0, async () => undefined) });
    await until(() => r2.d.zip?.state === "downloading");
    r2.d.stopZip();
    rel();
    await until(() => r2.d.zip === null);
    expect(ab).toHaveBeenCalledTimes(1);
  });

  it("archive en cours quand le partage disparaît : elle se termine avant la fin de lecture (spec §41.8)", async () => {
    const r = fakeReader([30, 30]);
    const finish = vi.fn();
    const gone = createGone({ finish, revokeAll: () => undefined });
    const d = createDownloads([30, 30], {
      read: r.read,
      openSink: memSinks().openSink,
      meter: createReadMeter([{ kind: "file", offset: 0, size: 30 }, { kind: "file", offset: 30, size: 30 }]),
      now: () => 0,
      track: (i) => gone.begin(String(i), 60),
    });
    const archive = { total: 60, abort: async () => undefined, run: async (pipe: (i: number, w: () => Promise<void>) => Promise<void>) => (await pipe(0, async () => undefined), pipe(1, async () => undefined)) };
    const release = r.hold();
    d.startZip(archive);
    await until(() => d.zip?.state === "downloading");
    expect(gone.closeToGone("countdown")).toEqual({ finishing: 1 });
    expect(finish).not.toHaveBeenCalled();
    release();
    await until(() => d.zip?.state === "done");
    expect(gone.finishing.map((t) => [t.name, t.state])).toEqual([["zip", "done"]]);
    expect(finish).toHaveBeenCalledOnce();
    // Interface fermée : une archive demandée ensuite ne commence pas.
    d.startZip(archive);
    await until(() => d.zip?.state === "failed");
    expect(d.zip!.reason).toBe("gone");
  });

  it("nouvel essai vers une autre destination : elle remplace l'ancienne, le partiel est supprimé, tout est relu", async () => {
    const r = fakeReader([30]);
    const s = memSinks();
    const cibles: unknown[] = [];
    const premier = { abort: vi.fn(async () => undefined) };
    const d = createDownloads([30], {
      read: r.read,
      openSink: async (i, cible) => {
        cibles.push(cible);
        const puits = await s.openSink(i);
        return cibles.length === 1 ? { ...puits, ...premier } : puits;
      },
      meter: createReadMeter([{ kind: "file", offset: 0, size: 30 }]),
      now: () => 0,
    });
    r.failOnce(0, 20);
    d.start([0], "A");
    await until(() => d.rows[0]!.state === "failed");
    expect(d.rows[0]!.done).toBe(20);
    d.start([0], "B");
    await until(() => d.rows[0]!.state === "done");
    expect(cibles).toEqual(["A", "B"]);
    expect(premier.abort).toHaveBeenCalledOnce();
    expect(s.files.get(0)!.data).toEqual(expected(30));
  });

  it("readSkipping jette exactement le début et met les tranches jetées à zéro", async () => {
    const chunks = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6]), new Uint8Array([7])];
    const read = readSkipping(async (_i, sink) => {
      for (const c of chunks) await sink(c);
    });
    const out: number[] = [];
    await read(0, 4, async (c) => void out.push(...c), new AbortController().signal);
    expect(out).toEqual([5, 6, 7]);
    expect([...chunks[0]!]).toEqual([0, 0, 0]);
  });
});

describe("plus aucun octet pendant une lecture", () => {
  it("ligne et archive : marquées après 3 s, sans débit ; l'octet suivant les reprend ; des segments lents ne passent pas pour une coupure", async () => {
    vi.useFakeTimers();
    try {
      let donner!: (n: number) => Promise<void>;
      let fin!: () => void;
      const d = createDownloads([100], {
        read: (_i, _from, on) => {
          donner = (n) => on(new Uint8Array(n));
          return new Promise((r) => (fin = r));
        },
        openSink: memSinks().openSink,
        meter: createReadMeter([{ kind: "file", offset: 0, size: 100 }]),
        now: () => Date.now(),
      });
      const etapes = async (x: () => { rate: number; stalled?: boolean }) => {
        await vi.advanceTimersByTimeAsync(2900);
        await donner(10);
        expect(x().rate).toBeGreaterThan(0);
        await vi.advanceTimersByTimeAsync(5500);
        expect(x().stalled).toBeFalsy();
        await vi.advanceTimersByTimeAsync(600);
        expect(x()).toMatchObject({ stalled: true, rate: 0 });
        await donner(10);
        expect(x().stalled).toBe(false);
        fin();
        await vi.advanceTimersByTimeAsync(0);
      };
      d.start([0]);
      await vi.advanceTimersByTimeAsync(0);
      await etapes(() => d.rows[0]!);
      d.startZip({ total: 100, abort: async () => undefined, run: (pipe) => pipe(0, async () => undefined) });
      await vi.advanceTimersByTimeAsync(0);
      await etapes(() => d.zip!);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("« Enregistrer sous » en file", () => {
  it("sélecteur refusé faute de clic récent (SecurityError, NotAllowedError) : raison « activation », nouvel essai possible", async () => {
    const { classify } = await import("./downloads.svelte");
    for (const n of ["SecurityError", "NotAllowedError"]) {
      expect(classify(new DOMException("x", n))).toEqual({ reason: "activation", retryable: true, keepPartial: false });
    }
  });
  it("CorruptError → raison « corrupt », sans nouvel essai, partiel supprimé", async () => {
    const { classify } = await import("./downloads.svelte");
    const { CorruptError } = await import("../index");
    expect(classify(new CorruptError())).toEqual({ reason: "corrupt", retryable: false, keepPartial: false });
  });
  it("canStart : vrai seulement si un appui lancerait vraiment l'élément (sélecteur ouvert au clic sinon inutile)", async () => {
    const r = fakeReader([30, 30]);
    const release = r.hold();
    const dl = createDownloads([30, 30], { read: r.read, openSink: memSinks().openSink, meter: createReadMeter([{ kind: "file", offset: 0, size: 30 }, { kind: "file", offset: 30, size: 30 }]), now: () => 0 });
    expect(dl.canStart(0)).toBe(true);
    dl.start([0]);
    await tick();
    expect(dl.canStart(0)).toBe(false); // en cours
    expect(dl.canStart(1)).toBe(true);
    release();
    await until(() => dl.rows[0]!.state === "done");
    expect(dl.canStart(0)).toBe(true); // enregistrer à nouveau
  });
});

describe("lecture bloquée ou coupée", () => {
  const pend = ((_i, _from, _on, signal) => new Promise((_, ko) => signal.addEventListener("abort", () => ko(new Error("reseau"))))) as DownloadDeps["read"];

  it("« Arrêter » interrompt la requête en cours : ligne et archive au repos, jamais en échec", async () => {
    const { d, s } = setup([100], { read: pend });
    d.start([0]);
    await until(() => d.rows[0]!.state === "downloading");
    d.stop([0]);
    await until(() => d.rows[0]!.state !== "downloading");
    expect(d.rows[0]!.state).toBe("idle");
    expect(s.files.get(0)!.aborted).toBe(true);
    const abort = vi.fn(async () => undefined);
    d.startZip({ total: 100, abort, run: (pipe) => pipe(0, async () => undefined) });
    await until(() => d.zip?.state === "downloading");
    d.stopZip();
    await until(() => d.zip === null);
    expect(abort).toHaveBeenCalledOnce();
  });

  it("coupures dès le début d'un gros fichier : encore relançable, seul ce qui a été demandé compte", async () => {
    const size = 400 * 1048576;
    let demandes = 0;
    const read = (async () => {
      demandes += 4 * 1048576;
      throw new Error("reseau");
    }) as DownloadDeps["read"];
    const { d } = setup([size], { read, meter: createReadMeter([{ kind: "file", offset: 0, size }], { demandes: () => demandes }) });
    for (let k = 0; k < 10; k++) {
      d.start([0]);
      await until(() => d.rows[0]!.state === "failed");
      expect(d.rows[0]).toMatchObject({ reason: "network", retryable: true });
    }
  });
});
