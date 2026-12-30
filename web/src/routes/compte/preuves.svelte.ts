// Prouver que c'est bien la personne (D42-225 ; conception du compte par passkey §3.8), partout de la même façon :
// `prouver` fait le geste de passkey dans le même clic quand la session en a une, sinon ouvre la seule fenêtre de
// confirmation de la page (Preuve.svelte), qui propose ce qui reste possible : la clé, une passkey, ou les deux.
import { account, cleProuvee, confirmerParPasskey, demander, gesteRecent, oublierPreuves, passkeyProuvee, passkeysDisponibles, preparerAjout, preparerReauth, sessionRecente, type Geste } from "../../account/session.svelte";
import { t } from "../../i18n/i18n.svelte";
import { annulee, codeDe, erreur } from "./erreurs";

/** une : passkey ou clé ; fraiche : à l'instant (supprimer le compte) ; cle : la clé ; deux : les deux. */
export type Besoin = "une" | "fraiche" | "cle" | "deux";

type Fenetre = { besoin: Besoin; raison: string; err: string; fin: (ok: boolean) => void };
class Preuve {
  fenetre = $state.raw<Fenetre | null>(null);
}
export const preuve = new Preuve();

export function tenue(b: Besoin): boolean {
  if (b === "une") return sessionRecente();
  if (b === "fraiche") return gesteRecent() || (sessionRecente() && cleProuvee());
  if (b === "cle") return sessionRecente() && cleProuvee();
  return passkeyProuvee() && cleProuvee();
}

/** Une passkey peut-elle servir à prouver ? Compte sans aucune passkey : la clé seulement. */
export const parPasskey = (b: Besoin): boolean => b !== "cle" && !(b === "deux" && passkeyProuvee()) && account.passkeys?.length !== 0 && passkeysDisponibles();

export async function geste(): Promise<void> {
  try {
    await confirmerParPasskey();
  } finally {
    preparerReauth().catch(() => undefined);
  }
}

/** Vrai si la preuve est faite, faux si la personne renonce. `raison` : pourquoi la clé est demandée. */
export async function prouver(besoin: Besoin, raison = ""): Promise<boolean> {
  if (tenue(besoin)) return true;
  let err = "";
  if (account.passkeyIci && parPasskey(besoin))
    try {
      await geste();
      if (tenue(besoin)) return true;
    } catch (e) {
      if (!annulee(e)) err = erreur(e, "parametres").texte;
    }
  if (account.etat !== "ouvert") return false;
  return new Promise((fin) => {
    preuve.fenetre?.fin(false);
    preuve.fenetre = {
      besoin,
      raison,
      err,
      fin: (ok) => {
        preuve.fenetre = null;
        fin(ok);
      },
    };
  });
}

/**
 * `f` avec la preuve qu'il lui faut ; faux si la personne renonce. Le serveur peut demander plus : la clé pour la
 * dernière passkey, ou une preuve qui a vieilli entre-temps.
 */
export async function avecPreuve(besoin: Besoin, f: () => Promise<void>): Promise<boolean> {
  for (let essai = 0; ; essai++) {
    if (!(await prouver(besoin, besoin === "cle" ? t("account.confirm.last") : ""))) return false;
    try {
      await f();
      return true;
    } catch (e) {
      const c = codeDe(e);
      if (essai > 0 || !["derniere", "recent", "attente"].includes(c)) throw e;
      if (c === "derniere") besoin = "cle";
      else if (c === "attente") besoin = "deux";
      else oublierPreuves();
    }
  }
}

/** Cérémonie d'ajout d'une passkey, chargée avant le clic qui la crée (Safari). */
export async function chargerAjout(): Promise<void> {
  const r = await preparerAjout();
  if (r !== "pret") throw new Error(r);
}

/**
 * Au moment de créer la passkey : preuve trop vieille, redemandée d'abord, sinon l'appareil créerait une passkey que le
 * serveur refuse. Faux si la personne renonce.
 */
export const pretAAjouter = async (): Promise<boolean> => sessionRecente() || avecPreuve("une", chargerAjout);

/** Geste grave (D42-225) : `f` s'il peut se faire, sinon la demande est partie au téléphone. `passkey` : celle à retirer. */
export async function grave(geste: Geste, f: () => Promise<void>, besoin: Besoin = "une", passkey?: string): Promise<"fait" | "attente" | "renonce"> {
  let attente = false;
  const ok = await avecPreuve(besoin, async () => {
    attente = !(await demander(geste, passkey));
    if (!attente) await f();
  });
  return !ok ? "renonce" : attente ? "attente" : "fait";
}
