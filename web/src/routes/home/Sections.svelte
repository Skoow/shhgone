<script lang="ts">
  // Accueil, sous le héros : un parcours où chaque idée n'est dite qu'une fois (audit des
  // répétitions du 25 novembre). Comment ça marche (infographie animée) → la vie d'un lien
  // (durées, ouvertures, fin ; chiffres lus dans limits.ts) → ce qui reste hors de notre portée
  // (sans compte, nettoyage, salon ; lien en deux et ce que voit le serveur) → vérification du
  // site → offres ; les questions suivent (Faq.svelte). Fonds raccordés au fond de la page
  // (.fondu, ui/base.css), biais et sections droites en alternance, filet lumineux aux jonctions.
  // Animations en CSS seulement, lentes, arrêtées hors écran et coupées en mouvement réduit.
  import { followLink, href } from "../../app/router.svelte";
  import { formatDuration } from "../../i18n/format";
  import { getLang, t, type Key } from "../../i18n/i18n.svelte";
  import { cleTaille } from "../../i18n/bourrage";
  import { MAX_OPENS, PW_BLOCK_HOURS, PW_TRIES, PW_TRIES_TOTAL, TTL_HOURS, TTL_MAX_HOURS } from "../../limits";
  import { SOURCE_URL } from "../pages/depot";
  import { reveal } from "../../ui/attach";
  import { reducedMotion } from "../../ui/motion";
  import { ArrowRight, Broom, Eye, EyeOff, FileText, KeyRound, Server, ShieldCheck, Trash2, UserX } from "../../ui/Icon";
  import OffersStrip from "../../ui/OffersStrip.svelte";
  import SecureDemo from "../../ui/SecureDemo.svelte";
  import TabIcon from "../../ui/TabIcon.svelte";

  const priv = ["account", "clean", "room"] as const;
  const lang = $derived(getLang());
  const hours = $derived(new Intl.ListFormat(lang, { type: "disjunction" }).format(TTL_HOURS.map((h) => formatDuration(h * 3600, lang))));
  const life = $derived([
    { k: "ttl", p: t("home.life.ttl.p", { hours }) },
    { k: "opens", p: t("home.life.opens.p", { n: MAX_OPENS }) },
    { k: "last", p: t("home.life.last.p") },
    { k: "early", p: t("home.life.early.p", { tries: PW_TRIES_TOTAL, n: PW_TRIES, h: PW_BLOCK_HOURS }) },
  ]);

  // Ouvertures du schéma « La vie d'un lien » (retour du propriétaire, 1er décembre) : on choisit
  // le nombre d'ouvertures permises (1 à MAX_OPENS) en appuyant sur un carré ; les ouvertures se
  // prennent une à une dans l'ordre (1, 2, 3…), « Plus de nouvelle ouverture » s'allume à la
  // dernière, puis toutes s'éteignent d'un coup et la boucle reprend de la gauche (un seul sens,
  // de gauche à droite : retour du propriétaire, 1er décembre).
  // `prises` : ouvertures déjà prises ; mouvement réduit ou hors écran : tout est pris, sans boucle.
  let permises = $state<number>(MAX_OPENS);
  // Aucun carré n'est marqué « choisi » avant un appui (retour du propriétaire, 1er décembre : le
  // 5 paraissait présélectionné) ; l'animation joue sur MAX_OPENS en attendant.
  let choisi = $state(false);
  let prises = $state<number>(MAX_OPENS);
  let enVue = $state(false);
  const PAS_MS = 900;
  const PAUSE_MS = 2200;
  $effect(() => {
    const n = permises;
    if (!enVue) {
      prises = n;
      return;
    }
    let k = 0;
    prises = 0;
    let minuteur: ReturnType<typeof setTimeout>;
    const pas = () => {
      k = k === n ? 0 : k + 1;
      prises = k;
      minuteur = setTimeout(pas, k === n ? PAUSE_MS : k === 0 ? PAUSE_MS / 2 : PAS_MS);
    };
    minuteur = setTimeout(pas, PAS_MS);
    return () => clearTimeout(minuteur);
  });

  /** Boucles d'une section : jouées seulement quand elle est près de l'écran (aucune en mouvement réduit). */
  function joue(node: HTMLElement): (() => void) | void {
    if (reducedMotion() || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        node.classList.toggle("joue", e!.isIntersecting);
        if (node.classList.contains("life")) enVue = e!.isIntersecting;
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(node);
    return () => io.disconnect();
  }
  /** Lueur qui suit le pointeur sur une carte, le temps du survol (variables CSS seulement ; souris, pas au toucher). */
  function lueur(node: HTMLElement): () => void {
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = node.getBoundingClientRect();
      node.style.setProperty("--mx", `${e.clientX - r.left}px`);
      node.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    // La souris sortie de la carte, la lueur s'en va avec elle : sans cela elle restait figée au
    // dernier endroit survolé (retour du propriétaire, 1er décembre).
    const quitte = () => {
      node.style.removeProperty("--mx");
      node.style.removeProperty("--my");
    };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", quitte);
    node.addEventListener("pointercancel", quitte);
    return () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", quitte);
      node.removeEventListener("pointercancel", quitte);
    };
  }
</script>

<!-- Comment ça marche : l'infographie animée (sept étapes, de votre appareil à celui du
     destinataire), seule explication du parcours sur l'accueil. Titre centré au-dessus de
     l'infographie, elle-même centrée, à toutes les largeurs (retour du propriétaire, 2 décembre). -->
<section class="sec how fondu fondu-biais filet" id="comment" aria-labelledby="how-title">
  <div class="head centre rv" {@attach reveal}>
    <h2 id="how-title" tabindex="-1">{t("home.how.title")}</h2>
    <p>{t("home.how.lede")}</p>
  </div>
  <SecureDemo labelledby="how-title" />
</section>

<!-- La vie d'un lien : schéma à gauche, règles à droite (chiffres lus dans limits.ts). -->
<section class="sec life fondu filet" aria-labelledby="life-title" data-boucle {@attach joue}>
  <!-- Schéma (les règles sont dites à côté) : le temps qui passe jusqu'à l'échéance, les
       ouvertures qui se prennent une à une, puis l'effacement ; dessous, ce qui l'efface plus tôt.
       Décoratif (aria-hidden rangée par rangée), sauf le choix du nombre d'ouvertures. -->
  <div class="track card-relief rv" {@attach reveal} {@attach lueur}>
    <div class="row" aria-hidden="true">
      <span class="rl">{t("home.life.time")}</span>
      <div class="rail"><span class="fill"></span><span class="end"></span></div>
      <div class="ends num"><span>{t("home.life.start")}</span><span>{t("home.life.end")} · {formatDuration(TTL_HOURS[0] * 3600, lang)} → {formatDuration(TTL_MAX_HOURS * 3600, lang)}</span></div>
    </div>
    <div class="row">
      <span class="rl" aria-hidden="true">{t("home.life.opens")}</span>
      <div class="ops" role="group" aria-label={t("home.life.opens.choix")} data-ouvertures>
        {#each Array.from({ length: MAX_OPENS }, (_, j) => j + 1) as j (j)}
          <button type="button" class={["op", "num", { prise: j <= prises && j <= permises, hors: j > permises }]} aria-pressed={choisi && j === permises} aria-label={t("home.life.opens.n", { n: j })} onclick={() => ((permises = j), (choisi = true))}>{j}</button>
        {/each}
        <span class={["nomore", { atteint: prises >= permises }]} aria-hidden="true">{t("home.life.after")}</span>
      </div>
    </div>
    <div class="row gonerow" aria-hidden="true">
      <span class="dust"></span><span class="gone">{t("home.life.gone")}</span>
    </div>
    <div class="early" aria-hidden="true">
      <span class="rl">{t("home.life.early.t")}</span>
      <span class="chip"><Trash2 size={14} strokeWidth={2} />{t("home.life.chip.manage")}</span>
      <span class="chip"><Trash2 size={14} strokeWidth={2} />{t("home.life.chip.recipient")}</span>
      <span class="chip num"><KeyRound size={14} strokeWidth={2} />{t("home.life.chip.tries", { n: PW_TRIES_TOTAL })}</span>
    </div>
  </div>
  <div class="ltx">
    <div class="head rv" {@attach reveal}>
      <h2 id="life-title">{t("home.life.title")}</h2>
      <p>{t("home.life.lede")}</p>
    </div>
    <dl class="rules">
      {#each life as r, i (r.k)}
        <div class="rv" style:--i="{i * 70}ms" {@attach reveal}><dt>{t(`home.life.${r.k}.t` as Key)}</dt><dd>{r.p}</dd></div>
      {/each}
    </dl>
    <p class="endp">{t("home.life.end.p")}</p>
  </div>
</section>

<section class="sec priv fondu fondu-biais fondu-biais-inv filet" id="serveur" aria-labelledby="priv-title">
  <div class="pcol">
    <div class="head rv" {@attach reveal}>
      <h2 id="priv-title" tabindex="-1">{t("home.priv.title")}</h2>
      <p>{t("home.priv.lede")}</p>
      <a class="more" href={href("/security")} onclick={(e) => followLink(e, "/security")}>{t("home.why.more")}<ArrowRight size={18} strokeWidth={1.9} aria-hidden="true" /></a>
    </div>
    <ul class="plist">
      {#each priv as k, i (k)}
        <li class={["prow", "rv"]} data-priv-card style:--i="{i * 70}ms" {@attach reveal}>
          <span class="tile-ic" aria-hidden="true">
            {#if k === "account"}<UserX size={22} strokeWidth={1.8} />{:else if k === "clean"}<Broom size={22} strokeWidth={1.8} />{:else}<TabIcon id="chat" size={22} />{/if}
          </span>
          <div>
            <!-- Plus de « bientôt » : le salon existe (retour du propriétaire, 1er décembre). -->
            <h3>{t(`home.priv.${k}.t` as Key)}</h3>
            <!-- Avec le compte (__COMPTES__) seulement, la ligne dit ce que garde le compte (conception compte §16). -->
            <p>{t((__COMPTES__ && k === "account" ? "home.priv.account.p.comptes" : `home.priv.${k}.p`) as Key)}</p>
          </div>
        </li>
      {/each}
    </ul>
  </div>
  <!-- Le lien en deux, agrandi : l'adresse va au serveur ; tout ce qui suit le « # » reste dans le
       navigateur. Exemple de la longueur réelle (43 caractères : la clé de 32 octets en base64url),
       jamais une vraie clé. Dessous, comme la réponse « Que voit le serveur ? » (spécification §36) :
       ce qu'il voit et garde jusqu'à l'échéance (données chiffrées, taille arrondie, échéance au
       quart d'heure, ouvertures et essais restants), ce qu'il voit sans l'enregistrer (adresse IP,
       jamais sur disque ; heures des envois et des ouvertures, en mémoire seulement) et ce qu'il ne
       voit jamais. -->
  <figure class="link card-relief rv" data-key-note {@attach reveal} {@attach lueur}>
    <div class="lk-bar" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="lk" aria-hidden="true">
      <span class="lk-a"><span class="lk-l">{t("home.key.server")}</span><span class="lk-v num">https://shhgone.com/s</span></span>
      <span class="lk-b"><span class="lk-l"><KeyRound size={13} strokeWidth={2} />{t("home.key.browser")}</span><span class="lk-v num">#Kq7mXw2Rt9pLz4VbN8cYe1HsJ6uFa3DgQo5WtM0rEiA</span></span>
    </div>
    <div class="sees">
      <div class="sv-col">
        <p class="sv-t"><Server size={15} strokeWidth={2} aria-hidden="true" />{t("home.sees.keep.t")}</p>
        <ul>{#each [1, 2, 3, 4] as n (n)}<li>{t(cleTaille(`home.sees.keep.${n}` as Key))}</li>{/each}</ul>
      </div>
      <div class="sv-col live">
        <p class="sv-t"><Eye size={15} strokeWidth={2} aria-hidden="true" />{t("home.sees.live.t")}</p>
        <ul>{#each [1, 2] as n (n)}<li>{t(`home.sees.live.${n}` as Key)}</li>{/each}</ul>
      </div>
      <div class="sv-col never">
        <p class="sv-t"><EyeOff size={15} strokeWidth={2} aria-hidden="true" />{t("home.never.t")}</p>
        <ul>{#each [1, 2, 3, 4] as n (n)}<li>{t(`home.never.${n}` as Key)}</li>{/each}</ul>
      </div>
    </div>
    <figcaption>{t("home.key.note")}</figcaption>
  </figure>
</section>

<!-- Grande typographie : on n'a pas à nous croire sur parole. -->
<section class="sec trust fondu filet" aria-labelledby="trust-title">
  <div class="big rv" {@attach reveal}>
    <h2 id="trust-title">{t("home.trust.title")}</h2>
    <p>{t("home.trust.lede")}</p>
  </div>
  <ul class="tcards">
    <li class="tc card-relief rv" style:--i="0ms" {@attach reveal} {@attach lueur}>
      <span class="tile-ic grand" aria-hidden="true"><FileText size={30} strokeWidth={1.7} /></span>
      <h3>{t("home.trust.code.t")}</h3>
      <p>{t("home.trust.code.p")}</p>
      <a class="more" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{t("home.trust.code.go")}<span class="sr-only"> {t("home.trust.newTab")}</span><ArrowRight size={16} strokeWidth={1.9} aria-hidden="true" /></a>
    </li>
    <li class="tc card-relief rv" style:--i="90ms" {@attach reveal} {@attach lueur}>
      <span class="tile-ic grand" aria-hidden="true"><ShieldCheck size={30} strokeWidth={1.7} /></span>
      <h3>{t("home.trust.verify.t")}</h3>
      <p>{t("home.trust.verify.p")}</p>
      <!-- Ce que répondent les deux outils de la page « Vérifier » (cosign, puis le vérificateur). -->
      <pre class="term num" aria-hidden="true"><span>$ cosign verify-blob …</span>
<b>Verified OK</b>
<span>$ node verifier.mjs …</span>
<b>conforme</b></pre>
      <a class="more" href={href("/verify")} onclick={(e) => followLink(e, "/verify")}>{t("home.trust.verify.go")}<ArrowRight size={16} strokeWidth={1.9} aria-hidden="true" /></a>
    </li>
    <li class="tc card-relief rv" style:--i="180ms" {@attach reveal} {@attach lueur}>
      <span class="tile-ic grand" aria-hidden="true"><EyeOff size={30} strokeWidth={1.7} /></span>
      <h3>{t("home.trust.test.t")}</h3>
      <p>{t("home.trust.test.p")}</p>
    </li>
  </ul>
</section>

<section class="sec offers fondu fondu-biais filet" aria-labelledby="offers-title">
  <!-- Titre centré, le texte d'introduction dessous, centré lui aussi. -->
  <div class="head centre rv" {@attach reveal}>
    <h2 id="offers-title">{t("home.offers.title")}</h2>
    <p>{t("home.offers.lede")}</p>
  </div>
  <OffersStrip cards />
</section>

<style>
  .sec {
    display: grid;
    gap: var(--sp-7);
    padding-block: 104px 112px;
    scroll-margin-top: 72px;
  }
  @media (min-width: 1024px) {
    .sec {
      padding-block: 136px 144px;
    }
  }
  /* Les sections en biais gardent l'air au-dessus et au-dessous de la pente. */
  .fondu-biais {
    padding-block: calc(104px + var(--pente)) calc(112px + var(--pente));
  }
  @media (min-width: 1024px) {
    .fondu-biais {
      padding-block: calc(120px + var(--pente)) calc(128px + var(--pente));
    }
  }
  /* Lueurs propres à chaque section (lues par .fondu::before, ui/base.css). */
  .how {
    --lueur: rgb(var(--accent-rgb) / 0.07);
    --lueur-x: 18%;
  }
  .priv {
    --lueur: rgb(var(--blue-rgb) / 0.07);
    --lueur-x: 78%;
    --lueur-y: 55%;
  }
  .life {
    --lueur: rgb(var(--accent-rgb) / 0.06);
    --lueur-x: 25%;
    --lueur-y: 50%;
  }
  .trust {
    --lueur: rgb(var(--accent-rgb) / 0.08);
    --lueur-x: 50%;
    --lueur-y: 30%;
  }
  .offers {
    --lueur: rgb(var(--sky-rgb) / 0.06);
    --lueur-x: 70%;
  }

  /* ---------- Titres : à gauche, le sous-titre TOUJOURS sous le titre, jamais à côté
     (demande du propriétaire, 1er décembre), à toutes les largeurs ---------- */
  .head {
    display: grid;
    justify-items: start;
    gap: var(--sp-3);
    min-width: 0;
  }
  .head > * {
    max-width: 100%;
  }
  .head.centre {
    justify-items: center;
    gap: var(--sp-4);
    text-align: center;
  }
  .head.centre p {
    text-wrap: balance;
  }
  h2 {
    margin: 0;
    min-width: 0;
    overflow-wrap: break-word;
    font-size: clamp(2.25rem, 1.4rem + 2.8vw, 4rem);
    line-height: 1.02;
    font-weight: 700;
    font-stretch: 112%;
    letter-spacing: -0.035em;
    text-wrap: balance;
  }
  h2:focus {
    outline: none;
  }
  .head p {
    margin: 0;
    max-width: 46ch;
    color: var(--text-cool-2);
    font-size: 1.0625rem;
    line-height: 1.55;
    text-wrap: pretty;
  }
  /* Sous-titre légèrement en retrait sous le titre aligné à gauche (demande du propriétaire,
     1er décembre) ; pas de retrait sous un titre centré. */
  .head:not(.centre) p,
  .big p {
    padding-inline-start: 0.75rem;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 1.125rem;
    line-height: 1.3;
    letter-spacing: -0.01em;
  }

  /* ---------- Hors de notre portée : texte à gauche, lien agrandi à droite ---------- */
  .priv {
    align-items: center;
  }
  @media (min-width: 1024px) {
    .priv {
      grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
      column-gap: clamp(40px, 5vw, 88px);
    }
  }
  .pcol {
    display: grid;
    gap: var(--sp-6);
    min-width: 0;
  }
  .plist {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-5) var(--sp-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .prow {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    gap: var(--sp-3);
    align-items: start;
    min-width: 0;
  }
  .prow h3 {
    font-size: 1rem;
  }
  .prow h3,
  .prow p {
    overflow-wrap: break-word;
    min-width: 0;
  }
  .prow p {
    margin: 0;
    color: var(--text-cool-2);
    font-size: 0.9375rem;
    line-height: 1.5;
  }
  /* Pastille d'icône : verre bleu doux, bord intérieur lumineux. */
  .tile-ic {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 14px;
    background: radial-gradient(circle at 50% 0%, rgb(var(--blue-rgb) / 0.22), rgb(var(--blue-rgb) / 0.04) 70%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.1),
      inset 0 0 0 1px rgb(var(--blue-rgb) / 0.28);
    color: var(--info);
  }
  /* Cartes « On n'a pas à nous croire sur parole » : pastille plus grande, centrée au-dessus du
     titre et du texte, centrés eux aussi (retour du propriétaire, 1er décembre) ; le terminal
     garde son texte aligné à gauche. */
  .tile-ic.grand {
    width: 60px;
    height: 60px;
    border-radius: 18px;
  }
  .more {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 44px;
    color: var(--accent-text);
    font-weight: 650;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 6px;
  }
  .more :global(svg) {
    transition: transform 420ms var(--ease-settle);
  }
  .more:hover :global(svg) {
    transform: translateX(4px);
  }
  .more:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
    border-radius: 6px;
  }
  /* Carte en relief : bord intérieur lumineux, ombre douce, lueur qui suit la souris (--mx, --my). */
  .card-relief {
    position: relative;
    border-radius: var(--r-2xl);
    background:
      radial-gradient(260px circle at var(--mx, 50%) var(--my, -40%), rgb(var(--accent-rgb) / 0.07), transparent 70%),
      var(--card-grad);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08),
      0 40px 80px -40px rgb(var(--shadow-rgb) / 0.9);
  }
  .link {
    display: grid;
    gap: var(--sp-5);
    margin: 0;
    padding: var(--sp-5);
    min-width: 0;
  }
  .lk-bar {
    display: flex;
    gap: 6px;
  }
  .lk-bar i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: rgb(var(--fg-rgb) / 0.14);
  }
  .lk {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    border-radius: var(--r-xl);
    background: var(--well);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08);
    overflow: hidden;
  }
  .lk-a,
  .lk-b {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding: var(--sp-4) var(--sp-5);
  }
  .lk-b {
    border-block-start: 2px dashed rgb(var(--accent-rgb) / 0.5);
    background: rgb(var(--accent-rgb) / 0.08);
  }
  .lk-l {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-cool-3);
    font-family: var(--font-mono);
    font-size: var(--fs-micro);
  }
  .lk-b .lk-l {
    color: var(--accent-text);
  }
  .lk-v {
    font-family: var(--font-mono);
    font-size: clamp(1rem, 0.8rem + 0.8vw, 1.5rem);
    color: var(--text-cool);
    overflow-wrap: anywhere;
  }
  .lk-b .lk-v {
    color: var(--accent-text);
    font-weight: 600;
  }
  @media (min-width: 600px) {
    .lk {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .lk-b {
      border-block-start: 0;
      border-inline-start: 2px dashed rgb(var(--accent-rgb) / 0.5);
    }
  }
  /* Trois groupes, l'un sous l'autre : vu et gardé jusqu'à l'échéance, vu sans être enregistré,
     jamais vu. Carte assez large : l'intitulé à gauche, les éléments à droite sur deux colonnes. */
  .sees {
    container-type: inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-2);
  }
  .sv-col {
    min-width: 0;
    overflow-wrap: anywhere;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: rgb(var(--fg-rgb) / 0.025);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.07);
  }
  .sv-col.live {
    background: rgb(var(--blue-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px rgb(var(--blue-rgb) / 0.18);
  }
  .sv-col.never {
    background: rgb(var(--accent-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.22);
  }
  .sv-t {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
    margin: 0 0 var(--sp-3);
    color: var(--text-cool);
    font-family: var(--font-mono);
    font-size: var(--fs-micro);
    line-height: 1.4;
    letter-spacing: 0.02em;
    text-wrap: balance;
  }
  .sv-t :global(svg) {
    flex: none;
    margin-block-start: 1px;
  }
  .live .sv-t {
    color: var(--hue-blue-2);
  }
  .never .sv-t {
    color: var(--accent-text);
  }
  .sv-col ul {
    display: grid;
    gap: 4px var(--sp-4);
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-cool-2);
    font-size: 0.9375rem;
    line-height: 1.45;
  }
  /* Tiret en retrait suspendu : une ligne qui passe à la ligne reste alignée sur le texte. */
  .sv-col li {
    padding-inline-start: 1em;
    text-indent: -1em;
  }
  .sv-col li::before {
    content: "– ";
    color: var(--text-3);
  }
  @container (min-width: 34rem) {
    .sv-col {
      display: grid;
      grid-template-columns: 11.5rem minmax(0, 1fr);
      align-items: start;
      column-gap: var(--sp-4);
    }
    .sv-t {
      margin: 0;
      padding-block-start: 2px;
    }
    /* Les éléments se suivent dans la phrase, séparés par un point médian. */
    .sv-col ul {
      display: block;
    }
    .sv-col li {
      display: inline;
      padding: 0;
      text-indent: 0;
    }
    .sv-col li::before {
      content: none;
    }
    .sv-col li:not(:last-child)::after {
      content: "  ·  ";
      color: var(--text-3);
      white-space: pre;
    }
  }
  .link figcaption {
    color: var(--text-cool-3);
    font-size: var(--fs-micro);
    line-height: 1.5;
  }

  /* ---------- La vie d'un lien : schéma à gauche, règles à droite ---------- */
  .life {
    align-items: center;
  }
  @media (min-width: 1024px) {
    .life {
      grid-template-columns: minmax(0, 6fr) minmax(0, 6fr);
      column-gap: clamp(40px, 5vw, 88px);
    }
  }
  .ltx {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .track {
    display: grid;
    gap: var(--sp-5);
    padding: var(--sp-6) var(--sp-5);
    min-width: 0;
    color: var(--text-cool-2);
    font-size: var(--fs-small);
  }
  .row {
    display: grid;
    gap: var(--sp-2);
  }
  .rl {
    color: var(--text-cool);
    font-family: var(--font-mono);
    font-size: var(--fs-micro);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .ends {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--sp-2);
    font-family: var(--font-mono);
    font-size: var(--fs-micro);
  }
  .rail {
    position: relative;
    height: 10px;
    border-radius: 10px;
    background: repeating-linear-gradient(90deg, rgb(var(--fg-rgb) / 0.12) 0 6px, transparent 6px 10px);
  }
  .fill {
    position: absolute;
    inset: 0;
    border-radius: 10px;
    background: linear-gradient(90deg, rgb(var(--accent-rgb) / 0.12), rgb(var(--accent-rgb) / 0.85));
    box-shadow: 0 0 18px -4px rgb(var(--accent-rgb) / 0.6);
    transform-origin: left;
    transform: scaleX(0.62);
  }
  .end {
    position: absolute;
    inset-inline-end: 0;
    top: 50%;
    width: 18px;
    height: 18px;
    translate: 0 -50%;
    border-radius: 50%;
    background: var(--sunk);
    box-shadow: inset 0 0 0 2px var(--accent-text);
  }
  .ops {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  /* Carré d'une ouverture : un vrai bouton (choix du nombre d'ouvertures permises). Éteint par
     défaut ; « prise » : l'ouverture a eu lieu ; « hors » : au-delà du nombre choisi. 44 px : cible
     tactile minimale (mobile-app.spec.ts). */
  .op {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: var(--chip);
    color: var(--text-cool-3);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 700;
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.2);
    cursor: pointer;
    transition:
      background-color 260ms var(--ease-out),
      color 260ms var(--ease-out),
      box-shadow 260ms var(--ease-out),
      opacity 260ms var(--ease-out);
  }
  .op.prise {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 0 0 4px rgb(var(--accent-rgb) / 0.1);
  }
  .op.hors {
    opacity: 0.45;
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.12);
  }
  .op[aria-pressed="true"] {
    outline: 2px solid rgb(var(--accent-rgb) / 0.55);
    outline-offset: 3px;
  }
  .op:focus-visible {
    outline: 2px solid var(--focus, var(--accent-text));
    outline-offset: 3px;
  }
  @media (hover: hover) {
    .op:hover {
      opacity: 1;
      box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.6);
    }
    .op.prise:hover {
      box-shadow: 0 0 0 4px rgb(var(--accent-rgb) / 0.22);
    }
  }
  .nomore {
    margin-inline-start: auto;
    padding: 4px 10px;
    border-radius: var(--r-pill);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.14);
    font-size: var(--fs-micro);
    opacity: 0.35;
    transition:
      opacity 260ms var(--ease-out),
      color 260ms var(--ease-out);
  }
  .nomore.atteint {
    opacity: 1;
    color: var(--text-cool);
  }
  .gonerow {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: rgb(var(--accent-rgb) / 0.05);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.2);
  }
  .dust {
    flex: none;
    width: 64px;
    height: 22px;
    background: radial-gradient(circle, var(--accent-text) 0 1.6px, transparent 2px) 0 0 / 8px 8px;
    -webkit-mask-image: linear-gradient(90deg, #000, transparent);
    mask-image: linear-gradient(90deg, #000, transparent);
  }
  .gone {
    color: var(--accent-text);
    font-weight: 650;
  }
  .early {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    padding-block-start: var(--sp-4);
    border-block-start: 1px dashed rgb(var(--fg-rgb) / 0.12);
  }
  .early .rl {
    flex-basis: 100%;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.1);
  }
  .chip :global(svg) {
    color: var(--info);
  }
  @media (prefers-reduced-motion: no-preference) {
    .life .fill {
      animation: vie 12s var(--ease-in-out) infinite;
    }
    .life:not(:global(.joue)) .fill {
      animation-play-state: paused;
    }
  }
  @keyframes vie {
    0% {
      transform: scaleX(0);
    }
    80%,
    92% {
      transform: scaleX(1);
    }
    100% {
      transform: scaleX(1);
      opacity: 0;
    }
  }
  .rules {
    display: grid;
    gap: 0;
    margin: 0;
  }
  .rules > div {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding-block: var(--sp-4);
    border-block-start: 1px solid rgb(var(--fg-rgb) / 0.08);
  }
  @media (min-width: 600px) {
    .rules > div {
      grid-template-columns: 12rem minmax(0, 1fr);
      column-gap: var(--sp-5);
    }
  }
  .rules dt {
    font-weight: 650;
  }
  .rules dd {
    margin: 0;
    color: var(--text-cool-2);
    line-height: 1.55;
  }
  .endp {
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-md);
    background: rgb(var(--accent-rgb) / 0.06);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.2);
    color: var(--text-cool);
    font-size: 0.9375rem;
  }

  /* Téléphone et tablette : le titre et sa phrase, puis le schéma, puis les règles (retour du
     propriétaire, 2 décembre : tout le texte avant le schéma faisait un pavé). Mêmes textes que
     sur ordinateur, seul l'ordre change. */
  @media (max-width: 1023px) {
    .life {
      row-gap: var(--sp-6);
    }
    .ltx {
      display: contents;
    }
    .ltx > .head {
      order: -1;
    }
    .rules {
      order: 1;
    }
    .endp {
      order: 2;
    }
  }

  /* ---------- Grande typographie : on n'a pas à nous croire sur parole ---------- */
  .big {
    display: grid;
    gap: var(--sp-4);
    max-width: 62rem;
  }
  .big h2 {
    font-size: clamp(2.5rem, 1.2rem + 4.6vw, 5.75rem);
    line-height: 0.98;
    letter-spacing: -0.045em;
  }
  .big p {
    margin: 0;
    max-width: 52ch;
    color: var(--text-cool-2);
    font-size: clamp(1.0625rem, 1rem + 0.3vw, 1.25rem);
    line-height: 1.55;
  }
  /* Une colonne, puis les trois côte à côte : jamais deux plus une seule en dessous (tablette en
     portrait, 768 px, et téléphone en paysage : la troisième restait seule à gauche). */
  .tcards {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (min-width: 900px) {
    .tcards {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .tc {
    display: grid;
    align-content: start;
    justify-items: center;
    text-align: center;
    gap: var(--sp-3);
    padding: var(--sp-5);
    min-width: 0;
    transition:
      transform 420ms var(--ease-settle),
      box-shadow 420ms var(--ease-settle);
  }
  @media (hover: hover) {
    .tc:hover,
    .link:hover {
      transform: translateY(-3px);
    }
  }
  .link {
    transition: transform 420ms var(--ease-settle);
  }
  .tc p {
    margin: 0;
    color: var(--text-cool-2);
    line-height: 1.55;
  }
  .tc h3 {
    margin: var(--sp-2) 0 0;
  }
  .term {
    justify-self: stretch;
    text-align: start;
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-md);
    background: var(--well);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08);
    color: var(--text-cool-3);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .term b {
    color: var(--accent-text);
    font-weight: 600;
  }

  .how :global(.fig) {
    min-width: 0;
  }
  .offers :global([data-offer-cards]) {
    width: 100%;
  }
  /* ---------- Téléphone et tablette : titres et sous-titres centrés, comme le héros (retour du
     propriétaire, 2 décembre : « Comment ça marche » calé à gauche, tailles disparates) ---------- */
  @media (max-width: 1023px) {
    .head,
    .big {
      justify-items: center;
      text-align: center;
    }
    .head:not(.centre) p,
    .big p {
      padding-inline-start: 0;
      text-wrap: balance;
    }
  }
  /* Téléphone : une seule échelle de titres sur tout l'accueil. Titre du héros (34 à 44 px) >
     titres de section, tous à 30 px (« On n'a pas à nous croire sur parole » et « Vos questions »
     compris : 36 et 40 px avant) > titres de carte, 17 px > texte, 16 px ; moins d'air vide entre
     les sections (plus de 200 px avant). */
  @media (max-width: 639px) {
    .sec {
      gap: var(--sp-6);
      padding-block: 72px 80px;
    }
    .fondu-biais {
      padding-block: calc(72px + var(--pente)) calc(80px + var(--pente));
    }
    h2,
    .big h2 {
      font-size: 1.875rem;
      line-height: 1.08;
      letter-spacing: -0.03em;
    }
    .head p,
    .big p {
      font-size: 1rem;
      line-height: 1.5;
    }
    h3,
    .prow h3 {
      font-size: 1.0625rem;
    }
  }
  /* Petits téléphones (320 à 359 px) : les cinq ouvertures (5 × 44 px) tiennent sur une ligne,
     au lieu de laisser la cinquième seule sous les autres. */
  @media (max-width: 359px) {
    .track {
      padding-inline: var(--sp-4);
    }
    /* « https://shhgone.com/s » sur une seule ligne (le « s » final passait seul à la ligne). */
    .lk-a,
    .lk-b {
      padding-inline: var(--sp-4);
    }
    .lk-v {
      font-size: 0.9375rem;
    }
    /* Titres courts de section sur une ligne (« Comment ça marche » passait sur deux). */
    h2,
    .big h2 {
      font-size: 1.6875rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .more :global(svg),
    .tc,
    .link {
      transition: none;
    }
    .more:hover :global(svg),
    .tc:hover,
    .link:hover {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .more {
      color: LinkText;
    }
    .card-relief {
      border: 1px solid CanvasText;
    }
  }
</style>
