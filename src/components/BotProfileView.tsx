import React, { useState } from 'react';
import { BotProfile } from '../types/bot';
import { BuilderEmotion } from '../types/customBot';
import { BotAvatar } from './BotAvatar';
import { CustomFigureRenderer } from './character-builder/CustomFigureRenderer';
import { MatchStats } from './Scoreboard';
import { Treningsfremgang } from './Treningsfremgang';
import {
  ArrowLeft,
  Play,
  CheckCircle2,
  AlertCircle,
  Lightbulb,
  Save,
  Check,
  Cpu,
  Trophy,
  Sparkles,
  Smile,
} from 'lucide-react';

interface BotProfileViewProps {
  bot: BotProfile;
  isActiveOpponent: boolean;
  matchStats: MatchStats;
  onSelectAsOpponent: (botId: string) => void;
  onBackToBots: () => void;
  onGoToGame: () => void;
  onUpdateBotNotes: (botId: string, notes: string, tactics: string[]) => void;
  onUpdateTrainingProgress?: (botId: string, selfPlayed: number, target: number) => void;
  onOpenCharacterBuilder?: (botToEdit: BotProfile) => void;
}

const STRATEGY_CARD_OPTIONS = [
  { id: 'center', label: 'Kontroller sentrum (e4/d4)', desc: 'Plasser bønder og offiserer i midten av brettet.' },
  { id: 'castle', label: 'Tidlig rokade', desc: 'Få kongen i trygghet og tårnet raskt i spill.' },
  { id: 'protect_queen', label: 'Vokt dronningen', desc: 'Dronningen er spillets sterkeste brikke (9 poeng).' },
  { id: 'develop_pieces', label: 'Utvikle lette offiserer', desc: 'Få springere og løpere i aksjon før du angriper.' },
  { id: 'watch_threats', label: 'Se motstanderens trusler', desc: 'Sjekk alltid om motstanderen truer kongen eller brikkene dine.' },
];

export const BotProfileView: React.FC<BotProfileViewProps> = ({
  bot,
  isActiveOpponent,
  matchStats,
  onSelectAsOpponent,
  onBackToBots,
  onGoToGame,
  onUpdateBotNotes,
  onUpdateTrainingProgress,
  onOpenCharacterBuilder,
}) => {
  const [notes, setNotes] = useState(bot.strategyNotes || '');
  const [selectedTactics, setSelectedTactics] = useState<string[]>(bot.selectedTactics || []);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [profileEmotion, setProfileEmotion] = useState<BuilderEmotion>('glad');

  // Training progress state
  const selfPlayedGames = bot.selfPlayedGames ?? 0;
  const trainingTarget = bot.trainingTarget && bot.trainingTarget > 0 ? bot.trainingTarget : 100;

  const toggleTactic = (id: string) => {
    const next = selectedTactics.includes(id)
      ? selectedTactics.filter((t) => t !== id)
      : [...selectedTactics, id];
    setSelectedTactics(next);
  };

  const handleSavePlan = () => {
    onUpdateBotNotes(bot.id, notes, selectedTactics);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2200);
  };

  const handlePlayNow = () => {
    onSelectAsOpponent(bot.id);
    onGoToGame();
  };

  // Training progress handlers
  const handleSetTarget = (newTarget: number) => {
    if (newTarget <= 0) return;
    onUpdateTrainingProgress?.(bot.id, selfPlayedGames, newTarget);
  };

  const handleAddSelfPlay = (amount: number) => {
    const next = Math.max(0, selfPlayedGames + amount);
    onUpdateTrainingProgress?.(bot.id, next, trainingTarget);
  };

  const handleResetSelfPlay = () => {
    onUpdateTrainingProgress?.(bot.id, 0, trainingTarget);
  };

  return (
    <div className="max-w-4xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Top Navigation Bar */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToBots}
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Tilbake til Mine botter</span>
        </button>

        <button
          type="button"
          onClick={onGoToGame}
          className="text-xs text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
        >
          Gå til sjakkbrettet →
        </button>
      </div>

      {/* Main Bot Hero Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 sm:gap-5">
            <BotAvatar
              color={bot.avatarColor}
              customFigure={bot.customFigure}
              className="w-16 h-16 sm:w-20 sm:h-20"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">{bot.name}</h1>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {bot.version}
                </span>
                {bot.isBaseBot && (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                    Standardbot
                  </span>
                )}
                {bot.customFigure && (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span>Egendesignet</span>
                  </span>
                )}
                {isActiveOpponent && (
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30">
                    Valgt motstander
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-300 font-medium mb-1">{bot.personality}</p>
              <p className="text-xs text-slate-400 leading-relaxed max-w-xl">{bot.description}</p>
            </div>
          </div>

          <div className="w-full sm:w-auto flex flex-row sm:flex-col items-center sm:items-end gap-2.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handlePlayNow}
              className="w-full sm:w-auto px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-350 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-400/20 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              <span>{isActiveOpponent ? 'Fortsett partiet' : 'Spill mot denne botten'}</span>
            </button>

            {onOpenCharacterBuilder && (
              <button
                type="button"
                onClick={() => onOpenCharacterBuilder(bot)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                title="Åpne figurbyggeren for å tilpasse utseendet"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{bot.customFigure ? 'Rediger figur' : 'Bygg figur'}</span>
              </button>
            )}

            {!isActiveOpponent && (
              <button
                type="button"
                onClick={() => onSelectAsOpponent(bot.id)}
                className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors cursor-pointer"
              >
                Sett som aktiv motstander
              </button>
            )}
          </div>
        </div>
      </div>

      {/* If Custom Figure: Interactive Large Avatar Showcase & Emotion Tester */}
      {bot.customFigure && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex flex-col items-center sm:items-start text-center sm:text-left">
            <span className="text-[10px] uppercase tracking-wider font-bold text-amber-400 mb-1 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Levende sjakkfigur</span>
            </span>
            <h3 className="text-base font-bold text-white mb-1">{bot.name}s følelser</h3>
            <p className="text-xs text-slate-400 max-w-sm mb-3">
              Denne figuren reagerer med levende uttrykk og animasjoner når dere spiller sjakk sammen!
            </p>
            {/* Emotion Selector Pills */}
            <div className="flex flex-wrap gap-1.5 justify-center sm:justify-start">
              {(
                [
                  { id: 'glad', label: 'Glad', icon: '😄' },
                  { id: 'konsentrert', label: 'Konsentrert', icon: '🤔' },
                  { id: 'overrasket', label: 'Overrasket', icon: '😲' },
                  { id: 'fortvilet', label: 'Fortvilet', icon: '😱' },
                  { id: 'sint', label: 'Morsomt sint', icon: '😤' },
                  { id: 'stolt', label: 'Stolt', icon: '😎' },
                  { id: 'nervos', label: 'Nervøs', icon: '😰' },
                ] as const
              ).map((em) => (
                <button
                  key={em.id}
                  type="button"
                  onClick={() => setProfileEmotion(em.id)}
                  className={`px-2.5 py-1 text-xs rounded-xl border font-medium flex items-center gap-1 transition-all cursor-pointer ${
                    profileEmotion === em.id
                      ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold shadow-sm'
                      : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  <span>{em.icon}</span>
                  <span>{em.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 bg-slate-950/80 rounded-2xl border border-slate-800 shrink-0">
            <CustomFigureRenderer
              config={bot.customFigure}
              emotion={profileEmotion}
              size="lg"
            />
          </div>
        </div>
      )}

      {/* Treningsfremgang-komponent med visuell fremgangsbar, kalkulert prosent og tydelig treningsstatus */}
      <Treningsfremgang
        selfPlayedGames={selfPlayedGames}
        trainingTarget={trainingTarget}
        onSetTarget={handleSetTarget}
        onAddSelfPlay={handleAddSelfPlay}
        onResetSelfPlay={handleResetSelfPlay}
      />

      {/* Grid: Spillhistorikk & Motoregenskaper */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Spillhistorikk */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-slate-200">Spillhistorikk</h3>
          </div>
          <p className="text-xs text-slate-400">
            {bot.isBaseBot
              ? 'Faktiske partier registrert mot denne botten i nettleseren din:'
              : 'Partistatistikk for denne tilpassede botten:'}
          </p>

          <div className="grid grid-cols-4 gap-2 pt-2">
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-center">
              <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-1">Seire</span>
              <span className="text-lg font-bold text-emerald-400 font-mono">
                {bot.isBaseBot ? matchStats.wins : 0}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-center">
              <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-1">Tap</span>
              <span className="text-lg font-bold text-rose-400 font-mono">
                {bot.isBaseBot ? matchStats.losses : 0}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-center">
              <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-1">Remis</span>
              <span className="text-lg font-bold text-amber-400 font-mono">
                {bot.isBaseBot ? matchStats.draws : 0}
              </span>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-center">
              <span className="text-[10px] text-slate-500 uppercase font-semibold block mb-1">Totalt</span>
              <span className="text-lg font-bold text-slate-200 font-mono">
                {bot.isBaseBot ? matchStats.total : 0}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 mt-1">
            {bot.isBaseBot
              ? 'Statistikken oppdateres automatisk etter hvert fullførte parti.'
              : 'Nye partier spilt med denne botten aktiv registreres i totaloversikten.'}
          </p>
        </div>

        {/* Motoregenskaper & Status */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-bold text-slate-200">Funksjoner & motorstatus</h3>
          </div>

          <div className="space-y-2.5 pt-1 text-xs">
            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950/50 border border-slate-800/80">
              <span className="text-slate-300">FIDE lovlige trekk</span>
              <span className="font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Aktiv
              </span>
            </div>

            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950/50 border border-slate-800/80">
              <span className="text-slate-300">Trekkvalg-metode</span>
              <span className="font-semibold text-amber-400">Tilfeldig lovlig</span>
            </div>

            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950/50 border border-slate-800/80">
              <span className="text-slate-300">Selvlærende nevrale nett</span>
              <span className="font-medium text-slate-400">Ikke aktivert (MVP 0)</span>
            </div>

            <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950/50 border border-slate-800/80">
              <span className="text-slate-300">MCTS Monte Carlo-tre</span>
              <span className="font-medium text-slate-400">Planlagt i MVP 1</span>
            </div>
          </div>
        </div>
      </div>

      {/* Prototype: «Planen vår» */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <Lightbulb className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-white">Planen vår</h3>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/10 text-amber-400 border border-amber-400/30">
                  Visuell prototype
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Instruer botten din og lag en felles strategi sammen med den
              </p>
            </div>
          </div>
        </div>

        {/* Prototype disclosure note */}
        <div className="mb-5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-200/90">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-[11px] leading-relaxed">
            <strong className="text-amber-300 font-semibold">Tidlig visningskonsept:</strong> Dette panelet
            viser hvordan barnet og treneren i fremtiden skal kunne veilede botten mot strategiske mål.
            Botten følger foreløpig ikke disse instruksjonene under partier, men du kan lagre notater og
            fokusområder i profilen her.
          </div>
        </div>

        {/* Strategy cards selector */}
        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-300 mb-2.5">
            Hva skal vi fokusere på sammen? (Velg fokusområder):
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {STRATEGY_CARD_OPTIONS.map((card) => {
              const isSelected = selectedTactics.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => toggleTactic(card.id)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-500/50 text-slate-100 ring-1 ring-amber-500/30'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:bg-slate-800/60'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border ${
                      isSelected
                        ? 'bg-amber-400 border-amber-400 text-slate-950'
                        : 'border-slate-700 bg-slate-900 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-200 block mb-0.5">{card.label}</span>
                    <span className="text-[11px] text-slate-400 leading-snug block">{card.desc}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Free-form notes area */}
        <div className="mb-4">
          <label className="block text-xs font-semibold text-slate-300 mb-2">
            Våre instruksjoner og hemmelige knep til {bot.name}:
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Skriv inn hva du vil at botten skal lære seg, f.eks.: 'Hvis motstanderen setter kongen i sjakk, må vi tenke nøye på hvilket felt vi flytter til!'..."
            className="w-full bg-slate-950/80 border border-slate-800 text-slate-100 text-xs rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-slate-500 resize-none leading-relaxed"
          />
        </div>

        {/* Save button with feedback */}
        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] text-slate-400">
            {savedSuccess ? (
              <span className="text-emerald-400 font-semibold flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Planen er lagret i profilen!
              </span>
            ) : (
              'Lagres lokalt i nettleseren din'
            )}
          </span>

          <button
            type="button"
            onClick={handleSavePlan}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-semibold rounded-xl border border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-amber-400" />
            <span>Lagre plan</span>
          </button>
        </div>
      </div>
    </div>
  );
};
