import React from 'react';
import { PieceType } from '../neuralLab/fiveByFiveEngine';

// Brikkesymboler for 5×5-, 6×6- og 8×8-brett. Positive koder er hvite, negative er svarte.
export const PIECE_UNICODE: Record<number, string> = {
  [PieceType.King]: '♔',
  [PieceType.Queen]: '♕',
  [PieceType.Rook]: '♖',
  [PieceType.Bishop]: '♗',
  [PieceType.Knight]: '♘',
  [PieceType.Pawn]: '♙',
  [-PieceType.King]: '♚',
  [-PieceType.Queen]: '♛',
  [-PieceType.Rook]: '♜',
  [-PieceType.Bishop]: '♝',
  [-PieceType.Knight]: '♞',
  [-PieceType.Pawn]: '♟',
};

export interface ChessBoardGridProps {
  /** Brettstørrelse: 5, 6 eller 8 ruter per side */
  dim: 5 | 6 | 8;
  /** Brettet med signerte brikkekoder, rad for rad fra rang 0 (hvit side) og ut, ett felt per indeks */
  board: number[];
  /** Siste trekk, markeres med gul bakgrunn på fra- og til-felt */
  lastMove: { from: number; to: number } | null;
  /** Vis rang- og filbokstaver i hjørnene (standard: ja) */
  showCoordinates?: boolean;
  /** Ekstra klasser på den ytre boksen */
  className?: string;
  /** Maks bredde på boksen (standard: 360 px). Tom streng gir ingen grense. */
  maxWidthClass?: string;
  /** Størrelse via inline stil, for eksempel fullskjerm */
  style?: React.CSSProperties;
  /** Brikkene skalerer med brettet (brukes når brettet er stort) i stedet for faste skriftstørrelser */
  fluidPieces?: boolean;
}

/**
 * Ren brettkomponent: ruter, brikker, koordinater og siste trekk. Brukes av Turnering («Se partiene»)
 * og av Duell. Orienteringen er den samme som før: rang dim-1 øverst, rang 0 (hvit side) nederst.
 */
export const ChessBoardGrid: React.FC<ChessBoardGridProps> = ({
  dim,
  board,
  lastMove,
  showCoordinates = true,
  className = '',
  maxWidthClass = 'max-w-[360px]',
  style,
  fluidPieces = false,
}) => {
  const ranks = Array.from({ length: dim }, (_, i) => dim - 1 - i);
  const files = Array.from({ length: dim }, (_, i) => i);
  const fileLabels = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, dim);
  const gridColsClass =
    dim === 8
      ? 'grid-cols-8 grid-rows-8'
      : dim === 6
      ? 'grid-cols-6 grid-rows-6'
      : 'grid-cols-5 grid-rows-5';
  const pieceFontSize =
    dim === 8
      ? 'text-xl sm:text-2xl'
      : dim === 6
      ? 'text-2xl sm:text-3xl'
      : 'text-3xl sm:text-4xl';
  // Ved fluid skalering får brikkene en skrift som er ca. 75 % av ruten (cqw = prosent av boksens bredde)
  const fluidPieceStyle: React.CSSProperties | undefined = fluidPieces
    ? { fontSize: `${(100 / dim) * 0.75}cqw` }
    : undefined;

  const outerClass = [
    'relative aspect-square w-full mx-auto border-2 border-slate-700 rounded-xl overflow-hidden shadow-inner',
    maxWidthClass,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={outerClass}
      style={{ ...(fluidPieces ? { containerType: 'inline-size' } : {}), ...style }}
    >
      <div className={`grid ${gridColsClass} w-full h-full`}>
        {ranks.map((rank) =>
          files.map((file) => {
            const sqIdx = rank * dim + file;
            const isLight = (rank + file) % 2 === 1;
            const piece = board[sqIdx] || 0;
            const isLastMoveSq =
              lastMove && (lastMove.from === sqIdx || lastMove.to === sqIdx);

            return (
              <div
                key={sqIdx}
                className={`relative flex items-center justify-center select-none transition-colors ${
                  isLastMoveSq
                    ? 'bg-amber-400/45'
                    : isLight
                    ? 'bg-[#cbd5e1] text-slate-900'
                    : 'bg-[#475569] text-slate-100'
                }`}
              >
                {showCoordinates && file === 0 && (
                  <span
                    className={`absolute top-0.5 left-1 text-[9px] font-mono font-bold ${
                      isLight ? 'text-slate-700' : 'text-slate-200'
                    }`}
                  >
                    {rank + 1}
                  </span>
                )}
                {showCoordinates && rank === 0 && (
                  <span
                    className={`absolute bottom-0.5 right-1 text-[9px] font-mono font-bold ${
                      isLight ? 'text-slate-700' : 'text-slate-200'
                    }`}
                  >
                    {fileLabels[file]}
                  </span>
                )}

                {piece !== 0 && (
                  <span
                    className={`${fluidPieces ? '' : pieceFontSize} leading-none ${
                      piece > 0
                        ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                        : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                    }`}
                    style={fluidPieceStyle}
                  >
                    {PIECE_UNICODE[piece]}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
