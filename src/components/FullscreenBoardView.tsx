import React, { useState, useEffect } from 'react';
import {
  Minimize2,
  Volume2,
  VolumeX,
  RefreshCw,
  RotateCcw,
  Box,
  Grid,
  History,
  Smile,
  X,
  User,
  Sparkles,
} from 'lucide-react';
import { Square } from 'chess.js';
import {
  BoardSquare,
  PieceColor,
  ChessMoveRecord,
  PieceType,
  TimeControlPreset,
} from '../types/chess';
import { BotProfile } from '../types/bot';
import { BotEmotion, BotEmotionData } from '../types/emotion';
import { Chessboard } from './Chessboard';
import { BotMoodIcon } from './BotMoodIcon';
import { ChessPiece } from './ChessPieces';
import { LivingBotFigure } from './LivingBotFigure';
import { SingleClockPill } from './ChessClockBar';
import { displayBotName } from '../neuralLab/botDisplayName';

interface FullscreenBoardViewProps {
  board: (BoardSquare | null)[][];
  turn: PieceColor;
  selectedSquare: Square | null;
  legalMoves: string[];
  legalCaptures: string[];
  lastMove: { from: string; to: string } | null;
  checkSquare: Square | null;
  isBotThinking: boolean;
  gameStatus: {
    isOver: boolean;
    winner: PieceColor | 'draw' | null;
    inCheck: boolean;
    description: string;
  };
  onSquareClick: (sq: Square) => void;
  onResetGame: () => void;
  onUndoMove: () => void;
  canUndo: boolean;
  // Bot character & mood
  activeBot: BotProfile;
  emotion: BotEmotion;
  emotionData: BotEmotionData;
  onPreviewEmotion?: (e: BotEmotion) => void;
  // History & audio
  moveHistory: ChessMoveRecord[];
  capturedWhite: PieceType[];
  capturedBlack: PieceType[];
  materialDifference: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  // Chess clock props
  clockEnabled?: boolean;
  activeTimeControl?: TimeControlPreset;
  whiteTimeMs?: number;
  blackTimeMs?: number;
  lastIncrementBonus?: {
    color: PieceColor;
    seconds: number;
    timestamp: number;
  } | null;
  // Close action
  onClose: () => void;
}

export const FullscreenBoardView: React.FC<FullscreenBoardViewProps> = ({
  board,
  turn,
  selectedSquare,
  legalMoves,
  legalCaptures,
  lastMove,
  checkSquare,
  isBotThinking,
  gameStatus,
  onSquareClick,
  onResetGame,
  onUndoMove,
  canUndo,
  activeBot,
  emotion,
  emotionData,
  moveHistory,
  capturedWhite,
  capturedBlack,
  materialDifference,
  soundEnabled,
  onToggleSound,
  clockEnabled = false,
  activeTimeControl,
  whiteTimeMs = 0,
  blackTimeMs = 0,
  lastIncrementBonus = null,
  onClose,
}) => {
  const [showMovesDrawer, setShowMovesDrawer] = useState<boolean>(false);

  // Keyboard shortcut listener: Escape exits fullscreen, F closes as well
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col justify-between items-center p-3 sm:p-5 select-none animate-in fade-in duration-200 overflow-y-auto">
      {/* 1. TOP FLOATING HUD BAR */}
      <div className="w-full max-w-5xl flex flex-wrap items-center justify-between gap-3 p-2.5 sm:px-5 bg-slate-900/90 backdrop-blur-md rounded-2xl border border-slate-800 shadow-2xl z-30">
        {/* Left: Brand + Bot Pill */}
        <div className="flex items-center gap-3">
          <span className="font-black text-sm tracking-tight text-white hidden sm:inline">
            <span className="text-amber-400">Open</span>Zero
          </span>

          <div className="flex items-center gap-2 pl-0 sm:pl-3 sm:border-l sm:border-slate-800">
            <BotMoodIcon
              emotion={emotion}
              color={activeBot.avatarColor}
              customFigure={activeBot.customFigure}
              className="w-5 h-5"
            />
            <div className="flex flex-col">
              <div className="flex items-center gap-1.5 leading-none">
                <span className="text-xs font-bold text-slate-100">{displayBotName(activeBot.name)}</span>
                <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full border ${emotionData.badgeClass}`}>
                  {emotionData.label}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 hidden md:inline truncate max-w-[200px]">
                «{emotionData.speechText}»
              </span>
            </div>
          </div>
        </div>

        {/* Center: Turn Status Indicator + Optional Clocks */}
        <div className="flex items-center gap-2 flex-wrap">
          {clockEnabled && activeTimeControl && (
            <div className="flex items-center gap-2 mr-1">
              <SingleClockPill
                side="w"
                playerName="Deg"
                timeMs={whiteTimeMs}
                isActive={!gameStatus.isOver && turn === 'w'}
                incrementSeconds={activeTimeControl.incrementSeconds}
                recentIncrementSeconds={
                  lastIncrementBonus?.color === 'w' ? lastIncrementBonus.seconds : null
                }
                compact={true}
              />
              <SingleClockPill
                side="b"
                playerName={displayBotName(activeBot.name)}
                timeMs={blackTimeMs}
                isActive={!gameStatus.isOver && turn === 'b'}
                incrementSeconds={activeTimeControl.incrementSeconds}
                recentIncrementSeconds={
                  lastIncrementBonus?.color === 'b' ? lastIncrementBonus.seconds : null
                }
                compact={true}
              />
            </div>
          )}

          {gameStatus.inCheck && !gameStatus.isOver ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 animate-pulse">
              Sjakk!
            </span>
          ) : turn === 'w' && !gameStatus.isOver ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Din tur (Hvit)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700/60">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-spin" />
              <span>{displayBotName(activeBot.name)} tenker...</span>
            </span>
          )}
        </div>

        {/* Right: Actions & Exit Button */}
        <div className="flex items-center gap-1.5 sm:gap-2">

          {/* Move drawer toggle button */}
          <button
            type="button"
            onClick={() => setShowMovesDrawer((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              showMovesDrawer
                ? 'bg-amber-400 text-slate-950 border-amber-400 shadow-md'
                : 'bg-slate-800 hover:bg-slate-750 text-slate-300 border-slate-700'
            }`}
            title="Se trekkhistorikk og materiell"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Trekk</span>
            {moveHistory.length > 0 && (
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-950/20">
                {moveHistory.length}
              </span>
            )}
          </button>

          {/* Sound toggle */}
          <button
            type="button"
            onClick={onToggleSound}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-slate-300 border border-slate-700 transition-colors cursor-pointer"
            title={soundEnabled ? 'Lyd på' : 'Lyd av'}
            aria-label="Lydbryter"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
          </button>

          {/* Exit Fullscreen Button */}
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-400 hover:bg-amber-350 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-amber-400/20 transition-all cursor-pointer"
            title="Avslutt fullskjerm (Esc)"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span>Avslutt</span>
            <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-slate-950/20 hidden sm:inline">
              Esc
            </span>
          </button>
        </div>
      </div>

      {/* 2. CENTER CANVAS: LARGE IMMERSIVE CHESSBOARD */}
      <div className="flex-1 w-full max-w-5xl flex flex-col items-center justify-center py-2 sm:py-4 relative">
        <div className="flex flex-col items-center gap-3 w-full">
          <LivingBotFigure
            emotion={emotion}
            emotionData={emotionData}
            botName={displayBotName(activeBot.name)}
            botColor={activeBot.avatarColor}
            customFigure={activeBot.customFigure}
            size="lg"
          />
          <Chessboard
            board={board}
            turn={turn}
            selectedSquare={selectedSquare}
            legalMoves={legalMoves}
            legalCaptures={legalCaptures}
            lastMove={lastMove}
            checkSquare={checkSquare}
            isBotThinking={isBotThinking}
            onSquareClick={onSquareClick}
            isExpanded={true}
            isFullscreen={true}
          />
        </div>

        {/* Slide-over Move Drawer in Fullscreen */}
        {showMovesDrawer && (
          <div className="absolute right-0 top-2 bottom-2 w-80 max-w-[85vw] bg-slate-900/95 backdrop-blur-xl border border-slate-800 rounded-3xl p-4 shadow-2xl flex flex-col z-40 animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-800 mb-2.5">
              <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5 uppercase tracking-wider">
                <History className="w-3.5 h-3.5 text-amber-400" />
                <span>Trekkhistorikk</span>
              </h4>
              <button
                type="button"
                onClick={() => setShowMovesDrawer(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Captures */}
            <div className="space-y-1.5 mb-3">
              <div className="flex items-center justify-between text-xs py-1 px-2 bg-slate-800/40 rounded-lg">
                <span className="text-[10px] text-slate-400">Hvits fangster:</span>
                <div className="flex items-center gap-1 flex-wrap">
                  {capturedWhite.map((type, i) => (
                    <div key={i} className="w-4 h-4">
                      <ChessPiece type={type} color="b" />
                    </div>
                  ))}
                  {materialDifference > 0 && (
                    <span className="text-[10px] font-bold text-emerald-400 font-mono ml-1">
                      +{materialDifference}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs py-1 px-2 bg-slate-800/40 rounded-lg">
                <span className="text-[10px] text-slate-400">Svarts fangster:</span>
                <div className="flex items-center gap-1 flex-wrap">
                  {capturedBlack.map((type, i) => (
                    <div key={i} className="w-4 h-4">
                      <ChessPiece type={type} color="w" />
                    </div>
                  ))}
                  {materialDifference < 0 && (
                    <span className="text-[10px] font-bold text-amber-400 font-mono ml-1">
                      +{Math.abs(materialDifference)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-1 font-mono text-xs select-text scrollbar-thin scrollbar-thumb-slate-700">
              {moveHistory.length === 0 ? (
                <p className="text-slate-500 text-xs text-center py-8">Ingen trekk spilt ennå.</p>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[11px] text-slate-500 border-b border-slate-800/60">
                      <th className="py-1 px-1 font-normal w-8">#</th>
                      <th className="py-1 px-1 font-normal">Hvit</th>
                      <th className="py-1 px-1 font-normal">Svart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {moveHistory.map((r) => (
                      <tr key={r.moveNumber} className="border-b border-slate-800/30">
                        <td className="py-1 px-1 text-slate-500 text-[10px]">{r.moveNumber}.</td>
                        <td className="py-1 px-1 text-slate-200 font-semibold">{r.white?.san || '—'}</td>
                        <td className="py-1 px-1 text-slate-300 font-semibold">{r.black?.san || '...'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 3. BOTTOM FLOATING ACTION DOCK */}
      <div className="w-full max-w-md flex items-center justify-between gap-3 p-2 bg-slate-900/90 backdrop-blur-md rounded-2xl border border-slate-800 shadow-2xl z-30">
        <button
          type="button"
          onClick={onResetGame}
          className="flex-1 py-2.5 px-3 bg-amber-500 hover:bg-amber-450 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-amber-500/15 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Nytt parti</span>
        </button>

        <button
          type="button"
          onClick={onUndoMove}
          disabled={!canUndo}
          className={`flex-1 py-2.5 px-3 text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 border transition-all ${
            canUndo
              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200 cursor-pointer shadow-md'
              : 'bg-slate-950 border-slate-900 text-slate-600 opacity-50 cursor-not-allowed'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Angre</span>
        </button>
      </div>
    </div>
  );
};
