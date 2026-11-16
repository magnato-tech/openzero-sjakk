import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  CircleDot,
  Circle,
  Sparkles,
  ShieldCheck,
  Compass,
  Layers,
  Award,
  BookOpen,
} from 'lucide-react';

interface RoadmapModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PhaseItem {
  id: string;
  phaseNum: number;
  title: string;
  tagline: string;
  description: string;
  status: 'completed' | 'in_progress' | 'planned' | 'future';
  statusLabel: string;
  badgeColor: string;
  keyDeliverables: string[];
  gaisClassification: 'Allerede dekket' | 'Må oppdateres' | 'Nytt punkt' | 'Senere fase';
  boundaryNote: string;
}

const ROADMAP_PHASES: PhaseItem[] = [
  {
    id: 'fase-0',
    phaseNum: 0,
    title: 'Fase 0: Sjakkgrunnmur & regelmotor',
    tagline: 'Offisiell FIDE-sjakk med trygge regler',
    description:
      'Fullverdig sjakkbrett, offisielle sjakkregler (rokade, en passant, bondeforvandling, sjakkmatt), trekkhistorikk, materiellbalanse og Zero v0.1 som regelbasert partner.',
    status: 'completed',
    statusLabel: 'Gjennomført og testet',
    badgeColor: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    keyDeliverables: [
      'Offisiell regelmotor (chess.js)',
      'Trekkhistorikk, angre-funksjon & partistatistikk',
      'Zero v0.1 med tilfeldige lovlige trekk (MVP 0)',
    ],
    gaisClassification: 'Allerede dekket',
    boundaryNote: 'Fungerer i nåværende app. Ingen falske påstander om selvlæring i MVP 0.',
  },
  {
    id: 'fase-1',
    phaseNum: 1,
    title: 'Fase 1: Visuell grunnmur & figurbygger',
    tagline: 'Lag din egen sjakkvenn med levende følelser',
    description:
      'Karakterbygger med 5 grunnformer (Fabeldyr, Ville dyr, Kjæledyr, Robot, Menneske), stor animert botfigur ved 3D-brettet, lite humørikon, botvelger i «Mine botter», og tilkobling av 7 følelsesuttrykk til faktiske spillhendelser.',
    status: 'completed',
    statusLabel: 'Implementert & aktiv nå',
    badgeColor: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    keyDeliverables: [
      'Figurbygger med 5 distinkte silhuetter & live SVG-forhåndsvisning',
      'Overrask meg, tilfeldige farger & tilbakestill',
      '7 følelsesuttrykk (glad, konsentrert, overrasket, fortvilet, sint, stolt, nervøs)',
      'Mine botter med lagring i localStorage og mulighet til å redigere figur',
    ],
    gaisClassification: 'Allerede dekket',
    boundaryNote:
      'Frontend og interaksjon. Kosmetikk gir ikke modellvekter. Ingen påstand om at tilpasning øker sjakkstyrke.',
  },
  {
    id: 'fase-2',
    phaseNum: 2,
    title: 'Fase 2: Bevis MVP 0.5-læring',
    tagline: 'Ekte vektoppdateringer fra selvspilte partier',
    description:
      'Bekreft at et enkelt nevralt nettverk faktisk kan motta erfaring fra selvspilte partier, oppdatere vekter og vise målbar forbedring over tid. Benchmarkpartier holdes strengt adskilt fra treningsdata.',
    status: 'planned',
    statusLabel: 'Planlagt neste fase',
    badgeColor: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    keyDeliverables: [
      'Selvspillings-pipeline for generering av treningsposisjoner',
      'Korrekt hvit/svart-perspektiv og verdifunksjon',
      'Ekte vektoppdateringer verifisert med loss- og evalueringsgrafer',
      'Standardisert benchmark mot fast referansemotstander',
    ],
    gaisClassification: 'Må oppdateres',
    boundaryNote:
      'Ikke kall det læring før resultatene og målingene faktisk beviser forbedring. Vis «Ikke målt» ved manglende data.',
  },
  {
    id: 'fase-3',
    phaseNum: 3,
    title: 'Fase 3: Ekte botbibliotek og generasjoner',
    tagline: 'Uforanderlige modeller, forgreninger & historikk',
    description:
      'Mulighet til å klone en bot, opprette nye treningsgrener, gå tilbake til tidligere kontrollpunkter og sammenligne to versjoner side om side med faktiske testpartier.',
    status: 'future',
    statusLabel: 'Senere fase',
    badgeColor: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
    keyDeliverables: [
      'Uforanderlige modellkontrollpunkter (aldri overskrive eldre versjoner)',
      'Adskilt lagring av utseende, modellvekter og treningshistorikk',
      'Sammenligningstest mellom to generasjoner med reelle resultater',
    ],
    gaisClassification: 'Må oppdateres',
    boundaryNote: 'Modellvekter må overleve omstart av nettleseren uten tap av data.',
  },
  {
    id: 'fase-4',
    phaseNum: 4,
    title: 'Fase 4: Sjakkskole, oppgaver og spillvaluta',
    tagline: 'Morsomme utfordringer, omsorg og sjakkmynter',
    description:
      'Barnet løser sjakkoppgaver og taktiske utfordringer for å tjene sjakkmynter. Valuta kan brukes til å åpne treningsøkter, klær, tilbehør og mat/stell som skaper tilknytning.',
    status: 'future',
    statusLabel: 'Senere fase',
    badgeColor: 'text-slate-400 border-slate-700 bg-slate-800/40',
    keyDeliverables: [
      'Daglige og ukentlige sjakkoppgaver for barn',
      'Spillvaluta (sjakkmynter) tjent utelukkende ved innsats og oppgaveløsning',
      'Valgfri mat og stell som påvirker humørtilstand, aldri straffende',
    ],
    gaisClassification: 'Nytt punkt',
    boundaryNote:
      'Spillvaluta, mat og klær må aldri presenteres som kunstig forbedring av AI-nettverkets intelligens.',
  },
  {
    id: 'fase-5',
    phaseNum: 5,
    title: 'Fase 5: Barnet som trener – tekst først',
    tagline: 'Taktiske råd og coaching under partiet',
    description:
      'Barnet kan gi råd («Beskytt dronningen», «Angrip kongen», «Utvikle springeren»). Boten forklarer hva den tenker og tilpasser vurderingen i det aktuelle partiet.',
    status: 'future',
    statusLabel: 'Senere fase',
    badgeColor: 'text-slate-400 border-slate-700 bg-slate-800/40',
    keyDeliverables: [
      '3–5 forståelige coaching-mål tilgjengelige via enkle instruksjoner',
      'Tydelig skille mellom parti-coaching og permanent vektoppdatering',
      'Forklaring fra botten på barnets nivå',
    ],
    gaisClassification: 'Må oppdateres',
    boundaryNote:
      'Råd som påvirker trekkvalg er coaching, ikke automatisk permanent læring før det er testet og innlært.',
  },
  {
    id: 'fase-6',
    phaseNum: 6,
    title: 'Fase 6: Spill mot egen bot & skolemesterskapet',
    tagline: 'Den store testen og veien mot pokalen',
    description:
      'Spill mot din egen trente bot eller eldre versjoner for å oppleve utviklingen. Delta i et strukturert turneringsløp mot skolemesterskapet basert på faktiske sjakkpartier.',
    status: 'future',
    statusLabel: 'Senere fase',
    badgeColor: 'text-slate-400 border-slate-700 bg-slate-800/40',
    keyDeliverables: [
      'Velg mellom aktuell versjon, eldre versjoner eller treningsvarianter',
      'Strukturert skolemesterskap med faktiske sjakkturneringer',
      'Standardiserte benchmark-kamper med begge farger for objektiv måling',
    ],
    gaisClassification: 'Må oppdateres',
    boundaryNote: 'Bare faktiske sjakkresultater teller. Ingen oppdiktede testresultater eller seire.',
  },
  {
    id: 'fase-7',
    phaseNum: 7,
    title: 'Fase 7: Stemme',
    tagline: 'Snakk med din sjakkvenn med naturlig tale',
    description:
      'Talegjenkjenning og talesvar som lar barnet prate med botten under partiet, gi verbale råd og høre bottens morsomme reaksjoner.',
    status: 'future',
    statusLabel: 'Senere fase',
    badgeColor: 'text-slate-500 border-slate-800 bg-slate-800/20',
    keyDeliverables: [
      'Norsk talegjenkjenning av enkle sjakkråd og hilsener',
      'Karakterstemme tilpasset bottens personlighet',
      'Trygt og barnevennlig lydmiljø',
    ],
    gaisClassification: 'Nytt punkt',
    boundaryNote: 'Kommer først etter at tekstbasert coaching og sjakkgrunnlaget er fullt verifisert.',
  },
];

const HONESTY_PRINCIPLES = [
  'Skill alltid mellom visuell prototype og implementert funksjon.',
  'Ikke fabrikker treningspartier, ratinger, seire eller forbedringer.',
  'Vis «Ikke målt» når benchmark ikke er kjørt.',
  'Skill treningsaktivitet, coaching-råd og målte spilleprestasjoner.',
  'Ikke hevde at nettverket lærer av et råd før det gir en reell treningsoppdatering.',
  'Bevar gyldige sjakkregler og lovlige trekk.',
  'Ikke la spillvaluta, mat eller klær bli presentert som forbedret AI-styrke.',
];

export const RoadmapModal: React.FC<RoadmapModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'veikart' | 'klassifisering' | 'prinsipper'>('veikart');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-7 shadow-2xl relative max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4 mb-4 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-amber-400 tracking-wider uppercase flex items-center gap-1.5">
                <Compass className="w-4 h-4" />
                <span>OpenZero – Prosjektplan & Veikart</span>
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono border border-slate-700">
                v0.2
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-1">
              Fra babybot til skolemester
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Samordnet med GAIS-veikart og produktdokument (28. okt 2026).
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Lukk"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-950/80 rounded-2xl border border-slate-800 mb-4 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('veikart')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'veikart'
                ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Faser (0–7)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('klassifisering')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'klassifisering'
                ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>GAIS-klassifisering</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('prinsipper')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'prinsipper'
                ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Kvalitetsprinsipper</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {/* TAB 1: SEKVENSELLE FASER (0–7) */}
          {activeTab === 'veikart' && (
            <div className="space-y-3">
              {ROADMAP_PHASES.map((phase) => (
                <div
                  key={phase.id}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
                    phase.status === 'completed'
                      ? 'bg-slate-900/95 border-emerald-500/40 shadow-sm'
                      : phase.status === 'in_progress'
                      ? 'bg-slate-900/95 border-amber-500/50 shadow-md ring-1 ring-amber-500/30'
                      : phase.status === 'planned'
                      ? 'bg-slate-900/80 border-sky-500/30'
                      : 'bg-slate-950/40 border-slate-850 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2">
                      {phase.status === 'completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : phase.status === 'in_progress' ? (
                        <CircleDot className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                      ) : phase.status === 'planned' ? (
                        <CircleDot className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <h3 className="text-xs sm:text-sm font-bold text-slate-100">
                          {phase.title}
                        </h3>
                        <p className="text-[11px] text-amber-300/90 font-medium">
                          {phase.tagline}
                        </p>
                      </div>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${phase.badgeColor}`}>
                      {phase.statusLabel}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed pl-6 mb-2">
                    {phase.description}
                  </p>

                  {/* Key Deliverables Bullet Points */}
                  <div className="pl-6 space-y-1 mb-2">
                    {phase.keyDeliverables.map((item, i) => (
                      <div key={i} className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-slate-500" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>

                  {/* Boundary / Quality Note */}
                  <div className="ml-6 p-2 rounded-xl bg-slate-950/60 border border-slate-800 text-[10px] text-slate-400 leading-relaxed">
                    <strong className="text-slate-300">Kvalitetskrav: </strong>
                    <span>{phase.boundaryNote}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: KLASSIFISERING MOT GAIS */}
          {activeTab === 'klassifisering' && (
            <div className="space-y-3 text-xs leading-relaxed">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl text-slate-300">
                <span className="font-bold text-amber-300">Retningslinje fra produktdokumentet: </span>
                <span>
                  Veikartet som allerede finnes i GAIS, skal fortsatt være arbeidsplanen for gjennomføring.
                  Hvert punkt er her klassifisert i henhold til instruksen:
                </span>
              </div>

              <div className="space-y-2.5">
                {ROADMAP_PHASES.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-100">{p.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{p.tagline}</p>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap shrink-0 ${
                        p.gaisClassification === 'Allerede dekket'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : p.gaisClassification === 'Må oppdateres'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : p.gaisClassification === 'Nytt punkt'
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {p.gaisClassification}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: KVALITETSPRINSIPPER */}
          {activeTab === 'prinsipper' && (
            <div className="space-y-3">
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-xs text-amber-200 leading-relaxed flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-amber-300 font-semibold block mb-0.5">
                    Prinsipper for ærlighet og kvalitet (fra Produktdokument v0.2)
                  </strong>
                  <span>
                    OpenZero skal belønne ekte innsats og vise sannferdig fremgang. Ingen oppdiktede testresultater
                    eller påstander om intelligens før det er teknisk verifisert.
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {HONESTY_PRINCIPLES.map((principle, index) => (
                  <div
                    key={index}
                    className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300 flex items-start gap-2.5"
                  >
                    <span className="w-5 h-5 rounded-lg bg-slate-800 text-amber-400 font-bold flex items-center justify-center shrink-0 text-[11px]">
                      {index + 1}
                    </span>
                    <span className="leading-relaxed">{principle}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-800/80 mt-3 flex items-center justify-between gap-3 shrink-0 text-xs text-slate-400">
          <span>Aktivt fokus: <strong>Fase 1 (Visuell grunnmur & figurbygger)</strong></span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl font-semibold transition-colors cursor-pointer"
          >
            Lukk
          </button>
        </div>
      </div>
    </div>
  );
};
