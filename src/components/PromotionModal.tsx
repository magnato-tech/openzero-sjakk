import React from 'react';
import { PendingPromotion, PieceType } from '../types/chess';
import { ChessPiece } from './ChessPieces';

interface PromotionModalProps {
  pendingPromotion: PendingPromotion | null;
  onSelectPiece: (piece: PieceType) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: { type: PieceType; label: string }[] = [
  { type: 'q', label: 'Dronning' },
  { type: 'r', label: 'Tårn' },
  { type: 'b', label: 'Løper' },
  { type: 'n', label: 'Springer' },
];

export const PromotionModal: React.FC<PromotionModalProps> = ({
  pendingPromotion,
  onSelectPiece,
  onCancel,
}) => {
  if (!pendingPromotion) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-sm bg-slate-900 border border-slate-700/80 rounded-2xl p-6 shadow-2xl flex flex-col items-center">
        <h3 className="text-base font-semibold text-slate-100 mb-1">Bondeforvandling</h3>
        <p className="text-xs text-slate-400 mb-5 text-center">
          Velg hvilken brikke bonden på {pendingPromotion.from} skal forfremmes til:
        </p>

        <div className="grid grid-cols-4 gap-3 w-full mb-6">
          {PROMOTION_OPTIONS.map(({ type, label }) => (
            <button
              key={type}
              type="button"
              onClick={() => onSelectPiece(type)}
              className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-amber-400/60 transition-all duration-150 group cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              <div className="w-12 h-12 mb-1 group-hover:scale-110 transition-transform">
                <ChessPiece type={type} color={pendingPromotion.color} />
              </div>
              <span className="text-xs font-medium text-slate-300 group-hover:text-amber-300">
                {label}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-slate-400 hover:text-slate-200 transition-colors py-1.5 px-4 rounded-lg hover:bg-slate-800/80 cursor-pointer"
        >
          Avbryt trekk
        </button>
      </div>
    </div>
  );
};
