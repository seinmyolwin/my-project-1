/**
 * Reconstructs missing 2D / 3D customer vouchers directly from archived raw texts
 * (`shwe_mingalar_copied_raw_texts`) when ledger voucher storage was cleared or lost
 * while Raw Text Archive clips remained intact.
 */
import { RawBetClip, readAllRawClips } from './rawClipsUtils';
import { parseTwoDBatchInput } from './twoDLotteryUtils';
import { parseQuickBetText } from './lotteryUtils';
import { STORAGE_KEYS, loadStoredData, saveMultipleAtomic } from './storage';
import { createRestorePoint, generateUUID } from './restorePoints';
import { TwoDDrawRound, TwoDVoucher, TwoDVoucherItem, DrawRound, Voucher, VoucherItem } from '../types';
import { resolveCustomerCommissionRate } from './commissionUtils';
import { safeRound } from './moneyUtils';

export interface RecoverableRawClipEntry {
  clip: RawBetClip;
  parsedItemsCount: number;
  parsedTotalAmount: number;
  unparseable: boolean;
}

export interface RecoverableRawClipGroup {
  groupKey: string;
  category: '2d' | '3d';
  date: string;
  roundId: string;
  roundName: string;
  entries: RecoverableRawClipEntry[];
  parseableCount: number;
  unparseableCount: number;
  totalAmount: number;
}

export interface MissingRawClipScanResult {
  groups: RecoverableRawClipGroup[];
  totalMissingClips: number;
  totalParseableClips: number;
  totalAmount: number;
}

const infer2DSession = (clip: RawBetClip): 'morning' | 'evening' => {
  const rid = (clip.roundId || '').toLowerCase();
  const rname = (clip.roundName || '').toLowerCase();
  const t = (clip.time || '').toLowerCase();
  if (rid.includes('morn') || rname.includes('မနက်') || rname.includes('12:01') || t.includes('am')) {
    return 'morning';
  }
  if (rid.includes('eve') || rname.includes('ညနေ') || rname.includes('4:30') || rname.includes('04:30')) {
    return 'evening';
  }
  const dt = new Date(clip.timestamp || Date.now());
  return dt.getHours() < 13 ? 'morning' : 'evening';
};

export function parseClipTo2DItems(rawText: string): TwoDVoucherItem[] {
  if (!rawText || !rawText.trim()) return [];
  const res = parseTwoDBatchInput(rawText);
  const rawItems = Array.isArray(res) ? res : res.items;
  return rawItems
    .filter((it) => it && /^\d{2}$/.test(String(it.number).trim()) && Number(it.amount) > 0)
    .map((it) => ({
      number: String(it.number).trim().padStart(2, '0'),
      amount: Math.round(Number(it.amount)),
      betType: it.betType || 'straight'
    }));
}

export function parseClipTo3DItems(rawText: string): VoucherItem[] {
  if (!rawText || !rawText.trim()) return [];
  const res = parseQuickBetText(rawText);
  return (res.items || [])
    .filter((it) => it && /^\d{3}$/.test(String(it.number).trim()) && Number(it.amount) > 0)
    .map((it) => ({
      number: String(it.number).trim().padStart(3, '0'),
      amount: Math.round(Number(it.amount)),
      betType: it.betType || 'straight'
    }));
}

export function findMissingVouchersFromRawClips(filterCategory?: '2d' | '3d'): MissingRawClipScanResult {
  const allClips = readAllRawClips().filter((c: any) => c && !c.deletedAt) as RawBetClip[];
  const existing2D = loadStoredData<TwoDVoucher[]>(STORAGE_KEYS.VOUCHERS_2D, []).filter(
    (v) => v && !v.deletedAt && v.status !== 'cancelled'
  );
  const existing3D = loadStoredData<Voucher[]>(STORAGE_KEYS.VOUCHERS, []).filter(
    (v) => v && !v.deletedAt && v.status !== 'cancelled'
  );

  const existing2DVoucherNos = new Set(existing2D.map((v) => (v.voucherNo || '').trim().toLowerCase()).filter(Boolean));
  const existing3DVoucherNos = new Set(existing3D.map((v) => (v.voucherNo || '').trim().toLowerCase()).filter(Boolean));
  const existing2DSourceClipIds = new Set(existing2D.map((v) => v.sourceRawClipId).filter((id): id is string => Boolean(id)));
  const existing3DSourceClipIds = new Set(existing3D.map((v) => v.sourceRawClipId).filter((id): id is string => Boolean(id)));

  const groupMap = new Map<string, RecoverableRawClipGroup>();

  for (const clip of allClips) {
    if (clip.category !== '2d' && clip.category !== '3d') continue;
    if (filterCategory && clip.category !== filterCategory) continue;

    if (clip.category === '2d' && existing2DSourceClipIds.has(clip.id)) continue;
    if (clip.category === '3d' && existing3DSourceClipIds.has(clip.id)) continue;

    const vNoNorm = (clip.voucherNumber || '').trim().toLowerCase();
    if (clip.category === '2d' && vNoNorm && existing2DVoucherNos.has(vNoNorm)) continue;
    if (clip.category === '3d' && vNoNorm && existing3DVoucherNos.has(vNoNorm)) continue;

    let parsedItemsCount = 0;
    let parsedTotalAmount = 0;

    if (clip.category === '2d') {
      const items = parseClipTo2DItems(clip.rawText || '');
      parsedItemsCount = items.length;
      parsedTotalAmount = items.reduce((s, it) => s + it.amount, 0);
    } else {
      const items = parseClipTo3DItems(clip.rawText || '');
      parsedItemsCount = items.length;
      parsedTotalAmount = items.reduce((s, it) => s + it.amount, 0);
    }

    const unparseable = parsedItemsCount === 0 || parsedTotalAmount <= 0;
    const gKey = `${clip.category}|${clip.date}|${clip.roundId || clip.roundName}`;

    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        groupKey: gKey,
        category: clip.category,
        date: clip.date || '',
        roundId: clip.roundId || '',
        roundName: clip.roundName || `${clip.date} (${clip.category.toUpperCase()})`,
        entries: [],
        parseableCount: 0,
        unparseableCount: 0,
        totalAmount: 0
      });
    }

    const grp = groupMap.get(gKey)!;
    grp.entries.push({ clip, parsedItemsCount, parsedTotalAmount, unparseable });
    if (unparseable) {
      grp.unparseableCount++;
    } else {
      grp.parseableCount++;
      grp.totalAmount += parsedTotalAmount;
    }
  }

  const groups = Array.from(groupMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  let totalMissingClips = 0;
  let totalParseableClips = 0;
  let totalAmount = 0;
  for (const g of groups) {
    totalMissingClips += g.entries.length;
    totalParseableClips += g.parseableCount;
    totalAmount += g.totalAmount;
  }

  return { groups, totalMissingClips, totalParseableClips, totalAmount };
}

export async function rebuildVouchersFromRawClips(options?: {
  category?: '2d' | '3d';
  groupKey?: string;
}): Promise<{
  success: boolean;
  recovered2D: number;
  recovered3D: number;
  skippedUnparseable: number;
  totalAmount: number;
  message: string;
}> {
  const scan = findMissingVouchersFromRawClips(options?.category);
  const targetGroups = options?.groupKey
    ? scan.groups.filter((g) => g.groupKey === options.groupKey)
    : scan.groups;

  const targetEntries = targetGroups.flatMap((g) => g.entries);
  const parseableEntries = targetEntries.filter((e) => !e.unparseable);
  const skippedUnparseable = targetEntries.length - parseableEntries.length;

  if (parseableEntries.length === 0) {
    return {
      success: false,
      recovered2D: 0,
      recovered3D: 0,
      skippedUnparseable,
      totalAmount: 0,
      message: 'မူရင်းစာသားများမှ ပြန်လည်တည်ဆောက်နိုင်သည့် ဘောင်ချာအသစ် မတွေ့ရှိပါ'
    };
  }

  try {
    await createRestorePoint('before-import', {
      source: 'raw-clip-reconstruction',
      count: parseableEntries.length
    });
  } catch {
    // non-fatal
  }

  const updates: Record<string, any> = {};
  const nowIso = new Date().toISOString();

  const nextRecSeq = (existingList: Array<{ voucherNo?: string }>, prefix: string, extraOffset: number) => {
    let maxSeq = 0;
    for (const item of existingList) {
      const vno = String(item?.voucherNo || '');
      if (vno.startsWith(prefix)) {
        const n = parseInt(vno.slice(prefix.length), 10);
        if (!isNaN(n) && n > maxSeq) maxSeq = n;
      }
    }
    return `${prefix}${String(maxSeq + extraOffset + 1).padStart(4, '0')}`;
  };

  // 2D reconstruction
  const entries2D = parseableEntries.filter((e) => e.clip.category === '2d');
  let recovered2D = 0;
  let amount2D = 0;
  if (entries2D.length > 0) {
    const settings2D = loadStoredData<any>(STORAGE_KEYS.SETTINGS_2D, {});
    const rounds2D = [...loadStoredData<TwoDDrawRound[]>(STORAGE_KEYS.ROUNDS_2D, [])];
    const vouchers2D = [...loadStoredData<TwoDVoucher[]>(STORAGE_KEYS.VOUCHERS_2D, [])];
    const deleted2DRounds = loadStoredData<string[]>('2d_ledger_deleted_rounds_v1', []);
    const restored2DRoundIds = new Set<string>();
    const existingNos = new Set(
      vouchers2D.filter((v) => !v.deletedAt && v.status !== 'cancelled').map((v) => (v.voucherNo || '').trim().toLowerCase())
    );
    const existingClipIds = new Set(
      vouchers2D.filter((v) => !v.deletedAt && v.status !== 'cancelled' && v.sourceRawClipId).map((v) => v.sourceRawClipId!)
    );

    const addedVouchers: TwoDVoucher[] = [];
    for (const { clip } of entries2D) {
      if (existingClipIds.has(clip.id)) continue;
      const vNo = (clip.voucherNumber || '').trim();
      if (vNo && existingNos.has(vNo.toLowerCase())) continue;

      const items = parseClipTo2DItems(clip.rawText || '');
      if (items.length === 0) continue;

      const session = infer2DSession(clip);
      const clipDate = clip.date || new Date(clip.timestamp || Date.now()).toISOString().slice(0, 10);

      // Resolve active round, or untombstone matching tombstoned round in-place (avoid duplicate ID!)
      let round =
        rounds2D.find((r) => !(r as any).deletedAt && r.id === clip.roundId) ||
        rounds2D.find((r) => !(r as any).deletedAt && r.drawDate === clipDate && r.session === session);

      if (!round) {
        const canonicalId =
          clip.roundId && clip.roundId !== 'manual-2d' && !clip.roundId.startsWith('manual')
            ? clip.roundId
            : `round-2d-${clipDate}-${session === 'morning' ? 'morn' : 'eve'}`;

        const tombIdx = rounds2D.findIndex(
          (r) => Boolean((r as any).deletedAt) && (r.id === clip.roundId || r.id === canonicalId)
        );
        if (tombIdx >= 0) {
          const cloned: any = { ...rounds2D[tombIdx] };
          delete cloned.deletedAt;
          delete cloned.deletedReason;
          delete cloned.deletedBy;
          cloned.updatedAt = nowIso;
          rounds2D[tombIdx] = cloned;
          round = cloned;
          restored2DRoundIds.add(cloned.id);
        } else {
          round = {
            id: canonicalId,
            name: clip.roundName || `${clipDate} (${session === 'morning' ? 'မနက် 12:01 PM' : 'ညနေ 04:30 PM'})`,
            drawDate: clipDate,
            session,
            closingTime: session === 'morning' ? '12:00' : '16:25',
            status: 'closed',
            multiplier: settings2D.defaultMultiplier ?? 80,
            commissionRate: settings2D.defaultCommissionRate ?? 0
          };
          rounds2D.unshift(round);
          restored2DRoundIds.add(canonicalId);
        }
      }

      const subtotal = items.reduce((s, it) => s + it.amount, 0);
      const customerName = (clip.customerName || '').trim() || 'အထွေထွေ';
      const resolvedRate = resolveCustomerCommissionRate({
        mode: '2d',
        roundKey: `2d-${round.id}`,
        customerName,
        defaultRate: typeof settings2D.defaultCustomerDiscount === 'number' ? settings2D.defaultCustomerDiscount : 0
      }).rate;
      const discountAmount = resolvedRate > 0 ? safeRound((subtotal * resolvedRate) / 100) : 0;
      const netPayable = Math.max(0, safeRound(subtotal - discountAmount));
      const voucherNo = vNo || nextRecSeq(vouchers2D, 'REC-2D-', addedVouchers.length);
      existingNos.add(voucherNo.toLowerCase());
      existingClipIds.add(clip.id);

      addedVouchers.push({
        id: generateUUID(),
        voucherNo,
        roundId: round.id,
        customerName,
        items,
        subtotal,
        discountPercent: resolvedRate,
        discountAmount,
        netPayable,
        createdAt: new Date(clip.timestamp || Date.now()).toISOString(),
        updatedAt: nowIso,
        sourceRawClipId: clip.id,
        notes: 'Raw Text Archive မှ ပြန်လည်တည်ဆောက်သည်',
        isPaid: true,
        status: 'active',
        lowerCommissionRate: resolvedRate,
        payoutMultiplier: round.multiplier ?? settings2D.defaultMultiplier ?? 80,
        snapshotSource: 'migrated'
      });
      recovered2D++;
      amount2D += subtotal;
    }

    if (addedVouchers.length > 0) {
      updates[STORAGE_KEYS.ROUNDS_2D] = rounds2D;
      updates[STORAGE_KEYS.VOUCHERS_2D] = [...addedVouchers, ...vouchers2D];
      if (restored2DRoundIds.size > 0 && Array.isArray(deleted2DRounds) && deleted2DRounds.length > 0) {
        const filteredDeleted = deleted2DRounds.filter((rid) => !restored2DRoundIds.has(rid));
        if (filteredDeleted.length !== deleted2DRounds.length) {
          updates['2d_ledger_deleted_rounds_v1'] = filteredDeleted;
        }
      }
    }
  }

  // 3D reconstruction
  const entries3D = parseableEntries.filter((e) => e.clip.category === '3d');
  let recovered3D = 0;
  let amount3D = 0;
  if (entries3D.length > 0) {
    const settings3D = loadStoredData<any>(STORAGE_KEYS.SETTINGS, {});
    const rounds3D = [...loadStoredData<DrawRound[]>(STORAGE_KEYS.ROUNDS, [])];
    const vouchers3D = [...loadStoredData<Voucher[]>(STORAGE_KEYS.VOUCHERS, [])];
    const existingNos = new Set(
      vouchers3D.filter((v) => !v.deletedAt && v.status !== 'cancelled').map((v) => (v.voucherNo || '').trim().toLowerCase())
    );
    const existingClipIds = new Set(
      vouchers3D.filter((v) => !v.deletedAt && v.status !== 'cancelled' && v.sourceRawClipId).map((v) => v.sourceRawClipId!)
    );

    const addedVouchers: Voucher[] = [];
    for (const { clip } of entries3D) {
      if (existingClipIds.has(clip.id)) continue;
      const vNo = (clip.voucherNumber || '').trim();
      if (vNo && existingNos.has(vNo.toLowerCase())) continue;

      const items = parseClipTo3DItems(clip.rawText || '');
      if (items.length === 0) continue;

      const clipDate = clip.date || new Date(clip.timestamp || Date.now()).toISOString().slice(0, 10);
      let round =
        rounds3D.find((r) => !(r as any).deletedAt && r.id === clip.roundId) ||
        rounds3D.find((r) => !(r as any).deletedAt && r.drawDate === clipDate);

      if (!round) {
        const canonicalId =
          clip.roundId && clip.roundId !== 'manual-3d' && !clip.roundId.startsWith('manual')
            ? clip.roundId
            : `round-3d-${clipDate}`;

        const tombIdx = rounds3D.findIndex(
          (r) => Boolean((r as any).deletedAt) && (r.id === clip.roundId || r.id === canonicalId)
        );
        if (tombIdx >= 0) {
          const cloned: any = { ...rounds3D[tombIdx] };
          delete cloned.deletedAt;
          delete cloned.deletedReason;
          delete cloned.deletedBy;
          cloned.updatedAt = nowIso;
          rounds3D[tombIdx] = cloned;
          round = cloned;
        } else {
          round = {
            id: canonicalId,
            name: clip.roundName || `${clipDate} (အိုးစည်လေး ပွဲစဉ်)`,
            drawDate: clipDate,
            closingTime: '15:00',
            status: 'closed',
            multiplier: settings3D.defaultMultiplier ?? 600,
            toddMultiplier: settings3D.defaultToddMultiplier ?? 100,
            commissionRate: settings3D.defaultCommissionRate ?? 0
          };
          rounds3D.unshift(round);
        }
      }

      const subtotal = items.reduce((s, it) => s + it.amount, 0);
      const customerName = (clip.customerName || '').trim() || 'အထွေထွေ';
      const resolvedRate = resolveCustomerCommissionRate({
        mode: '3d',
        roundKey: `3d-${round.id}`,
        customerName,
        defaultRate: settings3D.defaultCustomerDiscount ?? 0
      }).rate;
      const discountAmount = resolvedRate > 0 ? safeRound((subtotal * resolvedRate) / 100) : 0;
      const netPayable = Math.max(0, safeRound(subtotal - discountAmount));
      const voucherNo = vNo || nextRecSeq(vouchers3D, 'REC-3D-', addedVouchers.length);
      existingNos.add(voucherNo.toLowerCase());
      existingClipIds.add(clip.id);

      addedVouchers.push({
        id: generateUUID(),
        voucherNo,
        roundId: round.id,
        customerName,
        items,
        subtotal,
        discountPercent: resolvedRate,
        discountAmount,
        netPayable,
        createdAt: new Date(clip.timestamp || Date.now()).toISOString(),
        updatedAt: nowIso,
        sourceRawClipId: clip.id,
        notes: 'Raw Text Archive မှ ပြန်လည်တည်ဆောက်သည်',
        isPaid: true,
        status: 'active',
        lowerCommissionRate: resolvedRate,
        payoutMultiplier: round.multiplier ?? settings3D.defaultMultiplier ?? 600,
        snapshotSource: 'migrated'
      });
      recovered3D++;
      amount3D += subtotal;
    }

    if (addedVouchers.length > 0) {
      updates[STORAGE_KEYS.ROUNDS] = rounds3D;
      updates[STORAGE_KEYS.VOUCHERS] = [...addedVouchers, ...vouchers3D];
    }
  }

  if (Object.keys(updates).length > 0) {
    const saved = saveMultipleAtomic(updates);
    if (!saved) {
      return {
        success: false,
        recovered2D: 0,
        recovered3D: 0,
        skippedUnparseable,
        totalAmount: 0,
        message: 'Storage ပြည့်နေသဖြင့် Raw Text Archive မှ ပြန်လည်တည်ဆောက်မှု မသိမ်းဆည်းနိုင်ပါ'
      };
    }
  }

  const totalRecovered = recovered2D + recovered3D;
  const totalAmount = amount2D + amount3D;
  return {
    success: totalRecovered > 0,
    recovered2D,
    recovered3D,
    skippedUnparseable,
    totalAmount,
    message:
      totalRecovered > 0
        ? `Raw Text Archive မှ ဘောင်ချာ ${totalRecovered} စောင် (${totalAmount.toLocaleString()} Ks) ကို ပြန်လည်တည်ဆောက်ပြီးပါပြီ`
        : 'ပြန်လည်တည်ဆောက်နိုင်သော ဘောင်ချာ မရှိပါ'
  };
}
