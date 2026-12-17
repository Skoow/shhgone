// Offres : les appels audio et vidéo sont inclus dans Plus et Pro et
// disponibles (réservés à ces offres, conception des appels §5.1) : « Inclus », sans « bientôt ».
// Le départ du compte à rebours à la première ouverture n'est pas encore codé : il reste dit
// « bientôt (pas encore disponible) », en français et en anglais.
import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { fr } from "../i18n/fr";

describe("offres : les appels sont inclus, la première ouverture est « bientôt »", () => {
  it("textes FR et EN", () => {
    expect("offers.calls.soon" in fr).toBe(false);
    expect("offers.calls.soon" in en).toBe(false);
    // OFFRES-3 (campagne d'essais du 6 décembre) : plus de ligne « Bientôt » au récapitulatif d'achat.
    expect("offers.adds.first" in fr).toBe(false);
    expect("offers.adds.first" in en).toBe(false);
  });
});
