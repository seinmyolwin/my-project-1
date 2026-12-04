/**
 * ID Migration Utility (Part 1)
 * Migrates old Date.now()+random IDs to UUID v4 while maintaining references.
 */
import { generateUUID, createRestorePoint } from './restorePoints';
import { STORAGE_KEYS, isKeyIntentionallyEmpty, loadStoredData, saveStoredData } from './storage';

const MIGRATION_DONE_KEY = 'id_migration_v1_done';
const MIGRATION_MAP_KEY = 'id_migration_map_v1';
const DELETED_2D_ROUNDS_KEY = '2d_ledger_deleted_rounds_v1';
const TELEGRAM_ORDERS_KEY = 'shwe_mingalar_telegram_orders';
const ROUND_COMMISSION_KEYS = [
  'shwe_round_customer_commissions_v1',
  'shwe_round_upline_commissions_v1'
];

function remapAuxiliaryReferences(idMap: Record<string, string>): boolean {
  if (!idMap || Object.keys(idMap).length === 0) return true;
  let allSaved = true;

  // Remap deleted 2D round string IDs
  try {
    const deletedRaw = localStorage.getItem(DELETED_2D_ROUNDS_KEY);
    if (deletedRaw) {
      const parsed = JSON.parse(deletedRaw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const mapped: string[] = [];
        const seen = new Set<string>();
        for (const item of parsed) {
          if (typeof item !== 'string') continue;
          const next = idMap[item] || item;
          if (next !== item) changed = true;
          if (!seen.has(next)) {
            seen.add(next);
            mapped.push(next);
          } else {
            changed = true;
          }
        }
        if (changed && !saveStoredData(DELETED_2D_ROUNDS_KEY, mapped)) {
          allSaved = false;
        }
      }
    }
  } catch {
    // ignore malformed data
  }

  // Remap Telegram orders' voucherId links ONLY (preserve server order ids)
  try {
    const tgRaw = localStorage.getItem(TELEGRAM_ORDERS_KEY);
    if (tgRaw) {
      const parsed = JSON.parse(tgRaw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const mapped = parsed.map((order: any) => {
          if (order && typeof order === 'object' && typeof order.voucherId === 'string' && idMap[order.voucherId]) {
            changed = true;
            return { ...order, voucherId: idMap[order.voucherId] };
          }
          return order;
        });
        if (changed && !saveStoredData(TELEGRAM_ORDERS_KEY, mapped)) {
          allSaved = false;
        }
      }
    }
  } catch {
    // ignore malformed data
  }

  // Remap round-scoped commission map keys ("2d-<roundId>", "3d-<roundId>", "football-<id>")
  for (const commKey of ROUND_COMMISSION_KEYS) {
    try {
      const raw = localStorage.getItem(commKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      let changed = false;
      const nextMap: Record<string, any> = {};
      for (const [entryKey, entryVal] of Object.entries(parsed)) {
        let remappedKey = entryKey;
        for (const prefix of ['2d-', '3d-', 'football-']) {
          if (entryKey.startsWith(prefix)) {
            const rawId = entryKey.slice(prefix.length);
            if (idMap[rawId]) {
              remappedKey = `${prefix}${idMap[rawId]}`;
              changed = true;
            }
            break;
          }
        }
        if (!(remappedKey in nextMap) || remappedKey === entryKey) {
          nextMap[remappedKey] = entryVal;
        }
      }
      if (changed && !saveStoredData(commKey, nextMap)) {
        allSaved = false;
      }
    } catch {
      // ignore malformed data
    }
  }

  return allSaved;
}

export async function runIdMigration(): Promise<void> {
  if (localStorage.getItem(MIGRATION_DONE_KEY) === 'true') return;

  await createRestorePoint('before-migration');

  const newMap: Record<string, string> = {};

  // List of keys to scan
  const keysToScan = [
    STORAGE_KEYS.ROUNDS,
    STORAGE_KEYS.ROUNDS_2D,
    STORAGE_KEYS.VOUCHERS,
    STORAGE_KEYS.VOUCHERS_2D,
    STORAGE_KEYS.FORWARD_SLIPS,
    STORAGE_KEYS.FORWARD_SLIPS_2D,
    STORAGE_KEYS.MATCHES_FOOTBALL,
    STORAGE_KEYS.SLIPS_FOOTBALL,
    STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL,
    STORAGE_KEYS.LEAGUES_FOOTBALL,
    'shwe_mingalar_copied_raw_texts'
  ];

  // 1. Collect all existing IDs
  const collect = (data: any) => {
    if (!data) return;
    if (Array.isArray(data)) {
      data.forEach(item => {
        if (item && typeof item === 'object' && item.id && typeof item.id === 'string' && !item.id.includes('-')) {
          if (!newMap[item.id]) newMap[item.id] = generateUUID();
        }
        collect(item);
      });
    } else if (typeof data === 'object') {
      Object.values(data).forEach(collect);
    }
  };

  keysToScan.forEach(key => {
    const data = loadStoredData(key, []);
    collect(data);
  });

  // 2. Perform replacement
  const migrate = (data: any): any => {
    if (!data) return data;
    if (Array.isArray(data)) {
      return data.map(migrate);
    } else if (typeof data === 'object') {
      const newNode: any = { ...data };
      for (const [key, val] of Object.entries(newNode)) {
        if (key.endsWith('Id') && typeof val === 'string' && newMap[val]) {
          newNode[key] = newMap[val];
        } else if (key === 'id' && typeof val === 'string' && newMap[val]) {
          newNode[key] = newMap[val];
        } else {
          newNode[key] = migrate(val);
        }
      }
      return newNode;
    }
    return data;
  };

  // Apply migration and verify every save succeeded before marking done
  let allSaved = true;
  keysToScan.forEach(key => {
    const data = loadStoredData(key, []);
    const migratedData = migrate(data);
    if (!saveStoredData(key, migratedData)) {
      allSaved = false;
    }
  });

  // Update active round IDs if their IDs were migrated
  [STORAGE_KEYS.ACTIVE_ROUND_ID, STORAGE_KEYS.ACTIVE_ROUND_ID_2D].forEach(activeKey => {
    const rawActive = loadStoredData<string>(activeKey, '');
    if (rawActive && newMap[rawActive]) {
      if (!saveStoredData(activeKey, newMap[rawActive])) {
        allSaved = false;
      }
    }
  });

  if (!remapAuxiliaryReferences(newMap)) {
    allSaved = false;
  }

  // 3. Final Verification (Orphans - warn only so boot is never blocked)
  const verify = (node: any): boolean => {
    if (!node) return true;
    if (Array.isArray(node)) {
      return node.every(verify);
    } else if (typeof node === 'object') {
      for (const [key, val] of Object.entries(node)) {
        if (key.endsWith('Id') && typeof val === 'string') {
          if (val && !val.includes('-') && !newMap[val]) {
            console.warn('[idMigration] Non-UUID reference preserved:', key, val);
          }
        }
        verify(val);
      }
    }
    return true;
  };

  keysToScan.forEach(key => verify(loadStoredData(key, [])));

  if (!allSaved) {
    throw new Error('[idMigration] Failed to persist one or more migrated keys; migration NOT marked done.');
  }

  saveStoredData(MIGRATION_MAP_KEY, newMap);
  localStorage.setItem(MIGRATION_DONE_KEY, 'true');
}

/**
 * Non-destructive startup healer:
 * 1) Recovers empty primary ledger arrays from `${key}_backup` if backup has items.
 * 2) Re-maps any lingering legacy IDs found in `id_migration_map_v1`.
 */
export async function healMigratedReferencesAndBackups(): Promise<void> {
  if (typeof localStorage === 'undefined') return;

  const ledgerArrayKeys = [
    STORAGE_KEYS.ROUNDS,
    STORAGE_KEYS.ROUNDS_2D,
    STORAGE_KEYS.VOUCHERS,
    STORAGE_KEYS.VOUCHERS_2D,
    STORAGE_KEYS.FORWARD_SLIPS,
    STORAGE_KEYS.FORWARD_SLIPS_2D,
    STORAGE_KEYS.MATCHES_FOOTBALL,
    STORAGE_KEYS.SLIPS_FOOTBALL,
    STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL,
    STORAGE_KEYS.LEAGUES_FOOTBALL,
  ];

  // 1. Heal missing/corrupt or unexpectedly empty primary keys from *_backup mirrors
  //    (Never resurrect keys marked as intentionally empty via saveStoredData/saveBatchTransactional)
  for (const key of ledgerArrayKeys) {
    try {
      if (isKeyIntentionallyEmpty(key)) continue;

      const primaryRaw = localStorage.getItem(key);
      const backupRaw = localStorage.getItem(`${key}_backup`);
      if (!backupRaw) continue;

      const backupParsed = JSON.parse(backupRaw);
      if (!Array.isArray(backupParsed) || backupParsed.length === 0) continue;

      let primaryEmpty = !primaryRaw;
      if (primaryRaw) {
        try {
          const primaryParsed = JSON.parse(primaryRaw);
          if (Array.isArray(primaryParsed) && primaryParsed.length === 0) {
            primaryEmpty = true;
          }
        } catch {
          primaryEmpty = true;
        }
      }

      if (primaryEmpty) {
        console.warn(`[healBackups] Recovering empty primary "${key}" from "${key}_backup" (${backupParsed.length} items).`);
        saveStoredData(key, backupParsed);
      }
    } catch {
      // ignore parse errors on individual keys
    }
  }

  // 2. Apply any stored id_migration_map_v1 mappings to unmigrated references
  let idMap: Record<string, string> = {};
  try {
    const mapRaw = localStorage.getItem(MIGRATION_MAP_KEY);
    if (mapRaw) {
      const parsed = JSON.parse(mapRaw);
      if (parsed && typeof parsed === 'object') idMap = parsed;
    }
  } catch {
    return;
  }

  if (Object.keys(idMap).length === 0) return;

  const remapNode = (node: any): { changed: boolean; value: any } => {
    if (!node) return { changed: false, value: node };
    if (Array.isArray(node)) {
      let anyChanged = false;
      const mapped = node.map((item) => {
        const res = remapNode(item);
        if (res.changed) anyChanged = true;
        return res.value;
      });
      return { changed: anyChanged, value: anyChanged ? mapped : node };
    }
    if (typeof node === 'object') {
      let objChanged = false;
      const out: any = { ...node };
      for (const [k, v] of Object.entries(out)) {
        if ((k === 'id' || k.endsWith('Id')) && typeof v === 'string' && idMap[v]) {
          out[k] = idMap[v];
          objChanged = true;
        } else if (v && typeof v === 'object') {
          const nested = remapNode(v);
          if (nested.changed) {
            out[k] = nested.value;
            objChanged = true;
          }
        }
      }
      return { changed: objChanged, value: objChanged ? out : node };
    }
    return { changed: false, value: node };
  };

  for (const key of [...ledgerArrayKeys, 'shwe_mingalar_copied_raw_texts']) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const res = remapNode(parsed);
      if (res.changed) {
        saveStoredData(key, res.value);
      }
    } catch {
      // ignore
    }
  }

  for (const activeKey of [STORAGE_KEYS.ACTIVE_ROUND_ID, STORAGE_KEYS.ACTIVE_ROUND_ID_2D]) {
    try {
      const rawActive = loadStoredData<string>(activeKey, '');
      if (rawActive && idMap[rawActive]) {
        saveStoredData(activeKey, idMap[rawActive]);
      }
    } catch {
      // ignore
    }
  }

  remapAuxiliaryReferences(idMap);
}

