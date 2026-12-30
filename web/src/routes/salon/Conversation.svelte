<script lang="ts">
  // Conversation du salon (spec §39.6, v3 §4, §6, §14.1, §14.2) : en-tête (en ligne,
  // places libres, échéance), fil en role="log", bulles (les siennes à droite), réponses,
  // réactions, modifier, retirer, coches envoyé / reçu / vu, « écrit », participants, saisie.
  // Tout le texte affiché vient du fil local (conversation.ts) : aucune interpolation HTML, liens
  // https? seulement, sans aperçu.
  import { creationsFermees, texteBandeau } from "../../maintenance/etat.svelte";
  import { flushSync, onMount, tick, untrack } from "svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { parOrdreAlpha } from "../../i18n/ordre";
  import { formatClock, formatDayTime, formatDuration } from "../../i18n/format";
  import { announce } from "../../ui/announce";
  import { routeTitle } from "../../app/title";
  import { PLAFOND_LECTURE_MS, morceaux, type Bulle, type Element } from "../../salon/conversation";
  import { DELAIS_MS, ralentiRestant, resteRebours } from "../../salon/affichage";
  import { palierAnnonce, rebours } from "../../salon/fermeture";
  import * as S from "../../salon/salon.svelte";
  import Button from "../../ui/Button.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";
  import Sheet from "../../ui/Sheet.svelte";
  import Membres from "./Membres.svelte";
  import Emojis from "./Emojis.svelte";
  import Piece from "./Piece.svelte";
  import Fichiers from "./Fichiers.svelte";
  import Invitez from "./Invitez.svelte";
  import MenuMessage, { type ActionMessage } from "./MenuMessage.svelte";
  import { brouillons, messagerie, noterApercu, salonOuvert, sourdines } from "./ouvert.svelte";
  import { initiale, teinteSalon } from "./teinte";
  import Anneau from "./Anneau.svelte";
  import { partRestante } from "./temps";
  import { mesPartages } from "../../storage/partages.svelte";
  import Chiffrement from "./Chiffrement.svelte";
  import ReportSheet from "../../ui/ReportSheet.svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { navigate, pagePrecedente } from "../../app/router.svelte";
  import Appel from "./Appel.svelte";
  import Panneau from "./Panneau.svelte";
  import Avatar from "./Avatar.svelte";
  import ChoixAppel from "./ChoixAppel.svelte";
  import { texteEchec } from "./echec";
  import Micro from "./Micro.svelte";
  import { ArrowDown, Bell, ChevronLeft, Flag, BellOff, Camera, Clock, Copy, EllipsisVertical, FileText, Folder, Hourglass, Image, Info, KeyRound, Lock, LogOut, Pencil, Phone, PhoneOff, Plus, Reply, ShieldCheck, Trash2, Send, SlidersHorizontal, Smile, Timer, TriangleAlert, UserPlus, UserX, Video, X } from "../../ui/Icon";
  import { resteTexte } from "../../salon/limite-texte";
  import { inserer, mentionEnCours, suggestions } from "../../salon/mentions";
  import { accusesAlbum, albumsDe, ALBUM_CASES, rangs, sorteJour } from "./fil";
  import Visionneuse from "./Visionneuse.svelte";
  import { typeAffichage } from "../../salon/affichage";
  import { AFFICHE_MAX, BUDGET_SALON } from "../../salon/pieces";
  import { reducedMotion } from "../../ui/motion";
  import { doitSonner, jouer, SILENCE_TOUJOURS } from "../../salon/son";
  import NomSalon from "./NomSalon.svelte";
  import SortieSite from "./SortieSite.svelte";

  const vue = S.vue;
  const conv = S.conversation()!;
  const lang = $derived(getLang());

  /** Copie du fil à chaque changement (les bulles sont modifiées sur place par conversation.ts). */
  const elements = $derived.by<Element[]>(() => {
    void vue.rev;
    return conv.elements.map((e) => (e.k === "bulle" ? { ...e, reactions: e.reactions.map((r) => ({ ...r })) } : { ...e }));
  });
  // Albums (v3 §14.3, fil.ts) : photos affichées d'un même auteur, envoyées dans la minute qui
  // suit la première (SM-9, SM-10) ; 4 cases au plus, « +N » sur la dernière.
  const albums = $derived(albumsDe(elements, (b) => !!b.piece && typeAffichage("image", b.piece.mime) !== null && b.piece.taille <= AFFICHE_MAX && !S.pieces.erreurs[b.cle]));
  let maintenant = $state(Date.now());
  const ecrivent = $derived((void vue.rev, void maintenant, conv.ecrivent()));
  /** « Lina écrit… », « Lina, Noé écrivent… » (sous-titre de l'en-tête, H2). */
  const texteEcrivent = $derived(
    ecrivent.length === 1 ? `${nom(ecrivent[0]!)} ${t(`salon.room.action.${conv.activite(ecrivent[0]!)}`)}…` : ecrivent.length <= 3 ? t("salon.room.typing.plusieurs", { noms: ecrivent.map(nom).join(", ") }) : t("salon.room.typing.beaucoup", { noms: ecrivent.slice(0, 3).map(nom).join(", "), n: ecrivent.length - 3 }),
  );
  /** Pastille du salon dans l'en-tête : l'initiale de son nom. */
  const initialeSalon = $derived(initiale(vue.nom || t("shares.room"), lang));
  const enLigne = $derived((void vue.rev, [...conv.presents].filter((s) => conv.presence.get(s)?.enLigne).length));
  /**
   * Connexion perdue (CONV-16) : la présence des autres n'est plus connue jusqu'au nouvel accueil
   * du serveur (0x0D, état « ouvert ») ; l'en-tête le dit au lieu de « 5 en ligne », sans pastilles.
   */
  const connecte = $derived(vue.connexion === "ouvert");
  const reste = $derived(Math.max(0, (vue.finMs - maintenant) / 1000));
  /** Anneau autour de la pastille de l'en-tête (13 décembre) : la même part que sur la liste. */
  const partSalon = $derived.by(() => {
    const p = mesPartages.liste.find((x) => x.id === salonOuvert.id);
    return p && vue.finMs > 0 ? partRestante(p.creeLe, vue.finMs, maintenant) : null;
  });
  const etatAppel = $derived((void vue.rev, S.appel()?.etat ?? "aucun"));
  // Attente des appels gratuits (secondes, serveur) ; avec un pass Plus ou Pro, jamais bloquant.
  const attenteAppel = $derived((void vue.rev, void maintenant, vue.offreAppel ? 0 : (S.appel()?.temps().attente ?? 0)));
  // Présence des autres participants (v3 §14.1, d'après 0x07 et 0x0D seulement) : en ligne d'abord.
  const autres = $derived.by(() => {
    void vue.rev;
    return [...conv.presents]
      .filter((s) => s !== conv.moi)
      .map((s) => ({ s, nom: nom(s), couleur: conv.couleur(s), enLigne: conv.presence.get(s)?.enLigne === true }))
      .sort((a, b) => Number(b.enLigne) - Number(a.enLigne) || a.s - b.s);
  });
  // Lancer un appel (D42-67) : personne d'autre en ligne, l'appel part sans sonnerie ; une seule
  // personne en ligne, elle sonne ; plusieurs, on choisit qui (tout le monde par défaut).
  let choixAppel = $state(false);
  let videoAppel = $state(false);
  const enLigneAutres = $derived(autres.filter((m) => m.enLigne).map((m) => m.s));
  // Bouton d'appel pendant l'attente des appels gratuits : pas `disabled`, qui ne dit rien au
  // toucher ; `aria-disabled` et, touché, la raison affichée quelques secondes (APPELS-5, MOBILE-19).
  let avisAppel = $state<string | null>(null);
  let avisAppelMinuteur: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(avisAppelMinuteur));
  function appeler(video: boolean): void {
    if (attenteAppel > 0) {
      avisAppel = t("salon.appel.attente", { duree: formatDuration(attenteAppel, lang, { precise: true }) });
      announce(avisAppel);
      clearTimeout(avisAppelMinuteur);
      avisAppelMinuteur = setTimeout(() => (avisAppel = null), 5000);
      return;
    }
    videoAppel = video;
    if (enLigneAutres.length <= 1) void S.lancerAppel(video, enLigneAutres);
    else choixAppel = true;
  }
  // Fin proche : compte à rebours visible à la seconde pendant la dernière minute ; l'alerte des
  // minutes reste affichée ici pendant un appel (le fil, lui, peut être hors de vue). Le lecteur
  // d'écran n'entend que les alertes et, à la fin, 30 s et 10 s.
  const secondesFin = $derived(rebours(vue.finMs, maintenant));
  const annonceFin = $derived(
    secondesFin !== null && palierAnnonce(secondesFin) !== 60 ? t("salon.fin.rebours", { n: palierAnnonce(secondesFin) }) : vue.alerteFin !== null ? t("salon.fin.alerte", { n: vue.alerteFin }) : "",
  );
  $effect(() => announce(annonceFin));

  function nom(siege: number): string {
    const n = conv.nom(siege);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }
  /** Auteur d'un élément du fil : nom figé si son siège a été redonné depuis. */
  function nomDe(e: Element): string {
    const n = conv.nomDe(e);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }

  // Brouillon (13 décembre) : repris à l'ouverture, gardé en mémoire à chaque frappe.
  const idBrouillon = salonOuvert.id;
  let texte = $state(idBrouillon ? (brouillons[idBrouillon] ?? "") : "");
  $effect(() => {
    if (!idBrouillon || cleEdition) return;
    if (texte.trim()) brouillons[idBrouillon] = texte;
    else delete brouillons[idBrouillon];
  });
  let saisie: HTMLTextAreaElement | undefined = $state();
  // Message auquel on répond, ou qu'on modifie : relu dans le fil ; effacé ou retiré, il quitte la saisie.
  let cleReponse = $state<string | null>(null);
  let cleEdition = $state<string | null>(null);
  const bulleDe = (cle: string | null) => elements.find((e): e is Bulle => e.k === "bulle" && e.cle === cle && !e.retire) ?? null;
  const reponse = $derived(bulleDe(cleReponse));
  const edition = $derived(bulleDe(cleEdition));
  /** Message commencé avant de toucher « Modifier », rendu ensuite. */
  let avantEdition = "";
  $effect(() => {
    if (cleEdition && !edition) untrack(annulerEdition);
  });
  let menu = $state<string | null>(null);
  let emojis = $state(false);
  /** Panneau « Paramètres du salon » (participants, règle d'effacement, gestion) ouvert. */
  let params = $state(false);
  // Pseudonyme pris par un autre pendant un appel : le champ s'ouvre par-dessus, l'appel continue.
  $effect(() => {
    if (vue.monPseudo === null) params = true;
  });
  let erreur = $state("");
  // Limite de trames du serveur (0x0B) : l'envoi repart tout seul ; on le dit au lieu de rester muet.
  const ralenti = $derived(ralentiRestant(vue.ralentiJusqua, maintenant));
  let enBas = $state(true);
  let nonLus = $state(0);

  const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

  // --- Pièces -------------------------------------------------------------------------
  let fichiers = $state(false);
  // Barre de saisie (demande du propriétaire du 6 décembre, comme une messagerie connue) :
  // « + » (Document, Photos et vidéos), champ avec émojis, appareil photo (téléphone seulement),
  // puis micro, ou « Envoyer » dès qu'il y a du texte. Les trois choix passent par le même envoi
  // de pièces (nettoyage des métadonnées, limites : S.envoyerFichiers).
  let joindre: HTMLInputElement | undefined = $state();
  let galerie: HTMLInputElement | undefined = $state();
  let camera: HTMLInputElement | undefined = $state();
  function choisis(i: HTMLInputElement | undefined): void {
    const l = [...(i?.files ?? [])];
    if (i) i.value = "";
    if (l.length > 0) void S.envoyerFichiers(l);
  }
  /** « + » : menu au-dessus du bouton à l'ordinateur, feuille du bas au téléphone. */
  let joints = $state(false);
  let feuilleJoints = $state(false);
  let boiteJoints = $state<HTMLElement | null>(null);
  const itemsJoints = (): HTMLButtonElement[] => [...(boiteJoints?.querySelectorAll<HTMLButtonElement>("#salon-joints button") ?? [])];
  function ouvrirJoints(): void {
    if (typeof matchMedia === "function" && matchMedia("(max-width: 599px), (pointer: coarse)").matches) {
      feuilleJoints = true;
      return;
    }
    joints = !joints;
    if (joints) void tick().then(() => itemsJoints()[0]?.focus());
  }
  /**
   * Un choix du « + » : la feuille (dialogue modal, qui rend le reste de la page inerte) est
   * fermée tout de suite (flushSync), puis le sélecteur de fichiers s'ouvre dans le même geste.
   */
  function joindreDepuis(i: HTMLInputElement | undefined): void {
    flushSync(() => {
      joints = false;
      feuilleJoints = false;
    });
    i?.click();
  }
  $effect(() => {
    if (!joints) return;
    const boite = boiteJoints;
    const dehors = (e: Event) => {
      if (!boite?.contains(e.target as Node)) joints = false;
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        joints = false;
        boite?.querySelector<HTMLButtonElement>("[data-joindre-plus]")?.focus();
        return;
      }
      const l = itemsJoints();
      const n = l.indexOf(document.activeElement as HTMLButtonElement);
      if (n < 0 || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (n + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length;
      l[j]?.focus();
    };
    // Tabulation hors du menu : il se ferme.
    const sortie = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && !boite?.contains(e.relatedTarget)) joints = false;
    };
    document.addEventListener("pointerdown", dehors, true);
    document.addEventListener("keydown", touche, true);
    boite?.addEventListener("focusout", sortie);
    return () => {
      document.removeEventListener("pointerdown", dehors, true);
      document.removeEventListener("keydown", touche, true);
      boite?.removeEventListener("focusout", sortie);
    };
  });
  function deposer(e: DragEvent): void {
    const l = [...(e.dataTransfer?.files ?? [])];
    if (l.length === 0) return;
    e.preventDefault();
    void S.envoyerFichiers(l);
  }
  /** Coller une image (ou un fichier) dans le champ : envoyée comme pièce ; du texte reste du texte. */
  function coller(e: ClipboardEvent): void {
    const l = [...(e.clipboardData?.files ?? [])];
    if (l.length === 0) return;
    e.preventDefault();
    void S.envoyerFichiers(l);
  }
  const echec = (code: string): string => texteEchec(code, lang, BUDGET_SALON);

  onMount(() => {
    const id = setInterval(() => (maintenant = Date.now()), 1000);
    return () => clearInterval(id);
  });

  // --- Envoi -----------------------------------------------------------------------------------

  /** Texte refusé car trop long : proposé en fichier « message.txt » (§39.5, v3 §4.1). */
  let tropLong = $state<string | null>(null);
  function enFichier(x: string): void {
    tropLong = null;
    erreur = "";
    if (texte === x) texte = "";
    if (S.intercepterLienGestion(x)) return; // lien de gestion : jamais envoyé, même en .txt
    void S.envoyerFichiers([new File([x], "message.txt", { type: "text/plain" })]);
  }
  /** Silencieux (v3 §14.4) : choix ouvert (toujours, 1 h, 8 h). */
  let choixSilence = $state(false);
  const silencieux = $derived(vue.silence === SILENCE_TOUJOURS || vue.silence > maintenant);
  $effect(() => {
    if (salonOuvert.id) sourdines[salonOuvert.id] = vue.silence;
  });
  /** « Son coupé jusqu'à 18 h 40 » (ou « Son coupé » sans échéance). */
  const texteSilence = $derived(vue.silence === SILENCE_TOUJOURS ? t("salon.son.coupe") : t("salon.son.jusqua", { heure: formatClock(vue.silence, lang) }));
  /**
   * Menu « ⋮ » de l'en-tête (demande du 5 décembre) : les options du salon (notifications,
   * fichiers, paramètres) au lieu d'une rangée d'icônes ; le haut-parleur n'est plus dans la
   * conversation (il ne sert qu'en appel : sortie du son, Appel.svelte).
   */
  let options = $state(false);
  let boiteOptions = $state<HTMLElement | null>(null);
  // Ordinateur comme téléphone (13 décembre) : le ⋮ du salon est dans l'en-tête de la conversation.
  // Téléphone (13 décembre) : l'en-tête garde l'appel et le ⋮ ; l'appel vidéo et les fichiers passent dans le ⋮.
  const etroit = new MediaQuery("(max-width: 599px)");
  $effect(() => {
    if (!options) return;
    const dehors = (e: Event) => {
      const cible = e.target as HTMLElement;
      if (!boiteOptions?.contains(cible)) options = false;
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      options = false;
      boiteOptions?.querySelector<HTMLButtonElement>("[data-salon-options]")?.focus();
    };
    document.addEventListener("pointerdown", dehors, true);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors, true);
      document.removeEventListener("keydown", echap);
    };
  });
  // Entrées du « ⋮ » par ordre alphabétique dans la langue affichée (décision du propriétaire du
  // 9 décembre) : le libellé du son change (couper / réactiver), l'ordre suit.
  const entreesOptions = $derived(
    parOrdreAlpha(
      [
        // Paramètres du salon (créateur) ; « Membres » pour les autres (pseudo, membres, effacement).
        { id: "params", lib: vue.createur ? t("salon.params") : t("salon.membres") },
        { id: "chiffre", lib: t("salon.chiffre.verifier") },
        { id: "sourdine", lib: silencieux ? t("salon.son.reactiver") : t("salon.sourdine") },
        // Inviter (conception du 9 décembre, §1) : le créateur seul a le lien et peut en créer un nouveau.
        ...(vue.createur ? [{ id: "inviter", lib: t("salon.inviter.menu") }] : []),
        ...(etroit.current ? [{ id: "fichiers", lib: t("salon.files.title") }, ...(etatAppel === "aucun" && vue.appels ? [{ id: "video", lib: t("salon.appel.video") }] : [])] : []),
      ],
      (x) => x.lib,
      lang,
    ),
  );
  // « Quitter le salon » (membre) : en rouge, en dernier dans le ⋮, après un trait ; « Détruire le
  // salon » (créateur) n'est que dans les Paramètres (lot 4, 12 décembre).
  /** ‹ : venu de la liste, même effet que Précédent (l'historique ne s'allonge pas) ; sinon, la liste. */
  function versLaListe(): void {
    if (pagePrecedente() === "/rooms" && history.length > 1) history.back();
    else navigate("/rooms", { back: true });
  }
  /** ⋮ → Inviter : la feuille ; la carte « Invitez » du fil, masquée par sa ×, ne revient pas. */
  let inviter = $state(false);
  let invitezMasquee = $state(false);
  const carteInvitez = $derived(vue.createur && vue.pret && !invitezMasquee);
  let confirmerQuitter = $state(false);
  function option(f: () => void): void {
    options = false;
    // Le focus revient au « ⋮ » (fenêtre fermée : Panneau et Sheet le rendent à leur ouvreur).
    boiteOptions?.querySelector<HTMLButtonElement>("[data-salon-options]")?.focus();
    f();
  }
  /** Fenêtre « Chiffrement de bout en bout » (cadenas à côté du nom). */
  let chiffrement = $state(false);
  /** « Signaler ce salon » (membre) : feuille de signalement, puis départ. */
  let signalement = $state(false);
  /** Membres en ligne montrés sous le nom (ordinateur) : 5 pastilles au plus. */
  const pastillesEnLigne = $derived(autres.filter((m) => m.enLigne).slice(0, 5));
  /** Peu de monde en ligne : les pseudos ; plus de 3 autres : le nombre (vous compris). */
  const texteEnLigne = $derived.by(() => {
    const en = autres.filter((m) => m.enLigne);
    if (en.length === 0) return t("salon.room.online.seul");
    if (en.length <= 3) return t("salon.room.online.noms", { noms: en.map((m) => m.nom).join(", ") });
    return t("salon.room.online", { n: enLigne });
  });
  const texteEnLigneCourt = $derived(pastillesEnLigne.length === 0 ? t("salon.room.online.seul") : autres.filter((m) => m.enLigne).length > 5 ? t("salon.room.online", { n: enLigne }) : t("salon.room.online.court"));
  // Écart groupe / serveur.
  const fantomes = $derived((void vue.rev, void maintenant, conv.encoreDansLeGroupe()));

  /**
   * Émoji choisi (ordinateur, 9 décembre, J1) : inséré à la place du curseur (ou de la sélection),
   * sans envoyer ; le sélecteur reste ouvert jusqu'à l'envoi, Échap ou un clic ailleurs.
   */
  function insererEmoji(x: string): void {
    const s = saisie;
    const debut = s?.selectionStart ?? texte.length;
    const fin = s?.selectionEnd ?? debut;
    texte = texte.slice(0, debut) + x + texte.slice(fin);
    const apres = debut + x.length;
    void tick().then(() => {
      s?.focus();
      s?.setSelectionRange(apres, apres);
    });
  }
  $effect(() => {
    if (!emojis) return;
    const ailleurs = (e: PointerEvent) => {
      const c = e.target;
      if (c instanceof Element && c.closest(".picker, .emo, textarea")) return;
      emojis = false;
    };
    document.addEventListener("pointerdown", ailleurs, true);
    return () => document.removeEventListener("pointerdown", ailleurs, true);
  });
  function envoyer(): void {
    emojis = false;
    erreur = "";
    tropLong = null;
    const brut = texte;
    if (brut.trim() === "") return;
    if (intercepte()) return;
    try {
      if (edition) S.modifier(edition, brut);
      else S.envoyerTexte(brut, reponse?.id ?? null);
    } catch (e) {
      const m = (e as Error).message;
      erreur = m === "texte_trop_long" ? t("salon.room.toolong") : t("salon.room.invalid");
      tropLong = m === "texte_trop_long" && !edition ? brut : null;
      return;
    }
    if (edition) annulerEdition();
    else texte = "";
    cleReponse = null;
    finOuverture();
    void tick().then(() => aller(true));
    saisie?.focus();
  }

  const tactile = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  // --- Compteur (CONV-4) : dès 80 % de la limite, caractères restants (graphèmes et octets). ---
  const compteur = $derived(resteTexte(texte));

  // --- Mentions (décision n° 25) : à « @ », les pseudonymes des participants présents. ---
  let curseur = $state(0);
  let mentionActive = $state(0);
  let mentionFermee = $state(false);
  const enCours = $derived(mentionFermee ? null : mentionEnCours(texte, curseur));
  const proposes = $derived.by(() => {
    void vue.rev;
    if (!enCours) return [];
    const c = [...conv.presents].filter((s) => s !== conv.moi).flatMap((s) => {
      const p = conv.profils.get(s)?.pseudo;
      return p ? [{ siege: s, pseudo: p }] : [];
    });
    return suggestions(enCours.prefixe, c);
  });
  function noterCurseur(): void {
    curseur = saisie?.selectionStart ?? texte.length;
  }
  function choisirMention(pseudo: string): void {
    if (!enCours) return;
    const r = inserer(texte, curseur, enCours.debut, pseudo);
    texte = r.texte;
    curseur = r.curseur;
    mentionActive = 0;
    void tick().then(() => {
      saisie?.focus();
      saisie?.setSelectionRange(r.curseur, r.curseur);
    });
  }
  /** Flèches, Entrée, Tab et Échap pendant les suggestions ; vrai si la touche a servi. */
  function clavierMention(e: KeyboardEvent): boolean {
    if (proposes.length === 0 || e.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const n = proposes.length;
      mentionActive = (mentionActive + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
    } else if (e.key === "Enter" || e.key === "Tab") choisirMention(proposes[Math.min(mentionActive, proposes.length - 1)]!.pseudo);
    else if (e.key === "Escape") mentionFermee = true;
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  function clavier(e: KeyboardEvent): void {
    if (clavierMention(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !tactile && !e.isComposing) {
      e.preventDefault();
      envoyer();
    } else if (e.key === "Escape") {
      if (emojis) emojis = false;
      else if (edition) annulerEdition();
      else cleReponse = null;
    }
  }
  function frappe(): void {
    noterCurseur();
    mentionFermee = false;
    mentionActive = 0;
    if (intercepte()) return;
    if (texte !== "") S.ecrit();
  }
  /**
   * Exigence C-3 32 : un lien de gestion tapé ou collé dans la saisie n'est jamais envoyé (ni
   * message, ni « écrit ») ; la saisie est vidée et le choix est proposé (salon.svelte.ts).
   */
  function intercepte(): boolean {
    if (!S.intercepterLienGestion(texte)) return false;
    texte = "";
    tropLong = null;
    erreur = "";
    void tick().then(() => document.getElementById("salon-colle")?.focus());
    return true;
  }
  // Le résultat est dit par le paragraphe role="status" du panneau (pas d'annonce en double).
  const reprendreDroits = (): Promise<void> => S.reprendreDroits();
  function fermerColle(): void {
    S.annulerGestionCollee();
    saisie?.focus();
  }
  function annulerEdition(): void {
    cleEdition = null;
    texte = avantEdition;
    avantEdition = "";
  }

  // --- Actions d'un message ----------------------------------------------------------------------

  function repondre(b: Bulle): void {
    menu = null;
    if (cleEdition) annulerEdition();
    cleReponse = b.cle;
    saisie?.focus();
  }
  function editer(b: Bulle): void {
    menu = null;
    cleReponse = null;
    if (!cleEdition) avantEdition = texte;
    cleEdition = b.cle;
    texte = b.texte;
    saisie?.focus();
  }
  /** Petit message visible 2 s au-dessus de la saisie (CONV-7 : « Message copié »), aussi annoncé. */
  let toast = $state<{ texte: string; erreur: boolean } | null>(null);
  let toastFin: ReturnType<typeof setTimeout> | undefined;
  function montrer(texte: string, erreur = false): void {
    clearTimeout(toastFin);
    announce(texte);
    toast = { texte, erreur };
    toastFin = setTimeout(() => (toast = null), erreur ? 4000 : 2000);
  }
  $effect(() => () => clearTimeout(toastFin));
  async function copier(b: Bulle): Promise<void> {
    const retour = menu;
    menu = null;
    rendreFocus(retour);
    try {
      await navigator.clipboard.writeText(b.texte);
      montrer(t("salon.room.copied"));
    } catch {
      // Copie refusée par le navigateur : on le dit, avec le geste qui marche toujours.
      montrer(t("salon.room.copy.fail"), true);
    }
  }
  function nomPiece(b: Bulle): string {
    try {
      return S.moteur()?.nettoyerNom(b.piece!.nom) || t("salon.piece.sans.nom");
    } catch {
      return t("salon.piece.sans.nom");
    }
  }
  /**
   * Appui long (500 ms sans bouger, au doigt ou au stylet) sur un message : son menu, comme le ⋮
   * (conception du 9 décembre, H1). Choisir plusieurs pièces se fait dans « Fichiers » (M).
   */
  function appuiLong(el: HTMLElement, b: Bulle) {
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    let x0 = 0;
    let y0 = 0;
    let fait = false;
    const stop = () => {
      clearTimeout(minuteur);
      minuteur = undefined;
    };
    const bas = (ev: PointerEvent) => {
      if (ev.button !== 0 || ev.pointerType === "mouse" || b.retire || b.id === null) return;
      fait = false;
      x0 = ev.clientX;
      y0 = ev.clientY;
      stop();
      minuteur = setTimeout(() => {
        minuteur = undefined;
        fait = true;
        actif = b.cle;
        menu = b.cle;
      }, 500);
    };
    const bouge = (ev: PointerEvent) => {
      if (minuteur && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) stop();
    };
    const menuContexte = (ev: Event) => {
      if (fait || minuteur) ev.preventDefault();
    };
    const clic = (ev: MouseEvent) => {
      if (!fait) return;
      fait = false;
      ev.preventDefault();
      ev.stopPropagation();
    };
    el.addEventListener("pointerdown", bas);
    el.addEventListener("pointermove", bouge);
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
    el.addEventListener("pointerleave", stop);
    el.addEventListener("contextmenu", menuContexte);
    el.addEventListener("click", clic, true);
    return {
      update(nb: Bulle) {
        b = nb;
      },
      destroy() {
        stop();
        el.removeEventListener("pointerdown", bas);
        el.removeEventListener("pointermove", bouge);
        el.removeEventListener("pointerup", stop);
        el.removeEventListener("pointercancel", stop);
        el.removeEventListener("pointerleave", stop);
        el.removeEventListener("contextmenu", menuContexte);
        el.removeEventListener("click", clic, true);
      },
    };
  }

  /** Menu d'un message fermé ; `rendre` : le focus revient tout de suite à son ⋮. */
  function fermerMenu(rendre: boolean): void {
    const c = menu;
    menu = null;
    if (rendre && c !== null) document.querySelector<HTMLButtonElement>(`[id="m-${c}"] [data-plus]`)?.focus({ preventScroll: true });
  }
  /** « Retirer pour tous » : une confirmation (fenêtre), puis le retrait. */
  let retrait = $state<Bulle | null>(null);
  let confirmerRetrait = $state(false);
  /**
   * Actions du menu d'un message, dans l'ordre de l'usage (H1, aucune action nouvelle) : Répondre,
   * Copier, Modifier et Infos (nos messages), puis « Retirer pour tous » en rouge après un trait.
   */
  function actionsDe(e: Bulle): ActionMessage[] {
    const a: ActionMessage[] = [{ id: "repondre", lib: t("salon.room.reply"), icone: Reply, onpress: () => repondre(e) }];
    if (e.texte) a.push({ id: "copier", lib: t("salon.room.copy"), icone: Copy, rendre: true, onpress: () => void copier(e) });
    if (e.moi && e.seq !== null) {
      if (!e.piece) a.push({ id: "modifier", lib: t("salon.room.edit"), icone: Pencil, onpress: () => editer(e) });
      a.push({ id: "infos", lib: t("salon.infos"), icone: Info, rendre: true, onpress: () => ouvrirInfos(e) });
      a.push({
        id: "retirer",
        lib: t("salon.room.retract"),
        icone: Trash2,
        danger: true,
        rendre: true,
        onpress: () => {
          retrait = e;
          confirmerRetrait = true;
        },
      });
    }
    return a;
  }

  // Fiche « Infos » (v3 §14.2) : nos messages seulement, données déjà sur l'appareil.
  let infosDe = $state<string | null>(null);
  let infosOuverte = $state(false);
  const infos = $derived.by(() => {
    void vue.rev;
    const b = infosDe ? conv.bulle(infosDe) : undefined;
    return b ? { b, f: conv.infos(b) } : null;
  });
  function ouvrirInfos(b: Bulle): void {
    menu = null;
    infosDe = b.id;
    infosOuverte = true;
  }
  function heure(ms: number | null): string {
    if (ms === null) return t("salon.infos.pas");
    return new Date(ms).toDateString() === new Date().toDateString() ? formatClock(ms, lang) : formatDayTime(ms, lang);
  }
  function reagir(b: Bulle, e: string): void {
    fermerMenu(true);
    S.reagir(b, e);
  }

  // --- Lecture : « vu » après 1 s à l'écran, page visible (spec v3 §5) ---------------------------
  // Le compte à rebours d'effacement d'un message ne part pour nous qu'ici : message réellement
  // affiché (60 % de la bulle, ou 60 % de la hauteur du fil pour un message plus long que lui),
  // onglet visible, pendant 1 s ; jamais à l'entrée dans le salon (décision du propriétaire du
  // 6 décembre, campagne d'essais, n° 5 : un absent a le temps de lire tout ce qui l'attend).

  const vus = new Set<string>();
  const minuteurs = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  /** Bulles encore surveillées (pour les revoir quand l'onglet redevient visible). */
  const surveillees = new Set<HTMLElement>();
  let observateur: IntersectionObserver | undefined;
  function assezVisible(en: IntersectionObserverEntry): boolean {
    if (!en.isIntersecting) return false;
    if (en.intersectionRatio >= 0.6) return true;
    const h = zoneFil?.clientHeight ?? 0;
    return h > 0 && en.intersectionRect.height >= 0.6 * h;
  }
  function oublierSurveillance(el: HTMLElement): void {
    clearTimeout(minuteurs.get(el));
    minuteurs.delete(el);
    surveillees.delete(el);
    observateur?.unobserve(el);
  }
  function surveiller(el: HTMLElement, b: Bulle) {
    // Déjà lu (sur cet appareil, avant un retour compris) : ni nouvel accusé, ni nouvelle lecture.
    if (b.moi || !b.id || vus.has(b.id) || S.estVu(b) || typeof IntersectionObserver === "undefined") return;
    observateur ??= new IntersectionObserver((entrees) => {
      for (const en of entrees) {
        const cible = en.target as HTMLElement;
        const id = cible.dataset.id!;
        if (assezVisible(en) && document.visibilityState === "visible") {
          if (!minuteurs.has(cible))
            minuteurs.set(
              cible,
              setTimeout(() => {
                minuteurs.delete(cible);
                const x = conv.bulle(id);
                if (x && !vus.has(id) && document.visibilityState === "visible") {
                  vus.add(id);
                  S.vu(x);
                  oublierSurveillance(cible);
                  // Tout est lu : le fil reprend sa conduite habituelle (en bas à chaque message).
                  if (ouverture && nonLusDuFil().length === 0) finOuverture();
                }
              }, 1000),
            );
        } else {
          clearTimeout(minuteurs.get(cible));
          minuteurs.delete(cible);
        }
      }
    }, { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    surveillees.add(el);
    observateur.observe(el);
    return {
      destroy() {
        oublierSurveillance(el);
      },
    };
  }
  // Onglet caché : aucune lecture ne compte ; de nouveau visible, les bulles à l'écran sont revues
  // (l'observateur ne se redéclenche pas tout seul si rien n'a bougé).
  $effect(() => {
    const changement = () => {
      for (const m of minuteurs.values()) clearTimeout(m);
      minuteurs.clear();
      if (document.visibilityState !== "visible" || !observateur) return;
      for (const el of surveillees) {
        observateur.unobserve(el);
        observateur.observe(el);
      }
    };
    document.addEventListener("visibilitychange", changement);
    return () => document.removeEventListener("visibilitychange", changement);
  });
  $effect(() => () => observateur?.disconnect());

  // --- Défilement, non-lus, annonces ----------------------------------------------------------------
  // Comme une application : la page ne défile pas, seul le fil défile (en-tête et saisie fixes).

  let zoneFil: HTMLElement | undefined = $state();
  let listeFil: HTMLElement | undefined = $state();
  /**
   * Ouverture du fil (décision du propriétaire du 6 décembre, campagne d'essais, n° 5) : tant que
   * la personne n'a pas fait défiler, écrit ou touché le fil, il s'ouvre sur le plus ancien message
   * non lu, sous « Nouveaux messages » ; elle descend en lisant. Sans message non lu : en bas.
   */
  let ouverture = true;
  function finOuverture(): void {
    ouverture = false;
  }
  /** Dernière place donnée au fil par l'ouverture, et ses hauteurs à ce moment-là. */
  let pose: { top: number; contenu: number; vue: number } | null = null;
  /** Le fil a bougé sans changer de taille : c'est la personne (lecteur d'écran, clavier, barre). */
  function deplace(z: HTMLElement): boolean {
    return pose !== null && z.scrollHeight === pose.contenu && z.clientHeight === pose.vue && Math.abs(z.scrollTop - pose.top) > 1;
  }
  // Un geste dans le fil (molette, doigt, clic, clavier) : la personne lit à son rythme.
  $effect(() => {
    const z = zoneFil;
    if (!z) return;
    const gestes = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const g of gestes) z.addEventListener(g, finOuverture, { passive: true });
    return () => {
      for (const g of gestes) z.removeEventListener(g, finOuverture);
    };
  });
  /** Messages d'autres, encore là, pas encore affichés sur cet appareil (plus ancien d'abord). */
  function nonLusDuFil(): Bulle[] {
    return elements.filter((e): e is Bulle => e.k === "bulle" && !e.moi && !!e.id && !e.retire && !S.estVu(e));
  }
  // Ligne du salon dans « Salons » (9 décembre, §1) : dernier message (déchiffré ici, gardé en
  // mémoire de la page seulement), son heure et les non-lus.
  $effect(() => {
    const id = salonOuvert.id;
    if (id === null) return;
    let dernier: Bulle | undefined;
    for (let i = elements.length - 1; i >= 0 && !dernier; i--) {
      const e = elements[i]!;
      if (e.k === "bulle" && !e.retire) dernier = e;
    }
    if (!dernier) return noterApercu(id, null);
    const eff = S.effacement(dernier, maintenant);
    const corps = dernier.piece ? t(`salon.cite.${dernier.piece.sorte}`) : dernier.texte;
    const texte = dernier.moi ? t("salons.apercu.moi", { texte: corps }) : t("salons.apercu.autre", { nom: nomDe(dernier), texte: corps });
    noterApercu(id, { texte, ms: dernier.heureMs, nonLus: nonLusDuFil().length, finMs: dernier.regle === 0 ? null : eff.etat === "rebours" ? eff.finMs : dernier.heureMs + PLAFOND_LECTURE_MS });
  });
  /** Place le séparateur « Nouveaux messages » en haut du fil ; faux s'il n'y en a pas. */
  function placerOuverture(): boolean {
    const z = zoneFil;
    const sep = listeFil?.querySelector<HTMLElement>("[data-nouveaux]");
    if (!z || !sep) return false;
    z.scrollTop = Math.max(0, sep.getBoundingClientRect().top - z.getBoundingClientRect().top + z.scrollTop - 8);
    pose = { top: z.scrollTop, contenu: z.scrollHeight, vue: z.clientHeight };
    enBas = z.scrollHeight - z.scrollTop - z.clientHeight <= 80;
    return true;
  }
  /** Défile jusqu'au dernier message du fil. */
  function aller(force = false): void {
    if (ouverture && separateur !== null && placerOuverture()) return;
    if (!force && !enBas) return;
    if (zoneFil) zoneFil.scrollTop = zoneFil.scrollHeight;
    enBas = true;
    nonLus = 0;
  }
  function defile(): void {
    const z = zoneFil;
    if (ouverture && z && deplace(z)) finOuverture();
    enBas = z ? z.scrollHeight - z.scrollTop - z.clientHeight <= 80 : true;
    if (enBas) nonLus = 0;
  }
  // Une photo qui se charge, une réaction, un menu qui s'ouvre : le fil grandit ; s'il était en
  // bas, il y reste (comme une messagerie). Premier affichage : en bas.
  $effect(() => {
    const l = listeFil;
    if (!l || typeof ResizeObserver === "undefined") return;
    untrack(() => aller(true));
    const ro = new ResizeObserver(() => aller());
    ro.observe(l);
    return () => ro.disconnect();
  });

  // --- Mise en page d'application ---------------------------------------------------------------------
  // La page entière est l'écran du salon : pas de défilement ni de pied de page pendant la
  // conversation (html.salon-app, ôtée en quittant). Ordinateur : toute la fenêtre, la barre du
  // site cachée (CONV-11 ; --haut reste mesurée) ; téléphone : plein écran, à la hauteur de la partie visible
  // (visualViewport : le clavier virtuel ne cache jamais la saisie, iOS compris).
  let salon: HTMLElement | undefined = $state();
  $effect(() => {
    const el = salon;
    if (!el) return;
    const html = document.documentElement;
    html.classList.add("salon-app");
    window.scrollTo(0, 0);
    const barre = document.querySelector<HTMLElement>("header.top");
    const vv = window.visualViewport;
    const maj = () => {
      el.style.setProperty("--haut", `${Math.max(0, barre?.getBoundingClientRect().bottom ?? 0)}px`);
      el.style.setProperty("--vv-h", `${vv?.height ?? window.innerHeight}px`);
      el.style.setProperty("--vv-top", `${vv?.offsetTop ?? 0}px`);
      aller();
    };
    maj();
    const ro = barre && typeof ResizeObserver !== "undefined" ? new ResizeObserver(maj) : null;
    if (barre) ro?.observe(barre);
    vv?.addEventListener("resize", maj);
    vv?.addEventListener("scroll", maj);
    window.addEventListener("resize", maj);
    return () => {
      html.classList.remove("salon-app");
      ro?.disconnect();
      vv?.removeEventListener("resize", maj);
      vv?.removeEventListener("scroll", maj);
      window.removeEventListener("resize", maj);
    };
  });

  // Champ de saisie qui grandit avec le texte : CSS (field-sizing) là où il existe, sinon la
  // hauteur suit le contenu (Safari, Firefox), jusqu'à 160 px.
  const grandit = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");
  $effect(() => {
    void texte;
    const s = saisie;
    if (!s || grandit) return;
    s.style.height = "auto";
    s.style.height = `${Math.min(s.scrollHeight + 2, 160)}px`;
  });

  const envoiPossible = $derived(texte.trim() !== "" || edition !== null);
  let vusAnnonce = untrack(() => conv.elements.length);
  let rafale: { n: number; t: number } = { n: 0, t: 0 };
  /** Dernier son joué (ms) : au plus un toutes les 2 s (v3 §14.4). */
  let dernierSon = 0;
  /** Séparateur « Nouveaux messages » (v3 §14 point 6) : avant le premier message non lu. */
  let separateur = $state<string | null>(null);
  /** Messages comptés par ce séparateur : non lus à l'ouverture, ou arrivés hors de la vue. */
  let comptes = $state<string[]>([]);
  $effect(() => {
    const n = elements.length;
    untrack(() => {
      const nouveaux = elements.slice(vusAnnonce).filter((e): e is Bulle => e.k === "bulle" && !e.moi);
      vusAnnonce = n;
      // Ouverture : séparateur avant le plus ancien non lu (journal relu au retour, rattrapage).
      if (ouverture) {
        const attente = nonLusDuFil();
        if (attente.length > 0) {
          separateur ??= attente[0]!.cle;
          comptes = [...new Set([...comptes, ...attente.map((b) => b.cle)])];
          nonLus = attente.length;
        } else if (separateur !== null) finOuverture();
      }
      if (nouveaux.length === 0) {
        void tick().then(() => aller());
        return;
      }
      const tps = Date.now();
      if (tps - rafale.t > 2000) rafale = { n: 0, t: tps };
      rafale.n += nouveaux.length;
      if (rafale.n > 3) announce(t("salon.room.announce.many", { n: rafale.n }));
      else for (const b of nouveaux) announce(t("salon.room.announce", { nom: nom(b.siege), texte: b.texte }));
      const visible = document.visibilityState === "visible";
      if (!ouverture && (!enBas || !visible)) {
        if (nonLus === 0) {
          separateur = nouveaux[0]!.cle;
          comptes = [];
        }
        comptes.push(...nouveaux.map((b) => b.cle));
        nonLus += nouveaux.length;
      }
      // Mention de notre pseudonyme : le son passe même en silencieux (décision n° 25).
      const mention = nouveaux.some((b) => conv.mentionneMoi(b));
      if (doitSonner({ n: nouveaux.length, silence: vue.silence, maintenant: tps, dernier: dernierSon, visible, enBas, mention })) {
        dernierSon = tps;
        jouer();
      }
      void tick().then(() => aller());
    });
  });
  // Titre de l'onglet : « (3) Salon · Shhgone » (un nombre, aucun contenu ; spec §39.5).
  $effect(() => {
    const n = nonLus;
    void lang;
    document.title = (n > 0 ? `(${n}) ` : "") + routeTitle("salon");
  });

  // --- Affichage ---------------------------------------------------------------------------------------

  // Fil mis en page : jour, séries d'un même auteur, albums, « Nouveaux messages ».
  const rangsFil = $derived(rangs(elements, albums, (b) => `${b.moi}:${b.siege}:${nomDe(b)}`, separateur));
  /**
   * Nombre affiché sur le séparateur (« 12 messages non lus », comme une messagerie) : messages
   * d'autres qui attendaient (`comptes`). Il ne baisse pas pendant la lecture, et un message lu
   * dès son arrivée n'y entre pas.
   */
  const nbSeparateur = $derived(elements.filter((e) => e.k === "bulle" && !e.retire && comptes.includes(e.cle)).length);
  function jour(ms: number): string {
    const s = sorteJour(ms, maintenant);
    if (s === "today" || s === "yesterday") return t(`salon.room.jour.${s}`);
    return new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long", ...(s === "annee" ? { year: "numeric" } : {}) }).format(ms);
  }
  function coche(b: Bulle): string {
    if (vuPartiel(b)) return t("salon.room.tick.vupar", { n: b.vus.length, total: b.attendus.length });
    return t(`salon.room.tick.${conv.coche(b)}`);
  }
  /** Groupe : vu par une partie seulement des participants attendus (« Vu par 1 / 3 »). */
  function vuPartiel(b: Bulle): boolean {
    const c = conv.coche(b);
    return (c === "recu" || c === "envoye") && b.attendus.length > 1 && b.vus.length > 0;
  }
  /** Décompte court d'un message éphémère (« 42 s », « 4 min »), ou null hors décompte. */
  function decompte(b: Bulle): { court: string; long: string; resteMs: number; part: number } | null {
    if (b.regle === 0 || b.retire) return null;
    const ef = S.effacement(b, maintenant);
    if (ef.etat !== "rebours") return null;
    // Compte local fini, le serveur n'a pas encore effacé (un lecteur attendu n'a pas lu) : on le
    // dit à l'écran, chez tous (CONV-12, spec v3 §5), au lieu de laisser le minuteur disparaître.
    if (ef.finMs <= maintenant) return { court: t("salon.room.attente.lecture"), long: t("salon.room.attente.lecture"), resteMs: 0, part: 0 };
    const resteMs = resteRebours(ef.finMs, maintenant, b.regle as 1 | 2 | 3);
    const d = formatDuration(resteMs / 1000, lang);
    return { court: d, long: t("salon.room.rebours", { duree: d }), resteMs, part: resteMs / DELAIS_MS[b.regle as 1 | 2 | 3] };
  }
  /** Couleur du fil de temps (choix du propriétaire, 12 décembre) : vert, puis orange, puis rouge. */
  const teinteFil = (part: number) => (part > 0.4 ? "ok" : part > 0.15 ? "bientot" : "fin");
  /**
   * Message effacé (règle du salon) qui quitte le fil : il se défait en trame de points qui
   * dérive vers le haut, comme l'effet « efface » du site (ui/DestroyedArt.svelte), avec un fondu.
   * Transform, opacité et masque seulement ; mouvement réduit : il part sans animation.
   */
  function dissoudre(_n: HTMLElement) {
    if (reducedMotion()) return { duration: 0 };
    return {
      duration: 900,
      css: (x: number) => {
        const p = 1 - x;
        const r = 4.4 * (1 - p * p);
        const m = `radial-gradient(circle, #000 ${r.toFixed(2)}px, transparent ${(r + 0.6).toFixed(2)}px) 0 0 / 6px 6px`;
        return `opacity:${Math.min(1, x * 1.6).toFixed(3)};transform:translate(${(p * 6).toFixed(2)}px,${(-p * 10).toFixed(2)}px);-webkit-mask:${m};mask:${m}`;
      },
    };
  }
  /** Citation d'une réponse ; `cle` : le message cité est encore dans le fil (citation cliquable). */
  function cite(b: Bulle): { nom: string; texte: string; cle?: string; vignette?: string } | null {
    if (!b.cite) return null;
    const o = conv.bulle(b.cite);
    if (!o || o.retire) return { nom: "", texte: t("salon.room.quote.gone") };
    // Réponse à une pièce (SM-21) : sa sorte et son nom, avec la vignette déjà en mémoire.
    if (o.piece) return { nom: nomDe(o), texte: `${t(`salon.cite.${o.piece.sorte}`)} · ${nomPiece(o)}`, cle: o.cle, vignette: o.piece.sorte === "image" ? S.pieces.urls[o.cle] : undefined };
    return { nom: nomDe(o), texte: o.texte, cle: o.cle };
  }
  function ligne(e: Extract<Element, { k: "sys" }>): string {
    if (e.quoi === "pseudo") return t("salon.room.sys.pseudo", { avant: e.avant, apres: e.apres });
    if (e.quoi === "createur") return t("salon.room.sys.createur");
    if (e.quoi === "fermeture") return t("salon.fin.alerte", { n: e.minutes });
    if (e.quoi === "regle") return t("salon.room.sys.regle", { nom: nomDe(e), regle: t(`salon.regle.${e.regle as 1 | 2 | 3}`) });
    if (e.quoi === "historique") return t(e.sorte === "arrivee" ? "salon.room.sys.historique.arrivee" : "salon.room.sys.historique.retour");
    if (e.quoi === "expires") return e.n === null ? t("salon.room.sys.expiresInconnu") : t("salon.room.sys.expires", { n: e.n });
    if (e.quoi === "nom") return t("salon.room.sys.nom", { nom: nomDe(e), titre: e.nom });
    if (e.quoi === "appel") {
      const cle = e.sorte === "lance" && e.siege === conv.moi ? "salon.room.sys.appel.lance.moi" : (`salon.room.sys.appel.${e.sorte}` as const);
      const texte = e.sorte === "fin" ? t(cle, { duree: formatDuration(e.dureeS ?? 0, lang, { precise: true }) }) : t(cle, { nom: nomDe(e) });
      return e.video ? t("salon.room.sys.appel.video", { texte }) : texte;
    }
    return t(`salon.room.sys.${e.quoi}`, { nom: nomDe(e) });
  }
  // Messages système (9 décembre, §3) : une icône par sorte ; l'appel manqué et la fin proche en alerte.
  function iconeSys(e: Extract<Element, { k: "sys" }>): typeof Phone {
    switch (e.quoi) {
      case "arrivee":
      case "retour":
        return UserPlus;
      case "depart":
        return LogOut;
      case "exclusion":
        return UserX;
      case "regle":
        return Timer;
      case "invitation":
      case "renouvellement":
        return KeyRound;
      case "fermeture":
        return Hourglass;
      case "historique":
        return Lock;
      case "expires":
        return Clock;
      case "nom":
      case "pseudo":
        return Pencil;
      case "appel":
        return e.sorte === "manque" || e.sorte === "refuse" ? PhoneOff : e.video ? Video : Phone;
      default:
        return ShieldCheck;
    }
  }
  const alerteSys = (e: Extract<Element, { k: "sys" }>) => e.quoi === "fermeture" || (e.quoi === "appel" && e.sorte === "manque");
  // SALON-ACCES-11 (6 décembre, proposition B) : un seul message à la fois ; hors du groupe, le
  // bandeau « En attente d'un participant en ligne » le dit déjà (pas de « départ d'un participant »).
  // « après le départ d'un participant » seulement si un départ ou une exclusion a vraiment été reçu.
  const attente = $derived(vue.attenteDepuis === null || vue.attenteRaison === "groupe" || (!vue.dansLeGroupe && !vue.createur) ? "" : maintenant - vue.attenteDepuis > 30_000 ? t("salon.room.wait.long") : maintenant - vue.attenteDepuis > 2_000 ? t(vue.attenteRaison === "retrait" ? "salon.room.wait.short" : "salon.room.wait.cles") : "");
  // Menu d'un message (2 décembre) : un seul ouvert ; il se ferme à un appui hors de lui (autre
  // bulle, fil, saisie ; pas dans une feuille ouverte depuis lui : « Retirer pour tous » sur
  // téléphone), à Échap (ci-dessous), quand on fait défiler le fil (molette, doigt, clavier ;
  // pas le défilement que le fil fait de lui-même quand le menu l'agrandit) et après une action.
  $effect(() => {
    if (menu === null) return;
    const dehors = (ev: Event) => {
      const c = ev.target;
      if (!(c instanceof Element)) return;
      if (c.closest("[data-menu-msg], [data-plus], dialog, [role='dialog']")) return;
      menu = null;
    };
    const defilement = (ev: Event) => {
      if (ev instanceof KeyboardEvent && !/^(PageUp|PageDown|ArrowUp|ArrowDown|Home|End| )$/.test(ev.key)) return;
      if (ev instanceof KeyboardEvent && ev.target instanceof Element && ev.target.closest("input, textarea, [data-menu-msg]")) return;
      menu = null;
    };
    const zone = zoneFil;
    document.addEventListener("pointerdown", dehors, true);
    zone?.addEventListener("wheel", defilement, { passive: true });
    zone?.addEventListener("touchmove", defilement, { passive: true });
    zone?.addEventListener("keydown", defilement);
    return () => {
      document.removeEventListener("pointerdown", dehors, true);
      zone?.removeEventListener("wheel", defilement);
      zone?.removeEventListener("touchmove", defilement);
      zone?.removeEventListener("keydown", defilement);
    };
  });
  /** Échap, où que soit le focus dans le salon : ferme le sélecteur d'émojis ou le menu d'un message. */
  function echappe(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (emojis) {
      emojis = false;
      saisie?.focus();
    } else if (menu !== null) {
      // TRANS-13 : le focus revient au « ⋮ » qui a ouvert le menu (jamais perdu sur la page).
      const c = menu;
      menu = null;
      rendreFocus(c);
    }
  }
  /** Focus rendu au « ⋮ » d'un message (menu fermé), s'il est encore là. */
  function rendreFocus(cle: string | null): void {
    if (cle === null) return;
    void tick().then(() => document.querySelector<HTMLButtonElement>(`[id="m-${cle}"] [data-plus]`)?.focus());
  }

  // --- Fil au clavier (CONV-15) : un seul arrêt de tabulation pour les « ⋮ » des messages ;
  // flèches haut et bas d'un message à l'autre, Début et Fin, Entrée (ou la touche Menu) ouvre
  // les actions. Par défaut, le dernier message.
  let actif = $state<string | null>(null);
  const plusDuFil = (): HTMLButtonElement[] => [...(listeFil?.querySelectorAll<HTMLButtonElement>("[data-plus]") ?? [])];
  const actifReel = $derived.by(() => {
    const cles = rangsFil.flatMap((r) => (r.k === "msg" ? [r.e] : r.k === "album" ? r.items : [])).filter((b) => !b.retire && b.id !== null).map((b) => b.cle);
    return actif !== null && cles.includes(actif) ? actif : (cles.at(-1) ?? null);
  });
  function naviguer(ev: KeyboardEvent, b: Bulle): void {
    const l = plusDuFil();
    const i = l.findIndex((x) => x === ev.currentTarget);
    let j = -1;
    if (ev.key === "ArrowUp") j = i - 1;
    else if (ev.key === "ArrowDown") j = i + 1;
    else if (ev.key === "Home") j = 0;
    else if (ev.key === "End") j = l.length - 1;
    else if (ev.key === "ContextMenu") {
      ev.preventDefault();
      menu = b.cle;
      return;
    } else return;
    ev.preventDefault();
    const cible = l[Math.max(0, Math.min(l.length - 1, j))];
    if (!cible) return;
    actif = cible.closest<HTMLElement>("li[id^='m-']")?.id.slice(2) ?? actif;
    menu = null;
    cible.focus();
    cible.closest("li")?.scrollIntoView({ block: "nearest" });
  }
  /** Nom du « ⋮ » : auteur, heure et début du message (CONV-15). */
  function nomActions(b: Bulle): string {
    const brut = b.piece ? nomPiece(b) : b.texte;
    const extrait = [...brut.replace(/\s+/g, " ").trim()].slice(0, 40).join("") + ([...brut].length > 40 ? "…" : "");
    const heure = formatClock(b.heureMs, lang);
    return b.moi ? t("salon.room.actions.moi", { heure, extrait }) : t("salon.room.actions.de", { nom: nomDe(b), heure, extrait });
  }

  // --- Réagir avec n'importe quel émoji (CONV-9) : « + » ouvre le sélecteur dans le menu. ---
  /** Réaction déjà choisie par nous sur ce message (une par personne), surlignée dans la barre. */
  function maReaction(b: Bulle): string | null {
    return b.reactions.find((r) => r.sieges.includes(conv.moi))?.emoji ?? null;
  }

  // --- Citation cliquable (CONV-14) : mène au message cité, surligné 1 s. ---
  let eclaire = $state<string | null>(null);
  let eclaireFin: ReturnType<typeof setTimeout> | undefined;
  function allerA(cle: string): void {
    const el = document.getElementById(`m-${cle}`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    clearTimeout(eclaireFin);
    eclaire = cle;
    eclaireFin = setTimeout(() => (eclaire = null), 1200);
    el.querySelector<HTMLButtonElement>("[data-plus]")?.focus({ preventScroll: true });
  }
  $effect(() => () => clearTimeout(eclaireFin));
</script>

<svelte:window onkeydown={echappe} />

<!-- Un message (bulle, rangée d'actions, réactions, menu). `album` : case d'un album de photos. -->

{#snippet message(e: Bulle, premier: boolean, dernier: boolean, album: boolean)}
  {@const dc = decompte(e)}
  {@const media = !e.retire && e.piece !== null && (e.piece.sorte === "image" || e.piece.sorte === "video")}
  <!-- Mention de notre pseudonyme (décision n° 25) : bulle mise en évidence chez nous seulement. -->
  {@const mentionne = !e.moi && conv.mentionneMoi(e)}
  <li class={["msg", { moi: e.moi, premier, dernier, album, leve: menu === e.cle, eclaire: eclaire === e.cle }, `c${conv.couleurDe(e)}`]} id="m-{e.cle}"data-id={e.id ?? undefined} use:surveiller={e} use:appuiLong={e} out:dissoudre>
    {#if !e.moi && !album}
      <!-- Photo de l'auteur : au pied de la série, sur son dernier message (décorative, le nom est dans la bulle). -->
      <span class="gout" aria-hidden="true">{#if dernier}<Avatar siege={e.siege} nom={nomDe(e)} taille={32} photo={!e.fige} />{/if}</span>
    {/if}
    <div class="contenu">
      <div class="rang">
        <div class={["bulle", { media, mentionne }]}>
          <!-- Temps avant effacement (choix du propriétaire, 12 décembre) : un fil au pied de la bulle
               qui se resserre vers le centre, vert puis orange puis rouge ; le texte reste net
               jusqu'au bout, la bulle se dissout à l'effacement (out:dissoudre). -->
          {#if dc}<span class={["fil-temps", teinteFil(dc.part)]} style:--part={dc.part} aria-hidden="true" data-decompte></span><span class="sr-only">{dc.long}</span>{/if}
          {#if !e.moi && premier && !album}
            <!-- Haut de la bulle : l'auteur seul (5 décembre : le temps avant effacement est passé
                 dans la ligne de l'heure, comme la vitrine et les messageries ; une ligne de moins). -->
            <div class="haut-bulle"><span class="auteur">{nomDe(e)}</span></div>
          {/if}
          <!-- TRANS-14 : nos messages ont aussi un auteur pour les lecteurs d'écran. -->
          {#if e.moi}<span class="sr-only">{t("salon.room.vous")}</span>{/if}
          {#if mentionne}<span class="sr-only">{t("salon.room.mention")}</span>{/if}
          {#if e.retire}
            <p class="retire">{t("salon.room.retracted")}</p>
          {:else}
            {@const q = cite(e)}
            {#if q?.cle}
              <!-- CONV-14 : la citation mène au message cité (surligné un instant). -->
              <button type="button" class="cite" onclick={() => allerA(q.cle!)}><span class="sr-only">{t("salon.room.quote.voir")}</span>{#if q.vignette}<img class="qv" src={q.vignette} alt="" />{/if}<span class="qn">{q.nom}</span> <bdi>{q.texte}</bdi></button>
            {:else if q}<blockquote class="cite">{#if q.vignette}<img class="qv" src={q.vignette} alt="" />{/if}<span class="qn">{q.nom}</span> <bdi>{q.texte}</bdi></blockquote>{/if}
            {#if e.piece}
              <Piece b={e} {album} />
            {:else}
              <p class="texte"><bdi
                  >{#each morceaux(e.texte) as m, i (i)}{#if m.lien}<a href={m.t} dir="ltr" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">{m.t}</a>{:else if m.mention}{@const s = conv.siegeMentionne(m.t.slice(1))}<span class={["mention", { moi: s === conv.moi }]}>{m.t}</span>{:else}{m.t}{/if}{/each}</bdi
                ></p>
            {/if}
          {/if}
          {#if e.etat === "echec" && e.echec}<p class="err" role="status">{echec(e.echec)}</p>
            {#if e.echec === "trop_grand" && !e.piece && e.texte}<Button variant="secondary" dense onpress={() => enFichier(e.texte)}>{t("salon.room.toolong.txt")}</Button>{/if}{/if}
          <!-- Bas de la bulle, à droite : « modifié », heure, puis accusés (nos messages). -->
          <p class="meta">
            {#if e.modifie && !e.retire}<span class="modifie">{t("salon.room.edited")}</span>{/if}
            {#if dc?.resteMs === 0}<span class="attente-lecture">{dc.court}</span>{/if}
            <time>{formatClock(e.heureMs, lang)}</time>
            {#if e.moi}
              {@const c = conv.coche(e)}
              <span class={["coche", c, { partiel: vuPartiel(e) }]}>
                {#if c === "attente"}<Clock size={13} strokeWidth={2} aria-hidden="true" />
                {:else if c === "echec"}<TriangleAlert size={13} strokeWidth={2} aria-hidden="true" />
                {:else}
                  <svg class="tic" viewBox="0 0 18 12" width="18" height="12" aria-hidden="true" focusable="false">
                    {#if c === "envoye" && !vuPartiel(e)}<path d="M3.5 6.6l2.9 2.9L13 2.9" />{:else}<path d="M1 6.6l2.9 2.9L10.5 2.9" /><path d="M7.6 9.2l.3.3L14.5 2.9" />{/if}
                  </svg>
                {/if}
                {#if vuPartiel(e)}<span aria-hidden="true">{e.vus.length}/{e.attendus.length}</span>{/if}
                <span class={c === "echec" ? "" : "sr-only"}>{coche(e)}</span>
              </span>
            {/if}
          </p>
        </div>
        {#if !e.retire && e.id}
          <!-- « ⋮ » : à droite de la bulle, pour tous les messages (9 décembre, G) ; la bulle se décale. -->
          <!-- CONV-15 : un seul arrêt de tabulation pour tout le fil (flèches haut et bas). -->
          <button
            type="button"
            class="plus"
            data-plus
            tabindex={actifReel === e.cle ? 0 : -1}
            aria-label={nomActions(e)}
            aria-expanded={menu === e.cle}
            onfocus={() => (actif = e.cle)}
            onkeydown={(ev) => naviguer(ev, e)}
            onclick={() => {
              actif = e.cle;
              menu = menu === e.cle ? null : e.cle;
            }}><EllipsisVertical size={18} aria-hidden="true" /></button
          >
        {/if}
      </div>
      {#if e.reactions.length > 0}
        <ul class="reactions">
          {#each e.reactions as r (r.emoji)}
            <li><button type="button" class={{ mien: r.sieges.includes(conv.moi) }} aria-label="{r.emoji} {r.sieges.length} — {r.sieges.map(nom).join(', ')}" onclick={() => reagir(e, r.emoji)}>{r.emoji} {r.sieges.length}</button></li>
          {/each}
        </ul>
      {/if}
      {#if !e.retire && e.id && menu === e.cle}
        <MenuMessage
          bulle={() => document.querySelector<HTMLElement>(`[id="m-${e.cle}"] .bulle`)}
          moi={e.moi}
          titre={nomActions(e)}
          rapides={QUICK}
          mienne={maReaction(e)}
          onreagir={(x) => reagir(e, x)}
          actions={actionsDe(e)}
          onfermer={fermerMenu}
        />
      {/if}
    </div>
  </li>
{/snippet}

<!-- L'écran du salon, comme une application de messagerie : en-tête, participants (colonne sur
     grand écran, ligne ailleurs), fil qui défile seul, saisie collée en bas. -->
<div bind:this={salon} class="salon" data-salon>
  <header class="tete">
    <div class="ident">
      {#if messagerie.active}
        <!-- Écran de messagerie (conception du 9 décembre, §1) : ‹ revient à la liste des salons, sans
             question et sans quitter le salon (J2) ; sur ordinateur, la liste est déjà à gauche. -->
        <button type="button" class="retour" aria-label={t("salon.retour.liste")} onclick={versLaListe} data-salon-retour><ChevronLeft size={24} strokeWidth={2} aria-hidden="true" /></button>
      {:else}
        <!-- Invité sans compte : « Retour au site » (Accueil, Salons, Partages, Paramètres). -->
        <SortieSite />
      {/if}
      <!-- En-tête façon messagerie (9 décembre, H2) : pastille et nom, puis « N en ligne » ou « Lina écrit… ». -->
      <span class={["pastille-salon", `c${teinteSalon(salonOuvert.id)}`]} aria-hidden="true">{initialeSalon}{#if partSalon !== null}<Anneau part={partSalon} rayon={35} />{/if}</span>
      <div class="titre">
        <!-- Nom du salon (D42-69) : chiffré dans le groupe MLS ; le créateur le change dans les Paramètres. -->
        <NomSalon />
        <!-- Sous le nom (lot 4, 12 décembre) : qui est en ligne (les pseudos s'ils sont peu nombreux,
             sinon leur nombre), puis le temps qui reste avant l'effacement du salon. -->
        <p class="etat" data-salon-etat>
          {#if connecte && pastillesEnLigne.length > 0 && ecrivent.length === 0}
            <span class="en-ligne" aria-hidden="true" data-en-ligne>
              {#each pastillesEnLigne as m (m.s)}<span class={`pa c${m.couleur}`} title={m.nom}><Avatar siege={m.s} nom={m.nom} taille={20} /></span>{/each}
            </span>
          {/if}
          {#if !connecte}
            <span class="hors" data-hors-ligne>{t(vue.connexion === "coupe" ? "salon.room.horsligne" : "salon.room.connexion")}</span>
          {:else if ecrivent.length > 0}
            <span class="ecrit" data-etat-ecrit>{texteEcrivent}</span>
          {:else}
            <span class="qui-en-ligne" data-en-ligne-texte>{texteEnLigne}</span>
            <!-- Téléphone : les pastilles disent qui ; le texte se réduit. -->
            <span class="qui-court" aria-hidden="true">{texteEnLigneCourt}</span>
          {/if}
          <!-- Son coupé (CONV-8) : jusqu'à quand, et un toucher le réactive. -->
          {#if silencieux}<span class="sep" aria-hidden="true">·</span><button type="button" class="muet" title={texteSilence} aria-label={vue.silence === SILENCE_TOUJOURS ? t("salon.son.reactiver.toujours") : t("salon.son.reactiver.jusqua", { heure: formatClock(vue.silence, lang) })} onclick={() => S.silencieux(null)}><BellOff size={12} strokeWidth={2} aria-hidden="true" />{#if vue.silence !== SILENCE_TOUJOURS}<span class="jusqua" aria-hidden="true">{formatClock(vue.silence, lang)}</span>{/if}</button>{/if}
          <!-- Temps qui reste avant l'effacement du salon, sur la même ligne (refonte du 13 décembre :
               en-tête sur deux lignes, comme la maquette validée). -->
          <!-- 13 décembre : à l'écran, l'anneau autour de la pastille dit le temps ; le texte reste pour les lecteurs d'écran. --><span class="sr-only" data-salon-echeance><span>{t("salon.room.fin", { duree: formatDuration(reste, lang, { precise: reste < 300, jours: true }) })}</span></span>
        </p>
      </div>
    </div>
    <div class="boutons">
      {#if etatAppel === "aucun" && vue.appels}
        <!-- Lancer un appel (D42-66) : gratuit 2 min, sans limite avec un pass Plus ou Pro. Pendant
             l'attente des appels gratuits (30 min), sans pass, les boutons sont inactifs et le
             décompte est dit sous l'en-tête (Appel.svelte) ; inactifs par aria-disabled : touchés,
             ils disent pourquoi (APPELS-5, MOBILE-19). Serveur sans relais d'appel : aucun bouton
             (audit visuel B6). Icônes simples (maquette du 13 décembre) : l'appel vocal puis la
             vidéo dans le balisage, la vidéo d'abord à l'écran (.appels en row-reverse) ; puis
             fichiers et ⋮. -->
        <div class="appels" role="group" aria-label={t("salon.appel.groupe")} data-appels>
          <button type="button" class="ic" aria-label={t("salon.appel.audio")} aria-disabled={attenteAppel > 0 ? "true" : undefined} aria-describedby={attenteAppel > 0 ? "appel-attente" : undefined} onclick={() => appeler(false)}><Phone size={20} aria-hidden="true" /></button>
          <button type="button" class="ic video" aria-label={t("salon.appel.video")} aria-disabled={attenteAppel > 0 ? "true" : undefined} aria-describedby={attenteAppel > 0 ? "appel-attente" : undefined} onclick={() => appeler(true)}><Video size={20} aria-hidden="true" /></button>
          {#if avisAppel}<p class="avis-appel" aria-hidden="true" data-appels-avis>{avisAppel}</p>{/if}
        </div>
      {/if}
      <!-- Fichiers du salon (lot 4) : seul dans sa bulle, à droite des appels. -->
      <button type="button" class="ic bulle-fichiers" aria-label={t("salon.files.title")} aria-haspopup="dialog" onclick={() => (fichiers = true)} data-salon-fichiers><Folder size={20} aria-hidden="true" /></button>
      <!-- Dans .salon : les couleurs des participants (--p0…) y sont définies. -->
      <ChoixAppel bind:open={choixAppel} sieges={enLigneAutres} onchoix={(pour) => void S.lancerAppel(videoAppel, pour)} />
      <!-- ⋮ du salon (lot 4, 12 décembre) : Inviter (créateur), Mettre en sourdine, Paramètres du salon (ou Membres), Vérifier le chiffrement, par ordre alphabétique ;
           puis « Quitter le salon » (membre), en rouge, après un trait. -->
      <div class="opts" bind:this={boiteOptions}>
        <button type="button" class="ic" aria-label={t("salon.options")} aria-expanded={options} aria-controls="salon-options" onclick={() => (options = !options)} data-salon-options><EllipsisVertical size={20} aria-hidden="true" /></button>
        <ul class="opts-l" id="salon-options" hidden={!options} aria-label={t("salon.options")}>
          {#each entreesOptions as o (o.id)}
            {#if o.id === "inviter"}
              <li><button type="button" aria-haspopup="dialog" onclick={() => option(() => (inviter = true))} data-opt-inviter><UserPlus size={18} aria-hidden="true" />{o.lib}</button></li>
            {:else if o.id === "sourdine"}
              <li><button type="button" aria-haspopup={silencieux ? undefined : "dialog"} onclick={() => option(() => (silencieux ? S.silencieux(null) : (choixSilence = true)))} data-opt-notif={silencieux ? "reactiver" : "couper"}>{#if silencieux}<Bell size={18} aria-hidden="true" />{:else}<BellOff size={18} aria-hidden="true" />{/if}{o.lib}</button></li>
            {:else if o.id === "fichiers"}
              <li><button type="button" aria-haspopup="dialog" onclick={() => option(() => (fichiers = true))} data-opt-fichiers><Folder size={18} aria-hidden="true" />{o.lib}</button></li>
            {:else if o.id === "video"}
              <li><button type="button" aria-disabled={attenteAppel > 0 ? "true" : undefined} aria-describedby={attenteAppel > 0 ? "appel-attente" : undefined} onclick={() => option(() => appeler(true))} data-opt-video><Video size={18} aria-hidden="true" />{o.lib}</button></li>
            {:else if o.id === "chiffre"}
              <li><button type="button" aria-haspopup="dialog" onclick={() => option(() => (chiffrement = true))} data-opt-chiffre><ShieldCheck size={18} aria-hidden="true" />{o.lib}</button></li>
            {:else}
              <li><button type="button" aria-haspopup="dialog" aria-controls="salon-params" onclick={() => option(() => (params = true))} data-opt-params><SlidersHorizontal size={18} aria-hidden="true" />{o.lib}</button></li>
            {/if}
          {/each}
          <!-- « Détruire le salon » : dans les Paramètres seulement (lot 4, 12 décembre). -->
          {#if !vue.createur}
            <li class="sep" role="separator"></li>
            <!-- Signaler (2 décembre) : jamais pour le créateur ; la feuille dit qu'on quitte le salon
                 en signalant (une voix par place : le jeton est oublié aussitôt, §39.5). -->
            <li><button type="button" class="danger" aria-haspopup="dialog" onclick={() => option(() => (signalement = true))} data-opt-signaler><Flag size={18} aria-hidden="true" />{t("salon.report.open")}</button></li>
            <li><button type="button" class="danger" aria-haspopup="dialog" onclick={() => option(() => (confirmerQuitter = true))} data-opt-quitter><LogOut size={18} aria-hidden="true" />{t("salon.room.quit")}</button></li>
          {/if}
        </ul>
      </div>
    </div>
  </header>

  <section class="conv" aria-label={t("salon.room.label")} ondragover={(e) => e.dataTransfer?.types.includes("Files") && e.preventDefault()} ondrop={deposer}>
    <!-- Au-dessus du fil : appel, bandeaux, choix du silencieux, sélection. -->
    <div class="hauts">
      {#if vue.appels}<Appel />{/if}
      {#if vue.connexion === "coupe"}<p class="bandeau" role="status">{t("salon.room.reconnect")}</p>{/if}
      {#if !vue.dansLeGroupe && !vue.createur}<p class="bandeau" role="status">{t("salon.room.waitgroup")}{#if vue.connexion === "ouvert" && enLigneAutres.length === 0}{" "}{t("salon.room.waitgroup.personne")}{/if}</p>{/if}
      {#each fantomes as f (f.siege)}<p class="bandeau alerte" role="alert">{t("salon.room.fantome", { nom: f.pseudo ?? t("salon.room.participant", { n: f.numero }) })}</p>{/each}
    </div>

    <div class="zone-fil">
      <div class="defile" role="log" aria-live="off" bind:this={zoneFil} onscroll={defile}>
        <!-- Salon tout juste créé : « Invitez » en tête du fil (la page « Salon prêt » a disparu). -->
        {#if carteInvitez}<Invitez onfermer={() => (invitezMasquee = true)} />{/if}
        <ol class={["fil", { "sous-invitez": carteInvitez }]} bind:this={listeFil}>
          {#each rangsFil as r (r.cle)}
            {#if r.k === "jour"}
              <li class="jour"><span>{jour(r.ms)}</span></li>
            {:else if r.k === "nouveaux"}
              <li class="sys nouveaux" data-nouveaux><span>{nbSeparateur > 0 ? t("salon.room.nonlus", { n: nbSeparateur }) : t("salon.room.nouveaux")}</span></li>
            {:else if r.k === "sys"}
              {@const Ic = iconeSys(r.e)}
              <li class={["sys", { alerte: alerteSys(r.e) }]} data-sys={r.e.quoi === "appel" ? `appel-${r.e.sorte}` : r.e.quoi}><span><Ic size={13} strokeWidth={2} aria-hidden="true" />{ligne(r.e)}</span></li>
            {:else if r.k === "msg"}
              {@render message(r.e, r.premier, r.dernier, false)}
            {:else}
              {@const a = r.items[0]!}
              <!-- Album (v3 §14.3) : chaque photo reste un message à part (accusés, réactions, retrait). -->
              <li class={["albums", { moi: a.moi, premier: r.premier, dernier: r.dernier }, `c${conv.couleurDe(a)}`]}>
                {#if !a.moi}<span class="gout" aria-hidden="true">{#if r.dernier}<Avatar siege={a.siege} nom={nomDe(a)} taille={32} photo={!a.fige} />{/if}</span>{/if}
                <div class="contenu">
                  {#if !a.moi && r.premier}<span class="auteur">{nomDe(a)}</span>{/if}
                  <!-- 4 cases au plus (2 × 2) ; les suivantes restent dans la page (lecteurs d'écran,
                       accusés « vu ») mais cachées, « +N » sur la 4ᵉ ; la visionneuse les fait défiler. -->
                  <ol class={["photos", { trop: r.items.length > ALBUM_CASES }]} data-n={r.items.length === 3 ? 3 : 2}>
                    {#each r.items as p (p.cle)}{@render message(p, false, false, true)}{/each}
                    {#if r.items.length > ALBUM_CASES}<li class="plus-n" aria-hidden="true">+{r.items.length - ALBUM_CASES}</li>{/if}
                  </ol>
                  {#if a.moi}
                    {@const ac = accusesAlbum(r.items)}
                    {#if ac.ouverts > 0 || ac.telecharges > 0}
                      <!-- Accusés de l'album en une ligne sous la grille (SM-10). -->
                      <p class="accuses-album">
                        {#if ac.ouverts > 0}<span>{ac.total > 1 ? t("salon.piece.ouvert.par", { n: ac.ouverts, total: ac.total }) : t("salon.piece.ouvert")}</span>{/if}
                        {#if ac.telecharges > 0}<span>{ac.total > 1 ? t("salon.piece.telecharge.par", { n: ac.telecharges, total: ac.total }) : t("salon.piece.telecharge")}</span>{/if}
                      </p>
                    {/if}
                  {/if}
                </div>
              </li>
            {/if}
          {/each}
        </ol>
        <!-- « Noé écrit… » : sous le dernier message, DANS le fil (CONV-10 : il ne recouvre plus
             la dernière bulle), sur une place réservée (rien ne bouge quand il apparaît). À
             plusieurs, une seule ligne : « Noé, Inès sont en train d'écrire… » (trois noms au
             plus, puis « et N autres »). -->
        <!-- Lot 4 (12 décembre) : pastilles, pseudo en gras, puis l'action (écrit, enregistre un vocal,
             envoie un fichier) et trois points qui battent. -->
        <div class="ecrivent" aria-live="polite" data-ecrivent>
          {#if ecrivent.length > 0}
            {@const premier = ecrivent[0]!}
            <p class="activite" data-activite={ecrivent.length === 1 ? conv.activite(premier) : "texte"}>
              <span class="pastilles" aria-hidden="true">{#each ecrivent.slice(0, 3) as s (s)}<span class={`pa c${conv.couleur(s)}`}><Avatar siege={s} nom={nom(s)} taille={30} /></span>{/each}</span>
              <!-- Maquette du 13 décembre : trois points dans une bulle, à la place du prochain message ;
                   le nom est déjà dans l'en-tête, la phrase reste pour les lecteurs d'écran. -->
              <span class="sr-only">{texteEcrivent}</span>
              <!-- 13 décembre : un vocal en cours d'enregistrement a son propre signe (point rouge qui
                   pulse et petite onde vivante) ; écrire et envoyer un fichier gardent les trois points. -->
              {#if ecrivent.length === 1 && conv.activite(premier) === "vocal"}
                <span class="bulle-points vocal" aria-hidden="true"><span class="rec"></span><span class="onde">{#each [0.35, 0.7, 1, 0.55, 0.85, 0.45, 0.3] as h, i (i)}<i style:--i={i} style:--h={h}></i>{/each}</span></span>
              {:else}
                <span class="bulle-points" aria-hidden="true"><span class="points"><i></i><i></i><i></i></span></span>
              {/if}
            </p>
          {/if}
        </div>
      </div>
      {#if nonLus > 0 && !enBas}
        <button type="button" class="bas" aria-label={`${t("salon.room.unread", { n: nonLus })} · ${t("salon.room.down")}`} onclick={() => {
            finOuverture();
            aller(true);
          }}><ArrowDown size={16} strokeWidth={2} aria-hidden="true" /><span>{t("salon.room.unread", { n: nonLus })}</span></button>
      {/if}
    </div>

    <div class="saisie">
      {#if secondesFin !== null}
        <p class="fin-proche" data-alerte-fin="rebours">{t("salon.fin.rebours", { n: secondesFin })}</p>
      {:else if vue.alerteFin !== null && etatAppel === "dans"}
        <p class="fin-proche" data-alerte-fin="minutes">{t("salon.fin.alerte", { n: vue.alerteFin })}</p>
      {/if}
      {#if attente}<p class="note" role="status">{attente}</p>{/if}
      {#if S.pieces.tropGros.length > 0}
        <!-- Fichiers refusés pour leur taille, nommés (SM-23). -->
        <div class="contexte" role="status">
          <span class="err">{t("salon.piece.err.trop_gros.noms", { n: S.pieces.tropGros.length })} {#each S.pieces.tropGros as n, i (i)}{#if i > 0}, {/if}<bdi>{n}</bdi>{/each}.</span>
          <button type="button" aria-label={t("common.close")} onclick={S.fermerTropGros}><X size={18} aria-hidden="true" /></button>
        </div>
      {/if}
      {#if S.envois.reessayables() > 1}
        <!-- Plusieurs pièces en échec : « Tout réessayer » (SM-4). -->
        <div class="contexte" role="status">
          <span>{t("salon.piece.echecs", { n: S.envois.reessayables() })}</span>
          <Button variant="secondary" dense onpress={S.toutReessayer}>{t("salon.piece.reessayer.tout")}</Button>
        </div>
      {/if}
      {#if S.pieces.aConfirmer.length > 0}
        <div class="confirmer" role="group" aria-label={t("salon.piece.nonnettoye", { n: S.pieces.aConfirmer.length })}>
          <p class="note">{t("salon.piece.nonnettoye", { n: S.pieces.aConfirmer.length })}{#if S.pieces.partis > 0} {t("salon.piece.partis", { n: S.pieces.partis })}{/if}</p>
          <ul>{#each S.pieces.aConfirmer as f, i (i)}<li><bdi>{f.name}</bdi></li>{/each}</ul>
          <div class="choix">
            <Button variant="secondary" dense onpress={() => S.confirmerTelQuel(true)}>{t("salon.piece.telquel", { n: S.pieces.aConfirmer.length })}</Button>
            <Button variant="ghost" dense onpress={() => S.confirmerTelQuel(false)}>{t("salon.piece.annuler")}</Button>
          </div>
        </div>
      {/if}
      {#if vue.gestionCollee}
        <div class="confirmer" id="salon-colle" tabindex="-1" role="group" aria-label={t("salon.colle.titre")}>
          {#if vue.gestionCollee === "proposee"}
            <p class="note">{t("salon.colle.proposee")}</p>
            <p class="note">{t("salon.colle.deloge")}</p>
            <div class="choix">
              <Button variant="secondary" dense onpress={reprendreDroits}>{t("salon.colle.reprendre")}</Button>
              <Button variant="ghost" dense onpress={fermerColle}>{t("salon.colle.annuler")}</Button>
            </div>
          {:else}
            <p class={vue.gestionCollee === "fait" || vue.gestionCollee === "deja" ? "note" : "err"} role="status">{t(`salon.colle.${vue.gestionCollee}`)}</p>
            <div class="choix"><Button variant="ghost" dense onpress={fermerColle}>{t("salon.colle.fermer")}</Button></div>
          {/if}
        </div>
      {/if}
      {#if erreur}<p class="err" role="alert">{erreur}</p>{/if}
      {#if ralenti !== null}<p class="note" role="status">{t("salon.room.ralenti", { duree: formatDuration(ralenti, lang, { precise: true }) })}</p>{/if}
      {#if tropLong}<div class="choix"><Button variant="secondary" dense onpress={() => {
          if (tropLong) enFichier(tropLong);
        }}>{t("salon.room.toolong.txt")}</Button></div>{/if}
      {#if reponse}
        <!-- Réponse (13 décembre) : le message cité en entier, à la couleur de son auteur ; long, il défile. -->
        <div class={["contexte", "repond", { moi: reponse.moi }, `c${conv.couleurDe(reponse)}`]} data-reponse>
          <p class="q"><strong>{t("salon.room.reply.to", { nom: nomDe(reponse) })}</strong><span class="extrait">{reponse.piece ? `${t(`salon.cite.${reponse.piece.sorte}`)} · ${nomPiece(reponse)}` : reponse.texte}</span></p>
          <button type="button" aria-label={t("salon.room.reply.cancel")} onclick={() => (cleReponse = null)}><X size={18} aria-hidden="true" /></button>
        </div>
      {/if}
      {#if edition}
        <div class="contexte">
          <span>{t("salon.room.edit.mode")} — {t("salon.room.edit.note")}</span>
          <button type="button" aria-label={t("salon.room.edit.cancel")} onclick={annulerEdition}><X size={18} aria-hidden="true" /></button>
        </div>
      {/if}
      {#if emojis && !tactile}<Emojis onpick={insererEmoji} onclose={() => ((emojis = false), saisie?.focus())} />{/if}
      {#if toast}<p class={["toast", { err: toast.erreur }]} aria-hidden="true" data-toast>{toast.texte}</p>{/if}
      {#if proposes.length > 0}
        <!-- Suggestions à « @ » (décision n° 25) : flèches, Entrée ou Tab, Échap ; ou un toucher. -->
        <ul class="mentions" id="salon-mentions" role="listbox" aria-label={t("salon.room.mentions")} data-mentions>
          {#each proposes as p, i (p.siege)}
            <li id="salon-mention-{p.siege}" role="option" aria-selected={i === mentionActive} class={[`c${conv.couleur(p.siege)}`, { actif: i === mentionActive }]} onpointerdown={(ev) => (ev.preventDefault(), choisirMention(p.pseudo))}>
              <Avatar siege={p.siege} nom={p.pseudo} taille={24} /><bdi>{p.pseudo}</bdi>
            </li>
          {/each}
        </ul>
      {/if}
      {#if compteur}<p class={["compteur", { trop: compteur.trop }]} aria-live="polite" data-compteur>{compteur.trop ? t("salon.room.compteur.trop") : t("salon.room.compteur", { n: compteur.reste })}</p>{/if}
      <!-- Saisie (demande du 6 décembre) : « + » (Document, Photos et vidéos), champ arrondi qui
           grandit (émojis au bout), appareil photo (téléphone, champ vide), puis le bouton rond :
           « Envoyer » dès qu'il y a du texte, « Message vocal » sinon (enregistré dans la ligne). -->
      <div class="ligne">
        <!-- Redémarrage annoncé (D42-32) : aucune nouvelle pièce d'ici la fin de la maintenance (les messages passent). -->
        <div class="joints" bind:this={boiteJoints}>
          <button type="button" class={["rond", "outil", "plus-joindre", { ouvert: joints || feuilleJoints }]} aria-label={t("salon.piece.joindre")} aria-haspopup="true" aria-expanded={joints || feuilleJoints} aria-controls={joints ? "salon-joints" : undefined} disabled={creationsFermees()} title={creationsFermees() ? texteBandeau() : undefined} onclick={ouvrirJoints} data-joindre-plus><Plus size={24} aria-hidden="true" /></button>
          <ul class="joints-l" id="salon-joints" hidden={!joints} aria-label={t("salon.joindre.titre")}>
            <li><button type="button" onclick={() => joindreDepuis(joindre)} data-joindre-choix="document"><FileText size={20} aria-hidden="true" />{t("salon.joindre.document")}</button></li>
            <li><button type="button" onclick={() => joindreDepuis(galerie)} data-joindre-choix="galerie"><Image size={20} aria-hidden="true" />{t("salon.joindre.galerie")}</button></li>
          </ul>
        </div>
        <input bind:this={joindre} type="file" multiple hidden onchange={() => choisis(joindre)} data-joindre="document" />
        <input bind:this={galerie} type="file" accept="image/*,video/*" multiple hidden onchange={() => choisis(galerie)} data-joindre="galerie" />
        {#if tactile}<input bind:this={camera} type="file" accept="image/*,video/*" capture="environment" hidden onchange={() => choisis(camera)} data-joindre="camera" />{/if}
        <div class="champ">
          <label class="sr-only" for="salon-saisie">{t("salon.room.input")}</label>
          <textarea
            id="salon-saisie"
            bind:this={saisie}
            bind:value={texte}
            rows="1"
            placeholder={t("salon.room.placeholder")}
            autocomplete="off"
            autocapitalize="sentences"
            spellcheck={false}
            enterkeyhint={tactile ? "enter" : "send"}
            aria-autocomplete="list"
            aria-controls={proposes.length > 0 ? "salon-mentions" : undefined}
            aria-activedescendant={proposes.length > 0 ? `salon-mention-${proposes[Math.min(mentionActive, proposes.length - 1)]!.siege}` : undefined}
            onkeydown={clavier}
            onkeyup={(e) => e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" ? noterCurseur() : undefined}
            onclick={noterCurseur}
            oninput={frappe}
            onpaste={coller}
          ></textarea>
          <!-- 😊 : ordinateur seulement (J1) ; au doigt, le clavier du téléphone a ses émojis. -->
          {#if !tactile}<button type="button" class="emo" aria-label={emojis ? t("salon.room.emoji.close") : t("salon.room.emoji")} aria-expanded={emojis} onclick={() => (emojis = !emojis)}><Smile size={22} aria-hidden="true" /></button>{/if}
        </div>
        <!-- Appareil photo : téléphone seulement (à l'ordinateur, il ne ferait qu'ouvrir le même
             choix de fichiers que « Photos et vidéos ») ; caché pendant la frappe, comme les
             messageries, pour laisser la place au texte. -->
        {#if tactile && !envoiPossible}
          <button type="button" class="rond outil" aria-label={t("salon.joindre.camera")} disabled={creationsFermees()} title={creationsFermees() ? texteBandeau() : undefined} onclick={() => camera?.click()} data-joindre-camera><Camera size={22} aria-hidden="true" /></button>
        {/if}
        {#if envoiPossible}
          <button type="button" class="rond envoi" aria-label={t("salon.room.send")} onclick={envoyer}><Send size={20} strokeWidth={2} aria-hidden="true" /></button>
        {:else}
          <!-- Vocal enregistré dans la ligne de saisie (Micro.svelte) : maintenir, ou toucher une fois. -->
          <Micro disabled={creationsFermees()} title={creationsFermees() ? texteBandeau() : undefined} ondone={(v) => S.envoyerVocal(v)} onenregistre={() => S.activite("vocal")} />
        {/if}
      </div>
    </div>
  </section>
</div>

<Panneau bind:open={params} id="salon-params" title={vue.createur ? t("salon.params") : t("salon.membres")}>
  <NomSalon reglage />
  <Membres />
</Panneau>
<!-- « + » au téléphone : feuille du bas (le menu sert à l'ordinateur). -->
<Sheet bind:open={feuilleJoints} title={t("salon.joindre.titre")}>
  <ul class="joints-f">
    <li><button type="button" onclick={() => joindreDepuis(joindre)} data-joindre-choix="document"><span class="pastille" aria-hidden="true"><FileText size={22} /></span><span class="lib"><span>{t("salon.joindre.document")}</span><span class="aide">{t("salon.joindre.document.aide")}</span></span></button></li>
    <li><button type="button" onclick={() => joindreDepuis(galerie)} data-joindre-choix="galerie"><span class="pastille" aria-hidden="true"><Image size={22} /></span><span class="lib"><span>{t("salon.joindre.galerie")}</span><span class="aide">{t("salon.joindre.galerie.aide")}</span></span></button></li>
  </ul>
</Sheet>
<Sheet bind:open={infosOuverte} title={t("salon.infos.titre")} onclose={() => (infosDe = null)}>
  {#if infos?.f}
    {@const f = infos.f}
    <p class="note">{t("salon.infos.envoye", { heure: heure(f.envoyeMs) })}</p>
    {#if f.lecteurs.length === 0}
      <p class="note">{t("salon.infos.personne")}</p>
    {:else}
      <ul class="infos">
        {#each f.lecteurs as l (l.siege)}
          <li>
            <p class="qui"><bdi>{nom(l.siege)}</bdi></p>
            <dl>
              <dt>{t("salon.infos.recu")}</dt><dd>{heure(l.recu)}</dd>
              <dt>{t("salon.infos.vu")}</dt><dd>{heure(l.vu)}</dd>
              {#if infos.b.piece}
                <dt>{t("salon.infos.ouvert")}</dt><dd>{heure(l.ouvert)}</dd>
                <dt>{t("salon.infos.telecharge")}</dt><dd>{heure(l.telecharge)}</dd>
              {/if}
            </dl>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="note info-note">{t("salon.infos.note")}</p>
  {/if}
</Sheet>
<Panneau bind:open={fichiers} id="salon-fichiers" title={t("salon.files.title")}><Fichiers /></Panneau>
<Sheet bind:open={chiffrement} title={t("salon.chiffre.titre")}><Chiffrement /></Sheet>
{#if !vue.createur}
  <ReportSheet bind:open={signalement} sorte="salon" onconfirm={async (c) => ((await S.quitterEtSignaler(c)) ? null : t("salon.gestion.err.generique"))} />
{/if}
<Sheet bind:open={inviter} title={t("salon.inviter.titre")}><Invitez /></Sheet>
<!-- Couper le son (CONV-8) : une feuille avec son titre, trois durées et « Annuler ». -->
<ConfirmDialog bind:open={confirmerRetrait} title={t("salon.room.retract")} message={t("salon.room.retract.confirm")} yesLabel={t("salon.room.retract")} noLabel={t("common.cancel")} danger onyes={() => void (retrait && S.retirer(retrait))} />
<ConfirmDialog bind:open={confirmerQuitter} title={t("salon.room.quit")} message={t("salon.room.quit.confirm")} yesLabel={t("salon.quitter.oui")} noLabel={t("common.cancel")} danger onyes={() => void (S.quitter() || montrer(t("salon.quitter.horsligne"), true))} />
<Sheet bind:open={choixSilence} title={t("salon.son.silence")}>
  <div class="silence" data-choix-silence>
    <p class="note info-note">{t("salon.son.mentions")}</p>
    <div class="choix">
      {#each [["toujours", "salon.son.toujours"], [1, "salon.son.1h"], [8, "salon.son.8h"]] as const as [c, cle] (c)}
        <Button variant="secondary" onpress={() => {
            S.silencieux(c);
            choixSilence = false;
          }}>{t(cle)}</Button>
      {/each}
      <Button variant="ghost" onpress={() => void (choixSilence = false)}>{t("salon.son.annuler")}</Button>
    </div>
  </div>
</Sheet>
<Visionneuse />

<style>
  /* ---------- L'écran ---------- */
  /* Toute la fenêtre sous la barre du site (ordinateur) ou toute la partie visible (téléphone) ;
     la page elle-même ne défile plus (html.salon-app), le pied de page attend la sortie. */
  :global(html.salon-app),
  :global(html.salon-app body) {
    overflow: hidden;
    overscroll-behavior: none;
  }
  /* Écran d'appel plein écran : le salon (qui le contient) au-dessus de la barre du site. */
  :global(html.appel-plein) .salon {
    z-index: 60 !important;
  }
  :global(html.salon-app footer[data-foot]) {
    display: none;
  }
  /* CONV-11 (campagne d'essais) : dans un salon, la barre du site n'est plus au-dessus de la
     conversation (chacun de ses liens faisait quitter le salon) ; le logo de l'en-tête du salon
     ramène à l'accueil. Cachée aussi aux lecteurs d'écran et au clavier. */
  :global(html.salon-app header.top) {
    visibility: hidden;
  }
  .salon {
    position: fixed;
    inset: var(--banner-h, 0px) 0 0;
    z-index: 30;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: "tete" "conv";
    background: var(--bg);
    box-shadow: inset 0 1px 0 var(--hair);
    /* Couleurs des participants (§39.4 point 5) : ≥ 6,7:1 sur --surface-3. */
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
    /* Bulles : les autres sur une surface, les miennes en menthe sourde. */
    --b-autre: var(--bulle-autre);
    --b-moi: var(--bulle-moi);
    --b-moi-meta: var(--bulle-moi-meta);
    --gout: 40px;
    --marge: clamp(16px, 3vw, 40px);
    --ecrit-h: 44px;
  }
  /* Téléphone et tablette : plein écran, par-dessus la barre du site, à la hauteur de la partie
     visible (clavier virtuel ouvert compris). */
  /* Écran de messagerie (conception du 9 décembre, §1) : sur ordinateur, la colonne « Salons » reste
     à gauche (Messagerie.svelte) ; l'appel en plein écran la recouvre. */
  @media (min-width: 900px) {
    :global(html.messagerie-col:not(.appel-plein)) .salon {
      inset-inline-start: var(--col-w, 360px);
    }
  }
  .retour {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-inline-start: -6px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }
  .retour:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (min-width: 900px) {
    .retour {
      display: none;
    }
  }
  @media (max-width: 899px) {
    .salon {
      inset: max(var(--vv-top, 0px), var(--banner-h, 0px)) 0 auto 0;
      height: calc(var(--vv-top, 0px) + var(--vv-h, 100dvh) - max(var(--vv-top, 0px), var(--banner-h, 0px)));
      z-index: 30;
      box-shadow: none;
      --gout: 36px;
      --marge: 12px;
    }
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

  /* ---------- En-tête compact ---------- */
  .tete {
    grid-area: tete;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    min-width: 0;
    /* Zones sûres à gauche et à droite (campagne d'essais du 6 décembre, MOBILE-6 : téléphone en
       paysage, encoche sur un côté) ; sans encoche, env() vaut 0. */
    padding: 12px max(var(--marge), env(safe-area-inset-right)) 10px max(var(--marge), env(safe-area-inset-left));
    background: var(--surface-1);
    box-shadow: 0 1px 0 var(--hair);
    /* Menu « ⋮ » au-dessus de l'appel réduit (Appel.svelte, 2). */
    z-index: 3;
  }
  .ident {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-width: 0;
  }
  .titre {
    min-width: 0;
  }
  /* Pastille du salon (H2) : initiale du nom, comme dans la liste des salons. */
  /* Pastille du salon (13 décembre) : carré arrondi à la couleur du salon (la même que dans la liste). */
  .pastille-salon {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 13px;
    background: var(--pc, var(--surface-3));
    color: var(--on-pseudo);
    font-size: 1.0625rem;
    font-weight: 680;
  }
  .ecrit {
    color: var(--accent-text);
  }
  @media (max-width: 899px) {
    .pastille-salon {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      font-size: 0.9375rem;
    }
  }
  /* Qui est en ligne (ordinateur) : petites pastilles qui se chevauchent, puis « N en ligne ». */
  .en-ligne {
    display: inline-flex;
    flex: none;
    padding-inline-start: 5px;
  }
  .en-ligne .pa {
    display: inline-flex;
    margin-inline-start: -5px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--surface-1);
  }
  .qui-court {
    display: none;
  }
  @media (max-width: 699px) {
    .qui-en-ligne {
      display: none;
    }
    .qui-court {
      display: inline;
    }
  }
  .qui-en-ligne {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Fichiers : sa propre bulle, comme celle des appels. */
  .bulle-fichiers {
    border-radius: 12px;
  }
  .etat {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 1px 0 0;
    color: var(--text-2);
    font-size: 0.8125rem;
    line-height: 1.2rem;
    white-space: nowrap;
    overflow: hidden;
  }
  .etat .sep {
    color: var(--text-3);
  }
  .ecrivent {
    display: grid;
    box-sizing: border-box;
    height: var(--ecrit-h);
    padding: 0 max(var(--marge), calc((100% - 47.5rem) / 2)) 6px;
    pointer-events: none;
  }
  .ecrivent p {
    display: inline-flex;
    align-items: flex-end;
    gap: var(--sp-2);
    margin: 0;
    justify-self: start;
    align-self: end;
  }
  .ecrivent .pastilles {
    display: inline-flex;
    flex: none;
    padding-inline-start: 10px;
  }
  .ecrivent .pa {
    display: inline-flex;
    margin-inline-start: -10px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px var(--fil-bg);
  }
  .bulle-points {
    display: inline-flex;
    align-items: center;
    height: 34px;
    padding: 0 14px;
    border-radius: 20px;
    border-end-start-radius: 6px;
    background: var(--b-autre);
    box-shadow:
      0 1px 1px rgb(var(--shadow-rgb) / 0.04),
      inset 0 0 0 1px var(--hair);
  }
  .bulle-points .points {
    gap: 4px;
  }
  /* Vocal en cours chez un membre : point rouge qui pulse, onde de sept barres qui ondule. */
  .bulle-points.vocal {
    gap: 9px;
    padding: 0 14px 0 12px;
  }
  .rec {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--danger, #d64541);
    animation: rec 1.4s ease-in-out infinite;
  }
  .onde {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 18px;
  }
  .onde i {
    width: 3px;
    height: 18px;
    border-radius: 2px;
    background: var(--text-3);
    transform-origin: center;
    transform: scaleY(var(--h, 0.5));
    animation: onde 1.1s ease-in-out infinite;
    animation-delay: calc(var(--i) * -0.16s);
  }
  @keyframes rec {
    0%, 100% {
      opacity: 1;
      box-shadow: 0 0 0 0 rgb(214 69 65 / 0.45);
    }
    50% {
      opacity: 0.55;
      box-shadow: 0 0 0 5px rgb(214 69 65 / 0);
    }
  }
  @keyframes onde {
    0%, 100% {
      transform: scaleY(var(--h, 0.5));
    }
    50% {
      transform: scaleY(calc(1.3 - var(--h, 0.5)));
    }
  }
  .bulle-points .points i {
    width: 6px;
    height: 6px;
    background: var(--text-3);
  }
  .points {
    display: inline-flex;
    flex: none;
    gap: 3px;
  }
  .points i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--accent-text);
    animation: battre 1.2s ease-in-out infinite;
  }
  .points i:nth-child(2) {
    animation-delay: 0.15s;
  }
  .points i:nth-child(3) {
    animation-delay: 0.3s;
  }
  @keyframes battre {
    0%, 60%, 100% {
      opacity: 0.3;
      transform: translateY(0);
    }
    30% {
      opacity: 1;
      transform: translateY(-2px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .points i,
    .rec,
    .onde i {
      animation: none;
      opacity: 0.6;
    }
  }
  .boutons {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }
  /* Boutons d'en-tête : icône seule (le libellé est le nom accessible et la bulle d'aide). */
  .ic {
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  @media (hover: hover) {
    .ic:hover {
      background: rgb(var(--fg-rgb) / 0.06);
      color: var(--text);
    }
  }
  .ic:active {
    transform: scale(0.92);
  }
  .ic[aria-expanded="true"] {
    background: rgb(var(--fg-rgb) / 0.07);
    color: var(--text);
  }
  /* Menu « ⋮ » des options du salon. */
  .opts {
    position: relative;
  }
  .opts-l {
    position: absolute;
    inset-block-start: calc(100% + 6px);
    inset-inline-end: 0;
    z-index: 40;
    display: grid;
    gap: 2px;
    min-width: 240px;
    margin: 0;
    padding: 6px;
    list-style: none;
    border-radius: 14px;
    background: var(--surface-2);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      0 18px 40px -18px rgb(var(--shadow-rgb) / 0.7);
  }
  /* « display: grid » ci-dessus l'emporterait sur l'attribut hidden : le menu fermé resterait
     là, invisible à l'œil mais pas aux touchers. */
  .opts-l[hidden] {
    display: none;
  }
  .opts-l button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.9375rem;
    text-align: start;
    cursor: pointer;
  }
  .opts-l button:hover,
  .opts-l button:focus-visible {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .opts-l button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  .opts-l :global(svg) {
    flex: none;
    color: var(--text-2);
  }
  .opts-l .sep {
    height: 1px;
    margin: 4px 6px;
    background: var(--hair-2);
  }
  .opts-l button.danger,
  .opts-l button.danger :global(svg) {
    color: var(--danger);
  }
  .muet {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    min-height: 24px;
    padding: 0 4px;
    margin: -4px 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-2);
    font: inherit;
    cursor: pointer;
  }
  .muet:hover {
    background: rgb(var(--fg-rgb) / 0.06);
    color: var(--text);
  }
  .muet:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .hors {
    color: var(--warn);
  }
  .ic:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  /* Boutons d'appel ; inactifs pendant l'attente des appels gratuits. */
  .appels .ic[aria-disabled="true"] {
    opacity: 0.45;
    cursor: not-allowed;
  }
  /* Raison d'un bouton d'appel inactif, sous les boutons, quelques secondes (APPELS-5). */
  .avis-appel {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 30;
    width: max-content;
    max-width: min(280px, calc(100vw - 32px));
    margin: 0;
    padding: 8px 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-md);
    background: var(--surface-1);
    box-shadow: 0 8px 24px rgb(var(--shadow-rgb) / 0.25);
    color: var(--text);
    font-size: var(--fs-small);
  }
  /* Appels (13 décembre) : de simples boutons, comme Fichiers et ⋮ (plus de pilule) ; la vidéo
     à gauche. */
  .appels {
    position: relative;
    display: flex;
    flex-direction: row-reverse;
    align-items: center;
    gap: 4px;
  }
  @media (max-width: 599px) {
    .tete {
      gap: var(--sp-2);
      padding-top: calc(12px + max(0px, env(safe-area-inset-top, 0px) - var(--banner-h, 0px)));
    }
    .ident {
      gap: 10px;
    }
    .etat {
      gap: 4px;
      font-size: 0.75rem;
    }
    /* Cibles tactiles de 44 px et icônes de 22 px (5 décembre : boutons trop petits sur téléphone). */
    .boutons .ic {
      width: 44px;
      height: 44px;
    }
    .boutons .ic :global(svg) {
      width: 22px;
      height: 22px;
    }
    .boutons {
      gap: 0;
    }
    .appels {
      margin-inline-end: 2px;
    }
    /* Appel vidéo et Fichiers : dans le ⋮ sur téléphone (13 décembre). */
    .appels .ic.video,
    .bulle-fichiers {
      display: none;
    }
  }
  @media (max-width: 899px) and (min-width: 600px) {
    .tete {
      padding-top: calc(12px + max(0px, env(safe-area-inset-top, 0px) - var(--banner-h, 0px)));
    }
  }

  @media (max-width: 599px) {
    .bulle.media {
      width: min(100%, 12.5rem);
    }
  }

  /* ---------- Conversation : au-dessus du fil, fil, saisie ---------- */
  .conv {
    grid-area: conv;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .hauts {
    flex: none;
    max-height: 55%;
    overflow-y: auto;
    display: grid;
    gap: var(--sp-2);
    padding-inline: max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-left)) max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-right));
  }
  .hauts > :global(:first-child) {
    margin-top: var(--sp-2);
  }
  .bandeau {
    margin: 0;
    padding: var(--sp-2) var(--sp-3);
    border-radius: 10px;
    background: var(--warn-tint);
    color: var(--warn);
    font-size: var(--fs-small);
  }
  .alerte {
    color: var(--warn, var(--text));
  }
  .silence {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  /* Le fil : seul à défiler ; fond uni très légèrement teinté (refonte du 13 décembre). */
  .zone-fil {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    background: var(--fil-bg);
  }
  .defile {
    height: 100%;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
  }
  .fil {
    list-style: none;
    margin: 0;
    /* Bas : la ligne « écrit… » (.ecrivent) suit le fil, sur sa place réservée (CONV-10). */
    padding: var(--sp-3) var(--marge) var(--sp-2);
    /* Grand écran : fil centré sur 62 rem au plus (lecture, comme une messagerie de bureau), au
       lieu de bulles collées aux deux bords d'un écran de 1920 px (5 décembre). Zones sûres :
       MOBILE-6. */
    padding-inline: max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-left)) max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-right));
    display: flex;
    flex-direction: column;
    /* Peu de messages : ils se posent en bas, contre la saisie, comme dans une messagerie. */
    min-height: calc(100% - var(--ecrit-h));
    justify-content: flex-end;
    box-sizing: border-box;
  }
  /* Sous la carte « Invitez » (audit visuel H1) : le fil ne la pousse pas hors de l'écran. */
  .fil.sous-invitez {
    min-height: 0;
  }
  /* Jour : pastille centrée. */
  .jour {
    align-self: center;
    position: sticky;
    top: var(--sp-2);
    z-index: 2;
    margin: var(--sp-4) 0 var(--sp-2);
    pointer-events: none;
  }
  .jour span {
    backdrop-filter: blur(8px);
    box-shadow:
      inset 0 0 0 1px var(--hair),
      0 2px 8px -4px rgb(var(--shadow-rgb) / 0.25);
  }
  /* Messages du salon (13 décembre) : une seule apparence pour tous — jour, arrivées, règles,
     appels, alertes, non-lus — une étiquette centrée, distincte des bulles. */
  .jour span,
  .sys span {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 999px;
    background: var(--surface-1);
    box-shadow:
      inset 0 0 0 1px var(--hair),
      0 1px 2px rgb(var(--shadow-rgb) / 0.06);
    color: var(--text-2);
    font-size: 0.75rem;
    font-weight: 560;
    line-height: 1.1rem;
  }
  .sys {
    align-self: center;
    display: flex;
    justify-content: center;
    max-width: min(90%, 36rem);
    margin: var(--sp-2) 0;
    text-align: center;
  }
  .sys span :global(svg) {
    display: inline-block;
    vertical-align: -2px;
    margin-inline-end: 5px;
  }
  /* Alerte (fin proche) : même étiquette, seule l'icône prend la couleur d'avertissement. */
  .sys.alerte span :global(svg) {
    color: var(--warn);
  }

  /* ---------- Messages : séries serrées, nom et photo sur le premier ---------- */
  .msg,
  .albums {
    display: flex;
    align-items: flex-start;
    max-width: 100%;
    margin-top: 10px;
  }
  .msg:not(.premier),
  .albums:not(.premier) {
    margin-top: 2px;
  }
  .msg.moi,
  .albums.moi {
    flex-direction: row-reverse;
  }
  /* Photo de l'auteur au pied de la série, contre sa dernière bulle (refonte du 13 décembre). */
  .gout {
    flex: none;
    width: var(--gout);
    align-self: flex-end;
  }
  .contenu {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    max-width: min(78%, 32rem);
  }
  .moi > .contenu {
    align-items: flex-end;
  }
  .rang {
    display: flex;
    align-items: center;
    gap: 2px;
    max-width: 100%;
  }
  /* ⋮ à droite de la bulle, aussi pour nos messages (G) : la bulle se décale vers la gauche. */
  .moi .rang {
    flex-direction: row;
  }
  /* Menu d'un message ouvert : la bulle reste nette au-dessus du fond flouté (MenuMessage.svelte). */
  .msg.leve {
    position: relative;
    z-index: 45;
  }
  /* Bulle : coins de 18 px, resserrés du côté de l'auteur entre deux messages d'une série. */
  .bulle {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    column-gap: var(--sp-2);
    min-width: 0;
    padding: 7px 12px 6px;
    border-radius: 20px;
    border-start-start-radius: 6px;
    border-end-start-radius: 6px;
    background: var(--b-autre);
    box-shadow:
      0 1px 1px rgb(var(--shadow-rgb) / 0.04),
      inset 0 0 0 1px var(--hair);
    overflow-wrap: anywhere;
  }
  .premier .bulle {
    border-start-start-radius: 20px;
  }
  .moi .bulle {
    border-radius: 20px;
    border-start-end-radius: 6px;
    border-end-end-radius: 6px;
    background: var(--b-moi);
    box-shadow:
      0 1px 1px rgb(var(--shadow-rgb) / 0.04),
      inset 0 0 0 1px rgb(var(--accent-rgb) / 0.12);
    /* Textes secondaires (pièces, accusés) teintés de menthe : ≥ 4,5:1 sur la bulle. */
    --text-2: var(--bulle-moi-text-2);
    --text-3: var(--b-moi-meta);
  }
  .moi.premier .bulle {
    border-start-end-radius: 20px;
  }
  .bulle > :global(*) {
    flex-basis: 100%;
  }
  .bulle > .texte,
  .bulle > .retire {
    flex-basis: auto;
    max-width: 100%;
  }
  /* Heure et accusés au bout de la dernière ligne du texte s'il y a la place, sinon dessous, à
     droite (maquette validée du 13 décembre ; remplace la ligne à part du 5 décembre). */
  .bulle > .meta {
    flex-basis: auto;
    align-self: flex-end;
    margin-block-start: 4px;
  }
  /* Haut de la bulle : auteur à gauche, temps avant effacement à droite. */
  .haut-bulle {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }
  .haut-bulle .auteur {
    margin-bottom: 1px;
  }
  .bulle > .meta {
    margin-inline-start: auto;
  }
  /* Photo ou vidéo : la vignette donne la largeur (bloc, pas de rangée souple qui additionne
     les largeurs de ses enfants). */
  .bulle.media {
    display: block;
    width: min(100%, 16rem); /* vignette proche de la vitrine (200 px) */
    padding: 4px 4px 6px;
  }
  .bulle.media :global(.img) {
    width: 100%;
    max-height: 60vh;
    object-fit: cover;
    border-radius: 14px;
  }
  .bulle.media > .haut-bulle,
  .bulle.media > .meta,
  .bulle.media > .cite {
    margin-inline: 8px;
  }
  .bulle.media > .meta {
    margin-inline-start: auto;
  }
  .bulle.media :global(.legende) {
    padding-inline: 8px;
  }
  .auteur {
    display: block;
    margin-bottom: 1px;
    color: var(--pc);
    font-weight: 650;
    font-size: 0.8125rem;
    line-height: 1.1rem;
  }
  .texte {
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.4;
  }
  /* Téléphone : texte des messages à 15 px (16 px avant, jugé trop gros, 5 décembre). */
  @media (max-width: 599px) {
    .texte {
      font-size: 0.9375rem;
    }
  }
  .retire {
    margin: 0;
    color: var(--text-3);
    font-style: italic;
  }
  .cite {
    margin: 2px 0 6px;
    padding: 4px 10px;
    border-radius: 8px;
    background: rgb(var(--fg-rgb) / 0.05);
    box-shadow: inset 2px 0 0 var(--pc, var(--line-strong));
    color: var(--text-2);
    font-size: 0.875rem;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .qn {
    font-weight: 600;
  }
  /* Citation cliquable (CONV-14) : même dessin que la citation, sans allure de bouton. */
  button.cite {
    display: -webkit-box;
    width: 100%;
    border: 0;
    font: inherit;
    font-size: 0.875rem;
    text-align: start;
    cursor: pointer;
  }
  button.cite:hover {
    background: rgb(var(--fg-rgb) / 0.09);
  }
  button.cite:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .msg.eclaire .bulle {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* Mentions (décision n° 25) : en gras ; la nôtre surlignée, et la bulle qui nous cite marquée. */
  .mention {
    font-weight: 650;
    color: var(--pc-texte, inherit);
  }
  .mention.moi {
    padding: 0 3px;
    border-radius: 5px;
    background: rgb(var(--accent-rgb) / 0.18);
    color: var(--text);
  }
  .bulle.mentionne {
    box-shadow:
      inset 0 0 0 1px var(--hair),
      inset 3px 0 0 var(--accent-text);
  }
  /* Fil de temps : se resserre vers le centre (mise à l'échelle depuis le milieu), d'une seconde à
     l'autre sans à-coup ; vert, orange, rouge. */
  .fil-temps {
    /* Calque à la forme de la bulle (mêmes coins) : le fil est le bord du bas de la bulle. */
    position: absolute;
    inset: 0;
    border-radius: inherit;
    overflow: hidden;
    pointer-events: none;
  }
  .fil-temps::after {
    content: "";
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
    height: 2px;
    transform: scaleX(var(--part));
    transform-origin: center;
    background: var(--fil);
    transition:
      transform 1s linear,
      background-color 0.8s ease;
  }
  .fil-temps.ok {
    --fil: #1e9e73;
  }
  .fil-temps.bientot {
    --fil: #e08a1e;
  }
  .fil-temps.fin {
    --fil: #d64541;
  }
  .attente-lecture {
    color: var(--text-3);
  }
  @media (prefers-reduced-motion: reduce) {
    .fil-temps::after {
      transition: none;
    }
  }
  /* Bas de la bulle : « modifié », heure, coches ; sur la dernière ligne du texte s'il y a la place. */
  .meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    margin: 2px 0 0;
    color: var(--text-3);
    font-size: 0.6875rem;
    line-height: 1rem;
    white-space: nowrap;
  }
  .moi .meta {
    color: var(--b-moi-meta);
  }
  .coche {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .tic {
    display: block;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* Lu : deux coches bleues ; envoyé et reçu : de la couleur de l'heure. */
  .coche.vu {
    color: var(--lu);
  }
  .coche.echec {
    color: var(--danger);
  }
  /* Réactions : pastilles posées sous la bulle, qui la chevauchent un peu. */
  .reactions {
    list-style: none;
    margin: -4px 8px 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    position: relative;
  }
  .reactions button {
    min-height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 999px;
    background: var(--surface-3);
    box-shadow: 0 0 0 2px var(--fil-bg);
    color: var(--text);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
  }
  .reactions button.mien {
    background: var(--reaction-mienne);
    box-shadow:
      0 0 0 2px var(--fil-bg),
      inset 0 0 0 1px rgb(var(--accent-rgb) / 0.55);
  }
  /* « ⋮ » : à côté de la bulle ; sur ordinateur, il apparaît au survol ou au clavier ; sur
     téléphone, toujours là, cible de 44 px. */
  .plus {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-3);
    cursor: pointer;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) and (pointer: fine) {
    .plus {
      opacity: 0;
    }
    .msg:hover .plus,
    .plus:focus-visible,
    .plus[aria-expanded="true"] {
      opacity: 1;
    }
    .plus:hover {
      background: rgb(var(--fg-rgb) / 0.06);
      color: var(--text);
    }
  }
  .plus[aria-expanded="true"] {
    color: var(--text);
  }
  .plus:focus-visible,
  .rond:focus-visible,
  .emo:focus-visible,
  .bas:focus-visible,
  .contexte button:focus-visible,
  .reactions button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* Au doigt : « ⋮ » étroit à l'œil (24 px, la bulle garde sa place), cible de 44 px par une
     zone transparente qui déborde de chaque côté. */
  /* Cible d'au moins 44 px (G) : 32 px à l'œil, zone transparente autour. */
  .plus {
    position: relative;
  }
  .plus::after {
    content: "";
    position: absolute;
    inset: -6px;
  }
  @media (pointer: coarse) {
    .plus {
      position: relative;
      width: 24px;
      height: 44px;
    }
    .plus::after {
      content: "";
      position: absolute;
      inset: 0 -10px;
    }
  }

  /* ---------- Albums : grille de photos, chaque photo est un message ---------- */
  .albums > .contenu {
    max-width: min(78%, 26rem);
  }
  .albums > .contenu > .auteur {
    margin: 0 0 4px 4px;
  }
  .photos {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 3px;
    width: min(100%, 22rem);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .photos[data-n="3"] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  /* Plus de 4 photos (SM-9) : la 4ᵉ porte « +N » ; les suivantes, cachées à la vue seulement. */
  .photos.trop {
    position: relative;
  }
  .photos.trop > :global(li:nth-child(4)),
  .photos.trop > .plus-n {
    grid-row: 2;
    grid-column: 2;
  }
  .photos.trop > :global(li:nth-child(n + 5):not(.plus-n)) {
    position: absolute;
    inset: 0 auto auto 0;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .plus-n {
    z-index: 1;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: rgb(5 7 10 / 0.55);
    color: #fff;
    font-size: 1.5rem;
    font-weight: 600;
    pointer-events: none;
  }
  .photos.trop :global(.plus),
  .photos.trop :global(.meta) {
    z-index: 2;
  }
  .accuses-album {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--sp-2);
    margin: 2px 4px 0;
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .cite .qv {
    float: inline-start;
    width: 36px;
    height: 36px;
    margin-inline-end: var(--sp-2);
    border-radius: 6px;
    object-fit: cover;
  }
  .album {
    margin: 0;
    max-width: none;
  }
  .album > .contenu {
    max-width: none;
    width: 100%;
  }
  .album .rang {
    width: 100%;
    position: relative;
  }
  .album .bulle {
    flex: 1;
    border-radius: 6px;
    padding: 0;
    overflow: hidden;
  }
  .album .bulle > :global(*) {
    margin: 0;
  }
  .album .bulle.media :global(.img) {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: 0;
  }
  .album :global(.legende) {
    display: none;
  }
  /* Heure et coches posées sur la photo, sur un voile sombre. */
  .album .meta {
    position: absolute;
    inset: auto 6px 6px auto;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgb(5 7 10 / 0.6);
    color: #e9ecf2;
  }
  .album .plus {
    position: absolute;
    inset: 4px 4px auto auto;
    width: 32px;
    height: 32px;
    background: rgb(5 7 10 / 0.6);
    color: #e9ecf2;
  }
  .photos > :global(li:first-child .bulle) {
    border-start-start-radius: 16px;
  }
  .albums.moi .photos > :global(li:first-child .bulle) {
    border-start-start-radius: 6px;
  }
  .albums.moi .photos > :global(li:nth-child(2) .bulle) {
    border-start-end-radius: 16px;
  }

  /* ---------- Bouton « nouveaux messages » ---------- */
  .bas {
    position: absolute;
    inset: auto max(var(--marge), calc((100% - 47.5rem) / 2)) var(--sp-3) auto;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--surface-3);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--e-2);
    color: var(--text);
    font: inherit;
    font-size: var(--fs-small);
    font-weight: 560;
    cursor: pointer;
  }

  /* ---------- Saisie ---------- */
  .saisie {
    flex: none;
    display: grid;
    gap: var(--sp-2);
    padding: 10px var(--marge) max(12px, env(safe-area-inset-bottom));
    padding-inline: max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-left)) max(var(--marge), calc((100% - 47.5rem) / 2), env(safe-area-inset-right));
    /* Barre flottante (refonte du 13 décembre) : sur le fond du fil, sans bandeau. */
    background: var(--fil-bg);
    z-index: 1;
  }
  :global(html.kbd-open) .saisie {
    padding-bottom: 10px;
  }
  /* Clavier virtuel ouvert (téléphone, MOBILE-8) : rangée des participants cachée, en-tête sur une
     ligne, saisie limitée à 30 % de la partie visible : le message auquel on répond reste à l'écran. */
  @media (max-width: 899px) {
    :global(html.kbd-open) .salon .etat {
      display: none;
    }
    :global(html.kbd-open) .salon .tete {
      padding-block: 4px;
    }
    :global(html.kbd-open) .salon textarea {
      max-height: min(160px, calc(var(--vv-h, 100dvh) * 0.3));
    }
  }
  .ligne {
    position: relative; /* l'enregistreur vocal (Micro.svelte) recouvre la ligne */
    display: flex;
    align-items: flex-end;
    gap: var(--sp-2);
  }
  .rond {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .rond:active {
    transform: scale(0.92);
  }
  .outil {
    background: var(--surface-1);
    color: var(--text-2);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      0 6px 20px -10px rgb(var(--shadow-rgb) / 0.22);
  }
  @media (hover: hover) {
    .outil:hover {
      background: var(--surface-2);
      color: var(--text);
    }
    .envoi:hover {
      background: var(--accent-hover);
    }
  }
  .envoi {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 6px 16px -6px rgb(var(--accent-rgb) / 0.55);
    animation: apparait var(--dur-fast) var(--ease-out);
  }
  .envoi :global(svg) {
    translate: -1px 1px;
  }
  @keyframes apparait {
    from {
      scale: 0.6;
      opacity: 0;
    }
  }
  /* « + » (demande du 6 décembre) : la croix tourne quand le choix est ouvert ; à l'ordinateur,
     menu au-dessus du bouton (même dessin que le « ⋮ » de l'en-tête). */
  .joints {
    position: relative;
    flex: none;
  }
  .plus-joindre :global(svg) {
    transition: rotate var(--dur-fast) var(--ease-out);
  }
  .plus-joindre.ouvert {
    color: var(--accent-text);
  }
  .plus-joindre.ouvert :global(svg) {
    rotate: 45deg;
  }
  .rond:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .joints-l {
    position: absolute;
    inset-block-end: calc(100% + 8px);
    inset-inline-start: 0;
    z-index: 40;
    display: grid;
    gap: 2px;
    min-width: 220px;
    margin: 0;
    padding: 6px;
    list-style: none;
    border-radius: 14px;
    background: var(--surface-2);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--e-3);
  }
  .joints-l[hidden] {
    display: none;
  }
  .joints-l button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.9375rem;
    text-align: start;
    cursor: pointer;
  }
  .joints-l button:hover,
  .joints-l button:focus-visible {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .joints-l button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  .joints-l :global(svg) {
    flex: none;
    color: var(--text-2);
  }
  /* Feuille du bas (téléphone) : deux grandes lignes, pastille d'icône et aide. */
  .joints-f {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .joints-f button {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 56px;
    padding: 6px 8px;
    border: 0;
    border-radius: 14px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .joints-f button:active,
  .joints-f button:focus-visible {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .joints-f button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  .joints-f .pastille {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: rgb(var(--accent-rgb) / 0.14);
    color: var(--accent-text);
  }
  .joints-f .lib {
    display: grid;
    gap: 1px;
    font-size: 1rem;
  }
  .joints-f .aide {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  /* Champ arrondi qui grandit avec le texte ; émojis au bout. */
  .champ {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-end;
    border-radius: 24px;
    background: var(--surface-1);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      0 6px 20px -10px rgb(var(--shadow-rgb) / 0.22);
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  /* 13 décembre : plus de vert à la saisie ; un trait neutre à peine plus marqué. */
  .champ:focus-within {
    box-shadow:
      inset 0 0 0 1px rgb(var(--fg-rgb) / 0.2),
      0 6px 20px -10px rgb(var(--shadow-rgb) / 0.22);
  }
  textarea {
    flex: 1 1 0;
    width: 100%;
    min-width: 0;
    min-height: 44px;
    max-height: 160px;
    overflow-wrap: anywhere;
    word-break: break-word;
    box-sizing: border-box;
    margin: 0;
    padding: 11px 4px 11px 16px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    line-height: 1.375rem;
    resize: none;
    field-sizing: content;
    scrollbar-width: thin;
  }
  textarea::placeholder {
    color: var(--text-3);
    /* 320 px avec l'appareil photo : l'invite reste sur une ligne (coupée par « … »). */
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Champ vide : taille fixe d'une ligne, sinon l'invite sur une ligne élargirait le champ. */
  textarea:placeholder-shown {
    field-sizing: fixed;
  }
  textarea:focus {
    outline: none;
  }
  .emo {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .emo[aria-expanded="true"] {
    color: var(--accent-text);
  }
  @media (max-width: 599px) {
    .contenu {
      max-width: min(86%, 36rem);
    }
    .ligne {
      gap: 4px;
    }
  }
  .contexte.repond {
    align-items: flex-start;
    padding-block: 8px 4px;
    box-shadow: inset 3px 0 0 var(--pc);
  }
  .contexte.repond.moi {
    box-shadow: inset 3px 0 0 var(--accent-text);
  }
  .repond .q {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
  .repond strong {
    display: block;
    color: var(--pc);
    font-size: 0.8125rem;
    font-weight: 650;
  }
  .repond.moi strong {
    color: var(--accent-text);
  }
  .repond .extrait {
    display: block;
    max-height: 7.5em;
    overflow-y: auto;
    color: var(--text-2);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .contexte {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    padding: 2px 2px 2px 12px;
    border-radius: 12px;
    background: var(--surface-2);
    box-shadow: inset 2px 0 0 var(--accent-text);
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .contexte button {
    display: inline-grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    border: 0;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .compteur {
    margin: 0;
    justify-self: end;
    color: var(--text-2);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .compteur.trop {
    color: var(--danger);
    font-weight: 600;
  }
  .toast {
    justify-self: center;
    margin: 0;
    padding: 6px 14px;
    border-radius: 999px;
    background: var(--surface-3);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--e-2);
    color: var(--text);
    font-size: var(--fs-small);
  }
  .toast.err {
    color: var(--danger);
  }
  .mentions {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 4px;
    list-style: none;
    border-radius: 12px;
    background: var(--surface-2);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--e-2);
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
  .mentions li {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 44px;
    padding: 0 10px;
    border-radius: 8px;
    cursor: pointer;
    font-weight: 600;
  }
  .mentions li.actif,
  .mentions li:hover {
    background: rgb(var(--fg-rgb) / 0.07);
  }
  .fin-proche {
    margin: 0;
    padding: var(--sp-2) var(--sp-3);
    border-radius: 10px;
    background: var(--warn-tint);
    color: var(--warn);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .confirmer {
    display: grid;
    gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3);
    border: 1px solid var(--warn);
    border-radius: 12px;
  }
  .confirmer ul {
    margin: 0;
    padding-inline-start: 1.2em;
  }
  .choix {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .infos {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--sp-3);
  }
  .infos .qui {
    margin: 0;
    font-weight: 600;
  }
  .infos dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--sp-1) var(--sp-3);
    margin: var(--sp-1) 0 0;
  }
  .infos dd {
    margin: 0;
  }
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: 0.875rem;
  }
  @media (prefers-reduced-motion: reduce) {
    .ic,
    .rond,
    .plus,
    .champ {
      transition: none;
    }
    .ic:active,
    .rond:active {
      transform: none;
    }
    .envoi {
      animation: none;
    }
  }
  @media (forced-colors: active) {
    .bulle,
    .champ,

    .ic,
    .rond {
      border: 1px solid ButtonText;
    }
    .auteur {
      text-decoration: underline;
    }
  }
</style>
