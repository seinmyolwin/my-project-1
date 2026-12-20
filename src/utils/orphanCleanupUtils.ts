import {
  TwoDDrawRound,
  TwoDVoucher,
  TwoDForwardSlip,
  DrawRound,
  Voucher,
  ForwardSlip,
  FootballSlip,
  FootballForwardSlip
} from '../types';
import { STORAGE_KEYS, loadStoredData, saveMultipleAtomic } from './storage';
import { TELEGRAM_STORAGE_KEYS } from './backupUtils';
import { assertDateOpen, dateOfRound } from './periodGuard';
import { getLocalDateString, toLocalDateKey } from './moneyUtils';

export interface OrphanItemSummary {
  id: string;
  mode: '2d' | '3d';
  type: 'voucher' | 'forward';
  numberLabel: string;
  customerOrAgent: string;
  amount: number;
  roundId?: string;
  resolvedDate: string;
  roundHint?: string;
}

export interface OrphanDetectionResult {
  vouchers2D: TwoDVoucher[];
  forwards2D: TwoDForwardSlip[];
  vouchers3D: Voucher[];
  forwards3D: ForwardSlip[];
  rawClipIds: string[];
  items: OrphanItemSummary[];
  totalVouchersCount: number;
  totalForwardsCount: number;
  totalRawClipsCount: number;
  totalAmount2D: number;
  totalAmount3D: number;
  affectedDates: string[];
}

export function parseDateFromRoundId(roundId?: string): string | undefined {
  if (!roundId) return undefined;
  const match = roundId.match(/round-(?:2d|3d)-(\d{4}-\d{2}-\d{2})/i);
  return match ? match[1] : undefined;
}

function getRawClipsSafe(): any[] {
  try {
    const parsed = loadStoredData<any[]>('shwe_mingalar_copied_raw_texts', []);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getTelegramOrdersSafe(): any[] {
  try {
    const raw = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function detectOrphanedRecords(params: {
  rounds2D: TwoDDrawRound[];
  vouchers2D: TwoDVoucher[];
  forwards2D: TwoDForwardSlip[];
  rounds3D: DrawRound[];
  vouchers3D: Voucher[];
  forwards3D: ForwardSlip[];
  rawRounds2D?: TwoDDrawRound[];
  rawRounds3D?: DrawRound[];
  deletedRoundIds2D?: string[];
  rawClips?: any[];
}): OrphanDetectionResult {
  const deleted2DSet = new Set(params.deletedRoundIds2D || loadStoredData<string[]>('2d_ledger_deleted_rounds_v1', []));
  const activeRounds2D = params.rounds2D.filter(r => !(r as any).deletedAt && !deleted2DSet.has(r.id));
  const activeRounds3D = params.rounds3D.filter(r => !(r as any).deletedAt);

  const activeRoundIds2D = new Set(activeRounds2D.map(r => r.id));
  const activeRoundIds3D = new Set(activeRounds3D.map(r => r.id));

  const allKnown2DRounds = new Map<string, TwoDDrawRound>();
  (params.rawRounds2D || loadStoredData<TwoDDrawRound[]>(STORAGE_KEYS.ROUNDS_2D, [])).forEach(r => {
    if (r?.id) allKnown2DRounds.set(r.id, r);
  });
  activeRounds2D.forEach(r => allKnown2DRounds.set(r.id, r));

  const allKnown3DRounds = new Map<string, DrawRound>();
  (params.rawRounds3D || loadStoredData<DrawRound[]>(STORAGE_KEYS.ROUNDS, [])).forEach(r => {
    if (r?.id) allKnown3DRounds.set(r.id, r);
  });
  activeRounds3D.forEach(r => allKnown3DRounds.set(r.id, r));

  const vouchers2D = params.vouchers2D.filter(
    v => v && !(v as any).deletedAt && v.status !== 'cancelled' && (!v.roundId || !activeRoundIds2D.has(v.roundId))
  );
  const forwards2D = params.forwards2D.filter(
    f => f && !(f as any).deletedAt && (!f.roundId || !activeRoundIds2D.has(f.roundId))
  );

  const vouchers3D = params.vouchers3D.filter(
    v => v && !v.deletedAt && v.status !== 'cancelled' && (!v.roundId || !activeRoundIds3D.has(v.roundId))
  );
  const forwards3D = params.forwards3D.filter(
    f => f && !(f as any).deletedAt && (!f.roundId || !activeRoundIds3D.has(f.roundId))
  );

  const orphan2DVIds = new Set(vouchers2D.map(v => v.id));
  const orphan2DVNos = new Set(vouchers2D.map(v => v.voucherNo).filter(Boolean));
  const orphan3DVIds = new Set(vouchers3D.map(v => v.id));
  const orphan3DVNos = new Set(vouchers3D.map(v => v.voucherNo).filter(Boolean));

  const rawClips = params.rawClips ?? getRawClipsSafe();
  const rawClipIds: string[] = [];
  rawClips.forEach((c: any) => {
    if (!c || c.deletedAt) return;
    if (c.category === '2d') {
      const matchesVoucher =
        (c.voucherNumber && (orphan2DVNos.has(c.voucherNumber) || orphan2DVIds.has(c.voucherNumber))) ||
        (c.id && orphan2DVIds.has(c.id));
      const matchesMissingRound = Boolean(c.roundId && !activeRoundIds2D.has(c.roundId));
      if (matchesVoucher || matchesMissingRound) {
        if (c.id) rawClipIds.push(c.id);
      }
    } else if (c.category === '3d') {
      const matchesVoucher =
        (c.voucherNumber && (orphan3DVNos.has(c.voucherNumber) || orphan3DVIds.has(c.voucherNumber))) ||
        (c.id && orphan3DVIds.has(c.id));
      const matchesMissingRound = Boolean(c.roundId && !activeRoundIds3D.has(c.roundId));
      if (matchesVoucher || matchesMissingRound) {
        if (c.id) rawClipIds.push(c.id);
      }
    } else if (!c.category) {
      const matchesVoucher =
        (c.voucherNumber &&
          (orphan2DVNos.has(c.voucherNumber) ||
            orphan2DVIds.has(c.voucherNumber) ||
            orphan3DVNos.has(c.voucherNumber) ||
            orphan3DVIds.has(c.voucherNumber))) ||
        (c.id && (orphan2DVIds.has(c.id) || orphan3DVIds.has(c.id)));
      const matchesMissingRound = Boolean(
        c.roundId && !activeRoundIds3D.has(c.roundId) && !activeRoundIds2D.has(c.roundId)
      );
      if (matchesVoucher || matchesMissingRound) {
        if (c.id) rawClipIds.push(c.id);
      }
    }
  });

  const todayStr = getLocalDateString();
  const items: OrphanItemSummary[] = [];
  const datesSet = new Set<string>();
  let totalAmount2D = 0;
  let totalAmount3D = 0;

  const resolve2DInfo = (roundId?: string, createdAt?: string) => {
    const known = roundId ? allKnown2DRounds.get(roundId) : undefined;
    const resolvedDate =
      toLocalDateKey(known?.drawDate) ||
      parseDateFromRoundId(roundId) ||
      toLocalDateKey(createdAt) ||
      todayStr;
    return { resolvedDate, roundHint: known?.name };
  };

  const resolve3DInfo = (roundId?: string, createdAt?: string) => {
    const known = roundId ? allKnown3DRounds.get(roundId) : undefined;
    const resolvedDate =
      toLocalDateKey(known?.drawDate) ||
      parseDateFromRoundId(roundId) ||
      toLocalDateKey(createdAt) ||
      todayStr;
    return { resolvedDate, roundHint: known?.name };
  };

  vouchers2D.forEach(v => {
    const { resolvedDate, roundHint } = resolve2DInfo(v.roundId, v.createdAt);
    const amt = Number(v.subtotal || v.netPayable || 0) || 0;
    totalAmount2D += amt;
    datesSet.add(resolvedDate);
    items.push({
      id: v.id,
      mode: '2d',
      type: 'voucher',
      numberLabel: v.voucherNo || v.id,
      customerOrAgent: v.customerName || 'အထွေထွေ',
      amount: amt,
      roundId: v.roundId,
      resolvedDate,
      roundHint
    });
  });

  forwards2D.forEach(f => {
    const { resolvedDate, roundHint } = resolve2DInfo(f.roundId, f.createdAt);
    const amt = Number(f.totalAmount || 0) || 0;
    datesSet.add(resolvedDate);
    items.push({
      id: f.id,
      mode: '2d',
      type: 'forward',
      numberLabel: f.slipNo || f.id,
      customerOrAgent: f.masterAgentName || 'ဒိုင်ချုပ်ကြီး',
      amount: amt,
      roundId: f.roundId,
      resolvedDate,
      roundHint
    });
  });

  vouchers3D.forEach(v => {
    const { resolvedDate, roundHint } = resolve3DInfo(v.roundId, v.createdAt);
    const amt = Number(v.subtotal || v.netPayable || 0) || 0;
    totalAmount3D += amt;
    datesSet.add(resolvedDate);
    items.push({
      id: v.id,
      mode: '3d',
      type: 'voucher',
      numberLabel: v.voucherNo || v.id,
      customerOrAgent: v.customerName || 'အထွေထွေ',
      amount: amt,
      roundId: v.roundId,
      resolvedDate,
      roundHint
    });
  });

  forwards3D.forEach(f => {
    const { resolvedDate, roundHint } = resolve3DInfo(f.roundId, f.createdAt);
    const amt = Number(f.totalAmount || 0) || 0;
    datesSet.add(resolvedDate);
    items.push({
      id: f.id,
      mode: '3d',
      type: 'forward',
      numberLabel: f.slipNo || f.id,
      customerOrAgent: f.masterAgentName || 'ဒိုင်ချုပ်ကြီး',
      amount: amt,
      roundId: f.roundId,
      resolvedDate,
      roundHint
    });
  });

  items.sort((a, b) => b.resolvedDate.localeCompare(a.resolvedDate));

  return {
    vouchers2D,
    forwards2D,
    vouchers3D,
    forwards3D,
    rawClipIds,
    items,
    totalVouchersCount: vouchers2D.length + vouchers3D.length,
    totalForwardsCount: forwards2D.length + forwards3D.length,
    totalRawClipsCount: rawClipIds.length,
    totalAmount2D,
    totalAmount3D,
    affectedDates: Array.from(datesSet).sort((a, b) => b.localeCompare(a))
  };
}

export function delete2DVouchersAndForwardsBatch(params: {
  rawVouchers: TwoDVoucher[];
  rawForwardSlips: TwoDForwardSlip[];
  voucherIds: string[];
  forwardIds?: string[];
  orphanRoundIdsForClips?: string[];
  reason?: string;
}): {
  updatedVouchers: TwoDVoucher[];
  updatedForwardSlips: TwoDForwardSlip[];
  deletedVouchers: number;
  deletedForwards: number;
  deletedClips: number;
  telegramChanged: boolean;
} {
  const reason = params.reason || 'user-deleted';
  const vIdSet = new Set(params.voucherIds);
  const fIdSet = new Set(params.forwardIds || []);
  const orphanRoundIdSet = new Set(params.orphanRoundIdsForClips || []);

  const targetVouchers = params.rawVouchers.filter(v => vIdSet.has(v.id) && !(v as any).deletedAt && v.status !== 'cancelled');
  const targetForwards = params.rawForwardSlips.filter(f => fIdSet.has(f.id) && !(f as any).deletedAt);

  if (targetVouchers.length === 0 && targetForwards.length === 0 && orphanRoundIdSet.size === 0) {
    return {
      updatedVouchers: params.rawVouchers,
      updatedForwardSlips: params.rawForwardSlips,
      deletedVouchers: 0,
      deletedForwards: 0,
      deletedClips: 0,
      telegramChanged: false
    };
  }

  // Validate period lock for every affected date
  const checkedDates = new Set<string>();
  targetVouchers.forEach(v => {
    const d = dateOfRound('2D', v.roundId);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('2D', d, 'ဘောင်ချာဖျက်ခြင်း');
    }
  });
  targetForwards.forEach(f => {
    const d = dateOfRound('2D', f.roundId);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('2D', d, 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
  });

  const nowIso = new Date().toISOString();
  const deletedVIdSet = new Set(targetVouchers.map(v => v.id));
  const deletedVNoSet = new Set(targetVouchers.map(v => v.voucherNo).filter(Boolean));
  const deletedFIdSet = new Set(targetForwards.map(f => f.id));

  const updatedVouchers = params.rawVouchers.map(v =>
    deletedVIdSet.has(v.id)
      ? ({ ...v, status: 'cancelled', deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as TwoDVoucher)
      : v
  );

  const updatedForwardSlips = params.rawForwardSlips.map(f =>
    deletedFIdSet.has(f.id)
      ? ({ ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any)
      : f
  );

  const toSave: Record<string, any> = {};
  if (deletedVIdSet.size > 0) {
    toSave[STORAGE_KEYS.VOUCHERS_2D] = updatedVouchers;
  }
  if (deletedFIdSet.size > 0) {
    toSave[STORAGE_KEYS.FORWARD_SLIPS_2D] = updatedForwardSlips;
  }

  let deletedClips = 0;
  try {
    const existingClips = getRawClipsSafe();
    if (existingClips.length > 0) {
      const updatedClips = existingClips.map((c: any) => {
        if (!c || c.deletedAt) return c;
        const is2D = !c.category || c.category === '2d';
        if (!is2D) return c;
        const matchesVoucher =
          (c.voucherNumber && (deletedVNoSet.has(c.voucherNumber) || deletedVIdSet.has(c.voucherNumber))) ||
          (c.id && deletedVIdSet.has(c.id));
        const matchesOrphanRound = Boolean(c.category === '2d' && c.roundId && orphanRoundIdSet.has(c.roundId));
        if (matchesVoucher || matchesOrphanRound) {
          deletedClips += 1;
          return { ...c, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso };
        }
        return c;
      });
      if (deletedClips > 0) {
        toSave['shwe_mingalar_copied_raw_texts'] = updatedClips;
      }
    }
  } catch {
    // ignore malformed raw clips
  }

  let telegramChanged = false;
  try {
    const existingOrders = getTelegramOrdersSafe();
    if (existingOrders.length > 0) {
      const updatedOrders = existingOrders.map((o: any) => {
        const matchById = o.voucherId && deletedVIdSet.has(o.voucherId);
        const matchByNote =
          (!o.category || o.category === '2d') &&
          o.notes &&
          Array.from(deletedVNoSet).some(vNo => vNo && String(o.notes).includes(vNo));
        if (matchById || matchByNote) {
          telegramChanged = true;
          return { ...o, status: 'pending_review', voucherId: undefined };
        }
        return o;
      });
      if (telegramChanged) {
        toSave[TELEGRAM_STORAGE_KEYS.ORDERS] = updatedOrders;
      }
    }
  } catch {
    // ignore
  }

  if (Object.keys(toSave).length > 0) {
    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ဇီးကွက် ဘောင်ချာဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
  }

  if (deletedClips > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
  }
  if (telegramChanged && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
  }

  return {
    updatedVouchers,
    updatedForwardSlips,
    deletedVouchers: deletedVIdSet.size,
    deletedForwards: deletedFIdSet.size,
    deletedClips,
    telegramChanged
  };
}

export function delete3DVouchersAndForwardsBatch(params: {
  rawVouchers: Voucher[];
  rawForwardSlips: ForwardSlip[];
  voucherIds: string[];
  forwardIds?: string[];
  orphanRoundIdsForClips?: string[];
  reason?: string;
}): {
  updatedVouchers: Voucher[];
  updatedForwardSlips: ForwardSlip[];
  deletedVouchers: number;
  deletedForwards: number;
  deletedClips: number;
  resetOrderIds: string[];
} {
  const reason = params.reason || 'user-deleted';
  const vIdSet = new Set(params.voucherIds);
  const fIdSet = new Set(params.forwardIds || []);
  const orphanRoundIdSet = new Set(params.orphanRoundIdsForClips || []);

  const targetVouchers = params.rawVouchers.filter(v => vIdSet.has(v.id) && !v.deletedAt && v.status !== 'cancelled');
  const targetForwards = params.rawForwardSlips.filter(f => fIdSet.has(f.id) && !(f as any).deletedAt);

  if (targetVouchers.length === 0 && targetForwards.length === 0 && orphanRoundIdSet.size === 0) {
    return {
      updatedVouchers: params.rawVouchers,
      updatedForwardSlips: params.rawForwardSlips,
      deletedVouchers: 0,
      deletedForwards: 0,
      deletedClips: 0,
      resetOrderIds: []
    };
  }

  const checkedDates = new Set<string>();
  targetVouchers.forEach(v => {
    const d = dateOfRound('3D', v.roundId);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('3D', d, 'ဘောင်ချာဖျက်ခြင်း');
    }
  });
  targetForwards.forEach(f => {
    const d = dateOfRound('3D', f.roundId);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('3D', d, 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
  });

  const nowIso = new Date().toISOString();
  const deletedVIdSet = new Set(targetVouchers.map(v => v.id));
  const deletedVNoSet = new Set(targetVouchers.map(v => v.voucherNo).filter(Boolean));
  const deletedFIdSet = new Set(targetForwards.map(f => f.id));

  const updatedVouchers = params.rawVouchers.map(v =>
    deletedVIdSet.has(v.id)
      ? { ...v, status: 'cancelled' as const, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso }
      : v
  );

  const updatedForwardSlips = params.rawForwardSlips.map(f =>
    deletedFIdSet.has(f.id)
      ? ({ ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any)
      : f
  );

  const toSave: Record<string, any> = {};
  if (deletedVIdSet.size > 0) {
    toSave[STORAGE_KEYS.VOUCHERS] = updatedVouchers;
  }
  if (deletedFIdSet.size > 0) {
    toSave[STORAGE_KEYS.FORWARD_SLIPS] = updatedForwardSlips;
  }

  let deletedClips = 0;
  try {
    const existingClips = getRawClipsSafe();
    if (existingClips.length > 0) {
      const updatedClips = existingClips.map((c: any) => {
        if (!c || c.deletedAt) return c;
        const is3D = !c.category || c.category === '3d';
        if (!is3D) return c;
        const matchesVoucher =
          (c.voucherNumber && (deletedVNoSet.has(c.voucherNumber) || deletedVIdSet.has(c.voucherNumber))) ||
          (c.id && deletedVIdSet.has(c.id));
        const matchesOrphanRound = Boolean(c.category === '3d' && c.roundId && orphanRoundIdSet.has(c.roundId));
        if (matchesVoucher || matchesOrphanRound) {
          deletedClips += 1;
          return { ...c, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso };
        }
        return c;
      });
      if (deletedClips > 0) {
        toSave['shwe_mingalar_copied_raw_texts'] = updatedClips;
      }
    }
  } catch {
    // ignore
  }

  const resetOrderIds: string[] = [];
  try {
    const existingOrders = getTelegramOrdersSafe();
    if (existingOrders.length > 0) {
      const updatedOrders = existingOrders.map((o: any) => {
        const matchById = o.voucherId && deletedVIdSet.has(o.voucherId);
        const matchByNote =
          (!o.category || o.category === '3d') &&
          o.notes &&
          Array.from(deletedVNoSet).some(vNo => vNo && String(o.notes).includes(vNo));
        if (matchById || matchByNote) {
          if (o.id) resetOrderIds.push(o.id);
          return { ...o, status: 'pending_review', voucherId: undefined };
        }
        return o;
      });
      if (resetOrderIds.length > 0) {
        toSave[TELEGRAM_STORAGE_KEYS.ORDERS] = updatedOrders;
      }
    }
  } catch {
    // ignore
  }

  if (Object.keys(toSave).length > 0) {
    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('အိုးစည်လေး ဘောင်ချာဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
  }

  if (deletedClips > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
  }
  if (resetOrderIds.length > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
  }

  return {
    updatedVouchers,
    updatedForwardSlips,
    deletedVouchers: deletedVIdSet.size,
    deletedForwards: deletedFIdSet.size,
    deletedClips,
    resetOrderIds
  };
}

export function deleteFootballSlipsAndForwardsBatch(params: {
  rawSlips: FootballSlip[];
  rawForwardSlips: FootballForwardSlip[];
  slipIds: string[];
  forwardIds?: string[];
  reason?: string;
}): {
  updatedSlips: FootballSlip[];
  updatedForwardSlips: FootballForwardSlip[];
  deletedSlips: number;
  deletedForwards: number;
} {
  const reason = params.reason || 'user-deleted';
  const slipIdSet = new Set(params.slipIds);
  const explicitForwardIdSet = new Set(params.forwardIds || []);

  const targetSlips = params.rawSlips.filter(s => slipIdSet.has(s.id) && !(s as any).deletedAt && s.status !== 'cancelled');
  const targetSlipNos = new Set(targetSlips.map(s => s.slipNo).filter(Boolean));

  const targetForwards = params.rawForwardSlips.filter(f => {
    if ((f as any).deletedAt) return false;
    if (explicitForwardIdSet.has(f.id)) return true;
    if (f.slipId && slipIdSet.has(f.slipId)) return true;
    if (f.slipNo && targetSlipNos.has(f.slipNo)) return true;
    return false;
  });

  if (targetSlips.length === 0 && targetForwards.length === 0) {
    return {
      updatedSlips: params.rawSlips,
      updatedForwardSlips: params.rawForwardSlips,
      deletedSlips: 0,
      deletedForwards: 0
    };
  }

  const checkedDates = new Set<string>();
  targetSlips.forEach(s => {
    const d = toLocalDateKey(s.roundDate) || toLocalDateKey(s.createdAt);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('FB', d, 'ဘောင်ချာဖျက်ခြင်း');
    }
  });
  targetForwards.forEach(f => {
    const d = toLocalDateKey(f.roundDate) || toLocalDateKey(f.createdAt);
    if (d && !checkedDates.has(d)) {
      checkedDates.add(d);
      assertDateOpen('FB', d, 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
  });

  const nowIso = new Date().toISOString();
  const deletedSIdSet = new Set(targetSlips.map(s => s.id));
  const deletedFIdSet = new Set(targetForwards.map(f => f.id));

  const updatedSlips = params.rawSlips.map(s =>
    deletedSIdSet.has(s.id)
      ? ({ ...s, status: 'cancelled', deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as FootballSlip)
      : s
  );
  const updatedForwardSlips = params.rawForwardSlips.map(f =>
    deletedFIdSet.has(f.id)
      ? ({ ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any)
      : f
  );

  const toSave: Record<string, any> = {};
  if (deletedSIdSet.size > 0) toSave[STORAGE_KEYS.SLIPS_FOOTBALL] = updatedSlips;
  if (deletedFIdSet.size > 0) toSave[STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL] = updatedForwardSlips;

  let rawClipsChanged = false;
  try {
    const parsed = getRawClipsSafe();
    if (parsed.length > 0) {
      const remainingRawClips = parsed.map((c: any) => {
        if (!c || c.deletedAt) return c;
        const isFB = !c.category || c.category === 'football';
        if (!isFB) return c;
        const matches =
          (c.voucherNumber &&
            (targetSlipNos.has(c.voucherNumber) ||
              deletedSIdSet.has(c.voucherNumber) ||
              (typeof c.voucherNumber === 'string' && c.voucherNumber.startsWith('FB-') && deletedSIdSet.has(c.voucherNumber.slice(3))))) ||
          (c.id && deletedSIdSet.has(c.id));
        if (matches) {
          rawClipsChanged = true;
          return { ...c, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso };
        }
        return c;
      });
      if (rawClipsChanged) {
        toSave['shwe_mingalar_copied_raw_texts'] = remainingRawClips;
      }
    }
  } catch {
    // ignore
  }

  let telegramChanged = false;
  try {
    const parsed = getTelegramOrdersSafe();
    if (parsed.length > 0) {
      const updatedTelegramOrders = parsed.map((o: any) => {
        const matchById = o.voucherId && deletedSIdSet.has(o.voucherId);
        const matchByNote =
          o.notes && Array.from(targetSlipNos).some(sNo => sNo && String(o.notes).includes(sNo));
        if (matchById || matchByNote) {
          telegramChanged = true;
          return { ...o, status: 'pending_review', voucherId: undefined };
        }
        return o;
      });
      if (telegramChanged) {
        toSave[TELEGRAM_STORAGE_KEYS.ORDERS] = updatedTelegramOrders;
      }
    }
  } catch {
    // ignore
  }

  if (Object.keys(toSave).length > 0) {
    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ဘောလုံးစလစ် ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
  }

  if (rawClipsChanged && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
  }
  if (telegramChanged && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
  }

  return {
    updatedSlips,
    updatedForwardSlips,
    deletedSlips: deletedSIdSet.size,
    deletedForwards: deletedFIdSet.size
  };
}
