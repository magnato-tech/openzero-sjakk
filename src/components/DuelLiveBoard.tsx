import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chess } from 'chess.js';
import { Maximize2, Minimize2, Pause, Play, SkipForward, Square } from 'lucide-react';
import { Chessboard } from './Chessboard';
import { Board5x5 } from './Board5x5';
import { Board6x6 } from './Board6x6';
import { createInitial5x5State } from '../neuralLab/fiveByFiveEngine';
import { createInitial6x6State, extractInt8Board8x8FromChess } from '../neuralLab/multiBoardTransferEngine';
import type { PlyInfo } from '../neuralLab/matchRunner';
import type { BoardSquare, PieceColor, PieceType } from '../types/chess';

/** Fart i «Se partiene». Ms per trekk, 0 = ingen pause (bare tegning). */
export type DuelSpeed = 'rolig' | 'normal' | 'lynrask' | 'maks';

export const DUEL_SPEEDS: { id: DuelSpeed; label: string; ms: number }[] = [
  { id: 'rolig', label: 'Rolig', ms: 3000 },
  { id: 'normal', label: 'Normal', ms: 1200 },
  { id: 'lynrask', label: 'Lynrask', ms: 400 },
  { id: 'maks', label: 'Maks', ms: 0 },
];

export interface DuelBotLabel {
  /** Fullt navn, for eksempel «5M36-D0» */
  fullName: string;
  /** Hjernetype: 5M, 6M, 8M, eller Barn for barnebotter */
  brain: string;
}

export interface DuelMoveEntry {
  uci: string;
  moverTurn: 1 | -1;
}

export type DuelLivePhase = 'visning' | 'bakgrunn' | 'ferdig' | 'stoppet';

export interface DuelLiveBoardProps {
  dim: 5 | 6 | 8;
  /** Bot A og bot B. A har gult merke og B blått, uansett farge og dybde. */
  botA: DuelBotLabel;
  botB: DuelBotLabel;
  /** Spiller A hvit i dette partiet? */
  aWhite: boolean;
  /** Siste spilte halvtrek i partiet, null før første trekk */
  current: PlyInfo | null;
  moves: DuelMoveEntry[];
  maxPlies: number;
  /** Partinummer (fra 1) og totalt antall partier i duellen */
  gameNo: number;
  gameTotal: number;
  /** Stillingen så langt i duellen */
  score: { aWins: number; bWins: number; draws: number };
  /** visning: partiet vises trekk for trekk. bakgrunn: resten spilles raskt. ferdig/stoppet: duellen er slutt */
  phase: DuelLivePhase;
  paused: boolean;
  speed: DuelSpeed;
  /** Kort tekst om siste parti, vises i pausen mellom partier */
  endNote: string | null;
  onTogglePause: () => void;
  onNext: () => void;
  onSpeedChange: (s: DuelSpeed) => void;
  onStop: () => void;
}

const FILE_CHARS = 'abcdefgh';
/** Brikkekoder fra boardSnapshot (1..6) til bokstaven Chessboard bruker */
const PIECE_BY_CODE: Record<number, PieceType> = { 1: 'p', 2: 'n', 3: 'b', 4: 'r', 5: 'q', 6: 'k' };
const NO_MOVES: string[] = [];
const NO_TARGETS: number[] = [];
/** Duellbrettet er bare visning, så klikk på ruter gjør ingenting */
const NO_ACTION = (): void => undefined;

/** Rute-indeks (rad * dim + kolonne, rad 0 = rang 1) til algebraisk notasjon, for eksempel 12 på 8×8 gir e2 */
function algebraic(idx: number, dim: number): string {
  return `${FILE_CHARS[idx % dim]}${Math.floor(idx / dim) + 1}`;
}

/**
 * boardSnapshot (64 tall, sq = rad * 8 + kolonne, rad 0 = rang 1, positiv = hvit, negativ = svart)
 * til rutenettet Chessboard forventer: rad 0 = rang 8, kolonne 0 = a-fil.
 */
function toChessboardGrid(snapshot: number[]): (BoardSquare | null)[][] {
  const grid: (BoardSquare | null)[][] = [];
  for (let row = 0; row < 8; row++) {
    const rankIdx = 7 - row;
    const cells: (BoardSquare | null)[] = [];
    for (let col = 0; col < 8; col++) {
      const code = snapshot[rankIdx * 8 + col] ?? 0;
      const type = PIECE_BY_CODE[Math.abs(code)];
      if (code === 0 || !type) {
        cells.push(null);
        continue;
      }
      const color: PieceColor = code > 0 ? 'w' : 'b';
      cells.push({ square: `${FILE_CHARS[col]}${rankIdx + 1}`, type, color });
    }
    grid.push(cells);
  }
  return grid;
}

function initialBoardFor(dim: 5 | 6 | 8): number[] {
  if (dim === 6) return Array.from(createInitial6x6State().board);
  if (dim === 8) return Array.from(extractInt8Board8x8FromChess(new Chess()).board);
  return Array.from(createInitial5x5State().board);
}

function useWideScreen(): boolean {
  const query = '(min-width: 768px)';
  const [wide, setWide] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : true
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return wide;
}

/** Navnelinje over eller under brettet: brikkeikon, fullt navn, merke A/B, hjernetype og om boten har trukket sist */
const BotBar: React.FC<{
  bot: DuelBotLabel;
  mark: 'A' | 'B';
  white: boolean;
  lastMover: boolean;
  isFull: boolean;
  widthStyle?: React.CSSProperties;
}> = ({ bot, mark, white, lastMover, isFull, widthStyle }) => {
  const markClass =
    mark === 'A'
      ? 'bg-amber-400 text-slate-950 border-amber-300'
      : 'bg-sky-400 text-slate-950 border-sky-300';
  const frameClass = lastMover
    ? mark === 'A'
      ? 'border-amber-400 bg-amber-400/10 ring-2 ring-amber-400/60'
      : 'border-sky-400 bg-sky-400/10 ring-2 ring-sky-400/60'
    : 'border-slate-800 bg-slate-950 opacity-50';
  return (
    <div
      className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-all ${frameClass}`}
      style={widthStyle}
    >
      <span
        className={`shrink-0 rounded-full border-2 ${isFull ? 'w-8 h-8' : 'w-6 h-6'} ${
          white ? 'bg-white border-slate-300' : 'bg-slate-950 border-slate-500'
        }`}
        aria-label={white ? 'Hvit brikke' : 'Svart brikke'}
      />
      <div className="min-w-0 flex-1">
        <div
          title={bot.fullName}
          className={`font-bold text-white break-all leading-tight ${isFull ? 'text-lg' : 'text-sm'}`}
        >
          {bot.fullName}
        </div>
        <div className="text-[11px] text-slate-400 font-mono">
          {white ? 'Hvit' : 'Svart'} · {bot.brain}
          {lastMover && <span className="ml-2 text-slate-100">Trekket sist</span>}
        </div>
      </div>
      <span
        className={`shrink-0 rounded-md border font-mono font-black ${markClass} ${
          isFull ? 'px-2.5 py-1 text-base' : 'px-2 py-0.5 text-xs'
        }`}
      >
        {mark}
      </span>
    </div>
  );
};

export const DuelLiveBoard: React.FC<DuelLiveBoardProps> = ({
  dim,
  botA,
  botB,
  aWhite,
  current,
  moves,
  maxPlies,
  gameNo,
  gameTotal,
  score,
  phase,
  paused,
  speed,
  endNote,
  onTogglePause,
  onNext,
  onSpeedChange,
  onStop,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);
  // Fullskjerm er et eget lag på document.body (portal). Nettleserens fullskjerm er bare et tillegg.
  const [full, setFull] = useState(false);
  const wide = useWideScreen();
  const running = phase === 'visning' || phase === 'bakgrunn';
  const visning = phase === 'visning';

  const board = useMemo(
    () => (current ? current.boardSnapshot : initialBoardFor(dim)),
    [current, dim]
  );
  const lastMove = useMemo(
    () => (current ? { from: current.from, to: current.to } : null),
    [current]
  );
  // Chessboard (8×8) trenger rutenett og algebraiske ruter. 5×5 og 6×6 bruker indeksene direkte.
  const board8 = useMemo(() => (dim === 8 ? toChessboardGrid(board) : null), [board, dim]);
  const lastMove8 = useMemo(
    () => (current && dim === 8 ? { from: algebraic(current.from, 8), to: algebraic(current.to, 8) } : null),
    [current, dim]
  );
  // Chessboard bruker feltet turn, og det er den som skal trekke nå (motsatt av den som trakk sist)
  const nextTurn: PieceColor = current && current.moverTurn === 1 ? 'b' : 'w';

  // Svart øverst og hvit nederst. A og B bytter side etter hvem som spiller hvit.
  const whiteBot = aWhite ? botA : botB;
  const blackBot = aWhite ? botB : botA;
  const whiteMark: 'A' | 'B' = aWhite ? 'A' : 'B';
  const blackMark: 'A' | 'B' = aWhite ? 'B' : 'A';
  const lastMoverIsWhite = current ? current.moverTurn === 1 : null;

  // Trekklisten følger partiet: parene nummereres og siste trekk ruller inn i synet
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [moves.length, full]);

  const pairs = useMemo(() => {
    const out: { n: number; w?: string; b?: string }[] = [];
    for (let k = 0; k < moves.length; k += 2) {
      out.push({ n: k / 2 + 1, w: moves[k]?.uci, b: moves[k + 1]?.uci });
    }
    return out;
  }, [moves]);

  // Fullskjerm: laget vises med en gang. Nettleserens fullskjerm prøves i tillegg, og feil ignoreres.
  function enterFullscreen() {
    setFull(true);
    try {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    } catch {
      // Laget over hele siden vises uansett
    }
  }

  function exitFullscreen() {
    setFull(false);
    if (document.fullscreenElement) {
      try {
        void document.exitFullscreen().catch(() => undefined);
      } catch {
        // Ignorer
      }
    }
  }

  // Nettleserens fullskjerm avsluttet (for eksempel med Esc): lukk laget også
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Esc lukker fullskjermlaget
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  // Ingen scroll i siden bak laget
  useEffect(() => {
    if (!full) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [full]);

  // Fullskjerm avsluttes når duellen er ferdig
  useEffect(() => {
    if (!running && full) exitFullscreen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  // Rydd opp ved avmontering: nettleserens fullskjerm skal ikke bli hengende
  useEffect(() => {
    return () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  // Brettets bredde i fullskjerm: så stor som mulig, uten at navnelinjer og kontroller havner utenfor skjermen
  const fullBoardWidth = wide
    ? 'max(240px, min(calc(100vh - 300px), calc(100vw - 260px)))'
    : 'max(240px, min(calc(100vh - 300px), calc(100vw - 32px)))';
  const fullCap: React.CSSProperties | undefined = full ? { maxWidth: fullBoardWidth } : undefined;

  const statusText =
    phase === 'visning'
      ? paused
        ? 'Pauset'
        : 'Viser partiet'
      : phase === 'bakgrunn'
      ? 'Resten av partiene spilles raskt'
      : phase === 'stoppet'
      ? 'Stoppet'
      : 'Ferdig';

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onTogglePause}
        disabled={!visning}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-xs font-semibold text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        {paused ? 'Fortsett' : 'Pause'}
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={!visning}
        title="Spill ferdig dette partiet raskt og gå til neste"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-xs font-semibold text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        <SkipForward className="w-3.5 h-3.5" />
        Neste parti
      </button>
      <div className="flex items-center gap-1" role="group" aria-label="Fart">
        <span className="text-[11px] text-slate-400 font-mono mr-1">Fart:</span>
        {DUEL_SPEEDS.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={!running}
            onClick={() => onSpeedChange(s.id)}
            className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-all ${
              speed === s.id
                ? 'bg-amber-400 border-amber-300 text-slate-950 font-bold'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            } disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex items-center gap-2">
        {full ? (
          <button
            type="button"
            onClick={exitFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            Avslutt fullskjerm
          </button>
        ) : (
          <button
            type="button"
            onClick={enterFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-xs font-semibold text-slate-200 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Fullskjerm
          </button>
        )}
        {running && (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
            Stopp
          </button>
        )}
      </div>
    </div>
  );

  // Standardbrettet: 8×8 er Chessboard, 5×5 og 6×6 er Board5x5 og Board6x6. Bare visning.
  const boardEl =
    dim === 8 && board8 ? (
      <Chessboard
        board={board8}
        turn={nextTurn}
        selectedSquare={null}
        legalMoves={NO_MOVES}
        legalCaptures={NO_MOVES}
        lastMove={lastMove8}
        checkSquare={null}
        isBotThinking={false}
        onSquareClick={NO_ACTION}
        isFullscreen={full}
        orientation="w"
      />
    ) : dim === 6 ? (
      <Board6x6
        board={board}
        orientation={1}
        selectedSquare={null}
        legalTargets={NO_TARGETS}
        lastMove={lastMove}
        checkSquare={null}
        onSquareClick={NO_ACTION}
        disabled
      />
    ) : (
      <Board5x5
        board={board}
        orientation={1}
        selectedSquare={null}
        legalTargets={NO_TARGETS}
        lastMove={lastMove}
        checkSquare={null}
        onSquareClick={NO_ACTION}
        disabled
      />
    );

  // Vanlig visning: brettet fyller kolonnen (samme bredde som navnelinjene). I fullskjerm: så stort som mulig.
  // Chessboard har egne maks-størrelser, og de oppheves med [&>div] når brettet vises i fullskjerm.
  const boardWrapperClass = [
    'w-full mx-auto',
    full ? '[&>div]:max-w-none!' : 'max-w-[360px]',
    dim === 8 ? 'aspect-square' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const boardWrapperStyle: React.CSSProperties | undefined = full ? { width: fullBoardWidth } : undefined;

  const panelBody = (
    <div
      className={
        full
          ? 'flex flex-1 min-h-0 gap-4 justify-center'
          : 'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px] gap-4'
      }
    >
      <div className="flex flex-col items-center gap-2 min-w-0">
        <BotBar
          bot={blackBot}
          mark={blackMark}
          white={false}
          lastMover={lastMoverIsWhite === false}
          isFull={full}
          widthStyle={fullCap}
        />
        <div className={boardWrapperClass} style={boardWrapperStyle}>
          {boardEl}
        </div>
        <BotBar
          bot={whiteBot}
          mark={whiteMark}
          white={true}
          lastMover={lastMoverIsWhite === true}
          isFull={full}
          widthStyle={fullCap}
        />

        <div className="w-full max-w-[360px] space-y-1 text-center" style={fullCap}>
          <div className="text-sm font-mono font-bold text-white tabular-nums">
            <span className="text-amber-300">A {score.aWins}</span>
            <span className="text-slate-500"> – </span>
            <span className="text-sky-300">{score.bWins} B</span>
            <span className="text-slate-400 font-normal"> ({score.draws} remis)</span>
          </div>
          <div className="text-xs font-mono text-slate-400 tabular-nums">
            Halvtrekk {current ? current.ply : 0} / {maxPlies} · Parti {gameNo} av {gameTotal}
          </div>
          <div className="text-[11px] text-slate-500">{statusText}</div>
          {endNote && <div className="text-xs text-amber-300">{endNote}</div>}
        </div>

        <div className="w-full max-w-[360px] pt-1" style={fullCap}>
          {controls}
        </div>
      </div>

      <div
        className={
          full
            ? 'hidden md:flex flex-col w-56 shrink-0 min-h-0 rounded-xl bg-slate-950/60 border border-slate-800'
            : 'flex flex-col rounded-xl bg-slate-950/60 border border-slate-800 min-h-0'
        }
      >
        <div className="px-3 py-2 text-[11px] uppercase tracking-wider text-slate-400 font-semibold border-b border-slate-800">
          Trekk ({moves.length})
        </div>
        <div
          ref={listRef}
          className={`overflow-y-auto font-mono text-xs p-2 ${full ? 'flex-1' : 'max-h-72'}`}
        >
          {pairs.length === 0 ? (
            <p className="text-slate-500 px-1">Ingen trekk ennå.</p>
          ) : (
            pairs.map((row) => (
              <div key={row.n} className="grid grid-cols-[2.25rem_1fr_1fr] gap-1 py-0.5 px-1 rounded hover:bg-slate-800/50">
                <span className="text-slate-500">{row.n}.</span>
                <span className="text-slate-100">{row.w ?? ''}</span>
                <span className="text-slate-300">{row.b ?? ''}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );

  if (full) {
    // Laget tegnes direkte på body, så ingen forelder med transform eller overflow kan avgrense det
    return createPortal(
      <div
        role="dialog"
        aria-label="Duell i fullskjerm"
        className="fixed inset-0 z-[100] bg-slate-950 overflow-auto p-3 sm:p-5 flex flex-col gap-3"
      >
        {panelBody}
      </div>,
      document.body
    );
  }

  return <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-4">{panelBody}</div>;
};
