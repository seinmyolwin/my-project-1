import { STORAGE_KEYS, saveRawBatchTransactional, loadStoredData } from './storage';
import { SECURITY_STORAGE_KEYS, obscurePin, verifyObscuredPin, revealObscuredPin } from './securityUtils';
import { createRestorePoint, freeLocalStorageRestoreCachesIfSafe } from './restorePoints';
import {
  merge2DVouchersNoDuplicates,
  merge3DVouchersNoDuplicates,
  mergeFootballSlipsNoDuplicates
} from './deduplicationUtils';

export const TELEGRAM_STORAGE_KEYS = {
  CONFIG: 'shwe_mingalar_telegram_config',
  ORDERS: 'shwe_mingalar_telegram_orders'
};

import {
  encryptBackupV2,
  decryptBackupV2,
  decryptAesGcmAnyPayload,
  isV2Payload,
  isAesGcmPayload
} from './cryptoBackup';
import {
  exportPayloadV2Full,
  restoreV2Flow,
  inspectBackupV2,
  executeRestoreV2,
  mergeRecords,
  type BackupV2Inspection,
  type RestoreMode
} from './backupSyncV2';

/** Removes customer phone numbers and bot tokens from any backup data (recursive, JSON strings included). */
const scrubForBackup = (value: any): any => {
  if (typeof value === 'string') {
    const t = value.trim();
    if ((t.startsWith('{') || t.startsWith('[')) && t.length > 1) {
      try { return JSON.stringify(scrubForBackup(JSON.parse(t))); } catch { return value; }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(scrubForBackup);
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const k of Object.keys(value)) {
      if (k === 'customerPhone' || k === 'botToken') continue;
      out[k] = scrubForBackup(value[k]);
    }
    return out;
  }
  return value;
};

const CIPHER_HEADER = '-----BEGIN SHWE MINGALAR SECURE ENCRYPTED LEDGER ARCHIVE v3-----';
const CIPHER_FOOTER = '-----END SHWE MINGALAR SECURE ENCRYPTED LEDGER ARCHIVE-----';
const SECRET_SEED = 'SHWE_MINGALAR_PRO_BOOKIE_SECURE_KEY_2026_!@#$%^&*()';

function getStorageItemSafe(key: string): string | null {
  try {
    const primary = localStorage.getItem(key);
    if (primary !== null && primary !== undefined && primary !== '') {
      return primary;
    }
    const backup = localStorage.getItem(`${key}_backup`);
    if (backup !== null && backup !== undefined && backup !== '') {
      return backup;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * READ-ONLY legacy reader (old XOR archives). Never used for export.
 * Decrypts encrypted payload using dynamic rotating cipher and salt
 */
function decryptLegacyPayload(ciphertext: string, pin: string = ''): string {
  const parts = ciphertext.split('::');
  if (parts.length < 2) {
    throw new Error('Invalid cipher format');
  }

  const salt = parts[0];
  const key = `${SECRET_SEED}_${pin}_${salt}`;
  let rawStr = '';

  if (parts[1] === 'HEX') {
    const hex = parts[2] || '';
    for (let i = 0; i < hex.length; i += 2) {
      rawStr += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
    }
  } else {
    try {
      rawStr = decodeURIComponent(escape(atob(parts[1])));
    } catch {
      rawStr = atob(parts[1]);
    }
  }

  let decodedUri = '';
  for (let i = 0; i < rawStr.length; i++) {
    const charCode = rawStr.charCodeAt(i);
    const keyChar = key.charCodeAt(i % key.length);
    const pinMod = pin.length > 0 ? pin.charCodeAt(i % pin.length) : 88;
    const plainByte = charCode ^ keyChar ^ pinMod ^ ((i * 7) & 0xff);
    decodedUri += String.fromCharCode(plainByte);
  }

  return decodeURIComponent(decodedUri);
}

/**
 * Simple checksum hash for data integrity check
 */
function generateChecksum(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

/**
 * Generates exact format: app_name_date_time.ext (e.g. ရွှေမင်္ဂလာ_2026-10-04_06-00-15.rhmg)
 */
export function getBackupFileName(appName: string = 'ရွှေမင်္ဂလာ', ext: string = 'rhmg'): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const dateStr = `${year}-${month}-${day}`;

  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const timeStr = `${hours}-${minutes}-${seconds}`;

  const cleanAppName = (appName || 'ရွှေမင်္ဂလာ').trim().replace(/[/\\?%*:|"<>]/g, '-');
  return `${cleanAppName}_${dateStr}_${timeStr}.${ext}`;
}

/**
 * Triggers a browser file download for text/encrypted file
 */
export function downloadFile(content: string, filename: string, mimeType: string = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Allows user to pick a custom location on mobile/tablet/desktop (Documents, SD card, custom folder)
 */
export async function saveFileWithCustomLocation(
  content: string,
  filename: string,
  mimeType: string = 'text/plain;charset=utf-8'
): Promise<{ success: boolean; method: 'picker' | 'share' | 'download'; message: string }> {
  const blob = new Blob([content], { type: mimeType });

  // 1. Try Native File System Access API (Native save directory picker)
  if ('showSaveFilePicker' in window) {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'ရွှေမင်္ဂလာ ဒေတာဖိုင် (.rhmg)',
            accept: { [mimeType]: ['.rhmg', '.txt', '.json', '.dat'] }
          }
        ]
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        success: true,
        method: 'picker',
        message: `ဖိုင်အား သင်ရွေးချယ်သော နေရာတွင် "${filename}" အမည်ဖြင့် အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ`
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          success: false,
          method: 'picker',
          message: 'ဖိုင်သိမ်းဆည်းမှုကို ပယ်ဖျက်လိုက်ပါသည်'
        };
      }
    }
  }

  // 2. Direct browser download
  downloadFile(content, filename, mimeType);
  return {
    success: true,
    method: 'download',
    message: `"${filename}" အမည်ဖြင့် ဖုန်းထဲသို့ ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ`
  };
}

/**
 * Share file to Phone File Manager, Drive, or other apps
 */
export async function shareFileDirectly(
  content: string,
  filename: string,
  mimeType: string = 'text/plain'
): Promise<{ success: boolean; message: string }> {
  try {
    const blob = new Blob([content], { type: mimeType });
    let file: File | null = null;
    try {
      file = new File([blob], filename, { type: mimeType });
    } catch {
      file = null;
    }

    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: filename,
          text: `ရွှေမင်္ဂလာ ဒေတာဖိုင်: ${filename}`
        });
        return { success: true, message: 'ဖိုင်အား အောင်မြင်စွာ ပို့ဆောင်/သိမ်းဆည်းပြီးပါပြီ' };
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          downloadFile(content, filename, mimeType);
          return { success: true, message: `"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ` };
        }
        return { success: false, message: 'ဖိုင်မျှဝေမှုကို ပယ်ဖျက်လိုက်ပါသည်' };
      }
    } else {
      downloadFile(content, filename, mimeType);
      return { success: true, message: `"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ` };
    }
  } catch {
    downloadFile(content, filename, mimeType);
    return { success: true, message: `"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ` };
  }
}

/**
 * Legacy download helper for JSON
 */
export function downloadJSONFile(content: string, filename: string) {
  downloadFile(content, filename, 'application/json;charset=utf-8');
}

/**
 * Exports 100% of ALL system data in a secure, unreadable, encrypted format (.rhmg)
 */
export async function exportSecureMasterBackup(ownerPin: string = ''): Promise<string> {
  const { encrypted: encryptedPayload, checksum } = await exportPayloadV2Full(ownerPin);

  // Armored encrypted file wrapper (v2)
  const armoredFile = [
    CIPHER_HEADER,
    `Format: SMG-ENCRYPTED-ARCHIVE-V3`,
    `Date: ${new Date().toISOString()}`,
    `App: Shwe-Mingalar-Management-System`,
    `Notice: ဤဖိုင်သည် ရွှေမင်္ဂလာ စာရင်းစနစ်အတွက် သီးသန့် အသွင်ပြောင်း လျှို့ဝှက်ကုဒ်ဖြင့် သိမ်းဆည်းထားသော ဖိုင်ဖြစ်ပါသည်။ ပြင်ပဆော့ဖ်ဝဲလ်များဖြင့် ဖတ်ရှု၍ မရနိုင်ပါ။ ဤအက်ပ်ဖြင့်သာ ပြန်လည်သွင်းယူနိုင်ပါသည်။`,
    `Checksum: ${checksum}`,
    ``,
    encryptedPayload,
    ``,
    CIPHER_FOOTER
  ].join('\n');

  return armoredFile;
}

function collectRawEntry(target: Record<string, string>, key: string, val: unknown) {
  if (val !== null && val !== undefined) {
    target[key] = typeof val === 'string' ? val : JSON.stringify(val);
  }
}

function validateBackupSchema(parsed: any): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.format === 'SHWE_MINGALAR_VOUCHERS_ARCHIVE' && parsed.payload && typeof parsed.payload === 'object') {
    return true;
  }
  if (
    parsed.format === '3D_LOTTERY_ISOLATED' ||
    parsed.format === '2D_LOTTERY_ISOLATED' ||
    parsed.format === 'FOOTBALL_BETTING_ISOLATED'
  ) {
    return true;
  }
  if (!parsed.payload || typeof parsed.payload !== 'object') return false;
  const p = parsed.payload;
  if (p['3d'] !== undefined && (typeof p['3d'] !== 'object' || p['3d'] === null)) return false;
  if (p['2d'] !== undefined && (typeof p['2d'] !== 'object' || p['2d'] === null)) return false;
  if (p['football'] !== undefined && (typeof p['football'] !== 'object' || p['football'] === null)) return false;
  if (p['security'] !== undefined && (typeof p['security'] !== 'object' || p['security'] === null)) return false;
  return true;
}

function isV2ShapeObject(parsed: any): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.manifest && typeof parsed.manifest === 'object' && parsed.entities && typeof parsed.entities === 'object') {
    return true;
  }
  if (parsed.schemaVersion === 2 && parsed.entities && typeof parsed.entities === 'object') {
    return true;
  }
  return false;
}

interface ExtractedPayload {
  isEncrypted: boolean;
  payloadLine: string;
  headerChecksum: string;
}

/**
 * Extracts encrypted payload from any armored archive block (v1/v2/v3) or raw unarmored encrypted string
 * (such as bare SMG2::..., legacy XOR salt::payload, or backupV2.ts salt::iv::ct).
 */
function extractArmoredOrRawPayload(rawContent: string): ExtractedPayload {
  const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  const beginMatch = normalized.match(/-----BEGIN SHWE MINGALAR[^-\n]*-----/);
  const endMatch = normalized.match(/-----END SHWE MINGALAR[^-\n]*-----/);

  if (beginMatch) {
    const startIdx = (beginMatch.index || 0) + beginMatch[0].length;
    const endIdx = endMatch && (endMatch.index || 0) > startIdx ? (endMatch.index as number) : normalized.length;
    const body = normalized.slice(startIdx, endIdx);
    const lines = body.split('\n');
    let headerChecksum = '';
    const nonMetaLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^checksum:/i.test(line)) {
        headerChecksum = line.replace(/^checksum:/i, '').trim();
        continue;
      }
      if (/^(format|date|app|notice|period|version):/i.test(line) && !line.includes('::')) {
        continue;
      }
      if (line.startsWith('-----')) continue;
      nonMetaLines.push(line);
    }

    let payloadLine = '';
    const directCandidate = nonMetaLines.find((l) => l.includes('::'));
    if (directCandidate) {
      // If payload was line-wrapped after the :: line, join subsequent base64 lines
      const idx = nonMetaLines.indexOf(directCandidate);
      payloadLine = [directCandidate, ...nonMetaLines.slice(idx + 1).filter((l) => !l.includes(':'))].join('');
    } else if (nonMetaLines.length > 0) {
      payloadLine = nonMetaLines.join('');
    }

    return { isEncrypted: true, payloadLine, headerChecksum };
  }

  // Raw unarmored encrypted payloads
  const singleLine = normalized.replace(/\s+/g, '');
  if (isV2Payload(normalized)) {
    return { isEncrypted: true, payloadLine: singleLine, headerChecksum: '' };
  }
  if (!normalized.startsWith('{') && !normalized.startsWith('[') && normalized.includes('::')) {
    const firstToken = normalized.split('\n').map((l) => l.trim()).filter(Boolean).join('');
    if (isAesGcmPayload(firstToken) || /^[a-z0-9_-]{4,64}::(HEX::)?[A-Za-z0-9+/=]+$/i.test(firstToken)) {
      return { isEncrypted: true, payloadLine: firstToken, headerChecksum: '' };
    }
  }

  return { isEncrypted: false, payloadLine: '', headerChecksum: '' };
}

function tryParseJsonObject(text: string): any | null {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function tryDecryptArchive(
  payloadLine: string,
  headerChecksum: string,
  ownerPin: string
): Promise<{ success: boolean; decryptedJson: string; usedPin: string }> {
  if (!payloadLine) {
    return { success: false, decryptedJson: '', usedPin: '' };
  }

  if (isAesGcmPayload(payloadLine)) {
    const trimmedOwner = ownerPin ? ownerPin.trim() : '';
    const pinsToTry = Array.from(
      new Set([ownerPin, trimmedOwner, 'NO_PIN', '', '123456'].filter((p): p is string => p !== undefined && p !== null))
    );
    for (const candidatePin of pinsToTry) {
      const effectivePin = candidatePin === '' ? 'NO_PIN' : candidatePin;
      try {
        const test = await decryptAesGcmAnyPayload(payloadLine, effectivePin);
        const parsed = tryParseJsonObject(test);
        // AES-GCM already authenticates integrity with a 128-bit tag; accept valid JSON even if header checksum format changed
        if (parsed && (!headerChecksum || generateChecksum(test) === headerChecksum || isV2ShapeObject(parsed) || validateBackupSchema(parsed))) {
          return { success: true, decryptedJson: test, usedPin: candidatePin };
        }
      } catch {
        // continue trying next candidate PIN
      }
      // Also try empty passphrase directly for legacy backupV2.ts files created with ''
      if (candidatePin === '') {
        try {
          const testEmpty = await decryptAesGcmAnyPayload(payloadLine, '');
          const parsedEmpty = tryParseJsonObject(testEmpty);
          if (parsedEmpty) {
            return { success: true, decryptedJson: testEmpty, usedPin: '' };
          }
        } catch {
          // continue
        }
      }
    }
    return { success: false, decryptedJson: '', usedPin: '' };
  }

  // Legacy XOR archive compatibility (old .rhmg exports)
  const legacyPinsToTry = Array.from(
    new Set([ownerPin, ownerPin?.trim(), '', '123456'].filter((p): p is string => p !== undefined && p !== null))
  );
  for (const candidatePin of legacyPinsToTry) {
    try {
      const test = decryptLegacyPayload(payloadLine, candidatePin);
      const parsed = tryParseJsonObject(test);
      if (!parsed) continue;
      if (!headerChecksum || generateChecksum(test) === headerChecksum || validateBackupSchema(parsed) || isV2ShapeObject(parsed)) {
        return { success: true, decryptedJson: test, usedPin: candidatePin };
      }
    } catch {
      // wrong PIN or invalid XOR stream
    }
  }

  return { success: false, decryptedJson: '', usedPin: '' };
}

async function persistRawUpdatesQuotaSafe(rawUpdates: Record<string, string>): Promise<boolean> {
  if (saveRawBatchTransactional(rawUpdates)) {
    return true;
  }
  const totalBytes = Object.entries(rawUpdates).reduce((sum, [k, v]) => sum + k.length + v.length, 0);
  if (totalBytes > 50_000) {
    await freeLocalStorageRestoreCachesIfSafe();
    return saveRawBatchTransactional(rawUpdates, {
      skipBackupMirror: true,
      extraBackupMirrorsToClear: Object.keys(rawUpdates)
    });
  }
  return false;
}

export interface RestoreResult {
  success: boolean;
  message: string;
  isLegacy?: boolean;
  requiresPin?: boolean;
  counts?: {
    '2d': number;
    '3d': number;
    'football': number;
  };
}

export interface InspectBackupResult {
  success: boolean;
  requiresPin?: boolean;
  message: string;
  isV2?: boolean;
  v2Json?: string;
  v2Inspection?: BackupV2Inspection;
  legacyJson?: string;
  usedPin?: string;
}

export async function inspectSecureMasterBackup(rawFileContent: string, ownerPin: string = ''): Promise<InspectBackupResult> {
  try {
    const trimmed = rawFileContent.replace(/^\uFEFF/, '').trim();
    const extracted = extractArmoredOrRawPayload(trimmed);

    if (extracted.isEncrypted) {
      if (!extracted.payloadLine) {
        return { success: false, message: 'ဖိုင်အတွင်းမှ Encrypted Data ရှာမတွေ့ပါ' };
      }

      const dec = await tryDecryptArchive(extracted.payloadLine, extracted.headerChecksum, ownerPin);
      if (!dec.success) {
        return {
          success: false,
          requiresPin: true,
          message: ownerPin
            ? 'ရိုက်ထည့်ထားသော Password မှားယွင်းနေပါသည်! Backup ဖိုင် ထုတ်ယူစဉ်က သတ်မှတ်ခဲ့သော Password (သို့မဟုတ် ဂဏန်း ၆ လုံး) အား ပြန်လည်စစ်ဆေးပါ'
            : 'ဤ Backup ဖိုင်သည် Password ဖြင့် လုံခြုံစွာ ကာကွယ်ထားပါသည်! ကျေးဇူးပြု၍ ဖိုင်၏ Password ရိုက်ထည့်ပေးပါ'
        };
      }

      const parsed = JSON.parse(dec.decryptedJson);
      if (isV2ShapeObject(parsed)) {
        const v2Inspection = await inspectBackupV2(dec.decryptedJson);
        if (!v2Inspection.ok) {
          return { success: false, message: v2Inspection.errorMessage || 'Backup v2 error' };
        }
        return {
          success: true,
          isV2: true,
          v2Json: dec.decryptedJson,
          v2Inspection,
          usedPin: dec.usedPin,
          message: 'Backup v2 ဖိုင် ဖတ်ရှုပြီးပါပြီ'
        };
      }
      return {
        success: true,
        isV2: false,
        legacyJson: dec.decryptedJson,
        usedPin: dec.usedPin,
        message: 'V1 / Legacy backup detected'
      };
    }

    // Raw unencrypted JSON check: could also be unencrypted V2 JSON or V1/Unified/Isolated JSON
    const parsedJson = tryParseJsonObject(trimmed);
    if (parsedJson) {
      if (isV2ShapeObject(parsedJson)) {
        const v2Inspection = await inspectBackupV2(trimmed);
        if (!v2Inspection.ok) {
          return { success: false, message: v2Inspection.errorMessage || 'Backup v2 error' };
        }
        return {
          success: true,
          isV2: true,
          v2Json: trimmed,
          v2Inspection,
          message: 'Backup v2 ဖိုင် ဖတ်ရှုပြီးပါပြီ'
        };
      }
      if (validateBackupSchema(parsedJson) || parsedJson.modules || parsedJson.storageType === 'UNIFIED_MASTER_BACKUP') {
        return { success: true, isV2: false, legacyJson: trimmed, message: 'JSON / Legacy backup detected' };
      }
    }

    return { success: false, message: 'ဖိုင်သည် တရားဝင် ရွှေမင်္ဂလာ Backup ဖိုင် မဟုတ်ပါ' };
  } catch (err: any) {
    return { success: false, message: `ဖိုင်ဖတ်ရှုမှု အမှားအယွင်း: ${err?.message || 'မသိရသော အမှား'}` };
  }
}

export async function executeSecureMasterRestoreV2(
  v2Json: string,
  mode: RestoreMode
): Promise<RestoreResult> {
  try {
    return await executeRestoreV2(v2Json, mode);
  } catch (err: any) {
    return { success: false, message: `Restore အမှားအယွင်း: ${err?.message || 'မသိရသော အမှား'}` };
  }
}

/**
 * Restores 100% of ALL system data from encrypted .rhmg file (or legacy JSON backup)
 * Prompts cleanly for PIN if password-protected, never drops vouchers, and ensures safe restore.
 */
export async function restoreSecureMasterBackup(rawFileContent: string, ownerPin: string = ''): Promise<RestoreResult> {
  try {
    const trimmed = rawFileContent.replace(/^\uFEFF/, '').trim();
    const extracted = extractArmoredOrRawPayload(trimmed);

    let parsed: any = null;
    let effectivePin = ownerPin;

    if (extracted.isEncrypted) {
      if (!extracted.payloadLine) {
        return { success: false, message: 'ဖိုင်အတွင်းမှ Encrypted Data ရှာမတွေ့ပါ' };
      }
      const dec = await tryDecryptArchive(extracted.payloadLine, extracted.headerChecksum, ownerPin);
      if (!dec.success) {
        return {
          success: false,
          requiresPin: true,
          message: ownerPin
            ? 'ရိုက်ထည့်ထားသော Password မှားယွင်းနေပါသည်! Backup ဖိုင် ထုတ်ယူစဉ်က သတ်မှတ်ခဲ့သော Password အား ပြန်လည်စစ်ဆေးပါ'
            : 'ဤ Backup ဖိုင်သည် Password ဖြင့် လုံခြုံစွာ ကာကွယ်ထားပါသည်! ကျေးဇူးပြု၍ ဖိုင်၏ Password ရိုက်ထည့်ပေးပါ'
        };
      }
      effectivePin = dec.usedPin || ownerPin;
      parsed = JSON.parse(dec.decryptedJson);
      if (isV2ShapeObject(parsed)) {
        return await restoreV2Flow(dec.decryptedJson, effectivePin);
      }
    } else {
      parsed = tryParseJsonObject(trimmed);
      if (!parsed) {
        return { success: false, message: 'ဖိုင်သည် တရားဝင် ရွှေမင်္ဂလာ Backup ဖိုင် မဟုတ်ပါ' };
      }
      if (isV2ShapeObject(parsed)) {
        return await restoreV2Flow(trimmed, effectivePin);
      }
    }

    // Handle Unified JSON backup format ({ modules }) before v3 schema check
    if (parsed.modules || parsed.storageType === 'UNIFIED_MASTER_BACKUP') {
      const ok = await restoreUnifiedMasterBackup(JSON.stringify(parsed));
      if (ok) {
        return {
          success: true,
          isLegacy: true,
          message: 'ယခင် JSON Backup ဖိုင်မှ ဒေတာများ အောင်မြင်စွာ ပြန်လည်သွင်းယူပြီးပါပြီ'
        };
      }
      return {
        success: false,
        message: 'Storage ပြည့်နေသဖြင့် JSON Backup ဒေတာများကို သိမ်းဆည်း၍ မရပါ'
      };
    }

    if (!validateBackupSchema(parsed)) {
      return { success: false, message: 'ဒေတာ ဖော်မတ်/စကီးမား မှားယွင်းနေပါသည် (Schema Validation Failed)' };
    }

    // Mandatory Restore Point before overwrite (stored in IndexedDB to avoid localStorage bloat)
    try {
      await createRestorePoint('before-import');
    } catch (rpErr) {
      console.error('[Restore] Failed to create before-import restore point:', rpErr);
    }

    // Handle Period Vouchers Archive (.rhmg) merge-restore without wiping existing rounds/settings
    if (parsed.format === 'SHWE_MINGALAR_VOUCHERS_ARCHIVE' && parsed.payload) {
      const pArchive = parsed.payload;
      const incoming3D = Array.isArray(pArchive['3d_vouchers']) ? pArchive['3d_vouchers'] : [];
      const incoming2D = Array.isArray(pArchive['2d_vouchers']) ? pArchive['2d_vouchers'] : [];
      const incomingFB = Array.isArray(pArchive['football_slips']) ? pArchive['football_slips'] : [];

      const incoming3DRounds = Array.isArray(pArchive['3d_rounds']) ? pArchive['3d_rounds'] : [];
      const incoming2DRounds = Array.isArray(pArchive['2d_rounds']) ? pArchive['2d_rounds'] : [];
      const incoming3DForwards = Array.isArray(pArchive['3d_forwards']) ? pArchive['3d_forwards'] : [];
      const incoming2DForwards = Array.isArray(pArchive['2d_forwards']) ? pArchive['2d_forwards'] : [];
      const incomingFBForwards = Array.isArray(pArchive['football_forwards']) ? pArchive['football_forwards'] : [];
      const incomingFBMatches = Array.isArray(pArchive['football_matches']) ? pArchive['football_matches'] : [];
      const incomingFBLeagues = Array.isArray(pArchive['football_leagues']) ? pArchive['football_leagues'] : [];

      const existing3D = loadStoredData<any[]>(STORAGE_KEYS.VOUCHERS, []);
      const existing2D = loadStoredData<any[]>(STORAGE_KEYS.VOUCHERS_2D, []);
      const existingFB = loadStoredData<any[]>(STORAGE_KEYS.SLIPS_FOOTBALL, []);

      const merged3D = merge3DVouchersNoDuplicates(existing3D, incoming3D);
      const merged2D = merge2DVouchersNoDuplicates(existing2D, incoming2D);
      const mergedFB = mergeFootballSlipsNoDuplicates(existingFB, incomingFB);

      const archiveUpdates: Record<string, string> = {};
      if (incoming3D.length > 0) archiveUpdates[STORAGE_KEYS.VOUCHERS] = JSON.stringify(merged3D.merged);
      if (incoming2D.length > 0) archiveUpdates[STORAGE_KEYS.VOUCHERS_2D] = JSON.stringify(merged2D.merged);
      if (incomingFB.length > 0) archiveUpdates[STORAGE_KEYS.SLIPS_FOOTBALL] = JSON.stringify(mergedFB.merged);

      if (incoming3DRounds.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.ROUNDS, []);
        archiveUpdates[STORAGE_KEYS.ROUNDS] = JSON.stringify(mergeRecords(existing, incoming3DRounds, { isRoundArray: true }).merged);
      }
      if (incoming2DRounds.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.ROUNDS_2D, []);
        archiveUpdates[STORAGE_KEYS.ROUNDS_2D] = JSON.stringify(mergeRecords(existing, incoming2DRounds, { isRoundArray: true }).merged);
      }
      if (incoming3DForwards.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.FORWARD_SLIPS, []);
        archiveUpdates[STORAGE_KEYS.FORWARD_SLIPS] = JSON.stringify(mergeRecords(existing, incoming3DForwards).merged);
      }
      if (incoming2DForwards.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.FORWARD_SLIPS_2D, []);
        archiveUpdates[STORAGE_KEYS.FORWARD_SLIPS_2D] = JSON.stringify(mergeRecords(existing, incoming2DForwards).merged);
      }
      if (incomingFBForwards.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, []);
        archiveUpdates[STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL] = JSON.stringify(mergeRecords(existing, incomingFBForwards).merged);
      }
      if (incomingFBMatches.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.MATCHES_FOOTBALL, []);
        archiveUpdates[STORAGE_KEYS.MATCHES_FOOTBALL] = JSON.stringify(mergeRecords(existing, incomingFBMatches).merged);
      }
      if (incomingFBLeagues.length > 0) {
        const existing = loadStoredData<any[]>(STORAGE_KEYS.LEAGUES_FOOTBALL, []);
        archiveUpdates[STORAGE_KEYS.LEAGUES_FOOTBALL] = JSON.stringify(mergeRecords(existing, incomingFBLeagues).merged);
      }

      if (Object.keys(archiveUpdates).length === 0) {
        return { success: false, message: 'Voucher Archive ဖိုင်ထဲတွင် ပြန်သွင်းနိုင်သော ဘောင်ချာမတွေ့ပါ' };
      }

      const savedArchive = await persistRawUpdatesQuotaSafe(archiveUpdates);
      if (!savedArchive) {
        return {
          success: false,
          message: 'Storage ပြည့်နေသဖြင့် ဘောင်ချာ Backup ဒေတာများကို သိမ်းဆည်း၍ မရပါ'
        };
      }
      return {
        success: true,
        isLegacy: true,
        message: `ဘောင်ချာ Archive မှ အောင်မြင်စွာ ပေါင်းစပ်သွင်းယူပြီးပါပြီ (အိုးစည်လေး: ${incoming3D.length}, ဇီးကွက်: ${incoming2D.length}, ဘောလုံး: ${incomingFB.length})`,
        counts: { '2d': incoming2D.length, '3d': incoming3D.length, football: incomingFB.length }
      };
    }

    // Handle Isolated single-module JSON exports (3D_LOTTERY_ISOLATED / 2D_LOTTERY_ISOLATED / FOOTBALL_BETTING_ISOLATED)
    if (
      parsed.format === '3D_LOTTERY_ISOLATED' ||
      parsed.format === '2D_LOTTERY_ISOLATED' ||
      parsed.format === 'FOOTBALL_BETTING_ISOLATED'
    ) {
      const isoUpdates: Record<string, string> = {};
      let c2 = 0, c3 = 0, cfb = 0;
      if (parsed.format === '3D_LOTTERY_ISOLATED') {
        collectRawEntry(isoUpdates, STORAGE_KEYS.ROUNDS, parsed.rounds);
        collectRawEntry(isoUpdates, STORAGE_KEYS.VOUCHERS, parsed.vouchers);
        collectRawEntry(isoUpdates, STORAGE_KEYS.LIMITS, parsed.limits);
        collectRawEntry(isoUpdates, STORAGE_KEYS.BLOCKED, parsed.blocked || parsed.blockedNumbers);
        collectRawEntry(isoUpdates, STORAGE_KEYS.FORWARD_SLIPS, parsed.forwardSlips);
        collectRawEntry(isoUpdates, STORAGE_KEYS.SETTINGS, parsed.settings);
        collectRawEntry(isoUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID, parsed.activeRoundId);
        if (Array.isArray(parsed.vouchers)) c3 = parsed.vouchers.length;
      } else if (parsed.format === '2D_LOTTERY_ISOLATED') {
        collectRawEntry(isoUpdates, STORAGE_KEYS.ROUNDS_2D, parsed.rounds);
        collectRawEntry(isoUpdates, STORAGE_KEYS.VOUCHERS_2D, parsed.vouchers);
        collectRawEntry(isoUpdates, STORAGE_KEYS.LIMITS_2D, parsed.limits);
        collectRawEntry(isoUpdates, STORAGE_KEYS.BLOCKED_2D, parsed.blocked || parsed.blockedNumbers);
        collectRawEntry(isoUpdates, STORAGE_KEYS.FORWARD_SLIPS_2D, parsed.forwardSlips);
        collectRawEntry(isoUpdates, STORAGE_KEYS.SETTINGS_2D, parsed.settings);
        collectRawEntry(isoUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID_2D, parsed.activeRoundId);
        if (Array.isArray(parsed.vouchers)) c2 = parsed.vouchers.length;
      } else {
        collectRawEntry(isoUpdates, STORAGE_KEYS.MATCHES_FOOTBALL, parsed.matches);
        collectRawEntry(isoUpdates, STORAGE_KEYS.SLIPS_FOOTBALL, parsed.slips);
        collectRawEntry(isoUpdates, STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, parsed.forwardSlips);
        collectRawEntry(isoUpdates, STORAGE_KEYS.SETTINGS_FOOTBALL, parsed.settings);
        collectRawEntry(isoUpdates, STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, parsed.activeDate);
        collectRawEntry(isoUpdates, STORAGE_KEYS.LEAGUES_FOOTBALL, parsed.leagues);
        if (Array.isArray(parsed.slips)) cfb = parsed.slips.length;
      }
      if (!(await persistRawUpdatesQuotaSafe(isoUpdates))) {
        return { success: false, message: 'Storage ပြည့်နေသဖြင့် ဒေတာများ သိမ်းဆည်း၍ မရပါ' };
      }
      return {
        success: true,
        isLegacy: true,
        message: 'JSON Backup ဖိုင်မှ ဒေတာများ အောင်မြင်စွာ ပြန်လည်သွင်းယူပြီးပါပြီ',
        counts: { '2d': c2, '3d': c3, football: cfb }
      };
    }

    let count3D = 0;
    let count2D = 0;
    let countFB = 0;
    const rawUpdates: Record<string, string> = {};

    const countArrayField = (val: unknown): number => {
      if (Array.isArray(val)) return val.length;
      if (typeof val === 'string') {
        try {
          const arr = JSON.parse(val);
          return Array.isArray(arr) ? arr.length : 0;
        } catch {
          return 0;
        }
      }
      return 0;
    };

    // Restore 3D
    const p3 = parsed.payload['3d'];
    if (p3) {
      count3D = countArrayField(p3.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ROUNDS, p3.rounds);
      collectRawEntry(rawUpdates, STORAGE_KEYS.VOUCHERS, p3.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.LIMITS, p3.limits);
      collectRawEntry(rawUpdates, STORAGE_KEYS.BLOCKED, p3.blocked);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS, p3.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS, p3.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID, p3.activeRoundId);
    }

    // Restore 2D
    const p2 = parsed.payload['2d'];
    if (p2) {
      count2D = countArrayField(p2.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ROUNDS_2D, p2.rounds);
      collectRawEntry(rawUpdates, STORAGE_KEYS.VOUCHERS_2D, p2.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.LIMITS_2D, p2.limits);
      collectRawEntry(rawUpdates, STORAGE_KEYS.BLOCKED_2D, p2.blocked);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS_2D, p2.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS_2D, p2.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID_2D, p2.activeRoundId);
    }

    // Restore Football
    const pf = parsed.payload['football'];
    if (pf) {
      countFB = countArrayField(pf.slips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.MATCHES_FOOTBALL, pf.matches);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SLIPS_FOOTBALL, pf.slips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, pf.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS_FOOTBALL, pf.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, pf.activeDate);
      collectRawEntry(rawUpdates, STORAGE_KEYS.LEAGUES_FOOTBALL, pf.leagues);
    }

    // Restore Security & Modes cleanly without corrupting password
    const psec = parsed.payload['security'];
    if (psec) {
      const revealed = revealObscuredPin(psec.ownerPin);
      if (revealed && /^\d{6}$/.test(revealed)) {
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.OWNER_PASSWORD, revealed);
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.OWNER_PIN, revealed);
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.SETUP_COMPLETED, 'true');
      } else if (effectivePin && /^\d{6}$/.test(effectivePin.trim())) {
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.OWNER_PASSWORD, effectivePin.trim());
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.OWNER_PIN, effectivePin.trim());
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.SETUP_COMPLETED, 'true');
      }
      if (psec.enabledModes) {
        collectRawEntry(rawUpdates, SECURITY_STORAGE_KEYS.ENABLED_MODES, psec.enabledModes);
      }
      if (psec.activeDealerMode) {
        collectRawEntry(rawUpdates, STORAGE_KEYS.DEALER_MODE, psec.activeDealerMode);
      }
    }

    // Restore Telegram
    const ptg = parsed.payload['telegram'];
    if (ptg) {
      collectRawEntry(rawUpdates, TELEGRAM_STORAGE_KEYS.CONFIG, ptg.config);
      collectRawEntry(rawUpdates, TELEGRAM_STORAGE_KEYS.ORDERS, ptg.orders);
    }

    // Restore Auxiliary Data
    const paux = parsed.payload['auxiliary'];
    if (paux) {
      collectRawEntry(rawUpdates, 'shwe_master_agents_list', paux.masterAgents);
      collectRawEntry(rawUpdates, 'shwe_customer_commissions_v1', paux.customerCommissions);
      if (paux.customerCommissionsV2) {
        collectRawEntry(rawUpdates, 'shwe_customer_commission_rates_v2', paux.customerCommissionsV2);
      }
      if (paux.uplineCommissionsV2) {
        collectRawEntry(rawUpdates, 'shwe_upline_commission_rates_v2', paux.uplineCommissionsV2);
      }
      collectRawEntry(rawUpdates, '2d_ledger_deleted_rounds_v1', paux.deletedRounds2D);
      collectRawEntry(rawUpdates, 'shwe_mingalar_copied_raw_texts', paux.rawTextClips);
    }

    if (!(await persistRawUpdatesQuotaSafe(rawUpdates))) {
      return {
        success: false,
        message: 'Storage ပြည့်နေသဖြင့် Backup ဒေတာများကို သိမ်းဆည်း၍ မရပါ (မူလဒေတာများကို မထိခိုက်စေဘဲ ပြန်လည်ထိန်းသိမ်းထားပါသည်)'
      };
    }

    const totalVouchersRestored = count2D + count3D + countFB;

    return {
      success: true,
      message: `လုံခြုံစိတ်ချရသော Encrypted Master Backup ဒေတာအားလုံး အောင်မြင်စွာ ပြန်လည်သွင်းယူပြီးပါပြီ (စုစုပေါင်း ဘောင်ချာ ${totalVouchersRestored} စောင် ပါဝင်ပါသည်)`,
      counts: {
        '2d': count2D,
        '3d': count3D,
        'football': countFB
      }
    };
  } catch (err: any) {
    console.error('Failed to restore secure backup:', err);
    return { success: false, message: `ဖိုင်ဖတ်ရှုမှု အမှားအယွင်း: ${err?.message || 'မသိရသော အမှား'}` };
  }
}

/**
 * Legacy support for raw JSON Unified Master Backup
 */
export async function exportUnifiedMasterBackup(): Promise<string> {
  return exportSecureMasterBackup();
}

/**
 * Legacy support for raw JSON restore
 */
export async function restoreUnifiedMasterBackup(jsonString: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(jsonString);
    if (!parsed.modules) return false;

    // Mandatory restore point before restoring legacy backup
    try {
      await createRestorePoint('before-import');
    } catch (rpErr) {
      console.error('[Restore] Failed to create before-import restore point:', rpErr);
    }

    const rawUpdates: Record<string, string> = {};
    const m3 = parsed.modules['3d'];
    if (m3) {
      collectRawEntry(rawUpdates, STORAGE_KEYS.ROUNDS, m3.rounds);
      collectRawEntry(rawUpdates, STORAGE_KEYS.VOUCHERS, m3.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.LIMITS, m3.limits);
      collectRawEntry(rawUpdates, STORAGE_KEYS.BLOCKED, m3.blocked);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS, m3.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS, m3.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID, m3.activeRoundId);
    }

    const m2 = parsed.modules['2d'];
    if (m2) {
      collectRawEntry(rawUpdates, STORAGE_KEYS.ROUNDS_2D, m2.rounds);
      collectRawEntry(rawUpdates, STORAGE_KEYS.VOUCHERS_2D, m2.vouchers);
      collectRawEntry(rawUpdates, STORAGE_KEYS.LIMITS_2D, m2.limits);
      collectRawEntry(rawUpdates, STORAGE_KEYS.BLOCKED_2D, m2.blocked);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS_2D, m2.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS_2D, m2.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_ROUND_ID_2D, m2.activeRoundId);
    }

    const mf = parsed.modules['football'];
    if (mf) {
      collectRawEntry(rawUpdates, STORAGE_KEYS.MATCHES_FOOTBALL, mf.matches);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SLIPS_FOOTBALL, mf.slips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, mf.forwardSlips);
      collectRawEntry(rawUpdates, STORAGE_KEYS.SETTINGS_FOOTBALL, mf.settings);
      collectRawEntry(rawUpdates, STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, mf.activeDate);
    }

    return await persistRawUpdatesQuotaSafe(rawUpdates);
  } catch (e) {
    console.error('Failed to restore master backup:', e);
    return false;
  }
}

export interface PeriodVouchersArchiveExtras {
  rounds3D?: any[];
  rounds2D?: any[];
  forwards3D?: any[];
  forwards2D?: any[];
  forwardsFB?: any[];
  matchesFB?: any[];
  leaguesFB?: any[];
}

/**
 * Exports period-filtered vouchers (plus their matching rounds, forward slips, matches & leagues)
 * across 3D, 2D, and Football into an encrypted .rhmg archive.
 */
export async function exportPeriodVouchersBackup(
  vouchers3D: any[],
  vouchers2D: any[],
  slipsFB: any[],
  periodLabel: string,
  ownerPin: string = '',
  extras?: PeriodVouchersArchiveExtras
): Promise<string> {
  const data = {
    app: 'ရွှေမင်္ဂလာ စာရင်းစီမံခန့်ခွဲမှုစနစ် (Voucher Archive)',
    version: '3.1',
    exportTimestamp: new Date().toISOString(),
    format: 'SHWE_MINGALAR_VOUCHERS_ARCHIVE',
    period: periodLabel,
    payload: {
      '3d_vouchers': vouchers3D,
      '2d_vouchers': vouchers2D,
      'football_slips': slipsFB,
      ...(extras?.rounds3D ? { '3d_rounds': extras.rounds3D } : {}),
      ...(extras?.rounds2D ? { '2d_rounds': extras.rounds2D } : {}),
      ...(extras?.forwards3D ? { '3d_forwards': extras.forwards3D } : {}),
      ...(extras?.forwards2D ? { '2d_forwards': extras.forwards2D } : {}),
      ...(extras?.forwardsFB ? { 'football_forwards': extras.forwardsFB } : {}),
      ...(extras?.matchesFB ? { 'football_matches': extras.matchesFB } : {}),
      ...(extras?.leaguesFB ? { 'football_leagues': extras.leaguesFB } : {})
    }
  };
  const rawJson = JSON.stringify(scrubForBackup(data));
  const checksum = generateChecksum(rawJson);
  const encryptedPayload = await encryptBackupV2(rawJson, ownerPin || 'NO_PIN');

  return [
    CIPHER_HEADER,
    `Format: SMG-VOUCHERS-ARCHIVE-V3`,
    `Period: ${periodLabel}`,
    `Date: ${new Date().toISOString()}`,
    `App: Shwe-Mingalar-Management-System`,
    `Checksum: ${checksum}`,
    ``,
    encryptedPayload,
    ``,
    CIPHER_FOOTER
  ].join('\n');
}
