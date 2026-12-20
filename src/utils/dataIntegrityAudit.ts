/**
 * Phase A — Strictly Read-Only Data Integrity Audit Scanner
 *
 * Reads browser localStorage keys without performing ANY mutation, write,
 * auto-healing, or deletion. Produces a structured report of:
 *  1. Primary vs `_backup` mirror differences & JSON corruption
 *  2. Duplicate record IDs across all collections
 *  3. Duplicate active voucher/slip numbers & counter lag behind existing max
 *  4. Orphaned vouchers/forward slips & missing match/round references
 *  5. Broken cross-references (Telegram orders, RawBetClips, 2D deleted list, activeRoundId)
 *  6. Schema/timestamp readiness (legacy non-UUID IDs, missing `updatedAt`)
 *  7. Closed-period tamper verification (`verifyClosedPeriods`) & reopen audit log check
 *  8. Cross-key commission rate drift (`shwe_upline_commission_rates_v2` vs `shwe_master_agents_list`)
 */

import { STORAGE_KEYS } from './storage';
import { verifyClosedPeriods } from './periodGuard';
import { computeSha256Digest } from './tombstoneUtils';

export type AuditSeverity = 'critical' | 'high' | 'medium' | 'info';

export type AuditCategory =
  | 'mirror_mismatch'
  | 'parse_error'
  | 'duplicate_id'
  | 'duplicate_number'
  | 'counter_drift'
  | 'orphan_reference'
  | 'broken_link'
  | 'legacy_id'
  | 'timestamp'
  | 'period_tamper'
  | 'commission_drift';

export interface AuditIssue {
  id: string;
  category: AuditCategory;
  severity: AuditSeverity;
  key: string;
  title: string;
  description: string;
  affectedIds: string[];
  totalAffected: number;
  details?: Record<string, unknown>;
}

export interface MirrorComparisonRow {
  key: string;
  label: string;
  kind: 'array' | 'object' | 'scalar';
  primaryExists: boolean;
  backupExists: boolean;
  primaryValidJson: boolean;
  backupValidJson: boolean;
  primaryTotal: number;
  backupTotal: number;
  primaryActive: number;
  backupActive: number;
  primaryTombstoned: number;
  backupTombstoned: number;
  primaryHash: string;
  backupHash: string;
  isByteIdentical: boolean;
  intentionalEmptyMarked: boolean;
  status: 'ok' | 'desync' | 'backup_ahead' | 'primary_ahead' | 'missing_backup' | 'corrupt';
}

export interface ReadOnlyDataIntegrityAuditReport {
  auditedAt: string;
  origin: string;
  readOnly: true;
  summary: {
    totalChecks: number;
    totalIssues: number;
    critical: number;
    high: number;
    medium: number;
    info: number;
    mirrorDesyncs: number;
    tamperedPeriods: number;
    clean: boolean;
  };
  mirrors: MirrorComparisonRow[];
  issues: AuditIssue[];
}

const INTENTIONAL_EMPTY_META_KEY = 'shwe_storage_intentional_empty_v1';
const TELEGRAM_ORDERS_KEY = 'shwe_mingalar_telegram_orders';
const RAW_CLIPS_KEY = 'shwe_mingalar_copied_raw_texts';
const REOPEN_AUDIT_KEY = 'shwe_period_reopen_audit_log';
const MASTER_AGENTS_KEY = 'shwe_master_agents_list';
const UPLINE_RATES_V2_KEY = 'shwe_upline_commission_rates_v2';
const CUSTOMER_RATES_V2_KEY = 'shwe_customer_commission_rates_v2';
const ROUND_CUSTOMER_RATES_KEY = 'shwe_round_customer_commissions_v1';
const ROUND_UPLINE_RATES_KEY = 'shwe_round_upline_commissions_v1';
const DELETED_2D_ROUNDS_KEY = '2d_ledger_deleted_rounds_v1';

interface TrackedKeySpec {
  key: string;
  label: string;
  kind: 'array' | 'object' | 'scalar';
  criticalLedger: boolean;
}

const TRACKED_KEYS: TrackedKeySpec[] = [
  // 3D
  { key: STORAGE_KEYS.ROUNDS, label: 'အိုးစည်လေး ပွဲစဉ်များ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.VOUCHERS, label: 'အိုးစည်လေး ဘောင်ချာများ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.FORWARD_SLIPS, label: 'အိုးစည်လေး အထက်တင်', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.LIMITS, label: 'အိုးစည်လေး လစ်မစ်များ', kind: 'object', criticalLedger: true },
  { key: STORAGE_KEYS.BLOCKED, label: 'အိုးစည်လေး ပိတ်ဂဏန်းများ', kind: 'object', criticalLedger: true },
  { key: STORAGE_KEYS.SETTINGS, label: 'အိုးစည်လေး ဆက်တင်', kind: 'object', criticalLedger: false },
  { key: STORAGE_KEYS.ACTIVE_ROUND_ID, label: 'အိုးစည်လေး Active Round ID', kind: 'scalar', criticalLedger: false },

  // 2D
  { key: STORAGE_KEYS.ROUNDS_2D, label: 'ဇီးကွက် ပွဲစဉ်များ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.VOUCHERS_2D, label: 'ဇီးကွက် ဘောင်ချာများ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.FORWARD_SLIPS_2D, label: 'ဇီးကွက် အထက်တင်', kind: 'array', criticalLedger: true },
  { key: DELETED_2D_ROUNDS_KEY, label: 'ဇီးကွက် ဖျက်ထားသော ပွဲစဉ်စာရင်း', kind: 'array', criticalLedger: false },
  { key: STORAGE_KEYS.LIMITS_2D, label: 'ဇီးကွက် လစ်မစ်များ', kind: 'object', criticalLedger: true },
  { key: STORAGE_KEYS.BLOCKED_2D, label: 'ဇီးကွက် ပိတ်ဂဏန်းများ', kind: 'object', criticalLedger: true },
  { key: STORAGE_KEYS.SETTINGS_2D, label: 'ဇီးကွက် ဆက်တင်', kind: 'object', criticalLedger: false },
  { key: STORAGE_KEYS.ACTIVE_ROUND_ID_2D, label: 'ဇီးကွက် Active Round ID', kind: 'scalar', criticalLedger: false },

  // Football
  { key: STORAGE_KEYS.MATCHES_FOOTBALL, label: 'ဘောလုံးပွဲစဉ်များ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.SLIPS_FOOTBALL, label: 'ဘောလုံး စလစ်များ', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, label: 'ဘောလုံး အထက်တင်', kind: 'array', criticalLedger: true },
  { key: STORAGE_KEYS.LEAGUES_FOOTBALL, label: 'ဘောလုံး လိဂ်များ', kind: 'array', criticalLedger: false },
  { key: STORAGE_KEYS.SETTINGS_FOOTBALL, label: 'ဘောလုံး ဆက်တင်', kind: 'object', criticalLedger: false },
  { key: STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, label: 'ဘောလုံး Active Date', kind: 'scalar', criticalLedger: false },

  // Cross-domain / Aux
  { key: STORAGE_KEYS.PERIOD_CLOSINGS, label: 'စာရင်းပိတ်မှတ်တမ်း', kind: 'array', criticalLedger: true },
  { key: RAW_CLIPS_KEY, label: 'မူရင်းစာသား Archive', kind: 'array', criticalLedger: false },
  { key: TELEGRAM_ORDERS_KEY, label: 'Telegram အမှာစာများ', kind: 'array', criticalLedger: false },
  { key: CUSTOMER_RATES_V2_KEY, label: 'ထိုးသား ကော်မရှင် (v2)', kind: 'object', criticalLedger: false },
  { key: UPLINE_RATES_V2_KEY, label: 'အထက်ဒိုင် ကော်မရှင် (v2)', kind: 'object', criticalLedger: false },
  { key: ROUND_CUSTOMER_RATES_KEY, label: 'ပွဲစဉ်အလိုက် ထိုးသားကော်မရှင်', kind: 'object', criticalLedger: false },
  { key: ROUND_UPLINE_RATES_KEY, label: 'ပွဲစဉ်အလိုက် အထက်ဒိုင်ကော်မရှင်', kind: 'object', criticalLedger: false },
  { key: MASTER_AGENTS_KEY, label: 'အထက်ဒိုင် စာရင်း', kind: 'array', criticalLedger: false }
];

function safeGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeParseJson(raw: string | null): { valid: boolean; parsed: any } {
  if (raw === null) return { valid: true, parsed: null };
  try {
    return { valid: true, parsed: JSON.parse(raw) };
  } catch {
    return { valid: false, parsed: null };
  }
}

function isTombstonedRecord(item: any): boolean {
  return Boolean(item && (item.deletedAt || item.status === 'cancelled'));
}

function countCollectionStats(parsed: any, kind: 'array' | 'object' | 'scalar') {
  if (parsed === null || parsed === undefined) {
    return { total: 0, active: 0, tombstoned: 0 };
  }
  if (kind === 'array') {
    if (!Array.isArray(parsed)) return { total: 0, active: 0, tombstoned: 0 };
    const tombstoned = parsed.filter(isTombstonedRecord).length;
    return {
      total: parsed.length,
      active: parsed.length - tombstoned,
      tombstoned
    };
  }
  if (kind === 'object') {
    if (typeof parsed !== 'object' || Array.isArray(parsed)) return { total: 0, active: 0, tombstoned: 0 };
    const count = Object.keys(parsed).length;
    return { total: count, active: count, tombstoned: 0 };
  }
  return { total: 1, active: 1, tombstoned: 0 };
}

function readIntentionalEmptyMap(): Record<string, string> {
  const { valid, parsed } = safeParseJson(safeGet(INTENTIONAL_EMPTY_META_KEY));
  if (valid && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed;
  }
  return {};
}

function isLegacyId(id: unknown): boolean {
  return typeof id === 'string' && id.trim().length > 0 && !id.includes('-');
}

function extractTrailingNumber(code: unknown): number | null {
  if (typeof code !== 'string') return null;
  const m = code.match(/(\d+)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

export async function runReadOnlyDataIntegrityAudit(): Promise<ReadOnlyDataIntegrityAuditReport> {
  const issues: AuditIssue[] = [];
  const mirrors: MirrorComparisonRow[] = [];
  const intentionalEmptyMap = readIntentionalEmptyMap();
  let totalChecks = 0;

  // ------------------------------------------------------------------
  // 1. Primary vs _backup mirror checks
  // ------------------------------------------------------------------
  for (const spec of TRACKED_KEYS) {
    totalChecks++;
    const primaryRaw = safeGet(spec.key);
    const backupRaw = safeGet(`${spec.key}_backup`);
    const pJson = safeParseJson(primaryRaw);
    const bJson = safeParseJson(backupRaw);

    const pStats = countCollectionStats(pJson.parsed, spec.kind);
    const bStats = countCollectionStats(bJson.parsed, spec.kind);

    const [pHash, bHash] = await Promise.all([
      primaryRaw !== null ? computeSha256Digest(primaryRaw) : Promise.resolve(''),
      backupRaw !== null ? computeSha256Digest(backupRaw) : Promise.resolve('')
    ]);

    const intentionalEmptyMarked = Boolean(intentionalEmptyMap[spec.key]);
    const isByteIdentical = primaryRaw === backupRaw;

    let status: MirrorComparisonRow['status'] = 'ok';
    if (!pJson.valid || !bJson.valid) {
      status = 'corrupt';
    } else if (primaryRaw !== null && backupRaw === null) {
      status = 'missing_backup';
    } else if (primaryRaw === null && backupRaw !== null) {
      status = 'backup_ahead';
    } else if (!isByteIdentical) {
      if (bStats.active > pStats.active || bStats.total > pStats.total) {
        status = 'backup_ahead';
      } else if (pStats.active > bStats.active || pStats.total > bStats.total) {
        status = 'primary_ahead';
      } else {
        status = 'desync';
      }
    }

    mirrors.push({
      key: spec.key,
      label: spec.label,
      kind: spec.kind,
      primaryExists: primaryRaw !== null,
      backupExists: backupRaw !== null,
      primaryValidJson: pJson.valid,
      backupValidJson: bJson.valid,
      primaryTotal: pStats.total,
      backupTotal: bStats.total,
      primaryActive: pStats.active,
      backupActive: bStats.active,
      primaryTombstoned: pStats.tombstoned,
      backupTombstoned: bStats.tombstoned,
      primaryHash: pHash,
      backupHash: bHash,
      isByteIdentical,
      intentionalEmptyMarked,
      status
    });

    if (status === 'corrupt') {
      issues.push({
        id: `corrupt_${spec.key}`,
        category: 'parse_error',
        severity: 'critical',
        key: spec.key,
        title: `${spec.label} JSON ဖွဲ့စည်းပုံ ပျက်ယွင်းနေသည်`,
        description: `Primary (${pJson.valid ? 'OK' : 'Invalid'}) သို့မဟုတ် _backup (${bJson.valid ? 'OK' : 'Invalid'}) JSON ဖတ်မရပါ။`,
        affectedIds: [spec.key],
        totalAffected: 1,
        details: { primaryValid: pJson.valid, backupValid: bJson.valid }
      });
    } else if (status === 'backup_ahead') {
      issues.push({
        id: `mirror_backup_ahead_${spec.key}`,
        category: 'mirror_mismatch',
        severity: spec.criticalLedger ? 'critical' : 'high',
        key: spec.key,
        title: `${spec.label} တွင် _backup မိတ္တူက Primary ထက် ဒေတာပိုနေသည်`,
        description: `Primary Active=${pStats.active} (Total=${pStats.total}), _backup Active=${bStats.active} (Total=${bStats.total})${
          intentionalEmptyMarked ? ' • (Intentional Empty မှတ်သားချက် ရှိသည်)' : ''
        }`,
        affectedIds: [spec.key, `${spec.key}_backup`],
        totalAffected: Math.max(1, bStats.total - pStats.total),
        details: { primaryActive: pStats.active, backupActive: bStats.active, intentionalEmptyMarked }
      });
    } else if (status === 'primary_ahead' || status === 'desync') {
      issues.push({
        id: `mirror_desync_${spec.key}`,
        category: 'mirror_mismatch',
        severity: spec.criticalLedger ? 'high' : 'medium',
        key: spec.key,
        title: `${spec.label} Primary နှင့် _backup မိတ္တူ မကိုက်ညီပါ`,
        description: `Primary (${pStats.active} active / ${pStats.total} total) နှင့် _backup (${bStats.active} active / ${bStats.total} total) အကြား အချက်အလက် ကွဲလွဲနေသည် (SHA-256 မတူညီပါ)။`,
        affectedIds: [spec.key],
        totalAffected: 1,
        details: { primaryHash: pHash.slice(0, 12), backupHash: bHash.slice(0, 12) }
      });
    } else if (status === 'missing_backup' && pStats.total > 0) {
      issues.push({
        id: `mirror_missing_${spec.key}`,
        category: 'mirror_mismatch',
        severity: spec.criticalLedger ? 'high' : 'info',
        key: spec.key,
        title: `${spec.label} အတွက် _backup မိတ္တူ မရှိသေးပါ`,
        description: `Primary တွင် ဒေတာ ${pStats.total} ခု ရှိသော်လည်း ${spec.key}_backup မသိမ်းရသေးပါ (direct localStorage.setItem သုံးထားသောကြောင့် ဖြစ်နိုင်သည်)။`,
        affectedIds: [spec.key],
        totalAffected: 1
      });
    }
  }

  // Helper to read parsed arrays safely (read-only: inspect primary without mutating)
  const readArr = (key: string): any[] => {
    const { valid, parsed } = safeParseJson(safeGet(key));
    return valid && Array.isArray(parsed) ? parsed : [];
  };
  const readObj = (key: string): Record<string, any> => {
    const { valid, parsed } = safeParseJson(safeGet(key));
    return valid && parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  };

  const rawRounds3D = readArr(STORAGE_KEYS.ROUNDS);
  const rawVouchers3D = readArr(STORAGE_KEYS.VOUCHERS);
  const rawForwards3D = readArr(STORAGE_KEYS.FORWARD_SLIPS);

  const rawRounds2D = readArr(STORAGE_KEYS.ROUNDS_2D);
  const rawVouchers2D = readArr(STORAGE_KEYS.VOUCHERS_2D);
  const rawForwards2D = readArr(STORAGE_KEYS.FORWARD_SLIPS_2D);
  const deleted2DRoundIdsRaw = readArr(DELETED_2D_ROUNDS_KEY);

  const rawMatchesFB = readArr(STORAGE_KEYS.MATCHES_FOOTBALL);
  const rawSlipsFB = readArr(STORAGE_KEYS.SLIPS_FOOTBALL);
  const rawForwardsFB = readArr(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL);
  const rawLeaguesFB = readArr(STORAGE_KEYS.LEAGUES_FOOTBALL);
  const rawClips = readArr(RAW_CLIPS_KEY);
  const rawTelegramOrders = readArr(TELEGRAM_ORDERS_KEY);
  const periodClosings = readArr(STORAGE_KEYS.PERIOD_CLOSINGS);

  // ------------------------------------------------------------------
  // 2. Duplicate IDs across all array collections
  // ------------------------------------------------------------------
  const dupIdCollections: Array<{ key: string; label: string; items: any[] }> = [
    { key: STORAGE_KEYS.ROUNDS, label: '3D ပွဲစဉ်များ', items: rawRounds3D },
    { key: STORAGE_KEYS.VOUCHERS, label: '3D ဘောင်ချာများ', items: rawVouchers3D },
    { key: STORAGE_KEYS.FORWARD_SLIPS, label: '3D အထက်တင်', items: rawForwards3D },
    { key: STORAGE_KEYS.ROUNDS_2D, label: '2D ပွဲစဉ်များ', items: rawRounds2D },
    { key: STORAGE_KEYS.VOUCHERS_2D, label: '2D ဘောင်ချာများ', items: rawVouchers2D },
    { key: STORAGE_KEYS.FORWARD_SLIPS_2D, label: '2D အထက်တင်', items: rawForwards2D },
    { key: STORAGE_KEYS.MATCHES_FOOTBALL, label: 'ဘောလုံးပွဲစဉ်များ', items: rawMatchesFB },
    { key: STORAGE_KEYS.SLIPS_FOOTBALL, label: 'ဘောလုံး စလစ်များ', items: rawSlipsFB },
    { key: STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, label: 'ဘောလုံး အထက်တင်', items: rawForwardsFB },
    { key: STORAGE_KEYS.LEAGUES_FOOTBALL, label: 'ဘောလုံး လိဂ်များ', items: rawLeaguesFB },
    { key: RAW_CLIPS_KEY, label: 'မူရင်းစာသား Archive', items: rawClips },
    { key: TELEGRAM_ORDERS_KEY, label: 'Telegram အမှာစာများ', items: rawTelegramOrders },
    { key: STORAGE_KEYS.PERIOD_CLOSINGS, label: 'စာရင်းပိတ်မှတ်တမ်း', items: periodClosings }
  ];

  for (const col of dupIdCollections) {
    totalChecks++;
    const seen = new Set<string>();
    const dupIds: string[] = [];
    for (const item of col.items) {
      const id = item && typeof item.id === 'string' ? item.id : '';
      if (!id) continue;
      if (seen.has(id)) {
        if (!dupIds.includes(id)) dupIds.push(id);
      } else {
        seen.add(id);
      }
    }
    if (dupIds.length > 0) {
      issues.push({
        id: `dup_id_${col.key}`,
        category: 'duplicate_id',
        severity: 'critical',
        key: col.key,
        title: `${col.label} တွင် ID ထပ်နေသော မှတ်တမ်းများ တွေ့ရသည်`,
        description: `တူညီသော ID (${dupIds.length} မျိုး) ထပ်နေသဖြင့် Merge/Delete/Restore လုပ်ရာတွင် ဒေတာလွဲမှားနိုင်သည်`,
        affectedIds: dupIds.slice(0, 15),
        totalAffected: dupIds.length
      });
    }
  }

  // ------------------------------------------------------------------
  // 3. Duplicate active Voucher / Slip Numbers & Counter Drift
  // ------------------------------------------------------------------
  const checkDuplicateNumbers = (
    key: string,
    label: string,
    items: any[],
    numberField: 'voucherNo' | 'slipNo',
    scopeField: 'roundId' | 'roundDate'
  ) => {
    totalChecks++;
    const activeItems = items.filter((x) => x && !isTombstonedRecord(x));
    const map = new Map<string, any[]>();
    for (const item of activeItems) {
      const num = String(item[numberField] || '').trim();
      if (!num) continue;
      const scope = String(item[scopeField] || 'global');
      const k = `${scope}::${num}`;
      const list = map.get(k) || [];
      list.push(item);
      map.set(k, list);
    }
    const dups: string[] = [];
    for (const [k, list] of map.entries()) {
      if (list.length > 1) dups.push(`${k} (${list.length}x)`);
    }
    if (dups.length > 0) {
      issues.push({
        id: `dup_no_${key}`,
        category: 'duplicate_number',
        severity: 'high',
        key,
        title: `${label} တွင် ဘောင်ချာ/စလစ် နံပါတ် ထပ်နေသည်`,
        description: `တူညီသော ပွဲစဉ်/ရက်စွဲအတွင်း Active ${numberField} နံပါတ် ထပ်နေသော မှတ်တမ်း ${dups.length} ခု တွေ့ရှိသည်`,
        affectedIds: dups.slice(0, 15),
        totalAffected: dups.length
      });
    }
  };

  checkDuplicateNumbers(STORAGE_KEYS.VOUCHERS, '3D ဘောင်ချာ', rawVouchers3D, 'voucherNo', 'roundId');
  checkDuplicateNumbers(STORAGE_KEYS.FORWARD_SLIPS, '3D အထက်တင်', rawForwards3D, 'slipNo', 'roundId');
  checkDuplicateNumbers(STORAGE_KEYS.VOUCHERS_2D, '2D ဘောင်ချာ', rawVouchers2D, 'voucherNo', 'roundId');
  checkDuplicateNumbers(STORAGE_KEYS.FORWARD_SLIPS_2D, '2D အထက်တင်', rawForwards2D, 'slipNo', 'roundId');
  checkDuplicateNumbers(STORAGE_KEYS.SLIPS_FOOTBALL, 'ဘောလုံး စလစ်', rawSlipsFB, 'slipNo', 'roundDate');
  checkDuplicateNumbers(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, 'ဘောလုံး အထက်တင်', rawForwardsFB, 'slipNo', 'roundDate');

  // Counter lag checks
  const checkCounterLag = (
    counterKey: string,
    sourceKey: string,
    label: string,
    items: any[],
    field: 'voucherNo' | 'slipNo'
  ) => {
    totalChecks++;
    const rawCounter = safeGet(counterKey);
    if (rawCounter === null || items.length === 0) return;
    const counterVal = parseInt(rawCounter, 10);
    if (!Number.isFinite(counterVal)) return;
    let maxFound = 0;
    for (const item of items) {
      const n = extractTrailingNumber(item?.[field]);
      if (n !== null && n > maxFound) maxFound = n;
    }
    if (maxFound > counterVal) {
      issues.push({
        id: `counter_lag_${counterKey}`,
        category: 'counter_drift',
        severity: 'high',
        key: counterKey,
        title: `${label} Counter နံပါတ် နောက်ကျနေသည်`,
        description: `${counterKey}=${counterVal} ဖြစ်နေသော်လည်း ${sourceKey} ထဲတွင် အမြင့်ဆုံးနံပါတ် ${maxFound} ရှိနေသဖြင့် နောက်ဘောင်ချာအသစ်များ နံပါတ်ထပ်နိုင်သည်`,
        affectedIds: [`${counterKey}: ${counterVal} < max ${maxFound}`],
        totalAffected: 1
      });
    }
  };

  checkCounterLag('voucher_counter_v1', STORAGE_KEYS.VOUCHERS, '3D ဘောင်ချာ', rawVouchers3D, 'voucherNo');
  checkCounterLag('forward_counter_v1', STORAGE_KEYS.FORWARD_SLIPS, '3D အထက်တင်', rawForwards3D, 'slipNo');
  checkCounterLag('voucher_counter_2d_v1', STORAGE_KEYS.VOUCHERS_2D, '2D ဘောင်ချာ', rawVouchers2D, 'voucherNo');
  checkCounterLag('forward_counter_2d_v1', STORAGE_KEYS.FORWARD_SLIPS_2D, '2D အထက်တင်', rawForwards2D, 'slipNo');
  checkCounterLag('forward_counter_fb_v1', STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, 'ဘောလုံး အထက်တင်', rawForwardsFB, 'slipNo');

  // ------------------------------------------------------------------
  // 4. Orphan References (Rounds, Forward Slips, Matches)
  // ------------------------------------------------------------------
  const activeRounds3D = rawRounds3D.filter((r) => r && !isTombstonedRecord(r));
  const activeRoundIds3D = new Set(activeRounds3D.map((r) => r.id));

  totalChecks++;
  const orphan3DVouchers = rawVouchers3D.filter(
    (v) => v && !isTombstonedRecord(v) && (!v.roundId || !activeRoundIds3D.has(v.roundId))
  );
  if (orphan3DVouchers.length > 0) {
    issues.push({
      id: 'orphan_3d_vouchers',
      category: 'orphan_reference',
      severity: 'high',
      key: STORAGE_KEYS.VOUCHERS,
      title: 'ပွဲစဉ်မရှိ/ပျက်နေသော အိုးစည်လေး ဘောင်ချာ (Orphan Vouchers)',
      description: `Active အိုးစည်လေး ပွဲစဉ်စာရင်းထဲတွင် မရှိသော roundId ကို ညွှန်းနေသည့် Active အိုးစည်လေး ဘောင်ချာ ${orphan3DVouchers.length} စောင် တွေ့ရှိသည်`,
      affectedIds: orphan3DVouchers.slice(0, 15).map((v) => v.voucherNo || v.id),
      totalAffected: orphan3DVouchers.length
    });
  }

  totalChecks++;
  const orphan3DForwards = rawForwards3D.filter(
    (f) => f && !isTombstonedRecord(f) && (!f.roundId || !activeRoundIds3D.has(f.roundId))
  );
  if (orphan3DForwards.length > 0) {
    issues.push({
      id: 'orphan_3d_forwards',
      category: 'orphan_reference',
      severity: 'high',
      key: STORAGE_KEYS.FORWARD_SLIPS,
      title: 'ပွဲစဉ်မရှိ/ပျက်နေသော အိုးစည်လေး အထက်တင် (Orphan Forward Slips)',
      description: `Active အိုးစည်လေး ပွဲစဉ်စာရင်းထဲတွင် မရှိသော roundId ကို ညွှန်းနေသည့် Active အိုးစည်လေး အထက်တင် ${orphan3DForwards.length} ခု တွေ့ရှိသည်`,
      affectedIds: orphan3DForwards.slice(0, 15).map((f) => f.slipNo || f.id),
      totalAffected: orphan3DForwards.length
    });
  }

  const activeRounds2D = rawRounds2D.filter((r) => r && !isTombstonedRecord(r));
  const activeRoundIds2D = new Set(activeRounds2D.map((r) => r.id));

  totalChecks++;
  const orphan2DVouchers = rawVouchers2D.filter(
    (v) => v && !isTombstonedRecord(v) && (!v.roundId || !activeRoundIds2D.has(v.roundId))
  );
  if (orphan2DVouchers.length > 0) {
    issues.push({
      id: 'orphan_2d_vouchers',
      category: 'orphan_reference',
      severity: 'high',
      key: STORAGE_KEYS.VOUCHERS_2D,
      title: 'ပွဲစဉ်မရှိ/ပျက်နေသော ဇီးကွက် ဘောင်ချာ (Orphan Vouchers)',
      description: `Active ဇီးကွက် ပွဲစဉ်စာရင်းထဲတွင် မရှိသော roundId ကို ညွှန်းနေသည့် Active ဇီးကွက် ဘောင်ချာ ${orphan2DVouchers.length} စောင် တွေ့ရှိသည်`,
      affectedIds: orphan2DVouchers.slice(0, 15).map((v) => v.voucherNo || v.id),
      totalAffected: orphan2DVouchers.length
    });
  }

  totalChecks++;
  const orphan2DForwards = rawForwards2D.filter(
    (f) => f && !isTombstonedRecord(f) && (!f.roundId || !activeRoundIds2D.has(f.roundId))
  );
  if (orphan2DForwards.length > 0) {
    issues.push({
      id: 'orphan_2d_forwards',
      category: 'orphan_reference',
      severity: 'high',
      key: STORAGE_KEYS.FORWARD_SLIPS_2D,
      title: 'ပွဲစဉ်မရှိ/ပျက်နေသော ဇီးကွက် အထက်တင် (Orphan Forward Slips)',
      description: `Active ဇီးကွက် ပွဲစဉ်စာရင်းထဲတွင် မရှိသော roundId ကို ညွှန်းနေသည့် Active ဇီးကွက် အထက်တင် ${orphan2DForwards.length} ခု တွေ့ရှိသည်`,
      affectedIds: orphan2DForwards.slice(0, 15).map((f) => f.slipNo || f.id),
      totalAffected: orphan2DForwards.length
    });
  }

  // Football orphan checks
  const activeSlipsFB = rawSlipsFB.filter((s) => s && !isTombstonedRecord(s));
  const activeSlipIdsFB = new Set(activeSlipsFB.map((s) => s.id));
  const activeSlipNosFB = new Set(activeSlipsFB.map((s) => s.slipNo).filter(Boolean));
  const activeMatchIdsFB = new Set(
    rawMatchesFB.filter((m) => m && !isTombstonedRecord(m)).map((m) => m.id)
  );

  totalChecks++;
  const orphanFBForwards = rawForwardsFB.filter((f) => {
    if (!f || isTombstonedRecord(f)) return false;
    if (f.slipId && !activeSlipIdsFB.has(f.slipId)) return true;
    if (!f.slipId && f.slipNo && !f.slipNo.includes('-FWDFB-') && !activeSlipNosFB.has(f.slipNo)) return true;
    return false;
  });
  if (orphanFBForwards.length > 0) {
    issues.push({
      id: 'orphan_fb_forwards',
      category: 'orphan_reference',
      severity: 'high',
      key: STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL,
      title: 'မူရင်းစလစ် ဖျက်/ပျောက်နေသော ဘောလုံး အထက်တင်',
      description: `ပင်မ ဘောလုံးစလစ် (slipId/slipNo) မရှိတော့သော်လည်း Active ကျန်နေသော ဘောလုံးအထက်တင် ${orphanFBForwards.length} ခု တွေ့ရှိသည်`,
      affectedIds: orphanFBForwards.slice(0, 15).map((f) => f.slipNo || f.id),
      totalAffected: orphanFBForwards.length
    });
  }

  totalChecks++;
  const orphanMatchSlips: string[] = [];
  for (const s of activeSlipsFB) {
    if (!Array.isArray(s.selections)) continue;
    const missingMatch = s.selections.some(
      (sel: any) => sel?.matchId && !activeMatchIdsFB.has(sel.matchId) && sel.outcome !== 'void'
    );
    if (missingMatch) orphanMatchSlips.push(s.slipNo || s.id);
  }
  if (orphanMatchSlips.length > 0) {
    issues.push({
      id: 'orphan_fb_match_selections',
      category: 'orphan_reference',
      severity: 'medium',
      key: STORAGE_KEYS.SLIPS_FOOTBALL,
      title: 'ပွဲစဉ်ပျောက်/ဖျက်ထားသော ဘောလုံးစလစ် ရွေးချယ်မှုများ',
      description: `Active ဘောလုံးစလစ် ${orphanMatchSlips.length} ခုတွင် Active ဘောလုံးပွဲစဉ်စာရင်း၌ မရှိတော့သော matchId ပါဝင်နေသည်`,
      affectedIds: orphanMatchSlips.slice(0, 15),
      totalAffected: orphanMatchSlips.length
    });
  }

  // ------------------------------------------------------------------
  // 5. Broken Cross-References (Telegram, RawClips, 2D Deleted List, ActiveRound)
  // ------------------------------------------------------------------
  const activeVoucherIds3D = new Set(rawVouchers3D.filter((v) => v && !isTombstonedRecord(v)).map((v) => v.id));
  const activeVoucherNos3D = new Set(
    rawVouchers3D.filter((v) => v && !isTombstonedRecord(v)).map((v) => String(v.voucherNo || '').trim()).filter(Boolean)
  );
  const activeVoucherIds2D = new Set(rawVouchers2D.filter((v) => v && !isTombstonedRecord(v)).map((v) => v.id));
  const activeVoucherNos2D = new Set(
    rawVouchers2D.filter((v) => v && !isTombstonedRecord(v)).map((v) => String(v.voucherNo || '').trim()).filter(Boolean)
  );
  const allActiveVoucherIds = new Set<string>([
    ...activeVoucherIds3D,
    ...activeVoucherIds2D,
    ...activeSlipIdsFB
  ]);

  totalChecks++;
  const brokenTelegramOrders: string[] = [];
  for (const o of rawTelegramOrders) {
    if (!o) continue;
    if (o.voucherId && !allActiveVoucherIds.has(o.voucherId)) {
      brokenTelegramOrders.push(`${o.id} (missing voucher ${o.voucherId})`);
    } else if (o.status === 'approved' && !o.voucherId) {
      brokenTelegramOrders.push(`${o.id} (approved without voucherId)`);
    }
  }
  if (brokenTelegramOrders.length > 0) {
    issues.push({
      id: 'broken_telegram_links',
      category: 'broken_link',
      severity: 'medium',
      key: TELEGRAM_ORDERS_KEY,
      title: 'Telegram အမှာစာနှင့် ဘောင်ချာ ချိတ်ဆက်မှု ကွဲလွဲနေသည်',
      description: `ဖျက်ပြီး/မရှိတော့သော voucherId ကို ညွှန်းနေသည့် သို့မဟုတ် approved ဖြစ်သော်လည်း voucherId မပါသည့် Telegram အမှာစာ ${brokenTelegramOrders.length} ခု တွေ့ရှိသည်`,
      affectedIds: brokenTelegramOrders.slice(0, 15),
      totalAffected: brokenTelegramOrders.length
    });
  }

  totalChecks++;
  const orphanActiveClips: string[] = [];
  for (const c of rawClips) {
    if (!c || isTombstonedRecord(c)) continue;
    const cat = c.category || '3d';
    const vNo = String(c.voucherNumber || '').trim();
    if (cat === '3d') {
      const roundMissing = c.roundId && !activeRoundIds3D.has(c.roundId);
      const voucherMissing = vNo && !activeVoucherNos3D.has(vNo) && !activeVoucherIds3D.has(vNo);
      if (roundMissing || voucherMissing) {
        orphanActiveClips.push(`${c.id} (${vNo || c.roundId})`);
      }
    } else if (cat === '2d') {
      const roundMissing = c.roundId && !activeRoundIds2D.has(c.roundId);
      const voucherMissing = vNo && !activeVoucherNos2D.has(vNo) && !activeVoucherIds2D.has(vNo);
      if (roundMissing || voucherMissing) {
        orphanActiveClips.push(`${c.id} (${vNo || c.roundId})`);
      }
    } else if (cat === 'football') {
      const bareId = vNo.startsWith('FB-') ? vNo.slice(3) : vNo;
      const slipMissing = vNo && !activeSlipNosFB.has(vNo) && !activeSlipIdsFB.has(vNo) && !activeSlipIdsFB.has(bareId);
      if (slipMissing) {
        orphanActiveClips.push(`${c.id} (${vNo})`);
      }
    }
  }
  if (orphanActiveClips.length > 0) {
    issues.push({
      id: 'orphan_active_raw_clips',
      category: 'broken_link',
      severity: 'medium',
      key: RAW_CLIPS_KEY,
      title: 'မူရင်းဘောင်ချာ ဖျက်ပြီးသော်လည်း Archive ထဲ Active ကျန်နေသော စာသားများ',
      description: `သက်ဆိုင်ရာ ဘောင်ချာ/ပွဲစဉ် Active စာရင်းတွင် မရှိတော့သော်လည်း မူရင်းစာသား Archive ထဲ၌ Active ကျန်နေသေးသော မှတ်တမ်း ${orphanActiveClips.length} ခု တွေ့ရှိသည်`,
      affectedIds: orphanActiveClips.slice(0, 15),
      totalAffected: orphanActiveClips.length
    });
  }

  totalChecks++;
  const badDeleted2DEntries = deleted2DRoundIdsRaw.filter(
    (entry) => typeof entry !== 'string' || activeRoundIds2D.has(entry)
  );
  if (badDeleted2DEntries.length > 0) {
    issues.push({
      id: 'inconsistent_2d_deleted_rounds',
      category: 'broken_link',
      severity: 'medium',
      key: DELETED_2D_ROUNDS_KEY,
      title: 'ဇီးကွက် Deleted Rounds စာရင်း မကိုက်ညီမှု ရှိနေသည်',
      description: `Deleted rounds စာရင်းထဲတွင် Active ဖြစ်နေသေးသော roundId သို့မဟုတ် string မဟုတ်သည့် တန်ဖိုး ${badDeleted2DEntries.length} ခု တွေ့ရှိသည်`,
      affectedIds: badDeleted2DEntries.slice(0, 10).map(String),
      totalAffected: badDeleted2DEntries.length
    });
  }

  // Active Round pointers
  totalChecks++;
  const active3DPtr = safeParseJson(safeGet(STORAGE_KEYS.ACTIVE_ROUND_ID)).parsed;
  if (typeof active3DPtr === 'string' && active3DPtr && activeRounds3D.length > 0 && !activeRoundIds3D.has(active3DPtr)) {
    issues.push({
      id: 'stale_active_round_3d',
      category: 'broken_link',
      severity: 'info',
      key: STORAGE_KEYS.ACTIVE_ROUND_ID,
      title: 'အိုးစည်လေး Active Round ID သည် ဖျက်/ပျောက်နေသော ပွဲစဉ်ကို ညွှန်းနေသည်',
      description: `Active Round Pointer ("${active3DPtr}") သည် လက်ရှိ Active အိုးစည်လေး ပွဲစဉ်များထဲတွင် မရှိပါ`,
      affectedIds: [active3DPtr],
      totalAffected: 1
    });
  }
  const active2DPtr = safeParseJson(safeGet(STORAGE_KEYS.ACTIVE_ROUND_ID_2D)).parsed;
  if (typeof active2DPtr === 'string' && active2DPtr && activeRounds2D.length > 0 && !activeRoundIds2D.has(active2DPtr)) {
    issues.push({
      id: 'stale_active_round_2d',
      category: 'broken_link',
      severity: 'info',
      key: STORAGE_KEYS.ACTIVE_ROUND_ID_2D,
      title: 'ဇီးကွက် Active Round ID သည် ဖျက်/ပျောက်နေသော ပွဲစဉ်ကို ညွှန်းနေသည်',
      description: `Active Round Pointer ("${active2DPtr}") သည် လက်ရှိ Active ဇီးကွက် ပွဲစဉ်များထဲတွင် မရှိပါ`,
      affectedIds: [active2DPtr],
      totalAffected: 1
    });
  }

  // ------------------------------------------------------------------
  // 6. Legacy non-UUID IDs & Missing updatedAt Timestamps
  // ------------------------------------------------------------------
  const schemaCollections: Array<{ key: string; label: string; items: any[] }> = [
    { key: STORAGE_KEYS.ROUNDS, label: 'အိုးစည်လေး ပွဲစဉ်များ', items: rawRounds3D },
    { key: STORAGE_KEYS.VOUCHERS, label: 'အိုးစည်လေး ဘောင်ချာများ', items: rawVouchers3D },
    { key: STORAGE_KEYS.FORWARD_SLIPS, label: 'အိုးစည်လေး အထက်တင်', items: rawForwards3D },
    { key: STORAGE_KEYS.ROUNDS_2D, label: 'ဇီးကွက် ပွဲစဉ်များ', items: rawRounds2D },
    { key: STORAGE_KEYS.VOUCHERS_2D, label: 'ဇီးကွက် ဘောင်ချာများ', items: rawVouchers2D },
    { key: STORAGE_KEYS.FORWARD_SLIPS_2D, label: 'ဇီးကွက် အထက်တင်', items: rawForwards2D },
    { key: STORAGE_KEYS.MATCHES_FOOTBALL, label: 'ဘောလုံးပွဲစဉ်များ', items: rawMatchesFB },
    { key: STORAGE_KEYS.SLIPS_FOOTBALL, label: 'ဘောလုံး စလစ်များ', items: rawSlipsFB },
    { key: STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, label: 'ဘောလုံး အထက်တင်', items: rawForwardsFB }
  ];

  for (const col of schemaCollections) {
    totalChecks++;
    const active = col.items.filter((x) => x && !isTombstonedRecord(x));
    const legacyItems = active.filter((x) => isLegacyId(x.id));
    if (legacyItems.length > 0) {
      issues.push({
        id: `legacy_ids_${col.key}`,
        category: 'legacy_id',
        severity: 'info',
        key: col.key,
        title: `${col.label} တွင် UUID မဟုတ်သော ID အဟောင်းများ ရှိနေသည်`,
        description: `UUID v4 ပုံစံမဟုတ်သော Legacy ID မှတ်တမ်း ${legacyItems.length} ခု ရှိနေသည်`,
        affectedIds: legacyItems.slice(0, 10).map((x) => String(x.id)),
        totalAffected: legacyItems.length
      });
    }

    const missingUpdatedAt = active.filter((x) => !x.updatedAt || typeof x.updatedAt !== 'string');
    if (missingUpdatedAt.length > 0) {
      issues.push({
        id: `missing_updatedAt_${col.key}`,
        category: 'timestamp',
        severity: 'info',
        key: col.key,
        title: `${col.label} တွင် updatedAt Timestamp မပါသေးပါ`,
        description: `Active မှတ်တမ်း ${missingUpdatedAt.length} ခုတွင် updatedAt မပါရှိသေးပါ (နောင် Cloud/Multi-Device Merge လုပ်ရာတွင် လိုအပ်နိုင်သည်)`,
        affectedIds: missingUpdatedAt.slice(0, 10).map((x) => String(x.voucherNo || x.slipNo || x.id)),
        totalAffected: missingUpdatedAt.length
      });
    }
  }

  // ------------------------------------------------------------------
  // 7. Closed-Period Tamper Verification & Audit Log Parse Check
  // ------------------------------------------------------------------
  totalChecks++;
  let tamperedIds: string[] = [];
  try {
    tamperedIds = await verifyClosedPeriods();
    if (tamperedIds.length > 0) {
      issues.push({
        id: 'period_tamper_detected',
        category: 'period_tamper',
        severity: 'critical',
        key: STORAGE_KEYS.PERIOD_CLOSINGS,
        title: 'ပိတ်ပြီးသား စာရင်းကာလ Hash မကိုက်ညီမှု (Tamper Alert)',
        description: `စာရင်းပိတ်ပြီးနောက်ပိုင်း ဒေတာပြောင်းလဲသွားသော Period Closing ${tamperedIds.length} ခု တွေ့ရှိသည်`,
        affectedIds: tamperedIds,
        totalAffected: tamperedIds.length
      });
    }
  } catch (err: any) {
    issues.push({
      id: 'period_verify_error',
      category: 'period_tamper',
      severity: 'high',
      key: STORAGE_KEYS.PERIOD_CLOSINGS,
      title: 'Closed-Period Hash စစ်ဆေးမှု မအောင်မြင်ပါ',
      description: err?.message || 'verifyClosedPeriods failed',
      affectedIds: [],
      totalAffected: 1
    });
  }

  totalChecks++;
  const reopenRaw = safeGet(REOPEN_AUDIT_KEY);
  const reopenJson = safeParseJson(reopenRaw);
  if (!reopenJson.valid || (reopenRaw !== null && !Array.isArray(reopenJson.parsed))) {
    issues.push({
      id: 'reopen_audit_log_corrupt',
      category: 'parse_error',
      severity: 'medium',
      key: REOPEN_AUDIT_KEY,
      title: 'ကာလပြန်ဖွင့် Audit Log ဖတ်၍မရပါ',
      description: 'shwe_period_reopen_audit_log JSON ဖွဲ့စည်းပုံ မှားယွင်းနေသည်',
      affectedIds: [REOPEN_AUDIT_KEY],
      totalAffected: 1
    });
  }

  // ------------------------------------------------------------------
  // 8. Cross-Key Commission Sync Drift (v2 Upline vs Master Agents List)
  // ------------------------------------------------------------------
  totalChecks++;
  const uplineV2 = readObj(UPLINE_RATES_V2_KEY);
  const masterAgents = readArr(MASTER_AGENTS_KEY);
  const commissionDrifts: string[] = [];

  for (const agent of masterAgents) {
    const name = String(agent?.name || '').trim();
    if (!name) continue;
    const byMode = agent?.commissionRatesByMode;
    if (!byMode || typeof byMode !== 'object') continue;
    for (const mode of ['2d', '3d', 'football'] as const) {
      const modeMap = uplineV2[mode];
      const mapVal = modeMap && typeof modeMap === 'object' ? modeMap[name] : undefined;
      const agentVal = byMode[mode];
      if (agentVal !== undefined && mapVal !== agentVal) {
        commissionDrifts.push(`${name} [${mode}]: agents=${agentVal} vs ratesV2=${mapVal ?? 'undefined'}`);
      } else if (mapVal !== undefined && agentVal !== undefined && mapVal !== agentVal) {
        commissionDrifts.push(`${name} [${mode}]: agents=${agentVal} vs ratesV2=${mapVal}`);
      }
    }
  }
  for (const mode of ['2d', '3d', 'football'] as const) {
    const modeMap = uplineV2[mode];
    if (!modeMap || typeof modeMap !== 'object') continue;
    for (const [agentName, rateVal] of Object.entries(modeMap)) {
      const savedAgent = masterAgents.find((a) => String(a?.name || '').trim() === agentName);
      if (savedAgent && savedAgent.commissionRatesByMode && savedAgent.commissionRatesByMode[mode] !== rateVal) {
        const label = `${agentName} [${mode}]: ratesV2=${rateVal} vs agents=${savedAgent.commissionRatesByMode[mode] ?? 'undefined'}`;
        if (!commissionDrifts.includes(label)) {
          commissionDrifts.push(label);
        }
      }
    }
  }

  if (commissionDrifts.length > 0) {
    issues.push({
      id: 'commission_upline_sync_drift',
      category: 'commission_drift',
      severity: 'medium',
      key: UPLINE_RATES_V2_KEY,
      title: 'အထက်ဒိုင် ကော်မရှင်နှုန်း နှစ်နေရာ မကိုက်ညီပါ',
      description: `shwe_upline_commission_rates_v2 နှင့် shwe_master_agents_list အကြား ကော်မရှင်နှုန်း ${commissionDrifts.length} ခု ကွဲလွဲနေသည်`,
      affectedIds: commissionDrifts.slice(0, 15),
      totalAffected: commissionDrifts.length
    });
  }

  // Sort issues by severity
  const severityRank: Record<AuditSeverity, number> = { critical: 0, high: 1, medium: 2, info: 3 };
  issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const critical = issues.filter((i) => i.severity === 'critical').length;
  const high = issues.filter((i) => i.severity === 'high').length;
  const medium = issues.filter((i) => i.severity === 'medium').length;
  const info = issues.filter((i) => i.severity === 'info').length;
  const mirrorDesyncs = mirrors.filter((m) => m.status !== 'ok').length;

  return {
    auditedAt: new Date().toISOString(),
    origin: typeof window !== 'undefined' ? window.location.origin : 'node-env',
    readOnly: true,
    summary: {
      totalChecks,
      totalIssues: issues.length,
      critical,
      high,
      medium,
      info,
      mirrorDesyncs,
      tamperedPeriods: tamperedIds.length,
      clean: critical === 0 && high === 0 && medium === 0
    },
    mirrors,
    issues
  };
}
