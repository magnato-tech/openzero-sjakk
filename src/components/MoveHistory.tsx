import React, { useRef, useEffect } from 'react';
import { ChessMoveRecord, PieceType } from '../types/chess';
import { ChessPiece } from './ChessPieces';

interface MoveHistoryProps {
  moveHistory: ChessMoveRecord[];
  capturedWhite: PieceType[];
  capturedBlack: PieceType[];
  materialDifference: number; // positive = White leads, negative = Black leads
}

export const MoveHistory: React.FC<MoveHistoryProps> = ({
  moveHistory,
  capturedWhite,
  capturedBlack,
  materialDifference,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the latest move
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [moveHistory]);

  return (
    <div className="flex flex-col h-full bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
        <h3 className="text-sm font-semibold text-slate-200 tracking-wide">Trekkhistorikk</h3>
        <span className="text-xs text-slate-400 font-mono">
          {moveHistory.length > 0 ? `${moveHistory.length} runder` : 'Startstilling'}
        </span>
      </div>

      {/* Captured Pieces Bar: Black captured (shown by White) */}
      <div className="flex items-center justify-between text-xs py-1.5 px-2 bg-slate-800/40 rounded-lg mb-2">
        <div className="flex items-center gap-1.5 min-h-[22px] flex-wrap">
          <span className="text-[11px] text-slate-400 font-medium mr-1">Hvits fangster:</span>
          {capturedWhite.length > 0 ? (
            capturedWhite.map((type, i) => (
              <div key={i} className="w-5 h-5 shrink-0">
                <ChessPiece type={type} color="b" />
              </div>
            ))
          ) : (
            <span className="text-[11px] text-slate-500 italic">Ingen</span>
          )}
        </div>
        {materialDifference > 0 && (
          <span className="text-[11px] font-semibold text-emerald-400 font-mono shrink-0 ml-2">
            +{materialDifference}
          </span>
        )}
      </div>

      {/* Captured Pieces Bar: White captured (shown by Black) */}
      <div className="flex items-center justify-between text-xs py-1.5 px-2 bg-slate-800/40 rounded-lg mb-3">
        <div className="flex items-center gap-1 min-h-[24px] flex-wrap">
          <span className="text-[11px] text-slate-400 font-medium mr-1">Svarts fangster:</span>
          {capturedBlack.length > 0 ? (
            capturedBlack.map((type, i) => (
              <div key={i} className="w-5 h-5 shrink-0">
                <ChessPiece type={type} color="w" />
              </div>
            ))
          ) : (
            <span className="text-[11px] text-slate-500 italic">Ingen</span>
          )}
        </div>
        {materialDifference < 0 && (
          <span className="text-[11px] font-semibold text-amber-400 font-mono shrink-0 ml-2">
            +{Math.abs(materialDifference)}
          </span>
        )}
      </div>

      {/* Moves Table / List - Fixed height to prevent board and layout shifting */}
      <div
        ref={scrollContainerRef}
        className="h-[260px] overflow-y-auto pr-1 space-y-1 font-mono text-xs select-text scrollbar-thin scrollbar-thumb-slate-700"
      >
        {moveHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 text-xs text-center px-4">
            <p>Ingen trekk utført ennå.</p>
            <p className="mt-1 text-[11px] text-slate-600">Gjør ditt første trekk med de hvite brikkene.</p>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="text-[11px] text-slate-500 border-b border-slate-800/60">
                <th className="py-1 px-2 font-normal w-10">#</th>
                <th className="py-1 px-2 font-normal">Hvit</th>
                <th className="py-1 px-2 font-normal">Svart</th>
              </tr>
            </thead>
            <tbody>
              {moveHistory.map((record) => (
                <tr
                  key={record.moveNumber}
                  className="hover:bg-slate-800/50 rounded transition-colors group"
                >
                  <td className="py-1.5 px-2 text-slate-500 text-[11px] tabular-nums">
                    {record.moveNumber}.
                  </td>
                  <td className="py-1.5 px-2 text-slate-200 font-medium">
                    {record.white?.san || '—'}
                  </td>
                  <td className="py-1.5 px-2 text-slate-400 group-hover:text-slate-300">
                    {record.black?.san || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
