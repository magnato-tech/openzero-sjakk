import React, { useEffect, useState } from 'react';
import { NeuralTrainingLabView, NeuralTrainingLabViewProps } from './NeuralTrainingLabView';
import { SixBySixTrainingLabView } from './SixBySixTrainingLabView';
import { EightByEightTrainingLabView } from './EightByEightTrainingLabView';

type TrainingBoard = '5x5' | '6x6' | '8x8';

const BOARD_STORAGE_KEY = 'openzero_training_lab_board';
const BOARDS: TrainingBoard[] = ['5x5', '6x6', '8x8'];

const BOARD_LABELS: Record<TrainingBoard, string> = {
  '5x5': '5×5',
  '6x6': '6×6',
  '8x8': '8×8',
};

function readStoredBoard(): TrainingBoard {
  try {
    const saved = localStorage.getItem(BOARD_STORAGE_KEY);
    if (saved === '5x5' || saved === '6x6' || saved === '8x8') return saved;
  } catch {
    // ignore
  }
  return '5x5';
}

export interface TrainingLabViewProps {
  labTournamentBots: NonNullable<NeuralTrainingLabViewProps['labTournamentBots']>;
  selectedTournamentBotIds?: NeuralTrainingLabViewProps['selectedTournamentBotIds'];
  pendingTrainingSetup?: NeuralTrainingLabViewProps['pendingTrainingSetup'];
  onConsumePendingTrainingSetup?: () => void;
  onUpdateTournamentBots?: NeuralTrainingLabViewProps['onUpdateTournamentBots'];
  onOpenTournament?: () => void;
  // Åpner Duell (A/B-test i 5×5-laben)
  onOpenDuel?: () => void;
  onGoToLabBots?: () => void;
  // Ber om et bestemt brett og en bot som utgangspunkt (6×6/8×8, fra Turnering eller Treningsbotter)
  requestedBoard?: TrainingBoard;
  requestedStartBotId?: string;
  requestedStamp?: number;
  // Kalles når forespørselen er tatt imot av laben, slik at App nullstiller den
  onConsumeLabRequest?: () => void;
}

export const TrainingLabView: React.FC<TrainingLabViewProps> = ({
  labTournamentBots,
  selectedTournamentBotIds,
  pendingTrainingSetup = null,
  onConsumePendingTrainingSetup,
  onUpdateTournamentBots,
  onOpenTournament,
  onOpenDuel,
  onGoToLabBots,
  requestedBoard,
  requestedStartBotId,
  requestedStamp,
  onConsumeLabRequest,
}) => {
  // Ber om brett vinner over lagret brett (et ventende 5×5-oppsett vinner over alt)
  const [board, setBoard] = useState<TrainingBoard>(() =>
    pendingTrainingSetup ? '5x5' : requestedBoard ?? readStoredBoard()
  );
  // Hvilket brett som har en trening i gang (null = ingen)
  const [runningBoard, setRunningBoard] = useState<null | TrainingBoard>(null);

  // Ber om et bestemt brett (først), og et ventende oppsett fra Bot-siden vinner over det
  useEffect(() => {
    if (requestedBoard) setBoard(requestedBoard);
  }, [requestedBoard]);
  useEffect(() => {
    if (pendingTrainingSetup) setBoard('5x5');
  }, [pendingTrainingSetup]);

  // Forespørselen er tatt imot når brettet er byttet. Barn-effekter kjører før denne,
  // så laben har allerede satt utgangspunktet når den nullstilles
  useEffect(() => {
    if (requestedBoard && board === requestedBoard) onConsumeLabRequest?.();
  }, [board, requestedBoard, requestedStamp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Husk valgt brett
  useEffect(() => {
    try {
      localStorage.setItem(BOARD_STORAGE_KEY, board);
    } catch {
      // ignore
    }
  }, [board]);

  // Når brettet byttes er det ingen trening som kjører i det nye brettet
  useEffect(() => {
    setRunningBoard(null);
  }, [board]);

  const selectBoard = (next: TrainingBoard) => {
    if (runningBoard !== null && runningBoard !== next) return;
    setBoard(next);
  };

  return (
    <div className="space-y-5">
      {/* Valg av brett */}
      <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 pt-4">
        <div className="bg-[#111726]/95 border border-white/15 rounded-2xl p-3 sm:p-4 shadow-xl flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {BOARDS.map((b) => {
              const selected = board === b;
              const blocked = runningBoard !== null && runningBoard !== b;
              return (
                <button
                  key={b}
                  type="button"
                  disabled={blocked}
                  onClick={() => selectBoard(b)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                    selected
                      ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25'
                      : 'bg-slate-900 text-slate-300 border border-white/10 hover:text-white'
                  } ${blocked ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span>{BOARD_LABELS[b]}</span>
                </button>
              );
            })}
          </div>
          {runningBoard !== null && (
            <span className="text-xs font-semibold text-amber-300">
              Stopp treningen før du bytter brett.
            </span>
          )}
        </div>
      </div>

      {/* Laben for det valgte brettet (de andre er avmontert) */}
      {board === '5x5' && (
        <NeuralTrainingLabView
          labTournamentBots={labTournamentBots}
          selectedTournamentBotIds={selectedTournamentBotIds}
          pendingTrainingSetup={pendingTrainingSetup}
          onConsumePendingTrainingSetup={onConsumePendingTrainingSetup}
          onUpdateTournamentBots={onUpdateTournamentBots}
          onOpenTournament={onOpenTournament}
          onOpenDuel={onOpenDuel}
          onRunningChange={(r) => setRunningBoard(r ? '5x5' : null)}
        />
      )}
      {board === '6x6' && (
        <SixBySixTrainingLabView
          labTournamentBots={labTournamentBots}
          onUpdateTournamentBots={(next) => onUpdateTournamentBots?.(next)}
          onGoToLabBots={onGoToLabBots}
          onOpenTournament={onOpenTournament}
          onRunningChange={(r) => setRunningBoard(r ? '6x6' : null)}
          requestedStartBotId={requestedStartBotId}
          requestedStamp={requestedStamp}
        />
      )}
      {board === '8x8' && (
        <EightByEightTrainingLabView
          labTournamentBots={labTournamentBots}
          onUpdateTournamentBots={(next) => onUpdateTournamentBots?.(next)}
          onGoToLabBots={onGoToLabBots}
          onOpenTournament={onOpenTournament}
          onRunningChange={(r) => setRunningBoard(r ? '8x8' : null)}
          requestedStartBotId={requestedStartBotId}
          requestedStamp={requestedStamp}
        />
      )}
    </div>
  );
};
