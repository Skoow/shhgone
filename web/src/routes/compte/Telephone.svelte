<script lang="ts">
  // « Ton téléphone » (conception du compte par passkey §3.7, §3.8) : ce que l'app en dit, le déconnecter, en
  // connecter un autre par un code, et la demande en cours, quel que soit le geste grave demandé.
  import { tick, untrack } from "svelte";
  import { account, annulerDemande, cleProuvee, codeTelephone, fermerTelephone, nomTelephone, retirerPasskey, type EtatServeur, type Geste } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import { Info, Smartphone, TriangleAlert } from "../../ui/Icon";
  import Sheet from "../../ui/Sheet.svelte";
  import Tip from "../../ui/Tip.svelte";
  import DessinTelephone from "./DessinTelephone.svelte";
  import { erreur, moisLong, momentLong, momentProche } from "./erreurs";
  import { dire, message } from "./message.svelte";
  import { avecPreuve, grave, prouver } from "./preuves.svelte";

  /** `aller` : l'écran du geste accordé, quand il n'est pas ici ; `code` : celui affiché, et sa fin (performance.now, en secondes). */
  let { etat, relire, aller, code = $bindable(null) }: { etat: EtatServeur; relire: () => Promise<void>; aller: (g: Geste) => void; code?: { code: string; fin: number } | null } = $props();
  const telephone = $derived(etat.telephone);
  const declare = $derived(account.telephone);
  const demande = $derived(account.demande);
  const prete = $derived(demande !== null && (demande.accord || !etat.attend));
  const nom = $derived(nomTelephone(declare) ?? t("account.phone.name"));
  const versions = $derived([declare?.systeme, declare?.app && `Shhgone ${declare.app}`].filter(Boolean).join(" · "));
  const passkeyDe = (id: string | undefined) => account.passkeys?.find((p) => p.id === id);
  /** Téléphone déconnecté : sa passkey, encore au compte. */
  const reste = $derived(passkeyDe(etat.passkeyRestante));
  /** Passkey visée par la demande de retrait. */
  const visee = $derived(demande?.geste === "passkey_retrait" ? passkeyDe(demande.passkey) : undefined);

  let fermeture = $state(false);
  let retirer = $state(false);
  let err = $state("");
  let secondes = $state(0);
  let titre: HTMLHeadingElement | undefined = $state();
  export const montrer = async (): Promise<void> => {
    await tick();
    titre?.focus({ preventScroll: true });
    titre?.scrollIntoView?.({ block: "center" });
  };

  /** Un geste de la carte ; ses échecs se disent en haut de l'écran, et l'état est relu : il a pu changer ailleurs. */
  async function agir(f: () => Promise<unknown>) {
    dire("");
    try {
      await f();
    } catch (e) {
      if (account.etat === "ouvert") dire(erreur(e, "parametres").texte, true);
    }
    await relire();
  }

  async function fermer(passkey: boolean) {
    await fermerTelephone(passkey);
    dire(t(passkey ? "account.phone.closed.passkey" : "account.phone.closed"));
  }
  async function deconnecter() {
    err = "";
    // La seule passkey, ou celle d'ici, ne part qu'avec la clé.
    const p = retirer ? passkeyDe(telephone?.passkey) : undefined;
    const besoin = p && (p.courante || account.passkeys?.length === 1) ? "cle" : "une";
    try {
      if ((await grave(retirer ? "telephone_passkey" : "telephone", () => fermer(retirer), besoin)) === "renonce") return;
    } catch (e) {
      err = erreur(e, "parametres").texte;
      return;
    } finally {
      await relire();
    }
    fermeture = false;
    await montrer();
  }

  /** Vie d'un code, en secondes, comptée depuis sa réception : l'heure de l'appareil peut être fausse. La pastille se vide avec elle. */
  const DUREE_CODE = 600;
  const connecter = () =>
    agir(() =>
      grave("code", async () => {
        code = { code: await codeTelephone(), fin: performance.now() / 1000 + DUREE_CODE };
        secondes = DUREE_CODE;
      }),
    );
  const retirerReste = () => agir(async () => {
    const id = reste!.id;
    const besoin = reste!.courante || account.passkeys?.length === 1 ? "cle" : "une";
    if ((await grave("passkey_retrait", async () => void (await retirerPasskey(id)), besoin, id)) === "fait") dire(t("account.passkeys.removed.manual"));
  });

  function continuer() {
    const g = demande!.geste;
    if (g === "code") return connecter();
    if (g === "telephone" || g === "telephone_passkey") return agir(() => avecPreuve("une", () => fermer(g === "telephone_passkey")));
    aller(g);
  }
  const annuler = () => agir(() => avecPreuve("une", annulerDemande));
  /** L'autre preuve : le téléphone n'a alors plus rien à refuser. */
  const accelerer = () =>
    agir(async () => {
      if (!(await prouver("deux", t("account.confirm.two")))) return;
      await relire();
      if (demande && !prete) dire(t("account.request.still"), true);
    });

  // Compte à rebours ; un téléphone vient d'entrer : le code a servi.
  $effect(() => {
    if (!code) return;
    const { fin } = code;
    const m = setInterval(() => {
      secondes = Math.ceil(fin - performance.now() / 1000);
      if (secondes <= 0) code = null;
    }, 1000);
    return () => clearInterval(m);
  });
  let avant = untrack(() => telephone);
  let avantDeclare = untrack(() => JSON.stringify(declare));
  $effect(() => {
    const [t1, d1] = [telephone, JSON.stringify(declare)];
    untrack(() => {
      const entre = t1?.depuis && (!avant?.depuis || (code !== null && d1 !== avantDeclare));
      if (entre) {
        code = null;
        dire(t("account.phone.added.code"));
      } else if (t1 === null && avant !== null && !message.texte) dire(t("account.phone.closed"));
      avant = t1;
      avantDeclare = d1;
    });
  });

  const duree = $derived(`${Math.floor(secondes / 60)}:${String(secondes % 60).padStart(2, "0")}`);
</script>

<section class="tel" aria-labelledby="tel-titre" data-telephone>
  {#if telephone}<DessinTelephone allume={!!telephone.depuis} marque={declare?.marque} modele={declare?.modele} />{/if}
  <div class="lib">
    <h2 id="tel-titre" tabindex="-1" bind:this={titre}>
      {#if telephone}<span class="sr-only">{t("account.phone.title")}{"\u202f: "}</span><bdi data-telephone-nom>{nom}</bdi>{:else}<span data-telephone-etat>{t("account.phone.off")}</span>{/if}
    </h2>
    {#if telephone}
      {#if versions}<p class="note" data-telephone-versions><bdi>{versions}</bdi></p>{/if}
      {#if declare?.vu}<p class="note" data-telephone-vu>{t("account.phone.seen", { quand: momentProche(declare.vu) })}</p>{/if}
      <p class={["etat", { on: telephone.depuis }]} data-telephone-etat>
        {telephone.depuis ? t("account.phone.on", { mois: moisLong(telephone.depuis) }) : t("account.phone.idle")}
        {#if declare}<Tip label={t("account.info", { titre: t("account.phone.title") })} tip={t("account.phone.declared")}><Info size={18} strokeWidth={1.75} aria-hidden="true" /></Tip>{/if}
      </p>
    {/if}
  </div>

  {#if demande}
    <div class="demande" data-demande={prete ? "prete" : "attente"}>
      <p class="fort">{t(`account.request.${demande.geste}`)}</p>
      {#if visee}<p data-demande-passkey><bdi>{visee.nom?.trim() || t("account.passkeys.unnamed")}</bdi></p>{/if}
      <p>{prete ? t("account.request.ready") : t("account.request.wait", { quand: momentLong(demande.fin) })}</p>
    </div>
    <div class="actions">
      {#if prete}
        <Button onpress={continuer} data-demande-faire>{t("account.request.go")}</Button>
      {:else}
        <Button variant="secondary" onpress={accelerer} data-demande-vite>{t("account.request.faster")}</Button>
      {/if}
      <Button variant="ghost" onpress={annuler} data-demande-annuler>{t("account.request.cancel")}</Button>
    </div>
  {:else}
    {#if reste}
      <ul class="cas" data-telephone-reste>
        <li>
          <span class="ic perdu" aria-hidden="true"><TriangleAlert size={20} /></span>
          <span class="dit"><b>{t("account.phone.left")}</b>{t("account.phone.left.opens")}{account.passkeys?.length === 1 ? ` ${t("account.phone.left.last")}` : ""}</span>
          <Button variant="danger-line" onpress={retirerReste} aria-label={t("account.phone.left.remove.full")} data-telephone-reste-retirer>{t("account.phone.left.remove")}</Button>
        </li>
        <li>
          <span class="ic" aria-hidden="true"><Smartphone size={20} /></span>
          <span class="dit"><b>{t("account.phone.new")}</b>{t("account.phone.new.keep")}</span>
          <Button onpress={connecter} aria-label={t("account.phone.connect")} data-telephone-connecter>{t("account.phone.new.connect")}</Button>
        </li>
      </ul>
    {:else}
      <div class="actions">
        <Button variant={telephone ? "secondary" : "primary"} onpress={connecter} data-telephone-connecter>{t(telephone ? "account.phone.change" : "account.phone.connect")}</Button>
        {#if telephone}<Button variant="danger-line" onpress={() => void ((retirer = false), (err = ""), (fermeture = true))} aria-haspopup="dialog" data-telephone-fermer>{t("account.phone.close")}</Button>{/if}
      </div>
    {/if}
  {/if}
</section>

<Sheet bind:open={fermeture} title={t("account.phone.close.title")}>
  <div class="feuille" data-telephone-feuille>
    <p>{t("account.phone.close.body")}</p>
    {#if telephone?.passkey}
      <label><input type="checkbox" bind:checked={retirer} data-telephone-passkey /><span>{t("account.phone.passkey")}</span></label>
    {/if}
    {#if etat.attend && !(cleProuvee() && account.passkeyIci)}<p class="info-note" data-attend>{t("account.request.note")}</p>{/if}
    {#if err}<p class="err" role="alert">{err}</p>{/if}
    <div class="actions">
      <Button variant="secondary" onpress={() => void (fermeture = false)}>{t("common.cancel")}</Button>
      <Button variant="danger" onpress={deconnecter} data-telephone-confirmer>{t("account.phone.close")}</Button>
    </div>
  </div>
</Sheet>

<Sheet open={code !== null} title={t("account.phone.connect")} onclose={() => void (code = null)}>
  {#if code}
    <div class="feuille code-tel">
      <p>{t(telephone ? "account.phone.code.change" : "account.phone.code.body")}</p>
      <div class={["cadre", { bout: secondes < 60 }]}>
        <p class="code" data-telephone-code aria-label={code.code.split("").join(" ")}>{code.code.slice(0, 4)}&nbsp;{code.code.slice(4)}</p>
        <p class="restant" role="timer" style:--part="{(secondes / DUREE_CODE) * 100}%" aria-label={t("account.phone.code.left", { duree })}>{duree}</p>
      </div>
    </div>
  {/if}
</Sheet>

<style>
  .tel {
    display: grid;
    justify-items: center;
    gap: var(--sp-4);
    padding: var(--sp-5) var(--sp-4);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    text-align: center;
  }
  .lib,
  .demande {
    display: grid;
    justify-items: center;
    gap: 2px;
    min-width: 0;
    max-width: 100%;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-h3);
    font-weight: 650;
    overflow-wrap: anywhere;
  }
  h2:focus {
    outline: none;
  }
  p {
    margin: 0;
    text-wrap: pretty;
  }
  .note,
  .etat {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    overflow-wrap: anywhere;
  }
  .cas {
    display: grid;
    gap: var(--sp-2);
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .cas li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3);
    border-radius: var(--r-lg);
    background: var(--bg);
    text-align: start;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .perdu {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    color: var(--danger);
  }
  .dit {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .dit b {
    display: block;
    color: var(--text);
    font-size: var(--fs-body);
    font-weight: 600;
  }
  .etat {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-1);
    min-height: 28px;
  }
  .etat::before {
    content: "";
    width: 8px;
    height: 8px;
    margin-inline-end: 3px;
    border-radius: 50%;
    background: var(--text-3);
  }
  .etat.on::before {
    background: #2fa45f;
  }
  .demande {
    gap: var(--sp-1);
    width: 100%;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--warn-tint);
  }
  [data-demande="prete"] {
    background: var(--accent-tint);
  }
  .fort {
    font-weight: 600;
  }
  .actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
    gap: var(--sp-2);
    width: 100%;
  }
  .feuille p {
    text-wrap: balance;
  }
  .feuille {
    display: grid;
    gap: var(--sp-4);
    text-align: center;
  }
  label {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-3);
    min-height: 44px;
    text-align: start;
    cursor: pointer;
  }
  input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--accent);
  }
  .code {
    font-family: var(--font-mono);
    font-size: clamp(2.25rem, 1.6rem + 3.4vw, 3rem);
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    white-space: nowrap;
    user-select: all;
  }
  /* Le temps qui reste : la pastille posée sur le bord se vide. */
  .cadre {
    position: relative;
    justify-self: center;
    margin-bottom: var(--sp-3);
    padding: var(--sp-5) var(--sp-5) calc(var(--sp-5) + 4px);
    border-radius: 22px;
    background: color-mix(in srgb, var(--accent) 9%, transparent);
    --teinte: var(--accent);
  }
  .cadre.bout {
    --teinte: var(--danger);
    --sur: var(--on-danger);
  }
  .restant {
    position: absolute;
    inset-inline: 0;
    bottom: -15px;
    width: 92px;
    margin-inline: auto;
    padding: 4px 0;
    border-radius: 15px;
    background: linear-gradient(90deg, var(--teinte) var(--part), color-mix(in srgb, var(--teinte) 62%, black) 0);
    color: var(--sur, var(--on-accent));
    font-size: var(--fs-small);
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .err {
    color: var(--danger);
  }
  @media (forced-colors: active) {
    .tel {
      border: 1px solid CanvasText;
    }
  }
</style>
