import React from 'react';
import { BRAIN_FILTER_TAGS } from '../neuralLab/botListFilter';
import type { BotBoard, BrainFilterTag } from '../neuralLab/botListFilter';

interface BotListFilterBarProps {
  counts: Record<BrainFilterTag, number>;
  selected: Set<string>;
  onToggle: (tag: BrainFilterTag) => void;
  onClear: () => void;
  board: BotBoard;
  disabled?: boolean;
}

const BOARD_LABEL: Record<BotBoard, string> = { '5x5': '5×5', '6x6': '6×6', '8x8': '8×8' };

/** Filterrad for hjernetype (5M, 6M, 8M, Mine) med antall, i samme stil som taggfilteret i Treningsbotter. */
export const BotListFilterBar: React.FC<BotListFilterBarProps> = ({
  counts,
  selected,
  onToggle,
  onClear,
  board,
  disabled,
}) => (
  <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
    <span className="text-[11px] text-slate-400 px-1.5">Hjerne:</span>
    {BRAIN_FILTER_TAGS.map((tag) => {
      const n = counts[tag];
      const active = selected.has(tag);
      const none = n === 0;
      const off = !!disabled || (none && !active);
      return (
        <button
          key={tag}
          type="button"
          disabled={off}
          title={none ? `spiller ikke ${BOARD_LABEL[board]}` : undefined}
          aria-pressed={active}
          onClick={() => onToggle(tag)}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold font-mono ${
            active ? 'bg-emerald-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
          } ${off ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          {tag} ({n})
        </button>
      );
    })}
    {selected.size > 0 && (
      <button
        type="button"
        disabled={disabled}
        onClick={onClear}
        className="px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-sky-300 hover:text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        Vis alle
      </button>
    )}
  </div>
);
