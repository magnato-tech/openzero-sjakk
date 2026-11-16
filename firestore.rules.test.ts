/**
 * Security Rules Dirty Dozen Verification Suite (`firestore.rules.test.ts`)
 * Verifies all 12 adversarial payloads defined in `security_spec.md` return PERMISSION_DENIED.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collection: string;
  docId: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: {
    uid: string;
    email?: string;
    email_verified?: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

const VALID_BASE_PUZZLE = {
  puzzleId: '00sHx',
  level: 1,
  fen: 'q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17',
  moves: 'e8d7 a2e6 d7d8 f7f8q',
  rating: 95,
  ratingDeviation: 80,
  popularity: 92,
  nbPlays: 420,
  themes: ['mate', 'mateIn2', 'short'],
  primaryTheme: 'mateIn2',
  gameUrl: 'https://lichess.org/yyznGmXs/black#34',
  openingTags: 'Italian_Game',
  isPublic: true,
  authorId: 'admin_uid_1',
  createdAt: '__SERVER_TIMESTAMP__',
  updatedAt: '__SERVER_TIMESTAMP__',
};

export const DIRTY_DOZEN_TESTS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Puzzle Write',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: null,
    payload: VALID_BASE_PUZZLE,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-Admin Puzzle Write',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'regular_user_1', email: 'player@example.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, authorId: 'regular_user_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Admin Email Spoof',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: false },
    payload: VALID_BASE_PUZZLE,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow/Ghost Field Injection on Create',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, isSuperPuzzle: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow/Ghost Field Injection on Update',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'update',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, hackedField: 'evil' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Out-of-Bounds Level (level 26)',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, level: 26 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Oversized String / Resource Poisoning',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, fen: 'x'.repeat(5000) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unbounded Theme Array (50 elements)',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, themes: new Array(50).fill('fork') },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Author Spoofing',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, authorId: 'spoofed_uid_999' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable Field Tampering on Update',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'update',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, authorId: 'changed_author' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Forged Client Timestamp on Create',
    collection: 'puzzles',
    docId: '00sHx',
    operation: 'create',
    auth: { uid: 'admin_uid_1', email: 'magnar.totland@gmail.com', email_verified: true },
    payload: { ...VALID_BASE_PUZZLE, createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unfiltered / Non-Public Puzzle Read',
    collection: 'puzzles',
    docId: 'private_puzzle_1',
    operation: 'get',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
  },
];
