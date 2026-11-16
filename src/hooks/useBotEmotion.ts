import { useState, useEffect, useRef, useCallback } from 'react';
import { BotEmotion, BotEmotionData } from '../types/emotion';
import { ChessMoveRecord, GameStatus, PieceColor, PieceType } from '../types/chess';
import { soundEffects } from '../audio/soundFx';

interface UseBotEmotionProps {
  gameStatus: GameStatus;
  turn: PieceColor;
  isBotThinking: boolean;
  moveHistory: ChessMoveRecord[];
  materialDifference: number; // positive = White leads, negative = Black leads
  capturedWhite: PieceType[]; // Pieces taken by White (from Black bot)
  capturedBlack: PieceType[]; // Pieces taken by Black bot (from White)
  botName?: string;
}

const EMOTION_METADATA: Record<BotEmotion, { label: string; speech: (name: string) => string; badgeClass: string }> = {
  neutral: {
    label: 'Rolig og observant',
    speech: (name) => `${name} følger nøye med på brettet.`,
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
  },
  thinking: {
    label: 'Tenker dypt',
    speech: () => 'Hmm... la meg beregne alle lovlige muligheter!',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40 animate-pulse',
  },
  surprised: {
    label: 'Overrasket',
    speech: () => 'Oi! Den brikken så jeg ikke komme!',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  },
  despair: {
    label: 'Komisk fortvilet',
    speech: () => 'Nei og nei! Den brikken var jo så verdifull! 😱',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/50 animate-bounce',
  },
  proud: {
    label: 'Stolt og fornøyd',
    speech: () => 'Haha! Der kapret jeg brikken din, se der ja!',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  },
  worried: {
    label: 'Bekymret',
    speech: () => 'Uff da, her har du visst skaffet deg et solid overtak...',
    badgeClass: 'bg-amber-600/15 text-amber-400 border-amber-600/40',
  },
  check: {
    label: 'Nervøs i sjakk',
    speech: () => 'Hjelp! Kongen min står i sjakk! Må finne en nødutgang!',
    badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/40 animate-pulse',
  },
  checkmate_loss: {
    label: 'Overopphetet av sjakkmatt! 💥',
    speech: (name) => `Gnistrende sikringer! 💥 Sjakk matt?! Wow, for et mestertrekk! Prosessoren til ${name} er helt overopphetet... Gratulerer, sjakkmester! 👑`,
    badgeClass: 'bg-rose-500/25 text-rose-300 border-rose-500/60 animate-pulse',
  },
  checkmate_win: {
    label: 'Seiersdans',
    speech: () => 'Jippi! Sjakkmatt! For et spennende parti!',
    badgeClass: 'bg-amber-400/20 text-amber-300 border-amber-400/50',
  },
  draw: {
    label: 'Fredelig remis',
    speech: () => 'Puh, remis! Vi kjempet likt til siste slutt.',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40',
  },
};

export function useBotEmotion({
  gameStatus,
  turn,
  isBotThinking,
  moveHistory,
  materialDifference,
  botName = 'Zero',
}: UseBotEmotionProps) {
  const [currentEmotion, setCurrentEmotion] = useState<BotEmotion>('neutral');
  const [transientLockUntil, setTransientLockUntil] = useState<number>(0);
  const prevMoveCountRef = useRef<number>(0);
  const isDemoOverrideRef = useRef<boolean>(false);
  const isFirstRenderRef = useRef<boolean>(true);
  const prevEmotionRef = useRef<BotEmotion>('neutral');

  // Trigger transient reaction with duration and sound
  const triggerReaction = useCallback((emotion: BotEmotion, durationMs: number = 3200) => {
    isDemoOverrideRef.current = false;
    setCurrentEmotion(emotion);
    setTransientLockUntil(Date.now() + durationMs);
    soundEffects.playEmotionSound(emotion);
  }, []);

  // Demo / preview trigger for user testing (force audio replay on preview)
  const previewEmotion = useCallback((emotion: BotEmotion, durationMs: number = 4000) => {
    isDemoOverrideRef.current = true;
    setCurrentEmotion(emotion);
    setTransientLockUntil(Date.now() + durationMs);
    soundEffects.playEmotionSound(emotion, true);
  }, []);

  // Trigger sound effect on state transition
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (prevEmotionRef.current !== currentEmotion) {
      soundEffects.playEmotionSound(currentEmotion);
      prevEmotionRef.current = currentEmotion;
    }
  }, [currentEmotion]);

  // React to moves in real-time
  useEffect(() => {
    // If game has ended, persistent game-over reaction
    if (gameStatus.isOver) {
      if (gameStatus.winner === 'w') {
        setCurrentEmotion('checkmate_loss');
      } else if (gameStatus.winner === 'b') {
        setCurrentEmotion('checkmate_win');
      } else {
        setCurrentEmotion('draw');
      }
      return;
    }

    // Check if a new move just landed
    const totalMoves = moveHistory.reduce(
      (sum, r) => sum + (r.white ? 1 : 0) + (r.black ? 1 : 0),
      0
    );

    if (totalMoves > prevMoveCountRef.current && totalMoves > 0) {
      const lastRound = moveHistory[moveHistory.length - 1];
      if (lastRound) {
        // Did Black just move, or did White just move?
        const wasBlackMove = Boolean(lastRound.black && !isBotThinking);
        if (wasBlackMove && lastRound.black) {
          // Bot just moved
          if (lastRound.black.captured) {
            triggerReaction('proud', 3400);
            prevMoveCountRef.current = totalMoves;
            return;
          }
        } else if (lastRound.white) {
          // White just moved
          if (lastRound.white.captured) {
            const cap = lastRound.white.captured;
            if (cap === 'q' || cap === 'r') {
              triggerReaction('despair', 4200); // Big drama for Queen/Rook!
            } else {
              triggerReaction('surprised', 3200);
            }
            prevMoveCountRef.current = totalMoves;
            return;
          }
        }
      }
    }

    prevMoveCountRef.current = totalMoves;

    // Check if transient lock is still active
    const now = Date.now();
    if (now < transientLockUntil) {
      return;
    }

    // Priority 1: Check status
    if (gameStatus.inCheck && turn === 'b') {
      setCurrentEmotion('check');
      return;
    }

    // Priority 2: Thinking
    if (isBotThinking) {
      setCurrentEmotion('thinking');
      return;
    }

    // Priority 3: Material deficit (White is ahead by 3+ points)
    if (materialDifference >= 3) {
      setCurrentEmotion('worried');
      return;
    }

    // Default neutral state
    setCurrentEmotion('neutral');
  }, [
    gameStatus.isOver,
    gameStatus.winner,
    gameStatus.inCheck,
    turn,
    isBotThinking,
    moveHistory,
    materialDifference,
    transientLockUntil,
    triggerReaction,
  ]);

  // Periodic check to release transient lock and fall back to passive state
  useEffect(() => {
    if (transientLockUntil === 0) return;

    const timer = setInterval(() => {
      if (Date.now() >= transientLockUntil) {
        setTransientLockUntil(0);
        isDemoOverrideRef.current = false;
      }
    }, 300);

    return () => clearInterval(timer);
  }, [transientLockUntil]);

  const meta = EMOTION_METADATA[currentEmotion] || EMOTION_METADATA.neutral;

  const emotionData: BotEmotionData = {
    emotion: currentEmotion,
    label: meta.label,
    speechText: meta.speech(botName),
    badgeClass: meta.badgeClass,
  };

  return {
    emotion: currentEmotion,
    emotionData,
    previewEmotion,
    isTransient: Date.now() < transientLockUntil,
  };
}
