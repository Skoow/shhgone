<script lang="ts">
  // Page d'explication et pseudonyme (spec §39.4 point 3 ; textes corrigés : v3 §5.1) :
  // après le mot de passe, avant le salon. Le pseudonyme suit les règles du moteur
  // (pseudoValide : longueur, caractères, une seule écriture) et l'unicité dans le salon (profils
  // déjà reçus). La place n'est prise qu'au clic « Entrer dans le salon » (décision du propriétaire
  // du 6 décembre, campagne d'essais, n° 6) : qui ferme la page ici ne garde aucune place.
  // Créateur : il entre depuis « Salon prêt » en un seul clic, sans cette page (décision du 6 décembre,
  // réponses finales, n° 2) ; il n'y arrive que si le pseudo de son compte manque ou si l'entrée échoue.
  import { announce } from "../../ui/announce";
  import { tick, untrack } from "svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import { formatDuration } from "../../i18n/format";
  import { heureDeFin } from "../../salon/heure";
  import { Camera, Lock, Timer } from "../../ui/Icon";
  import { vue, entrer, pseudoPropose, photoProposee, choisirAvatar, verifierPseudo, conversation, pseudoPourCompte } from "../../salon/salon.svelte";
  import { pseudoLibreSalon, retenirPseudoInvite } from "../../account/session.svelte";
  import { codeDe } from "../compte/erreurs";
  import AvatarPicker from "../../ui/AvatarPicker.svelte";
  import Cadre from "../compte/Cadre.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import Banner from "../../ui/Banner.svelte";
  import AvantSalon from "./AvantSalon.svelte";
  import { confirmation, confirmationAvantSalon, confirmationEnPreparation, oublierDeclin, type Resultat } from "../../salon/confirmation.svelte";

  const refuse = untrack(() => conversation()?.pseudoRefuse === true);
  let pseudo = $state(untrack(() => vue.monPseudo ?? pseudoPropose()));
  let essaye = $state(false);
  let photo = $state<Uint8Array | null>(untrack(() => photoProposee()));
  let champ: HTMLInputElement | undefined = $state();
  const reste = $derived(Math.max(0, (vue.finMs - Date.now()) / 1000));
  const duree = $derived(formatDuration(reste, getLang(), { coarse: true, jours: true }));
  // Heure de fin (point 19) : la même que sur « Salon prêt » (fin arrondie au quart d'heure inférieur).
  const heure = $derived(heureDeFin(vue.finMs, Date.now(), getLang()));
  const verdict = $derived((void vue.rev, verifierPseudo(pseudo)));
  let errCompte = $state("");
  /** Refus de l'entrée au clic « Entrer » (complet, trop d'essais, réseau) : la place n'est prise qu'ici. */
  const erreurEntree = $derived.by(() => {
    const e = vue.erreur;
    if (!e) return "";
    if (e.code === "bad_password") return t("salon.join.err.bad", { n: e.essais });
    if (e.code === "limite" && e.retryS) return t("salon.join.err.limite.duree", { duree: formatDuration(e.retryS, getLang(), { coarse: true }) });
    if (e.code === "debit") return texteDebit(e.retryS);
    return t(`salon.join.err.${e.code}`);
  });
  const erreur = $derived(errCompte || (essaye || pseudo.length > 0 ? ("code" in verdict ? t(`salon.pseudo.err.${verdict.code}`) : "") : ""));
  // Avec un compte et son vrai pseudo (un seul pseudo) : le salon
  // prend le pseudo du compte, non modifiable ici ; il se change dans le profil (3 changements sur 12 mois glissants).
  // Pseudo du compte déjà pris dans ce salon (course rare, `refuse`) : le champ se libère.
  let fige = $state(__COMPTES__ && !refuse && untrack(() => pseudoPropose()) !== "");
  let envoi = false;

  // Liste de « Salons » fermée dans cette page (lien d'invitation ouvert dans une page neuve) : avec
  // un compte, la passkey est demandée au clic, AVANT toute requête (vérification du pseudo
  // comprise), pour que le salon soit rangé scellé et survive à un rechargement (décision du
  // propriétaire du 6 décembre, campagne d'essais, option a ; AvantSalon.svelte). Annulée : la
  // place n'est pas prise, l'écran le dit.
  let refus = $state<Resultat | null>(null);
  // Invité arrivé par un lien : la question se pose pour ce salon (le créateur, lui, vient de
  // « Salon prêt » et garde son choix de la création).
  if (!untrack(() => vue.createur)) oublierDeclin();
  const preparation = $derived(confirmationEnPreparation());

  async function go(sansConfirmer = false): Promise<void> {
    essaye = true;
    errCompte = "";
    if (envoi) return;
    // Pseudo refusé par les règles locales : dit sous le champ, sans demander la passkey pour rien.
    if (!fige && "code" in verdict) return champ?.focus();
    if (!sansConfirmer) {
      envoi = true;
      const r = await confirmationAvantSalon();
      envoi = false;
      refus = r === "ok" ? null : r;
      if (r !== "ok") return;
    } else refus = null;
    if (__COMPTES__ && !fige && !("code" in verdict)) {
      // Invité (ou compte qui garde le salon à part) : unique dans la conversation, et jamais le
      // pseudo d'un autre compte. Le serveur ne sait pas
      // de quel salon il s'agit ; rien n'est gardé.
      envoi = true;
      try {
        // Forme sans accents (n° 27) : « Chloé » est refusé si le compte « Chloe » existe.
        if (!(await pseudoLibreSalon(pseudoPourCompte(pseudo)))) errCompte = t("salon.pseudo.err.compte_pris");
      } catch (e) {
        errCompte = codeDe(e) === "rate" ? texteDebit() : t((e as { status?: unknown }).status === 429 || codeDe(e) === "limit" ? "salon.pseudo.err.essais" : "salon.pseudo.err.compte");
      } finally {
        envoi = false;
      }
      if (errCompte) return champ?.focus();
      retenirPseudoInvite(pseudoPourCompte(pseudo));
    }
    if (!(await entrer(pseudo))) {
      // Pseudo du compte déjà porté dans ce salon (même compte, autre appareil) : un autre se choisit ici.
      if (fige && "code" in verifierPseudo(pseudo)) {
        fige = false;
        await tick();
      }
      return champ?.focus();
    }
    if (photo) void choisirAvatar(photo).catch(() => announce(t("salon.moi.photo.err")));
  }
  $effect(() => {
    if (refuse) untrack(() => champ?.focus());
  });
</script>

<Cadre titre={t("salon.intro.title")}>
  {#if refuse}<Banner kind="warn">{t("salon.pseudo.err.refuse")}</Banner>{/if}
  <!-- Point 19 (4 décembre) : en haut, le rond de la photo (un toucher la change) et, à côté, le
       pseudo avec lequel on entre ; sans compte (ou pseudo refusé), le champ pour le choisir.
       Plus de lien « Comment ça marche » ; les trois points, courts, juste au-dessus du bouton. -->
  <div class="form">
    <!-- Photo pour ce salon (v3 §7.2), facultative : ré-encodée sur l'appareil, envoyée chiffrée. -->
    <AvatarPicker bind:photo initiale={[...pseudo.trim()][0] ?? ""} libelle={t("salon.avatar.photo")}>
      {#if fige}
        <p class="compte" data-pseudo-compte><span class="lib">{t("salon.intro.pseudo.compte")}</span> <strong class="nom"><bdi>{pseudo}</bdi></strong></p>
      {:else}
        <TextField
          label={t("salon.intro.pseudo")}
          hint={t("salon.intro.pseudo.hint")}
          bind:value={pseudo}
          bind:el={champ}
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          maxlength={96}
          enterkeyhint="go"
          error={erreur || undefined}
          oninput={() => (errCompte = "")}
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void go();
            }
          }}
        />
      {/if}
    </AvatarPicker>
    <ul class="points" data-points-essentiels>
      <li><Lock size={16} strokeWidth={1.75} aria-hidden="true" />{t("salon.intro.l1")}</li>
      <li><Timer size={16} strokeWidth={1.75} aria-hidden="true" />{t("salon.intro.l2", { heure, duree })}</li>
      <li><Camera size={16} strokeWidth={1.75} aria-hidden="true" />{t("salon.intro.l3")}</li>
    </ul>
    <AvantSalon sorte="entrer" {refus} oncontinuer={() => void go(true)} />
    <div class="actions"><Button onpress={() => go()} busy={confirmation.enCours} disabled={preparation}>{t("salon.intro.enter")}</Button></div>
    {#if vue.erreur}<Banner kind="danger">{erreurEntree}</Banner>{/if}
    <!-- Avant l'entrée (place pas encore prise), rien à attendre : la note ne vaut qu'une fois dans le salon. -->
    {#if (void vue.rev, conversation() !== null) && !vue.dansLeGroupe && !vue.createur}<p class="note" role="status">{t("salon.intro.wait")}</p>{/if}
  </div>
</Cadre>

<style>
  /* Trois points en petit, dans un léger cadre, au-dessus du bouton. */
  .points {
    display: grid;
    gap: var(--sp-2);
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    list-style: none;
    border-radius: var(--r-lg);
    background: rgb(var(--fg-rgb) / 0.02);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .points li {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
  }
  .points :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--text-3, var(--text-2));
  }
  .form {
    display: grid;
    gap: var(--sp-4);
  }
  .compte {
    display: grid;
    gap: 2px;
    margin: 0;
  }
  .compte .lib {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .compte .nom {
    font-size: 1.25rem;
    overflow-wrap: anywhere;
  }
</style>
