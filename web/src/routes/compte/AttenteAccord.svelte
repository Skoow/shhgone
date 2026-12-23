<script lang="ts">
  // Nouvel appareil en attente (D42-119, monté seulement avec __COMPTES__ ; conception du compte par passkey §3.7) : la connexion
  // s'ouvre quand l'appareil habituel du compte l'accepte, ou d'elle-même à la date dite. Vérifiée
  // toutes les 5 s, page visible, et au retour sur l'onglet ; « Annuler » ou la page quittée oublie
  // l'attente ici (la même connexion refaite sur cet appareil retrouve la demande).
  import { untrack } from "svelte";
  import { account, annulerAttente, CompteError, verifierAttente } from "../../account/session.svelte";
  import { formatDayTime } from "../../i18n/format";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import { erreur } from "./erreurs";

  type Fin = "ouvert" | "cle_requise" | "recup";
  let { onfin, onerreur, onannuler }: { onfin: (r: Fin) => void; onerreur: (texte: string) => void; onannuler: () => void } = $props();

  const PAS_MS = 5000;
  let enCours = false;
  let quittee = false;
  /** Coupure, serveur qui redémarre ou limite de débit : la vérification suivante réessaie. */
  const passagere = (e: unknown) => e instanceof Error && (e.message === "reseau" || e.name === "LimitError" || (e instanceof CompteError && (e.status >= 500 || e.status === 429)));
  async function verifier() {
    if (enCours || !account.attente || document.visibilityState !== "visible") return;
    enCours = true;
    try {
      const r = await verifierAttente();
      if (r !== "attente") onfin(r);
    } catch (e) {
      if (quittee || (account.attente && passagere(e))) return;
      annulerAttente();
      onerreur(erreur(e, "connexion").texte);
    } finally {
      enCours = false;
    }
  }
  $effect(() =>
    untrack(() => {
      const m = setInterval(() => void verifier(), PAS_MS);
      const vu = () => void verifier();
      document.addEventListener("visibilitychange", vu);
      return () => {
        quittee = true;
        annulerAttente();
        clearInterval(m);
        document.removeEventListener("visibilitychange", vu);
      };
    }),
  );
</script>

<div class="attente" data-attente-accord role="status">
  <p>{t("account.device.wait.body", { date: formatDayTime((account.attente?.fin ?? 0) * 1000, getLang()) })}</p>
  <div class="actions"><Button variant="ghost" onpress={onannuler}>{t("common.cancel")}</Button></div>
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
