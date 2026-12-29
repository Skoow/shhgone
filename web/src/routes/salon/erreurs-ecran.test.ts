// @vitest-environment happy-dom
// Erreurs dites à l'écran : micro d'un vocal, caméra et sonnerie d'un appel (essais croisés du 29 décembre 2026).
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { onAnnounce } from "../../ui/announce";

const faux = vi.hoisted(() => ({ appel: null as unknown }));
vi.mock("../../salon/salon.svelte", async (orig) => ({
  ...(await orig<typeof import("../../salon/salon.svelte")>()),
  appel: () => faux.appel,
  conversation: () => ({ moi: 0, presents: new Set([0, 1]), presence: new Map(), avatars: new Map(), nom: (s: number) => ({ pseudo: `P${s}`, numero: s }), couleur: () => 1 }),
  avatarUrl: () => null,
  avatarDe: async () => {},
  maPhoto: () => null,
  choisirAvatar: async () => {
    throw new Error("reseau");
  },
}));
vi.mock("../../ui/avatar", async (orig) => ({ ...(await orig<typeof import("../../ui/avatar")>()), reencoder: async () => new Uint8Array([1]) }));
const { vue } = await import("../../salon/salon.svelte");
const Micro = (await import("./Micro.svelte")).default;
const Membres = (await import("./Membres.svelte")).default;
const Appel = (await import("./Appel.svelte")).default;

let app: Record<string, unknown> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
const APPEL = {
  etat: "aucun", participants: [], erreur: null, finProche: false, micro: true, camera: false, apercu: null, face: "user", sonnerie: null as { de: number; video: boolean } | null,
  appeles: new Map<number, string>(), manque: null, departs: [], limiteJour: null, debut: null, offre: false,
  temps: () => ({ duree: null, reste: null, attente: 0, seul: null, limite: 0 }),
};
const pause = (ms = 20) => new Promise((r) => setTimeout(r, ms));

it("l'enregistreur du navigateur refuse de démarrer : micro éteint et erreur dite", async () => {
  setLang("fr");
  const arret = vi.fn();
  const flux = { getTracks: () => [{ stop: arret }], getAudioTracks: () => [{ stop: arret }], getVideoTracks: () => [] };
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: async () => flux } }));
  class Casse {
    static isTypeSupported = () => true;
    constructor() {
      throw new DOMException("x", "NotSupportedError");
    }
  }
  vi.stubGlobal("MediaRecorder", Casse);
  const rejets = vi.fn();
  process.on("unhandledRejection", rejets);
  app = mount(Micro as never, { target: document.body, props: { ondone: () => {} } }) as Record<string, unknown>;
  flushSync();
  document.querySelector<HTMLButtonElement>("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
  await pause(50);
  flushSync();
  process.off("unhandledRejection", rejets);
  expect(arret).toHaveBeenCalled();
  expect(document.querySelector("[role=alert]")?.textContent).toBeTruthy();
  expect(rejets).not.toHaveBeenCalled();
});

it("caméra refusée pendant l'appel : l'erreur est dans l'écran d'appel, pas derrière", async () => {
  setLang("fr");
  faux.appel = { ...APPEL, etat: "dans", erreur: "camera" };
  app = mount(Appel as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  const p = document.querySelector("[data-appel=dans] [data-appel-camera]");
  expect(p?.textContent).toContain("Caméra refusée");
  expect(document.querySelector(".appel-err")).toBeNull();
});

it("personne n'a répondu : l'issue reste à l'écran, l'appel raccroché", () => {
  setLang("fr");
  faux.appel = { ...APPEL, appeles: new Map([[1, "absent"], [2, "refus"]]) };
  app = mount(Appel as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  expect(document.querySelector("[data-appel-issue]")?.textContent).toBe("P1 ne répond pasP2 a refusé l'appel");
});

it("sonnerie finie : « X vous appelle » quitte la zone d'annonce", async () => {
  setLang("fr");
  let lu = "";
  const fin = onAnnounce((x) => (lu = x));
  faux.appel = { ...APPEL, etat: "sonne", sonnerie: { de: 1, video: false } };
  app = mount(Appel as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  await vi.waitFor(() => expect(lu).toContain("P1 vous appelle"), 2000);
  faux.appel = { ...APPEL };
  vue.rev++;
  flushSync();
  expect(lu).toBe("");
  fin();
});

it("photo refusée par le serveur : ni annoncée ni gardée à l'écran, l'erreur est dite", async () => {
  setLang("fr");
  const dits: string[] = [];
  const fin = onAnnounce((x) => dits.push(x));
  app = mount(Membres as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
  const champ = document.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(champ, "files", { value: [new File(["x"], "a.jpg", { type: "image/jpeg" })] });
  champ.dispatchEvent(new Event("change", { bubbles: true }));
  await pause(1200);
  flushSync();
  expect(dits.filter((x) => x.includes("ajoutée"))).toEqual([]);
  expect(document.querySelector("[data-avatar-rond] img")).toBeNull();
  expect(document.querySelector("[data-salon-moi]")!.textContent).toMatch(/photo/i);
  fin();
});
