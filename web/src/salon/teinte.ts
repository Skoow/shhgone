/** Teinte de peau par modificateur : après le premier point de code, sans le U+FE0F qui suit. */
export function teinter(e: string, ton: number): string {
  const cps = [...e].map((c) => c.codePointAt(0)!);
  const reste = cps.slice(1);
  if (reste[0] === 0xfe0f) reste.shift();
  return String.fromCodePoint(cps[0]!, ton, ...reste);
}
