import {
  BlockedBetRecord,
  Voucher,
  TwoDVoucher,
  BetType
} from '../types';
import { safeRound } from './moneyUtils';
import {
  resolveCustomerCommissionRate,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions
} from './commissionUtils';
import { generateUUID } from './restorePoints';

export interface ReconcileBlockedDraftItem {
  number: string;
  amount: number;
  blockedRecordIds?: string[];
}

export interface ReconcileForwardedBlockedBetsParams<TVoucher extends Voucher | TwoDVoucher = Voucher> {
  mode: '3d' | '2d';
  roundId: string;
  forwardSlipId: string;
  forwardSlipNo: string;
  masterAgentName: string;
  forwardedItems: ReconcileBlockedDraftItem[];
  blockedBetLogs: BlockedBetRecord[];
  /**
   * Unforwarded normal stock per padded number BEFORE this forward slip is applied:
   * Math.max(0, totalSold - forwardedAmount).
   * Used when forwarding without explicit blockedRecordIds so normal excess stock
   * is consumed first and pending blocked bets are never falsely marked forwarded.
   */
  unforwardedNormalByNumber: Record<string, number>;
  defaultCustomerDiscount: number;
  nowIso: string;
  startVoucherCounter: number;
  shortCode: string;
  payoutMultiplier: number;
  globalRates?: Record<string, number>;
  roundRates?: Record<string, Record<string, number>>;
}

export interface ReconcileForwardedBlockedBetsResult<TVoucher extends Voucher | TwoDVoucher = Voucher> {
  createdVouchers: TVoucher[];
  updatedBlockedBetLogs: BlockedBetRecord[];
  linkedVoucherIds: string[];
  nextVoucherCounter: number;
  allocatedTotal: number;
  matchedRecordIds: string[];
}

function normalizeBetNumber(raw: string, mode: '3d' | '2d'): string {
  const padLen = mode === '3d' ? 3 : 2;
  return String(raw || '').trim().padStart(padLen, '0');
}

function normalizeCustomerName(name?: string): string {
  return (name || 'အထွေထွေ').trim() || 'အထွေထွေ';
}

function normalizeBetType(betType?: string): BetType {
  return betType === 'rumble' ? 'rumble' : 'straight';
}

function computeCommissionAmount(mode: '3d' | '2d', gross: number, rate: number): number {
  if (!(rate > 0) || !(gross > 0)) return 0;
  return mode === '3d'
    ? safeRound((gross * rate) / 100)
    : Math.round((gross * rate) / 100);
}

interface PendingAllocationChunk {
  sourceRecordId: string;
  allocatedAmount: number;
  normalizedNumber: string;
  betType: BetType;
  customerName: string;
  linkedVoucherId: string;
}

export function reconcileForwardedBlockedBets<TVoucher extends Voucher | TwoDVoucher = Voucher>(
  params: ReconcileForwardedBlockedBetsParams<TVoucher>
): ReconcileForwardedBlockedBetsResult<TVoucher> {
  const {
    mode,
    roundId,
    forwardSlipId,
    forwardSlipNo,
    masterAgentName,
    forwardedItems,
    blockedBetLogs,
    unforwardedNormalByNumber,
    defaultCustomerDiscount,
    nowIso,
    shortCode,
    payoutMultiplier
  } = params;

  const pendingById = new Map<string, BlockedBetRecord>();
  const pendingIdsOrder: string[] = [];

  for (const rec of blockedBetLogs) {
    if (!rec || rec.roundId !== roundId || rec.status !== 'pending') continue;
    const amt = Number(rec.amount) || 0;
    if (amt <= 0) continue;
    pendingById.set(rec.id, { ...rec, amount: amt });
    pendingIdsOrder.push(rec.id);
  }

  if (pendingById.size === 0 || forwardedItems.length === 0) {
    return {
      createdVouchers: [],
      updatedBlockedBetLogs: blockedBetLogs,
      linkedVoucherIds: [],
      nextVoucherCounter: params.startVoucherCounter - 1,
      allocatedTotal: 0,
      matchedRecordIds: []
    };
  }

  const remainingNormal: Record<string, number> = {};
  for (const [k, v] of Object.entries(unforwardedNormalByNumber || {})) {
    const norm = normalizeBetNumber(k, mode);
    remainingNormal[norm] = (remainingNormal[norm] || 0) + Math.max(0, Number(v) || 0);
  }

  // Track allocations sequentially
  const rawAllocations: Array<Omit<PendingAllocationChunk, 'linkedVoucherId'>> = [];

  const getFifoSort = (a: BlockedBetRecord, b: BlockedBetRecord) => {
    const ta = a.createdAt || '';
    const tb = b.createdAt || '';
    if (ta !== tb) return ta < tb ? -1 : 1;
    return 0;
  };

  for (const item of forwardedItems) {
    const num = normalizeBetNumber(item.number, mode);
    const amt = safeRound(Number(item.amount) || 0);
    if (!num || amt <= 0) continue;

    let candidates: BlockedBetRecord[] = [];
    let targetAlloc = 0;

    if (item.blockedRecordIds && item.blockedRecordIds.length > 0) {
      const seenIds = new Set<string>();
      for (const recId of item.blockedRecordIds) {
        if (seenIds.has(recId)) continue;
        seenIds.add(recId);
        const rec = pendingById.get(recId);
        if (rec && rec.amount > 0 && normalizeBetNumber(rec.number, mode) === num) {
          candidates.push(rec);
        }
      }
      candidates.sort(getFifoSort);
      const candidateTotal = candidates.reduce((s, c) => s + c.amount, 0);
      targetAlloc = Math.min(amt, safeRound(candidateTotal));
    } else {
      const normalAvail = remainingNormal[num] || 0;
      const normalPortion = Math.min(amt, normalAvail);
      remainingNormal[num] = Math.max(0, safeRound(normalAvail - normalPortion));
      targetAlloc = safeRound(amt - normalPortion);

      if (targetAlloc > 0) {
        candidates = pendingIdsOrder
          .map((id) => pendingById.get(id))
          .filter((rec): rec is BlockedBetRecord => !!rec && rec.amount > 0 && normalizeBetNumber(rec.number, mode) === num)
          .sort(getFifoSort);
      }
    }

    if (targetAlloc <= 0 || candidates.length === 0) continue;

    let remainingNeed = targetAlloc;
    for (const cand of candidates) {
      if (remainingNeed <= 0) break;
      const liveRec = pendingById.get(cand.id);
      if (!liveRec || liveRec.amount <= 0) continue;

      const take = Math.min(remainingNeed, liveRec.amount);
      if (take <= 0) continue;

      rawAllocations.push({
        sourceRecordId: liveRec.id,
        allocatedAmount: take,
        normalizedNumber: num,
        betType: normalizeBetType(liveRec.betType),
        customerName: normalizeCustomerName(liveRec.customerName)
      });

      const left = safeRound(liveRec.amount - take);
      if (left <= 0) {
        pendingById.delete(liveRec.id);
      } else {
        pendingById.set(liveRec.id, { ...liveRec, amount: left });
      }
      remainingNeed = safeRound(remainingNeed - take);
    }
  }

  if (rawAllocations.length === 0) {
    return {
      createdVouchers: [],
      updatedBlockedBetLogs: blockedBetLogs,
      linkedVoucherIds: [],
      nextVoucherCounter: params.startVoucherCounter - 1,
      allocatedTotal: 0,
      matchedRecordIds: []
    };
  }

  // Group allocations by customer name so each customer gets one clean voucher
  const customerGroups = new Map<
    string,
    {
      customerName: string;
      voucherId: string;
      voucherNo: string;
      recordIds: Set<string>;
      itemsByKey: Map<string, { number: string; amount: number; betType: BetType }>;
    }
  >();

  let counter = params.startVoucherCounter;
  const globalRates = params.globalRates ?? getCustomerCommissionRates(mode);
  const roundRates = params.roundRates ?? getAllRoundCustomerCommissions();

  const finalAllocationsBySourceId = new Map<string, PendingAllocationChunk[]>();
  let allocatedTotal = 0;

  for (const alloc of rawAllocations) {
    let grp = customerGroups.get(alloc.customerName);
    if (!grp) {
      const voucherId = generateUUID();
      const pad = String(counter).padStart(6, '0');
      const voucherNo = `${shortCode}-V-${pad}`;
      counter += 1;
      grp = {
        customerName: alloc.customerName,
        voucherId,
        voucherNo,
        recordIds: new Set<string>(),
        itemsByKey: new Map()
      };
      customerGroups.set(alloc.customerName, grp);
    }

    grp.recordIds.add(alloc.sourceRecordId);
    const itemKey = `${alloc.normalizedNumber}|${alloc.betType}`;
    const existingItem = grp.itemsByKey.get(itemKey);
    if (existingItem) {
      existingItem.amount = safeRound(existingItem.amount + alloc.allocatedAmount);
    } else {
      grp.itemsByKey.set(itemKey, {
        number: alloc.normalizedNumber,
        amount: alloc.allocatedAmount,
        betType: alloc.betType
      });
    }

    allocatedTotal = safeRound(allocatedTotal + alloc.allocatedAmount);

    const chunk: PendingAllocationChunk = {
      ...alloc,
      linkedVoucherId: grp.voucherId
    };
    const list = finalAllocationsBySourceId.get(alloc.sourceRecordId) || [];
    list.push(chunk);
    finalAllocationsBySourceId.set(alloc.sourceRecordId, list);
  }

  const createdVouchers: TVoucher[] = [];
  const linkedVoucherIds: string[] = [];
  const matchedRecordIds: string[] = [];

  for (const grp of customerGroups.values()) {
    const items = Array.from(grp.itemsByKey.values()).map((it) => ({
      number: it.number,
      amount: it.amount,
      betType: it.betType
    }));
    const gross = safeRound(items.reduce((sum, it) => sum + it.amount, 0));
    const resolvedComm = resolveCustomerCommissionRate({
      mode,
      roundKey: `${mode}-${roundId}`,
      customerName: grp.customerName,
      defaultRate: defaultCustomerDiscount,
      globalRates,
      roundRates
    });
    const discountPercent = resolvedComm.rate;
    const discountAmount = computeCommissionAmount(mode, gross, discountPercent);
    const netPayable = Math.max(0, safeRound(gross - discountAmount));
    const sourceIds = Array.from(grp.recordIds);
    matchedRecordIds.push(...sourceIds);

    const voucherObj: any = {
      id: grp.voucherId,
      voucherNo: grp.voucherNo,
      roundId,
      customerName: grp.customerName,
      customerPhone: undefined,
      items,
      subtotal: gross,
      discountPercent,
      discountAmount,
      netPayable,
      createdAt: nowIso,
      updatedAt: nowIso,
      notes: `[ပိတ်ဂဏန်း ပြန်တင်] ${forwardSlipNo} → ${masterAgentName}`,
      isPaid: true,
      status: 'active',
      lowerCommissionRate: discountPercent,
      payoutMultiplier,
      snapshotSource: 'created',
      sourceBlockedForwardSlipId: forwardSlipId,
      sourceBlockedRecordIds: sourceIds
    };
    createdVouchers.push(voucherObj as TVoucher);
    linkedVoucherIds.push(grp.voucherId);
  }

  // Apply updates/splits to blockedBetLogs
  const updatedBlockedBetLogs: BlockedBetRecord[] = [];
  for (const rec of blockedBetLogs) {
    const chunks = finalAllocationsBySourceId.get(rec.id);
    if (!chunks || chunks.length === 0) {
      updatedBlockedBetLogs.push(rec);
      continue;
    }

    const totalTaken = safeRound(chunks.reduce((s, c) => s + c.allocatedAmount, 0));
    const leftover = safeRound(rec.amount - totalTaken);

    if (leftover <= 0) {
      if (chunks.length === 1) {
        updatedBlockedBetLogs.push({
          ...rec,
          status: 'forwarded',
          forwardedAmount: chunks[0].allocatedAmount,
          forwardedSlipId: forwardSlipId,
          forwardedSlipNo: forwardSlipNo,
          forwardedTo: masterAgentName,
          linkedVoucherId: chunks[0].linkedVoucherId,
          updatedAt: nowIso
        });
      } else {
        // Rare case: same record split across multiple allocations summing to full amount
        chunks.forEach((chunk, idx) => {
          updatedBlockedBetLogs.push({
            ...rec,
            id: idx === 0 ? rec.id : generateUUID(),
            amount: chunk.allocatedAmount,
            status: 'forwarded',
            forwardedAmount: chunk.allocatedAmount,
            forwardedSlipId: forwardSlipId,
            forwardedSlipNo: forwardSlipNo,
            forwardedTo: masterAgentName,
            linkedVoucherId: chunk.linkedVoucherId,
            splitFromRecordId: idx === 0 ? rec.splitFromRecordId : rec.id,
            updatedAt: nowIso
          });
        });
      }
    } else {
      // Partial forward: keep remainder in pending parent record, emit forwarded split record(s)
      updatedBlockedBetLogs.push({
        ...rec,
        amount: leftover,
        updatedAt: nowIso
      });
      chunks.forEach((chunk) => {
        updatedBlockedBetLogs.push({
          ...rec,
          id: generateUUID(),
          amount: chunk.allocatedAmount,
          status: 'forwarded',
          forwardedAmount: chunk.allocatedAmount,
          forwardedSlipId: forwardSlipId,
          forwardedSlipNo: forwardSlipNo,
          forwardedTo: masterAgentName,
          linkedVoucherId: chunk.linkedVoucherId,
          splitFromRecordId: rec.id,
          updatedAt: nowIso
        });
      });
    }
  }

  return {
    createdVouchers,
    updatedBlockedBetLogs,
    linkedVoucherIds,
    nextVoucherCounter: counter - 1,
    allocatedTotal,
    matchedRecordIds
  };
}

export function revertBlockedBetsOnForwardSlipDelete<TVoucher extends Voucher | TwoDVoucher = Voucher>(params: {
  forwardSlipId: string;
  linkedBlockedVoucherIds?: string[];
  vouchers: TVoucher[];
  blockedBetLogs: BlockedBetRecord[];
  reason: string;
  nowIso: string;
}): {
  updatedVouchers: TVoucher[];
  updatedBlockedBetLogs: BlockedBetRecord[];
  revertedVoucherCount: number;
  revertedBlockedCount: number;
} {
  const { forwardSlipId, linkedBlockedVoucherIds, vouchers, blockedBetLogs, reason, nowIso } = params;
  const linkedIdSet = new Set(linkedBlockedVoucherIds || []);

  let revertedVoucherCount = 0;
  const updatedVouchers = vouchers.map((v) => {
    if ((v as any).deletedAt) return v;
    const isLinked = v.sourceBlockedForwardSlipId === forwardSlipId || linkedIdSet.has(v.id);
    if (!isLinked) return v;
    revertedVoucherCount += 1;
    return {
      ...v,
      status: 'cancelled' as const,
      deletedAt: nowIso,
      deletedReason: `forward-slip-deleted:${reason}`,
      deletedBy: 'user',
      updatedAt: nowIso
    };
  });

  // Collect split amounts that can merge back into an existing still-pending parent record
  const pendingParentIds = new Set(
    blockedBetLogs
      .filter((b) => b.status === 'pending' && b.forwardedSlipId !== forwardSlipId)
      .map((b) => b.id)
  );
  const mergeAdditions = new Map<string, number>();
  const droppedSplitIds = new Set<string>();
  let revertedBlockedCount = 0;

  for (const b of blockedBetLogs) {
    if (b.forwardedSlipId !== forwardSlipId) continue;
    revertedBlockedCount += 1;
    if (b.splitFromRecordId && pendingParentIds.has(b.splitFromRecordId)) {
      mergeAdditions.set(
        b.splitFromRecordId,
        safeRound((mergeAdditions.get(b.splitFromRecordId) || 0) + (Number(b.amount) || 0))
      );
      droppedSplitIds.add(b.id);
    }
  }

  const updatedBlockedBetLogs: BlockedBetRecord[] = [];
  for (const b of blockedBetLogs) {
    if (droppedSplitIds.has(b.id)) continue;
    const added = mergeAdditions.get(b.id);
    if (added) {
      updatedBlockedBetLogs.push({
        ...b,
        amount: safeRound((Number(b.amount) || 0) + added),
        updatedAt: nowIso
      });
      continue;
    }
    if (b.forwardedSlipId === forwardSlipId) {
      updatedBlockedBetLogs.push({
        ...b,
        status: 'pending',
        forwardedAmount: undefined,
        forwardedSlipId: undefined,
        forwardedSlipNo: undefined,
        forwardedTo: undefined,
        linkedVoucherId: undefined,
        splitFromRecordId: undefined,
        updatedAt: nowIso
      });
      continue;
    }
    updatedBlockedBetLogs.push(b);
  }

  return {
    updatedVouchers,
    updatedBlockedBetLogs,
    revertedVoucherCount,
    revertedBlockedCount
  };
}

export function restoreBlockedBetsAndReconcileVouchers<TVoucher extends Voucher | TwoDVoucher = Voucher>(params: {
  mode: '3d' | '2d';
  ids: string[];
  blockedBetLogs: BlockedBetRecord[];
  vouchers: TVoucher[];
  defaultCustomerDiscount: number;
  nowIso: string;
  globalRates?: Record<string, number>;
  roundRates?: Record<string, Record<string, number>>;
}): {
  updatedBlockedBetLogs: BlockedBetRecord[];
  updatedVouchers: TVoucher[];
  vouchersModified: boolean;
} {
  const { mode, ids, blockedBetLogs, vouchers, defaultCustomerDiscount, nowIso } = params;
  if (!ids || ids.length === 0) {
    return {
      updatedBlockedBetLogs: blockedBetLogs,
      updatedVouchers: vouchers,
      vouchersModified: false
    };
  }

  const idSet = new Set(ids);
  const globalRates = params.globalRates ?? getCustomerCommissionRates(mode);
  const roundRates = params.roundRates ?? getAllRoundCustomerCommissions();

  // Map voucherId -> deductions
  const deductionsByVoucherId = new Map<
    string,
    Array<{ number: string; betType: BetType; amount: number; recordId: string }>
  >();

  // Also check split parents that are pending and NOT in idSet
  const pendingParentIds = new Set(
    blockedBetLogs
      .filter((b) => b.status === 'pending' && !idSet.has(b.id))
      .map((b) => b.id)
  );
  const mergeAdditions = new Map<string, number>();
  const droppedSplitIds = new Set<string>();

  for (const b of blockedBetLogs) {
    if (!idSet.has(b.id)) continue;
    if (b.status === 'forwarded' && b.linkedVoucherId) {
      const deductAmt = Number(b.forwardedAmount ?? b.amount) || 0;
      if (deductAmt > 0) {
        const list = deductionsByVoucherId.get(b.linkedVoucherId) || [];
        list.push({
          number: normalizeBetNumber(b.number, mode),
          betType: normalizeBetType(b.betType),
          amount: deductAmt,
          recordId: b.id
        });
        deductionsByVoucherId.set(b.linkedVoucherId, list);
      }
    }
    if (b.splitFromRecordId && pendingParentIds.has(b.splitFromRecordId)) {
      mergeAdditions.set(
        b.splitFromRecordId,
        safeRound((mergeAdditions.get(b.splitFromRecordId) || 0) + (Number(b.amount) || 0))
      );
      droppedSplitIds.add(b.id);
    }
  }

  const updatedBlockedBetLogs: BlockedBetRecord[] = [];
  for (const b of blockedBetLogs) {
    if (droppedSplitIds.has(b.id)) continue;
    const added = mergeAdditions.get(b.id);
    if (added) {
      updatedBlockedBetLogs.push({
        ...b,
        amount: safeRound((Number(b.amount) || 0) + added),
        updatedAt: nowIso
      });
      continue;
    }
    if (idSet.has(b.id)) {
      updatedBlockedBetLogs.push({
        ...b,
        status: 'pending',
        forwardedAmount: undefined,
        forwardedSlipId: undefined,
        forwardedSlipNo: undefined,
        forwardedTo: undefined,
        linkedVoucherId: undefined,
        splitFromRecordId: undefined,
        updatedAt: nowIso
      });
      continue;
    }
    updatedBlockedBetLogs.push(b);
  }

  let vouchersModified = false;
  const updatedVouchers = vouchers.map((v) => {
    const deductions = deductionsByVoucherId.get(v.id);
    if (!deductions || deductions.length === 0 || (v as any).deletedAt) return v;

    vouchersModified = true;
    const nextItems = v.items.map((it) => ({ ...it }));
    const removedRecordIds = new Set(deductions.map((d) => d.recordId));

    for (const d of deductions) {
      let rem = d.amount;
      // Pass 1: exact (number, betType) match
      for (const it of nextItems) {
        if (rem <= 0) break;
        if (normalizeBetNumber(it.number, mode) === d.number && normalizeBetType(it.betType) === d.betType && it.amount > 0) {
          const cut = Math.min(rem, it.amount);
          it.amount = safeRound(it.amount - cut);
          rem = safeRound(rem - cut);
        }
      }
      // Pass 2: fallback by number only if needed
      if (rem > 0) {
        for (const it of nextItems) {
          if (rem <= 0) break;
          if (normalizeBetNumber(it.number, mode) === d.number && it.amount > 0) {
            const cut = Math.min(rem, it.amount);
            it.amount = safeRound(it.amount - cut);
            rem = safeRound(rem - cut);
          }
        }
      }
    }

    const filteredItems = nextItems.filter((it) => it.amount > 0);
    if (filteredItems.length === 0) {
      return {
        ...v,
        items: [],
        subtotal: 0,
        discountAmount: 0,
        netPayable: 0,
        status: 'cancelled' as const,
        deletedAt: nowIso,
        deletedReason: 'blocked-bet-restored',
        deletedBy: 'user',
        updatedAt: nowIso
      };
    }

    const gross = safeRound(filteredItems.reduce((s, it) => s + (Number(it.amount) || 0), 0));
    const resolvedComm = resolveCustomerCommissionRate({
      mode,
      roundKey: `${mode}-${v.roundId}`,
      customerName: v.customerName,
      defaultRate: defaultCustomerDiscount,
      globalRates,
      roundRates
    });
    const discountPercent = resolvedComm.isExplicit
      ? resolvedComm.rate
      : (typeof v.discountPercent === 'number' ? v.discountPercent : resolvedComm.rate);
    const discountAmount = computeCommissionAmount(mode, gross, discountPercent);
    const netPayable = Math.max(0, safeRound(gross - discountAmount));
    const remainingSourceIds = Array.isArray(v.sourceBlockedRecordIds)
      ? v.sourceBlockedRecordIds.filter((rid) => !removedRecordIds.has(rid))
      : undefined;

    return {
      ...v,
      items: filteredItems,
      subtotal: gross,
      discountPercent,
      discountAmount,
      netPayable,
      lowerCommissionRate: discountPercent,
      sourceBlockedRecordIds: remainingSourceIds,
      updatedAt: nowIso
    };
  });

  return {
    updatedBlockedBetLogs,
    updatedVouchers,
    vouchersModified
  };
}
