// Passkeys du navigateur (conception du compte par passkey §9) : SEUL fichier du site qui touche
// navigator.credentials et PublicKeyCredential (source-rules.test.ts). account/webauthn.ts
// l'utilise, ainsi que le verrou de « Mes salons » (D42-70, storage/verrou.svelte.ts : passkey
// purement locale, Face ID ou empreinte) ; la démo le remplace par navigateur.demo.ts (passkey
// simulée, greffon shh-navigateur de vite.config.ts : aucune passkey de démo laissée dans le
// gestionnaire des visiteurs).
export type Navigateur = {
  credentials: { create(o: CredentialCreationOptions): Promise<Credential | null>; get(o: CredentialRequestOptions): Promise<Credential | null> } | null;
  /** PublicKeyCredential.signalUnknownCredential, là où il existe. */
  signalInconnue?: (o: { rpId: string; credentialId: string }) => Promise<void>;
  /** Authentificateur de l'appareil avec vérification (Face ID, empreinte) : isUserVerifyingPlatformAuthenticatorAvailable. */
  plateforme?: () => Promise<boolean>;
};

export function navigateurParDefaut(): Navigateur {
  const pkc = (globalThis as { PublicKeyCredential?: { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>; isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean> } }).PublicKeyCredential;
  const c = typeof pkc === "function" ? (globalThis.navigator?.credentials ?? null) : null;
  return {
    credentials: c,
    signalInconnue: typeof pkc?.signalUnknownCredential === "function" ? (o) => pkc.signalUnknownCredential!(o) : undefined,
    plateforme: typeof pkc?.isUserVerifyingPlatformAuthenticatorAvailable === "function" ? () => pkc.isUserVerifyingPlatformAuthenticatorAvailable!() : undefined,
  };
}
