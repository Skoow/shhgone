<script lang="ts">
  // Photo de profil, facultative (conception compte §12.1, §21.15.3) : un clic sur le rond
  // ouvre le choix de fichier du système ; l'image est ré-encodée SUR L'APPAREIL (avatar.ts :
  // carré pris au centre, 256 × 256, 64 Kio au plus, sans métadonnées) ; aperçu rond ; « Retirer ».
  // Rien ne part d'ici : l'écran range les octets dans le coffre de profil.
  import type { Snippet } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { announce } from "./announce";
  import { reencoder } from "./avatar";
  import Button from "./Button.svelte";
  import { Camera } from "./Icon";

  type Props = {
    photo?: Uint8Array | null;
    initiale?: string;
    /** Profil (§21.15.3) : avatar de 96 px centré, au lieu de 64 px en ligne. */
    grand?: boolean;
    /** Après chaque changement (ajout, retrait) ; l'écran range les octets dans le coffre de profil. */
    /** Rend faux si l'enregistrement a échoué : rien n'est annoncé. */
    onchange?: (p: Uint8Array | null) => void | Promise<boolean | void>;
    /** Libellé de l'écran qui l'emploie (salon : « Photo pour ce salon ») ; « Photo de profil » sinon. */
    libelle?: string;
    /** À côté du rond : le pseudo (paramètres du compte, entrée d'un salon ; 4 décembre). */
    children?: Snippet;
  };
  let { photo = $bindable(null), initiale = "", grand = false, onchange, libelle, children }: Props = $props();
  const px = $derived(grand ? 96 : 64);
  const uid = $props.id();
  let input: HTMLInputElement | undefined = $state();
  let erreur = $state("");

  // Aperçu : adresse blob: locale (img-src blob: de la CSP), libérée au changement.
  const url = $derived(photo ? URL.createObjectURL(new Blob([photo as Uint8Array<ArrayBuffer>], { type: "image/jpeg" })) : null);
  $effect(() => {
    const u = url;
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  });

  async function choisi(e: Event) {
    const i = e.currentTarget as HTMLInputElement;
    const f = i.files?.[0];
    i.value = ""; // le même fichier peut être choisi à nouveau
    if (!f) return;
    try {
      photo = await reencoder(f);
      erreur = "";
      if ((await onchange?.(photo)) !== false) announce(t("account.photo.added"));
    } catch {
      erreur = t("account.photo.err");
    }
  }
  async function retirer() {
    photo = null;
    erreur = "";
    if ((await onchange?.(null)) !== false) announce(t("account.photo.removed"));
  }
</script>

<!-- 4 décembre : le rond lui-même ouvre le choix de la photo (petit appareil photo dessus) ; le
     pseudo (`children`) se place à côté ; plus de ligne « Recadrée en carré… ». Le libellé reste
     le nom du groupe (lu par les lecteurs d'écran). -->
<!-- Le groupe nommé « Photo… » ne contient que le rond : le pseudo à côté (`children`, souvent un
     champ) n'en fait pas partie pour les lecteurs d'écran. -->
<div class={["av", { grand }]} style:--px="{px}px">
  <p id="{uid}-l" class="sr-only">{libelle ?? t("account.photo")} <span class="opt">· {t("account.photo.optional")}</span></p>
  <div class="ligne">
    <div class="photo" role="group" aria-labelledby="{uid}-l" aria-describedby={erreur ? `${uid}-e` : undefined}><button type="button" class="rond" aria-label={photo ? t("account.photo.change") : t("account.photo.add")} title={photo ? t("account.photo.change") : t("account.photo.add")} onclick={() => input?.click()} data-avatar-rond>
      {#if url}<img src={url} alt="" width={px} height={px} />{:else}<span class="ini" aria-hidden="true">{initiale.slice(0, 1).toUpperCase()}</span>{/if}
      <span class="cam" aria-hidden="true"><Camera size={grand ? 16 : 14} strokeWidth={2} /></span>
    </button></div>
    {#if children}<div class="a-cote">{@render children()}</div>{/if}
  </div>
  {#if photo}<div class="btns"><Button variant="ghost" dense onpress={retirer}>{t("account.photo.remove")}</Button></div>{/if}
  <input bind:this={input} class="sr-only" type="file" accept="image/*" tabindex="-1" aria-hidden="true" onchange={choisi} />
  {#if erreur}<p id="{uid}-e" class="err" role="alert">{erreur}</p>{/if}
</div>

<style>
  .av {
    display: grid;
    gap: var(--sp-2);
    min-width: 0;
  }
  .ligne {
    display: flex;
    align-items: center;
    gap: var(--sp-4);
    min-width: 0;
  }
  .photo {
    flex: none;
    display: flex;
  }
  .a-cote {
    flex: 1 1 auto;
    min-width: 0;
  }
  .rond {
    position: relative;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--px);
    height: var(--px);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--surface-3);
    box-shadow: inset 0 0 0 1px var(--hair-2);
    color: inherit;
    cursor: pointer;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .rond:hover {
    box-shadow: inset 0 0 0 2px var(--accent-text);
  }
  .rond:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
  }
  .rond img {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
  .ini {
    font-size: 1.5rem;
    font-weight: 600;
    color: var(--text-2);
  }
  .grand .ini {
    font-size: 2.25rem;
  }
  /* Petit appareil photo sur le bord du rond : on voit qu'un clic change la photo. */
  .cam {
    position: absolute;
    inset-block-end: -2px;
    inset-inline-end: -2px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 0 0 3px var(--bg);
  }
  .grand .cam {
    width: 30px;
    height: 30px;
  }
  .btns {
    display: flex;
  }
  .err {
    margin: 0;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    color: var(--danger);
  }
</style>
