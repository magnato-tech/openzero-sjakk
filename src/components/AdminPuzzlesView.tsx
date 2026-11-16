import React, { useState, useMemo } from 'react';
import { User as FirebaseUser, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  BUNDLED_TRINN1_CSV_PATH,
  PUZZLE_LEVELS,
  PuzzleDocument,
  parseLichessCsv,
  getThemeLabel,
  SAMPLE_LICHESS_CSV,
  selectBalancedPuzzlesForFirestore,
} from '../types/puzzle';
import {
  uploadPuzzlesToFirestore,
  deletePuzzleFromFirestore,
  deletePuzzlesBatchFromFirestore,
} from '../services/puzzleService';
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Eye,
  LogIn,
  LogOut,
  Download,
  Sparkles,
  Layers,
  Filter,
  Shuffle,
  X,
} from 'lucide-react';

interface AdminPuzzlesViewProps {
  puzzles: PuzzleDocument[];
  currentUser: FirebaseUser | null;
  initialLevel?: number;
  onBackToPuzzles: () => void;
}

export const AdminPuzzlesView: React.FC<AdminPuzzlesViewProps> = ({
  puzzles,
  currentUser,
  onBackToPuzzles,
}) => {
  // Default to 'auto' so CSV files (both avachess-uniqueness-selection.v1 with rating_band and Lichess CSV) distribute automatically
  const [targetLevel, setTargetLevel] = useState<number | 'auto'>('auto');
  const [csvText, setCsvText] = useState<string>('');
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [capPerThemeForFirestore, setCapPerThemeForFirestore] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadingLevel, setUploadingLevel] = useState<number | 'auto' | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Table inspection state
  const [inspectedLevel, setInspectedLevel] = useState<number | null>(null);
  const [inspectedThemeFilter, setInspectedThemeFilter] = useState<string>('ALL');
  const [confirmClearLevel, setConfirmClearLevel] = useState<number | null>(null);

  // Parse preview whenever csvText or targetLevel changes
  const parsedPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseLichessCsv(csvText, targetLevel);
  }, [csvText, targetLevel]);

  // Distribution breakdown across rating classes & themes for the parsed CSV preview
  const previewDistribution = useMemo(() => {
    if (!parsedPreview || parsedPreview.puzzles.length === 0) return [];
    const byLevel = new Map<number, { count: number; themes: Set<string> }>();
    for (const p of parsedPreview.puzzles) {
      const entry = byLevel.get(p.level) || { count: 0, themes: new Set<string>() };
      entry.count++;
      entry.themes.add(p.primaryTheme);
      byLevel.set(p.level, entry);
    }
    return Array.from(byLevel.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lvl, info]) => {
        const def = PUZZLE_LEVELS.find((l) => l.level === lvl);
        return {
          level: lvl,
          fullName: def?.fullName || `Nivå ${lvl}`,
          count: info.count,
          themeCount: info.themes.size,
        };
      });
  }, [parsedPreview]);

  // Group stored puzzles by level (1..25) for the Admin Overview Table
  const levelSummaryRows = useMemo(() => {
    return PUZZLE_LEVELS.map((lvl) => {
      const levelPuzzles = puzzles.filter((p) => p.level === lvl.level);
      const themeMap = new Map<string, number>();
      for (const p of levelPuzzles) {
        const t = p.primaryTheme || p.themes[0] || 'middlegame';
        themeMap.set(t, (themeMap.get(t) || 0) + 1);
      }
      const themes = Array.from(themeMap.entries())
        .map(([theme, count]) => ({
          theme,
          label: getThemeLabel(theme),
          count,
        }))
        .sort((a, b) => b.count - a.count);

      return {
        ...lvl,
        totalPuzzles: levelPuzzles.length,
        themes,
        puzzles: levelPuzzles,
      };
    });
  }, [puzzles]);

  const inspectedLevelData = useMemo(() => {
    if (inspectedLevel === null) return null;
    return levelSummaryRows.find((r) => r.level === inspectedLevel) || null;
  }, [levelSummaryRows, inspectedLevel]);

  const filteredInspectedPuzzles = useMemo(() => {
    if (!inspectedLevelData) return [];
    if (inspectedThemeFilter === 'ALL') return inspectedLevelData.puzzles;
    return inspectedLevelData.puzzles.filter(
      (p) => (p.primaryTheme || p.themes[0]) === inspectedThemeFilter
    );
  }, [inspectedLevelData, inspectedThemeFilter]);

  const handleGoogleLogin = async () => {
    setStatusMessage(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Innlogging med Google ble avbrutt.',
      });
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
  };

  // Core helper: parses raw CSV text, distributes across rating classes & themes, and saves to Firestore
  const parseAndUploadCsvContent = async (
    rawCsv: string,
    levelForUpload: number | 'auto',
    sourceLabel?: string
  ) => {
    const parsed = parseLichessCsv(rawCsv, levelForUpload);
    if (parsed.puzzles.length === 0) {
      setStatusMessage({
        type: 'error',
        text:
          parsed.errors.length > 0
            ? `Ingen gyldige oppgaver funnet (${parsed.errors[0]})`
            : 'Ingen gyldige oppgaver funnet i CSV-filen.',
      });
      return;
    }

    const puzzlesToUpload =
      capPerThemeForFirestore && parsed.puzzles.length > 800
        ? selectBalancedPuzzlesForFirestore(parsed.puzzles, 40)
        : parsed.puzzles;

    setIsUploading(true);
    setUploadingLevel(levelForUpload);
    setStatusMessage(null);
    setUploadProgress({ done: 0, total: puzzlesToUpload.length });

    try {
      const count = await uploadPuzzlesToFirestore(
        puzzlesToUpload,
        currentUser?.uid,
        (done, total) => setUploadProgress({ done, total })
      );

      // Count how many distinct levels and themes received puzzles
      const distinctLevels = new Set(puzzlesToUpload.map((p) => p.level)).size;
      const distinctThemes = new Set(puzzlesToUpload.map((p) => p.primaryTheme)).size;

      const targetDesc =
        levelForUpload === 'auto'
          ? `fordelt på ${distinctLevels} ratingklasser og ${distinctThemes} temaer`
          : `lagt på Nivå ${levelForUpload} (${distinctThemes} temaer)`;

      setStatusMessage({
        type: 'success',
        text: `Importert ${count} oppgaver${
          sourceLabel ? ` fra «${sourceLabel}»` : ''
        } – ${targetDesc} i Firestore!`,
      });
      setCsvText('');
      setSelectedFileName('');
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? `Kunne ikke lagre til Firestore: ${err.message}`
            : 'Feil ved lagring til Firestore.',
      });
    } finally {
      setIsUploading(false);
      setUploadingLevel(null);
      setUploadProgress(null);
    }
  };

  // Sync the attached Trinn 1 CSV file (/assets/aistudio/selection_0-99_20261107T084420Z_1bdafaad_1de88dc3.csv)
  const handleSyncBundledTrinn1Csv = async () => {
    setStatusMessage(null);
    try {
      const res = await fetch(BUNDLED_TRINN1_CSV_PATH);
      if (!res.ok) {
        throw new Error('Fant ikke den vedlagte CSV-filen for Trinn 1.');
      }
      const content = await res.text();
      setTargetLevel(1);
      setSelectedFileName('selection_0-99_20261107T084420Z_1bdafaad.csv');
      setCsvText(content);
      await parseAndUploadCsvContent(content, 1, 'selection_0-99 (Trinn 1)');
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Kunne ikke laste inn den vedlagte Trinn 1-filen.',
      });
    }
  };

  // Triggered when one or more CSV files are chosen either from the main multi-class importer or a specific row
  const handleFileUploadForLevel = async (
    e: React.ChangeEvent<HTMLInputElement>,
    levelForUpload: number | 'auto'
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files: File[] = Array.from(fileList);
    const label =
      files.length === 1 ? files[0].name : `${files.length} CSV-filer (${files.map((f) => f.name).join(', ')})`;

    setTargetLevel(levelForUpload);
    setSelectedFileName(label);
    setStatusMessage(null);

    try {
      const texts = await Promise.all(
        files.map(
          (file) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = (ev) => resolve(String(ev.target?.result || ''));
              reader.onerror = () => reject(new Error(`Kunne ikke lese filen «${file.name}».`));
              reader.readAsText(file, 'UTF-8');
            })
        )
      );
      const combinedCsv = texts.join('\n');
      setCsvText(combinedCsv);
      await parseAndUploadCsvContent(combinedCsv, levelForUpload, label);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Kunne ikke lese CSV-fil(er).',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_LICHESS_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'avachess_eksempel_oppgaver.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleClearLevel = async (levelNum: number) => {
    const row = levelSummaryRows.find((r) => r.level === levelNum);
    if (!row || row.puzzles.length === 0) return;

    try {
      await deletePuzzlesBatchFromFirestore(row.puzzles.map((p) => p.id));
      setConfirmClearLevel(null);
      setStatusMessage({
        type: 'success',
        text: `Slettet alle ${row.puzzles.length} Firestore-oppgaver på ${row.fullName}.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Kunne ikke slette oppgaver.',
      });
    }
  };

  const handleDeleteSinglePuzzle = async (docId: string) => {
    try {
      await deletePuzzleFromFirestore(docId);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Kunne ikke slette oppgaven.',
      });
    }
  };

  return (
    <div className="max-w-7xl mx-auto w-full flex flex-col gap-6 animate-in fade-in duration-200">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToPuzzles}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            title="Tilbake til Oppgaver"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Admin – Import av CSV & Ratingklasser (Trinn 1–25)
              </h1>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30">
                avachess-v1 & Lichess
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Støtter både <code className="text-amber-300 font-mono">avachess-uniqueness-selection.v1</code> (med <code className="text-amber-300 font-mono">rating_band</code>, <code className="text-amber-300 font-mono">est_elo_score</code> og <code className="text-amber-300 font-mono">target_themes</code>) og standard Lichess CSV.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {currentUser ? (
            <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl">
              <div className="text-right">
                <div className="text-xs font-bold text-emerald-400">
                  {currentUser.email || 'Innlogget'}
                </div>
                <div className="text-[10px] text-slate-400">Administrator</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                title="Logg ut"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-amber-400" />
              <span>Logg inn med Google</span>
            </button>
          )}
        </div>
      </div>

      {/* Status Alert Banner */}
      {statusMessage && (
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs font-medium ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 hover:bg-slate-800/50 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SECTION 1: MULTI-CLASS CSV IMPORTER */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Importer oppgaver fra CSV-fil(er) (Fordeles på ratingklasser og tema)
              </h2>
              <p className="text-xs text-slate-400">
                Støtter <code className="text-amber-300 font-mono">avachess-uniqueness-selection.v1</code> (<code className="text-amber-300 font-mono">0-99</code> = Trinn 1, <code className="text-amber-300 font-mono">100-199</code> = Trinn 2 osv.) og flere filer samtidig.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isUploading}
              onClick={handleSyncBundledTrinn1Csv}
              className="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Synkroniser den vedlagte filen selection_0-99 (Trinn 1, 24 temaer) til Firestore"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Synkroniser Trinn 1 (0–99) til Firestore</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Last ned eksempel-CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Distribution Mode + File Picker + Textarea */}
          <div className="lg:col-span-7 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-200 mb-1.5">
                1. Fordelingsmåte ved import:
              </label>
              <select
                value={targetLevel}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetLevel(val === 'auto' ? 'auto' : Number(val));
                }}
                className="w-full bg-slate-950 border border-slate-700 text-slate-100 text-xs sm:text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                <option value="auto">
                  Automatisk fordeling ut fra rating_band / est_elo_score (0-99 = Trinn 1, 100-199 = Trinn 2 osv.)
                </option>
                {PUZZLE_LEVELS.map((lvl) => (
                  <option key={lvl.level} value={lvl.level}>
                    Legg alle i {lvl.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-200 mb-1.5">
                2. Velg én eller flere CSV-filer (du kan velge flere trinn samtidig):
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="px-5 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-black rounded-xl transition-all shadow-lg shadow-amber-400/20 inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>
                    {isUploading
                      ? 'Importerer til Firestore...'
                      : targetLevel === 'auto'
                      ? 'Velg CSV-fil(er) og fordel på trinn...'
                      : `Velg CSV-fil(er) til Nivå ${targetLevel}...`}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".csv,.txt,text/csv,text/plain"
                    disabled={isUploading}
                    onChange={(e) => handleFileUploadForLevel(e, targetLevel)}
                    className="hidden"
                  />
                </label>

                {selectedFileName && (
                  <span className="text-xs text-emerald-400 font-mono truncate max-w-xs">
                    {selectedFileName}
                  </span>
                )}
              </div>

              <label className="mt-2.5 flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={capPerThemeForFirestore}
                  onChange={(e) => setCapPerThemeForFirestore(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-950 text-amber-400 focus:ring-amber-400"
                />
                <span>
                  Optimaliser store filer for Firestore-kvote (lagrer opptil 40 unike oppgaver per tema per trinn i skyen, mens hele filen lastes lokalt)
                </span>
              </label>

              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Eller lim inn CSV-linjer her (avachess-uniqueness-selection.v1 eller standard Lichess CSV)..."
                className="mt-2.5 w-full bg-slate-950 border border-slate-800 text-slate-200 font-mono text-xs rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          </div>

          {/* Right: Live Distribution Preview & Manual Save Button */}
          <div className="lg:col-span-5 bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                Trinn- og temafordeling
              </h3>

              {uploadProgress ? (
                <div className="p-4 rounded-xl bg-amber-400/10 border border-amber-400/30 text-amber-300 text-xs font-mono">
                  Importerer til Firestore: {uploadProgress.done} / {uploadProgress.total} oppgaver...
                </div>
              ) : !parsedPreview ? (
                <div className="text-xs text-slate-400 py-3 space-y-2 leading-relaxed">
                  <p>
                    Formatet <code className="text-amber-300 font-mono">avachess-uniqueness-selection.v1</code> støttes direkte:
                  </p>
                  <ul className="list-disc list-inside text-slate-300 space-y-1">
                    <li><strong>Trinn 1 (0–99)</strong> er allerede lastet inn fra <code className="text-emerald-300 font-mono">selection_0-99_...csv</code> med 4 049 oppgaver fordelt på 24 temaer!</li>
                    <li>Når du laster opp filene for <strong>Trinn 2–8</strong> (<code className="text-amber-300 font-mono">100-199</code> til <code className="text-amber-300 font-mono">700-799</code>), legges de automatisk på riktig trinn og tema.</li>
                  </ul>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                    <span className="text-slate-300">Gyldige oppgaver i CSV:</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {parsedPreview.puzzles.length} stk
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 font-semibold block mb-1.5">
                      Fordeling på ratingklasser ({previewDistribution.length} trinn):
                    </span>
                    <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                      {previewDistribution.map((d) => (
                        <div
                          key={d.level}
                          className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 flex items-center justify-between"
                        >
                          <span className="font-semibold text-amber-300">{d.fullName}</span>
                          <span className="text-[10px] font-mono text-slate-300">
                            {d.count} oppg. • {d.themeCount} temaer + blandet finale
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {csvText.trim().length > 0 && (
              <div className="pt-4 mt-4 border-t border-slate-800">
                <button
                  type="button"
                  disabled={isUploading || !parsedPreview || parsedPreview.puzzles.length === 0}
                  onClick={() => parseAndUploadCsvContent(csvText, targetLevel)}
                  className="w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    Importer til Firestore
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2: ADMIN OVERVIEW TABLE FOR ALL 25 LEVELS */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                Oversiktstabell over ratingklasser og temaomganger (Nivå 1–25)
              </h2>
              <p className="text-xs text-slate-400">
                Hvert trinn kjører først gjennom sine enkelt-temaer og avslutter med en blandet siste omgang før neste trinn starter.
              </p>
            </div>
          </div>

          <span className="text-xs font-mono px-3 py-1 rounded-full bg-slate-950 border border-slate-800 text-amber-300">
            Totalt lagret: {puzzles.length} oppgaver
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 uppercase text-[11px]">
                <th className="py-3 px-3 font-bold">Trinn & Navn</th>
                <th className="py-3 px-3 font-bold">Ratingklasse</th>
                <th className="py-3 px-3 font-bold">Antall oppgaver</th>
                <th className="py-3 px-3 font-bold">Temaomganger + Siste omgang</th>
                <th className="py-3 px-3 font-bold text-right">Handlinger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {levelSummaryRows.map((row) => (
                <tr key={row.level} className="hover:bg-slate-950/60 transition-colors">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-bold text-white">Nivå {row.level}</div>
                    <div className="text-[11px] text-slate-400">{row.levelName}</div>
                  </td>
                  <td className="py-3 px-3 font-mono text-amber-300 whitespace-nowrap">
                    {row.ratingLabel}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-mono font-bold ${
                        row.totalPuzzles > 0
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-500'
                      }`}
                    >
                      {row.totalPuzzles} oppgaver
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    {row.themes.length === 0 ? (
                      <span className="text-slate-500 italic">Ingen oppgaver lastet opp</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.themes.map((t, idx) => (
                          <span
                            key={t.theme}
                            className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-800 text-slate-300 text-[11px]"
                          >
                            <span className="text-slate-500 font-mono mr-1">{idx + 1}.</span>
                            {t.label}{' '}
                            <strong className="text-amber-300 font-mono">({t.count})</strong>
                          </span>
                        ))}
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1">
                          <Shuffle className="w-3 h-3" />
                          <span>Siste omgang: Alt blandet ({row.totalPuzzles})</span>
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <label className="px-2.5 py-1.5 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 font-semibold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isUploading && uploadingLevel === row.level
                            ? 'Laster opp...'
                            : 'Last opp CSV'}
                        </span>
                        <input
                          type="file"
                          accept=".csv,.txt,text/csv,text/plain"
                          disabled={isUploading}
                          onChange={(e) => handleFileUploadForLevel(e, row.level)}
                          className="hidden"
                        />
                      </label>

                      {row.totalPuzzles > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedLevel(row.level);
                              setInspectedThemeFilter('ALL');
                            }}
                            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Se oppgaver</span>
                          </button>

                          {confirmClearLevel === row.level ? (
                            <button
                              type="button"
                              onClick={() => handleClearLevel(row.level)}
                              className="px-2.5 py-1.5 bg-rose-500 hover:bg-rose-400 text-slate-950 font-bold rounded-lg transition-colors cursor-pointer"
                            >
                              Bekreft sletting
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmClearLevel(row.level)}
                              className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg transition-colors cursor-pointer"
                              title={`Tøm ${row.fullName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 3: INSPECT PUZZLES MODAL / DRAWER FOR A SPECIFIC LEVEL */}
      {inspectedLevelData && (
        <div className="bg-slate-900 border-2 border-amber-400/50 rounded-2xl p-5 sm:p-6 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-800">
            <div>
              <h3 className="text-base font-bold text-white">
                Oppgaver på {inspectedLevelData.fullName}
              </h3>
              <p className="text-xs text-slate-400">
                Viser {filteredInspectedPuzzles.length} av {inspectedLevelData.totalPuzzles} oppgaver på trinnet
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-amber-400" />
              <select
                value={inspectedThemeFilter}
                onChange={(e) => setInspectedThemeFilter(e.target.value)}
                className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-1.5"
              >
                <option value="ALL">Alle temaer ({inspectedLevelData.totalPuzzles})</option>
                {inspectedLevelData.themes.map((t) => (
                  <option key={t.theme} value={t.theme}>
                    {t.label} ({t.count})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setInspectedLevel(null)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 text-[11px] uppercase">
                  <th className="py-2 px-2.5">PuzzleId</th>
                  <th className="py-2 px-2.5">Rating</th>
                  <th className="py-2 px-2.5">Primærtema</th>
                  <th className="py-2 px-2.5">Alle Lichess-temaer</th>
                  <th className="py-2 px-2.5">FEN & Trekk</th>
                  <th className="py-2 px-2.5 text-right">Slett</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredInspectedPuzzles.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-950/60">
                    <td className="py-2 px-2.5 font-mono font-bold text-amber-300">
                      {p.puzzleId}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-slate-200">{p.rating}</td>
                    <td className="py-2 px-2.5 font-semibold text-emerald-300">
                      {getThemeLabel(p.primaryTheme)}
                    </td>
                    <td className="py-2 px-2.5 text-slate-400 font-mono text-[11px]">
                      {p.themes.join(', ')}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-[10px] text-slate-400 max-w-xs truncate">
                      <div>FEN: {p.fen}</div>
                      <div className="text-slate-300">Moves: {p.moves}</div>
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteSinglePuzzle(p.id)}
                        className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                        title="Slett oppgave"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
