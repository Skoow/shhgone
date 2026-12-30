// Pages d'un compte jouées sous Node pour les e2e (vrai binaire Go, SHH_COMPTES=1) : coffre privé du
// compte (account/vaults.ts), contacts et messagerie du client d'essai. Inscription : inscription.ts.
import { vi } from "vitest";
import type { MessageAppel } from "./client/appel";
import type { Wasm } from "../src/engine/load";
import { lireCoffre, ecrireCoffre, type Net } from "../src/account/api";
import { creerCoffre, priveDeJson, priveEnJson, priveVide, type Coffre, type CoffrePrive } from "../src/account/vaults";
import { ouvrirContacts, type Contacts } from "./client/contacts";
import { ouvrirEtat, type Etat } from "./client/etat";
import { fausseFenetre, fauxVerrous } from "./client/navigateur";
import { fakeIndexedDB } from "../src/storage/fake-idb.test-helper";
import type { Niveau } from "./client/api";
import { cleAes, hex, type Compte } from "./inscription";

export * from "./inscription";

type Bytes = Uint8Array<ArrayBuffer>;

/** Coffre privé d'un compte juste inscrit (vide, gen 1), écrit par la session comme le site. */
export async function coffrePrive(n: Net, W: Wasm, c: Compte): Promise<Coffre<CoffrePrive>> {
  return creerCoffre({
    sorte: "prive",
    cle: await cleAes(W.clePrive(c.kCompte)),
    h: c.h,
    transport: { lire: () => lireCoffre(n, c.session, "prive"), ecrire: (g, b) => ecrireCoffre(n, c.session, "prive", g, b) },
    versJson: priveEnJson,
    deJson: priveDeJson,
    valeur: priveVide(),
    gen: 1,
  });
}

/** Appareil : sa base du compte (état de la messagerie) et ses verrous. */
export type Appareil = { idb: ReturnType<typeof fakeIndexedDB>; verrous: LockManager };
export const nouvelAppareil = (): Appareil => ({ idb: fakeIndexedDB(), verrous: fauxVerrous() });

/** `recus` : messages reçus par la messagerie (texte), dans l'ordre. */
export type Page = { compte: Compte; coffre: Coffre<CoffrePrive>; x: Contacts; recus: string[]; appels: MessageAppel[]; etat: Etat; appareil: Appareil };

/** WebSocket des boîtes ouvert par une page : arguments passés au constructeur, lectures abonnées (hex). */
export type ConnexionWs = { arguments: unknown[]; lectures: string[] };
/** Message binaire d'un WebSocket des boîtes : envoyé par la page, ou reçu du serveur. */
export type MessageWs = { envoye: boolean; m: Uint8Array; cx: ConnexionWs };
/**
 * Réseau des WebSocket des boîtes, vu comme un navigateur le montre à ses outils : chaque
 * connexion et chaque message, dans l'ordre ; `retenir` : message jamais transmis (interception).
 */
export const reseauWs = { connexions: [] as ConnexionWs[], messages: [] as MessageWs[], retenir: null as ((x: MessageWs) => boolean) | null };

/** Lectures (hex) d'un abonnement `0x01` : nombre (u16) puis, par boîte, boîte (16) ‖ lecture (32) ‖ curseur (8). */
function lectures(m: Uint8Array): string[] {
  const n = (m[1]! << 8) | m[2]!;
  return Array.from({ length: n }, (_, i) => hex(m.subarray(3 + i * 56 + 16, 3 + i * 56 + 48)));
}

const WebSocketNatif = globalThis.WebSocket;
/** WebSocket du navigateur sous Node : l'en-tête Origin, que le navigateur pose, est celui du site. */
const websocketDe = (origin: string) =>
  class extends WebSocketNatif {
    readonly #cx: ConnexionWs;
    #recu: ((e: MessageEvent) => void) | null = null;
    constructor(...args: [url: string | URL, protocoles?: string | string[]]) {
      super(args[0], { protocols: args[1] ?? [], headers: { Origin: origin } } as never);
      this.#cx = { arguments: args, lectures: [] };
      reseauWs.connexions.push(this.#cx);
      this.addEventListener("message", (e) => {
        const x = { envoye: false, m: new Uint8Array(e.data as ArrayBuffer), cx: this.#cx };
        reseauWs.messages.push(x);
        if (!reseauWs.retenir?.(x)) this.#recu?.call(this, e);
      });
    }
    override get onmessage() {
      return this.#recu;
    }
    override set onmessage(f: ((e: MessageEvent) => void) | null) {
      this.#recu = f;
    }
    override send(d: Bytes) {
      const x = { envoye: true, m: new Uint8Array(d), cx: this.#cx };
      if (x.m[0] === 0x01) this.#cx.lectures.push(...lectures(x.m));
      reseauWs.messages.push(x);
      if (!reseauWs.retenir?.(x)) super.send(d);
    }
  };

/**
 * Page du site : contacts du compte ouverts, inscription à l'annuaire faite. `coffre` : celui d'une
 * page précédente, sinon le coffre neuf de l'inscription. `appareil` : celui d'une page précédente
 * (fermée : page rechargée), sinon un appareil neuf, à l'état vide (un autre appareil du compte).
 */
export async function page(n: Net, W: Wasm, compte: Compte, niveau: Niveau = "trouvable", coffre?: Coffre<CoffrePrive>, appareil = nouvelAppareil()): Promise<Page> {
  coffre ??= await coffrePrive(n, W, compte);
  const etat = await ouvrirEtat(compte.h, appareil.idb, appareil.verrous);
  if (etat === "autre_onglet") throw new Error("autre_onglet");
  vi.stubGlobal("WebSocket", websocketDe(n.origin));
  const f = fausseFenetre();
  vi.stubGlobal("document", f.document);
  vi.stubGlobal("addEventListener", f.fenetre.addEventListener.bind(f.fenetre));
  vi.stubGlobal("removeEventListener", f.fenetre.removeEventListener.bind(f.fenetre));
  const recus: string[] = [];
  const appels: MessageAppel[] = [];
  const x = await ouvrirContacts({ net: n, session: { "X-Shh-Session": compte.session }, coffre, pseudo: () => compte.pseudo, etat, recu: async (_, b) => void recus.push(new TextDecoder().decode(b)), appel: (_, m) => void appels.push(m) });
  await x.inscrireAnnuaire(niveau);
  return { compte, coffre, x, recus, appels, etat, appareil };
}
