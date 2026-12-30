<script lang="ts">
  // Accueil (D42-222, maquette docs/conception/maquettes/service/q-page) : ce que l'app fera, sans
  // comparaison ni prix. Une fonction pas encore codée n'est dite que dans « Encore en préparation ».
  import { onMount } from "svelte";
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import type { Key } from "../i18n/i18n.svelte";
  import Button from "../ui/Button.svelte";
  import { Camera, Check, EyeOff, Lock, ShieldCheck, User, UserX } from "../ui/Icon";
  import { allerSection, reprendreSection } from "../ui/section";
  import Points from "./Points.svelte";
  import Vignette from "./Vignette.svelte";

  onMount(reprendreSection);

  const FAITS = [
    [Lock, "chiffre"],
    [User, "nom"],
    [EyeOff, "pub"],
    [ShieldCheck, "code"],
  ] as const;
  const CARTES = ["duree", "protege", "ids", "demande", "deux", "vrai"] as const;
  const AUSSI = [
    [EyeOff, "vu"],
    [Camera, "capture"],
    [UserX, "bloquer"],
  ] as const;
  const JAMAIS = ["messages", "appels", "nom", "cle"] as const;
  const OUI = ["compte", "paquet", "appel", "ip"] as const;
  const PAS = ["nom", "ajoute", "ecris"] as const;
  const QUESTIONS = ["numero", "lire", "perdu", "limites", "prix", "age"] as const;
  const k = (s: string) => t(`accueil.${s}` as Key);
</script>

<div class="accueil" data-accueil>
  <section class="un" aria-labelledby="accueil-h1">
    <div>
      <h1 id="accueil-h1">{t("accueil.h1")}</h1>
      <p class="lede" data-lede>{t("accueil.lede")}</p>
      <p class="apps">{t("accueil.apps")}</p>
      <Button onpress={() => allerSection("fonctions")}>{t("accueil.voir")}</Button>
    </div>
    <Points />
  </section>

  <ul class="faits">
    {#each FAITS as [Icone, f] (f)}
      <li><Icone size={26} strokeWidth={1.75} aria-hidden="true" /><strong>{k(`fait.${f}`)}</strong><span>{k(`fait.${f}.d`)}</span></li>
    {/each}
  </ul>

  <section id="fonctions" class="fonctions" aria-labelledby="accueil-fonctions">
    <h2 id="accueil-fonctions" tabindex="-1">{t("accueil.fonctions.h")}</h2>
    <div class="grille">
      {#each CARTES as c (c)}
        <article class={c}>
          <div class="dit"><h3>{k(c)}</h3><p>{k(`${c}.d`)}</p></div>
          <Vignette nom={c} />
        </article>
      {/each}
    </div>
    <ul class="aussi">
      {#each AUSSI as [Icone, a] (a)}
        <li><Icone size={25} strokeWidth={1.75} aria-hidden="true" /><div><strong>{k(a)}</strong>{k(`${a}.d`)}</div></li>
      {/each}
    </ul>
    <p class="bientot"><strong>{t("accueil.bientot")}</strong> {t("accueil.bientot.d")}</p>
  </section>

  <section id="serveur" class="bande" aria-labelledby="accueil-serveur">
    <div>
      <h2 id="accueil-serveur" tabindex="-1">{t("accueil.serveur.h")}</h2>
      <p>{t("accueil.serveur.p")}</p>
      <a href={href("/security")} onclick={(e) => followLink(e, "/security")}>{t("accueil.serveur.lien")}</a>
    </div>
    <div>
      <h3>{t("accueil.jamais")}</h3>
      <ul>
        {#each JAMAIS as x (x)}<li><EyeOff size={22} strokeWidth={1.75} aria-hidden="true" />{k(`jamais.${x}`)}</li>{/each}
      </ul>
    </div>
    <div>
      <h3>{t("accueil.oui")}</h3>
      <ul>
        {#each OUI as x (x)}<li><Check size={22} strokeWidth={1.75} aria-hidden="true" />{k(`oui.${x}`)}</li>{/each}
      </ul>
    </div>
  </section>

  <section class="pas" aria-labelledby="accueil-pas">
    <h2 id="accueil-pas">{t("accueil.pas.h")}</h2>
    <ol>
      {#each PAS as x (x)}<li><h3>{k(`pas.${x}`)}</h3><p>{k(`pas.${x}.d`)}</p></li>{/each}
    </ol>
  </section>

  <section id="questions" class="questions" aria-labelledby="accueil-questions">
    <h2 id="accueil-questions" tabindex="-1">{t("accueil.questions.h")}</h2>
    <div>
      {#each QUESTIONS as q (q)}<details><summary>{k(`q.${q}`)}</summary><p>{k(`q.${q}.r`)}</p></details>{/each}
    </div>
  </section>
</div>

<style>
  .accueil {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin-block: calc(-1 * var(--sp-5)) var(--sp-5);
    overflow-wrap: break-word;
  }
  h1,
  h2,
  h3 {
    margin: 0;
    font-weight: 670;
    letter-spacing: -0.04em;
    line-height: 1.06;
    text-wrap: balance;
  }
  h1 {
    font-size: clamp(2.875rem, 5.5vw, 5.125rem);
  }
  h2 {
    font-size: clamp(2.125rem, 4.2vw, 3.5rem);
  }
  h2:focus {
    outline: none;
  }
  h3 {
    font-size: 1.6875rem;
    letter-spacing: -0.03em;
  }
  p {
    margin: 0;
  }
  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  section {
    scroll-margin-top: 92px;
  }

  .un {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr);
    align-items: center;
    gap: 20px;
    padding-block: 40px 44px;
    /* Les points s'envolent jusqu'au bord de l'écran. */
    margin-inline-end: calc(50% - 50cqw);
  }
  .lede {
    margin-block: 24px 14px;
    max-width: 26em;
    color: var(--text-2);
    font-size: 1.3125rem;
  }
  .apps {
    margin-block-end: 28px;
    color: var(--accent-text);
    font-size: 1.125rem;
    font-weight: 620;
  }

  .faits {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0 20px;
    border-block-start: 1px solid var(--hair-2);
  }
  .faits li {
    display: grid;
    align-content: start;
    gap: 2px;
    padding-block: 26px;
    color: var(--text-2);
  }
  .faits :global(svg) {
    margin-block-end: 8px;
    color: var(--accent-text);
  }
  .faits strong,
  .aussi strong {
    display: block;
    color: var(--text);
    font-size: 1.125rem;
    font-weight: 640;
    letter-spacing: -0.015em;
  }

  .fonctions {
    padding-block-start: 76px;
  }
  .grille {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 18px;
    margin-block-start: 34px;
  }
  article {
    grid-column: span 4;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 26px;
    min-width: 0;
    padding: 30px 30px 0;
    border-radius: var(--r-2xl);
    overflow: hidden;
    background: var(--card-solid);
  }
  article p {
    margin-block-start: 9px;
    max-width: 30em;
    color: color-mix(in srgb, var(--text) 78%, transparent);
    font-size: 1.0625rem;
  }
  .duree {
    grid-column: span 7;
    background: var(--ciel);
  }
  .protege {
    grid-column: span 5;
  }
  .ids {
    background: var(--lavande);
  }
  .deux {
    background: var(--menthe);
  }
  .vrai {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    background: var(--rose);
  }
  .vrai > :global(*) {
    flex: 1 1 0;
  }
  .vrai .dit {
    padding-block-end: 30px;
  }

  .aussi {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 30px 40px;
    margin-block-start: 46px;
  }
  .aussi li {
    display: flex;
    gap: 14px;
    color: var(--text-2);
    line-height: 1.45;
  }
  .aussi li > div {
    min-width: 0;
  }
  .aussi :global(svg) {
    flex: none;
    color: var(--accent-text);
  }
  .bientot {
    margin-block-start: 46px;
    max-width: none;
    padding: 20px 24px;
    border: 1.5px dashed var(--hair-2);
    border-radius: var(--r-xl);
    color: var(--text-2);
  }
  .bientot strong {
    color: var(--text);
  }

  .bande {
    display: grid;
    grid-template-columns: 1.35fr 1fr 1fr;
    gap: 56px;
    margin-block-start: 84px;
    margin-inline: calc(50% - 50cqw);
    padding: 80px calc(50cqw - 50%);
    background: var(--nuit);
    color: #fff;
  }
  .bande > div {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .bande h2 {
    font-size: clamp(2rem, 3.5vw, 2.875rem);
  }
  .bande p {
    margin-block: 18px 20px;
    max-width: 26em;
    color: #bac6e2;
  }
  .bande a {
    display: inline-flex;
    align-items: center;
    min-height: 46px;
    color: #9dbdff;
    font-weight: 620;
    text-underline-offset: 5px;
  }
  .bande a:focus-visible {
    outline-color: #9dbdff;
  }
  .bande h3 {
    padding-block-end: 14px;
    border-block-end: 1px solid rgb(255 255 255 / 0.18);
    font-size: 1.375rem;
  }
  .bande li {
    display: flex;
    gap: 12px;
    padding-block: 13px;
    border-block-end: 1px solid rgb(255 255 255 / 0.1);
    font-size: 1.0625rem;
    line-height: 1.4;
  }
  .bande :global(svg) {
    flex: none;
    color: #9dbdff;
  }

  .pas {
    padding-block-start: 80px;
  }
  .pas ol {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 36px;
    margin-block-start: 32px;
    counter-reset: pas;
  }
  .pas li {
    counter-increment: pas;
    padding-block-start: 18px;
    border-block-start: 2px solid var(--accent-text);
  }
  .pas li::before {
    content: counter(pas);
    display: block;
    margin-block-end: 6px;
    color: var(--accent-text);
    font-size: 1.1875rem;
    font-weight: 660;
  }
  .pas p {
    margin-block-start: 6px;
    color: var(--text-2);
  }

  .questions {
    display: grid;
    grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr);
    gap: 50px;
    padding-block-start: 88px;
  }
  details {
    border-block-start: 1px solid var(--hair-2);
  }
  details:last-child {
    border-block-end: 1px solid var(--hair-2);
  }
  summary {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 20px;
    min-height: 66px;
    font-size: 1.1875rem;
    font-weight: 600;
    text-wrap: balance;
    letter-spacing: -0.015em;
    line-height: 1.3;
    list-style: none;
    cursor: pointer;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary::after {
    content: "";
    flex: none;
    width: 10px;
    height: 10px;
    margin: 0 6px 5px 0;
    border: solid var(--accent-text);
    border-width: 0 2.4px 2.4px 0;
    rotate: 45deg;
  }
  [open] > summary::after {
    rotate: 225deg;
  }
  details p {
    padding: 0 44px 22px 0;
    color: var(--text-2);
  }
  @media (prefers-reduced-motion: no-preference) {
    summary::after {
      transition: rotate var(--dur-fast) var(--ease-out);
    }
  }

  @media (max-width: 899px) {
    .accueil {
      margin-block-start: calc(-1 * var(--sp-3));
    }
    .un {
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
      padding-block: 30px 22px;
      margin-inline-end: 0;
    }
    .un > :global(canvas) {
      width: 100cqw;
      margin-inline: calc(50% - 50cqw);
    }
    h1 {
      font-size: clamp(2.5rem, 12.6vw, 4rem);
    }
    .lede {
      margin-block: 18px 12px;
      font-size: 1.15rem;
    }
    .apps {
      margin-block-end: 22px;
    }
    .faits {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
    }
    .faits li {
      padding-block: 20px 18px;
    }
    .fonctions {
      padding-block-start: 52px;
    }
    .grille {
      gap: 14px;
      margin-block-start: 22px;
    }
    article,
    article:nth-child(n) {
      grid-column: 1 / -1;
      gap: 22px;
      padding: 26px 24px 0;
      border-radius: 28px;
    }
    .aussi,
    .pas ol {
      grid-template-columns: minmax(0, 1fr);
      gap: 24px;
      margin-block-start: 32px;
    }
    .bientot {
      margin-block-start: 34px;
    }
    .bande {
      grid-template-columns: minmax(0, 1fr);
      gap: 34px;
      margin-block-start: 58px;
      padding-block: 56px;
    }
    .pas {
      padding-block-start: 58px;
    }
    .questions {
      grid-template-columns: minmax(0, 1fr);
      gap: 20px;
      padding-block-start: 60px;
    }
    summary {
      padding-block: 10px;
      font-size: 1.125rem;
    }
    details p {
      padding-inline-end: 10px;
    }
  }
  @media (max-width: 599px) {
    .vrai {
      flex-direction: column;
      align-items: stretch;
    }
    .vrai > :global(*) {
      flex: none;
    }
    .vrai .dit {
      padding-block-end: 0;
    }
  }
  @media (forced-colors: active) {
    article,
    .bande {
      border: 1px solid CanvasText;
    }
  }
</style>
