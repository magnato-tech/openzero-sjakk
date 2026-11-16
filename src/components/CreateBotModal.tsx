import React, { useState } from 'react';
import { BotProfile, BotColorVariant, DEFAULT_BOT } from '../types/bot';
import { BotAvatar } from './BotAvatar';
import { X, Sparkles, AlertCircle, Copy, Plus } from 'lucide-react';

interface CreateBotModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveBot: (newBot: BotProfile) => void;
  existingBots: BotProfile[];
}

const COLOR_OPTIONS: { id: BotColorVariant; name: string; bg: string; ring: string }[] = [
  { id: 'sky', name: 'Himmelblå', bg: 'bg-sky-500', ring: 'ring-sky-400' },
  { id: 'amber', name: 'Gylden', bg: 'bg-amber-500', ring: 'ring-amber-400' },
  { id: 'emerald', name: 'Smaragd', bg: 'bg-emerald-500', ring: 'ring-emerald-400' },
  { id: 'purple', name: 'Lilla', bg: 'bg-purple-500', ring: 'ring-purple-400' },
  { id: 'rose', name: 'Rosa/Rød', bg: 'bg-rose-500', ring: 'ring-rose-400' },
  { id: 'indigo', name: 'Indigo', bg: 'bg-indigo-500', ring: 'ring-indigo-400' },
];

export const CreateBotModal: React.FC<CreateBotModalProps> = ({
  isOpen,
  onClose,
  onSaveBot,
  existingBots,
}) => {
  const [creationMode, setCreationMode] = useState<'scratch' | 'copy'>('scratch');
  const [sourceBotId, setSourceBotId] = useState<string>(DEFAULT_BOT.id);
  const [name, setName] = useState('');
  const [color, setColor] = useState<BotColorVariant>('amber');
  const [personality, setPersonality] = useState('Nysgjerrig og lærevillig');
  const [description, setDescription] = useState('En personlig sjakkbot opprettet for eksperimentering og læring.');

  if (!isOpen) return null;

  const handleSelectMode = (mode: 'scratch' | 'copy') => {
    setCreationMode(mode);
    if (mode === 'copy') {
      const source = existingBots.find((b) => b.id === sourceBotId) || DEFAULT_BOT;
      setName(`${source.name} (Kopi)`);
      setColor(source.avatarColor === 'sky' ? 'amber' : 'sky');
      setPersonality(`Klonet fra ${source.name} med identisk oppførsel`);
      setDescription(`Kopi av ${source.name}. Kjører samme regelbaserte trekklogikk inntil selvlæring er klar.`);
    } else {
      setName('');
      setColor('emerald');
      setPersonality('Leken og modig');
      setDescription('Ny sjakkbot bygget fra bunnen av.');
    }
  };

  const handleSourceBotChange = (botId: string) => {
    setSourceBotId(botId);
    const source = existingBots.find((b) => b.id === botId) || DEFAULT_BOT;
    setName(`${source.name} (Kopi)`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = name.trim() || (creationMode === 'copy' ? 'Kopiert Bot' : 'Ny Bot');
    const newBot: BotProfile = {
      id: `bot-${Date.now()}`,
      name: finalName,
      version: creationMode === 'copy' ? 'v0.1-kopi' : 'v0.1-ny',
      avatarColor: color,
      personality: personality.trim() || 'Vennlig treningspartner',
      description: description.trim() || 'OpenZero tilpasset bot.',
      status: 'Tilfeldige lovlige trekk',
      learningStatus: 'Selvlæring ikke aktivert (MVP 0)',
      isBaseBot: false,
      createdAt: new Date().toLocaleDateString('no-NO'),
      copiedFrom: creationMode === 'copy' ? sourceBotId : undefined,
      strategyNotes: 'Planlegg botens strategi her!',
      selectedTactics: ['Utforsk brettet'],
      selfPlayedGames: 0,
      trainingTarget: 100,
    };

    onSaveBot(newBot);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">Opprett ny bot</h2>
              <p className="text-xs text-slate-400">Tilpass din egen OpenZero-sjakkpartner</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Choice: Scratch vs Copy */}
        <div className="mb-5">
          <label className="block text-xs font-semibold text-slate-300 mb-2">Velg utgangspunkt:</label>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleSelectMode('scratch')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                creationMode === 'scratch'
                  ? 'bg-amber-500/10 border-amber-500/50 ring-1 ring-amber-500/40 text-slate-100'
                  : 'bg-slate-800/40 border-slate-800 text-slate-400 hover:bg-slate-800/80'
              }`}
            >
              <div className="flex items-center gap-2">
                <Plus className={`w-4 h-4 ${creationMode === 'scratch' ? 'text-amber-400' : 'text-slate-400'}`} />
                <span className="text-xs font-bold text-slate-200">Ny fra bunnen av</span>
              </div>
              <p className="text-[11px] leading-tight text-slate-400">
                Start med en fersk profil og blanke strategiark.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectMode('copy')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                creationMode === 'copy'
                  ? 'bg-amber-500/10 border-amber-500/50 ring-1 ring-amber-500/40 text-slate-100'
                  : 'bg-slate-800/40 border-slate-800 text-slate-400 hover:bg-slate-800/80'
              }`}
            >
              <div className="flex items-center gap-2">
                <Copy className={`w-4 h-4 ${creationMode === 'copy' ? 'text-amber-400' : 'text-slate-400'}`} />
                <span className="text-xs font-bold text-slate-200">Kopier eksisterende</span>
              </div>
              <p className="text-[11px] leading-tight text-slate-400">
                Klon oppsettet fra Zero v0.1 eller en annen bot.
              </p>
            </button>
          </div>
        </div>

        {/* Source bot selector if copy mode */}
        {creationMode === 'copy' && (
          <div className="mb-4">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Kildebot å kopiere:</label>
            <select
              value={sourceBotId}
              onChange={(e) => handleSourceBotChange(e.target.value)}
              className="w-full bg-slate-800/90 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              {existingBots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name} ({bot.version})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Prototype Disclaimer Banner */}
        <div className="mb-5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-200/90 leading-relaxed">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-[11px]">
            <strong className="text-amber-300 font-semibold">Visuell prototype (MVP 0):</strong> Alle botter
            bruker samme regelmotor med tilfeldige lovlige trekk. Ingen nevrale modellvekter kopieres eller
            lagres i denne versjonen.
          </div>
        </div>

        {/* Form Inputs */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Botens navn</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="f.eks. Lyn-Zero, Min Sjakkvenn..."
              maxLength={24}
              className="w-full bg-slate-800/90 border border-slate-700 text-slate-100 text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Robot-farge</label>
            <div className="flex items-center gap-3">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setColor(c.id)}
                  className={`w-7 h-7 rounded-full ${c.bg} transition-all cursor-pointer ${
                    color === c.id ? `ring-3 ${c.ring} scale-110` : 'opacity-70 hover:opacity-100'
                  }`}
                  title={c.name}
                />
              ))}
              <div className="ml-auto">
                <BotAvatar color={color} className="w-8 h-8" />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Personlighet & spillestil</label>
            <input
              type="text"
              value={personality}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder="f.eks. Angrepsglad, tålmodig, nysgjerrig..."
              maxLength={35}
              className="w-full bg-slate-800/90 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Kort beskrivelse</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Beskriv botens formål eller kjennetegn..."
              maxLength={120}
              className="w-full bg-slate-800/90 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:text-slate-500 resize-none"
            />
          </div>

          {/* Action buttons */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
            >
              Avbryt
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-350 rounded-xl transition-all shadow-md shadow-amber-400/20 cursor-pointer"
            >
              Opprett bot
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
