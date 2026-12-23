// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { chrome, takeGestureFromUrl } from "./chrome.svelte";

// Pages séparées : un geste choisi sur une page d'information passe par
// « /send?ajout=<geste> », liste fermée, retiré de l'adresse aussitôt lu.
describe("geste transmis par l'adresse", () => {
  it("« /send?ajout=fichiers » : geste en attente, adresse nettoyée", () => {
    history.replaceState(null, "", "/send?ajout=fichiers");
    chrome.pending = null;
    takeGestureFromUrl();
    expect(chrome.pending).toBe("fichiers");
    expect(location.pathname + location.search).toBe("/send");
  });
  // Un lien venu d'ailleurs ne doit jamais allumer le micro ni la caméra.
  it("« ?ajout=media » : aucun geste joué d'office, les actions ressortent seulement", () => {
    for (const g of ["media"]) {
      history.replaceState(null, "", "/send?ajout=" + g);
      chrome.pending = null;
      chrome.spot = null;
      takeGestureFromUrl();
      expect(chrome.pending, g).toBeNull();
      expect(chrome.spot, g).toBe("make");
      expect(location.pathname + location.search).toBe("/send");
    }
    chrome.spot = null;
  });
  it("geste inconnu, autre page ou autre paramètre : ignoré, adresse nettoyée si « ?ajout= »", () => {
    // « texte » et « vocal » : plus de Note ni de Vocal dans les partages (13 décembre).
    for (const url of ["/send?ajout=script", "/send?ajout=texte", "/send?ajout=vocal", "/?ajout=fichiers", "/send?ajout=fichiers&x=1", "/send?x=fichiers"]) {
      history.replaceState(null, "", url);
      chrome.pending = null;
      takeGestureFromUrl();
      expect(chrome.pending, url).toBeNull();
      expect(location.pathname + location.search, url).toBe(/^[^?]*\?ajout=[a-z]+$/.test(url) ? url.replace(/\?.*/, "") : url);
    }
    history.replaceState(null, "", "/");
  });
});
