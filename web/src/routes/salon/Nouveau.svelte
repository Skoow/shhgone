<script lang="ts">
  // Création d'un salon (« /room/new », spec §39.6) : durée (les places sont toujours le maximum
  // du palier : plus de choix à la création, demande du propriétaire du 1er décembre ; le créateur
  // peut encore les réduire dans la gestion du salon), bascule
  // « Les participants peuvent détruire le salon », « Garder dans mon historique ». Compte exigé
  // (D42-26, conception compte §10.4) : sans session, l'écran explique le salon (vitrine fictive,
  // Vitrine.svelte : aucun moteur ni requête) et mène à l'inscription ou à la connexion
  // (« ?next=room ») ; rejoindre un salon reste sans compte (D42-26 (2)). Le mot de passe est
  // tiré sur l'appareil (forme générée seulement).
  // Seulement avec __COMPTES__ (et __SALONS__) : le module de compte n'est importé que là.
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import { formatDuration } from "../../i18n/format";
  import { followLink, href, navigate } from "../../app/router.svelte";
  import { account, etatCompte, salonsCreesAujourdhui, type EtatServeur } from "../../account/session.svelte";
  import { creer, preparerPreuveCreation, type ErreurCreation } from "../../salon/salon.svelte";
  import { creationRefusee, texteBandeau } from "../../maintenance/etat.svelte";
  import { DUREES, PLACES_MAX, PLACES_MIN, offreDeDuree, type Duree } from "../../salon/creation";
  import Cadre from "../compte/Cadre.svelte";
  import Segmented from "../../ui/Segmented.svelte";
  import Button from "../../ui/Button.svelte";
  import Banner from "../../ui/Banner.svelte";
  import TextField from "../../ui/TextField.svelte";
  import { untrack } from "svelte";
  import { lireListeGardee } from "../../storage/partages.svelte";
  import Quotas from "../../ui/Quotas.svelte";
  import { quotasDe } from "../../ui/quotas";
  import Vitrine from "./Vitrine.svelte";
  import AvantSalon from "./AvantSalon.svelte";
  import { confirmation, confirmationAvantSalon, confirmationEnPreparation, oublierDeclin, type Resultat } from "../../salon/confirmation.svelte";
  import { Hourglass, Link2, Lock, Phone, UserX } from "../../ui/Icon";

  const connecte = $derived(__COMPTES__ && account.etat === "ouvert");
  // Sans session : le titre prend le focus à l'arrivée, comme celui de Cadre.svelte.
  let h1: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (h1) untrack(() => h1?.focus({ preventScroll: true }));
  });
  let duree = $state<Duree>(24);
  // Nom du salon, facultatif (D42-69) : jamais envoyé au serveur, mis dans le groupe MLS chiffré.
  let nom = $state("");
  // Limites du palier du compte (conception compte §11) : places et durée au plus ; PLACES_MAX (20) et 24 h sans réponse.
  let maxPlaces = $state(PLACES_MAX);
  let maxHeures = $state(24);
  // Nombre de places dit à l'écran seulement une fois lu dans le palier du compte (jamais deviné).
  let placesConnues = $state(false);
  // Plus de cadran des salons ouverts (D42-109, 8 décembre). Barres de quota (style A, 9 décembre)
  // en gratuit seulement : salons créés aujourd'hui (liste du compte) et fichiers des salons ; Plus
  // et Pro créent sans limite de nombre.
  let gratuit = $state(false);
  $effect(lireListeGardee);
  const quotas = $derived(
    gratuit ? quotasDe("free", { salonsAujourdhui: salonsCreesAujourdhui() }, getLang()).filter((q) => q.id === "salons" || q.id === "pieces") : [],
  );
  $effect(() => {
    if (!connecte) return;
    void etatCompte()
      .then((e: EtatServeur) => {
        gratuit = e.offre === 0;
        maxPlaces = Math.max(PLACES_MIN, Math.min(PLACES_MAX, e.limites.places));
        placesConnues = true;
        maxHeures = e.limites.heures;
      })
      .catch(() => undefined);
  });
  // Preuve anti-robot calculée dès l'ouverture du formulaire (audit visuel M8), pas au clic.
  $effect(() => {
    if (connecte) return untrack(preparerPreuveCreation);
  });
  let etape = $state<"cles" | "robot" | "envoi" | null>(null);
  let erreur = $state<ErreurCreation | null>(null);
  // Limite du jour ou de la connexion (429) : bouton inactif jusqu'à l'heure dite (ROBUSTESSE-15).
  let attendreJusqua = $state(0);
  let maintenant = $state(Date.now());
  $effect(() => {
    if (attendreJusqua <= Date.now()) return;
    const t = setInterval(() => {
      maintenant = Date.now();
      if (maintenant >= attendreJusqua) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  });
  const enAttente = $derived(attendreJusqua > maintenant);
  // Nom du salon : 40 points de code au plus, compteur sous le champ (SALON-ACCES-16).
  const longueurNom = $derived([...nom.trim()].length);

  // Durées (décision du propriétaire du 6 décembre) : celles de l'offre du compte ; les autres
  // (3 jours : Plus ; 7 jours : Pro) restent visibles, inactives, avec le nom de l'offre.
  const durees = $derived(
    DUREES.map((d) => {
      const o = d > maxHeures ? offreDeDuree(d) : null;
      return { value: d, label: d % 24 === 0 && d > 24 ? t("paid.days", { n: d / 24 }) : t("salon.new.hours", { n: d }), disabled: o !== null, note: o ? t(`paid.badge.${o}`) : undefined };
    }),
  );

  // Liste de « Salons » fermée dans cette page (création juste après l'inscription, page neuve) :
  // la passkey est demandée au clic, AVANT toute requête, pour que le salon soit rangé scellé et
  // survive à un rechargement (décision du propriétaire du 6 décembre, campagne d'essais, option a ;
  // AvantSalon.svelte). Annulée : rien n'est créé, l'écran le dit.
  let refus = $state<Resultat | null>(null);
  // Nouveau salon : un « Continuer sans confirmer » d'un salon précédent ne vaut plus.
  oublierDeclin();
  const preparation = $derived(confirmationEnPreparation());

  async function lancer(): Promise<void> {
    if (enAttente || etape !== null) return;
    // Nom trop long : dit sous le champ, sans demander la passkey pour rien.
    if (longueurNom > 40) {
      erreur = { code: "nom" };
      return;
    }
    // Premier geste : la cérémonie (aucune requête avant) ; rien d'autre ensuite si elle échoue.
    const r = await confirmationAvantSalon();
    refus = r === "ok" ? null : r;
    if (r !== "ok") return;
    await creerMaintenant();
  }
  async function creerMaintenant(): Promise<void> {
    refus = null;
    erreur = null;
    const e = await creer({ ttlHours: duree, maxMembers: maxPlaces, nom, onEtape: (x) => (etape = x) });
    etape = null;
    if (e) {
      erreur = e;
      if ((e.code === "limite" || e.code === "jour" || e.code === "debit") && e.retryS) attendreJusqua = Date.now() + e.retryS * 1000;
      return;
    }
    // Écran de messagerie (9 décembre) : le salon créé remplace la page de création dans
    // l'historique ; Précédent ramène à la liste, pas au formulaire.
    navigate("/room", { replace: true });
  }

  function texteErreur(e: ErreurCreation): string {
    switch (e.code) {
      case "palier":
        return t("salon.new.err.palier");
      case "jour":
        return t("salon.new.err.jour", { duree: formatDuration(e.retryS ?? 0, getLang(), { coarse: true }) });
      case "compte_requis":
        return t("salon.new.err.compte");
      case "maintenance":
        return texteBandeau() || t("salon.new.err.serveur");
      case "debit":
        return texteDebit(e.retryS);
      case "limite":
        // D42-87 : plus de limite de salons par jour ni par mois du compte, ni par connexion
        // (7 décembre) ; un 429 « limit » vient du plafond de salons vivants par réseau
        // (VivantsParBloc, quart d'heure) : dit tel quel, sans en faire une limite d'offre.
        if (e.retryS) return t("salon.new.err.limite.duree", { duree: formatDuration(e.retryS, getLang(), { coarse: true }) });
        return t("salon.new.err.limite");
      case "nom_vide":
        return t("salon.new.err.nom.vide");
      default:
        return t(`salon.new.err.${e.code}`);
    }
  }
</script>

{#if !connecte}
  <!-- Sans session : à droite (dessous sur téléphone) ce qu'il faut faire, à gauche (dessus) la
       vitrine. Dans le DOM, le bloc d'action vient d'abord : son titre prend le focus. -->
  <div class="entree" data-salon-entree>
    <section class="action" aria-labelledby="salon-entree-titre">
      <div class="col">
        <div class="tete titre-bandeau">
          <h1 id="salon-entree-titre" class="titre" tabindex="-1" data-large-title bind:this={h1}>{t("salon.vitrine.title")}</h1>
          <p class="sous">{t("salon.vitrine.sub")}</p>
        </div>
        <ul class="points" data-points>
          <li><span class="pic" aria-hidden="true"><Lock size={18} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("salon.vitrine.p1")}</strong><span class="pd">{t("salon.vitrine.p1.d")}</span></span></li>
          <li><span class="pic" aria-hidden="true"><UserX size={18} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("salon.vitrine.p2")}</strong><span class="pd">{t("salon.vitrine.p2.d")}</span></span></li>
          <li><span class="pic" aria-hidden="true"><Hourglass size={18} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("salon.vitrine.p3")}</strong><span class="pd">{t("salon.vitrine.p3.d")}</span></span></li>
          <li><span class="pic" aria-hidden="true"><Phone size={18} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("salon.vitrine.p4")}</strong><span class="pd">{t("salon.vitrine.p4.d")}</span></span></li>
        </ul>
        <!-- Liens de navigation : l'élément reste <a> ; « Créer un compte » en principal. -->
        <div class="entrer">
          <a class="b-entrer principal" data-inscription href={href("/account/sign-up?next=room")} onclick={(e) => followLink(e, "/account/sign-up?next=room")}>{t("account.signup.title")}</a>
          <a class="lien" data-connexion href={href("/account/sign-in?next=room")} onclick={(e) => followLink(e, "/account/sign-in?next=room")}>{t("salon.vitrine.login")}</a>
        </div>
        <!-- Rejoindre sans compte (D42-26 (2)) : carte à part, « sans compte » mis en avant. -->
        <aside class="rejoindre" data-rejoindre aria-labelledby="salon-rejoindre-t">
          <span class="ricone" aria-hidden="true"><Link2 size={20} strokeWidth={1.8} /></span>
          <div class="rtx">
            <p class="rtitre"><span id="salon-rejoindre-t">{t("salon.vitrine.join.titre")}</span> <span class="sans">{t("salon.vitrine.join.badge")}</span></p>
            <p class="rd">{t("salon.vitrine.join.texte")}</p>
          </div>
        </aside>
      </div>
    </section>
    <Vitrine />
  </div>
{:else}
  <Cadre titre={t("salon.new.title")} sous={t("salon.new.sub")}>
    <div class="form">
      <TextField label={t("salon.new.nom")} hint={`${t("salon.new.nom.hint")} ${t("salon.nom.compteur", { n: longueurNom })}`} bind:value={nom} maxlength={80} autocomplete="off" spellcheck={false} error={erreur?.code === "nom" ? t("salon.nom.invalide") : erreur?.code === "nom_vide" ? t("salon.new.err.nom.vide") : longueurNom > 40 ? t("salon.nom.invalide") : undefined} data-salon-nom-creation />
      <Segmented label={t("salon.new.duration")} options={durees} bind:value={duree} columns={3} />
      {#if quotas.length}<div data-salon-quotas><Quotas {quotas} /></div>{/if}
      {#if placesConnues}<p class="note info-note" data-places>{t("salon.places.max", { n: maxPlaces })}</p>{/if}
      <p class="note info-note">{t("salon.new.password")}</p>
      {#if erreur?.code === "jour"}
        <!-- 2e salon du jour en gratuit (D42-109) : le message propose les offres payantes. -->
        <div class="limite" data-salons-limite>
          <Banner kind="warn">{texteErreur(erreur)}</Banner>
          <p class="liens"><a href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")}>{t("salon.new.voir.offres")}</a></p>
        </div>
      {:else if erreur && erreur.code !== "nom" && erreur.code !== "nom_vide"}
        <Banner kind="danger">{texteErreur(erreur)}</Banner>
      {:else if creationRefusee("salons")}
        <!-- Redémarrage annoncé (D42-32) ou créations gelées (ADMIN-6) : aucune création pour l'instant. -->
        <p class="note" id="salon-ferme" data-maintenance>{creationRefusee("salons")}</p>
      {/if}
      <div class="actions">
        <Button onpress={lancer} busy={etape !== null || confirmation.enCours} disabled={creationRefusee("salons") !== "" || enAttente || preparation} aria-describedby={creationRefusee("salons") ? "salon-ferme" : undefined}>{etape ? t(`salon.new.step.${etape}`) : t("salon.new.create")}</Button>
      </div>
      <AvantSalon sorte="creer" {refus} oncontinuer={() => void creerMaintenant()} />
    </div>
  </Cadre>
{/if}

<style>
  .limite {
    display: grid;
    gap: var(--sp-2);
  }
  .liens {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-4);
    margin: 0;
  }
  /* ---------- Sans session : bloc d'action et vitrine ---------- */
  /* Comme les pages du compte (Cadre.svelte, « panneaux ») : d'un bord à l'autre de la fenêtre
     (100cqw, pas 100vw : pas de défilement horizontal), collée sous l'en-tête et sur le pied. */
  .entree {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(min(100%, 30rem), 0.8fr);
    grid-template-areas: "vitrine action";
    min-height: calc(100dvh - 64px);
    margin-inline: calc(50% - 50cqw);
    margin-block: calc(-1 * var(--sp-5)) calc(-1 * var(--sp-5));
    /* Un seul fond sous les deux moitiés, comme les pages du compte (Cadre.svelte) : aucune
       couture entre la vitrine et le bloc d'action (demande du propriétaire, 1er décembre). */
    background:
      radial-gradient(40% 60% at 11% 30%, rgb(var(--accent-rgb) / 0.1), transparent 70%),
      radial-gradient(45% 60% at 52% 96%, rgb(51 102 255 / 0.12), transparent 70%),
      radial-gradient(30% 45% at 92% 10%, rgb(51 102 255 / 0.08), transparent 70%),
      var(--bg-deep);
  }
  .entree > :global(.vitrine[data-vitrine]) {
    grid-area: vitrine;
    background: none;
  }
  .action {
    grid-area: action;
    display: grid;
    align-content: center;
    justify-items: center;
    min-width: 0;
    padding: var(--sp-6) clamp(24px, 4vw, 56px);
  }
  .col {
    display: grid;
    gap: var(--sp-5);
    width: min(100%, 30rem);
    min-width: 0;
  }
  /* Grand écran : contenu aligné sur les bords de la barre du haut, comme les pages du compte
     (Cadre.svelte, même calcul ; retour du propriétaire, 1er décembre). */
  @media (min-width: 900px) {
    .entree {
      --bord: calc(max(0px, (100cqw - 1520px) / 2) + var(--sp-5));
      padding-inline: var(--bord);
    }
    .action {
      justify-items: end;
      padding-inline: clamp(24px, 3vw, 48px) 0;
    }
    .entree :global(section.vitrine) {
      padding-inline-start: 0;
    }
  }
  @media (min-width: 1024px) {
    .entree {
      --bord: calc(max(0px, (100cqw - 1520px) / 2) + 40px);
    }
  }
  /* Grand écran : le bloc d'action dans une carte en relief, comme le formulaire du compte,
     resserrée pour tenir dans 1440 × 900 sans défiler (décision du propriétaire, 17 décembre). */
  @media (min-width: 900px) {
    .action {
      padding-block: var(--sp-5);
    }
    .action .col {
      box-sizing: content-box;
      gap: var(--sp-4);
      padding: clamp(24px, 2vw, 32px);
      border-radius: 28px;
      background: var(--card-grad);
      box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.08),
        inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08),
        0 40px 80px -40px rgb(var(--shadow-rgb) / 0.9);
    }
    .col .points {
      gap: var(--sp-3);
    }
    .col .rejoindre {
      margin-top: 0;
    }
  }
  .tete {
    display: grid;
    gap: var(--sp-2);
  }
  .titre {
    margin: 0;
    font-size: clamp(1.625rem, 1.2rem + 0.9vw, 2rem);
    font-weight: 680;
    font-stretch: 108%;
    letter-spacing: -0.025em;
    line-height: 1.1;
    text-wrap: balance;
  }
  .titre:focus {
    outline: none;
  }
  .sous {
    margin: 0;
    color: var(--text-2);
    text-wrap: pretty;
  }
  /* Avantages : icône au trait (couleur du texte secondaire, sans pastille), titre, une phrase. */
  .points {
    display: grid;
    gap: var(--sp-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .points li {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    gap: var(--sp-3);
  }
  .pic {
    display: grid;
    place-items: center;
    width: 20px;
    height: 24px;
    color: var(--text-2);
  }
  .ptx {
    display: grid;
    gap: 2px;
  }
  .ptx strong {
    color: var(--text);
    font-weight: 600;
  }
  .pd {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.5;
    text-wrap: pretty;
  }
  .lien {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 200px;
    min-height: 48px;
    color: var(--text);
    font-weight: 600;
    text-decoration: underline;
    text-decoration-color: var(--hair-2);
    text-underline-offset: 4px;
    border-radius: 12px;
  }
  @media (hover: hover) {
    .lien:hover {
      color: var(--accent-text);
      text-decoration-color: currentColor;
    }
  }
  .lien:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* Rejoindre : carte à part, sous les actions ; icône de lien, « sans compte » en pastille menthe. */
  .rejoindre {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    gap: var(--sp-3);
    margin-top: var(--sp-2);
    padding: var(--sp-4);
    border-radius: 16px;
    background: linear-gradient(160deg, rgb(var(--accent-rgb) / 0.07), rgb(var(--accent-rgb) / 0.015) 60%), var(--bg);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.16);
  }
  .ricone {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: rgb(var(--accent-rgb) / 0.12);
    color: var(--accent-text);
  }
  .rtx {
    display: grid;
    gap: var(--sp-1);
    min-width: 0;
  }
  .rtitre {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-1) var(--sp-2);
    margin: 0;
    color: var(--text);
    font-weight: 600;
  }
  .sans {
    padding: 1px 9px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: var(--fs-micro, 0.75rem);
    font-weight: 650;
    line-height: 1.25rem;
    white-space: nowrap;
  }
  .rd {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.5;
    text-wrap: pretty;
  }
  @media (forced-colors: active) {
    .rejoindre {
      border: 1px solid CanvasText;
    }
    .sans {
      border: 1px solid CanvasText;
    }
  }
  /* Tablette et téléphone : la vitrine passe au-dessus, le bloc d'action dessous. */
  @media (max-width: 899px) {
    .entree {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "vitrine" "action";
      min-height: 0;
      /* Collée au pied de page, comme sur ordinateur (aucune bande vide entre les deux). */
    }
    .action {
      align-content: start;
      padding: var(--sp-5) var(--sp-4) var(--sp-7);
    }
  }

  /* Mêmes mesures que Button.svelte (48 px, rayon 12 px), en lien. */
  .entrer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .b-entrer {
    flex: 1 1 200px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 0 20px;
    border: 1px solid transparent;
    border-radius: 12px;
    font-size: 0.9375rem;
    font-weight: 560;
    line-height: 1.2;
    text-decoration: none;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .principal {
    background: var(--accent);
    color: var(--on-accent);
  }
  @media (hover: hover) {
    .principal:hover {
      background: var(--accent-hover);
    }
  }
  .b-entrer:active {
    transform: scale(0.97);
  }
  .b-entrer:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    .b-entrer {
      transition: none;
    }
    .b-entrer:active {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .b-entrer {
      border-color: LinkText;
    }
  }
  .form {
    display: grid;
    gap: var(--sp-5);
  }
</style>
