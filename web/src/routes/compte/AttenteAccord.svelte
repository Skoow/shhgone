<script lang="ts">
  // Nouvel appareil en attente (D42-119, monté seulement avec __COMPTES__ ; conception du compte par passkey §3.7) : la connexion
  // s'ouvre quand l'appareil habituel du compte l'accepte, ou d'elle-même à la date dite. Vérifiée
  // toutes les 5 s et au retour sur l'onglet ; « Annuler » oublie l'attente ici (la même connexion
  // refaite sur cet appareil retrouve la demande).
  import { untrack } from "svelte";
  import { account, annulerAttente, verifierAttente } from "../../account/session.svelte";
  import { formatDayTime } from "../../i18n/format";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import { erreur } from "./erreurs";

  type Fin = "ouvert" | "cle_requise" | "recup";
  let { onfin, onerreur, onannuler }: { onfin: (r: Fin) => void; onerreur: (texte: string) => void; onannuler: () => void } = $props();

  const PAS_MS = 5000;
  let enCours = false;
  async function verifier() {
    if (enCours || !account.attente) return;
    enCours = true;
    try {
      const r = await verifierAttente();
      if (r !== "attente") onfin(r);
    } catch (e) {
      // Coupure passagère : la vérification suivante réessaie ; refus ou autre : dit, attente finie.
      if (e instanceof Error && e.message === "reseau") return;
      annulerAttente();
      onerreur(erreur(e, "connexion").texte);
    } finally {
      enCours = false;
    }
  }
  $effect(() =>
    untrack(() => {
      const m = setInterval(() => void verifier(), PAS_MS);
      const vu = () => document.visibilityState === "visible" && void verifier();
      document.addEventListener("visibilitychange", vu);
      return () => {
        clearInterval(m);
        document.removeEventListener("visibilitychange", vu);
      };
    }),
  );
  function annuler() {
    annulerAttente();
    onannuler();
  }
</script>

<div class="attente" data-attente-accord role="status">
  <p>{t("account.device.wait.body", { date: formatDayTime((account.attente?.fin ?? 0) * 1000, getLang()) })}</p>
  <div class="actions"><Button variant="ghost" onpress={annuler}>{t("common.cancel")}</Button></div>
</div>

<style>
  .attente {
    display: grid;
    gap: var(--sp-3);
  }
  p {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
</style>
