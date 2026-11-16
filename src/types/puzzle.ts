export interface PuzzleDocument {
  id: string; // Firestore document ID (e.g., L{level}_{puzzleId})
  puzzleId: string;
  level: number; // 1 to 25
  fen: string;
  moves: string; // Space-separated UCI moves
  rating: number;
  ratingDeviation: number;
  popularity: number;
  nbPlays: number;
  themes: string[];
  primaryTheme: string;
  gameUrl: string;
  openingTags: string;
  isPublic: boolean;
  authorId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParsedPuzzleInput {
  puzzleId: string;
  level: number;
  fen: string;
  moves: string;
  rating: number;
  ratingDeviation: number;
  popularity: number;
  nbPlays: number;
  themes: string[];
  primaryTheme: string;
  gameUrl: string;
  openingTags: string;
}

export interface PuzzleLevelDefinition {
  level: number; // 1..25
  minRating: number;
  maxRating: number;
  title: string;
  levelName: string;
  fullName: string;
  ratingLabel: string;
}

export interface UserPuzzleStats {
  playerId: string;
  totalSolved: number;
  roundsCompleted: number;
  bestSolvedInRound: number;
  lastSolvedInRound: number;
  lastLevel: number;
  lastTheme: string;
  lastTimeUsedSeconds: number;
  highestLevelReached: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const BADGE_MIN_SOLVED_REQUIRED = 25;

export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';
export type BadgeType = 'theme' | 'level_final';

export interface UserPuzzleBadge {
  id: string;
  badgeKey: string;
  playerId: string;
  level: number;
  levelName: string;
  ratingLabel: string;
  eloRating: number;
  theme: string;
  themeLabel: string;
  badgeType: BadgeType;
  tier: BadgeTier;
  solvedCount: number;
  timeRemainingSeconds: number;
  isPublic: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const MIXED_FINAL_THEME_ID = '__ALL_MIXED__';

export function buildBadgeKey(level: number, theme: string): string {
  const safeLevel = Math.max(1, Math.min(25, Math.round(level || 1)));
  const cleanTheme =
    (theme || 'middlegame').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'middlegame';
  return `L${safeLevel}_${cleanTheme}`.slice(0, 96);
}

export function getBadgeTierForElo(
  eloRating: number,
  levelOverride?: number
): {
  tier: BadgeTier;
  tierLabel: string;
  eloRangeLabel: string;
} {
  const derivedLevel =
    levelOverride !== undefined
      ? Math.max(1, Math.min(25, Math.round(levelOverride)))
      : getLevelForRating(eloRating);

  if (derivedLevel >= 21 || eloRating >= 2000) {
    return { tier: 'diamond', tierLabel: 'Diamant-merke', eloRangeLabel: '2000–2500 Elo' };
  }
  if (derivedLevel >= 16 || eloRating >= 1500) {
    return { tier: 'platinum', tierLabel: 'Platina-merke', eloRangeLabel: '1500–1999 Elo' };
  }
  if (derivedLevel >= 11 || eloRating >= 1000) {
    return { tier: 'gold', tierLabel: 'Gull-merke', eloRangeLabel: '1000–1499 Elo' };
  }
  if (derivedLevel >= 6 || eloRating >= 500) {
    return { tier: 'silver', tierLabel: 'Sølv-merke', eloRangeLabel: '500–999 Elo' };
  }
  return { tier: 'bronze', tierLabel: 'Bronse-merke', eloRangeLabel: '0–499 Elo' };
}

const LEVEL_NAMES: string[] = [
  'Sjakkspire',           // Nivå 1 (0–99)
  'Bondelærling',         // Nivå 2 (100–199)
  'Bondeoppdager',        // Nivå 3 (200–299)
  'Springerspretter',     // Nivå 4 (300–399)
  'Løperjeger',           // Nivå 5 (400–499)
  'Tårnvokter',           // Nivå 6 (500–599)
  'Rokademester',         // Nivå 7 (600–699)
  'Sentrumsbygger',       // Nivå 8 (700–799)
  'Gaffelmester',         // Nivå 9 (800–899)
  'Bindingsstrateg',      // Nivå 10 (900–999)
  'Kombinasjonsspiller',  // Nivå 11 (1000–1099)
  'Taktikkjeger',         // Nivå 12 (1100–1199)
  'Angrepskaptein',       // Nivå 13 (1200–1299)
  'Forsvarsklippe',       // Nivå 14 (1300–1399)
  'Midtspillstrateg',     // Nivå 15 (1400–1499)
  'Sluttspilltekniker',   // Nivå 16 (1500–1599)
  'Klubbmester',          // Nivå 17 (1600–1699)
  'Turneringsridder',     // Nivå 18 (1700–1799)
  'Kombinasjonskunstner', // Nivå 19 (1800–1899)
  'Mesterkandidat',       // Nivå 20 (1900–1999)
  'Sjakkekspert',         // Nivå 21 (2000–2099)
  'Nasjonal Mester',      // Nivå 22 (2100–2199)
  'FIDE-Mester',          // Nivå 23 (2200–2299)
  'Internasjonal Mester', // Nivå 24 (2300–2399)
  'Stormester-Legende',   // Nivå 25 (2400–2500)
];

// 25 levels: Level 1 = 0–99, Level 2 = 100–199, ..., Level 25 = 2400–2500
export const PUZZLE_LEVELS: PuzzleLevelDefinition[] = Array.from({ length: 25 }, (_, i) => {
  const level = i + 1;
  const minRating = i * 100;
  const maxRating = level === 25 ? 2500 : level * 100 - 1;
  const levelName = LEVEL_NAMES[i] || `Trinn ${level}`;
  const ratingLabel = `${minRating}–${maxRating}`;
  return {
    level,
    minRating,
    maxRating,
    title: `Nivå ${level}`,
    levelName,
    fullName: `Nivå ${level}: ${levelName} (${ratingLabel})`,
    ratingLabel,
  };
});

export function getLevelForRating(rating: number): number {
  if (!Number.isFinite(rating) || rating < 0) return 1;
  const computed = Math.floor(rating / 100) + 1;
  return Math.max(1, Math.min(25, computed));
}

// Friendly Norwegian labels for Lichess themes
export const LICHESS_THEME_TRANSLATIONS: Record<string, { label: string; desc: string }> = {
  [MIXED_FINAL_THEME_ID]: {
    label: 'Siste omgang: Alt blandet',
    desc: 'Alle temaer på dette trinnet blandet i tilfeldig rekkefølge!',
  },
  mate: { label: 'Sjakkmatt', desc: 'Sett motstanderens konge sjakkmatt' },
  mateIn1: { label: 'Matt i 1 trekk', desc: 'Finn det avgjørende mattrekket umiddelbart' },
  mateIn2: { label: 'Matt i 2 trekk', desc: 'Tving frem sjakkmatt på to trekk' },
  mateIn3: { label: 'Matt i 3 trekk', desc: 'Planlegg en tre-trekks mattkombinasjon' },
  mateIn4: { label: 'Matt i 4 trekk', desc: 'Lang mattkombinasjon på fire trekk' },
  mateIn5: { label: 'Matt i 5+ trekk', desc: 'Dyp mattkombinasjon' },
  backRankMate: { label: 'Siste-radsmatt', desc: 'Matt på åttende/første rad bak egne bønder' },
  smotheredMate: { label: 'Kvelermatt', desc: 'Springermatt der kongen er sperret inne' },
  arabianMate: { label: 'Arabisk matt', desc: 'Tårn og springer samarbeider om matt i hjørnet' },
  anastasiaMate: { label: 'Anastasias matt', desc: 'Springer og tårn/dronning langs kanten' },
  bodenMate: { label: 'Bodens matt', desc: 'To løpere krysser hverandre til matt' },
  doubleBishopMate: { label: 'Løperpar-matt', desc: 'To løpere tvinger kongen i matt' },
  dovetailMate: { label: 'Svalehalematt', desc: 'Dronning setter matt tett inntil kongen' },
  hookMate: { label: 'Krokmatt', desc: 'Tårn, springer og bonde låser kongen' },
  epauletteMate: { label: 'Epålettmatt', desc: 'Kongen er sperret på begge sider av egne brikker' },
  operaMate: { label: 'Operamatt', desc: 'Tårn setter matt på siste rad beskyttet av løper' },
  pillsburysMate: { label: 'Pillsburys matt', desc: 'Tårn og løper samarbeider om matt mot rokadekongen' },
  morphysMate: { label: 'Morphys matt', desc: 'Løper setter matt mens tårnet sperrer kongen inne' },
  cornerMate: { label: 'Hjørnematt', desc: 'Springer setter matt på kongen som er låst i hjørnet' },
  killBoxMate: { label: 'Boks-matt', desc: 'Dronning og tårn danner et dødelig bur rundt kongen' },
  vukovicMate: { label: 'Vukovics matt', desc: 'Tårn og springer tvinger kongen i matt ved brettkanten' },
  fork: { label: 'Gaffel (Dobbeltangrep)', desc: 'Angrip to fiendtlige brikker samtidig' },
  pin: { label: 'Binding', desc: 'Lås en brikke som står foran en mer verdifull brikke' },
  skewer: { label: 'Spidd', desc: 'Angrip en verdifull brikke så den bak må felles' },
  discoveredAttack: { label: 'Avdekkerangrep', desc: 'Flytt én brikke for å åpne angrep fra en annen' },
  discoveredCheck: { label: 'Avdekkersjakk', desc: 'Flytt én brikke slik at en annen brikke gir sjakk' },
  doubleCheck: { label: 'Dobbeltsjakk', desc: 'To brikker gir sjakk i samme trekk' },
  hangingPiece: { label: 'Ugardert brikke', desc: 'Slå en fiendtlig brikke som står uten forsvar' },
  trappedPiece: { label: 'Fanget brikke', desc: 'Steng inne en fiendtlig offiser uten fluktfelter' },
  sacrifice: { label: 'Offer', desc: 'Gi bort materiell for en enda større gevinst' },
  deflection: { label: 'Avledning', desc: 'Lokk bort en viktig forsvarsbrikke' },
  attraction: { label: 'Tiltrekking', desc: 'Lokk kongen eller en brikke til et dårlig felt' },
  clearance: { label: 'Rydningsoffer', desc: 'Frigjør et felt eller en linje for egne brikker' },
  interference: { label: 'Avskjæring', desc: 'Bryt samarbeidet mellom motstanderens brikker' },
  intermezzo: { label: 'Mellomtrekk (Zwischenzug)', desc: 'Overrask med et sterkt mellomtrekk før du slår tilbake' },
  xrayAttack: { label: 'Røntgenangrep', desc: 'Angrip eller forsvar gjennom en annen brikke' },
  zugzwang: { label: 'Trekktvang (Zugzwang)', desc: 'Alle trekk motstanderen har svekker stillingen' },
  promotion: { label: 'Bondeforvandling', desc: 'Før bonden helt frem til ny dronning eller offiser' },
  underPromotion: { label: 'Underforvandling', desc: 'Forvandle bonden til springer, tårn eller løper' },
  advancedPawn: { label: 'Fremskutt bonde', desc: 'Utnytt en farlig fribonde langt fremme på brettet' },
  exposedKing: { label: 'Åpen konge', desc: 'Angrip en ubeskyttet konge utenfor dekning' },
  kingsideAttack: { label: 'Kongefløyangrep', desc: 'Storm mot kongen på kongefløyen' },
  queensideAttack: { label: 'Dronningfløyangrep', desc: 'Gjennombrudd på dronningfløyen' },
  attackingF2F7: { label: 'Angrep på f2/f7', desc: 'Utnytt det svakeste feltet nær kongen i åpningen' },
  opening: { label: 'Åpningstaktikk', desc: 'Taktiske feller og muligheter i åpningsspillet' },
  middlegame: { label: 'Midtspill', desc: 'Kombinasjoner og taktikk i midtspillet' },
  endgame: { label: 'Sluttspill', desc: 'Presis teknikk med få brikker igjen' },
  rookEndgame: { label: 'Tårnsluttspill', desc: 'Lær nøkkeltrekkene i sluttspill med tårn' },
  pawnEndgame: { label: 'Bondesluttspill', desc: 'Opposisjon, gjennombrudd og kvadratregelen' },
  bishopEndgame: { label: 'Løpersluttspill', desc: 'Sluttspill med løpere og bønder' },
  knightEndgame: { label: 'Springersluttspill', desc: 'Sluttspill med springere og bønder' },
  queenEndgame: { label: 'Dronningsluttspill', desc: 'Sluttspill med dronninger og bønder' },
  queenRookEndgame: { label: 'Dronning & tårn', desc: 'Sluttspill med tunge offiserer' },
  defensiveMove: { label: 'Forsvarstrekk', desc: 'Finn det eneste trekket som redder stillingen' },
  quietMove: { label: 'Stille trekk', desc: 'Et rolig trekk uten sjakk eller slag som avgjør' },
  capturingDefender: { label: 'Slå forsvareren', desc: 'Fjern brikken som passer på målet ditt' },
  enPassant: { label: 'En passant', desc: 'Bruk spesialregelen en passant til taktisk gevinst' },
  castling: { label: 'Rokade-taktikk', desc: 'Bruk rokade som angreps- eller redningstrekk' },
  equality: { label: 'Utligning', desc: 'Redd en vanskelig stilling til balanse' },
  advantage: { label: 'Vinn fordel', desc: 'Sikre en klar posisjonell eller materiell fordel' },
  crushing: { label: 'Avgjørende fordel', desc: 'Finn trekket som knuser motstanderens forsvar' },
  oneMove: { label: 'Ett-trekks oppgave', desc: 'Finn det ene riktige trekket' },
  short: { label: 'Kort kombinasjon', desc: 'To-trekks taktisk kombinasjon' },
  long: { label: 'Lang kombinasjon', desc: 'Tre-trekks taktisk kombinasjon' },
  veryLong: { label: 'Svært lang kombinasjon', desc: 'Fire eller flere trekk' },
};

// Generic meta-tags in Lichess that are less descriptive than concrete tactical themes
const META_THEMES = new Set([
  'short',
  'long',
  'veryLong',
  'oneMove',
  'crushing',
  'advantage',
  'equality',
  'master',
  'masterVsMaster',
  'superGM',
]);

// Broad phase/mate tags that should yield to specific tactical, checkmate, or endgame themes when present
const BROAD_GENERIC_THEMES = new Set([
  'middlegame',
  'opening',
  'endgame',
  'mate',
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'mateIn4',
  'mateIn5',
]);

export function getThemeLabel(theme: string): string {
  return LICHESS_THEME_TRANSLATIONS[theme]?.label || theme;
}

export function getThemeDescription(theme: string): string {
  return LICHESS_THEME_TRANSLATIONS[theme]?.desc || `Lichess-tema: ${theme}`;
}

export function selectPrimaryTheme(themes: string[]): string {
  if (!themes || themes.length === 0) return 'middlegame';
  // 1. Prefer specific tactical, checkmate-pattern, or piece-endgame themes (e.g. operaMate, backRankMate, hangingPiece, rookEndgame)
  const specific = themes.find(
    (t) => !META_THEMES.has(t) && !BROAD_GENERIC_THEMES.has(t)
  );
  if (specific) return specific;
  // 2. Next prefer mateIn1..mateIn5 over generic 'mate' or game phase
  const mateInN = themes.find((t) => /^mateIn\d+$/.test(t));
  if (mateInN) return mateInN;
  // 3. Next prefer 'mate' or other non-phase themes
  const concrete = themes.find(
    (t) => !META_THEMES.has(t) && t !== 'middlegame' && t !== 'opening' && t !== 'endgame'
  );
  if (concrete) return concrete;
  const nonMeta = themes.find((t) => !META_THEMES.has(t));
  return nonMeta || themes[0];
}

// Parse a single CSV line handling optional quotes and ',', ';', or '\t' delimiters
function splitCsvLine(line: string): string[] {
  const commaCount = (line.match(/,/g) || []).length;
  const semiCount = (line.match(/;/g) || []).length;
  const tabCount = (line.match(/\t/g) || []).length;
  let delimiter = ',';
  if (tabCount > commaCount && tabCount >= semiCount && tabCount >= 2) {
    delimiter = '\t';
  } else if (semiCount > commaCount && semiCount >= 2) {
    delimiter = ';';
  }

  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parses CSV text in any of:
 * 1) `avachess-uniqueness-selection.v1` format:
 *    schema_version,puzzle_id,fen,moves,lichess_rating,lichess_rating_class,rating_band,rating_source,est_elo_score,model_version,lichess_themes,target_themes,piece_count,situation_hash
 * 2) `avatarchess_grade_XX.csv` format:
 *    schoolGrade,difficultyLevel,difficultyModel,puzzleId,primaryCategory,categoryLabel,subCategory,sourceThemes,lichessRating,ratingDeviation,popularity,nbPlays,fen,moves,solutionPliesAfterSetup,...,gameUrl,openingTags,source,est_elo_score,...
 * 3) Standard Lichess 9-10 column format:
 *    PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags
 * Automatically distributes puzzles across rating classes when targetLevel === 'auto',
 * or assigns to a specific level (1–25), and sorts each puzzle into its primary Lichess theme.
 */
export function parseLichessCsv(
  csvText: string,
  targetLevel: number | 'auto' = 'auto'
): { puzzles: ParsedPuzzleInput[]; skipped: number; errors: string[] } {
  const cleanText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const puzzles: ParsedPuzzleInput[] = [];
  let skipped = 0;
  const errors: string[] = [];

  let headerMap: Record<string, number> | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const cols = splitCsvLine(line);

    const firstColLower = (cols[0] || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    const secondColLower = (cols[1] || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (
      idx === 0 &&
      (firstColLower.includes('puzzleid') ||
        firstColLower === 'puzzle_id' ||
        firstColLower === 'schema_version' ||
        firstColLower === 'schoolgrade' ||
        firstColLower === 'school_grade' ||
        firstColLower === 'id' ||
        firstColLower === 'fen' ||
        secondColLower === 'fen' ||
        secondColLower === 'puzzle_id' ||
        secondColLower === 'difficultylevel')
    ) {
      headerMap = {};
      cols.forEach((colName, colIdx) => {
        const key = colName.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (key) headerMap![key] = colIdx;
      });
      continue;
    }

    if (cols.length < 3) {
      skipped++;
      if (errors.length < 5) {
        errors.push(`Linje ${idx + 1}: For få kolonner (${cols.length}).`);
      }
      continue;
    }

    let rawPuzzleId = '';
    let fen = '';
    let moves = '';
    let ratingNum = 1000;
    let rdNum = 75;
    let popNum = 90;
    let playsNum = 100;
    let themesRaw = '';
    let gameUrl = '';
    let openingTags = '';
    let derivedBandLevel: number | null = null;

    const isSchoolGradeFormat =
      (headerMap &&
        (headerMap['schoolgrade'] !== undefined ||
          (headerMap['fen'] !== undefined && headerMap['fen'] >= 8))) ||
      (cols.length >= 14 &&
        (cols[12] || '').includes('/') &&
        (cols[12] || '').split('/').length >= 7);

    const isAvaChessFormat =
      !isSchoolGradeFormat &&
      (firstColLower.startsWith('avachess') ||
        (cols.length >= 12 &&
          (cols[2] || '').includes('/') &&
          (cols[2] || '').split('/').length >= 7));

    if (isSchoolGradeFormat) {
      const fenIdx = headerMap?.['fen'] ?? 12;
      const movesIdx = headerMap?.['moves'] ?? 13;
      const idIdx = headerMap?.['puzzleid'] ?? 3;
      const gradeIdx = headerMap?.['schoolgrade'] ?? 0;
      const lichessRatingIdx = headerMap?.['lichessrating'] ?? 8;
      const rdIdx = headerMap?.['ratingdeviation'] ?? 9;
      const popIdx = headerMap?.['popularity'] ?? 10;
      const playsIdx = headerMap?.['nbplays'] ?? 11;
      const sourceThemesIdx = headerMap?.['sourcethemes'] ?? 7;
      const subCatIdx = headerMap?.['subcategory'] ?? 6;
      const primaryCatIdx = headerMap?.['primarycategory'] ?? 4;
      const gameUrlIdx = headerMap?.['gameurl'] ?? 24;
      const openingTagsIdx = headerMap?.['openingtags'] ?? 25;
      const estEloIdx = headerMap?.['esteloscore'] ?? 27;

      rawPuzzleId = (cols[idIdx] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      fen = cols[fenIdx] || '';
      moves = cols[movesIdx] || '';

      const schoolGrade = parseInt(cols[gradeIdx] || '', 10);
      const lichessRating = parseInt(cols[lichessRatingIdx] || '600', 10);
      rdNum = parseInt(cols[rdIdx] || '75', 10);
      popNum = parseInt(cols[popIdx] || '85', 10);
      playsNum = parseInt(cols[playsIdx] || '100', 10);
      const estScore = parseFloat(cols[estEloIdx] || '');

      themesRaw = [cols[sourceThemesIdx], cols[subCatIdx], cols[primaryCatIdx]]
        .filter(Boolean)
        .join(' ')
        .trim();
      gameUrl =
        (cols[gameUrlIdx] || '').slice(0, 200) ||
        (rawPuzzleId ? `https://lichess.org/training/${rawPuzzleId}` : '');
      openingTags = (cols[openingTagsIdx] || '').slice(0, 200);

      if (Number.isFinite(schoolGrade) && schoolGrade >= 1 && schoolGrade <= 25) {
        derivedBandLevel = schoolGrade;
        const bandMin = (schoolGrade - 1) * 100;
        const bandMax = schoolGrade === 25 ? 2500 : schoolGrade * 100 - 1;
        if (Number.isFinite(estScore)) {
          if (estScore >= bandMin && estScore <= bandMax) {
            ratingNum = Math.round(estScore);
          } else {
            ratingNum = Math.max(bandMin, Math.min(bandMax, bandMin + (Math.round(estScore) % 100)));
          }
        } else {
          ratingNum = bandMin + Math.min(99, Math.max(0, (lichessRating || 50) % 100));
        }
      } else if (Number.isFinite(estScore)) {
        ratingNum = Math.round(estScore);
      } else if (Number.isFinite(lichessRating)) {
        ratingNum = lichessRating;
      }
    } else if (isAvaChessFormat) {
      // avachess-uniqueness-selection.v1 schema:
      // 0: schema_version, 1: puzzle_id, 2: fen, 3: moves, 4: lichess_rating,
      // 5: lichess_rating_class, 6: rating_band, 7: rating_source, 8: est_elo_score,
      // 9: model_version, 10: lichess_themes, 11: target_themes, 12: piece_count, 13: situation_hash
      rawPuzzleId = (cols[1] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      fen = cols[2] || '';
      moves = cols[3] || '';
      const lichessRating = parseInt(cols[4] || '600', 10);
      const ratingBand = (cols[6] || '').trim();
      const estScore = parseFloat(cols[8] || '');
      themesRaw = (cols[11] || cols[10] || '').trim();
      gameUrl = rawPuzzleId ? `https://lichess.org/training/${rawPuzzleId}` : '';
      openingTags = (cols[5] || '').slice(0, 200);

      const bandMatch = ratingBand.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (bandMatch) {
        const bandMin = parseInt(bandMatch[1], 10);
        const bandMax = parseInt(bandMatch[2], 10);
        derivedBandLevel = getLevelForRating(bandMin);

        if (Number.isFinite(estScore)) {
          if (estScore >= bandMin && estScore <= bandMax) {
            ratingNum = Math.round(estScore);
          } else if (estScore >= 0 && estScore < 100 && bandMin >= 100) {
            ratingNum = Math.min(bandMax, bandMin + Math.round(estScore));
          } else {
            ratingNum = Math.max(bandMin, Math.min(bandMax, Math.round(estScore)));
          }
        } else {
          ratingNum = bandMin + Math.floor((bandMax - bandMin) / 2);
        }
      } else if (Number.isFinite(estScore)) {
        ratingNum = Math.round(estScore);
      } else if (Number.isFinite(lichessRating)) {
        ratingNum = lichessRating;
      }
    } else {
      rawPuzzleId = cols[0].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      fen = cols[1] || '';
      moves = cols[2] || '';
      ratingNum = parseInt(cols[3] || '1000', 10);
      rdNum = parseInt(cols[4] || '75', 10);
      popNum = parseInt(cols[5] || '80', 10);
      playsNum = parseInt(cols[6] || '100', 10);
      themesRaw = cols[7] ?? cols[4] ?? cols[3] ?? '';
      gameUrl = (cols[8] || '').slice(0, 200);
      openingTags = (cols[9] || '').slice(0, 200);

      if (cols[0].includes('/') && cols[0].split('/').length >= 7) {
        rawPuzzleId = `p_${idx + 1}`;
        fen = cols[0];
        moves = cols[1] || '';
        ratingNum = parseInt(cols[2] || '1000', 10);
        themesRaw = cols[6] ?? cols[3] ?? '';
      } else if (!fen.includes('/')) {
        // Fallback: scan columns for FEN string
        const detectedFenIdx = cols.findIndex(
          (c) => c.includes('/') && c.split('/').length >= 7
        );
        if (detectedFenIdx >= 0 && detectedFenIdx + 1 < cols.length) {
          fen = cols[detectedFenIdx];
          moves = cols[detectedFenIdx + 1] || '';
        }
      }
    }

    if (!rawPuzzleId) {
      rawPuzzleId = `p_${idx + 1}`;
    }

    fen = fen.slice(0, 140);
    moves = moves.replace(/\s+/g, ' ').trim().slice(0, 300);

    if (fen.length < 10 || !fen.includes('/') || moves.length < 4) {
      skipped++;
      if (errors.length < 5) {
        errors.push(`Linje ${idx + 1}: Ugyldig FEN eller trekkliste.`);
      }
      continue;
    }

    const level =
      targetLevel === 'auto'
        ? derivedBandLevel ?? getLevelForRating(ratingNum)
        : Math.max(1, Math.min(25, targetLevel));

    // When targetLevel is explicitly provided (1..25), ensure rating maps cleanly inside that level's rating band
    let adjustedRating = Number.isFinite(ratingNum)
      ? Math.max(0, Math.min(3500, ratingNum))
      : (level - 1) * 100 + 50;
    if (targetLevel !== 'auto') {
      const bandMin = (level - 1) * 100;
      const bandMax = level === 25 ? 2500 : level * 100 - 1;
      if (adjustedRating < bandMin || adjustedRating > bandMax) {
        adjustedRating = bandMin + (adjustedRating % 100);
      }
    }

    const rating = adjustedRating;
    const ratingDeviation = Number.isFinite(rdNum) ? Math.max(0, Math.min(1000, rdNum)) : 75;
    const popularity = Number.isFinite(popNum) ? Math.max(-100, Math.min(100, popNum)) : 80;
    const nbPlays = Number.isFinite(playsNum) ? Math.max(0, Math.min(100000000, playsNum)) : 100;

    if (/^\d+$/.test(themesRaw.trim())) {
      themesRaw = 'middlegame';
    }

    const parsedThemes = themesRaw
      .split(/[\s,]+/)
      .map((t) => t.trim().slice(0, 64))
      .filter((t) => t.length > 0 && !/^\d+$/.test(t));

    // Ensure primaryTheme is preserved inside the 15-element themes array even when alphabetically late
    const primaryTheme = selectPrimaryTheme(
      parsedThemes.length > 0 ? parsedThemes : ['middlegame']
    ).slice(0, 64);

    let themes = parsedThemes.length > 0 ? parsedThemes.slice(0, 15) : ['middlegame'];
    if (!themes.includes(primaryTheme)) {
      themes = [primaryTheme, ...themes.slice(0, 14)];
    }

    puzzles.push({
      puzzleId: rawPuzzleId,
      level,
      fen,
      moves,
      rating,
      ratingDeviation,
      popularity,
      nbPlays,
      themes,
      primaryTheme,
      gameUrl,
      openingTags,
    });
  }

  return { puzzles, skipped, errors };
}

/**
 * Converts ParsedPuzzleInput items to PuzzleDocument items with deterministic IDs (`L{level}_{puzzleId}`).
 */
export function convertParsedToPuzzleDocuments(
  puzzles: ParsedPuzzleInput[],
  authorId = 'openzero_bundled'
): PuzzleDocument[] {
  return puzzles.map((p, idx) => {
    const safePuzzleId =
      p.puzzleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `p_${idx + 1}`;
    const safeLevel = Math.max(1, Math.min(25, Math.round(p.level)));
    const id = `L${safeLevel}_${safePuzzleId}`.slice(0, 128);
    return {
      id,
      puzzleId: safePuzzleId,
      level: safeLevel,
      fen: p.fen,
      moves: p.moves,
      rating: p.rating,
      ratingDeviation: p.ratingDeviation,
      popularity: p.popularity,
      nbPlays: p.nbPlays,
      themes: p.themes,
      primaryTheme: p.primaryTheme,
      gameUrl: p.gameUrl,
      openingTags: p.openingTags,
      isPublic: true,
      authorId,
    };
  });
}

/**
 * Distributes the bundled 4,049 Lichess tactical puzzles across Nivå 1–9 (0–99 through 800–899)
 * sorted by tactical difficulty within each theme so every single level from Nivå 1 to Nivå 9
 * is populated, activated, and immediately playable (~450 puzzles per level across 20+ themes).
 */
export function buildBundledPuzzlesForLevels1To9(
  csvText: string,
  authorId = 'openzero_bundled'
): PuzzleDocument[] {
  const parsed = parseLichessCsv(csvText, 1);
  if (parsed.puzzles.length === 0) return INSTANT_SEED_PUZZLES_LEVELS_1_TO_9;

  const byTheme = new Map<string, ParsedPuzzleInput[]>();
  for (const p of parsed.puzzles) {
    const themeKey = p.primaryTheme || p.themes[0] || 'middlegame';
    const list = byTheme.get(themeKey) || [];
    list.push(p);
    byTheme.set(themeKey, list);
  }

  const distributed: ParsedPuzzleInput[] = [];

  for (const [, list] of byTheme.entries()) {
    list.sort((a, b) => a.rating - b.rating || a.puzzleId.localeCompare(b.puzzleId));
    const total = list.length;

    if (total >= 9) {
      list.forEach((item, idx) => {
        const assignedLevel = Math.min(9, Math.floor((idx * 9) / total) + 1);
        const bandMin = (assignedLevel - 1) * 100;
        const pctInLevel =
          total > 9
            ? ((idx - Math.floor(((assignedLevel - 1) * total) / 9)) /
                Math.max(1, Math.ceil(total / 9))) *
              98
            : item.rating % 100;
        const mappedRating = Math.min(
          bandMin + 99,
          Math.max(bandMin, Math.round(bandMin + pctInLevel))
        );
        distributed.push({
          ...item,
          level: assignedLevel,
          rating: mappedRating,
        });
      });
    } else {
      // For smaller themes (< 9 puzzles), replicate across Nivå 1–9 so every level has the theme available
      for (let lvl = 1; lvl <= 9; lvl++) {
        const sourceItem = list[(lvl - 1) % total];
        const bandMin = (lvl - 1) * 100;
        const mappedRating = bandMin + ((sourceItem.rating + lvl * 11) % 100);
        distributed.push({
          ...sourceItem,
          puzzleId: `${sourceItem.puzzleId}_L${lvl}`,
          level: lvl,
          rating: mappedRating,
        });
      }
    }
  }

  const docs = convertParsedToPuzzleDocuments(distributed, authorId);
  const byId = new Map<string, PuzzleDocument>();
  for (const seed of INSTANT_SEED_PUZZLES_LEVELS_1_TO_9) {
    byId.set(seed.id, seed);
  }
  for (const doc of docs) {
    byId.set(doc.id, doc);
  }
  return Array.from(byId.values());
}

/**
 * Selects up to `maxPerThemePerLevel` puzzles per (level, primaryTheme) pair so Firestore batch uploads
 * cover every single theme on the level with enough puzzles while staying within Firestore free-tier quotas.
 */
export function selectBalancedPuzzlesForFirestore(
  puzzles: ParsedPuzzleInput[],
  maxPerThemePerLevel = 25
): ParsedPuzzleInput[] {
  const counts = new Map<string, number>();
  const selected: ParsedPuzzleInput[] = [];

  for (const p of puzzles) {
    const key = `L${p.level}_${p.primaryTheme}`;
    const current = counts.get(key) || 0;
    if (current < maxPerThemePerLevel) {
      counts.set(key, current + 1);
      selected.push(p);
    }
  }

  return selected;
}

export const BUNDLED_TRINN1_CSV_PATH =
  '/assets/aistudio/selection_0-99_20261107T084420Z_1bdafaad_1de88dc3.csv';

/**
 * Instant synchronous seed puzzles for Nivå 1–9 (0–99 through 800–899) so every level 1–9
 * has real, verified Lichess positions on the chessboard from millisecond 0 before async CSV/Firestore loads complete.
 */
const RAW_INSTANT_SEED_LEVELS_1_TO_9: Array<{
  level: number;
  puzzleId: string;
  fen: string;
  moves: string;
  rating: number;
  primaryTheme: string;
  themes: string[];
}> = [
  // Nivå 1: Sjakkspire (0–99)
  {
    level: 1,
    puzzleId: 'e66YL',
    fen: '3k4/2p5/1B6/1P6/P3bPp1/5p2/7P/7K w - - 0 43',
    moves: 'b6e3 f3f2',
    rating: 25,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'bishopEndgame', 'discoveredCheck', 'mateIn1'],
  },
  {
    level: 1,
    puzzleId: 'E6TCk',
    fen: '3r4/2p3pk/3b2Np/8/1n6/7q/4r1P1/R2Q2RK w - - 0 31',
    moves: 'g2h3 e2h2',
    rating: 48,
    primaryTheme: 'operaMate',
    themes: ['operaMate', 'mateIn1', 'middlegame'],
  },
  {
    level: 1,
    puzzleId: 'xNzGA',
    fen: '6k1/1p3p2/5p1p/2p5/3b4/2pB3q/rr4P1/3QNR1K w - - 0 34',
    moves: 'g2h3 b2h2',
    rating: 72,
    primaryTheme: 'pillsburysMate',
    themes: ['pillsburysMate', 'mateIn1', 'middlegame'],
  },
  // Nivå 2: Bondelærling (100–199)
  {
    level: 2,
    puzzleId: 'LPcNt',
    fen: '3bk3/8/4PP1p/1pB2K1p/8/8/8/8 b - - 1 41',
    moves: 'h5h4 f6f7',
    rating: 128,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'bishopEndgame', 'mateIn1'],
  },
  {
    level: 2,
    puzzleId: 'xL9ip',
    fen: '4kb2/8/4KP2/B1p3p1/p1Pp2P1/P3p3/8/8 b - - 4 63',
    moves: 'e3e2 f6f7',
    rating: 152,
    primaryTheme: 'bishopEndgame',
    themes: ['bishopEndgame', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 2,
    puzzleId: 'Gsvrw',
    fen: '7k/5ppP/8/1p2b2P/4P3/1bp1N3/8/rK2R2R w - - 1 38',
    moves: 'b1a1 c3c2',
    rating: 175,
    primaryTheme: 'discoveredCheck',
    themes: ['discoveredCheck', 'advancedPawn', 'mateIn1'],
  },
  // Nivå 3: Bondeoppdager (200–299)
  {
    level: 3,
    puzzleId: '9Em96',
    fen: '6k1/1q5p/p3p3/1p6/8/1P2bp2/2P4P/2B1RR1K w - - 0 36',
    moves: 'c1e3 f3f2',
    rating: 230,
    primaryTheme: 'discoveredAttack',
    themes: ['discoveredAttack', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 3,
    puzzleId: 'R3YvL',
    fen: '2R4k/7p/4qPpP/3pB3/p2p4/3P2P1/2n2PK1/8 b - - 0 34',
    moves: 'e6c8 f6f7',
    rating: 255,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'discoveredCheck', 'mateIn1'],
  },
  {
    level: 3,
    puzzleId: 'Fpjar',
    fen: '8/pb3k1p/1p2p2Q/8/5P2/5p2/PP3N1P/3q3K w - - 9 38',
    moves: 'f2d1 f3f2',
    rating: 280,
    primaryTheme: 'discoveredCheck',
    themes: ['discoveredCheck', 'advancedPawn', 'mateIn1'],
  },
  // Nivå 4: Springerspretter (300–399)
  {
    level: 4,
    puzzleId: '3MTPF',
    fen: '5rkQ/pp2P2p/6p1/8/6q1/P7/1P6/K7 b - - 1 32',
    moves: 'g8h8 e7f8q',
    rating: 325,
    primaryTheme: 'hangingPiece',
    themes: ['hangingPiece', 'promotion', 'mateIn1'],
  },
  {
    level: 4,
    puzzleId: 'Sms6A',
    fen: '3nkN2/pp6/3P1KN1/5p2/6P1/6n1/P7/8 b - - 3 42',
    moves: 'f5g4 d6d7',
    rating: 350,
    primaryTheme: 'knightEndgame',
    themes: ['knightEndgame', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 4,
    puzzleId: 'rsmti',
    fen: '4k3/p3P2p/1p2KP2/2p5/8/P6P/1n3P2/8 b - - 0 40',
    moves: 'b2d3 f6f7',
    rating: 378,
    primaryTheme: 'knightEndgame',
    themes: ['knightEndgame', 'advancedPawn', 'mateIn1'],
  },
  // Nivå 5: Løperjeger (400–499)
  {
    level: 5,
    puzzleId: 'Sp2ks',
    fen: 'rr4k1/4Pp1p/6p1/7P/4P1P1/1pR2P2/p7/1K3BNR w - - 0 28',
    moves: 'b1a1 b3b2',
    rating: 430,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 5,
    puzzleId: 'Eit3f',
    fen: '2k5/2P5/2KP2p1/p1N2pP1/P7/8/4p3/8 b - - 1 66',
    moves: 'e2e1q d6d7',
    rating: 455,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 5,
    puzzleId: 'iGniQ',
    fen: '2n5/2P5/6p1/8/8/2Bkp2P/1p4P1/bN1K4 w - - 0 48',
    moves: 'c3e1 e3e2',
    rating: 482,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  // Nivå 6: Tårnvokter (500–599)
  {
    level: 6,
    puzzleId: 'ob2ct',
    fen: '2r1k3/2N3p1/3KP1p1/6P1/2P5/7P/8/8 b - - 10 54',
    moves: 'e8d8 e6e7',
    rating: 525,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 6,
    puzzleId: 'AGBsK',
    fen: '5k2/8/8/3b4/8/1P3pp1/P1P3p1/4R1K1 w - - 0 42',
    moves: 'e1d1 f3f2',
    rating: 555,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 6,
    puzzleId: 'yvDIB',
    fen: '3k1b2/7p/2N1PP2/3K4/1p6/6p1/8/8 b - - 1 52',
    moves: 'd8e8 f6f7',
    rating: 580,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  // Nivå 7: Rokademester (600–699)
  {
    level: 7,
    puzzleId: 'kRdaS',
    fen: 'r5k1/1n4Bp/2pbPP2/7N/6P1/5K1P/8/8 b - - 0 37',
    moves: 'b7c5 f6f7',
    rating: 630,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 7,
    puzzleId: 'Kns4A',
    fen: '5k2/p4P2/4K1P1/1p3N2/8/8/P1p5/8 b - - 0 44',
    moves: 'c2c1q g6g7',
    rating: 660,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 7,
    puzzleId: '2jLrY',
    fen: '8/8/P1b5/5p2/8/1N4kp/1PP5/5B1K w - - 1 51',
    moves: 'h1g1 h3h2',
    rating: 685,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  // Nivå 8: Sentrumsbygger (700–799)
  {
    level: 8,
    puzzleId: 'MSnjh',
    fen: '6k1/2p3B1/6KP/2p5/1p6/1P1P1P2/2P1p3/8 b - - 0 44',
    moves: 'e2e1q h6h7',
    rating: 730,
    primaryTheme: 'advancedPawn',
    themes: ['advancedPawn', 'endgame', 'mateIn1'],
  },
  {
    level: 8,
    puzzleId: 'hSWFN',
    fen: 'k1Q2q2/p2P4/1p6/8/8/2P3P1/5NK1/1q6 b - - 1 51',
    moves: 'f8c8 d7c8q',
    rating: 755,
    primaryTheme: 'promotion',
    themes: ['promotion', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 8,
    puzzleId: '3xYo4',
    fen: '8/8/1Q6/8/2p5/k1Pb4/3Kp3/8 w - - 13 78',
    moves: 'd2c1 e2e1q',
    rating: 785,
    primaryTheme: 'promotion',
    themes: ['promotion', 'advancedPawn', 'mateIn1'],
  },
  // Nivå 9: Gaffelmester (800–899)
  {
    level: 9,
    puzzleId: '6EJda',
    fen: '4k3/R5P1/3K4/8/8/p3q3/8/r7 b - - 3 46',
    moves: 'e3a7 g7g8q',
    rating: 830,
    primaryTheme: 'promotion',
    themes: ['promotion', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 9,
    puzzleId: 'y9sHG',
    fen: '1k6/1P6/KPP2p1p/4p1p1/6P1/5P2/3p3P/8 b - - 1 47',
    moves: 'd2d1q c6c7',
    rating: 860,
    primaryTheme: 'queenEndgame',
    themes: ['queenEndgame', 'advancedPawn', 'mateIn1'],
  },
  {
    level: 9,
    puzzleId: 'E6TCk_L9',
    fen: '3r4/2p3pk/3b2Np/8/1n6/7q/4r1P1/R2Q2RK w - - 0 31',
    moves: 'g2h3 e2h2',
    rating: 885,
    primaryTheme: 'operaMate',
    themes: ['operaMate', 'mateIn1', 'middlegame'],
  },
];

export const INSTANT_SEED_PUZZLES_LEVELS_1_TO_9: PuzzleDocument[] =
  RAW_INSTANT_SEED_LEVELS_1_TO_9.map((item) => ({
    id: `L${item.level}_${item.puzzleId}`,
    puzzleId: item.puzzleId,
    level: item.level,
    fen: item.fen,
    moves: item.moves,
    rating: item.rating,
    ratingDeviation: 75,
    popularity: 90,
    nbPlays: 250,
    themes: item.themes,
    primaryTheme: item.primaryTheme,
    gameUrl: `https://lichess.org/training/${item.puzzleId.replace(/_L\d+$/, '')}`,
    openingTags: '',
    isPublic: true,
    authorId: 'openzero_bundled',
  }));

/**
 * Sample CSV in avachess-uniqueness-selection.v1 format for quick testing
 */
export const SAMPLE_LICHESS_CSV = `schema_version,puzzle_id,fen,moves,lichess_rating,lichess_rating_class,rating_band,rating_source,est_elo_score,model_version,lichess_themes,target_themes,piece_count,situation_hash
avachess-uniqueness-selection.v1,e66YL,3k4/2p5/1B6/1P6/P3bPp1/5p2/7P/7K w - - 0 43,b6e3 f3f2,695,under800,0-99,approved_ava,0,draft-0fc6aa8651ee-approved-8141d07c3418,advancedPawn bishopEndgame discoveredAttack discoveredCheck endgame master masterVsMaster mate mateIn1 oneMove,advancedPawn bishopEndgame discoveredAttack discoveredCheck endgame master masterVsMaster mate mateIn1 oneMove,11,54cb36a40d47ab08930fe6c0
avachess-uniqueness-selection.v1,E6TCk,3r4/2p3pk/3b2Np/8/1n6/7q/4r1P1/R2Q2RK w - - 0 31,g2h3 e2h2,712,under800,0-99,approved_ava,98,draft-0fc6aa8651ee-approved-8141d07c3418,mate mateIn1 middlegame oneMove operaMate,mate mateIn1 middlegame oneMove operaMate,14,c4aac1fa61bd422246e6d0ae
avachess-uniqueness-selection.v1,xNzGA,6k1/1p3p2/5p1p/2p5/3b4/2pB3q/rr4P1/3QNR1K w - - 0 34,g2h3 b2h2,757,under800,0-99,approved_ava,72,draft-0fc6aa8651ee-approved-8141d07c3418,mate mateIn1 middlegame oneMove pillsburysMate,mate mateIn1 middlegame oneMove pillsburysMate,16,4983eaa8552be754d330cdc2`;


