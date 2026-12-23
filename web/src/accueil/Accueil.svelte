<script lang="ts">
  // Accueil (décisions du propriétaire du 16 décembre 2026, conception
  // docs/conception/specs/2026-12-16-accueil-design.md) : ce que fait Shhgone, dit pour lui-même,
  // sans comparaison ni concurrent ; seulement ce qui est en place dans le code. Ordinateur : la
  // colonne de lecture à gauche, l'app d'exemple collée à droite, qui suit la section lue.
  // Téléphone : l'app sous le titre, puis chaque section suivie de sa scène (copie figée).
  import { onMount } from "svelte";
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { SOURCE_URL } from "../routes/pages/depot";
  import Button from "../ui/Button.svelte";
  import { Info } from "../ui/Icon";
  import { reducedMotion } from "../ui/motion";
  import { reprendreSection } from "../ui/section";
  import Tip from "../ui/Tip.svelte";
  import type { Minuteur } from "./minuteurs";
  import Scene, { type Etat, type Vue } from "./Scene.svelte";

  onMount(reprendreSection);

  let etat = $state<Etat>("chat");
  let vue = $state<Vue>("vous");
  let minuteur = $state<Minuteur>(3);
  let telephone = $state(false);
  let scene: HTMLElement | undefined = $state();

  $effect(() => {
    const mq = matchMedia("(max-width: 899px)");
    const lire = () => {
      telephone = mq.matches;
      if (telephone) etat = "chat";
    };
    lire();
    mq.addEventListener("change", lire);
    return () => mq.removeEventListener("change", lire);
  });

  // Ordinateur : la scène prend l'état de la section qui passe au milieu de l'écran.
  function suivre(node: HTMLElement) {
    const io = new IntersectionObserver(
      (vus) => {
        if (telephone) return;
        for (const v of vus) {
          if (!v.isIntersecting) continue;
          etat = (v.target as HTMLElement).dataset.etat as Etat;
          vue = etat === "serveur" ? "serveur" : "vous";
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const s of node.querySelectorAll<HTMLElement>("[data-etat]")) io.observe(s);
    return () => io.disconnect();
  }

  function voirServeur() {
    vue = vue === "serveur" ? "vous" : "serveur";
    if (telephone) scene?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
  }
</script>

{#snippet info(texte: string)}
  <span class="i"><Tip label={t("accueil.i")} tip={texte}><Info size={16} strokeWidth={2} /></Tip></span>
{/snippet}

{#snippet copie(e: Etat)}
  {#if telephone}<div class="copie"><Scene etat={e} vue={e === "serveur" ? "serveur" : "vous"} {minuteur} copie /></div>{/if}
{/snippet}

<div class="accueil" data-accueil>
  <div class="duo">
    <div class="col" {@attach suivre}>
      <section class="hero" data-etat="chat" aria-labelledby="accueil-h1">
        <h1 id="accueil-h1">{t("accueil.h1")}</h1>
        <p class="lede" data-lede>{t("accueil.lede")}</p>
        <div class="actions">
          <Button onpress={voirServeur} aria-pressed={vue === "serveur"} data-voir-serveur>{t("accueil.voir")}</Button>
          <p class="apps">{t("accueil.apps")} <span class="bientot">{t("foot.soon")}</span>{@render info(t("accueil.apps.i"))}</p>
        </div>
      </section>

      <section id="pseudo" class="chap" data-etat="demande" aria-labelledby="accueil-pseudo">
        <h2 class="rv" id="accueil-pseudo" tabindex="-1">{t("accueil.pseudo.h")}</h2>
        <p>{t("accueil.pseudo.p")}</p>
        <ul class="facons">
          <li><strong>{t("accueil.pseudo.par")}</strong>{t("accueil.pseudo.par.d")}</li>
          <li><strong>{t("accueil.pseudo.qr")}</strong>{t("accueil.pseudo.qr.d")}</li>
        </ul>
        <p>{t("accueil.pseudo.inconnu")}{@render info(t("accueil.pseudo.i"))}</p>
        {@render copie("demande")}
      </section>

      <section id="minuteur" class="chap" data-etat="minuteur" aria-labelledby="accueil-fin">
        <h2 class="rv" id="accueil-fin" tabindex="-1">{t("accueil.fin.h")}</h2>
        <p>{t("accueil.fin.p")}{@render info(t("accueil.fin.i"))}</p>
        {@render copie("minuteur")}
      </section>

      <section id="serveur" class="chap" data-etat="serveur" aria-labelledby="accueil-serveur">
        <h2 class="rv" id="accueil-serveur" tabindex="-1">{t("accueil.serveur.h")}</h2>
        <p>{t("accueil.serveur.p")}</p>
        <table class="voit rv">
          <thead><tr><th scope="col">{t("accueil.serveur.voit")}</th><th scope="col">{t("accueil.serveur.voitPas")}</th></tr></thead>
          <tbody>
            <tr><td>{t("accueil.serveur.l1")}</td><td>{t("accueil.serveur.l1.pas")}</td></tr>
            <tr><td>{t("accueil.serveur.l2")}</td><td>{t("accueil.serveur.l2.pas")}</td></tr>
          </tbody>
        </table>
        <p class="note">{t("accueil.serveur.limites")} <a class="lien" href={href("/security")} onclick={(e) => followLink(e, "/security")} data-limites>{t("accueil.serveur.limites.lien")}</a>.{@render info(t("accueil.serveur.i"))}</p>
        {@render copie("serveur")}
      </section>

      <section id="fichiers" class="chap" data-etat="joindre" aria-labelledby="accueil-fichiers">
        <h2 class="rv" id="accueil-fichiers" tabindex="-1">{t("accueil.fichiers.h")}</h2>
        <p>{t("accueil.fichiers.p")}</p>
        <p>{t("accueil.fichiers.lien")}</p>
        <p><a class="lien" href={href("/send")} onclick={(e) => followLink(e, "/send")} data-envoyer>{t("accueil.fichiers.envoyer")}</a></p>
        {@render copie("joindre")}
      </section>
    </div>

    <div class="stage" bind:this={scene}>
      <Scene {etat} bind:vue bind:minuteur />
    </div>
  </div>

  <section id="verifier" class="bande preuves" aria-labelledby="accueil-verifier">
    <div class="tete">
      <h2 class="rv" id="accueil-verifier" tabindex="-1">{t("accueil.verifier.h")}</h2>
      <p>{t("accueil.verifier.p")}</p>
    </div>
    <dl class="rv">
      <div><dt>{t("accueil.verifier.code")}</dt><dd>{t("accueil.verifier.code.d")} <a class="lien" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{t("accueil.verifier.code.lien")}</a></dd></div>
      <div><dt>{t("accueil.verifier.repro")}</dt><dd>{t("accueil.verifier.repro.d")}</dd></div>
      <div><dt>{t("accueil.verifier.signe")}</dt><dd>{t("accueil.verifier.signe.d")} <a class="lien" href={href("/verify")} onclick={(e) => followLink(e, "/verify")}>{t("accueil.verifier.signe.lien")}</a></dd></div>
      <div><dt>{t("accueil.verifier.test")}</dt><dd>{t("accueil.verifier.test.d")}</dd></div>
      <div><dt>{t("accueil.verifier.france")}</dt><dd>{t("accueil.verifier.france.d")}</dd></div>
    </dl>
  </section>

  <section class="bande fin" aria-labelledby="accueil-fin2">
    <h2 class="rv" id="accueil-fin2">{t("accueil.fin2.h")}</h2>
    <p>{t("accueil.fin2.p")} <span class="bientot">{t("foot.soon")}</span></p>
  </section>
</div>

<style>
  /* La scène collée ne vit que dans .duo : elle s'arrête avant les bandes du bas. */
  .accueil {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    overflow-wrap: break-word;
  }
  .duo {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--sp-3);
  }
  .col {
    padding-inline: clamp(0px, 3vw, 48px);
  }
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: var(--sp-4);
  }
  .hero,
  .chap {
    min-height: calc(100svh - 96px);
    max-width: 34rem;
    padding-block: var(--sp-7);
  }
  .hero {
    max-width: none;
    gap: var(--sp-5);
  }
  h1,
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-stretch: var(--wd-display);
    font-weight: 640;
    letter-spacing: -0.03em;
    text-wrap: balance;
  }
  h1 {
    max-width: 9.5em;
    font-size: clamp(2.5rem, 1.2rem + 4.4vw, 4.5rem);
    line-height: 0.98;
  }
  h2 {
    font-size: clamp(2rem, 1.3rem + 2vw, 2.75rem);
    line-height: 1.04;
  }
  p {
    margin: 0;
    max-width: 46ch;
    color: var(--text-2);
    font-size: 1.0625rem;
    line-height: 1.55;
  }
  /* En em, pas en ch : le « 0 » du repli est plus large que celui de Mona Sans, 30ch y donnait
     une colonne 6 % plus étroite (380 px contre 406), une ligne de plus avant l'arrivée de la police. */
  .lede {
    max-width: 18.5em;
    color: var(--text);
    font-size: 1.375rem;
    line-height: 1.45;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-4) var(--sp-5);
  }
  .bientot {
    display: inline-block;
    padding: 1px 8px;
    border-radius: 6px;
    background: var(--surface-3);
    color: var(--text-2);
    font-size: 0.8125rem;
    font-weight: 520;
  }
  /* Bouton « i » : le même petit composant partout (Tip). */
  .i {
    display: inline-block;
    padding-inline: 18px 13px;
    vertical-align: -0.2em;
    color: var(--text-2);
  }
  .facons {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-2);
    font-size: 1.25rem;
    line-height: 1.35;
  }
  .facons strong {
    color: var(--text);
    font-weight: 600;
  }
  .voit {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }
  .voit th {
    padding: 0 12px 10px 0;
    text-align: start;
    font-weight: 600;
  }
  .voit td {
    width: 50%;
    padding: 12px 12px 12px 0;
    border-top: 1px solid var(--hair);
    vertical-align: top;
  }
  .voit td:last-child {
    color: var(--accent-text);
    font-weight: 520;
  }
  .lien {
    color: var(--accent-text);
    font-weight: 560;
    text-underline-offset: 0.22em;
  }
  .stage {
    position: sticky;
    inset-block-start: 76px;
    align-self: start;
    display: grid;
    height: calc(100svh - 88px);
  }
  .stage > :global(.scene) {
    align-content: center;
  }
  .bande {
    margin-block-start: var(--sp-8);
  }
  .preuves {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    align-items: start;
    gap: var(--sp-6) clamp(32px, 6vw, 120px);
    padding-inline: clamp(0px, 3vw, 48px);
  }
  .tete {
    display: grid;
    gap: var(--sp-4);
  }
  .tete p {
    max-width: 32ch;
    font-size: 1.25rem;
  }
  dl {
    margin: 0;
  }
  dl > div {
    display: grid;
    grid-template-columns: 13rem 1fr;
    gap: 8px 24px;
    padding-block: 18px;
    border-top: 1px solid var(--hair);
  }
  dt {
    font-weight: 620;
  }
  dd {
    margin: 0;
    color: var(--text-2);
  }
  .fin {
    align-content: end;
    min-height: 50svh;
    padding: clamp(32px, 5vw, 72px);
    border-radius: var(--r-2xl);
    background: var(--accent);
    color: var(--on-accent);
  }
  .fin h2 {
    max-width: 11em;
    font-size: clamp(2.75rem, 1.2rem + 4.4vw, 4.5rem);
    line-height: 0.96;
  }
  .fin p {
    color: var(--on-accent);
    font-size: 1.25rem;
  }
  .fin .bientot {
    background: rgb(5 20 15 / 0.12);
    color: var(--on-accent);
  }

  /* Téléphone : sa propre composition, pas de moitié fixe. */
  @media (max-width: 899px) {
    .duo,
    .col {
      display: contents;
    }
    .hero {
      order: 0;
      min-height: 0;
      padding-block: var(--sp-5) var(--sp-6);
    }
    .stage {
      order: 1;
      position: static;
      height: auto;
    }
    .chap {
      order: 2;
      min-height: 0;
      max-width: none;
      padding-block: var(--sp-7) 0;
    }
    h1 {
      font-size: clamp(2.375rem, 10.4vw, 3.5rem);
    }
    .lede {
      font-size: 1.1875rem;
    }
    .facons {
      font-size: 1.1875rem;
    }
    .voit {
      font-size: 0.9375rem;
    }
    .bande {
      order: 3;
      margin-block-start: var(--sp-7);
    }
    .preuves {
      grid-template-columns: minmax(0, 1fr);
      padding-inline: 0;
    }
    dl > div {
      grid-template-columns: minmax(0, 1fr);
      gap: 4px;
    }
    .fin {
      order: 4;
      min-height: 40svh;
      padding: var(--sp-6) var(--sp-5);
    }
  }
</style>
