/**
 * Backup v2 (sync-capable): full export of every ledger/aux key, UUID merge with
 * tombstones, restore modes (fresh / merge / replace), preview, device sequence check.
 * Passphrase is the owner PIN (6 digits); payload is AES-GCM via cryptoBackup.ts.
 */
import { encryptBackupV2, decryptBackupV2 } from './cryptoBackup';
import { computeSha256Digest } from './tombstoneUtils';
import { createRestorePoint, freeLocalStorageRestoreCachesIfSafe } from './restorePoints';
import { getDeviceShortCode } from './deviceId';

import { isKeyIntentionallyEmpty, saveRawBatchTransactional } from './storage';

export const EXPORT_SEQUENCE_KEY = 'export_sequence_v1';
export const lastImportedKey = (shortCode: string) => `last_imported_sequence_${shortCode}`;

const INTENTIONAL_EMPTY_META_KEY = 'shwe_storage_intentional_empty_v1';
const DELETED_2D_ROUNDS_KEY = '2d_ledger_deleted_rounds_v1';
const MASTER_AGENTS_KEY = 'shwe_master_agents_list';

/** Every key that carries business, audit, counter, or empty-marker state. Telegram config and security keys are excluded. */
export const V2_ENTITY_KEYS: string[] = [
  '3d_ledger_rounds_v1', '3d_ledger_vouchers_v1', '3d_ledger_limits_v1', '3d_ledger_blocked_v1',
  '3d_ledger_forward_slips_v1', '3d_ledger_settings_v1', '3d_ledger_active_round_id_v1',
  '2d_ledger_rounds_v1', '2d_ledger_vouchers_v1', '2d_ledger_limits_v1', '2d_ledger_blocked_v1',
  '2d_ledger_forward_slips_v1', '2d_ledger_settings_v1', '2d_ledger_active_round_id_v1',
  DELETED_2D_ROUNDS_KEY,
  'football_ledger_matches_v1', 'football_ledger_slips_v1', 'football_ledger_forward_slips_v1',
  'football_ledger_settings_v1', 'football_ledger_active_date_v1', 'football_ledger_leagues_v1',
  'period_closings_v1',
  'shwe_period_reopen_audit_log',
  'master_bookie_dealer_mode_v1',
  'voucher_counter_v1', 'voucher_counter_2d_v1', 'voucher_counter_fb_v1',
  'forward_counter_v1', 'forward_counter_2d_v1', 'forward_counter_fb_v1',
  MASTER_AGENTS_KEY, 'shwe_customer_commissions_v1',
  'shwe_customer_commission_rates', 'shwe_customer_commission_rates_v2', 'shwe_round_customer_commissions_v1',
  'shwe_upline_commission_rates', 'shwe_upline_commission_rates_v2', 'shwe_round_upline_commissions_v1',
  'shwe_mingalar_copied_raw_texts', 'bookie_custom_command_rules_v2',
  'id_migration_map_v1',
  INTENTIONAL_EMPTY_META_KEY,
];

/** Arrays whose records carry `id` and optional `updatedAt`/`deletedAt`. */
const RECORD_ARRAY_KEYS = new Set<string>([
  '3d_ledger_rounds_v1', '3d_ledger_vouchers_v1', '3d_ledger_forward_slips_v1',
  '2d_ledger_rounds_v1', '2d_ledger_vouchers_v1', '2d_ledger_forward_slips_v1',
  'football_ledger_matches_v1', 'football_ledger_slips_v1', 'football_ledger_forward_slips_v1',
  'football_ledger_leagues_v1', 'period_closings_v1', 'shwe_period_reopen_audit_log',
  'shwe_mingalar_copied_raw_texts',
]);

/** String arrays without object `id`s (merged by unique string set union). */
const STRING_ARRAY_KEYS = new Set<string>([DELETED_2D_ROUNDS_KEY]);

const COUNTER_KEYS = new Set<string>([
  'voucher_counter_v1', 'voucher_counter_2d_v1', 'voucher_counter_fb_v1',
  'forward_counter_v1', 'forward_counter_2d_v1', 'forward_counter_fb_v1',
]);

const FLAT_RATE_MAP_KEYS = new Set<string>([
  'shwe_customer_commissions_v1', 'shwe_customer_commission_rates', 'shwe_upline_commission_rates',
]);

const SCOPED_RATE_MAP_KEYS = new Set<string>([
  'shwe_customer_commission_rates_v2', 'shwe_upline_commission_rates_v2',
]);

const ROUND_RATE_MAP_KEYS = new Set<string>([
  'shwe_round_customer_commissions_v1', 'shwe_round_upline_commissions_v1',
]);

const NON_LEDGER_CHECK_KEYS = new Set<string>([
  'shwe_period_reopen_audit_log',
  'master_bookie_dealer_mode_v1',
  'voucher_counter_v1', 'voucher_counter_2d_v1', 'voucher_counter_fb_v1',
  'forward_counter_v1', 'forward_counter_2d_v1', 'forward_counter_fb_v1',
  'bookie_custom_command_rules_v2',
  'id_migration_map_v1',
  INTENTIONAL_EMPTY_META_KEY,
]);

const LEDGER_KEYS = V2_ENTITY_KEYS.filter(
  k => !k.startsWith('shwe_') && !NON_LEDGER_CHECK_KEYS.has(k)
);

/** Remove customer phone numbers and bot tokens from a stored raw value. */
export function scrubRaw(raw: string): string {
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { return raw; }
  const clean = (v: any): any => {
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') {
      const o: any = {};
      for (const k of Object.keys(v)) {
        if (k === 'customerPhone' || k === 'botToken') continue;
        o[k] = clean(v[k]);
      }
      return o;
    }
    return v;
  };
  return JSON.stringify(clean(parsed));
}

const readRaw = (k: string): string | null => {
  try { return localStorage.getItem(k); } catch { return null; }
};

/** Reads primary key with `_backup` fallback while respecting `shwe_storage_intentional_empty_v1`. */
const readWithBackupFallback = (k: string): string | null => {
  const primary = readRaw(k);
  if (primary !== null) {
    if (primary.trim() === '[]' && !isKeyIntentionallyEmpty(k)) {
      const backup = readRaw(`${k}_backup`);
      if (backup) {
        try {
          const parsedBackup = JSON.parse(backup);
          if (Array.isArray(parsedBackup) && parsedBackup.length > 0) return backup;
        } catch { /* ignore */ }
      }
    }
    return primary;
  }
  if (isKeyIntentionallyEmpty(k)) return null;
  return readRaw(`${k}_backup`);
};

export function buildEntities(): Record<string, string> {
  const entities: Record<string, string> = {};
  for (const k of V2_ENTITY_KEYS) {
    const raw = readWithBackupFallback(k);
    if (raw !== null) entities[k] = scrubRaw(raw);
  }
  return entities;
}

function countRecords(entities: Record<string, string>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const k of Object.keys(entities)) {
    try {
      const v = JSON.parse(entities[k]);
      counts[k] = Array.isArray(v) ? v.length : 1;
    } catch { counts[k] = 1; }
  }
  return counts;
}

function nextExportSequence(): number {
  const n = Number(readRaw(EXPORT_SEQUENCE_KEY) || '0') + 1;
  localStorage.setItem(EXPORT_SEQUENCE_KEY, String(n));
  return n;
}

/** Full v2 payload string (SMG2::…) ready to be armored. Increments the export sequence. */
export async function exportPayloadV2Full(passphrase: string): Promise<{ encrypted: string; checksum: string }> {
  const entities = buildEntities();
  const shortCode = getDeviceShortCode();
  const exportSequence = nextExportSequence();
  const entitiesJson = JSON.stringify(entities);
  const manifest = {
    schemaVersion: 2,
    appVersion: '3.0',
    deviceShortCode: shortCode,
    exportSequence,
    exportedAt: new Date().toISOString(),
    counts: countRecords(entities),
    totalsHash: await computeSha256Digest(entitiesJson),
  };
  const plaintext = JSON.stringify({ manifest, entities });
  const encrypted = await encryptBackupV2(plaintext, passphrase || 'NO_PIN');
  return { encrypted, checksum: checksumOf(plaintext) };
}

/** Same checksum function the armored reader uses, applied to the v2 plaintext. */
export function checksumOf(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

export function parseV2Plaintext(json: string): { manifest: any; entities: Record<string, string>; rawEntities?: any } {
  const obj = JSON.parse(json);
  if (!obj || typeof obj !== 'object') {
    throw new Error('Backup v2 schema မှားယွင်းနေပါသည်');
  }

  // Format A: Standard V2 ({ manifest, entities })
  if (obj.manifest && typeof obj.manifest === 'object' && obj.entities && typeof obj.entities === 'object') {
    const schemaVer = obj.manifest.schemaVersion;
    if (schemaVer !== undefined && schemaVer !== 2 && schemaVer !== 1 && schemaVer !== '2' && schemaVer !== '2.0') {
      throw new Error('Backup v2 schema မှားယွင်းနေပါသည်');
    }
    const normalizedEntities: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj.entities)) {
      if (v === undefined || v === null) continue;
      normalizedEntities[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    return { manifest: obj.manifest, entities: normalizedEntities, rawEntities: obj.entities };
  }

  // Format B: Legacy backupV2.ts ({ schemaVersion: 2, entities: { rounds, vouchers, ... }, periods?, totalsHash? })
  if (obj.schemaVersion === 2 && obj.entities && typeof obj.entities === 'object') {
    const mappedEntities: Record<string, string> = {};
    const ent = obj.entities as Record<string, any>;
    const legacyKeyMap: Record<string, string> = {
      rounds: '3d_ledger_rounds_v1',
      vouchers: '3d_ledger_vouchers_v1',
      forwardSlips: '3d_ledger_forward_slips_v1',
      limits: '3d_ledger_limits_v1',
      blocked: '3d_ledger_blocked_v1',
      settings: '3d_ledger_settings_v1'
    };
    for (const [k, v] of Object.entries(ent)) {
      if (v === undefined || v === null) continue;
      const targetKey = legacyKeyMap[k] || k;
      mappedEntities[targetKey] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    if (Array.isArray(obj.periods)) {
      mappedEntities['period_closings_v1'] = JSON.stringify(obj.periods);
    }
    const manifest = {
      schemaVersion: 2,
      appVersion: obj.appVersion || '3.0',
      deviceShortCode: obj.deviceShortCode || 'LEGACY',
      exportSequence: obj.exportSequence || 0,
      exportedAt: obj.exportedAt || new Date().toISOString(),
      totalsHash: obj.totalsHash
    };
    return { manifest, entities: mappedEntities, rawEntities: obj.entities };
  }

  throw new Error('Backup v2 schema မှားယွင်းနေပါသည်');
}

// ---------- restore ----------

type Rec = { id: string; updatedAt?: string; deletedAt?: string | null; status?: string; [k: string]: any };

const parseArr = (raw: string | null | undefined): Rec[] => {
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
};

const parseStringArr = (raw: string | null | undefined): string[] => {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
};

const parseObjectSafe = (raw: string | null | undefined): Record<string, any> => {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

const mergeStringSet = (local: string[], incoming: string[]) => {
  const seen = new Set(local);
  let added = 0;
  let same = 0;
  for (const s of incoming) {
    if (seen.has(s)) same++;
    else { seen.add(s); added++; }
  }
  return { merged: Array.from(seen), added, same };
};

const mergeMasterAgents = (localRaw: string | null, incomingRaw: string) => {
  const local = parseArr(localRaw) as any[];
  const incoming = parseArr(incomingRaw) as any[];
  const byName = new Map<string, any>();
  const keyOf = (a: any) => String(a?.name || '').trim().toLowerCase() || String(a?.id || '');

  for (const a of local) {
    if (!a) continue;
    const k = keyOf(a);
    if (k) byName.set(k, a);
  }
  for (const b of incoming) {
    if (!b) continue;
    const k = keyOf(b);
    if (!k) continue;
    const l = byName.get(k);
    if (!l) {
      byName.set(k, b);
    } else {
      const mergedRates = {
        ...(b.commissionRatesByMode && typeof b.commissionRatesByMode === 'object' ? b.commissionRatesByMode : {}),
        ...(l.commissionRatesByMode && typeof l.commissionRatesByMode === 'object' ? l.commissionRatesByMode : {}),
      };
      byName.set(k, {
        ...b,
        ...l,
        ...(Object.keys(mergedRates).length > 0 ? { commissionRatesByMode: mergedRates } : {}),
      });
    }
  }
  return JSON.stringify(Array.from(byName.values()));
};

const mergeFlatMap = (localRaw: string | null, incomingRaw: string) => {
  const local = parseObjectSafe(localRaw);
  const incoming = parseObjectSafe(incomingRaw);
  return JSON.stringify({ ...incoming, ...local });
};

const mergeNestedMap = (localRaw: string | null, incomingRaw: string) => {
  const local = parseObjectSafe(localRaw);
  const incoming = parseObjectSafe(incomingRaw);
  const merged: Record<string, any> = { ...incoming };
  for (const k of Object.keys(local)) {
    if (local[k] && typeof local[k] === 'object' && !Array.isArray(local[k]) && merged[k] && typeof merged[k] === 'object') {
      merged[k] = { ...merged[k], ...local[k] };
    } else {
      merged[k] = local[k];
    }
  }
  return JSON.stringify(merged);
};

const ts = (r: Rec): number => {
  const candidates = [
    r.updatedAt,
    r.lastEditedAt,
    r.settledAt,
    r.firstSettledAt,
    r.deletedAt,
    r.createdAt
  ];
  let best = 0;
  for (const c of candidates) {
    if (!c) continue;
    const parsed = Date.parse(c);
    if (Number.isFinite(parsed) && parsed > best) best = parsed;
  }
  return best;
};

const isClosedRecord = (r: Rec) => r.status === 'settled' || r.status === 'closed';

const collectLinkedRoundIds = (vouchersRaw: string | null | undefined, forwardsRaw: string | null | undefined): Set<string> => {
  const linked = new Set<string>();
  for (const v of parseArr(vouchersRaw)) {
    if (v && v.roundId && !v.deletedAt && v.status !== 'cancelled') {
      linked.add(String(v.roundId));
    }
  }
  for (const f of parseArr(forwardsRaw)) {
    if (f && f.roundId && !f.deletedAt) {
      linked.add(String(f.roundId));
    }
  }
  return linked;
};

const isAutoShellRound = (r: Rec, linkedRoundIds?: Set<string>): boolean => {
  if (!r || !r.id) return false;
  if (r.deletedAt) return false;
  if (r.winningNumber && String(r.winningNumber).trim() !== '') return false;
  if (r.settledAt || r.firstSettledAt || r.lastEditedAt || r.updatedAt || r.reopenedForEdit) return false;
  if (r.status === 'settled') return false;
  if (!/^round-(?:2d|3d)-/i.test(String(r.id))) return false;
  if (linkedRoundIds && linkedRoundIds.has(String(r.id))) return false;
  return true;
};

export interface MergeRecordsOptions {
  isRoundArray?: boolean;
  localLinkedRoundIds?: Set<string>;
  incomingLinkedRoundIds?: Set<string>;
}

/** Merge two record lists by id. Tombstones propagate when they are not older than the other side. */
export function mergeRecords(local: Rec[], incoming: Rec[], options?: MergeRecordsOptions) {
  const map = new Map<string, Rec>();
  const stats = { added: 0, same: 0, updated: 0, protected: 0, tombstoned: 0 };
  for (const r of local) if (r && r.id) map.set(r.id, r);
  for (const b of incoming) {
    if (!b || !b.id) continue;
    const l = map.get(b.id);
    if (!l) { map.set(b.id, b); stats.added++; continue; }
    if (JSON.stringify(l) === JSON.stringify(b)) { stats.same++; continue; }

    const lShell = options?.isRoundArray ? isAutoShellRound(l, options.localLinkedRoundIds) : false;
    const bShell = options?.isRoundArray ? isAutoShellRound(b, options.incomingLinkedRoundIds) : false;

    if (l.deletedAt || b.deletedAt) {
      if (lShell && b.deletedAt) {
        map.set(b.id, b);
        stats.tombstoned++;
        continue;
      }
      const winner = ts(b) >= ts(l) ? b : l;
      map.set(b.id, winner);
      if (winner.deletedAt) stats.tombstoned++; else stats.updated++;
      continue;
    }

    // Never allow an unplayed startup auto-generated shell to block or overwrite real round state
    if (lShell && !bShell) {
      map.set(b.id, b);
      stats.updated++;
      continue;
    }
    if (bShell && !lShell) {
      stats.protected++;
      continue;
    }

    const tb = ts(b);
    const tl = ts(l);

    if (isClosedRecord(l) && !isClosedRecord(b)) {
      if (b.reopenedForEdit && tb > tl) {
        map.set(b.id, b);
        stats.updated++;
      } else {
        stats.protected++;
      }
      continue;
    }

    if (isClosedRecord(b) && !isClosedRecord(l)) {
      if (tb >= tl || (Boolean(b.winningNumber) && !l.winningNumber && !l.reopenedForEdit)) {
        map.set(b.id, b);
        stats.updated++;
      } else {
        stats.protected++;
      }
      continue;
    }

    if (tb > tl) {
      map.set(b.id, b);
      stats.updated++;
    } else if (tb === tl) {
      const bHasWin = Boolean(b.winningNumber && String(b.winningNumber).trim() !== '');
      const lHasWin = Boolean(l.winningNumber && String(l.winningNumber).trim() !== '');
      if (options?.isRoundArray && ((bHasWin && !lHasWin) || (b.status === 'settled' && l.status !== 'settled'))) {
        map.set(b.id, b);
        stats.updated++;
      } else {
        stats.protected++;
      }
    } else {
      stats.protected++;
    }
  }
  return { merged: Array.from(map.values()), stats };
}

export interface RestorePreview { added: number; same: number; updated: number; protectedCount: number; tombstones: number; ledgerNotEmpty: boolean }

const DATA_ACTIVITY_ARRAY_KEYS = [
  '2d_ledger_vouchers_v1', '2d_ledger_forward_slips_v1',
  '3d_ledger_vouchers_v1', '3d_ledger_forward_slips_v1',
  'football_ledger_slips_v1', 'football_ledger_forward_slips_v1',
  'football_ledger_matches_v1', 'period_closings_v1',
  DELETED_2D_ROUNDS_KEY,
];

const DATA_ACTIVITY_MAP_KEYS = [
  '2d_ledger_limits_v1', '2d_ledger_blocked_v1',
  '3d_ledger_limits_v1', '3d_ledger_blocked_v1',
];

function getRoundMergeOptions(k: string, entities: Record<string, string>): MergeRecordsOptions | undefined {
  if (k === '2d_ledger_rounds_v1') {
    return {
      isRoundArray: true,
      localLinkedRoundIds: collectLinkedRoundIds(
        readWithBackupFallback('2d_ledger_vouchers_v1'),
        readWithBackupFallback('2d_ledger_forward_slips_v1')
      ),
      incomingLinkedRoundIds: collectLinkedRoundIds(
        entities['2d_ledger_vouchers_v1'],
        entities['2d_ledger_forward_slips_v1']
      )
    };
  }
  if (k === '3d_ledger_rounds_v1') {
    return {
      isRoundArray: true,
      localLinkedRoundIds: collectLinkedRoundIds(
        readWithBackupFallback('3d_ledger_vouchers_v1'),
        readWithBackupFallback('3d_ledger_forward_slips_v1')
      ),
      incomingLinkedRoundIds: collectLinkedRoundIds(
        entities['3d_ledger_vouchers_v1'],
        entities['3d_ledger_forward_slips_v1']
      )
    };
  }
  return undefined;
}

function hasMeaningfulLocalLedgerData(): boolean {
  for (const k of DATA_ACTIVITY_ARRAY_KEYS) {
    if (k === DELETED_2D_ROUNDS_KEY) {
      if (parseStringArr(readWithBackupFallback(k)).length > 0) return true;
      continue;
    }
    if (parseArr(readWithBackupFallback(k)).length > 0) return true;
  }
  for (const k of DATA_ACTIVITY_MAP_KEYS) {
    const obj = parseObjectSafe(readWithBackupFallback(k));
    if (Object.keys(obj).length > 0) return true;
  }
  const linked2D = collectLinkedRoundIds(
    readWithBackupFallback('2d_ledger_vouchers_v1'),
    readWithBackupFallback('2d_ledger_forward_slips_v1')
  );
  if (parseArr(readWithBackupFallback('2d_ledger_rounds_v1')).some(r => !isAutoShellRound(r, linked2D))) {
    return true;
  }
  const linked3D = collectLinkedRoundIds(
    readWithBackupFallback('3d_ledger_vouchers_v1'),
    readWithBackupFallback('3d_ledger_forward_slips_v1')
  );
  if (parseArr(readWithBackupFallback('3d_ledger_rounds_v1')).some(r => !isAutoShellRound(r, linked3D))) {
    return true;
  }
  return false;
}

export function previewRestore(entities: Record<string, string>): RestorePreview {
  const p: RestorePreview = { added: 0, same: 0, updated: 0, protectedCount: 0, tombstones: 0, ledgerNotEmpty: false };
  p.ledgerNotEmpty = hasMeaningfulLocalLedgerData();
  for (const k of Object.keys(entities)) {
    if (RECORD_ARRAY_KEYS.has(k)) {
      const mergeOpts = getRoundMergeOptions(k, entities);
      const { stats } = mergeRecords(parseArr(readWithBackupFallback(k)), parseArr(entities[k]), mergeOpts);
      p.added += stats.added; p.same += stats.same; p.updated += stats.updated;
      p.protectedCount += stats.protected; p.tombstones += stats.tombstoned;
    } else if (STRING_ARRAY_KEYS.has(k)) {
      const { added, same } = mergeStringSet(parseStringArr(readWithBackupFallback(k)), parseStringArr(entities[k]));
      p.added += added; p.same += same;
    }
  }
  return p;
}

export type RestoreMode = 'fresh' | 'merge' | 'replace';

import { summarizeKeysMap, type SnapshotDataSummary } from './restorePoints';

export function applyRestore(entities: Record<string, string>, mode: RestoreMode): number {
  const rawUpdates: Record<string, string> = {};

  for (const k of Object.keys(entities)) {
    const incomingVal = entities[k];
    if (typeof incomingVal !== 'string') continue;

    if (mode !== 'merge') {
      rawUpdates[k] = incomingVal;
      continue;
    }

    const localRaw = readWithBackupFallback(k);
    if (RECORD_ARRAY_KEYS.has(k)) {
      const mergeOpts = getRoundMergeOptions(k, entities);
      const { merged } = mergeRecords(parseArr(localRaw), parseArr(incomingVal), mergeOpts);
      rawUpdates[k] = JSON.stringify(merged);
    } else if (STRING_ARRAY_KEYS.has(k)) {
      const { merged } = mergeStringSet(parseStringArr(localRaw), parseStringArr(incomingVal));
      rawUpdates[k] = JSON.stringify(merged);
    } else if (COUNTER_KEYS.has(k)) {
      const localNum = Number(localRaw || '0') || 0;
      const incomingNum = Number(incomingVal || '0') || 0;
      rawUpdates[k] = String(Math.max(localNum, incomingNum));
    } else if (k === MASTER_AGENTS_KEY) {
      rawUpdates[k] = localRaw !== null ? mergeMasterAgents(localRaw, incomingVal) : incomingVal;
    } else if (FLAT_RATE_MAP_KEYS.has(k)) {
      rawUpdates[k] = localRaw !== null ? mergeFlatMap(localRaw, incomingVal) : incomingVal;
    } else if (SCOPED_RATE_MAP_KEYS.has(k) || ROUND_RATE_MAP_KEYS.has(k)) {
      rawUpdates[k] = localRaw !== null ? mergeNestedMap(localRaw, incomingVal) : incomingVal;
    } else if (k === INTENTIONAL_EMPTY_META_KEY) {
      // Handled after all merged arrays are computed
      continue;
    } else if (localRaw !== null) {
      continue; // settings/limits/blocked/active ids/rules: keep local values in merge mode
    } else {
      rawUpdates[k] = incomingVal;
    }
  }

  // Reconcile 2d_ledger_deleted_rounds_v1 in merge mode: if an active (non-deleted) 2D round exists in the
  // final merged 2d_ledger_rounds_v1, never let a stale entry in 2d_ledger_deleted_rounds_v1 hide it on reload.
  if (mode === 'merge' && rawUpdates['2d_ledger_rounds_v1']) {
    const activeMerged2DRoundIds = new Set(
      parseArr(rawUpdates['2d_ledger_rounds_v1'])
        .filter((r) => r && r.id && !r.deletedAt)
        .map((r) => String(r.id))
    );
    if (activeMerged2DRoundIds.size > 0) {
      const existingDeletedRaw = rawUpdates[DELETED_2D_ROUNDS_KEY] ?? readWithBackupFallback(DELETED_2D_ROUNDS_KEY);
      if (existingDeletedRaw !== null) {
        const currentDeleted = parseStringArr(existingDeletedRaw);
        const reconciledDeleted = currentDeleted.filter((id) => !activeMerged2DRoundIds.has(id));
        if (reconciledDeleted.length !== currentDeleted.length || DELETED_2D_ROUNDS_KEY in rawUpdates) {
          rawUpdates[DELETED_2D_ROUNDS_KEY] = JSON.stringify(reconciledDeleted);
        }
      }
    }
  }

  // Reconcile shwe_storage_intentional_empty_v1 cleanly in merge mode
  if (mode === 'merge' && INTENTIONAL_EMPTY_META_KEY in entities) {
    const localMeta = parseObjectSafe(readRaw(INTENTIONAL_EMPTY_META_KEY));
    const incomingMeta = parseObjectSafe(entities[INTENTIONAL_EMPTY_META_KEY]);
    const combinedMeta: Record<string, any> = { ...incomingMeta, ...localMeta };
    for (const targetKey of Object.keys(combinedMeta)) {
      const effectiveRaw = rawUpdates[targetKey] ?? readRaw(targetKey);
      if (effectiveRaw !== null) {
        try {
          const parsed = JSON.parse(effectiveRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            delete combinedMeta[targetKey];
          }
        } catch {
          // leave non-JSON untouched
        }
      }
    }
    rawUpdates[INTENTIONAL_EMPTY_META_KEY] = JSON.stringify(combinedMeta);
  }

  const keysToRemove =
    mode === 'replace'
      ? V2_ENTITY_KEYS.filter((k) => !(k in entities))
      : [];

  const written = Object.keys(rawUpdates).length;
  let ok = saveRawBatchTransactional(rawUpdates, { keysToRemove });
  if (!ok) {
    // Large-payload 5 MB quota resilience: if total payload exceeds 50 KB and double-writing _backup mirrors
    // overflowed browser localStorage quota, drop _backup mirrors cleanly and write primary keys atomically.
    const totalBytes = Object.entries(rawUpdates).reduce((sum, [k, v]) => sum + k.length + v.length, 0);
    if (totalBytes > 50_000) {
      ok = saveRawBatchTransactional(rawUpdates, {
        keysToRemove,
        skipBackupMirror: true,
        extraBackupMirrorsToClear: V2_ENTITY_KEYS
      });
    }
  }
  if (!ok) {
    throw new Error('Backup V2 ဒေတာများကို Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ (Storage ပြည့်နေနိုင်သည်)');
  }
  return written;
}

export interface BackupV2Inspection {
  ok: boolean;
  errorMessage?: string;
  manifest?: any;
  entities?: Record<string, string>;
  preview?: RestorePreview;
  counts?: SnapshotDataSummary;
  isOlderSequence?: boolean;
  lastImportedSequence?: number;
}

async function verifyV2TotalsHash(manifest: any, entities: Record<string, string>, rawEntities?: any): Promise<boolean> {
  if (!manifest?.totalsHash) return true;
  const hashDefault = await computeSha256Digest(JSON.stringify(entities));
  if (!hashDefault) return true; // WebCrypto unavailable in current context
  if (hashDefault === manifest.totalsHash) return true;

  const sortedEntitiesStr = JSON.stringify(entities, Object.keys(entities).sort());
  const hashSorted = await computeSha256Digest(sortedEntitiesStr);
  if (hashSorted === manifest.totalsHash) return true;

  if (rawEntities && typeof rawEntities === 'object') {
    const rawDefault = await computeSha256Digest(JSON.stringify(rawEntities));
    const rawSorted = await computeSha256Digest(JSON.stringify(rawEntities, Object.keys(rawEntities).sort()));
    if (rawDefault === manifest.totalsHash || rawSorted === manifest.totalsHash) return true;
  }
  return false;
}

export async function inspectBackupV2(json: string): Promise<BackupV2Inspection> {
  const { manifest, entities, rawEntities } = parseV2Plaintext(json);
  const hashOk = await verifyV2TotalsHash(manifest, entities, rawEntities);
  if (!hashOk) {
    return { ok: false, errorMessage: 'Backup ဒေတာ hash မကိုက်ညီပါ (ဖိုင် ပြင်ထားနိုင်သည်)' };
  }
  const shortCode = String(manifest.deviceShortCode || 'UNKNOWN');
  const last = Number(readRaw(lastImportedKey(shortCode)) || '0');
  const preview = previewRestore(entities);
  const counts = summarizeKeysMap(entities);
  return {
    ok: true,
    manifest,
    entities,
    preview,
    counts,
    isOlderSequence: Number(manifest.exportSequence) < last,
    lastImportedSequence: last
  };
}

export async function executeRestoreV2(
  json: string,
  mode: RestoreMode
): Promise<{ success: boolean; message: string }> {
  try {
    const { manifest, entities, rawEntities } = parseV2Plaintext(json);
    const hashOk = await verifyV2TotalsHash(manifest, entities, rawEntities);
    if (!hashOk) {
      return { success: false, message: 'Backup ဒေတာ hash မကိုက်ညီပါ (ဖိုင် ပြင်ထားနိုင်သည်)' };
    }
    const shortCode = String(manifest.deviceShortCode || 'UNKNOWN');
    const last = Number(readRaw(lastImportedKey(shortCode)) || '0');
    try {
      await createRestorePoint('before-import', { source: 'backup-v2', mode });
    } catch (rpErr) {
      console.warn('[BackupV2] Could not create before-import restore point:', rpErr);
    }

    // For multi-MB backups, evacuate redundant restore_points_v1 / pre_restore_snapshot_* from localStorage
    // (already persisted & verified in IndexedDB) before applying the restore batch.
    const approxBytes = Object.entries(entities).reduce((sum, [k, v]) => sum + k.length + (typeof v === 'string' ? v.length : 0), 0);
    if (approxBytes > 50_000) {
      await freeLocalStorageRestoreCachesIfSafe();
    }

    const written = applyRestore(entities, mode);
    try {
      localStorage.setItem(lastImportedKey(shortCode), String(Math.max(last, Number(manifest.exportSequence) || 0)));
    } catch {
      // sequence tracking non-fatal if main entity restore already succeeded
    }
    return { success: true, message: `Backup v2 (${mode}) ပြန်သွင်းပြီးပါပြီ — ${written} ခု` };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Backup v2 ပြန်သွင်းရာတွင် အမှားဖြစ်ပေါ်နေပါသည်' };
  }
}

/** Full restore flow with owner confirmations. Returns a human message. */
export async function restoreV2Flow(json: string, _passphrase: string): Promise<{ success: boolean; message: string }> {
  const inspected = await inspectBackupV2(json);
  if (!inspected.ok || !inspected.manifest || !inspected.preview || !inspected.entities) {
    return { success: false, message: inspected.errorMessage || 'Backup v2 ဖိုင် မှားယွင်းနေပါသည်' };
  }
  const { manifest, preview: pv, isOlderSequence, lastImportedSequence } = inspected;
  if (typeof window !== 'undefined' && isOlderSequence) {
    const ok = window.confirm(`ဤဖိုင်သည် ဟောင်းသော backup ဖြစ်နိုင်ပါသည် (sequence ${manifest.exportSequence} < ${lastImportedSequence})။ ဆက်လုပ်မလား?`);
    if (!ok) return { success: false, message: 'ဖျက်သိမ်းလိုက်ပါသည်' };
  }

  const summary = `ဝင်မယ်: ${pv.added} | ထပ်ပြီးသား: ${pv.same} | ပြင်မယ်: ${pv.updated} | ပိတ်ပြီးသား ကာလ (မထိ): ${pv.protectedCount} | ဖျက်ထားသော မှတ်တမ်း: ${pv.tombstones}`;

  let mode: RestoreMode;
  if (!pv.ledgerNotEmpty) {
    mode = 'fresh';
    if (!window.confirm(`ဒေတာသစ် (အလွတ်) ထဲသို့ သွင်းမည်။\n${summary}\nဆက်မလား?`)) return { success: false, message: 'ပယ်ဖျက်ပါသည်' };
  } else if (window.confirm(`ရှိပြီးသား ဒေတာနှင့် ပေါင်းစည်းမည် (OK) — Cancel ဖြင့် အစားထိုးမုဒ် ရွေးနိုင်\n${summary}`)) {
    mode = 'merge';
  } else if (window.confirm('လက်ရှိ ဒေတာ အားလုံးကို backup ဖြင့် အစားထိုးမည်။ သေချာပါသလား?')) {
    mode = 'replace';
  } else {
    return { success: false, message: 'ပယ်ဖျက်ပါသည်' };
  }

  return executeRestoreV2(json, mode);
}

// ---------- B2: auto-backup at period close ----------

export const AUTO_DONE_PREFIX = 'auto_backup_done_v1_';

/** Monday (local, 00:00) of the week containing `d`, as YYYY-MM-DD. */
export function weekKeyOf(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7; // Mon=0
  x.setDate(x.getDate() - day);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export interface DuePeriod { game: '2D' | 'FB' | '3D'; periodKey: string; flag: string }

/**
 * Pure: which periods are due for an automatic backup at `now`.
 *  - 2D: week closes Friday 16:25 (local)
 *  - Football: week closes Sunday 23:00 (local)
 *  - 3D: each round whose status is no longer 'open' (closed/settled)
 */
export function computeDuePeriods(now: Date, rounds3d: Array<{ id: string; status?: string; drawDate?: string }>, doneFlags: Set<string>): DuePeriod[] {
  const out: DuePeriod[] = [];
  const wk = weekKeyOf(now);
  const day = now.getDay(); // 0 Sun .. 5 Fri
  const mins = now.getHours() * 60 + now.getMinutes();
  const isAfterFri = (day === 5 && mins >= 16 * 60 + 25) || day === 6 || day === 0;
  if (isAfterFri) {
    const flag2d = `${AUTO_DONE_PREFIX}2D_${wk}`;
    if (!doneFlags.has(flag2d)) out.push({ game: '2D', periodKey: wk, flag: flag2d });
  }
  const isAfterSun = day === 0 && mins >= 23 * 60;
  if (isAfterSun) {
    const flagFb = `${AUTO_DONE_PREFIX}FB_${wk}`;
    if (!doneFlags.has(flagFb)) out.push({ game: 'FB', periodKey: wk, flag: flagFb });
  }
  for (const r of rounds3d) {
    if (!r || !r.id || r.status === 'open' || !r.status) continue;
    const flag3 = `${AUTO_DONE_PREFIX}3D_${r.id}`;
    if (!doneFlags.has(flag3)) out.push({ game: '3D', periodKey: `${r.drawDate || 'nodate'}_${r.id}`, flag: flag3 });
  }
  return out;
}

const DIR_DB = 'shwe_backup_settings';
const openDb = (): Promise<IDBDatabase | null> => new Promise(resolve => {
  try {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DIR_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  } catch { resolve(null); }
});

export async function storeAutoBackupFolder(handle: any): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise(resolve => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'auto_dir');
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

export async function getAutoBackupFolder(): Promise<any | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    const tx = db.transaction('handles', 'readonly');
    const req = tx.objectStore('handles').get('auto_dir');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

/** Run once per tick: create due auto backups (restore point always; file when a folder was granted). */
export async function runAutoBackupIfDue(pin: string, exportArmored: (pin: string) => Promise<string>): Promise<number> {
  if (typeof localStorage === 'undefined') return 0;
  const flags = new Set<string>();
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(AUTO_DONE_PREFIX)) flags.add(k);
  }
  const rounds = parseArr(readRaw('3d_ledger_rounds_v1')) as any[];
  const due = computeDuePeriods(new Date(), rounds, flags);
  if (due.length === 0) return 0;

  let folder: any = null;
  try { folder = await getAutoBackupFolder(); } catch { folder = null; }
  const shortCode = getDeviceShortCode();
  let done = 0;
  for (const p of due) {
    try {
      await createRestorePoint('auto', { game: p.game, periodKey: p.periodKey });
      if (folder) {
        const perm = await folder.queryPermission?.({ mode: 'readwrite' });
        if (perm !== 'granted') await folder.requestPermission?.({ mode: 'readwrite' });
        const content = await exportArmored(pin);
        const seq = readRaw(EXPORT_SEQUENCE_KEY) || '0';
        const name = `SMG_${p.game}_${p.periodKey}_${shortCode}_${seq}.rhmg`;
        const fh = await folder.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(content);
        await w.close();
        pruneOldAutoFiles(folder);
      }
      localStorage.setItem(p.flag, new Date().toISOString());
      done++;
    } catch (err: any) {
      localStorage.setItem('auto_backup_last_error', String(err?.message || err));
    }
  }
  return done;
}

/** Keeps the newest N auto files in the folder when `auto_backup_keep_v1` is configured. No default is applied. */
async function pruneOldAutoFiles(folder: any) {
  const keepRaw = readRaw('auto_backup_keep_v1');
  if (!keepRaw) return;
  const keep = Number(keepRaw);
  if (!Number.isFinite(keep) || keep < 1) return;
  const names: string[] = [];
  for await (const [name] of folder.entries()) if (String(name).startsWith('SMG_')) names.push(String(name));
  names.sort();
  const excess = names.length - keep;
  for (let i = 0; i < excess; i++) await folder.removeEntry(names[i]);
}

/** Starts the 60s auto-backup tick. Skipped entirely when no owner PIN is set (no PIN = no encrypted auto file). */
export function startAutoBackupTimer(getPin: () => string, exportArmored: (pin: string) => Promise<string>): () => void {
  if (typeof window === 'undefined') return () => {};
  const tick = async () => {
    const pin = getPin();
    if (!pin) return;
    try { await runAutoBackupIfDue(pin, exportArmored); } catch { /* recorded inside */ }
  };
  tick();
  const id = window.setInterval(tick, 60000);
  return () => window.clearInterval(id);
}
