// Compte ouvert sur cet appareil, vu par la coque (en-tête, menu, pied) : posé par la session du
// compte (account/session.svelte.ts). Module à part pour que la coque des pages d'information
// n'emporte ni le compte ni le moteur (source-rules.test.ts : la coque n'importe rien du compte).
// `logout` (« Se déconnecter » du menu du compte), `pseudo` et `photo` : posés par App.svelte ; null
// sur les pages d'information, où la coque montre « Mon compte » seul.
export const accountFlag = $state<{ connected: boolean; logout: null | (() => Promise<void>); pseudo: string | null; photo: Uint8Array | null }>({ connected: false, logout: null, pseudo: null, photo: null });
