<script lang="ts">
  // Passkeys (conception du compte par passkey §3.5) : une ligne chacune ; un appui ouvre sa fiche (nom, retrait).
  // Sur ordinateur, une passkey ne se crée que sur le téléphone (D42-59). La dernière ne part qu'avec la clé de
  // récupération, qui ouvre alors seule le compte. La cérémonie d'ajout est chargée avant le clic qui la lance (Safari).
  import { tick, untrack } from "svelte";
  import { abandonnerAjout, account, ajouterPasskey, deuxiemeGesteAjout, estMobile, listePasskeys, nomAppareilIci, nommerPasskey, preparerAjout, preparerReauth, retirerPasskey } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import { KeyRound, Plus } from "../../ui/Icon";
  import Sheet from "../../ui/Sheet.svelte";
  import TextField from "../../ui/TextField.svelte";
  import { annulee, codeDe, erreur, moisLong } from "./erreurs";
  import Groupe from "./Groupe.svelte";
  import IndiceQr from "./IndiceQr.svelte";
  import Ligne from "./Ligne.svelte";
  import { dire } from "./message.svelte";
  import { avecPreuve, grave } from "./preuves.svelte";

  /** `ondemande` : l'ajout ou le retrait attend le téléphone (D42-225). */
  let { ondemande }: { ondemande: () => Promise<void> } = $props();

  const mobile = estMobile();
  const liste = $derived(account.passkeys);
  const nomDe = (p: { nom: string | null }) => p.nom?.trim() || t("account.passkeys.unnamed");
  const sansSync = $derived(liste !== null && liste.length > 0 && liste.every((p) => !p.synchronisable));

  /** Fiche ouverte. */
  let id = $state("");
  const fiche = $derived(liste?.find((p) => p.id === id));
  let retrait = $state(false);
  let nom = $state("");
  let err = $state("");
  let ajout = $state<"" | "pret" | "second">("");
  let elNom: HTMLInputElement | undefined = $state();

  $effect(() => () => void abandonnerAjout());
  // Retirée ailleurs pendant que sa fiche est ouverte.
  $effect(() => {
    if (id && liste && !fiche) id = "";
  });

  const montrer = (e: unknown) => void (annulee(e) || (err = erreur(e, "parametres").texte));
  const relire = () => listePasskeys().catch(() => undefined);

  function ouvrir(p: { id: string; nom: string | null }) {
    dire((err = ""));
    retrait = false;
    nom = p.nom ?? "";
    id = p.id;
  }
  async function renommer() {
    err = "";
    try {
      if (nom.trim() !== (fiche?.nom ?? "").trim()) await nommerPasskey(id, nom);
      await relire();
      id = "";
    } catch (e) {
      montrer(e);
    }
  }
  async function retirer(cible = id) {
    err = "";
    const p = liste?.find((x) => x.id === cible);
    try {
      let prevenu = false;
      const r = await grave("passkey_retrait", async () => void (prevenu = await retirerPasskey(cible)), liste?.length === 1 ? "cle" : "une", cible);
      if (r === "renonce") return;
      id = "";
      if (r === "attente") return await ondemande();
      dire(t(prevenu ? "account.passkeys.removed" : "account.passkeys.removed.manual"));
      preparerReauth().catch(() => undefined);
    } catch (e) {
      if (id) montrer(e);
      else if (p) dire(erreur(e, "parametres").texte, true);
    }
    await relire();
  }
  /** Retrait accordé par le téléphone. */
  export const reprendreRetrait = (): Promise<void> => retirer(account.demande!.passkey);

  /** Charge la cérémonie ; vrai si le geste peut suivre. */
  async function charger(): Promise<boolean> {
    const r = await preparerAjout();
    if (r !== "pret") throw Object.assign(new Error(r), { code: r });
    return true;
  }
  export async function ajouter(): Promise<void> {
    dire((err = ""));
    try {
      const r = await grave("passkey_ajout", async () => void (await charger()));
      if (r === "attente") return await ondemande();
      if (r === "renonce") return;
    } catch (e) {
      return dire(erreur(e, "parametres").texte, true);
    }
    nom = mobile ? nomAppareilIci() : t("account.phone.name");
    ajout = "pret";
    await tick();
    if (!mobile) elNom?.focus();
  }
  // Rechargée avant son échéance (5 min au serveur).
  $effect(() => {
    if (ajout !== "pret") return;
    const m = setInterval(() => charger().catch(() => undefined), 240_000);
    return () => clearInterval(m);
  });
  async function creer() {
    err = "";
    try {
      const r = await ajouterPasskey(nom, mobile ? "defaut" : "hybride");
      if (r === "second") return void (ajout = "second");
      await ajoutee(r === "ajoutee");
    } catch (e) {
      montrer(e);
      // La cérémonie a servi : la suivante est chargée avant le prochain clic.
      await avecPreuve("une", async () => void (await charger())).catch(montrer);
      if (codeDe(e) === "reseau") void relire();
    }
  }
  async function second() {
    err = "";
    try {
      await ajoutee(await deuxiemeGesteAjout());
    } catch (e) {
      montrer(e);
      if (codeDe(e) === "reseau") return;
      ajout = "pret";
      await avecPreuve("une", async () => void (await charger())).catch(montrer);
    }
  }
  async function ajoutee(ouvre: boolean) {
    ajout = "";
    dire([t(mobile ? "account.passkeys.added" : "account.phone.added"), ouvre ? "" : t(mobile ? "account.passkeys.noprf" : "account.phone.noprf")].filter(Boolean).join(" "));
    preparerReauth().catch(() => undefined);
    await relire();
  }
  function fermerAjout() {
    if (ajout === "second") untrack(() => void abandonnerAjout());
    ajout = "";
  }
</script>

<Groupe id="sec-passkeys" titre={t("account.section.passkeys")} info={t("account.passkeys.info")}>
  {#if liste}
    {#if liste.length > 0}
      <ul data-passkeys>
        {#each liste as p (p.id)}
          <li>
            <Ligne ton="ciel" libelle={nomDe(p)} sous={t("account.passkeys.added.on", { mois: moisLong(p.ajoutee) })} aria-haspopup="dialog" onclick={() => ouvrir(p)}>
              {#snippet icone()}<KeyRound size={18} strokeWidth={1.9} />{/snippet}
              {#if p.courante}<span class="puce">{t("account.passkeys.this")}</span>{/if}
            </Ligne>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="aucune" data-passkeys-aucune>{t("account.passkeys.none")}</p>
    {/if}
    <Ligne ton="menthe" libelle={t(mobile ? "account.passkeys.add" : "account.phone.add")} aria-haspopup="dialog" onclick={() => void ajouter()} data-passkey-ajouter>
      {#snippet icone()}<Plus size={18} strokeWidth={2.1} />{/snippet}
    </Ligne>
  {:else}
    <p class="aucune" aria-busy="true">{t("account.passkeys.loading")}</p>
  {/if}
</Groupe>
{#if sansSync}<p class="info-note" data-passkeys-sans-sync>{t("account.passkeys.nosync")}</p>{/if}
{#if account.cleLocale}<p class="info-note" data-cle-locale>{t("account.localKey")}</p>{/if}

<Sheet open={fiche !== undefined} title={retrait ? t("account.passkeys.remove.title") : nomDe(fiche ?? { nom: null })} haut onclose={() => void (id = "")}>
  {#if fiche && retrait}
    <div class="feuille">
      <p>{t(liste?.length === 1 ? "account.passkeys.remove.last" : "account.passkeys.remove.confirm", { nom: nomDe(fiche) })}</p>
      {#if account.infos?.attend}<p class="info-note" data-attend>{t("account.request.note")}</p>{/if}
      {#if err}<p class="err" role="alert">{err}</p>{/if}
      <div class="actions">
        <Button variant="secondary" onpress={() => void (retrait = false)}>{t("common.cancel")}</Button>
        <Button variant="danger" onpress={() => retirer()} data-passkey-retirer-oui>{t("account.passkeys.remove")}</Button>
      </div>
    </div>
  {:else if fiche}
    <form class="feuille" novalidate onsubmit={(e) => e.preventDefault()} data-passkey-fiche>
      <TextField label={t("account.passkeys.name")} hint={t("account.passkeys.name.hint")} maxlength={35} bind:value={nom} />
      <p class="note">{t(fiche.ouvre ? "account.passkeys.opens" : "account.passkeys.opens.not")} {t(fiche.synchronisable ? "account.passkeys.synced" : "account.passkeys.bound")}</p>
      {#if err}<p class="err" role="alert">{err}</p>{/if}
      <div class="actions">
        <Button variant="danger-line" onpress={() => void ((retrait = true), (err = ""))} data-passkey-retirer>{t("account.passkeys.remove")}</Button>
        <Button type="submit" onpress={renommer}>{t("account.profile.save")}</Button>
      </div>
    </form>
  {/if}
</Sheet>

<Sheet open={ajout !== ""} title={t(mobile ? "account.passkeys.add" : "account.phone.add")} haut onclose={fermerAjout}>
  {#if ajout === "second"}
    <div class="feuille">
      <p>{t("account.second.body")}</p>
      {#if err}<p class="err" role="alert">{err}</p>{/if}
      <Button onpress={second}>{t("account.second.go")}</Button>
    </div>
  {:else}
    <form class="feuille" novalidate onsubmit={(e) => e.preventDefault()}>
      {#if !mobile}<IndiceQr />{/if}
      <TextField label={t("account.passkeys.name")} hint={t("account.passkeys.name.hint")} maxlength={35} bind:value={nom} bind:el={elNom} />
      {#if err}<p class="err" role="alert">{err}</p>{/if}
      <Button type="submit" onpress={creer}>{t("account.passkeys.create")}</Button>
    </form>
  {/if}
</Sheet>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li + li {
    border-top: 1px solid var(--hair);
  }
  p {
    margin: 0;
  }
  .aucune {
    padding: var(--sp-4);
    color: var(--text-2);
    font-size: var(--fs-small);
    text-align: center;
  }
  .puce {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.07);
    color: var(--text-2);
    font-size: var(--fs-micro);
    font-weight: 600;
  }
  .feuille {
    display: grid;
    gap: var(--sp-4);
  }
  .feuille p {
    text-align: center;
    overflow-wrap: anywhere;
  }
  .note {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
    gap: var(--sp-2);
  }
  .err {
    color: var(--danger);
  }
</style>
