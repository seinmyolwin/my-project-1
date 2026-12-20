import React, { useState, useMemo, useEffect } from 'react';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import {
  Receipt,
  Search,
  Printer,
  Trash2,
  Phone,
  User,
  X,
  FileSpreadsheet,
  Eye,
  Copy,
  Check,
  Trophy,
  ShieldAlert,
  Send,
  Edit2,
  ChevronDown,
  Star,
  FileText
} from 'lucide-react';
import { useLottery } from '../context/LotteryContext';
import { Voucher, ForwardSlip } from '../types';
import { cleanMasterAgentName } from '../utils/storage';
import { formatAmount, getToddWinningNumbers } from '../utils/lotteryUtils';
import { printVoucherSlip } from '../utils/printUtils';
import { getRawClips, findRawClipForVoucher, RawBetClip } from '../utils/rawClipsUtils';
import { resolveThreeDVoucherTotals } from '../utils/statementUtils';
import {
  COMMISSION_UPDATED_EVENT,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions
} from '../utils/commissionUtils';

interface VouchersViewProps {
  onOpenPrintVoucher: (voucher: Voucher) => void;
  onOpenForwardAllModal?: () => void;
  focusedVoucher?: { voucherNo: string; key: number } | null;
  onClearFocusedVoucher?: () => void;
  onOpenRawClipsModal?: () => void;
  onOpenRawClipForVoucher?: (voucher: Voucher) => void;
}

export const VouchersView: React.FC<VouchersViewProps> = ({
  onOpenPrintVoucher,
  onOpenForwardAllModal,
  focusedVoucher,
  onClearFocusedVoucher,
  onOpenRawClipsModal,
  onOpenRawClipForVoucher
}) => {
  const {
    settings,
    activeRound,
    activeRoundVouchers,
    activeRoundForwardSlips,
    aggregates,
    updateVoucher,
    deleteVoucher,
    deleteForwardSlip,
    exportToExcel
  } = useLottery();

  const isMyanmar = settings.language === 'my';

  // Tab filter: all customer vouchers vs master agent forward slips (matching 2D layout)
  const [activeTabType, setActiveTabType] = useState<'all' | 'customer' | 'forward'>('all');

  const voucherTabs = ['all', 'customer', 'forward'] as const;
  const handleVoucherSwipeLeft = () => {
    const idx = voucherTabs.indexOf(activeTabType);
    if (idx !== -1 && idx < voucherTabs.length - 1) setActiveTabType(voucherTabs[idx + 1]);
  };
  const handleVoucherSwipeRight = () => {
    const idx = voucherTabs.indexOf(activeTabType);
    if (idx > 0) setActiveTabType(voucherTabs[idx - 1]);
  };
  const voucherSwipeHandlers = useSwipeGesture({
    onSwipeLeft: handleVoucherSwipeLeft,
    onSwipeRight: handleVoucherSwipeRight,
    threshold: 45
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [selectedVoucher, setSelectedVoucher] = useState<Voucher | null>(null);
  const [selectedForwardSlip, setSelectedForwardSlip] = useState<ForwardSlip | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rawClips, setRawClips] = useState<RawBetClip[]>(() => getRawClips());
  const [commissionRevision, setCommissionRevision] = useState(0);

  useEffect(() => {
    const syncClips = () => setRawClips(getRawClips());
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener('shwe_raw_clips_updated', syncClips);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => {
      window.removeEventListener('shwe_raw_clips_updated', syncClips);
      window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    };
  }, []);

  const { globalRates3D, roundRates3D } = useMemo(() => ({
    globalRates3D: getCustomerCommissionRates('3d'),
    roundRates3D: getAllRoundCustomerCommissions()
  }), [commissionRevision, activeRound?.id]);

  const getResolved3DTotals = (v: Voucher) =>
    resolveThreeDVoucherTotals({
      voucher: v,
      roundId: v.roundId || activeRound?.id,
      defaultDownlineRate: settings.defaultCustomerDiscount ?? 0,
      globalRates: globalRates3D,
      roundRates: roundRates3D
    });

  useEffect(() => {
    if (focusedVoucher?.voucherNo) {
      setActiveTabType('customer');
      setCustomerFilter('all');
      setSearchTerm(focusedVoucher.voucherNo);
    }
  }, [focusedVoucher?.key]);

  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [editingCustomerName, setEditingCustomerName] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);

  const handleStartEditCustomer = (v: Voucher, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingVoucherId(v.id);
    setEditingCustomerName(v.customerName);
  };

  const handleSaveEditCustomer = (v: Voucher, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const trimmed = editingCustomerName.trim();
    if (!trimmed) {
      setActionError('ထိုးသူအမည် ထည့်သွင်းပေးပါ');
      return;
    }
    try {
      updateVoucher(v.id, { customerName: trimmed });
      setActionError(null);
      if (selectedVoucher && selectedVoucher.id === v.id) {
        setSelectedVoucher({ ...selectedVoucher, customerName: trimmed });
      }
      setEditingVoucherId(null);
    } catch (err: any) {
      setActionError(err?.message || 'အိုးစည်လေး ဘောင်ချာပြင်ဆင်၍ မရပါ');
    }
  };

  const handleCancelEditCustomer = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingVoucherId(null);
  };

  const availableCustomers = useMemo(() => {
    return Array.from(new Set(activeRoundVouchers.map(v => v.customerName))).filter(Boolean).sort();
  }, [activeRoundVouchers]);

  // Filter Customer Vouchers (newest first, matching 2D)
  const filteredCustomerVouchers = useMemo(() => {
    let list = activeRoundVouchers.filter(v => v.status !== 'cancelled');
    if (customerFilter !== 'all') {
      list = list.filter(v => v.customerName === customerFilter);
    }
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      list = list.filter(
        v =>
          v.voucherNo.toLowerCase().includes(q) ||
          v.customerName.toLowerCase().includes(q) ||
          (((v) as { customerPhone?: string }).customerPhone && ((v) as { customerPhone?: string }).customerPhone!.toLowerCase().includes(q)) ||
          v.items.some(it => it.number.includes(q))
      );
    }
    return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [activeRoundVouchers, searchTerm, customerFilter]);

  // Filter Forward Slips (newest first, matching 2D)
  const filteredForwardSlips = useMemo(() => {
    let list = activeRoundForwardSlips;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      list = list.filter(
        s =>
          s.slipNo.toLowerCase().includes(q) ||
          s.masterAgentName.toLowerCase().includes(q) ||
          (s.masterAgentPhone && s.masterAgentPhone.toLowerCase().includes(q)) ||
          s.items.some(it => it.number.includes(q))
      );
    }
    return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [activeRoundForwardSlips, searchTerm]);

  // Copy text for Customer Voucher (SMS/Chat)
  const handleCopyVoucherText = (v: Voucher) => {
    const totals = getResolved3DTotals(v);
    const lines = v.items
      .map(i => `${i.number}${i.betType === 'rumble' ? ' R' : ''} = ${formatAmount(i.amount, settings.currency)}`)
      .join('\n');

    const text = `🧾 ${settings.shopName || 'အိုးစည်လေး'}
ဘောင်ချာအမှတ်: ${v.voucherNo}
ပွဲစဉ်: ${activeRound?.name || '-'}
ရက်စွဲ: ${new Date(v.createdAt).toLocaleString('en-GB')}
ဝယ်သူ: ${v.customerName} ${((v) as { customerPhone?: string }).customerPhone ? `(${((v) as { customerPhone?: string }).customerPhone})` : ''}
--------------------------------
${lines}
--------------------------------
စုစုပေါင်း: ${formatAmount(totals.gross, settings.currency)}
${totals.discountAmount > 0 ? `လျှော့ငွေ (${totals.discountPercent}%): -${formatAmount(totals.discountAmount, settings.currency)}\n` : ''}အသားတင် ကျသင့်ငွေ: ${formatAmount(totals.netPayable, settings.currency)}

${settings.voucherFooterMessage || 'ကံကောင်းပါစေ - ကျေးဇူးတင်ပါသည်'}`;

    navigator.clipboard.writeText(text);
    setCopiedId(v.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Copy text for Master Agent Forward Slip (ဒိုင်ကြီးလွှဲစလစ်)
  const handleCopyForwardText = (s: ForwardSlip) => {
    const lines = s.items
      .map(it => `${it.number} = ${formatAmount(it.amount, settings.currency)}`)
      .join('\n');

    const text = `【${s.slipNo}】
ပွဲစဉ်: ${activeRound?.name || '-'}
ရက်စွဲ: ${new Date(s.createdAt).toLocaleString('en-GB')}
ဒိုင်: ${cleanMasterAgentName(s.masterAgentName)} ${s.masterAgentPhone ? `(${s.masterAgentPhone})` : ''}
--------------------------------
${lines}
--------------------------------
စုစုပေါင်း လွှဲငွေ: ${formatAmount(s.totalAmount, settings.currency)}
ကော်မရှင် (${s.commissionRate}%): +${formatAmount(s.commissionAmount, settings.currency)}
အမှန်ပေးငွေ: ${formatAmount(s.netPaid, settings.currency)}
${s.notes ? `မှတ်ချက်: ${s.notes}\n` : ''}`;

    navigator.clipboard.writeText(text);
    setCopiedId(s.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Winning helper for 3D (Straight + Todd)
  const isSettledRound = activeRound?.status === 'settled' && !!activeRound?.winningNumber;
  const winNum = isSettledRound ? activeRound!.winningNumber!.trim().padStart(3, '0') : '';
  const effToddMult =
    typeof activeRound?.toddMultiplier === 'number' && activeRound.toddMultiplier >= 0
      ? activeRound.toddMultiplier
      : (settings.defaultToddMultiplier ?? 0);
  const toddSet = useMemo(() => {
    return winNum.length === 3 && effToddMult > 0 ? new Set(getToddWinningNumbers(winNum)) : null;
  }, [winNum, effToddMult]);

  // Summary counts
  const nonCancelledVouchers = useMemo(
    () => activeRoundVouchers.filter(v => v.status !== 'cancelled'),
    [activeRoundVouchers]
  );
  const totalCustomerCount = nonCancelledVouchers.length;
  const totalForwardCount = activeRoundForwardSlips.length;
  const totalCustomerSales = nonCancelledVouchers.reduce((acc, v) => acc + getResolved3DTotals(v).netPayable, 0);
  const totalForwardAmount = activeRoundForwardSlips.reduce((acc, s) => acc + s.totalAmount, 0);

  const handleForwardAllBets = () => {
    if (activeRound?.status === 'settled' || activeRound?.status === 'closed') {
      alert(isMyanmar ? 'ဤပွဲစဉ်သည် ပေါက်ဂဏန်း အတည်ပြုပြီး/ပိတ်သိမ်းပြီး ဖြစ်သဖြင့် လွှဲတင်၍ မရတော့ပါ' : 'Round is closed or settled.');
      return;
    }
    const items = (Object.values(aggregates) as any[])
      .map(agg => ({
        number: agg.number,
        amount: Math.max(0, agg.totalSold - (agg.forwardedAmount || 0))
      }))
      .filter(i => i.amount > 0);

    if (items.length === 0) {
      alert(isMyanmar ? 'အထက်ဒိုင်သို့ လွှဲတင်ရန် ကျန်ရှိသော အကွက်များ မရှိသေးပါ' : 'No bets available to forward.');
      return;
    }

    onOpenForwardAllModal?.();
  };

  return (
    <div className="max-w-7xl mx-auto p-3 sm:p-6 space-y-6" {...voucherSwipeHandlers}>
      {actionError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-bold text-rose-800 flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-1 text-rose-500 hover:text-rose-800 cursor-pointer"
            aria-label="Close error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header and Filter Bar */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Receipt className="w-5 h-5 text-indigo-600" />
              <span>{isMyanmar ? 'အိုးစည်လေး ပြေစာနှင့် ဘောင်ချာမှတ်တမ်းများ' : 'အိုးစည်လေး Vouchers & Forward Slips'}</span>
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              {activeRound?.name} • စုစုပေါင်း အရောင်း {formatAmount(totalCustomerSales, settings.currency)} | ဒိုင်ကြီးတင်ငွေ {formatAmount(totalForwardAmount, settings.currency)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder={
                  activeTabType === 'forward'
                    ? (isMyanmar ? 'ဒိုင်လွှဲစလစ်နံပါတ် / ဒိုင်ချုပ် / ဂဏန်း...' : 'Search forward slip...')
                    : (isMyanmar ? 'ဘောင်ချာအမှတ် / ဝယ်သူ / ဂဏန်း...' : 'Search voucher or number...')
                }
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-10 pl-9 pr-3 text-xs rounded-xl border border-slate-300 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-200 bg-slate-50"
              />
            </div>

            {availableCustomers.length > 0 && (
              <select
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
                className="h-10 px-3 text-xs rounded-xl border border-slate-300 bg-white font-bold text-slate-700 shadow-2xs shrink-0"
              >
                <option value="all">ထိုးသူအားလုံး ({availableCustomers.length})</option>
                {availableCustomers.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleForwardAllBets}
              className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
              title="ရှိသမျှအကွက်အားလုံး စစ်ဆေးပြင်ဆင်ပြီး အထက်ဒိုင်သို့ လွှဲတင်မည်"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isMyanmar ? 'အကွက်အားလုံး လွှဲတင်မည်' : 'Forward All'}</span>
            </button>

            <button
              type="button"
              onClick={exportToExcel}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
              title="ဘောင်ချာများနှင့် ဒိုင်လွှဲစာရင်းအားလုံး Excel ထုတ်မည်"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{isMyanmar ? 'Excel ထုတ်' : 'Export'}</span>
            </button>
          </div>
        </div>

        {/* Tab Switcher: သီးသန့်ခွဲကြည့်ရန် (All vs Customer Vouchers vs Master Agent Forward Slips) */}
        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTabType('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTabType === 'all'
                ? 'bg-slate-900 text-white shadow-xs ring-2 ring-slate-800'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>{isMyanmar ? 'အားလုံး ပေါင်းကြည့်မည်' : 'All Records'}</span>
            <span className="px-1.5 py-0.2 bg-white/20 rounded-md text-[10px] font-mono">
              {totalCustomerCount + totalForwardCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTabType('customer')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTabType === 'customer'
                ? 'bg-indigo-600 text-white shadow-xs ring-2 ring-indigo-400/40'
                : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200/60'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{isMyanmar ? 'ထိုးသူ/ဝယ်သူ ဘောင်ချာများ' : 'Customer Vouchers'}</span>
            <span className="px-1.5 py-0.2 bg-indigo-800/30 text-indigo-100 rounded-md text-[10px] font-mono">
              {totalCustomerCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTabType('forward')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTabType === 'forward'
                ? 'bg-amber-600 text-white shadow-xs ring-2 ring-amber-400/40'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/60'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isMyanmar ? 'ဒိုင်ကြီးဆီတင်သော စလစ်များ (သီးသန့်)' : 'Master Agent Forward Slips'}</span>
            <span className="px-1.5 py-0.2 bg-amber-800/30 text-amber-100 rounded-md text-[10px] font-mono">
              {totalForwardCount}
            </span>
          </button>
        </div>

        {focusedVoucher && searchTerm.trim().toLowerCase() === focusedVoucher.voucherNo.trim().toLowerCase() && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-indigo-900">
              <Receipt className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                မူရင်းစာသားမှ ချိတ်ဆက်ထားသော ဘောင်ချာ: <span className="font-mono font-black">{focusedVoucher.voucherNo}</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onOpenRawClipsModal && (
                <button
                  type="button"
                  onClick={onOpenRawClipsModal}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3 h-3 text-amber-300" />
                  <span>မူရင်းစာသားသို့ ပြန်မည်</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  onClearFocusedVoucher?.();
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-[11px] cursor-pointer"
              >
                အားလုံးပြန်ပြမည်
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 1. MASTER AGENT FORWARD SLIPS SECTION (ဒိုင်ကြီးဆီတင်သော ဘောင်ချာများ) */}
      {/* ========================================================================= */}
      {(activeTabType === 'all' || activeTabType === 'forward') && (
        <div className="bg-white rounded-3xl border border-indigo-200 shadow-sm overflow-hidden">
          <div className="bg-gradient-to-r from-indigo-900 to-indigo-950 px-5 py-3.5 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-300" />
              <h3 className="text-xs sm:text-sm font-black tracking-wide">
                {isMyanmar ? 'ဒိုင်ကြီးဆီ ပြန်တင်ထားသော ပြေစာစလစ်များ' : 'Forwarded Slips to Master Agent'}
              </h3>
              <span className="px-2 py-0.5 bg-amber-400 text-amber-950 text-[11px] font-black rounded-full">
                {filteredForwardSlips.length} စောင်
              </span>
            </div>
            <span className="text-[11px] text-indigo-200 font-bold">
              စုစုပေါင်းလွှဲငွေ: {formatAmount(filteredForwardSlips.reduce((a, s) => a + s.totalAmount, 0), settings.currency)}
            </span>
          </div>

          {filteredForwardSlips.length === 0 ? (
            <div className="py-10 text-center text-slate-400 space-y-2">
              <Send className="w-8 h-8 mx-auto stroke-1 text-slate-300" />
              <p className="text-xs font-semibold">
                {isMyanmar ? 'ဒိုင်ကြီးဆီ တင်ထားသော ဘောင်ချာ မရှိသေးပါ' : 'No forwarded slips recorded.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-indigo-50/70 text-indigo-950 font-bold border-b border-indigo-100">
                  <tr>
                    <th className="p-3.5">လွှဲစလစ်နံပါတ်</th>
                    <th className="p-3.5">ဒိုင်ချုပ်ကြီး</th>
                    <th className="p-3.5">ဖုန်းနံပါတ်</th>
                    <th className="p-3.5 text-center">ဂဏန်းအရေအတွက်</th>
                    <th className="p-3.5 text-right">စုစုပေါင်းလွှဲငွေ</th>
                    <th className="p-3.5 text-right">ကော်မရှင်ငွေ</th>
                    <th className="p-3.5 text-right">အမှန်ပေးချေငွေ</th>
                    <th className="p-3.5">အချိန်</th>
                    <th className="p-3.5 text-center">လုပ်ဆောင်ချက်</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-indigo-50 font-mono">
                  {filteredForwardSlips.map((s) => {
                    const isWinningSlip =
                      isSettledRound &&
                      s.items.some((it) => {
                        const num = String(it.number || '').trim().padStart(3, '0');
                        return num === winNum || (toddSet?.has(num) ?? false);
                      });

                    return (
                      <tr
                        key={s.id}
                        onClick={() => setSelectedForwardSlip(s)}
                        className={`transition-colors cursor-pointer group ${
                          isWinningSlip
                            ? 'bg-amber-50/80 hover:bg-amber-100/70'
                            : 'hover:bg-indigo-50/50'
                        }`}
                      >
                        <td className="p-3.5 font-bold text-indigo-800 flex items-center gap-1.5">
                          <Send className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span>{s.slipNo}</span>
                          {isWinningSlip && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black font-sans">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                              <span>ပေါက်</span>
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 font-sans font-bold text-slate-900">{s.masterAgentName}</td>
                        <td className="p-3.5 text-slate-500 font-sans">{s.masterAgentPhone || '-'}</td>
                        <td className="p-3.5 text-center font-bold">
                          <span className="px-2 py-0.5 bg-indigo-100/80 text-indigo-900 rounded-md font-bold">
                            {s.items.length} လုံး
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-black text-indigo-900">
                          {formatAmount(s.totalAmount, settings.currency)}
                        </td>
                        <td className="p-3.5 text-right font-bold text-emerald-600">
                          +{formatAmount(s.commissionAmount, settings.currency)} ({s.commissionRate}%)
                        </td>
                        <td className="p-3.5 text-right font-black text-slate-950 text-sm">
                          {formatAmount(s.netPaid, settings.currency)}
                        </td>
                        <td className="p-3.5 text-slate-400 font-sans text-[11px]">
                          {new Date(s.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedForwardSlip(s)}
                              title="လွှဲစလစ် အသေးစိတ် ကြည့်ရှုမည်"
                              className="px-2.5 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isMyanmar ? 'ကြည့်မည်' : 'View'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyForwardText(s)}
                              title="ဒိုင်ကြီးထံ ပို့ရန် စာသားကူးမည်"
                              className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            >
                              {copiedId === s.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(isMyanmar ? 'ဤဒိုင်ကြီးလွှဲစလစ်ကို ဖျက်ပစ်ရန် သေချာပါသလား?' : 'Delete this forward slip?')) {
                                  try {
                                    deleteForwardSlip(s.id);
                                    setActionError(null);
                                  } catch (err: any) {
                                    setActionError(err?.message || 'အိုးစည်လေး ဒိုင်လွှဲစလစ် ဖျက်သိမ်း၍ မရပါ');
                                  }
                                }
                              }}
                              title="Delete Slip"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-indigo-950 text-white font-mono border-t-2 border-indigo-700">
                  <tr>
                    <td colSpan={3} className="p-3.5 font-black font-sans text-xs text-indigo-100">
                      {isMyanmar ? 'စုစုပေါင်း အထက်တင်ကြေး (TOTAL FORWARDED):' : 'TOTAL FORWARDED:'}
                    </td>
                    <td className="p-3.5 text-center font-bold font-mono">
                      <span className="px-2 py-0.5 bg-indigo-800 text-amber-300 rounded-md text-xs font-black">
                        {filteredForwardSlips.reduce((acc, s) => acc + s.items.length, 0)} လုံး
                      </span>
                    </td>
                    <td className="p-3.5 text-right font-black text-amber-300 text-sm">
                      {formatAmount(filteredForwardSlips.reduce((acc, s) => acc + s.totalAmount, 0), settings.currency)}
                    </td>
                    <td className="p-3.5 text-right font-bold text-emerald-300 text-xs">
                      +{formatAmount(filteredForwardSlips.reduce((acc, s) => acc + s.commissionAmount, 0), settings.currency)}
                    </td>
                    <td className="p-3.5 text-right font-black text-white text-sm">
                      {formatAmount(filteredForwardSlips.reduce((acc, s) => acc + s.netPaid, 0), settings.currency)}
                    </td>
                    <td colSpan={2} className="p-3.5 text-right font-sans text-[11px] text-indigo-200">
                      ({filteredForwardSlips.length} {isMyanmar ? 'စောင် စုစုပေါင်း' : 'slips total'})
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. CUSTOMER SALES VOUCHERS SECTION (ထိုးသူများ၏ အရောင်းဘောင်ချာများ) */}
      {/* ========================================================================= */}
      {(activeTabType === 'all' || activeTabType === 'customer') && (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="bg-slate-900 px-5 py-3.5 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-indigo-400" />
              <h3 className="text-xs sm:text-sm font-black tracking-wide">
                {isMyanmar ? 'ထိုးသူ ဝယ်သူများ၏ အရောင်းဘောင်ချာများ' : 'Customer Sales Vouchers'}
              </h3>
              <span className="px-2 py-0.5 bg-indigo-400 text-indigo-950 text-[11px] font-black rounded-full">
                {filteredCustomerVouchers.length} စောင်
              </span>
            </div>
            <span className="text-[11px] text-slate-300 font-bold">
              စုစုပေါင်းကျသင့်ငွေ: {formatAmount(filteredCustomerVouchers.reduce((a, v) => a + getResolved3DTotals(v).netPayable, 0), settings.currency)}
            </span>
          </div>

          {filteredCustomerVouchers.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Receipt className="w-10 h-10 mx-auto stroke-1" />
              <p className="text-xs font-semibold">
                {isMyanmar ? 'ဝယ်သူဘောင်ချာမှတ်တမ်း မရှိသေးပါ' : 'No customer vouchers found.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="p-3.5">ဘောင်ချာအမှတ်</th>
                    <th className="p-3.5">
                      <div className="flex items-center gap-1">
                        <span>ထိုးသူအမည်</span>
                        {availableCustomers.length > 0 && (
                          <div className="relative inline-flex items-center" onClick={(e) => e.stopPropagation()} title="ထိုးသူအမည်ဖြင့် စစ်ထုတ်ရန်">
                            <select
                              value={customerFilter}
                              onChange={(e) => setCustomerFilter(e.target.value)}
                              className="appearance-none bg-transparent hover:bg-slate-200/60 text-slate-500 hover:text-slate-800 rounded p-1 pr-4 text-xs cursor-pointer outline-none"
                            >
                              <option value="all">အားလုံး</option>
                              {availableCustomers.map(c => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                            <ChevronDown className="w-3 h-3 text-slate-400 absolute right-0.5 pointer-events-none" />
                          </div>
                        )}
                      </div>
                    </th>
                    <th className="p-3.5">ဖုန်းနံပါတ်</th>
                    <th className="p-3.5 text-center">ဂဏန်းအရေအတွက်</th>
                    <th className="p-3.5 text-right">စုစုပေါင်းငွေ</th>
                    <th className="p-3.5 text-right">ကျသင့်ငွေ</th>
                    <th className="p-3.5">အချိန်</th>
                    <th className="p-3.5 text-center">လုပ်ဆောင်ချက်</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {filteredCustomerVouchers.map((v) => {
                    const isWinningVoucher =
                      isSettledRound &&
                      v.status !== 'cancelled' &&
                      v.items.some((it) => {
                        const num = String(it.number || '').trim().padStart(3, '0');
                        return num === winNum || (toddSet?.has(num) ?? false);
                      });

                    const isFocusedMatch = Boolean(
                      focusedVoucher?.voucherNo &&
                      v.voucherNo.trim().toLowerCase() === focusedVoucher.voucherNo.trim().toLowerCase()
                    );

                    const totals = getResolved3DTotals(v);

                    return (
                      <tr
                        key={v.id}
                        onClick={() => setSelectedVoucher(v)}
                        className={`transition-colors cursor-pointer group ${
                          isFocusedMatch
                            ? 'bg-indigo-50/90 ring-2 ring-inset ring-indigo-500'
                            : isWinningVoucher
                            ? 'bg-amber-50/80 hover:bg-amber-100/70'
                            : 'hover:bg-indigo-50/40'
                        }`}
                      >
                        <td className="p-3.5 font-bold text-indigo-700">
                          <div className="flex items-center gap-1.5">
                            <span>{v.voucherNo}</span>
                            {isWinningVoucher && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black font-sans">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />
                                <span>ပေါက်</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 font-sans font-bold text-slate-900" onClick={(e) => e.stopPropagation()}>
                          {editingVoucherId === v.id ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={editingCustomerName}
                                onChange={(e) => setEditingCustomerName(e.target.value)}
                                className="px-2 py-1 text-xs border border-indigo-500 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveEditCustomer(v);
                                  if (e.key === 'Escape') handleCancelEditCustomer();
                                }}
                              />
                              <button
                                type="button"
                                onClick={(e) => handleSaveEditCustomer(v, e)}
                                className="p-1 bg-indigo-600 text-white rounded hover:bg-indigo-700 cursor-pointer"
                                title="သိမ်းမည်"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleCancelEditCustomer(e)}
                                className="p-1 bg-slate-200 text-slate-600 rounded hover:bg-slate-300 cursor-pointer"
                                title="မပြင်ပါ"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 group/name">
                              <span>{v.customerName}</span>
                              <button
                                type="button"
                                onClick={(e) => handleStartEditCustomer(v, e)}
                                className="opacity-0 group-hover/name:opacity-100 p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-all cursor-pointer"
                                title="ထိုးသူအမည် ပြင်ဆင်ရန်"
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="p-3.5 text-slate-500 font-sans">{((v) as { customerPhone?: string }).customerPhone || '-'}</td>
                        <td className="p-3.5 text-center font-bold">
                          <span className="px-2 py-0.5 bg-slate-100 rounded-md text-slate-700">
                            {v.items.length} ကွက်
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-bold text-slate-700">
                          <div>{formatAmount(totals.gross, settings.currency)}</div>
                          {totals.discountAmount > 0 && (
                            <div className="text-[10px] text-emerald-700 font-bold">
                              -{formatAmount(totals.discountAmount, settings.currency)} ({totals.discountPercent}%)
                            </div>
                          )}
                        </td>
                        <td className="p-3.5 text-right font-black text-slate-900 text-sm">
                          {formatAmount(totals.netPayable, settings.currency)}
                        </td>
                        <td className="p-3.5 text-slate-400 font-sans text-[11px]">
                          {new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedVoucher(v)}
                              title={isMyanmar ? 'ပြေစာ အသေးစိတ် ကြည့်ရှုမည်' : 'View Voucher Slip'}
                              className="px-2.5 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isMyanmar ? 'ကြည့်မည်' : 'View'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyVoucherText(v)}
                              title="စာသားကူးမည်"
                              className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            >
                              {copiedId === v.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {onOpenRawClipForVoucher &&
                              findRawClipForVoucher('3d', v.voucherNo, {
                                roundId: v.roundId,
                                customerName: v.customerName,
                                clips: rawClips
                              }) && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRawClipForVoucher(v)}
                                  title="ဤဘောင်ချာ၏ မူရင်းစာသား/ဓာတ်ပုံသို့ သွားကြည့်မည်"
                                  className="px-2 py-1 text-[11px] font-bold bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 shrink-0" />
                                  <span>မူရင်းစာ</span>
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(isMyanmar ? 'ဤဘောင်ချာကို စာရင်းမှ လုံးဝဖျက်ပစ်ရန် သေချာပါသလား?' : 'Permanently delete this voucher from records?')) {
                                  try {
                                    deleteVoucher(v.id);
                                    setActionError(null);
                                  } catch (err: any) {
                                    setActionError(err?.message || 'အိုးစည်လေး ဘောင်ချာ ဖျက်သိမ်း၍ မရပါ');
                                  }
                                }
                              }}
                              title="Delete Voucher"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300 font-mono">
                  <tr>
                    <td colSpan={4} className="p-3.5 text-right font-black text-slate-900 font-sans">
                      စုစုပေါင်း (Total):
                    </td>
                    <td className="p-3.5 text-right font-bold text-slate-900">
                      {formatAmount(filteredCustomerVouchers.reduce((s, v) => s + getResolved3DTotals(v).gross, 0), settings.currency)}
                    </td>
                    <td className="p-3.5 text-right font-black text-emerald-700 text-sm">
                      {formatAmount(filteredCustomerVouchers.reduce((s, v) => s + getResolved3DTotals(v).netPayable, 0), settings.currency)}
                    </td>
                    <td colSpan={2} className="p-3.5"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. MASTER AGENT FORWARD SLIP DETAIL MODAL */}
      {/* ========================================================================= */}
      {selectedForwardSlip && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 text-white px-5 py-3.5 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-300" />
                <h3 className="text-sm font-bold">
                  {isMyanmar ? 'ဒိုင်ကြီးလွှဲစလစ် အသေးစိတ်' : 'Forward Slip Details'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedForwardSlip(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div id="printable-forward-slip" className="space-y-3">
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between border-b border-indigo-200/60 pb-2">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block">လွှဲစလစ်အမှတ်</span>
                      <span className="font-mono font-black text-sm text-indigo-800">{selectedForwardSlip.slipNo}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 font-bold block">ရက်စွဲ/အချိန်</span>
                      <span className="text-[11px] text-slate-700 font-bold">
                        {new Date(selectedForwardSlip.createdAt).toLocaleString('en-GB')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="text-slate-600">ဒိုင်ချုပ်:</span>
                      <span className="font-bold text-slate-900">{selectedForwardSlip.masterAgentName}</span>
                    </div>
                    {selectedForwardSlip.masterAgentPhone && (
                      <div className="flex items-center gap-1 text-slate-500 text-[11px]">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{selectedForwardSlip.masterAgentPhone}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Numbers Grid */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 px-1">
                    <span>ဒိုင်ကြီးဆီ လွှဲတင်သည့်ဂဏန်းများ ({selectedForwardSlip.items.length} လုံး)</span>
                    <span>လွှဲငွေ</span>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 max-h-56 overflow-y-auto space-y-1.5">
                    <div className="voucher-items-container grid grid-cols-2 gap-2">
                      {selectedForwardSlip.items.map((item, idx) => {
                        const itemNum = String(item.number || '').trim().padStart(3, '0');
                        const isStraightHit = !!winNum && winNum === itemNum;
                        const isToddHit = !isStraightHit && !!winNum && (toddSet?.has(itemNum) ?? false);
                        const isHit = isStraightHit || isToddHit;
                        return (
                          <div
                            key={idx}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl border text-xs font-mono transition-all ${
                              isStraightHit
                                ? 'bg-amber-100 border-amber-300 text-slate-950 font-black ring-2 ring-amber-400 shadow-xs'
                                : isToddHit
                                ? 'bg-indigo-100 border-indigo-300 text-indigo-950 font-black ring-2 ring-indigo-300 shadow-xs'
                                : 'bg-white border-slate-200 text-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              {isHit && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />}
                              <span className="font-black text-base text-indigo-900">{item.number}</span>
                              {isHit && <Trophy className={`w-3 h-3 ${isToddHit ? 'text-indigo-600' : 'text-amber-600'}`} />}
                              {isToddHit && <span className="text-[9px] font-sans font-bold text-indigo-700">ပတ်လည်</span>}
                            </div>
                            <span className="font-bold text-slate-700">
                              {formatAmount(item.amount, settings.currency)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Total Calculation Card */}
                <div className="voucher-summary-block bg-indigo-50/80 border border-indigo-200 rounded-2xl p-3.5 space-y-1.5 text-xs font-mono">
                  <div className="flex justify-between text-slate-600 font-medium">
                    <span>စုစုပေါင်း လွှဲတင်ငွေ:</span>
                    <span className="font-bold text-slate-900">{formatAmount(selectedForwardSlip.totalAmount, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>ကော်မရှင် ရငွေ ({selectedForwardSlip.commissionRate}%):</span>
                    <span>+{formatAmount(selectedForwardSlip.commissionAmount, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-black text-slate-950 pt-1.5 border-t border-indigo-200">
                    <span>ဒိုင်သို့ အမှန်ပေးငွေ:</span>
                    <span className="text-indigo-900 font-black text-base">{formatAmount(selectedForwardSlip.netPaid, settings.currency)}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopyForwardText(selectedForwardSlip)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 border border-slate-300 transition-colors cursor-pointer"
                >
                  {copiedId === selectedForwardSlip.id ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">ကူးယူပြီးပါပြီ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-600" />
                      <span>စာသားကူးမည်</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => printVoucherSlip('printable-forward-slip', `အိုးစည်လေး အထက်တင်ဘောင်ချာ - ${selectedForwardSlip.slipNo}`)}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>ပရင့်ထုတ်</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedForwardSlip(null)}
                  className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  ပိတ်မည်
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. CUSTOMER VOUCHER DETAIL MODAL */}
      {/* ========================================================================= */}
      {selectedVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Top Header */}
            <div className="bg-slate-900 text-white px-5 py-3.5 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-bold">
                  {isMyanmar ? 'ပြေစာမှတ်တမ်း အသေးစိတ်' : 'Voucher Details'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVoucher(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Slip On-Screen Card View */}
            <div className="p-4 sm:p-5 space-y-4">
              <div id="printable-voucher" className="space-y-3">
                {/* Slip Header Box */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block">ဘောင်ချာအမှတ်</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-black text-sm text-indigo-700">{selectedVoucher.voucherNo}</span>
                        {isSettledRound &&
                          selectedVoucher.status !== 'cancelled' &&
                          selectedVoucher.items.some((it) => {
                            const num = String(it.number || '').trim().padStart(3, '0');
                            return num === winNum || (toddSet?.has(num) ?? false);
                          }) && <Star className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0" />}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 font-bold block">ရက်စွဲ/အချိန်</span>
                      <span className="text-[11px] text-slate-700 font-bold">
                        {new Date(selectedVoucher.createdAt).toLocaleString('en-GB')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <div className="flex items-center gap-1.5 flex-1">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="text-slate-600 shrink-0">ထိုးသူ:</span>
                      {editingVoucherId === selectedVoucher.id ? (
                        <div className="flex items-center gap-1 flex-1">
                          <input
                            type="text"
                            value={editingCustomerName}
                            onChange={(e) => setEditingCustomerName(e.target.value)}
                            className="px-2 py-0.5 text-xs border border-indigo-500 rounded focus:outline-none bg-white flex-1"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEditCustomer(selectedVoucher);
                              if (e.key === 'Escape') handleCancelEditCustomer();
                            }}
                          />
                          <button
                            type="button"
                            onClick={(e) => handleSaveEditCustomer(selectedVoucher, e)}
                            className="p-1 bg-indigo-600 text-white rounded hover:bg-indigo-700"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEditCustomer}
                            className="p-1 bg-slate-200 text-slate-600 rounded hover:bg-slate-300"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-slate-900">{selectedVoucher.customerName}</span>
                          <button
                            type="button"
                            onClick={(e) => handleStartEditCustomer(selectedVoucher, e)}
                            className="no-print p-1 text-slate-400 hover:text-indigo-600 rounded transition-colors"
                            title="ထိုးသူအမည် ပြင်ရန်"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    {((selectedVoucher) as { customerPhone?: string }).customerPhone && (
                      <div className="flex items-center gap-1 text-slate-500 text-[11px]">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{((selectedVoucher) as { customerPhone?: string }).customerPhone}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Numbers Grid (Scrollable on Screen) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700 px-1">
                    <span>ထိုးထားသော ဂဏန်းများ ({selectedVoucher.items.length} ကွက်)</span>
                    <span>ထိုးကြေးငွေ</span>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 max-h-56 overflow-y-auto space-y-1.5">
                    <div className="voucher-items-container grid grid-cols-2 gap-2">
                      {selectedVoucher.items.map((item, idx) => {
                        const itemNum = String(item.number || '').trim().padStart(3, '0');
                        const isStraightHit = selectedVoucher.status !== 'cancelled' && !!winNum && winNum === itemNum;
                        const isToddHit = selectedVoucher.status !== 'cancelled' && !isStraightHit && !!winNum && (toddSet?.has(itemNum) ?? false);
                        const isHit = isStraightHit || isToddHit;
                        return (
                          <div
                            key={idx}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl border text-xs font-mono transition-all ${
                              isStraightHit
                                ? 'bg-amber-100 border-amber-300 text-slate-950 font-black ring-2 ring-amber-400 shadow-xs'
                                : isToddHit
                                ? 'bg-indigo-100 border-indigo-300 text-indigo-950 font-black ring-2 ring-indigo-300 shadow-xs'
                                : 'bg-white border-slate-200 text-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              {isHit && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />}
                              <span className="font-black text-base text-slate-950">{item.number}</span>
                              {item.betType === 'rumble' && (
                                <span className="text-[9px] bg-indigo-100 text-indigo-800 font-bold px-1 rounded">
                                  R
                                </span>
                              )}
                              {isHit && (
                                <Trophy className={`w-3 h-3 ${isToddHit ? 'text-indigo-600' : 'text-amber-600'}`} />
                              )}
                              {isToddHit && (
                                <span className="text-[9px] font-sans font-bold text-indigo-700">ပတ်လည်</span>
                              )}
                            </div>
                            <span className="font-bold text-slate-700">
                              {formatAmount(item.amount, settings.currency)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Total Calculation Card */}
                {(() => {
                  const totals = getResolved3DTotals(selectedVoucher);
                  return (
                    <div className="voucher-summary-block bg-indigo-50/80 border border-indigo-200 rounded-2xl p-3.5 space-y-1.5 text-xs font-mono">
                      <div className="flex justify-between text-slate-600 font-medium">
                        <span>စုစုပေါင်း ထိုးကြေး:</span>
                        <span className="font-bold text-slate-800">{formatAmount(totals.gross, settings.currency)}</span>
                      </div>
                      {totals.discountAmount > 0 && (
                        <div className="flex justify-between text-emerald-700 font-bold">
                          <span>ကော်မရှင် / လျှော့ငွေ ({totals.discountPercent}%):</span>
                          <span>-{formatAmount(totals.discountAmount, settings.currency)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-black text-slate-950 pt-1.5 border-t border-indigo-200">
                        <span>အသားတင် ပေးချေငွေ:</span>
                        <span className="text-indigo-800 font-black text-base">{formatAmount(totals.netPayable, settings.currency)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopyVoucherText(selectedVoucher)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 border border-slate-300 transition-colors cursor-pointer"
                >
                  {copiedId === selectedVoucher.id ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">ကူးယူပြီးပါပြီ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-600" />
                      <span>စာသားကူးမည်</span>
                    </>
                  )}
                </button>

                {onOpenRawClipForVoucher &&
                  findRawClipForVoucher('3d', selectedVoucher.voucherNo, {
                    roundId: selectedVoucher.roundId,
                    customerName: selectedVoucher.customerName,
                    clips: rawClips
                  }) && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedVoucher;
                        setSelectedVoucher(null);
                        onOpenRawClipForVoucher(target);
                      }}
                      className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 border border-slate-700 transition-colors cursor-pointer"
                      title="ဤဘောင်ချာ၏ မူရင်းစာသား/ဓာတ်ပုံသို့ သွားကြည့်မည်"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>မူရင်းစာ</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    onOpenPrintVoucher(selectedVoucher);
                  }}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>ပရင့်ထုတ်</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedVoucher(null)}
                  className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  ပိတ်မည်
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
