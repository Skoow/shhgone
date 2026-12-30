// @vitest-environment happy-dom
// Conversation affichée : attente d'un arrivant, pseudonyme refusé pendant un appel.
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { setLang, t } from "../../i18n/i18n.svelte";

const faux = vi.hoisted(() => ({ conv: null as unknown }));
vi.mock("../../salon/salon.svelte", async (orig) => ({ ...(await orig<typeof import("../../salon/salon.svelte")>()), conversation: () => faux.conv }));
const { vue } = await import("../../salon/salon.svelte");
const { Conversation: Fil } = await import("../../salon/conversation");
const Conversation = (await import("./Conversation.svelte")).default;

let app: Record<string, unknown> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  app = null;
  document.body.innerHTML = "";
});
function afficher() {
  setLang("fr");
  faux.conv = new Fil(1, (p) => p);
  Object.assign(vue, { etape: "conversation", monPseudo: "Hugo", connexion: "ouvert", dansLeGroupe: false, createur: false });
  app = mount(Conversation as never, { target: document.body }) as Record<string, unknown>;
  flushSync();
}
const bandeau = () => document.querySelector(".bandeau")?.textContent;

it("entrée en attente, personne en ligne : dit qui la débloque, sans inventer de cause", () => {
  afficher();
  expect(bandeau()).toBe("Entrée dans la discussion en cours. Vos messages partiront ensuite. Si l'attente dure, vous entrerez dès qu'un membre sera en ligne.");
  setLang("en");
  flushSync();
  expect(bandeau()).toBe("Entering the chat. Your messages will leave then. If this takes long, you will get in as soon as a member is online.");
  vue.dansLeGroupe = true;
  flushSync();
  expect(bandeau()).toBeUndefined();
});

it("pseudonyme refusé pendant un appel : le champ s'ouvre dans la conversation, avec la raison", () => {
  afficher();
  expect(document.querySelector("[data-salon-moi]")).toBeNull();
  vue.monPseudo = null;
  flushSync();
  const moi = document.querySelector("[data-salon-moi]")!;
  expect(moi.querySelector("input:not([type=file])")).not.toBeNull();
  expect(moi.textContent).toContain(t("salon.pseudo.err.refuse"));
});
