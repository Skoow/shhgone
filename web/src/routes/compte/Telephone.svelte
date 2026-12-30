<script lang="ts">
  // « Ton téléphone » (conception du compte par passkey §3.7, §3.8) : connecté ou non, le déconnecter, ou
  // donner le code qui en connecte un ; et la demande en cours, quel que soit le geste grave demandé :
  // son échéance, « Annuler », et comment aller plus vite (la preuve qui manque). Tout demande une session récente :
  // le geste de passkey part du même clic ; ouverte par la clé de récupération, la session redemande la clé.
  import { tick, untrack } from "svelte";
  import { account, annulerDemande, cleProuvee, codeTelephone, confirmerParPasskey, demander, fermerTelephone, preparerReauth, sessionRecente, type EtatServeur, type Geste } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import Confirmer from "./Confirmer.svelte";
  import { annulee, codeDe, erreur, momentLong, moisLong } from "./erreurs";

  /** `aller` : ouvre l'écran du geste accordé, quand il n'est pas ici. */
  let { etat, relire, aller }: { etat: EtatServeur; relire: () => Promise<void>; aller: (g: Geste) => void } = $props();
  const telephone = $derived(etat.telephone);
  const demande = $derived(account.demande);
  /** Relu avec la demande : la preuve de la clé vieillit. */
  const parCle = $derived(demande !== null && cleProuvee());
  const prete = $derived(demande !== null && (demande.accord || !etat.attend));

  let vue = $state<"etat" | "deconnecter" | "code" | "confirmer">("etat");
  let retirer = $state(false);
  let envoi = $state(false);
  let err = $state("");
  let ok = $state("");
  let code = $state.raw<{ code: string; fin: number } | null>(null);
  let reste = $state(0);
  let titre: HTMLHeadingElement | undefined = $state();
  /** Ce qui reprend une fois la clé tapée. */
  let suite: () => Promise<void> = async () => undefined;

  const preparer = () => void preparerReauth().catch(() => undefined);

  async function voir(v: typeof vue) {
    vue = v;
    err = "";
    if (v === "etat") retirer = false;
    await tick();
    if (v !== "confirmer") titre?.focus();
  }

  /** f dans une session récente ; geste annulé : rien n'est fait ni dit. */
  async function agir(f: () => Promise<void>) {
    if (envoi) return;
    err = ok = "";
    if (!sessionRecente() && account.recupere) {
      suite = () => agir(f);
      return void voir("confirmer");
    }
    envoi = true;
    try {
      if (!sessionRecente()) {
        await confirmerParPasskey();
        preparer();
      }
      await f();
    } catch (e) {
      preparer();
      if (annulee(e)) return;
      err = codeDe(e) === "derniere" ? t("account.phone.passkey.last") : erreur(e, "parametres").texte;
      announce(err);
      // Refusée, annulée ou accordée entre-temps : l'état dit où elle en est.
      if (["attente", "demande"].includes(codeDe(e))) void relire();
    } finally {
      envoi = false;
    }
  }

  async function fermer(passkey: boolean) {
    await fermerTelephone(passkey);
    await relire();
    ok = t("account.phone.closed");
    announce(ok);
    await voir("etat");
  }
  /** Demande partie ; `attend` a pu changer depuis la lecture de l'état (une preuve a vieilli). */
  async function attendre() {
    await relire();
    await voir("etat");
  }
  const deconnecter = () =>
    agir(async () => {
      if (await demander(retirer ? "telephone_passkey" : "telephone")) return fermer(retirer);
      await attendre();
    });

  const connecter = () =>
    agir(async () => {
      if (!(await demander("code"))) return attendre();
      code = await codeTelephone();
      reste = Math.ceil(code.fin - Date.now() / 1000);
      await voir("code");
    });

  const faire = () => {
    const g = demande!.geste;
    if (g === "code") return connecter();
    if (g === "telephone" || g === "telephone_passkey") return agir(() => fermer(g === "telephone_passkey"));
    aller(g);
  };
  const annuler = () =>
    agir(async () => {
      await annulerDemande();
      await voir("etat");
    });

  /** La preuve qui manque ; le téléphone n'a alors plus rien à refuser. */
  async function accelerer() {
    if (cleProuvee()) {
      err = "";
      try {
        await confirmerParPasskey();
      } catch (e) {
        if (!annulee(e)) err = erreur(e, "parametres").texte;
        return;
      } finally {
        preparer();
      }
      await relire();
      if (demande && !prete) announce((err = t("account.request.still")));
      return;
    }
    suite = relire;
    await voir("confirmer");
  }

  // Demande en attente : l'état est relu, le téléphone a pu répondre.
  $effect(() => {
    if (!demande || prete) return;
    const m = setInterval(() => void (document.visibilityState === "visible" && relire()), 20_000);
    return () => clearInterval(m);
  });

  // Compte à rebours ; sans téléphone connecté, l'état est relu : le bloc se ferme dès qu'il entre.
  $effect(() => {
    if (vue !== "code" || !code) return;
    const { fin } = code;
    const attendu = untrack(() => telephone === null);
    const m = setInterval(async () => {
      reste = Math.ceil(fin - Date.now() / 1000);
      if (reste <= 0) return voir("etat");
      if (!attendu || reste % 5 !== 0 || document.visibilityState !== "visible") return;
      await relire();
      if (vue !== "code" || !telephone) return;
      ok = t("account.phone.added.code");
      announce(ok);
      void voir("etat");
    }, 1000);
    return () => clearInterval(m);
  });

  const duree = $derived(`${Math.floor(reste / 60)}:${String(reste % 60).padStart(2, "0")}`);
</script>

<section class="tel" aria-labelledby="tel-titre" data-telephone>
  <div class="ligne">
    <div class="lib">
      <h2 id="tel-titre" tabindex="-1" bind:this={titre}>{t("account.phone.title")}</h2>
      <span class="note" data-telephone-etat>{telephone ? t("account.phone.on", { mois: moisLong(telephone.depuis) }) : t("account.phone.off")}</span>
    </div>
    {#if vue === "etat" && !demande}
      <div class="actions">
        <Button variant="secondary" dense busy={envoi} onpress={connecter} data-telephone-connecter>{telephone ? t("account.phone.change") : t("account.phone.connect")}</Button>
        {#if telephone}<Button variant="danger-line" dense onpress={() => voir("deconnecter")} data-telephone-fermer>{t("account.phone.close")}</Button>{/if}
      </div>
    {/if}
  </div>
  {#if vue === "deconnecter"}
    <p>{t("account.phone.close.body")}</p>
    {#if etat.attend}<p class="note" data-attend>{t("account.request.note")}</p>{/if}
    {#if telephone?.passkey}
      <label><input type="checkbox" bind:checked={retirer} data-telephone-passkey /><span>{t("account.phone.passkey")}</span></label>
    {/if}
    <div class="actions">
      <Button variant="danger" dense busy={envoi} onpress={deconnecter} data-telephone-confirmer>{t("account.phone.close")}</Button>
      <Button variant="ghost" dense onpress={() => voir("etat")}>{t("common.cancel")}</Button>
    </div>
  {:else if vue === "confirmer"}
    <p>{t("account.confirm.key.body")}</p>
    <Confirmer cleSeule={demande !== null && !account.recupere} onfait={async () => (await voir("etat"), suite())} onannuler={() => voir("etat")} />
  {:else if vue === "etat" && demande}
    <div class="demande" data-demande={prete ? "prete" : "attente"}>
      <p class="fort">{t(`account.request.${demande.geste}`)}</p>
      {#if prete}
        <p>{t("account.request.ready")}</p>
      {:else}
        <p>{t("account.request.wait", { quand: momentLong(demande.fin) })}</p>
        <p class="note">{t(parCle ? "account.request.faster.passkey" : "account.request.faster.key")}</p>
      {/if}
    </div>
    <div class="actions">
      {#if prete}
        <Button dense busy={envoi} onpress={faire} data-demande-faire>{t("account.request.go")}</Button>
      {:else}
        <Button variant="secondary" dense onpress={accelerer} data-demande-vite>{t(parCle ? "account.reauth.go" : "account.confirm.key")}</Button>
      {/if}
      <Button variant="ghost" dense busy={envoi} onpress={annuler} data-demande-annuler>{t("account.request.cancel")}</Button>
    </div>
  {:else if vue === "code" && code}
    <p class="code" data-telephone-code aria-label={code.code.split("").join(" ")}>{code.code.slice(0, 4)}&nbsp;{code.code.slice(4)}</p>
    <p>{t(telephone ? "account.phone.code.change" : "account.phone.code.body")}</p>
    <div class="actions">
      <span class="note" role="timer">{t("account.phone.code.left", { duree })}</span>
      <Button variant="ghost" dense onpress={() => voir("etat")}>{t("common.close")}</Button>
    </div>
  {/if}
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  {#if ok}<p class="ok" role="status">{ok}</p>{/if}
</section>

<style>
  .tel {
    display: grid;
    gap: var(--sp-3);
    margin-block-end: var(--sp-5);
    padding: var(--sp-4) var(--sp-5);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .ligne {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .lib {
    display: grid;
    gap: 2px;
  }
  h2 {
    margin: 0;
    font-size: var(--fs-body);
    font-weight: 700;
  }
  h2:focus {
    outline: none;
  }
  p {
    margin: 0;
  }
  .note {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .demande {
    display: grid;
    gap: var(--sp-1);
  }
  .fort {
    font-weight: 600;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 44px;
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
    font-size: clamp(1.75rem, 1.4rem + 2vw, 2.5rem);
    font-weight: 700;
    letter-spacing: 0.06em;
    line-height: 1.2;
    user-select: all;
  }
  .ok {
    color: var(--accent-text);
    font-size: var(--fs-small);
  }
  .err {
    color: var(--danger);
    font-size: var(--fs-small);
  }
  @media (max-width: 479px) {
    .tel {
      padding: var(--sp-4);
    }
  }
</style>
