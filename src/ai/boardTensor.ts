import { Chess } from 'chess.js';
import { PieceColor, PieceType } from '../types/chess';

export const PIECE_TYPES: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
export const SQUARES_COUNT = 64;
export const PIECES_COUNT = 12; // 6 white, 6 black

// Feature indices:
// 0..767: Piece placement (64 squares x 12 types)
// 768: Side to move (+1.0 for White, -1.0 for Black)
// 769..772: Castling rights (WK, WQ, BK, BQ)
// 773..836: En passant square one-hot (64 squares, or all 0 if none)
// 837: Halfmove clock normalized (/ 100)
export const TENSOR_SIZE = 768 + 1 + 4 + 64 + 1; // 838 floats

/**
 * Converts a chess.js position into an 838-float normalized feature vector.
 */
export function boardToTensor(game: Chess): Float32Array {
  const tensor = new Float32Array(TENSOR_SIZE);
  const boardState = game.board();

  // 1. Piece placement on 64 squares (768 floats)
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const squarePiece = boardState[r][c];
      if (squarePiece) {
        const sqIndex = r * 8 + c;
        const colorOffset = squarePiece.color === 'w' ? 0 : 6;
        const typeIndex = PIECE_TYPES.indexOf(squarePiece.type as PieceType);
        if (typeIndex !== -1) {
          const featureIndex = sqIndex * PIECES_COUNT + colorOffset + typeIndex;
          tensor[featureIndex] = 1.0;
        }
      }
    }
  }

  // 2. Active turn feature (Index 768)
  const isWhite = game.turn() === 'w';
  tensor[768] = isWhite ? 1.0 : -1.0;

  // 3. Castling rights (Index 769..772)
  const fenParts = game.fen().split(' ');
  const castlingField = fenParts[2] || '-';
  tensor[769] = castlingField.includes('K') ? 1.0 : 0.0;
  tensor[770] = castlingField.includes('Q') ? 1.0 : 0.0;
  tensor[771] = castlingField.includes('k') ? 1.0 : 0.0;
  tensor[772] = castlingField.includes('q') ? 1.0 : 0.0;

  // 4. En passant target square (Index 773..836)
  const epField = fenParts[3] || '-';
  if (epField !== '-') {
    const file = epField.charCodeAt(0) - 'a'.charCodeAt(0);
    const rank = 8 - parseInt(epField[1], 10);
    if (file >= 0 && file < 8 && rank >= 0 && rank < 8) {
      const epSqIndex = rank * 8 + file;
      tensor[773 + epSqIndex] = 1.0;
    }
  }

  // 5. Halfmove clock normalized by 100 (Index 837)
  const halfmove = parseInt(fenParts[4] || '0', 10);
  tensor[837] = Math.min(1.0, halfmove / 100.0);

  return tensor;
}
