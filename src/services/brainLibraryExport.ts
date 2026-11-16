import {
  LabTournamentBot,
  RATING_BOARD_FORMATS,
  getBotFormatRating,
  getBotFormatGames,
} from '../neuralLab/labTournamentBots';
import { BotProfile } from '../types/bot';
import { AVA_BOT_RATING } from './avaBots';

/**
 * Bygger JSON-pakken for hjernebiblioteket (GenM-hjerner + konfigurerte «Mine botter»)
 * som importeres i AvaChess Barnespill-admin.
 */
export function buildBrainLibraryExportPayload(
  labBots: LabTournamentBot[],
  userBots: BotProfile[]
) {
  const sortedBrains = [...labBots].sort((a, b) => a.initialLabElo - b.initialLabElo);
  return {
    schemaVersion: 'avachess.brain-library.v1',
    exportedAtIso: new Date().toISOString(),
    sourceApp: 'AvaChess Neural Training Lab',
    supportedBoards: ['5x5', '6x6', '8x8'],
    architecture: {
      inputDim: 335,
      hidden1: 128,
      hidden2: 64,
      outputDim: 1,
      totalParameters: 59649,
      transferMethod6x6And8x8: '5x5_multi_window_projection_v1',
    },
    upgradePolicy: {
      defaultSchoolStepRatingDelta: 2,
      evenRatingsPreferred: true,
    },
    brains: sortedBrains.map((b) => ({
      brainId: b.id,
      mTag: b.mTag,
      name: b.name,
      assignedRating: Math.round(b.initialLabElo), // 5x5-rating (kompatibilitet)
      isEvenRating: Math.round(b.initialLabElo) % 2 === 0,
      ratingByFormat: Object.fromEntries(
        RATING_BOARD_FORMATS.map((f) => [f, getBotFormatRating(b, f)])
      ),
      gamesByFormat: Object.fromEntries(
        RATING_BOARD_FORMATS.map((f) => [f, getBotFormatGames(b, f)])
      ),
      generationIndex: b.generationIndex,
      parentGenerationIndex: b.parentGenerationIndex ?? null,
      variantNumber: b.variantNumber ?? null,
      optimizerSteps: b.optimizerSteps,
      trainingGames: b.trainingGames,
      tournamentGamesPlayed: b.tournamentGamesPlayed ?? 0,
      holdOutProbeScore: b.holdOutProbeScore,
      weightsChecksum: b.weightsChecksum,
      weightNormL2: b.weightNormL2,
      weights: b.weights,
    })),
    // Mine botter har fast rating; hjerne-koblingen (attachedBrain) eksporteres ikke
    configuredUserBots: userBots.map((ub) => ({
      botId: ub.id,
      name: ub.name,
      personality: ub.personality,
      assignedRating: AVA_BOT_RATING,
      lastMeasuredTournamentElo: ub.lastMeasuredTournamentElo ?? null,
    })),
  };
}

/**
 * Laster ned hjernebiblioteket som JSON-fil. Returnerer antall hjerner i pakken.
 */
export function downloadBrainLibraryJson(
  labBots: LabTournamentBot[],
  userBots: BotProfile[]
): number {
  const payload = buildBrainLibraryExportPayload(labBots, userBots);

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `avachess-brain-library-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return payload.brains.length;
}
