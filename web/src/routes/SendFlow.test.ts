// @vitest-environment happy-dom
// Bouton Retour pendant la finalisation : le brouillon se clôt en réussissant ; la composition,
// restée affichée, en reçoit un neuf avec ses fichiers et son mot de passe.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";

type D = { finalize: ReturnType<typeof vi.fn>; sync: ReturnType<typeof vi.fn>; password: ReturnType<typeof vi.fn>; abandon: ReturnType<typeof vi.fn>; warm: ReturnType<typeof vi.fn> };
const h = vi.hoisted(() => ({ drafts: [] as unknown[], compose: {} as Record<string, never>, sealing: {} as Record<string, never>, ready: {} as Record<string, never>, leave: undefined as (() => void) | undefined, destroy: vi.fn(async () => undefined) }));
const drafts = h.drafts as D[];

vi.mock("../index", async (vrai) => ({
  ...(await vrai<object>()),
  destroyShare: h.destroy,
  createDraft: () => {
    const d = { finalize: vi.fn(), sync: vi.fn(), password: vi.fn(), abandon: vi.fn(async () => undefined), warm: vi.fn(), retry: vi.fn(), status: vi.fn(), day: vi.fn(), removing: 0 };
    h.drafts.push(d);
    return d;
  },
}));
vi.mock("../app/router.svelte", async (vrai) => ({
  ...(await vrai<object>()),
  leaveGuard: { arm: (g: { onleave: () => void }) => ((h.leave = g.onleave), () => undefined) },
}));
vi.mock("./Compose.svelte", () => ({ default: (_: unknown, props: Record<string, never>) => void (h.compose = props) }));
vi.mock("./Ready.svelte", () => ({ default: (_: unknown, props: Record<string, never>) => void (h.ready = props) }));
vi.mock("./Sealing.svelte", () => ({ default: (_: unknown, props: Record<string, never>) => void (h.sealing = props) }));

const { default: SendFlow } = await import("./SendFlow.svelte");
let c: Record<string, unknown> | null = null;
afterEach(() => {
  if (c) void unmount(c);
  c = null;
  drafts.length = 0;
});

it("Retour pendant la finalisation : partage supprimé, brouillon neuf resynchronisé, nouvel envoi possible", async () => {
  c = mount(SendFlow as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  const p = h.compose as unknown as { onitems: (l: unknown[]) => void; onpassword: (x: string) => void; onsend: (s: unknown) => void };
  const data = new Blob(["abc"]);
  const liste = [{ id: "a", data }];
  p.onpassword("Kq7!mP2#x?a");
  p.onitems(liste);
  const envoi = { ids: ["a"], items: [{ kind: "file", name: "a", mime: "a/b", data }], ttlHours: 1, maxOpens: 1, password: "Kq7!mP2#x?a" };
  let fini!: (r: unknown) => void;
  drafts[0]!.finalize.mockImplementation((_l: unknown, f: { onProgress: (a: number, b: number) => void }) => {
    f.onProgress(0, 1);
    f.onProgress(1, 1);
    return new Promise((r) => (fini = r));
  });
  p.onsend(envoi);
  await vi.waitFor(() => expect(drafts[0]!.finalize).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  h.leave!();
  expect(drafts).toHaveLength(2);
  expect(drafts[1]!.sync).toHaveBeenCalledWith(liste);
  expect(drafts[1]!.password).toHaveBeenCalledWith("Kq7!mP2#x?a");
  fini({ link: "l", manage: "g", expiresInS: 1 });
  await vi.waitFor(() => expect(h.destroy).toHaveBeenCalledWith("g", expect.anything()));
  drafts[1]!.finalize.mockImplementation(() => new Promise(() => undefined));
  p.onsend(envoi);
  await vi.waitFor(() => expect(drafts[1]!.finalize).toHaveBeenCalled());
});

it("nouveau partage après un envoi : le défi anti-robot du brouillon neuf est préparé tout de suite", async () => {
  c = mount(SendFlow as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  const p = h.compose as unknown as { onsend: (s: unknown) => void };
  drafts[0]!.finalize.mockImplementation(async (_l: unknown, f: { onProgress: (a: number, b: number) => void }) => (f.onProgress(1, 1), { link: "l", manage: "g", expiresInS: 1 }));
  p.onsend({ ids: ["a"], items: [{ kind: "file", name: "a", mime: "a/b", data: new Blob(["abc"]) }], ttlHours: 1, maxOpens: 1, password: "Kq7!mP2#x?a" });
  await vi.waitFor(() => expect((h.sealing as unknown as { sender: { phase: string } }).sender?.phase).toBe("sealed"));
  (h.sealing as unknown as { onsealed: () => void }).onsealed();
  await vi.waitFor(() => expect(h.ready).toHaveProperty("ondone"));
  expect(drafts[1]!.warm).not.toHaveBeenCalled();
  (h.ready as unknown as { ondone: () => void }).ondone();
  expect(drafts[1]!.warm).toHaveBeenCalledOnce();
});

it("page quittée, même gardée en cache par le navigateur : brouillon détruit", async () => {
  c = mount(SendFlow as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  expect(drafts[0]!.abandon).toHaveBeenCalledOnce();
});
