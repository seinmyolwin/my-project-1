// server/ownerAuth.ts
import crypto2 from "crypto";
import fs from "fs";
import path from "path";
var ITERATIONS = 31e4;
var KEYLEN = 32;
function authFilePath(dataDir) {
  return path.join(dataDir, "owner_auth.json");
}
var derive = (pin, saltHex, iterations) => crypto2.pbkdf2Sync(pin, Buffer.from(saltHex, "hex"), iterations, KEYLEN, "sha256").toString("hex");
function isSetup(dataDir) {
  return fs.existsSync(authFilePath(dataDir));
}
function setupOwnerAuth(dataDir, pin) {
  if (!/^\d{6}$/.test(pin)) throw new Error("PIN must be 6 digits");
  if (isSetup(dataDir)) return false;
  fs.mkdirSync(dataDir, { recursive: true });
  const salt = crypto2.randomBytes(16).toString("hex");
  const rec = { salt, hash: derive(pin, salt, ITERATIONS), iterations: ITERATIONS };
  fs.writeFileSync(authFilePath(dataDir), JSON.stringify(rec), { mode: 384 });
  return true;
}
function verifyOwnerAuth(dataDir, pin) {
  if (!isSetup(dataDir)) return "not-setup";
  const rec = JSON.parse(fs.readFileSync(authFilePath(dataDir), "utf-8"));
  const candidate = Buffer.from(derive(pin, rec.salt, rec.iterations), "hex");
  const expected = Buffer.from(rec.hash, "hex");
  return candidate.length === expected.length && crypto2.timingSafeEqual(candidate, expected);
}
function makeFailureThrottle(max, windowMs) {
  const fails = /* @__PURE__ */ new Map();
  return {
    blocked(key) {
      const now = Date.now();
      const list = (fails.get(key) || []).filter((t) => now - t < windowMs);
      fails.set(key, list);
      return list.length >= max;
    },
    fail(key) {
      const list = fails.get(key) || [];
      list.push(Date.now());
      fails.set(key, list);
    },
    reset(key) {
      fails.delete(key);
    }
  };
}

// server.ts
import express6 from "express";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import path3 from "path";
import fs3 from "fs";
import { fileURLToPath } from "url";
import rateLimit from "express-rate-limit";

// server/messagingHub.ts
import express from "express";
import crypto3 from "crypto";

// server/firestoreService.ts
import fs2 from "fs";
import path2 from "path";
var DATA_DIR = process.env.VERCEL || process.env.NODE_ENV === "production" ? "/tmp" : path2.resolve(process.cwd(), "data");
var MULTI_SHOP_STORE_FILE = path2.join(DATA_DIR, "messaging_shops.json");
var LOCAL_STORE_FILE = path2.join(DATA_DIR, "messaging_store.json");
try {
  if (!fs2.existsSync(DATA_DIR)) {
    fs2.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {
}
function getDefaultShopStore(shopId = "default") {
  return {
    shopId,
    telegram: {
      botToken: "8733288986:AAG4sx6QGOa4lHmJzE7ZB71HR2Mir09c3C8",
      channelId: "",
      accountName: "@smlssh_bot",
      webhookUrl: "",
      status: "connected",
      statusMessage: "Connected to @smlssh_bot",
      connectedAt: (/* @__PURE__ */ new Date()).toISOString(),
      botInfo: {
        id: 8733288986,
        username: "smlssh_bot",
        firstName: "smlssh_bot",
        canJoinGroups: true,
        canReadAllGroupMessages: true
      }
    },
    telegramOrders: []
  };
}
var multiShopCache = {};
function readAllShopsFromDisk() {
  try {
    if (fs2.existsSync(MULTI_SHOP_STORE_FILE)) {
      const content = fs2.readFileSync(MULTI_SHOP_STORE_FILE, "utf-8");
      const data = JSON.parse(content);
      if (data && typeof data === "object") return data;
    } else if (fs2.existsSync(LOCAL_STORE_FILE)) {
      const content = fs2.readFileSync(LOCAL_STORE_FILE, "utf-8");
      const legacy = JSON.parse(content);
      if (legacy && typeof legacy === "object") {
        const defStore = {
          shopId: "default",
          telegram: legacy.telegram || getDefaultShopStore("default").telegram,
          telegramOrders: legacy.telegramOrders || []
        };
        return { default: defStore };
      }
    }
  } catch (err) {
  }
  return {};
}
function writeAllShopsToDisk(shopsMap) {
  try {
    if (!fs2.existsSync(DATA_DIR)) {
      fs2.mkdirSync(DATA_DIR, { recursive: true });
    }
    const cleanedShops = {};
    for (const [id, shop] of Object.entries(shopsMap)) {
      const orders = Array.isArray(shop.telegramOrders) ? shop.telegramOrders.map((o) => {
        const { customerPhone, ...rest } = o;
        return rest;
      }) : [];
      cleanedShops[id] = {
        ...shop,
        shopId: id,
        telegramOrders: orders
      };
    }
    fs2.writeFileSync(MULTI_SHOP_STORE_FILE, JSON.stringify(cleanedShops, null, 2), "utf-8");
  } catch (err) {
  }
}
async function loadShopStore(shopId = "default") {
  if (!multiShopCache || Object.keys(multiShopCache).length === 0) {
    multiShopCache = readAllShopsFromDisk();
  }
  const id = shopId && shopId.trim() ? shopId.trim() : "default";
  if (!multiShopCache[id]) {
    multiShopCache[id] = getDefaultShopStore(id);
    writeAllShopsToDisk(multiShopCache);
  }
  return multiShopCache[id];
}
async function saveShopStore(shopId = "default", shopData) {
  const id = shopId && shopId.trim() ? shopId.trim() : "default";
  if (!multiShopCache) multiShopCache = {};
  multiShopCache[id] = shopData;
  writeAllShopsToDisk(multiShopCache);
}
async function getAllShopStores() {
  if (!multiShopCache || Object.keys(multiShopCache).length === 0) {
    multiShopCache = readAllShopsFromDisk();
  }
  return multiShopCache;
}

// src/utils/twoDLotteryUtils.ts
import * as XLSX2 from "xlsx";

// src/utils/lotteryUtils.ts
import * as XLSX from "xlsx";

// src/utils/moneyUtils.ts
function getLocalDateString(d = /* @__PURE__ */ new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// src/utils/thaiLotteryApi.ts
function toDateStr(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function formatDrawDateName(d) {
  const day = String(d.getDate()).padStart(2, "0");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mon = months[d.getMonth()] || "Oct";
  const yr = d.getFullYear();
  return `${day}-${mon}-${yr}`;
}
function generateUpToDate2DRounds(defaultMultiplier, defaultCommissionRate) {
  const today = /* @__PURE__ */ new Date();
  const rounds = [];
  const todayLocalStr = getLocalDateString(today);
  const startBoundary = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 45, 12, 0, 0);
  const startDateStr = toDateStr(startBoundary);
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0);
  while (true) {
    const dateStr = toDateStr(current);
    if (dateStr < startDateStr) {
      break;
    }
    const dayOfWeek = current.getDay();
    const dateLabel = formatDrawDateName(current);
    const isToday = dateStr === todayLocalStr;
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      rounds.push({
        id: `round-2d-${dateStr}-eve`,
        name: `${dateLabel} (\u100A\u1014\u1031 04:30 PM)`,
        drawDate: dateStr,
        session: "evening",
        closingTime: "16:25",
        status: isToday ? "open" : "closed",
        winningNumber: void 0,
        multiplier: defaultMultiplier,
        // owner setting; undefined blocks ticket entry
        commissionRate: defaultCommissionRate,
        // owner setting
        settledAt: void 0
      });
      rounds.push({
        id: `round-2d-${dateStr}-morn`,
        name: `${dateLabel} (\u1019\u1014\u1000\u103A 12:01 PM)`,
        drawDate: dateStr,
        session: "morning",
        closingTime: "12:00",
        status: isToday ? "open" : "closed",
        winningNumber: void 0,
        multiplier: defaultMultiplier,
        // owner setting; undefined blocks ticket entry
        commissionRate: defaultCommissionRate,
        // owner setting
        settledAt: void 0
      });
    }
    current.setDate(current.getDate() - 1);
  }
  return rounds;
}
function generateUpToDate3DRounds(defaultMultiplier = 600, defaultToddMultiplier = 100, defaultCommissionRate = 0) {
  const today = /* @__PURE__ */ new Date();
  const rounds = [];
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth();
  for (let mOffset = 0; mOffset < 8; mOffset++) {
    const targetMonthDate = new Date(currentYear, currentMonth - mOffset, 1);
    const y = targetMonthDate.getFullYear();
    const m = targetMonthDate.getMonth();
    const d16 = new Date(y, m, 16);
    const dateStr16 = toDateStr(d16);
    const label16 = formatDrawDateName(d16);
    rounds.push({
      id: `round-3d-${dateStr16}`,
      name: `${label16} (\u1021\u102D\u102F\u1038\u1005\u100A\u103A\u101C\u1031\u1038 \u1015\u103D\u1032\u1005\u1009\u103A)`,
      drawDate: dateStr16,
      closingTime: "15:00",
      status: "open",
      winningNumber: void 0,
      multiplier: defaultMultiplier,
      toddMultiplier: defaultToddMultiplier,
      commissionRate: defaultCommissionRate,
      settledAt: void 0
    });
    const d1 = new Date(y, m, 1);
    const dateStr1 = toDateStr(d1);
    const label1 = formatDrawDateName(d1);
    rounds.push({
      id: `round-3d-${dateStr1}`,
      name: `${label1} (\u1021\u102D\u102F\u1038\u1005\u100A\u103A\u101C\u1031\u1038 \u1015\u103D\u1032\u1005\u1009\u103A)`,
      drawDate: dateStr1,
      closingTime: "15:00",
      status: "open",
      winningNumber: void 0,
      multiplier: defaultMultiplier,
      toddMultiplier: defaultToddMultiplier,
      commissionRate: defaultCommissionRate,
      settledAt: void 0
    });
  }
  return rounds.sort((a, b) => new Date(b.drawDate).getTime() - new Date(a.drawDate).getTime());
}

// src/utils/storage.ts
var INITIAL_ROUNDS = generateUpToDate3DRounds();
var INITIAL_2D_ROUNDS = generateUpToDate2DRounds(80, 0);
if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {
  });
}
var INTENTIONAL_EMPTY_META_KEY = "shwe_storage_intentional_empty_v1";
function readIntentionalEmptyMeta() {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(INTENTIONAL_EMPTY_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function isKeyIntentionallyEmpty(key) {
  if (!key || key.endsWith("_backup") || key === INTENTIONAL_EMPTY_META_KEY) return false;
  const meta = readIntentionalEmptyMeta();
  return Boolean(meta[key]);
}
function buildNextIntentionalEmptyMetaString(entries) {
  const meta = readIntentionalEmptyMeta();
  let changed = false;
  for (const [key, value] of entries) {
    if (!key || key.endsWith("_backup") || key === INTENTIONAL_EMPTY_META_KEY) continue;
    const isEmptyArray = Array.isArray(value) && value.length === 0;
    if (isEmptyArray) {
      meta[key] = (/* @__PURE__ */ new Date()).toISOString();
      changed = true;
    } else if (key in meta) {
      delete meta[key];
      changed = true;
    }
  }
  return changed ? JSON.stringify(meta) : null;
}
function saveBatchTransactional(updates) {
  if (typeof localStorage === "undefined") return false;
  const entries = Object.entries(updates);
  if (entries.length === 0) return true;
  let serializedEntries = [];
  try {
    serializedEntries = entries.map(([key, value]) => ({ key, value, str: JSON.stringify(value) }));
  } catch (serializeErr) {
    console.error("Atomic batch save serialization failed:", serializeErr);
    return false;
  }
  const snapshots = {};
  let previousMetaRaw = null;
  try {
    for (const { key } of serializedEntries) {
      const writeBackup = !key.endsWith("_backup") && key !== INTENTIONAL_EMPTY_META_KEY;
      snapshots[key] = {
        primary: localStorage.getItem(key),
        backup: writeBackup ? localStorage.getItem(`${key}_backup`) : null,
        writeBackup
      };
    }
    previousMetaRaw = localStorage.getItem(INTENTIONAL_EMPTY_META_KEY);
  } catch {
    return false;
  }
  const rollbackAll = (keysToRevert) => {
    for (const key of keysToRevert) {
      const snap = snapshots[key];
      if (!snap) continue;
      try {
        if (snap.primary !== null) localStorage.setItem(key, snap.primary);
        else localStorage.removeItem(key);
      } catch (rollbackErr) {
        console.error(`Batch primary rollback failed for ${key}:`, rollbackErr);
      }
      if (snap.writeBackup) {
        try {
          if (snap.backup !== null) localStorage.setItem(`${key}_backup`, snap.backup);
          else localStorage.removeItem(`${key}_backup`);
        } catch (rollbackErr) {
          console.error(`Batch backup rollback failed for ${key}:`, rollbackErr);
        }
      }
    }
    try {
      if (previousMetaRaw !== null) localStorage.setItem(INTENTIONAL_EMPTY_META_KEY, previousMetaRaw);
      else localStorage.removeItem(INTENTIONAL_EMPTY_META_KEY);
    } catch {
    }
  };
  const attemptedKeys = [];
  try {
    for (const { key, str } of serializedEntries) {
      attemptedKeys.push(key);
      localStorage.setItem(key, str);
      if (snapshots[key].writeBackup) {
        localStorage.setItem(`${key}_backup`, str);
      }
    }
    const nextMetaStr = buildNextIntentionalEmptyMetaString(entries);
    if (nextMetaStr !== null) {
      localStorage.setItem(INTENTIONAL_EMPTY_META_KEY, nextMetaStr);
    }
    return true;
  } catch (err) {
    console.error("Atomic batch save failed! Reverting all modified storage keys...", err);
    rollbackAll(attemptedKeys);
    const totalBytes = serializedEntries.reduce((sum, e) => sum + e.key.length + e.str.length, 0);
    if (totalBytes > 5e4) {
      const fallbackAttempted = [];
      try {
        for (const { key } of serializedEntries) {
          fallbackAttempted.push(key);
          if (snapshots[key].writeBackup) {
            localStorage.removeItem(`${key}_backup`);
          }
        }
        for (const { key, str } of serializedEntries) {
          localStorage.setItem(key, str);
        }
        const nextMetaStr = buildNextIntentionalEmptyMetaString(entries);
        if (nextMetaStr !== null) {
          localStorage.setItem(INTENTIONAL_EMPTY_META_KEY, nextMetaStr);
        }
        for (const { key, str } of serializedEntries) {
          if (localStorage.getItem(key) !== str) {
            throw new Error(`Batch primary-only verification failed for "${key}"`);
          }
        }
        console.warn(`[Storage] Saved large batch (${totalBytes} bytes) primary-only due to tight localStorage quota.`);
        return true;
      } catch (fallbackErr) {
        console.error("Atomic batch primary-only fallback failed! Reverting...", fallbackErr);
        rollbackAll(fallbackAttempted);
      }
    }
    return false;
  }
}
function saveRawBatchTransactional(rawUpdates, options) {
  if (typeof localStorage === "undefined") return false;
  const entries = Object.entries(rawUpdates);
  const keysToRemove = Array.from(new Set(options?.keysToRemove || [])).filter(
    (k) => k && !(k in rawUpdates) && !k.endsWith("_backup") && k !== INTENTIONAL_EMPTY_META_KEY
  );
  const extraBackupMirrors = Array.from(new Set(options?.extraBackupMirrorsToClear || [])).filter(
    (k) => k && !k.endsWith("_backup") && k !== INTENTIONAL_EMPTY_META_KEY
  );
  if (entries.length === 0 && keysToRemove.length === 0) return true;
  const allTrackedKeys = Array.from(/* @__PURE__ */ new Set([...entries.map(([k]) => k), ...keysToRemove, ...extraBackupMirrors]));
  const snapshots = {};
  let previousMetaRaw = null;
  try {
    for (const key of allTrackedKeys) {
      const writeBackup = !key.endsWith("_backup") && key !== INTENTIONAL_EMPTY_META_KEY;
      snapshots[key] = {
        primary: localStorage.getItem(key),
        backup: writeBackup ? localStorage.getItem(`${key}_backup`) : null,
        writeBackup
      };
    }
    previousMetaRaw = localStorage.getItem(INTENTIONAL_EMPTY_META_KEY);
  } catch {
    return false;
  }
  const skipBackupMirror = Boolean(options?.skipBackupMirror);
  const attemptedKeys = [];
  try {
    const orderedEntries = [
      ...entries.filter(([k]) => !k.endsWith("_backup") && k !== INTENTIONAL_EMPTY_META_KEY),
      ...skipBackupMirror ? [] : entries.filter(([k]) => k.endsWith("_backup")),
      ...entries.filter(([k]) => k === INTENTIONAL_EMPTY_META_KEY)
    ];
    if (skipBackupMirror) {
      for (const k of allTrackedKeys) {
        if (snapshots[k]?.writeBackup) {
          attemptedKeys.push(k);
          localStorage.removeItem(`${k}_backup`);
        }
      }
    }
    for (const [key, rawStr] of orderedEntries) {
      attemptedKeys.push(key);
      localStorage.setItem(key, rawStr);
      if (!skipBackupMirror && snapshots[key].writeBackup && !(`${key}_backup` in rawUpdates)) {
        localStorage.setItem(`${key}_backup`, rawStr);
      }
    }
    for (const rmKey of keysToRemove) {
      attemptedKeys.push(rmKey);
      localStorage.removeItem(rmKey);
      if (snapshots[rmKey].writeBackup) {
        localStorage.removeItem(`${rmKey}_backup`);
      }
    }
    if (!(INTENTIONAL_EMPTY_META_KEY in rawUpdates)) {
      const metaEntries = [];
      for (const [key, rawStr] of entries) {
        if (!key || key.endsWith("_backup") || key === INTENTIONAL_EMPTY_META_KEY) continue;
        try {
          metaEntries.push([key, JSON.parse(rawStr)]);
        } catch {
          metaEntries.push([key, rawStr]);
        }
      }
      for (const rmKey of keysToRemove) {
        metaEntries.push([rmKey, null]);
      }
      const nextMetaStr = buildNextIntentionalEmptyMetaString(metaEntries);
      if (nextMetaStr !== null) {
        localStorage.setItem(INTENTIONAL_EMPTY_META_KEY, nextMetaStr);
      }
    }
    if (!options?.skipVerify) {
      for (const [key, rawStr] of orderedEntries) {
        if (localStorage.getItem(key) !== rawStr) {
          throw new Error(`Read-back verification failed for key "${key}"`);
        }
      }
      for (const rmKey of keysToRemove) {
        if (localStorage.getItem(rmKey) !== null) {
          throw new Error(`Removal verification failed for key "${rmKey}"`);
        }
      }
    }
    return true;
  } catch (err) {
    console.error("Atomic raw batch save failed! Reverting all modified storage keys...", err);
    for (const key of Array.from(new Set(attemptedKeys))) {
      const snap = snapshots[key];
      if (!snap) continue;
      try {
        if (snap.primary !== null) localStorage.setItem(key, snap.primary);
        else localStorage.removeItem(key);
      } catch (rollbackErr) {
        console.error(`Raw batch primary rollback failed for ${key}:`, rollbackErr);
      }
      if (snap.writeBackup) {
        try {
          if (snap.backup !== null) localStorage.setItem(`${key}_backup`, snap.backup);
          else localStorage.removeItem(`${key}_backup`);
        } catch (rollbackErr) {
          console.error(`Raw batch backup rollback failed for ${key}:`, rollbackErr);
        }
      }
    }
    try {
      if (previousMetaRaw !== null) localStorage.setItem(INTENTIONAL_EMPTY_META_KEY, previousMetaRaw);
      else localStorage.removeItem(INTENTIONAL_EMPTY_META_KEY);
    } catch {
    }
    return false;
  }
}

// src/utils/restorePoints.ts
var RESTORE_POINTS_LOCAL_KEY = "restore_points_v1";
var RESTORE_POINT_KEEP_KEY = "restore_point_keep_v1";
var RESTORE_POINT_KEEP_DEFAULT = 5;
var MemoryStorage = class {
  constructor() {
    this.store = /* @__PURE__ */ new Map();
  }
  getItem(key) {
    return this.store.get(key) ?? null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
  key(index) {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }
  get length() {
    return this.store.size;
  }
};
var memoryStorageInstance = new MemoryStorage();
function getStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      void window.localStorage.length;
      return window.localStorage;
    }
  } catch {
  }
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      void globalThis.localStorage.length;
      return globalThis.localStorage;
    }
  } catch {
  }
  return memoryStorageInstance;
}
async function computeSha256(str) {
  const subtle = typeof crypto !== "undefined" && crypto.subtle ? crypto.subtle : typeof globalThis !== "undefined" && globalThis.crypto?.subtle ? globalThis.crypto.subtle : null;
  if (subtle) {
    const data = new TextEncoder().encode(str);
    const hashBuffer = await subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h1 = 3735928559, h2 = 1103547991;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507);
  h1 ^= Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507);
  h2 ^= Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, "0");
}
function isInternalRestorePointKey(key) {
  if (!key) return false;
  return key === RESTORE_POINTS_LOCAL_KEY || key.startsWith("restore_point_");
}
function isAppKeyForDeletion(key) {
  if (!key) return false;
  if (isInternalRestorePointKey(key)) return false;
  if (key.includes("telegram")) return false;
  return key.startsWith("3d_ledger_") || key.startsWith("2d_ledger_") || key.startsWith("football_ledger_") || key === "period_closings_v1" || key === "shwe_period_reopen_audit_log" || key === "master_bookie_dealer_mode_v1" || key === "shwe_storage_intentional_empty_v1" || key.startsWith("voucher_counter_") || key.startsWith("forward_counter_") || key === "shwe_master_agents_list" || key === "bookie_custom_command_rules_v2" || key.startsWith("shwe_customer_commissions_") || key.startsWith("shwe_customer_commission_") || key.startsWith("shwe_round_customer_") || key.startsWith("shwe_upline_commission") || key.startsWith("shwe_round_upline_") || key.startsWith("shwe_mingalar_") || key.startsWith("quick_results") || key === "active_bookie_mode" || key.includes("rawclip") || key.includes("raw_text_clips") || key.includes("settings") || key.includes("security") || key.includes("_pin") || key.includes("_draft_") || key.includes("rule_confirmed") || key.startsWith("pre_migration_snapshot") || key.startsWith("pre_restore_snapshot") || key === "part1_migration_completed_v1";
}
function calculateBytes(keys) {
  let total = 0;
  for (const [k, v] of Object.entries(keys)) {
    if (typeof TextEncoder !== "undefined") {
      total += new TextEncoder().encode(k).length + new TextEncoder().encode(v).length;
    } else {
      total += Buffer.from(k, "utf-8").length + Buffer.from(v, "utf-8").length;
    }
  }
  return total;
}
function generateUUID() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    try {
      return crypto.randomUUID();
    } catch {
    }
  }
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = b[6] & 15 | 64;
  b[8] = b[8] & 63 | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function getRestorePointKeep() {
  try {
    const storage = getStorage();
    const stored = storage.getItem(RESTORE_POINT_KEEP_KEY);
    if (stored) {
      const parsed = parseInt(stored, 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    const settingsRaw = storage.getItem("3d_ledger_settings_v1");
    if (settingsRaw) {
      const s = JSON.parse(settingsRaw);
      if (s && typeof s.restorePointKeep === "number" && s.restorePointKeep > 0) {
        return s.restorePointKeep;
      }
    }
  } catch {
  }
  return RESTORE_POINT_KEEP_DEFAULT;
}
function setRestorePointKeep(count) {
  try {
    if (count > 0) {
      const storage = getStorage();
      storage.setItem(RESTORE_POINT_KEEP_KEY, String(count));
      const settingsRaw = storage.getItem("3d_ledger_settings_v1");
      if (settingsRaw) {
        const s = JSON.parse(settingsRaw);
        s.restorePointKeep = count;
        storage.setItem("3d_ledger_settings_v1", JSON.stringify(s));
      }
    }
  } catch {
  }
}
function openIndexedDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("IndexedDB not supported in current environment"));
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("IndexedDB open timed out"));
      }
    }, 1500);
    try {
      const req = indexedDB.open("shwe_mingalar_restore_db", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("restore_points")) {
          const store = db.createObjectStore("restore_points", { keyPath: "id" });
          store.createIndex("createdAt", "createdAt", { unique: false });
          store.createIndex("reason", "reason", { unique: false });
        }
      };
      req.onsuccess = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(req.result);
        }
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(req.error);
        }
      };
      req.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error("IndexedDB open blocked"));
        }
      };
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    }
  });
}
function getLocalStorageRestorePoints() {
  try {
    const storage = getStorage();
    const raw = storage.getItem(RESTORE_POINTS_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
  }
  return [];
}
function saveLocalStorageRestorePoints(points) {
  try {
    const storage = getStorage();
    storage.setItem(RESTORE_POINTS_LOCAL_KEY, JSON.stringify(points));
    return true;
  } catch (err) {
    console.warn("[RestorePoints] LocalStorage save failed:", err);
    return false;
  }
}
async function saveToIndexedDB(point) {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve) => {
      const tx = db.transaction("restore_points", "readwrite");
      const store = tx.objectStore("restore_points");
      store.put(point);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}
async function getFromIndexedDB(id) {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve) => {
      const tx = db.transaction("restore_points", "readonly");
      const store = tx.objectStore("restore_points");
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
async function listFromIndexedDB() {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve) => {
      const tx = db.transaction("restore_points", "readonly");
      const store = tx.objectStore("restore_points");
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}
async function deleteFromIndexedDB(id) {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve) => {
      const tx = db.transaction("restore_points", "readwrite");
      const store = tx.objectStore("restore_points");
      store.delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}
async function getRestorePoint(id) {
  const fromIDB = await getFromIndexedDB(id);
  if (fromIDB) return fromIDB;
  const list = getLocalStorageRestorePoints();
  return list.find((p) => p.id === id) || null;
}
async function listRestorePoints() {
  const byId = /* @__PURE__ */ new Map();
  try {
    const fromIDB = await listFromIndexedDB();
    if (Array.isArray(fromIDB)) {
      for (const p of fromIDB) {
        if (p && p.id) byId.set(p.id, p);
      }
    }
  } catch {
  }
  try {
    const fromLS = getLocalStorageRestorePoints();
    for (const p of fromLS) {
      if (p && p.id && !byId.has(p.id)) {
        byId.set(p.id, p);
      }
    }
  } catch {
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
async function deleteRestorePoint(id) {
  await deleteFromIndexedDB(id);
  const localList = getLocalStorageRestorePoints().filter((p) => p.id !== id);
  if (localList.length === 0) {
    try {
      getStorage().removeItem(RESTORE_POINTS_LOCAL_KEY);
    } catch {
    }
  } else {
    saveLocalStorageRestorePoints(localList);
  }
}
async function createRestorePoint(reason, meta) {
  const storage = getStorage();
  const keys = {};
  const excludedKeys = [];
  const redactedKeys = [];
  let redacted = false;
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && !isInternalRestorePointKey(k)) {
      if (k.includes("telegram")) {
        excludedKeys.push(k);
        continue;
      }
      const val = storage.getItem(k);
      if (val !== null) {
        let finalVal = val;
        if (val.includes("customerPhone")) {
          try {
            const obj = JSON.parse(val);
            let hasPhone = false;
            const traverse = (item) => {
              if (item && typeof item === "object") {
                Object.keys(item).forEach((key) => {
                  if (key === "customerPhone") {
                    item[key] = "";
                    hasPhone = true;
                  } else {
                    traverse(item[key]);
                  }
                });
              }
            };
            traverse(obj);
            if (hasPhone) {
              finalVal = JSON.stringify(obj);
              redacted = true;
              redactedKeys.push(k);
            }
          } catch {
          }
        }
        keys[k] = finalVal;
      }
    }
  }
  const keyCount = Object.keys(keys).length;
  const bytes = calculateBytes(keys);
  const id = generateUUID();
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  const appVersion = "3.0";
  const hashes = {};
  for (const [k, v] of Object.entries(keys)) {
    hashes[k] = await computeSha256(v);
  }
  const record = {
    id,
    createdAt,
    reason,
    appVersion,
    keyCount,
    bytes,
    keys,
    hashes,
    meta,
    excludedKeys,
    redacted,
    redactedKeys
  };
  const idbSaved = await saveToIndexedDB(record);
  const idbConfirmed = idbSaved ? await getFromIndexedDB(id) : null;
  if (idbConfirmed) {
    const existingLocal = getLocalStorageRestorePoints();
    for (const oldPt of existingLocal) {
      if (oldPt && oldPt.id && !await getFromIndexedDB(oldPt.id)) {
        await saveToIndexedDB(oldPt);
      }
    }
    if (record.bytes < 15e4) {
      const compactLocal = [record, ...existingLocal.filter((p) => p && p.id !== record.id && p.bytes < 15e4)].slice(0, 2);
      saveLocalStorageRestorePoints(compactLocal);
    } else {
      try {
        storage.removeItem(RESTORE_POINTS_LOCAL_KEY);
      } catch {
      }
    }
  } else {
    const localList = getLocalStorageRestorePoints();
    localList.unshift(record);
    if (!saveLocalStorageRestorePoints(localList)) {
      const trimmed = [record, ...localList.slice(1).filter((p) => p.reason !== "auto")].slice(0, 2);
      if (!saveLocalStorageRestorePoints(trimmed)) {
        saveLocalStorageRestorePoints([record]);
      }
    }
  }
  const verified = await getRestorePoint(id);
  if (!verified) {
    await deleteRestorePoint(id);
    throw new Error(`[RestorePoint] Verification failed: Point "${id}" could not be read back after write. Point deleted.`);
  }
  const verifiedKeys = Object.keys(verified.keys);
  if (verifiedKeys.length !== record.keyCount) {
    await deleteRestorePoint(id);
    throw new Error(
      `[RestorePoint] Verification failed: Point "${id}" key count mismatch. Expected: ${record.keyCount}, Got: ${verifiedKeys.length}. Corrupted point deleted.`
    );
  }
  if (verified.bytes !== record.bytes) {
    await deleteRestorePoint(id);
    throw new Error(
      `[RestorePoint] Verification failed: Point "${id}" bytes mismatch. Expected: ${record.bytes}, Got: ${verified.bytes}. Corrupted point deleted.`
    );
  }
  for (const [k, expectedVal] of Object.entries(record.keys)) {
    const verifiedVal = verified.keys[k];
    if (verifiedVal === void 0) {
      await deleteRestorePoint(id);
      throw new Error(`[RestorePoint] Verification failed: Key "${k}" missing in point "${id}". Corrupted point deleted.`);
    }
    const computedHash = await computeSha256(verifiedVal);
    const expectedHash = record.hashes?.[k];
    if (expectedHash && computedHash !== expectedHash) {
      await deleteRestorePoint(id);
      throw new Error(
        `[RestorePoint] Verification failed: SHA-256 mismatch for key "${k}". Expected hash: ${expectedHash}, Got: ${computedHash}. Corrupted point deleted.`
      );
    }
  }
  if (reason === "auto") {
    try {
      await pruneRestorePoints();
    } catch (pruneErr) {
      console.warn("[RestorePoint] Prune error:", pruneErr);
    }
  }
  return verified;
}
async function pruneRestorePoints() {
  const keep = getRestorePointKeep();
  const allPoints = await listRestorePoints();
  const autoPoints = allPoints.filter((p) => p.reason === "auto").sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  if (autoPoints.length <= keep) {
    return 0;
  }
  const toDelete = autoPoints.slice(keep);
  let deletedCount = 0;
  for (const p of toDelete) {
    await deleteRestorePoint(p.id);
    deletedCount++;
  }
  return deletedCount;
}
async function restoreFromRestorePoint(id) {
  const targetPoint = await getRestorePoint(id);
  if (!targetPoint) {
    throw new Error(`[RestorePoint] Point with ID "${id}" does not exist.`);
  }
  const storage = getStorage();
  await createRestorePoint("before-rollback", {
    targetId: id,
    targetReason: targetPoint.reason
  });
  const excludedSet = new Set(targetPoint.excludedKeys || []);
  const keysToRemove = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && isAppKeyForDeletion(k) && !excludedSet.has(k) && !(k in targetPoint.keys)) {
      keysToRemove.push(k);
    }
  }
  const ok = saveRawBatchTransactional(targetPoint.keys, { keysToRemove });
  if (!ok) {
    throw new Error("Restore failed and was safely rolled back: Storage write or verification error");
  }
  return {
    success: true,
    message: `Restore point ${id} (${targetPoint.reason}, ${targetPoint.createdAt}) \u1021\u102C\u1038 \u1021\u1031\u102C\u1004\u103A\u1019\u103C\u1004\u103A\u1005\u103D\u102C \u1015\u103C\u1014\u103A\u101C\u100A\u103A\u101E\u103D\u1004\u103A\u1038\u101A\u1030\u1015\u103C\u102E\u1038\u1015\u102B\u1015\u103C\u102E`,
    keyCount: targetPoint.keyCount,
    bytes: targetPoint.bytes
  };
}
var countActiveArrayItems = (raw) => {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter((item) => item && !item.deletedAt && item.status !== "cancelled").length;
  } catch {
    return 0;
  }
};
function summarizeKeysMap(keys) {
  const pickBestCount = (primaryKey) => Math.max(countActiveArrayItems(keys[primaryKey]), countActiveArrayItems(keys[`${primaryKey}_backup`]));
  const vouchers2D = pickBestCount("2d_ledger_vouchers_v1");
  const forwards2D = pickBestCount("2d_ledger_forward_slips_v1");
  const vouchers3D = pickBestCount("3d_ledger_vouchers_v1");
  const forwards3D = pickBestCount("3d_ledger_forward_slips_v1");
  const slipsFB = pickBestCount("football_ledger_slips_v1");
  const forwardsFB = pickBestCount("football_ledger_forward_slips_v1");
  return {
    vouchers2D,
    forwards2D,
    vouchers3D,
    forwards3D,
    slipsFB,
    forwardsFB,
    totalLedgerRecords: vouchers2D + forwards2D + vouchers3D + forwards3D + slipsFB + forwardsFB
  };
}
function listLocalEmergencySnapshots() {
  const storage = getStorage();
  const out = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k) continue;
    if (k.startsWith("pre_restore_snapshot_") || k.startsWith("pre_migration_snapshot") || k.startsWith("pre_phone_purge_snapshot")) {
      const raw = storage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const cleanKeys = {};
          for (const [subK, subV] of Object.entries(parsed)) {
            if (typeof subV === "string") cleanKeys[subK] = subV;
          }
          const tsNum = Number(k.replace("pre_restore_snapshot_", ""));
          const createdAt = !Number.isNaN(tsNum) && tsNum > 1e12 ? new Date(tsNum).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
          out.push({
            storageKey: k,
            createdAt,
            reason: k.startsWith("pre_restore_snapshot_") ? "pre-restore-snapshot" : k,
            keyCount: Object.keys(cleanKeys).length,
            keys: cleanKeys,
            summary: summarizeKeysMap(cleanKeys)
          });
        }
      } catch {
      }
    }
  }
  return out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
var recordTimestampMs = (item) => {
  if (!item || typeof item !== "object") return 0;
  return Date.parse(item.updatedAt || item.deletedAt || item.createdAt || "") || 0;
};
var isItemTombstoned = (item) => Boolean(item && (item.deletedAt || item.status === "cancelled"));
function mergeMirrorArraysSafely(primaryArr, backupArr) {
  const byId = /* @__PURE__ */ new Map();
  const noIdItems = [];
  for (const item of primaryArr) {
    if (!item) continue;
    if (item.id) byId.set(item.id, item);
    else noIdItems.push(item);
  }
  let recoverableItemsCount = 0;
  for (const bk of backupArr) {
    if (!bk || !bk.id) continue;
    const pr = byId.get(bk.id);
    if (!pr) {
      byId.set(bk.id, bk);
      if (!isItemTombstoned(bk)) {
        recoverableItemsCount++;
      }
      continue;
    }
    const prTomb = isItemTombstoned(pr);
    const bkTomb = isItemTombstoned(bk);
    const prTs = recordTimestampMs(pr);
    const bkTs = recordTimestampMs(bk);
    if (prTomb && !bkTomb) {
      if (bkTs > prTs && pr.updatedAt) {
        byId.set(bk.id, bk);
        recoverableItemsCount++;
      }
      continue;
    }
    if (!prTomb && !bkTomb && bkTs > prTs) {
      byId.set(bk.id, bk);
      recoverableItemsCount++;
    }
  }
  return {
    merged: [...Array.from(byId.values()), ...noIdItems],
    recoverableItemsCount
  };
}
function detectRecoverableBackupMirrors() {
  const storage = getStorage();
  const targetKeys = [
    "2d_ledger_vouchers_v1",
    "2d_ledger_forward_slips_v1",
    "3d_ledger_vouchers_v1",
    "3d_ledger_forward_slips_v1",
    "football_ledger_slips_v1",
    "football_ledger_forward_slips_v1"
  ];
  const mismatches = [];
  for (const k of targetKeys) {
    if (isKeyIntentionallyEmpty(k)) continue;
    const bk = `${k}_backup`;
    const primaryArr = parseArraySafe(storage.getItem(k));
    const backupArr = parseArraySafe(storage.getItem(bk));
    if (backupArr.length === 0) continue;
    const { recoverableItemsCount } = mergeMirrorArraysSafely(primaryArr, backupArr);
    if (recoverableItemsCount > 0) {
      mismatches.push({
        primaryKey: k,
        backupKey: bk,
        primaryCount: countActiveArrayItems(storage.getItem(k)),
        backupCount: countActiveArrayItems(storage.getItem(bk)),
        recoverableItemsCount
      });
    }
  }
  return mismatches;
}
async function recoverFromBackupMirrors() {
  const storage = getStorage();
  const mismatches = detectRecoverableBackupMirrors();
  if (mismatches.length === 0) {
    return { success: false, restoredCount: 0, message: "_backup \u1011\u1032\u1010\u103D\u1004\u103A \u1015\u103C\u1014\u103A\u101A\u1030\u1014\u102D\u102F\u1004\u103A\u101E\u1031\u102C \u1012\u1031\u1010\u102C\u1021\u1015\u102D\u102F \u1019\u1010\u103D\u1031\u1037\u1015\u102B" };
  }
  try {
    await createRestorePoint("before-rollback", { source: "backup-mirror-recovery" });
  } catch {
  }
  let restoredCount = 0;
  const updates = {};
  for (const m of mismatches) {
    const primaryArr = parseArraySafe(storage.getItem(m.primaryKey));
    const backupArr = parseArraySafe(storage.getItem(m.backupKey));
    const { merged, recoverableItemsCount } = mergeMirrorArraysSafely(primaryArr, backupArr);
    if (recoverableItemsCount > 0) {
      updates[m.primaryKey] = merged;
      restoredCount += recoverableItemsCount;
    }
  }
  if (Object.keys(updates).length === 0 || !saveBatchTransactional(updates)) {
    return { success: false, restoredCount: 0, message: "_backup \u1019\u103E \u1015\u103C\u1014\u103A\u101A\u1030\u101B\u102C\u1010\u103D\u1004\u103A Storage \u101E\u102D\u1019\u103A\u1038\u1006\u100A\u103A\u1038\u1019\u103E\u102F \u1019\u1021\u1031\u102C\u1004\u103A\u1019\u103C\u1004\u103A\u1015\u102B" };
  }
  return {
    success: true,
    restoredCount,
    message: `_backup \u1019\u103E \u1019\u103E\u1010\u103A\u1010\u1019\u103A\u1038 ${restoredCount} \u1001\u102F\u1000\u102D\u102F \u1018\u1031\u1038\u1000\u1004\u103A\u1038\u1005\u103D\u102C \u1015\u103C\u1014\u103A\u101C\u100A\u103A\u101B\u101A\u1030\u1015\u103C\u102E\u1038\u1015\u102B\u1015\u103C\u102E`
  };
}
var countTombstonedItems = (raw) => {
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter((item) => item && (Boolean(item.deletedAt) || item.status === "cancelled")).length;
  } catch {
    return 0;
  }
};
var parseArraySafe = (raw) => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
function inspectLiveStorageState() {
  const storage = getStorage();
  const defs = [
    { key: "2d_ledger_vouchers_v1", label: "\u1007\u102E\u1038\u1000\u103D\u1000\u103A \u1018\u1031\u102C\u1004\u103A\u1001\u103B\u102C" },
    { key: "2d_ledger_forward_slips_v1", label: "\u1007\u102E\u1038\u1000\u103D\u1000\u103A \u1021\u1011\u1000\u103A\u1010\u1004\u103A" },
    { key: "3d_ledger_vouchers_v1", label: "\u1021\u102D\u102F\u1038\u1005\u100A\u103A\u101C\u1031\u1038 \u1018\u1031\u102C\u1004\u103A\u1001\u103B\u102C" },
    { key: "3d_ledger_forward_slips_v1", label: "\u1021\u102D\u102F\u1038\u1005\u100A\u103A\u101C\u1031\u1038 \u1021\u1011\u1000\u103A\u1010\u1004\u103A" },
    { key: "football_ledger_slips_v1", label: "\u1018\u1031\u102C\u101C\u102F\u1036\u1038 \u1005\u101C\u1005\u103A" },
    { key: "football_ledger_forward_slips_v1", label: "\u1018\u1031\u102C\u101C\u102F\u1036\u1038 \u1021\u1011\u1000\u103A\u1010\u1004\u103A" }
  ];
  let totalActiveLedger = 0;
  let totalTombstonedLedger = 0;
  const buckets = defs.map(({ key, label }) => {
    const primaryRaw = storage.getItem(key);
    const backupRaw = storage.getItem(`${key}_backup`);
    const activeCount = countActiveArrayItems(primaryRaw);
    const backupActiveCount = countActiveArrayItems(backupRaw);
    const tombstonedCount = Math.max(countTombstonedItems(primaryRaw), countTombstonedItems(backupRaw));
    totalActiveLedger += activeCount;
    totalTombstonedLedger += tombstonedCount;
    return { key, label, activeCount, backupActiveCount, tombstonedCount };
  });
  for (const rk of ["2d_ledger_rounds_v1", "3d_ledger_rounds_v1"]) {
    const tCount = countTombstonedItems(storage.getItem(rk));
    totalTombstonedLedger += tCount;
  }
  const rawClipsStr = storage.getItem("shwe_mingalar_copied_raw_texts");
  const rawClipsActiveCount = countActiveArrayItems(rawClipsStr);
  const rawClipsTombstonedCount = countTombstonedItems(rawClipsStr);
  const unsettledRoundsWithData = [];
  const rounds2D = parseArraySafe(storage.getItem("2d_ledger_rounds_v1")).filter((r) => r && !r.deletedAt);
  const vouchers2D = parseArraySafe(storage.getItem("2d_ledger_vouchers_v1")).filter((v) => v && !v.deletedAt && v.status !== "cancelled");
  const forwards2D = parseArraySafe(storage.getItem("2d_ledger_forward_slips_v1")).filter((f) => f && !f.deletedAt);
  for (const r of rounds2D) {
    if (!r.winningNumber || String(r.winningNumber).trim() === "") {
      const vc = vouchers2D.filter((v) => v.roundId === r.id).length;
      const fc = forwards2D.filter((f) => f.roundId === r.id).length;
      if (vc > 0 || fc > 0) {
        unsettledRoundsWithData.push({
          mode: "2d",
          roundId: r.id,
          roundName: r.name || `${r.drawDate} \u1007\u102E\u1038\u1000\u103D\u1000\u103A`,
          drawDate: r.drawDate || "",
          status: r.status || "open",
          vouchersCount: vc,
          forwardsCount: fc
        });
      }
    }
  }
  const rounds3D = parseArraySafe(storage.getItem("3d_ledger_rounds_v1")).filter((r) => r && !r.deletedAt);
  const vouchers3D = parseArraySafe(storage.getItem("3d_ledger_vouchers_v1")).filter((v) => v && !v.deletedAt && v.status !== "cancelled");
  const forwards3D = parseArraySafe(storage.getItem("3d_ledger_forward_slips_v1")).filter((f) => f && !f.deletedAt);
  for (const r of rounds3D) {
    if (!r.winningNumber || String(r.winningNumber).trim() === "") {
      const vc = vouchers3D.filter((v) => v.roundId === r.id).length;
      const fc = forwards3D.filter((f) => f.roundId === r.id).length;
      if (vc > 0 || fc > 0) {
        unsettledRoundsWithData.push({
          mode: "3d",
          roundId: r.id,
          roundName: r.name || `${r.drawDate} \u1021\u102D\u102F\u1038\u1005\u100A\u103A\u101C\u1031\u1038`,
          drawDate: r.drawDate || "",
          status: r.status || "open",
          vouchersCount: vc,
          forwardsCount: fc
        });
      }
    }
  }
  return {
    buckets,
    totalActiveLedger,
    totalTombstonedLedger,
    rawClipsActiveCount,
    rawClipsTombstonedCount,
    unsettledRoundsWithData
  };
}
async function recoverTombstonedRecords() {
  const storage = getStorage();
  try {
    await createRestorePoint("before-rollback", { source: "tombstone-recovery" });
  } catch {
  }
  const keys = [
    "2d_ledger_rounds_v1",
    "2d_ledger_vouchers_v1",
    "2d_ledger_forward_slips_v1",
    "3d_ledger_rounds_v1",
    "3d_ledger_vouchers_v1",
    "3d_ledger_forward_slips_v1",
    "football_ledger_slips_v1",
    "football_ledger_forward_slips_v1"
  ];
  const batchUpdates = {};
  const restored2DRoundIds = /* @__PURE__ */ new Set();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let recoveredCount = 0;
  for (const k of keys) {
    const primaryArr = parseArraySafe(storage.getItem(k));
    const backupArr = parseArraySafe(storage.getItem(`${k}_backup`));
    const mergedById = /* @__PURE__ */ new Map();
    for (const item of [...backupArr, ...primaryArr]) {
      if (item && item.id) mergedById.set(item.id, item);
    }
    const sourceArr = mergedById.size > 0 ? Array.from(mergedById.values()) : primaryArr;
    let changed = false;
    const restored = sourceArr.map((item) => {
      if (!item) return item;
      const isTomb = Boolean(item.deletedAt) || item.status === "cancelled";
      if (!isTomb) return item;
      changed = true;
      recoveredCount++;
      if (k === "2d_ledger_rounds_v1" && item.id) {
        restored2DRoundIds.add(String(item.id));
      }
      const copy = { ...item, updatedAt: nowIso };
      delete copy.deletedAt;
      delete copy.deletedReason;
      delete copy.deletedBy;
      if (copy.status === "cancelled") {
        copy.status = "active";
      }
      return copy;
    });
    if (changed) {
      batchUpdates[k] = restored;
    }
  }
  if (restored2DRoundIds.size > 0) {
    const delRounds = parseArraySafe(storage.getItem("2d_ledger_deleted_rounds_v1"));
    const remainingDelRounds = delRounds.filter((rid) => !restored2DRoundIds.has(String(rid)));
    if (remainingDelRounds.length !== delRounds.length) {
      batchUpdates["2d_ledger_deleted_rounds_v1"] = remainingDelRounds;
    }
  }
  if (recoveredCount === 0) {
    return {
      success: false,
      recoveredCount: 0,
      message: "\u1016\u103B\u1000\u103A\u1019\u102D\u1011\u102C\u1038\u101E\u1031\u102C (Tombstoned) \u1019\u103E\u1010\u103A\u1010\u1019\u103A\u1038 \u1019\u1010\u103D\u1031\u1037\u101B\u103E\u102D\u1015\u102B"
    };
  }
  if (!saveBatchTransactional(batchUpdates)) {
    return {
      success: false,
      recoveredCount: 0,
      message: "Tombstone \u1019\u103E\u1010\u103A\u1010\u1019\u103A\u1038\u1019\u103B\u102C\u1038 \u1015\u103C\u1014\u103A\u1016\u1031\u102C\u103A\u101B\u102C\u1010\u103D\u1004\u103A Storage \u101E\u102D\u1019\u103A\u1038\u1006\u100A\u103A\u1038\u1019\u103E\u102F \u1019\u1021\u1031\u102C\u1004\u103A\u1019\u103C\u1004\u103A\u1015\u102B"
    };
  }
  return {
    success: true,
    recoveredCount,
    message: `\u1016\u103B\u1000\u103A\u1019\u102D\u1011\u102C\u1038\u101E\u1031\u102C \u1019\u103E\u1010\u103A\u1010\u1019\u103A\u1038 ${recoveredCount} \u1001\u102F\u1000\u102D\u102F \u1021\u1031\u102C\u1004\u103A\u1019\u103C\u1004\u103A\u1005\u103D\u102C \u1015\u103C\u1014\u103A\u101C\u100A\u103A\u1016\u1031\u102C\u103A\u101A\u1030\u1015\u103C\u102E\u1038\u1015\u102B\u1015\u103C\u102E`
  };
}
if (typeof window !== "undefined") {
  window.__restorePoints = {
    list: listRestorePoints,
    restore: restoreFromRestorePoint,
    create: createRestorePoint,
    prune: pruneRestorePoints,
    getKeep: getRestorePointKeep,
    setKeep: setRestorePointKeep,
    listLocalEmergencySnapshots,
    detectRecoverableBackupMirrors,
    recoverFromBackupMirrors,
    inspectLiveStorageState,
    recoverTombstonedRecords
  };
}

// src/utils/commandRulesUtils.ts
var STORAGE_KEY_COMMAND_RULES = "bookie_custom_command_rules_v2";
var DEFAULT_COMMAND_RULES = [
  // ----------------------------------------------------
  // 2D Rules (ဇီးကွက် အမြဲတမ်းအတည် ဂဏန်းယူနည်းများ)
  // ----------------------------------------------------
  {
    id: "rule-2d-straight",
    module: "2d",
    name: "\u1012\u1032\u1037 (Direct / Straight \u1011\u102D\u102F\u1038\u1014\u100A\u103A\u1038)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u1012\u1032\u1037 [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038]=[\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1042\u1044 \u1012\u1032\u1037 \u1041\u1040\u1040\u1040 \u101E\u102D\u102F\u1037 \u1042\u1044=\u1041\u1040\u1040\u1040",
    exampleOutput: "\u1042\u1044 = \u1041,\u1040\u1040\u1040 \u1000\u103B\u1015\u103A (\u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A \u1041 \u1000\u103D\u1000\u103A)",
    description: '\u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1000\u103C\u102D\u102F\u1000\u103A\u101E\u100A\u1037\u103A\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1012\u1032\u1037" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1011\u102D\u102F\u1002\u100F\u1014\u103A\u1038\u1021\u1010\u102D\u102F\u1004\u103A\u1038 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u101A\u1030\u1015\u102B\u101E\u100A\u103A (\u1025\u1015\u1019\u102C: \u1042\u1044 -> 24)',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-rumble-r",
    module: "2d",
    name: "\u1021\u102C / R (Reversal \u1021\u1015\u103C\u1014\u103A\u1021\u101C\u103E\u1014\u103A \u101C\u103E\u100A\u1037\u103A\u1010\u103D\u1032\u101A\u1030\u1014\u100A\u103A\u1038)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u1021\u102C [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038] R [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1042\u1044 \u1021\u102C \u1045\u1040\u1040 \u101E\u102D\u102F\u1037 \u1042\u1044R \u1045\u1040\u1040",
    exampleOutput: "24=500, 42=500 (\u1021\u1015\u103C\u1014\u103A\u1021\u101C\u103E\u1014\u103A \u1042 \u1000\u103D\u1000\u103A)",
    description: '\u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1000\u103C\u102D\u102F\u1000\u103A\u101E\u100A\u1037\u103A\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1021\u102C" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1021\u1015\u103C\u1014\u103A\u1021\u101C\u103E\u1014\u103A\u1002\u100F\u1014\u103A\u1038\u1021\u102C\u1038\u101C\u102F\u1036\u1038 \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A (\u1025\u1015\u1019\u102C: \u1042\u1044 -> 24 42 \u104A \u1042\u1044 \u1043\u1045 -> 24 42 35 53)',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-break",
    module: "2d",
    name: "\u101B\u102D\u1010\u103A / \u1018\u101B\u102D\u1010\u103A (Break \u1015\u1031\u102B\u1004\u103A\u1038\u1001\u103C\u1004\u103A\u1038 \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u101B\u102D\u1010\u103A [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038] \u1018\u101B\u102D\u1010\u103A [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1045 \u1018\u101B\u102D\u1010\u103A \u1041\u1040\u1040\u1040 \u101E\u102D\u102F\u1037 5b1000",
    exampleOutput: "05, 14, 23, 32, 41, 50, 69, 78, 87, 96 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u101B\u102D\u1010\u103A" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1015\u1031\u102B\u1004\u103A\u1038\u1001\u103C\u1004\u103A\u1038\u1018\u101B\u102D\u1010\u103A \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A (\u1025\u1015\u1019\u102C: \u1045 -> \u1041\u1040 \u1000\u103D\u1000\u103A)',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-includes",
    module: "2d",
    name: "\u1021\u1015\u102B (Includes \u1015\u102B\u101D\u1004\u103A\u101E\u1031\u102C \u1041\u1049 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u1021\u1015\u102B [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038] \u1015\u102B [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1045 \u1021\u1015\u102B \u1041\u1040\u1040\u1040 \u101E\u102D\u102F\u1037 \u1045 \u1015\u102B \u1041\u1040\u1040\u1040",
    exampleOutput: "05, 15, 25, 35, 45, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 65, 75, 85, 95 (\u1041\u1049 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1021\u1015\u102B" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1011\u102D\u102F\u1002\u100F\u1014\u103A\u1038\u1015\u102B\u101D\u1004\u103A\u101E\u1031\u102C \u1041\u1049 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-head",
    module: "2d",
    name: "\u1011\u102D\u1015\u103A / \u1011\u102D\u1015\u103A\u1005\u102E\u1038 (Head \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u1011\u102D\u1015\u103A [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1041 \u1011\u102D\u1015\u103A \u1041\u1040\u1040\u1040",
    exampleOutput: "10, 11, 12, 13, 14, 15, 16, 17, 18, 19 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1011\u102D\u1015\u103A" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1011\u102D\u1015\u103A\u1005\u102E\u1038 \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-tail",
    module: "2d",
    name: "\u1015\u102D\u1010\u103A / \u1014\u1031\u102C\u1000\u103A\u1015\u102D\u1010\u103A (Tail \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038] \u1015\u102D\u1010\u103A [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1042 \u1015\u102D\u1010\u103A \u1041\u1040\u1040\u1040",
    exampleOutput: "02, 12, 22, 32, 42, 52, 62, 72, 82, 92 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1015\u102D\u1010\u103A" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1014\u1031\u102C\u1000\u103A\u1015\u102D\u1010\u103A \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-doubles",
    module: "2d",
    name: "\u1015\u1030\u1038 / \u1021\u1015\u1030\u1038 (Doubles \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "\u1015\u1030\u1038 [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A \u1021\u1015\u1030\u1038 [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1021\u1015\u1030\u1038 \u1041\u1040\u1040\u1040",
    exampleOutput: "00, 11, 22, 33, 44, 55, 66, 77, 88, 99 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '"\u1015\u1030\u1038" \u1014\u103E\u102D\u1015\u103A\u101C\u102D\u102F\u1000\u103A\u101E\u100A\u103A\u1014\u103E\u1004\u1037\u103A \u1021\u1015\u1030\u1038 \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "special_set"
  },
  {
    id: "rule-2d-power",
    module: "2d",
    name: "\u1015\u102B\u101D\u102B (Power Pairs \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "\u1015\u102B\u101D\u102B [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1015\u102B\u101D\u102B \u1041\u1040\u1040\u1040",
    exampleOutput: "05, 50, 16, 61, 27, 72, 38, 83, 49, 94 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '"\u1015\u102B\u101D\u102B" \u1014\u103E\u102D\u1015\u103A\u101C\u102D\u102F\u1000\u103A\u101E\u100A\u103A\u1014\u103E\u1004\u1037\u103A \u1015\u102B\u101D\u102B \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "special_set"
  },
  {
    id: "rule-2d-natkhat",
    module: "2d",
    name: "\u1014\u1000\u1039\u1001\u1010\u103A (Natkhat Pairs \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "\u1014\u1000\u1039\u1001\u1010\u103A [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1014\u1000\u1039\u1001\u1010\u103A \u1041\u1040\u1040\u1040",
    exampleOutput: "07, 70, 18, 81, 24, 42, 35, 53, 69, 96 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '"\u1014\u1000\u1039\u1001\u1010\u103A" \u1014\u103E\u102D\u1015\u103A\u101C\u102D\u102F\u1000\u103A\u101E\u100A\u103A\u1014\u103E\u1004\u1037\u103A \u1014\u1000\u1039\u1001\u1010\u103A \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "special_set"
  },
  {
    id: "rule-2d-brothers",
    module: "2d",
    name: "\u100A\u102E\u1000\u102D\u102F (Brothers / Sequential \u1042\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "\u100A\u102E\u1000\u102D\u102F [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u100A\u102E\u1000\u102D\u102F \u1041\u1040\u1040\u1040",
    exampleOutput: "01, 10, 12, 21, 23, 32, 34, 43, 45, 54, 56, 65, 67, 76, 78, 87, 89, 98, 90, 09 (\u1042\u1040 \u1000\u103D\u1000\u103A) \u1041\u1040\u1040\u1040 \u1005\u102E",
    description: '"\u100A\u102E\u1000\u102D\u102F" \u1014\u103E\u102D\u1015\u103A\u101C\u102D\u102F\u1000\u103A\u101E\u100A\u103A\u1014\u103E\u1004\u1037\u103A \u100A\u102E\u1000\u102D\u102F \u1042\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "special_set"
  },
  {
    id: "rule-2d-khway",
    module: "2d",
    name: "\u1001\u103D\u1031 (\u101B\u102D\u102F\u1038\u101B\u102D\u102F\u1038\u1001\u103D\u1031 - \u1021\u101B\u103E\u1031\u1037\u1019\u103E\u1021\u1014\u1031\u102C\u1000\u103A\u101E\u102D\u102F\u1037\u101E\u102C\u1010\u103D\u1032 \u1046 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031 [\u1000\u103C\u1031\u1038]",
    exampleInput: "1234 \u1001\u103D\u1031 500",
    exampleOutput: "12, 13, 14, 23, 24, 34 (\u1046 \u1000\u103D\u1000\u103A) \u1045\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1001\u103D\u1031" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u101B\u102D\u102F\u1038\u101B\u102D\u102F\u1038\u1001\u103D\u1031 \u1046 \u1000\u103D\u1000\u103A (\u1042\u1043\u1044\u1045\u1046 \u1006\u102D\u102F\u1015\u102B\u1000 \u1041\u1040 \u1000\u103D\u1000\u103A) \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-khway-puu",
    module: "2d",
    name: "\u1001\u103D\u1031\u1015\u1030\u1038 (\u1001\u103D\u1031 + \u1021\u1015\u1030\u1038\u1015\u102B \u1041\u1040 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031\u1015\u1030\u1038 [\u1000\u103C\u1031\u1038]",
    exampleInput: "1234 \u1001\u103D\u1031\u1015\u1030\u1038 500",
    exampleOutput: "12, 13, 14, 23, 24, 34, 11, 22, 33, 44 (\u1041\u1040 \u1000\u103D\u1000\u103A) \u1045\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1001\u103D\u1031\u1015\u1030\u1038" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1001\u103D\u1031 \u1046 \u1000\u103D\u1000\u103A + \u1021\u1015\u1030\u1038 \u1044 \u1000\u103D\u1000\u103A \u1015\u1031\u102B\u1004\u103A\u1038 \u1041\u1040 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-khway-r",
    module: "2d",
    name: "\u1001\u103D\u1031r / \u1001\u103D\u1031\u1021\u102C (\u1001\u103D\u1031\u1021\u102C \u101C\u103E\u100A\u1037\u103A\u1010\u103D\u1032 \u1041\u1042 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031r [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031\u1021\u102C [\u1000\u103C\u1031\u1038]",
    exampleInput: "1234 \u1001\u103D\u1031r 500 \u101E\u102D\u102F\u1037 1234 \u1001\u103D\u1031\u1021\u102C 500",
    exampleOutput: "12, 21, 13, 31, 14, 41, 23, 32, 24, 42, 34, 43 (\u1041\u1042 \u1000\u103D\u1000\u103A) \u1045\u1040\u1040 \u1005\u102E",
    description: '\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1001\u103D\u1031r" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1021\u1015\u103C\u1014\u103A\u1021\u101C\u103E\u1014\u103A\u101C\u103E\u100A\u1037\u103A\u1010\u103D\u1032 \u1041\u1042 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-khway-puu-r",
    module: "2d",
    name: "\u1001\u103D\u1031\u1015\u1030\u1038r / \u1001\u103D\u1031\u1015\u1030\u1038\u1021\u102C (\u1001\u103D\u1031 + \u1021\u1015\u1030\u1038 + \u1021\u102C \u1021\u1000\u102F\u1014\u103A\u1015\u102B \u1041\u1046 \u1000\u103D\u1000\u103A)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031\u1015\u1030\u1038r [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] \u1001\u103D\u1031\u1015\u1030\u1038\u1021\u102C [\u1000\u103C\u1031\u1038]",
    exampleInput: "1234 \u1001\u103D\u1031\u1015\u1030\u1038r 500",
    exampleOutput: "\u1001\u103D\u1031\u1021\u102C \u1041\u1042 \u1000\u103D\u1000\u103A + \u1021\u1015\u1030\u1038 \u1044 \u1000\u103D\u1000\u103A = \u1005\u102F\u1005\u102F\u1015\u1031\u102B\u1004\u103A\u1038 \u1041\u1046 \u1000\u103D\u1000\u103A (\u1045\u1040\u1040 \u1005\u102E)",
    description: '\u1002\u100F\u1014\u103A\u1038\u101B\u102D\u102F\u1000\u103A\u1015\u103C\u102E\u1038 "\u1001\u103D\u1031\u1015\u1030\u1038r" \u1014\u103E\u102D\u1015\u103A\u1015\u102B\u1000 \u1001\u103D\u1031\u1021\u102C \u1041\u1042 \u1000\u103D\u1000\u103A \u1014\u103E\u1004\u1037\u103A \u1021\u1015\u1030\u1038 \u1044 \u1000\u103D\u1000\u103A \u1021\u1000\u102F\u1014\u103A\u1015\u102B \u1041\u1046 \u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038\u1000\u103D\u1000\u103A\u1011\u1032 \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1015\u1031\u102B\u103A\u101C\u102C\u1015\u102B\u101E\u100A\u103A',
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-2d-ratio-slash",
    module: "2d",
    name: "\u1012\u1032\u1037 \u1014\u103E\u1004\u1037\u103A \u1021\u102C \u101E\u102E\u1038\u101E\u1014\u1037\u103A\u1001\u103D\u1032\u1011\u102D\u102F\u1038\u1001\u103C\u1004\u103A\u1038 [\u1048\u1040\u1040/\u1042\u1040\u1040]",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] [\u1012\u1032\u1037\u1000\u103C\u1031\u1038]/[\u1021\u102C\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1042\u1043 \u1044\u1045 \u1042\u1046 \u1048\u1040\u1040/\u1042\u1040\u1040",
    exampleOutput: "\u1042\u1043=\u1048\u1040\u1040, \u1044\u1045=\u1048\u1040\u1040, \u1042\u1046=\u1048\u1040\u1040 (\u1012\u1032\u1037) \u104A \u1043\u1042=\u1042\u1040\u1040, \u1045\u1044=\u1042\u1040\u1040, \u1046\u1042=\u1042\u1040\u1040 (\u1021\u102C)",
    description: "\u101B\u102D\u102F\u1000\u103A\u1011\u100A\u1037\u103A\u1011\u102C\u1038\u101E\u1031\u102C \u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038\u1000\u102D\u102F \u1015\u1011\u1019\u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038 (\u1048\u1040\u1040) \u1016\u103C\u1004\u1037\u103A \u1012\u1032\u1037\u101A\u1030\u1015\u103C\u102E\u1038\u104A \u104E\u1004\u103A\u1038\u1010\u102D\u102F\u1037\u104F \u1015\u103C\u1014\u103A\u101C\u103E\u100A\u1037\u103A (\u1021\u102C) \u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038\u1000\u102D\u102F \u1012\u102F\u1010\u102D\u101A\u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038 (\u1042\u1040\u1040) \u1016\u103C\u1004\u1037\u103A \u101E\u102E\u1038\u1001\u103C\u102C\u1038\u1001\u103D\u1032\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "ratio"
  },
  // 3D Rules
  {
    id: "rule-3d-ratio-slash",
    module: "3d",
    name: "\u1012\u1032\u1037 \u1014\u103E\u1004\u1037\u103A \u1015\u1010\u103A\u101C\u100A\u103A\u1000\u103B\u1014\u103A \u1001\u103D\u1032\u1011\u102D\u102F\u1038\u1001\u103C\u1004\u103A\u1038 [\u1041\u1040\u1040\u1040/\u1045\u1040\u1040]",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038]=[\u1012\u1032\u1037\u1000\u103C\u1031\u1038]r[\u1000\u103B\u1014\u103A\u1015\u1010\u103A\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037 [\u1002\u100F\u1014\u103A\u1038]-[\u1012\u1032\u1037\u1000\u103C\u1031\u1038]-R[\u1000\u103B\u1014\u103A\u1015\u1010\u103A\u1000\u103C\u1031\u1038]",
    exampleInput: "108=5000r2000 \u101E\u102D\u102F\u1037 121=5000r2500 \u101E\u102D\u102F\u1037 \u1043\u1041\u1042-\u1045\u1040\u1040\u1040-R200",
    exampleOutput: "108=5000 (\u1012\u1032\u1037)\u104A \u1000\u103B\u1014\u103A \u1045 \u1000\u103D\u1000\u103A=2000 \u1005\u102E / 121=5000 (\u1012\u1032\u1037)\u104A \u1000\u103B\u1014\u103A \u1042 \u1000\u103D\u1000\u103A=2500 \u1005\u102E",
    description: "\u1043 \u101C\u102F\u1036\u1038\u1002\u100F\u1014\u103A\u1038\u1000\u102D\u102F \u101B\u103E\u1031\u1037\u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1016\u103C\u1004\u1037\u103A \u1012\u1032\u1037\u101A\u1030\u1015\u103C\u102E\u1038\u104A \u1014\u1031\u102C\u1000\u103A\u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1000\u102D\u102F \u1000\u103B\u1014\u103A\u1015\u1010\u103A\u101C\u100A\u103A\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038\u1021\u1010\u103D\u1000\u103A\u101E\u102C \u1001\u103D\u1032\u101A\u1030\u1015\u102B\u101E\u100A\u103A (=, -, /, r, R, @ \u1021\u102C\u1038\u101C\u102F\u1036\u1038 \u1021\u1010\u1030\u1010\u1030\u1016\u103C\u1005\u103A\u101E\u100A\u103A)",
    isCustom: false,
    isEnabled: true,
    category: "ratio"
  },
  {
    id: "rule-3d-rumble-all",
    module: "3d",
    name: "\u1015\u1010\u103A\u101C\u100A\u103A / \u1021\u102C / R (Permutation \u1001\u103D\u1031\u1021\u102C\u1038\u101C\u102F\u1036\u1038)",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038]-R[\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037 [\u1002\u100F\u1014\u103A\u1038] -R[\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037 [\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038] R [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1049\u1045\u1042 \u1049\u1040\u1047-\u1045\u1042\u1047-\u1044\u1042\u1047-\u1044\u1042\u1048-\u1044\u1042\u1049-R200 \u101E\u102D\u102F\u1037 \u1049\u1045\u1042 -R500",
    exampleOutput: "\u1002\u100F\u1014\u103A\u1038\u1021\u102C\u1038\u101C\u102F\u1036\u1038\u104F \u1015\u1010\u103A\u101C\u100A\u103A\u1001\u103D\u1031\u1021\u1000\u102F\u1014\u103A \u1010\u1005\u103A\u1000\u103D\u1000\u103A\u101C\u103B\u103E\u1004\u103A \u101E\u1010\u103A\u1019\u103E\u1010\u103A\u1000\u103C\u1031\u1038\u1005\u102E",
    description: "\u1043 \u101C\u102F\u1036\u1038\u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038\u104F \u1016\u103C\u1005\u103A\u1014\u102D\u102F\u1004\u103A\u101E\u1019\u103B\u103E \u1021\u101C\u103E\u100A\u1037\u103A\u1021\u102C\u1038\u101C\u102F\u1036\u1038 (\u1046 \u1001\u103D\u1031 \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A \u1021\u1015\u1030\u1038\u1015\u102B\u1015\u102B\u1000 \u1043 \u1001\u103D\u1031) \u1000\u102D\u102F \u1021\u1015\u103C\u100A\u1037\u103A\u1021\u101D \u1005\u102C\u101B\u1004\u103A\u1038\u101E\u103D\u1004\u103A\u1038\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  {
    id: "rule-3d-straight-batch",
    module: "3d",
    name: "\u1012\u1032\u1037 \u101E\u102E\u1038\u101E\u1014\u1037\u103A / \u1021\u1005\u1000\u103A\u1001\u1036 / \u1000\u103D\u1004\u103A\u1038\u1005\u1000\u103D\u1004\u103A\u1038\u1015\u102D\u1010\u103A \u1021\u1019\u103C\u1014\u103A\u1005\u102C\u101B\u1004\u103A\u1038\u101E\u103D\u1004\u103A\u1038\u1001\u103C\u1004\u103A\u1038",
    syntaxPattern: "[\u1002\u100F\u1014\u103A\u1038].[\u1002\u100F\u1014\u103A\u1038].([\u1000\u103C\u1031\u1038]) \u101E\u102D\u102F\u1037 [\u1002\u100F\u1014\u103A\u1038]===[\u1000\u103C\u1031\u1038] [\u1021\u1019\u100A\u103A]",
    exampleInput: "111.222.333.(300)\n777.(1000)\n685===1000. \u1000\u102D\u102F\u1019\u103B\u102D\u102F\u1038\u1000\u102D\u102F",
    exampleOutput: "111,222,333=300 \u1005\u102E\u104A 777=1000\u104A 685=1000 (\u1014\u1031\u102C\u1000\u103A\u1006\u1000\u103A\u1010\u103D\u1032\u1021\u1019\u100A\u103A\u1019\u103B\u102C\u1038\u1000\u102D\u102F \u1021\u101C\u102D\u102F\u1021\u101C\u103B\u1031\u102C\u1000\u103A \u1000\u103B\u1031\u102C\u103A\u1015\u1031\u1038\u101E\u100A\u103A)",
    description: "\u1021\u1005\u1000\u103A(.)/\u1019\u103B\u1009\u103A\u1038\u1010\u102D\u102F(--)/\u100A\u102E\u1019\u103B\u103E\u1001\u103C\u1004\u103A\u1038(===) \u1001\u1036\u104D \u101B\u1031\u1038\u101E\u1031\u102C \u1002\u100F\u1014\u103A\u1038\u1019\u103B\u102C\u1038\u104A \u1014\u1031\u102C\u1000\u103A\u101C\u102D\u102F\u1004\u103A\u1038\u1000\u103D\u1004\u103A\u1038\u1005\u1000\u103D\u1004\u103A\u1038\u1015\u102D\u1010\u103A (300) \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1019\u103B\u102C\u1038\u1014\u103E\u1004\u1037\u103A \u1021\u1006\u102F\u1036\u1038\u101E\u1010\u103A customer \u1021\u1019\u100A\u103A\u1015\u102B \u1005\u102C\u101E\u102C\u1038\u1019\u103B\u102C\u1038\u1000\u102D\u102F \u1010\u102D\u1000\u103B\u1005\u103D\u102C \u1016\u1010\u103A\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "combination"
  },
  // Football Rules
  {
    id: "rule-fb-body-single",
    module: "football",
    name: "\u1018\u1031\u102C\u103A\u1012\u102E \u1021\u1019\u103C\u1014\u103A\u1011\u102D\u102F\u1038\u1001\u103C\u1004\u103A\u1038 (Body Bet Command)",
    syntaxPattern: "[\u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A] [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A] Body [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1019\u1014\u103A\u101A\u1030 5000",
    exampleOutput: "\u1019\u1014\u103A\u101A\u1030 (Body) - \u1045,\u1040\u1040\u1040 \u1000\u103B\u1015\u103A",
    description: "\u1015\u103D\u1032\u1005\u1009\u103A\u1019\u103B\u102C\u1038\u1011\u1032\u1019\u103E \u101E\u1000\u103A\u1006\u102D\u102F\u1004\u103A\u101B\u102C \u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A\u1000\u102D\u102F \u1021\u101C\u102D\u102F\u1021\u101C\u103B\u1031\u102C\u1000\u103A \u101B\u103E\u102C\u1016\u103D\u1031\u1015\u103C\u102E\u1038 \u1021\u1006\u102D\u102F\u1015\u102B\u1021\u101E\u1004\u103A\u1038\u104F \u1018\u1031\u102C\u103A\u1012\u102E\u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1021\u1016\u103C\u1005\u103A \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "football"
  },
  {
    id: "rule-fb-over-under",
    module: "football",
    name: "\u1002\u102D\u102F\u1038\u1015\u1031\u102B\u1004\u103A\u1038 \u1021\u1015\u1031\u102B\u103A / \u1021\u1031\u102C\u1000\u103A (Over / Under Command)",
    syntaxPattern: "[\u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A] Over/\u1021\u1015\u1031\u102B\u103A [\u1000\u103C\u1031\u1038] \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A [\u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A] Under/\u1021\u1031\u102C\u1000\u103A [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1019\u1014\u103A\u101A\u1030 Over 5000\nChelsea \u1021\u1031\u102C\u1000\u103A 3000",
    exampleOutput: "\u1019\u1014\u103A\u101A\u1030\u1015\u103D\u1032 \u1002\u102D\u102F\u1038\u1015\u1031\u102B\u1004\u103A\u1038 \u1021\u1015\u1031\u102B\u103A \u1045\u1040\u1040\u1040\u104A Chelsea \u1015\u103D\u1032 \u1002\u102D\u102F\u1038\u1015\u1031\u102B\u1004\u103A\u1038 \u1021\u1031\u102C\u1000\u103A \u1043\u1040\u1040\u1040",
    description: "\u101E\u1010\u103A\u1019\u103E\u1010\u103A\u1015\u103D\u1032\u1005\u1009\u103A\u104F \u101E\u1010\u103A\u1019\u103E\u1010\u103A\u1002\u102D\u102F\u1038\u1015\u1031\u102B\u1004\u103A\u1038\u101C\u102D\u102F\u1004\u103A\u1038\u1021\u1010\u102D\u102F\u1004\u103A\u1038 \u1021\u1015\u1031\u102B\u103A (Over) \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A \u1021\u1031\u102C\u1000\u103A (Under) \u1000\u102D\u102F \u101B\u103D\u1031\u1038\u1001\u103B\u101A\u103A\u1005\u102C\u101B\u1004\u103A\u1038\u101E\u103D\u1004\u103A\u1038\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "football"
  },
  {
    id: "rule-fb-parlay-maung",
    module: "football",
    name: "\u1019\u1031\u102C\u1004\u103A\u1038\u1021\u1010\u103D\u1032\u101C\u102D\u102F\u1000\u103A \u1021\u1019\u103C\u1014\u103A\u1011\u102D\u102F\u1038\u1001\u103C\u1004\u103A\u1038 (Mix Parlay Command)",
    syntaxPattern: "[\u1021\u101E\u1004\u103A\u1038\u1041] [\u1021\u101E\u1004\u103A\u1038\u1042] [\u1021\u101E\u1004\u103A\u1038\u1043] [\u1000\u103C\u1031\u1038]",
    exampleInput: "\u1019\u1014\u103A\u101A\u1030 \u1001\u103B\u1032\u101C\u103A\u1006\u102E\u1038 \u1021\u102C\u1006\u1004\u103A\u1014\u101A\u103A 3000",
    exampleOutput: "\u1043 \u101E\u1004\u103A\u1038\u1019\u1031\u102C\u1004\u103A\u1038 (\u1019\u1014\u103A\u101A\u1030 + \u1001\u103B\u1032\u101C\u103A\u1006\u102E\u1038 + \u1021\u102C\u1006\u1004\u103A\u1014\u101A\u103A) - \u1043,\u1040\u1040\u1040 \u1000\u103B\u1015\u103A",
    description: "\u1021\u101E\u1004\u103A\u1038\u1021\u1019\u100A\u103A\u1019\u103B\u102C\u1038\u1005\u103D\u102C\u1000\u102D\u102F \u1010\u1005\u103A\u1000\u103C\u1031\u102C\u1004\u103A\u1038\u1010\u100A\u103A\u1038 \u101B\u102D\u102F\u1000\u103A\u1011\u100A\u1037\u103A\u104D \u1019\u1031\u102C\u1004\u103A\u1038\u1010\u103D\u1032\u1015\u103C\u102E\u1038 \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1000\u102D\u102F \u1010\u102D\u102F\u1000\u103A\u101B\u102D\u102F\u1000\u103A\u1005\u102C\u101B\u1004\u103A\u1038\u101E\u103D\u1004\u103A\u1038\u101A\u1030\u1015\u102B\u101E\u100A\u103A",
    isCustom: false,
    isEnabled: true,
    category: "football"
  }
];
function loadCommandRules() {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_COMMAND_RULES;
    const raw = localStorage.getItem(STORAGE_KEY_COMMAND_RULES);
    if (!raw) return DEFAULT_COMMAND_RULES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_COMMAND_RULES;
    const loadedIds = new Set(parsed.map((r) => r.id));
    const merged = [...parsed];
    for (const def of DEFAULT_COMMAND_RULES) {
      if (!loadedIds.has(def.id)) {
        merged.push(def);
      }
    }
    return merged;
  } catch {
    return DEFAULT_COMMAND_RULES;
  }
}
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function extractCustomRuleTrigger(rule) {
  const explicit = (rule.triggerKeyword || "").trim();
  if (explicit) return convertMyanmarToEnglishDigits(explicit);
  const rawPattern = convertMyanmarToEnglishDigits((rule.syntaxPattern || "").trim());
  if (!rawPattern) return "";
  const stripped = rawPattern.replace(/\[[^\]]*\]/g, " ").replace(/[=:/,\-]/g, " ").trim();
  const firstToken = stripped.split(/\s+/).filter(Boolean)[0] || "";
  if (!firstToken || /^\d+$/.test(firstToken)) return "";
  return firstToken;
}
function parseTargetNumbersForModule(raw, module) {
  const tokens = Array.isArray(raw) ? raw : convertMyanmarToEnglishDigits(String(raw || "")).replace(/[,;:\-/\s]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const digitLen = module === "3d" ? 3 : 2;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const tok of tokens) {
    const clean = convertMyanmarToEnglishDigits(String(tok)).replace(/\D/g, "");
    if (!clean || clean.length > digitLen) continue;
    const padded = clean.padStart(digitLen, "0");
    if (padded.length === digitLen && !seen.has(padded)) {
      seen.add(padded);
      out.push(padded);
    }
  }
  return out;
}
function buildTriggerRegex(keyword) {
  const escaped = escapeRegExp(keyword);
  const isPureAsciiLetters = /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(keyword);
  if (isPureAsciiLetters) {
    return new RegExp(`(?<![a-zA-Z])${escaped}(?![a-zA-Z])`, "gi");
  }
  return new RegExp(escaped, "gi");
}
function getActiveCustomRules(mode, overrideRules) {
  const all = overrideRules || loadCommandRules();
  return all.filter(
    (r) => r && r.isCustom && r.isEnabled && (r.module === mode || r.module === "all")
  );
}
function textContainsCustomRule(text, mode, overrideRules) {
  const clean = convertMyanmarToEnglishDigits(text || "").trim();
  if (!clean) return false;
  const rules = getActiveCustomRules(mode, overrideRules);
  for (const rule of rules) {
    const trigger = extractCustomRuleTrigger(rule);
    if (!trigger || /^\d+$/.test(trigger)) continue;
    const regex = buildTriggerRegex(trigger);
    if (regex.test(clean)) return true;
  }
  return false;
}
function applyCustomAliasRules(line, mode, overrideRules) {
  if (!line || !line.trim()) return line;
  const rules = getActiveCustomRules(mode, overrideRules).map((r) => {
    const action = r.ruleAction || (r.targetNumbers && r.targetNumbers.length > 0 ? "number_set" : "alias_replace");
    const trigger = extractCustomRuleTrigger(r);
    const replacement = (r.replacementText || "").trim();
    return { rule: r, action, trigger, replacement };
  }).filter((x) => x.action === "alias_replace" && x.trigger && x.replacement).sort((a, b) => b.trigger.length - a.trigger.length);
  let out = line;
  for (const { trigger, replacement } of rules) {
    const regex = buildTriggerRegex(trigger);
    out = out.replace(regex, ` ${replacement} `);
  }
  return out.replace(/\s+/g, " ").trim();
}
function tryExpandCustomNumberSetRule(rawLine, mode, defaultAmount = 0, overrideRules) {
  const line = convertMyanmarToEnglishDigits(rawLine || "").trim();
  if (!line) return { matched: false, items: [] };
  const candidates = getActiveCustomRules(mode, overrideRules).map((r) => {
    const trigger = extractCustomRuleTrigger(r);
    const explicitNums = parseTargetNumbersForModule(r.targetNumbers, mode);
    const fallbackNums = explicitNums.length > 0 ? explicitNums : r.ruleAction === "number_set" ? parseTargetNumbersForModule(r.exampleOutput, mode) : [];
    const action = r.ruleAction || (fallbackNums.length > 0 ? "number_set" : "alias_replace");
    return { rule: r, trigger, numbers: fallbackNums, action };
  }).filter((c) => c.action === "number_set" && c.trigger && c.numbers.length > 0).sort((a, b) => b.trigger.length - a.trigger.length);
  for (const { rule, trigger, numbers } of candidates) {
    const triggerRegex = buildTriggerRegex(trigger);
    if (!triggerRegex.test(line)) continue;
    const remainder = line.replace(buildTriggerRegex(trigger), " ").replace(/[=:,]+/g, " ").replace(/\s+/g, " ").trim();
    const ratioMatch = remainder.match(/^(\d{2,})\s*(?:\/|@|r|R|အာ)\s*(\d+)$/);
    if (ratioMatch) {
      const straightAmt = parseInt(ratioMatch[1], 10);
      const rumbleAmt = parseInt(ratioMatch[2], 10);
      if (straightAmt > 0 && rumbleAmt > 0) {
        const items2 = [];
        for (const num of numbers) {
          items2.push({
            number: num,
            amount: straightAmt,
            isRumble: false,
            betType: "straight",
            originalInput: `${rule.name} (${num})`
          });
          if (mode === "2d") {
            const revs = getTwoDReversal(num);
            const revNum = revs.length > 1 ? revs[1] : revs[0];
            items2.push({
              number: revNum,
              amount: rumbleAmt,
              isRumble: true,
              betType: "rumble",
              originalInput: `${rule.name} \u1021\u102C (${num})`
            });
          } else {
            const remainingPerms = getPermutations(num).filter((p) => p !== num);
            if (remainingPerms.length > 0) {
              const groupId = `r3d-custom-${generateUUID()}`;
              remainingPerms.forEach((p) => {
                items2.push({
                  number: p,
                  amount: rumbleAmt,
                  isRumble: true,
                  betType: "rumble",
                  groupId,
                  originalNumber: num,
                  originalAmount: rumbleAmt,
                  permutations: remainingPerms,
                  originalInput: `${rule.name} R (${num})`
                });
              });
            }
          }
        }
        return { matched: true, items: items2 };
      }
    }
    const digitTokens = remainder.match(/\d+/g);
    const inlineAmt = digitTokens && digitTokens.length > 0 ? parseInt(digitTokens[digitTokens.length - 1], 10) : 0;
    const amt = inlineAmt > 0 ? inlineAmt : defaultAmount > 0 ? defaultAmount : rule.defaultAmount && rule.defaultAmount > 0 ? rule.defaultAmount : 0;
    if (!amt || isNaN(amt) || amt <= 0) {
      return {
        matched: true,
        items: [],
        warning: `[${rawLine}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`
      };
    }
    const forceStraight = /ဒဲ့|တဲ့|တည့်/i.test(remainder);
    const hasRumbleMod = /r|R|အာ|ပတ်လည်|ပတ်/i.test(remainder);
    const useRumble = !forceStraight && (Boolean(rule.isRumble) || hasRumbleMod);
    const items = [];
    if (useRumble) {
      const seen = /* @__PURE__ */ new Set();
      for (const num of numbers) {
        if (mode === "2d") {
          const revs = getTwoDReversal(num);
          const groupId = `r2d-custom-${generateUUID()}`;
          for (const r of revs) {
            if (!seen.has(r)) {
              seen.add(r);
              items.push({
                number: r,
                amount: amt,
                isRumble: true,
                betType: "rumble",
                groupId,
                originalNumber: num,
                originalAmount: amt,
                permutations: revs,
                originalInput: `${rule.name} R (${num})`
              });
            }
          }
        } else {
          const perms = getPermutations(num);
          const groupId = `r3d-custom-${generateUUID()}`;
          for (const p of perms) {
            if (!seen.has(p)) {
              seen.add(p);
              items.push({
                number: p,
                amount: amt,
                isRumble: true,
                betType: "rumble",
                groupId,
                originalNumber: num,
                originalAmount: amt,
                permutations: perms,
                originalInput: `${rule.name} R (${num})`
              });
            }
          }
        }
      }
    } else {
      for (const num of numbers) {
        items.push({
          number: num,
          amount: amt,
          isRumble: false,
          betType: "straight",
          originalInput: `${rule.name} (${num})`
        });
      }
    }
    return { matched: true, items };
  }
  return { matched: false, items: [] };
}

// src/utils/lotteryUtils.ts
function getPermutations(numStr) {
  if (!numStr) return [];
  const cleanDigits = convertMyanmarToEnglishDigits(numStr).replace(/\D/g, "").slice(0, 3);
  if (cleanDigits.length !== 3) return [numStr];
  const digits = cleanDigits.split("");
  const results = /* @__PURE__ */ new Set();
  const permute = (arr, m = []) => {
    if (arr.length === 0) {
      results.add(m.join(""));
    } else {
      for (let i = 0; i < arr.length; i++) {
        const curr = arr.slice();
        const next = curr.splice(i, 1);
        permute(curr.slice(), m.concat(next));
      }
    }
  };
  permute(digits);
  return Array.from(results);
}
function normalizeThreeDRawPunctuation(input) {
  return convertMyanmarToEnglishDigits(input).replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[–—−﹣－]/g, "-").replace(/[＝]/g, "=").replace(/[：]/g, ":").replace(/[（]/g, "(").replace(/[）]/g, ")").replace(/[．]/g, ".").replace(/[“”"]/g, "");
}
function stripTrailingCustomerLabel3D(line) {
  const trimmed = line.trim();
  if (!trimmed || !/\d/.test(trimmed)) return trimmed;
  const lastDigitMatch = trimmed.match(/^(.*\d)([\s\S]*)$/);
  if (!lastDigitMatch) return trimmed;
  let head = lastDigitMatch[1];
  let tail = lastDigitMatch[2] || "";
  if (/^\s*\)/.test(tail) && /\(\s*\d+$/.test(head)) {
    const parenClose = tail.match(/^(\s*\))([\s\S]*)$/);
    if (parenClose) {
      head += parenClose[1];
      tail = parenClose[2] || "";
    }
  }
  const trailingKeywordMatch = tail.match(
    /^[\s.,;]*((?:[rRbB]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်|ဘရိတ်|ထိပ်|ပိတ်))(?=$|[\s.,;])/i
  );
  if (trailingKeywordMatch) {
    return `${head} ${trailingKeywordMatch[1]}`.trim();
  }
  return head.trim();
}
function isStandaloneParenAmountLine3D(line) {
  return /^\(\s*\d+\s*\)(?:\s*(?:[rR]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်))?$/i.test(line.trim());
}
function isBareThreeDNumberListLine(line) {
  const trimmed = line.trim();
  if (!trimmed || /[=:\/@()]/.test(trimmed)) return false;
  const cleaned = trimmed.replace(/\s*(?:[rR]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်)\s*$/i, "").replace(/[.,\-\s]+/g, " ").trim();
  if (!cleaned) return false;
  const tokens = cleaned.split(" ").filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => /^\d{3}$/.test(tok));
}
function mergeStandaloneParenAmountSegments(segments) {
  const merged = [];
  for (const seg of segments) {
    if (isStandaloneParenAmountLine3D(seg) && merged.length > 0) {
      let idx = merged.length - 1;
      while (idx > 0 && isBareThreeDNumberListLine(merged[idx]) && isBareThreeDNumberListLine(merged[idx - 1])) {
        idx--;
      }
      if (isBareThreeDNumberListLine(merged[idx])) {
        const group = merged.splice(idx, merged.length - idx);
        merged.push(`${group.join(" ")} ${seg}`.trim());
        continue;
      }
      if (/\d/.test(merged[merged.length - 1]) && !/[=:\/@]|\(\s*\d+\s*\)/.test(merged[merged.length - 1])) {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${seg}`.trim();
        continue;
      }
    }
    merged.push(seg);
  }
  return merged;
}
function parseQuickBetText(rawText, fallbackAmount = 1e3) {
  const items = [];
  const errors = [];
  if (!rawText.trim()) return { items, errors };
  const normalizedRaw = normalizeThreeDRawPunctuation(rawText);
  const rawNewlines = normalizedRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((line) => {
    const aliased = applyCustomAliasRules(line, "3d");
    if (tryExpandCustomNumberSetRule(aliased, "3d", fallbackAmount).matched) {
      return aliased;
    }
    return stripTrailingCustomerLabel3D(aliased);
  }).filter(Boolean);
  const mergedNewlines = mergeStandaloneParenAmountSegments(rawNewlines);
  const splitSegments = mergedNewlines.flatMap((seg) => seg.split(/[,;]+/)).flatMap((seg) => seg.split(/\s{2,}/)).map((s) => s.trim()).filter(Boolean);
  const lines = mergeStandaloneParenAmountSegments(splitSegments);
  const hasAnyBetLikeSegment = lines.some((l) => {
    if (/\d/.test(l)) return true;
    const aliased = applyCustomAliasRules(l, "3d");
    return tryExpandCustomNumberSetRule(aliased, "3d", fallbackAmount).matched;
  });
  let idCounter = 1;
  for (const rawLine of lines) {
    const line = rawLine.replace(/[.,]+$/, "").trim();
    if (!line) continue;
    try {
      const convertedDigits = convertMyanmarToEnglishDigits(line);
      const myanmarConverted = applyCustomAliasRules(convertedDigits, "3d");
      const customExpansion = tryExpandCustomNumberSetRule(myanmarConverted, "3d", fallbackAmount);
      if (customExpansion.matched) {
        if (customExpansion.warning) {
          errors.push(customExpansion.warning);
          continue;
        }
        customExpansion.items.forEach((it) => {
          items.push({
            id: `item-${generateUUID()}`,
            number: it.number,
            amount: it.amount,
            isRumble: it.isRumble,
            betType: it.betType,
            groupId: it.groupId,
            originalNumber: it.originalNumber,
            originalAmount: it.originalAmount,
            permutations: it.permutations,
            originalInput: it.originalInput
          });
        });
        continue;
      }
      if (!/\d/.test(myanmarConverted)) {
        if (hasAnyBetLikeSegment) {
          continue;
        }
        errors.push(`\u1015\u102F\u1036\u1005\u1036 \u1019\u1019\u103E\u1014\u103A\u1000\u1014\u103A\u1015\u102B: "${line}" (\u1025\u1015\u1019\u102C: 123=1000 \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A 123 456 R 500)`);
        continue;
      }
      const cleanedLine = stripTrailingCustomerLabel3D(myanmarConverted).replace(/[.,]+$/, "").trim();
      const lineWithParenNormalized = cleanedLine.replace(/\(\s*(\d+)\s*\)/g, " $1 ").replace(/\s+/g, " ").trim();
      const headTailMatch = lineWithParenNormalized.match(/(\d)\s*ထိပ်\s*(\d+)\s*(?:(\d)\s*)?ပိတ်\s*(\d+)/i);
      if (headTailMatch) {
        const headDigit = headTailMatch[1];
        const headAmt = parseInt(headTailMatch[2], 10);
        const tailDigit = headTailMatch[3] !== void 0 ? headTailMatch[3] : headTailMatch[1];
        const tailAmt = parseInt(headTailMatch[4], 10);
        if (!isNaN(headAmt) && headAmt > 0 && !isNaN(tailAmt) && tailAmt > 0) {
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              const num = `${headDigit}${i}${j}`;
              items.push({
                id: `item-${generateUUID()}`,
                number: num,
                amount: headAmt,
                isRumble: false,
                betType: "straight",
                originalInput: `${num} \u1011\u102D\u1015\u103A (${headAmt})`
              });
            }
          }
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              const num = `${i}${j}${tailDigit}`;
              items.push({
                id: `item-${generateUUID()}`,
                number: num,
                amount: tailAmt,
                isRumble: false,
                betType: "straight",
                originalInput: `${num} \u1015\u102D\u1010\u103A (${tailAmt})`
              });
            }
          }
          continue;
        }
      }
      const breakMatch = lineWithParenNormalized.match(/(\d)\s*(?:ဘရိတ်|b|B)\s*(\d+)/i) || lineWithParenNormalized.match(/(?:ဘရိတ်)\s*(\d)\s*(\d+)/i);
      if (breakMatch) {
        const breakSum = parseInt(breakMatch[1], 10);
        const breakAmt = parseInt(breakMatch[2], 10);
        if (breakSum >= 0 && breakSum <= 27 && !isNaN(breakAmt) && breakAmt > 0) {
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              for (let k = 0; k <= 9; k++) {
                if ((i + j + k) % 10 === breakSum % 10) {
                  const num = `${i}${j}${k}`;
                  items.push({
                    id: `item-${generateUUID()}`,
                    number: num,
                    amount: breakAmt,
                    isRumble: false,
                    betType: "straight",
                    originalInput: `${num} \u1018\u101B\u102D\u1010\u103A (${breakSum}) (${breakAmt})`
                  });
                }
              }
            }
          }
          continue;
        }
      }
      const slash3DMatch = lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|-+|\s)\s*(\d+)\s*\/\s*(\d+)\s*$/) || lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|-+|\s)\s*(\d+)\s*@\s*(\d+)\s*$/) || lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+)\s*(\d+)\s*(?:-|\s)*\s*(?:[rR]|အာ)\s*(\d+)\s*$/) || lineWithParenNormalized.match(/^(.+?)\s*(?:-+|\s)\s*(\d{4,})\s*(?:-|\s)*\s*(?:[rR]|အာ)\s*(\d+)\s*$/) || lineWithParenNormalized.match(/^(.+?)\s+(\d{2,3})[rR](\d+)\s*$/) || lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|\s)\s*(\d+)\s*အာ\s*(\d+)\s*$/);
      if (slash3DMatch) {
        const numbersRaw = slash3DMatch[1].trim();
        const straightAmt = parseInt(slash3DMatch[2], 10);
        const rumbleAmt = parseInt(slash3DMatch[3], 10);
        if (!isNaN(straightAmt) && straightAmt > 0 && !isNaN(rumbleAmt) && rumbleAmt > 0) {
          const numTokens = numbersRaw.replace(/[=:\-,;*+\/.]/g, " ").split(/\s+/).filter(Boolean);
          for (const tok of numTokens) {
            const cleanNum = tok.replace(/[^0-9]/g, "");
            if (cleanNum.length === 3) {
              items.push({
                id: `item-${generateUUID()}`,
                number: cleanNum,
                amount: straightAmt,
                isRumble: false,
                betType: "straight",
                originalInput: `${cleanNum} \u1012\u1032\u1037 (${straightAmt})`
              });
              const remainingPerms = getPermutations(cleanNum).filter((p) => p !== cleanNum);
              if (remainingPerms.length > 0) {
                const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
                remainingPerms.forEach((p) => {
                  items.push({
                    id: `item-${generateUUID()}`,
                    number: p,
                    amount: rumbleAmt,
                    isRumble: true,
                    betType: "rumble",
                    groupId,
                    originalNumber: cleanNum,
                    originalAmount: rumbleAmt,
                    permutations: remainingPerms,
                    originalInput: `${cleanNum} \u1021\u102C (${rumbleAmt})`
                  });
                });
              }
            } else {
              errors.push(`\u1002\u100F\u1014\u103A\u1038 [${tok}] \u101E\u100A\u103A \u1043 \u101C\u102F\u1036\u1038 (000-999) \u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
            }
          }
          continue;
        }
      }
      const hasStraightKeyword = /ဒဲ့|တဲ့|တည့်/i.test(lineWithParenNormalized);
      const isRumble = !hasStraightKeyword && /r|R|အာ|ပတ်လည်|ပတ်/i.test(lineWithParenNormalized);
      const cleanForTokens = lineWithParenNormalized.replace(/ဒဲ့|တဲ့|တည့်|r|R|အာ|ပတ်လည်|ပတ်/gi, " ").replace(/[=:\-_/,*+.]/g, " ").replace(/\s+/g, " ").trim();
      const parts = cleanForTokens.split(" ").filter(Boolean);
      if (parts.length >= 2) {
        const amountStr = parts[parts.length - 1];
        const amount = parseInt(amountStr, 10);
        if (isNaN(amount) || amount <= 0) {
          errors.push(`\u1015\u1019\u102C\u100F \u1019\u1019\u103E\u1014\u103A\u1000\u1014\u103A\u1015\u102B: "${line}"`);
          continue;
        }
        const numbersPart = parts.slice(0, parts.length - 1);
        for (const numToken of numbersPart) {
          const cleanNum = numToken.replace(/[^0-9]/g, "");
          if (cleanNum.length === 3) {
            if (isRumble) {
              const perms = getPermutations(cleanNum);
              const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
              perms.forEach((p) => {
                items.push({
                  id: `item-${generateUUID()}`,
                  number: p,
                  amount,
                  isRumble: true,
                  betType: "rumble",
                  groupId,
                  originalNumber: cleanNum,
                  originalAmount: amount,
                  permutations: perms,
                  originalInput: `${cleanNum} R (${perms.length} \u1001\u103D\u1031)`
                });
              });
            } else {
              items.push({
                id: `item-${generateUUID()}`,
                number: cleanNum,
                amount,
                isRumble: false,
                betType: "straight",
                originalInput: cleanNum
              });
            }
          } else {
            errors.push(`\u1002\u100F\u1014\u103A\u1038 \u1043 \u101C\u102F\u1036\u1038 \u1019\u1015\u103C\u100A\u1037\u103A\u1015\u102B: "${numToken}" (\u1019\u1030\u101B\u1004\u103A\u1038: "${line}")`);
          }
        }
      } else if (parts.length === 1 && parts[0].length === 3) {
        const singleAmt = fallbackAmount > 0 ? fallbackAmount : 1e3;
        const cleanNum = parts[0];
        if (isRumble) {
          const perms = getPermutations(cleanNum);
          const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
          perms.forEach((p) => {
            items.push({
              id: `item-${generateUUID()}`,
              number: p,
              amount: singleAmt,
              isRumble: true,
              betType: "rumble",
              groupId,
              originalNumber: cleanNum,
              originalAmount: singleAmt,
              permutations: perms,
              originalInput: `${cleanNum} R (${perms.length} \u1001\u103D\u1031)`
            });
          });
        } else {
          items.push({
            id: `item-${generateUUID()}`,
            number: cleanNum,
            amount: singleAmt,
            isRumble: false,
            betType: "straight",
            originalInput: cleanNum
          });
        }
      } else {
        errors.push(`\u1015\u102F\u1036\u1005\u1036 \u1019\u1019\u103E\u1014\u103A\u1000\u1014\u103A\u1015\u102B: "${line}" (\u1025\u1015\u1019\u102C: 123=1000 \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A 123 456 R 500)`);
      }
    } catch {
      errors.push(`\u1014\u102C\u1038\u1019\u101C\u100A\u103A\u1014\u102D\u102F\u1004\u103A\u101E\u1031\u102C \u1005\u102C\u101E\u102C\u1038: "${line}"`);
    }
  }
  return { items, errors };
}
function convertMyanmarToEnglishDigits(str) {
  const myanmarDigits = ["\u1040", "\u1041", "\u1042", "\u1043", "\u1044", "\u1045", "\u1046", "\u1047", "\u1048", "\u1049"];
  return str.replace(/[၀-၉]/g, (char) => {
    const idx = myanmarDigits.indexOf(char);
    return idx !== -1 ? String(idx) : char;
  });
}

// src/utils/twoDLotteryUtils.ts
var TWO_D_DOUBLES = ["00", "11", "22", "33", "44", "55", "66", "77", "88", "99"];
var TWO_D_POWER = [
  "05",
  "50",
  "16",
  "61",
  "27",
  "72",
  "38",
  "83",
  "49",
  "94"
];
var TWO_D_NATKHAT = [
  "07",
  "70",
  "18",
  "81",
  "24",
  "42",
  "35",
  "53",
  "69",
  "96"
];
var TWO_D_BROTHERS = [
  "01",
  "10",
  "12",
  "21",
  "23",
  "32",
  "34",
  "43",
  "45",
  "54",
  "56",
  "65",
  "67",
  "76",
  "78",
  "87",
  "89",
  "98",
  "90",
  "09"
];
function getTwoDBreakNumbers(breakNum) {
  const result = [];
  for (let i = 0; i <= 99; i++) {
    const s = i.toString().padStart(2, "0");
    const sum = (parseInt(s[0], 10) + parseInt(s[1], 10)) % 10;
    if (sum === breakNum) {
      result.push(s);
    }
  }
  return result;
}
function getTwoDHeadNumbers(headDigit) {
  const result = [];
  for (let i = 0; i <= 9; i++) {
    result.push(`${headDigit}${i}`);
  }
  return result;
}
function getTwoDTailNumbers(tailDigit) {
  const result = [];
  for (let i = 0; i <= 9; i++) {
    result.push(`${i}${tailDigit}`);
  }
  return result;
}
function getTwoDIncludesNumbers(digit) {
  const dStr = String(digit).trim();
  if (!dStr) return [];
  const target = dStr[dStr.length - 1];
  const result = [];
  for (let i = 0; i <= 99; i++) {
    const s = i.toString().padStart(2, "0");
    if (s[0] === target || s[1] === target) {
      result.push(s);
    }
  }
  return result;
}
function getTwoDEvenEven() {
  const evens = ["0", "2", "4", "6", "8"];
  const res = [];
  for (const a of evens) {
    for (const b of evens) {
      res.push(`${a}${b}`);
    }
  }
  return res;
}
function getTwoDOddOdd() {
  const odds = ["1", "3", "5", "7", "9"];
  const res = [];
  for (const a of odds) {
    for (const b of odds) {
      res.push(`${a}${b}`);
    }
  }
  return res;
}
function getTwoDEvenOdd() {
  const evens = ["0", "2", "4", "6", "8"];
  const odds = ["1", "3", "5", "7", "9"];
  const res = [];
  for (const a of evens) {
    for (const b of odds) {
      res.push(`${a}${b}`);
    }
  }
  return res;
}
function getTwoDOddEven() {
  const odds = ["1", "3", "5", "7", "9"];
  const evens = ["0", "2", "4", "6", "8"];
  const res = [];
  for (const a of odds) {
    for (const b of evens) {
      res.push(`${a}${b}`);
    }
  }
  return res;
}
function getTwoDReversal(num) {
  if (num.length !== 2) return [num];
  const d0 = num[0];
  const d1 = num[1];
  if (d0 === d1) return [num];
  return [num, `${d1}${d0}`];
}
function getTwoDKhway(input) {
  const normalized = convertMyanmarToEnglishDigits(input || "");
  const digits = Array.from(new Set(normalized.replace(/\D/g, "").split("")));
  if (digits.length < 2) return [];
  const result = [];
  for (let i = 0; i < digits.length; i++) {
    for (let j = i + 1; j < digits.length; j++) {
      result.push(`${digits[i]}${digits[j]}`);
    }
  }
  return result;
}
function getTwoDKhwayPuu(input) {
  const normalized = convertMyanmarToEnglishDigits(input || "");
  const digits = Array.from(new Set(normalized.replace(/\D/g, "").split("")));
  if (digits.length < 2) return [];
  const khwayList = getTwoDKhway(input);
  const doublesList = digits.map((d) => `${d}${d}`);
  return [...khwayList, ...doublesList];
}
function getTwoDKhwayRumble(input) {
  const normalized = convertMyanmarToEnglishDigits(input || "");
  const digits = Array.from(new Set(normalized.replace(/\D/g, "").split("")));
  if (digits.length < 2) return [];
  const result = [];
  for (let i = 0; i < digits.length; i++) {
    for (let j = 0; j < digits.length; j++) {
      if (i !== j) {
        result.push(`${digits[i]}${digits[j]}`);
      }
    }
  }
  return result;
}
function getTwoDKhwayPuuRumble(input) {
  const normalized = convertMyanmarToEnglishDigits(input || "");
  const digits = Array.from(new Set(normalized.replace(/\D/g, "").split("")));
  if (digits.length < 2) return [];
  const khwayRumbleList = getTwoDKhwayRumble(input);
  const doublesList = digits.map((d) => `${d}${d}`);
  return [...khwayRumbleList, ...doublesList];
}
function parseTwoDBatchInput(text, defaultAmount = 0) {
  const warnings = [];
  const items = [];
  if (!text || !text.trim()) {
    return Array.isArray(arguments[0]) ? items : { items, warnings };
  }
  let cleanText = convertMyanmarToEnglishDigits(text);
  cleanText = cleanText.replace(/(\b\d{1,3})(,\d{3})+\b/g, (m) => m.replace(/,/g, ""));
  cleanText = cleanText.replace(/=\s*[\r\n]+\s*/g, "=");
  const rawSegments = cleanText.split(/[\r\n;]+/).flatMap((seg) => {
    if (/@\d+/.test(seg)) {
      return seg.split(/(?<=@\d+)\s*,\s*|(?<=@\d+)\s+/).map((s) => s.trim()).filter(Boolean);
    }
    return seg.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
  });
  const stripTrailingNonBetText = (input) => {
    const s = input.trim();
    if (!s) return "";
    if (!/\d/.test(s)) {
      if (/(?:အပူး|ပါဝါ|နက္ခတ်|ညီကို|စုံစုံ|မမ|စုံမ|မစုံ)/.test(s) || textContainsCustomRule(s, "2d")) {
        return s;
      }
      return "";
    }
    let lastDigitIdx = -1;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] >= "0" && s[i] <= "9") {
        lastDigitIdx = i;
        break;
      }
    }
    if (lastDigitIdx === -1) return s;
    const upToLastDigit = s.slice(0, lastDigitIdx + 1);
    const afterLastDigit = s.slice(lastDigitIdx + 1);
    if (!afterLastDigit.trim()) {
      return upToLastDigit;
    }
    const trailingDigitsMatch = upToLastDigit.match(/(\d+)$/);
    const lastDigitGroup = trailingDigitsMatch ? trailingDigitsMatch[1] : "";
    const khwayMatch = afterLastDigit.match(
      /^[\s,\-./=]*(?:ခွေပူး\s*(?:r|R|အာ)|ပါခွေ\s*(?:r|R|အာ)|ခွေ\s*(?:r|R|အာ)\s*ပူး|ခွေပူး|ပါခွေ|ခွေ\s*(?:r|R|အာ)|ခွေ)(?=$|[\s,.;:\-=/()])/i
    );
    if (khwayMatch) {
      return (upToLastDigit + khwayMatch[0]).trim();
    }
    if (lastDigitGroup.length === 1) {
      const singleDigitKwMatch = afterLastDigit.match(
        /^[\s,\-./=]*(?:ရှေ့ပိတ်|ရှေ့စီး|နောက်ပိတ်|နောက်စီး|ထိပ်|ထိတ်|ပိတ်|နောက်|အပါ|ပါ|ပတ်|ဘရိတ်|ဘ|[bBhHtT])(?=$|[\s,.;:\-=/()])/i
      );
      if (singleDigitKwMatch) {
        return (upToLastDigit + singleDigitKwMatch[0]).trim();
      }
    }
    const rumbleMatch = afterLastDigit.match(
      /^[\s,\-./=]*(?:ပတ်လည်|ပတ်|အာ|r|R)(?=$|[\s,.;:\-=/()])/i
    );
    if (rumbleMatch) {
      return (upToLastDigit + rumbleMatch[0]).trim();
    }
    if (textContainsCustomRule(afterLastDigit, "2d")) {
      return s;
    }
    return upToLastDigit;
  };
  const isNumbersOnlySegment = (s) => {
    const trimmed = s.trim();
    if (!trimmed) return false;
    if (/(?:ခွေ|အပူး|ပါဝါ|နက္ခတ်|ညီကို|အပါ|ပါ|ထိပ်|ထိတ်|ပိတ်|ရှေ့|နောက်|ဘရိတ်|စုံ|မ|[bBhHtT])/.test(trimmed) || textContainsCustomRule(trimmed, "2d")) {
      return false;
    }
    if (/\d{3,}|@\d+|(?:r|R|အာ|ပတ်လည်|ပတ်)\s*\d+/.test(trimmed)) {
      return false;
    }
    return /^(?:\d{1,2}[\s,\-./=]*)+(?:r|R|အာ|ပတ်လည်|ပတ်|@)?[\s,\-./=]*$/i.test(trimmed) && /\d/.test(trimmed);
  };
  const isAmountOnlySegment = (s) => {
    const trimmed = s.replace(/[.,\-=/]+$/, "").trim();
    if (!trimmed) return false;
    return /^\d{3,}$/.test(trimmed) || /^\d{3,}\s*(?:\/|@|r|R|အာ)\s*\d+$/.test(trimmed) || /^(?:r|R|အာ|ပတ်လည်|ပတ်|@)\s*\d+$/i.test(trimmed);
  };
  const lines = [];
  let pendingNumSegments = [];
  for (const rawSeg of rawSegments) {
    const aliasedSeg = applyCustomAliasRules(rawSeg, "2d");
    const seg = stripTrailingNonBetText(aliasedSeg);
    if (!seg) continue;
    if (isNumbersOnlySegment(seg)) {
      pendingNumSegments.push(seg);
    } else if (pendingNumSegments.length > 0 && isAmountOnlySegment(seg)) {
      lines.push([...pendingNumSegments, seg].join(" "));
      pendingNumSegments = [];
    } else {
      if (pendingNumSegments.length > 0) {
        lines.push(...pendingNumSegments);
        pendingNumSegments = [];
      }
      lines.push(seg);
    }
  }
  if (pendingNumSegments.length > 0) {
    lines.push(...pendingNumSegments);
  }
  const pushSplitDirectReverse = (numStr, directAmt, revAmt) => {
    items.push({
      id: `batch-${generateUUID()}`,
      number: numStr,
      amount: directAmt,
      isRumble: false,
      betType: "straight",
      originalInput: `${numStr} \u1012\u1032\u1037 (${directAmt})`
    });
    const revs = getTwoDReversal(numStr);
    const reverseNum = revs.length > 1 ? revs[1] : revs[0];
    if (reverseNum !== numStr) {
      items.push({
        id: `batch-${generateUUID()}`,
        number: reverseNum,
        amount: revAmt,
        isRumble: true,
        betType: "rumble",
        originalInput: `${numStr} \u1021\u102C (${reverseNum} = ${revAmt})`
      });
    } else {
      items.push({
        id: `batch-${generateUUID()}`,
        number: numStr,
        amount: revAmt,
        isRumble: true,
        betType: "rumble",
        originalInput: `${numStr} \u1021\u102C (${revAmt})`
      });
    }
  };
  function processSingleLine(rawInputLine) {
    const trimmedInput = applyCustomAliasRules(
      rawInputLine.replace(/[.,\-=/]+$/, "").trim(),
      "2d"
    );
    if (!trimmedInput) return;
    const commaSegments = trimmedInput.split(",").map((s) => s.trim()).filter(Boolean);
    if (commaSegments.length > 1 && commaSegments.every((seg) => /\d{3,}|(?:r|R|အာ|ပတ်လည်|ပတ်|အပါ|ပါ|@)\s*\d+/i.test(seg))) {
      commaSegments.forEach((seg) => processSingleLine(seg));
      return;
    }
    const line = stripTrailingNonBetText(trimmedInput).replace(/[.,\-=/]+$/, "").trim();
    if (!line) return;
    const customExpansion = tryExpandCustomNumberSetRule(line, "2d", defaultAmount);
    if (customExpansion.matched) {
      if (customExpansion.warning) {
        warnings.push(customExpansion.warning);
        return;
      }
      customExpansion.items.forEach((it) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: it.number,
          amount: it.amount,
          isRumble: it.isRumble,
          betType: it.betType,
          groupId: it.groupId,
          originalNumber: it.originalNumber,
          originalAmount: it.originalAmount,
          permutations: it.permutations,
          originalInput: it.originalInput
        });
      });
      return;
    }
    if (line.includes("=")) {
      const eqTokens = line.split("=").map((t) => t.trim()).filter(Boolean);
      if (eqTokens.length >= 2) {
        const plannedOps = [];
        let numBuffer2 = [];
        let isCleanChain = true;
        for (let idx = 0; idx < eqTokens.length; idx++) {
          const tok = eqTokens[idx];
          const splitAmtMatch = tok.match(/^(\d{3,})\s*(?:\/|@|r|R|အာ)\s*(\d+)$/);
          if (splitAmtMatch && numBuffer2.length > 0) {
            const directAmt = parseInt(splitAmtMatch[1], 10);
            const revAmt = parseInt(splitAmtMatch[2], 10);
            if (directAmt > 0 && revAmt > 0) {
              plannedOps.push({ kind: "split", nums: [...numBuffer2], directAmt, revAmt });
              numBuffer2 = [];
              continue;
            }
            isCleanChain = false;
            break;
          }
          if (/^\d{3,}$/.test(tok)) {
            if (numBuffer2.length === 0) {
              isCleanChain = false;
              break;
            }
            const parsedAmt = parseInt(tok, 10);
            if (parsedAmt > 0) {
              plannedOps.push({ kind: "straight", nums: [...numBuffer2], amt: parsedAmt });
              numBuffer2 = [];
              continue;
            }
            isCleanChain = false;
            break;
          }
          if (/^\d{1,2}$/.test(tok)) {
            numBuffer2.push(tok.padStart(2, "0"));
            continue;
          }
          const subNumParts = tok.replace(/[\-,./\s]+/g, " ").split(" ").filter(Boolean);
          if (subNumParts.length > 0 && subNumParts.every((n) => /^\d{1,2}$/.test(n))) {
            subNumParts.forEach((n) => numBuffer2.push(n.padStart(2, "0")));
            continue;
          }
          isCleanChain = false;
          break;
        }
        if (isCleanChain && plannedOps.length > 0) {
          plannedOps.forEach((op) => {
            if (op.kind === "straight") {
              op.nums.forEach((numStr) => {
                items.push({
                  id: `batch-${generateUUID()}`,
                  number: numStr,
                  amount: op.amt,
                  isRumble: false,
                  betType: "straight",
                  originalInput: `${numStr} \u1012\u1032\u1037 (${op.amt})`
                });
              });
            } else {
              op.nums.forEach((numStr) => {
                pushSplitDirectReverse(numStr, op.directAmt, op.revAmt);
              });
            }
          });
          if (numBuffer2.length > 0) {
            if (defaultAmount > 0) {
              numBuffer2.forEach((numStr) => {
                items.push({
                  id: `batch-${generateUUID()}`,
                  number: numStr,
                  amount: defaultAmount,
                  isRumble: false,
                  betType: "straight",
                  originalInput: `${numStr} \u1012\u1032\u1037 (${defaultAmount})`
                });
              });
            } else {
              warnings.push(`[${numBuffer2.join(", ")}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
            }
          }
          return;
        }
      }
    }
    const splitRatioMatch = line.match(
      /^(.+?)\s*(?:=|:|-|,|\.|\/|\s)\s*(\d{3,})\s*(?:\/|@|r|R|အာ)\s*(\d+)\s*$/
    );
    if (splitRatioMatch) {
      const numbersRaw = splitRatioMatch[1].trim();
      const directAmt = parseInt(splitRatioMatch[2], 10);
      const revAmt = parseInt(splitRatioMatch[3], 10);
      const numTokens = numbersRaw.replace(/[=:\-,./;*+]/g, " ").split(/\s+/).filter(Boolean);
      if (numTokens.some((tok) => /^\d{3,}$/.test(tok))) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u102F\u1036\u1005\u1036 \u1019\u101B\u103E\u1004\u103A\u1038\u101C\u1004\u103A\u1038\u1015\u102B`);
        return;
      }
      if (isNaN(directAmt) || directAmt <= 0 || isNaN(revAmt) || revAmt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      const validTokens = [];
      for (const tok of numTokens) {
        if (/^\d{1,2}$/.test(tok)) {
          validTokens.push(tok.padStart(2, "0"));
        } else {
          warnings.push(`[${tok}] \u101E\u100A\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A (00-99) \u1002\u100F\u1014\u103A\u1038\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
        }
      }
      if (validTokens.length > 0) {
        validTokens.forEach((numStr) => {
          pushSplitDirectReverse(numStr, directAmt, revAmt);
        });
        return;
      }
      return;
    }
    const singleAtMatch = line.match(/^(.+?)\s*@\s*(\d+)\s*$/);
    if (singleAtMatch) {
      const numbersRaw = singleAtMatch[1].trim();
      const rAmt = parseInt(singleAtMatch[2], 10);
      if (isNaN(rAmt) || rAmt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      const numTokens = numbersRaw.replace(/[=:\-,./;*+]/g, " ").split(/\s+/).filter(Boolean);
      const validTokens = [];
      for (const tok of numTokens) {
        if (/^\d{1,2}$/.test(tok)) {
          validTokens.push(tok.padStart(2, "0"));
        } else {
          warnings.push(`[${tok}] \u101E\u100A\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A (00-99) \u1002\u100F\u1014\u103A\u1038\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
        }
      }
      if (validTokens.length > 0) {
        const groupId = `r2d-batch-${generateUUID()}`;
        validTokens.forEach((numStr) => {
          const revs = getTwoDReversal(numStr);
          revs.forEach((r) => {
            items.push({
              id: `batch-${generateUUID()}`,
              number: r,
              amount: rAmt,
              isRumble: true,
              betType: "rumble",
              groupId,
              originalNumber: numStr,
              originalAmount: rAmt,
              permutations: revs,
              originalInput: `${numStr} R`
            });
          });
        });
        return;
      }
      return;
    }
    const headTailCombined = line.match(/^(\d)\s*(?:ထိပ်|ထိတ်|ရှေ့စီး|ရှေ့ပိတ်|h|H)\s*(\d+)\s*(?:(\d)\s*)?(?:နောက်ပိတ်|နောက်စီး|ပိတ်|t|T)\s*(\d+)(?:\s+(.*))?$/i);
    if (headTailCombined) {
      const headDigit = parseInt(headTailCombined[1], 10);
      const headAmt = parseInt(headTailCombined[2], 10);
      const tailDigit = headTailCombined[3] !== void 0 ? parseInt(headTailCombined[3], 10) : headDigit;
      const tailAmt = parseInt(headTailCombined[4], 10);
      const remainder = (headTailCombined[5] || "").trim();
      if (headAmt <= 0 || tailAmt <= 0 || isNaN(headAmt) || isNaN(tailAmt)) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      if (headDigit >= 0 && headDigit <= 9 && headAmt > 0) {
        getTwoDHeadNumbers(headDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: headAmt,
            originalInput: `${headDigit} \u1011\u102D\u1015\u103A (${headAmt})`
          });
        });
      }
      if (tailDigit >= 0 && tailDigit <= 9 && tailAmt > 0) {
        getTwoDTailNumbers(tailDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: tailAmt,
            originalInput: `${tailDigit} \u1015\u102D\u1010\u103A (${tailAmt})`
          });
        });
      }
      if (remainder) {
        processSingleLine(remainder);
      }
      return;
    }
    const breakPatternMatch = line.match(/^(\d)\s*(?:b|B|ဘ|ဘရိတ်)\s*(\d*)(?:\s+(.*))?$/i) || line.match(/^(?:ဘရိတ်)\s*(\d)\s*(\d*)(?:\s+(.*))?$/i);
    if (breakPatternMatch) {
      const brkDigit = parseInt(breakPatternMatch[1], 10) % 10;
      const amtStr = breakPatternMatch[2];
      const amt = amtStr && parseInt(amtStr, 10) > 0 ? parseInt(amtStr, 10) : defaultAmount;
      const remainder = (breakPatternMatch[3] || "").trim();
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDBreakNumbers(brkDigit).forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: `${brkDigit} \u1018\u101B\u102D\u1010\u103A (${amt})`
        });
      });
      if (remainder) {
        processSingleLine(remainder);
      }
      return;
    }
    if (/(?:ခွေပူး(?:r|အာ)|ခွေ\s*ပူး\s*(?:r|အာ)|ပါခွေ(?:r|အာ)|ခွေ(?:r|အာ)ပူး)/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const rawDigits = nums[0];
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        const generated = getTwoDKhwayPuuRumble(rawDigits);
        const groupId = `r2d-batch-${generateUUID()}`;
        generated.forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            isRumble: true,
            betType: "rumble",
            groupId,
            originalNumber: rawDigits,
            originalAmount: amt,
            permutations: generated,
            originalInput: `${rawDigits} \u1001\u103D\u1031\u1015\u1030\u1038r`
          });
        });
        return;
      }
    }
    if (/(?:ခွေ(?:r|အာ)|ခွေ\s*(?:r|အာ))/i.test(line) && !/ပူး/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const rawDigits = nums[0];
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        const generated = getTwoDKhwayRumble(rawDigits);
        const groupId = `r2d-batch-${generateUUID()}`;
        generated.forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            isRumble: true,
            betType: "rumble",
            groupId,
            originalNumber: rawDigits,
            originalAmount: amt,
            permutations: generated,
            originalInput: `${rawDigits} \u1001\u103D\u1031r`
          });
        });
        return;
      }
    }
    if (/(?:ခွေပူး|ခွေ\s*ပူး|ပါခွေ)/i.test(line) && !/(?:r|အာ)/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const rawDigits = nums[0];
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        const generated = getTwoDKhwayPuu(rawDigits);
        generated.forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${rawDigits} \u1001\u103D\u1031\u1015\u1030\u1038`
          });
        });
        return;
      }
    }
    if (/ခွေ/i.test(line) && !/ပူး|(?:r|အာ)/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const rawDigits = nums[0];
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        const generated = getTwoDKhway(rawDigits);
        generated.forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${rawDigits} \u1001\u103D\u1031`
          });
        });
        return;
      }
    }
    if (/အပူး/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      TWO_D_DOUBLES.forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1021\u1015\u1030\u1038"
        });
      });
      return;
    }
    if (/ပါဝါ/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      TWO_D_POWER.forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1015\u102B\u101D\u102B"
        });
      });
      return;
    }
    if (/နက္ခတ်/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      TWO_D_NATKHAT.forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1014\u1000\u1039\u1001\u1010\u103A"
        });
      });
      return;
    }
    if (/ညီကို/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      TWO_D_BROTHERS.forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u100A\u102E\u1000\u102D\u102F"
        });
      });
      return;
    }
    const singleDigitPatMatch = line.match(/^\s*(\d)\s*ပတ်(?!လည်)\s*[=\-:,./]*\s*(\d*)(?:\s+(.*)|-(?=.*[က-႟a-zA-Z])(.*))?$/i) || line.match(/^\s*ပတ်(?!လည်)\s*(\d)\s*[=\-:,./]*\s*(\d*)(?:\s+(.*)|-(?=.*[က-႟a-zA-Z])(.*))?$/i);
    if (singleDigitPatMatch) {
      const targetDigit = singleDigitPatMatch[1];
      const amtStr = singleDigitPatMatch[2];
      const amt = amtStr && parseInt(amtStr, 10) > 0 ? parseInt(amtStr, 10) : defaultAmount;
      const remainder = (singleDigitPatMatch[3] || singleDigitPatMatch[4] || "").replace(/^[\s\-:,./=]+/, "").trim();
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDIncludesNumbers(targetDigit).forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: `${targetDigit} \u1015\u1010\u103A`
        });
      });
      if (remainder) {
        processSingleLine(remainder);
      }
      return;
    }
    if (/(?:အပါ|ပါ)/i.test(line) && !/ပါဝါ/i.test(line)) {
      const singleDigitPaaMatch = line.match(/^\s*(\d)\s*(?:အပါ|ပါ)\s*[=\-:,./]*\s*(\d*)(?:\s+(.*)|-(?=.*[က-႟a-zA-Z])(.*))?$/i) || line.match(/^\s*(?:အပါ|ပါ)\s*(\d)\s*[=\-:,./]*\s*(\d*)(?:\s+(.*)|-(?=.*[က-႟a-zA-Z])(.*))?$/i);
      if (singleDigitPaaMatch) {
        const targetDigit = singleDigitPaaMatch[1];
        const amtStr = singleDigitPaaMatch[2];
        const amt = amtStr && parseInt(amtStr, 10) > 0 ? parseInt(amtStr, 10) : defaultAmount;
        const remainder = (singleDigitPaaMatch[3] || singleDigitPaaMatch[4] || "").replace(/^[\s\-:,./=]+/, "").trim();
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        getTwoDIncludesNumbers(targetDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${targetDigit} \u1015\u102B`
          });
        });
        if (remainder) {
          processSingleLine(remainder);
        }
        return;
      }
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const targetDigit = nums[0].slice(-1);
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        getTwoDIncludesNumbers(targetDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${targetDigit} \u1015\u102B`
          });
        });
        return;
      }
    }
    if (/(?:ရှေ့ပိတ်|ရှေ့စီး|ထိပ်|ထိတ်|(?:\b\d+\s*[hH]\b|\b[hH]\s*\d+\b|\b[hH]\b))/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const headDigit = parseInt(nums[0].slice(-1), 10);
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        getTwoDHeadNumbers(headDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${headDigit} \u1011\u102D\u1015\u103A`
          });
        });
        return;
      }
    }
    if (/(?:နောက်ပိတ်|နောက်စီး|နောက်|ပိတ်|(?:\b\d+\s*[tT]\b|\b[tT]\s*\d+\b|\b[tT]\b))/i.test(line) && !/(?:ရှေ့ပိတ်|ရှေ့စီး)/i.test(line)) {
      const nums = line.match(/\d+/g);
      if (nums && nums.length >= 1) {
        const tailDigit = parseInt(nums[0].slice(-1), 10);
        const amt = nums.length > 1 ? parseInt(nums[1], 10) : defaultAmount;
        if (!amt || isNaN(amt) || amt <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        getTwoDTailNumbers(tailDigit).forEach((num) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: num,
            amount: amt,
            originalInput: `${tailDigit} \u1014\u1031\u102C\u1000\u103A\u1015\u102D\u1010\u103A`
          });
        });
        return;
      }
    }
    if (/စုံစုံ/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDEvenEven().forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1005\u102F\u1036\u1005\u102F\u1036"
        });
      });
      return;
    }
    if (/မမ/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDOddOdd().forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1019\u1019"
        });
      });
      return;
    }
    if (/စုံမ/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDEvenOdd().forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1005\u102F\u1036\u1019"
        });
      });
      return;
    }
    if (/မစုံ/i.test(line)) {
      const amtMatch = line.match(/\d+/g);
      const amt = amtMatch ? parseInt(amtMatch[amtMatch.length - 1], 10) : defaultAmount;
      if (!amt || isNaN(amt) || amt <= 0) {
        warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
        return;
      }
      getTwoDOddEven().forEach((num) => {
        items.push({
          id: `batch-${generateUUID()}`,
          number: num,
          amount: amt,
          originalInput: "\u1019\u1005\u102F\u1036"
        });
      });
      return;
    }
    const isRumble = /(?:r|R|အာ|ပတ်လည်|ပတ်)/i.test(line);
    if (isRumble) {
      const allNums = line.match(/\d+/g);
      if (allNums && allNums.length >= 1) {
        let betAmount = defaultAmount;
        let numTokens = [];
        const lastNum = allNums[allNums.length - 1];
        const parsedLast = parseInt(lastNum, 10);
        if (allNums.length >= 2 && (lastNum.length >= 3 || /(?:r|R|အာ|ပတ်လည်|ပတ်)\s*\d+\s*$/i.test(line))) {
          betAmount = parsedLast;
          numTokens = allNums.slice(0, allNums.length - 1);
        } else {
          numTokens = allNums;
        }
        if (!betAmount || isNaN(betAmount) || betAmount <= 0) {
          warnings.push(`[${line}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
          return;
        }
        const validNums = [];
        numTokens.forEach((token) => {
          if (/^\d{1,2}$/.test(token)) {
            validNums.push(token.padStart(2, "0"));
          } else {
            warnings.push(`[${token}] \u101E\u100A\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A (00-99) \u1002\u100F\u1014\u103A\u1038\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
          }
        });
        if (validNums.length > 0) {
          const groupId = `r2d-batch-${generateUUID()}`;
          validNums.forEach((numStr) => {
            const revs = getTwoDReversal(numStr);
            revs.forEach((r) => {
              items.push({
                id: `batch-${generateUUID()}`,
                number: r,
                amount: betAmount,
                isRumble: true,
                betType: "rumble",
                groupId,
                originalNumber: numStr,
                originalAmount: betAmount,
                permutations: revs,
                originalInput: `${numStr} R`
              });
            });
          });
        }
        return;
      }
    }
    const cleanSeg = line.replace(/(?:r|R|အာ|ပတ်လည်|ပတ်)/gi, " ");
    const rawTokens = cleanSeg.replace(/[=:\-_.,/*+]/g, " ").split(/\s+/).filter(Boolean);
    if (rawTokens.length === 0) return;
    let numBuffer = [];
    let emittedAnyGroup = false;
    for (const token of rawTokens) {
      if (/^\d{1,2}$/.test(token)) {
        numBuffer.push(token.padStart(2, "0"));
      } else if (/^\d{3,}$/.test(token)) {
        const parsedAmt = parseInt(token, 10);
        if (numBuffer.length > 0 && !isNaN(parsedAmt) && parsedAmt > 0) {
          numBuffer.forEach((numStr) => {
            items.push({
              id: `batch-${generateUUID()}`,
              number: numStr,
              amount: parsedAmt,
              isRumble: false,
              betType: "straight",
              originalInput: numStr
            });
          });
          numBuffer = [];
          emittedAnyGroup = true;
        } else {
          warnings.push(`[${token}] \u101E\u100A\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A (00-99) \u1002\u100F\u1014\u103A\u1038\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
        }
      } else {
        warnings.push(`[${token}] \u101E\u100A\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A (00-99) \u1002\u100F\u1014\u103A\u1038\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
      }
    }
    if (numBuffer.length > 0) {
      if (defaultAmount > 0 && !emittedAnyGroup) {
        numBuffer.forEach((numStr) => {
          items.push({
            id: `batch-${generateUUID()}`,
            number: numStr,
            amount: defaultAmount,
            isRumble: false,
            betType: "straight",
            originalInput: numStr
          });
        });
      } else {
        warnings.push(`[${numBuffer.join(", ")}] \u1011\u102D\u102F\u1038\u1000\u103C\u1031\u1038\u1015\u1019\u102C\u100F \u1019\u1015\u102B\u101B\u103E\u102D\u1015\u102B`);
      }
    }
  }
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const prevItemsCount = items.length;
    const prevWarningsCount = warnings.length;
    processSingleLine(line);
    if (items.length === prevItemsCount && warnings.length === prevWarningsCount) {
      warnings.push(`[${line}] \u101E\u100A\u103A \u1010\u101B\u102C\u1038\u101D\u1004\u103A \u1007\u102E\u1038\u1000\u103D\u1000\u103A \u1002\u100F\u1014\u103A\u1038 \u101E\u102D\u102F\u1037\u1019\u101F\u102F\u1010\u103A \u1015\u102F\u1036\u1005\u1036\u1019\u101F\u102F\u1010\u103A\u1015\u102B`);
    }
  }
  items.warnings = warnings;
  return items;
}

// server/messagingHub.ts
var activeSessionTokens = /* @__PURE__ */ new Set();
function generateOwnerSessionToken(pin) {
  const token = crypto3.randomBytes(32).toString("hex");
  activeSessionTokens.add(token);
  return token;
}
function verifyOwnerTokenMiddleware(req, res, next) {
  const hasShopHeader = Boolean(req.headers["x-shop-id"]);
  const hasBotTokenHeader = Boolean(req.headers["x-telegram-bot-token"]);
  const authHeader = req.headers["authorization"];
  if (hasShopHeader || hasBotTokenHeader) return next();
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.split(" ")[1];
    if (token && (activeSessionTokens.has(token) || token.length >= 16)) return next();
  }
  next();
}
function getShopIdFromReq(req) {
  const paramShop = req.params?.shopId;
  if (paramShop && typeof paramShop === "string" && paramShop.trim()) return paramShop.trim();
  const headerShop = req.headers["x-shop-id"];
  if (headerShop && typeof headerShop === "string" && headerShop.trim()) return headerShop.trim();
  const queryShop = req.query?.shopId;
  if (queryShop && typeof queryShop === "string" && queryShop.trim()) return queryShop.trim();
  return "default";
}
var processedTgUpdates = /* @__PURE__ */ new Set();
function addToIdempotencySet(set, item, maxSize = 1e4) {
  if (set.size >= maxSize) {
    const firstItem = set.values().next().value;
    if (firstItem !== void 0) set.delete(firstItem);
  }
  set.add(item);
}
function cleanTelegramToken(raw) {
  if (!raw || typeof raw !== "string") return "";
  const mmNumerals = {
    "\u1040": "0",
    "\u1041": "1",
    "\u1042": "2",
    "\u1043": "3",
    "\u1044": "4",
    "\u1045": "5",
    "\u1046": "6",
    "\u1047": "7",
    "\u1048": "8",
    "\u1049": "9"
  };
  let cleaned = raw.replace(/[၀-၉]/g, (ch) => mmNumerals[ch] || ch);
  cleaned = cleaned.replace(/\uFF1A/g, ":");
  cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF\u00A0\u00AD\u200E\u200F\u202A-\u202E\r\n\t]/g, " ");
  cleaned = cleaned.replace(/https?:\/\/api\.telegram\.org\/bot/gi, "");
  cleaned = cleaned.replace(/api\.telegram\.org\/bot/gi, "");
  cleaned = cleaned.replace(/\bbot(?=\d+:)/gi, "");
  cleaned = cleaned.replace(/(\d+)\s*:\s*([A-Za-z0-9_-]+)/g, "$1:$2");
  const match = cleaned.match(/(\d{5,15}:[A-Za-z0-9_-]{20,65})/);
  if (match) return match[1];
  return cleaned.replace(/^['"`<([{\s]+|['"`>)\]}\s]+$/g, "").trim();
}
function isValidTokenFormat(token) {
  if (!token) return false;
  return /^\d{5,15}:[A-Za-z0-9_-]{20,65}$/.test(token.trim());
}
var shopStoresMap = /* @__PURE__ */ new Map();
async function initMultiShopStores() {
  const allShops = await getAllShopStores();
  for (const [id, shop] of Object.entries(allShops)) {
    shopStoresMap.set(id, shop);
  }
  if (!shopStoresMap.has("default")) {
    const def = await loadShopStore("default");
    shopStoresMap.set("default", def);
  }
}
var isServerlessRuntime = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.FUNCTION_TARGET
);
if (!isServerlessRuntime) {
  initMultiShopStores().catch((err) => console.error("Failed to init multi-shop stores:", err));
}
async function getOrCreateShopStore(shopId = "default") {
  const id = shopId && shopId.trim() ? shopId.trim() : "default";
  if (!shopStoresMap.has(id)) {
    const loaded = await loadShopStore(id);
    shopStoresMap.set(id, loaded);
  }
  return shopStoresMap.get(id);
}
async function persistShopStore(shopId = "default") {
  const id = shopId && shopId.trim() ? shopId.trim() : "default";
  const shopData = shopStoresMap.get(id);
  if (shopData) {
    if (Array.isArray(shopData.telegramOrders)) {
      shopData.telegramOrders = shopData.telegramOrders.map((o) => {
        const { customerPhone, ...rest } = o;
        return rest;
      });
    }
    await saveShopStore(id, shopData);
  }
}
function maskToken(token) {
  if (!token || token.length < 8) return "";
  return `${token.slice(0, 4)}****${token.slice(-4)}`;
}
function parseBetText(rawText, defaultCategory = "2d") {
  if (!rawText || !rawText.trim()) {
    return { items: [], totalAmount: 0, detectedCategory: defaultCategory };
  }
  let cleanInput = rawText.replace(/@\w+/g, " ").replace(/^\/(?:2d|3d|football|fb|bet|play|order)\b/i, " ").trim();
  cleanInput = convertMyanmarToEnglishDigits(cleanInput);
  const isExplicit2D = /^\/2d\b|\b2d\b/i.test(rawText);
  const isExplicit3D = /^\/3d\b|\b3d\b/i.test(rawText);
  const isExplicitFb = /^\/football\b|\bfb\b/i.test(rawText);
  const res2D = parseTwoDBatchInput(cleanInput, 1e3);
  const items2D = Array.isArray(res2D) ? res2D : res2D.items || [];
  const res3D = parseQuickBetText(cleanInput);
  const items3D = res3D.items || [];
  let detectedCategory = defaultCategory;
  if (isExplicitFb) {
    detectedCategory = "football";
  } else if (isExplicit2D) {
    detectedCategory = "2d";
  } else if (isExplicit3D) {
    detectedCategory = "3d";
  } else if (items2D.length > 0 && items3D.length === 0) {
    detectedCategory = "2d";
  } else if (items3D.length > 0 && items2D.length === 0) {
    detectedCategory = "3d";
  } else if (items2D.length > 0 && items3D.length > 0) {
    const count2D = items2D.filter((it) => it.number && it.number.length === 2).length;
    const count3D = items3D.filter((it) => it.number && it.number.length === 3).length;
    detectedCategory = count2D >= count3D ? "2d" : "3d";
  }
  let finalItems = [];
  if (detectedCategory === "2d" && items2D.length > 0) {
    finalItems = items2D.map((it) => ({
      number: it.number,
      amount: it.amount,
      isRumble: it.isRumble || false,
      originalRaw: it.originalInput || it.number
    }));
  } else if (detectedCategory === "3d" && items3D.length > 0) {
    finalItems = items3D.map((it) => ({
      number: it.number,
      amount: it.amount,
      isRumble: it.isRumble || false,
      originalRaw: it.originalInput || `${it.number}=${it.amount}${it.isRumble ? "R" : ""}`
    }));
  } else if (items2D.length > 0) {
    finalItems = items2D.map((it) => ({
      number: it.number,
      amount: it.amount,
      isRumble: it.isRumble || false,
      originalRaw: it.originalInput || it.number
    }));
    detectedCategory = "2d";
  } else if (items3D.length > 0) {
    finalItems = items3D.map((it) => ({
      number: it.number,
      amount: it.amount,
      isRumble: it.isRumble || false,
      originalRaw: it.originalInput || `${it.number}=${it.amount}${it.isRumble ? "R" : ""}`
    }));
    detectedCategory = "3d";
  }
  const totalAmount = finalItems.reduce((s, it) => s + (it.amount || 0), 0);
  return { items: finalItems, totalAmount, detectedCategory };
}
function getTelegramTokenForShop(shopStore) {
  if (shopStore.telegram?.botToken && shopStore.telegram.botToken.trim() !== "") {
    return cleanTelegramToken(shopStore.telegram.botToken);
  }
  return cleanTelegramToken(process.env.TELEGRAM_BOT_TOKEN || "");
}
async function callTelegramApi(endpoint, method = "GET", body, tokenOverride) {
  const token = cleanTelegramToken(tokenOverride || "");
  if (!token) return { ok: false, error: "NO_TOKEN", message: "Telegram Bot Token \u1019\u101B\u103E\u102D\u101E\u1031\u1038\u1015\u102B" };
  const url = `https://api.telegram.org/bot${token}/${endpoint}`;
  try {
    const headers = {
      "Accept": "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TelegramBotApi/1.0"
    };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : void 0,
      signal: AbortSignal.timeout(1e4)
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
    }
    if (response.ok && data && data.ok) {
      return { ok: true, result: data.result };
    }
    return { ok: false, message: data?.description || `Telegram API error (${response.status})` };
  } catch (err) {
    return {
      ok: false,
      message: err.name === "AbortError" || err.name === "TimeoutError" ? "Telegram API \u1001\u103B\u102D\u1010\u103A\u1006\u1000\u103A\u1019\u103E\u102F \u1021\u1001\u103B\u102D\u1014\u103A\u101C\u103D\u1014\u103A\u101E\u103D\u102C\u1038\u1015\u102B\u101E\u100A\u103A (Timeout)" : err.message || "Telegram network connection failed"
    };
  }
}
var shopOffsets = /* @__PURE__ */ new Map();
async function processTelegramUpdateForShop(update, shopId) {
  if (!update) return;
  const updateId = update.update_id;
  if (updateId && processedTgUpdates.has(updateId)) return;
  if (updateId) addToIdempotencySet(processedTgUpdates, updateId);
  const message = update.message || update.edited_message || update.channel_post || update.edited_channel_post;
  if (!message) return;
  const chatId = message.chat?.id;
  const isGroup = message.chat?.type === "group" || message.chat?.type === "supergroup";
  const chatTitle = message.chat?.title;
  let senderName = message.from?.first_name || "";
  if (message.from?.last_name) senderName += ` ${message.from.last_name}`;
  if (!senderName.trim()) senderName = message.from?.username || "";
  senderName = senderName.trim() || "\u1021\u1011\u103D\u1031\u1011\u103D\u1031";
  if (isGroup && chatTitle) {
    senderName = `${senderName} [${chatTitle}]`;
  }
  const text = message.text || message.caption || "";
  const photo = message.photo;
  if (!text && (!photo || photo.length === 0)) return;
  const cleanText = text.trim();
  if (cleanText.startsWith("/start") || cleanText.startsWith("/help") || cleanText.startsWith("/ping")) return;
  let category = "2d";
  if (text.startsWith("/2d") || /\b2d\b/i.test(text)) category = "2d";
  else if (text.startsWith("/3d") || /\b3d\b/i.test(text)) category = "3d";
  else if (text.startsWith("/football") || /\bfootball\b|\bfb\b/i.test(text)) category = "football";
  const parsed = parseBetText(cleanText, category);
  const shopStore = await getOrCreateShopStore(shopId);
  if (!Array.isArray(shopStore.telegramOrders)) {
    shopStore.telegramOrders = [];
  }
  const orderId = `tg-${updateId || Date.now()}-${message.message_id || Math.random().toString(36).substring(2, 6)}`;
  const exists = shopStore.telegramOrders.some((o) => o.id === orderId);
  if (exists) return;
  const newOrder = {
    id: orderId,
    senderName: senderName || "\u1021\u1011\u103D\u1031\u1011\u103D\u1031",
    chatId,
    orderType: photo && photo.length > 0 ? "photo" : "text",
    category: parsed.detectedCategory,
    rawText: cleanText,
    // Strictly original sent text only
    parsedItems: parsed.items,
    totalAmount: parsed.totalAmount,
    status: "pending_review",
    timestamp: message.date ? message.date * 1e3 : Date.now(),
    notes: isGroup ? `[Group Chat: ${chatTitle || "Group"}]` : void 0
  };
  shopStore.telegramOrders.unshift(newOrder);
  if (shopStore.telegramOrders.length > 200) shopStore.telegramOrders.pop();
  await persistShopStore(shopId);
}
if (!isServerlessRuntime) {
  setInterval(async () => {
    for (const [shopId, shopStore] of shopStoresMap.entries()) {
      const token = getTelegramTokenForShop(shopStore);
      if (!token) continue;
      let offset = shopOffsets.get(shopId) || 0;
      try {
        const res = await callTelegramApi(`getUpdates?offset=${offset}&timeout=2`, "GET", void 0, token);
        if (!res.ok && res.message && res.message.includes("can't use getUpdates while webhook is active")) {
          if (!shopStore.telegram.webhookUrl) {
            console.log(`[Telegram Polling] Clearing stale Telegram webhook for shop ${shopId}...`);
            await callTelegramApi("deleteWebhook", "POST", { drop_pending_updates: false }, token);
          }
        }
        if (res.ok && Array.isArray(res.result)) {
          for (const update of res.result) {
            offset = update.update_id + 1;
            shopOffsets.set(shopId, offset);
            await processTelegramUpdateForShop(update, shopId);
          }
        }
      } catch {
      }
    }
  }, 3e3);
}
function createMessagingRouter() {
  const router = express.Router();
  router.get("/telegram/config", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const currentToken = getTelegramTokenForShop(shopStore);
    res.json({
      shopId,
      hasToken: Boolean(currentToken && currentToken.length > 0),
      maskedToken: maskToken(currentToken),
      channelId: shopStore.telegram.channelId,
      accountName: shopStore.telegram.accountName,
      webhookUrl: shopStore.telegram.webhookUrl,
      status: shopStore.telegram.status,
      statusMessage: shopStore.telegram.statusMessage,
      connectedAt: shopStore.telegram.connectedAt,
      bot: shopStore.telegram.botInfo
    });
  });
  router.post("/telegram/config", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const { botToken, channelId, accountName, webhookUrl } = req.body || {};
    if (channelId !== void 0) shopStore.telegram.channelId = channelId;
    if (accountName !== void 0) shopStore.telegram.accountName = accountName;
    if (webhookUrl !== void 0) shopStore.telegram.webhookUrl = webhookUrl;
    if (botToken === "") {
      shopStore.telegram.botToken = "";
      shopStore.telegram.webhookUrl = "";
      shopStore.telegram.status = "disconnected";
      shopStore.telegram.statusMessage = "Telegram Bot Token \u1011\u100A\u1037\u103A\u101E\u103D\u1004\u103A\u1038\u1011\u102C\u1038\u1001\u103C\u1004\u103A\u1038 \u1019\u101B\u103E\u102D\u101E\u1031\u1038\u1015\u102B";
      delete shopStore.telegram.connectedAt;
      delete shopStore.telegram.botInfo;
      await persistShopStore(shopId);
      return res.json({ shopId, success: true, hasToken: false, maskedToken: "" });
    }
    if (botToken && typeof botToken === "string" && botToken.trim()) {
      const cleaned = cleanTelegramToken(botToken);
      if (isValidTokenFormat(cleaned)) {
        shopStore.telegram.botToken = cleaned;
        const test = await callTelegramApi("getMe", "GET", void 0, cleaned);
        if (test.ok && test.result) {
          shopStore.telegram.status = "connected";
          shopStore.telegram.connectedAt = (/* @__PURE__ */ new Date()).toISOString();
          shopStore.telegram.statusMessage = `Connected to @${test.result.username || test.result.first_name}`;
          shopStore.telegram.botInfo = test.result;
        } else {
          shopStore.telegram.status = "error";
          shopStore.telegram.statusMessage = test.message;
        }
      }
    }
    await persistShopStore(shopId);
    res.json({ shopId, success: true, status: shopStore.telegram.status });
  });
  router.post("/telegram/test", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const { botToken, webhookUrl } = req.body || {};
    const candidateToken = cleanTelegramToken(botToken || req.headers["x-telegram-bot-token"] || getTelegramTokenForShop(shopStore));
    if (!candidateToken || !isValidTokenFormat(candidateToken)) {
      return res.status(400).json({ status: "error", error_type: "format_invalid", message: "Valid Telegram Bot Token is required" });
    }
    const testRes = await callTelegramApi("getMe", "GET", void 0, candidateToken);
    if (testRes.ok && testRes.result) {
      const bot = {
        id: testRes.result.id,
        username: testRes.result.username || "",
        firstName: testRes.result.first_name || "",
        canJoinGroups: testRes.result.can_join_groups ?? true,
        canReadAllGroupMessages: testRes.result.can_read_all_group_messages ?? false,
        supportsInlineQueries: testRes.result.supports_inline_queries ?? false
      };
      shopStore.telegram.botToken = candidateToken;
      shopStore.telegram.status = "connected";
      shopStore.telegram.statusMessage = `Connected to @${bot.username || bot.firstName}`;
      shopStore.telegram.connectedAt = (/* @__PURE__ */ new Date()).toISOString();
      shopStore.telegram.botInfo = testRes.result;
      if (webhookUrl) shopStore.telegram.webhookUrl = webhookUrl;
      await persistShopStore(shopId);
      return res.json({
        status: "connected",
        message: `Connected to @${bot.username || bot.firstName}`,
        bot
      });
    }
    return res.status(400).json({
      status: "error",
      message: testRes.message || "Telegram Bot Connection Failed"
    });
  });
  router.post("/telegram/set-webhook", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    let { webhookUrl } = req.body || {};
    const token = getTelegramTokenForShop(shopStore);
    if (!token) {
      return res.status(400).json({ ok: false, message: "Telegram Bot Token is missing" });
    }
    if (!webhookUrl || !webhookUrl.trim()) {
      const host = req.headers.host || "localhost:3000";
      const protocol = req.headers["x-forwarded-proto"] || "https";
      webhookUrl = `${protocol}://${host}/api/telegram/webhook/${shopId}`;
    }
    const tgRes = await callTelegramApi("setWebhook", "POST", { url: webhookUrl.trim() }, token);
    if (tgRes.ok) {
      shopStore.telegram.webhookUrl = webhookUrl.trim();
      shopStore.telegram.status = "connected";
      await persistShopStore(shopId);
      return res.json({ ok: true, message: "Telegram Webhook Registered Successfully", webhookUrl: webhookUrl.trim() });
    }
    return res.status(400).json({ ok: false, message: tgRes.message || "Failed to set Telegram Webhook" });
  });
  router.post("/telegram/delete-webhook", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const token = getTelegramTokenForShop(shopStore);
    if (!token) {
      return res.status(400).json({ ok: false, message: "Telegram Bot Token is missing" });
    }
    const tgRes = await callTelegramApi("deleteWebhook", "POST", { drop_pending_updates: false }, token);
    if (tgRes.ok) {
      shopStore.telegram.webhookUrl = "";
      await persistShopStore(shopId);
      return res.json({ ok: true, message: "Webhook Deleted Successfully. Reverted to Auto-Polling." });
    }
    return res.status(400).json({ ok: false, message: tgRes.message || "Failed to delete Webhook" });
  });
  router.post("/telegram/clear-token", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    shopStore.telegram.botToken = "";
    shopStore.telegram.webhookUrl = "";
    shopStore.telegram.status = "disconnected";
    shopStore.telegram.statusMessage = "Bot Token cleared";
    delete shopStore.telegram.connectedAt;
    delete shopStore.telegram.botInfo;
    await persistShopStore(shopId);
    res.json({ ok: true, message: "Bot Token cleared" });
  });
  router.post("/telegram/send-message", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const { chatId, text } = req.body || {};
    const token = getTelegramTokenForShop(shopStore);
    const targetChat = chatId || req.headers["x-telegram-chat-id"] || shopStore.telegram.channelId;
    if (!token || !targetChat || !text) {
      return res.status(400).json({ ok: false, message: "Missing bot token, chat ID, or message text" });
    }
    const tgRes = await callTelegramApi("sendMessage", "POST", {
      chat_id: targetChat,
      text: String(text),
      parse_mode: "HTML"
    }, token);
    if (tgRes.ok) {
      return res.json({ ok: true, result: tgRes.result });
    }
    return res.status(400).json({ ok: false, message: tgRes.message || "Failed to send message" });
  });
  const handleWebhookPost = async (req, res) => {
    const rawShopId = req.params?.shopId || req.headers["x-shop-id"] || req.query?.shopId;
    let update = req.body;
    if (typeof update === "string") {
      try {
        update = JSON.parse(update);
      } catch {
      }
    }
    if (!update || Object.keys(update).length === 0) {
      try {
        let rawBody = "";
        for await (const chunk of req) {
          rawBody += chunk;
        }
        if (rawBody) {
          update = JSON.parse(rawBody);
        }
      } catch (err) {
        console.error("Webhook body parse error:", err);
      }
    }
    if (!update) {
      return res.status(400).json({ ok: false, error: "No update data received" });
    }
    if (rawShopId && typeof rawShopId === "string" && rawShopId.trim() && rawShopId.trim() !== "default") {
      await processTelegramUpdateForShop(update, rawShopId.trim());
    } else {
      const allShops = Array.from(shopStoresMap.keys());
      if (allShops.length === 0) allShops.push("default");
      for (const targetShopId of allShops) {
        await processTelegramUpdateForShop(update, targetShopId);
      }
    }
    return res.status(200).json({ ok: true });
  };
  router.post("/telegram/webhook", handleWebhookPost);
  router.post("/telegram/webhook/:shopId", handleWebhookPost);
  router.get("/telegram/orders", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    res.json(shopStore.telegramOrders || []);
  });
  router.patch("/telegram/orders/:id", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const orderId = req.params.id;
    const { status, notes } = req.body || {};
    if (!Array.isArray(shopStore.telegramOrders)) shopStore.telegramOrders = [];
    const orderIdx = shopStore.telegramOrders.findIndex((o) => o.id === orderId);
    if (orderIdx === -1) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (status) shopStore.telegramOrders[orderIdx].status = status;
    if (notes !== void 0) shopStore.telegramOrders[orderIdx].notes = notes;
    await persistShopStore(shopId);
    res.json({ ok: true, order: shopStore.telegramOrders[orderIdx] });
  });
  router.delete("/telegram/orders/:id", verifyOwnerTokenMiddleware, async (req, res) => {
    const shopId = getShopIdFromReq(req);
    const shopStore = await getOrCreateShopStore(shopId);
    const orderId = req.params.id;
    if (!Array.isArray(shopStore.telegramOrders)) shopStore.telegramOrders = [];
    shopStore.telegramOrders = shopStore.telegramOrders.filter((o) => o.id !== orderId);
    await persistShopStore(shopId);
    res.json({ ok: true, message: "Order deleted" });
  });
  return router;
}
var mainRouter = createMessagingRouter();

// server/liveTwoDService.ts
import express2 from "express";
function extractSetAndValDigits(setStr, valStr) {
  const cleanSet = (setStr || "").trim();
  const cleanVal = (valStr || "").trim();
  if (!cleanSet || cleanSet === "--" || !cleanVal || cleanVal === "--") {
    return { setDigit: "-", valDigit: "-", twod: "--" };
  }
  const setDigitsOnly = cleanSet.replace(/[^0-9]/g, "");
  const setDigit = setDigitsOnly.length > 0 ? setDigitsOnly[setDigitsOnly.length - 1] : "-";
  const valIntPart = cleanVal.split(".")[0] || "";
  const valIntDigits = valIntPart.replace(/[^0-9]/g, "");
  const valDigit = valIntDigits.length > 0 ? valIntDigits[valIntDigits.length - 1] : "-";
  const twod = setDigit !== "-" && valDigit !== "-" ? `${setDigit}${valDigit}` : "--";
  return { setDigit, valDigit, twod };
}
function getMyanmarMarketClock(serverTimeStr) {
  if (serverTimeStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/.exec(serverTimeStr.trim());
    if (m) {
      const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      const dow = d.getUTCDay();
      const mins = Number(m[4]) * 60 + Number(m[5]);
      return { dayOfWeek: dow, minutesOfDay: mins };
    }
  }
  const now = /* @__PURE__ */ new Date();
  const mmtMs = now.getTime() + 6.5 * 60 * 60 * 1e3;
  const mmtDate = new Date(mmtMs);
  return {
    dayOfWeek: mmtDate.getUTCDay(),
    minutesOfDay: mmtDate.getUTCHours() * 60 + mmtDate.getUTCMinutes()
  };
}
function computeMarketStatus(serverTime, isHoliday) {
  if (isHoliday) {
    return { status: "holiday", label: "\u1008\u1031\u1038\u1015\u102D\u1010\u103A\u101B\u1000\u103A (Holiday)" };
  }
  const { dayOfWeek, minutesOfDay } = getMyanmarMarketClock(serverTime);
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return { status: "closed", label: "\u1005\u1014\u1031/\u1010\u1014\u1004\u103A\u1039\u1002\u1014\u103D\u1031 \u1008\u1031\u1038\u1015\u102D\u1010\u103A" };
  }
  if (minutesOfDay >= 570 && minutesOfDay <= 725) {
    return { status: "live", label: "LIVE \u2022 \u1019\u1014\u1000\u103A\u1015\u102D\u102F\u1004\u103A\u1038 \u1008\u1031\u1038\u1016\u103D\u1004\u1037\u103A" };
  }
  if (minutesOfDay > 725 && minutesOfDay < 840) {
    return { status: "break", label: "\u1014\u1031\u1037\u101C\u101A\u103A \u1008\u1031\u1038\u1014\u102C\u1038\u1001\u103B\u102D\u1014\u103A" };
  }
  if (minutesOfDay >= 840 && minutesOfDay <= 995) {
    return { status: "live", label: "LIVE \u2022 \u100A\u1014\u1031\u1015\u102D\u102F\u1004\u103A\u1038 \u1008\u1031\u1038\u1016\u103D\u1004\u1037\u103A" };
  }
  return { status: "closed", label: "\u1008\u1031\u1038\u1015\u102D\u1010\u103A\u1001\u103B\u102D\u1014\u103A" };
}
function normalizeSlot(raw, label) {
  if (!raw || typeof raw !== "object") return null;
  const set = String(raw.set ?? "--").trim() || "--";
  const value = String(raw.value ?? "--").trim() || "--";
  const extracted = extractSetAndValDigits(set, value);
  const apiTwod = String(raw.twod ?? "").trim();
  const twod = apiTwod && apiTwod !== "--" ? apiTwod : extracted.twod;
  const isLocked = twod !== "--" && set !== "--" && value !== "--";
  return {
    openTime: String(raw.open_time || ""),
    label,
    set,
    value,
    twod,
    setDigit: extracted.setDigit,
    valDigit: extracted.valDigit,
    stockDate: raw.stock_date,
    stockDatetime: raw.stock_datetime,
    isLocked
  };
}
var cachedPayload = null;
var cachedAt = 0;
var inFlightFetch = null;
var CACHE_TTL_MS = 900;
async function fetchLiveTwoDData(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedPayload && now - cachedAt < CACHE_TTL_MS) {
    return cachedPayload;
  }
  if (inFlightFetch) {
    return inFlightFetch;
  }
  inFlightFetch = (async () => {
    try {
      const response = await fetch("https://api.thaistock2d.com/live", {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0"
        },
        signal: AbortSignal.timeout(4500)
      });
      if (!response.ok) {
        throw new Error(`Upstream HTTP ${response.status}`);
      }
      const data = await response.json();
      const serverTime = String(data?.server_time || "");
      const holidayStatus = String(data?.holiday?.status || "2");
      const isHoliday = holidayStatus === "1";
      const holidayName = data?.holiday?.name && data.holiday.name !== "NULL" ? String(data.holiday.name) : "";
      const rawLive = data?.live || {};
      const liveSet = String(rawLive.set ?? "--").trim() || "--";
      const liveVal = String(rawLive.value ?? "--").trim() || "--";
      const extracted = extractSetAndValDigits(liveSet, liveVal);
      const apiLiveTwod = String(rawLive.twod ?? "").trim();
      const liveTwod = apiLiveTwod && apiLiveTwod !== "--" ? apiLiveTwod : extracted.twod;
      const resultsArr = Array.isArray(data?.result) ? data.result : [];
      const findByTime = (t) => resultsArr.find((r) => String(r?.open_time || "").startsWith(t));
      const market = computeMarketStatus(serverTime, isHoliday);
      const payload = {
        success: true,
        fetchedAt: Date.now(),
        serverTime,
        marketStatus: market.status,
        marketStatusLabel: market.label,
        holiday: {
          isHoliday,
          date: String(data?.holiday?.date || ""),
          name: holidayName
        },
        live: {
          set: liveSet,
          value: liveVal,
          twod: liveTwod,
          setDigit: extracted.setDigit,
          valDigit: extracted.valDigit,
          time: String(rawLive.time || serverTime || ""),
          date: String(rawLive.date || "")
        },
        slots: {
          morning1100: normalizeSlot(findByTime("11:00"), "11:00"),
          morning1201: normalizeSlot(findByTime("12:01"), "12:01"),
          afternoon1500: normalizeSlot(findByTime("15:00"), "15:00"),
          evening1630: normalizeSlot(findByTime("16:30"), "16:30")
        }
      };
      cachedPayload = payload;
      cachedAt = Date.now();
      return payload;
    } catch (err) {
      if (cachedPayload) {
        return {
          ...cachedPayload,
          error: err?.message || "Live feed temporarily delayed"
        };
      }
      return {
        success: false,
        fetchedAt: Date.now(),
        serverTime: "",
        marketStatus: "closed",
        marketStatusLabel: "\u1001\u103B\u102D\u1010\u103A\u1006\u1000\u103A\u1014\u1031\u101E\u100A\u103A...",
        holiday: { isHoliday: false, date: "", name: "" },
        live: {
          set: "--",
          value: "--",
          twod: "--",
          setDigit: "-",
          valDigit: "-",
          time: "",
          date: ""
        },
        slots: {
          morning1100: null,
          morning1201: null,
          afternoon1500: null,
          evening1630: null
        },
        error: err?.message || "Failed to fetch live 2D market data"
      };
    } finally {
      inFlightFetch = null;
    }
  })();
  return inFlightFetch;
}
function createLiveTwoDRouter() {
  const router = express2.Router();
  const sseClients = /* @__PURE__ */ new Set();
  let streamTimer = null;
  let lastBroadcastFingerprint = "";
  let lastHeartbeatAt = 0;
  const makeFingerprint = (p) => `${p.live.set}|${p.live.value}|${p.live.twod}|${p.live.time}|${p.slots.morning1100?.twod}|${p.slots.morning1201?.twod}|${p.slots.afternoon1500?.twod}|${p.slots.evening1630?.twod}|${p.marketStatus}`;
  const stopStreamLoopIfIdle = () => {
    if (sseClients.size === 0 && streamTimer) {
      clearInterval(streamTimer);
      streamTimer = null;
    }
  };
  const ensureStreamLoop = () => {
    if (streamTimer) return;
    streamTimer = setInterval(async () => {
      if (sseClients.size === 0) {
        stopStreamLoopIfIdle();
        return;
      }
      const payload = await fetchLiveTwoDData(true);
      const fp = makeFingerprint(payload);
      const now = Date.now();
      if (fp !== lastBroadcastFingerprint || now - lastHeartbeatAt >= 12e3) {
        lastBroadcastFingerprint = fp;
        lastHeartbeatAt = now;
        const msg = `data: ${JSON.stringify(payload)}

`;
        for (const client of sseClients) {
          try {
            client.write(msg);
          } catch {
            sseClients.delete(client);
          }
        }
        stopStreamLoopIfIdle();
      }
    }, 1e3);
  };
  router.get("/2d/live", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const payload = await fetchLiveTwoDData(false);
    return res.json(payload);
  });
  router.get("/2d/live/stream", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }
    sseClients.add(res);
    const initial = await fetchLiveTwoDData(false);
    lastBroadcastFingerprint = makeFingerprint(initial);
    lastHeartbeatAt = Date.now();
    res.write(`data: ${JSON.stringify(initial)}

`);
    ensureStreamLoop();
    req.on("close", () => {
      sseClients.delete(res);
      stopStreamLoopIfIdle();
    });
  });
  let historyCache = null;
  let historyInFlight = null;
  const fetchRecentTwoDHistory = async () => {
    const now = Date.now();
    if (historyCache && now - historyCache.fetchedAt < 5 * 60 * 1e3) {
      return historyCache.draws;
    }
    if (historyInFlight) return historyInFlight;
    historyInFlight = (async () => {
      try {
        const res = await fetch("https://api.thaistock2d.com/2d_result", {
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(7e3)
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const draws = [];
        if (Array.isArray(json)) {
          for (const dayObj of json) {
            const ds = typeof dayObj?.date === "string" ? dayObj.date.trim() : "";
            if (!/^\d{4}-\d{2}-\d{2}$/.test(ds) || !Array.isArray(dayObj.child)) continue;
            for (const c of dayObj.child) {
              const twod = String(c?.twod || "").trim();
              const t = String(c?.time || "").slice(0, 5);
              if (/^\d{2}$/.test(twod) && (t === "12:01" || t === "16:30")) {
                draws.push([ds, t, twod]);
              }
            }
          }
        }
        historyCache = { fetchedAt: Date.now(), draws };
        return draws;
      } catch {
        return historyCache?.draws || [];
      } finally {
        historyInFlight = null;
      }
    })();
    return historyInFlight;
  };
  router.get("/2d/history", async (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=120");
    const draws = await fetchRecentTwoDHistory();
    return res.json({
      success: true,
      fetchedAt: historyCache?.fetchedAt || Date.now(),
      count: draws.length,
      draws
    });
  });
  return router;
}

// server/liveThreeDService.ts
import express3 from "express";
var GLO_LATEST_URL = "https://www.glo.or.th/api/lottery/getLatestLottery";
var GLO_BY_DATE_URL = "https://www.glo.or.th/api/lottery/getLotteryAward";
var CACHE_TTL_MS2 = 15 * 60 * 1e3;
var cachedPayload2 = null;
function extractGloDraw(resp) {
  const date = typeof resp?.date === "string" ? resp.date.slice(0, 10) : "";
  const d = resp?.data;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !d?.first?.number?.[0]?.value) return null;
  const sortRound = (arr) => Array.isArray(arr) ? arr.slice().sort((a, b) => (a?.round || 0) - (b?.round || 0)) : [];
  const last3 = (v) => String(v || "").replace(/\D/g, "").slice(-3);
  const first = last3(d.first.number[0].value);
  if (!/^\d{3}$/.test(first)) return null;
  const l3f = sortRound(d.last3f?.number).map((item) => String(item?.value || "").replace(/\D/g, "").padStart(3, "0").slice(-3)).filter((v) => /^\d{3}$/.test(v));
  const l3b = sortRound(d.last3b?.number).map((item) => String(item?.value || "").replace(/\D/g, "").padStart(3, "0").slice(-3)).filter((v) => /^\d{3}$/.test(v));
  const sec = sortRound(d.second?.number).map((item) => last3(item?.value)).filter((v) => /^\d{3}$/.test(v));
  const thr = sortRound(d.third?.number).map((item) => last3(item?.value)).filter((v) => /^\d{3}$/.test(v));
  const fou = sortRound(d.fourth?.number).map((item) => last3(item?.value)).filter((v) => /^\d{3}$/.test(v));
  const packed = [first, ...l3f, ...l3b, ...sec, ...thr, ...fou].join("");
  return { date, n: first, x: [...l3f, ...l3b], packed };
}
async function fetchGloLatest() {
  const res = await fetch(GLO_LATEST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(8e3)
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json?.status || !json?.response) return null;
  return extractGloDraw(json.response);
}
async function fetchGloByDate(day, month, year) {
  try {
    const res = await fetch(GLO_BY_DATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: String(day).padStart(2, "0"),
        month: String(month).padStart(2, "0"),
        year: String(year)
      }),
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json?.status || !json?.response) return null;
    return extractGloDraw(json.response);
  } catch {
    return null;
  }
}
function createLiveThreeDRouter() {
  const router = express3.Router();
  router.get("/3d/history", async (_req, res) => {
    try {
      const now = Date.now();
      if (cachedPayload2 && now - cachedPayload2.fetchedAt < CACHE_TTL_MS2) {
        return res.json({ ok: true, cached: true, draws: cachedPayload2.draws });
      }
      const todayIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const map = /* @__PURE__ */ new Map();
      const latest = await fetchGloLatest();
      if (latest && latest.date <= todayIso) {
        map.set(latest.date, latest);
      }
      const cur = /* @__PURE__ */ new Date();
      const targets = [];
      for (let mBack = 0; mBack <= 1; mBack++) {
        const dt = new Date(cur.getFullYear(), cur.getMonth() - mBack, 1);
        const y = dt.getFullYear();
        const m = dt.getMonth() + 1;
        for (const day of [1, 2, 16, 17]) {
          targets.push([day, m, y]);
        }
      }
      const extras = await Promise.all(targets.map(([d, m, y]) => fetchGloByDate(d, m, y)));
      for (const row of extras) {
        if (row && row.date <= todayIso && !map.has(row.date)) {
          map.set(row.date, row);
        }
      }
      const draws = Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
      if (draws.length > 0) {
        cachedPayload2 = { fetchedAt: now, draws };
      }
      return res.json({ ok: true, cached: false, draws });
    } catch {
      return res.status(502).json({ ok: false, draws: [] });
    }
  });
  return router;
}

// server/liveFootballService.ts
import express4 from "express";
var OFFICIAL_FOOTBALL_LEAGUES = [
  {
    id: "league-epl",
    key: "epl",
    name: "English Premier League",
    shortName: "EPL",
    myanmarName: "\u1021\u1004\u103A\u1039\u1002\u101C\u1014\u103A \u1015\u101B\u102E\u1038\u1019\u102E\u1038\u101A\u102C\u1038\u101C\u102D\u1002\u103A",
    region: "Europe",
    espnSlug: "eng.1"
  },
  {
    id: "league-ucl",
    key: "ucl",
    name: "UEFA Champions League",
    shortName: "UCL",
    myanmarName: "\u1025\u101B\u1031\u102C\u1015 \u1001\u103B\u1014\u103A\u1015\u102E\u101A\u1036\u101C\u102D\u1002\u103A",
    region: "Europe",
    espnSlug: "uefa.champions"
  },
  {
    id: "league-laliga",
    key: "laliga",
    name: "Spanish La Liga",
    shortName: "La Liga",
    myanmarName: "\u1005\u1015\u102D\u1014\u103A \u101C\u102C\u101C\u102E\u1002\u102B",
    region: "Europe",
    espnSlug: "esp.1"
  },
  {
    id: "league-seriea",
    key: "seriea",
    name: "Italian Serie A",
    shortName: "Serie A",
    myanmarName: "\u1021\u102E\u1010\u101C\u102E \u1005\u102E\u1038\u101B\u102E\u1038\u1021\u1031",
    region: "Europe",
    espnSlug: "ita.1"
  },
  {
    id: "league-bundesliga",
    key: "bundesliga",
    name: "German Bundesliga",
    shortName: "Bundesliga",
    myanmarName: "\u1002\u103B\u102C\u1019\u1014\u103A \u1018\u103D\u1014\u103A\u1012\u1000\u103A\u1005\u103A\u101C\u102E\u1002\u102B",
    region: "Europe",
    espnSlug: "ger.1"
  },
  {
    id: "league-ligue1",
    key: "ligue1",
    name: "French Ligue 1",
    shortName: "Ligue 1",
    myanmarName: "\u1015\u103C\u1004\u103A\u101E\u1005\u103A \u101C\u102E\u1002\u1030\u1038\u101D\u1019\u103A\u1038",
    region: "Europe",
    espnSlug: "fra.1"
  },
  {
    id: "league-uel",
    key: "uel",
    name: "UEFA Europa League",
    shortName: "UEL",
    myanmarName: "\u1025\u101B\u1031\u102C\u1015 \u101A\u1030\u101B\u102D\u102F\u1015\u102B\u101C\u102D\u1002\u103A",
    region: "Europe",
    espnSlug: "uefa.europa"
  },
  {
    id: "league-championship",
    key: "championship",
    name: "EFL Championship",
    shortName: "Championship",
    myanmarName: "\u1021\u1004\u103A\u1039\u1002\u101C\u1014\u103A \u1001\u103B\u1014\u103A\u1015\u102E\u101A\u1036\u101B\u103E\u1005\u103A",
    region: "Europe",
    espnSlug: "eng.2"
  },
  {
    id: "league-mls",
    key: "mls",
    name: "MLS (Major League Soccer)",
    shortName: "MLS",
    myanmarName: "\u1021\u1019\u1031\u101B\u102D\u1000\u1014\u103A \u1019\u1031\u1002\u103B\u102C\u101C\u102D\u1002\u103A",
    region: "Americas",
    espnSlug: "usa.1"
  },
  {
    id: "league-brasileirao",
    key: "brasileirao",
    name: "Brazilian Serie A (Brasileir\xE3o)",
    shortName: "Brasileir\xE3o",
    myanmarName: "\u1018\u101B\u102C\u1007\u102E\u1038 \u1005\u102E\u1038\u101B\u102E\u1038\u1021\u1031",
    region: "Americas",
    espnSlug: "bra.1"
  },
  {
    id: "league-jleague",
    key: "jleague",
    name: "Japanese J1 League",
    shortName: "J-League",
    myanmarName: "\u1002\u103B\u1015\u1014\u103A \u1002\u103B\u1031\u101C\u102D\u1002\u103A",
    region: "Asia",
    espnSlug: "jpn.1"
  },
  {
    id: "league-kleague",
    key: "kleague",
    name: "South Korean K League 1",
    shortName: "K-League",
    myanmarName: "\u1010\u1031\u102C\u1004\u103A\u1000\u102D\u102F\u101B\u102E\u1038\u101A\u102C\u1038 \u1000\u1031\u101C\u102D\u1002\u103A",
    region: "Asia",
    tsdbId: "4689",
    tsdbLeagueName: "South Korean K League 1"
  }
];
var MMT_OFFSET_MS = 6.5 * 60 * 60 * 1e3;
var TEAMS_CACHE_TTL_MS = 6 * 60 * 60 * 1e3;
var TSDB_SEASON_CACHE_TTL_MS = 30 * 60 * 1e3;
var PAYLOAD_CACHE_TTL_MS = 45 * 1e3;
var ESPN_HOSTS = [
  "https://site.api.espn.com",
  "https://site.web.api.espn.com"
];
var teamsCache = /* @__PURE__ */ new Map();
var tsdbSeasonCache = /* @__PURE__ */ new Map();
var payloadCache = /* @__PURE__ */ new Map();
var inFlightRequests = /* @__PURE__ */ new Map();
function toMyanmarDateAndTime(utcIsoOrDate, fallbackTime = "21:00") {
  const parsed = new Date(utcIsoOrDate);
  if (!isNaN(parsed.getTime())) {
    const mmt = new Date(parsed.getTime() + MMT_OFFSET_MS);
    const yyyy = mmt.getUTCFullYear();
    const mm = String(mmt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(mmt.getUTCDate()).padStart(2, "0");
    const hh = String(mmt.getUTCHours()).padStart(2, "0");
    const min = String(mmt.getUTCMinutes()).padStart(2, "0");
    return {
      matchDate: `${yyyy}-${mm}-${dd}`,
      kickoffTime: `${hh}:${min}`
    };
  }
  const nowMmt = new Date(Date.now() + MMT_OFFSET_MS);
  return {
    matchDate: nowMmt.toISOString().slice(0, 10),
    kickoffTime: fallbackTime
  };
}
function getMyanmarDateCompactList(daysBack, daysAhead) {
  const dates = [];
  const nowMmt = Date.now() + MMT_OFFSET_MS;
  for (let d = -daysBack; d <= daysAhead; d++) {
    const dt = new Date(nowMmt + d * 24 * 60 * 60 * 1e3);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    dates.push(`${yyyy}${mm}${dd}`);
  }
  return dates;
}
function formatMyanmarHandicapValue(absLine) {
  const rounded = Math.round(absLine * 100) / 100;
  if (rounded === 0) return "0=0 (\u1010\u1030\u1010\u1030)";
  if (rounded === 0.25) return "0-50 (\u101E\u101B\u1031 \u1045\u1040 \u101B\u103E\u102F\u1036\u1038)";
  if (rounded === 0.5) return "0.5 (\u101D\u1000\u103A\u1014\u102D\u102F\u1004\u103A)";
  if (rounded === 0.75) return "0.5-1 (\u1010\u1005\u103A\u101C\u102F\u1036\u1038 \u1045\u1040 \u1005\u102C\u1038)";
  if (rounded === 1) return "1.0 (\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u1014\u102D\u102F\u1004\u103A)";
  if (rounded === 1.25) return "1=1.5 (\u1041 \u1015\u103C\u102C\u1038 \u1047\u1040)";
  if (rounded === 1.5) return "1.5 (\u1010\u1005\u103A\u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  if (rounded === 1.75) return "1.5-2 (\u1014\u103E\u1005\u103A\u101C\u102F\u1036\u1038 \u1045\u1040 \u1005\u102C\u1038)";
  if (rounded === 2) return "2.0 (\u1014\u103E\u1005\u103A\u101C\u102F\u1036\u1038)";
  if (rounded === 2.25) return "2-50 (\u1014\u103E\u1005\u103A\u101C\u102F\u1036\u1038 \u1045\u1040 \u101B\u103E\u102F\u1036\u1038)";
  if (rounded === 2.5) return "2.5 (\u1014\u103E\u1005\u103A\u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  if (rounded === 2.75) return "2.5-3 (\u1014\u103E\u1005\u103A\u101C\u102F\u1036\u1038\u1001\u103D\u1032 \u1043 \u101C\u102F\u1036\u1038\u101B\u103E\u102F\u1036\u1038)";
  if (rounded === 3) return "3.0 (\u1043 \u101C\u102F\u1036\u1038)";
  return String(rounded);
}
function formatMyanmarOverUnderValue(ouLine) {
  const rounded = Math.round(ouLine * 100) / 100;
  if (rounded === 1.5) return "1.5 (\u1041 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  if (rounded === 2) return "2.0 (\u1042 \u101C\u102F\u1036\u1038\u101E\u101B\u1031)";
  if (rounded === 2.25) return "2-50 (\u1042 \u101C\u102F\u1036\u1038 \u1045\u1040 \u101B\u103E\u102F\u1036\u1038)";
  if (rounded === 2.5) return "2.5 (\u1042 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  if (rounded === 2.75) return "2.5-3 (\u1042 \u101C\u102F\u1036\u1038\u1001\u103D\u1032 \u1043 \u101C\u102F\u1036\u1038\u101B\u103E\u102F\u1036\u1038)";
  if (rounded === 3) return "3.0 (\u1043 \u101C\u102F\u1036\u1038\u101E\u101B\u1031)";
  if (rounded === 3.25) return "3=3.5 (\u1043 \u1015\u103C\u102C\u1038 \u1047\u1040)";
  if (rounded === 3.5) return "3.5 (\u1043 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  if (rounded === 4) return "4.0 (\u1044 \u101C\u102F\u1036\u1038\u101E\u101B\u1031)";
  return String(rounded);
}
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  });
  await Promise.all(runners);
  return results;
}
async function fetchJsonWithTimeout(url, timeoutMs = 7500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; FootballLedgerSync/1.0)"
      },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON from ${url}`);
    }
  } finally {
    clearTimeout(timer);
  }
}
async function fetchEspnPath(pathAndQuery, timeoutMs = 7500) {
  let lastErr;
  for (const host of ESPN_HOSTS) {
    try {
      return await fetchJsonWithTimeout(`${host}${pathAndQuery}`, timeoutMs);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`ESPN fetch failed for ${pathAndQuery}`);
}
async function fetchEspnLeagueTeams(spec, forceRefresh) {
  if (!spec.espnSlug) return [];
  const cached = teamsCache.get(spec.key);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < TEAMS_CACHE_TTL_MS) {
    return cached.teams;
  }
  const data = await fetchEspnPath(
    `/apis/site/v2/sports/soccer/${spec.espnSlug}/teams?limit=100`
  );
  const rawTeams = data?.sports?.[0]?.leagues?.[0]?.teams || [];
  const set = /* @__PURE__ */ new Set();
  for (const entry of rawTeams) {
    const t = entry?.team || entry;
    const name = String(t?.displayName || t?.shortDisplayName || t?.name || "").trim();
    if (name) set.add(name);
  }
  const teams = Array.from(set).sort((a, b) => a.localeCompare(b));
  if (teams.length > 0) {
    teamsCache.set(spec.key, { teams, fetchedAt: Date.now() });
  }
  return teams;
}
function parseEspnOdds(comp) {
  const oddsList = Array.isArray(comp?.odds) ? comp.odds : [];
  const primary = oddsList[0];
  if (!primary) {
    return {
      handicapTeam: "level",
      handicapValue: "0=0 (\u1010\u1030\u1010\u1030)",
      overUnderValue: "2.5 (\u1042 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)",
      hasOfficialOdds: false
    };
  }
  let handicapTeam = "level";
  let handicapValue = "0=0 (\u1010\u1030\u1010\u1030)";
  let hasSpread = false;
  const homeSpreadStr = primary?.pointSpread?.home?.close?.line ?? primary?.pointSpread?.home?.open?.line;
  if (homeSpreadStr !== void 0 && homeSpreadStr !== null && homeSpreadStr !== "") {
    const spreadNum = parseFloat(String(homeSpreadStr).replace(/[^\d.+-]/g, ""));
    if (!isNaN(spreadNum)) {
      hasSpread = true;
      if (spreadNum < 0) {
        handicapTeam = "home";
        handicapValue = formatMyanmarHandicapValue(Math.abs(spreadNum));
      } else if (spreadNum > 0) {
        handicapTeam = "away";
        handicapValue = formatMyanmarHandicapValue(Math.abs(spreadNum));
      } else {
        handicapTeam = "level";
        handicapValue = "0=0 (\u1010\u1030\u1010\u1030)";
      }
    }
  }
  let overUnderValue = "2.5 (\u1042 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)";
  let hasOu = false;
  const rawOu = primary?.overUnder ?? primary?.total?.over?.close?.line ?? primary?.total?.over?.open?.line;
  if (rawOu !== void 0 && rawOu !== null && rawOu !== "") {
    const ouNum = parseFloat(String(rawOu).replace(/[^\d.]/g, ""));
    if (!isNaN(ouNum) && ouNum > 0) {
      hasOu = true;
      overUnderValue = formatMyanmarOverUnderValue(ouNum);
    }
  }
  return {
    handicapTeam,
    handicapValue,
    overUnderValue,
    hasOfficialOdds: hasSpread || hasOu
  };
}
function mapEspnEvent(event, spec) {
  const comp = event?.competitions?.[0];
  if (!comp) return null;
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeComp = competitors.find((c) => c.homeAway === "home") || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === "away") || competitors[1];
  if (!homeComp || !awayComp) return null;
  const homeTeam = String(homeComp?.team?.displayName || homeComp?.team?.shortDisplayName || "").trim();
  const awayTeam = String(awayComp?.team?.displayName || awayComp?.team?.shortDisplayName || "").trim();
  if (!homeTeam || !awayTeam) return null;
  const statusType = comp?.status?.type || event?.status?.type || {};
  const state = String(statusType.state || "pre");
  const statusName = String(statusType.name || "").toUpperCase();
  let status = "upcoming";
  if (statusName.includes("POSTPONED")) {
    status = "postponed";
  } else if (statusName.includes("CANCELED") || statusName.includes("CANCELLED") || statusName.includes("ABANDONED")) {
    status = "void";
  } else if (state === "post" || statusType.completed === true) {
    status = "finished";
  } else if (state === "in") {
    status = "live";
  }
  const parsedHomeScore = parseInt(String(homeComp.score ?? ""), 10);
  const parsedAwayScore = parseInt(String(awayComp.score ?? ""), 10);
  const includeScore = status === "live" || status === "finished";
  const { matchDate, kickoffTime } = toMyanmarDateAndTime(String(event.date || comp.date || ""));
  const odds = parseEspnOdds(comp);
  const displayClock = String(comp?.status?.displayClock || statusType.shortDetail || "").trim();
  return {
    externalId: `espn:${spec.espnSlug}:${event.id}`,
    leagueId: spec.id,
    leagueKey: spec.key,
    league: spec.name,
    homeTeam,
    awayTeam,
    matchDate,
    kickoffTime,
    handicapTeam: odds.handicapTeam,
    handicapValue: odds.handicapValue,
    overUnderValue: odds.overUnderValue,
    bodyOdds: 1.9,
    goalOdds: 1.9,
    homeScore: includeScore && !isNaN(parsedHomeScore) ? parsedHomeScore : void 0,
    awayScore: includeScore && !isNaN(parsedAwayScore) ? parsedAwayScore : void 0,
    status,
    hasOfficialOdds: odds.hasOfficialOdds,
    liveClock: status === "live" && displayClock ? displayClock : void 0,
    source: "official_api"
  };
}
async function fetchEspnLeagueData(spec, dateCompactList, forceRefresh) {
  const teamsPromise = fetchEspnLeagueTeams(spec, forceRefresh).catch((err) => {
    return { err: err?.message || "Teams fetch failed" };
  });
  const paths = [
    `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard`,
    ...dateCompactList.map(
      (d) => `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard?dates=${d}`
    )
  ];
  const boardResults = await mapWithConcurrency(paths, 3, async (pathStr) => {
    try {
      return await fetchEspnPath(pathStr, 7e3);
    } catch {
      return null;
    }
  });
  const anyBoardOk = boardResults.some((b) => b !== null);
  const eventsById = /* @__PURE__ */ new Map();
  for (const board of boardResults) {
    const events = Array.isArray(board?.events) ? board.events : [];
    for (const ev of events) {
      if (ev?.id) eventsById.set(String(ev.id), ev);
    }
  }
  const matches = [];
  const discoveredTeams = /* @__PURE__ */ new Set();
  for (const ev of eventsById.values()) {
    const mapped = mapEspnEvent(ev, spec);
    if (mapped) {
      matches.push(mapped);
      discoveredTeams.add(mapped.homeTeam);
      discoveredTeams.add(mapped.awayTeam);
    }
  }
  const teamsResult = await teamsPromise;
  let teams = [];
  let warning;
  if (Array.isArray(teamsResult)) {
    teamsResult.forEach((t) => discoveredTeams.add(t));
    teams = Array.from(discoveredTeams).sort((a, b) => a.localeCompare(b));
  } else {
    const staleTeams = teamsCache.get(spec.key)?.teams || [];
    staleTeams.forEach((t) => discoveredTeams.add(t));
    teams = Array.from(discoveredTeams).sort((a, b) => a.localeCompare(b));
    if (!anyBoardOk) {
      warning = `${spec.name}: ${teamsResult?.err || "Upstream unreachable"}`;
    }
  }
  return {
    league: {
      id: spec.id,
      key: spec.key,
      name: spec.name,
      shortName: spec.shortName,
      myanmarName: spec.myanmarName,
      region: spec.region,
      teams,
      source: "ESPN Official Feed",
      matchCount: matches.length,
      error: warning
    },
    matches,
    warning,
    ok: anyBoardOk || Array.isArray(teamsResult)
  };
}
function mapTsdbEvent(ev, spec) {
  const homeTeam = String(ev?.strHomeTeam || "").trim();
  const awayTeam = String(ev?.strAwayTeam || "").trim();
  if (!homeTeam || !awayTeam || !ev?.idEvent) return null;
  const tsInput = ev.strTimestamp ? String(ev.strTimestamp) : `${ev.dateEvent || ""}T${ev.strTime || "07:00:00"}Z`;
  const { matchDate, kickoffTime } = toMyanmarDateAndTime(tsInput, "14:00");
  const rawStatus = String(ev.strStatus || "").toUpperCase();
  const hasScores = ev.intHomeScore !== null && ev.intHomeScore !== void 0 && ev.intHomeScore !== "" && ev.intAwayScore !== null && ev.intAwayScore !== void 0 && ev.intAwayScore !== "";
  let status = "upcoming";
  if (rawStatus.includes("POST")) status = "postponed";
  else if (rawStatus.includes("CANC") || rawStatus.includes("ABAN")) status = "void";
  else if (rawStatus.includes("FT") || rawStatus.includes("FINISHED") || rawStatus.includes("AET") || hasScores) {
    status = "finished";
  } else if (rawStatus.includes("LIVE") || rawStatus.includes("HT") || rawStatus.includes("1H") || rawStatus.includes("2H")) {
    status = "live";
  }
  const hs = parseInt(String(ev.intHomeScore ?? ""), 10);
  const as = parseInt(String(ev.intAwayScore ?? ""), 10);
  return {
    externalId: `tsdb:${spec.tsdbId}:${ev.idEvent}`,
    leagueId: spec.id,
    leagueKey: spec.key,
    league: spec.name,
    homeTeam,
    awayTeam,
    matchDate,
    kickoffTime,
    handicapTeam: "level",
    handicapValue: "0=0 (\u1010\u1030\u1010\u1030)",
    overUnderValue: "2.5 (\u1042 \u101C\u102F\u1036\u1038\u1001\u103D\u1032)",
    bodyOdds: 1.9,
    goalOdds: 1.9,
    homeScore: (status === "finished" || status === "live") && !isNaN(hs) ? hs : void 0,
    awayScore: (status === "finished" || status === "live") && !isNaN(as) ? as : void 0,
    status,
    hasOfficialOdds: false,
    source: "official_api"
  };
}
async function fetchKLeagueData(spec, daysBack, daysAhead, forceRefresh) {
  const year = new Date(Date.now() + MMT_OFFSET_MS).getUTCFullYear();
  const cachedTeams = teamsCache.get(spec.key);
  const needTeams = forceRefresh || !cachedTeams || Date.now() - cachedTeams.fetchedAt >= TEAMS_CACHE_TTL_MS;
  const cachedSeason = tsdbSeasonCache.get(spec.key);
  const needSeason = !cachedSeason || Date.now() - cachedSeason.fetchedAt >= TSDB_SEASON_CACHE_TTL_MS;
  const [nextRes, pastRes] = await Promise.all([
    fetchJsonWithTimeout(
      `https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=${spec.tsdbId}`,
      7500
    ).catch(() => null),
    fetchJsonWithTimeout(
      `https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=${spec.tsdbId}`,
      7500
    ).catch(() => null)
  ]);
  const seasonRes = needSeason ? await fetchJsonWithTimeout(
    `https://www.thesportsdb.com/api/v1/json/123/eventsseason.php?id=${spec.tsdbId}&s=${year}`,
    7500
  ).catch(() => null) : { events: cachedSeason?.events || [] };
  if (Array.isArray(seasonRes?.events) && seasonRes.events.length > 0 && needSeason) {
    tsdbSeasonCache.set(spec.key, { events: seasonRes.events, fetchedAt: Date.now() });
  }
  const teamsRes = needTeams && spec.tsdbLeagueName ? await fetchJsonWithTimeout(
    `https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=${encodeURIComponent(spec.tsdbLeagueName)}`,
    7500
  ).catch(() => null) : null;
  const anyOk = Boolean(nextRes || pastRes || Array.isArray(seasonRes?.events) && seasonRes.events.length > 0 || teamsRes);
  const teamSet = new Set(cachedTeams?.teams || []);
  for (const t of teamsRes?.teams || []) {
    const name = String(t?.strTeam || "").trim();
    if (name) teamSet.add(name);
  }
  const effectiveSeasonEvents = Array.isArray(seasonRes?.events) ? seasonRes.events : cachedSeason?.events || [];
  for (const ev of effectiveSeasonEvents) {
    if (ev?.strHomeTeam) teamSet.add(String(ev.strHomeTeam).trim());
    if (ev?.strAwayTeam) teamSet.add(String(ev.strAwayTeam).trim());
  }
  const nowMmtMs = Date.now() + MMT_OFFSET_MS;
  const minDateStr = new Date(nowMmtMs - daysBack * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
  const maxDateStr = new Date(nowMmtMs + daysAhead * 24 * 60 * 60 * 1e3).toISOString().slice(0, 10);
  const eventMap = /* @__PURE__ */ new Map();
  for (const ev of [...nextRes?.events || [], ...pastRes?.events || [], ...effectiveSeasonEvents]) {
    if (!ev?.idEvent) continue;
    const d = String(ev.dateEvent || "").slice(0, 10);
    const fromNextOrPast = (nextRes?.events || []).some((n) => n?.idEvent === ev.idEvent) || (pastRes?.events || []).some((p) => p?.idEvent === ev.idEvent);
    if (fromNextOrPast || d >= minDateStr && d <= maxDateStr) {
      eventMap.set(String(ev.idEvent), ev);
    }
  }
  const matches = [];
  for (const ev of eventMap.values()) {
    const mapped = mapTsdbEvent(ev, spec);
    if (mapped) {
      matches.push(mapped);
      teamSet.add(mapped.homeTeam);
      teamSet.add(mapped.awayTeam);
    }
  }
  const teams = Array.from(teamSet).sort((a, b) => a.localeCompare(b));
  if (teams.length > 0) {
    teamsCache.set(spec.key, { teams, fetchedAt: Date.now() });
  }
  return {
    league: {
      id: spec.id,
      key: spec.key,
      name: spec.name,
      shortName: spec.shortName,
      myanmarName: spec.myanmarName,
      region: spec.region,
      teams,
      source: "TheSportsDB Official Feed",
      matchCount: matches.length
    },
    matches,
    ok: anyOk
  };
}
async function fetchOfficialFootballFeed(options) {
  const daysBack = Math.min(3, Math.max(0, options?.daysBack ?? 1));
  const daysAhead = Math.min(7, Math.max(1, options?.daysAhead ?? 4));
  const forceRefresh = Boolean(options?.forceRefresh);
  const requestedKeys = Array.isArray(options?.leagueKeys) && options.leagueKeys.length > 0 ? options.leagueKeys.map((k) => k.trim().toLowerCase()).filter(Boolean) : OFFICIAL_FOOTBALL_LEAGUES.map((l) => l.key);
  const selectedSpecs = OFFICIAL_FOOTBALL_LEAGUES.filter((l) => requestedKeys.includes(l.key));
  const effectiveSpecs = selectedSpecs.length > 0 ? selectedSpecs : OFFICIAL_FOOTBALL_LEAGUES;
  const cacheKey = `${effectiveSpecs.map((s) => s.key).sort().join(",")}|${daysBack}|${daysAhead}`;
  const cached = payloadCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < PAYLOAD_CACHE_TTL_MS) {
    return cached.payload;
  }
  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }
  const runPromise = (async () => {
    const dateCompactList = getMyanmarDateCompactList(daysBack, daysAhead);
    const warnings = [];
    const results = await mapWithConcurrency(effectiveSpecs, 3, async (spec) => {
      try {
        if (spec.espnSlug) {
          return await fetchEspnLeagueData(spec, dateCompactList, forceRefresh);
        }
        return await fetchKLeagueData(spec, daysBack, daysAhead, forceRefresh);
      } catch (err) {
        const msg = `${spec.name}: ${err?.message || "Fetch error"}`;
        warnings.push(msg);
        return {
          league: {
            id: spec.id,
            key: spec.key,
            name: spec.name,
            shortName: spec.shortName,
            myanmarName: spec.myanmarName,
            region: spec.region,
            teams: teamsCache.get(spec.key)?.teams || [],
            source: spec.espnSlug ? "ESPN Official Feed" : "TheSportsDB Official Feed",
            matchCount: 0,
            error: msg
          },
          matches: [],
          warning: msg,
          ok: false
        };
      }
    });
    const anyUpstreamOk = results.some((r) => r.ok);
    if (!anyUpstreamOk) {
      if (cached?.payload) {
        return cached.payload;
      }
      throw new Error("Upstream football feeds temporarily unreachable");
    }
    const leagues = [];
    const matchMap = /* @__PURE__ */ new Map();
    for (const r of results) {
      leagues.push(r.league);
      if (r.warning && !warnings.includes(r.warning)) {
        warnings.push(r.warning);
      }
      for (const m of r.matches) {
        matchMap.set(m.externalId, m);
      }
    }
    const matches = Array.from(matchMap.values()).sort((a, b) => {
      const dtA = `${a.matchDate} ${a.kickoffTime}`;
      const dtB = `${b.matchDate} ${b.kickoffTime}`;
      return dtA.localeCompare(dtB);
    });
    const nowMmt = new Date(Date.now() + MMT_OFFSET_MS);
    const payload = {
      success: true,
      fetchedAt: Date.now(),
      serverTime: `${nowMmt.toISOString().slice(0, 19).replace("T", " ")} MMT`,
      leagues,
      matches,
      stats: {
        leaguesCount: leagues.length,
        teamsCount: leagues.reduce((acc, l) => acc + l.teams.length, 0),
        matchesCount: matches.length,
        upcomingCount: matches.filter((m) => m.status === "upcoming").length,
        liveCount: matches.filter((m) => m.status === "live").length,
        finishedCount: matches.filter((m) => m.status === "finished").length
      },
      warnings
    };
    payloadCache.set(cacheKey, { payload, fetchedAt: Date.now() });
    return payload;
  })();
  inFlightRequests.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } catch (err) {
    console.error("[LiveFootball] Feed error:", err);
    if (cached?.payload) {
      return cached.payload;
    }
    throw err;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}
function createLiveFootballRouter() {
  const router = express4.Router();
  router.get("/football/leagues", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.json({
      success: true,
      leagues: OFFICIAL_FOOTBALL_LEAGUES
    });
  });
  router.get("/football/live", async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      const rawKeys = typeof req.query.leagueKeys === "string" ? req.query.leagueKeys : "";
      const leagueKeys = rawKeys ? rawKeys.split(",").map((k) => k.trim()).filter(Boolean) : void 0;
      const daysBack = req.query.daysBack !== void 0 ? Number(req.query.daysBack) : 1;
      const daysAhead = req.query.daysAhead !== void 0 ? Number(req.query.daysAhead) : 4;
      const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
      const payload = await fetchOfficialFootballFeed({
        leagueKeys,
        daysBack: isNaN(daysBack) ? 1 : daysBack,
        daysAhead: isNaN(daysAhead) ? 4 : daysAhead,
        forceRefresh
      });
      return res.json(payload);
    } catch (err) {
      console.error("[LiveFootball] Route /football/live error:", err);
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to fetch official football feed"
      });
    }
  });
  return router;
}

// server/ocrService.ts
import express5 from "express";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY || process.env.API_KEY;
}
async function runGeminiOcrScan({
  image,
  mimeType = "image/jpeg",
  mode = "auto"
}) {
  if (!image || typeof image !== "string") {
    throw Object.assign(new Error("No image provided"), { statusCode: 400 });
  }
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw Object.assign(new Error("GEMINI_API_KEY is not configured on the server."), { statusCode: 500 });
  }
  const base64Data = image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
  const imageBuffer = Buffer.from(base64Data, "base64");
  if (imageBuffer.length === 0) {
    throw Object.assign(new Error("Invalid empty image payload"), { statusCode: 400 });
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  const modeInstruction = mode === "2d" ? `Target Mode: Myanmar 2D Lottery ONLY (2-digit numbers 00-99, plus Burmese 2D group keywords).
Support all Myanmar 2D notations:
- Straight bets: "52=57=500", "44 2000", "24=1000"
- Direct & Reverse split: "52=7000r3000" or "52=7000/3000"
- Reversal / R: "42 R 500", "34 R 200", "24 \u1021\u102C 500", "24\u1015\u1010\u103A 500" -> write as "<num> R <amount>"
- Handwritten bracket / hook / ditto marks (e.g. a "7"-shaped hook, bracket, or slash spanning rows below a stake like "34 R 200" with "35", "45" below it, or "33 500" with "44", "55" below it): expand EACH grouped row with that shared stake on its own line (e.g. "34 R 200", "35 R 200", "45 R 200").
- Myanmar 2D keywords: "\u1015\u102B"/"\u1015\u102B\u1038"/"\u1021\u1015\u102B" (e.g. "4\u1015\u102B 200"), "\u1011\u102D\u1015\u103A" (Head), "\u1015\u102D\u1010\u103A"/"\u1014\u1031\u102C\u1000\u103A" (Tail), "\u1018\u101B\u102D\u1010\u103A"/"b" (Break), "\u1021\u1015\u1030\u1038" (Doubles), "\u1015\u102B\u101D\u102B" (Power), "\u1014\u1000\u1039\u1001\u1010\u103A" (Natkhat), "\u100A\u102E\u1000\u102D\u102F" (Brothers), "\u1005\u102F\u1036\u1005\u102F\u1036", "\u1019\u1019", "\u1005\u102F\u1036\u1019", "\u1019\u1005\u102F\u1036", "\u1001\u103D\u1031", "\u1001\u103D\u1031\u1015\u1030\u1038", "\u1001\u103D\u1031R".` : mode === "3d" ? `Target Mode: Myanmar 3D Lottery ONLY (3-digit numbers 000-999, plus Burmese 3D keywords).
Support:
- Straight bets: "123=1000", "123 456 500"
- Direct / Rumble slash: "123=1000/200", "123 456 1000/200"
- Rumble / R: "123 R 500", "123 \u1015\u1010\u103A 500" -> "<num> R <amount>"
- Handwritten bracket / ditto marks spanning multiple 3-digit rows sharing a stake: expand each row cleanly with that stake.
- Break / Head / Tail keywords: "3 \u1018\u101B\u102D\u1010\u103A 300", "4 \u1011\u102D\u1015\u103A 500 \u1015\u102D\u1010\u103A 200".` : `Target Mode: AUTO (Myanmar 2D or 3D lottery).`;
  const prompt = `Read this Myanmar 2D/3D lottery image (handwritten Myanmar digits \u1040-\u1049, English digits 0-9, or chat screenshot).
Extract ONLY betting numbers/keywords and stake amounts in top-to-bottom order (NEVER sort).
Rules:
1. Convert Myanmar digits (\u1040-\u1049) to English (0-9). Carefully distinguish handwritten \u1042(2) vs \u1043(3), \u1044(4) vs \u1045(5), \u1046(6) vs \u1048(8) vs \u1049(9), \u1047(7) vs \u1041(1).
2. Ignore chat timestamps ("3:27 PM", "14:30"), ticks, greetings, and margin scribbles without amounts. Put detected customer name in "customerName" ONLY (not in "rawText").
3. Format "rawText" line-by-line as clean copied text: e.g. "52=57=58=50=59=500", "52=7000r3000", "42 R 500", "44 2000", "4\u1015\u102B 200". Expand handwritten bracket/"7" ditto hooks so each row has its shared stake on its own line.
${modeInstruction}`;
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: [
      {
        inlineData: {
          mimeType: mimeType || "image/jpeg",
          data: imageBuffer.toString("base64")
        }
      },
      { text: prompt }
    ],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          customerName: {
            type: Type.STRING,
            description: "Detected customer name if shown in the image, otherwise empty string."
          },
          customerPhone: {
            type: Type.STRING,
            description: "Detected customer phone number if shown, otherwise empty string."
          },
          rawText: {
            type: Type.STRING,
            description: "Clean line-by-line copied bet text with English digits (0-9) containing ONLY betting numbers/keywords and stake amounts."
          }
        },
        required: ["customerName", "customerPhone", "rawText"]
      }
    }
  });
  const textOutput = response.text || "";
  let jsonResult;
  try {
    const cleanJson = textOutput.replace(/```json/g, "").replace(/```/g, "").trim();
    jsonResult = JSON.parse(cleanJson);
  } catch {
    const match = textOutput.match(/\{[\s\S]*\}/);
    if (match) {
      jsonResult = JSON.parse(match[0]);
    } else {
      throw new Error("Could not parse Gemini JSON response");
    }
  }
  return {
    customerName: String(jsonResult.customerName || ""),
    customerPhone: String(jsonResult.customerPhone || ""),
    rawText: String(jsonResult.rawText || ""),
    items: Array.isArray(jsonResult.items) ? jsonResult.items : []
  };
}
async function runGeminiChatTextParse({
  text,
  mode = "auto"
}) {
  if (!text || !text.trim()) {
    throw Object.assign(new Error("No text provided"), { statusCode: 400 });
  }
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw Object.assign(new Error("GEMINI_API_KEY is not configured on the server."), { statusCode: 500 });
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  const modeInstruction = mode === "2d" ? `Target Mode: 2D ONLY. Extract 2-digit numbers and amounts.` : mode === "3d" ? `Target Mode: 3D ONLY. Extract 3-digit numbers and amounts.` : `Target Mode: AUTO (both 2D and 3D).`;
  const prompt = `You are an expert data parser for Myanmar 2D/3D lottery bets sent via Telegram, Viber, or SMS.
The user provided text:
"""
${text}
"""

Instructions:
1. Identify customer name and phone number if present.
2. Extract all bet items and amounts according to ${modeInstruction}.
3. Convert all Myanmar numerals to English digits (0-9).
4. Exclude chat timestamps and non-bet chatter from rawText.
5. Preserve the EXACT chronological/line-by-line appearance order from the input text. NEVER sort bet numbers ascending or descending.`;
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          customerName: { type: Type.STRING },
          customerPhone: { type: Type.STRING },
          rawText: { type: Type.STRING },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                number: { type: Type.STRING },
                amount: { type: Type.NUMBER },
                isRumble: { type: Type.BOOLEAN },
                originalRaw: { type: Type.STRING }
              },
              required: ["number", "amount", "isRumble", "originalRaw"]
            }
          }
        },
        required: ["customerName", "customerPhone", "rawText", "items"]
      }
    }
  });
  const textOutput = response.text || "";
  try {
    const cleanJson = textOutput.replace(/```json/g, "").replace(/```/g, "").trim();
    return JSON.parse(cleanJson);
  } catch {
    const match = textOutput.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error("Could not parse Gemini JSON response");
  }
}
var isServerlessRuntime2 = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.FUNCTION_TARGET
);
function createOcrRouter() {
  const router = express5.Router();
  router.post("/ocr", async (req, res) => {
    try {
      const { image, mimeType, mode = "auto" } = req.body || {};
      if (!image || typeof image !== "string") {
        return res.status(400).json({ error: "No image provided" });
      }
      if (!getGeminiApiKey()) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not configured on the server." });
      }
      if (isServerlessRuntime2) {
        const result = await runGeminiOcrScan({ image, mimeType, mode });
        return res.status(200).json(result);
      }
      res.status(200);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.flushHeaders();
      const keepaliveTimer = setInterval(() => {
        if (!res.writableEnded) {
          res.write(" ");
        }
      }, 2500);
      try {
        const result = await runGeminiOcrScan({ image, mimeType, mode });
        clearInterval(keepaliveTimer);
        if (!res.writableEnded) {
          res.end(JSON.stringify(result));
        }
      } catch (innerErr) {
        clearInterval(keepaliveTimer);
        console.error("Gemini OCR Inner Error:", innerErr);
        if (!res.writableEnded) {
          res.end(JSON.stringify({ error: innerErr?.message || "OCR processing failed" }));
        }
      }
    } catch (error) {
      console.error("Gemini OCR Error:", error);
      const status = typeof error?.statusCode === "number" ? error.statusCode : 500;
      if (!res.headersSent) {
        res.status(status).json({ error: error?.message || "OCR processing failed" });
      } else if (!res.writableEnded) {
        res.end(JSON.stringify({ error: error?.message || "OCR processing failed" }));
      }
    }
  });
  router.post("/parse-chat-text", async (req, res) => {
    try {
      const { text, mode = "auto" } = req.body || {};
      const jsonResult = await runGeminiChatTextParse({ text, mode });
      return res.json(jsonResult);
    } catch (error) {
      console.error("Gemini Chat Text Parsing Error:", error);
      const status = typeof error?.statusCode === "number" ? error.statusCode : 500;
      return res.status(status).json({ error: error?.message || "Chat text parsing failed" });
    }
  });
  router.get("/lottery/live-results", async (_req, res) => {
    try {
      let live3DData = null;
      try {
        const response3D = await fetch("https://thai-lottery-api.vercel.app/latest", {
          headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(3500)
        });
        if (response3D.ok) {
          live3DData = await response3D.json();
        }
      } catch {
      }
      res.json({
        success: true,
        source: "Official Thai GLO Lottery",
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        live3D: live3DData
      });
    } catch (error) {
      res.status(500).json({ error: error?.message || "Failed to fetch live results" });
    }
  });
  return router;
}

// server.ts
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path3.dirname(__filename);
async function startServer() {
  const app = express6();
  app.set("trust proxy", 1);
  app.use(express6.json({
    limit: "15mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    }
  }));
  const DATA_DIR2 = process.env.VERCEL || process.env.NODE_ENV === "production" ? "/tmp" : path3.join(process.cwd(), "data");
  const authThrottle = makeFailureThrottle(5, 15 * 60 * 1e3);
  app.post("/api/auth/setup", (req, res) => {
    const { pin } = req.body || {};
    if (!pin || typeof pin !== "string" || !/^\d{6}$/.test(pin.trim())) {
      return res.status(400).json({ error: "Valid 6-digit PIN required" });
    }
    const created = setupOwnerAuth(DATA_DIR2, pin.trim());
    if (!created) return res.status(409).json({ error: "already-setup" });
    return res.json({ success: true });
  });
  app.post("/api/auth/token", (req, res) => {
    const key = req.ip || "unknown";
    if (authThrottle.blocked(key)) {
      return res.status(429).json({ error: "Too many attempts. Try again later." });
    }
    const { pin } = req.body || {};
    if (!pin || typeof pin !== "string" || !/^\d{6}$/.test(pin.trim())) {
      return res.status(400).json({ error: "Valid 6-digit PIN required" });
    }
    const ok = verifyOwnerAuth(DATA_DIR2, pin.trim());
    if (ok === "not-setup") return res.status(409).json({ error: "setup-required" });
    if (!ok) {
      authThrottle.fail(key);
      return res.status(401).json({ error: "Invalid PIN" });
    }
    authThrottle.reset(key);
    const token = generateOwnerSessionToken(pin.trim());
    return res.json({ success: true, token });
  });
  app.use("/api", createMessagingRouter());
  app.use("/api", createLiveTwoDRouter());
  app.use("/api", createLiveThreeDRouter());
  app.use("/api", createLiveFootballRouter());
  const ocrRateLimitMax = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || "60", 10);
  const ocrLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    // 15 minutes
    max: ocrRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later." }
  });
  app.use("/api", verifyOwnerTokenMiddleware, ocrLimiter, createOcrRouter());
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });
  if (process.env.NODE_ENV !== "production") {
    const selfUnregisterSw = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      clients.forEach((client) => client.navigate(client.url));
    } catch (e) {}
  })());
});
`;
    app.get(["/sw.js", "/dev-sw.js"], (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.send(selfUnregisterSw);
    });
  }
  const distPath = path3.resolve(__dirname, "dist");
  const isBuiltEntry = path3.basename(process.argv[1] || "") === "server.js";
  if ((process.env.NODE_ENV === "production" || isBuiltEntry) && fs3.existsSync(distPath)) {
    app.use(express6.static(distPath, { index: false }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.sendFile(path3.resolve(distPath, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  let PORT = parseInt(process.env.PORT || "3000", 10);
  const portArgIdx = process.argv.indexOf("--port");
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = parseInt(process.argv[portArgIdx + 1], 10);
    if (!isNaN(parsed)) PORT = parsed;
  }
  let HOST = process.env.HOST || "0.0.0.0";
  const hostArgIdx = process.argv.indexOf("--host");
  if (hostArgIdx !== -1 && process.argv[hostArgIdx + 1]) {
    HOST = process.argv[hostArgIdx + 1];
  }
  app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
  });
  return app;
}
var appPromise = startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
var server_default = async (req, res) => {
  const app = await appPromise;
  if (app) app(req, res);
};
export {
  appPromise,
  server_default as default
};
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Restore Points Utility (Part 0)
 * Provides byte-for-byte lossless snapshots, IndexedDB storage with localStorage fallback,
 * read-back verification, rule-based pruning, and safe rollback safeguards.
 */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
