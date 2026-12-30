<script lang="ts">
  // Connexion ouverte (conception compte §8.5, §21.15.4 point 5), partie de « Appareils et passkeys » : une seule session par compte (décision du
  // 13 décembre), donc cet appareil seulement. Nom déchiffré ici (le serveur ne le voit jamais en
  // clair) et mois d'ajout ; ni adresse IP, ni lieu, ni heure.
  import { untrack } from "svelte";
  import { appareils, type Appareil } from "../../../account/session.svelte";
  import { t } from "../../../i18n/i18n.svelte";
  import { erreur, moisLong } from "../erreurs";

  let ici = $state.raw<Appareil>();
  let global = $state("");
  $effect(() =>
    untrack(
      () =>
        void appareils()
          .then((l) => {
            ici = l.find((a) => a.courante);
            if (!ici) global = t("account.session.closed");
          })
          .catch((e) => (global = erreur(e, "parametres").texte)),
    ),
  );
</script>

<div class="sous" data-connexions>
  <h3 class="st">{t("account.devices.title")}</h3>
  {#if ici}
    <div class="groupe">
      <div class="ligne">
        <div class="lib">
          <span class="nom"><bdi>{ici.nom || t("account.devices.unnamed")}</bdi><span class="puce">{t("account.devices.this")}</span></span>
          <span class="val">{t("account.devices.added", { mois: moisLong(ici.ajoutee) })}</span>
        </div>
      </div>
    </div>
  {:else if !global}
    <p class="note" aria-busy="true">{t("account.devices.loading")}</p>
  {/if}
  {#if global}<p class="err" role="alert">{global}</p>{/if}
</div>

<style>
  .sous {
    display: grid;
    gap: var(--sp-3);
    padding-top: var(--sp-4);
    border-top: 1px solid var(--hair);
  }
  .st {
    margin: 0;
    font-size: 1rem;
    font-weight: 650;
  }
  .nom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    font-weight: 560;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .puce {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--accent-tint);
    color: var(--accent-text);
    font-size: var(--fs-micro);
    font-weight: 600;
  }
</style>
