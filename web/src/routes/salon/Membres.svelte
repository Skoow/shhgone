<script lang="ts">
  // Participants (spec §39.5, v3 §14.1) : couleur, pseudonyme (jamais la couleur seule), « vous »,
  // créateur, en ligne ou dernière connexion (heure de cet appareil, à la minute), puis « Quitter
  // le salon ». Codes de vérification, exclusion (créateur) et réglages :.
  import { onMount, tick } from "svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import * as S from "../../salon/salon.svelte";
  import Gestion from "./Gestion.svelte";
  import Avatar from "./Avatar.svelte";
  import InlineConfirm from "../../ui/InlineConfirm.svelte";
  import { texteVu } from "./presence";
  import AvatarPicker from "../../ui/AvatarPicker.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import { announce } from "../../ui/announce";
  import { pseudoLibreSalon, retenirPseudoInvite } from "../../account/session.svelte";
  import { codeDe } from "../compte/erreurs";
  import { Crown } from "../../ui/Icon";

  const vue = S.vue;
  const conv = S.conversation()!;
  const lang = $derived(getLang());
  // « vu il y a 12 min » avance tout seul : relu toutes les 20 s.
  let maintenant = $state(Date.now());
  onMount(() => {
    const id = setInterval(() => (maintenant = Date.now()), 20_000);
    return () => clearInterval(id);
  });
  // Lignes recalculées à chaque changement du fil (conversation.ts n'est pas réactif lui-même).
  const lignes = $derived.by(() => {
    void vue.rev;
    // Une ligne par membre, sans doublon (9 décembre, K) : la mienne est en tête (photo modifiable),
    // puis les autres, en ligne d'abord (comme l'ancienne colonne des participants).
    const enLigne = (s: number) => conv.presence.get(s)?.enLigne === true;
    return [...conv.presents].filter((s) => s !== conv.moi).sort((a, b) => Number(enLigne(b)) - Number(enLigne(a)) || a - b).map((s) => ({ s, nom: nom(s), couleur: conv.couleur(s), enLigne: enLigne(s), vu: texteVu(conv.presence.get(s), maintenant, lang), aAvatar: !!conv.avatars.get(s), code: S.code(s), verifie: S.verifie(s) }));
  });

  // Exclusion (spec §39.5, v3) : réservée au créateur, jamais sur lui-même.
  let exclusion = $state("");
  async function exclureMembre(siege: number, qui: string): Promise<void> {
    const e = await S.exclureSiege(siege);
    exclusion = e === null ? t("salon.exclure.fait", { nom: qui }) : t("salon.gestion.err.generique");
  }

  function nom(s: number): string {
    const n = conv.nom(s);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }

  // --- Vous dans ce salon : pseudonyme et photo modifiables (v3 §7.1, §7.2 ; décision du
  // propriétaire du 6 décembre, campagne d'essais, n° 24). Le nouveau profil part chiffré dans le
  // groupe (S.changerPseudo, S.choisirAvatar), comme à l'entrée ; chacun voit « X s'appelle
  // maintenant Y ». Avec un compte, le salon porte le pseudo du compte : il se change dans le
  // profil (décision n° 13, 3 changements sur 12 mois glissants), pas ici.
  const connecte = $derived(vue.connexion === "ouvert");
  const pseudoCompte = __COMPTES__ && S.pseudoPropose() !== "" && vue.monPseudo === S.pseudoPropose();
  let photo = $state<Uint8Array | null>(S.maPhoto());
  // Mon code de vérification, dans ma ligne (9 décembre, K : plus de ligne en double pour moi).
  const monCode = $derived((void vue.rev, S.code(conv.moi)));
  let edition = $state(false);
  let nouveau = $state("");
  let erreurPseudo = $state("");
  let erreurPhoto = $state("");
  let envoi = false;
  let champ: HTMLInputElement | undefined = $state();
  function ouvrirEdition(): void {
    nouveau = vue.monPseudo ?? "";
    erreurPseudo = "";
    edition = true;
    void tick().then(() => champ?.focus());
  }
  async function enregistrerPseudo(): Promise<void> {
    if (envoi) return;
    erreurPseudo = "";
    const v = S.verifierPseudo(nouveau);
    if ("code" in v) return void ((erreurPseudo = t(`salon.pseudo.err.${v.code}`)), champ?.focus());
    if (v.ok === vue.monPseudo) return void (edition = false);
    if (__COMPTES__) {
      // Comme à l'entrée : jamais le pseudo d'un autre compte (le serveur ne sait pas de quel salon il s'agit).
      envoi = true;
      try {
        if (!(await pseudoLibreSalon(S.pseudoPourCompte(v.ok)))) erreurPseudo = t("salon.pseudo.err.compte_pris"); // sans accents (n° 27)
      } catch (e) {
        erreurPseudo = codeDe(e) === "rate" ? texteDebit() : t((e as { status?: unknown }).status === 429 || codeDe(e) === "limit" ? "salon.pseudo.err.essais" : "salon.pseudo.err.compte");
      } finally {
        envoi = false;
      }
      if (erreurPseudo) return void champ?.focus();
      retenirPseudoInvite(S.pseudoPourCompte(v.ok));
    }
    const r = S.changerPseudo(v.ok);
    if (r === null || r === "inchange") {
      edition = false;
      if (r === null) announce(t("salon.moi.pseudo.fait"));
    } else {
      erreurPseudo = t(`salon.pseudo.err.${r}`);
      champ?.focus();
    }
  }
  async function changerPhoto(p: Uint8Array | null): Promise<void> {
    erreurPhoto = "";
    try {
      await S.choisirAvatar(p);
    } catch {
      erreurPhoto = t("salon.moi.photo.err");
    }
  }
</script>

<section class="moi" aria-labelledby="salon-moi-titre" data-salon-moi>
  <h2 id="salon-moi-titre" class="sr-only">{t("salon.moi.titre")}</h2>
  <AvatarPicker bind:photo initiale={[...(vue.monPseudo ?? "").trim()][0] ?? ""} libelle={t("salon.avatar.photo")} onchange={changerPhoto}>
    {#if pseudoCompte}
      <p class="compte"><strong><bdi>{vue.monPseudo}</bdi></strong>{" "}({t("salon.room.you")}){#if vue.createur}<span class="couronne" role="img" aria-label={t("salon.room.creator")} data-couronne><Crown size={14} strokeWidth={2} aria-hidden="true" /></span>{/if}</p>
    {:else if edition}
      <div class="edition">
        <TextField
          label={t("salon.intro.pseudo")}
          hint={t("salon.intro.pseudo.hint")}
          bind:value={nouveau}
          bind:el={champ}
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          maxlength={96}
          enterkeyhint="done"
          error={erreurPseudo || undefined}
          oninput={() => (erreurPseudo = "")}
          onkeydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void enregistrerPseudo();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              edition = false;
            }
          }}
        />
        <div class="actions">
          <Button dense onpress={enregistrerPseudo}>{t("salon.moi.pseudo.enregistrer")}</Button>
          <Button dense variant="ghost" onpress={() => void (edition = false)}>{t("salon.moi.pseudo.annuler")}</Button>
        </div>
      </div>
    {:else}
      <p class="compte"><strong><bdi>{vue.monPseudo}</bdi></strong>{" "}({t("salon.room.you")}){#if vue.createur}<span class="couronne" role="img" aria-label={t("salon.room.creator")} data-couronne><Crown size={14} strokeWidth={2} aria-hidden="true" /></span>{/if}</p>
      <Button dense variant="secondary" onpress={ouvrirEdition}>{t("salon.moi.pseudo.changer")}</Button>
    {/if}
  </AvatarPicker>
  {#if erreurPhoto}<p class="err" role="alert">{erreurPhoto}</p>{/if}
  {#if monCode}
    <details class="code">
      <summary>{t("salon.code.voir", { nom: vue.monPseudo ?? "" })}</summary>
      <p class="chiffres" translate="no">{monCode}</p>
    </details>
  {/if}
</section>

<ul class="membres" data-membres>
  {#each lignes as l (l.s)}
    <li class={`c${l.couleur}`}>
      <!-- Connexion perdue (CONV-16) : présence inconnue, aucune pastille. -->
      <Avatar siege={l.s} nom={l.nom} taille={40} enLigne={connecte ? l.enLigne : null} />
      <span class="qui">
        <span class="nom"><bdi>{l.nom}</bdi>{#if l.s === conv.moi}{" "}({t("salon.room.you")}){/if}{#if l.s === conv.createurSiege}{" · "}{t("salon.room.creator")}<span class="couronne" aria-hidden="true" data-couronne><Crown size={14} strokeWidth={2} /></span>{/if}</span>
        {#if connecte}<span class="vu">{l.vu}</span>{/if}
        {#if l.aAvatar && l.s !== conv.moi}<button type="button" class="masquer" aria-pressed={S.masques.has(l.s)} onclick={() => (S.masques.has(l.s) ? S.masques.delete(l.s) : S.masques.add(l.s))}>{t("salon.avatar.masquer")}</button>{/if}
        {#if vue.createur && l.s !== conv.moi}
          <InlineConfirm dense label={t("salon.exclure")} triggerName={t("salon.exclure.nom", { nom: l.nom })} message={t("salon.exclure.confirm", { nom: l.nom })} confirmLabel={t("salon.exclure")} kind="danger" triggerVariant="ghost" onconfirm={() => exclureMembre(l.s, l.nom)} />
        {/if}
        {#if l.code}
          <details class="code">
            <summary>{t("salon.code.voir", { nom: l.nom })}{#if l.verifie}{" · "}{t("salon.code.verifie")}{/if}</summary>
            <p class="chiffres" translate="no">{l.code}</p>
            {#if l.s !== conv.moi}
              <button type="button" class="masquer" aria-pressed={l.verifie} onclick={() => S.verifier(l.s, !l.verifie)}>{l.verifie ? t("salon.code.annuler") : t("salon.code.marquer")}</button>
            {/if}
          </details>
        {/if}
      </span>
    </li>
  {/each}
</ul>
{#if exclusion}<p class="note" role="status">{exclusion}</p>{/if}
{#if !vue.createur}
  <!-- Exigence C-3 32 : créateur revenu sans son lien de gestion (la page ne peut pas le savoir). -->
  <details class="code colle">
    <summary>{t("salon.colle.question")}</summary>
    <p class="note">{t("salon.colle.sans")}</p>
    <p class="note">{t("salon.colle.ou")}</p>
  </details>
{/if}
<!-- Codes de vérification (9 décembre, K) : une ligne, le reste dans un détail replié (ⓘ). -->
<section class="codes" aria-label={t("salon.code.titre")}>
  <p class="info-note" data-codes-note>{t("salon.code.comparer")}</p>
  <details class="code plus">
    <summary><span aria-hidden="true">ⓘ </span>{t("salon.code.plus")}</summary>
    <p class="info-note">{t("salon.code.createur")}</p>
  </details>
</section>
<Gestion />

<style>
  .couronne {
    display: inline-flex;
    vertical-align: -2px;
    margin-inline-start: 4px;
    color: var(--accent-text, var(--accent-text));
  }
  .membres {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--sp-3);
    --p0: var(--pseudo-0);
    --p1: var(--pseudo-1);
    --p2: var(--pseudo-2);
    --p3: var(--pseudo-3);
    --p4: var(--pseudo-4);
    --p5: var(--pseudo-5);
    --p6: var(--pseudo-6);
    --p7: var(--pseudo-7);
    --p8: var(--pseudo-8);
    --p9: var(--pseudo-9);
  }
  /* Pastille alignée sur le nom (la fiche peut être haute : code, « Exclure »). */
  li {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-3);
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
  /* Zones tactiles de 44 px. */
  .code summary {
    min-height: 44px;
    padding-block: 12px;
    box-sizing: border-box;
    color: var(--text-2);
    font-size: 0.8125rem;
    cursor: pointer;
  }
  .chiffres {
    margin: var(--sp-1) 0;
    font-family: var(--font-mono, monospace);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.04em;
  }
  .codes {
    margin-top: var(--sp-4);
    display: grid;
    gap: var(--sp-2);
  }
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .masquer {
    justify-self: start;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: 0.8125rem;
    text-decoration: underline;
    cursor: pointer;
  }
  .masquer[aria-pressed="true"] {
    color: var(--accent-text);
  }
  .qui {
    display: grid;
    justify-items: start;
    min-width: 0;
  }
  /* « Exclure » : action qui retire quelqu'un, en corail, alignée sur le texte de la fiche. */
  .qui :global(.btn.ghost) {
    margin-inline-start: -14px;
    color: var(--danger);
  }
  .nom {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .vu {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .quitter {
    margin-top: var(--sp-5);
  }
  .moi {
    display: grid;
    gap: var(--sp-2);
    margin-bottom: var(--sp-5);
    padding-bottom: var(--sp-4);
    border-bottom: 1px solid var(--hair);
  }
  .compte {
    display: grid;
    gap: 2px;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .edition {
    display: grid;
    gap: var(--sp-2);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: 0.875rem;
  }
</style>
