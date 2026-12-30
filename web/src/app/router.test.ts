// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { ADRESSES_ARRETEES, ANCIENNES, href, match, navigate, otherEntry, router, setEntry } from "./router.svelte";

const KEY = "A".repeat(42) + "Q"; // 43 caractères base64url : la forme d'une ancienne clé de partage

describe("match", () => {
  it("accueil, pages d'information et leur version anglaise", () => {
    expect(match("/")).toEqual({ name: "home" });
    for (const [p, name] of [["/security", "securite"], ["/privacy", "confidentialite"], ["/terms", "conditions"], ["/legal", "mentions"], ["/report", "signaler"], ["/verify", "verifier"], ["/contact", "contact"], ["/status", "etat"]] as const) {
      expect(match(p)).toEqual({ name });
      expect(match(`${p}.html`), `${p}.html`).toEqual({ name });
    }
    expect(match("/en/contact", "/", true)).toEqual({ name: "contact" });
    expect(match("/en/verify", "/", true)).toEqual({ name: "verifier" });
    expect(otherEntry("/verify")).toBe(true);
    expect(href("/verify", "en", true)).toBe("/en/verify");
  });

  it("pages du compte ; adresses voisines → 404", () => {
    expect(match("/account")).toEqual({ name: "compte" });
    expect(match("/account/profile")).toEqual({ name: "compte" });
    expect(match("/account/sign-in")).toEqual({ name: "connexion" });
    expect(match("/account/recovery")).toEqual({ name: "recuperation" });
    for (const p of ["/account/", "/account/x", "/account/sign-in/", "/account/sign-in/x", "/Compte", "/account/Connexion", "/comptes", "/account/settings"])
      expect(match(p), p).toEqual({ name: "notfound" });
  });

  it("chaque adresse de l'ancien service → la même page « Ce service est arrêté »", () => {
    for (const p of ["/s", "/s.html", "/send", "/shares", "/room", "/room/new", "/rooms", "/pricing", "/pricing.html", "/pricing/buy", "/pricing/gift", "/pricing/return", "/account/sign-up", "/signup", "/sign-up", "/register"]) {
      expect(ADRESSES_ARRETEES, p).toContain(p);
      expect(match(p), p).toEqual({ name: "arrete" });
    }
  });

  it("adresses inconnues → 404", () => {
    for (const p of ["/s/AbC_-1", "/m/xyz", "/s/", "/S", "/ss", "/s/a/b", "/inconnu", "/security/x", "//", "/s/é", "/downloads", "/en/", "/en/send"]) expect(match(p, "/", true), p).toEqual({ name: "notfound" });
  });

  it("avec une base de dépôt", () => {
    const base = "/shhdrop/";
    expect(match("/shhdrop/", base)).toEqual({ name: "home" });
    expect(match("/shhdrop", base)).toEqual({ name: "home" });
    expect(match("/shhdrop/security", base)).toEqual({ name: "securite" });
    expect(match("/shhdrop/s", base)).toEqual({ name: "arrete" });
    expect(match("/", base)).toEqual({ name: "notfound" });
    expect(match("/shhdropx/", base)).toEqual({ name: "notfound" });
  });
});

describe("navigate", () => {
  it("met à jour l'adresse et la route, sans rechargement ; l'accueil, autre fichier, est chargé", () => {
    navigate("/account");
    expect(location.pathname).toBe("/account");
    expect(router.current).toEqual({ name: "compte" });
    navigate("/account/sign-in");
    expect(router.current).toEqual({ name: "connexion" });
    const assign = vi.spyOn(location, "assign").mockImplementation(() => undefined);
    try {
      navigate("/");
      expect(assign).toHaveBeenCalledWith("/");
      expect(router.current).toEqual({ name: "connexion" });
    } finally {
      assign.mockRestore();
    }
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toEqual({ name: "home" });
  });

  it("replace vers un autre fichier HTML : l'entrée d'historique est remplacée, pas ajoutée", () => {
    const assign = vi.spyOn(location, "assign").mockImplementation(() => undefined);
    const replace = vi.spyOn(location, "replace").mockImplementation(() => undefined);
    try {
      navigate("/security", { replace: true });
      expect(replace).toHaveBeenCalledWith("/security");
      expect(assign).not.toHaveBeenCalled();
    } finally {
      assign.mockRestore();
      replace.mockRestore();
    }
  });

  it("accueil, application, pages d'information : trois fichiers HTML", () => {
    try {
      expect([otherEntry("/"), otherEntry("/security"), otherEntry("/account"), otherEntry("/s")]).toEqual([true, true, false, false]);
      setEntry("pages");
      expect([otherEntry("/"), otherEntry("/security"), otherEntry("/account")]).toEqual([true, false, true]);
      setEntry("accueil");
      expect([otherEntry("/"), otherEntry("/security"), otherEntry("/account")]).toEqual([false, true, true]);
    } finally {
      setEntry("app");
    }
  });

  it("refuse tout ce qui n'est pas un chemin interne, sans requête ni « # »", () => {
    for (const p of ["//evil.example/x", "https://evil.example/", "securite", "/\\evil", "/a#k", "/s/x?y=1", "/account/sign-in?next=x", `/#${KEY}`]) expect(() => navigate(p), p).toThrow();
    expect(location.pathname).toBe("/");
  });

  it("popstate resynchronise la route ; sans changement, router.current n'est pas réaffecté (ni focus volé)", () => {
    navigate("/account");
    const before = router.current;
    history.replaceState(null, "", "/account#ancre");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toBe(before);
    history.replaceState(null, "", `/s#${KEY}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toEqual({ name: "arrete" });
    expect(JSON.stringify(router.current)).not.toContain(KEY);
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toEqual({ name: "home" });
  });

  it("anciennes adresses du compte : remplacées par la page actuelle", () => {
    for (const [de, vers] of Object.entries(ANCIENNES)) {
      history.replaceState(null, "", de);
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(location.pathname, de).toBe(vers);
    }
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});
