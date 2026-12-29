<script lang="ts">
  // Passkeys (conception du compte par passkey §3.5 ; monté seulement avec
  // __COMPTES__). Liste : libellé déchiffré sur cet appareil (jamais lu par le serveur), mois
  // d'ajout, « liée à son appareil » (non synchronisable), « ouvre vos données » (enveloppe PRF),
  // « cette passkey » (celle de la session). Ajouter (3 actions : « Ajouter », « Créer la passkey »,
  // le geste), renommer, retirer (jamais la dernière). Ajout et retrait demandent une session
  // récente : sinon « Confirmer avec une passkey » d'abord. Chaque cérémonie est chargée avant le
  // clic qui appelle le navigateur (Safari). Sur ordinateur (décision du 25 novembre, conception
  // §18) : « Ajouter mon téléphone » = le même ajout, demandé au téléphone par le QR du navigateur
  // (parcours « hybride ») ; aucun transfert de clé. Depuis D42-59 (2 décembre), c'est le seul
  // ajout proposé sur ordinateur (plus de passkey créée sur l'ordinateur lui-même).
  // 2 décembre (D42-65) : « Appareils et passkeys » : cette liste, puis les connexions ouvertes
  // (Appareils.svelte) sous le même titre ; badge neutre « Utilisée ici » sur la passkey de la
  // session (sur ordinateur, c'est souvent celle du téléphone : « Cet appareil » serait faux) ;
  // nom proposé à l'ajout : navigateur et système (nomAppareilIci), modifiable ; la seule passkey
  // du compte : « Retirer » désactivé, avec la raison à côté.
  // 16 décembre (décision du propriétaire) : réglage du verrou d'ouverture, avec les passkeys
  // (app/verrou.svelte.ts) : interrupteur et cinq délais, toujours affichés (rien ne bouge) ;
  // désactiver ou allonger le délai demande la passkey (cérémonie chargée avec la section).
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { DELAIS_VERROU, abandonnerAjout, account, ajouterPasskey, confirmerParPasskey, estMobile, deuxiemeGesteAjout, listePasskeys, nomAppareilIci, nommerPasskey, preparerAjout, preparerReauth, retirerPasskey, type ParcoursCreation, type PasskeyVue, type ReglageVerrou } from "../../../account/session.svelte";
  import { t } from "../../../i18n/i18n.svelte";
  import { announce } from "../../../ui/announce";
  import Banner from "../../../ui/Banner.svelte";
  import Button from "../../../ui/Button.svelte";
  import InlineConfirm from "../../../ui/InlineConfirm.svelte";
  import TextField from "../../../ui/TextField.svelte";
  import { annulee, codeDe, erreur, moisLong } from "../erreurs";
  import { changerReglage } from "../../../app/verrou.svelte";
  import Segmented from "../../../ui/Segmented.svelte";
  import Switch from "../../../ui/Switch.svelte";
  import IndiceQr from "../IndiceQr.svelte";
  import Appareils from "./Appareils.svelte";
  import Section from "./Section.svelte";

  let liste = $state.raw<PasskeyVue[] | null>(null);
  let global = $state("");
  let ok = $state("");
  /** Ajout : fermé, confirmation d'abord (session pas récente), prêt (cérémonie chargée), deuxième geste. */
  let ajout = $state<"ferme" | "recent" | "pret" | "second">("ferme");
  let nom = $state("");
  const mobile = estMobile();
  /** Où la passkey à ajouter est demandée : toujours le téléphone (QR) sur ordinateur ; sur téléphone ou tablette, l'appareil. */
  const cible: ParcoursCreation = mobile ? "defaut" : "hybride";
  /** Dernier ajout sans sortie PRF : la passkey connecte mais n'ouvre pas encore les données. */
  let sansPrf = $state(false);
  /** Retrait en attente d'une confirmation par passkey. */
  let aRetirer = $state<string | null>(null);
  let renomme = $state<string | null>(null);
  let nouveauNom = $state("");
  let elNom: HTMLInputElement | undefined = $state();

  async function charger() {
    try {
      liste = await listePasskeys();
    } catch (e) {
      global = erreur(e, "parametres").texte;
    }
  }
  $effect(() =>
    untrack(() => {
      void charger();
      preparerReauth().catch(() => undefined);
      // Cérémonie rechargée avant son échéance (5 min au serveur) : le geste n'attend jamais de requête.
      const m = setInterval(() => preparerReauth().catch(() => undefined), 240_000);
      return () => {
        clearInterval(m);
        void abandonnerAjout();
      };
    }),
  );

  // Nom vide (effacé au renommage) : « Passkey sans nom », à l'écran et dans les libellés des
  // boutons (campagne d'essais du 6 décembre, COMPTE-9, proposition B).
  const nomDe = (p: PasskeyVue) => (p.nom?.trim() ? p.nom : t("account.passkeys.unnamed"));
  const sansSync = $derived(liste !== null && liste.length > 0 && liste.every((p) => !p.synchronisable));

  function montrer(e: unknown) {
    if (annulee(e)) return;
    global = erreur(e, "parametres").texte;
    announce(global);
    // Réponse perdue : l'ajout ou le retrait a pu se faire au serveur.
    if (codeDe(e) === "reseau") void charger();
  }

  async function ouvrirAjout() {
    global = ok = "";
    sansPrf = false;
    nom = cible === "hybride" ? t("account.phone.name") : nomAppareilIci();
    try {
      ajout = (await preparerAjout()) === "pret" ? "pret" : "recent";
    } catch (e) {
      montrer(e);
    }
    await tick();
    elNom?.focus();
  }

  // Geste « Confirmer avec une passkey » (cérémonie chargée à l'ouverture de la section).
  async function confirmer() {
    global = "";
    try {
      await confirmerParPasskey();
    } catch (e) {
      montrer(e);
      preparerReauth().catch(() => undefined);
      return;
    }
    preparerReauth().catch(() => undefined);
    if (aRetirer) {
      const id = aRetirer;
      aRetirer = null;
      return retirer(id);
    }
    try {
      ajout = (await preparerAjout()) === "pret" ? "pret" : "recent";
    } catch (e) {
      montrer(e);
    }
  }

  $effect(() => {
    if (ajout !== "pret") return;
    const m = setInterval(() => preparerAjout().then((r) => void (r === "recent" && (ajout = "recent"))).catch(() => undefined), 240_000);
    return () => clearInterval(m);
  });

  // Geste « Créer la passkey » : aucune requête avant navigator.credentials.create.
  async function creer() {
    global = "";
    try {
      const r = await ajouterPasskey(nom, cible);
      if (r === "second") return void (ajout = "second");
      sansPrf = r === "sans_prf";
    } catch (e) {
      montrer(e);
      if (!annulee(e) && codeDe(e) !== "passkeys_max") ajout = "ferme";
      else ajout = (await preparerAjout().catch(() => "recent")) === "pret" ? "pret" : "recent";
      return;
    }
    await ajoutee();
  }
  async function second() {
    try {
      sansPrf = !(await deuxiemeGesteAjout());
    } catch (e) {
      if (codeDe(e) !== "reseau") ajout = "ferme";
      return montrer(e);
    }
    await ajoutee();
  }
  async function ajoutee() {
    ajout = "ferme";
    nom = "";
    ok = cible === "hybride" ? t("account.phone.added") : t("account.passkeys.added");
    announce(ok);
    await charger();
  }

  async function retirer(id: string) {
    global = ok = "";
    let prevenu: boolean;
    try {
      prevenu = await retirerPasskey(id);
    } catch (e) {
      if (codeDe(e) === "recent") {
        aRetirer = id;
        announce(t("account.reauth.needed"));
        return;
      }
      return montrer(e);
    }
    ok = prevenu ? t("account.passkeys.removed") : t("account.passkeys.removed.manual");
    announce(ok);
    await charger();
  }

  // --- Verrou d'ouverture -------------------------------------------------------------------------
  let delai = $derived(account.verrou.delai);
  let actif = $derived(account.verrou.actif);
  // Téléphone : « Immédiat » ne tient pas dans un cinquième de la largeur.
  const etroit = new MediaQuery("max-width: 479px");
  const delais = $derived(DELAIS_VERROU.map((d) => ({ value: d, label: t(`verrou.delai.${d}`), disabled: !actif })));
  async function reglerVerrou(r: ReglageVerrou) {
    global = ok = "";
    [actif, delai] = [r.actif, r.delai];
    try {
      await changerReglage(r);
    } catch (e) {
      [actif, delai] = [account.verrou.actif, account.verrou.delai];
      montrer(e);
    }
    preparerReauth().catch(() => undefined);
  }

  async function enregistrerNom(id: string) {
    global = "";
    try {
      await nommerPasskey(id, nouveauNom);
    } catch (e) {
      return montrer(e);
    }
    renomme = null;
    await charger();
  }
</script>

<Section id="sec-passkeys" titre={t("account.section.passkeys")}>
  {#if account.cleLocale}<p class="note info-note" data-cle-locale>{t("account.localKey")}</p>{/if}
  {#if sansSync}<Banner kind="warn">{t("account.passkeys.nosync")}</Banner>{/if}
  {#if liste === null && !global}
    <p class="note" aria-busy="true">{t("account.passkeys.loading")}</p>
  {:else if liste}
    <ul class="pks groupe" data-passkeys>
      {#each liste as p (p.id)}
        <li class="ligne">
          <div class="lib">
            <span class="nom"><bdi>{nomDe(p)}</bdi>{#if p.courante}<span class="puce">{t("account.passkeys.this")}</span>{/if}</span>
            <span class="val">
              {t("account.passkeys.added.on", { mois: moisLong(p.ajoutee) })}{#if !p.synchronisable}{" · "}{t("account.passkeys.bound")}{/if}{#if p.ouvre}{" · "}{t("account.passkeys.opens")}{/if}
            </span>
            {#if renomme === p.id}
              <form class="form" novalidate onsubmit={(e) => e.preventDefault()}>
                <TextField label={t("account.passkeys.name")} hint={t("account.passkeys.name.max")} maxlength={35} bind:value={nouveauNom} />
                <div class="actions">
                  <Button type="submit" dense onpress={() => enregistrerNom(p.id)}>{t("account.profile.save")}</Button>
                  <Button variant="ghost" dense onpress={() => void (renomme = null)}>{t("common.cancel")}</Button>
                </div>
              </form>
            {/if}
          </div>
          {#if renomme !== p.id}
            <div class="acts">
              <Button variant="ghost" dense aria-label={t("account.passkeys.renameName", { nom: nomDe(p) })} onpress={() => void ((renomme = p.id), (nouveauNom = p.nom ?? ""))}>{t("account.passkeys.rename")}</Button>
              {#if liste.length > 1}
                <InlineConfirm dense label={t("account.passkeys.remove")} triggerName={t("account.passkeys.removeName", { nom: nomDe(p) })} message={t("account.passkeys.remove.confirm")} confirmLabel={t("account.passkeys.remove")} kind="danger" onconfirm={() => retirer(p.id)} />
              {:else}
                <Button variant="ghost" dense disabled aria-describedby="pk-seule" data-retirer-seule>{t("account.passkeys.remove")}</Button>
              {/if}
            </div>
            {#if liste.length === 1}<p class="note info-note seule" id="pk-seule" data-passkey-seule>{t("account.passkeys.last")}</p>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if aRetirer || ajout === "recent"}
    <p class="note">{t("account.reauth.needed")}</p>
    <div class="actions">
      <Button onpress={confirmer}>{t("account.reauth.go")}</Button>
      <Button variant="ghost" onpress={() => void ((ajout = "ferme"), (aRetirer = null), (global = ""))}>{t("common.cancel")}</Button>
    </div>
  {:else if ajout === "ferme"}
    <div class="actions">
      <Button variant="secondary" onpress={ouvrirAjout}>{mobile ? t("account.passkeys.add") : t("account.phone.add")}</Button>
    </div>
  {:else if ajout === "pret"}
    <form class="form" novalidate onsubmit={(e) => e.preventDefault()}>
      {#if cible === "hybride"}<IndiceQr />{/if}
      <TextField label={t("account.passkeys.name")} hint={`${t("account.passkeys.name.hint")} ${t("account.passkeys.name.max")}`} maxlength={35} bind:value={nom} bind:el={elNom} />
      <div class="actions">
        <Button type="submit" onpress={creer}>{t("account.passkeys.create")}</Button>
        <Button variant="ghost" onpress={() => void (ajout = "ferme")}>{t("common.cancel")}</Button>
      </div>
    </form>
  {:else}
    <p class="note info-note">{t("account.second.body")}</p>
    <div class="actions">
      <Button onpress={second}>{t("account.second.go")}</Button>
      <Button variant="ghost" onpress={() => ((ajout = "ferme"), (global = ""), void abandonnerAjout())}>{t("common.cancel")}</Button>
    </div>
  {/if}
  <div class="verrou" data-verrou-reglage>
    <Switch label={t("verrou.reglage")} checked={actif} onchange={(v) => void reglerVerrou({ actif: v, delai })} />
    <Segmented label={t("verrou.reglage.delai")} options={delais} bind:value={() => delai, (d) => void reglerVerrou({ actif, delai: d })} columns={etroit.current ? 3 : 5} />
    <p class="note info-note">{t("verrou.reglage.info")}</p>
  </div>
  {#if ok}<p class="ok" role="status">{ok}</p>{/if}
  {#if ok && sansPrf}<p class="note info-note" data-sans-prf>{cible === "hybride" ? t("account.phone.noprf") : t("account.passkeys.noprf")}</p>{/if}
  {#if global}<p class="err" role="alert">{global}</p>{/if}
  <Appareils />
</Section>

<style>
  .pks {
    min-width: 0;
  }
  .nom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    font-weight: 560;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  /* Badge neutre (plus de fond vert, 2 décembre). */
  .puce {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgb(var(--fg-rgb) / 0.07);
    color: var(--text-2);
    font-size: var(--fs-micro);
    font-weight: 600;
  }
  .seule {
    flex-basis: 100%;
    margin: 0;
  }
  .verrou {
    display: grid;
    gap: var(--sp-2);
    margin-block: var(--sp-3);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
</style>
