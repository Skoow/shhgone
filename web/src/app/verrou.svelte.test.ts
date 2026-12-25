// @vitest-environment happy-dom
// Verrou d'ouverture (décision du propriétaire du 16 décembre) : quand l'écran se verrouille, quels
// écrans il couvre, ce que demande un changement de réglage, et l'arrière-plan causé par l'app
// (cérémonie de passkey, sélecteur de fichier), 5 min de plus. Compte et confirmation simulés :
// la cérémonie elle-même est éprouvée par salon/confirmation.svelte.test.ts, account/session.test.ts
// et ui-e2e/verrou.spec.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReglageVerrou } from "../account/vaults";

const h = vi.hoisted(() => ({
  account: { etat: "ouvert" as string, sessionGardee: true, verrou: { actif: true, delai: 300_000 } as { actif: boolean; delai: number } },
  ouvertures: [] as ((restauree: boolean) => void)[],
}));
vi.mock("../account/session.svelte", () => ({
  account: h.account,
  confirmerParPasskey: vi.fn(),
  ecrireReglageVerrou: vi.fn(),
  surSessionOuverte: (f: (restauree: boolean) => void) => (h.ouvertures.push(f), () => undefined),
}));
const branche: { v: { pose(): boolean; lever(): void } | null } = { v: null };
vi.mock("../salon/confirmation.svelte", () => ({ confirmer: vi.fn(), brancherVerrou: (v: typeof branche.v) => void (branche.v = v) }));

const V = await import("./verrou.svelte");
const { _remettre, brancherAppel, pendantCeremonie } = await import("./arriere-plan");

let mono = 0;
let mur = Date.UTC(2026, 11, 16, 9);
const confirmer = vi.fn(async () => "ok" as const);
const passkey = vi.fn(async () => undefined);
const ecrits: ReglageVerrou[] = [];
const ecrire = vi.fn(async (r: ReglageVerrou) => {
  ecrits.push(r);
  h.account.verrou = r;
});
const MIN = 60_000;

/** Page cachée puis revenue après `ms` (les deux horloges avancent d'autant, sauf réglage). */
function arrierePlan(ms: number, o: { mono?: number; mur?: number } = {}): void {
  V.changerVisibilite(false);
  mono += o.mono ?? ms;
  mur += o.mur ?? ms;
  V.changerVisibilite(true);
}

beforeEach(() => {
  h.account.etat = "ouvert";
  h.account.sessionGardee = true;
  h.account.verrou = { actif: true, delai: 300_000 };
  confirmer.mockClear();
  passkey.mockClear();
  ecrire.mockClear();
  ecrits.length = 0;
  _remettre();
  V.configurerVerrou({ instant: () => ({ mono, mur }), confirmer, passkey, ecrire });
  arret?.();
  arret = V.veillerVerrou(document);
});
let arret: (() => void) | undefined;
const deverrouille = async () => {
  expect(await V.deverrouiller()).toBe("ok");
  expect(V.verrou.verrouille).toBe(false);
};

describe("quand l'écran se verrouille", () => {
  it("verrouille_au_chargement_avec_session (réglage absent : actif, 5 min) ; pas sans session", () => {
    expect(V.doitVerrouiller(null, { mono, mur }, 300_000)).toBe(true);
    expect(V.verrou.verrouille).toBe(true);
    expect(V.verrouVisible("envois", false)).toBe(true);
    // Session gardée dont la réouverture a échoué (hors ligne) : toujours couvert.
    h.account.etat = "absent";
    expect(V.verrouVisible("envois", false)).toBe(true);
    h.account.sessionGardee = false;
    expect(V.verrouVisible("envois", false)).toBe(false);
  });

  it("verrouille_apres_le_delai_en_arriere_plan : 5 min − 1 ms, non ; 5 min, oui", async () => {
    await deverrouille();
    arrierePlan(5 * MIN - 1);
    expect(V.verrou.verrouille).toBe(false);
    arrierePlan(5 * MIN);
    expect(V.verrou.verrouille).toBe(true);
  });

  it("immediat_verrouille_a_chaque_retour", async () => {
    h.account.verrou = { actif: true, delai: 0 };
    await deverrouille();
    arrierePlan(0);
    expect(V.verrou.verrouille).toBe(true);
  });

  it("verrou_horloge_monotone_figee_utilise_l_heure_murale (page gelée en arrière-plan)", async () => {
    await deverrouille();
    arrierePlan(10 * MIN, { mono: 0 });
    expect(V.verrou.verrouille).toBe(true);
  });

  it("heure_murale_reculee_ne_dispense_pas", async () => {
    await deverrouille();
    arrierePlan(6 * MIN, { mur: -3_600_000 });
    expect(V.verrou.verrouille).toBe(true);
  });

  it("désactivé : jamais verrouillé, ni au chargement ni au retour", async () => {
    h.account.verrou = { actif: false, delai: 300_000 };
    expect(V.verrouVisible("compte", false)).toBe(false);
    h.ouvertures.at(-1)!(true);
    expect(V.verrou.verrouille).toBe(false);
    arrierePlan(3_600_000);
    expect(V.verrou.verrouille).toBe(false);
  });

  it("apres_inscription_deverrouille : connexion ou inscription (la passkey vient de servir) ; session restaurée : verrouillée", () => {
    const ouvrir = h.ouvertures.at(-1)!;
    ouvrir(true);
    expect(V.verrou.verrouille).toBe(true);
    ouvrir(false);
    expect(V.verrou.verrouille).toBe(false);
  });

  it("deverrouiller_ne_reverrouille_pas_au_retour_de_la_ceremonie (feuille du système, même immédiat)", async () => {
    h.account.verrou = { actif: true, delai: 0 };
    // La feuille cache la page ; la page ne redevient visible qu'après la fin de la cérémonie.
    confirmer.mockImplementationOnce(() =>
      pendantCeremonie(async () => {
        V.changerVisibilite(false);
        mono += 20_000;
        mur += 20_000;
        return "ok" as const;
      }),
    );
    await deverrouille();
    V.changerVisibilite(true);
    expect(V.verrou.verrouille).toBe(false);
    // Une vraie sortie ensuite compte de nouveau.
    arrierePlan(1);
    expect(V.verrou.verrouille).toBe(true);
  });

  it("sélecteur de fichier ou appareil photo ouverts par l'app : délai + 5 min de marge, puis verrou", async () => {
    h.account.verrou = { actif: true, delai: 0 };
    await deverrouille();
    const champ = document.createElement("input");
    champ.type = "file";
    document.body.append(champ);
    champ.click();
    arrierePlan(30_000);
    expect(V.verrou.verrouille).toBe(false);
    mono += 5_000;
    arrierePlan(1);
    expect(V.verrou.verrouille).toBe(true);
    await deverrouille();
    champ.click();
    arrierePlan(5 * MIN - 1);
    expect(V.verrou.verrouille).toBe(false);
    champ.click();
    arrierePlan(60 * MIN);
    expect(V.verrou.verrouille).toBe(true);
    champ.remove();
  });

  it("jamais_pendant_un_appel (décision du propriétaire du 19 décembre) : en appel au retour, pas de verrou ; appel fini pendant l'absence, le délai part de sa fin", async () => {
    let enAppel = true;
    brancherAppel(() => enAppel);
    vi.useFakeTimers();
    const passer = (ms: number) => {
      mono += ms;
      mur += ms;
      vi.advanceTimersByTime(10_000);
    };
    try {
      await deverrouille();
      arrierePlan(60 * MIN);
      expect(V.verrou.verrouille).toBe(false);
      // Parti en appel, revenu 4 min après sa fin, puis 1 h après.
      for (const [apres, attendu] of [[4 * MIN, false], [60 * MIN, true]] as const) {
        enAppel = true;
        V.changerVisibilite(false);
        passer(60 * MIN);
        enAppel = false;
        passer(apres);
        V.changerVisibilite(true);
        expect(V.verrou.verrouille).toBe(attendu);
      }
    } finally {
      vi.useRealTimers();
      brancherAppel(null);
    }
  });

  it("ceremonie_longue_en_arriere_plan_verrouille (délai 5 min : 10 min − 1 ms, non ; 1 h, oui)", async () => {
    await deverrouille();
    for (const [ms, attendu] of [[10 * MIN - 1, false], [60 * MIN, true]] as const) {
      await pendantCeremonie(async () => {
        V.changerVisibilite(false);
      });
      mono += ms;
      mur += ms;
      V.changerVisibilite(true);
      expect(V.verrou.verrouille).toBe(attendu);
    }
  });

  it("échec ou annulation de la cérémonie : toujours verrouillé, rien n'est prévenu ; réussite : prévenu une fois", async () => {
    const f = vi.fn();
    const arreter = V.surDeverrouillage(f);
    confirmer.mockResolvedValueOnce("annule" as never);
    expect(await V.deverrouiller()).toBe("annule");
    expect(V.verrou.verrouille).toBe(true);
    expect(f).not.toHaveBeenCalled();
    await deverrouille();
    expect(f).toHaveBeenCalledTimes(1);
    arreter();
  });

  it("la carte « Confirmez que c'est vous » ou « Reprendre ma place » lève le verrou par le même geste (branché par veillerVerrou)", () => {
    const f = vi.fn();
    const arreter = V.surDeverrouillage(f);
    expect(branche.v?.pose()).toBe(true);
    branche.v?.lever();
    expect(V.verrou.verrouille).toBe(false);
    expect(branche.v?.pose()).toBe(false);
    branche.v?.lever();
    expect(f).toHaveBeenCalledTimes(1);
    arreter();
  });
});

describe("écrans couverts", () => {
  it("pages_de_lien_jamais_verrouillees : réception d'un partage, gestion, salon par lien ; couverts : Partages, Discussions, Compte, salon de la liste", () => {
    for (const r of ["open", "manage", "home", "envoyer", "securite", "connexion", "inscription"] as const) expect(V.couvre(r, false)).toBe(false);
    expect(V.couvre("salon", false)).toBe(false);
    expect(V.couvre("salon", true)).toBe(true);
    for (const r of ["envois", "salons", "salonnouveau", "compte"] as const) expect(V.couvre(r, false)).toBe(true);
  });
});

describe("réglage", () => {
  beforeEach(async () => {
    await deverrouille();
  });

  it("desactiver_demande_la_passkey", async () => {
    await V.changerReglage({ actif: false, delai: 300_000 });
    expect(passkey).toHaveBeenCalledTimes(1);
    expect(ecrits).toEqual([{ actif: false, delai: 300_000 }]);
  });

  it("allonger_demande_la_passkey ; cérémonie annulée : rien n'est écrit", async () => {
    passkey.mockRejectedValueOnce(new Error("annule"));
    await expect(V.changerReglage({ actif: true, delai: 900_000 })).rejects.toThrow("annule");
    expect(ecrits).toEqual([]);
    await V.changerReglage({ actif: true, delai: 900_000 });
    expect(passkey).toHaveBeenCalledTimes(2);
    expect(ecrits).toEqual([{ actif: true, delai: 900_000 }]);
  });

  it("raccourcir_sans_passkey ; activer sans passkey", async () => {
    await V.changerReglage({ actif: true, delai: 60_000 });
    await V.changerReglage({ actif: true, delai: 0 });
    h.account.verrou = { actif: false, delai: 300_000 };
    await V.changerReglage({ actif: true, delai: 3_600_000 });
    expect(passkey).not.toHaveBeenCalled();
    expect(ecrits).toHaveLength(3);
    // Le réglage vient de changer ici : l'écran reste ouvert.
    expect(V.verrou.verrouille).toBe(false);
  });

  it("page cachée pendant l'enregistrement : le nouveau délai compte déjà, et la fin de l'écriture ne rouvre pas", async () => {
    let finir = () => {};
    V.configurerVerrou({ instant: () => ({ mono: 1_000, mur: 1_000 }), passkey, ecrire: () => new Promise<void>((r) => (finir = r)) });
    V.verrou.verrouille = false;
    const fini = V.changerReglage({ actif: true, delai: 0 });
    V.changerVisibilite(false);
    V.changerVisibilite(true);
    expect(V.verrou.verrouille).toBe(true);
    finir();
    await fini;
    expect(V.verrou.verrouille).toBe(true);
  });
});
