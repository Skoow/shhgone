// @vitest-environment happy-dom
// « Inviter » (messagerie du 9 décembre, §1) : après un rechargement, le mot de passe n'est plus
// en mémoire ; pour le créateur, la feuille reprend le lien et le mot de passe gardés scellés
// avec le retour dans la liste du compte (D42-113, 4), le mot de passe masqué. Jamais pour un
// salon rejoint, ni sans mot de passe gardé.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { exclureSiege, vue } from "../../salon/salon.svelte";
import { mesPartages } from "../../storage/partages.svelte";
import type { Partage } from "../../storage/partages";
import { salonOuvert } from "./ouvert.svelte";
import { fr } from "../../i18n/fr";
import { qrPath } from "../../qr/qr";
import Invitez from "./Invitez.svelte";

vi.mock("../../salon/salon.svelte", async (vrai) => ({ ...(await vrai<object>()), exclureSiege: vi.fn() }));

const FRAGMENT = "#c" + "c".repeat(43);
const MDP = "Abcdef-1234";
let app: Record<string, unknown> | null = null;

function entree(o: Partial<Partage> = {}): Partage {
  return { id: "e1", sorte: "salon", invitation: "https://x.example/room" + FRAGMENT, retour: { mdp: MDP }, ...o } as unknown as Partage;
}

async function montrer(p: Partage, createur = true) {
  setLang("fr");
  vue.pret = null;
  vue.nouvelleInvitation = null;
  vue.createur = createur;
  mesPartages.liste = [p];
  salonOuvert.id = p.id;
  app = mount(Invitez as never, { target: document.body }) as Record<string, unknown>;
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
}

afterEach(() => {
  if (app) void unmount(app);
  app = null;
  vue.createur = false;
  mesPartages.liste = [];
  salonOuvert.id = null;
  document.body.innerHTML = "";
});

describe("Inviter : mot de passe gardé (D42-113)", () => {
  it("créateur, après un rechargement : lien et mot de passe gardés, le mot de passe masqué", async () => {
    await montrer(entree());
    const champs = [...document.querySelectorAll(".cf")];
    expect(champs).toHaveLength(2);
    expect(champs[0]!.textContent).toContain(location.origin + "/room" + FRAGMENT);
    const mdp = document.querySelector("[data-room-password] .cf")!;
    expect(mdp.querySelector("[data-masked]")!.textContent).toBe("•".repeat(MDP.length));
    expect(document.body.textContent).not.toContain(MDP);
    expect(document.querySelector("[data-invitez-sans]")).toBeNull();
    // QR replié, du lien seul.
    expect(document.querySelector("details.qr")!.hasAttribute("open")).toBe(false);
    expect(document.querySelector("details.qr path.ink")!.getAttribute("d")).toBe(qrPath(location.origin + "/room" + FRAGMENT).d);
  });

  it("sans mot de passe gardé (salon créé avant le 9 décembre) : nouveau lien proposé", async () => {
    await montrer(entree({ retour: {} } as Partial<Partage>));
    expect(document.querySelector("[data-room-password]")).toBeNull();
    expect(document.querySelector("[data-invitez-sans]")).not.toBeNull();
  });

  it("salon rejoint (pas créateur) : rien du coffre n'est montré", async () => {
    await montrer(entree(), false);
    expect(document.querySelector(".cf")).toBeNull();
    expect(document.body.textContent).not.toContain(MDP);
  });
});

describe("Inviter : nouveau lien", () => {
  it.each([
    ["occupied", "salon.gestion.err.occupied"],
    ["internal", "salon.gestion.err.generique"],
  ] as const)("confirmé, refus %s dit à l'écran", async (reponse, cle) => {
    vi.mocked(exclureSiege).mockClear().mockResolvedValueOnce(reponse);
    await montrer(entree());
    for (const appels of [0, 1]) {
      [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === fr["salon.invitation.nouvelle"]).at(-1)!.click();
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
      flushSync();
      expect(exclureSiege).toHaveBeenCalledTimes(appels);
    }
    expect(document.body.textContent).toContain(fr[cle]);
  });
});

describe("Inviter : QR code (audit visuel B8)", () => {
  it("« Afficher le QR code », puis « Masquer le QR code » une fois ouvert", async () => {
    await montrer(entree());
    const d = document.querySelector<HTMLDetailsElement>("details.qr")!;
    expect(d.querySelector("summary")!.textContent).toBe("Afficher le QR code");
    d.open = true;
    d.dispatchEvent(new Event("toggle"));
    flushSync();
    expect(d.querySelector("summary")!.textContent).toBe("Masquer le QR code");
  });
});
