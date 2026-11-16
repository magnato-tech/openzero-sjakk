export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export interface BoardSquare {
  square: string;
  type: PieceType;
  color: PieceColor;
}

export interface ChessMoveRecord {
  moveNumber: number;
  white?: {
    san: string;
    from: string;
    to: string;
    captured?: PieceType;
    piece: PieceType;
    promotion?: PieceType;
    materialDiffAfter?: number;
  };
  black?: {
    san: string;
    from: string;
    to: string;
    captured?: PieceType;
    piece: PieceType;
    promotion?: PieceType;
    materialDiffAfter?: number;
  };
}

export type GameTerminationReason = 
  | 'checkmate'
  | 'stalemate'
  | 'threefold_repetition'
  | 'insufficient_material'
  | 'fifty_moves'
  | 'timeout'
  | 'draw';

export type TimeControlId =
  | '3+5'
  | '5+5'
  | '10+5'
  | '15+5'
  | '3+0'
  | '5+0'
  | '10+0'
  | '15+0';

export interface TimeControlPreset {
  id: TimeControlId;
  label: string;
  shortLabel: string;
  minutes: number;
  incrementSeconds: number;
  category: 'med-tillegg' | 'uten-tillegg';
}

export const TIME_CONTROL_PRESETS: TimeControlPreset[] = [
  // Med tidstillegg pr trekk (+5s)
  {
    id: '3+5',
    label: '3+5s',
    shortLabel: '3+5s',
    minutes: 3,
    incrementSeconds: 5,
    category: 'med-tillegg',
  },
  {
    id: '5+5',
    label: '5+5s',
    shortLabel: '5+5s',
    minutes: 5,
    incrementSeconds: 5,
    category: 'med-tillegg',
  },
  {
    id: '10+5',
    label: '10+5s',
    shortLabel: '10+5s',
    minutes: 10,
    incrementSeconds: 5,
    category: 'med-tillegg',
  },
  {
    id: '15+5',
    label: '15+5s',
    shortLabel: '15+5s',
    minutes: 15,
    incrementSeconds: 5,
    category: 'med-tillegg',
  },
  // Samme tider uten tidstillegg pr trekk
  {
    id: '3+0',
    label: '3 min',
    shortLabel: '3+0s',
    minutes: 3,
    incrementSeconds: 0,
    category: 'uten-tillegg',
  },
  {
    id: '5+0',
    label: '5 min',
    shortLabel: '5+0s',
    minutes: 5,
    incrementSeconds: 0,
    category: 'uten-tillegg',
  },
  {
    id: '10+0',
    label: '10 min',
    shortLabel: '10+0s',
    minutes: 10,
    incrementSeconds: 0,
    category: 'uten-tillegg',
  },
  {
    id: '15+0',
    label: '15 min',
    shortLabel: '15+0s',
    minutes: 15,
    incrementSeconds: 0,
    category: 'uten-tillegg',
  },
];

export interface GameStatus {
  isOver: boolean;
  winner: PieceColor | 'draw' | null;
  reason: GameTerminationReason | null;
  inCheck: boolean;
  description: string;
}

export interface MoveAttempt {
  from: string;
  to: string;
  promotion?: PieceType;
}

export interface PendingPromotion {
  from: string;
  to: string;
  color: PieceColor;
}

