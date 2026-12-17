<script lang="ts">
  // Qui appeler (D42-67) : les autres membres EN LIGNE (seuls eux reçoivent la sonnerie, trame
  // volatile), cochés par défaut ; « Tout le monde » coche ou décoche tout. `ajouter` : pendant
  // l'appel, sans ceux qui y sont déjà. La sonnerie est chiffrée comme tout message du salon :
  // le serveur ne sait pas qui appelle qui. Pas plus de cases cochées que de places restantes
  // dans l'appel (6 au plus, l'appelant compris ; décision du propriétaire du 6 décembre,
  // campagne d'essais n° 28, APPELS-8).
  import { untrack } from "svelte";
  import { t } from "../../i18n/i18n.svelte";
  import * as S from "../../salon/salon.svelte";
  import { APPEL_MAX } from "../../salon/appel";
  import Sheet from "../../ui/Sheet.svelte";
  import Button from "../../ui/Button.svelte";
  import Avatar from "./Avatar.svelte";

  type Props = {
    open: boolean;
    /** Liste à proposer : sièges en ligne, sans soi (et sans ceux déjà dans l'appel pour « ajouter »). */
    sieges: number[];
    ajouter?: boolean;
    /** Places restantes dans l'appel (personnes qu'on peut encore faire sonner). */
    places?: number;
    onchoix: (pour: number[]) => void;
  };
  let { open = $bindable(false), sieges, ajouter = false, places = APPEL_MAX - 1, onchoix }: Props = $props();

  const conv = S.conversation()!;
  let coches = $state(new Set<number>());
  // À chaque ouverture seulement : tout le monde coché (le cas le plus courant), dans la limite des
  // places. La liste se redessine à chaque présence : une case décochée le reste.
  $effect(() => {
    if (open) untrack(() => (coches = new Set(sieges.slice(0, Math.max(0, places)))));
  });
  // Qui est parti pendant le choix n'est plus compté.
  const choisis = $derived(sieges.filter((s) => coches.has(s)));
  const tous = $derived(sieges.length > 0 && choisis.length === sieges.length);
  // « Tout le monde » seulement si tout le monde tient dans l'appel.
  const tousPossible = $derived(sieges.length > 1 && sieges.length <= places);
  const plein = $derived(choisis.length >= places);

  function nom(s: number): string {
    const n = conv.nom(s);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }
  function basculer(s: number): void {
    const c = new Set(choisis);
    if (c.has(s)) c.delete(s);
    else if (c.size < places) c.add(s);
    coches = c;
  }
  function appeler(): void {
    const pour = choisis.slice(0, Math.max(0, places));
    if (pour.length === 0) return;
    open = false;
    onchoix(pour);
  }
</script>

<Sheet bind:open title={t(ajouter ? "salon.appel.ajouter.titre" : "salon.appel.choix.titre")}>
  {#if sieges.length === 0}
    <p class="vide">{t("salon.appel.ajouter.vide")}</p>
  {:else if places <= 0}
    <p class="vide">{t("salon.appel.err.complet", { n: APPEL_MAX })}</p>
  {:else}
    <div class="choix" data-choix-appel>
      {#if sieges.length > places}
        <p class="note info-note" data-choix-places>{t("salon.appel.choix.places", { n: places })}</p>
      {/if}
      {#if tousPossible}
        <label class="ligne tous">
          <input type="checkbox" checked={tous} onchange={() => (coches = tous ? new Set() : new Set(sieges))} />
          <span>{t("salon.appel.choix.tous")}</span>
        </label>
      {/if}
      <ul>
        {#each sieges as s (s)}
          <li>
            <label class={["ligne", `c${conv.couleur(s)}`]}>
              <input type="checkbox" checked={coches.has(s)} disabled={plein && !coches.has(s)} onchange={() => basculer(s)} />
              <Avatar siege={s} nom={nom(s)} taille={36} enLigne={true} />
              <bdi>{nom(s)}</bdi>
            </label>
          </li>
        {/each}
      </ul>
      {#if !ajouter}<p class="note info-note">{t("salon.appel.choix.hors")}</p>{/if}
      {#if choisis.length === 0}<p class="note" role="status">{t("salon.appel.choix.aucun")}</p>{/if}
      <div class="actions">
        <Button variant="secondary" onpress={() => {
            open = false;
          }}>{t("salon.appel.choix.annuler")}</Button>
        <Button disabled={choisis.length === 0} onpress={appeler}>{t("salon.appel.choix.appeler")}</Button>
      </div>
    </div>
  {/if}
</Sheet>

<style>
  .choix {
    display: grid;
    gap: 12px;
  }
  ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ligne {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 10px;
    border-radius: var(--r-md);
    cursor: pointer;
  }
  .ligne:hover {
    background: var(--surface-2);
  }
  .tous {
    border-bottom: 1px solid var(--line);
    border-radius: var(--r-md) var(--r-md) 0 0;
    font-weight: 600;
  }
  input {
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--accent-text);
  }
  .ligne:has(input:disabled) {
    opacity: 0.55;
    cursor: not-allowed;
  }
  bdi {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note,
  .vide {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  .c0 { --pc: var(--p0); }
  .c1 { --pc: var(--p1); }
  .c2 { --pc: var(--p2); }
  .c3 { --pc: var(--p3); }
  .c4 { --pc: var(--p4); }
  .c5 { --pc: var(--p5); }
  .c6 { --pc: var(--p6); }
  .c7 { --pc: var(--p7); }
  .c8 { --pc: var(--p8); }
  .c9 { --pc: var(--p9); }
</style>
