import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  writeBatch,
  deleteDoc,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BADGE_MIN_SOLVED_REQUIRED,
  BadgeTier,
  BadgeType,
  MIXED_FINAL_THEME_ID,
  PUZZLE_LEVELS,
  ParsedPuzzleInput,
  PuzzleDocument,
  UserPuzzleBadge,
  UserPuzzleStats,
  buildBadgeKey,
  getBadgeTierForElo,
  getLevelForRating,
  getThemeLabel,
} from '../types/puzzle';

const PUZZLES_COLLECTION = 'puzzles';
const PUZZLE_STATS_COLLECTION = 'puzzleStats';
const PUZZLE_BADGES_COLLECTION = 'puzzleBadges';
const PLAYER_STATS_STORAGE_KEY = 'openzero_player_stats_id';

/**
 * Returns the authenticated user's UID if signed in, or a persistent local player_<id>
 * that satisfies the Firestore security rules (`^player_[a-zA-Z0-9_\-]+$`).
 */
export function getActivePlayerStatsId(): string {
  const uid = auth.currentUser?.uid;
  if (uid && /^[a-zA-Z0-9_-]+$/.test(uid)) {
    return uid.slice(0, 128);
  }

  try {
    const existing = localStorage.getItem(PLAYER_STATS_STORAGE_KEY);
    if (existing && /^player_[a-zA-Z0-9_-]+$/.test(existing)) {
      return existing.slice(0, 128);
    }
    const generated = `player_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem(PLAYER_STATS_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'player_default_local';
  }
}

/**
 * Subscribe to the user's puzzle statistics document in Firestore (`/puzzleStats/{statsId}`).
 */
export function subscribeToUserPuzzleStats(
  playerId: string,
  onStats: (stats: UserPuzzleStats | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safePlayerId =
    playerId && /^[a-zA-Z0-9_-]+$/.test(playerId)
      ? playerId.slice(0, 128)
      : getActivePlayerStatsId();
  const docPath = `${PUZZLE_STATS_COLLECTION}/${safePlayerId}`;
  const docRef = doc(db, PUZZLE_STATS_COLLECTION, safePlayerId);

  return onSnapshot(
    docRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onStats(null);
        return;
      }
      const data = docSnap.data();
      onStats({
        playerId: String(data.playerId || safePlayerId),
        totalSolved: Number(data.totalSolved || 0),
        roundsCompleted: Number(data.roundsCompleted || 0),
        bestSolvedInRound: Number(data.bestSolvedInRound || 0),
        lastSolvedInRound: Number(data.lastSolvedInRound || 0),
        lastLevel: Number(data.lastLevel || 1),
        lastTheme: String(data.lastTheme || 'middlegame'),
        lastTimeUsedSeconds: Number(data.lastTimeUsedSeconds || 0),
        highestLevelReached: Number(data.highestLevelReached || 1),
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch (formattedErr) {
        if (onError && formattedErr instanceof Error) {
          onError(formattedErr);
        }
      }
    }
  );
}

/**
 * Saves or updates the user's puzzle statistics in Firestore (`/puzzleStats/{statsId}`),
 * recording how many puzzles the user solved before time ran out in the round.
 */
export async function saveUserPuzzleRoundStatsToFirestore(params: {
  playerId?: string;
  solvedDelta?: number;
  solvedInRound: number;
  isRoundCompleted: boolean;
  level: number;
  theme: string;
  timeUsedSeconds: number;
}): Promise<void> {
  const safePlayerId =
    params.playerId && /^[a-zA-Z0-9_-]+$/.test(params.playerId)
      ? params.playerId.slice(0, 128)
      : getActivePlayerStatsId();
  const docPath = `${PUZZLE_STATS_COLLECTION}/${safePlayerId}`;
  const docRef = doc(db, PUZZLE_STATS_COLLECTION, safePlayerId);

  const safeLevel = Math.max(1, Math.min(25, Math.round(params.level || 1)));
  const safeTheme = String(params.theme || 'middlegame').slice(0, 64) || 'middlegame';
  const safeSolvedInRound = Math.max(0, Math.min(10000, Math.round(params.solvedInRound || 0)));
  const safeDelta = Math.max(0, Math.min(10000, Math.round(params.solvedDelta || 0)));
  const safeTimeUsed = Math.max(0, Math.min(180, Math.round(params.timeUsedSeconds || 0)));

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      const createPayload = {
        playerId: safePlayerId,
        totalSolved: Math.max(safeSolvedInRound, safeDelta),
        roundsCompleted: params.isRoundCompleted ? 1 : 0,
        bestSolvedInRound: safeSolvedInRound,
        lastSolvedInRound: safeSolvedInRound,
        lastLevel: safeLevel,
        lastTheme: safeTheme,
        lastTimeUsedSeconds: safeTimeUsed,
        highestLevelReached: safeLevel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, createPayload);
    } else {
      const existingData = existingSnap.data();
      const prevTotalSolved = Math.max(0, Number(existingData.totalSolved || 0));
      const prevRoundsCompleted = Math.max(0, Number(existingData.roundsCompleted || 0));
      const prevBestSolved = Math.max(0, Number(existingData.bestSolvedInRound || 0));
      const prevHighestLevel = Math.max(1, Number(existingData.highestLevelReached || 1));

      const nextTotalSolved = Math.min(10000000, prevTotalSolved + safeDelta);
      const nextRoundsCompleted = Math.min(
        1000000,
        prevRoundsCompleted + (params.isRoundCompleted ? 1 : 0)
      );
      const nextBestSolved = Math.min(10000, Math.max(prevBestSolved, safeSolvedInRound));
      const nextHighestLevel = Math.min(25, Math.max(prevHighestLevel, safeLevel));

      await updateDoc(docRef, {
        totalSolved: nextTotalSolved,
        roundsCompleted: nextRoundsCompleted,
        bestSolvedInRound: nextBestSolved,
        lastSolvedInRound: safeSolvedInRound,
        lastLevel: safeLevel,
        lastTheme: safeTheme,
        lastTimeUsedSeconds: safeTimeUsed,
        highestLevelReached: nextHighestLevel,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/**
 * Subscribe to the user's earned puzzle badges in Firestore (`/puzzleBadges/{badgeDocId}`).
 * Uses `where('isPublic', '==', true)` and `where('playerId', '==', safePlayerId)` to satisfy the Query Enforcer.
 */
export function subscribeToUserPuzzleBadges(
  playerId: string,
  onBadges: (badges: UserPuzzleBadge[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const safePlayerId =
    playerId && /^[a-zA-Z0-9_-]+$/.test(playerId)
      ? playerId.slice(0, 128)
      : getActivePlayerStatsId();

  const q = query(
    collection(db, PUZZLE_BADGES_COLLECTION),
    where('isPublic', '==', true),
    where('playerId', '==', safePlayerId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: UserPuzzleBadge[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const lvl = Math.max(1, Math.min(25, Number(d.level || 1)));
        const levelDef = PUZZLE_LEVELS.find((l) => l.level === lvl) || PUZZLE_LEVELS[0];
        const elo = Math.max(0, Math.min(3500, Number(d.eloRating ?? levelDef.minRating)));
        const validTiers: BadgeTier[] = ['bronze', 'silver', 'gold', 'platinum', 'diamond'];
        const rawTier = String(d.tier || '') as BadgeTier;
        const tier: BadgeTier = validTiers.includes(rawTier)
          ? rawTier
          : getBadgeTierForElo(elo, lvl).tier;
        const themeStr = String(d.theme || 'middlegame');

        return {
          id: docSnap.id,
          badgeKey: String(d.badgeKey || buildBadgeKey(lvl, themeStr)),
          playerId: String(d.playerId || safePlayerId),
          level: lvl,
          levelName: String(d.levelName || levelDef.levelName),
          ratingLabel: String(d.ratingLabel || levelDef.ratingLabel),
          eloRating: elo,
          theme: themeStr,
          themeLabel: String(d.themeLabel || getThemeLabel(themeStr)),
          badgeType:
            d.badgeType === 'level_final' || themeStr === MIXED_FINAL_THEME_ID
              ? 'level_final'
              : 'theme',
          tier,
          solvedCount: Math.max(BADGE_MIN_SOLVED_REQUIRED, Number(d.solvedCount || 25)),
          timeRemainingSeconds: Math.max(0, Math.min(180, Number(d.timeRemainingSeconds || 0))),
          isPublic: Boolean(d.isPublic),
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        };
      });

      items.sort((a, b) => {
        if (a.level !== b.level) return a.level - b.level;
        if (a.badgeType !== b.badgeType) return a.badgeType === 'level_final' ? 1 : -1;
        return a.themeLabel.localeCompare(b.themeLabel, 'nb');
      });

      onBadges(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PUZZLE_BADGES_COLLECTION);
      } catch (formattedErr) {
        if (onError && formattedErr instanceof Error) {
          onError(formattedErr);
        }
      }
    }
  );
}

/**
 * Awards and persists a dynamic badge in Firestore (`/puzzleBadges/{badgeDocId}`)
 * when a user achieves at least 25 solved puzzles before time runs out on a theme or final test on a difficulty level.
 */
export async function awardUserPuzzleBadgeToFirestore(params: {
  playerId?: string;
  level?: number;
  eloRating: number;
  theme: string;
  solvedCount: number;
  timeRemainingSeconds: number;
}): Promise<{ badge: UserPuzzleBadge; isNewBadge: boolean } | null> {
  // Enforce the requirement: must reach at least 25 before time runs out
  if (params.solvedCount < BADGE_MIN_SOLVED_REQUIRED || params.timeRemainingSeconds <= 0) {
    return null;
  }

  const safePlayerId =
    params.playerId && /^[a-zA-Z0-9_-]+$/.test(params.playerId)
      ? params.playerId.slice(0, 128)
      : getActivePlayerStatsId();

  const safeElo = Math.max(0, Math.min(3500, Math.round(params.eloRating || 0)));
  const derivedLevel =
    params.level && params.level >= 1 && params.level <= 25
      ? Math.round(params.level)
      : getLevelForRating(safeElo);
  const levelDef = PUZZLE_LEVELS.find((l) => l.level === derivedLevel) || PUZZLE_LEVELS[0];

  const safeTheme =
    (params.theme || 'middlegame').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'middlegame';
  const badgeKey = buildBadgeKey(derivedLevel, safeTheme);
  const docId = `${safePlayerId}_${badgeKey}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const docPath = `${PUZZLE_BADGES_COLLECTION}/${docId}`;
  const docRef = doc(db, PUZZLE_BADGES_COLLECTION, docId);

  const badgeType: BadgeType = safeTheme === MIXED_FINAL_THEME_ID ? 'level_final' : 'theme';
  const { tier } = getBadgeTierForElo(safeElo, derivedLevel);
  const safeSolvedCount = Math.max(
    BADGE_MIN_SOLVED_REQUIRED,
    Math.min(10000, Math.round(params.solvedCount))
  );
  const safeTimeRemaining = Math.max(
    0,
    Math.min(180, Math.round(params.timeRemainingSeconds))
  );
  const themeLabel = (
    safeTheme === MIXED_FINAL_THEME_ID
      ? `Finaleprøve: Alt blandet (${levelDef.title})`
      : getThemeLabel(safeTheme)
  ).slice(0, 96);

  try {
    const existingSnap = await getDoc(docRef);
    let isNewBadge = false;

    if (!existingSnap.exists()) {
      isNewBadge = true;
      await setDoc(docRef, {
        badgeKey,
        playerId: safePlayerId,
        level: derivedLevel,
        levelName: levelDef.levelName.slice(0, 64),
        ratingLabel: levelDef.ratingLabel.slice(0, 32),
        eloRating: safeElo,
        theme: safeTheme,
        themeLabel,
        badgeType,
        tier,
        solvedCount: safeSolvedCount,
        timeRemainingSeconds: safeTimeRemaining,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existingSnap.data();
      const prevSolved = Math.max(
        BADGE_MIN_SOLVED_REQUIRED,
        Number(existingData.solvedCount || BADGE_MIN_SOLVED_COUNT_FALLBACK)
      );
      const prevTimeRemaining = Math.max(0, Number(existingData.timeRemainingSeconds || 0));

      await updateDoc(docRef, {
        eloRating: safeElo,
        solvedCount: Math.max(prevSolved, safeSolvedCount),
        timeRemainingSeconds: Math.max(prevTimeRemaining, safeTimeRemaining),
        tier,
        updatedAt: serverTimestamp(),
      });
    }

    const badgeObj: UserPuzzleBadge = {
      id: docId,
      badgeKey,
      playerId: safePlayerId,
      level: derivedLevel,
      levelName: levelDef.levelName,
      ratingLabel: levelDef.ratingLabel,
      eloRating: safeElo,
      theme: safeTheme,
      themeLabel,
      badgeType,
      tier,
      solvedCount: safeSolvedCount,
      timeRemainingSeconds: safeTimeRemaining,
      isPublic: true,
    };

    return { badge: badgeObj, isNewBadge };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
    return null;
  }
}

const BADGE_MIN_SOLVED_COUNT_FALLBACK = 25;

/**
 * Subscribe to all public puzzles in Firestore.
 * Uses `where('isPublic', '==', true)` to satisfy the Firestore security rule Query Enforcer.
 */
export function subscribeToPublicPuzzles(
  onData: (puzzles: PuzzleDocument[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, PUZZLES_COLLECTION), where('isPublic', '==', true));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: PuzzleDocument[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          puzzleId: String(data.puzzleId || docSnap.id),
          level: Number(data.level || 1),
          fen: String(data.fen || ''),
          moves: String(data.moves || ''),
          rating: Number(data.rating || 0),
          ratingDeviation: Number(data.ratingDeviation || 75),
          popularity: Number(data.popularity || 80),
          nbPlays: Number(data.nbPlays || 0),
          themes: Array.isArray(data.themes) ? data.themes.map(String) : ['middlegame'],
          primaryTheme: String(data.primaryTheme || 'middlegame'),
          gameUrl: String(data.gameUrl || ''),
          openingTags: String(data.openingTags || ''),
          isPublic: Boolean(data.isPublic),
          authorId: String(data.authorId || ''),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PUZZLES_COLLECTION);
      } catch (formattedErr) {
        if (onError && formattedErr instanceof Error) {
          onError(formattedErr);
        }
      }
    }
  );
}

/**
 * Upload parsed Lichess puzzles to Firestore in batches of up to 400 documents.
 * Enforces all field constraints defined in `firebase-blueprint.json` and `firestore.rules`.
 */
export async function uploadPuzzlesToFirestore(
  puzzles: ParsedPuzzleInput[],
  authorId?: string | null,
  onProgress?: (uploadedCount: number, totalCount: number) => void
): Promise<number> {
  const currentUser = auth.currentUser;
  const safeAuthorId =
    currentUser &&
    currentUser.emailVerified &&
    currentUser.email === 'magnar.totland@gmail.com' &&
    authorId &&
    authorId === currentUser.uid &&
    /^[a-zA-Z0-9_-]+$/.test(authorId)
      ? authorId.slice(0, 128)
      : 'openzero_admin';

  const CHUNK_SIZE = 400;
  let uploaded = 0;

  for (let i = 0; i < puzzles.length; i += CHUNK_SIZE) {
    const chunk = puzzles.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const p of chunk) {
      const safePuzzleId = p.puzzleId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `p_${Date.now()}`;
      const safeLevel = Math.max(1, Math.min(25, Math.round(p.level)));
      const docId = `L${safeLevel}_${safePuzzleId}`.slice(0, 128);
      const docRef = doc(db, PUZZLES_COLLECTION, docId);

      const safeThemes = (p.themes.length > 0 ? p.themes : ['middlegame'])
        .map((t) => String(t).slice(0, 64))
        .filter((t) => t.length >= 1)
        .slice(0, 15);

      const payload = {
        puzzleId: safePuzzleId,
        level: safeLevel,
        fen: p.fen.slice(0, 140),
        moves: p.moves.slice(0, 300),
        rating: Math.max(0, Math.min(3500, Math.round(p.rating))),
        ratingDeviation: Math.max(0, Math.min(1000, Math.round(p.ratingDeviation))),
        popularity: Math.max(-100, Math.min(100, Math.round(p.popularity))),
        nbPlays: Math.max(0, Math.min(100000000, Math.round(p.nbPlays))),
        themes: safeThemes,
        primaryTheme: (p.primaryTheme || safeThemes[0] || 'middlegame').slice(0, 64),
        gameUrl: (p.gameUrl || '').slice(0, 200),
        openingTags: (p.openingTags || '').slice(0, 200),
        isPublic: true,
        authorId: safeAuthorId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(docRef, payload);
    }

    try {
      await batch.commit();
      uploaded += chunk.length;
      onProgress?.(uploaded, puzzles.length);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, PUZZLES_COLLECTION);
    }
  }

  return uploaded;
}

/**
 * Delete a single puzzle document from Firestore.
 */
export async function deletePuzzleFromFirestore(docId: string): Promise<void> {
  const path = `${PUZZLES_COLLECTION}/${docId}`;
  try {
    await deleteDoc(doc(db, PUZZLES_COLLECTION, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Delete multiple puzzle documents (e.g. clearing a level or theme) in batches.
 */
export async function deletePuzzlesBatchFromFirestore(docIds: string[]): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < docIds.length; i += CHUNK_SIZE) {
    const chunk = docIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, PUZZLES_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, PUZZLES_COLLECTION);
    }
  }
}

