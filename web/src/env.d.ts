/// <reference types="vite/client" />

declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component<any>;
  export default component;
}

/** Version du site (hash court du commit, vite.config.ts) ; absente sous vitest. */
declare const __SHH_BUILD__: string | undefined;

/** Numéro publié « x.y.z » (vite.config.ts, buildVersion : SHH_VERSION) ; null sans numéro ; absent sous vitest. */
declare const __SHH_VERSION__: string | null | undefined;

/** Pages bilingues écrites au build sous « /en » (app/langues.ts) : vrai au build ; faux sous vitest. */
declare const __BILINGUE__: boolean;

// Moteur WebAssembly (greffon shh-engine, vite.config.ts) : adresse et empreinte SRI du .wasm.
declare module "virtual:shh-engine" {
  export const src: string;
  export const integrity: string;
}

// Worker de la preuve de travail (greffon shh-pow, vite.config.ts) : adresse
// et empreinte SRI de assets/pow-worker-EMPREINTE.js.
declare module "virtual:shh-pow" {
  export const src: string;
  export const integrity: string;
}

// Dictionnaire anglais (greffon shh-lang, vite.config.ts) : adresse et
// empreinte SRI de assets/locale-en-EMPREINTE.js.
declare module "virtual:shh-lang" {
  export const src: string;
  export const integrity: string;
}
