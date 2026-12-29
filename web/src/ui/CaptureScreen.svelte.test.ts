// @vitest-environment happy-dom
// Caméra (CaptureScreen) : la fermeture voulue (Échap → « cancel ») remet `open` à faux tout de
// suite, sans attendre l'événement « close » (tâche suivante) : un nouveau clic aussitôt après
// rouvre toujours la boîte. Sans enregistrement vidéo (`canVideo` faux), l'erreur de la caméra
// propose aussi une vidéo du système.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { surPopCouche } from "../app/precedent";
import { setLang } from "../i18n/i18n.svelte";
import CaptureScreen from "./CaptureScreen.svelte";

const M = vi.hoisted(() => ({ reel: true, enregistreur: true, photo: async () => new Blob(["photo"]) }));
vi.mock("../media/capture", async (orig) => {
  const vrai = await orig<typeof import("../media/capture")>();
  return {
    ...vrai,
    openStream: (...a: Parameters<typeof vrai.openStream>) => (M.reel ? vrai.openStream(...a) : Promise.resolve(new MediaStream())),
    stopStream: (s: MediaStream | null) => void (M.reel && vrai.stopStream(s)),
    snapshot: () => M.photo(),
    pickMime: () => ({ mime: "video/webm", ext: "webm" }),
    startRecorder: () => {
      if (!M.enregistreur) throw new DOMException("piste coupée", "InvalidStateError");
      return { elapsedMs: () => 1000, stop: async () => new Blob(["video"]), cancel: () => undefined };
    },
  };
});
vi.mock("../media/strip-capture", () => ({ stripCaptureMeta: async (blob: Blob) => ({ blob, stripped: false }) }));

let c: Record<string, unknown> | undefined;
beforeEach(() => {
  setLang("fr");
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  if (c) void unmount(c);
  c = undefined;
  M.reel = M.enregistreur = true;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

function setup(getUserMedia: () => Promise<MediaStream>, canVideo: boolean) {
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  const props = $state({ open: false, canVideo, ondone: vi.fn(), onfallback: vi.fn() });
  c = mount(CaptureScreen as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
  return props;
}

describe("CaptureScreen", () => {
  it("Échap (cancel) : open repasse à faux tout de suite", () => {
    const props = setup(() => new Promise<MediaStream>(() => undefined), false);
    props.open = true;
    flushSync();
    const dlg = document.querySelector("dialog")!;
    expect(dlg.open).toBe(true);
    dlg.dispatchEvent(new Event("cancel", { cancelable: true }));
    flushSync();
    expect(props.open).toBe(false);
  });

  it("canVideo faux, caméra refusée : « Choisir une photo » et aussi une vidéo du système", async () => {
    const props = setup(() => Promise.reject(new DOMException("non", "NotAllowedError")), false);
    props.open = true;
    flushSync();
    await vi.waitFor(() => expect(document.querySelector("[role=alert]")).not.toBeNull());
    const labels = [...document.querySelectorAll("[role=alert] button")].map((b) => b.textContent?.trim());
    expect(labels).toContain("Choisir une vidéo");
    const video = [...document.querySelectorAll<HTMLButtonElement>("[role=alert] button")].find((b) => b.textContent?.trim() === "Choisir une vidéo")!;
    video.click();
    flushSync();
    expect(props.onfallback).toHaveBeenCalledWith("video");
  });

  it("canVideo vrai : pas de bouton vidéo en plus (la bascule Vidéo existe)", async () => {
    const props = setup(() => Promise.reject(new DOMException("non", "NotAllowedError")), true);
    props.open = true;
    flushSync();
    await vi.waitFor(() => expect(document.querySelector("[role=alert]")).not.toBeNull());
    const labels = [...document.querySelectorAll("[role=alert] button")].map((b) => b.textContent?.trim());
    expect(labels).not.toContain("Choisir une vidéo");
  });

  it("fermée pendant la prise de vue : la photo qui arrive ensuite n'est ni montrée ni rendue", async () => {
    M.reel = false;
    const adresse = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    let arriver!: (b: Blob) => void;
    const avant = M.photo;
    M.photo = () => new Promise<Blob>((ok) => (arriver = ok));
    const props = setup(() => Promise.reject(new Error("inutilisé")), false);
    props.open = true;
    flushSync();
    await vi.waitFor(() => (flushSync(), expect(document.querySelector<HTMLButtonElement>(".shutter")!.disabled).toBe(false)));
    document.querySelector<HTMLButtonElement>(".shutter")!.click();
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    document.querySelector("dialog")!.dispatchEvent(new Event("close"));
    flushSync();
    M.photo = avant;
    arriver(new Blob(["photo"]));
    await new Promise((r) => setTimeout(r, 20));
    expect(adresse).not.toHaveBeenCalled();
    expect(props.ondone).not.toHaveBeenCalled();
  });

  it("vidéo non nettoyée abandonnée : l'avertissement ne reste pas pour la photo suivante", async () => {
    M.reel = false;
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    const props = setup(() => Promise.reject(new Error("inutilisé")), true);
    const declencher = async () => {
      await vi.waitFor(() => (flushSync(), expect(document.querySelector<HTMLButtonElement>(".shutter")!.disabled).toBe(false)));
      document.querySelector<HTMLButtonElement>(".shutter")!.click();
      flushSync();
    };
    const revue = () => vi.waitFor(() => (flushSync(), expect(document.querySelector(".shutter")).toBeNull()));
    const alerte = () => document.querySelector("[role=alert]");
    props.open = true;
    flushSync();
    await vi.waitFor(() => expect(document.querySelectorAll(".mode")).toHaveLength(2));
    document.querySelectorAll<HTMLButtonElement>(".mode")[1]!.click();
    await declencher();
    await vi.waitFor(() => (flushSync(), expect(document.querySelector(".shutter")!.getAttribute("aria-label")).toMatch(/Arrêter/)));
    await declencher();
    await revue();
    expect(alerte()).not.toBeNull();
    document.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    document.querySelector("dialog")!.dispatchEvent(new Event("close"));
    flushSync();
    props.open = true;
    flushSync();
    await declencher();
    await revue();
    expect(alerte()).toBeNull();
  });

  it("enregistreur refusé par l'appareil : dit à l'écran, avec « Réessayer »", async () => {
    M.reel = M.enregistreur = false;
    const props = setup(() => Promise.reject(new Error("inutilisé")), true);
    props.open = true;
    flushSync();
    await vi.waitFor(() => expect(document.querySelectorAll(".mode")).toHaveLength(2));
    document.querySelectorAll<HTMLButtonElement>(".mode")[1]!.click();
    await vi.waitFor(() => (flushSync(), expect(document.querySelector<HTMLButtonElement>(".shutter")!.disabled).toBe(false)));
    document.querySelector<HTMLButtonElement>(".shutter")!.click();
    flushSync();
    expect(document.querySelector("[role=alert]")).not.toBeNull();
  });

  it("« Précédent » ferme la caméra, pas la page", async () => {
    const props = setup(() => new Promise<MediaStream>(() => undefined), false);
    props.open = true;
    flushSync();
    history.replaceState(null, ""); // entrée d'avant la caméra
    expect(surPopCouche()).toBe(true);
    document.querySelector("dialog")!.dispatchEvent(new Event("close"));
    flushSync();
    expect(props.open).toBe(false);
  });
});
