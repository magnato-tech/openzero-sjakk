// Visningsnavn for botter. Ren tekstlogikk uten React.
// 5×5-botter heter «M26» i lagringen, men vises som «5M26» slik at alle tre kategoriene
// (5M, 6M, 8M) har samme mønster. Lagrede data, id-er (lab_M26), mTag og navnefelt endres ikke her.

/**
 * Setter «5» foran alle 5×5-botnavn i en tekst: «M26» → «5M26», «mot M25» → «mot 5M25».
 * Treffer bare M som står først eller etter et tegn som ikke er bokstav eller tall,
 * og som etterfølges av et tall. Dermed endres ikke 6M8, 8M20, Mester, «Zero v0.1» eller
 * allerede prefiksede 5M-navn.
 */
export function prefix5M(text: string): string {
  // «MV2-3» (5MV2-botter, inntakssett A–D) får samme 5-prefiks: «5MV2-3».
  return text.replace(/(?<![0-9A-Za-z])M(?=\d|V2-\d)/g, '5M');
}

/** Visningsnavn for en bot (navnefelt eller etikett). */
export function displayBotName(name: string): string {
  return prefix5M(name);
}

/** Visningsetikett for en mTag, for eksempel «M26» → «5M26». */
export function displayBotTag(mTag: string): string {
  return prefix5M(mTag);
}
