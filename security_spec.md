# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Default Deny**: All paths not explicitly matched in `/databases/{database}/documents` are strictly denied (`allow read, write: if false;`).
2. **Puzzle Integrity (`/puzzles/{puzzleDocId}`)**:
   - Document ID `puzzleDocId` must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
   - `level` must be an integer between `1` and `25` inclusive.
   - `fen` must be a valid string between `10` and `140` characters.
   - `moves` must be a valid string between `4` and `300` characters.
   - `primaryTheme` must be a string between `1` and `64` characters.
   - `themes` must be a bounded list (`size() >= 1 && size() <= 15`) where `themes[0] is string && themes[0].size() <= 64`.
   - `authorId` must match `request.auth.uid` and is immutable across updates.
   - `createdAt` must equal `request.time` on creation and is immutable on update.
   - `updatedAt` must equal `request.time` on both creation and update.
   - Only verified administrators (`isAdmin()`) may `create`, `update`, or `delete` puzzles.
   - Read (`get` and `list`) is only allowed if `resource.data.isPublic == true`.
3. **Admin Integrity (`/admins/{adminId}`)**:
   - Only existing bootstrapped admins can read or write `/admins/{adminId}`, and `adminId` must match `isValidId(adminId)`.
4. **User Puzzle Stats Integrity (`/puzzleStats/{statsId}`)**:
   - `statsId` must match `isValidId(statsId)` and equal `playerId`.
   - If authenticated, `playerId` must match `request.auth.uid` or a `player_` prefixed guest profile ID; if unauthenticated, `playerId` must start with `player_`.
   - `totalSolved`, `roundsCompleted`, `bestSolvedInRound`, `lastSolvedInRound`, `lastLevel` (1–25), `lastTheme` (1–64 chars), `lastTimeUsedSeconds` (0–180), and `highestLevelReached` (1–25) are strictly validated for type and bounds.
   - `createdAt` and `playerId` are immutable on update; `updatedAt` must equal `request.time`.
5. **User Puzzle Badge Integrity (`/puzzleBadges/{badgeDocId}`)**:
   - `badgeDocId` must match `isValidId(badgeDocId)`.
   - `solvedCount` must be an integer `>= 25` and `<= 10000` (enforcing the minimum 25 solved requirement at the database rule level).
   - `timeRemainingSeconds` must be an integer `>= 0` and `<= 180`.
   - `level` (1–25), `eloRating` (0–3500), `badgeType` (`theme` or `level_final`), and `tier` (`bronze`, `silver`, `gold`, `platinum`, `diamond`) are strictly validated.
   - `playerId`, `badgeKey`, `level`, `theme`, and `createdAt` are immutable on update; `updatedAt` must equal `request.time`.
6. **Lab Bot Generation Integrity (`/labBotGenerations/{genDocId}`)**:
   - `genDocId` must match `isValidId(genDocId)`.
   - All 20 required fields (`botKey`, `runId`, `name`, `modelVersionId`, `boardFormat`, `gamesPlayedInFormat`, `decidedGamesPlayed`, `cumulativeTrainingGames`, `cumulativeOptimizerSteps`, `cumulativeTrainingMs`, `eloRating`, `eloLabel`, `eloExplanation`, `statusLabel`, `weightsChecksum`, `checkpointKey`, `lastSavedIso`, `isPublic`, `createdAt`, `updatedAt`) are strictly validated for type, bounds, and string lengths.
   - `updatedAt` must equal `request.time` on create and update.
7. **Lab Training Run Integrity (`/labTrainingRuns/{runDocId}`)**:
   - `runDocId` must match `isValidId(runDocId)`.
   - All 18 required fields are strictly validated for type, integer bounds, and string lengths, with `updatedAt == request.time`.

## 2. The "Dirty Dozen" Payloads
1. **Unauthenticated Puzzle Write**: Creating a puzzle in `/puzzles/p1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Non-Admin Puzzle Write**: Authenticated regular user (`uid: 'user1'`, `email: 'user1@example.com'`) attempting to create `/puzzles/p1` -> `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: User with `email: 'magnar.totland@gmail.com'` but `email_verified: false` attempting to create `/puzzles/p1` -> `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection on Create**: Admin creating `/puzzles/p1` with extra field `isSuperPuzzle: true` -> `PERMISSION_DENIED`.
5. **Shadow/Ghost Field Injection on Update**: Admin updating `/puzzles/p1` with an unlisted field `hacked: true` -> `PERMISSION_DENIED`.
6. **Out-of-Bounds Level**: Admin creating `/puzzles/p1` with `level: 26` or `level: 0` -> `PERMISSION_DENIED`.
7. **Oversized String / Resource Poisoning**: Admin creating `/puzzles/p1` with a 5000-character `fen` or `moves` string -> `PERMISSION_DENIED`.
8. **Unbounded Theme Array**: Admin creating `/puzzles/p1` with 50 elements in `themes` -> `PERMISSION_DENIED`.
9. **Author Spoofing**: Admin (`uid: 'admin1'`) creating `/puzzles/p1` with `authorId: 'someone_else'` -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: Admin updating `/puzzles/p1` and changing `createdAt` or `authorId` -> `PERMISSION_DENIED`.
11. **Forged Client Timestamp**: Admin creating `/puzzles/p1` with `createdAt` set to a past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
12. **Unfiltered / Non-Public Puzzle Read**: Reading or listing a puzzle document where `isPublic == false` -> `PERMISSION_DENIED`.

