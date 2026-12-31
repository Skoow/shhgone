// Aides des tests du compte par passkey : faux serveur en mémoire (mêmes routes et mêmes formes
// JSON que server/internal/api/handlers_passkey.go, handlers_passkeys_compte.go,
// handlers_compte.go ; JSON strict sans null ; credential refusé s'il porte une sortie PRF) et
// faux authentificateur branché sur webauthn.ts (configurerNavigateur). La sortie PRF suit
// WebAuthn : HMAC-SHA-256(secret de la passkey, SHA-256(« WebAuthn PRF » ‖ 0x00 ‖ entrée)).
// Le faux serveur ne vérifie pas les signatures (c'est le rôle des tests Go et des e2e).
import { createHash, createHmac, randomFillSync } from "node:crypto";
import { b64u, unb64u } from "../engine/pure";
import { entreePrf } from "../engine/index";
import { lienPasskey, nomAppareil, scellerEtiquette } from "./device";
import { clesDuCompte, enveloppePrf, enveloppeRecup } from "./keys";
import * as recup from "./recup";
import { ouvrir, priveVide, profilDeJson, type Profil } from "./vaults";
import { priveEnJson, profilEnJson, REGLAGES_DEFAUT, sceller } from "./vaults.test-helper";
import { creer, optionsCreation, prfApresCreation, type Navigateur } from "./webauthn";

type Bytes = Uint8Array<ArrayBuffer>;
type Obj = Record<string, unknown>;
export const rnd = (n: number): Bytes => randomFillSync(new Uint8Array(n)) as Bytes; // pas crypto.getRandomValues : les tests espionnent l'appareil
const sha256 = (...xs: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const x of xs) h.update(x);
  return new Uint8Array(h.digest()) as Bytes;
};
const buf = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

// --- Faux authentificateur ---------------------------------------------------------------------

/** Forme de la sortie PRF rendue au script (1Password : non conforme). */
export type FormePrf = "arraybuffer" | "uint8array" | "dataview" | "base64url" | "nombre" | "court";

export type PasskeyFausse = { id: Bytes; userHandle: Bytes; rpId: string; secret: Bytes | null };

export class FauxAuthentificateur {
  readonly passkeys: PasskeyFausse[] = [];
  /** Entrées PRF reçues (doivent être E_prf du moteur, jamais celle des options du serveur). */
  readonly entrees: Bytes[] = [];
  /** Sorties PRF rendues au script (repères : jamais au serveur). */
  readonly sorties: Bytes[] = [];
  /** Options de création reçues (pseudo dans user.name). */
  readonly creations: PublicKeyCredentialCreationOptions[] = [];
  /** Options d'assertion reçues (indices du parcours, §18). */
  readonly assertions: PublicKeyCredentialRequestOptions[] = [];
  constructor(
    public o: {
      /** « creation » : sortie rendue dès create ; « annonce » : seulement prf.enabled ; « absent » : pas de PRF. */
      prf?: "creation" | "annonce" | "absent";
      forme?: FormePrf;
      /** Le geste suivant est annulé (NotAllowedError). */
      annuler?: boolean;
      /** PublicKeyCredential.authenticatorAttachment rendu à la création (absent : non rendu). */
      attachement?: "platform" | "cross-platform";
    } = {},
  ) {}

  /** Sortie PRF de p pour l'entrée e. */
  sortie(p: PasskeyFausse, e: Uint8Array): Bytes | null {
    if (!p.secret) return null;
    return new Uint8Array(createHmac("sha256", p.secret).update(sha256(new TextEncoder().encode("WebAuthn PRF\0"), e)).digest()) as Bytes;
  }

  /** Change le secret PRF d'une passkey (même passkey, autre sortie : iCloud en QR, changement de gestionnaire). */
  changerSortie(p: PasskeyFausse): void {
    p.secret = rnd(32);
  }

  #forme(s: Bytes): unknown {
    switch (this.o.forme ?? "arraybuffer") {
      case "arraybuffer":
        return buf(s);
      case "uint8array":
        return s;
      case "dataview": {
        const grand = new Uint8Array(40);
        grand.set(s, 4);
        return new DataView(grand.buffer, 4, 32);
      }
      case "base64url":
        return b64u(s);
      case "nombre":
        return 42;
      case "court":
        return buf(s.slice(0, 16));
    }
  }

  #annule(): void {
    if (this.o.annuler) {
      this.o.annuler = false;
      throw Object.assign(new Error("annulé"), { name: "NotAllowedError" });
    }
  }

  navigateur(signalees: { rpId: string; credentialId: string }[] = []): Navigateur {
    return {
      credentials: {
        create: async (opts) => {
          this.#annule();
          const pk = opts.publicKey!;
          this.creations.push(pk);
          const e = (pk.extensions as { prf?: { eval?: { first?: Uint8Array } } } | undefined)?.prf?.eval?.first;
          const exclure = (pk.excludeCredentials ?? []).map((d) => b64u(new Uint8Array(d.id as ArrayBuffer)));
          if (this.passkeys.some((p) => exclure.includes(b64u(p.id)))) throw Object.assign(new Error("déjà"), { name: "InvalidStateError" });
          const p: PasskeyFausse = { id: rnd(32), userHandle: new Uint8Array(pk.user.id as ArrayBuffer) as Bytes, rpId: pk.rp.id!, secret: this.o.prf === "absent" ? null : rnd(32) };
          this.passkeys.push(p);
          const ext: Obj = { credProps: { rk: true } };
          if (this.o.prf === "absent") ext.prf = { enabled: false };
          else if (this.o.prf === "annonce") ext.prf = { enabled: true };
          else {
            if (e) this.entrees.push(new Uint8Array(e) as Bytes);
            const s = e ? this.sortie(p, e)! : null;
            if (s) this.sorties.push(s);
            ext.prf = { enabled: true, ...(s ? { results: { first: this.#forme(s) } } : {}) };
          }
          return {
            rawId: buf(p.id),
            ...(this.o.attachement ? { authenticatorAttachment: this.o.attachement } : {}),
            response: { clientDataJSON: buf(new TextEncoder().encode(JSON.stringify({ type: "webauthn.create", challenge: b64u(new Uint8Array(pk.challenge as ArrayBuffer)) }))), attestationObject: buf(rnd(80)) },
            getClientExtensionResults: () => ext,
          } as unknown as Credential;
        },
        get: async (opts) => {
          this.#annule();
          const pk = opts.publicKey!;
          this.assertions.push(pk);
          const permises = (pk.allowCredentials ?? []).map((d) => b64u(new Uint8Array(d.id as ArrayBuffer)));
          const p = [...this.passkeys].reverse().find((x) => permises.length === 0 || permises.includes(b64u(x.id)));
          if (!p) throw Object.assign(new Error("aucune"), { name: "NotAllowedError" });
          const e = (pk.extensions as { prf?: { eval?: { first?: Uint8Array } } } | undefined)?.prf?.eval?.first;
          if (e) this.entrees.push(new Uint8Array(e) as Bytes);
          const s = e ? this.sortie(p, e) : null;
          if (s) this.sorties.push(s);
          return {
            rawId: buf(p.id),
            response: { clientDataJSON: buf(new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge: b64u(new Uint8Array(pk.challenge as ArrayBuffer)) }))), authenticatorData: buf(rnd(37)), signature: buf(rnd(70)), userHandle: buf(p.userHandle) },
            getClientExtensionResults: () => (s ? { prf: { results: { first: this.#forme(s) } } } : {}),
          } as unknown as Credential;
        },
      },
      signalInconnue: async (o) => void signalees.push(o),
    };
  }
}

// --- Faux serveur ------------------------------------------------------------------------------

type PasskeyServeur = { credId: string; userHandle: string; envs: string[]; etiquette: string; be: boolean };
export type CompteFaux = {
  /** Tests seulement (compteDeLApp) : de quoi écrire le coffre comme l'app. */
  kCompte?: Bytes;
  h: Bytes; pCanon: string; vR: string; envR: string; coffres: Record<"profil" | "prive", { blob: Uint8Array; gen: number }>; passkeys: PasskeyServeur[] };
type SessionFausse = { cle?: boolean; passkey?: boolean; h: string; cred: string | null; recente: boolean; geste?: boolean; parRecup: boolean };

export function fauxServeur() {
  const comptes = new Map<string, CompteFaux>(); // b64u(h) → compte
  const etapes = new Map<string, { sorte: "inscription" | "connexion" | "reauth" | "ajout"; h?: Bytes; pseudo?: string }>();
  const sessions = new Map<string, SessionFausse>();
  const pseudos = new Set<string>();
  /** Sessions fermées par une réponse du téléphone : jeton → raison du 401. */
  const fermees = new Map<string, "refus" | "supprime">();
  const requetes: { method: string; url: string; path: string; headers: Record<string, string>; body: Obj; brut: string }[] = [];
  const FAUSSE_ENTREE = b64u(rnd(32)); // le site doit l'ignorer (E_prf du moteur)
  const ok = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  const err = (status: number, error: string, extra = {}) => ok({ error, ...extra }, status);
  // Un compte n'a qu'une session (13 décembre) : une nouvelle ferme la précédente.
  const ouvrirSession = (h: string, cred: string | null, parRecup: boolean, cle = false) => {
    for (const [t, x] of sessions) if (x.h === h) sessions.delete(t);
    const t = b64u(rnd(32));
    sessions.set(t, { h, cred, recente: true, parRecup, cle, passkey: cred !== null });
    return t;
  };
  const sansNull = (s: string) => !/:null[,}\]]/.test(s);
  /** Preuve anti-robot présente (serveur : antiRobot ; sa vérification : tests Go). */
  const preuveOk = (b: Obj) => typeof b.altcha === "string" && b.altcha !== "" && b.hp === "" && typeof b.shown_at === "string" && b.shown_at !== "";
  const sansSortie = (c: unknown) => !/"results"|hmacGetSecret|hmac-secret/.test(JSON.stringify(c));
  const passkeyDe = (credId: string): [CompteFaux, PasskeyServeur] | null => {
    for (const c of comptes.values()) for (const p of c.passkeys) if (p.credId === credId) return [c, p];
    return null;
  };
  const profil = (c: CompteFaux) => ({ blob_profil: b64u(c.coffres.profil.blob as Bytes), gen_profil: c.coffres.profil.gen });
  const options = (allow: string[]) => ({ challenge: b64u(rnd(32)), rpId: "shh.test", timeout: 300000, userVerification: "required", ...(allow.length ? { allowCredentials: allow.map((id) => ({ type: "public-key", id })) } : {}), extensions: { prf: { eval: { first: FAUSSE_ENTREE } } } });
  const creation = (h: Bytes, exclure: string[]) => ({
    rp: { id: "shh.test", name: "Shhgone" },
    user: { id: b64u(h), name: "", displayName: "" },
    challenge: b64u(rnd(32)),
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -8 }, { type: "public-key", alg: -257 }],
    timeout: 300000,
    ...(exclure.length ? { excludeCredentials: exclure.map((id) => ({ type: "public-key", id })) } : {}),
    authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
    attestation: "none",
    extensions: { credProps: true, prf: { eval: { first: FAUSSE_ENTREE } } },
  });
  /** Identités ajoutées supprimées (s_boite). */
  const identitesSupprimees: string[] = [];
  /** `enveloppesMax` : limite d'enveloppes par passkey (4 au serveur). */
  const reglages = { identitesEnPanne: false, enveloppesMax: 4, telephone: null as { depuis: string | null; passkey: string } | null, passkeyRestante: "", demande: null as Obj | null, attend: false };
  /** Geste grave refusé tant qu'il n'est pas accordé (serveur : permisTx). */
  const attente = (geste: string, passkey = "") => (attend() && !(reglages.demande?.geste === geste && reglages.demande.accord && reglages.demande.passkey === passkey) ? err(403, "attente") : null);

  let ici: SessionFausse | undefined;
  const attend = () => reglages.attend && !(ici?.cle && ici.passkey);

  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const headers = { ...(init.headers as Record<string, string>) };
    const brut = (init.body as string | undefined) ?? "";
    const body = brut ? (JSON.parse(brut) as Obj) : {};
    requetes.push({ method: init.method ?? "GET", url, path, headers, body, brut });
    if (path === "/api/identities/delete") {
      if (reglages.identitesEnPanne) return err(503, "indisponible");
      identitesSupprimees.push(body.s_boite as string);
      return ok({});
    }
    if (brut && !sansNull(brut)) return err(400, "bad_request");
    const jeton = headers["X-Shh-Session"] ?? "";
    const s = sessions.get(jeton);
    const c = s ? comptes.get(s.h) : undefined;
    ici = s;
    const r = path.replace(/^\/api\/account\/?/, "");
    const recente = () => s?.recente === true;
    if (!s && fermees.has(jeton)) return err(401, fermees.get(jeton)!);
    switch (`${init.method} ${r}`) {
      case "POST signup/begin": {
        if (!preuveOk(body)) return err(400, "bad_request");
        const e = b64u(rnd(32));
        const h = rnd(16);
        etapes.set(e, { sorte: "inscription", h });
        return ok({ etape: e, options: creation(h, []) });
      }
      case "POST username/check": {
        const e = etapes.get(body.etape as string);
        if (s) return err(403, "sorte");
        if (e?.sorte !== "inscription") return err(401, "session");
        const libre = !pseudos.has(body.p_canon as string);
        if (libre && e) e.pseudo = body.p_canon as string;
        return ok({ libre });
      }
      case "POST signup/finish": {
        const e = etapes.get(body.etape as string);
        if (!e || e.sorte !== "inscription") return err(404, "not_found");
        const cr = body.credential as Obj;
        if (!sansSortie(cr) || typeof cr?.rawId !== "string") return err(400, "bad_request");
        for (const k of ["env", "cred_etiquette"]) if (typeof body[k] !== "string") return err(400, "bad_request");
        if ((body.env as string) !== "" && unb64u(body.env as string).length !== 60) return err(400, "bad_request");
        if (pseudos.has(body.p_canon as string)) return err(409, "pseudo_pris");
        pseudos.add(body.p_canon as string);
        const h = e.h!;
        comptes.set(b64u(h), {
          h,
          pCanon: body.p_canon as string,
          vR: body.v_r as string,
          envR: body.env_r as string,
          coffres: { profil: { blob: unb64u(body.blob_profil as string), gen: 1 }, prive: { blob: unb64u(body.blob_prive as string), gen: 1 } },
          passkeys: [{ credId: cr.rawId as string, userHandle: b64u(h), envs: body.env ? [body.env as string] : [], etiquette: body.cred_etiquette as string, be: true }],
        });
        etapes.delete(body.etape as string);
        return ok({ session: ouvrirSession(b64u(h), cr.rawId as string, false), h: b64u(h) }, 201);
      }
      case "POST signin/begin": {
        const e = b64u(rnd(32));
        etapes.set(e, { sorte: "connexion" });
        return ok({ etape: e, options: options([]) });
      }
      case "POST signin/finish": {
        // Preuve anti-robot vérifiée avant l'étape (serveur : antiRobot) : l'étape reste valable.
        if (!preuveOk(body)) return err(400, "bad_request");
        const e = etapes.get(body.etape as string);
        if (!e || e.sorte !== "connexion") return err(404, "not_found");
        etapes.delete(body.etape as string);
        const cr = body.credential as Obj;
        if (!sansSortie(cr)) return err(400, "bad_request");
        const t = passkeyDe(cr.rawId as string);
        const uh = (cr.response as Obj | undefined)?.userHandle;
        if (!t || uh !== t[1].userHandle) return err(403, "identifiants");
        const [cc, p] = t;
        return ok({ session: ouvrirSession(b64u(cc.h), p.credId, false), h: b64u(cc.h), cred_id: p.credId, enveloppes: p.envs, ...profil(cc) });
      }
      case "POST recovery": {
        if (!preuveOk(body)) return err(400, "bad_request");
        const vR = b64u(sha256(unb64u(body.a_r as string)));
        const cc = [...comptes.values()].find((x) => x.vR === vR);
        if (!cc) return err(403, "identifiants");
        return ok({ session: ouvrirSession(b64u(cc.h), null, true, true), h: b64u(cc.h), env_r: cc.envR, ...profil(cc) });
      }
      case "POST phone/code":
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        return attente("code") ?? ok({ code: "01234567", fin: 1_797_984_000 });
      case "POST phone/close":
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (attend()) return err(403, "attente");
        if (body.passkey === true) {
          if ((c.passkeys.length <= 1 || c.passkeys[0]!.credId === s!.cred) && !s!.cle) return err(409, "derniere");
          c.passkeys.shift(); // la première est celle de l'app (compteDeLApp)
        }
        reglages.demande = null;
        reglages.passkeyRestante = reglages.telephone?.passkey ?? "";
        reglages.telephone = null;
        return ok({});
      case "POST request":
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (attend()) {
          if (reglages.demande && (reglages.demande.geste !== body.geste || reglages.demande.passkey !== (body.passkey ?? ""))) return err(409, "demande");
          reglages.demande ??= { geste: body.geste, fin: 1_798_000_020, accord: false, passkey: body.passkey ?? "" };
        }
        return ok({ demande: attend() ? reglages.demande : null });
      case "POST request/cancel":
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        reglages.demande = null;
        return ok({});
      case "POST reauth/key": {
        if (!c || !s) return err(401, "session");
        const vr = b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", unb64u(body.a_r as string))));
        if (vr !== c.vR) return err(403, "identifiants");
        s.recente = s.cle = true;
        return ok({});
      }
      case "POST reauth/begin": {
        if (!c) return err(401, "session");
        if (body.but !== "compte") return err(400, "bad_request");
        if (c.passkeys.length === 0) return err(403, "sans_passkey");
        const e = b64u(rnd(32));
        etapes.set(e, { sorte: "reauth", h: c.h });
        return ok({ etape: e, options: options(c.passkeys.map((p) => p.credId)) });
      }
      case "POST reauth/finish": {
        if (!c || !s) return err(401, "session");
        if (body.but !== "compte") return err(400, "bad_request");
        const e = etapes.get(body.etape as string);
        if (!e || e.sorte !== "reauth") return err(404, "not_found");
        etapes.delete(body.etape as string);
        const cr = body.credential as Obj;
        if (!sansSortie(cr)) return err(400, "bad_request");
        const p = c.passkeys.find((x) => x.credId === cr.rawId);
        if (!p) return err(403, "identifiants");
        s.recente = s.geste = s.passkey = true;
        s.cred = p.credId;
        return ok({ enveloppes: p.envs });
      }
      case "GET passkeys":
        if (!c) return err(401, "session");
        return ok({ passkeys: c.passkeys.map((p) => ({ cred_id: p.credId, ajoutee: "2026-11", etiquette: p.etiquette, be: p.be, prf: p.envs.length > 0 })) });
      case "POST passkeys/begin": {
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (attente("passkey_ajout")) return attente("passkey_ajout")!;
        if (c.passkeys.length >= 10) return err(409, "passkeys_max");
        const e = b64u(rnd(32));
        etapes.set(e, { sorte: "ajout", h: c.h });
        return ok({ etape: e, options: creation(c.h, c.passkeys.map((p) => p.credId)) });
      }
      case "POST passkeys/finish": {
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        const e = etapes.get(body.etape as string);
        if (!e || e.sorte !== "ajout") return err(404, "not_found");
        etapes.delete(body.etape as string);
        const cr = body.credential as Obj;
        if (!sansSortie(cr)) return err(400, "bad_request");
        c.passkeys.push({ credId: cr.rawId as string, userHandle: b64u(c.h), envs: body.env ? [body.env as string] : [], etiquette: body.etiquette as string, be: true });
        return ok({});
      }
      case "POST passkeys/envelope": {
        if (!c || !s) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (typeof body.env !== "string" || unb64u(body.env).length !== 60) return err(400, "bad_request");
        const p = c.passkeys.find((x) => x.credId === s.cred);
        if (!p) return err(403, "sans_passkey");
        if (p.envs.includes(body.env)) return ok({});
        if (p.envs.length >= reglages.enveloppesMax) return err(409, "enveloppes_max");
        p.envs.push(body.env);
        return ok({});
      }
      case "POST passkeys/rename": {
        if (!c) return err(401, "session");
        const p = c.passkeys.find((x) => x.credId === body.cred_id);
        if (!p) return err(404, "not_found");
        p.etiquette = body.etiquette as string;
        return ok({});
      }
      case "POST passkeys/remove": {
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (attente("passkey_retrait", body.cred_id as string)) return attente("passkey_retrait", body.cred_id as string)!;
        if (c.passkeys.length <= 1 && !s?.cle) return err(409, "derniere");
        c.passkeys = c.passkeys.filter((p) => p.credId !== body.cred_id);
        for (const x of sessions.values()) if (x.cred === body.cred_id) x.cred = null;
        return ok({});
      }
      case "POST recovery/renew":
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        if (c.vR === body.v_r) return ok({}); // renvoi
        if (attente("cle")) return attente("cle")!;
        reglages.demande = null;
        c.vR = body.v_r as string;
        c.envR = body.env_r as string;
        return ok({});
      case "GET recovery/envelope":
        if (!c) return err(401, "session");
        return ok({ env_r: c.envR });
      case "GET vault/profile":
      case "GET vault/private": {
        if (!c) return err(401, "session");
        // Le coffre privé ne se lit depuis le site que juste après un geste de passkey, ou par la clé si rien n'attend.
        if (r.endsWith("private") && !s?.geste && !(recente() && s?.cle && !attend())) return err(403, "recent");
        const v = c.coffres[r.endsWith("profile") ? "profil" : "prive"];
        return ok({ blob: b64u(v.blob as Bytes), gen: v.gen });
      }
      // Le site n'écrit ni les coffres ni le nom de compte (D42-225).
      case "PUT vault/private":
      case "PUT vault/profile":
      case "POST username":
        return err(403, "sorte");
      case "GET ":
        if (!c) return err(401, "session");
        return ok({ h: b64u(c.h), cree_le: "2026-11-14", telephone: reglages.telephone, passkey_restante: c.passkeys.some((p) => p.credId === reglages.passkeyRestante) ? reglages.passkeyRestante : "", demande: reglages.demande, attend: attend(), cle_a_changer: false, gen_profil: c.coffres.profil.gen, site: { depuis: "2026-11" } });
      case "GET export":
        if (!c) return err(401, "session");
        return ok({ cree_le: "2026-11-14", vu_mois: "2026-11", session_mois: "2026-11", passkeys: c.passkeys.map((p) => ({ ajoutee: "2026-11", be: p.be, prf: p.envs.length > 0, cle_pub: b64u(rnd(77)) })) });
      case "POST delete": {
        if (!c) return err(401, "session");
        if (!recente()) return err(403, "recent");
        pseudos.delete(c.pCanon);
        comptes.delete(b64u(c.h));
        for (const [t, x] of sessions) if (x.h === b64u(c.h)) (sessions.delete(t), fermees.set(t, "supprime"));
        return ok({});
      }
      case "POST signout":
        if (!s) return err(401, "session");
        sessions.delete(jeton);
        return ok({});
    }
    return err(404, "not_found");
  }) as unknown as typeof globalThis.fetch;
  /** Les sessions ne sont plus récentes (5 min passées). */
  const vieillir = () => {
    for (const x of sessions.values()) x.recente = x.geste = x.cle = x.passkey = false;
  };
  /** Redémarrage du serveur : les étapes en cours (en mémoire) sont perdues, le reste est en base. */
  const redemarrer = () => etapes.clear();
  /** Le téléphone a refusé la demande, ou accepté la suppression : la session du site est fermée. */
  const fermer = (raison: "refus" | "supprime") => {
    for (const t of sessions.keys()) fermees.set(t, raison);
    sessions.clear();
  };
  return { comptes, sessions, fermer, pseudos, requetes, fetch, vieillir, redemarrer, reglages, identitesSupprimees, FAUSSE_ENTREE };
}

/**
 * Compte créé comme par l'app (le site n'en crée plus) : passkey de l'authentificateur branché,
 * enveloppes, coffres neufs. Rend la clé de récupération.
 * Les requêtes de la création ne restent pas dans `srv.requetes`.
 */
export async function compteDeLApp(srv: ReturnType<typeof fauxServeur>, pseudo = "Lea"): Promise<string> {
  const post = async (r: string, corps: Obj): Promise<Obj> => {
    const rep = await srv.fetch(`https://shh.test/api/account/${r}`, { method: "POST", headers: {}, body: JSON.stringify(corps) });
    if (!rep.ok) throw new Error(`${r} : ${rep.status}`);
    return (await rep.json()) as Obj;
  };
  const { etape, options } = (await post("signup/begin", { altcha: "p", hp: "", shown_at: "t" })) as { etape: string; options: Obj };
  const h = unb64u((options.user as { id: string }).id) as Bytes;
  const e = await entreePrf();
  const c = await creer(optionsCreation(options, pseudo, e, "defaut"));
  const prf = c.prf ?? (c.prfAnnonce ? await prfApresCreation(c.rpId, c.credId, e, "defaut") : null);
  const k = rnd(32);
  const cles = await clesDuCompte(k);
  const r = recup.nouvelleCle();
  const cle = await recup.affichage(r);
  const { vR, kekR } = await recup.derivees(r);
  const nom = nomAppareil("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0");
  const o = await post("signup/finish", {
    etape,
    credential: c.credential,
    p_canon: pseudo.toLowerCase(),
    pseudo: pseudo.toLowerCase(),
    env: prf ? b64u(await enveloppePrf(prf, h, c.credId, k)) : "",
    v_r: b64u(vR),
    env_r: b64u(await enveloppeRecup(kekR, h, k)),
    blob_profil: b64u(await sceller("profil", cles.profil, h, 1, profilEnJson({ pseudo, photo: null, langue: "fr", reglages: REGLAGES_DEFAUT, pass: null, cleVerifiee: new Date().toISOString().slice(0, 7) }))),
    blob_prive: b64u(await sceller("prive", cles.prive, h, 1, priveEnJson(priveVide()))),
    persistante: false,
    cred_etiquette: b64u(await scellerEtiquette(cles.etiquette, h, lienPasskey(c.credId), nom)),
  });
  srv.comptes.get(b64u(h))!.kCompte = k;
  srv.sessions.delete(o.session as string);
  srv.requetes.length = 0;
  return cle;
}

/** L'app change le profil : nouveau coffre, gen suivant. `telephone` : ce qu'elle déclare d'elle-même. */
export async function ecrireParLApp(c: CompteFaux, patch: Partial<Profil> & { telephone?: unknown }): Promise<void> {
  const cle = (await clesDuCompte(c.kCompte!)).profil;
  const { blob, gen } = c.coffres.profil;
  const p = profilDeJson(await ouvrir("profil", cle, c.h, blob, gen));
  const { telephone, ...reste } = patch;
  c.coffres.profil = { blob: await sceller("profil", cle, c.h, gen + 1, profilEnJson({ ...p, ...reste, ...(telephone === undefined ? {} : { inconnus: { ...p.inconnus, telephone } }) })), gen: gen + 1 };
}
