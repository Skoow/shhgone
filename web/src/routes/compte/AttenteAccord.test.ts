// @vitest-environment happy-dom
// Attente de l'accord de l'appareil habituel (D42-119) : ce qui la finit (refus, erreur définitive,
// page quittée) et ce qui ne la finit pas (serveur qui redémarre, limite de débit, page cachée).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLang } from "../../i18n/i18n.svelte";
import { demonter, monter } from "./pages.test-helper";

const C = vi.hoisted(() => ({ verifierAttente: vi.fn(), annulerAttente: vi.fn() }));
vi.mock("../../account/session.svelte", async (orig) => ({ ...(await orig<object>()), ...C }));
const { CompteError, account } = await import("../../account/session.svelte");
const { default: AttenteAccord } = await import("./AttenteAccord.svelte");

const onfin = vi.fn();
const onerreur = vi.fn();
let visible = "visible";
const pas = () => vi.advanceTimersByTimeAsync(5000);

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  setLang("fr");
  for (const f of [C.verifierAttente, C.annulerAttente, onfin, onerreur]) f.mockReset();
  C.annulerAttente.mockImplementation(() => void (account.attente = null));
  visible = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visible });
  account.attente = { fin: 1_800_000_000 };
  await monter(AttenteAccord, { onfin, onerreur, onannuler: vi.fn() });
});
afterEach(() => {
  demonter();
  account.attente = null;
  Reflect.deleteProperty(document, "visibilityState");
  vi.useRealTimers();
});

it("coupure, 502 et 429 : l'attente continue ; accord : finie", async () => {
  C.verifierAttente
    .mockRejectedValueOnce(new Error("reseau"))
    .mockRejectedValueOnce(new CompteError(502, "http_502"))
    .mockRejectedValueOnce(new CompteError(429, "rate", { retryAfterS: 5 }))
    .mockResolvedValue("ouvert");
  await pas();
  await pas();
  await pas();
  expect(C.verifierAttente).toHaveBeenCalledTimes(3);
  expect(onerreur).not.toHaveBeenCalled();
  expect(C.annulerAttente).not.toHaveBeenCalled();
  await pas();
  expect(onfin).toHaveBeenCalledWith("ouvert");
});

it("refus : l'attente est finie et dite", async () => {
  C.verifierAttente.mockRejectedValue(new CompteError(403, "appareil_refuse"));
  await pas();
  expect(C.annulerAttente).toHaveBeenCalled();
  expect(onerreur).toHaveBeenCalledOnce();
});

it("page cachée : rien n'est demandé, puis tout de suite au retour", async () => {
  C.verifierAttente.mockResolvedValue("attente");
  visible = "hidden";
  await pas();
  expect(C.verifierAttente).not.toHaveBeenCalled();
  visible = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  expect(C.verifierAttente).toHaveBeenCalledOnce();
});

it("page quittée pendant une vérification : attente oubliée, la réponse ne dit ni n'annule plus rien", async () => {
  let refuser = (_: Error) => undefined as void;
  C.verifierAttente.mockReturnValue(new Promise((_, ko) => (refuser = ko)));
  await pas();
  demonter();
  await vi.advanceTimersByTimeAsync(1);
  expect(C.annulerAttente).toHaveBeenCalledOnce();
  refuser(new Error("aucune_etape"));
  await vi.advanceTimersByTimeAsync(1);
  expect(C.annulerAttente).toHaveBeenCalledOnce();
  expect(onerreur).not.toHaveBeenCalled();
});
