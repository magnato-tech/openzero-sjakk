import React, { useRef } from 'react';
import { Square, PieceSymbol } from 'chess.js';
import { motion } from 'motion/react';
import { BoardSquare, PieceColor } from '../types/chess';
import { ChessPiece } from './ChessPieces';

interface ChessboardProps {
  board: (BoardSquare | null)[][];
  turn: PieceColor;
  selectedSquare: Square | null;
  legalMoves: string[];
  legalCaptures: string[];
  lastMove: { from: string; to: string } | null;
  checkSquare: Square | null;
  isBotThinking: boolean;
  onSquareClick: (sq: Square) => void;
  isExpanded?: boolean;
  isFullscreen?: boolean;
  orientation?: PieceColor;
}

interface SlideMoveInfo {
  from: Square;
  to: Square;
  capturedPiece?: { type: PieceSymbol; color: PieceColor } | null;
}

interface BoardTrackingState {
  signature: string;
  board: (BoardSquare | null)[][];
  orientation: PieceColor;
  moveSeq: number;
  slides: Record<string, SlideMoveInfo>;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

function getBoardSignature(board: (BoardSquare | null)[][]): string {
  return board
    .map((row) => row.map((cell) => (cell ? `${cell.color}${cell.type}` : '..')).join(''))
    .join('/');
}

function getPieceAtSquare(
  board: (BoardSquare | null)[][],
  sq: string
): { type: PieceSymbol; color: PieceColor } | null {
  if (!sq || sq.length < 2) return null;
  const colIdx = FILES.indexOf(sq[0]);
  const rowIdx = RANKS.indexOf(sq[1]);
  if (colIdx < 0 || rowIdx < 0) return null;
  const cell = board[rowIdx]?.[colIdx];
  return cell ? { type: cell.type, color: cell.color } : null;
}

export const Chessboard: React.FC<ChessboardProps> = ({
  board,
  selectedSquare,
  legalMoves,
  legalCaptures,
  lastMove,
  checkSquare,
  isBotThinking,
  onSquareClick,
  isExpanded = false,
  isFullscreen = false,
  orientation = 'w',
}) => {
  const maxWidthClass = isFullscreen
    ? 'max-w-[min(90vw,64vh,720px)] sm:max-w-[min(90vw,66vh,760px)]'
    : isExpanded
    ? 'max-w-[min(92vw,58vh,600px)] lg:max-w-[min(90vw,60vh,640px)]'
    : 'max-w-[min(92vw,54vh,510px)] lg:max-w-[min(88vw,56vh,540px)]';

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  // Track board transitions to trigger smooth slide animations only when a move occurs
  const trackingRef = useRef<BoardTrackingState>({
    signature: getBoardSignature(board),
    board,
    orientation,
    moveSeq: 0,
    slides: {},
  });

  const currentSignature = getBoardSignature(board);

  if (
    currentSignature !== trackingRef.current.signature ||
    orientation !== trackingRef.current.orientation
  ) {
    const prevBoard = trackingRef.current.board;
    const orientationChanged = orientation !== trackingRef.current.orientation;
    const nextSlides: Record<string, SlideMoveInfo> = {};

    if (!orientationChanged) {
      const vacated: { sq: Square; color: PieceColor; type: PieceSymbol }[] = [];
      const arrived: {
        sq: Square;
        color: PieceColor;
        type: PieceSymbol;
        capturedPiece: { type: PieceSymbol; color: PieceColor } | null;
      }[] = [];

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = `${FILES[c]}${RANKS[r]}` as Square;
          const prevCell = prevBoard[r]?.[c];
          const currCell = board[r]?.[c];

          const isSame =
            prevCell &&
            currCell &&
            prevCell.color === currCell.color &&
            prevCell.type === currCell.type;

          if (!isSame) {
            if (prevCell) {
              vacated.push({ sq, color: prevCell.color, type: prevCell.type });
            }
            if (currCell) {
              const capturedPiece =
                prevCell && prevCell.color !== currCell.color
                  ? { type: prevCell.type, color: prevCell.color }
                  : null;
              arrived.push({
                sq,
                color: currCell.color,
                type: currCell.type,
                capturedPiece,
              });
            }
          }
        }
      }

      if (arrived.length >= 1 && arrived.length <= 2 && vacated.length >= 1 && vacated.length <= 4) {
        const usedVacated = new Set<Square>();

        for (const arr of arrived) {
          let matchedFrom: Square | null = null;

          // 1. Prefer explicit lastMove match if valid
          if (
            lastMove?.to === arr.sq &&
            lastMove?.from &&
            !usedVacated.has(lastMove.from as Square) &&
            vacated.some((v) => v.sq === lastMove.from && v.color === arr.color)
          ) {
            matchedFrom = lastMove.from as Square;
          }

          // 2. Match by identical color + piece type (covers castling rook, undo, bot reply)
          if (!matchedFrom) {
            const exactMatch = vacated.find(
              (v) => !usedVacated.has(v.sq) && v.color === arr.color && v.type === arr.type
            );
            if (exactMatch) {
              matchedFrom = exactMatch.sq;
            }
          }

          // 3. Match by same color (covers pawn promotion where 'p' becomes 'q'/'r'/'b'/'n')
          if (!matchedFrom) {
            const colorMatch = vacated.find(
              (v) => !usedVacated.has(v.sq) && v.color === arr.color
            );
            if (colorMatch) {
              matchedFrom = colorMatch.sq;
            }
          }

          if (matchedFrom && matchedFrom !== arr.sq) {
            usedVacated.add(matchedFrom);
            nextSlides[arr.sq] = {
              from: matchedFrom,
              to: arr.sq,
              capturedPiece: arr.capturedPiece,
            };
          }
        }
      } else if (lastMove?.from && lastMove?.to) {
        // When a brand-new puzzle position loads with an initial opponent setup move
        const movedPiece = getPieceAtSquare(board, lastMove.to);
        const originPiece = getPieceAtSquare(board, lastMove.from);
        if (movedPiece && !originPiece) {
          nextSlides[lastMove.to] = {
            from: lastMove.from as Square,
            to: lastMove.to as Square,
            capturedPiece: null,
          };
        }
      }
    }

    trackingRef.current = {
      signature: currentSignature,
      board,
      orientation,
      moveSeq: trackingRef.current.moveSeq + 1,
      slides: nextSlides,
    };
  }

  const { moveSeq, slides } = trackingRef.current;

  return (
    <div
      className={`relative select-none w-full ${maxWidthClass} aspect-square shrink-0 mx-auto flex flex-col justify-center items-center transition-all duration-300`}
    >
      {/* Outer frame with subtle bevel & shadow */}
      <div className="w-full h-full p-2.5 sm:p-3 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col">
        {/* The 8x8 Board Grid */}
        <div className="relative w-full h-full rounded-xl overflow-hidden shadow-inner grid grid-cols-8 grid-rows-8 bg-[#769656]">
          {displayRanks.map((rank, displayRowIdx) =>
            displayFiles.map((file, displayColIdx) => {
              const rowIndex = RANKS.indexOf(rank);
              const colIndex = FILES.indexOf(file);
              const squareName = `${file}${rank}` as Square;
              const isLight = (rowIndex + colIndex) % 2 === 0;
              const squarePiece = board[rowIndex]?.[colIndex];

              const isSelected = selectedSquare === squareName;
              const isLegalMove = legalMoves.includes(squareName);
              const isCapture =
                isLegalMove && (squarePiece !== null || legalCaptures.includes(squareName));
              const isLastMoveFrom = lastMove?.from === squareName;
              const isLastMoveTo = lastMove?.to === squareName;
              const isKingInCheck = checkSquare === squareName;

              const slideInfo = slides[squareName];
              const isSliding = Boolean(slideInfo && squarePiece);

              let slideDeltaXPercent = 0;
              let slideDeltaYPercent = 0;
              if (slideInfo) {
                const fromDisplayCol = displayFiles.indexOf(slideInfo.from[0]);
                const fromDisplayRow = displayRanks.indexOf(slideInfo.from[1]);
                if (fromDisplayCol >= 0 && fromDisplayRow >= 0) {
                  slideDeltaXPercent = (fromDisplayCol - displayColIdx) * 100;
                  slideDeltaYPercent = (fromDisplayRow - displayRowIdx) * 100;
                }
              }

              // Classic Tournament Palette:
              // Light: #EEEED2 (Warm Ivory Linen)
              // Dark:  #769656 (Tournament Forest Green)
              let squareBg = isLight ? 'bg-[#EEEED2]' : 'bg-[#769656]';

              // Selection / Last Move Highlights:
              if (isSelected) {
                squareBg = isLight ? 'bg-[#F7F785]' : 'bg-[#BACA44]';
              } else if (isLastMoveFrom || isLastMoveTo) {
                squareBg = isLight ? 'bg-[#F7F785]/90' : 'bg-[#BACA44]/90';
              }

              // Raise z-index of the square containing a sliding or selected piece so it glides above all other squares
              const squareZClass = isSliding ? 'z-30' : isSelected ? 'z-20' : 'z-0';

              return (
                <button
                  key={squareName}
                  type="button"
                  onClick={() => onSquareClick(squareName)}
                  aria-label={`${squareName}: ${
                    squarePiece
                      ? `${squarePiece.color === 'w' ? 'Hvit' : 'Svart'} ${squarePiece.type}`
                      : 'tom rute'
                  }`}
                  className={`relative w-full h-full flex items-center justify-center p-0 transition-colors duration-150 focus:outline-none cursor-pointer ${squareBg} ${squareZClass}`}
                >
                  {/* King in check alarm highlight */}
                  {isKingInCheck && (
                    <div className="absolute inset-0 bg-rose-600/50 animate-pulse ring-2 sm:ring-[3px] ring-rose-500/90 z-10" />
                  )}

                  {/* Rank coordinates (1-8) on the left edge squares */}
                  {displayColIdx === 0 && (
                    <span
                      className={`absolute top-0.5 left-1 text-[10px] sm:text-xs font-bold leading-none pointer-events-none select-none z-10 ${
                        isLight ? 'text-[#769656]' : 'text-[#EEEED2]'
                      }`}
                    >
                      {rank}
                    </span>
                  )}

                  {/* File coordinates (a-h) on the bottom edge squares */}
                  {displayRowIdx === 7 && (
                    <span
                      className={`absolute bottom-0.5 right-1 text-[10px] sm:text-xs font-bold leading-none pointer-events-none select-none z-10 ${
                        isLight ? 'text-[#769656]' : 'text-[#EEEED2]'
                      }`}
                    >
                      {file}
                    </span>
                  )}

                  {/* Brief fade-out of a captured piece underneath the incoming sliding piece */}
                  {slideInfo?.capturedPiece && (
                    <motion.div
                      key={`captured-${squareName}-${moveSeq}`}
                      initial={{ opacity: 0.85, scale: 1 }}
                      animate={{ opacity: 0, scale: 0.6 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="absolute inset-0 w-full h-full p-1 sm:p-1.5 flex items-center justify-center pointer-events-none z-10"
                    >
                      <div className="w-[90%] h-[90%] flex items-center justify-center">
                        <ChessPiece
                          type={slideInfo.capturedPiece.type}
                          color={slideInfo.capturedPiece.color}
                        />
                      </div>
                    </motion.div>
                  )}

                  {/* Chess Piece Graphic with smooth slide animation when moved */}
                  {squarePiece && (
                    <motion.div
                      key={isSliding ? `slide-${squareName}-${moveSeq}` : `piece-${squareName}`}
                      initial={
                        isSliding
                          ? {
                              x: `${slideDeltaXPercent}%`,
                              y: `${slideDeltaYPercent}%`,
                              scale: 1.08,
                            }
                          : false
                      }
                      animate={{
                        x: '0%',
                        y: '0%',
                        scale: 1,
                      }}
                      transition={{
                        duration: 0.25,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className="relative z-20 w-full h-full p-0.5 sm:p-1 flex items-center justify-center will-change-transform"
                    >
                      <div
                        className={`w-[90%] h-[90%] flex items-center justify-center transition-transform duration-150 ease-out ${
                          isSelected
                            ? 'scale-108 -translate-y-0.5 drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]'
                            : 'hover:scale-[1.03]'
                        }`}
                      >
                        <ChessPiece type={squarePiece.type} color={squarePiece.color} />
                      </div>
                    </motion.div>
                  )}

                  {/* Legal move indicators */}
                  {isLegalMove && (
                    <div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none">
                      {isCapture ? (
                        // Target capture ring around enemy piece or en passant target
                        <div className="w-[88%] h-[88%] rounded-full border-4 sm:border-[5px] border-slate-900/35 transition-transform animate-in fade-in" />
                      ) : (
                        // Subtle centered circular dot for quiet moves
                        <div className="w-3 h-3 sm:w-4 sm:h-4 rounded-full bg-slate-900/30 transition-transform" />
                      )}
                    </div>
                  )}

                  {/* Selected piece focus ring */}
                  {isSelected && (
                    <div className="absolute inset-0 ring-2 sm:ring-[3px] ring-amber-400/90 pointer-events-none z-30" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Opponent Thinking Pill Overlay on Board */}
      {isBotThinking && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 bg-slate-900/95 text-amber-300 text-xs font-semibold rounded-full shadow-xl border border-amber-500/40 flex items-center gap-2 backdrop-blur-md animate-pulse">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
          <span>Svart tenker...</span>
        </div>
      )}
    </div>
  );
};
