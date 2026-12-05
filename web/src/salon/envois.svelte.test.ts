// File d'envoi des pièces du salon (décisions du propriétaire du 6 décembre, campagne d'essais :
// SM-3, SM-4, SM-6, SM-8) : deux voies, une pièce à la fois dans chacune ; échec gardé pour
// « Réessayer » ; « Annuler » coupe l'envoi en cours ou retire une pièce en attente.
import { describe, expect, it } from "vitest";
import { FileEnvois, voieDe, type Travail, type Voie } from "./envois.svelte";
import { AFFICHE_MAX } from "./pieces";

type Ctl = { fin: () => void; rate: (e: unknown) => void; signal: AbortSignal; phase: Parameters<Travail["executer"]>[1] };

function travaux() {
  const ctl = new Map<string, Ctl>();
  const echecs: string[] = [];
  let essais = 0;
  const t = (cle: string, voie: Voie): Travail => ({
    cle,
    voie,
    executer: (signal, phase) =>
      new Promise<void>((ok, ko) => {
        essais++;
        ctl.set(cle, { fin: ok, rate: ko, signal, phase });
        signal.addEventListener("abort", () => ko(new DOMException("Aborted", "AbortError")));
      }),
    echec: (code) => echecs.push(`${cle}:${code}`),
  });
  return { ctl, echecs, t, essais: () => essais };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("file d'envoi des pièces", () => {
  it("voies : petite jusqu'à 16 Mio, grosse au-delà", () => {
    expect(voieDe(AFFICHE_MAX)).toBe("petite");
    expect(voieDe(AFFICHE_MAX + 1)).toBe("grosse");
  });

  it("une photo n'attend pas derrière une vidéo (SM-8) ; une pièce à la fois par voie", async () => {
    const f = new FileEnvois(() => "x");
    const w = travaux();
    f.ajouter(w.t("video", "grosse"));
    f.ajouter(w.t("photo1", "petite"));
    f.ajouter(w.t("photo2", "petite"));
    await tick();
    expect([...w.ctl.keys()]).toEqual(["video", "photo1"]);
    expect(f.etats.get("photo2")).toEqual({ k: "attente" });
    w.ctl.get("photo1")!.phase({ k: "envoi" });
    expect(f.etats.get("photo1")).toEqual({ k: "envoi" });
    w.ctl.get("photo1")!.fin();
    await tick();
    expect(f.etats.has("photo1")).toBe(false);
    expect(w.ctl.has("photo2")).toBe(true);
    w.ctl.get("photo2")!.fin();
    w.ctl.get("video")!.fin();
    await f.calme();
    expect(f.etats.size).toBe(0);
  });

  it("échec : code gardé, « Réessayer » relance la même pièce ; « Tout réessayer » (SM-4)", async () => {
    const f = new FileEnvois((e) => (e as Error).message);
    const w = travaux();
    f.ajouter(w.t("a", "petite"));
    f.ajouter(w.t("b", "petite"));
    await tick();
    w.ctl.get("a")!.rate(new Error("quota"));
    await tick();
    w.ctl.get("b")!.rate(new Error("reseau"));
    await f.calme();
    expect(f.etats.get("a")).toEqual({ k: "echec", code: "quota" });
    expect(w.echecs).toEqual(["a:quota", "b:reseau"]);
    expect(f.reessayables()).toBe(2);
    expect(f.reessayer("a")).toBe(true);
    expect(f.reessayer("a")).toBe(false); // déjà en file
    expect(f.toutReessayer()).toBe(1);
    await tick();
    w.ctl.get("a")!.fin();
    await tick();
    w.ctl.get("b")!.fin();
    await f.calme();
    expect(f.etats.size).toBe(0);
    expect(w.essais()).toBe(4);
  });

  it("fichier trop lourd ou vocal trop long : pas de nouvel essai proposé", async () => {
    const f = new FileEnvois((e) => (e as Error).message);
    const w = travaux();
    f.ajouter(w.t("a", "grosse"));
    await tick();
    w.ctl.get("a")!.rate(new Error("trop_gros"));
    await f.calme();
    expect(f.reessayables()).toBe(0);
    expect(f.reessayer("a")).toBe(false);
  });

  it("« Annuler » : en cours, l'envoi est coupé sans échec ; en attente, la pièce quitte la file", async () => {
    const f = new FileEnvois(() => "x");
    const w = travaux();
    f.ajouter(w.t("a", "petite"));
    f.ajouter(w.t("b", "petite"));
    f.ajouter(w.t("c", "petite"));
    await tick();
    expect(f.annuler("b")).toBe(true);
    expect(f.annuler("a")).toBe(true);
    expect(w.ctl.get("a")!.signal.aborted).toBe(true);
    await tick();
    expect(w.echecs).toEqual([]);
    expect(f.etats.has("a")).toBe(false);
    expect(w.ctl.has("b")).toBe(false);
    expect(w.ctl.has("c")).toBe(true);
    expect(f.annuler("inconnue")).toBe(false);
    f.vider();
    expect(w.ctl.get("c")!.signal.aborted).toBe(true);
    await f.calme();
    expect(f.etats.size).toBe(0);
  });
});
