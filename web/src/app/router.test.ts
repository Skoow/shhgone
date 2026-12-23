// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { apresConnexion, arrivee, avecSuite, href, match, moveToLinkPage, navigate, offreChoisie, otherEntry, router, setEntry, shownPath, suite } from "./router.svelte";

const KEY = "A".repeat(42) + "Q"; // 43 caractères base64url (forme seulement)

describe("match", () => {
  it("accueil et pages fixes", () => {
    expect(match("/")).toEqual({ name: "home" });
    expect(match("/security")).toEqual({ name: "securite" });
    expect(match("/privacy")).toEqual({ name: "confidentialite" });
    // « Vérifier cette version » (spec §28.4) : section de la page Sécurité ; « /verify » reste une
    // adresse bilingue, servie par son fichier, qui ouvre la page Sécurité à cette section.
    expect(match("/verify")).toEqual({ name: "verifier" });
    // Contact : page d'information bilingue, servie par son fichier.
    expect(match("/contact")).toEqual({ name: "contact" });
    expect(match("/contact.html")).toEqual({ name: "contact" });
    expect(match("/en/contact", "", "/", false, false, false, true)).toEqual({ name: "contact" });
    expect(otherEntry("/contact")).toBe(true);
    expect(href("/contact", "en", true)).toBe("/en/contact");
    expect(match("/verify.html")).toEqual({ name: "verifier" });
    expect(match("/en/verify", "", "/", false, false, false, true)).toEqual({ name: "verifier" });
    expect(otherEntry("/verify")).toBe(true);
    expect(href("/verify", "en", true)).toBe("/en/verify");
    // Page d'envoi vide (retours DROP) : « Commencer » y mène ; un « # » n'y ouvre rien.
    expect(match("/send")).toEqual({ name: "envoyer" });
    expect(match("/send", `#${KEY}`)).toEqual({ name: "envoyer" });
    // « Partages » (spec §33, D42-30).
    expect(match("/shares")).toEqual({ name: "envois" });
    // Page « Téléchargements » retirée (D42-33) : introuvable ; « Salons » seulement avec les salons.
    expect(match("/downloads")).toEqual({ name: "notfound" });
    expect(match("/rooms", "", "/", false, true, true)).toEqual({ name: "salons" });
    expect(match("/rooms", "", "/", false, true, false)).toEqual({ name: "notfound" });
  });

  it("spec §41.4 : rechargement d'une ouverture déverrouillée (marque + octroi gardé) → ouverture ; sinon accueil", () => {
    expect(match("/", "", "/", true)).toEqual({ name: "open" });
    expect(match("/", "", "/", false)).toEqual({ name: "home" });
    expect(match("/security", "", "/", true)).toEqual({ name: "securite" });
  });

  it("ancienne forme à la racine (refusée) : « / » + fragment, quel qu'il soit → accueil (App retire le « # ») ; la clé n'est pas gardée", () => {
    for (const h of [`#${KEY}`, `#m${KEY}`, `#${KEY}.YUMzIWNENT8jRmc`, `#${KEY}.`, `#${KEY.slice(0, 20)}`, `#x${KEY}`, "", "#", "#contenu"])
      expect(match("/", h), h).toEqual({ name: "home" });
    expect(JSON.stringify(match("/", `#${KEY}`))).not.toContain(KEY);
  });

  it("fragment de bonne forme ailleurs qu'à la racine : pas d'ouverture", () => {
    expect(match("/security", `#${KEY}`)).toEqual({ name: "securite" });
    expect(match("/x", `#${KEY}`)).toEqual({ name: "notfound" });
  });

  it("liens sous /s : partage, mot de passe du QR et lien coupé → ouverture ; gestion → gestion ; sans fragment → ouverture (lien incomplet)", () => {
    expect(match("/s", `#${KEY}`)).toEqual({ name: "open" });
    expect(match("/s", `#m${KEY}`)).toEqual({ name: "manage" });
    expect(match("/s", `#${KEY}.YWJj`)).toEqual({ name: "open" });
    expect(match("/s", `#${KEY.slice(0, 30)}`)).toEqual({ name: "open" });
    expect(match("/s", "")).toEqual({ name: "open" });
    expect(match("/shhdrop/s", `#m${KEY}`, "/shhdrop/")).toEqual({ name: "manage" });
  });

  it("anciens liens /s/{id}, /m/{id} (aucune compatibilité) et adresses inconnues → 404", () => {
    for (const p of ["/s/AbC_-1", "/m/xyz", "/s/", "/S", "/ss", "/s/a/b", "/inconnu", "/security/x", "//", "/s/é"]) {
      expect(match(p), p).toEqual({ name: "notfound" });
      expect(match(p, `#${KEY}`), p).toEqual({ name: "notfound" });
    }
  });

  it("avec une base de dépôt (démo)", () => {
    const base = "/shhdrop/";
    expect(match("/shhdrop/", `#${KEY}`, base)).toEqual({ name: "home" }); // ancienne forme refusée
    expect(match("/shhdrop/s", `#${KEY}`, base)).toEqual({ name: "open" });
    expect(match("/shhdrop/", "", base)).toEqual({ name: "home" });
    expect(match("/shhdrop", "", base)).toEqual({ name: "home" });
    expect(match("/shhdrop/security", "", base)).toEqual({ name: "securite" });
    expect(match("/shhdrop/send", "", base)).toEqual({ name: "envoyer" });
    expect(match("/shhdrop/shares", "", base)).toEqual({ name: "envois" });
    expect(match("/shhdrop/downloads", "", base)).toEqual({ name: "notfound" });
    expect(match("/", `#${KEY}`, base)).toEqual({ name: "notfound" });
    expect(match("/shhdropx/", `#${KEY}`, base)).toEqual({ name: "notfound" });
  });
});

// Pages du compte seulement si __COMPTES__ (sinon la même 404 qu'une
// adresse inconnue) ; « ?next=room » seul paramètre, et aucune donnée dans l'adresse.
describe("pages du compte", () => {
  const C = (p: string, base = "/") => match(p, "", base, false, true);
  it("avec __COMPTES__ : /account, inscription, connexion, recuperation ; /account/profile → la page Compte", () => {
    expect(C("/account")).toEqual({ name: "compte" });
    expect(C("/account/sign-up")).toEqual({ name: "inscription" });
    expect(C("/account/sign-in")).toEqual({ name: "connexion" });
    expect(C("/account/recovery")).toEqual({ name: "recuperation" });
    expect(C("/account/profile")).toEqual({ name: "compte" });
    expect(C("/shhdrop/account/sign-in", "/shhdrop/")).toEqual({ name: "connexion" });
    // Un « # » n'ouvre rien ici (App le retire).
    expect(match("/account/sign-in", `#${KEY}`, "/", false, true)).toEqual({ name: "connexion" });
  });
  it("adresses voisines → 404", () => {
    for (const p of ["/account/", "/account/x", "/account/sign-in/", "/account/sign-in/x", "/Compte", "/account/Connexion", "/comptes", "/account/settings"])
      expect(C(p), p).toEqual({ name: "notfound" });
  });
  it("sans __COMPTES__ (défaut, démo) : toutes → 404", () => {
    for (const p of ["/account", "/account/sign-up", "/account/sign-in", "/account/recovery", "/account/profile"]) {
      expect(match(p), p).toEqual({ name: "notfound" });
      expect(match(p, "", "/", false, false), p).toEqual({ name: "notfound" });
    }
  });
  it("suite : « ?next=room » exactement, sinon rien", () => {
    expect(suite("?next=room")).toBe("salon");
    for (const q of ["", "?", "?next=", "?next=Salon", "?next=room&x=1", "?x=1&next=salon", "?next=room#k", "?email=lea@exemple.fr"]) expect(suite(q), q).toBeNull();
    // D42-65 : l'offre choisie (compte exigé pour acheter), exactement.
    expect(suite("?next=plus-month")).toBe("plus-month");
    expect(suite("?next=pro-year")).toBe("pro-year");
    for (const q of ["?next=gold-month", "?next=plus", "?next=plus-month&x=1", "?next=PLUS-month"]) expect(suite(q), q).toBeNull();
    expect(offreChoisie("?offer=plus-year")).toBe("plus-year");
    for (const q of ["", "?offer=", "?offer=plus", "?offer=pro-week", "?next=plus-month"]) expect(offreChoisie(q), q).toBeNull();
    expect(avecSuite("/account/sign-in", "plus-month")).toBe("/account/sign-in?next=plus-month");
    expect(avecSuite("/account/sign-up", "salon")).toBe("/account/sign-up?next=room");
    expect(avecSuite("/account/sign-up", null)).toBe("/account/sign-up");
    expect(apresConnexion("pro-year", "/")).toBe("/pricing/buy?offer=pro-year");
    expect(apresConnexion("salon", "/", true)).toBe("/room/new");
    expect(apresConnexion("salon", "/", false)).toBe("/");
    expect(apresConnexion(null, "/")).toBe("/");
    expect(arrivee(true)).toBe("/rooms");
    expect(arrivee(false)).toBe("/send");
    // COMPTE-21 (6 décembre) : « ?next=pricing » ramène à la page Offres.
    expect(suite("?next=pricing")).toBe("offres");
    expect(avecSuite("/account/sign-in", "offres")).toBe("/account/sign-in?next=pricing");
    expect(apresConnexion("offres", "/")).toBe("/pricing");
    // « /pricing/buy » : page de l'application, avec le compte seulement.
    expect(match("/pricing/buy", "", "/", false, true)).toEqual({ name: "achat" });
    expect(match("/pricing/buy", "", "/", false, false)).toEqual({ name: "notfound" });
  });
  it("navigate : « ?next=room » ou une offre (D42-65) admis sur la connexion, l'inscription et la récupération ; « ?offer= » sur /pricing/buy seulement", () => {
    navigate("/account/sign-in?next=room");
    expect(location.pathname + location.search).toBe("/account/sign-in?next=room");
    navigate("/account/sign-up?next=room");
    expect(location.search).toBe("?next=room");
    navigate("/account/recovery?next=plus-month");
    expect(location.search).toBe("?next=plus-month");
    for (const p of ["/account/sign-in?next=x", "/account/sign-in?email=a@b.fr", "/security?next=room", "/account/sign-in?next=room#k", "/account/sign-in?next=plus", "/pricing?offer=plus-month", "/pricing/buy?offer=gold-month", "/account?next=plus-month"])
      expect(() => navigate(p), p).toThrow();
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});

describe("navigate", () => {
  it("met à jour l'adresse et la route, sans rechargement", () => {
    navigate("/send");
    expect(location.pathname).toBe("/send");
    expect(router.current).toEqual({ name: "envoyer" });
    navigate("/shares");
    expect(location.pathname).toBe("/shares");
    expect(router.current).toEqual({ name: "envois" });
    // L'accueil a sa propre page (src/accueil/main.ts) : chargement complet.
    const assign = vi.spyOn(location, "assign").mockImplementation(() => undefined);
    try {
      navigate("/");
      expect(assign).toHaveBeenCalledWith("/");
      expect(router.current).toEqual({ name: "envois" });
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

  // Pages séparées : une page d'information a son propre fichier HTML ; depuis
  // l'application, y aller charge cette page (et inversement), sans toucher au routeur.
  it("vers l'autre fichier HTML (application ↔ page d'information) : chargement complet", () => {
    const assign = vi.spyOn(location, "assign").mockImplementation(() => undefined);
    try {
      navigate("/security");
      expect(assign).toHaveBeenCalledWith("/security");
      expect(router.current).toEqual({ name: "home" });
      expect(otherEntry("/pricing")).toBe(true);
      expect(otherEntry("/shares")).toBe(false);
      setEntry("pages");
      expect(otherEntry("/pricing")).toBe(false);
      expect(otherEntry("/")).toBe(true);
      expect(match("/security.html", "")).toEqual({ name: "securite" });
      expect(match("/pricing.html", "")).toEqual({ name: "offres" });
      // Accès offert : écran de l'application (le compte y est ouvert), le pass après « # ».
      expect(match("/pricing/gift", "#" + "A".repeat(43))).toEqual({ name: "offert" });
      expect(otherEntry("/pricing/gift")).toBe(true);
      // Accueil : sa propre page, autre fichier que l'application et les pages d'information.
      setEntry("accueil");
      expect(otherEntry("/")).toBe(false);
      expect(otherEntry("/send")).toBe(true);
      expect(otherEntry("/security")).toBe(true);
      setEntry("app");
      expect(otherEntry("/")).toBe(true);
    } finally {
      setEntry("app");
      assign.mockRestore();
    }
  });

  // Page « /s » : ouverture et gestion dans leur propre fichier HTML.
  it("page /s : autre fichier HTML que l'application et les pages d'information", () => {
    expect(otherEntry("/s")).toBe(true);
    setEntry("s");
    try {
      expect(otherEntry("/s")).toBe(false);
      expect(otherEntry("/")).toBe(true);
      expect(otherEntry("/send")).toBe(true);
      expect(otherEntry("/security")).toBe(true);
    } finally {
      setEntry("app");
    }
  });

  it("ancienne forme à la racine (refusée) : l'accueil, jamais l'ouverture ni la page /s", () => {
    const calls: string[] = [];
    const loc = (pathname: string, hash: string) => ({ pathname, hash, replace: (u: string) => void calls.push(u) });
    for (const h of [`#${KEY}`, `#m${KEY}`, `#${KEY}.YWJj`, `#${KEY.slice(0, 30)}`]) {
      expect(match("/", h).name, h).toBe("home");
      expect(moveToLinkPage(loc("/", h), false), h).toBe(false);
    }
    expect(calls).toEqual([]);
  });

  // « /s » montré seulement quand il sert.
  it("adresse montrée : /s et /s.html deviennent / ; tout le reste tel quel", () => {
    expect(shownPath("/s")).toBe("/");
    expect(shownPath("/s.html")).toBe("/");
    for (const p of ["/", "/send", "/s/", "/ss", "/security"]) expect(shownPath(p), p).toBe(p);
  });

  it("entrée « / » marquée d'une ouverture déverrouillée : repart vers /s (sans fragment) ; sans marque : rien", () => {
    const calls: string[] = [];
    const loc = (pathname: string, hash: string) => ({ pathname, hash, replace: (u: string) => void calls.push(u) });
    expect(moveToLinkPage(loc("/", ""), true)).toBe(true);
    expect(moveToLinkPage(loc("/", ""), false)).toBe(false);
    expect(moveToLinkPage(loc("/send", ""), true)).toBe(false);
    expect(moveToLinkPage(loc("/s", ""), true)).toBe(false); // déjà sur /s : jamais de boucle
    // L'accueil a sa propre page : la même reprise ; une page d'information, jamais.
    setEntry("accueil");
    expect(moveToLinkPage(loc("/", ""), true)).toBe(true);
    setEntry("pages");
    expect(moveToLinkPage(loc("/", ""), true)).toBe(false);
    setEntry("app");
    expect(calls).toEqual(["/s", "/s"]);
  });

  it("refuse tout ce qui n'est pas un chemin interne", () => {
    for (const p of ["//evil.example/x", "https://evil.example/", "securite", "/\\evil", "/a#k", "/s/x?y=1", `/#${KEY}`])
      expect(() => navigate(p), p).toThrow();
    expect(location.pathname).toBe("/");
  });

  it("popstate resynchronise la route, fragment compris (lien collé dans la barre)", () => {
    navigate("/send");
    history.replaceState(null, "", `/s#m${KEY}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toEqual({ name: "manage" });
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toEqual({ name: "home" });
  });

  it("popstate sans changement de route : router.current n'est pas réaffecté (ni focus volé)", () => {
    navigate("/shares");
    const before = router.current;
    expect(before).toEqual({ name: "envois" });
    history.replaceState(null, "", "/shares#ancre");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(router.current).toBe(before);
    navigate("/send");
    expect(router.current).not.toBe(before);
    history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });

  it("href préfixe la base", () => {
    expect(href("/security")).toBe("/security");
  });
});
