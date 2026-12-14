export declare function checkDist(dir: string, demo: boolean, comptes?: boolean, pages?: readonly string[], seo?: boolean): string[];
export declare function checkSeo(byRel: Map<string, Buffer>): string[];
export declare const INDEXED_FILES: Readonly<Record<string, string>>;
export declare const INFO_PAGES: readonly string[];
export declare function findExternalUrls(text: string): string[];
export declare function checkVersion(dir: string, version: string): string[];
export declare function tailles(dir: string): string[];
export declare const SUIVIS: readonly { motif: RegExp; nom: string; base: { normal: number | null; comptes: number | null } }[];
export declare function plafonds(dir: string, comptes: boolean, suivis?: typeof SUIVIS): string[];
