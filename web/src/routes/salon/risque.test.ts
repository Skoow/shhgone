// @vitest-environment happy-dom
// Pièce reçue qui peut exécuter du code (.exe, .svg…) : avertissement avant le téléchargement, dans
// la conversation et dans « Fichiers », comme pour les partages.
import { flushSync, mount, tick, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { Conversation, type Bulle } from "../../salon/conversation";

const m = vi.hoisted(() => ({ enregistrer: vi.fn(async () => undefined), archive: vi.fn(async () => null), conv: null as unknown }));
vi.mock("../../salon/salon.svelte", async (orig) => {
  const { isRiskyName } = await import("../../transfer/safety");
  return {
    ...(await orig<typeof import("../../salon/salon.svelte")>()),
    conversation: () => m.conv,
    enregistrerPiece: m.enregistrer,
    telechargerArchive: m.archive,
    moteur: () => ({ nettoyerNom: (n: string) => n }),
    pieceRisquee: (b: Bulle) => !b.moi && isRiskyName(b.piece!.nom),
  };
});
const Piece = (await import("./Piece.svelte")).default;
const Fichiers = (await import("./Fichiers.svelte")).default;

let app: Record<string, unknown> | null = null;
function conversation(...noms: string[]): Bulle[] {
  const c = new Conversation(0, () => "");
  c.liste([0, 1], 0);
  noms.forEach((nom, i) => {
    c.message(i + 1, 1, 1, { id: new Uint8Array(16).fill(i + 1), heureMs: 1, regle: 0, message: { k: "texte", x: "" } });
    const b = c.elements.at(-1) as Bulle;
    b.piece = { nom, mime: "application/octet-stream", taille: 10, sorte: "fichier", dureeMs: null, ref: {} as never, progres: null };
  });
  m.conv = c;
  return c.elements as Bulle[];
}
function montrer(composant: unknown, props: Record<string, unknown> = {}): void {
  setLang("fr");
  app = mount(composant as never, { target: document.body, props }) as Record<string, unknown>;
  flushSync();
}
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
const bouton = (re: RegExp) => [...document.querySelectorAll("button")].find((b) => re.test((b.getAttribute("aria-label") ?? b.textContent!).trim()))!;
async function cliquer(re: RegExp): Promise<void> {
  bouton(re).click();
  await tick();
  flushSync();
}

describe("pièce risquée reçue", () => {
  it.each(["outil.exe", "logo.svg"])("conversation, %s : rien ne part avant « Télécharger quand même »", async (nom) => {
    montrer(Piece, { b: conversation(nom)[0] });
    await cliquer(/^Enregistrer$/);
    expect(m.enregistrer).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("peut exécuter du code sur votre appareil");
    await cliquer(/^Télécharger quand même$/);
    expect(m.enregistrer).toHaveBeenCalledTimes(1);
  });
  it("conversation, notes.pdf : enregistré tout de suite", async () => {
    montrer(Piece, { b: conversation("notes.pdf")[0] });
    await cliquer(/^Enregistrer$/);
    expect(m.enregistrer).toHaveBeenCalledTimes(1);
  });
  it("Fichiers : un fichier, puis une archive ; « Annuler » ne télécharge rien", async () => {
    conversation("outil.exe", "notes.pdf");
    montrer(Fichiers);
    await cliquer(/^Télécharger.*outil\.exe/);
    expect(m.enregistrer).not.toHaveBeenCalled();
    await cliquer(/^Annuler$/);
    expect(m.enregistrer).not.toHaveBeenCalled();
    await cliquer(/^Sélectionner$/);
    await cliquer(/^Tout sélectionner$/);
    await cliquer(/^Télécharger \(2\)$/);
    expect(m.archive).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Ces fichiers peuvent exécuter du code sur votre appareil\u202f: outil.exe.");
    await cliquer(/^Télécharger quand même$/);
    expect(m.archive).toHaveBeenCalledTimes(1);
  });
});
