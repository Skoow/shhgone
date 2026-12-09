<script lang="ts">
  // « Salon prêt » (spec §39.6) : lien d'invitation (Copier, QR), mot de
  // passe (Copier) à donner par un autre moyen, puis « Entrer dans le salon » (droit dans la
  // conversation, décision du 6 décembre, réponses finales, n° 2). Les liens sont
  // affichés, jamais placés dans la barre d'adresse. Le salon est gardé d'office dans « Mes
  // partages » (D42-30 : lien de gestion et lien d'invitation, jamais le mot de passe) ; le lien de
  // gestion n'est montré, avec l'avertissement, que si l'appareil ne peut rien garder.
  import { untrack } from "svelte";
  import { href } from "../../app/router.svelte";
  import { garderPartage } from "../../storage/partages.svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { formatDuration } from "../../i18n/format";
  import { heureDeFin } from "../../salon/heure";
  import { vue, entrerCreateur } from "../../salon/salon.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import { Check } from "../../ui/Icon";
  import CopyField from "../../ui/CopyField.svelte";
  import QrCode from "../../ui/QrCode.svelte";
  import Button from "../../ui/Button.svelte";
  import Banner from "../../ui/Banner.svelte";
  import AvantSalon from "./AvantSalon.svelte";
  import { confirmation, confirmationAvantSalon, confirmationAvantSalonRequise, confirmationEnPreparation, type Resultat } from "../../salon/confirmation.svelte";
  import { marquerEntree, salonOuvert } from "./ouvert.svelte";

  const reste = $derived(Math.max(0, (vue.finMs - Date.now()) / 1000));

  let garde = $state<"attente" | "oui" | "non">("attente");
  /** Entrée directe en cours (rien à confirmer) : la carte « Salon prêt » ne s'affiche pas. */
  let auto = $state(untrack(() => !confirmationAvantSalonRequise()));
  $effect(() => {
    untrack(() => {
      const p = vue.pret;
      if (!p) return;
      // Nom tapé à la création gardé tout de suite (SALON-ACCES-13) : « Salons » distingue les
      // salons même si le créateur n'y entre pas encore (chiffré comme le reste de l'entrée).
      void garderPartage({ sorte: "salon", gestion: p.gestion, invitation: p.lien, creeLe: Date.now(), echeance: Math.round(vue.finMs), nom: vue.nom ?? "" }).then((id) => {
        garde = id ? "oui" : "non";
        if (!id) return void (auto = false);
        // Écran de messagerie (conception du 9 décembre, §1) : le salon est la ligne ouverte de la
        // liste, et « Suivant » après « Précédent » le rouvre depuis la liste (jamais « Lien incomplet »).
        salonOuvert.id = id;
        marquerEntree(id);
        // La page « Salon prêt » disparaît : salon gardé dans la liste et rien à confirmer, le
        // créateur entre aussitôt ; « Invitez » (lien, mot de passe) l'attend en tête du fil. Sinon
        // (lien de gestion à garder soi-même, passkey à confirmer), cette page reste le repli.
        if (auto && !confirmationAvantSalonRequise()) void entrer().finally(() => (auto = false));
        else auto = false;
      });
    });
  });
  // Plus de bouton « Partager le lien » (décision du propriétaire du 9 décembre, remplace
  // SALON-ACCES-22) : le lien se copie, ou se partage par un appui sur son QR code.

  // Liste de « Salons » fermée (décision du propriétaire du 6 décembre, campagne d'essais,
  // option a) : la passkey au clic, avant toute requête ; annulée, le créateur n'entre pas.
  let refus = $state<Resultat | null>(null);
  const preparation = $derived(confirmationEnPreparation());
  async function entrer(): Promise<void> {
    const r = await confirmationAvantSalon();
    refus = r === "ok" ? null : r;
    if (r === "ok") await entrerCreateur();
  }
</script>

{#if vue.pret && auto}
  <p class="note" aria-busy="true" data-salon-entree-auto>…</p>
{:else if vue.pret}
  <!-- Point 18 (4 décembre) : plus de ligne des places ; l'heure de fin et le temps restant, et
       pourquoi il est un peu plus court que la durée choisie (fin arrondie au quart d'heure
       inférieur par le serveur, D42-63 : un salon ne vit jamais plus que la durée choisie).
       Point 17 : le lien, le mot de passe, puis le QR code (lien seul) dessous. -->
  <!-- Carte de message commune (4 décembre, point 24) : une idée par ligne en tête, puis les
       champs, puis le bouton à sa place habituelle. -->
  <!-- « Envoyez le lien et le mot de passe par deux moyens différents » retiré (8 décembre) : la
       note sous le mot de passe le dit déjà. -->
  <CarteMessage icone={Check} titre={t("salon.ready.title")}>
    <p data-fin>{t("salon.ready.fin", { heure: heureDeFin(vue.finMs, Date.now(), getLang()), duree: formatDuration(reste, getLang(), { coarse: true }) })}</p>
    <!-- Encart « Entrez dans le salon maintenant… » retiré (entrée libre, D42-113) : les invités
         entrent sans que le créateur ni aucun membre soit en ligne. -->
    <CopyField label={t("salon.ready.link")} value={vue.pret.lien} />
    <div class="mdp">
      <CopyField label={t("salon.ready.password")} value={vue.pret.mdp} whole />
      <p class="aide info-note" data-mdp-note>{t("salon.ready.password.hint")}</p>
    </div>
    <div class="qr"><QrCode text={vue.pret.lien} label={t("salon.ready.qr")} /></div>
    {#if garde === "non"}
      <div class="gestion" data-manage>
        <CopyField label={t("salon.ready.manage")} value={vue.pret.gestion} />
        <p class="aide info-note">{t("salon.ready.manage.keep")}</p>
        <Banner kind="warn">{t("salon.manage.warn")}</Banner>
      </div>
    {:else}
      <!-- Nouvel onglet : quitter cette page fermerait le salon dans cet onglet. -->
      <div class="gestion" data-kept={garde === "oui" ? "" : undefined}>
        <p class="ligne">
          {t("salon.ready.kept.before")}<a href={href("/rooms")} target="_blank" rel="noopener" data-shares-link>{t("nav.rooms")}<span class="sr-only"> {t("salon.ready.kept.newTab")}</span></a>{t("salon.ready.kept.after")}
        </p>
      </div>
    {/if}
    <!-- Liste de « Salons » refermée depuis « Créer le salon » (une heure sans activité) : la
         passkey d'abord, comme à la création (AvantSalon.svelte). -->
    <AvantSalon sorte="entrer" {refus} oncontinuer={() => void entrerCreateur()} />
    <!-- Le créateur entre en un seul clic, sans la page d'explication (décision du propriétaire du
         6 décembre, campagne d'essais, réponses finales, n° 2). -->
    {#snippet actions()}<Button onpress={entrer} busy={confirmation.enCours} disabled={preparation}>{t("salon.ready.enter")}</Button>{/snippet}
  </CarteMessage>
{/if}

<style>
  .qr {
    justify-self: center;
    width: min(100%, 12rem);
    margin-inline: auto;
  }
  .mdp,
  .gestion {
    display: grid;
    gap: var(--sp-2);
  }
  .ligne,
  .aide {
    margin: 0;
    color: var(--text-2);
  }
  .aide {
    font-size: var(--fs-small);
  }
</style>
