// Fil de la conversation, calculé sur l'appareil à partir des événements du
// client (client.ts) : rien n'est demandé au serveur. Pur : aucun réseau, aucun moteur (la clé
// d'unicité des pseudonymes est donnée par l'appelant : `cleUnicite` du moteur). Règles (spec
// salon v3 §3.6.1, 9, 10, 11, 34 ; §4, §6, §7.1, §14.1, §14.2) :
// - un identifiant de message déjà vu : le premier en ordre `seq` gagne, les doublons sont
//   ignorés ; `modif` et `retrait` ne valent que de l'auteur du message visé ;
// - accusés `recu`/`vu` comptés une fois par siège, parmi les lecteurs attendus (membres du
//   groupe à la réception, expéditeur exclu) ;
// - pseudonymes : unicité par `cleUnicite` ; en double, le premier en ordre `seq` le garde,
//   l'autre siège est affiché « Participant N » ; si c'est soi, `pseudoRefuse` le dit à l'écran ;
//   sauf entre deux membres déjà là à notre arrivée : leurs profils
//   nous sont redits dans un ordre que nous n'avons pas vu naître, un tricheur pourrait parler
//   avant le vrai titulaire ; aucun des deux ne garde alors le pseudonyme (ligne « en double ») ;
// - un siège à la fois ajouté et retiré par le même Commit (reprise, ou clé substituée) : « le
//   code de vérification de X a changé », sauf pour le créateur revenu (même clé de rôle) ;
// - réponse : la citation est lue du message local, sinon « indisponible » ;
// - carnet des profils (SALON-ACCES-5) : profils signés par chaque siège (vérifiés par le moteur),
//   relayés par qui fait entrer ; ne remplissent que les sièges dont on n'a aucun profil ;
// - historique (décision du propriétaire du 6 décembre, campagne d'essais, n° 5) : une ligne dit
//   à l'arrivant, ou à qui revient sans état gardé, que les messages d'avant ne sont pas lisibles
//   sur cet appareil.
import type { Regle } from "./engine";
import type { EnveloppeRecue } from "./client";

export type Sorte = "texte" | "reponse";
/** État d'un de nos messages : en attente du moteur ou du serveur, accepté, refusé. */
export type EtatEnvoi = "envoi" | "envoye" | "echec";

/** Nom et couleur de l'ancien occupant d'un siège libéré, figés à son départ. */
export type Fige = { pseudo: string | null; couleur: number };

export type Bulle = {
  fige?: Fige;
  k: "bulle";
  /** Clé stable (identifiant en hexadécimal, ou « l<n> » avant le chiffrement). */
  cle: string;
  id: string | null;
  seq: number | null;
  local: number | null;
  siege: number;
  moi: boolean;
  texte: string;
  /** Réponse : identifiant (hexadécimal) du message cité. */
  cite: string | null;
  modifie: boolean;
  retire: boolean;
  heureMs: number;
  regle: Regle;
  epoque: number | null;
  etat: EtatEnvoi;
  echec: string | null;
  /** Lecteurs attendus (sièges), accusés reçus et vus. */
  attendus: number[];
  recus: number[];
  vus: number[];
  /** Pièces (v3 §14.2) : sièges qui l'ont ouverte (affichée ou lue) et téléchargée. */
  ouverts: number[];
  telecharges: number[];
  /**
   * Fiche « Infos » (v3 §14.2), nos messages seulement : heure de chaque accusé par siège (heure
   * d'envoi de l'accusé, donnée par l'appareil du lecteur ; la première reçue compte).
   */
  heures: Heures;
  /** Nos messages : heure où le serveur a accepté l'envoi (cet appareil), ou null. */
  envoyeMs: number | null;
  /**
   * Nos messages : heure locale (cet appareil) de réception du dernier « vu » nouveau d'un lecteur
   * attendu (effacement après lecture côté expéditeur, 9 décembre) ; jamais l'heure du lecteur.
   */
  vuLocalMs?: number;
  /** Réactions : émoji → sièges, dans l'ordre d'arrivée. */
  reactions: { emoji: string; sieges: number[] }[];
  /** Pièce : fichier, image, vidéo ou vocal ; null pour un texte. */
  piece: PieceInfo | null;
};

export type Heures = { recu: Map<number, number>; vu: Map<number, number>; ouvert: Map<number, number>; telecharge: Map<number, number> };
/** Lecteurs attendus, puis [siège, heure] de chaque accusé : reçu, vu, ouvert, téléchargé. */
export type Accuses = [number[], [number, number][], [number, number][], [number, number][], [number, number][]];
/** Effacement après lecture, côté expéditeur : le compte à rebours part au plus tard 24 h après l'envoi. */
export const PLAFOND_LECTURE_MS = 24 * 3600_000;
const heuresVides = (): Heures => ({ recu: new Map(), vu: new Map(), ouvert: new Map(), telecharge: new Map() });
/** Une ligne de la fiche « Infos » : un lecteur attendu et l'heure (ms) de chaque accusé, ou null. */
export type LigneInfos = { siege: number; recu: number | null; vu: number | null; ouvert: number | null; telecharge: number | null };

/** Pièce d'un message : ce que dit le message chiffré (nom nettoyé par le moteur à l'affichage). */
export type PieceInfo = {
  nom: string;
  mime: string;
  taille: number;
  sorte: "fichier" | "image" | "video" | "vocal";
  dureeMs: number | null;
  /** Référence chiffrée (graine, identifiant, palier) ; null tant que notre envoi n'est pas fini. */
  ref: { r: Uint8Array; piece: Uint8Array; palier: number } | null;
  /** Envoi en cours (0 à 1), chez l'expéditeur seulement. */
  progres: number | null;
};

export type Systeme = { fige?: Fige } & (
  | { k: "sys"; cle: string; quoi: "arrivee" | "depart" | "retour" | "exclusion" | "code" | "createur" | "double"; siege: number }
  | { k: "sys"; cle: string; quoi: "pseudo"; siege: number; avant: string; apres: string }
  | { k: "sys"; cle: string; quoi: "regle"; siege: number; regle: Regle }
  | { k: "sys"; cle: string; quoi: "renouvellement" | "invitation"; siege: number }
  | { k: "sys"; cle: string; quoi: "fermeture"; siege: number; minutes: number }
  | { k: "sys"; cle: string; quoi: "nom"; siege: number; nom: string }
  /** Messages d'avant illisibles sur cet appareil : arrivée, ou retour sans état gardé. */
  | { k: "sys"; cle: string; quoi: "historique"; siege: number; sorte: "arrivee" | "retour" }
  /**
   * Retour d'un absent : des messages effacés 24 h après leur arrivée sans avoir été lus ici.
   * `n` : leur nombre exact, seulement quand l'appareil sait que chacune des trames comptées par
   * le serveur (0x11) est un message qu'il avait reçu ; sinon null (« Des messages ont expiré »).
   */
  | { k: "sys"; cle: string; quoi: "expires"; siege: number; n: number | null }
  /**
   * Appel (conception du 9 décembre, §3), vu sur cet appareil seulement (rien n'est envoyé) :
   * lancé (`siege` : qui appelle), rejoint (par nous), refusé (par nous), manqué (il a sonné sans
   * nous), terminé pour nous (`dureeS` : notre temps à deux au moins), resté sans réponse.
   */
  | { k: "sys"; cle: string; quoi: "appel"; siege: number; sorte: SorteAppel; video: boolean; dureeS?: number }
);
export type SorteAppel = "lance" | "rejoint" | "refuse" | "manque" | "fin" | "sansreponse";

export type Element = Bulle | Systeme;
type SansCle<T> = T extends unknown ? Omit<T, "cle"> : never;

export type Profil = { pseudo: string | null; couleur: number; seq: number };
export type Presence = { enLigne: boolean; derniereMin: number };

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const COULEURS = 10;
/** Exigence 27 : « quelques secondes » d'écart toléré (un Commit de retrait est en route). */
export const ECART_MS = 8000;

export class Conversation {
  readonly elements: Element[] = [];
  readonly profils = new Map<number, Profil>();
  readonly presence = new Map<number, Presence>();
  /** Sièges présents (annonces du serveur) et membres du groupe chiffré. */
  presents = new Set<number>();
  membres: number[] = [];
  /** « Écrit » : siège → fin de l'indication (ms, horloge de l'appareil). */
  readonly ecrit = new Map<number, number>();
  /** Ce que fait chaque siège de `ecrit` : écrit, enregistre un vocal, envoie un fichier (lot 4). */
  readonly activites = new Map<number, "texte" | "vocal" | "fichier">();
  /** Notre pseudonyme refusé (déjà pris par un siège antérieur) : l'écran renvoie au champ. */
  pseudoRefuse = false;
  createurSiege = 0;
  #parId = new Map<string, Bulle>();
  #parLocal = new Map<number, Bulle>();
  #n = 0;
  #changement: () => void = () => undefined;

  constructor(
    public moi: number,
    private readonly cleUnicite: (p: string) => string,
    private readonly maintenant: () => number = () => Date.now(),
  ) {}

  /** Appelé après chaque changement (l'état des écrans s'y abonne). */
  surChangement(f: () => void): void {
    this.#changement = f;
  }
  #change(): void {
    this.#changement();
  }

  bulle(id: string): Bulle | undefined {
    return this.#parId.get(id);
  }

  /** Nom affiché d'un siège : son pseudonyme accepté, sinon « Participant N » (N = siège + 1). */
  nom(siege: number): { pseudo: string | null; numero: number } {
    return { pseudo: this.profils.get(siege)?.pseudo ?? null, numero: siege + 1 };
  }

  // Le serveur redonne un siège libéré (départ, exclusion) au prochain arrivant : les messages et
  // lignes de l'ancien occupant gardent SON nom et SA couleur, figés à son départ, jamais ceux du
  // suivant (sinon un message serait attribué à quelqu'un d'autre). Gardé sur l'élément lui-même :
  // l'écran en fait des copies.
  /** Nom de l'auteur d'un élément du fil (figé si son siège a été libéré depuis). */
  nomDe(e: Element): { pseudo: string | null; numero: number } {
    return e.fige ? { pseudo: e.fige.pseudo, numero: e.siege + 1 } : this.nom(e.siege);
  }
  couleurDe(e: Element): number {
    return e.fige?.couleur ?? this.couleur(e.siege);
  }
  // Écart entre le groupe et le serveur (v3) : un siège encore dans le groupe chiffré
  // (`membres`) mais absent de la liste du serveur depuis plus de ECART_MS. Le nom gardé est celui
  // de l'ancien occupant (son profil est oublié à son départ).
  readonly #ecart = new Map<number, { depuis: number; pseudo: string | null }>();
  #suivreEcart(): void {
    for (const s of [...this.#ecart.keys()]) if (!this.membres.includes(s) || this.presents.has(s)) this.#ecart.delete(s);
    for (const s of this.membres) if (s !== this.moi && !this.presents.has(s) && !this.#ecart.has(s)) this.#ecart.set(s, { depuis: this.maintenant(), pseudo: this.profils.get(s)?.pseudo ?? null });
  }
  /** Sièges à signaler « encore dans le groupe chiffré » (plus de ECART_MS d'écart). */
  encoreDansLeGroupe(): { siege: number; pseudo: string | null; numero: number }[] {
    const t = this.maintenant();
    return [...this.#ecart].filter(([, e]) => t - e.depuis > ECART_MS).map(([siege, e]) => ({ siege, pseudo: e.pseudo, numero: siege + 1 }));
  }
  #liberer(siege: number): void {
    // Écart noté AVANT d'oublier le profil : l'alerte garde le nom de l'ancien occupant.
    this.#suivreEcart();
    const f: Fige = { pseudo: this.profils.get(siege)?.pseudo ?? null, couleur: this.couleur(siege) };
    for (const e of this.elements) if (e.siege === siege && !e.fige) e.fige = f;
    this.profils.delete(siege);
    this.avatars.delete(siege);
    this.presence.delete(siege);
    this.#refondus.delete(siege);
  }
  couleur(siege: number): number {
    return this.profils.get(siege)?.couleur ?? siege % COULEURS;
  }

  /** Plus petit indice de couleur libre parmi les présents (§39.4 point 5). */
  couleurLibre(): number {
    const prises = new Set([...this.profils].filter(([s]) => s !== this.moi && this.presents.has(s)).map(([, p]) => p.couleur));
    for (let i = 0; i < COULEURS; i++) if (!prises.has(i)) return i;
    return this.moi % COULEURS;
  }

  /** Clés d'unicité déjà prises par les autres présents (contrôle pendant la saisie du pseudonyme). */
  pseudoPris(p: string): boolean {
    let k: string;
    try {
      k = this.cleUnicite(p);
    } catch {
      return false;
    }
    if (this.#contestes.has(k)) return true; // disputé entre deux anciens (P1) : personne ne le prend
    for (const [s, pr] of this.profils) if (s !== this.moi && this.presents.has(s) && pr.pseudo !== null && this.cleUnicite(pr.pseudo) === k) return true;
    return false;
  }

  #sys(e: SansCle<Systeme>): void {
    this.elements.push({ ...e, cle: `s${++this.#n}` } as Systeme);
  }

  // --- Annonces du serveur, groupe ---------------------------------------------------------------

  liste(sieges: number[], createur: number): void {
    // Membres déjà là à notre arrivée (première liste seulement ; une reprise n'y touche pas).
    this.#anciens ??= new Set(sieges.filter((s) => s !== this.moi));
    this.presents = new Set(sieges);
    this.createurSiege = createur;
    this.#suivreEcart();
    this.#change();
  }
  arrivee(siege: number): void {
    this.presents.add(siege);
    this.#suivreEcart();
    this.#change();
  }
  depart(siege: number, exclusion = false): void {
    this.#partis.add(siege);
    if (this.presents.delete(siege) || exclusion) this.#sys({ k: "sys", quoi: exclusion ? "exclusion" : "depart", siege });
    this.#liberer(siege);
    this.ecrit.delete(siege);
    this.#change();
  }
  /**
   * Notre siège change (nouvelle entrée ; créateur qui retrouve ses droits, 32) :
   * l'ancien est rendu sans ligne (le départ annoncé ensuite n'en ajoute pas), son profil oublié
   * (notre pseudonyme n'y est plus « pris ») ; les messages de l'ancien occupant du nouveau siège
   * gardent son nom et sa couleur (figés). Notre profil est renvoyé par l'appelant.
   */
  changerDeSiege(siege: number): void {
    if (siege === this.moi) return;
    const ancien = this.moi;
    this.presents.delete(ancien);
    this.#liberer(ancien);
    this.#liberer(siege);
    this.moi = siege;
    this.presents.add(siege);
    this.#change();
  }
  presenceDe(siege: number, p: Presence): void {
    this.presence.set(siege, p);
    this.#change();
  }

  /**
   * Sièges sortis du groupe chiffré sans départ ni retrait (groupe refondé : exclusion,
   * nouvelle invitation, renouvellement) : quand ils y reviennent, ce n'est pas une arrivée
   * (CONV-17, aucune ligne « a rejoint » fantôme). Un départ ou une exclusion les oublie.
   */
  readonly #refondus = new Set<number>();

  /** Commit fusionné : arrivées, départs, reprises, créateur revenu (34). */
  groupe(e: { ajoutes: number[]; retires: number[]; createurRevenu: boolean; membres: number[] }): void {
    for (const s of this.membres) if (!e.membres.includes(s) && !e.retires.includes(s) && this.presents.has(s)) this.#refondus.add(s);
    for (const s of e.retires) this.#refondus.delete(s);
    for (const s of e.retires) this.#partis.add(s);
    // Revenu sans Commit vu ici (notre propre entrée par Welcome) : plus « en refondation ».
    for (const s of e.membres) if (!e.ajoutes.includes(s)) this.#refondus.delete(s);
    this.membres = e.membres;
    this.#suivreEcart();
    if (e.createurRevenu) this.#sys({ k: "sys", quoi: "createur", siege: this.createurSiege });
    for (const s of e.ajoutes) {
      if (s === this.moi) continue;
      if (this.#refondus.delete(s)) continue; // déjà là avant la refondation : pas une arrivée
      if (e.retires.includes(s)) {
        this.#sys({ k: "sys", quoi: "retour", siege: s });
        if (!(e.createurRevenu && s === this.createurSiege)) {
          this.#sys({ k: "sys", quoi: "code", siege: s });
        }
      } else this.#sys({ k: "sys", quoi: "arrivee", siege: s });
    }
    this.#change();
  }

  /** Le serveur a effacé la trame de rang `cible` (règles 1 à 3) : le message quitte l'écran. */
  efface(cible: number): void {
    const i = this.elements.findIndex((x) => x.k === "bulle" && x.seq === cible);
    if (i < 0) return;
    const b = this.elements[i] as Bulle;
    // Message d'un autre jamais vu ici : le serveur ne l'efface avant la lecture de ce siège qu'à
    // 24 h (un retrait n'envoie pas de 0x0E) ; il est donc compté dans un 0x11 (expires). Rang
    // déjà vu au dernier accueil : peut-être un renvoi, compté par le serveur avant cet accueil.
    if (!b.moi && !b.retire && !this.vuLe.has(b.cle)) {
      this.#expiresConnus++;
      if (cible <= this.#expiresPoint) this.#expiresDouteux = true;
    }
    this.elements.splice(i, 1);
    if (b.id) this.#parId.delete(b.id);
    oublierDecoupe(b.texte);
    this.#change();
  }

  // --- Nos messages ------------------------------------------------------------------------------

  /** Message envoyé par nous : affiché tout de suite, en attente. */
  envoye(local: number, m: { sorte: Sorte; texte: string; cite?: string | null }, regle: Regle): void {
    const b: Bulle = {
      k: "bulle",
      cle: `l${local}`,
      id: null,
      seq: null,
      local,
      siege: this.moi,
      moi: true,
      texte: m.texte,
      cite: m.cite ?? null,
      modifie: false,
      retire: false,
      heureMs: this.maintenant(),
      regle,
      epoque: null,
      etat: "envoi",
      echec: null,
      attendus: this.membres.filter((s) => s !== this.moi),
      recus: [],
      vus: [],
      ouverts: [],
      telecharges: [],
      heures: heuresVides(),
      envoyeMs: null,
      reactions: [],
      piece: null,
    };
    this.elements.push(b);
    this.#parLocal.set(local, b);
    this.#change();
  }
  chiffre(local: number, id: Uint8Array): void {
    const b = this.#parLocal.get(local);
    if (!b) return;
    b.id = hex(id);
    this.#parId.set(b.id, b);
    b.attendus = this.membres.filter((s) => s !== this.moi);
    this.#change();
  }
  accepte(local: number, seq: number): void {
    if (this.#regleEnVol?.local === local) {
      if (seq > this.#regleSeq) {
        this.#regleSeq = seq;
        this.#regleRecue = this.#regleEnVol.regle;
      }
      this.#regleEnVol = null;
    }
    const b = this.#parLocal.get(local);
    if (!b) return;
    b.seq = seq;
    b.etat = "envoye";
    b.envoyeMs ??= this.maintenant();
    // Expéditeur (9 décembre, remplace « dès l'envoi ») : son compte à rebours ne part qu'une fois
    // le message vu de tous ses lecteurs attendus, ou 24 h après l'envoi (`debutExpediteur`).
    this.#parLocal.delete(local);
    this.#change();
  }
  echec(local: number, code: string): void {
    if (this.#regleEnVol?.local === local) {
      this.#regleEnVol = null;
      this.#change();
    }
    const b = this.#parLocal.get(local);
    if (!b) return;
    b.etat = "echec";
    b.echec = code;
    this.#change();
  }
  /** Notre modification ou notre retrait, appliqués tout de suite chez nous. */
  modifierLocal(id: string, texte: string): void {
    const b = this.#parId.get(id);
    if (!b || !b.moi || b.retire) return;
    oublierDecoupe(b.texte);
    b.texte = texte;
    b.modifie = true;
    this.#change();
  }
  /** Le message d'identifiant `id` (hexadécimal) a été retiré par son auteur. */
  estRetire(id: string): boolean {
    return this.#parId.get(id)?.retire === true;
  }
  retirerLocal(id: string): void {
    const b = this.#parId.get(id);
    if (!b || !b.moi) return;
    this.#retirer(b);
  }
  reagirLocal(id: string, emoji: string): void {
    const b = this.#parId.get(id);
    if (b) this.#reaction(b, this.moi, emoji);
  }

  // --- Messages reçus ----------------------------------------------------------------------------

  /**
   * Message déchiffré (événement `message` du client). Rend ce que l'appelant doit accuser :
   * `recu` (identifiant à accuser) pour un texte ou une réponse d'un autre siège, sinon null.
   */
  message(seq: number, siege: number, epoque: number, env: EnveloppeRecue): { recu: Uint8Array } | null {
    const m = env.message;
    const id = hex(env.id);
    const autre = siege !== this.moi;
    // Heure écrite par l'appareil d'un autre membre (horloge fausse ou mensongère) : bornée à
    // l'affichage, de HEURE_AVANT_MS avant à HEURE_APRES_MS après la nôtre.
    if (autre) {
      const t = this.maintenant();
      env = { ...env, heureMs: Math.min(Math.max(env.heureMs, t - HEURE_AVANT_MS), t + HEURE_APRES_MS) };
    }
    if (this.#regleSeq === 0 && env.regle >= 1 && (m.k === "texte" || m.k === "reponse")) this.#regleRecue = env.regle;
    switch (m.k) {
      case "texte":
      case "reponse": {
        if (this.#parId.has(id)) return null; // doublon : le premier en ordre seq gagne
        this.ecrit.delete(siege);
        const b: Bulle = {
          k: "bulle",
          cle: id,
          id,
          seq,
          local: null,
          siege,
          moi: !autre,
          texte: m.x,
          cite: m.k === "reponse" ? hex(m.cible) : null,
          modifie: false,
          retire: false,
          heureMs: env.heureMs,
          regle: env.regle,
          epoque,
          etat: "envoye",
          echec: null,
          attendus: this.membres.filter((s) => s !== siege),
          recus: [],
          vus: [],
          ouverts: [],
          telecharges: [],
          heures: heuresVides(),
          envoyeMs: null,
          reactions: [],
          piece: null,
        };
        this.elements.push(b);
        this.#parId.set(id, b);
        this.#change();
        return autre ? { recu: env.id } : null;
      }
      case "modif": {
        const b = this.#parId.get(hex(m.cible));
        if (!b || b.siege !== siege || b.retire) return null; // auteur seul
        oublierDecoupe(b.texte);
        b.texte = m.x;
        b.modifie = true;
        this.#change();
        return null;
      }
      case "retrait": {
        const b = this.#parId.get(hex(m.cible));
        if (!b || b.siege !== siege) return null;
        this.#retirer(b);
        return null;
      }
      case "reaction": {
        const b = this.#parId.get(hex(m.cible));
        if (b) this.#reaction(b, siege, m.emoji);
        return null;
      }
      case "recu":
      case "vu": {
        for (const i of m.ids) {
          const b = this.#parId.get(hex(i));
          if (!b || !b.moi || !b.attendus.includes(siege)) continue;
          if (!b.recus.includes(siege)) b.recus.push(siege);
          if (m.k === "vu" && !b.vus.includes(siege)) {
            b.vus.push(siege);
            b.vuLocalMs = this.maintenant();
          }
          noter(b.heures.recu, siege, env.heureMs);
          if (m.k === "vu") noter(b.heures.vu, siege, env.heureMs);
        }
        this.#change();
        return null;
      }
      case "piece_ouverte":
      case "piece_telechargee": {
        // Accusés d'une pièce (v3 §14.2) : de nos pièces seulement, d'un lecteur attendu. Ouvrir
        // ou télécharger vaut aussi « reçu » et « vu ».
        for (const i of m.ids) {
          const b = this.#parId.get(hex(i));
          if (!b || !b.moi || !b.piece || !b.attendus.includes(siege)) continue;
          const l = m.k === "piece_ouverte" ? b.ouverts : b.telecharges;
          if (!l.includes(siege)) l.push(siege);
          if (!b.recus.includes(siege)) b.recus.push(siege);
          if (!b.vus.includes(siege)) {
            b.vus.push(siege);
            b.vuLocalMs = this.maintenant();
          }
          noter(m.k === "piece_ouverte" ? b.heures.ouvert : b.heures.telecharge, siege, env.heureMs);
          noter(b.heures.recu, siege, env.heureMs);
          noter(b.heures.vu, siege, env.heureMs);
        }
        this.#change();
        return null;
      }
      case "ecrit":
      case "activite":
        if (autre) {
          this.ecrit.set(siege, this.maintenant() + 6_000);
          this.activites.set(siege, m.k === "activite" ? m.a : "texte");
          this.#change();
        }
        return null;
      case "piece": {
        if (this.#parId.has(id)) return null;
        this.ecrit.delete(siege); // le message est arrivé : « … écrit » s'efface (CONV-10)
        const b = this.#nouvelle(id, seq, siege, epoque, env, "", null);
        b.piece = { nom: m.nom, mime: m.mime, taille: m.taille, sorte: m.sorte, dureeMs: m.dureeMs, ref: { r: m.r, piece: m.piece, palier: m.palier }, progres: null };
        this.elements.push(b);
        this.#parId.set(id, b);
        this.#change();
        return autre ? { recu: env.id } : null;
      }
      case "inconnu": {
        // Sorte d'une version plus récente : son texte de secours, comme un texte (20 décembre
        // 2026) ; sans texte de secours (contrôle, signal) : ignorée.
        if (m.x === undefined || this.#parId.has(id)) return null;
        this.ecrit.delete(siege);
        const b = this.#nouvelle(id, seq, siege, epoque, env, m.x, null);
        this.elements.push(b);
        this.#parId.set(id, b);
        this.#change();
        return autre ? { recu: env.id } : null;
      }
      case "profil":
        this.#profil(seq, siege, m.pseudo, m.couleur);
        this.avatars.set(siege, m.avatar);
        return null;
      case "carnet":
        this.carnet(seq, m.p);
        return null;
      case "regle":
        // Règle d'effacement du salon (v3 §5) : tout participant la change ; elle vaut pour les
        // messages envoyés ensuite (chacun garde la sienne). La plus récente en ordre seq gagne.
        if (seq > this.#regleSeq && m.regle >= 1) {
          this.#regleSeq = seq;
          this.#regleRecue = m.regle;
          this.#sys({ k: "sys", quoi: "regle", siege, regle: m.regle });
          this.#change();
        }
        return null;
      default:
        return null; // depart, rotation
    }
  }

  /**
   * Règle d'effacement des prochains messages : celle du dernier message
   * `regle` lu, sinon celle du dernier message reçu, sinon 5 min (défaut de l'écran).
   */
  get regle(): Regle {
    return this.#regleEnVol?.regle ?? this.#regleRecue;
  }
  #regleRecue: Regle = 2;
  #regleSeq = 0;
  /** Notre changement pas encore accepté : il l'emporte chez nous jusqu'à son rang. */
  #regleEnVol: { local: number; regle: Regle } | null = null;

  /** Notre changement de règle, appliqué tout de suite chez nous (l'écho n'est pas relu). */
  regleLocale(local: number, r: Regle): void {
    this.#regleEnVol = { local, regle: r };
    this.#sys({ k: "sys", quoi: "regle", siege: this.moi, regle: r });
    this.#change();
  }

  /** Instant où cet appareil a vu chaque message (compte à rebours local, `etatEffacement`). */
  readonly vuLe = new Map<string, number>();

  /** Sièges partis ou exclus depuis notre arrivée : plus attendus comme lecteurs de nos messages. */
  readonly #partis = new Set<number>();

  /**
   * Départ du compte à rebours de NOTRE message (effacement après lecture, côté expéditeur,
   * décision du 9 décembre) : rien tant qu'un lecteur attendu (présent à l'envoi, ni parti ni
   * exclu depuis) ne l'a pas vu ; puis l'heure locale de réception du dernier « vu » ; au plus
   * tard 24 h après l'envoi. Une fois fixé (`vuLe`), il ne bouge plus : jamais repoussé.
   */
  debutExpediteur(b: Bulle, maintenantMs: number): number | null {
    if (!b.moi) return null;
    const fixe = this.vuLe.get(b.cle);
    if (fixe !== undefined) return fixe;
    if (b.envoyeMs === null) return null;
    const plafond = b.envoyeMs + PLAFOND_LECTURE_MS;
    const attendus = b.attendus.filter((s) => !this.#partis.has(s));
    let d: number | null = null;
    if (attendus.every((s) => b.vus.includes(s))) d = Math.min(b.vuLocalMs ?? b.envoyeMs, plafond);
    else if (maintenantMs >= plafond) d = plafond;
    if (d !== null) this.vuLe.set(b.cle, d);
    return d;
  }
  /**
   * Après un rechargement (journal relu) : nos messages dont le compte à rebours n'était pas parti
   * partent de leur heure d'envoi : un « vu » parti pendant l'absence est perdu (accusés volatils).
   * Dans le doute, plus tôt, jamais plus tard.
   */
  departsApresRechargement(): void {
    for (const el of this.elements) if (el.k === "bulle" && el.moi && el.regle !== 0 && !this.vuLe.has(el.cle)) this.vuLe.set(el.cle, el.heureMs);
    this.#change();
  }
  /** Lecteurs attendus de notre message qui l'ont vu, sur ceux encore attendus (« 1/3 lu »). */
  lecture(b: Bulle): { vus: number; attendus: number } {
    const attendus = b.attendus.filter((s) => !this.#partis.has(s));
    return { vus: attendus.filter((s) => b.vus.includes(s)).length, attendus: attendus.length };
  }
  /** Accusés d'un de nos messages, gardés avec le journal : au retour, il reste « Reçu » ou « Vu ». */
  accuses(seq: number): Accuses | null {
    const b = this.#notre(seq);
    if (!b) return null;
    const { recu, vu, ouvert, telecharge } = b.heures;
    return [[...b.attendus], [...recu], [...vu], [...ouvert], [...telecharge]];
  }
  remettreAccuses(seq: number, [attendus, recu, vu, ouvert, telecharge]: Accuses): void {
    const b = this.#notre(seq);
    if (!b) return;
    b.heures = { recu: new Map(recu), vu: new Map(vu), ouvert: new Map(ouvert), telecharge: new Map(telecharge) };
    b.attendus = [...attendus];
    b.recus = [...b.heures.recu.keys()];
    b.vus = [...b.heures.vu.keys()];
    b.ouverts = [...b.heures.ouvert.keys()];
    b.telecharges = [...b.heures.telecharge.keys()];
  }
  #notre(seq: number): Bulle | undefined {
    return this.elements.find((e): e is Bulle => e.k === "bulle" && e.moi && e.seq === seq);
  }
  marquerVu(cle: string, ms: number): void {
    if (!this.vuLe.has(cle)) this.vuLe.set(cle, ms);
    this.#change();
  }

  /** Membres présents à notre arrivée, et pseudonymes qu'ils se sont disputés (P1) : clés d'unicité. */
  #anciens: Set<number> | null = null;
  readonly #contestes = new Set<string>();

  /** Code du salon comparé ici (« J'ai comparé ce code »), ou null ; sans effet dès que le code
   *  change (arrivée, départ, nouvelle clé). */
  verifie: string | null = null;

  /**
   * Carnet des profils (SALON-ACCES-5) : profils signés par leur siège (le moteur a retiré ceux
   * dont la signature n'est pas celle du membre actuel). Ne remplit que les sièges sans profil :
   * un profil reçu du siège lui-même compte toujours plus. Même règle d'unicité qu'un profil, au
   * rang du carnet.
   */
  carnet(seq: number, profils: readonly { siege: number; pseudo: string; couleur: number }[]): void {
    for (const p of profils) {
      if (p.siege === this.moi || this.profils.has(p.siege)) continue;
      this.#profil(seq, p.siege, p.pseudo, p.couleur);
    }
  }

  /** Premier invité : siège 1, seul avec le créateur ; aucun message d'avant son arrivée ne lui est annoncé. */
  premierInvite(): boolean {
    return this.moi === 1 && this.presents.size === 2 && this.presents.has(this.createurSiege);
  }

  /** Les messages d'avant ne sont pas lisibles sur cet appareil (arrivée, ou retour sans état gardé) : une ligne, une fois. */
  historique(sorte: "arrivee" | "retour"): void {
    if (this.elements.some((e) => e.k === "sys" && e.quoi === "historique" && e.sorte === sorte)) return;
    this.#sys({ k: "sys", quoi: "historique", siege: this.moi, sorte });
    this.#change();
  }

  /**
   * 0x11 (décisions du propriétaire du 6 décembre) : le serveur dit seulement combien de trames
   * attendues par ce siège ont été effacées à 24 h sans sa lecture, depuis son dernier accueil.
   * Il ne peut pas les distinguer (tout est chiffré) : des messages, mais aussi des réactions,
   * modifications ou retraits que cet appareil n'a jamais reçus pendant son absence. Une
   * réaction, une modification ou un retrait REÇUS ici n'y sont jamais (lus, 0x05, dès qu'ils
   * sont appliqués : salon.svelte.ts), nos propres trames non plus : il n'y a rien de connu à
   * retirer de ce nombre. L'appareil compte en revanche, entre deux accueils, les messages
   * d'autres qu'il avait reçus sans les voir et que le serveur a effacés pendant qu'il était là
   * (0x0E : efface). Le nombre s'affiche seulement s'il est égal à celui du serveur : chaque
   * trame comptée est alors un de ces messages. Sinon (absence pendant laquelle des trames
   * inconnues ont expiré, page rechargée depuis le dernier accueil, 0x0E d'un rang déjà vu à
   * l'accueil : renvoi ou effacement tardif, qu'on ne sait pas rattacher au bon accueil) :
   * « Des messages ont expiré avant votre retour », sans nombre, plutôt qu'un nombre qui pourrait
   * compter des réactions.
   */
  expires(n: number): void {
    if (!Number.isSafeInteger(n) || n <= 0) return;
    const a = this.#expiresAvant;
    this.#sys({ k: "sys", quoi: "expires", siege: this.moi, n: a && !a.douteux && a.n === n ? n : null });
    this.#change();
  }

  /**
   * Début d'un accueil (0x0D, rang `point` : rien d'avant n'est renvoyé) : le compte du serveur
   * repart de zéro, celui de l'appareil aussi ; le compte fini sert au 0x11 de cet accueil.
   */
  accueil(point: number): void {
    this.#expiresAvant = { n: this.#expiresConnus, douteux: this.#expiresDouteux };
    this.#expiresConnus = 0;
    this.#expiresDouteux = false;
    this.#expiresPoint = point;
  }
  /** Messages d'autres reçus ici sans être vus, effacés par le serveur depuis le dernier accueil. */
  #expiresConnus = 0;
  /** Compte incomplet ou mal rattaché : début inconnu (page ouverte après l'accueil précédent), ou 0x0E d'un rang ≤ point. */
  #expiresDouteux = true;
  #expiresPoint = 0;
  #expiresAvant: { n: number; douteux: boolean } | null = null;

  /** Invitation changée (rotation) : ligne chez tous ; les codes restent (refonder). */
  invitationChangee(): void {
    this.#sys({ k: "sys", quoi: "invitation", siege: this.createurSiege });
    this.#change();
  }

  /** Salon renommé par le créateur pendant la conversation (CONV-13) : ligne chez tous. */
  renomme(nom: string): void {
    this.#sys({ k: "sys", quoi: "nom", siege: this.createurSiege, nom });
    this.#change();
  }

  /**
   * Mentions (v3 §9 point 3 ; décision du propriétaire du 6 décembre, campagne d'essais, n° 25) :
   * siège présent dont le pseudonyme a la même clé d'unicité que `nom` (« @Chloe » vaut
   * « Chloé »), ou null.
   */
  siegeMentionne(nom: string): number | null {
    let k: string;
    try {
      k = this.cleUnicite(nom);
    } catch {
      return null;
    }
    for (const [s, p] of this.profils) {
      if (!this.presents.has(s) || p.pseudo === null) continue;
      try {
        if (this.cleUnicite(p.pseudo) === k) return s;
      } catch {
        // pseudonyme illisible : ignoré
      }
    }
    return null;
  }
  /** Un message d'un autre qui nous mentionne (« @notre pseudonyme »). */
  mentionneMoi(b: Bulle): boolean {
    if (b.moi || b.retire || b.texte === "") return false;
    return morceaux(b.texte).some((m) => m.mention === true && this.siegeMentionne(m.t.slice(1)) === this.moi);
  }

  /** Alerte du salon lui-même avant sa fin (calculée sur l'appareil, fermeture.ts). */
  fermeture(minutes: number): void {
    this.#sys({ k: "sys", quoi: "fermeture", siege: this.moi, minutes });
    this.#change();
  }

  /** Événement d'un appel, en ligne système (§3 du 9 décembre) ; local à cet appareil. */
  appel(sorte: SorteAppel, siege: number, video: boolean, dureeS?: number): void {
    this.#sys({ k: "sys", quoi: "appel", siege, sorte, video, ...(dureeS === undefined ? {} : { dureeS }) });
    this.#change();
  }

  /** Renouvellement (0x10) : tout ce qui est de rang ≤ départ quitte l'écran ; les codes sont à revérifier. */
  renouveler(depart: number): string[] {
    const partis: string[] = [];
    for (let i = this.elements.length - 1; i >= 0; i--) {
      const e = this.elements[i]!;
      if (e.k === "bulle" && e.seq !== null && e.seq <= depart) {
        this.elements.splice(i, 1);
        if (e.id) this.#parId.delete(e.id);
        oublierDecoupe(e.texte);
        partis.push(e.cle);
      } else if (e.k === "sys") {
        // « Toute la conversation a été effacée » : les lignes d'arrivées, départs, réglages
        // partent aussi (CONV-18) ; le fil repart de la seule ligne du renouvellement.
        this.elements.splice(i, 1);
      }
    }
    this.verifie = null;
    this.#sys({ k: "sys", quoi: "renouvellement", siege: this.createurSiege });
    this.#change();
    return partis;
  }

  #nouvelle(id: string, seq: number, siege: number, epoque: number, env: EnveloppeRecue, texte: string, cite: string | null): Bulle {
    return {
      k: "bulle",
      cle: id,
      id,
      seq,
      local: null,
      siege,
      moi: siege === this.moi,
      texte,
      cite,
      modifie: false,
      retire: false,
      heureMs: env.heureMs,
      regle: env.regle,
      epoque,
      etat: "envoye",
      echec: null,
      attendus: this.membres.filter((s) => s !== siege),
      recus: [],
      vus: [],
      ouverts: [],
      telecharges: [],
      heures: heuresVides(),
      envoyeMs: null,
      reactions: [],
      piece: null,
    };
  }

  /** Avatar annoncé par chaque siège (profil), ou null : initiale sur sa couleur (v3 §7.2). */
  readonly avatars = new Map<number, { r: Uint8Array; piece: Uint8Array; palier: number } | null>();

  /** Notre pièce en cours d'envoi (numéro local négatif, tant qu'elle n'est pas chiffrée). */
  pieceEnvoi(local: number, p: Omit<PieceInfo, "ref" | "progres">): void {
    this.envoye(local, { sorte: "texte", texte: "" }, 0);
    const b = this.#parLocal.get(local)!;
    b.piece = { ...p, ref: null, progres: 0 };
    this.#change();
  }
  progresPiece(local: number, f: number, ref?: PieceInfo["ref"]): void {
    const b = this.#parLocal.get(local);
    if (!b?.piece) return;
    b.piece.progres = f;
    if (ref) b.piece.ref = ref;
    this.#change();
  }
  /** « Réessayer » une de nos pièces en échec (SM-4) : de nouveau en cours d'envoi. */
  reessayerPiece(local: number): void {
    const b = this.#parLocal.get(local);
    if (!b?.piece || b.piece.ref !== null) return;
    b.etat = "envoi";
    b.echec = null;
    b.piece.progres = 0;
    this.#change();
  }
  /**
   * « Annuler » ou « Retirer » une de nos pièces dont le message n'est pas parti (SM-4, SM-8) :
   * la bulle quitte le fil ; rien n'a été annoncé aux autres.
   */
  oublierPieceLocale(local: number): void {
    const b = this.#parLocal.get(local);
    if (!b?.piece || b.piece.ref !== null || b.id !== null) return;
    this.#parLocal.delete(local);
    const i = this.elements.indexOf(b);
    if (i >= 0) this.elements.splice(i, 1);
    this.#change();
  }
  /** Le message de la pièce part : son numéro local devient celui du client. */
  rattacher(ancien: number, local: number): void {
    const b = this.#parLocal.get(ancien);
    if (!b) return;
    this.#parLocal.delete(ancien);
    b.local = local;
    if (b.piece) b.piece.progres = null;
    this.#parLocal.set(local, b);
  }

  #retirer(b: Bulle): void {
    b.retire = true;
    oublierDecoupe(b.texte);
    b.texte = "";
    b.reactions = [];
    b.piece = null; // la pièce quitte aussi l'écran (sa trame et sa pièce quittent le serveur)
    this.#change();
  }

  /** Une réaction par siège : une nouvelle remplace la sienne, la même la retire. */
  #reaction(b: Bulle, siege: number, emoji: string): void {
    if (b.retire) return;
    const avant = b.reactions.find((r) => r.sieges.includes(siege));
    if (avant) avant.sieges = avant.sieges.filter((s) => s !== siege);
    if (avant?.emoji !== emoji) {
      const r = b.reactions.find((x) => x.emoji === emoji);
      if (r) r.sieges.push(siege);
      else b.reactions.push({ emoji, sieges: [siege] });
    }
    b.reactions = b.reactions.filter((r) => r.sieges.length > 0);
    this.#change();
  }

  /**
   * Notre profil, appliqué chez nous (l'écho de notre propre message n'est pas relu par le
   * moteur) : rang inconnu tant que le serveur ne l'a pas accepté (`seq` absent : après tous les
   * autres), puis le rang de notre trame (`0x0F`), pour la même règle d'unicité que chez les autres.
   */
  monProfil(pseudo: string, couleur: number, seq = Number.MAX_SAFE_INTEGER): void {
    const avant = this.profils.get(this.moi);
    if (avant && avant.seq < seq && avant.pseudo === pseudo) return;
    this.profils.delete(this.moi);
    this.#profil(seq, this.moi, pseudo, couleur);
    if (avant?.pseudo && avant.pseudo !== pseudo && this.profils.get(this.moi)?.pseudo === pseudo) this.#sys({ k: "sys", quoi: "pseudo", siege: this.moi, avant: avant.pseudo, apres: pseudo });
  }

  #profil(seq: number, siege: number, pseudo: string, couleur: number): void {
    const avant = this.profils.get(siege);
    if (avant && avant.seq >= seq) return;
    let k: string;
    try {
      k = this.cleUnicite(pseudo);
    } catch {
      return;
    }
    // Unicité : déjà pris par un autre siège présent, annoncé avant → refusé.
    let pris = false;
    let titulaire = -1;
    for (const [s, p] of this.profils)
      if (s !== siege && this.presents.has(s) && p.pseudo !== null && p.seq < seq && this.cleUnicite(p.pseudo) === k) {
        pris = true;
        titulaire = s;
      }
    // P1 : deux membres déjà là à notre arrivée se disputent un pseudonyme → aucun ne le garde.
    const ancien = (x: number) => this.#anciens?.has(x) === true;
    if (ancien(siege) && ((pris && ancien(titulaire)) || this.#contestes.has(k))) {
      const nouveau = !this.#contestes.has(k);
      this.#contestes.add(k);
      const t = pris ? this.profils.get(titulaire) : undefined;
      if (t) this.profils.set(titulaire, { ...t, pseudo: null });
      this.profils.set(siege, { pseudo: null, couleur: Number.isInteger(couleur) && couleur >= 0 && couleur < COULEURS ? couleur : siege % COULEURS, seq });
      if (nouveau) this.#sys({ k: "sys", quoi: "double", siege });
      this.#change();
      return;
    }
    const accepte = pris ? null : pseudo;
    if (siege === this.moi) this.pseudoRefuse = pris;
    this.profils.set(siege, { pseudo: accepte, couleur: Number.isInteger(couleur) && couleur >= 0 && couleur < COULEURS ? couleur : siege % COULEURS, seq });
    if (avant?.pseudo && accepte && avant.pseudo !== accepte) this.#sys({ k: "sys", quoi: "pseudo", siege, avant: avant.pseudo, apres: accepte });
    this.#change();
  }

  // --- Lecture -----------------------------------------------------------------------------------

  /** Ce que fait un siège qui « écrit » : texte, vocal ou fichier. */
  activite(siege: number): "texte" | "vocal" | "fichier" {
    return this.activites.get(siege) ?? "texte";
  }

  /** Sièges qui écrivent en ce moment (hors soi). */
  ecrivent(): number[] {
    const t = this.maintenant();
    return [...this.ecrit].filter(([s, fin]) => fin > t && s !== this.moi).map(([s]) => s);
  }

  /** Coches d'un de nos messages : envoyé (une), reçu par tous (deux), vu par tous (deux, couleur). */
  /** Fiche « Infos » d'un de nos messages : envoi, puis chaque lecteur attendu ; null sinon. */
  infos(b: Bulle): { envoyeMs: number | null; lecteurs: LigneInfos[] } | null {
    if (!b.moi) return null;
    const h = (m: Map<number, number>, s: number) => m.get(s) ?? null;
    return { envoyeMs: b.envoyeMs, lecteurs: b.attendus.map((s) => ({ siege: s, recu: h(b.heures.recu, s), vu: h(b.heures.vu, s), ouvert: h(b.heures.ouvert, s), telecharge: h(b.heures.telecharge, s) })) };
  }
  coche(b: Bulle): "attente" | "envoye" | "recu" | "vu" | "echec" {
    if (b.etat === "echec") return "echec";
    if (b.etat === "envoi") return "attente";
    if (b.attendus.length > 0 && b.attendus.every((s) => b.vus.includes(s))) return "vu";
    if (b.attendus.length > 0 && b.attendus.every((s) => b.recus.includes(s))) return "recu";
    return "envoye";
  }
}

const PONCTUATION_FINALE = ".,;:!?)]»’'";
/** Morceau d'un texte affiché : lien `https?`, mention « @pseudo » (sans le lien), ou texte. */
export type Morceau = { lien: boolean; t: string; mention?: true };
/** Découpes déjà faites (un texte reçu ne change pas) : le fil est redessiné à chaque événement. */
const decoupes = new Map<string, readonly Morceau[]>();
const DECOUPES_MAX = 2000;

/**
 * Texte qui quitte l'écran (effacé, modifié, renouvellement) : retiré du cache, pour qu'il ne
 * reste pas dans la mémoire de l'onglet (audit du 5 décembre).
 */
export function oublierDecoupe(texte: string): void {
  decoupes.delete(texte);
}

/** Salon oublié (fin, départ, exclusion, page quittée) : plus aucun texte gardé. */
export function oublierDecoupes(): void {
  decoupes.clear();
}

/**
 * Morceaux d'un texte : liens `https?://` cliquables, le reste en texte (aucun Markdown, §39.5).
 * Coût linéaire et résultat gardé (une longue ponctuation finale coûtait
 * un temps quadratique, recalculé pour chaque bulle à chaque changement du fil).
 */
export function morceaux(texte: string): readonly Morceau[] {
  const deja = decoupes.get(texte);
  if (deja) return deja;
  const r = Object.freeze(decouper(texte));
  if (decoupes.size >= DECOUPES_MAX) decoupes.delete(decoupes.keys().next().value!);
  decoupes.set(texte, r);
  return r;
}

/**
 * Mention : « @ » qui ne suit ni lettre, ni chiffre, ni « @ », « . », « _ », « - » (pas une adresse
 * e-mail), puis lettres (accents compris), chiffres, « - » et « _ » ; « - » et « _ » finaux laissés
 * au texte. Plus de 32 points de code : pas une mention (un pseudonyme en a 24 au plus).
 */
const MENTION = /(?<![\p{L}\p{M}\p{N}@._-])@[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*/gu;
const MENTION_MAX = 33;
/** Coupe un morceau de texte (sans lien) autour de ses mentions. */
function mentions(t: string, out: Morceau[]): void {
  let i = 0;
  for (const m of t.matchAll(MENTION)) {
    const brut = m[0].replace(/[_-]+$/u, "");
    if ([...brut].length > MENTION_MAX) continue;
    if (m.index > i) out.push({ lien: false, t: t.slice(i, m.index) });
    out.push({ lien: false, t: brut, mention: true });
    i = m.index + brut.length;
  }
  if (i < t.length) out.push({ lien: false, t: t.slice(i) });
}

function decouper(texte: string): Morceau[] {
  const out: Morceau[] = [];
  const re = /https?:\/\/[^\s<>"]+/g;
  let i = 0;
  for (const m of texte.matchAll(re)) {
    let u = m[0];
    // Ponctuation finale laissée au texte (« voir https://x.fr. »).
    let k = u.length;
    while (k > 0 && PONCTUATION_FINALE.includes(u[k - 1]!)) k--;
    u = u.slice(0, k);
    if (m.index! > i) mentions(texte.slice(i, m.index), out);
    let valide = false;
    try {
      const p = new URL(u);
      valide = (p.protocol === "https:" || p.protocol === "http:") && p.hostname !== "";
    } catch {
      valide = false;
    }
    // Domaine en caractères non latins (homographe : « аpple.com » en cyrillique) : le lien est
    // montré sous sa forme réelle « xn--… », celle qu'ouvre le navigateur (audit du 5 décembre).
    out.push({ lien: valide, t: valide && /^https?:\/\/[^/?#]*[^\x00-\x7f]/i.test(u) ? new URL(u).href : u });
    i = m.index! + u.length;
  }
  if (i < texte.length) mentions(texte.slice(i), out);
  return out.filter((x) => x.t !== "");
}

/** Première heure d'un accusé pour ce siège (les suivantes ne la changent pas). */
/** Heure d'un autre membre : au plus 7 jours avant la nôtre (durée de vie d'un salon), 5 min après. */
const HEURE_AVANT_MS = 7 * 86_400_000, HEURE_APRES_MS = 5 * 60_000;

function noter(m: Map<number, number>, siege: number, ms: number): void {
  if (!m.has(siege) && Number.isSafeInteger(ms)) m.set(siege, ms);
}
