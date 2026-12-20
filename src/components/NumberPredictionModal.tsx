import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  X,
  Sigma,
  Flame,
  Clock,
  GitBranch,
  Layers,
  BarChart3,
  BookOpen,
  RotateCcw,
  Check,
  Copy,
  AlertTriangle,
  Sparkles,
  Database,
  Sun,
  Sunset
} from 'lucide-react';
import { history2DData } from '../utils/history2dData';
import { history3DData } from '../utils/history3dData';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import {
  HistoricalDraw,
  NumberPrediction,
  PredictionMode,
  PredictionStrategy,
  STRATEGY_WEIGHTS,
  runProbabilityAnalysis
} from '../utils/predictionEngine';

interface NumberPredictionModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode: PredictionMode;
}

type ModalTab = 'picks' | 'families' | 'positions' | 'method';
type Scope3D = 'official_10k' | 'all_prizes' | 'top_only';
type Session2D = 'all' | '12:01' | '16:30';

const LIVE_2D_CACHE_KEY = 'shwe_mingalar_pred_live_2d_v1';
const LIVE_3D_CACHE_KEY = 'shwe_mingalar_pred_live_3d_v1';

interface CachedLive2D {
  fetchedAt: number;
  draws: [string, string, string][];
}

interface Live3DRow {
  date: string;
  n: string;
  x?: string[];
  packed?: string;
}

interface CachedLive3D {
  fetchedAt: number;
  draws: Live3DRow[];
}

function readCachedLive2D(): CachedLive2D | null {
  try {
    const raw = localStorage.getItem(LIVE_2D_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.draws)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function writeCachedLive2D(data: CachedLive2D) {
  try {
    localStorage.setItem(LIVE_2D_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

function readCachedLive3D(): CachedLive3D | null {
  try {
    const raw = localStorage.getItem(LIVE_3D_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.draws)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function writeCachedLive3D(data: CachedLive3D) {
  try {
    localStorage.setItem(LIVE_3D_CACHE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export const NumberPredictionModal: React.FC<NumberPredictionModalProps> = ({
  isOpen,
  onClose,
  initialMode
}) => {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();

  const [mode, setMode] = useState<PredictionMode>(initialMode);
  const [strategy, setStrategy] = useState<PredictionStrategy>('ensemble');
  const [activeTab, setActiveTab] = useState<ModalTab>('picks');
  const [scope3D, setScope3D] = useState<Scope3D>('official_10k');
  const [session2D, setSession2D] = useState<Session2D>('all');
  const [live2DDraws, setLive2DDraws] = useState<[string, string, string][]>(
    () => readCachedLive2D()?.draws || []
  );
  const [live3DDraws, setLive3DDraws] = useState<Live3DRow[]>(
    () => readCachedLive3D()?.draws || []
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copiedNum, setCopiedNum] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setActiveTab('picks');
      setSyncMessage(null);
    }
  }, [isOpen, initialMode]);

  const syncLatest2D = useCallback(async (silent = false) => {
    setIsSyncing(true);
    if (!silent) setSyncMessage('နောက်ဆုံး ဇီးကွက် ရလဒ်များ (၁၂:၀၁ / ၄:၃၀) ရယူနေသည်...');
    try {
      const res = await fetch('/api/2d/history', { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json && Array.isArray(json.draws) && json.draws.length > 0) {
        // Strictly keep ONLY morning 12:01 and evening 16:30 results
        const mainOnlyDraws = (json.draws as [string, string, string][]).filter(
          (r) => Array.isArray(r) && (r[1] === '12:01' || r[1] === '16:30') && /^\d{2}$/.test(r[2])
        );
        setLive2DDraws(mainOnlyDraws);
        writeCachedLive2D({ fetchedAt: Date.now(), draws: mainOnlyDraws });
        if (!silent) setSyncMessage(`မနက် ၁၂:၀၁ / ညနေ ၄:၃၀ ရလဒ် ${mainOnlyDraws.length} ကြိမ် အသစ်စုစည်းပြီး`);
      } else if (!silent) {
        setSyncMessage('အသစ်ထွက်ဂဏန်း မတွေ့သေးပါ');
      }
    } catch {
      if (!silent) setSyncMessage('အွန်လိုင်းမှ အသစ်ယူမရပါ (သိမ်းဆည်းပြီးဒေတာဖြင့် တွက်ထားသည်)');
    } finally {
      setIsSyncing(false);
      if (!silent) setTimeout(() => setSyncMessage(null), 3000);
    }
  }, []);

  const syncLatest3D = useCallback(async (silent = false) => {
    setIsSyncing(true);
    if (!silent) setSyncMessage('နောက်ဆုံး အိုးစည်လေး တရားဝင်ရလဒ်များ ရယူနေသည်...');
    try {
      const res = await fetch('/api/3d/history', { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json && Array.isArray(json.draws) && json.draws.length > 0) {
        const validRows = (json.draws as Live3DRow[]).filter(
          (r) => r && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && /^\d{3}$/.test(r.n)
        );
        setLive3DDraws(validRows);
        writeCachedLive3D({ fetchedAt: Date.now(), draws: validRows });
        if (!silent) setSyncMessage(`နောက်ဆုံး တရားဝင်ရလဒ် (${validRows[0]?.date}: ${validRows[0]?.n}) အထိ အပ်ဒိတ်ပြီး`);
      } else if (!silent) {
        setSyncMessage('အသစ်ထွက်ဂဏန်း မတွေ့သေးပါ');
      }
    } catch {
      if (!silent) setSyncMessage('အွန်လိုင်းမှ အသစ်ယူမရပါ (သိမ်းဆည်းပြီးဒေတာဖြင့် တွက်ထားသည်)');
    } finally {
      setIsSyncing(false);
      if (!silent) setTimeout(() => setSyncMessage(null), 3000);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || mode !== '2d') return;
    const cached = readCachedLive2D();
    if (!cached || Date.now() - cached.fetchedAt > 10 * 60 * 1000) {
      syncLatest2D(true);
    }
  }, [isOpen, mode, syncLatest2D]);

  useEffect(() => {
    if (!isOpen || mode !== '3d') return;
    const cached = readCachedLive3D();
    if (!cached || Date.now() - cached.fetchedAt > 30 * 60 * 1000) {
      syncLatest3D(true);
    }
  }, [isOpen, mode, syncLatest3D]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleCopy = (text: string) => {
    try {
      navigator.clipboard?.writeText(text);
    } catch {
      // ignore
    }
    setCopiedNum(text);
    setTimeout(() => setCopiedNum((prev) => (prev === text ? null : prev)), 1400);
  };

  // ဇီးကွက်: Strictly ONLY morning 12:01 and evening 16:30 results (ignore all other times)
  const dataset2D = useMemo<HistoricalDraw[]>(() => {
    const map = new Map<string, HistoricalDraw>();

    // 1. Archive JSON (12:01 & 16:30 only)
    const archiveDraws = (history2DData?.draws || []) as [string, string, string][];
    for (const [d, slot, num] of archiveDraws) {
      if (!/^\d{2}$/.test(num)) continue;
      if (slot !== '12:01' && slot !== '16:30') continue;
      map.set(`${d}|${slot}`, { date: d, slot, number: num, source: 'archive' });
    }

    // 2. Live server sync draws (12:01 & 16:30 only)
    for (const [d, slot, num] of live2DDraws) {
      if (!/^\d{2}$/.test(num)) continue;
      if (slot !== '12:01' && slot !== '16:30') continue;
      map.set(`${d}|${slot}`, { date: d, slot, number: num, source: 'live' });
    }

    // 3. User's own settled ဇီးကွက် rounds (strictly morning 12:01 or evening 16:30)
    for (const r of lottery2D.rounds) {
      const wn = (r.winningNumber || '').trim();
      if (!/^\d{2}$/.test(wn)) continue;
      const d = (r.drawDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const slot =
        r.session === 'morning' || r.name.includes('မနက်') || r.name.includes('12:01')
          ? '12:01'
          : r.session === 'evening' || r.name.includes('ညနေ') || r.name.includes('16:30') || r.name.includes('04:30') || r.name.includes('4:30')
          ? '16:30'
          : '';
      if (!slot) continue;
      map.set(`${d}|${slot}`, { date: d, slot, number: wn, source: 'local' });
    }

    return Array.from(map.values());
  }, [live2DDraws, lottery2D.rounds]);

  const dataset3D = useMemo<HistoricalDraw[]>(() => {
    const map = new Map<string, HistoricalDraw>();
    const archive = history3DData as {
      draws?: { d: string; n: string; x?: string[] }[];
      archive10kPacked?: string[][];
    };

    if (scope3D === 'official_10k' && Array.isArray(archive.archive10kPacked)) {
      for (const row of archive.archive10kPacked) {
        const date = row?.[0];
        const packed = row?.[1];
        if (typeof date !== 'string' || typeof packed !== 'string') continue;
        const count = Math.floor(packed.length / 3);
        for (let i = 0; i < count; i++) {
          const num = packed.slice(i * 3, i * 3 + 3);
          if (!/^\d{3}$/.test(num)) continue;
          const slot = i === 0 ? '9_top3' : `${String(count - i).padStart(3, '0')}_glo`;
          map.set(`${date}|${slot}`, {
            date,
            slot,
            number: num,
            source: 'archive'
          });
        }
      }
    } else {
      const archiveDraws = archive.draws || [];
      for (const row of archiveDraws) {
        if (/^\d{3}$/.test(row.n)) {
          map.set(`${row.d}|9_top3`, {
            date: row.d,
            slot: '9_top3',
            number: row.n,
            source: 'archive'
          });
        }
        if (scope3D === 'all_prizes' && Array.isArray(row.x)) {
          row.x.forEach((ext, idx) => {
            if (/^\d{3}$/.test(ext)) {
              map.set(`${row.d}|${idx}_extra`, {
                date: row.d,
                slot: `${idx}_extra`,
                number: ext,
                source: 'archive'
              });
            }
          });
        }
      }
    }

    // Merge live official GLO draws fetched from /api/3d/history
    for (const row of live3DDraws) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
      if (scope3D === 'official_10k' && typeof row.packed === 'string' && row.packed.length >= 3) {
        const count = Math.floor(row.packed.length / 3);
        for (let i = 0; i < count; i++) {
          const num = row.packed.slice(i * 3, i * 3 + 3);
          if (!/^\d{3}$/.test(num)) continue;
          const slot = i === 0 ? '9_top3' : `${String(count - i).padStart(3, '0')}_glo`;
          map.set(`${row.date}|${slot}`, { date: row.date, slot, number: num, source: 'live' });
        }
      } else {
        if (/^\d{3}$/.test(row.n)) {
          map.set(`${row.date}|9_top3`, { date: row.date, slot: '9_top3', number: row.n, source: 'live' });
        }
        if (scope3D === 'all_prizes' && Array.isArray(row.x)) {
          row.x.forEach((ext, idx) => {
            if (/^\d{3}$/.test(ext)) {
              map.set(`${row.date}|${idx}_extra`, { date: row.date, slot: `${idx}_extra`, number: ext, source: 'live' });
            }
          });
        }
      }
    }

    for (const r of lottery3D.rounds) {
      const wn = (r.winningNumber || '').trim();
      if (!/^\d{3}$/.test(wn)) continue;
      const d = (r.drawDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      map.set(`${d}|9_top3`, { date: d, slot: '9_top3', number: wn, source: 'local' });
    }

    return Array.from(map.values());
  }, [lottery3D.rounds, scope3D, live3DDraws]);

  const dataset2DMorning = useMemo<HistoricalDraw[]>(
    () => dataset2D.filter((d) => d.slot === '12:01'),
    [dataset2D]
  );

  const dataset2DEvening = useMemo<HistoricalDraw[]>(
    () => dataset2D.filter((d) => d.slot === '16:30'),
    [dataset2D]
  );

  const analysis2DMorning = useMemo(
    () => runProbabilityAnalysis(dataset2DMorning, '2d', strategy, 10000, 10000),
    [dataset2DMorning, strategy]
  );

  const analysis2DEvening = useMemo(
    () => runProbabilityAnalysis(dataset2DEvening, '2d', strategy, 10000, 10000),
    [dataset2DEvening, strategy]
  );

  const analysis = useMemo(() => {
    if (mode === '2d') {
      if (session2D === '12:01') return analysis2DMorning;
      if (session2D === '16:30') return analysis2DEvening;
      return runProbabilityAnalysis(dataset2D, '2d', strategy, 10000, 10000);
    }
    return runProbabilityAnalysis(dataset3D, '3d', strategy, 10000, 10000);
  }, [mode, session2D, analysis2DMorning, analysis2DEvening, dataset2D, dataset3D, strategy]);

  if (!isOpen) return null;

  const is2D = mode === '2d';
  const accentText = is2D ? 'text-teal-600' : 'text-indigo-600';
  const accentBg = is2D ? 'bg-teal-600' : 'bg-indigo-600';
  const accentSoftBg = is2D ? 'bg-teal-50 border-teal-200' : 'bg-indigo-50 border-indigo-200';
  const uniformBaselinePct = 100 / analysis.summary.spaceSize;

  const formatSlotLabel = (slot?: string) => {
    if (!slot) return '';
    if (slot === '12:01') return 'မနက် 12:01';
    if (slot === '16:30') return 'ညနေ 4:30';
    if (slot === '9_top3') return '1st ဆုတည့်';
    if (slot.endsWith('_glo')) return 'ဆုခွဲ';
    if (slot.endsWith('_extra')) return 'ဆုခွဲ';
    return slot;
  };

  const renderFactorMiniBars = (item: NumberPrediction) => {
    const bars: { key: string; val: number; color: string }[] = [
      { key: 'b', val: item.factors.bayesian, color: is2D ? 'bg-teal-500' : 'bg-indigo-500' },
      { key: 'r', val: item.factors.recency, color: 'bg-amber-500' },
      { key: 'p', val: item.factors.positional, color: 'bg-sky-500' },
      { key: 'm', val: item.factors.markov, color: 'bg-violet-500' },
      { key: 'g', val: item.factors.gap, color: 'bg-rose-500' }
    ];
    return (
      <div className="flex items-end gap-0.5 h-3.5" title="Bayes / Recency / Positional / Markov / Gap">
        {bars.map((b) => (
          <div key={b.key} className="w-1.5 h-full bg-slate-100 rounded-xs overflow-hidden flex items-end">
            <div
              className={`w-full rounded-xs ${b.color}`}
              style={{ height: `${Math.max(12, Math.round(b.val * 100))}%` }}
            />
          </div>
        ))}
      </div>
    );
  };

  const tagBadge = (tag: NumberPrediction['tag']) => {
    if (tag === 'hot') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
          အကြိမ်များ
        </span>
      );
    }
    if (tag === 'cold') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black">
          မထွက်ကြာ
        </span>
      );
    }
    if (tag === 'markov') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 text-[9px] font-black">
          Markov
        </span>
      );
    }
    return (
      <span className={`px-1.5 py-0.5 rounded text-[9px] font-black ${is2D ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800'}`}>
        ဟန်ချက်ညီ
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-6 py-3.5 text-white flex items-center justify-between border-b shrink-0 ${
            is2D ? 'bg-slate-950 border-teal-900' : 'bg-slate-950 border-indigo-900'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center border shrink-0 ${
                is2D
                  ? 'bg-teal-600/30 border-teal-400/40 text-teal-300'
                  : 'bg-indigo-600/30 border-indigo-400/40 text-indigo-300'
              }`}
            >
              <Sigma className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black tracking-tight text-white truncate">
                  ဂဏန်းခန့်မှန်းချက် (Probability & Possibility)
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                    is2D ? 'bg-teal-500 text-white' : 'bg-indigo-500 text-white'
                  }`}
                >
                  {is2D ? 'ဇီးကွက်' : 'အိုးစည်လေး'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                {analysis.summary.dateFrom} မှ {analysis.summary.dateTo} • နမူနာ N ={' '}
                <strong className="text-slate-200 font-mono">
                  {analysis.summary.sampleSize.toLocaleString()}
                </strong>{' '}
                • Monte Carlo{' '}
                <strong className="text-amber-300 font-mono">
                  {analysis.simulation.trials.toLocaleString()}
                </strong>{' '}
                ကြိမ်
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Quick mode switch between အိုးစည်လေး and ဇီးကွက် */}
            <div className="hidden sm:flex items-center p-0.5 rounded-xl bg-slate-800 border border-slate-700 mr-1">
              <button
                type="button"
                onClick={() => setMode('3d')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  !is2D ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                အိုးစည်လေး
              </button>
              <button
                type="button"
                onClick={() => setMode('2d')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  is2D ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                ဇီးကွက်
              </button>
            </div>

            <button
              type="button"
              onClick={() => (is2D ? syncLatest2D(false) : syncLatest3D(false))}
              disabled={isSyncing}
              title={
                is2D
                  ? 'နောက်ဆုံး မနက် ၁၂:၀၁ / ညနေ ၄:၃၀ ရလဒ်များ အသစ်စုစည်းမည်'
                  : 'နောက်ဆုံး အိုးစည်လေး တရားဝင်ရလဒ်များ အသစ်စုစည်းမည်'
              }
              className={`p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors cursor-pointer disabled:opacity-50 ${
                is2D ? 'text-teal-300' : 'text-indigo-300'
              }`}
            >
              <RotateCcw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mobile Mode Switch + Controls Bar */}
        <div className="bg-slate-50 border-b border-slate-200 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile-only switcher */}
            <div className="flex sm:hidden items-center p-0.5 rounded-xl bg-slate-200/80 border border-slate-300">
              <button
                type="button"
                onClick={() => setMode('3d')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                  !is2D ? 'bg-indigo-600 text-white' : 'text-slate-600'
                }`}
              >
                အိုးစည်လေး
              </button>
              <button
                type="button"
                onClick={() => setMode('2d')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                  is2D ? 'bg-teal-600 text-white' : 'text-slate-600'
                }`}
              >
                ဇီးကွက်
              </button>
            </div>

            {/* Dataset Scope Indicator / Switcher */}
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-[11px]">
              <Database className="w-3.5 h-3.5 text-slate-400 ml-1 shrink-0" />
              {is2D ? (
                <>
                  <button
                    type="button"
                    onClick={() => setSession2D('12:01')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      session2D === '12:01'
                        ? 'bg-amber-500 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Sun className="w-3 h-3 shrink-0" />
                    <span>မနက် 12:01 ({dataset2DMorning.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSession2D('16:30')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      session2D === '16:30'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Sunset className="w-3 h-3 shrink-0" />
                    <span>ညနေ 4:30 ({dataset2DEvening.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSession2D('all')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      session2D === 'all'
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    နှစ်ချိန်ပေါင်း ({dataset2D.length})
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setScope3D('official_10k')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      scope3D === 'official_10k'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    တရားဝင် ၁၀,၀၀၀ ကြိမ်
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope3D('all_prizes')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      scope3D === 'all_prizes'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    ဆုခွဲအပါ (1995-2026)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope3D('top_only')}
                    className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      scope3D === 'top_only'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    1st ဆုတည့် (1995-2026)
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Strategy Selector */}
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-[11px]">
            <button
              type="button"
              onClick={() => setStrategy('ensemble')}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                strategy === 'ensemble'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>ဟန်ချက်ညီ</span>
            </button>
            <button
              type="button"
              onClick={() => setStrategy('trend')}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                strategy === 'trend'
                  ? 'bg-amber-500 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Flame className="w-3 h-3" />
              <span>အကြိမ်များ</span>
            </button>
            <button
              type="button"
              onClick={() => setStrategy('cold')}
              className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                strategy === 'cold'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>မထွက်ကြာ</span>
            </button>
          </div>
        </div>

        {syncMessage && (
          <div className="bg-teal-50 border-b border-teal-200 px-4 py-1.5 text-[11px] font-bold text-teal-800 text-center shrink-0">
            {syncMessage}
          </div>
        )}

        {/* Instant Top-3 Hero Strip (always visible immediately on open) */}
        {is2D ? (
          <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b shrink-0 bg-gradient-to-r from-teal-950 via-slate-900 to-cyan-950 border-teal-700/60">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
              {[
                {
                  sessionKey: '12:01' as Session2D,
                  title: 'မနက် (12:01)',
                  icon: Sun,
                  accent: 'text-amber-300',
                  borderActive: 'border-amber-400/80 bg-amber-500/12',
                  borderIdle: 'border-white/15 bg-white/6 hover:bg-white/10',
                  data: analysis2DMorning,
                  count: dataset2DMorning.length
                },
                {
                  sessionKey: '16:30' as Session2D,
                  title: 'ညနေ (4:30)',
                  icon: Sunset,
                  accent: 'text-teal-300',
                  borderActive: 'border-teal-400/80 bg-teal-500/12',
                  borderIdle: 'border-white/15 bg-white/6 hover:bg-white/10',
                  data: analysis2DEvening,
                  count: dataset2DEvening.length
                }
              ].map((block) => {
                const Icon = block.icon;
                const isSelected = session2D === block.sessionKey;
                return (
                  <div
                    key={block.sessionKey}
                    className={`rounded-2xl border p-2 sm:p-2.5 transition-all ${
                      isSelected ? block.borderActive : block.borderIdle
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSession2D(block.sessionKey)}
                      className="w-full flex items-center justify-between gap-2 mb-1.5 cursor-pointer text-left"
                      title={`${block.title} အသေးစိတ်ကြည့်ရန်`}
                    >
                      <span className="text-[11px] sm:text-xs font-black text-white flex items-center gap-1.5">
                        <Icon className={`w-3.5 h-3.5 ${block.accent} shrink-0`} />
                        <span>{block.title} ထိပ်ဆုံး ၃ ကွက်</span>
                      </span>
                      <span className="text-[10px] font-semibold text-white/70 truncate">
                        {block.data.summary.lastDraw
                          ? `နောက်ဆုံး: ${block.data.summary.lastDraw.date} (${block.data.summary.lastDraw.number})`
                          : `${block.count} ကြိမ်`}
                      </span>
                    </button>
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      {block.data.topNumbers.slice(0, 3).map((pick, idx) => {
                        const label = idx === 0 ? '1st' : idx === 1 ? '2nd' : '3rd';
                        const badgeStyle =
                          idx === 0
                            ? 'bg-amber-400 text-slate-950'
                            : idx === 1
                            ? 'bg-slate-200 text-slate-900'
                            : 'bg-amber-700 text-amber-50';
                        return (
                          <button
                            key={`${block.sessionKey}-${pick.number}`}
                            type="button"
                            onClick={() => handleCopy(pick.number)}
                            title="ကူးယူရန် နှိပ်ပါ"
                            className="group rounded-xl border border-white/15 bg-slate-950/35 hover:bg-slate-950/55 px-1.5 py-1.5 sm:px-2 sm:py-2 flex flex-col items-center gap-0.5 transition-all cursor-pointer"
                          >
                            <div className="flex items-center gap-1">
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-black leading-none ${badgeStyle}`}>
                                {label}
                              </span>
                              {copiedNum === pick.number ? (
                                <Check className="w-2.5 h-2.5 text-emerald-300" />
                              ) : (
                                <Copy className="w-2.5 h-2.5 text-white/50 opacity-0 group-hover:opacity-100" />
                              )}
                            </div>
                            <span className="font-mono text-xl sm:text-2xl font-black tracking-wider text-white leading-tight">
                              {pick.number}
                            </span>
                            <span className="text-[9px] sm:text-[10px] font-bold text-amber-200 font-mono leading-none">
                              {pick.probabilityPct.toFixed(2)}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          analysis.topNumbers.length >= 3 && (
            <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b shrink-0 bg-gradient-to-r from-indigo-950 via-indigo-900 to-slate-900 border-indigo-700/60">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="text-[11px] sm:text-xs font-black text-white/95 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>အိုးစည်လေး အကြံပြုထားသော ထိပ်ဆုံး ၃ ကွက်</span>
                </div>
                <span className="text-[10px] font-semibold text-white/70 truncate">
                  {analysis.summary.lastDraw
                    ? `နောက်ဆုံး: ${analysis.summary.lastDraw.date} (${analysis.summary.lastDraw.number})`
                    : ''}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {analysis.topNumbers.slice(0, 3).map((pick, idx) => {
                  const label = idx === 0 ? '1st' : idx === 1 ? '2nd' : '3rd';
                  const badgeStyle =
                    idx === 0
                      ? 'bg-amber-400 text-slate-950'
                      : idx === 1
                      ? 'bg-slate-200 text-slate-900'
                      : 'bg-amber-700 text-amber-50';
                  const cardRing =
                    idx === 0
                      ? 'border-amber-400/70 bg-white/12'
                      : 'border-white/20 bg-white/8';
                  return (
                    <button
                      key={pick.number}
                      type="button"
                      onClick={() => handleCopy(pick.number)}
                      title="ကူးယူရန် နှိပ်ပါ"
                      className={`group rounded-2xl border px-2 py-2 sm:px-3.5 sm:py-2.5 flex flex-col sm:flex-row items-center sm:justify-between gap-1 sm:gap-2 transition-all hover:bg-white/15 cursor-pointer ${cardRing}`}
                    >
                      <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2.5">
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] sm:text-[11px] font-black tracking-wide shrink-0 ${badgeStyle}`}>
                          {label}
                        </span>
                        <span className="font-mono text-2xl sm:text-3xl font-black tracking-wider text-white leading-none">
                          {pick.number}
                        </span>
                      </div>
                      <div className="text-center sm:text-right leading-tight">
                        <div className="text-[10px] sm:text-[11px] font-black text-amber-200 font-mono">
                          {pick.probabilityPct.toFixed(3)}%
                        </div>
                        <div className="text-[9px] sm:text-[10px] font-semibold text-white/70 flex items-center justify-center sm:justify-end gap-1">
                          <span>ရမှတ် {pick.score.toFixed(1)}</span>
                          {copiedNum === pick.number ? (
                            <Check className="w-3 h-3 text-emerald-300" />
                          ) : (
                            <Copy className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )}

        {/* Section Tabs */}
        <div className="bg-white border-b border-slate-200 px-3 sm:px-5 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'picks' as ModalTab, label: 'ထိပ်တန်းခန့်မှန်းချက်', icon: Sparkles },
            { id: 'families' as ModalTab, label: is2D ? 'ပတ်လည် / R အုပ်စု' : 'ပတ်လည် (Todd) အုပ်စု', icon: Layers },
            { id: 'positions' as ModalTab, label: 'နေရာလိုက် & ဘရိတ်', icon: BarChart3 },
            { id: 'method' as ModalTab, label: 'တွက်နည်း & မှတ်တမ်း', icon: BookOpen }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2.5 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? is2D
                      ? 'border-teal-600 text-teal-700'
                      : 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 bg-slate-50/60">
          {/* Compact KPI Metrics Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500">နမူနာ အကြိမ်ရေ (N)</div>
              <div className="text-lg font-black font-mono text-slate-900 mt-0.5">
                {analysis.summary.sampleSize.toLocaleString()}
                <span className="text-[11px] font-bold text-slate-400 ml-1">
                  / {analysis.summary.spaceSize}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                ထွက်ပြီးကွဲပြား: {analysis.summary.uniqueSeenCount}/{analysis.summary.spaceSize}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500">နောက်ဆုံးထွက်ဂဏန်း</div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className={`text-xl font-black font-mono ${accentText}`}>
                  {analysis.summary.lastDraw?.number || '--'}
                </span>
                <span className="text-[10px] font-bold text-slate-500">
                  {analysis.summary.lastDraw
                    ? `${
                        analysis.summary.lastDraw.number
                          .split('')
                          .reduce((a, b) => a + Number(b), 0) % 10
                      }B`
                    : ''}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                {analysis.summary.lastDraw?.date || '-'}{' '}
                {formatSlotLabel(analysis.summary.lastDraw?.slot)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500">Chi-Square (χ²) Test</div>
              <div className="text-base sm:text-lg font-black font-mono text-slate-900 mt-0.5">
                {analysis.summary.chiSquareOverall.toFixed(1)}
                <span className="text-[11px] font-bold text-slate-500 ml-1.5">
                  p={analysis.summary.pValueOverall.toFixed(3)}
                </span>
              </div>
              <div
                className={`text-[10px] font-bold mt-0.5 ${
                  analysis.summary.isConsistentWithRandom ? 'text-emerald-600' : 'text-amber-600'
                }`}
              >
                {analysis.summary.isConsistentWithRandom
                  ? 'Uniform Random နှင့် ကိုက်ညီ (p ≥ 0.05)'
                  : 'အနည်းငယ် ကွာဟမှုရှိ (p < 0.05)'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500">Shannon Entropy (H/Hmax)</div>
              <div className="text-lg font-black font-mono text-slate-900 mt-0.5">
                {(analysis.summary.meanEntropyRatio * 100).toFixed(2)}%
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                ပုံမှန်အခြေခံ: {uniformBaselinePct.toFixed(is2D ? 2 : 3)}% / ဂဏန်း
              </div>
            </div>
          </div>

          {/* TAB 1: TOP PROBABILITY & POSSIBILITY PICKS */}
          {activeTab === 'picks' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                      <Sparkles className={`w-4 h-4 ${accentText}`} />
                      <span>
                        ထိပ်တန်း ၂၀ ဂဏန်း (Bayesian + Recency + Positional + Markov + Gap)
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      ဂဏန်းကို နှိပ်၍ ကူးယူ (Copy) နိုင်ပါသည် • အောက်ပါဘားများ: B (Bayesian), R (Recency), P (Positional), M (Markov), G (Gap)
                    </p>
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-lg font-mono">
                    Base: {uniformBaselinePct.toFixed(is2D ? 2 : 3)}%
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {analysis.topNumbers.slice(0, 20).map((item) => {
                    const isCopied = copiedNum === item.number;
                    const isTop3 = item.rank <= 3;
                    return (
                      <button
                        key={item.number}
                        type="button"
                        onClick={() => handleCopy(item.number)}
                        className={`text-left rounded-2xl p-2.5 border transition-all cursor-pointer active:scale-[0.98] relative ${
                          isTop3
                            ? is2D
                              ? 'bg-teal-50/70 border-teal-300 ring-1 ring-teal-200 shadow-xs'
                              : 'bg-indigo-50/70 border-indigo-300 ring-1 ring-indigo-200 shadow-xs'
                            : 'bg-slate-50/70 border-slate-200 hover:border-slate-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-black font-mono text-slate-400">
                            #{item.rank}
                          </span>
                          {tagBadge(item.tag)}
                        </div>

                        <div className="flex items-center justify-between mt-1">
                          <span className="text-2xl font-black font-mono tracking-tight text-slate-900">
                            {item.number}
                          </span>
                          <div className="text-right">
                            <div className={`text-xs font-black font-mono ${accentText}`}>
                              {item.probabilityPct.toFixed(is2D ? 2 : 3)}%
                            </div>
                            <div className="text-[9px] font-bold text-slate-500 font-mono">
                              {item.edgeRatio.toFixed(2)}x
                            </div>
                          </div>
                        </div>

                        <div className="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden mt-1.5">
                          <div
                            className={`h-full rounded-full ${accentBg}`}
                            style={{ width: `${Math.max(8, Math.min(100, item.score))}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between mt-2 text-[10px] text-slate-600 font-mono">
                          <span>{item.count} ခါ</span>
                          <span>Gap {item.gap}</span>
                          {renderFactorMiniBars(item)}
                        </div>

                        <div
                          className="flex items-center justify-between mt-1 pt-1 border-t border-slate-200/70 text-[9px] font-mono text-slate-500"
                          title={`95% Wilson CI: ${item.mcCiLowPct.toFixed(2)}%–${item.mcCiHighPct.toFixed(2)}%`}
                        >
                          <span>MC10k: <strong className="text-slate-800">{item.mcHits}</strong></span>
                          <span>
                            {item.mcCiLowPct.toFixed(2)}–{item.mcCiHighPct.toFixed(2)}%
                          </span>
                        </div>

                        {isCopied && (
                          <div className="absolute inset-0 bg-slate-900/85 rounded-2xl flex items-center justify-center gap-1 text-white text-xs font-black">
                            <Check className="w-4 h-4 text-emerald-400" />
                            <span>ကူးပြီး</span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-white border border-amber-200 rounded-2xl p-3.5 shadow-2xs">
                  <div className="flex items-center gap-1.5 text-xs font-black text-amber-800 mb-2">
                    <Flame className="w-4 h-4 text-amber-500" />
                    <span>အကြိမ်အများဆုံး / Hot (Recency + Bayes)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.hotNumbers.slice(0, 8).map((n) => (
                      <button
                        key={n.number}
                        type="button"
                        onClick={() => handleCopy(n.number)}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer flex items-center gap-1.5 transition-colors"
                      >
                        <span className="font-mono font-black text-sm text-slate-900">{n.number}</span>
                        <span className="text-[10px] font-bold text-amber-700">{n.count}x</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-rose-200 rounded-2xl p-3.5 shadow-2xs">
                  <div className="flex items-center gap-1.5 text-xs font-black text-rose-800 mb-2">
                    <Clock className="w-4 h-4 text-rose-500" />
                    <span>မထွက်ကြာဆုံး / Cold (Gap Reversion)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.coldNumbers.slice(0, 8).map((n) => (
                      <button
                        key={n.number}
                        type="button"
                        onClick={() => handleCopy(n.number)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer flex items-center gap-1.5 transition-colors"
                      >
                        <span className="font-mono font-black text-sm text-slate-900">{n.number}</span>
                        <span className="text-[10px] font-bold text-rose-700">{n.gap}g</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-violet-200 rounded-2xl p-3.5 shadow-2xs">
                  <div className="flex items-center gap-1.5 text-xs font-black text-violet-800 mb-2">
                    <GitBranch className="w-4 h-4 text-violet-500" />
                    <span>
                      Markov နောက်တစ်ဆင့် ({analysis.summary.lastDraw?.number || '--'} ပြီးနောက်)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.markovNumbers.slice(0, 8).map((n) => (
                      <button
                        key={n.number}
                        type="button"
                        onClick={() => handleCopy(n.number)}
                        className="px-2.5 py-1.5 rounded-xl bg-violet-50 hover:bg-violet-100 border border-violet-200 cursor-pointer flex items-center gap-1.5 transition-colors"
                      >
                        <span className="font-mono font-black text-sm text-slate-900">{n.number}</span>
                        <span className="text-[10px] font-bold text-violet-700">{n.brake}B</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: UNORDERED RUMBLE / REVERSE FAMILIES */}
          {activeTab === 'families' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-2xs space-y-3">
              <div>
                <h3 className="text-xs sm:text-sm font-black text-slate-900">
                  {is2D
                    ? 'ပတ်လည် (R) ဂဏန်းအုပ်စု ထိပ်တန်း ၁၂ စု'
                    : 'ပတ်လည် (Todd) ဂဏန်းအုပ်စု ထိပ်တန်း ၁၂ စု'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  အစီအစဉ်မခွဲဘဲ ဂဏန်းတူအုပ်စုတစ်ခုလုံး၏ စုပေါင်း Probability (%) နှင့် အကြိမ်ရေကို တွက်ချက်ပြသထားပါသည်
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {analysis.topFamilies.map((fam, idx) => (
                  <div
                    key={fam.key}
                    className={`rounded-2xl p-3 border ${idx < 3 ? accentSoftBg : 'bg-slate-50 border-slate-200'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black font-mono text-slate-400">
                          #{idx + 1}
                        </span>
                        <span className="text-lg font-black font-mono text-slate-900 tracking-wider">
                          {fam.key}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {fam.permCount}-way
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(fam.permutations.join(' '))}
                        className="p-1 rounded-lg hover:bg-white text-slate-500 hover:text-slate-800 cursor-pointer"
                        title="အုပ်စုလိုက် ကူးယူမည်"
                      >
                        {copiedNum === fam.permutations.join(' ') ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[11px] mt-1.5 font-mono">
                      <span className={`font-black ${accentText}`}>
                        {fam.probabilityPct.toFixed(2)}%
                      </span>
                      <span className="text-slate-500">
                        (Base {fam.theoreticalPct.toFixed(2)}%)
                      </span>
                      <span className="text-slate-700 font-bold">{fam.count} ခါ</span>
                    </div>

                    <div className="flex flex-wrap gap-1 mt-2">
                      {fam.permutations.map((p) => (
                        <span
                          key={p}
                          className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono font-bold text-slate-700"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: POSITION DIGITS, BRAKE, PARITY & PATTERNS */}
          {activeTab === 'positions' && (
            <div className="space-y-4">
              <div className={`grid grid-cols-1 ${is2D ? 'md:grid-cols-2' : 'lg:grid-cols-3'} gap-3`}>
                {analysis.positions.map((pos) => {
                  const maxPct = Math.max(...pos.digits.map((d) => d.probabilityPct), 12);
                  return (
                    <div
                      key={pos.label}
                      className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-slate-900">{pos.label}</div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            χ²={pos.chiSquare.toFixed(2)} • p={pos.pValue.toFixed(3)} • H=
                            {pos.entropyBits.toFixed(2)}b
                          </div>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono">
                          Last: {pos.lastDigit}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {pos.digits.map((d) => {
                          const isHigh = d.zScore >= 1.2;
                          const isLow = d.zScore <= -1.2;
                          return (
                            <div key={d.digit} className="flex items-center gap-2 text-[11px]">
                              <span className="w-5 font-mono font-black text-slate-900 text-center">
                                {d.digit}
                              </span>
                              <div className="flex-1 h-4 bg-slate-100 rounded-md overflow-hidden relative">
                                <div
                                  className={`h-full rounded-md ${
                                    isHigh
                                      ? accentBg
                                      : isLow
                                      ? 'bg-slate-400'
                                      : is2D
                                      ? 'bg-teal-400'
                                      : 'bg-indigo-400'
                                  }`}
                                  style={{ width: `${(d.probabilityPct / maxPct) * 100}%` }}
                                />
                                <div
                                  className="absolute top-0 bottom-0 w-px bg-slate-900/40"
                                  style={{ left: `${(10 / maxPct) * 100}%` }}
                                />
                              </div>
                              <span className="w-12 text-right font-mono font-bold text-slate-800">
                                {d.probabilityPct.toFixed(1)}%
                              </span>
                              <span
                                className="w-12 text-right font-mono text-[10px] text-violet-700"
                                title={`Markov P(${d.digit} | ${pos.lastDigit})`}
                              >
                                M:{d.markovNextPct.toFixed(1)}%
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 shadow-2xs">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-black text-slate-900">
                    ဘရိတ် / ပေါင်းခြင်း (Brake = Σdigits mod 10)
                  </h3>
                  <span className="text-[10px] text-slate-500 font-mono">Expected: 10.0%</span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                  {analysis.brakes.map((b) => {
                    const high = b.pct > 10.6;
                    return (
                      <div
                        key={b.key}
                        className={`rounded-xl p-2 text-center border ${
                          high ? accentSoftBg : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="text-xs font-black font-mono text-slate-900">{b.label}</div>
                        <div className={`text-[11px] font-black font-mono ${high ? accentText : 'text-slate-700'}`}>
                          {b.pct.toFixed(1)}%
                        </div>
                        <div className="text-[9px] text-slate-500 font-mono">{b.count} ခါ</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2">
                  <h3 className="text-xs font-black text-slate-900">စုံ/မ ဖြန့်ဝေမှု (Parity)</h3>
                  {analysis.parities.map((p) => (
                    <div key={p.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-700">{p.label}</span>
                        <span className="font-mono text-slate-900 font-bold">
                          {p.pct.toFixed(1)}%{' '}
                          <span className="text-slate-400 font-normal">
                            (Exp {p.expectedPct.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${accentBg}`}
                          style={{ width: `${Math.min(100, p.pct * 2)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2">
                  <h3 className="text-xs font-black text-slate-900">
                    ပုံစံအမျိုးအစား (Pattern Share)
                  </h3>
                  {analysis.patterns.map((p) => (
                    <div key={p.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-700">{p.label}</span>
                        <span className="font-mono text-slate-900 font-bold">
                          {p.pct.toFixed(1)}%{' '}
                          <span className="text-slate-400 font-normal">
                            (Exp {p.expectedPct.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-700"
                          style={{ width: `${Math.min(100, p.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: METHODOLOGY & RECENT DRAW HISTORY TAPE */}
          {activeTab === 'method' && (
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 space-y-1 leading-relaxed">
                  <div className="font-black">သင်္ချာဆိုင်ရာ အရေးကြီးမှတ်ချက် (Statistical Notice)</div>
                  <p>
                    ဇီးကွက် နှင့် အိုးစည်လေး ထွက်ဂဏန်းများသည် လွတ်လပ်သော ကျပန်းဖြစ်စဉ် (i.i.d. stochastic process) ဖြစ်သောကြောင့် ဤတွက်ချက်မှုသည် လွန်ခဲ့သောကာလမှ အချက်အလက်များအပေါ် အခြေခံသည့် <strong>Probability နှင့် Possibility ခန့်မှန်းအကဲဖြတ်ချက်သာ</strong> ဖြစ်ပြီး နောက်ထွက်ဂဏန်းကို အာမခံနိုင်ခြင်း မရှိပါ။ (Gambler&apos;s Fallacy အရ မထွက်ကြာသော ဂဏန်းတစ်ခုသည် ပိုမိုသေချာသည်ဟု မဆိုလိုပါ။)
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
                <h3 className="text-xs sm:text-sm font-black text-slate-900">
                  တွက်ချက်မှု ပုံသေနည်း ၅ မျိုး (Strategy: {strategy})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
                  {[
                    { name: 'Bayesian Posterior', w: STRATEGY_WEIGHTS[strategy].bayesian, formula: '(c + α) / (N + Mα)' },
                    { name: 'Recency Decay', w: STRATEGY_WEIGHTS[strategy].recency, formula: 'Σ exp(-λt) / Z' },
                    { name: 'Positional Product', w: STRATEGY_WEIGHTS[strategy].positional, formula: 'Π P_pos(d_p)' },
                    { name: 'Markov Transition', w: STRATEGY_WEIGHTS[strategy].markov, formula: 'P(d_t | d_{t-1})' },
                    { name: 'Gap / Hazard CDF', w: STRATEGY_WEIGHTS[strategy].gap, formula: '1-(1-1/M)^(g+1)' }
                  ].map((m) => (
                    <div key={m.name} className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <div className="font-black text-slate-800">{m.name}</div>
                      <div className={`text-base font-black font-mono mt-0.5 ${accentText}`}>
                        {Math.round(m.w * 100)}%
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">{m.formula}</div>
                    </div>
                  ))}
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] text-slate-700 space-y-1">
                  <div>
                    <strong>Monte Carlo 10,000-Trial Simulation:</strong> တွက်ချက်ထားသော Ensemble Posterior ဖြန့်ဝေမှုအပေါ် Seeded Mulberry32 PRNG ဖြင့် <strong>10,000 ကြိမ်</strong> ထပ်မံ စမ်းသပ်ထုတ်ယူပြီး ဂဏန်းတစ်ခုချင်းစီ၏ ကျရောက်ကြိမ် (MC10k) နှင့် <strong>Wilson 95% Confidence Interval</strong> ကို တွက်ချက်ပြသထားပါသည် ({analysis.simulation.elapsedMs} ms)။
                  </div>
                  <div className="text-slate-500">
                    ဒေတာရင်းမြစ်:{' '}
                    {is2D
                      ? `ဇီးကွက် မနက် ၁၂:၀၁ နှင့် ညနေ ၄:၃၀ သီးသန့် (${dataset2D.length.toLocaleString()} ကြိမ် + တိုက်ရိုက်စုစည်း + မိမိပွဲစဉ်များ) — ကျန်အချိန်များအားလုံးကို ဖယ်ထုတ်ထားပါသည်`
                      : `ထိုင်းတရားဝင် GLO ဆုမှတ်တမ်း (တရားဝင် ၁၀,၀၀၀ ကြိမ် အထိ + မိမိပွဲစဉ်များ)`}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-2.5">
                <h3 className="text-xs sm:text-sm font-black text-slate-900">
                  နောက်ဆုံးအသုံးပြုထားသော ထွက်ဂဏန်း ၃၀ ကြိမ် (Sample Head)
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {analysis.recentDraws.map((d, idx) => (
                    <div
                      key={`${d.date}-${d.slot}-${idx}`}
                      className="bg-slate-50 border border-slate-200 rounded-xl p-2 text-center"
                    >
                      <div className="text-sm font-black font-mono text-slate-900">{d.number}</div>
                      <div className="text-[9px] font-mono text-slate-500">{d.date.slice(5)}</div>
                      <div className="text-[9px] font-bold text-slate-400">
                        {formatSlotLabel(d.slot)}
                        {d.source === 'local' ? ' ★' : d.source === 'live' ? ' •' : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
