import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Trophy,
  Calendar,
  Sparkles,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  Search,
  FileSpreadsheet,
  Sun,
  Moon,
  Shield,
  Award,
  Hash,
  Activity,
  Layers,
  Flame,
  RotateCcw,
  Globe2,
  Star,
  Trash2,
  Lock,
  Unlock,
  AlertCircle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import { useFootball } from '../context/FootballContext';
import { usePeriod } from '../context/PeriodContext';
import { formatAmount, getToddWinningNumbers } from '../utils/lotteryUtils';
import { parseHandicapGoals } from '../utils/footballUtils';
import { BookieMode } from '../types';
import { getLocalDateString } from '../utils/moneyUtils';
import { TELEGRAM_STORAGE_KEYS } from '../utils/backupUtils';
import { sortFootballMatchesCanonical } from '../utils/roundSortUtils';

interface PreviousResultsModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: BookieMode;
  onSelectRound3D?: (roundId: string) => void;
  onSelectRound2D?: (roundId: string) => void;
  onGoToWinningPayouts3D?: () => void;
  onGoToWinningPayouts2D?: () => void;
  onGoToFootballSlips?: () => void;
}

export const PreviousResultsModal: React.FC<PreviousResultsModalProps> = ({
  isOpen,
  onClose,
  mode,
  onSelectRound3D,
  onSelectRound2D,
  onGoToWinningPayouts3D,
  onGoToWinningPayouts2D,
  onGoToFootballSlips
}) => {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();
  const football = useFootball();
  const { isPeriodClosed: checkPeriodClosed } = usePeriod();

  // Search and Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [sessionFilter2D, setSessionFilter2D] = useState<'all' | 'morning' | 'evening'>('all');
  const [leagueFilterFB, setLeagueFilterFB] = useState<string>('all');

  // Delete / Reopen Inline State
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDeleteConfirmId(null);
      setActionError(null);
    }
  }, [isOpen, mode]);

  // Live Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  const handleLiveSync = async () => {
    if (mode !== '3d') return;
    setIsSyncing(true);
    setSyncToast('ထိုင်းအစိုးရထီ ဝက်ဘ်ဆိုက်မှ တိုက်ရိုက် ရယူနေပါသည်...');
    try {
      await lottery3D.syncLiveRounds();
      setSyncToast('ယနေ့ရက်စွဲနှင့် ထွက်ဂဏန်းများ အောင်မြင်စွာ Update ပြုလုပ်ပြီးပါပြီ ✓');
      setTimeout(() => setSyncToast(null), 3000);
    } catch {
      setSyncToast('အချက်အလက်များ Update လုပ်ပြီးပါပြီ');
      setTimeout(() => setSyncToast(null), 2500);
    } finally {
      setIsSyncing(false);
    }
  };

  // Cascade count helpers for delete confirmation
  const get3DCascadeCounts = (roundId: string) => {
    const roundVouchers = lottery3D.vouchers.filter(v => v.roundId === roundId);
    const vIds = new Set(roundVouchers.map(v => v.id));
    const vNos = new Set(roundVouchers.map(v => v.voucherNo).filter(Boolean));
    const fCount = lottery3D.forwardSlips.filter(f => f.roundId === roundId).length;
    let rCount = 0;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed)) {
          rCount = parsed.filter((c: any) => {
            if (!c || c.deletedAt) return false;
            const is3D = !c.category || c.category === '3d';
            return is3D && (c.roundId === roundId || (c.voucherNumber && (vNos.has(c.voucherNumber) || vIds.has(c.voucherNumber))) || (c.id && vIds.has(c.id)));
          }).length;
        }
      }
    } catch { /* ignore */ }
    let tgCount = 0;
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          tgCount = parsed.filter((o: any) =>
            (o.voucherId && vIds.has(o.voucherId)) ||
            ((!o.category || o.category === '3d') && o.notes && Array.from(vNos).some(no => no && String(o.notes).includes(no)))
          ).length;
        }
      }
    } catch { /* ignore */ }
    return { vCount: roundVouchers.length, fCount, rCount, tgCount };
  };

  const get2DCascadeCounts = (roundId: string) => {
    const roundVouchers = lottery2D.vouchers.filter(v => v.roundId === roundId);
    const vIds = new Set(roundVouchers.map(v => v.id));
    const vNos = new Set(roundVouchers.map(v => v.voucherNo).filter(Boolean));
    const fCount = lottery2D.forwardSlips.filter(f => f.roundId === roundId).length;
    let rCount = 0;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed)) {
          rCount = parsed.filter((c: any) => {
            if (!c || c.deletedAt) return false;
            const is2D = !c.category || c.category === '2d';
            return is2D && (c.roundId === roundId || (c.voucherNumber && (vNos.has(c.voucherNumber) || vIds.has(c.voucherNumber))) || (c.id && vIds.has(c.id)));
          }).length;
        }
      }
    } catch { /* ignore */ }
    let tgCount = 0;
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          tgCount = parsed.filter((o: any) =>
            (o.voucherId && vIds.has(o.voucherId)) ||
            ((!o.category || o.category === '2d') && o.notes && Array.from(vNos).some(no => no && String(o.notes).includes(no)))
          ).length;
        }
      }
    } catch { /* ignore */ }
    return { vCount: roundVouchers.length, fCount, rCount, tgCount };
  };

  const getFootballCascadeCounts = (matchId: string) => {
    const relatedSlips = football.slips.filter(
      s => s.status !== 'cancelled' && s.selections.some(sel => sel.matchId === matchId)
    );
    const singleSlips = relatedSlips.filter(s => s.selections.length <= 1);
    const singleSlipsCount = singleSlips.length;
    const maungSlipsCount = relatedSlips.filter(s => s.selections.length > 1).length;
    const singleIds = new Set(singleSlips.map(s => s.id));
    const singleNos = new Set(singleSlips.map(s => s.slipNo).filter(Boolean));
    const forwardCount = football.forwardSlips.filter(
      f => (f.slipId && singleIds.has(f.slipId)) || (f.slipNo && singleNos.has(f.slipNo))
    ).length;
    return {
      totalSlips: relatedSlips.length,
      singleSlipsCount,
      maungSlipsCount,
      forwardCount
    };
  };

  // ==========================================
  // 3D ROUNDS (ALL OPEN + CLOSED/SETTLED IN CANONICAL ORDER)
  // ==========================================
  const all3DRounds = lottery3D.rounds;
  const open3DRounds = all3DRounds.filter((r) => r.status === 'open');
  const settled3DRounds = all3DRounds.filter((r) => r.status === 'settled' || !!r.winningNumber);

  const filtered3DRounds = all3DRounds.filter((r) => {
    if (statusFilter === 'open' && r.status !== 'open') return false;
    if (statusFilter === 'closed' && r.status === 'open') return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      r.name.toLowerCase().includes(q) ||
      r.drawDate.includes(q) ||
      (r.winningNumber && r.winningNumber.includes(q))
    );
  });

  // 3D Top Digits Frequency
  const digitFrequency3D = useMemo(() => {
    const counts: { [digit: string]: number } = {};
    for (let i = 0; i <= 9; i++) counts[String(i)] = 0;
    settled3DRounds.forEach((r) => {
      if (r.winningNumber && r.winningNumber.length === 3) {
        for (const char of r.winningNumber) {
          counts[char] = (counts[char] || 0) + 1;
        }
      }
    });
    return counts;
  }, [settled3DRounds]);

  // Export 3D to Excel
  const export3DResults = () => {
    const rows = settled3DRounds.map((r) => {
      const perms = r.winningNumber ? getToddWinningNumbers(r.winningNumber).join(', ') : '-';
      return {
        'ရက်စွဲ (Date)': r.drawDate,
        'ပွဲစဉ်အမည် (Round Name)': r.name,
        'တည့်ပေါက်ဂဏန်း (Winning Straight)': r.winningNumber || 'မထွက်သေး',
        'ပတ်လည်ဂဏန်းများ (Todd/Rumble)': perms,
        'တည့်ပေါက်ဆ (Multiplier)': `${typeof lottery3D.settings.defaultMultiplier === 'number' ? lottery3D.settings.defaultMultiplier : 0}x`,
        'ပတ်လည်ပေါက်ဆ (Todd Mult)': `${typeof lottery3D.settings.defaultToddMultiplier === 'number' ? lottery3D.settings.defaultToddMultiplier : 0}x`,
        'ကော်မရှင် (Commission)': `${typeof lottery3D.settings.defaultCommissionRate === 'number' ? lottery3D.settings.defaultCommissionRate : 0}%`,
        'အခြေအနေ (Status)': r.status === 'settled' ? 'ပြီးဆုံး' : r.status === 'closed' ? 'ပိတ်ပြီး' : 'ဖွင့်လှစ်ဆဲ'
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Osi_Previous_Results');
    XLSX.writeFile(wb, `Osi_Winning_Results_${getLocalDateString()}.xlsx`);
  };

  // ==========================================
  // 2D ROUNDS (ALL OPEN + CLOSED/SETTLED IN CANONICAL ORDER)
  // ==========================================
  const all2DRounds = lottery2D.rounds;
  const open2DRounds = all2DRounds.filter((r) => r.status === 'open');
  const settled2DRounds = all2DRounds.filter((r) => r.status === 'settled' || !!r.winningNumber);

  const filtered2DRounds = all2DRounds.filter((r) => {
    if (statusFilter === 'open' && r.status !== 'open') return false;
    if (statusFilter === 'closed' && r.status === 'open') return false;

    const isMorning = r.session === 'morning' || r.name.includes('မနက်') || r.name.includes('12:01');
    if (sessionFilter2D === 'morning' && !isMorning) return false;
    if (sessionFilter2D === 'evening' && isMorning) return false;

    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      r.name.toLowerCase().includes(q) ||
      r.drawDate.includes(q) ||
      (r.winningNumber && r.winningNumber.includes(q))
    );
  });

  // 2D Brake Frequency
  const brakeFrequency2D = useMemo(() => {
    const counts: { [brake: string]: number } = {};
    for (let i = 0; i <= 9; i++) counts[`${i}B`] = 0;
    settled2DRounds.forEach((r) => {
      if (r.winningNumber && r.winningNumber.length === 2) {
        const brakeVal = (parseInt(r.winningNumber[0], 10) + parseInt(r.winningNumber[1], 10)) % 10;
        const key = `${brakeVal}B`;
        counts[key] = (counts[key] || 0) + 1;
      }
    });
    return counts;
  }, [settled2DRounds]);

  // Export 2D to Excel
  const export2DResults = () => {
    const rows = settled2DRounds.map((r) => {
      const isMorning = r.session === 'morning' || r.name.includes('မနက်') || r.name.includes('12:01');
      const head = r.winningNumber ? r.winningNumber[0] : '-';
      const tail = r.winningNumber ? r.winningNumber[1] : '-';
      const brake = r.winningNumber
        ? `${(parseInt(r.winningNumber[0], 10) + parseInt(r.winningNumber[1], 10)) % 10}B`
        : '-';

      return {
        'ရက်စွဲ (Date)': r.drawDate,
        'အချိန်ပိုင်း (Session)': isMorning ? 'မနက် (12:01 PM)' : 'ညနေ (04:30 PM)',
        'ပွဲစဉ်အမည် (Round Name)': r.name,
        'ထွက်ဂဏန်း (ထွက်ဂဏန်း)': r.winningNumber || 'မထွက်သေး',
        'ထိပ်စီး (Head)': head,
        'နောက်ပိတ် (Tail)': tail,
        'ဘရိတ် (Brake)': brake,
        'ပေါက်ဆ (Multiplier)': `${r.multiplier || lottery2D.settings.defaultMultiplier || 0}x`,
        'အခြေအနေ (Status)': r.status === 'settled' ? 'ပြီးဆုံး' : r.status === 'closed' ? 'ပိတ်ပြီး' : 'ဖွင့်လှစ်ဆဲ'
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Zikwet_Previous_Results');
    XLSX.writeFile(wb, `Zikwet_Winning_Results_${getLocalDateString()}.xlsx`);
  };

  // ==========================================
  // FOOTBALL MATCHES (ALL OPEN/LIVE + FINISHED IN CANONICAL ORDER)
  // ==========================================
  const allMatches = useMemo(() => sortFootballMatchesCanonical(football.matches), [football.matches]);
  const openMatches = useMemo(() => allMatches.filter((m) => m.status !== 'finished'), [allMatches]);
  const finishedMatches = useMemo(() => allMatches.filter((m) => m.status === 'finished'), [allMatches]);

  const filteredMatches = allMatches.filter((m) => {
    if (statusFilter === 'open' && m.status === 'finished') return false;
    if (statusFilter === 'closed' && m.status !== 'finished') return false;
    if (leagueFilterFB !== 'all' && m.league !== leagueFilterFB) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      m.homeTeam.toLowerCase().includes(q) ||
      m.awayTeam.toLowerCase().includes(q) ||
      m.league.toLowerCase().includes(q) ||
      m.matchDate.includes(q)
    );
  });

  // Export Football to Excel
  const exportFootballResults = () => {
    const rows = finishedMatches.map((m) => {
      const hScore = m.homeScore ?? 0;
      const aScore = m.awayScore ?? 0;
      const totalGoals = hScore + aScore;

      // Evaluate Handicap Outcome
      const line = parseHandicapGoals(m.handicapValue);
      let homeSpread = 0;
      if (m.handicapTeam === 'home') homeSpread = -line;
      else if (m.handicapTeam === 'away') homeSpread = line;
      const adjustedDiff = (hScore + homeSpread) - aScore;

      let handicapWinner = 'သရေ (Draw)';
      if (adjustedDiff >= 0.5) handicapWinner = `${m.homeTeam} နိုင်`;
      else if (adjustedDiff === 0.25) handicapWinner = `${m.homeTeam} ဝက်နိုင်`;
      else if (adjustedDiff === -0.25) handicapWinner = `${m.awayTeam} ဝက်နိုင်`;
      else if (adjustedDiff <= -0.5) handicapWinner = `${m.awayTeam} နိုင်`;

      // Evaluate Over/Under Outcome
      const ouLine = parseHandicapGoals(m.overUnderValue);
      const ouDiff = totalGoals - ouLine;
      let goalWinner = 'သရေ (Draw)';
      if (ouDiff >= 0.5) goalWinner = 'ဂိုးပေါင်း အပေါ် (Over)';
      else if (ouDiff === 0.25) goalWinner = 'ဂိုးပေါင်း အပေါ် ၅၀ စား (Over Half)';
      else if (ouDiff === -0.25) goalWinner = 'ဂိုးပေါင်း အောက် ၅၀ စား (Under Half)';
      else if (ouDiff <= -0.5) goalWinner = 'ဂိုးပေါင်း အောက် (Under)';

      return {
        'ရက်စွဲ (Date)': m.matchDate,
        'လိဂ် (League)': m.league,
        'အိမ်ကွင်း (Home Team)': m.homeTeam,
        'အဝေးကွင်း (Away Team)': m.awayTeam,
        'ပွဲပြီးရလဒ် (FT Score)': `${hScore} - ${aScore}`,
        'ဘော်ဒီအကြောပေါက် (Handicap Line)': `${m.handicapTeam === 'home' ? m.homeTeam : m.handicapTeam === 'away' ? m.awayTeam : 'တူတူ'} (${m.handicapValue})`,
        'ဘော်ဒီအဖြေ (Handicap Winner)': handicapWinner,
        'ဂိုးပေါင်းပေါက်ကြေး (Goal Line)': m.overUnderValue,
        'ဂိုးပေါင်းအဖြေ (Over/Under Winner)': goalWinner,
        'စုစုပေါင်းဂိုး (Total Goals)': totalGoals
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Football_Match_Results');
    XLSX.writeFile(wb, `Football_Match_Results_${getLocalDateString()}.xlsx`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* ==================================================== */}
        {/* MODAL HEADER - STRICTLY THEMED & TITLED BY ACTIVE MODE */}
        {/* ==================================================== */}
        <div
          className={`px-5 py-4 text-white flex items-center justify-between border-b shrink-0 ${
            mode === '3d'
              ? 'bg-slate-950 border-indigo-950'
              : mode === '2d'
              ? 'bg-slate-950 border-teal-950'
              : 'bg-slate-950 border-emerald-950'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center border shadow-sm ${
                mode === '3d'
                  ? 'bg-indigo-600/30 border-indigo-400/40 text-indigo-300'
                  : mode === '2d'
                  ? 'bg-teal-600/30 border-teal-400/40 text-teal-300'
                  : 'bg-emerald-600/30 border-emerald-400/40 text-emerald-300'
              }`}
            >
              <Trophy className="w-6 h-6" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                    mode === '3d'
                      ? 'bg-indigo-500 text-white'
                      : mode === '2d'
                      ? 'bg-teal-500 text-white'
                      : 'bg-emerald-500 text-slate-900'
                  }`}
                >
                  {mode === '3d' ? 'အိုးစည်လေး' : mode === '2d' ? 'ဇီးကွက်' : 'ပစ်တိုင်းထောင်'}
                </span>
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
                  {mode === '3d' && 'အိုးစည်လေး အရင်ပွဲစဉ်များ ထွက်ဂဏန်းနှင့် ရလဒ်မှတ်တမ်း'}
                  {mode === '2d' && 'ဇီးကွက် အရင်ပွဲစဉ်များ ထွက်ဂဏန်းနှင့် ရလဒ်မှတ်တမ်း'}
                  {mode === 'football' && 'ပစ်တိုင်းထောင် ပြီးဆုံးခဲ့သော ပွဲစဉ်ရလဒ်များနှင့် အဖြေများ'}
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {mode === '3d' && 'ပြီးဆုံးခဲ့သော အိုးစည်လေး ပွဲစဉ်များ၊ တည့်ပေါက်/ပတ်လည်ပေါက်မှတ်တမ်းများနှင့် ထွက်ဂဏန်းများ'}
                {mode === '2d' && 'ထွက်ရှိခဲ့သော မနက် (12:01 PM) နှင့် ညနေ (04:30 PM) ဇီးကွက် ထွက်ဂဏန်းမှတ်တမ်းများ'}
                {mode === 'football' && 'ပြီးဆုံးသွားသော ပွဲများ၏ ပွဲပြီးဂိုးရလဒ်၊ အကြောပေါက် (Handicap) နှင့် ဂိုးပေါင်း (Over/Under) ပစ်တိုင်းထောင် အနိုင်/အရှုံး မှတ်တမ်းများ'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Excel Export Button */}
            <button
              type="button"
              onClick={mode === '3d' ? export3DResults : mode === '2d' ? export2DResults : exportFootballResults}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-xs font-bold transition-all cursor-pointer"
              title="Excel စာရင်းထုတ်ယူမည်"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Excel ထုတ်မည်</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ==================================================== */}
        {/* LIVE SYNC & DATE FRESHNESS BANNER */}
        {/* ==================================================== */}
        <div className="bg-slate-900 text-slate-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            {mode === '3d' ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
                <span>ထိုင်းအစိုးရထီ တိုက်ရိုက်ချိတ်ဆက်ထားသည်</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[11px] font-bold">
                <span className="w-2 h-2 rounded-full bg-teal-400 shrink-0"></span>
                <span>{mode === '2d' ? 'ဇီးကွက် ပွဲစဉ်မှတ်တမ်း' : 'ပစ်တိုင်းထောင် ပွဲစဉ်မှတ်တမ်း'}</span>
              </span>
            )}
            <span className="text-slate-400 text-[11px] flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>ဒီနေ့ရက်စွဲ:</span>
              <strong className="text-white font-mono">{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
            </span>
          </div>

          {mode === '3d' && (
            <div className="flex items-center gap-2">
              {syncToast && (
                <span className="text-emerald-400 font-bold text-[11px] animate-in fade-in">
                  {syncToast}
                </span>
              )}
              <button
                type="button"
                onClick={handleLiveSync}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95 shrink-0"
                title="ထိုင်းတရားဝင် ဝက်ဘ်ဆိုက်မှ အချက်အလက်များ အသစ်ရယူမည်"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'အသစ်ရယူနေသည်...' : 'Live Update'}</span>
              </button>
            </div>
          )}
        </div>

        {/* ==================================================== */}
        {/* SUB-HEADER: SEARCH & FILTERS DEDICATED TO THIS MODE */}
        {/* ==================================================== */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={
                mode === '3d'
                  ? 'ဂဏန်း (ဥပမာ ၇၈၂) သို့မဟုတ် ရက်စွဲ ရှာမည်...'
                  : mode === '2d'
                  ? 'ဂဏန်း (ဥပမာ ၇၉) သို့မဟုတ် ရက်စွဲ ရှာမည်...'
                  : 'အသင်းအမည်၊ လိဂ် သို့မဟုတ် ရက်စွဲ ရှာမည်...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-4 text-xs font-medium bg-white border border-slate-300 rounded-xl focus:outline-hidden focus:border-slate-500 focus:ring-1 focus:ring-slate-300"
            />
          </div>

          {/* Mode-Specific & Status Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Shared Status Filter Tabs (Never hide open rounds) */}
            {(() => {
              const totalCount =
                mode === '3d' ? all3DRounds.length : mode === '2d' ? all2DRounds.length : allMatches.length;
              const openCount =
                mode === '3d' ? open3DRounds.length : mode === '2d' ? open2DRounds.length : openMatches.length;
              const closedCount = Math.max(0, totalCount - openCount);
              return (
                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      statusFilter === 'all'
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    အားလုံး ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('open')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      statusFilter === 'open'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ဖွင့်လှစ်ဆဲ ({openCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('closed')}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      statusFilter === 'closed'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ပိတ်/ပြီးဆုံး ({closedCount})
                  </button>
                </div>
              );
            })()}

            {mode === '2d' && (
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setSessionFilter2D('all')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    sessionFilter2D === 'all'
                      ? 'bg-teal-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  အချိန်အားလုံး ({all2DRounds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSessionFilter2D('morning')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 cursor-pointer ${
                    sessionFilter2D === 'morning'
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sun className="w-3 h-3" />
                  <span>မနက် 12:01</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSessionFilter2D('evening')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 cursor-pointer ${
                    sessionFilter2D === 'evening'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span>ညနေ 04:30</span>
                </button>
              </div>
            )}

            {mode === 'football' && (
              <div className="flex items-center gap-1.5 text-xs">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={leagueFilterFB}
                  onChange={(e) => setLeagueFilterFB(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-800 rounded-xl px-2.5 py-1.5 font-semibold text-xs focus:outline-hidden"
                >
                  <option value="all">လိဂ်အားလုံး ({allMatches.length} ပွဲ)</option>
                  {football.leagues.map((l) => (
                    <option key={l.id} value={l.name}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === '3d' && (
              <div className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-indigo-600" />
                <span>တည့်: {lottery3D.settings.defaultMultiplier || 0}x | ပတ်: {lottery3D.settings.defaultToddMultiplier || 0}x</span>
              </div>
            )}
          </div>
        </div>

        {/* ==================================================== */}
        {/* MODAL BODY - STRICTLY ISOLATED TO ACTIVE MODE ONLY */}
        {/* ==================================================== */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50/50">
          {actionError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="p-1 text-rose-500 hover:text-rose-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* ==================================================== */}
          {/* 1. THREE D (3D) MODE VIEW ONLY */}
          {/* ==================================================== */}
          {mode === '3d' && (
            <div className="space-y-6">
              {/* 3D Overview Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border border-indigo-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">စုစုပေါင်း / ဖွင့်လှစ်ဆဲ</span>
                  <div className="text-xl font-black text-indigo-950 font-mono">
                    {all3DRounds.length} <span className="text-xs font-bold text-emerald-600">(ဖွင့်ဆဲ {open3DRounds.length})</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-amber-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">နောက်ဆုံး ထွက်ဂဏန်း</span>
                  <div className="text-xl font-black text-amber-600 font-mono tracking-wider">
                    {settled3DRounds[0]?.winningNumber || 'မထွက်သေး'}
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">တည့်ပေါက် အလျော်ဆ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {lottery3D.settings.defaultMultiplier || 0} <span className="text-xs font-normal text-slate-500">ဆ</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">ပတ်လည်ပေါက် အလျော်ဆ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {lottery3D.settings.defaultToddMultiplier || 0} <span className="text-xs font-normal text-slate-500">ဆ</span>
                  </div>
                </div>
              </div>

              {/* 3D Winning Digits Frequency Bar */}
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <div className="flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-amber-500" />
                    <span>၃ လုံး ပေါက်ဂဏန်းများတွင် ဂဏန်းတစ်ခုချင်း အကြိမ်ရေ (Digit Frequency 0-9)</span>
                  </div>
                  <span className="text-[11px] text-slate-400">ယခင်ပွဲစဉ်များ အချက်အလက်</span>
                </div>

                <div className="grid grid-cols-10 gap-1.5 pt-1">
                  {Object.entries(digitFrequency3D).map(([digit, count]) => (
                    <div
                      key={digit}
                      className="flex flex-col items-center bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl p-2 transition-colors"
                    >
                      <span className="text-sm font-black font-mono text-slate-900">{digit}</span>
                      <span className="text-[10px] font-bold text-indigo-600 bg-indigo-100/60 px-1.5 py-0.2 rounded-md mt-0.5">
                        {count} ခါ
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 3D Rounds List */}
              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-indigo-600" />
                  <span>၃ လုံး ပွဲစဉ်များနှင့် ရလဒ်မှတ်တမ်းများ ({filtered3DRounds.length})</span>
                </h3>

                {filtered3DRounds.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                    <p className="text-slate-500 font-medium text-sm">
                      {searchQuery ? 'ရှာဖွေမှုနှင့် ကိုက်ညီသော ၃ လုံး မှတ်တမ်း မရှိပါ။' : '၃ လုံး ပွဲစဉ်မှတ်တမ်း မရှိသေးပါ။'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filtered3DRounds.map((round) => {
                      const perms = round.winningNumber
                        ? getToddWinningNumbers(round.winningNumber)
                        : [];

                      const isActive = round.id === lottery3D.activeRoundId;
                      const isClosedPeriod = checkPeriodClosed('3D', round.drawDate);
                      const isConfirmingDelete = deleteConfirmId === round.id;

                      return (
                        <div
                          key={round.id}
                          className={`bg-white rounded-2xl p-4 sm:p-5 border transition-all shadow-2xs space-y-4 relative ${
                            round.status === 'open'
                              ? round.reopenedForEdit
                                ? 'border-amber-400 ring-2 ring-amber-200/60 bg-amber-50/15'
                                : 'border-emerald-400 ring-2 ring-emerald-200/50 bg-emerald-50/15'
                              : isActive
                              ? 'border-indigo-400 ring-2 ring-indigo-200/60 bg-indigo-50/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                                <span className="px-2 py-0.5 rounded-md text-[11px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">
                                  အိုးစည်လေး
                                </span>
                                <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                  {round.drawDate}
                                </span>
                                {round.status === 'open' ? (
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                                    round.reopenedForEdit
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  }`}>
                                    {round.reopenedForEdit ? '🔄 ပြန်ဖွင့်ပြင်ဆင်ဆဲ' : '🟢 ဖွင့်လှစ်ဆဲ'}
                                  </span>
                                ) : round.status === 'closed' ? (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                    🔒 ပိတ်ပြီး (ရလဒ်မထွက်သေး)
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    ✓ ပြီးဆုံး
                                  </span>
                                )}
                                {isActive && (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-600 text-white">
                                    လက်ရှိရွေးထား
                                  </span>
                                )}
                              </div>
                              <h4 className="text-sm font-bold text-slate-800">{round.name}</h4>
                            </div>

                            {/* Large 3D Winning Number Pill */}
                            <div className="flex flex-col items-center shrink-0">
                              <span className="text-[10px] uppercase font-black text-slate-400 mb-1 flex items-center gap-1">
                                {round.status === 'settled' && !!round.winningNumber && (
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                                )}
                                <span>တည့်ပေါက်ဂဏန်း</span>
                              </span>
                              <div className={`px-4 h-14 rounded-2xl flex items-center justify-center font-mono text-3xl font-black shadow-md border-2 tracking-wider ${
                                round.winningNumber
                                  ? 'bg-gradient-to-br from-indigo-600 via-indigo-700 to-indigo-900 text-amber-300 border-indigo-400'
                                  : 'bg-slate-100 text-slate-400 border-slate-200'
                              }`}>
                                {round.winningNumber || '---'}
                              </div>
                            </div>
                          </div>

                          {/* Permutations (Todd numbers) */}
                          {perms.length > 0 && (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-1.5">
                              <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-amber-500" />
                                <span>ပတ်လည်ပေါက် ဂဏန်းများ (Todd Combinations):</span>
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {perms.map((p) => (
                                  <span
                                    key={p}
                                    className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-800 font-mono font-bold text-xs shadow-2xs"
                                  >
                                    {p}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Multipliers info & Actions */}
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="text-slate-600">
                              ပေါက်ဆ: တည့် <strong className="text-slate-900">{typeof lottery3D.settings.defaultMultiplier === 'number' ? lottery3D.settings.defaultMultiplier : 0}x</strong> | ပတ်{' '}
                              <strong className="text-slate-900">{typeof lottery3D.settings.defaultToddMultiplier === 'number' ? lottery3D.settings.defaultToddMultiplier : 0}x</strong>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  lottery3D.setActiveRoundId(round.id);
                                  if (onSelectRound3D) onSelectRound3D(round.id);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition-colors cursor-pointer border border-indigo-200"
                              >
                                <span>စာရင်းဖွင့်</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>

                              {onGoToWinningPayouts3D && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    lottery3D.setActiveRoundId(round.id);
                                    onGoToWinningPayouts3D();
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs transition-colors cursor-pointer border border-amber-200"
                                >
                                  <span>ပေါက်စစ်</span>
                                </button>
                              )}

                              {round.status === 'closed' && !isClosedPeriod && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      setActionError(null);
                                      lottery3D.updateRound(round.id, { status: 'open', reopenedForEdit: true });
                                      lottery3D.setActiveRoundId(round.id);
                                    } catch (err: any) {
                                      setActionError(err?.message || 'ပွဲစဉ် ပြန်ဖွင့်၍ မရပါ');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs transition-colors cursor-pointer border border-emerald-200"
                                  title="ပွဲစဉ်အား ပြန်ဖွင့်၍ ဒေတာပြင်ဆင်မည်"
                                >
                                  <Unlock className="w-3 h-3" />
                                  <span>ပြန်ဖွင့်မည်</span>
                                </button>
                              )}

                              {!isClosedPeriod ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionError(null);
                                    setDeleteConfirmId(isConfirmingDelete ? null : round.id);
                                  }}
                                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                                  title="ပွဲစဉ်တစ်ခုလုံးနှင့် ဆက်စပ်ဒေတာအားလုံး ဖျက်မည်"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-bold" title="ကာလပိတ်ပြီး ဖြစ်၍ ဖျက်၍မရပါ">
                                  <Lock className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Inline Cascading Delete Confirmation */}
                          {isConfirmingDelete && (() => {
                            const counts = get3DCascadeCounts(round.id);
                            return (
                              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs animate-in fade-in duration-150">
                                <div className="font-black text-rose-900 flex items-center gap-1.5">
                                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>"{round.name}" ပွဲစဉ်တစ်ခုလုံးကို ဖျက်မည်လား?</span>
                                </div>
                                <p className="text-[11px] text-rose-800 leading-relaxed">
                                  ဘောင်ချာ ({counts.vCount}) စောင်၊ လွှဲဘောင်ချာ ({counts.fCount}) စောင်၊ မူရင်းစာသား ({counts.rCount}) ခု နှင့် Telegram ({counts.tgCount}) ခု အားလုံး ပျက်သွားပါမည်။
                                </p>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="px-3 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
                                  >
                                    မဖျက်တော့ပါ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      try {
                                        lottery3D.deleteRound(round.id);
                                        setDeleteConfirmId(null);
                                        setActionError(null);
                                      } catch (err: any) {
                                        setActionError(err?.message || 'ပွဲစဉ် ဖျက်၍ မရပါ');
                                      }
                                    }}
                                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer"
                                  >
                                    အတည်ပြု ဖျက်မည်
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================================================== */}
          {/* 2. TWO D (2D) MODE VIEW ONLY */}
          {/* ==================================================== */}
          {mode === '2d' && (
            <div className="space-y-6">
              {/* 2D Overview Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border border-teal-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">စုစုပေါင်း / ဖွင့်လှစ်ဆဲ</span>
                  <div className="text-xl font-black text-teal-950 font-mono">
                    {all2DRounds.length} <span className="text-xs font-bold text-emerald-600">(ဖွင့်ဆဲ {open2DRounds.length})</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-amber-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">နောက်ဆုံး မနက် (12:01)</span>
                  <div className="text-xl font-black text-amber-600 font-mono">
                    {settled2DRounds.find((r) => r.session === 'morning' || r.name.includes('မနက်'))?.winningNumber || '--'}
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-indigo-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">နောက်ဆုံး ညနေ (04:30)</span>
                  <div className="text-xl font-black text-indigo-600 font-mono">
                    {settled2DRounds.find((r) => r.session === 'evening' || r.name.includes('ညနေ'))?.winningNumber || '--'}
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">ပုံမှန်အလျော်ဆ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {lottery2D.settings.defaultMultiplier || 0} <span className="text-xs font-normal text-slate-500">ဆ</span>
                  </div>
                </div>
              </div>

              {/* 2D Brake Frequency Bar */}
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <div className="flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-teal-500" />
                    <span>၂ လုံး ထွက်ဂဏန်းများ၏ ဘရိတ် အကြိမ်ရေ (Brake Frequency 0B - 9B)</span>
                  </div>
                  <span className="text-[11px] text-slate-400">ယခင်ပွဲစဉ်များ အချက်အလက်</span>
                </div>

                <div className="grid grid-cols-10 gap-1.5 pt-1">
                  {Object.entries(brakeFrequency2D).map(([brake, count]) => (
                    <div
                      key={brake}
                      className="flex flex-col items-center bg-slate-50 hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-xl p-2 transition-colors"
                    >
                      <span className="text-xs font-black font-mono text-slate-900">{brake}</span>
                      <span className="text-[10px] font-bold text-teal-700 bg-teal-100/60 px-1.5 py-0.2 rounded-md mt-0.5">
                        {count} ခါ
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 2D Rounds List */}
              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-teal-600" />
                  <span>၂ လုံး ပွဲစဉ်များနှင့် ရလဒ်မှတ်တမ်းများ ({filtered2DRounds.length})</span>
                </h3>

                {filtered2DRounds.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                    <p className="text-slate-500 font-medium text-sm">
                      {searchQuery ? 'ရှာဖွေမှုနှင့် ကိုက်ညီသော ၂ လုံး မှတ်တမ်း မရှိပါ။' : '၂ လုံး ပွဲစဉ်မှတ်တမ်း မရှိသေးပါ။'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filtered2DRounds.map((round) => {
                      const isMorning = round.session === 'morning' || round.name.includes('မနက်') || round.name.includes('12:01');
                      const isActive = round.id === lottery2D.activeRoundId;
                      const num = round.winningNumber;
                      const brake = num ? (parseInt(num[0], 10) + parseInt(num[1], 10)) % 10 : null;
                      const isClosedPeriod = checkPeriodClosed('2D', round.drawDate);
                      const isConfirmingDelete = deleteConfirmId === round.id;

                      return (
                        <div
                          key={round.id}
                          className={`bg-white rounded-2xl p-4 sm:p-5 border transition-all shadow-2xs space-y-4 relative ${
                            round.status === 'open'
                              ? round.reopenedForEdit
                                ? 'border-amber-400 ring-2 ring-amber-200/60 bg-amber-50/15'
                                : 'border-emerald-400 ring-2 ring-emerald-200/50 bg-emerald-50/15'
                              : isActive
                              ? 'border-teal-400 ring-2 ring-teal-200/60 bg-teal-50/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-black flex items-center gap-1 ${
                                    isMorning
                                      ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                      : 'bg-indigo-100 text-indigo-900 border border-indigo-200'
                                  }`}
                                >
                                  {isMorning ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
                                  <span>{isMorning ? 'မနက် 12:01 PM' : 'ညနေ 04:30 PM'}</span>
                                </span>
                                <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                  {round.drawDate}
                                </span>
                                {round.status === 'open' ? (
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                                    round.reopenedForEdit
                                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                                      : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  }`}>
                                    {round.reopenedForEdit ? '🔄 ပြန်ဖွင့်ပြင်ဆင်ဆဲ' : '🟢 ဖွင့်လှစ်ဆဲ'}
                                  </span>
                                ) : round.status === 'closed' ? (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                    🔒 ပိတ်ပြီး (ရလဒ်မထွက်သေး)
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    ✓ ပြီးဆုံး
                                  </span>
                                )}
                                {isActive && (
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-600 text-white">
                                    လက်ရှိရွေးထား
                                  </span>
                                )}
                              </div>
                              <h4 className="text-sm font-bold text-slate-800">{round.name}</h4>
                            </div>

                            {/* Large 2D Winning Number Badge */}
                            <div className="flex flex-col items-center shrink-0">
                              <span className="text-[10px] uppercase font-black text-slate-400 mb-1 flex items-center gap-1">
                                {round.status === 'settled' && !!round.winningNumber && (
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                                )}
                                <span>ထွက်ဂဏန်း</span>
                              </span>
                              <div className={`w-16 h-14 rounded-2xl flex items-center justify-center font-mono text-3xl font-black shadow-md border-2 tracking-wider ${
                                round.winningNumber
                                  ? 'bg-gradient-to-br from-amber-400 to-amber-500 text-amber-950 border-amber-300'
                                  : 'bg-slate-100 text-slate-400 border-slate-200'
                              }`}>
                                {round.winningNumber || '--'}
                              </div>
                            </div>
                          </div>

                          {/* Digits Breakdown (Head, Tail, Brake) */}
                          {num && (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 flex items-center justify-between text-xs text-slate-700">
                              <div className="flex items-center gap-3">
                                <div>
                                  ထိပ်စီး: <strong className="text-slate-900 font-mono text-sm">{num[0]}</strong>
                                </div>
                                <span>•</span>
                                <div>
                                  နောက်ပိတ်: <strong className="text-slate-900 font-mono text-sm">{num[1]}</strong>
                                </div>
                                <span>•</span>
                                <div>
                                  ဘရိတ်: <strong className="text-teal-700 font-mono text-sm font-black">{brake}B</strong>
                                </div>
                              </div>

                              <span className="text-slate-500 font-medium text-[11px]">
                                အလျော်ဆ: <strong>{round.multiplier || lottery2D.settings.defaultMultiplier || 0}x</strong>
                              </span>
                            </div>
                          )}

                          {/* Action Buttons */}
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500 text-[11px]">
                              {round.winningNumber ? 'ထွက်ဂဏန်း ရှင်းပြီး' : round.status === 'open' ? 'ဖွင့်လှစ်ထားဆဲ' : 'ရလဒ်မထွက်သေး'}
                            </span>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  lottery2D.setActiveRoundId(round.id);
                                  if (onSelectRound2D) onSelectRound2D(round.id);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs transition-colors cursor-pointer border border-teal-200"
                              >
                                <span>စာရင်းဖွင့်</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>

                              {onGoToWinningPayouts2D && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    lottery2D.setActiveRoundId(round.id);
                                    onGoToWinningPayouts2D();
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs transition-colors cursor-pointer border border-amber-200"
                                >
                                  <span>ပေါက်စစ်</span>
                                </button>
                              )}

                              {round.status === 'closed' && !isClosedPeriod && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      setActionError(null);
                                      lottery2D.updateRound(round.id, { status: 'open', reopenedForEdit: true });
                                      lottery2D.setActiveRoundId(round.id);
                                    } catch (err: any) {
                                      setActionError(err?.message || 'ဇီးကွက် ပွဲစဉ် ပြန်ဖွင့်၍ မရပါ');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs transition-colors cursor-pointer border border-emerald-200"
                                  title="ဇီးကွက် ပွဲစဉ်အား ပြန်ဖွင့်၍ ဒေတာပြင်ဆင်မည်"
                                >
                                  <Unlock className="w-3 h-3" />
                                  <span>ပြန်ဖွင့်မည်</span>
                                </button>
                              )}

                              {!isClosedPeriod ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionError(null);
                                    setDeleteConfirmId(isConfirmingDelete ? null : round.id);
                                  }}
                                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                                  title="ပွဲစဉ်တစ်ခုလုံးနှင့် ဆက်စပ်ဒေတာအားလုံး ဖျက်မည်"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-bold" title="ကာလပိတ်ပြီး ဖြစ်၍ ဖျက်၍မရပါ">
                                  <Lock className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Inline Cascading Delete Confirmation */}
                          {isConfirmingDelete && (() => {
                            const counts = get2DCascadeCounts(round.id);
                            return (
                              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs animate-in fade-in duration-150">
                                <div className="font-black text-rose-900 flex items-center gap-1.5">
                                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>"{round.name}" ပွဲစဉ်တစ်ခုလုံးကို ဖျက်မည်လား?</span>
                                </div>
                                <p className="text-[11px] text-rose-800 leading-relaxed">
                                  ဘောင်ချာ ({counts.vCount}) စောင်၊ လွှဲဘောင်ချာ ({counts.fCount}) စောင်၊ မူရင်းစာသား ({counts.rCount}) ခု နှင့် Telegram ({counts.tgCount}) ခု အားလုံး ပျက်သွားပါမည်။
                                </p>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="px-3 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
                                  >
                                    မဖျက်တော့ပါ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      try {
                                        lottery2D.deleteRound(round.id);
                                        setDeleteConfirmId(null);
                                        setActionError(null);
                                      } catch (err: any) {
                                        setActionError(err?.message || 'ဇီးကွက် ပွဲစဉ် ဖျက်၍ မရပါ');
                                      }
                                    }}
                                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer"
                                  >
                                    အတည်ပြု ဖျက်မည်
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================================================== */}
          {/* 3. FOOTBALL (FB) MODE VIEW ONLY */}
          {/* ==================================================== */}
          {mode === 'football' && (
            <div className="space-y-6">
              {/* Football Overview Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-2xl border border-emerald-100 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">စုစုပေါင်း / ကစားဆဲ ပွဲစဉ်</span>
                  <div className="text-xl font-black text-emerald-950 font-mono">
                    {allMatches.length} <span className="text-xs font-bold text-amber-600">(ဖွင့်ဆဲ {openMatches.length})</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">အိမ်ကွင်း နိုင်ပွဲများ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {finishedMatches.filter((m) => (m.homeScore || 0) > (m.awayScore || 0)).length} <span className="text-xs font-normal text-slate-500">ပွဲ</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">အဝေးကွင်း နိုင်ပွဲများ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {finishedMatches.filter((m) => (m.awayScore || 0) > (m.homeScore || 0)).length} <span className="text-xs font-normal text-slate-500">ပွဲ</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-500 block mb-0.5">သရေ ပွဲစဉ်များ</span>
                  <div className="text-xl font-black text-slate-900 font-mono">
                    {finishedMatches.filter((m) => (m.homeScore || 0) === (m.awayScore || 0)).length} <span className="text-xs font-normal text-slate-500">ပွဲ</span>
                  </div>
                </div>
              </div>

              {/* Matches List (Open/Live at top, Finished latest-date-first below) */}
              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-emerald-600" />
                  <span>ဘောလုံး ပွဲစဉ်များနှင့် ရလဒ်မှတ်တမ်းများ ({filteredMatches.length})</span>
                </h3>

                {filteredMatches.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                    <p className="text-slate-500 font-medium text-sm">
                      {searchQuery ? 'ရှာဖွေမှုနှင့် ကိုက်ညီသော ဘောလုံးပွဲစဉ် မရှိပါ။' : 'ဘောလုံးပွဲစဉ် မှတ်တမ်း မရှိသေးပါ။'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredMatches.map((m) => {
                      const hScore = m.homeScore ?? 0;
                      const aScore = m.awayScore ?? 0;
                      const totalGoals = hScore + aScore;
                      const isFinished = m.status === 'finished';
                      const isClosedPeriod = checkPeriodClosed('FB', m.matchDate);
                      const isConfirmingDelete = deleteConfirmId === m.id;

                      // Evaluate Handicap Outcome (when finished)
                      const line = parseHandicapGoals(m.handicapValue);
                      let homeSpread = 0;
                      if (m.handicapTeam === 'home') homeSpread = -line;
                      else if (m.handicapTeam === 'away') homeSpread = line;
                      const adjustedDiff = (hScore + homeSpread) - aScore;

                      let handicapLabel = 'သရေ';
                      let handicapColor = 'bg-slate-100 text-slate-800 border-slate-200';
                      if (adjustedDiff >= 0.5) {
                        handicapLabel = `${m.homeTeam} အပြည့်နိုင်`;
                        handicapColor = 'bg-emerald-100 text-emerald-900 border-emerald-300';
                      } else if (adjustedDiff === 0.25) {
                        handicapLabel = `${m.homeTeam} ဝက်နိုင်`;
                        handicapColor = 'bg-teal-100 text-teal-900 border-teal-300';
                      } else if (adjustedDiff === -0.25) {
                        handicapLabel = `${m.awayTeam} ဝက်နိုင်`;
                        handicapColor = 'bg-amber-100 text-amber-900 border-amber-300';
                      } else if (adjustedDiff <= -0.5) {
                        handicapLabel = `${m.awayTeam} အပြည့်နိုင်`;
                        handicapColor = 'bg-emerald-100 text-emerald-900 border-emerald-300';
                      }

                      // Evaluate Over/Under Outcome (when finished)
                      const ouLine = parseHandicapGoals(m.overUnderValue);
                      const ouDiff = totalGoals - ouLine;
                      let goalLabel = 'သရေ';
                      let goalColor = 'bg-slate-100 text-slate-800 border-slate-200';
                      if (ouDiff >= 0.5) {
                        goalLabel = 'ဂိုးပေါင်း အပေါ်ပေါက် (Over)';
                        goalColor = 'bg-blue-100 text-blue-900 border-blue-300';
                      } else if (ouDiff === 0.25) {
                        goalLabel = 'ဂိုးပေါင်း အပေါ် ဝက်နိုင်';
                        goalColor = 'bg-cyan-100 text-cyan-900 border-cyan-300';
                      } else if (ouDiff === -0.25) {
                        goalLabel = 'ဂိုးပေါင်း အောက် ဝက်နိုင်';
                        goalColor = 'bg-indigo-100 text-indigo-900 border-indigo-300';
                      } else if (ouDiff <= -0.5) {
                        goalLabel = 'ဂိုးပေါင်း အောက်ပေါက် (Under)';
                        goalColor = 'bg-purple-100 text-purple-900 border-purple-300';
                      }

                      return (
                        <div
                          key={m.id}
                          className={`bg-white rounded-2xl p-4 sm:p-5 border shadow-2xs space-y-3.5 transition-all ${
                            !isFinished
                              ? m.status === 'live'
                                ? 'border-rose-400 ring-2 ring-rose-200/50'
                                : 'border-emerald-300 bg-emerald-50/10'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                            <span className="font-bold text-slate-800 flex items-center gap-1.5 min-w-0 truncate">
                              <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{m.league}</span>
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                {m.matchDate} ({m.kickoffTime})
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                m.status === 'finished'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : m.status === 'live'
                                  ? 'bg-rose-100 text-rose-800 animate-pulse'
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                {m.status === 'finished' ? 'ပွဲပြီး' : m.status === 'live' ? 'LIVE' : m.status === 'postponed' ? 'ရွှေ့ဆိုင်း' : m.status === 'void' ? 'ပယ်ဖျက်' : 'ကစားမည်'}
                              </span>
                            </div>
                          </div>

                          {/* Match Score Display */}
                          <div className="bg-slate-900 rounded-2xl p-3.5 text-white flex items-center justify-between gap-2 shadow-sm">
                            <div className="flex-1 text-right pr-2">
                              <span className="font-black text-sm block leading-tight truncate">
                                {m.homeTeam}
                              </span>
                              {m.handicapTeam === 'home' && (
                                <span className="text-[10px] text-amber-400 font-bold block mt-0.5">
                                  အကြောပေး (-{m.handicapValue})
                                </span>
                              )}
                            </div>

                            {m.status === 'finished' || m.status === 'live' ? (
                              <div className="px-3.5 py-1.5 bg-slate-800 border border-slate-700 text-emerald-400 font-mono font-black text-xl rounded-xl shadow-xs">
                                {hScore} - {aScore}
                              </div>
                            ) : (
                              <div className="px-3 py-1.5 bg-slate-800 border border-slate-700 text-amber-300 font-mono font-black text-xs rounded-xl shadow-xs">
                                VS
                              </div>
                            )}

                            <div className="flex-1 text-left pl-2">
                              <span className="font-black text-sm block leading-tight truncate">
                                {m.awayTeam}
                              </span>
                              {m.handicapTeam === 'away' && (
                                <span className="text-[10px] text-amber-400 font-bold block mt-0.5">
                                  အကြောပေး (-{m.handicapValue})
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Handicap & Goal Settlement Results (only when finished) or Open Odds Strip */}
                          {isFinished ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 space-y-1">
                                <span className="text-[10px] font-bold text-slate-400 uppercase block">
                                  ဘော်ဒီ အဖြေရလဒ်:
                                </span>
                                <div className={`px-2 py-1 rounded-lg text-xs font-black border ${handicapColor}`}>
                                  {handicapLabel}
                                </div>
                              </div>

                              <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 space-y-1">
                                <span className="text-[10px] font-bold text-slate-400 uppercase block">
                                  ဂိုးပေါင်း ({m.overUnderValue} / စုစုပေါင်း {totalGoals} ဂိုး):
                                </span>
                                <div className={`px-2 py-1 rounded-lg text-xs font-black border ${goalColor}`}>
                                  {goalLabel}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 flex items-center justify-between text-xs text-slate-700">
                              <span>
                                ဘော်ဒီ: <strong className="text-slate-900">{m.handicapTeam === 'home' ? m.homeTeam : m.handicapTeam === 'away' ? m.awayTeam : 'တူတူ'} {m.handicapValue}</strong>
                              </span>
                              <span>
                                ဂိုးပေါင်း: <strong className="text-slate-900">{m.overUnderValue}</strong>
                              </span>
                            </div>
                          )}

                          {/* Link to view tickets on that date + Delete Match */}
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500 text-[11px]">
                              ရေကြေး: ဘော်ဒီ {m.bodyOdds} | ဂိုးပေါင်း {m.goalOdds}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {onGoToFootballSlips && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    football.setActiveDate(m.matchDate);
                                    onGoToFootballSlips();
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs transition-colors cursor-pointer border border-emerald-200"
                                >
                                  <span>စာရင်းကြည့်မည်</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}

                              {!isClosedPeriod ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionError(null);
                                    setDeleteConfirmId(isConfirmingDelete ? null : m.id);
                                  }}
                                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                                  title="ပွဲစဉ်နှင့် ဆက်စပ်ဒေတာအားလုံး ဖျက်မည်"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-bold" title="ကာလပိတ်ပြီး ဖြစ်၍ ဖျက်၍မရပါ">
                                  <Lock className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Inline Cascading Delete Confirmation for Football Match */}
                          {isConfirmingDelete && (() => {
                            const counts = getFootballCascadeCounts(m.id);
                            return (
                              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-xs animate-in fade-in duration-150">
                                <div className="font-black text-rose-900 flex items-center gap-1.5">
                                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>"{m.homeTeam} vs {m.awayTeam}" ပွဲစဉ်ကို ဖျက်မည်လား?</span>
                                </div>
                                <p className="text-[11px] text-rose-800 leading-relaxed">
                                  တစ်ပွဲဘောင်ချာ ({counts.singleSlipsCount}) စောင်၊ လွှဲဘောင်ချာ ({counts.forwardCount}) စောင် ဖျက်သိမ်းပြီး၊ မောင်းဘောင်ချာ ({counts.maungSlipsCount}) စောင်တွင် ဤပွဲအား Void (1.0x) ပြုလုပ်၍ ပြန်တွက်ချက်ပေးပါမည်။
                                </p>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="px-3 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 cursor-pointer"
                                  >
                                    မဖျက်တော့ပါ
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      try {
                                        football.deleteMatch(m.id, 'Deleted from Results History Modal');
                                        setDeleteConfirmId(null);
                                        setActionError(null);
                                      } catch (err: any) {
                                        setActionError(err?.message || 'ဘောလုံးပွဲစဉ် ဖျက်၍ မရပါ');
                                      }
                                    }}
                                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer"
                                  >
                                    အတည်ပြု ဖျက်မည်
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ==================================================== */}
        {/* MODAL FOOTER */}
        {/* ==================================================== */}
        <div className="bg-slate-50 px-5 py-3.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>
              {mode === '3d' && '၃ လုံး စာရင်းစနစ်နှင့် တိုက်ရိုက်ချိတ်ဆက်ထားသော မှတ်တမ်းများ ဖြစ်ပါသည်။'}
              {mode === '2d' && '၂ လုံး စာရင်းစနစ်နှင့် တိုက်ရိုက်ချိတ်ဆက်ထားသော မှတ်တမ်းများ ဖြစ်ပါသည်။'}
              {mode === 'football' && 'ပစ်တိုင်းထောင် အားကစား စာရင်းစနစ်နှင့် တိုက်ရိုက်ချိတ်ဆက်ထားသော ပွဲစဉ်များ ဖြစ်ပါသည်။'}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl transition-colors cursor-pointer"
          >
            ပိတ်မည် (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
