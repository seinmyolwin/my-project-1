import * as XLSX from 'xlsx';
import {
  DrawRound,
  ForwardSlip,
  FootballForwardSlip,
  FootballLeague,
  FootballMatch,
  FootballSlip,
  NumberAggregate,
  TwoDDrawRound,
  TwoDForwardSlip,
  TwoDNumberAggregate,
  TwoDVoucher,
  Voucher
} from '../types';
import {
  getAllRoundCustomerCommissions,
  getCustomerCommissionRatesByMode
} from './commissionUtils';
import { getLocalDateString, safeRound, toLocalDateKey } from './moneyUtils';
import { getResolvedVoucherCommission, resolveThreeDVoucherTotals, StatementRecord } from './statementUtils';

export interface PeriodFilterInput {
  mode?: 'all' | '3d' | '2d' | 'football';
  startDate: string;
  endDate: string;
  rounds3D: DrawRound[];
  vouchers3D: Voucher[];
  forwardSlips3D?: ForwardSlip[];
  rounds2D: TwoDDrawRound[];
  vouchers2D: TwoDVoucher[];
  forwardSlips2D?: TwoDForwardSlip[];
  slipsFB: FootballSlip[];
  forwardSlipsFB?: FootballForwardSlip[];
  matchesFB?: FootballMatch[];
  leaguesFB?: FootballLeague[];
}

export interface FilteredPeriodData {
  vouchers2D: TwoDVoucher[];
  vouchers3D: Voucher[];
  slipsFB: FootballSlip[];
  rounds2D: TwoDDrawRound[];
  rounds3D: DrawRound[];
  forwards2D: TwoDForwardSlip[];
  forwards3D: ForwardSlip[];
  forwardsFB: FootballForwardSlip[];
  matchesFB: FootballMatch[];
  leaguesFB: FootballLeague[];
  totalCount: number;
}

export function formatLocalDateTimeForExcel(isoOrDate?: string): string {
  if (!isoOrDate) return '-';
  const d = new Date(isoOrDate);
  if (isNaN(d.getTime())) {
    const key = toLocalDateKey(isoOrDate);
    return key || '-';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function sanitizeExcelFilenamePart(label: string): string {
  return (label || 'export').replace(/[/\\?%*:|"<>]/g, '_');
}

/**
 * Single source of truth for period-filtered vouchers, matching rounds, forwards, and football fixtures.
 * Matches 2D & 3D primarily by `round.drawDate` (falling back to `createdAt`) and excludes tombstoned/cancelled rows.
 */
export function filterPeriodDataForExport(input: PeriodFilterInput): FilteredPeriodData {
  const mode = input.mode || 'all';
  const start = input.startDate || '2020-01-01';
  const end = input.endDate || '2099-12-31';

  const activeRounds2D = (input.rounds2D || []).filter(r => !(r as any).deletedAt);
  const activeRounds3D = (input.rounds3D || []).filter(r => !(r as any).deletedAt);
  const roundDate2DMap = new Map(activeRounds2D.map(r => [r.id, toLocalDateKey(r.drawDate)]));
  const roundDate3DMap = new Map(activeRounds3D.map(r => [r.id, toLocalDateKey(r.drawDate)]));

  const vouchers2D =
    mode === 'all' || mode === '2d'
      ? (input.vouchers2D || []).filter(v => {
          if (v.deletedAt || v.status === 'cancelled') return false;
          const d = (v.roundId ? roundDate2DMap.get(v.roundId) : undefined) || toLocalDateKey(v.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const vouchers3D =
    mode === 'all' || mode === '3d'
      ? (input.vouchers3D || []).filter(v => {
          if (v.deletedAt || v.status === 'cancelled') return false;
          const d = (v.roundId ? roundDate3DMap.get(v.roundId) : undefined) || toLocalDateKey(v.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const slipsFB =
    mode === 'all' || mode === 'football'
      ? (input.slipsFB || []).filter(s => {
          if (s.deletedAt || s.status === 'cancelled') return false;
          const d = toLocalDateKey(s.roundDate) || toLocalDateKey(s.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const roundIds2D = new Set(vouchers2D.map(v => v.roundId).filter(Boolean));
  const rounds2D =
    mode === 'all' || mode === '2d'
      ? activeRounds2D.filter(r => {
          const d = toLocalDateKey(r.drawDate);
          return (d >= start && d <= end) || roundIds2D.has(r.id);
        })
      : [];

  const roundIds3D = new Set(vouchers3D.map(v => v.roundId).filter(Boolean));
  const rounds3D =
    mode === 'all' || mode === '3d'
      ? activeRounds3D.filter(r => {
          const d = toLocalDateKey(r.drawDate);
          return (d >= start && d <= end) || roundIds3D.has(r.id);
        })
      : [];

  const forwards2D =
    mode === 'all' || mode === '2d'
      ? (input.forwardSlips2D || []).filter(f => {
          if ((f as any).deletedAt) return false;
          const d = (f.roundId ? roundDate2DMap.get(f.roundId) : undefined) || toLocalDateKey(f.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const forwards3D =
    mode === 'all' || mode === '3d'
      ? (input.forwardSlips3D || []).filter(f => {
          if ((f as any).deletedAt) return false;
          const d = (f.roundId ? roundDate3DMap.get(f.roundId) : undefined) || toLocalDateKey(f.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const forwardsFB =
    mode === 'all' || mode === 'football'
      ? (input.forwardSlipsFB || []).filter(f => {
          if ((f as any).deletedAt) return false;
          const d = toLocalDateKey(f.roundDate) || toLocalDateKey(f.createdAt);
          return d >= start && d <= end;
        })
      : [];

  const matchIdsInSlips = new Set<string>();
  slipsFB.forEach(s => {
    (s.selections || []).forEach(sel => {
      if (sel.matchId) matchIdsInSlips.add(sel.matchId);
    });
  });

  const matchesFB =
    mode === 'all' || mode === 'football'
      ? (input.matchesFB || []).filter(m => {
          if ((m as any).deletedAt) return false;
          const d = toLocalDateKey(m.matchDate);
          return (d >= start && d <= end) || matchIdsInSlips.has(m.id);
        })
      : [];

  const leaguesFB = mode === 'all' || mode === 'football' ? (input.leaguesFB || []).filter(l => !(l as any).deletedAt) : [];

  return {
    vouchers2D,
    vouchers3D,
    slipsFB,
    rounds2D,
    rounds3D,
    forwards2D,
    forwards3D,
    forwardsFB,
    matchesFB,
    leaguesFB,
    totalCount: vouchers2D.length + vouchers3D.length + slipsFB.length
  };
}

export interface PeriodVouchersExcelParams extends PeriodFilterInput {
  defaultCustomerDiscount3D?: number;
  defaultCustomerDiscount2D?: number;
  defaultCustomerDiscountFB?: number;
  filenameLabel?: string;
  writeFile?: boolean;
}

export function buildPeriodVouchersExcelRows(params: PeriodVouchersExcelParams) {
  const filtered = filterPeriodDataForExport(params);
  const rows: Record<string, string | number>[] = [];
  let idx = 1;
  const globalRatesByMode = getCustomerCommissionRatesByMode();
  const roundRates = getAllRoundCustomerCommissions();

  filtered.vouchers2D.forEach(v => {
    const resolved2D = getResolvedVoucherCommission({
      voucher: v,
      mode: '2d',
      roundKey: v.roundId ? `2d-${v.roundId}` : undefined,
      defaultDownlineRate: params.defaultCustomerDiscount2D ?? 0,
      globalRatesByMode,
      roundRates
    });
    const netPayable = Math.max(0, safeRound(resolved2D.gross - resolved2D.amount));
    const itemsStr = v.items?.map(it => `${it.number}=${it.amount}`).join(', ') || '-';
    rows.push({
      'စဉ်': idx++,
      'လုပ်ငန်း': 'ဇီးကွက် (2D)',
      'ဘောင်ချာအမှတ်': v.voucherNo || v.id,
      'ရက်စွဲ/အချိန်': formatLocalDateTimeForExcel(v.createdAt),
      'ဝယ်သူအမည်': v.customerName || 'အထွေထွေ',
      'ထိုးဂဏန်းများ': itemsStr,
      'မူလထိုးကြေး (ကျပ်)': resolved2D.gross,
      'အောက်လက်ကော်မရှင် (ကျပ်)': resolved2D.amount,
      'အမှန်ပေးငွေ (ကျပ်)': netPayable,
      'ငွေရှင်းပြီးမှု': v.isPaid ? 'ရှင်းပြီး' : 'ကြွေးကျန်',
      'ပေါက်မဲ': v.items?.some(it => it.isWon) ? 'ပေါက်မဲရှိ' : '-'
    });
  });

  const globalRates3D = globalRatesByMode['3d'] || {};
  filtered.vouchers3D.forEach(v => {
    const totals = resolveThreeDVoucherTotals({
      voucher: v,
      roundId: v.roundId,
      defaultDownlineRate: params.defaultCustomerDiscount3D ?? 0,
      globalRates: globalRates3D,
      roundRates
    });
    const itemsStr = v.items?.map(it => `${it.number}=${it.amount}${it.betType === 'rumble' ? 'R' : ''}`).join(', ') || '-';
    rows.push({
      'စဉ်': idx++,
      'လုပ်ငန်း': 'အိုးစည်လေး (3D)',
      'ဘောင်ချာအမှတ်': v.voucherNo || v.id,
      'ရက်စွဲ/အချိန်': formatLocalDateTimeForExcel(v.createdAt),
      'ဝယ်သူအမည်': v.customerName || 'အထွေထွေ',
      'ထိုးဂဏန်းများ': itemsStr,
      'မူလထိုးကြေး (ကျပ်)': totals.gross,
      'အောက်လက်ကော်မရှင် (ကျပ်)': totals.discountAmount,
      'အမှန်ပေးငွေ (ကျပ်)': totals.netPayable,
      'ငွေရှင်းပြီးမှု': v.isPaid ? 'ရှင်းပြီး' : 'ကြွေးကျန်',
      'ပေါက်မဲ': v.items?.some(it => it.isWon) ? 'ပေါက်မဲရှိ' : '-'
    });
  });

  filtered.slipsFB.forEach(s => {
    const roundDateKey = toLocalDateKey(s.roundDate) || toLocalDateKey(s.createdAt);
    const resolvedFB = getResolvedVoucherCommission({
      voucher: s,
      mode: 'football',
      roundKey: roundDateKey ? `football-${roundDateKey}` : undefined,
      defaultDownlineRate: params.defaultCustomerDiscountFB ?? 0,
      globalRatesByMode,
      roundRates
    });
    const netPayable = Math.max(0, safeRound(resolvedFB.gross - resolvedFB.amount));
    const itemsStr = s.selections?.map(sel => `${sel.matchSummary || sel.matchId} (${sel.choiceLabel})`).join(' | ') || '-';
    rows.push({
      'စဉ်': idx++,
      'လုပ်ငန်း': 'ပစ်တိုင်းထောင် (ဘောလုံး)',
      'ဘောင်ချာအမှတ်': s.slipNo || s.id,
      'ရက်စွဲ/အချိန်': formatLocalDateTimeForExcel(s.createdAt || s.roundDate),
      'ဝယ်သူအမည်': s.customerName || 'အထွေထွေ',
      'ထိုးဂဏန်းများ': itemsStr,
      'မူလထိုးကြေး (ကျပ်)': resolvedFB.gross,
      'အောက်လက်ကော်မရှင် (ကျပ်)': resolvedFB.amount,
      'အမှန်ပေးငွေ (ကျပ်)': netPayable,
      'ငွေရှင်းပြီးမှု': s.status === 'settled' ? 'ရှင်းပြီး' : 'ဖွင့်လှစ်ဆဲ',
      'ပေါက်မဲ': s.outcome === 'won' || s.outcome === 'half_won' ? 'ပေါက်မဲရှိ' : '-'
    });
  });

  return { rows, filtered };
}

export function exportPeriodVouchersExcel(
  params: PeriodVouchersExcelParams
): { success: boolean; count: number; filename?: string; message: string } {
  const { rows } = buildPeriodVouchersExcelRows(params);
  if (rows.length === 0) {
    return {
      success: false,
      count: 0,
      message: 'ရွေးချယ်ထားသော ကာလအတွင်း ဘောင်ချာမှတ်တမ်း မရှိပါ'
    };
  }

  const todayStr = getLocalDateString();
  const labelPart = params.filenameLabel
    ? sanitizeExcelFilenamePart(params.filenameLabel)
    : `${params.mode || 'all'}_${params.startDate}_${params.endDate}`;
  const filename = `ဘောင်ချာမှတ်တမ်း_${labelPart}_${todayStr}.xlsx`;

  if (params.writeFile !== false) {
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ဘောင်ချာမှတ်တမ်းများ');
    XLSX.writeFile(wb, filename);
  }

  return {
    success: true,
    count: rows.length,
    filename,
    message: `"${filename}" အား Excel ဖိုင်အဖြစ် အောင်မြင်စွာ ဒေါင်းလုဒ်ထုတ်ယူပြီးပါပြီ`
  };
}

export interface StatementsExcelParams {
  records: StatementRecord[];
  grandTotals: {
    totalTurnover: number;
    totalForwarded: number;
    totalAgentCommission: number;
    netSales?: number;
    totalNetSales?: number;
    totalMasterPayout: number;
    totalForwardCommission: number;
    totalPayout: number;
    netProfit?: number;
    totalNetProfit?: number;
    isProfit: boolean;
    totalWinners: number;
    totalVouchers: number;
  };
  mode: string;
  startDate: string;
  endDate: string;
  periodLabel?: string;
}

export function exportStatementsSummaryExcel(params: StatementsExcelParams): string {
  const { records, grandTotals, mode, startDate, endDate, periodLabel } = params;
  const resolvedNetSales = grandTotals.netSales ?? grandTotals.totalNetSales ?? 0;
  const resolvedNetProfit = grandTotals.totalNetProfit ?? grandTotals.netProfit ?? 0;
  const data = records.map((r, i) => ({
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

  const rangeDesc = periodLabel
    ? `${periodLabel} (${startDate === '2020-01-01' ? 'စတင်ချိန်' : startDate} မှ ${endDate === '2099-12-31' ? 'ယခု' : endDate} အထိ)`
    : `${startDate} မှ ${endDate} အထိ`;

  data.push({
    'စဉ်': 0,
    'ရက်စွဲ': 'စုစုပေါင်း ချုပ်',
    'လုပ်ငန်းလိုင်း': '-',
    'ပွဲစဉ်အမည်': rangeDesc,
    'ပေါက်ဂဏန်း/ရလဒ်': '-',
    '၁။ မူလထိုးကြေး (ကျပ်)': grandTotals.totalTurnover,
    '၂။ အထက်တင်ကြေး (ကျပ်)': grandTotals.totalForwarded,
    '၃။ အောက်လက်ကော်မရှင် (ကျပ်)': grandTotals.totalAgentCommission,
    '၄။ အမှန်ရောင်းငွေ (ကျပ်)': resolvedNetSales,
    '၅။ အထက်ပေါက်ကြေး (ကျပ်)': grandTotals.totalMasterPayout,
    '၆။ အထက်ကော်မရှင်ခ (ကျပ်)': grandTotals.totalForwardCommission,
    '၇။ ပေးလျှော်ငွေ (ကျပ်)': grandTotals.totalPayout,
    '၈။ ဒိုင်အသားတင် အမြတ်/အရှုံး (ကျပ်)': (grandTotals.isProfit ? '+' : '-') + Math.abs(resolvedNetProfit),
    'ပေါက်သူဦးရေ': grandTotals.totalWinners,
    'ဘောင်ချာစောင်ရေ': grandTotals.totalVouchers,
    'အခြေအနေ': grandTotals.isProfit ? 'အမြတ်' : 'အရှုံး'
  });

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'စာရင်းရှင်းတမ်း');

  const filename = `စာရင်းရှင်းတမ်း_${mode}_${startDate}_${endDate}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function exportModeVouchersExcel(
  mode: '2d' | '3d',
  vouchers: Array<TwoDVoucher | Voucher>,
  defaultCustomerDiscount3D: number = 0
): { success: boolean; count: number; filename?: string; message: string } {
  const activeVouchers = (vouchers || []).filter(v => !v.deletedAt && v.status !== 'cancelled');
  if (activeVouchers.length === 0) {
    return {
      success: false,
      count: 0,
      message: `${mode.toUpperCase()} ဘောင်ချာမှတ်တမ်း မရှိပါ`
    };
  }

  let data: Record<string, string | number>[];
  if (mode === '3d') {
    const globalRates3D = getCustomerCommissionRatesByMode()['3d'] || {};
    const roundRates3D = getAllRoundCustomerCommissions();
    data = (activeVouchers as Voucher[]).map((v, i) => {
      const totals = resolveThreeDVoucherTotals({
        voucher: v,
        roundId: v.roundId,
        defaultDownlineRate: defaultCustomerDiscount3D,
        globalRates: globalRates3D,
        roundRates: roundRates3D
      });
      return {
        'စဉ်': i + 1,
        'လုပ်ငန်း': 'အိုးစည်လေး (3D)',
        'ဘောင်ချာအမှတ်': v.voucherNo || v.id,
        'ရက်စွဲ/အချိန်': formatLocalDateTimeForExcel(v.createdAt),
        'ဝယ်သူအမည်': v.customerName || 'အထွေထွေ',
        'ထိုးဂဏန်းများ': v.items?.map(it => `${it.number}=${it.amount}${it.betType === 'rumble' ? 'R' : ''}`).join(', ') || '-',
        'မူလထိုးကြေး (ကျပ်)': totals.gross,
        'အောက်လက်ကော်မရှင် (ကျပ်)': totals.discountAmount,
        'အမှန်ပေးငွေ (ကျပ်)': totals.netPayable,
        'ငွေရှင်းပြီးမှု': v.isPaid ? 'ရှင်းပြီး' : 'ကြွေးကျန်',
        'ပေါက်မဲ': v.items?.some(it => it.isWon) ? 'ပေါက်မဲရှိ' : '-'
      };
    });
  } else {
    const globalRatesByMode = getCustomerCommissionRatesByMode();
    const roundRates = getAllRoundCustomerCommissions();
    data = (activeVouchers as TwoDVoucher[]).map((v, i) => {
      const resolved2D = getResolvedVoucherCommission({
        voucher: v,
        mode: '2d',
        roundKey: v.roundId ? `2d-${v.roundId}` : undefined,
        defaultDownlineRate: defaultCustomerDiscount3D,
        globalRatesByMode,
        roundRates
      });
      const netPayable = Math.max(0, safeRound(resolved2D.gross - resolved2D.amount));
      return {
        'စဉ်': i + 1,
        'လုပ်ငန်း': 'ဇီးကွက် (2D)',
        'ဘောင်ချာအမှတ်': v.voucherNo || v.id,
        'ရက်စွဲ/အချိန်': formatLocalDateTimeForExcel(v.createdAt),
        'ဝယ်သူအမည်': v.customerName || 'အထွေထွေ',
        'ထိုးဂဏန်းများ': v.items?.map(it => `${it.number}=${it.amount}`).join(', ') || '-',
        'မူလထိုးကြေး (ကျပ်)': resolved2D.gross,
        'အောက်လက်ကော်မရှင် (ကျပ်)': resolved2D.amount,
        'အမှန်ပေးငွေ (ကျပ်)': netPayable,
        'ငွေရှင်းပြီးမှု': v.isPaid ? 'ရှင်းပြီး' : 'ကြွေးကျန်',
        'ပေါက်မဲ': v.items?.some(it => it.isWon) ? 'ပေါက်မဲရှိ' : '-'
      };
    });
  }

  const filename = `${mode === '3d' ? '3D' : '2D'}_Sales_Ledger_${getLocalDateString()}.xlsx`;
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, mode === '3d' ? '3D Sales' : '2D Sales');
  XLSX.writeFile(wb, filename);
  return {
    success: true,
    count: data.length,
    filename,
    message: `"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ`
  };
}

export function exportLedgerMatrixExcel(
  mode: '2d' | '3d',
  aggregates: Record<string, TwoDNumberAggregate | NumberAggregate>
): string {
  const aggs = Object.values(aggregates);
  const data = aggs.map((a, i) => ({
    'စဉ်': i + 1,
    'ဂဏန်း': a.number,
    'စုစုပေါင်းအရောင်း (ကျပ်)': a.totalSold,
    'ဒိုင်လက်ကျန်ယူငွေ (ကျပ်)': a.retainedAmount,
    'ဒိုင်ကြီးဆီလွှဲငွေ (ကျပ်)': a.forwardedAmount,
    'ကန့်သတ်ငွေ (Limit)': a.limit,
    'ဒိုင်ကာ/အခြေအနေ': a.isBlocked
      ? 'ဒိုင်ကာ (Blocked)'
      : Math.max(0, a.retainedAmount) >= a.limit && a.limit > 0
      ? 'ဘရိတ်ပြည့် (Full)'
      : 'ပုံမှန် (Safe)'
  }));
  const filename = `${mode === '3d' ? '3D' : '2D'}_Master_Ledger_Matrix_${getLocalDateString()}.xlsx`;
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, mode === '3d' ? '3D Master Ledger' : '2D Master Ledger');
  XLSX.writeFile(wb, filename);
  return filename;
}
