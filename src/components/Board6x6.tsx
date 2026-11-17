import React from 'react';

export interface Board6x6Props {
  /** 36 ruter, sq = rad * 6 + kolonne (a1 = 0). Positiv = hvit brikke (1..6), negativ = svart (-1..-6). */
  board: ArrayLike<number>;
  /** 1 = hvit nederst, -1 = svart nederst. */
  orientation: 1 | -1;
  selectedSquare: number | null;
  legalTargets: number[];
  lastMove: { from: number; to: number } | null;
  checkSquare: number | null;
  onSquareClick: (sq: number) => void;
  disabled?: boolean;
}

const N = 6;
const FILES = ['a', 'b', 'c', 'd', 'e', 'f'];

// Samme glyfer som Board5x5 og PIECE_UNICODE: hvit = åpne figurer, svart = fylte figurer.
const GLYPHS: Record<number, string> = {
  1: '♙',
  2: '♘',
  3: '♗',
  4: '♖',
  5: '♕',
  6: '♔',
  [-1]: '♟',
  [-2]: '♞',
  [-3]: '♝',
  [-4]: '♜',
  [-5]: '♛',
  [-6]: '♚',
};

const LIGHT = '#f0d9b5';
const DARK = '#b58863';
const LAST_LIGHT = '#cdd26a';
const LAST_DARK = '#aaa23a';
const SELECTED_LIGHT = '#f7e25b';
const SELECTED_DARK = '#d9c23a';
const CHECK_GRADIENT =
  'radial-gradient(circle, rgba(239,68,68,0.95) 0%, rgba(239,68,68,0.55) 45%, rgba(239,68,68,0) 75%)';

/** Brikkestørrelse i prosent av brettets bredde, så den følger brettet også i fullskjerm */
const PIECE_CQW = `${(100 / N) * 0.72}cqw`;

export const Board6x6: React.FC<Board6x6Props> = ({
  board,
  orientation,
  selectedSquare,
  legalTargets,
  lastMove,
  checkSquare,
  onSquareClick,
  disabled = false,
}) => {
  // Øverste rad vises først. Hvit nederst: rang 6 øverst. Svart nederst: rang 1 øverst.
  const rowOrder = orientation === 1 ? [5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5];
  const colOrder = orientation === 1 ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0];
  const targetSet = new Set(legalTargets);

  return (
    <div className="w-full max-w-[420px] mx-auto select-none">
      <div className="flex gap-1.5">
        <div className="grid grid-rows-6 w-4 text-[11px] font-mono text-slate-400">
          {rowOrder.map((r) => (
            <div key={r} className="flex items-center justify-center">
              {r + 1}
            </div>
          ))}
        </div>

        <div className="flex-1 min-w-0">
          <div
            className="grid grid-cols-6 grid-rows-6 aspect-square w-full rounded-lg overflow-hidden border border-slate-700 shadow-xl"
            style={{ containerType: 'inline-size' }}
          >
            {rowOrder.flatMap((r) =>
              colOrder.map((c) => {
                const sq = r * N + c;
                const piece = board[sq] ?? 0;
                const isDark = (r + c) % 2 === 0;
                const isSelected = selectedSquare === sq;
                const isLast = !!lastMove && (lastMove.from === sq || lastMove.to === sq);
                const isCheck = checkSquare === sq;
                const isTarget = targetSet.has(sq);

                let bg = isDark ? DARK : LIGHT;
                if (isLast) bg = isDark ? LAST_DARK : LAST_LIGHT;
                if (isSelected) bg = isDark ? SELECTED_DARK : SELECTED_LIGHT;

                return (
                  <button
                    key={sq}
                    type="button"
                    aria-label={`${FILES[c]}${r + 1}`}
                    onClick={() => {
                      if (!disabled) onSquareClick(sq);
                    }}
                    className="relative flex items-center justify-center aspect-square cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300"
                    style={{
                      backgroundColor: bg,
                      backgroundImage: isCheck ? CHECK_GRADIENT : undefined,
                    }}
                  >
                    {piece !== 0 && (
                      <span
                        className="leading-none pointer-events-none"
                        style={{
                          fontSize: PIECE_CQW,
                          color: piece > 0 ? '#ffffff' : '#111827',
                          textShadow: piece > 0 ? '0 0 2px #000, 0 0 2px #000' : '0 0 1px #fff',
                        }}
                      >
                        {GLYPHS[piece]}
                      </span>
                    )}
                    {isTarget && piece === 0 && (
                      <span className="absolute w-[30%] h-[30%] rounded-full bg-slate-900/30 pointer-events-none" />
                    )}
                    {isTarget && piece !== 0 && (
                      <span className="absolute inset-[6%] rounded-full border-[5px] border-slate-900/30 pointer-events-none" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="grid grid-cols-6 mt-1 text-[11px] font-mono text-slate-400 text-center">
            {colOrder.map((c) => (
              <div key={c}>{FILES[c]}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
