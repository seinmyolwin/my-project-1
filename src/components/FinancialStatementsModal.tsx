import React, { useState, useMemo } from 'react';
import {
  X,
  Calendar,
  DollarSign,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
  Printer,
  Clock,
  CheckCircle2,
  AlertCircle,
  Eye,
  Trash2,
  Layers,
  Sparkles,
  Award,
  ArrowDownRight,
  ArrowUpRight,
  Receipt,
  Percent,
  Wallet,
  Search,
  Send,
  Users,
  Edit2,
  Star,
  Lock
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import { useFootball } from '../context/FootballContext';
import { formatAmount, getToddWinningNumbers } from '../utils/lotteryUtils';
import { printStatementReport } from '../utils/printUtils';
import { TwoDVoucher, Voucher, FootballSlip } from '../types';
import { PeriodSettlementModal } from './PeriodSettlementModal';
import { PeriodCloseReportModal } from './PeriodCloseReportModal';
import { verifyOwnerPassword } from '../utils/securityUtils';
import {
  updateRawClipCustomerName,
  deleteRawClipsByVoucherNumber,
  deleteRawClip
} from '../utils/rawClipsUtils';
import {
  StatementRecord,
  StatementGrandTotals,
  StatementPeriodPreset,
  getLocalDateStr,
  getDaysAgoStr,
  getStatementDateRange,
  getStatementPeriodLabel,
  generateStatementRecords,
  computeStatementGrandTotals,
  getVoucherGrossTurnover,
  getResolvedVoucherCommission,
  getResolvedForwardCommission
} from '../utils/statementUtils';
import { safeRound, toLocalDateKey } from '../utils/moneyUtils';
import {
  COMMISSION_UPDATED_EVENT,
  getCustomerCommissionRatesByMode,
  getAllRoundCustomerCommissions,
  getUplineCommissionRatesByMode,
  getAllRoundUplineCommissions
} from '../utils/commissionUtils';
import { CustomerCommissionPromptModal } from './CustomerCommissionPromptModal';
import { detectOrphanedRecords, parseDateFromRoundId } from '../utils/orphanCleanupUtils';

interface FinancialStatementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'all' | '3d' | '2d' | 'football';
  initialDate?: string;
}

export type { StatementRecord };

export const FinancialStatementsModal: React.FC<FinancialStatementsModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'all',
  initialDate
}) => {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();
  const football = useFootball();

  const [selectedMode, setSelectedMode] = useState<'all' | '3d' | '2d' | 'football'>(initialMode);
  const [periodPreset, setPeriodPreset] = useState<StatementPeriodPreset>(initialDate ? 'custom' : 'five_days');

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [inspectingVoucherId, setInspectingVoucherId] = useState<string | null>(null);
  const getInspectingKey = (v: any) => String(v?.id || v?.voucherNo || v?.slipNo || '');
  const [copiedVoucherText, setCopiedVoucherText] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isPeriodSettlementOpen, setIsPeriodSettlementOpen] = useState(false);
  const [isPeriodCloseModalOpen, setIsPeriodCloseModalOpen] = useState(false);
  const [isCleaningOrphans, setIsCleaningOrphans] = useState(false);
  const [orphanCleanupPassword, setOrphanCleanupPassword] = useState('');
  const [orphanCleanupError, setOrphanCleanupError] = useState<string | null>(null);

  // Per-customer commission prompt state
  const [commissionRevision, setCommissionRevision] = useState(0);
  const [isCommissionPromptOpen, setIsCommissionPromptOpen] = useState(false);
  const [commissionPromptTarget, setCommissionPromptTarget] = useState<'period' | 'record'>('period');
  const prevIsOpenRef = React.useRef(false);

  React.useEffect(() => {
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
  }, []);

  // Per-Voucher Edit / Delete Action Modal State & Handlers
  const [selectedCustomerFilter, setSelectedCustomerFilter] = useState<string>('all');
  const [voucherActionModal, setVoucherActionModal] = useState<{ type: 'edit' | 'delete'; voucher: any } | null>(null);
  const [voucherActionPassword, setVoucherActionPassword] = useState('');
  const [voucherActionError, setVoucherActionError] = useState<string | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');

  // Reset customer filter when selectedRecord changes
  React.useEffect(() => {
    setSelectedCustomerFilter('all');
  }, [selectedRecordId]);

  const handleOpenVoucherAction = (type: 'edit' | 'delete', voucher: any) => {
    setVoucherActionModal({ type, voucher });
    setVoucherActionPassword('');
    setVoucherActionError(null);
    setEditCustomerName(voucher.customerName || '');
  };

  const handleConfirmVoucherAction = () => {
    if (!voucherActionModal) return;
    if (!verifyOwnerPassword(voucherActionPassword)) {
      setVoucherActionError('လျှို့ဝှက်နံပါတ် (Password) မှားယွင်းနေပါသည်!');
      return;
    }

    const { type, voucher } = voucherActionModal;
    const vId = voucher.id;
    const vNo = voucher.voucherNo || voucher.slipNo;

    try {
      if (type === 'delete') {
        if (selectedRecord?.mode === '2d') {
          lottery2D.deleteVoucher(vId);
        } else if (selectedRecord?.mode === '3d') {
          lottery3D.deleteVoucher(vId);
        } else if (selectedRecord?.mode === 'football') {
          football.deleteSlip(vId);
        }

        if (vNo) {
          deleteRawClipsByVoucherNumber(vNo, selectedRecord?.mode);
        }
        deleteRawClip(vId);
      } else if (type === 'edit') {
        const newName = editCustomerName.trim() || 'အထွေထွေ';
        if (selectedRecord?.mode === '2d') {
          lottery2D.updateVoucher(vId, { customerName: newName });
        } else if (selectedRecord?.mode === '3d') {
          lottery3D.updateVoucher(vId, { customerName: newName });
        } else if (selectedRecord?.mode === 'football') {
          football.updateSlip(vId, { customerName: newName });
        }

        if (vNo) {
          updateRawClipCustomerName(vNo, newName, selectedRecord?.mode);
        }
        updateRawClipCustomerName(vId, newName, selectedRecord?.mode);
      }

      setVoucherActionModal(null);
      setVoucherActionPassword('');
      setVoucherActionError(null);
    } catch (err: any) {
      setVoucherActionError(err?.message || 'လုပ်ဆောင်ချက် မအောင်မြင်ပါ');
    }
  };

  // Tab switch between rounds table and consolidated vouchers list
  const [viewMode, setViewMode] = useState<'rounds' | 'vouchers'>('rounds');
  const [voucherSearch, setVoucherSearch] = useState('');
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState<{ label: string; key: keyof StatementRecord } | null>(null);

  const handleMetricClick = (label: string, key: keyof StatementRecord) => {
    setSelectedMetric({ label, key });
    setIsDetailModalOpen(true);
  };
  React.useEffect(() => {
    if (isOpen && initialMode) {
      setSelectedMode(initialMode);
    }
    if (isOpen && initialDate) {
      setPeriodPreset('custom');
      setCustomStartDate(initialDate);
      setCustomEndDate(initialDate);
    }
  }, [isOpen, initialMode, initialDate]);

  // Exact local date boundaries
  const todayStr = getLocalDateStr();
  const twoDaysAgoStr = getDaysAgoStr(1);
  const threeDaysAgoStr = getDaysAgoStr(2);
  const fiveDaysAgoStr = getDaysAgoStr(4);
  const oneWeekAgoStr = getDaysAgoStr(6);
  const oneMonthAgoStr = getDaysAgoStr(29);
  const allTimeStartStr = '2020-01-01';
  const allTimeEndStr = '2099-12-31';

  const [customStartDate, setCustomStartDate] = useState(initialDate || fiveDaysAgoStr);
  const [customEndDate, setCustomEndDate] = useState(initialDate || todayStr);

  const currency = lottery2D.settings.currency || lottery3D.settings.currency || 'Ks';

  // Determine active date boundaries based on user selection
  const { startDate, endDate } = useMemo(() => {
    return getStatementDateRange(periodPreset, customStartDate, customEndDate);
  }, [periodPreset, customStartDate, customEndDate]);

  // Line-specific isolation vs Master All Mode
  const isLineSpecific = initialMode !== 'all';
  const effectiveMode = isLineSpecific ? initialMode : selectedMode;

  const lineTitle =
    effectiveMode === '2d'
      ? 'ဇီးကွက် (2D) စာရင်းရှင်းတမ်း'
      : effectiveMode === '3d'
      ? 'အိုးစည်လေး (3D) စာရင်းရှင်းတမ်း'
      : effectiveMode === 'football'
      ? 'ပစ်တိုင်းထောင် (ဘောလုံး) စာရင်းရှင်းတမ်း'
      : 'ကာလအလိုက် စာရင်းရှင်းတမ်း (လုပ်ငန်းအားလုံးချုပ်)';

  const lineSubtitle =
    effectiveMode === '2d'
      ? 'ဇီးကွက် (2D) သီးသန့် ကာလအလိုက် စာရင်းရှင်းတမ်းနှင့် အမြတ်/အရှုံး အစီရင်ခံစာ'
      : effectiveMode === '3d'
      ? 'အိုးစည်လေး (3D) သီးသန့် ကာလအလိုက် စာရင်းရှင်းတမ်းနှင့် အမြတ်/အရှုံး အစီရင်ခံစာ'
      : effectiveMode === 'football'
      ? 'ပစ်တိုင်းထောင် (ဘောလုံး) သီးသန့် ကာလအလိုက် စာရင်းရှင်းတမ်းနှင့် အမြတ်/အရှုံး အစီရင်ခံစာ'
      : 'အောက်လက်ကော်မရှင် ပေးငွေ၊ ဒိုင်ကြီးလွှဲကော်မရှင်၊ ထိုးကြေးနှင့် ပေးလျော်ငွေ အတိအကျ ရှင်းတမ်း';

  // Live customer & upline per-round commission overrides (strictly scoped by business mode)
  const { globalRatesByMode, roundRates, uplineGlobalRatesByMode, uplineRoundRates } = useMemo(() => {
    return {
      globalRatesByMode: getCustomerCommissionRatesByMode(),
      roundRates: getAllRoundCustomerCommissions(),
      uplineGlobalRatesByMode: getUplineCommissionRatesByMode(),
      uplineRoundRates: getAllRoundUplineCommissions()
    };
  }, [commissionRevision, isOpen]);

  // Aggregate statement records from 2D, 3D, and Football using Single Source of Truth
  const statementRecords: StatementRecord[] = useMemo(() => {
    return generateStatementRecords(
      {
        lottery2D: {
          rounds: lottery2D.rounds,
          vouchers: lottery2D.vouchers,
          forwardSlips: lottery2D.forwardSlips,
          settings: lottery2D.settings
        },
        lottery3D: {
          rounds: lottery3D.rounds,
          vouchers: lottery3D.vouchers,
          forwardSlips: lottery3D.forwardSlips,
          settings: lottery3D.settings
        },
        football: {
          slips: football.slips,
          forwardSlips: football.forwardSlips,
          settings: football.settings
        }
      },
      effectiveMode,
      startDate,
      endDate,
      { globalRatesByMode, roundRates, uplineGlobalRatesByMode, uplineRoundRates }
    );
  }, [
    effectiveMode,
    startDate,
    endDate,
    globalRatesByMode,
    roundRates,
    uplineGlobalRatesByMode,
    uplineRoundRates,
    lottery2D.rounds,
    lottery2D.vouchers,
    lottery2D.forwardSlips,
    lottery2D.settings,
    lottery3D.rounds,
    lottery3D.vouchers,
    lottery3D.forwardSlips,
    lottery3D.settings,
    football.slips,
    football.forwardSlips,
    football.settings
  ]);

  const orphanReport = useMemo(() => {
    const full = detectOrphanedRecords({
      rounds2D: lottery2D.rounds,
      vouchers2D: lottery2D.vouchers,
      forwards2D: lottery2D.forwardSlips,
      rounds3D: lottery3D.rounds,
      vouchers3D: lottery3D.vouchers,
      forwards3D: lottery3D.forwardSlips
    });
    if (effectiveMode === '2d') {
      const dates = Array.from(new Set(full.items.filter(i => i.mode === '2d').map(i => i.resolvedDate))).sort((a, b) => b.localeCompare(a));
      return {
        ...full,
        vouchers3D: [],
        forwards3D: [],
        items: full.items.filter(i => i.mode === '2d'),
        totalVouchersCount: full.vouchers2D.length,
        totalForwardsCount: full.forwards2D.length,
        totalAmount3D: 0,
        affectedDates: dates
      };
    }
    if (effectiveMode === '3d') {
      const dates = Array.from(new Set(full.items.filter(i => i.mode === '3d').map(i => i.resolvedDate))).sort((a, b) => b.localeCompare(a));
      return {
        ...full,
        vouchers2D: [],
        forwards2D: [],
        items: full.items.filter(i => i.mode === '3d'),
        totalVouchersCount: full.vouchers3D.length,
        totalForwardsCount: full.forwards3D.length,
        totalAmount2D: 0,
        affectedDates: dates
      };
    }
    if (effectiveMode === 'football') {
      return {
        ...full,
        vouchers2D: [],
        forwards2D: [],
        vouchers3D: [],
        forwards3D: [],
        items: [],
        totalVouchersCount: 0,
        totalForwardsCount: 0,
        totalAmount2D: 0,
        totalAmount3D: 0,
        affectedDates: []
      };
    }
    return full;
  }, [
    effectiveMode,
    lottery2D.rounds,
    lottery2D.vouchers,
    lottery2D.forwardSlips,
    lottery3D.rounds,
    lottery3D.vouchers,
    lottery3D.forwardSlips
  ]);

  const selectedRecord = useMemo(
    () => (selectedRecordId ? statementRecords.find((r) => r.id === selectedRecordId) ?? null : null),
    [statementRecords, selectedRecordId]
  );

  const inspectingVoucher = useMemo(() => {
    if (!inspectingVoucherId || !selectedRecord) return null;
    const list = selectedRecord.vouchersList || [];
    return list.find((v: any) => getInspectingKey(v) === inspectingVoucherId) ?? null;
  }, [selectedRecord, inspectingVoucherId]);

  const customerListForRecord = useMemo(() => {
    if (!selectedRecord || !selectedRecord.vouchersList) return [];
    const names = selectedRecord.vouchersList
      .map((v: any) => (v.customerName || 'အထွေထွေ').trim())
      .filter(Boolean);
    return Array.from(new Set(names));
  }, [selectedRecord]);

  // Automatically ask for per-customer & per-upline commission rates before showing calculated statement when modal opens
  React.useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      const hasEntries = statementRecords.some(
        (r) => (r.vouchersList?.length || 0) > 0 || (r.forwardList?.length || 0) > 0
      );
      if (hasEntries) {
        setCommissionPromptTarget('period');
        setIsCommissionPromptOpen(true);
      }
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, statementRecords]);

  // Clear stale selection if the selected record was deleted or filtered out
  React.useEffect(() => {
    if (selectedRecordId && !selectedRecord) {
      setSelectedRecordId(null);
      setInspectingVoucherId(null);
    }
  }, [selectedRecordId, selectedRecord]);

  // Grand Totals across all statement records in the filtered period
  const grandTotals = useMemo(() => {
    const totals = computeStatementGrandTotals(statementRecords);
    const profitMargin = totals.totalTurnover > 0 ? ((totals.totalNetProfit / totals.totalTurnover) * 100).toFixed(1) : '0.0';

    return {
      totalTurnover: totals.totalTurnover,
      totalForwarded: totals.totalForwarded,
      totalAgentCommission: totals.totalAgentCommission,
      totalNetSales: totals.netSales,
      totalMasterPayout: totals.totalMasterPayout,
      totalForwardCommission: totals.totalForwardCommission,
      totalPayout: totals.totalPayout,
      retainedPayout: totals.retainedPayout,
      totalNetPaid: totals.totalNetPaid,
      netProfit: totals.totalNetProfit,
      isProfit: totals.isProfit,
      profitMargin,
      totalVouchers: totals.totalVouchers,
      totalWinners: totals.totalWinners,
      recordsCount: statementRecords.length
    };
  }, [statementRecords]);

  // Per-business breakdown (used ONLY when effectiveMode === 'all' from Settings)
  const perBusinessBreakdown = useMemo(() => {
    const modes: Array<{ key: '3d' | '2d' | 'football'; label: string; tone: string }> = [
      { key: '3d', label: 'အိုးစည်လေး (3D)', tone: 'indigo' },
      { key: '2d', label: 'ဇီးကွက် (2D)', tone: 'teal' },
      { key: 'football', label: 'ပစ်တိုင်းထောင်', tone: 'emerald' }
    ];
    return modes.map((m) => {
      const subset = statementRecords.filter((r) => r.mode === m.key);
      const t = computeStatementGrandTotals(subset);
      return {
        ...m,
        recordsCount: subset.length,
        vouchers: t.totalVouchers,
        turnover: t.totalTurnover,
        payout: t.totalPayout,
        netProfit: t.totalNetProfit,
        isProfit: t.isProfit
      };
    });
  }, [statementRecords]);

  // Human readable period label
  const periodLabel = useMemo(() => {
    return getStatementPeriodLabel(periodPreset);
  }, [periodPreset]);

  // Consolidated list of all vouchers across this statement period
  const allPeriodVouchers = useMemo(() => {
    const list: Array<{ voucher: any; roundName: string; mode: string; modeLabel: string; date: string }> = [];
    statementRecords.forEach((rec) => {
      (rec.vouchersList || []).forEach((v) => {
        list.push({
          voucher: v,
          roundName: rec.name,
          mode: rec.mode,
          modeLabel: rec.modeLabel,
          date: rec.date
        });
      });
    });
    return list;
  }, [statementRecords]);

  // Search filtered period vouchers
  const filteredPeriodVouchers = useMemo(() => {
    if (!voucherSearch.trim()) return allPeriodVouchers;
    const q = voucherSearch.toLowerCase().trim();
    return allPeriodVouchers.filter(({ voucher, roundName, modeLabel }) => {
      const vNo = (voucher.voucherNo || voucher.slipNo || '').toLowerCase();
      const cName = (voucher.customerName || '').toLowerCase();
      const cPhone = (voucher.customerPhone || '').toLowerCase();
      const rName = (roundName || '').toLowerCase();
      const mLabel = (modeLabel || '').toLowerCase();
      const itemsStr = voucher.items ? voucher.items.map((it: any) => it.number).join(' ') : (voucher.matchesSummary || '');
      return vNo.includes(q) || cName.includes(q) || cPhone.includes(q) || rName.includes(q) || mLabel.includes(q) || itemsStr.toLowerCase().includes(q);
    });
  }, [allPeriodVouchers, voucherSearch]);

  // Export to Excel handler with complete exact formula columns
  const handleExportExcel = () => {
    const data = statementRecords.map((r, i) => ({
      'စဉ်': i + 1,
      'ရက်စွဲ': r.date,
      'လုပ်ငန်းလိုင်း': r.modeLabel,
      'ပွဲစဉ်အမည်': r.name,
      'ပေါက်ဂဏန်း/ရလဒ်': r.winningResult,
      '၁။ မူလထိုးကြေး (ကျပ်)': r.turnover,
      '၂။ အထက်တင်ကြေး (ကျပ်)': r.totalForwarded,
      '၃။ အောက်လက်ကော်မရှင် (ကျပ်)': r.agentCommission,
      '၄။ အမှန်ရောင်းငွေ (ကျပ်)': r.netSales,
      '၅။ အထက်ပေါက်ကြေး (ကျပ်)': r.masterPayout,
      '၆။ အထက်ကော်မရှင်ခ (ကျပ်)': r.forwardCommission,
      '၇။ ပေးလျှော်ငွေ (ကျပ်)': r.totalPayout,
      '၈။ ဒိုင်အသားတင် အမြတ်/အရှုံး (ကျပ်)': (r.isProfit ? '+' : '-') + Math.abs(r.netProfit),
      'ပေါက်သူဦးရေ': r.winnersCount,
      'ဘောင်ချာစောင်ရေ': r.vouchersCount,
      'အခြေအနေ': r.status === 'settled' ? 'ရှင်းတမ်းပြီး' : r.status === 'closed' ? 'ပိတ်သိမ်းပြီး' : 'ဖွင့်လှစ်ဆဲ'
    }));

    // Add Summary Row
    data.push({
      'စဉ်': 0 as any,
      'ရက်စွဲ': 'စုစုပေါင်း ချုပ်',
      'လုပ်ငန်းလိုင်း': '-',
      'ပွဲစဉ်အမည်': `${periodLabel} (${startDate === allTimeStartStr ? 'စတင်ချိန်' : startDate} မှ ${endDate === allTimeEndStr ? 'ယခု' : endDate} အထိ)`,
      'ပေါက်ဂဏန်း/ရလဒ်': '-',
      '၁။ မူလထိုးကြေး (ကျပ်)': grandTotals.totalTurnover,
      '၂။ အထက်တင်ကြေး (ကျပ်)': grandTotals.totalForwarded,
      '၃။ အောက်လက်ကော်မရှင် (ကျပ်)': grandTotals.totalAgentCommission,
      '၄။ အမှန်ရောင်းငွေ (ကျပ်)': grandTotals.totalNetSales,
      '၅။ အထက်ပေါက်ကြေး (ကျပ်)': grandTotals.totalMasterPayout,
      '၆။ အထက်ကော်မရှင်ခ (ကျပ်)': grandTotals.totalForwardCommission,
      '၇။ ပေးလျှော်ငွေ (ကျပ်)': grandTotals.totalPayout,
      '၈။ ဒိုင်အသားတင် အမြတ်/အရှုံး (ကျပ်)': (grandTotals.isProfit ? '+' : '-') + Math.abs(grandTotals.netProfit),
      'ပေါက်သူဦးရေ': grandTotals.totalWinners,
      'ဘောင်ချာစောင်ရေ': grandTotals.totalVouchers,
      'အခြေအနေ': grandTotals.isProfit ? 'အမြတ်' : 'အရှုံး'
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'စာရင်းရှင်းတမ်း');

    const filename = `စာရင်းရှင်းတမ်း_${effectiveMode}_${startDate}_${endDate}.xlsx`;
    XLSX.writeFile(wb, filename);
  };

  const handleConfirmCleanAllOrphans = () => {
    if (!verifyOwnerPassword(orphanCleanupPassword)) {
      setOrphanCleanupError('လျှို့ဝှက်နံပါတ် (Password) မှားယွင်းနေပါသည်!');
      return;
    }

    try {
      let deletedV = 0;
      let deletedF = 0;
      if (effectiveMode === 'all' || effectiveMode === '2d') {
        const res2D = lottery2D.deleteAllOrphaned('orphan-cleanup');
        deletedV += res2D.deletedVouchers;
        deletedF += res2D.deletedForwards;
      }
      if (effectiveMode === 'all' || effectiveMode === '3d') {
        const res3D = lottery3D.deleteAllOrphaned('orphan-cleanup');
        deletedV += res3D.deletedVouchers;
        deletedF += res3D.deletedForwards;
      }

      setIsCleaningOrphans(false);
      setOrphanCleanupPassword('');
      setOrphanCleanupError(null);
      setSelectedRecordId(null);
      setInspectingVoucherId(null);
      setActionNotice(
        `ပွဲစဉ်ဖျက်ပြီးသား ကျန်ဘောင်ချာ ${deletedV} စောင်${deletedF > 0 ? ` နှင့် ဒိုင်လွှဲ ${deletedF} စောင်` : ''} အား အပြီးတိုင် ဖျက်သိမ်းပြီးပါပြီ!`
      );
    } catch (err: any) {
      setOrphanCleanupError(err?.message || 'ကျန်ဘောင်ချာများ ဖျက်သိမ်းစဉ် ချို့ယွင်းချက်ရှိပါသည်');
    }
  };

  const handleDeleteRecord = () => {
    if (!selectedRecord) return;
    
    if (!verifyOwnerPassword(deletePassword)) {
      setDeleteError('လျှို့ဝှက်နံပါတ် (Password) မှားယွင်းနေပါသည်!');
      return;
    }
    
    const recordId = selectedRecord.id;
    const mode = selectedRecord.mode;
    
    try {
      if (mode === '3d') {
        const roundId = recordId.replace('3d-', '');
        if (selectedRecord.isOrphaned || roundId.startsWith('orphaned-')) {
          const orphanDate = roundId.replace('orphaned-', '');
          const allRoundIds3D = new Set(lottery3D.rounds.map((r) => r.id));
          const idsFromList = (selectedRecord.vouchersList || []).map((v: any) => v.id).filter(Boolean);
          const idsFromDate = lottery3D.vouchers
            .filter((v) => ((parseDateFromRoundId(v.roundId) || toLocalDateKey(v.createdAt, todayStr)) === orphanDate) && (!v.roundId || !allRoundIds3D.has(v.roundId)))
            .map((v) => v.id);
          const vIdsToDelete = Array.from(new Set([...idsFromList, ...idsFromDate]));
          const fIdsFromList = (selectedRecord.forwardList || []).map((f: any) => f.id).filter(Boolean);
          const fIdsFromDate = lottery3D.forwardSlips
            .filter((f) => ((parseDateFromRoundId(f.roundId) || toLocalDateKey(f.createdAt, todayStr)) === orphanDate) && (!f.roundId || !allRoundIds3D.has(f.roundId)))
            .map((f) => f.id);
          const fIdsToDelete = Array.from(new Set([...fIdsFromList, ...fIdsFromDate]));
          lottery3D.deleteVouchersBatch(vIdsToDelete, 'orphan-statement-deleted', fIdsToDelete);
        } else {
          lottery3D.deleteRound(roundId);
        }
      } else if (mode === '2d') {
        const roundId = recordId.replace('2d-', '');
        if (selectedRecord.isOrphaned || roundId.startsWith('orphaned-')) {
          const orphanDate = roundId.replace('orphaned-', '');
          const allRoundIds2D = new Set(lottery2D.rounds.map((r) => r.id));
          const idsFromList = (selectedRecord.vouchersList || []).map((v: any) => v.id).filter(Boolean);
          const idsFromDate = lottery2D.vouchers
            .filter((v) => ((parseDateFromRoundId(v.roundId) || toLocalDateKey(v.createdAt, todayStr)) === orphanDate) && (!v.roundId || !allRoundIds2D.has(v.roundId)))
            .map((v) => v.id);
          const vIdsToDelete = Array.from(new Set([...idsFromList, ...idsFromDate]));
          const fIdsFromList = (selectedRecord.forwardList || []).map((f: any) => f.id).filter(Boolean);
          const fIdsFromDate = lottery2D.forwardSlips
            .filter((f) => ((parseDateFromRoundId(f.roundId) || toLocalDateKey(f.createdAt, todayStr)) === orphanDate) && (!f.roundId || !allRoundIds2D.has(f.roundId)))
            .map((f) => f.id);
          const fIdsToDelete = Array.from(new Set([...fIdsFromList, ...fIdsFromDate]));
          lottery2D.deleteVouchersBatch(vIdsToDelete, 'orphan-statement-deleted', fIdsToDelete);
        } else {
          lottery2D.deleteRound(roundId);
        }
      } else if (mode === 'football') {
        const slipDate = recordId.replace('football-', '');
        const slipsToDelete = football.slips.filter((s) => (toLocalDateKey(s.roundDate) || toLocalDateKey(s.createdAt)) === slipDate);
        const forwardsToDelete = football.forwardSlips.filter((f) => (toLocalDateKey(f.roundDate) || toLocalDateKey(f.createdAt)) === slipDate);
        football.deleteSlipsBatch(
          slipsToDelete.map((s) => s.id),
          forwardsToDelete.map((f) => f.id),
          'statement-record-deleted'
        );
      }
      
      setSelectedRecordId(null);
      setInspectingVoucherId(null);
      setIsConfirmingDelete(false);
      setDeletePassword('');
      setDeleteError(null);
      setActionNotice('စာရင်းရှင်းတမ်းမှတ်တမ်းအား အပြီးတိုင် ဖျက်သိမ်းပြီးပါပြီ!');
    } catch (err: any) {
      console.error(err);
      setDeleteError(err?.message || 'ဖျက်သိမ်းစဉ် ချို့ယွင်းချက်ရှိပါသည်');
    }
  };

  const handlePrint = () => {
    printStatementReport('printable-statement-modal', `${lineTitle} (${startDate} မှ ${endDate})`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-5xl w-full shadow-2xl border border-slate-200 max-h-[94vh] flex flex-col justify-between overflow-hidden">
        
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold border ${
              effectiveMode === '2d'
                ? 'bg-teal-600/30 text-teal-400 border-teal-500/40'
                : effectiveMode === '3d'
                ? 'bg-indigo-600/30 text-indigo-400 border-indigo-500/40'
                : effectiveMode === 'football'
                ? 'bg-emerald-600/30 text-emerald-400 border-emerald-500/40'
                : 'bg-slate-700/50 text-slate-300 border-slate-600/40'
            }`}>
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white leading-tight">
                {lineTitle}
              </h3>
              <p className="text-[10px] text-slate-400">
                {lineSubtitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCommissionPromptTarget('period');
                setIsCommissionPromptOpen(true);
              }}
              className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              title="ထိုးသားကော် / အထက်ဒိုင်ကော် တစ်ဦးချင်းစီ၏ % သတ်မှတ်ရန်"
            >
              <Percent className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ကော်</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPeriodSettlementOpen(true)}
              className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              title="ထိုးသား / အထက်ဒိုင် တဦးချင်းရှင်းတမ်း"
            >
              <Users className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">တဦးချင်းရှင်းတမ်း</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              title="Excel ဖိုင်ထုတ်မည်"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Excel ထုတ်</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPeriodCloseModalOpen(true)}
              className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              title="ကာလပိတ် စာရင်းချုပ်ထုတ်ရန် နှင့် ပိတ်ပြီးသားမှတ်တမ်းကြည့်ရန်"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {effectiveMode === '2d'
                  ? '2D ကာလပိတ်'
                  : effectiveMode === '3d'
                  ? '3D ကာလပိတ်'
                  : effectiveMode === 'football'
                  ? 'ဘောလုံး ကာလပိတ်'
                  : 'ကာလပိတ်'}
              </span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              title="စာရင်းရှင်းတမ်းအား ပရင့်ထုတ်ရန် သို့မဟုတ် PDF အဖြစ် သိမ်းဆည်းရန်"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">ပရင့် / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="bg-slate-100 p-2.5 sm:p-3 border-b border-slate-200 space-y-2 shrink-0 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {actionNotice && (
              <div className="mb-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between gap-2">
                <span>✓ {actionNotice}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="p-0.5 text-emerald-600 hover:text-emerald-900 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {isLineSpecific ? (
              /* Dedicated Line Badge for 2D, 3D, or Football */
              <div className="flex items-center gap-2">
                <div
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl font-black text-xs shadow-2xs border ${
                    effectiveMode === '2d'
                      ? 'bg-teal-50 border-teal-300 text-teal-950'
                      : effectiveMode === '3d'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-950'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  }`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      effectiveMode === '2d'
                        ? 'bg-teal-500'
                        : effectiveMode === '3d'
                        ? 'bg-indigo-500'
                        : 'bg-emerald-500'
                    }`}
                  />
                  <span>
                    {effectiveMode === '2d'
                      ? 'ဇီးကွက် (2D) သီးသန့် ရှင်းတမ်း'
                      : effectiveMode === '3d'
                      ? 'အိုးစည်လေး (3D) သီးသန့် ရှင်းတမ်း'
                      : 'ပစ်တိုင်းထောင် (ဘောလုံး) သီးသန့် ရှင်းတမ်း'}
                  </span>
                </div>
              </div>
            ) : (
              /* Mode Filter Tabs when opened in Master All mode */
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setSelectedMode('all')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    selectedMode === 'all'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  အားလုံး ချုပ်
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMode('2d')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    selectedMode === '2d'
                      ? 'bg-teal-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ဇီးကွက် (2D)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMode('3d')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    selectedMode === '3d'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  အိုးစည်လေး (3D)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMode('football')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    selectedMode === 'football'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ပစ်တိုင်းထောင်
                </button>
              </div>
            )}

            {/* Time Period Filter Buttons */}
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
              <button
                type="button"
                onClick={() => setPeriodPreset('five_days')}
                className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'five_days' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                ★ ၅ ရက်တဖြတ်
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('today')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'today' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ဒီနေ့ (၁ ရက်)
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('two_days')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'two_days' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ၂ ရက်စာ
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('three_days')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'three_days' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ၃ ရက်စာ
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('week')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'week' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ၁ ပတ်စာ
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('month')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'month' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ၁ လစာ
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('all')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                အားလုံး (All)
              </button>
              <button
                type="button"
                onClick={() => setPeriodPreset('custom')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodPreset === 'custom' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ရက်ရွေး
              </button>
            </div>
          </div>

          {/* Custom Date Pickers */}
          {periodPreset === 'custom' && (
            <div className="flex items-center gap-2 pt-1 border-t border-slate-200 animate-in fade-in">
              <span className="text-[11px] font-bold text-slate-600">ရက်စွဲ ရွေးချယ်ရန်:</span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800"
              />
              <span className="text-slate-400 font-bold">မှ</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800"
              />
            </div>
          )}
        </div>

        {/* Detail Modal */}
        {isDetailModalOpen && selectedMetric && (
          <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
              <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
                <h3 className="font-black text-sm">{selectedMetric.label} (ရက်အလိုက်)</h3>
                <button onClick={() => setIsDetailModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="overflow-y-auto p-4 space-y-2">
                {statementRecords.map((rec) => (
                  <div key={rec.id} className="flex justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                    <span className="font-bold text-slate-700">{rec.date} ({rec.name})</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatAmount(Math.abs(rec[selectedMetric.key] as number), currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div id="printable-statement-modal" className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 text-xs">
          
          {/* Print-only Statement Header Banner */}
          <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4 text-center">
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
              {lottery2D.settings.shopName || lottery3D.settings.shopName || 'ရွှေမင်္ဂလာ'} - စာရင်းရှင်းတမ်း အစီရင်ခံစာ
            </h2>
            <p className="text-xs text-slate-600 font-bold mt-1">
              {periodLabel} ({startDate === allTimeStartStr ? 'စတင်ချိန်' : startDate} မှ {endDate === allTimeEndStr ? 'ယခု' : endDate} အထိ)
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              အမျိုးအစား: {effectiveMode === 'all' ? 'လုပ်ငန်းအားလုံးချုပ်' : effectiveMode === '3d' ? 'အိုးစည်လေး (3D)' : effectiveMode === '2d' ? 'ဇီးကွက် (2D)' : 'ပစ်တိုင်းထောင် (ဘောလုံး)'}
            </p>
          </div>

          {/* Active Period Highlight Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-3 sm:p-3.5 shadow-md flex flex-wrap items-center justify-between gap-3 border border-indigo-500/20">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-white">{periodLabel}</span>
                  <span className="px-2 py-0.5 bg-teal-500/20 text-teal-300 border border-teal-500/30 rounded-md text-[10px] font-bold">
                    {startDate === allTimeStartStr ? 'မှတ်တမ်းအားလုံး' : `${startDate} မှ ${endDate} ထိ`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  ပွဲစဉ်ပေါင်း <b className="text-teal-300">{statementRecords.length}</b> ခု • ဘောင်ချာ <b className="text-white">{grandTotals.totalVouchers}</b> စောင် • ပေါက်သူ <b className="text-amber-300">{grandTotals.totalWinners}</b> ဦး
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="text-right">
                <span className="text-[10px] text-slate-300 font-bold block">ဒိုင် အသားတင် ရလဒ်</span>
                <span className={`text-base font-black font-mono px-2 py-0.5 rounded-lg border ${
                  grandTotals.isProfit 
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' 
                    : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                }`}>
                  {grandTotals.isProfit ? '+' : '-'}{formatAmount(Math.abs(grandTotals.netProfit), currency)}
                </span>
              </div>
            </div>
          </div>

          {(() => {
            const unconfirmedCount = statementRecords.filter(
              (rec) =>
                ((rec.vouchersList?.length || 0) > 0 && !roundRates[rec.id]) ||
                ((rec.forwardList?.length || 0) > 0 && !uplineRoundRates[rec.id])
            ).length;
            if (unconfirmedCount === 0) return null;
            return (
              <div className="bg-amber-50 border border-amber-300 rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-amber-950 font-bold">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    ပွဲစဉ် {unconfirmedCount} ခုအတွက် ထိုးသားကော် / အထက်ဒိုင်ကော် (%) သတ်မှတ်ရန် ကျန်ရှိနေပါသည် (လက်ရှိ Settings နှုန်းဖြင့် တွက်ထားသည်)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCommissionPromptTarget('period');
                    setIsCommissionPromptOpen(true);
                  }}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-[11px] flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors shrink-0"
                >
                  <Percent className="w-3.5 h-3.5" />
                  <span>ထိုးသား / အထက်ဒိုင်ကော် သတ်မှတ်မည်</span>
                </button>
              </div>
            );
          })()}

          {(orphanReport.totalVouchersCount > 0 || orphanReport.totalForwardsCount > 0) && (
            <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-3.5 space-y-2.5 text-xs shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-rose-950 font-black">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      ပွဲစဉ်ဖျက်ပြီးသား (သို့) ပွဲစဉ်မရှိဘဲ ကျန်နေသော ဘောင်ချာ {orphanReport.totalVouchersCount} စောင်
                      {orphanReport.totalForwardsCount > 0 ? ` နှင့် ဒိုင်လွှဲ ${orphanReport.totalForwardsCount} စောင်` : ''} တွေ့ရှိသည်
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-800">
                    ရက်စွဲ: <span className="font-mono font-bold">{orphanReport.affectedDates.join(', ') || '-'}</span>
                    {orphanReport.totalAmount2D > 0 ? ` • 2D ထိုးကြေး ${formatAmount(orphanReport.totalAmount2D, currency)}` : ''}
                    {orphanReport.totalAmount3D > 0 ? ` • 3D ထိုးကြေး ${formatAmount(orphanReport.totalAmount3D, currency)}` : ''}
                  </p>
                </div>
                {!isCleaningOrphans && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCleaningOrphans(true);
                      setOrphanCleanupPassword('');
                      setOrphanCleanupError(null);
                    }}
                    className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-[11px] flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0 active:scale-95"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ကျန်ဘောင်ချာများ အားလုံးဖျက်မည်</span>
                  </button>
                )}
              </div>

              {isCleaningOrphans && (
                <div className="bg-white border border-rose-200 rounded-xl p-3 space-y-2 animate-in fade-in">
                  <div className="text-[11px] font-bold text-slate-800">
                    ပွဲစဉ်မရှိ/ဖျက်ပြီးသား ကျန်ဘောင်ချာအားလုံးကို အပြီးတိုင် ဖျက်သိမ်းရန် ပိုင်ရှင် Password ထည့်ပါ
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      placeholder="လျှို့ဝှက်နံပါတ် ရိုက်ထည့်ပါ"
                      value={orphanCleanupPassword}
                      onChange={(e) => {
                        setOrphanCleanupPassword(e.target.value);
                        setOrphanCleanupError(null);
                      }}
                      className="flex-1 min-w-[160px] bg-slate-50 border border-slate-300 focus:border-rose-500 rounded-xl px-3 py-1.5 outline-none font-bold text-slate-900 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmCleanAllOrphans}
                      className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer shadow-xs text-xs"
                    >
                      အတည်ပြု ဖျက်သိမ်းမည်
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCleaningOrphans(false);
                        setOrphanCleanupPassword('');
                        setOrphanCleanupError(null);
                      }}
                      className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer text-xs"
                    >
                      မဖျက်တော့ပါ
                    </button>
                  </div>
                  {orphanCleanupError && (
                    <p className="text-[11px] text-rose-600 font-bold">⚠️ {orphanCleanupError}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3-Business Per-Line Breakdown (Master All mode from Settings only) */}
          {effectiveMode === 'all' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {perBusinessBreakdown.map((biz) => {
                const badgeCls =
                  biz.tone === 'indigo'
                    ? 'bg-indigo-100 text-indigo-900 border-indigo-200'
                    : biz.tone === 'teal'
                    ? 'bg-teal-100 text-teal-900 border-teal-200'
                    : 'bg-emerald-100 text-emerald-900 border-emerald-200';
                return (
                  <div key={biz.key} className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className={`inline-block text-[10px] font-black px-2 py-0.5 rounded border ${badgeCls}`}>
                        {biz.label}
                      </span>
                      <div className="text-[11px] text-slate-600 font-mono tabular-nums mt-1">
                        ထိုးကြေး: <b className="text-slate-900">{formatAmount(biz.turnover, currency)}</b> ({biz.vouchers} စောင်)
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <span className="text-[10px] text-slate-500 block font-sans">အသားတင်</span>
                      <span className={`text-xs font-black ${biz.isProfit ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {biz.isProfit ? '+' : '-'}{formatAmount(Math.abs(biz.netProfit), currency)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Comprehensive 8-Step Formula Overview Cards matching Exact Bookie Rules */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            
            {/* 1. မူလထိုးကြေး (စုစုပေါင်း) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-slate-100 transition-colors" onClick={() => handleMetricClick('မူလထိုးကြေး', 'turnover')}>
              <span className="text-[9px] font-bold text-slate-500 block mb-0.5 uppercase">
                ၁။ မူလထိုးကြေး
              </span>
              <div className="text-sm font-black text-slate-900 font-mono">
                {formatAmount(grandTotals.totalTurnover, currency)}
              </div>
              <span className="text-[9px] text-slate-400 block font-medium">
                ထိုးကြေး အားလုံးပေါင်း
              </span>
            </div>

            {/* 2. အထက်တင်ကြေး (လွှဲငွေ) */}
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-indigo-100/70 transition-colors" onClick={() => handleMetricClick('အထက်တင်ကြေး', 'totalForwarded')}>
              <span className="text-[9px] font-bold text-indigo-900 block mb-0.5 uppercase">
                ၂။ အထက်တင်ကြေး
              </span>
              <div className="text-sm font-black text-indigo-950 font-mono">
                {formatAmount(grandTotals.totalForwarded, currency)}
              </div>
              <span className="text-[9px] text-indigo-600 block font-medium">
                ဒိုင်ကြီးဆီ လွှဲငွေ
              </span>
            </div>

            {/* 3. အောက်လက်ကော်မရှင် (ကိုယ်ကပေးငွေ) */}
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-amber-100/80 transition-colors" onClick={() => handleMetricClick('အောက်လက်ကော်', 'agentCommission')}>
              <span className="text-[9px] font-bold text-amber-900 block mb-0.5 uppercase">
                ၃။ အောက်လက်ကော်
              </span>
              <div className="text-sm font-black text-amber-900 font-mono">
                -{formatAmount(grandTotals.totalAgentCommission, currency)}
              </div>
              <span className="text-[9px] text-amber-700 block font-medium">
                ကိုယ်က ပေးရမည့်ငွေ
              </span>
            </div>

            {/* 4. အမှန်ရောင်းငွေ (ဒိုင်လက်ကျန်) = ၁ - ၂ - ၃ */}
            <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-sky-100 transition-colors" onClick={() => handleMetricClick('အမှန်ရောင်းငွေ', 'netSales')}>
              <span className="text-[9px] font-bold text-sky-900 block mb-0.5 uppercase">
                ၄။ အမှန်ရောင်းငွေ
              </span>
              <div className="text-sm font-black text-sky-950 font-mono">
                {formatAmount(grandTotals.totalNetSales, currency)}
              </div>
              <span className="text-[9px] text-sky-700 block font-medium">
                ဒိုင်လက်ကျန်ရောင်းငွေ
              </span>
            </div>

            {/* 5. အထက်ပေါက်ကြေး (ဒိုင်ကြီးဆီမှ ပြန်ရငွေ) */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-emerald-100 transition-colors" onClick={() => handleMetricClick('အထက်ပေါက်ကြေး', 'masterPayout')}>
              <span className="text-[9px] font-bold text-emerald-900 block mb-0.5 uppercase">
                ၅။ အထက်ပေါက်ကြေး
              </span>
              <div className="text-sm font-black text-emerald-900 font-mono">
                +{formatAmount(grandTotals.totalMasterPayout, currency)}
              </div>
              <span className="text-[9px] text-emerald-700 block font-medium">
                ဒိုင်ကြီး ပြန်လျော်ငွေ
              </span>
            </div>

            {/* 6. အထက်ကော်မရှင် (ဒိုင်ကြီးဆီမှ ရငွေ) */}
            <div className="bg-purple-50 border border-purple-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-purple-100 transition-colors" onClick={() => handleMetricClick('အထက်ကော်မရှင်', 'forwardCommission')}>
              <span className="text-[9px] font-bold text-purple-900 block mb-0.5 uppercase">
                ၆။ အထက်ကော်မရှင်
              </span>
              <div className="text-sm font-black text-purple-900 font-mono">
                +{formatAmount(grandTotals.totalForwardCommission, currency)}
              </div>
              <span className="text-[9px] text-purple-700 block font-medium">
                ကိုယ်ရမည့် ကော်မရှင်ခ
              </span>
            </div>

            {/* 7. ပေးလျှော်ငွေ (ဖောက်သည် အားလုံးအတွက်) */}
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 shadow-2xs cursor-pointer hover:bg-rose-100 transition-colors" onClick={() => handleMetricClick('ပေးလျှော်ငွေ', 'totalPayout')}>
              <span className="text-[9px] font-bold text-rose-800 block mb-0.5 uppercase">
                ၇။ ပေးလျှော်ငွေ
              </span>
              <div className="text-sm font-black text-rose-800 font-mono">
                -{formatAmount(grandTotals.totalPayout, currency)}
              </div>
              <span className="text-[9px] text-rose-600 block font-medium">
                အောက်လက်ပေါက်ကြေး
              </span>
            </div>

            {/* 8. ဒိုင်အသားတင် အမြတ်/အရှုံး = ၄ + ၅ + ၆ - ၇ */}
            <div className={`rounded-xl p-2.5 border shadow-2xs cursor-pointer transition-colors ${
              grandTotals.isProfit ? 'bg-teal-50 border-teal-300 hover:bg-teal-100' : 'bg-rose-100 border-rose-300 hover:bg-rose-200'
            }`} onClick={() => handleMetricClick('အသားတင်', 'netProfit')}>
              <span className={`text-[9px] font-bold block mb-0.5 uppercase ${
                grandTotals.isProfit ? 'text-teal-900' : 'text-rose-900'
              }`}>
                ၈။ အသားတင် {grandTotals.isProfit ? 'အမြတ်' : 'အရှုံး'}
              </span>
              <div className={`text-sm font-black font-mono ${
                grandTotals.isProfit ? 'text-teal-800' : 'text-rose-800'
              }`}>
                {grandTotals.isProfit ? '+' : '-'}{formatAmount(Math.abs(grandTotals.netProfit), currency)}
              </div>
              <span className={`text-[9px] font-bold block ${
                grandTotals.isProfit ? 'text-teal-700' : 'text-rose-700'
              }`}>
                {grandTotals.isProfit ? 'အမြတ်' : 'အရှုံး'} ({grandTotals.profitMargin}%)
              </span>
            </div>

          </div>

          {/* Statements Records Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between">
              <span className="font-black text-xs flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-teal-400" />
                <span>
                  {periodLabel} - ပွဲစဉ်အလိုက် အသေးစိတ် ({statementRecords.length} ခု)
                </span>
              </span>
              <span className="text-[10px] text-slate-300 font-bold">
                {startDate === allTimeStartStr ? 'မှတ်တမ်းအားလုံး' : `${startDate} မှ ${endDate} အထိ`}
              </span>
            </div>

            <div className="overflow-x-auto max-h-80 divide-y divide-slate-100">
              {statementRecords.length === 0 ? (
                <div className="p-8 text-center text-slate-400 space-y-1">
                  <AlertCircle className="w-8 h-8 mx-auto text-slate-300" />
                  <p className="text-xs font-bold text-slate-600">ရွေးချယ်ထားသော ကာလအတွင်း ရှင်းတမ်းမှတ်တမ်း မရှိသေးပါ</p>
                  <p className="text-[11px] text-slate-400">"★ ၅ ရက်တဖြတ်" သို့မဟုတ် "အားလုံး (All)" ခလုတ်ကို နှိပ်၍ ကြည့်ရှုနိုင်ပါသည်</p>
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/90 text-slate-700 font-bold border-b border-slate-200 sticky top-0 z-10 whitespace-nowrap">
                    <tr>
                      <th className="py-2.5 px-3">ရက်စွဲ</th>
                      <th className="py-2.5 px-3">ပွဲစဉ် / လိုင်း</th>
                      <th className="py-2.5 px-3 text-center">ပေါက်ဂဏန်း</th>
                      <th className="py-2.5 px-3 text-right">၁။ မူလထိုးကြေး</th>
                      <th className="py-2.5 px-3 text-right text-indigo-900">၂။ အထက်တင်ကြေး</th>
                      <th className="py-2.5 px-3 text-right text-amber-800">၃။ အောက်လက်ကော်</th>
                      <th className="py-2.5 px-3 text-right text-sky-900">၄။ အမှန်ရောင်းငွေ</th>
                      <th className="py-2.5 px-3 text-right text-emerald-800">၅။ အထက်ပေါက်ကြေး</th>
                      <th className="py-2.5 px-3 text-right text-purple-800">၆။ အထက်ကော်</th>
                      <th className="py-2.5 px-3 text-right text-rose-700">၇။ ပေးလျှော်ငွေ</th>
                      <th className="py-2.5 px-3 text-right">၈။ ဒိုင်အသားတင်</th>
                      <th className="py-2.5 px-3 text-center">ဘောင်ချာများ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 whitespace-nowrap">
                    {statementRecords.map((rec) => (
                      <tr 
                        key={rec.id} 
                        onClick={() => setSelectedRecordId(rec.id)}
                        className="hover:bg-indigo-50/60 transition-all cursor-pointer group"
                        title="အသေးစိတ်ရှင်းတမ်းနှင့် ဘောင်ချာများ ကြည့်ရန် နှိပ်ပါ"
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-800">
                          {rec.date}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 leading-tight flex items-center gap-1.5">
                            <span className={`px-1.5 py-0.5 text-[10px] font-black rounded ${
                              rec.mode === '3d'
                                ? 'bg-indigo-100 text-indigo-900 border border-indigo-200'
                                : rec.mode === '2d'
                                ? 'bg-teal-100 text-teal-900 border border-teal-200'
                                : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                            }`}>
                              {rec.modeLabel}
                            </span>
                            <span>{rec.name}</span>
                            {rec.isOrphaned && (
                              <span className="px-1.5 py-0.5 text-[9px] font-black rounded bg-rose-100 text-rose-800 border border-rose-300">
                                ပွဲစဉ်ဖျက်ပြီး ကျန်
                              </span>
                            )}
                            {rec.status === 'settled' && (rec.mode === '3d' || rec.mode === '2d') && (rec.winnersCount > 0 || (rec.masterPayout ?? 0) > 0) && (
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400 font-medium">
                            ဘောင်ချာ {rec.vouchersCount} စောင် {rec.winnersCount > 0 ? `• ပေါက်သူ ${rec.winnersCount} ဦး` : ''}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-mono font-black text-amber-950 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md text-xs shadow-2xs">
                            {rec.winningResult}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {formatAmount(rec.turnover, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-900">
                          {rec.totalForwarded > 0 ? formatAmount(rec.totalForwarded, currency) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">
                          {rec.agentCommission > 0 ? `-${formatAmount(rec.agentCommission, currency)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-950 bg-sky-50/50">
                          {formatAmount(rec.netSales, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800">
                          {rec.masterPayout > 0 ? `+${formatAmount(rec.masterPayout, currency)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-800">
                          {rec.forwardCommission > 0 ? `+${formatAmount(rec.forwardCommission, currency)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">
                          {rec.totalPayout > 0 ? `-${formatAmount(rec.totalPayout, currency)}` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black">
                          <span className={`px-2 py-1 rounded-lg border text-xs inline-block font-mono ${
                            rec.isProfit
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-rose-100 text-rose-800 border-rose-300'
                          }`}>
                            {rec.isProfit ? '+' : '-'}{formatAmount(Math.abs(rec.netProfit), currency)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRecordId(rec.id);
                            }}
                            className="px-2 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-lg font-bold text-[11px] transition-all flex items-center justify-center gap-1 mx-auto cursor-pointer"
                            title="ဘောင်ချာများ စာရင်းကြည့်ရန်"
                          >
                            <Layers className="w-3 h-3" />
                            <span>{rec.vouchersCount} စောင်</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 px-4 py-2.5 border-t border-slate-200 flex items-center justify-between shrink-0 text-xs">
          <div className="text-[11px] text-slate-600 font-bold flex items-center gap-2">
            <span>ကာလအသားတင် အမြတ်/အရှုံး:</span>
            <span className={`font-black font-mono text-sm px-2 py-0.5 rounded-lg border ${
              grandTotals.isProfit 
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
                : 'bg-rose-100 text-rose-800 border-rose-300'
            }`}>
              {grandTotals.isProfit ? '+' : '-'}{formatAmount(Math.abs(grandTotals.netProfit), currency)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer transition-colors"
            >
              ပိတ်မည်
            </button>
          </div>
        </div>

      </div>

      {/* Selected Statement Record Inspector Dialog */}
      {selectedRecord && (
        <div className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[88vh] flex flex-col justify-between">
            {/* Detail Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                  selectedRecord.mode === '2d' ? 'bg-teal-500 text-white' : selectedRecord.mode === '3d' ? 'bg-indigo-500 text-white' : 'bg-emerald-500 text-white'
                }`}>
                  {selectedRecord.modeLabel}
                </span>
                <span className="font-black text-sm">{selectedRecord.name} (အသေးစိတ်ရှင်းတမ်း)</span>
              </div>
              <button
                onClick={() => { setSelectedRecordId(null); setInspectingVoucherId(null); setIsConfirmingDelete(false); setDeletePassword(''); setDeleteError(null); }}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Detail Content */}
            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              
              {/* Metrics summary - 8 exact steps */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-[10px] text-slate-500 font-bold block uppercase">၁။ မူလထိုးကြေး</span>
                  <span className="text-sm font-black font-mono text-slate-900">{formatAmount(selectedRecord.turnover, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-indigo-900 font-bold block uppercase">၂။ အထက်တင်ကြေး</span>
                  <span className="text-sm font-black font-mono text-indigo-900">{formatAmount(selectedRecord.totalForwarded, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-amber-800 font-bold block uppercase">၃။ အောက်လက်ကော်</span>
                  <span className="text-sm font-black font-mono text-amber-800">-{formatAmount(selectedRecord.agentCommission, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-sky-900 font-bold block uppercase">၄။ အမှန်ရောင်းငွေ</span>
                  <span className="text-sm font-black font-mono text-sky-950">{formatAmount(selectedRecord.netSales, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-emerald-800 font-bold block uppercase">၅။ အထက်ပေါက်ကြေး</span>
                  <span className="text-sm font-black font-mono text-emerald-800">+{formatAmount(selectedRecord.masterPayout, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-purple-800 font-bold block uppercase">၆။ အထက်ကော်မရှင်</span>
                  <span className="text-sm font-black font-mono text-purple-800">+{formatAmount(selectedRecord.forwardCommission, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-rose-700 font-bold block uppercase">၇။ ပေးလျှော်ငွေ</span>
                  <span className="text-sm font-black font-mono text-rose-700">-{formatAmount(selectedRecord.totalPayout, currency)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-600 font-bold block uppercase">၈။ အသားတင်ရလဒ်</span>
                  <span className={`text-sm font-black font-mono px-1.5 py-0.5 rounded inline-block ${
                    selectedRecord.isProfit ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {selectedRecord.isProfit ? '+' : '-'}{formatAmount(Math.abs(selectedRecord.netProfit), currency)}
                  </span>
                </div>
              </div>

              {/* Customer Filter & Vouchers list */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    <span>အရောင်းဘောင်ချာများ စာရင်း ({selectedRecord.vouchersCount} စောင်)</span>
                  </h4>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCommissionPromptTarget('record');
                        setIsCommissionPromptOpen(true);
                      }}
                      className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg font-black text-[11px] flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Percent className="w-3 h-3" />
                      <span>ထိုးသား / အထက်ဒိုင်ကော် ပြင်မည်</span>
                    </button>
                    <span className="text-[10px] text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md font-bold">
                      ပေါက်ဂဏန်း: {selectedRecord.winningResult}
                    </span>
                  </div>
                </div>

                {/* Customer Filter Pills / Dropdown */}
                {customerListForRecord.length > 0 && (
                  <div className="bg-slate-100 p-2 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-slate-700">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span>ထိုးသားအလိုက် Filter:</span>
                    </div>
                    <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerFilter('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                          selectedCustomerFilter === 'all'
                            ? 'bg-slate-900 text-white shadow-2xs'
                            : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                        }`}
                      >
                        အားလုံး (All) ({selectedRecord.vouchersList?.length || 0})
                      </button>
                      {customerListForRecord.map((cName) => {
                        const count = (selectedRecord.vouchersList || []).filter(
                          (v: any) => (v.customerName || 'အထွေထွေ').trim() === cName
                        ).length;
                        return (
                          <button
                            key={cName}
                            type="button"
                            onClick={() => setSelectedCustomerFilter(cName)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                              selectedCustomerFilter === cName
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                            }`}
                          >
                            {cName} ({count} စောင်)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {(() => {
                    const allVouchers = selectedRecord.vouchersList || [];
                    const vouchersToDisplay = allVouchers.filter((v: any) =>
                      selectedCustomerFilter === 'all'
                        ? true
                        : (v.customerName || 'အထွေထွေ').trim() === selectedCustomerFilter
                    );

                    if (vouchersToDisplay.length === 0) {
                      return <p className="p-4 text-center text-slate-400">ဤ filter အတွက် ဘောင်ချာမှတ်တမ်း မရှိပါ</p>;
                    }

                    return vouchersToDisplay.map((v: any, index: number) => {
                      const itemsStr = v.items ? v.items.map((it: any) => `${it.number}=${it.amount}`).join(', ') : (v.matchesSummary || v.description || '-');
                      const is3DRec = selectedRecord.mode === '3d';
                      const winNum = selectedRecord.winningResult ? String(selectedRecord.winningResult).trim() : '';
                      const recRound3D = is3DRec ? lottery3D.rounds.find(r => r.id === selectedRecord.rawRoundId) : undefined;
                      const effTodd3D = recRound3D && (recRound3D.status === 'settled' || recRound3D.status === 'closed' || !!recRound3D.winningNumber) && typeof recRound3D.toddMultiplier === 'number' && recRound3D.toddMultiplier >= 0
                        ? recRound3D.toddMultiplier
                        : (lottery3D.settings.defaultToddMultiplier ?? 0);
                      const toddSet = is3DRec && /^\d{3}$/.test(winNum) && effTodd3D > 0
                        ? new Set(getToddWinningNumbers(winNum))
                        : null;
                      const isValidNumericWin = (is3DRec && /^\d{3}$/.test(winNum)) || (selectedRecord.mode === '2d' && /^\d{2}$/.test(winNum));
                      const hasWonItem = v.items
                        ? v.items.some((it: any) => {
                            const itNum = String(it.number || '').trim();
                            return isValidNumericWin
                              ? (itNum === winNum || (toddSet?.has(itNum) ?? false))
                              : !!it.isWon;
                          })
                        : (v.status === 'settled' && (v.outcome === 'won' || v.outcome === 'half_won'));
                      const fallbackRate = selectedRecord.mode === '3d'
                        ? (lottery3D.settings.defaultCustomerDiscount ?? 0)
                        : selectedRecord.mode === '2d'
                        ? (lottery2D.settings.defaultCustomerDiscount ?? 0)
                        : (football.settings?.defaultCustomerDiscount ?? 0);
                      const resolvedVouch = getResolvedVoucherCommission({
                        voucher: v,
                        mode: selectedRecord.mode,
                        roundKey: selectedRecord.id,
                        defaultDownlineRate: fallbackRate,
                        globalRatesByMode,
                        roundRates
                      });
                      const voucherDisc = resolvedVouch.amount;
                      const displayNetPayable = is3DRec
                        ? Math.max(0, safeRound(resolvedVouch.gross - resolvedVouch.amount))
                        : (v.netPayable || v.subtotal || v.stakeAmount);
                      
                      return (
                        <div 
                          key={v.id || index} 
                          onClick={() => setInspectingVoucherId(getInspectingKey(v))}
                          className="p-2.5 hover:bg-indigo-50/50 transition-colors flex items-center justify-between text-[11px] cursor-pointer group"
                          title="ဤဘောင်ချာအား အပြည့်အစုံ ဖွင့်ကြည့်ရန် နှိပ်ပါ"
                        >
                          <div className="flex-1 min-w-0 pr-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold font-mono text-slate-900 group-hover:text-indigo-600 transition-colors">
                                {v.voucherNo || v.slipNo || `V-${index + 1}`}
                              </span>
                              <span className="text-slate-600 font-medium">({v.customerName || 'အထွေထွေ'})</span>
                              {hasWonItem && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 font-black text-[9px] rounded-md">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                                  <span>ပေါက်မဲ</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate max-w-md">
                              {itemsStr}
                            </div>
                          </div>
                          <div className="text-right shrink-0 flex items-center gap-1.5">
                            <div>
                              <span className="font-bold font-mono text-slate-900 block">
                                {formatAmount(displayNetPayable, currency)}
                              </span>
                              <div className="flex items-center justify-end gap-1.5 mt-0.5">
                                {voucherDisc > 0 && (
                                  <span className="text-[9px] text-amber-700 font-mono">
                                    (ကော် -{formatAmount(voucherDisc, currency)})
                                  </span>
                                )}
                                <span className={`text-[10px] ${v.isPaid ? 'text-emerald-600 font-bold' : 'text-slate-400'}`}>
                                  {v.isPaid ? 'ရှင်းပြီး ✓' : 'ကြွေးကျန်'}
                                </span>
                              </div>
                            </div>

                            {/* Actions: View, Edit, Delete */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectingVoucherId(getInspectingKey(v));
                              }}
                              className="px-2 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-lg font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-all"
                              title="ကြည့်မည်"
                            >
                              <Eye className="w-3 h-3" />
                              <span className="hidden sm:inline">ကြည့်မည်</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenVoucherAction('edit', v);
                              }}
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-600 text-amber-700 hover:text-white rounded-lg font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-all"
                              title="ပြင်မည်"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span className="hidden sm:inline">ပြင်မည်</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenVoucherAction('delete', v);
                              }}
                              className="px-2 py-1 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-lg font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-all"
                              title="ဖျက်မည်"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span className="hidden sm:inline">ဖျက်မည်</span>
                            </button>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>

                {/* Total filtered customer stake bottom summary bar */}
                <div className="bg-slate-900 text-white px-3 py-2 rounded-xl flex items-center justify-between text-xs font-bold shadow-xs">
                  <span>
                    {selectedCustomerFilter === 'all'
                      ? 'စုစုပေါင်း မူလထိုးကြေး (Total Turnover):'
                      : `${selectedCustomerFilter} ၏ စုစုပေါင်းထိုးကြေး:`}
                  </span>
                  <span className="text-amber-300 font-mono text-sm font-black">
                    {formatAmount(
                      (selectedRecord.vouchersList || [])
                        .filter((v: any) =>
                          selectedCustomerFilter === 'all'
                            ? true
                            : (v.customerName || 'အထွေထွေ').trim() === selectedCustomerFilter
                        )
                        .reduce((sum: number, v: any) => sum + getVoucherGrossTurnover(v), 0),
                      currency
                    )}
                  </span>
                </div>
              </div>

              {/* Forward slips for this round */}
              {selectedRecord.forwardList && selectedRecord.forwardList.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-indigo-600" />
                      <span>ဤပွဲစဉ်အတွက် ဒိုင်ကြီးဆီ လွှဲတင်စလစ်များ ({selectedRecord.forwardList.length} စောင်)</span>
                    </h4>
                    <span className="text-[10px] text-indigo-900 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md font-bold font-mono">
                      စုစုပေါင်း: {formatAmount(selectedRecord.totalForwarded, currency)}
                    </span>
                  </div>

                  <div className="border border-indigo-100 rounded-xl overflow-hidden max-h-48 overflow-y-auto divide-y divide-indigo-50 bg-indigo-50/20">
                    {selectedRecord.forwardList.map((f: any, fIdx: number) => {
                      const itemsStr = f.items ? f.items.map((it: any) => `${it.number}=${it.amount}`).join(', ') : '-';
                      const isSettled2D3D = selectedRecord.status === 'settled' && (selectedRecord.mode === '3d' || selectedRecord.mode === '2d');
                      const winNum = selectedRecord.winningResult ? String(selectedRecord.winningResult).trim() : '';
                      const recRound3D = selectedRecord.mode === '3d' ? lottery3D.rounds.find(r => r.id === selectedRecord.rawRoundId) : undefined;
                      const effTodd3D = recRound3D && (recRound3D.status === 'settled' || recRound3D.status === 'closed' || !!recRound3D.winningNumber) && typeof recRound3D.toddMultiplier === 'number' && recRound3D.toddMultiplier >= 0
                        ? recRound3D.toddMultiplier
                        : (lottery3D.settings.defaultToddMultiplier ?? 0);
                      const toddSet = selectedRecord.mode === '3d' && /^\d{3}$/.test(winNum) && effTodd3D > 0
                        ? new Set(getToddWinningNumbers(winNum))
                        : null;
                      const fwdWon = isSettled2D3D && !!winNum && Array.isArray(f.items) && f.items.some((it: any) => {
                        const num = String(it.number || '').trim();
                        return num === winNum || (toddSet?.has(num) ?? false);
                      });
                      const defaultUpline = selectedRecord.mode === '3d'
                        ? (lottery3D.settings.defaultCommissionRate ?? 0)
                        : selectedRecord.mode === '2d'
                        ? (lottery2D.settings.defaultCommissionRate ?? 0)
                        : (football.settings?.defaultCommissionRate ?? 0);
                      const resolvedFwdComm = getResolvedForwardCommission({
                        forwardSlip: f,
                        mode: selectedRecord.mode,
                        roundKey: selectedRecord.id,
                        defaultUplineRate: defaultUpline,
                        uplineGlobalRatesByMode,
                        uplineRoundRates
                      });
                      return (
                        <div key={fIdx} className={`p-2.5 flex items-center justify-between text-[11px] ${fwdWon ? 'bg-amber-50/70' : ''}`}>
                          <div className="flex-1 min-w-0 pr-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold font-mono text-indigo-950">{f.slipNo || `FWD-${fIdx + 1}`}</span>
                              <span className="text-slate-600 font-medium">({f.masterAgentName || 'ဒိုင်ချုပ်ကြီး'})</span>
                              {fwdWon && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 font-black text-[9px] rounded-md">
                                  <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                                  <span>ပေါက်မဲ</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate max-w-md">
                              {itemsStr}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-bold font-mono text-indigo-900 block">
                              {formatAmount(f.totalAmount ?? f.stakeAmount ?? 0, currency)}
                            </span>
                            <span className="text-[9px] text-emerald-700 font-mono">
                              (ကော် {resolvedFwdComm.rate}% • +{formatAmount(resolvedFwdComm.amount, currency)})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* PIN-Protected Deletion Area */}
              <div className="border-t border-slate-200 pt-3 space-y-2">
                {!isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-3 bg-rose-50/70 border border-rose-200 rounded-xl p-2.5">
                    <div>
                      <h5 className="font-black text-rose-950 text-xs">ဤရှင်းတမ်းမှတ်တမ်းအား ဖျက်သိမ်းလိုပါသလား။</h5>
                      <p className="text-[10px] text-rose-800">ဖျက်သိမ်းပြီးပါက ဤပွဲစဉ်၏ အရောင်းနှင့် ဘောင်ချာများ အားလုံး ပျက်သွားမည်။</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsConfirmingDelete(true)}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg cursor-pointer transition-colors shadow-2xs shrink-0"
                    >
                      ဖျက်မည်
                    </button>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-slate-300 rounded-2xl p-3.5 space-y-2 animate-in fade-in">
                    <div className="flex items-center gap-2 text-slate-800 font-bold">
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                      <span>ဖျက်သိမ်းရန် ဆက်တင်လျှို့ဝှက်နံပါတ် (Password) လိုအပ်ပါသည်</span>
                    </div>
                    
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        placeholder="လျှို့ဝှက်နံပါတ် ရိုက်ထည့်ပါ"
                        value={deletePassword}
                        onChange={(e) => { setDeletePassword(e.target.value); setDeleteError(null); }}
                        className="flex-1 bg-white border border-slate-300 focus:border-rose-500 rounded-xl px-3 py-1.5 outline-none font-bold text-slate-900 shadow-2xs text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleDeleteRecord}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer shadow-xs text-xs"
                      >
                        အတည်ပြုဖျက်မည်
                      </button>
                      <button
                        type="button"
                        onClick={() => { setIsConfirmingDelete(false); setDeletePassword(''); setDeleteError(null); }}
                        className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer text-xs"
                      >
                        မဖျက်တော့ပါ
                      </button>
                    </div>

                    {deleteError && (
                      <p className="text-xs text-rose-600 font-bold flex items-center gap-1">
                        ⚠️ {deleteError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-4 py-2.5 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => { setSelectedRecordId(null); setInspectingVoucherId(null); setIsConfirmingDelete(false); setDeletePassword(''); setDeleteError(null); }}
                className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer text-xs"
              >
                ပိတ်မည်
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Single Voucher Slip Inspector Modal */}
      {inspectingVoucher && (
        <div className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in zoom-in-95 duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col justify-between max-h-[90vh]">
            {/* Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-teal-400" />
                <span className="font-black text-sm">
                  ဘောင်ချာ အသေးစိတ်စစ်ဆေးခြင်း ({inspectingVoucher.voucherNo || inspectingVoucher.slipNo})
                </span>
              </div>
              <button
                onClick={() => setInspectingVoucherId(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Voucher Body (Printable Slip Styled) */}
            <div id="statement-single-voucher" className="p-4 overflow-y-auto space-y-3 text-xs bg-slate-50/50">
              {/* Slip Header */}
              <div className="text-center border-b border-slate-200 pb-2">
                <h3 className="font-black text-slate-900 text-sm">
                  {lottery2D.settings.shopName || lottery3D.settings.shopName || 'ရွှေမင်္ဂလာ'}
                </h3>
                <p className="text-[10px] text-slate-500 font-bold">
                  {selectedRecord?.modeLabel || 'အရောင်းဘောင်ချာ'} • {new Date(inspectingVoucher.createdAt).toLocaleString('en-GB')}
                </p>
                <div className="mt-1 inline-block px-2.5 py-0.5 bg-slate-900 text-white rounded-md font-mono font-bold text-xs">
                  {inspectingVoucher.voucherNo || inspectingVoucher.slipNo}
                </div>
              </div>

              {/* Customer info */}
              <div className="flex justify-between items-center bg-white p-2.5 rounded-xl border border-slate-200 text-[11px]">
                <div>
                  <span className="text-slate-400 text-[10px] block">ဝယ်သူအမည်:</span>
                  <span className="font-bold text-slate-800">{inspectingVoucher.customerName || 'အထွေထွေ'}</span>
                </div>
                {inspectingVoucher.customerPhone && (
                  <div className="text-right">
                    <span className="text-slate-400 text-[10px] block">ဖုန်းနံပါတ်:</span>
                    <span className="font-bold text-slate-800 font-mono">{inspectingVoucher.customerPhone}</span>
                  </div>
                )}
              </div>

              {/* Items Table for 2D/3D */}
              {Array.isArray(inspectingVoucher.items) && inspectingVoucher.items.length > 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-1.5 px-2.5">စဉ်</th>
                        <th className="py-1.5 px-2.5">ဂဏန်း</th>
                        <th className="py-1.5 px-2.5">ပုံစံ</th>
                        <th className="py-1.5 px-2.5 text-right">ထိုးငွေ</th>
                        <th className="py-1.5 px-2.5 text-center">ပေါက်/မပေါက်</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inspectingVoucher.items.map((it: any, idx: number) => {
                        const winNum = selectedRecord?.winningResult ? String(selectedRecord.winningResult).trim() : '';
                        const is3DRec = selectedRecord?.mode === '3d';
                        const recRound3D = is3DRec ? lottery3D.rounds.find(r => r.id === selectedRecord?.rawRoundId) : undefined;
                        const effTodd3D = recRound3D && (recRound3D.status === 'settled' || recRound3D.status === 'closed' || !!recRound3D.winningNumber) && typeof recRound3D.toddMultiplier === 'number' && recRound3D.toddMultiplier >= 0
                          ? recRound3D.toddMultiplier
                          : (lottery3D.settings.defaultToddMultiplier ?? 0);
                        const itNum = String(it.number || '').trim();
                        const isStraightWin = !!winNum && itNum === winNum;
                        const isToddWin = !isStraightWin && is3DRec && /^\d{3}$/.test(winNum) && effTodd3D > 0 && getToddWinningNumbers(winNum).includes(itNum);
                        const isValidNumericWin = (is3DRec && /^\d{3}$/.test(winNum)) || (selectedRecord?.mode === '2d' && /^\d{2}$/.test(winNum));
                        const isWin = isValidNumericWin ? (isStraightWin || isToddWin) : !!it.isWon;
                        return (
                          <tr key={idx} className={isWin ? (isToddWin ? 'bg-indigo-50/80 font-bold' : 'bg-amber-50/80 font-bold') : ''}>
                            <td className="py-1.5 px-2.5 text-slate-400 font-mono">{idx + 1}</td>
                            <td className="py-1.5 px-2.5 font-black font-mono text-slate-900 text-sm">
                              {isWin && selectedRecord?.status === 'settled' && (
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500 inline mr-1 shrink-0" />
                              )}
                              {it.number}
                            </td>
                            <td className="py-1.5 px-2.5 text-[10px] text-slate-500 font-bold">
                              {it.isRumble || it.betType === 'rumble' ? 'အာ (ပတ်)' : 'ဒဲ့'}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-800">
                              {formatAmount(it.amount, currency)}
                            </td>
                            <td className="py-1.5 px-2.5 text-center">
                              {isWin ? (
                                <span className={`px-1.5 py-0.2 text-white font-black text-[9px] rounded ${isToddWin ? 'bg-indigo-600' : 'bg-rose-600'}`}>
                                  {isToddWin ? 'ပတ်လည် ✓' : 'ပေါက် ✓'}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                /* Football Slip Details */
                <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 font-bold">ဘောလုံးလိုင်း:</span>
                    <span className="font-bold text-slate-900">{inspectingVoucher.slipType === 'body' ? 'ဘော်ဒီ' : 'မောင်း'}</span>
                  </div>
                  {inspectingVoucher.matchesSummary && (
                    <div className="p-2 bg-slate-50 rounded-lg text-[10px] font-mono text-slate-700 whitespace-pre-wrap">
                      {inspectingVoucher.matchesSummary}
                    </div>
                  )}
                </div>
              )}

              {/* Financial Calculation Breakdown */}
              {(() => {
                const is3DInsp = selectedRecord?.mode === '3d';
                const resolved3DInsp = is3DInsp && selectedRecord
                  ? getResolvedVoucherCommission({
                      voucher: inspectingVoucher,
                      mode: '3d',
                      roundKey: selectedRecord.id,
                      defaultDownlineRate: lottery3D.settings.defaultCustomerDiscount ?? 0,
                      globalRatesByMode,
                      roundRates
                    })
                  : null;
                const inspGross = resolved3DInsp ? resolved3DInsp.gross : getVoucherGrossTurnover(inspectingVoucher);
                const inspDiscRate = resolved3DInsp ? resolved3DInsp.rate : (inspectingVoucher.discountPercent || 0);
                const inspDiscAmt = resolved3DInsp ? resolved3DInsp.amount : (inspectingVoucher.discountAmount || 0);
                const inspNet = resolved3DInsp
                  ? Math.max(0, safeRound(resolved3DInsp.gross - resolved3DInsp.amount))
                  : (inspectingVoucher.netPayable || getVoucherGrossTurnover(inspectingVoucher));

                return (
                  <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5 text-[11px]">
                    <div className="flex justify-between items-center text-slate-600">
                      <span>၁။ မူလထိုးကြေး စုစုပေါင်း:</span>
                      <span className="font-bold font-mono text-slate-900">
                        {formatAmount(inspGross, currency)}
                      </span>
                    </div>
                    {inspDiscAmt > 0 && (
                      <div className="flex justify-between items-center text-amber-800">
                        <span>၂။ အောက်လက် ကော်မရှင်ခ ({inspDiscRate}%):</span>
                        <span className="font-bold font-mono">
                          -{formatAmount(inspDiscAmt, currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between items-center pt-1 border-t border-slate-100 text-slate-900 font-bold">
                      <span>၃။ အသားတင် ကျသင့်ငွေ (ပေးငွေ):</span>
                      <span className="text-sm font-black font-mono text-indigo-900">
                        {formatAmount(inspNet, currency)}
                      </span>
                    </div>
                    {inspectingVoucher.totalPayout > 0 && (
                      <div className="flex justify-between items-center pt-1 border-t border-slate-100 text-rose-700 font-bold">
                        <span>★ ပေါက်မဲ ပေးလျော်ငွေ:</span>
                        <span className="text-sm font-black font-mono">
                          +{formatAmount(inspectingVoucher.totalPayout || inspectingVoucher.actualPayout || 0, currency)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Slip Action Buttons */}
            <div className="bg-slate-50 px-4 py-2.5 border-t border-slate-200 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => {
                  const is3DInsp = selectedRecord?.mode === '3d';
                  const resolved3DInsp = is3DInsp && selectedRecord
                    ? getResolvedVoucherCommission({
                        voucher: inspectingVoucher,
                        mode: '3d',
                        roundKey: selectedRecord.id,
                        defaultDownlineRate: lottery3D.settings.defaultCustomerDiscount ?? 0,
                        globalRatesByMode,
                        roundRates
                      })
                    : null;
                  const inspGross = resolved3DInsp ? resolved3DInsp.gross : getVoucherGrossTurnover(inspectingVoucher);
                  const inspDiscAmt = resolved3DInsp ? resolved3DInsp.amount : (inspectingVoucher.discountAmount || 0);
                  const inspNet = resolved3DInsp
                    ? Math.max(0, safeRound(resolved3DInsp.gross - resolved3DInsp.amount))
                    : (inspectingVoucher.netPayable || getVoucherGrossTurnover(inspectingVoucher));
                  const text = `🧾 ${lottery2D.settings.shopName || lottery3D.settings.shopName || 'ရွှေမင်္ဂလာ'}
ဘောင်ချာအမှတ်: ${inspectingVoucher.voucherNo || inspectingVoucher.slipNo}
ရက်စွဲ: ${new Date(inspectingVoucher.createdAt).toLocaleString('en-GB')}
ဝယ်သူ: ${inspectingVoucher.customerName || 'အထွေထွေ'}
--------------------------------
${Array.isArray(inspectingVoucher.items) ? inspectingVoucher.items.map((it: any) => `${it.number}=${it.amount}`).join('\n') : inspectingVoucher.matchesSummary || ''}
--------------------------------
မူလထိုးကြေး: ${formatAmount(inspGross, currency)}
${inspDiscAmt > 0 ? `အောက်လက်ကော်: -${formatAmount(inspDiscAmt, currency)}\n` : ''}အမှန်ပေးငွေ: ${formatAmount(inspNet, currency)}`;
                  navigator.clipboard.writeText(text);
                  setCopiedVoucherText(true);
                  setTimeout(() => setCopiedVoucherText(false), 2000);
                }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {copiedVoucherText ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Receipt className="w-3.5 h-3.5" />}
                <span>{copiedVoucherText ? 'ကူးပြီးပြီ ✓' : 'စာသား ကော်ပီ'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printStatementReport('statement-single-voucher', `ဘောင်ချာ - ${inspectingVoucher.voucherNo || inspectingVoucher.slipNo}`)}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>ပရင့်ထုတ်</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingVoucherId(null)}
                  className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs cursor-pointer"
                >
                  ပိတ်မည်
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Individual Voucher Action (Edit / Delete) Password Prompt Modal */}
      {voucherActionModal && (
        <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in zoom-in-95 duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className={`px-4 py-3 flex items-center justify-between text-white ${
              voucherActionModal.type === 'delete' ? 'bg-rose-900' : 'bg-slate-900'
            }`}>
              <div className="flex items-center gap-2 font-black text-sm">
                {voucherActionModal.type === 'delete' ? (
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                ) : (
                  <Edit2 className="w-4 h-4 text-amber-400" />
                )}
                <span>
                  {voucherActionModal.type === 'delete'
                    ? `ဘောင်ချာ (${voucherActionModal.voucher.voucherNo || voucherActionModal.voucher.slipNo || ''}) ဖျက်မည်`
                    : `ဘောင်ချာ (${voucherActionModal.voucher.voucherNo || voucherActionModal.voucher.slipNo || ''}) ပြင်မည်`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setVoucherActionModal(null); setVoucherActionPassword(''); setVoucherActionError(null); }}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              {voucherActionModal.type === 'edit' && (
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">ဝယ်သူအမည် ပြင်ဆင်ရန်:</label>
                  <input
                    type="text"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-1.5 outline-none font-bold text-slate-900"
                    placeholder="ဝယ်သူအမည် ရိုက်ထည့်ပါ"
                  />
                </div>
              )}

              {voucherActionModal.type === 'delete' && (
                <p className="text-rose-700 font-bold bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                  ⚠️ ဤဘောင်ချာအား ဖျက်သိမ်းလိုက်ပါက သက်ဆိုင်ရာ စာရင်းများနှင့် စာသားမှတ်တမ်း (Raw text clips) အားလုံးမှ ပျက်သွားပါမည်။
                </p>
              )}

              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">
                  အတည်ပြုရန် လျှို့ဝှက်နံပါတ် (Owner PIN / Password) ရိုက်ထည့်ပါ:
                </label>
                <input
                  type="password"
                  value={voucherActionPassword}
                  onChange={(e) => { setVoucherActionPassword(e.target.value); setVoucherActionError(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmVoucherAction(); }}
                  autoFocus
                  className="w-full bg-slate-50 border border-slate-300 focus:border-rose-500 rounded-xl px-3 py-1.5 outline-none font-mono font-bold text-slate-900"
                  placeholder="Password / PIN ရိုက်ထည့်ပါ"
                />
              </div>

              {voucherActionError && (
                <p className="text-xs text-rose-600 font-bold flex items-center gap-1">
                  ⚠️ {voucherActionError}
                </p>
              )}
            </div>

            <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => { setVoucherActionModal(null); setVoucherActionPassword(''); setVoucherActionError(null); }}
                className="px-3.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl cursor-pointer text-xs"
              >
                မလုပ်တော့ပါ
              </button>
              <button
                type="button"
                onClick={handleConfirmVoucherAction}
                className={`px-4 py-1.5 font-bold text-white rounded-xl cursor-pointer text-xs shadow-xs ${
                  voucherActionModal.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {voucherActionModal.type === 'delete' ? 'အတည်ပြုဖျက်မည်' : 'အတည်ပြုပြင်မည်'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PeriodSettlementModal
        isOpen={isPeriodSettlementOpen}
        onClose={() => setIsPeriodSettlementOpen(false)}
        modeFilter={effectiveMode}
      />

      <PeriodCloseReportModal
        isOpen={isPeriodCloseModalOpen}
        onClose={() => setIsPeriodCloseModalOpen(false)}
        initialMode={effectiveMode}
        statementStartDate={startDate}
        statementEndDate={endDate}
      />

      <CustomerCommissionPromptModal
        isOpen={isCommissionPromptOpen}
        records={
          commissionPromptTarget === 'record' && selectedRecord
            ? [selectedRecord]
            : statementRecords
        }
        currency={currency}
        defaultFallbackRate={
          effectiveMode === '2d'
            ? (lottery2D.settings.defaultCustomerDiscount ?? 0)
            : effectiveMode === 'football'
            ? (football.settings?.defaultCustomerDiscount ?? 0)
            : (lottery3D.settings.defaultCustomerDiscount ?? 0)
        }
        defaultUplineFallbackRate={
          commissionPromptTarget === 'record' && selectedRecord
            ? selectedRecord.mode === '2d'
              ? (lottery2D.settings.defaultCommissionRate ?? 0)
              : selectedRecord.mode === 'football'
              ? (football.settings?.defaultCommissionRate ?? 0)
              : (lottery3D.settings.defaultCommissionRate ?? 0)
            : effectiveMode === '2d'
            ? (lottery2D.settings.defaultCommissionRate ?? 0)
            : effectiveMode === 'football'
            ? (football.settings?.defaultCommissionRate ?? 0)
            : (lottery3D.settings.defaultCommissionRate ?? 0)
        }
        defaultFallbackRatesByMode={{
          '2d': lottery2D.settings.defaultCustomerDiscount ?? 0,
          '3d': lottery3D.settings.defaultCustomerDiscount ?? 0,
          'football': football.settings?.defaultCustomerDiscount ?? 0
        }}
        defaultUplineFallbackRatesByMode={{
          '2d': lottery2D.settings.defaultCommissionRate ?? 0,
          '3d': lottery3D.settings.defaultCommissionRate ?? 0,
          'football': football.settings?.defaultCommissionRate ?? 0
        }}
        title={
          commissionPromptTarget === 'record' && selectedRecord
            ? `${selectedRecord.name} - ထိုးသား / အထက်ဒိုင်ကော် သတ်မှတ်ရန်`
            : 'ထိုးသားကော် / အထက်ဒိုင်ကော် သတ်မှတ်ရန်'
        }
        onConfirm={() => {
          setCommissionRevision((r) => r + 1);
          setIsCommissionPromptOpen(false);
        }}
        onClose={() => setIsCommissionPromptOpen(false)}
      />
    </div>
  );
};
