import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Move, Square } from 'chess.js';
import { Play } from 'lucide-react';
import { MlpValueNetwork } from '../neuralLab/mlpNetwork';
import { SeededRandom } from '../neuralLab/prng';
import {
  createInitial5x5State,
  generateLegalMoves,
  applyMove5x5,
  isKingInCheck,
  findKingSquare,
} from '../neuralLab/fiveByFiveEngine';
import type { FiveByFiveState, Move5x5, PlayerColor } from '../neuralLab/fiveByFiveEngine';
import { selectMoveForLabBotPly5x5 } from '../neuralLab/plySearch5x5';
import { FEATURE_SET_DIMS } from '../neuralLab/featureSets5x5';
import { FEATURE_SET_6X6_DIMS } from '../neuralLab/featureSets6x6';
import { selectMoveWith5x5Transfer8x8WithDepth } from '../neuralLab/depthSearch8x8';
import {
  INPUT_DIM_8X8,
  isNativeNet8x8,
  positionKey8x8,
  selectMoveNative8x8WithDepth,
} from '../neuralLab/eightByEightBrain';
import { encodeStateForNet8x8, FEATURE_SET_8X8_DIMS } from '../neuralLab/featureSets8x8';
import { canBotPlayOnBoard } from '../neuralLab/labTournamentBots';
import { defaultMaxPliesFor, formatTerminationReason } from '../neuralLab/matchRunner';
import { Chessboard } from './Chessboard';
import { PromotionModal } from './PromotionModal';
import { Board5x5 } from './Board5x5';
import type { Participant } from './DuelView';
import type { BoardSquare, PendingPromotion, PieceColor, PieceType } from '../types/chess';
import { BotListFilterBar } from './BotListFilterBar';
import {
  canPlayD1,
  countByBrain,
  countByDepth,
  effectiveDepth,
  visibleBots,
} from '../neuralLab/botListFilter';
import type { BrainFilterTag } from '../neuralLab/botListFilter';

interface HumanVsBotViewProps {
  participants: Participant[];
  netByKey: Map<string, MlpValueNetwork>;
}

type Side = PieceColor; // 'w' | 'b'
type Fmt = '5x5' | '8x8';
type ColorPick = 'w' | 'b' | 'random';
type Outcome = 'human' | 'bot' | 'draw';

interface GameResult {
  outcome: Outcome;
  reason: string;
}

interface GameConfig {
  fmt: Fmt;
  botKey: string;
  botLabel: string;
  botDepth: number; // 8×8: 0 = D0, 1 = D1
  ply: number; // 5×5: antall halvtrekk boten ser frem (1–8). 8×8: 1 eller 2, som botDepth + 1
  timeLimitSec: number; // 5×5: tenketid maks i sekunder
  humanSide: Side;
  showEval: boolean;
}

interface BotEval {
  uci: string;
  score: number;
  isTerminal: boolean;
}

interface GameRuntime {
  config: GameConfig;
  s5: FiveByFiveState | null; // 5×5-tilstand (uforanderlig)
  fen: string; // 8×8: brukes kun for å tvinge ny rendring
  turn: Side;
  moves: string[]; // UCI på 5×5, SAN på 8×8
  last5: { from: number; to: number } | null;
  last8: { from: string; to: string } | null;
  botEvals: BotEval[];
  botNote: string | null; // 5×5: hvilken dybde boten rakk på sist trekk
  result: GameResult | null;
}

const BOT_DELAY_MS = 500;
// 5×5 starter søket kort etter at «Boten tenker …» er vist, så nettleseren rekker å tegne.
const BOT_DELAY_5X5_MS = 30;
const TIE_BREAK_NOISE = 0.015;
const TOP_N = 5;
const PLY_MIN = 1;
const PLY_MAX = 8;
const THINK_MIN_SEC = 1;
const THINK_MAX_SEC = 120;

/** Heltall fra et tekstfelt, klemt til [min, max]. Tomt eller ugyldig felt gir fallback. */
function clampInt(text: string, min: number, max: number, fallback: number): number {
  if (text.trim() === '') return fallback;
  const n = Math.round(Number(text));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const PROMO_LABEL: Record<number, string> = {
  5: 'Dronning',
  4: 'Tårn',
  3: 'Løper',
  2: 'Springer',
};

const RESULT_HEAD: Record<Outcome, string> = {
  human: 'Du vant',
  bot: 'Botten vant',
  draw: 'Remis',
};

function signOf(side: Side): PlayerColor {
  return side === 'w' ? 1 : -1;
}

function sideFromSign(turn: PlayerColor): Side {
  return turn === 1 ? 'w' : 'b';
}

function outcomeFromWinner(winner: PlayerColor | 0 | null, humanSide: Side): Outcome {
  if (winner === 0 || winner === null) return 'draw';
  return winner === signOf(humanSide) ? 'human' : 'bot';
}

function endInfo5(st: FiveByFiveState, plies: number, humanSide: Side): GameResult | null {
  if (st.isTerminal) {
    return {
      outcome: outcomeFromWinner(st.terminalWinner, humanSide),
      reason: formatTerminationReason(st.terminalReason),
    };
  }
  const cap = defaultMaxPliesFor('5x5');
  if (plies >= cap) {
    return { outcome: 'draw', reason: `Maks lengde nådd (${cap} halvtrekk) – remis` };
  }
  return null;
}

function endInfo8(c: Chess, plies: number, humanSide: Side): GameResult | null {
  // Siden det som ble spilt sist er den som flyttet: etter sjakkmatt har den som flyttet vunnet
  const mover: Side = c.turn() === 'w' ? 'b' : 'w';
  if (c.isCheckmate()) {
    return { outcome: mover === humanSide ? 'human' : 'bot', reason: 'Sjakkmatt' };
  }
  if (c.isStalemate()) return { outcome: 'draw', reason: 'Patt (remis)' };
  if (c.isThreefoldRepetition()) return { outcome: 'draw', reason: 'Tre gjentakelser (remis)' };
  if (c.isInsufficientMaterial()) return { outcome: 'draw', reason: 'For lite materiell (remis)' };
  if (c.isDraw()) return { outcome: 'draw', reason: 'Remis etter 50-trekkregelen' };
  const cap = defaultMaxPliesFor('8x8');
  if (plies >= cap) {
    return { outcome: 'draw', reason: `Maks lengde nådd (${cap} halvtrekk) – remis` };
  }
  return null;
}

function topEvals(list: BotEval[]): BotEval[] {
  return [...list].sort((a, b) => b.score - a.score).slice(0, TOP_N);
}

function findKing8(c: Chess, color: Side): Square | null {
  for (const row of c.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === color) return cell.square;
    }
  }
  return null;
}

const Chip: React.FC<{
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
  children: React.ReactNode;
}> = ({ active, disabled, title, onClick, children }) => (
  <button
    type="button"
    disabled={disabled}
    title={title}
    onClick={onClick}
    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
      active
        ? 'bg-amber-400 border-amber-300 text-slate-950 font-bold shadow-sm'
        : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
    } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
  >
    {children}
  </button>
);

export const HumanVsBotView: React.FC<HumanVsBotViewProps> = ({ participants, netByKey }) => {
  // Oppsett
  const [fmt, setFmt] = useState<Fmt>('5x5');
  const [botPick, setBotPick] = useState<string | null>(null);
  const [depthPick, setDepthPick] = useState<0 | 1>(0); // 8×8: D0/D1-knappene
  const [plyText, setPlyText] = useState<string>('1'); // 5×5: Ply (1–8)
  const [thinkText, setThinkText] = useState<string>('10'); // 5×5: Tenketid maks i sekunder (1–120)
  const [colorPick, setColorPick] = useState<ColorPick>('w');
  const [showEval, setShowEval] = useState<boolean>(false);
  const [brainSel, setBrainSel] = useState<Set<string>>(() => new Set());

  // Parti
  const [game, setGame] = useState<GameRuntime | null>(null);
  const [sel5, setSel5] = useState<number | null>(null);
  const [sel8, setSel8] = useState<Square | null>(null);
  const [promo5, setPromo5] = useState<Move5x5[] | null>(null);
  const [promo8, setPromo8] = useState<PendingPromotion | null>(null);

  // Mutbar tilstand som ikke skal gi ny rendring selv
  const chessRef = useRef<Chess>(new Chess());
  const rngRef = useRef<SeededRandom>(new SeededRandom(1));
  // Bufferen må romme største inntakssett (835), fordi 5MV2-botter kan spille her (bare 5×5)
  const tempRef = useRef<Float32Array>(new Float32Array(Math.max(FEATURE_SET_DIMS.D, FEATURE_SET_6X6_DIMS.D, FEATURE_SET_8X8_DIMS.D, 842)));
  // Inntak for 8×8-hjerner (842, 2122 for 8MV2) og repetisjonsmappen for partiet (som i matchRunner)
  const temp8Ref = useRef<Float32Array>(new Float32Array(Math.max(INPUT_DIM_8X8, FEATURE_SET_8X8_DIMS.D)));
  const repRef = useRef<Map<string, number>>(new Map());

  // 5×5-brett: bare 5×5-hjerner. 8×8-brett: 5×5-hjerner, og 6M- og 8M-hjerner med D0 og D1 (842-nettet).
  // Regler i canBotPlayOnBoard (labTournamentBots.ts).
  const boardList: Participant[] = participants.filter((p) => canBotPlayOnBoard(p, fmt));
  const is5 = fmt === '5x5';
  // 5×5: Ply erstatter D1, så listen viser bare D0-rader (searchDepth 0). 8×8: D-filteret som før.
  const listDepth: 0 | 1 = is5 ? 0 : depthPick;
  const depthCounts = countByDepth(boardList, fmt);
  // Listen: D-filter, hjernefilter og alfabetisk sortering
  const available: Participant[] = visibleBots(boardList, listDepth, brainSel, fmt);
  const bot: Participant | undefined =
    available.find((p) => p.key === botPick) ??
    (botPick ? available.find((p) => p.key === botPick.replace(/__D\d+$/, '')) : undefined) ??
    available[0];

  const running = !!game && !game.result;
  const plyValue = clampInt(plyText, PLY_MIN, PLY_MAX, 1);
  const thinkSec = clampInt(thinkText, THINK_MIN_SEC, THINK_MAX_SEC, 10);
  // 8×8: D1 for 6M- og 8M-hjerner på 8×8 og 5×5-hjerner (ikke barnebotter)
  const d1Allowed = !!bot && canPlayD1(bot, fmt);
  const depthFilter = is5 ? 0 : effectiveDepth(boardList, depthPick, fmt);
  const effDepth: 0 | 1 = d1Allowed && depthFilter === 1 ? 1 : 0;
  // Ply som brukes i partiet: barnebotter spiller alltid 1 ply
  const effPly = is5 ? (bot?.isKids ? 1 : plyValue) : effDepth + 1;

  let depthNote: string | null = null;
  if (is5 && bot?.isKids) depthNote = 'Barnebotter spiller alltid 1 ply.';
  if (!is5 && bot?.isKids) depthNote = 'Barnebotter er alltid D0.';

  // Bottens trekk: kjøres etter en kort pause når det er bottens tur
  useEffect(() => {
    if (!game || game.result || game.turn === game.config.humanSide) return;
    const net = netByKey.get(game.config.botKey);
    if (!net) return;

    const timer = window.setTimeout(() => {
      if (game.config.fmt === '5x5') {
        if (!game.s5) return;
        // Ply-søk med tenketidsgrense (sekunder gjøres om til millisekunder)
        const sel = selectMoveForLabBotPly5x5(
          game.s5,
          net,
          rngRef.current,
          tempRef.current,
          game.config.ply,
          TIE_BREAK_NOISE,
          game.config.timeLimitSec * 1000
        );
        const plies = game.moves.length + 1;
        const botNote = sel.timedOut
          ? `Tenketiden gikk ut etter ${sel.depthReached} ply`
          : `Boten så ${sel.depthReached} ply`;
        setGame({
          ...game,
          s5: sel.nextState,
          turn: sideFromSign(sel.nextState.turn),
          moves: [...game.moves, sel.move.uci],
          last5: { from: sel.move.from, to: sel.move.to },
          botEvals: topEvals(sel.allEvaluations),
          botNote,
          result: endInfo5(sel.nextState, plies, game.config.humanSide),
        });
      } else {
        const c = chessRef.current;
        // Velgeren bruker og oppdaterer chess-instansen (samme som turneringen).
        // 8×8-hjerner (842 inntak) spiller med botens dybde og repetisjonsmappe, som i matchRunner
        const sel =
          isNativeNet8x8(net)
            ? selectMoveNative8x8WithDepth(
                game.config.botDepth,
                c,
                net,
                rngRef.current,
                temp8Ref.current,
                TIE_BREAK_NOISE,
                repRef.current,
                encodeStateForNet8x8
              )
            : selectMoveWith5x5Transfer8x8WithDepth(
                game.config.botDepth,
                c,
                net,
                rngRef.current,
                tempRef.current,
                TIE_BREAK_NOISE
              );
        noteRepetition8x8(c);
        const plies = game.moves.length + 1;
        setGame({
          ...game,
          fen: c.fen(),
          turn: c.turn(),
          moves: [...game.moves, sel.san],
          last8: { from: sel.uci.slice(0, 2), to: sel.uci.slice(2, 4) },
          botEvals: topEvals(sel.allEvaluations),
          botNote: null,
          result: endInfo8(c, plies, game.config.humanSide),
        });
      }
    }, game.config.fmt === '5x5' ? BOT_DELAY_5X5_MS : BOT_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [game, netByKey]);

  // Avledet visning
  const board8 = useMemo(
    () => (game && game.config.fmt === '8x8' ? (chessRef.current.board() as (BoardSquare | null)[][]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game?.fen, game?.config.fmt]
  );

  const legal5 = useMemo(
    () => (game?.s5 && !game.result ? generateLegalMoves(game.s5, false) : []),
    [game]
  );
  const targets5 = sel5 !== null ? legal5.filter((m) => m.from === sel5).map((m) => m.to) : [];

  const moves8 = useMemo(
    () => (sel8 ? chessRef.current.moves({ square: sel8, verbose: true }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sel8, game?.fen]
  );
  const targets8 = moves8.map((m) => m.to);
  const captures8 = moves8
    .filter((m) => m.flags.includes('c') || m.flags.includes('e'))
    .map((m) => m.to);

  const checkSquare5: number | null =
    game?.s5 && isKingInCheck(game.s5.board, game.s5.turn)
      ? findKingSquare(game.s5.board, game.s5.turn)
      : null;
  const checkSquare8: Square | null =
    game && game.config.fmt === '8x8' && chessRef.current.inCheck()
      ? findKing8(chessRef.current, game.turn)
      : null;

  const humanSide: Side = game?.config.humanSide ?? 'w';
  const isHumanTurn = !!game && !game.result && game.turn === game.config.humanSide;
  const isBotTurn = !!game && !game.result && !isHumanTurn;

  // Filtrene: hvis valgt bot faller ut av listen, byttes den til første bot i den filtrerte listen
  function applyListFilter(depth: 0 | 1, brain: Set<string>) {
    const next = visibleBots(boardList, is5 ? 0 : depth, brain, fmt);
    if (!bot || !next.some((p) => p.key === bot.key)) setBotPick(next[0]?.key ?? null);
  }

  function chooseDepth(d: 0 | 1) {
    setDepthPick(d);
    applyListFilter(d, brainSel);
  }

  function toggleBrain(tag: BrainFilterTag) {
    const next = new Set(brainSel);
    if (next.has(tag)) next.delete(tag);
    else next.add(tag);
    setBrainSel(next);
    applyListFilter(listDepth, next);
  }

  function clearBrain() {
    const next = new Set<string>();
    setBrainSel(next);
    applyListFilter(listDepth, next);
  }

  // Handlinger
  function buildConfig(): GameConfig | null {
    if (!bot) return null;
    const side: Side =
      colorPick === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorPick;
    return {
      fmt,
      botKey: bot.key,
      botLabel: bot.tag,
      botDepth: effDepth,
      ply: effPly,
      timeLimitSec: thinkSec,
      humanSide: side,
      showEval,
    };
  }

  // Teller stillingen i repetisjonsmappen (brukes av 8×8-hjerner). Startstillingen teller som én forekomst.
  function noteRepetition8x8(c: Chess) {
    const key = positionKey8x8(c);
    repRef.current.set(key, (repRef.current.get(key) ?? 0) + 1);
  }

  function startGame(cfg: GameConfig) {
    chessRef.current = new Chess();
    repRef.current = new Map<string, number>([[positionKey8x8(chessRef.current), 1]]);
    rngRef.current = new SeededRandom(Date.now() % 1000000000);
    setSel5(null);
    setSel8(null);
    setPromo5(null);
    setPromo8(null);
    setGame({
      config: cfg,
      s5: cfg.fmt === '5x5' ? createInitial5x5State() : null,
      fen: chessRef.current.fen(),
      turn: 'w',
      moves: [],
      last5: null,
      last8: null,
      botEvals: [],
      botNote: null,
      result: null,
    });
  }

  function startFromForm() {
    const cfg = buildConfig();
    if (cfg) startGame(cfg);
  }

  function newGameSameSetup() {
    if (!game) return;
    const humanSide: Side =
      colorPick === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : game.config.humanSide;
    startGame({ ...game.config, humanSide });
  }

  function giveUp() {
    if (!game || game.result) return;
    setSel5(null);
    setSel8(null);
    setPromo5(null);
    setPromo8(null);
    setGame({ ...game, result: { outcome: 'bot', reason: 'Du ga opp' } });
  }

  function backToSetup() {
    setGame(null);
    setSel5(null);
    setSel8(null);
    setPromo5(null);
    setPromo8(null);
  }

  function applyHuman5(move: Move5x5) {
    if (!game || !game.s5 || game.result) return;
    const next = applyMove5x5(game.s5, move);
    const plies = game.moves.length + 1;
    setGame({
      ...game,
      s5: next,
      turn: sideFromSign(next.turn),
      moves: [...game.moves, move.uci],
      last5: { from: move.from, to: move.to },
      result: endInfo5(next, plies, game.config.humanSide),
    });
    setSel5(null);
    setPromo5(null);
  }

  function handleClick5(sq: number) {
    if (!isHumanTurn || !game?.s5 || promo5) return;
    const s = game.s5;

    if (sel5 !== null) {
      const matches = legal5.filter((m) => m.from === sel5 && m.to === sq);
      if (matches.length === 1) {
        applyHuman5(matches[0]);
        return;
      }
      if (matches.length > 1) {
        setPromo5(matches);
        return;
      }
    }

    const piece = s.board[sq];
    if (piece !== 0 && Math.sign(piece) === signOf(game.config.humanSide)) {
      setSel5(sq);
      return;
    }
    setSel5(null);
  }

  function applyHuman8(from: Square, to: Square, promotion?: PieceType) {
    if (!game || game.result) return;
    const c = chessRef.current;
    let mv: Move | null = null;
    try {
      mv = c.move({ from, to, promotion });
    } catch {
      mv = null;
    }
    if (!mv) {
      setSel8(null);
      setPromo8(null);
      return;
    }
    noteRepetition8x8(c);
    const plies = game.moves.length + 1;
    setGame({
      ...game,
      fen: c.fen(),
      turn: c.turn(),
      moves: [...game.moves, mv.san],
      last8: { from, to },
      result: endInfo8(c, plies, game.config.humanSide),
    });
    setSel8(null);
    setPromo8(null);
  }

  function handleClick8(sq: Square) {
    if (!isHumanTurn || !game || promo8) return;
    const c = chessRef.current;

    if (sel8) {
      const matches = c.moves({ square: sel8, verbose: true }).filter((m) => m.to === sq);
      if (matches.length > 0) {
        if (matches[0].promotion) {
          setPromo8({ from: sel8, to: sq, color: game.config.humanSide });
          return;
        }
        applyHuman8(sel8, sq);
        return;
      }
    }

    const piece = c.get(sq);
    if (piece && piece.color === game.config.humanSide) {
      setSel8(sq);
      return;
    }
    setSel8(null);
  }

  const cap = game ? defaultMaxPliesFor(game.config.fmt) : defaultMaxPliesFor(fmt);
  const plyCount = game ? game.moves.length : 0;
  const turnText = !game
    ? ''
    : game.result
    ? ''
    : isHumanTurn
    ? 'Din tur'
    : 'Botten tenker …';

  // Brett for valgt format
  const boardArea =
    game && game.config.fmt === '5x5' && game.s5 ? (
      <div className="space-y-3">
        <Board5x5
          board={game.s5.board}
          orientation={humanSide === 'w' ? 1 : -1}
          selectedSquare={sel5}
          legalTargets={targets5}
          lastMove={game.last5}
          checkSquare={checkSquare5}
          onSquareClick={handleClick5}
          disabled={!isHumanTurn || promo5 !== null}
        />
        {promo5 && (
          <div className="rounded-xl bg-slate-950/80 border border-slate-700 p-3 space-y-2 max-w-[420px] mx-auto">
            <div className="text-xs font-bold text-white">Velg bondeforvandling:</div>
            <div className="grid grid-cols-2 gap-2">
              {promo5.map((m) => (
                <button
                  key={m.promotion}
                  type="button"
                  onClick={() => applyHuman5(m)}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm text-slate-100 cursor-pointer"
                >
                  {PROMO_LABEL[m.promotion] ?? 'Brikke'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPromo5(null)}
              className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Avbryt trekk
            </button>
          </div>
        )}
      </div>
    ) : game ? (
      <div>
        <Chessboard
          board={board8}
          turn={game.turn}
          selectedSquare={sel8}
          legalMoves={targets8}
          legalCaptures={captures8}
          lastMove={game.last8}
          checkSquare={checkSquare8}
          isBotThinking={isBotTurn}
          onSquareClick={handleClick8}
          orientation={humanSide}
        />
        <PromotionModal
          pendingPromotion={promo8}
          onSelectPiece={(pt) => {
            if (promo8) applyHuman8(promo8.from as Square, promo8.to as Square, pt);
          }}
          onCancel={() => setPromo8(null)}
        />
      </div>
    ) : null;

  const boardLabel = (f: Fmt) => (f === '5x5' ? '5×5' : '8×8 (vanlig sjakkbrett)');

  return (
    <div className="space-y-5">
      {/* Konfigurasjon */}
      <section className="rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5 space-y-5">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">Oppsett</h2>

        {running && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 text-sm text-amber-100">
            <span>Et parti pågår, så oppsettet er låst. Avslutt partiet for å velge brett, bot eller farge på nytt.</span>
            <button
              type="button"
              onClick={backToSetup}
              className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Avslutt parti og endre oppsett
            </button>
          </div>
        )}

        {participants.length === 0 && (
          <p className="text-sm text-slate-400">Ingen botter er lastet ennå.</p>
        )}

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Brett</div>
          <div className="flex flex-wrap gap-2">
            <Chip active={fmt === '5x5'} disabled={running} onClick={() => setFmt('5x5')}>
              5×5
            </Chip>
            <Chip active={fmt === '8x8'} disabled={running} onClick={() => setFmt('8x8')}>
              8×8 (vanlig sjakkbrett)
            </Chip>
            <Chip active={false} disabled title="Kommer senere">
              6×6 (kommer senere)
            </Chip>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="text-xs text-slate-400 font-semibold">Bot</div>
            <BotListFilterBar
              counts={countByBrain(boardList)}
              selected={brainSel}
              onToggle={toggleBrain}
              onClear={clearBrain}
              board={fmt}
              disabled={running}
            />
            {available.length === 0 ? (
              <p className="text-sm text-slate-400">Ingen botter passer filteret</p>
            ) : (
              <select
                value={bot?.key ?? ''}
                disabled={running}
                onChange={(e) => setBotPick(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
              >
                {available.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {is5 ? (
            <div className="space-y-2">
              <label htmlFor="hvb-ply" className="block text-xs text-slate-400 font-semibold">
                Ply
              </label>
              <input
                id="hvb-ply"
                type="number"
                inputMode="numeric"
                min={PLY_MIN}
                max={PLY_MAX}
                step={1}
                value={plyText}
                disabled={running}
                onChange={(e) => setPlyText(e.target.value)}
                onBlur={() => setPlyText(String(plyValue))}
                className="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
              />
              <p className="text-[11px] text-slate-500">
                Antall halvtrekk boten ser frem. 1 = bare eget trekk, 2 = også ett svar fra deg, 3 = også ditt nest trekk osv. Høyere ply gir sterkere spill, men boten bruker lengre tid.
              </p>
              {depthNote && <p className="text-[11px] text-slate-500">{depthNote}</p>}
              <label htmlFor="hvb-think" className="block text-xs text-slate-400 font-semibold">
                Tenketid maks (sekunder)
              </label>
              <input
                id="hvb-think"
                type="number"
                inputMode="numeric"
                min={THINK_MIN_SEC}
                max={THINK_MAX_SEC}
                step={1}
                value={thinkText}
                disabled={running}
                onChange={(e) => setThinkText(e.target.value)}
                onBlur={() => setThinkText(String(thinkSec))}
                className="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-slate-100 disabled:opacity-50"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-xs text-slate-400 font-semibold">Ply (1 = D0, 2 = D1)</div>
              <div className="flex flex-wrap gap-2">
                <Chip active={depthFilter === 0} disabled={running} onClick={() => chooseDepth(0)}>
                  {`D0 (${depthCounts.D0})`}
                </Chip>
                <Chip
                  active={depthFilter === 1}
                  disabled={running || depthCounts.D1 === 0}
                  title={depthCounts.D1 === 0 ? 'Ingen botter på dette brettet kan spille D1' : undefined}
                  onClick={() => chooseDepth(1)}
                >
                  {`D1 (${depthCounts.D1})`}
                </Chip>
              </div>
              <p className="text-[11px] text-slate-500">8×8 støtter foreløpig bare 1 og 2 ply.</p>
              {depthNote && <p className="text-[11px] text-slate-500">{depthNote}</p>}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs text-slate-400 font-semibold">Min farge</div>
          <div className="flex flex-wrap gap-2">
            <Chip active={colorPick === 'w'} disabled={running} onClick={() => setColorPick('w')}>
              Hvit
            </Chip>
            <Chip active={colorPick === 'b'} disabled={running} onClick={() => setColorPick('b')}>
              Svart
            </Chip>
            <Chip
              active={colorPick === 'random'}
              disabled={running}
              onClick={() => setColorPick('random')}
            >
              Tilfeldig
            </Chip>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showEval}
            disabled={running}
            onChange={(e) => setShowEval(e.target.checked)}
            className="accent-amber-400"
          />
          Vis bottens vurderinger
        </label>

        <div>
          <button
            type="button"
            onClick={startFromForm}
            disabled={running || !bot}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Start parti
          </button>
        </div>
      </section>

      {/* Parti */}
      {game && (
        <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-5 rounded-2xl bg-slate-900 border border-slate-800 p-4 sm:p-5">
          <div className="min-w-0">{boardArea}</div>

          <aside className="space-y-4 min-w-0">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-white">
                {`Du spiller ${game.config.humanSide === 'w' ? 'hvit' : 'svart'} mot ${game.config.botLabel}${game.config.fmt === '5x5' ? ` · ${game.config.ply} ply` : `-D${game.config.botDepth}`} · ${boardLabel(game.config.fmt)}`}
              </div>
              <div className={`text-base font-bold ${isHumanTurn ? 'text-amber-300' : 'text-slate-300'}`}>
                {turnText}
              </div>
              <div className="text-xs font-mono text-slate-400">
                {`Halvtrekk: ${plyCount} / ${cap}`}
              </div>
              {game.config.fmt === '5x5' && game.botNote && (
                <div className="text-xs text-slate-400">{game.botNote}</div>
              )}
            </div>

            {game.result && (
              <div className="rounded-xl bg-slate-950/70 border border-amber-400/40 p-3 space-y-1">
                <div className="text-lg font-bold text-white">{RESULT_HEAD[game.result.outcome]}</div>
                <div className="text-sm text-slate-300">{game.result.reason}</div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {running && (
                <button
                  type="button"
                  onClick={giveUp}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  Gi opp
                </button>
              )}
              <button
                type="button"
                onClick={newGameSameSetup}
                className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Nytt parti
              </button>
              <button
                type="button"
                onClick={backToSetup}
                className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Endre oppsett
              </button>
            </div>

            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Trekk
              </div>
              {game.moves.length === 0 ? (
                <p className="text-xs text-slate-500">Ingen trekk ennå.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto font-mono text-xs text-slate-200 flex flex-wrap gap-x-3 gap-y-1">
                  {game.moves.map((mv, i) => (
                    <span key={i}>
                      <span className="text-slate-500">{i + 1}.</span> {mv}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {game.config.showEval && (
              <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Bottens 5 beste vurderinger etter siste trekk
                </div>
                {game.botEvals.length === 0 ? (
                  <p className="text-xs text-slate-500">Botten har ikke spilt ennå.</p>
                ) : (
                  <ol className="space-y-1 font-mono text-xs text-slate-200">
                    {game.botEvals.map((ev, i) => (
                      <li key={`${ev.uci}-${i}`} className="flex justify-between gap-2">
                        <span>
                          {i + 1}. {ev.uci}
                          {ev.isTerminal ? ' (slutt)' : ''}
                        </span>
                        <span className="text-slate-400">{ev.score.toFixed(3)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            <p className="text-[11px] text-slate-500">
              Partiet lagres ikke, endrer ingen rating og lærer ikke botten noe.
            </p>
          </aside>
        </section>
      )}
    </div>
  );
};
