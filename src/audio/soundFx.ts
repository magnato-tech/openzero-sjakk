import { BotEmotion } from '../types/emotion';

export interface MoveSoundContext {
  isCapture?: boolean;
  isCastle?: boolean;
  isPromotion?: boolean;
  isCheck?: boolean;
  isCheckmate?: boolean;
  winner?: 'player' | 'bot' | 'draw';
  san?: string;
  flags?: string;
}

/**
 * Web Audio API synthesizer for chess move sounds and living bot emotions.
 * Zero external audio files, zero network calls, 100% offline & low latency.
 */
class SoundController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private soundEnabled: boolean = true;
  private lastEmotionPlayTime: number = 0;
  private lastPlayedEmotion: BotEmotion | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    const saved = localStorage.getItem('openzero_sound_enabled');
    if (saved !== null) {
      this.soundEnabled = saved === 'true';
    }
  }

  public isEnabled(): boolean {
    return this.soundEnabled;
  }

  public toggleSound(): boolean {
    this.soundEnabled = !this.soundEnabled;
    try {
      localStorage.setItem('openzero_sound_enabled', String(this.soundEnabled));
    } catch {
      // ignore
    }
    return this.soundEnabled;
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    try {
      localStorage.setItem('openzero_sound_enabled', String(enabled));
    } catch {
      // ignore
    }
  }

  /**
   * Lazily initializes and returns the Web Audio context and master gain node.
   */
  private getAudioContext(): { ctx: AudioContext; master: GainNode } | null {
    if (!this.soundEnabled || typeof window === 'undefined') return null;

    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;

        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.35, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }

      if (this.ctx && this.masterGain) {
        return { ctx: this.ctx, master: this.masterGain };
      }
    } catch {
      // Ignore audio initialization error
    }

    return null;
  }

  /**
   * Helper to generate a 0.5s white noise audio buffer for tactile wood impacts & fizzles.
   */
  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const bufferSize = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  // ==========================================
  // 1. CHESS MOVE SOUND EFFECTS
  // ==========================================

  /**
   * Contextual chess move handler that chooses the most fitting sound
   * based on the move's attributes (capture, castle, promotion, check, checkmate).
   */
  public playContextualMove(context: MoveSoundContext): void {
    if (!this.soundEnabled) return;

    if (context.isCheckmate) {
      this.playCheckmate(context.winner || 'player');
      return;
    }

    if (context.isCheck) {
      this.playCheck();
      return;
    }

    if (context.isPromotion) {
      this.playPromotion();
      return;
    }

    if (context.isCastle || (context.san && (context.san.startsWith('O-O') || context.flags?.includes('k') || context.flags?.includes('q')))) {
      this.playCastle();
      return;
    }

    if (context.isCapture || (context.flags && (context.flags.includes('c') || context.flags.includes('e')))) {
      this.playCapture();
      return;
    }

    this.playMove();
  }

  /**
   * Standard piece move sound: Crisp, warm wooden tap on the chessboard.
   */
  public playMove(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      // 1. Tactile wood body tone (smooth descending triangle)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(130, now + 0.065);

      gain.gain.setValueAtTime(0.5, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      osc.connect(gain);
      gain.connect(master);

      osc.start(now);
      osc.stop(now + 0.08);

      // 2. Filtered noise burst for realistic physical piece contact
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(850, now);
      filter.Q.setValueAtTime(2.5, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.3, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(master);

      noise.start(now);
      noise.stop(now + 0.03);
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Capture sound: Satisfying two-phase impact click and thud as piece is removed and replaced.
   */
  public playCapture(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      // Click 1: initial contact with opponent piece
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(520, now);
      osc1.frequency.exponentialRampToValueAtTime(210, now + 0.04);
      gain1.gain.setValueAtTime(0.5, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc1.connect(gain1);
      gain1.connect(master);
      osc1.start(now);
      osc1.stop(now + 0.05);

      // Click 2: heavier stone/wood thud landing on the square
      const t2 = now + 0.028;
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(280, t2);
      osc2.frequency.exponentialRampToValueAtTime(95, t2 + 0.08);
      gain2.gain.setValueAtTime(0.65, t2);
      gain2.gain.exponentialRampToValueAtTime(0.001, t2 + 0.085);
      osc2.connect(gain2);
      gain2.connect(master);
      osc2.start(t2);
      osc2.stop(t2 + 0.09);

      // Subtle noise snap for physical piece clack
      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, t2);
      filter.Q.setValueAtTime(1.8, t2);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.35, t2);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, t2 + 0.035);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(master);
      noise.start(t2);
      noise.stop(t2 + 0.04);
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Castling sound: Distinct dual-piece clack with King sliding then Rook snapping into place.
   */
  public playCastle(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      // King step
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(320, now);
      osc1.frequency.exponentialRampToValueAtTime(160, now + 0.06);
      gain1.gain.setValueAtTime(0.4, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc1.connect(gain1);
      gain1.connect(master);
      osc1.start(now);
      osc1.stop(now + 0.07);

      // Rook step (slightly higher pitch, snappy landing)
      const t2 = now + 0.11;
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(420, t2);
      osc2.frequency.exponentialRampToValueAtTime(190, t2 + 0.065);
      gain2.gain.setValueAtTime(0.5, t2);
      gain2.gain.exponentialRampToValueAtTime(0.001, t2 + 0.07);
      osc2.connect(gain2);
      gain2.connect(master);
      osc2.start(t2);
      osc2.stop(t2 + 0.08);
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Pawn promotion sound: Ascending magical chime arpeggio (C5 -> E5 -> G5 -> C6).
   */
  public playPromotion(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6

      notes.forEach((freq, idx) => {
        const time = now + idx * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, time);

        gain.gain.setValueAtTime(0.3, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.22);

        osc.connect(gain);
        gain.connect(master);

        osc.start(time);
        osc.stop(time + 0.24);
      });
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Check alert: Two-tone urgent chime warning (F5 + A5).
   */
  public playCheck(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const chord = [698.46, 880.0]; // F5, A5

      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

        osc.connect(gain);
        gain.connect(master);

        osc.start(now);
        osc.stop(now + 0.3);
      });
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Undo move sound: Gentle rewind / piece lifting off square.
   */
  public playUndo(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.09);

      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      osc.connect(gain);
      gain.connect(master);

      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Audio error suppressed
    }
  }

  // ==========================================
  // 2. CHECKMATE & GAME OVER SOUNDS
  // ==========================================

  /**
   * Contextual checkmate and game-over sound synthesizer.
   * - 'player': Triumphant victory fanfare with royal chord progression and sparkles
   * - 'bot': Comical robot defeat wobble with descending minor cadence
   * - 'draw': Balanced peaceful two-tone resolution
   */
  public playCheckmate(winner: 'player' | 'bot' | 'draw' = 'player'): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      if (winner === 'player') {
        // Triumphant victory fanfare for player
        const notes = [
          { f: 261.63, t: 0.0, dur: 0.14 }, // C4
          { f: 329.63, t: 0.11, dur: 0.14 }, // E4
          { f: 392.0, t: 0.22, dur: 0.14 }, // G4
          { f: 523.25, t: 0.33, dur: 0.38 }, // C5
          { f: 659.25, t: 0.52, dur: 0.22 }, // E5
          { f: 783.99, t: 0.72, dur: 0.55 }, // G5 (finale)
        ];

        notes.forEach(({ f, t, dur }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const noteTime = now + t;

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, noteTime);

          gain.gain.setValueAtTime(0.35, noteTime);
          gain.gain.exponentialRampToValueAtTime(0.001, noteTime + dur);

          osc.connect(gain);
          gain.connect(master);

          osc.start(noteTime);
          osc.stop(noteTime + dur + 0.02);
        });

        // Add a sparkling shimmer at the end
        [1046.5, 1318.5, 1567.98].forEach((freq, idx) => {
          const chimeTime = now + 0.78 + idx * 0.08;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, chimeTime);

          gain.gain.setValueAtTime(0.2, chimeTime);
          gain.gain.exponentialRampToValueAtTime(0.001, chimeTime + 0.28);

          osc.connect(gain);
          gain.connect(master);

          osc.start(chimeTime);
          osc.stop(chimeTime + 0.3);
        });
      } else if (winner === 'bot') {
        // Dramatic minor defeat cadence with robot wobble
        const notes = [
          { f: 329.63, t: 0.0, dur: 0.2 }, // E4
          { f: 293.66, t: 0.18, dur: 0.2 }, // D4
          { f: 261.63, t: 0.36, dur: 0.24 }, // C4
          { f: 196.0, t: 0.58, dur: 0.45 }, // G3
        ];

        notes.forEach(({ f, t, dur }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const noteTime = now + t;

          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(f, noteTime);

          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(600, noteTime);

          gain.gain.setValueAtTime(0.25, noteTime);
          gain.gain.exponentialRampToValueAtTime(0.001, noteTime + dur);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(master);

          osc.start(noteTime);
          osc.stop(noteTime + dur + 0.02);
        });

        // Final cartoonish slide
        const slideTime = now + 0.85;
        const slideOsc = ctx.createOscillator();
        const slideGain = ctx.createGain();
        slideOsc.type = 'sine';
        slideOsc.frequency.setValueAtTime(196, slideTime);
        slideOsc.frequency.exponentialRampToValueAtTime(65, slideTime + 0.35);

        slideGain.gain.setValueAtTime(0.25, slideTime);
        slideGain.gain.exponentialRampToValueAtTime(0.001, slideTime + 0.36);

        slideOsc.connect(slideGain);
        slideGain.connect(master);
        slideOsc.start(slideTime);
        slideOsc.stop(slideTime + 0.38);
      } else {
        // Peaceful draw chord
        [293.66, 392.0, 440.0].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);

          gain.gain.setValueAtTime(0.22, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

          osc.connect(gain);
          gain.connect(master);

          osc.start(now);
          osc.stop(now + 0.6);
        });
      }
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Backwards-compatible alias for game over sound.
   */
  public playGameOver(won: boolean): void {
    this.playCheckmate(won ? 'player' : 'bot');
  }

  // ==========================================
  // 3. LIVING BOT EMOTION SOUND CUES
  // ==========================================

  /**
   * Plays unique, delightful synthesized audio cues matching the bot's emotions.
   * Debounced so rapid triggers or animations don't cause audio clipping or spam.
   */
  public playEmotionSound(emotion: BotEmotion, force: boolean = false): void {
    if (!this.soundEnabled) return;

    const nowMs = Date.now();
    // Prevent spam if the exact same emotion just played within 350ms
    if (!force && this.lastPlayedEmotion === emotion && nowMs - this.lastEmotionPlayTime < 350) {
      return;
    }

    this.lastEmotionPlayTime = nowMs;
    this.lastPlayedEmotion = emotion;

    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      switch (emotion) {
        case 'thinking': {
          // Subtle warm dual processing blip (digital calculation)
          [0, 0.08].forEach((offset, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const time = now + offset;

            osc.type = 'sine';
            osc.frequency.setValueAtTime(idx === 0 ? 540 : 660, time);

            gain.gain.setValueAtTime(0.12, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + 0.07);

            osc.connect(gain);
            gain.connect(master);

            osc.start(time);
            osc.stop(time + 0.08);
          });
          break;
        }

        case 'surprised': {
          // High-pitched cute curious upward question chirp ("Ooh?!")
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(320, now);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.16);

          gain.gain.setValueAtTime(0.24, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

          osc.connect(gain);
          gain.connect(master);

          osc.start(now);
          osc.stop(now + 0.24);
          break;
        }

        case 'despair': {
          // Comical sad robot "womp-womp" descending slides
          [0, 0.18].forEach((offset, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const time = now + offset;

            osc.type = 'sawtooth';
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(500, time);

            const startF = idx === 0 ? 380 : 310;
            const endF = idx === 0 ? 240 : 180;

            osc.frequency.setValueAtTime(startF, time);
            osc.frequency.linearRampToValueAtTime(endF, time + 0.15);

            gain.gain.setValueAtTime(0.25, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + 0.17);

            osc.connect(filter);
            filter.connect(gain);
            gain.connect(master);

            osc.start(time);
            osc.stop(time + 0.19);
          });
          break;
        }

        case 'proud': {
          // Cheerful upbeat double fanfare chirp ("Ta-da / Boop-beep!")
          const notes = [
            { f: 523.25, t: 0, dur: 0.09 }, // C5
            { f: 783.99, t: 0.1, dur: 0.18 }, // G5
          ];

          notes.forEach(({ f, t, dur }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const time = now + t;

            osc.type = 'triangle';
            osc.frequency.setValueAtTime(f, time);

            gain.gain.setValueAtTime(0.28, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

            osc.connect(gain);
            gain.connect(master);

            osc.start(time);
            osc.stop(time + dur + 0.02);
          });
          break;
        }

        case 'worried': {
          // Uneasy, wavering frequency modulation tone
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(320, now);
          osc.frequency.linearRampToValueAtTime(290, now + 0.08);
          osc.frequency.linearRampToValueAtTime(330, now + 0.16);
          osc.frequency.linearRampToValueAtTime(280, now + 0.28);

          gain.gain.setValueAtTime(0.2, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

          osc.connect(gain);
          gain.connect(master);

          osc.start(now);
          osc.stop(now + 0.34);
          break;
        }

        case 'check': {
          // Urgent rhythmic robot radar pings
          [0, 0.12].forEach((offset) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const time = now + offset;

            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, time);
            osc.frequency.exponentialRampToValueAtTime(440, time + 0.09);

            gain.gain.setValueAtTime(0.3, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);

            osc.connect(gain);
            gain.connect(master);

            osc.start(time);
            osc.stop(time + 0.11);
          });
          break;
        }

        case 'checkmate_loss': {
          // Spectacular comical robot breakdown: dizzy warble + fizzle spark + low pop!
          const warbleOsc = ctx.createOscillator();
          const warbleGain = ctx.createGain();
          warbleOsc.type = 'triangle';
          warbleOsc.frequency.setValueAtTime(700, now);
          warbleOsc.frequency.exponentialRampToValueAtTime(220, now + 0.25);

          warbleGain.gain.setValueAtTime(0.3, now);
          warbleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

          warbleOsc.connect(warbleGain);
          warbleGain.connect(master);
          warbleOsc.start(now);
          warbleOsc.stop(now + 0.3);

          // Fizzle spark noise
          const sparkTime = now + 0.15;
          const noise = ctx.createBufferSource();
          noise.buffer = this.getNoiseBuffer(ctx);
          const filter = ctx.createBiquadFilter();
          filter.type = 'bandpass';
          filter.frequency.setValueAtTime(2200, sparkTime);
          filter.Q.setValueAtTime(3.0, sparkTime);

          const noiseGain = ctx.createGain();
          noiseGain.gain.setValueAtTime(0.3, sparkTime);
          noiseGain.gain.exponentialRampToValueAtTime(0.001, sparkTime + 0.18);

          noise.connect(filter);
          filter.connect(noiseGain);
          noiseGain.connect(master);

          noise.start(sparkTime);
          noise.stop(sparkTime + 0.2);

          // Low final comical "dink"
          const popTime = now + 0.35;
          const popOsc = ctx.createOscillator();
          const popGain = ctx.createGain();
          popOsc.type = 'sine';
          popOsc.frequency.setValueAtTime(140, popTime);
          popOsc.frequency.exponentialRampToValueAtTime(70, popTime + 0.1);
          popGain.gain.setValueAtTime(0.35, popTime);
          popGain.gain.exponentialRampToValueAtTime(0.001, popTime + 0.12);
          popOsc.connect(popGain);
          popGain.connect(master);
          popOsc.start(popTime);
          popOsc.stop(popTime + 0.13);
          break;
        }

        case 'checkmate_win': {
          // Cheerful robot victory arpeggio
          const notes = [440, 554.37, 659.25, 880];
          notes.forEach((freq, idx) => {
            const time = now + idx * 0.08;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, time);

            gain.gain.setValueAtTime(0.26, time);
            gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

            osc.connect(gain);
            gain.connect(master);

            osc.start(time);
            osc.stop(time + 0.2);
          });
          break;
        }

        case 'draw': {
          // Soft harmonic two-tone peaceful chime
          [392, 493.88].forEach((freq) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);

            gain.gain.setValueAtTime(0.18, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

            osc.connect(gain);
            gain.connect(master);

            osc.start(now);
            osc.stop(now + 0.32);
          });
          break;
        }

        case 'neutral':
        default: {
          // Calm, subtle acknowledgement blip
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(440, now);

          gain.gain.setValueAtTime(0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

          osc.connect(gain);
          gain.connect(master);

          osc.start(now);
          osc.stop(now + 0.12);
          break;
        }
      }
    } catch {
      // Audio error suppressed
    }
  }

  // ==========================================
  // 4. PUZZLE LEVEL CELEBRATION & TRANSITION SOUNDS
  // ==========================================

  /**
   * Celebratory fanfare when a puzzle level is finished:
   * Confetti pop + classic victory fanfare ("ta-da-da-DAA!") + harmonic chord + glitter sparkles.
   */
  public playLevelPassedCelebration(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      // 1. Soft tactile confetti pop
      const popOsc = ctx.createOscillator();
      const popGain = ctx.createGain();
      popOsc.type = 'sine';
      popOsc.frequency.setValueAtTime(240, now);
      popOsc.frequency.exponentialRampToValueAtTime(95, now + 0.065);
      popGain.gain.setValueAtTime(0.24, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      popOsc.connect(popGain);
      popGain.connect(master);
      popOsc.start(now);
      popOsc.stop(now + 0.075);

      const noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer(ctx);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, now);
      filter.Q.setValueAtTime(2.2, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.16, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(master);
      noise.start(now);
      noise.stop(now + 0.055);

      // 2. Cheerful little fanfare ("Ta-da-da-DAAA!")
      const fanfareNotes = [
        { freq: 523.25, delay: 0.04, dur: 0.11, vol: 0.24 }, // C5
        { freq: 523.25, delay: 0.16, dur: 0.11, vol: 0.24 }, // C5
        { freq: 523.25, delay: 0.28, dur: 0.11, vol: 0.25 }, // C5
        { freq: 659.25, delay: 0.4, dur: 0.22, vol: 0.28 }, // E5
        { freq: 587.33, delay: 0.64, dur: 0.16, vol: 0.25 }, // D5
        { freq: 783.99, delay: 0.82, dur: 0.62, vol: 0.32 }, // G5 (finale!)
      ];

      fanfareNotes.forEach(({ freq, delay, dur, vol }) => {
        const t = now + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(vol, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + dur + 0.02);
      });

      // Warm major chord backing on the finale note (C5 + E5 + C6 at 0.82s)
      [523.25, 659.25, 1046.5].forEach((freq) => {
        const t = now + 0.82;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.6);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + 0.62);
      });

      // 3. Delicate high-frequency glitter shimmer matching the visual star bursts
      const sparkles = [1567.98, 2093.0, 2637.02, 3135.96]; // G6, C7, E7, G7
      sparkles.forEach((freq, idx) => {
        const t = now + 0.92 + idx * 0.08;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.1, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + 0.24);
      });
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Subtle, pleasant 3-note chime when a regular theme round on a level is completed.
   */
  public playRoundCompleted(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const notes = [
        { freq: 523.25, delay: 0.0, dur: 0.2 }, // C5
        { freq: 659.25, delay: 0.08, dur: 0.22 }, // E5
        { freq: 783.99, delay: 0.16, dur: 0.35 }, // G5
      ];

      notes.forEach(({ freq, delay, dur }) => {
        const t = now + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.18, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + dur + 0.02);
      });
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Gentle harmonic swell when the Next Level Info Box slides into view.
   */
  public playNextLevelInfoReveal(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const chord = [
        { freq: 392.0, delay: 0.0, dur: 0.26 }, // G4
        { freq: 587.33, delay: 0.06, dur: 0.32 }, // D5
        { freq: 783.99, delay: 0.12, dur: 0.38 }, // G5
      ];

      chord.forEach(({ freq, delay, dur }) => {
        const t = now + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + dur + 0.02);
      });
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Subtle acoustic crystal tick for the 3 -> 2 -> 1 -> 0 countdown before the next level starts.
   * When secondsRemaining === 0, plays a gentle uplifting launch chime.
   */
  public playCountdownTick(secondsRemaining: number): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;

      if (secondsRemaining <= 0) {
        // Uplifting two-note launch chime when the new level starts (G5 -> C6)
        [783.99, 1046.5].forEach((freq, idx) => {
          const t = now + idx * 0.065;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);

          gain.gain.setValueAtTime(0.18, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

          osc.connect(gain);
          gain.connect(master);

          osc.start(t);
          osc.stop(t + 0.26);
        });
        return;
      }

      // Soft pitched tick (slightly ascending as countdown approaches 1)
      const pitchMap: Record<number, number> = {
        3: 587.33, // D5
        2: 659.25, // E5
        1: 783.99, // G5
      };
      const freq = pitchMap[secondsRemaining] || 659.25;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      osc.connect(gain);
      gain.connect(master);

      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Audio error suppressed
    }
  }

  /**
   * Sparkling medal/badge unlock sound when a user achieves >= 25 solved puzzles
   * before time runs out on a theme or level final test.
   */
  public playBadgeUnlocked(): void {
    const audio = this.getAudioContext();
    if (!audio) return;
    const { ctx, master } = audio;

    try {
      const now = ctx.currentTime;
      const notes = [
        { freq: 587.33, delay: 0.0, dur: 0.14 }, // D5
        { freq: 739.99, delay: 0.08, dur: 0.16 }, // F#5
        { freq: 880.0, delay: 0.16, dur: 0.18 }, // A5
        { freq: 1174.66, delay: 0.25, dur: 0.45 }, // D6
      ];

      notes.forEach(({ freq, delay, dur }) => {
        const t = now + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

        osc.connect(gain);
        gain.connect(master);

        osc.start(t);
        osc.stop(t + dur + 0.02);
      });
    } catch {
      // Audio error suppressed
    }
  }
}

export const soundEffects = new SoundController();

