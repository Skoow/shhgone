<script lang="ts">
  import { dateParis } from "../jour-paris";
  // Retour de la page hébergée du prestataire (/pricing/return, conception du paiement §2 point 5) :
  // aucune donnée dans l'adresse. La page lit les pass gardés sur cet appareil et demande au serveur
  // l'état d'un seul (seule source de vérité, nourrie par les webhooks signés) : la commande en
  // attente d'abord, puis l'offre payée. Relu toutes les 3 s pendant 2 min, puis toutes les 30 s,
  // jusqu'à un état final. Le retour de la personne ne prouve rien.
  import { href } from "../app/router.svelte";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { lireEtatOuFerme, type EtatPaiement } from "../paiement/api";
  import { telechargerNote } from "../paiement/note";
  import { garder, garderEtat, idbDuNavigateur, lirePasses, oublier, oublierEtat, type PassGarde } from "../paiement/pass";

  let { rapide = 3000, lent = 30000, net }: { rapide?: number; lent?: number; net?: Parameters<typeof lireEtatOuFerme>[1] } = $props();
  const lang = $derived(getLang());
  let file = $state.raw<PassGarde[] | null>(null); // null : lecture en cours ; le premier est affiché
  const g = $derived(file?.[0]);
  let e = $state<EtatPaiement | null>(null);
  /** Pas encore d'état lu : le serveur ne répond pas, ou répond que le paiement est fermé. */
  let panne = $state<"reseau" | "ferme" | null>(null);
  const FINAUX: readonly EtatPaiement["etat"][] = ["payee", "non_aboutie", "anomalie", "revoquee", "inconnue"];

  $effect(() => {
    let vivant = true;
    const idb = idbDuNavigateur();
    // Rien dans l'adresse (conception §2 point 5) : ce qu'un prestataire y ajouterait au retour
    // est retiré de l'historique, jamais lu.
    if (location.search !== "" || location.hash !== "") history.replaceState(history.state, "", location.pathname);
    void (idb === null ? Promise.resolve([]) : lirePasses(idb)).then((tous) => {
      // Un accès offert passe en dernier : cette page parle de paiement.
      const rang = (x: PassGarde) => (x.enAttente ? 0 : x.moyen !== "offert" ? 1 : 2);
      if (vivant) file = tous.sort((a, b) => rang(a) - rang(b));
    });
    return () => {
      vivant = false;
    };
  });

  $effect(() => {
    const cible = g;
    const idb = idbDuNavigateur();
    if (cible === undefined || idb === null) return;
    let vivant = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    let essais = 0;
    e = null;
    panne = null;
    const tour = async () => {
      const r = await lireEtatOuFerme(cible.pass, net);
      if (!vivant) return;
      if (r === null || r === "ferme") panne = r ?? "reseau";
      else {
        e = r;
        if (r.etat === "payee") {
          if (cible.enAttente) await garder(idb, { ...cible, enAttente: false }).catch(() => {});
          // Retour de paiement : l'état lu est gardé pour la journée, comme jetons.ts (date de fin
          // connue ensuite sur la page Compte sans autre requête) ; tout autre état est oublié (relu).
          await garderEtat(idb, cible.id, { ...r, jour: dateParis() }).catch(() => {});
        } else await oublierEtat(idb, cible.id).catch(() => {});
        if (!vivant || FINAUX.includes(r.etat)) return;
      }
      essais++;
      minuterie = setTimeout(tour, essais < 40 ? rapide : lent);
    };
    void tour();
    return () => {
      vivant = false;
      clearTimeout(minuterie);
    };
  });

  /** Dernier jour valable (fin exclue) en toutes lettres. */
  const jusqua = (fin: string) =>
    new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.parse(fin + "T00:00:00Z") - 86400000));

  // Note de vente (conception §9.3, S4) : assemblée ici, sans aucune requête (franchise en base
  // de TVA, D42-53 : plus de régime à lire sur le serveur).
  let noteErr = $state(false);
  function noteDeVente(): void {
    noteErr = false;
    const x = g;
    // Accès offert : rien n'a été vendu, aucune note.
    // Date de commande inconnue (pass payé rangé depuis un lien, OFFRES-16) : aucune note fausse.
    if (!x || x.moyen === "offert" || e?.offert || !e?.fin || x.cree === 0) {
      noteErr = true;
      return;
    }
    telechargerNote({ id: x.id, offre: x.offre, jours: x.jours, moyen: x.moyen, cree: x.cree, fin: e.fin, ...(e.debut !== undefined ? { debut: e.debut } : {}), maintenant: Date.now() });
  }

  const suivante = () => (file = file?.slice(1) ?? null);
  async function oublierCommande(): Promise<void> {
    const idb = idbDuNavigateur();
    if (g && idb) await oublier(idb, g.id).catch(() => {});
    suivante();
  }
  // OFFRES-1, OFFRES-10 (campagne d'essais du 6 décembre) : un accès offert n'est pas un paiement.
  const offert = $derived(g?.moyen === "offert" || e?.offert === true);
  const vue = $derived(
    file === null
      ? "lecture"
      : g === undefined
        ? "aucune"
        : e === null
          ? (panne ?? "lecture")
          : e.etat === "inconnue"
            ? "non_aboutie"
            : e.etat === "payee" && e.fin !== null && e.fin <= dateParis()
              ? "echue"
              : e.etat,
  );
  const tier = $derived(t(`paid.badge.${e?.offre ?? "plus"}`));
</script>

<section class="ret" aria-live="polite" data-return={vue}>
  {#if vue === "lecture"}
    <p class="body">…</p>
  {:else if vue === "aucune"}
    <h2>{t("offers.ret.none")}</h2>
    <p class="body">{t("offers.ret.none.body")}</p>
  {:else if (vue === "payee" || vue === "echue") && e}
    {#if vue === "echue"}
      <h2>{t("offers.ret.expired")}</h2>
      <p class="body">{t("offers.ret.expired.body", { tier, date: jusqua(e.fin ?? "") })}</p>
    {:else}
      <h2>{offert ? t("offers.ret.gift") : t("offers.ret.paid")}</h2>
      <p class="body" data-offert={offert ? "" : undefined}>
        {t(offert ? "offers.ret.gift.body" : "offers.ret.paid.body", { tier, date: e.fin ? jusqua(e.fin) : "" })}
      </p>
      <p class="body">{t("offers.ret.use", { tier })}</p>
      <!-- Paiement unique (D42-44) : rien n'est reconduit, rien à arrêter. -->
      {#if !offert}<p class="body" data-once>{t("offers.ret.once")}</p>{/if}
    {/if}
    {#if e.fin && !offert}
      <button type="button" class="act" onclick={noteDeVente} data-note>{t("offers.ret.note")}</button>
      <p class="body">{t("offers.ret.note.hint")}</p>
      {#if noteErr}<p class="err" role="alert">{t("offers.ret.note.err")}</p>{/if}
    {/if}
  {:else if vue === "attente"}
    <h2>{t("offers.ret.wait")}</h2>
    <p class="body">{t("offers.ret.wait.body")}</p>
  {:else if vue === "reseau"}
    <h2>{t("offers.gift.network")}</h2>
    <p class="body">{t("offers.ret.network.body")}</p>
  {:else if vue === "ferme"}
    <h2>{t("offers.gift.closed")}</h2>
    <p class="body">{t("offers.ret.closed.body")}</p>
  {:else if vue === "revoquee"}
    <h2>{t("offers.ret.revoked")}</h2>
    <p class="body">{offert ? t("offers.gift.revoked.body") : t("offers.ret.revoked.body")}</p>
  {:else}
    <h2>{t("offers.ret.failed")}</h2>
    <p class="body">{vue === "anomalie" ? t("offers.ret.anomaly.body") : t("offers.ret.failed.body")}</p>
  {/if}
  <p class="links">
    <a href={href("/pricing")} data-back>{t("offers.ret.back")}</a>
    {#if vue !== "lecture" && file && file.length > 1}<button type="button" class="lnk" onclick={suivante} data-next>{t("offers.ret.next")}</button>{/if}
    <!-- Une commande qui peut encore être payée ne s'oublie pas : son pass serait perdu avec elle. -->
    {#if vue === "non_aboutie" || vue === "revoquee"}<button type="button" class="lnk" onclick={oublierCommande} data-forget>{t("offers.ret.forget")}</button>{/if}
  </p>
</section>

<style>
  .ret {
    display: grid;
    gap: var(--sp-3);
    max-width: 40rem;
    padding: var(--sp-5);
    border-radius: var(--r-xl);
    background: linear-gradient(180deg, rgb(var(--fg-rgb) / 0.07), rgb(var(--fg-rgb) / 0.03));
    box-shadow: inset 0 0 0 1px rgb(var(--blue-2-rgb) / 0.2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-h3);
  }
  .body {
    margin: 0;
    color: var(--text-2);
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-4);
    align-items: center;
    margin: 0;
  }
  .links a {
    color: var(--accent-text);
  }
  .act,
  .lnk {
    min-height: 44px;
    padding: 0 var(--sp-4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    justify-self: start;
  }
  .lnk {
    background: transparent;
    color: var(--text-2);
    text-decoration: underline;
  }
  .act:focus-visible,
  .lnk:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
</style>
