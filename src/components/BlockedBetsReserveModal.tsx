import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Lock,
  ArrowUpRight,
  Ban,
  Copy,
  Check,
  CheckSquare,
  Square,
  Trash2,
  RotateCcw,
  Layers,
  List,
  Search,
  AlertTriangle,
  Clock,
  FileSpreadsheet,
  Receipt
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import { BlockedBetRecord, BlockedBetSource, BlockedBetStatus } from '../types';
import { formatAmount } from '../utils/lotteryUtils';
import { playTapSound, playSuccessSound, playDeleteSound, playWarningSound } from '../utils/audioUtils';

export interface ForwardPreloadItem {
  number: string;
  amount: number;
  blockedRecordIds?: string[];
  pulledBlockedIds?: string[];
}

interface BlockedBetsReserveModalProps {
  mode: '3d' | '2d';
  isOpen: boolean;
  onClose: () => void;
  onForwardSelected: (items: ForwardPreloadItem[]) => void;
}

interface VoucherBlockedEntry {
  voucherId: string;
  voucherNo: string;
  customerName: string;
  amount: number;
  betType: string;
  createdAt: string;
}

interface GroupedBlockedBet {
  number: string;
  totalAmount: number;
  pendingReserveAmount: number;
  voucherSold: number;
  voucherForwarded: number;
  voucherRetained: number;
  records: BlockedBetRecord[];
  recordIds: string[];
  voucherEntries: VoucherBlockedEntry[];
  customersSummary: Array<{ name: string; amount: number; count: number }>;
  latestCreatedAt: string;
}

const SOURCE_LABELS: Record<BlockedBetSource, string> = {
  manual: 'လက်ရိုက်',
  batch: 'စာသားစု',
  pattern: 'အကွက်/ခွေ',
  ocr: 'ဓာတ်ပုံ OCR',
  telegram: 'Telegram',
  command_rule: 'Command',
  other: 'အခြား'
};

export const BlockedBetsReserveModal: React.FC<BlockedBetsReserveModalProps> = ({
  mode,
  isOpen,
  onClose,
  onForwardSelected
}) => {
  const lottery3d = useLottery();
  const lottery2d = useTwoDLottery();

  const is3D = mode === '3d';
  const activeRound = is3D ? lottery3d.activeRound : lottery2d.activeRound;
  const currency = is3D ? lottery3d.settings.currency : lottery2d.settings.currency;
  const activeRoundVouchers = is3D
    ? lottery3d.activeRoundVouchers
    : lottery2d.activeRoundVouchers;
  const aggregates = is3D ? lottery3d.aggregates : lottery2d.aggregates;
  const isNumberBlocked = is3D ? lottery3d.isNumberBlocked : lottery2d.isNumberBlocked;
  const activeRoundBlockedBets = is3D
    ? lottery3d.activeRoundBlockedBets
    : lottery2d.activeRoundBlockedBets;
  const dismissBlockedBets = is3D
    ? lottery3d.dismissBlockedBets
    : lottery2d.dismissBlockedBets;
  const restoreBlockedBetsToPending = is3D
    ? lottery3d.restoreBlockedBetsToPending
    : lottery2d.restoreBlockedBetsToPending;
  const deleteBlockedBetLogs = is3D
    ? lottery3d.deleteBlockedBetLogs
    : lottery2d.deleteBlockedBetLogs;
  const clearRoundBlockedBets = is3D
    ? lottery3d.clearRoundBlockedBets
    : lottery2d.clearRoundBlockedBets;

  const [statusTab, setStatusTab] = useState<BlockedBetStatus | 'all'>('pending');
  const [viewMode, setViewMode] = useState<'grouped' | 'entries'>('grouped');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNumbers, setSelectedNumbers] = useState<string[]>([]);
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [copySuccess, setCopySuccess] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const isRoundClosedOrSettled = useMemo(() => {
    if (!activeRound) return false;
    return (activeRound.status === 'settled' || activeRound.status === 'closed') && !activeRound.reopenedForEdit;
  }, [activeRound]);

  // Collect all already-in-voucher bets whose numbers are currently blocked
  const voucherBlockedMap = useMemo(() => {
    const padLen = is3D ? 3 : 2;
    const map = new Map<
      string,
      {
        number: string;
        voucherSold: number;
        voucherForwarded: number;
        voucherRetained: number;
        entries: VoucherBlockedEntry[];
        latestCreatedAt: string;
      }
    >();

    for (const v of activeRoundVouchers) {
      if (v.status === 'cancelled' || (v as any).deletedAt) continue;
      for (const it of v.items || []) {
        const cleanNum = String(it.number || '').trim().padStart(padLen, '0');
        const agg = (aggregates as Record<string, any>)[cleanNum];
        if (!isNumberBlocked(cleanNum) && !agg?.isBlocked) continue;
        const amt = Number(it.amount) || 0;
        if (amt <= 0) continue;

        let cur = map.get(cleanNum);
        if (!cur) {
          cur = {
            number: cleanNum,
            voucherSold: 0,
            voucherForwarded: 0,
            voucherRetained: 0,
            entries: [],
            latestCreatedAt: v.createdAt || ''
          };
          map.set(cleanNum, cur);
        }
        cur.voucherSold += amt;
        cur.entries.push({
          voucherId: v.id,
          voucherNo: v.voucherNo || '',
          customerName: (v.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ',
          amount: amt,
          betType: it.betType || 'straight',
          createdAt: v.createdAt || ''
        });
        if ((v.createdAt || '') > cur.latestCreatedAt) {
          cur.latestCreatedAt = v.createdAt || '';
        }
      }
    }

    // Reconcile against live aggregates (accounts for forwarded amounts and edge cases)
    for (const agg of Object.values(aggregates) as Array<any>) {
      if (!agg?.isBlocked) continue;
      const cleanNum = String(agg.number || '').trim().padStart(padLen, '0');
      const sold = Number(agg.totalSold) || 0;
      const fwd = Math.max(0, Number(agg.forwardedAmount) || 0);
      const retained = Math.max(0, sold - fwd);
      if (sold <= 0 && !map.has(cleanNum)) continue;

      const cur = map.get(cleanNum) || {
        number: cleanNum,
        voucherSold: sold,
        voucherForwarded: fwd,
        voucherRetained: retained,
        entries: [],
        latestCreatedAt: ''
      };
      cur.voucherSold = Math.max(cur.voucherSold, sold);
      cur.voucherForwarded = fwd;
      cur.voucherRetained = Math.max(0, cur.voucherSold - fwd);
      map.set(cleanNum, cur);
    }

    return map;
  }, [activeRoundVouchers, aggregates, isNumberBlocked, is3D]);

  // Split reserve logs by status + include voucher-retained totals
  const { pendingBets, forwardedBets, dismissedBets, summary } = useMemo(() => {
    const pending: BlockedBetRecord[] = [];
    const forwarded: BlockedBetRecord[] = [];
    const dismissed: BlockedBetRecord[] = [];
    let reservePendingAmount = 0;
    let forwardedAmount = 0;
    let dismissedAmount = 0;

    for (const b of activeRoundBlockedBets) {
      if (b.status === 'pending') {
        pending.push(b);
        reservePendingAmount += b.amount;
      } else if (b.status === 'forwarded') {
        forwarded.push(b);
        forwardedAmount += b.forwardedAmount ?? b.amount;
      } else {
        dismissed.push(b);
        dismissedAmount += b.amount;
      }
    }

    let voucherRetainedAmount = 0;
    let voucherEntriesCount = 0;
    for (const vInfo of voucherBlockedMap.values()) {
      if (vInfo.voucherRetained > 0) {
        voucherRetainedAmount += vInfo.voucherRetained;
        voucherEntriesCount += vInfo.entries.length || 1;
      }
    }

    return {
      pendingBets: pending,
      forwardedBets: forwarded,
      dismissedBets: dismissed,
      summary: {
        pendingCount: pending.length + voucherEntriesCount,
        pendingAmount: reservePendingAmount + voucherRetainedAmount,
        reservePendingAmount,
        voucherRetainedAmount,
        forwardedCount: forwarded.length,
        forwardedAmount,
        dismissedCount: dismissed.length,
        dismissedAmount
      }
    };
  }, [activeRoundBlockedBets, voucherBlockedMap]);

  // Consolidate pending reserve logs + already-in-voucher retained blocked amounts by number
  const groupedPending = useMemo<GroupedBlockedBet[]>(() => {
    const map = new Map<string, GroupedBlockedBet>();
    const padLen = is3D ? 3 : 2;

    const ensureGroup = (num: string, createdAt: string): GroupedBlockedBet => {
      let grp = map.get(num);
      if (!grp) {
        grp = {
          number: num,
          totalAmount: 0,
          pendingReserveAmount: 0,
          voucherSold: 0,
          voucherForwarded: 0,
          voucherRetained: 0,
          records: [],
          recordIds: [],
          voucherEntries: [],
          customersSummary: [],
          latestCreatedAt: createdAt
        };
        map.set(num, grp);
      }
      if (createdAt && createdAt > grp.latestCreatedAt) {
        grp.latestCreatedAt = createdAt;
      }
      return grp;
    };

    for (const b of pendingBets) {
      const num = String(b.number || '').trim().padStart(padLen, '0');
      const grp = ensureGroup(num, b.createdAt);
      grp.pendingReserveAmount += b.amount;
      grp.records.push(b);
      grp.recordIds.push(b.id);
    }

    for (const vInfo of voucherBlockedMap.values()) {
      if (vInfo.voucherRetained <= 0 && !map.has(vInfo.number)) continue;
      const grp = ensureGroup(vInfo.number, vInfo.latestCreatedAt);
      grp.voucherSold = vInfo.voucherSold;
      grp.voucherForwarded = vInfo.voucherForwarded;
      grp.voucherRetained = vInfo.voucherRetained;
      grp.voucherEntries = vInfo.entries;
    }

    const result = Array.from(map.values())
      .map((grp) => {
        grp.totalAmount = grp.pendingReserveAmount + grp.voucherRetained;
        const custMap = new Map<string, { name: string; amount: number; count: number }>();
        for (const r of grp.records) {
          const cname = r.customerName?.trim() || 'အမည်မသိ';
          const existing = custMap.get(cname);
          if (existing) {
            existing.amount += r.amount;
            existing.count += 1;
          } else {
            custMap.set(cname, { name: cname, amount: r.amount, count: 1 });
          }
        }
        for (const ve of grp.voucherEntries) {
          const cname = ve.customerName?.trim() || 'အထွေထွေ';
          const existing = custMap.get(cname);
          if (existing) {
            existing.amount += ve.amount;
            existing.count += 1;
          } else {
            custMap.set(cname, { name: cname, amount: ve.amount, count: 1 });
          }
        }
        grp.customersSummary = Array.from(custMap.values()).sort((a, b) => b.amount - a.amount);
        return grp;
      })
      .filter((grp) => grp.totalAmount > 0);

    result.sort((a, b) => b.totalAmount - a.totalAmount || a.number.localeCompare(b.number));
    return result;
  }, [pendingBets, voucherBlockedMap, is3D]);

  // Auto-select all pending numbers when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setStatusTab('pending');
    setSearchQuery('');
    setCopySuccess(false);
    setConfirmRestoreId(null);
    setSelectedNumbers(groupedPending.map(g => g.number));
    setSelectedEntryIds(pendingBets.map(b => b.id));
  }, [isOpen]);

  // Keep selections valid when pending list shrinks/updates
  useEffect(() => {
    if (!isOpen) return;
    const validNums = new Set(groupedPending.map(g => g.number));
    setSelectedNumbers(prev => {
      const filtered = prev.filter(n => validNums.has(n));
      return filtered.length === prev.length ? prev : filtered;
    });
    const validIds = new Set(pendingBets.map(b => b.id));
    setSelectedEntryIds(prev => {
      const filtered = prev.filter(id => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [isOpen, groupedPending, pendingBets]);

  const filteredGroupedPending = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return groupedPending;
    return groupedPending.filter(g =>
      g.number.toLowerCase().includes(q) ||
      g.customersSummary.some(c => c.name.toLowerCase().includes(q)) ||
      g.voucherEntries.some(ve => ve.voucherNo.toLowerCase().includes(q))
    );
  }, [groupedPending, searchQuery]);

  const filteredVoucherEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: Array<VoucherBlockedEntry & { number: string; voucherRetained: number; voucherForwarded: number }> = [];
    for (const vInfo of voucherBlockedMap.values()) {
      if (vInfo.voucherRetained <= 0) continue;
      for (const ve of vInfo.entries) {
        if (
          !q ||
          vInfo.number.toLowerCase().includes(q) ||
          ve.customerName.toLowerCase().includes(q) ||
          ve.voucherNo.toLowerCase().includes(q)
        ) {
          list.push({
            ...ve,
            number: vInfo.number,
            voucherRetained: vInfo.voucherRetained,
            voucherForwarded: vInfo.voucherForwarded
          });
        }
      }
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [voucherBlockedMap, searchQuery]);

  const filteredEntries = useMemo(() => {
    let list = activeRoundBlockedBets;
    if (statusTab !== 'all') {
      list = list.filter(b => b.status === statusTab);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(b =>
        String(b.number || '').toLowerCase().includes(q) ||
        String(b.customerName || '').toLowerCase().includes(q) ||
        String(b.forwardedTo || '').toLowerCase().includes(q)
      );
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [activeRoundBlockedBets, statusTab, searchQuery]);

  // Compute current selection payload for Forward / Copy / Dismiss
  const currentSelectedPayload = useMemo(() => {
    if (statusTab === 'pending' && viewMode === 'grouped') {
      const selSet = new Set(selectedNumbers);
      const chosenGroups = filteredGroupedPending.filter(g => selSet.has(g.number));
      const items: ForwardPreloadItem[] = chosenGroups.map(g => ({
        number: g.number,
        amount: g.totalAmount,
        // IMPORTANT: if voucher stock already exists for this number, leave blockedRecordIds undefined so
        // reconcileForwardedBlockedBets consumes existing voucher stock first before creating new vouchers!
        blockedRecordIds: g.voucherRetained > 0 ? undefined : g.recordIds,
        pulledBlockedIds: g.recordIds
      }));
      const ids = chosenGroups.flatMap(g => g.recordIds);
      const totalAmount = chosenGroups.reduce((s, g) => s + g.totalAmount, 0);
      return { items, ids, totalAmount, countLabel: `${chosenGroups.length} ကွက်` };
    }

    // Individual entries mode on pending tab
    const selIdSet = new Set(selectedEntryIds);
    const chosenRecords = filteredEntries.filter(r => r.status === 'pending' && selIdSet.has(r.id));
    const groupedMap = new Map<string, { amount: number; ids: string[] }>();
    const padLen = is3D ? 3 : 2;
    for (const r of chosenRecords) {
      const num = String(r.number || '').trim().padStart(padLen, '0');
      const cur = groupedMap.get(num) || { amount: 0, ids: [] };
      cur.amount += r.amount;
      cur.ids.push(r.id);
      groupedMap.set(num, cur);
    }
    const items: ForwardPreloadItem[] = Array.from(groupedMap.entries()).map(([number, info]) => {
      const vRetained = voucherBlockedMap.get(number)?.voucherRetained || 0;
      return {
        number,
        amount: info.amount,
        blockedRecordIds: vRetained > 0 ? undefined : info.ids,
        pulledBlockedIds: info.ids
      };
    });
    const ids = chosenRecords.map(r => r.id);
    const totalAmount = chosenRecords.reduce((s, r) => s + r.amount, 0);
    return { items, ids, totalAmount, countLabel: `${chosenRecords.length} ကြိမ်` };
  }, [statusTab, viewMode, selectedNumbers, filteredGroupedPending, selectedEntryIds, filteredEntries, is3D, voucherBlockedMap]);

  if (!isOpen) return null;

  const isAllSelected =
    viewMode === 'grouped'
      ? filteredGroupedPending.length > 0 && filteredGroupedPending.every(g => selectedNumbers.includes(g.number))
      : filteredEntries.filter(r => r.status === 'pending').length > 0 &&
        filteredEntries.filter(r => r.status === 'pending').every(r => selectedEntryIds.includes(r.id));

  const toggleSelectAll = () => {
    playTapSound();
    if (viewMode === 'grouped') {
      if (isAllSelected) {
        const visibleSet = new Set(filteredGroupedPending.map(g => g.number));
        setSelectedNumbers(prev => prev.filter(n => !visibleSet.has(n)));
      } else {
        const next = new Set(selectedNumbers);
        filteredGroupedPending.forEach(g => next.add(g.number));
        setSelectedNumbers(Array.from(next));
      }
    } else {
      const visiblePending = filteredEntries.filter(r => r.status === 'pending');
      if (isAllSelected) {
        const visibleSet = new Set(visiblePending.map(r => r.id));
        setSelectedEntryIds(prev => prev.filter(id => !visibleSet.has(id)));
      } else {
        const next = new Set(selectedEntryIds);
        visiblePending.forEach(r => next.add(r.id));
        setSelectedEntryIds(Array.from(next));
      }
    }
  };

  const toggleNumber = (num: string) => {
    playTapSound();
    setSelectedNumbers(prev =>
      prev.includes(num) ? prev.filter(n => n !== num) : [...prev, num]
    );
  };

  const toggleEntry = (id: string) => {
    playTapSound();
    setSelectedEntryIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleForwardSelectedClick = () => {
    if (isRoundClosedOrSettled) {
      playWarningSound();
      return;
    }
    if (currentSelectedPayload.items.length === 0) {
      playWarningSound();
      return;
    }
    playSuccessSound();
    onForwardSelected(currentSelectedPayload.items);
  };

  const handleForwardSingleGroup = (grp: GroupedBlockedBet) => {
    if (isRoundClosedOrSettled) {
      playWarningSound();
      return;
    }
    playSuccessSound();
    onForwardSelected([
      {
        number: grp.number,
        amount: grp.totalAmount,
        blockedRecordIds: grp.voucherRetained > 0 ? undefined : grp.recordIds,
        pulledBlockedIds: grp.recordIds
      }
    ]);
  };

  const handleDismissSelected = () => {
    if (currentSelectedPayload.ids.length === 0) {
      playWarningSound();
      return;
    }
    playDeleteSound();
    dismissBlockedBets({ ids: currentSelectedPayload.ids, roundId: activeRound?.id });
  };

  const handleCopyLines = async () => {
    const itemsToCopy =
      currentSelectedPayload.items.length > 0
        ? currentSelectedPayload.items
        : filteredGroupedPending.map(g => ({ number: g.number, amount: g.totalAmount }));
    if (itemsToCopy.length === 0) {
      playWarningSound();
      return;
    }
    const text = itemsToCopy.map(it => `${it.number}=${it.amount}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      playSuccessSound();
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      playWarningSound();
    }
  };

  const handleExportExcel = () => {
    if (groupedPending.length === 0 && activeRoundBlockedBets.length === 0 && voucherBlockedMap.size === 0) {
      playWarningSound();
      return;
    }

    const summaryRows = groupedPending.map((g, idx) => ({
      'စဉ်': idx + 1,
      'ပိတ်ဂဏန်း': g.number,
      'ဘောင်ချာဝင်ပြီး (ကျပ်)': g.voucherSold,
      'အထက်တင်ပြီး (ကျပ်)': g.voucherForwarded,
      'ဘောင်ချာကျန် (ကျပ်)': g.voucherRetained,
      'မှတ်တမ်းကျန် (ကျပ်)': g.pendingReserveAmount,
      'စုစုပေါင်း ထုတ်ယူ/တင်ရန် (ကျပ်)': g.totalAmount,
      'ထိုးသားစာရင်း': g.customersSummary
        .map(c => `${c.name} (${c.amount}${c.count > 1 ? ` x${c.count}` : ''})`)
        .join(', ')
    }));

    const detailRows: Array<Record<string, string | number>> = [];
    for (const vInfo of voucherBlockedMap.values()) {
      for (const ve of vInfo.entries) {
        detailRows.push({
          'အရင်းအမြစ်': 'ဘောင်ချာဝင်ပြီး',
          'ဘောင်ချာ / စလစ်': ve.voucherNo || '-',
          'ပိတ်ဂဏန်း': vInfo.number,
          'ထိုးသူအမည်': ve.customerName,
          'ထိုးကြေး (ကျပ်)': ve.amount,
          'အခြေအနေ': vInfo.voucherRetained > 0 ? `ကျန် ${vInfo.voucherRetained}` : 'တင်ပြီး',
          'အချိန်': ve.createdAt ? new Date(ve.createdAt).toLocaleString('en-GB') : ''
        });
      }
    }
    for (const b of activeRoundBlockedBets) {
      const statusLabel =
        b.status === 'pending'
          ? 'တင်ရန်ကျန်'
          : b.status === 'forwarded'
          ? `တင်ပြီး (${b.forwardedTo || ''})`
          : 'ပယ်ထား';
      detailRows.push({
        'အရင်းအမြစ်': SOURCE_LABELS[b.source || 'other'] || 'မှတ်တမ်း',
        'ဘောင်ချာ / စလစ်': b.forwardedSlipNo || '-',
        'ပိတ်ဂဏန်း': b.number,
        'ထိုးသူအမည်': b.customerName || 'အမည်မသိ',
        'ထိုးကြေး (ကျပ်)': b.amount,
        'အခြေအနေ': statusLabel,
        'အချိန်': b.createdAt ? new Date(b.createdAt).toLocaleString('en-GB') : ''
      });
    }

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(
      summaryRows.length > 0
        ? summaryRows
        : [{ 'မှတ်ချက်': 'တင်ရန်ကျန် ပိတ်ဂဏန်း မရှိပါ' }]
    );
    ws1['!cols'] = [
      { wch: 6 },
      { wch: 12 },
      { wch: 18 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 22 },
      { wch: 42 }
    ];
    XLSX.utils.book_append_sheet(wb, ws1, 'ဂဏန်းအလိုက် စုစည်းချုပ်');

    const ws2 = XLSX.utils.json_to_sheet(
      detailRows.length > 0
        ? detailRows
        : [{ 'မှတ်ချက်': 'အသေးစိတ်မှတ်တမ်း မရှိပါ' }]
    );
    ws2['!cols'] = [
      { wch: 16 },
      { wch: 18 },
      { wch: 12 },
      { wch: 20 },
      { wch: 16 },
      { wch: 20 },
      { wch: 22 }
    ];
    XLSX.utils.book_append_sheet(wb, ws2, 'ဘောင်ချာနှင့် မှတ်တမ်း');

    const roundTag = (activeRound?.drawDate || activeRound?.name || 'round').replace(/[^\w\u1000-\u109F-]+/g, '_');
    XLSX.writeFile(wb, `Blocked_Numbers_${is3D ? '3D' : '2D'}_${roundTag}.xlsx`);
    playSuccessSound();
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                  ပိတ်ဂဏန်း ထိုးကြေးမှတ်တမ်း
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-[11px] font-bold">
                  {is3D ? 'အိုးစည်လေး (3D)' : 'ဇီးကွက် (2D)'}
                </span>
              </div>
              <p className="text-xs text-amber-100 truncate">
                {activeRound ? `${activeRound.name} • ${activeRound.drawDate}` : 'လက်ရှိပွဲစဉ်'} — အထက်ဒိုင်သို့ တင်လိုလျှင် တစ်စုတစ်စည်းတည်း ရွေးတင်နိုင်သည်
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playTapSound();
              onClose();
            }}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              setStatusTab('pending');
            }}
            className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all ${
              statusTab === 'pending'
                ? 'bg-amber-50 border-amber-400 shadow-sm ring-2 ring-amber-200'
                : 'bg-white border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="text-[11px] font-bold text-amber-700 flex items-center justify-between">
              <span>တင်ရန်ကျန် (စုစည်း)</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{groupedPending.length} ကွက်</span>
            </div>
            <div className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 font-mono truncate">
              {formatAmount(summary.pendingAmount, currency)}
            </div>
            {(summary.voucherRetainedAmount > 0 || summary.reservePendingAmount > 0) && (
              <div className="text-[10px] text-amber-700/90 mt-0.5 truncate font-mono">
                ဘောင်ချာ: {formatAmount(summary.voucherRetainedAmount, '')} • မှတ်တမ်း: {formatAmount(summary.reservePendingAmount, '')}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              setStatusTab('forwarded');
            }}
            className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all ${
              statusTab === 'forwarded'
                ? 'bg-emerald-50 border-emerald-400 shadow-sm ring-2 ring-emerald-200'
                : 'bg-white border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="text-[11px] font-bold text-emerald-700 flex items-center justify-between">
              <span>အထက်တင်ပြီး</span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">{summary.forwardedCount}</span>
            </div>
            <div className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 font-mono truncate">
              {formatAmount(summary.forwardedAmount, currency)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              playTapSound();
              setStatusTab('dismissed');
            }}
            className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all ${
              statusTab === 'dismissed'
                ? 'bg-slate-100 border-slate-400 shadow-sm ring-2 ring-slate-200'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-[11px] font-bold text-slate-600 flex items-center justify-between">
              <span>မတင်ဘဲပယ်ထား</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">{summary.dismissedCount}</span>
            </div>
            <div className="text-sm sm:text-base font-extrabold text-slate-800 mt-0.5 font-mono truncate">
              {formatAmount(summary.dismissedAmount, currency)}
            </div>
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-4 sm:px-6 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['pending', 'forwarded', 'dismissed', 'all'] as const).map((tab) => {
              const labels: Record<typeof tab, string> = {
                pending: 'တင်ရန်ကျန်',
                forwarded: 'တင်ပြီး',
                dismissed: 'ပယ်ထား',
                all: 'အားလုံး'
              };
              const active = statusTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setStatusTab(tab);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative flex-1 sm:w-44">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ဂဏန်း / ထိုးသူ ရှာရန်"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>

            {statusTab === 'pending' && (
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setViewMode('grouped');
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition-colors ${
                    viewMode === 'grouped'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="ဂဏန်းအလိုက် စုစည်းပြသမှု"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">စုစည်း</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setViewMode('entries');
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition-colors ${
                    viewMode === 'entries'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="တစ်ခုချင်း အသေးစိတ်"
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">တစ်ခုချင်း</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Round closed warning */}
        {isRoundClosedOrSettled && statusTab === 'pending' && summary.pendingCount > 0 && (
          <div className="mx-4 sm:mx-6 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>ဤပွဲစဉ်သည် ပိတ်ထား/စာရင်းချုပ်ပြီး ဖြစ်နေသောကြောင့် အထက်ဒိုင်တင်ခြင်း ပိတ်ထားပါသည်။ စာသားကူးယူခြင်း သို့မဟုတ် ပယ်ထားခြင်းသာ ပြုလုပ်နိုင်ပါသည်။</span>
          </div>
        )}

        {/* List Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-2.5">
          {statusTab === 'pending' && viewMode === 'grouped' ? (
            filteredGroupedPending.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <Lock className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-bold text-slate-600">
                  {groupedPending.length === 0
                    ? 'တင်ရန်ကျန် ပိတ်ဂဏန်းထိုးကြေး မရှိသေးပါ'
                    : 'ရှာဖွေမှုနှင့် ကိုက်ညီသော ဂဏန်းမတွေ့ပါ'}
                </p>
                <p className="text-xs mt-1 text-slate-400">
                  ပိတ်ဂဏန်းများသို့ ဘောင်ချာထဲဝင်ပြီးသား (သို့) မှတ်တမ်းကျန် ထိုးကြေးများကို ဤနေရာတွင် အလိုအလျောက် စုစည်းပေးပါမည်။
                </p>
              </div>
            ) : (
              filteredGroupedPending.map((grp) => {
                const isSelected = selectedNumbers.includes(grp.number);
                return (
                  <div
                    key={grp.number}
                    className={`rounded-xl border p-3 transition-all ${
                      isSelected
                        ? 'bg-amber-50/60 border-amber-300 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => toggleNumber(grp.number)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5 text-amber-600 shrink-0" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400 shrink-0" />
                        )}

                        <span className="px-3 py-1 rounded-lg bg-slate-900 text-white font-mono text-base font-extrabold tracking-wider shrink-0">
                          {grp.number}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm sm:text-base font-extrabold text-slate-900 font-mono">
                              {formatAmount(grp.totalAmount, currency)}
                            </span>
                            {grp.voucherRetained > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 flex items-center gap-1">
                                <Receipt className="w-3 h-3" />
                                <span>
                                  ဘောင်ချာဝင်ပြီး: {formatAmount(grp.voucherRetained, '')}
                                  {grp.voucherForwarded > 0 ? ` (တင်ပြီး ${formatAmount(grp.voucherForwarded, '')} နှုတ်ပြီး)` : ''}
                                </span>
                              </span>
                            )}
                            {grp.pendingReserveAmount > 0 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-800">
                                မှတ်တမ်း: {formatAmount(grp.pendingReserveAmount, '')} ({grp.records.length} ကြိမ်)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 truncate mt-0.5">
                            {grp.customersSummary
                              .map(c => `${c.name} (${formatAmount(c.amount, '')}${c.count > 1 ? ` ×${c.count}` : ''})`)
                              .join(' • ')}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isRoundClosedOrSettled}
                          onClick={() => handleForwardSingleGroup(grp)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                          title="ဤဂဏန်းကို အထက်ဒိုင်သို့ တင်မည်"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">တင်မည်</span>
                        </button>
                        {grp.recordIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              playDeleteSound();
                              dismissBlockedBets({ ids: grp.recordIds, roundId: activeRound?.id });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            title="မှတ်တမ်းကျန်များကို မတင်တော့ပါ (ပယ်မည်)"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">မတင်ပါ</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : filteredEntries.length === 0 && (statusTab !== 'pending' && statusTab !== 'all' || filteredVoucherEntries.length === 0) ? (
            <div className="py-12 text-center text-slate-400">
              <Clock className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-bold text-slate-600">မှတ်တမ်းမရှိပါ</p>
            </div>
          ) : (
            <>
              {(statusTab === 'pending' || statusTab === 'all') && filteredVoucherEntries.length > 0 && (
                <div className="space-y-2 pb-2">
                  <div className="text-[11px] font-extrabold text-rose-700 flex items-center gap-1.5 px-1">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>ဘောင်ချာထဲဝင်ပြီးသော ပိတ်ဂဏန်းများ ({filteredVoucherEntries.length} ကြိမ်)</span>
                  </div>
                  {filteredVoucherEntries.map((ve, idx) => (
                    <div
                      key={`${ve.voucherId}-${ve.number}-${idx}`}
                      className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-sm font-extrabold shrink-0">
                          {ve.number}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-extrabold text-sm text-slate-900">
                              {formatAmount(ve.amount, currency)}
                            </span>
                            <span className="text-xs font-bold text-slate-700 truncate">
                              {ve.customerName}
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                              ဘောင်ချာ {ve.voucherNo}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              {formatTime(ve.createdAt)}
                            </span>
                          </div>
                          {ve.voucherForwarded > 0 && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              (အထက်တင်ပြီး: {formatAmount(ve.voucherForwarded, '')} • ကျန်: {formatAmount(ve.voucherRetained, currency)})
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isRoundClosedOrSettled}
                        onClick={() => {
                          playSuccessSound();
                          onForwardSelected([{ number: ve.number, amount: ve.voucherRetained }]);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 text-indigo-700 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="ကျန်ငွေကို အထက်ဒိုင်သို့ တင်မည်"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">တင်မည်</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {filteredEntries.map((rec) => {
              const isPending = rec.status === 'pending';
              const isSelected = isPending && selectedEntryIds.includes(rec.id);
              const srcLabel = SOURCE_LABELS[rec.source || 'other'] || 'အခြား';

              return (
                <div
                  key={rec.id}
                  className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-amber-50/60 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {isPending && (
                      <button
                        type="button"
                        onClick={() => toggleEntry(rec.id)}
                        className="shrink-0 text-slate-500 hover:text-amber-600"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5 text-amber-600" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-400" />
                        )}
                      </button>
                    )}

                    <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-sm font-extrabold shrink-0">
                      {rec.number}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-extrabold text-sm text-slate-900">
                          {formatAmount(rec.amount, currency)}
                        </span>
                        <span className="text-xs font-bold text-slate-700 truncate">
                          {rec.customerName || 'အမည်မသိ'}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {srcLabel}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {formatTime(rec.createdAt)}
                        </span>
                      </div>

                      {rec.status === 'forwarded' && (
                        <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            အထက်တင်ပြီး {rec.forwardedTo ? `→ ${rec.forwardedTo}` : ''} {rec.forwardedSlipNo ? `(${rec.forwardedSlipNo})` : ''}
                          </span>
                          {rec.linkedVoucherId && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              စာရင်းထဲထည့်ပြီး
                            </span>
                          )}
                        </div>
                      )}
                      {rec.status === 'dismissed' && (
                        <div className="text-[11px] text-slate-500 font-semibold mt-0.5">
                          မတင်ဘဲ ပယ်ထားသည်
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          disabled={isRoundClosedOrSettled}
                          onClick={() => {
                            playSuccessSound();
                            onForwardSelected([
                              { number: rec.number, amount: rec.amount, blockedRecordIds: [rec.id] }
                            ]);
                          }}
                          className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 text-indigo-700"
                          title="တင်မည်"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playDeleteSound();
                            dismissBlockedBets({ ids: [rec.id], roundId: activeRound?.id });
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700"
                          title="မတင်တော့ပါ"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          if (rec.status === 'forwarded' && rec.linkedVoucherId && confirmRestoreId !== rec.id) {
                            setConfirmRestoreId(rec.id);
                            return;
                          }
                          setConfirmRestoreId(null);
                          try {
                            restoreBlockedBetsToPending([rec.id]);
                          } catch (err: any) {
                            alert(err?.message || 'ပြန်ယူ၍ မရပါ');
                          }
                        }}
                        className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors ${
                          confirmRestoreId === rec.id
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                        }`}
                        title={
                          rec.status === 'forwarded' && rec.linkedVoucherId
                            ? 'ပြန်ယူပါက ချိတ်ဆက်ထားသော ထိုးသားဘောင်ချာစာရင်းမှ ဤဂဏန်းကို ပြန်နှုတ်ပေးပါမည်'
                            : 'တင်ရန်ကျန်ထဲ ပြန်ထည့်မည်'
                        }
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">
                          {confirmRestoreId === rec.id ? 'သေချာပြန်ယူမည်' : 'ပြန်ယူ'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        playDeleteSound();
                        deleteBlockedBetLogs([rec.id]);
                      }}
                      className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600"
                      title="အပြီးဖျက်မည်"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
              })}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {statusTab === 'pending' ? (
            <>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900"
                >
                  {isAllSelected ? (
                    <CheckSquare className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  <span>{isAllSelected ? 'အားလုံးဖြုတ်မည်' : 'အားလုံးရွေးမည်'}</span>
                </button>
                <div className="text-xs text-slate-600 font-semibold">
                  ရွေးထား: <span className="font-bold text-slate-900">{currentSelectedPayload.countLabel}</span> •{' '}
                  <span className="font-mono font-extrabold text-amber-700">
                    {formatAmount(currentSelectedPayload.totalAmount, currency)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={groupedPending.length === 0 && activeRoundBlockedBets.length === 0 && voucherBlockedMap.size === 0}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="ဘောင်ချာဝင်ပြီးနှင့် မှတ်တမ်းကျန် ပိတ်ဂဏန်းများကို Excel ဖြင့် စုစည်းထုတ်ယူမည်"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel ထုတ်မည်</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyLines}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  {copySuccess ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">ကူးယူပြီး</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>စာသားကူးယူ</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={currentSelectedPayload.ids.length === 0}
                  onClick={handleDismissSelected}
                  className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Ban className="w-4 h-4" />
                  <span>မတင်တော့ပါ</span>
                </button>

                <button
                  type="button"
                  disabled={isRoundClosedOrSettled || currentSelectedPayload.items.length === 0}
                  onClick={handleForwardSelectedClick}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>အထက်ဒိုင်ဆီ ပြန်တင်မည်</span>
                </button>
              </div>
            </>
          ) : (
            <div className="w-full flex items-center justify-between gap-2">
              <div className="text-xs text-slate-500 font-semibold">
                စုစုပေါင်း {filteredEntries.length} ကြိမ်
              </div>
              <div className="flex items-center gap-2">
                {statusTab === 'dismissed' && dismissedBets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playDeleteSound();
                      clearRoundBlockedBets(activeRound?.id, 'dismissed');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ပယ်ထားစာရင်း ရှင်းမည်</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  ပိတ်မည်
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
