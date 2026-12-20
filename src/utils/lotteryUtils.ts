import * as XLSX from 'xlsx';
import { Voucher, DrawRound, ForwardSlip, BetItem, BetType, AppSettings } from '../types';
import { formatAmount, calculatePayout, safeRound, getLocalDateString } from './moneyUtils';
import { generateUUID } from './restorePoints';
import { STORAGE_KEYS, loadStoredData, DEFAULT_SETTINGS } from './storage';
import {
  resolveCustomerCommissionRate,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions
} from './commissionUtils';
import { applyCustomAliasRules, tryExpandCustomNumberSetRule } from './commandRulesUtils';

export { formatAmount, safeRound, getLocalDateString };

/**
 * Generate all unique 3-digit permutations for a given 3-digit number.
 * E.g., '123' -> ['123', '132', '213', '231', '312', '321'] (6)
 * '112' -> ['112', '121', '211'] (3)
 * '111' -> ['111'] (1)
 * '121' -> ['112', '121', '211'] (3)
 */
export function getPermutations(numStr: string): string[] {
  if (!numStr) return [];
  const cleanDigits = convertMyanmarToEnglishDigits(numStr).replace(/\D/g, '').slice(0, 3);
  if (cleanDigits.length !== 3) return [numStr];

  const digits = cleanDigits.split('');
  const results = new Set<string>();

  const permute = (arr: string[], m: string[] = []) => {
    if (arr.length === 0) {
      results.add(m.join(''));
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

/**
 * Calculate all Todd (တွတ် / ပတ်လည်) winning numbers for a 3-digit winning number:
 * 1. All unique permutations of the winning number (excluding the straight number itself)
 * 2. The ±1 adjacent numbers modulo 1000 (e.g. for '654': '645', '456', '465', '564', '546', '653', '655')
 */
export function getToddWinningNumbers(winningNumber: string): string[] {
  if (!winningNumber) return [];
  const cleanDigits = convertMyanmarToEnglishDigits(winningNumber).replace(/\D/g, '');
  if (cleanDigits.length === 0 || cleanDigits.length > 3) return [];
  const winNum = cleanDigits.padStart(3, '0');

  const results = new Set<string>();
  getPermutations(winNum).forEach((p) => {
    if (p !== winNum) {
      results.add(p);
    }
  });

  const numVal = parseInt(winNum, 10);
  const prevNum = String((numVal - 1 + 1000) % 1000).padStart(3, '0');
  const nextNum = String((numVal + 1) % 1000).padStart(3, '0');
  if (prevNum !== winNum) results.add(prevNum);
  if (nextNum !== winNum) results.add(nextNum);

  return Array.from(results);
}

/**
 * Generate popular lottery groups / patterns
 */
export const LOTTERY_PATTERNS = {
  // Doubles / Triples (အပူး)
  triples: ['000', '111', '222', '333', '444', '555', '666', '777', '888', '999'],
  
  // Power numbers (0-5, 1-6, 2-7, 3-8, 4-9) - sample permutations
  getPowerPairs: () => {
    const pairs = [['0', '5'], ['1', '6'], ['2', '7'], ['3', '8'], ['4', '9']];
    const res: string[] = [];
    pairs.forEach(([a, b]) => {
      for (let i = 0; i <= 9; i++) {
        res.push(`${a}${b}${i}`, `${a}${i}${b}`, `${i}${a}${b}`);
      }
    });
    return Array.from(new Set(res)).slice(0, 30);
  },

  // Natkhat numbers (0-7, 1-8, 2-4, 3-5, 6-9)
  getNatkhatPairs: () => {
    const pairs = [['0', '7'], ['1', '8'], ['2', '4'], ['3', '5'], ['6', '9']];
    const res: string[] = [];
    pairs.forEach(([a, b]) => {
      for (let i = 0; i <= 9; i++) {
        res.push(`${a}${b}${i}`, `${a}${i}${b}`, `${i}${a}${b}`);
      }
    });
    return Array.from(new Set(res)).slice(0, 30);
  },

  // Consecutive numbers (ညီကို)
  consecutives: [
    '012', '123', '234', '345', '456', '567', '678', '789', '890', '901',
    '210', '321', '432', '543', '654', '765', '876', '987', '098', '109'
  ]
};

/**
 * Parse human/dealer shorthand text into structured bets.
 * Handles inputs like:
 * "123=1000"
 * "123-500, 456-1000"
 * "123r500" or "123 R 500" or "123ပတ် 500"
 * "123/456/789=2000" (multiple numbers same amount)
 * "123,456=500"
 */
function normalizeThreeDRawPunctuation(input: string): string {
  return convertMyanmarToEnglishDigits(input)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[–—−﹣－]/g, '-')
    .replace(/[＝]/g, '=')
    .replace(/[：]/g, ':')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[．]/g, '.')
    .replace(/[“”"]/g, '');
}

function stripTrailingCustomerLabel3D(line: string): string {
  const trimmed = line.trim();
  if (!trimmed || !/\d/.test(trimmed)) return trimmed;

  // Find up to the last digit in the line
  const lastDigitMatch = trimmed.match(/^(.*\d)([\s\S]*)$/);
  if (!lastDigitMatch) return trimmed;

  let head = lastDigitMatch[1];
  let tail = lastDigitMatch[2] || '';

  // Keep closing parenthesis if the last number was wrapped in parentheses, e.g. 222.(11700)   မုဘg
  if (/^\s*\)/.test(tail) && /\(\s*\d+$/.test(head)) {
    const parenClose = tail.match(/^(\s*\))([\s\S]*)$/);
    if (parenClose) {
      head += parenClose[1];
      tail = parenClose[2] || '';
    }
  }

  // If a standalone 3D bet keyword immediately follows (e.g. "123 500 R. မုမု"), keep that keyword only
  const trailingKeywordMatch = tail.match(
    /^[\s.,;]*((?:[rRbB]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်|ဘရိတ်|ထိပ်|ပိတ်))(?=$|[\s.,;])/i
  );
  if (trailingKeywordMatch) {
    return `${head} ${trailingKeywordMatch[1]}`.trim();
  }

  return head.trim();
}

function isStandaloneParenAmountLine3D(line: string): boolean {
  return /^\(\s*\d+\s*\)(?:\s*(?:[rR]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်))?$/i.test(line.trim());
}

function isBareThreeDNumberListLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || /[=:\/@()]/.test(trimmed)) return false;
  const cleaned = trimmed
    .replace(/\s*(?:[rR]|အာ|ပတ်လည်|ပတ်|ဒဲ့|တဲ့|တည့်)\s*$/i, '')
    .replace(/[.,\-\s]+/g, ' ')
    .trim();
  if (!cleaned) return false;
  const tokens = cleaned.split(' ').filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => /^\d{3}$/.test(tok));
}

function mergeStandaloneParenAmountSegments(segments: string[]): string[] {
  const merged: string[] = [];
  for (const seg of segments) {
    if (isStandaloneParenAmountLine3D(seg) && merged.length > 0) {
      let idx = merged.length - 1;
      while (idx > 0 && isBareThreeDNumberListLine(merged[idx]) && isBareThreeDNumberListLine(merged[idx - 1])) {
        idx--;
      }
      if (isBareThreeDNumberListLine(merged[idx])) {
        const group = merged.splice(idx, merged.length - idx);
        merged.push(`${group.join(' ')} ${seg}`.trim());
        continue;
      }
      // Fallback: if immediate previous line has digits and no amount wrapper yet, append to it
      if (/\d/.test(merged[merged.length - 1]) && !/[=:\/@]|\(\s*\d+\s*\)/.test(merged[merged.length - 1])) {
        merged[merged.length - 1] = `${merged[merged.length - 1]} ${seg}`.trim();
        continue;
      }
    }
    merged.push(seg);
  }
  return merged;
}

export function parseQuickBetText(
  rawText: string,
  fallbackAmount: number = 1000
): { items: BetItem[]; errors: string[] } {
  const items: BetItem[] = [];
  const errors: string[] = [];
  if (!rawText.trim()) return { items, errors };

  const normalizedRaw = normalizeThreeDRawPunctuation(rawText);

  // Step 1: Process newline lines first so multi-line "(300)" merges onto preceding bare-number lists
  // and trailing customer labels after spaces (e.g. "686 R2000.  St", "222.(11700)   မုဘg") are cleaned before 2-space splitting.
  const rawNewlines = normalizedRaw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const aliased = applyCustomAliasRules(line, '3d');
      if (tryExpandCustomNumberSetRule(aliased, '3d', fallbackAmount).matched) {
        return aliased;
      }
      return stripTrailingCustomerLabel3D(aliased);
    })
    .filter(Boolean);

  const mergedNewlines = mergeStandaloneParenAmountSegments(rawNewlines);

  // Step 2: Split by commas, semicolons, and 2+ consecutive spaces, then re-merge any standalone "(300)" segments
  const splitSegments = mergedNewlines
    .flatMap((seg) => seg.split(/[,;]+/))
    .flatMap((seg) => seg.split(/\s{2,}/))
    .map((s) => s.trim())
    .filter(Boolean);

  const lines = mergeStandaloneParenAmountSegments(splitSegments);

  const hasAnyBetLikeSegment = lines.some((l) => {
    if (/\d/.test(l)) return true;
    const aliased = applyCustomAliasRules(l, '3d');
    return tryExpandCustomNumberSetRule(aliased, '3d', fallbackAmount).matched;
  });

  let idCounter = 1;

  for (const rawLine of lines) {
    const line = rawLine.replace(/[.,]+$/, '').trim();
    if (!line) continue;
    try {
      const convertedDigits = convertMyanmarToEnglishDigits(line);
      const myanmarConverted = applyCustomAliasRules(convertedDigits, '3d');

      // Custom 'number_set' Command Rules for 3D
      const customExpansion = tryExpandCustomNumberSetRule(myanmarConverted, '3d', fallbackAmount);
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

      // Skip standalone non-digit customer name / note lines when valid bet lines are present
      if (!/\d/.test(myanmarConverted)) {
        if (hasAnyBetLikeSegment) {
          continue;
        }
        errors.push(`ပုံစံ မမှန်ကန်ပါ: "${line}" (ဥပမာ: 123=1000 သို့မဟုတ် 123 456 R 500)`);
        continue;
      }

      const cleanedLine = stripTrailingCustomerLabel3D(myanmarConverted).replace(/[.,]+$/, '').trim();
      // Normalize parenthesized amounts like "777.(1000)" or "111.222.(300)" -> "777. 1000 "
      const lineWithParenNormalized = cleanedLine.replace(/\(\s*(\d+)\s*\)/g, ' $1 ').replace(/\s+/g, ' ').trim();

      // Check for Head/Tail pattern (e.g., "4 ထိပ် 500 ပိတ် 200" or "4 ထိပ် 500 4 ပိတ် 200")
      const headTailMatch = lineWithParenNormalized.match(/(\d)\s*ထိပ်\s*(\d+)\s*(?:(\d)\s*)?ပိတ်\s*(\d+)/i);
      if (headTailMatch) {
        const headDigit = headTailMatch[1];
        const headAmt = parseInt(headTailMatch[2], 10);
        const tailDigit = headTailMatch[3] !== undefined ? headTailMatch[3] : headTailMatch[1]; // Using specified or inherited digit
        const tailAmt = parseInt(headTailMatch[4], 10);

        if (!isNaN(headAmt) && headAmt > 0 && !isNaN(tailAmt) && tailAmt > 0) {
          // Generate Head numbers (4xx)
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              const num = `${headDigit}${i}${j}`;
              items.push({
                id: `item-${generateUUID()}`,
                number: num,
                amount: headAmt,
                isRumble: false,
                betType: 'straight',
                originalInput: `${num} ထိပ် (${headAmt})`
              });
            }
          }
          // Generate Tail numbers (xx4)
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              const num = `${i}${j}${tailDigit}`;
              items.push({
                id: `item-${generateUUID()}`,
                number: num,
                amount: tailAmt,
                isRumble: false,
                betType: 'straight',
                originalInput: `${num} ပိတ် (${tailAmt})`
              });
            }
          }
          continue;
        }
      }

      // Check for Break pattern (e.g., "3 ဘရိတ် 300" or "3b300" or "3b400")
      const breakMatch =
        lineWithParenNormalized.match(/(\d)\s*(?:ဘရိတ်|b|B)\s*(\d+)/i) ||
        lineWithParenNormalized.match(/(?:ဘရိတ်)\s*(\d)\s*(\d+)/i);
      if (breakMatch) {
        const breakSum = parseInt(breakMatch[1], 10);
        const breakAmt = parseInt(breakMatch[2], 10);

        if (breakSum >= 0 && breakSum <= 27 && !isNaN(breakAmt) && breakAmt > 0) {
          for (let i = 0; i <= 9; i++) {
            for (let j = 0; j <= 9; j++) {
              for (let k = 0; k <= 9; k++) {
                if ((i + j + k) % 10 === (breakSum % 10)) {
                  const num = `${i}${j}${k}`;
                  items.push({
                    id: `item-${generateUUID()}`,
                    number: num,
                    amount: breakAmt,
                    isRumble: false,
                    betType: 'straight',
                    originalInput: `${num} ဘရိတ် (${breakSum}) (${breakAmt})`
                  });
                }
              }
            }
          }
          continue;
        }
      }

      // Check for 3D direct / remaining-rumble ratio pattern:
      // - "123 1000/500", "123 1000@500"
      // - "108=5000r2000", "121=5000r2500", "155=7000r1500", "100=5000r2500", "123=500-R200" (explicit = or :)
      // - "312-5000-R200", "123 1000r500" (4+ digit straight amount before r/R)
      // - "123 500r200" (space + 2-3 digits directly attached to r/R without hyphen, distinct from "952 907-527-427-428-429-R200")
      const slash3DMatch =
        lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|-+|\s)\s*(\d+)\s*\/\s*(\d+)\s*$/) ||
        lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|-+|\s)\s*(\d+)\s*@\s*(\d+)\s*$/) ||
        lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+)\s*(\d+)\s*(?:-|\s)*\s*(?:[rR]|အာ)\s*(\d+)\s*$/) ||
        lineWithParenNormalized.match(/^(.+?)\s*(?:-+|\s)\s*(\d{4,})\s*(?:-|\s)*\s*(?:[rR]|အာ)\s*(\d+)\s*$/) ||
        lineWithParenNormalized.match(/^(.+?)\s+(\d{2,3})[rR](\d+)\s*$/) ||
        lineWithParenNormalized.match(/^(.+?)\s*(?:=+|:+|\s)\s*(\d+)\s*အာ\s*(\d+)\s*$/);
      if (slash3DMatch) {
        const numbersRaw = slash3DMatch[1].trim();
        const straightAmt = parseInt(slash3DMatch[2], 10);
        const rumbleAmt = parseInt(slash3DMatch[3], 10);

        if (!isNaN(straightAmt) && straightAmt > 0 && !isNaN(rumbleAmt) && rumbleAmt > 0) {
          const numTokens = numbersRaw.replace(/[=:\-,;*+\/.]/g, ' ').split(/\s+/).filter(Boolean);
          for (const tok of numTokens) {
            const cleanNum = tok.replace(/[^0-9]/g, '');
            if (cleanNum.length === 3) {
              // 1. Straight item (ဒဲ့)
              items.push({
                id: `item-${generateUUID()}`,
                number: cleanNum,
                amount: straightAmt,
                isRumble: false,
                betType: 'straight',
                originalInput: `${cleanNum} ဒဲ့ (${straightAmt})`
              });

              // 2. Remaining rumble items (ပတ်လည်ကျန်ဂဏန်းများသာ — ဂဏန်းတကွက် နှစ်ခါထပ်မယူပါ)
              const remainingPerms = getPermutations(cleanNum).filter(p => p !== cleanNum);
              if (remainingPerms.length > 0) {
                const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
                remainingPerms.forEach(p => {
                  items.push({
                    id: `item-${generateUUID()}`,
                    number: p,
                    amount: rumbleAmt,
                    isRumble: true,
                    betType: 'rumble',
                    groupId,
                    originalNumber: cleanNum,
                    originalAmount: rumbleAmt,
                    permutations: remainingPerms,
                    originalInput: `${cleanNum} အာ (${rumbleAmt})`
                  });
                });
              }
            } else {
              errors.push(`ဂဏန်း [${tok}] သည် ၃ လုံး (000-999) မဟုတ်ပါ`);
            }
          }
          continue;
        }
      }

      // Check for Rumble / R / ပတ် patterns (supports single "123 R 1000", "952 -R500", and multiple "952 907-527-427-428-429-R200")
      const hasStraightKeyword = /ဒဲ့|တဲ့|တည့်/i.test(lineWithParenNormalized);
      const isRumble = !hasStraightKeyword && /r|R|အာ|ပတ်လည်|ပတ်/i.test(lineWithParenNormalized);
      const cleanForTokens = lineWithParenNormalized
        .replace(/ဒဲ့|တဲ့|တည့်|r|R|အာ|ပတ်လည်|ပတ်/gi, ' ')
        .replace(/[=:\-_/,*+.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const parts = cleanForTokens.split(' ').filter(Boolean);

      if (parts.length >= 2) {
        const amountStr = parts[parts.length - 1];
        const amount = parseInt(amountStr, 10);

        if (isNaN(amount) || amount <= 0) {
          errors.push(`ပမာဏ မမှန်ကန်ပါ: "${line}"`);
          continue;
        }

        const numbersPart = parts.slice(0, parts.length - 1);
        for (const numToken of numbersPart) {
          const cleanNum = numToken.replace(/[^0-9]/g, '');
          if (cleanNum.length === 3) {
            if (isRumble) {
              const perms = getPermutations(cleanNum);
              const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
              perms.forEach(p => {
                items.push({
                  id: `item-${generateUUID()}`,
                  number: p,
                  amount: amount,
                  isRumble: true,
                  betType: 'rumble',
                  groupId,
                  originalNumber: cleanNum,
                  originalAmount: amount,
                  permutations: perms,
                  originalInput: `${cleanNum} R (${perms.length} ခွေ)`
                });
              });
            } else {
              items.push({
                id: `item-${generateUUID()}`,
                number: cleanNum,
                amount: amount,
                isRumble: false,
                betType: 'straight',
                originalInput: cleanNum
              });
            }
          } else {
            errors.push(`ဂဏန်း ၃ လုံး မပြည့်ပါ: "${numToken}" (မူရင်း: "${line}")`);
          }
        }
      } else if (parts.length === 1 && parts[0].length === 3) {
        // Single 3-digit number with fallback amount
        const singleAmt = fallbackAmount > 0 ? fallbackAmount : 1000;
        const cleanNum = parts[0];
        if (isRumble) {
          const perms = getPermutations(cleanNum);
          const groupId = `r3d-batch-${Date.now()}-${idCounter++}-${generateUUID()}`;
          perms.forEach(p => {
            items.push({
              id: `item-${generateUUID()}`,
              number: p,
              amount: singleAmt,
              isRumble: true,
              betType: 'rumble',
              groupId,
              originalNumber: cleanNum,
              originalAmount: singleAmt,
              permutations: perms,
              originalInput: `${cleanNum} R (${perms.length} ခွေ)`
            });
          });
        } else {
          items.push({
            id: `item-${generateUUID()}`,
            number: cleanNum,
            amount: singleAmt,
            isRumble: false,
            betType: 'straight',
            originalInput: cleanNum
          });
        }
      } else {
        errors.push(`ပုံစံ မမှန်ကန်ပါ: "${line}" (ဥပမာ: 123=1000 သို့မဟုတ် 123 456 R 500)`);
      }
    } catch {
      errors.push(`နားမလည်နိုင်သော စာသား: "${line}"`);
    }
  }

  return { items, errors };
}

/**
 * Converts Myanmar numeral characters (၀-၉) to English (0-9)
 */
export function convertMyanmarToEnglishDigits(str: string): string {
  const myanmarDigits = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];
  return str.replace(/[၀-၉]/g, (char) => {
    const idx = myanmarDigits.indexOf(char);
    return idx !== -1 ? String(idx) : char;
  });
}

/**
 * Calculate Winning Settlement for a Round
 */
export interface WinResult {
  voucherId: string;
  voucherNo: string;
  customerName: string;
  customerPhone?: string;
  betNumber: string;
  betAmount: number;
  winType: 'straight' | 'todd';
  multiplier: number;
  wonPayout: number;
  isPaid: boolean;
}

export function evaluateWinnings(
  vouchers: Voucher[],
  winningNumber: string,
  straightMultiplier: number,
  toddMultiplier: number
): {
  winners: WinResult[];
  totalPayout: number;
  winningBetsCount: number;
  toddWinningBetsCount: number;
} {
  const winners: WinResult[] = [];
  let totalPayout = 0;
  let winningBetsCount = 0;
  let toddWinningBetsCount = 0;

  const winNum = (winningNumber || '').trim().padStart(3, '0');
  if (!winNum || winNum.length !== 3 || !/^\d{3}$/.test(winningNumber.trim())) {
    return { winners, totalPayout, winningBetsCount, toddWinningBetsCount };
  }

  // All Todd/ပတ်လည် winning numbers (permutations + ±1 neighbors)
  const toddSet = new Set(getToddWinningNumbers(winNum));

  vouchers.forEach((v) => {
    if (v.status === 'cancelled' || (v as any).deletedAt) return;

    (v.items || []).forEach((item) => {
      const itemNum = String(item.number || '').trim().padStart(3, '0');
      const amt = Number(item.amount) || 0;
      if (amt <= 0) return;

      if (itemNum === winNum) {
        const payout = straightMultiplier > 0 ? calculatePayout(amt, straightMultiplier) : 0;
        if (payout > 0 || straightMultiplier > 0) {
          totalPayout += payout;
          winningBetsCount++;
          winners.push({
            voucherId: v.id,
            voucherNo: v.voucherNo,
            customerName: v.customerName,
            customerPhone: ((v) as { customerPhone?: string }).customerPhone,
            betNumber: itemNum,
            betAmount: amt,
            winType: 'straight',
            multiplier: straightMultiplier,
            wonPayout: payout,
            isPaid: v.isPaid
          });
        }
      } else if (toddMultiplier > 0 && toddSet.has(itemNum)) {
        const payout = calculatePayout(amt, toddMultiplier);
        totalPayout += payout;
        toddWinningBetsCount++;
        winners.push({
          voucherId: v.id,
          voucherNo: v.voucherNo,
          customerName: v.customerName,
          customerPhone: ((v) as { customerPhone?: string }).customerPhone,
          betNumber: itemNum,
          betAmount: amt,
          winType: 'todd',
          multiplier: toddMultiplier,
          wonPayout: payout,
          isPaid: v.isPaid
        });
      }
    });
  });

  return {
    winners,
    totalPayout,
    winningBetsCount,
    toddWinningBetsCount
  };
}

/**
 * Generate Comprehensive Excel Export
 */
export function exportLotteryDataToExcel(
  round: DrawRound,
  vouchers: Voucher[],
  forwardSlips: ForwardSlip[],
  aggregates: { [num: string]: { totalSold: number; forwarded: number; retained: number } },
  winningNumber?: string,
  multiplier: number = 600,
  toddMultiplier?: number
) {
  const wb = XLSX.utils.book_new();
  const effectiveToddMult = typeof toddMultiplier === 'number' ? toddMultiplier : (round.toddMultiplier ?? 0);

  // 0. Metadata Sheet (ပွဲစဉ်အချက်အလက်)
  const metaRows = [
    { 'Property': 'System', 'Value': 'ရွှေမင်္ဂလာ စာရင်းစီမံခန့်ခွဲမှုစနစ်' },
    { 'Property': 'RoundName', 'Value': round.name },
    { 'Property': 'DrawDate', 'Value': round.drawDate },
    { 'Property': 'ClosingTime', 'Value': round.closingTime ?? '' },
    { 'Property': 'WinningNumber', 'Value': winningNumber || round.winningNumber || '' },
    { 'Property': 'Multiplier', 'Value': multiplier },
    { 'Property': 'ToddMultiplier', 'Value': effectiveToddMult },
    { 'Property': 'CommissionRate', 'Value': round.commissionRate ?? '' },
    { 'Property': 'ExportTimestamp', 'Value': new Date().toISOString() }
  ];
  const wsMeta = XLSX.utils.json_to_sheet(metaRows);
  XLSX.utils.book_append_sheet(wb, wsMeta, 'ပွဲစဉ်အချက်အလက်');

  // 1. Master Ledger Sheet (000-999 and sold numbers)
  const masterData: any[] = [];
  let totalGross = 0;
  let totalFwd = 0;
  let totalNetRetained = 0;

  Object.entries(aggregates)
    .sort((a, b) => b[1].totalSold - a[1].totalSold)
    .forEach(([num, data]) => {
      if (data.totalSold > 0) {
        totalGross += data.totalSold;
        totalFwd += data.forwarded;
        totalNetRetained += data.retained;

        const estPayout = data.retained * multiplier;
        masterData.push({
          'ဂဏန်း (Number)': num,
          'စုစုပေါင်း ရောင်းရငွေ (Gross Sold)': data.totalSold,
          'အပေါ်လွှဲ/ဖြတ်တင်ငွေ (Forwarded)': data.forwarded,
          'လက်ကျန် ကိုယ်ပိုင်တာဝန် (Retained)': data.retained,
          'ပေါက်ပါက လျော်ကြေး (Est. Payout)': estPayout,
          'အခြေအနေ (Status)': num === winningNumber ? 'ပေါက်ဂဏန်း (WINNER)' : 'ရောင်းပြီး'
        });
      }
    });

  // Add summary row
  masterData.push({
    'ဂဏန်း (Number)': 'စုစုပေါင်း (TOTAL)',
    'စုစုပေါင်း ရောင်းရငွေ (Gross Sold)': totalGross,
    'အပေါ်လွှဲ/ဖြတ်တင်ငွေ (Forwarded)': totalFwd,
    'လက်ကျန် ကိုယ်ပိုင်တာဝန် (Retained)': totalNetRetained,
    'ပေါက်ပါက လျော်ကြေး (Est. Payout)': '-',
    'အခြေအနေ (Status)': '-'
  });

  const wsMaster = XLSX.utils.json_to_sheet(masterData);
  XLSX.utils.book_append_sheet(wb, wsMaster, 'အရောင်းစာရင်းချုပ်');

  // 2. Vouchers Sheet
  const storedSettings = loadStoredData<AppSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
  const defaultDownline3D = typeof storedSettings.defaultCustomerDiscount === 'number'
    ? storedSettings.defaultCustomerDiscount
    : 0;
  const globalRates3D = getCustomerCommissionRates('3d');
  const roundRates3D = getAllRoundCustomerCommissions();

  const getExportVoucherTotals = (v: Voucher) => {
    const itemsGross = Array.isArray(v.items) && v.items.length > 0
      ? v.items.reduce((s, it) => s + (Number(it.amount) || 0), 0)
      : (Number(v.subtotal) || 0);
    const gross = safeRound(itemsGross);
    const resolved = resolveCustomerCommissionRate({
      mode: '3d',
      roundKey: `3d-${v.roundId || round.id}`,
      customerName: v.customerName,
      defaultRate: defaultDownline3D,
      globalRates: globalRates3D,
      roundRates: roundRates3D
    });
    let discountAmount = 0;
    if (resolved.isExplicit) {
      discountAmount = resolved.rate > 0 ? safeRound((gross * resolved.rate) / 100) : 0;
    } else if (typeof v.discountPercent === 'number' && v.discountPercent > 0) {
      discountAmount =
        typeof v.discountAmount === 'number' && v.discountAmount > 0 && v.subtotal === gross
          ? safeRound(v.discountAmount)
          : safeRound((gross * v.discountPercent) / 100);
    } else if (typeof v.discountAmount === 'number' && v.discountAmount > 0) {
      discountAmount = safeRound(v.discountAmount);
    } else if (v.snapshotSource === 'created' && v.discountPercent === 0) {
      discountAmount = 0;
    } else {
      discountAmount = defaultDownline3D > 0 ? safeRound((gross * defaultDownline3D) / 100) : 0;
    }
    const netPayable = Math.max(0, safeRound(gross - discountAmount));
    return { gross, discountAmount, netPayable };
  };

  const voucherData: any[] = [];
  let resolvedNetSalesTotal = 0;
  vouchers
    .filter((v) => !v.deletedAt)
    .forEach((v) => {
      const numbersList = v.items.map(i => `${i.number}=${i.amount}`).join(', ');
      const statusText = v.status === 'cancelled'
        ? 'ပယ်ဖျက်ထားသည် (Cancelled)'
        : v.isPaid
        ? 'ပေးပြီး (Paid)'
        : 'မပေးရသေး (Unpaid)';
      const totals = getExportVoucherTotals(v);
      if (v.status !== 'cancelled') {
        resolvedNetSalesTotal = safeRound(resolvedNetSalesTotal + totals.netPayable);
      }

      voucherData.push({
        'ဘောင်ချာအမှတ် (Voucher No)': v.voucherNo,
        'ဝယ်သူအမည် (Customer)': v.customerName,
        'ဖုန်းနံပါတ် (Phone)': ((v) as { customerPhone?: string }).customerPhone || '-',
        'ထိုးဂဏန်းများ (Bets)': numbersList,
        'စုစုပေါင်း ထိုးကြေး (Total Stake)': totals.gross,
        'ကော်မရှင်/လျှော့ငွေ (Commission)': totals.discountAmount,
        'အသားတင်ကျသင့်ငွေ (Net Amount)': totals.netPayable,
        'ရက်စွဲ/အချိန် (Date)': new Date(v.createdAt).toLocaleString('en-GB'),
        'အခြေအနေ (Status)': statusText
      });
    });
  const wsVouchers = XLSX.utils.json_to_sheet(voucherData);
  XLSX.utils.book_append_sheet(wb, wsVouchers, 'ဘောင်ချာများ');

  // 3. Winning Settlement Sheet if winning number exists
  if (winningNumber) {
    const winEval = evaluateWinnings(vouchers, winningNumber, multiplier, effectiveToddMult);
    const winData: any[] = [];
    winEval.winners.forEach(w => {
      winData.push({
        'ဘောင်ချာအမှတ် (Voucher)': w.voucherNo,
        'ဝယ်သူအမည် (Customer)': w.customerName,
        'ပေါက်ဂဏန်း (Won Number)': w.betNumber,
        'ထိုးကြေးငွေ (Bet Amount)': w.betAmount,
        'အဆ (Multiplier)': `${w.multiplier}x`,
        'လျော်ကြေးငွေ (Won Payout)': w.wonPayout,
        'အမျိုးအစား (Win Type)': w.winType === 'straight' ? 'တည့်ပေါက် (Straight)' : 'ပတ်လည် (Todd)',
        'ရှင်းပြီး/မပြီး (Claim Status)': w.isPaid ? 'ငွေရှင်းပြီး' : 'မရှင်းရသေး'
      });
    });

    const netSales = resolvedNetSalesTotal;
    const netProfit = safeRound(netSales - winEval.totalPayout);

    winData.push({
      'ဘောင်ချာအမှတ် (Voucher)': 'အကျဉ်းချုပ် (SUMMARY)',
      'ဝယ်သူအမည် (Customer)': `စုစုပေါင်း ရောင်းရငွေ: ${netSales}`,
      'ပေါက်ဂဏန်း (Won Number)': `စုစုပေါင်း လျော်ကြေး: ${winEval.totalPayout}`,
      'ထိုးကြေးငွေ (Bet Amount)': '-',
      'အဆ (Multiplier)': '-',
      'လျော်ကြေးငွေ (Won Payout)': `အသားတင် ${netProfit >= 0 ? 'အမြတ်' : 'အရှုံး'}: ${Math.abs(netProfit)}`,
      'အမျိုးအစား (Win Type)': '-',
      'ရှင်းပြီး/မပြီး (Claim Status)': '-'
    });

    const wsWinning = XLSX.utils.json_to_sheet(winData);
    XLSX.utils.book_append_sheet(wb, wsWinning, 'ပေါက်ဂဏန်းနှင့် လျော်ကြေး');
  }

  // 4. Forwarded Slips Sheet
  if (forwardSlips.length > 0) {
    const fwdData: any[] = [];
    forwardSlips.forEach(f => {
      f.items.forEach(item => {
        fwdData.push({
          'လွှဲတင်စလစ် (Slip No)': f.slipNo,
          'အဓိကဒိုင်ကြီးအမည် (Master Agent)': f.masterAgentName,
          'ဂဏန်း (Number)': item.number,
          'ပမာဏ (Amount)': item.amount,
          'ကော်မရှင်နှုန်း (Commission %)': `${f.commissionRate}%`,
          'ရရှိသောကော်မရှင် (Comm. Earned)': f.commissionAmount,
          'ပေးချေငွေ (Net Paid)': f.netPaid,
          'ရက်စွဲ (Date)': new Date(f.createdAt).toLocaleString('en-GB')
        });
      });
    });
    const wsForward = XLSX.utils.json_to_sheet(fwdData);
    XLSX.utils.book_append_sheet(wb, wsForward, 'အပေါ်လွှဲတင်စာရင်း');
  }

  // Export the workbook
  const fileName = `Osi_Ledger_${round.name.replace(/[^a-zA-Z0-9]/g, '_')}_${getLocalDateString()}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * Parse exported 3D Excel round report to restore round and vouchers
 */
export async function parseExcelToRoundData3D(file: File): Promise<{
  roundName: string;
  winningNumber?: string;
  multiplier: number;
  toddMultiplier: number;
  commissionRate: number;
  drawDate: string;
  closingTime: string;
  vouchers: Voucher[];
} | null> {
  try {
    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: 'array' });
    
    const sheetName = workbook.SheetNames.find(n => n.includes('ဘောင်ချာ') || n.includes('Voucher')) || workbook.SheetNames[1] || workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return null;

    const rows: any[] = XLSX.utils.sheet_to_json(sheet);
    if (!rows || rows.length === 0) return null;

    let roundName = file.name.replace(/\.[^/.]+$/, '').replace(/(?:3D|Osi)_Ledger_/g, '').replace(/_/g, ' ');
    let winningNumber: string | undefined = undefined;
    let multiplier = 600;
    let toddMultiplier = 100;
    let commissionRate = 10;
    let drawDate = getLocalDateString();
    let closingTime = '15:30';

    const metaSheetName = workbook.SheetNames.find(n => n.includes('ပွဲစဉ်အချက်အလက်') || n.includes('Metadata'));
    if (metaSheetName) {
      const metaRows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[metaSheetName]);
      const metaMap: Record<string, string> = {};
      metaRows.forEach(r => {
        const k = String(r['Property'] || r['Key'] || '').trim();
        const v = String(r['Value'] || '').trim();
        if (k && v) metaMap[k] = v;
      });
      if (metaMap['RoundName']) roundName = metaMap['RoundName'];
      if (metaMap['DrawDate']) drawDate = metaMap['DrawDate'];
      if (metaMap['ClosingTime']) closingTime = metaMap['ClosingTime'];
      if (metaMap['WinningNumber'] && /^\d{3}$/.test(metaMap['WinningNumber'])) winningNumber = metaMap['WinningNumber'];
      if (metaMap['Multiplier']) {
        multiplier = parseInt(metaMap['Multiplier'], 10);
        if (Number.isNaN(multiplier)) throw new Error('Multiplier မမှန်ကန်ပါ (Excel)');
      }
      if (metaMap['ToddMultiplier']) {
        toddMultiplier = parseInt(metaMap['ToddMultiplier'], 10);
        if (Number.isNaN(toddMultiplier)) throw new Error('ToddMultiplier မမှန်ကန်ပါ (Excel)');
      }
      if (metaMap['CommissionRate']) {
        commissionRate = parseFloat(metaMap['CommissionRate']);
        if (Number.isNaN(commissionRate)) throw new Error('CommissionRate မမှန်ကန်ပါ (Excel)');
      }
    } else {
      const winSheetName = workbook.SheetNames.find(n => n.includes('ပေါက်') || n.includes('Winner'));
      if (winSheetName) {
        const winRows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[winSheetName]);
        for (const r of winRows) {
          const num = String(r['ပေါက်ဂဏန်း (Won Number)'] || '').trim();
          if (/^\d{3}$/.test(num)) {
            winningNumber = num;
            break;
          }
        }
      }
    }

    const vouchers: Voucher[] = [];
    let idCounter = 1;

    for (const r of rows) {
      const voucherNo = String(r['ဘောင်ချာအမှတ် (Voucher No)'] || `V-${Date.now()}-${idCounter}`);
      const customerName = String(r['ဝယ်သူအမည် (Customer)'] || 'အမည်မသိ');
      const phone = String(r['ဖုန်းနံပါတ် (Phone)'] || '');
      const betsStr = String(r['ထိုးဂဏန်းများ (Bets)'] || '');
      const subtotal = parseFloat(String(r['စုစုပေါင်း ထိုးကြေး (Total Stake)'] || '0').replace(/[^0-9.]/g, '')) || 0;
      const discount = parseFloat(String(r['ကော်မရှင်/လျှော့ငွေ (Commission)'] || '0').replace(/[^0-9.]/g, '')) || 0;
      const net = parseFloat(String(r['အသားတင်ကျသင့်ငွေ (Net Amount)'] || subtotal - discount).replace(/[^0-9.]/g, '')) || subtotal;
      const statusStr = String(r['အခြေအနေ (Status)'] || '');
      const isCancelled = statusStr.includes('ပယ်ဖျက်') || statusStr.includes('Cancelled');
      const isPaid = statusStr.includes('ပေးပြီး') || statusStr.includes('Paid');

      const parsed = parseQuickBetText(betsStr);
      const items = parsed.items.length > 0 ? parsed.items.map(i => ({
        ...i,
        betType: (i.betType || 'straight') as 'straight' | 'rumble'
      })) : [
        {
          id: `item-imp-${idCounter}`,
          number: '000',
          amount: subtotal || 1000,
          isRumble: false,
          betType: 'straight' as const,
          originalInput: betsStr || '000'
        }
      ];

      vouchers.push({
        id: `voucher-imp-${Date.now()}-${idCounter++}`,
        roundId: '',
        voucherNo,
        customerName,
        items,
        subtotal: subtotal || items.reduce((s, i) => s + i.amount, 0),
        discountPercent: commissionRate,
        discountAmount: discount,
        netPayable: net,
        status: isCancelled ? 'cancelled' : winningNumber ? 'settled' : 'active',
        createdAt: new Date().toISOString(),
        isPaid
      });
    }

    return {
      roundName,
      winningNumber,
      multiplier,
      toddMultiplier,
      commissionRate,
      drawDate,
      closingTime,
      vouchers
    };
  } catch (err) {
    console.error('Failed to parse 3D Excel round:', err);
    return null;
  }
}


/**
 * Amount the forward master reimburses for the winners of this round.
 * Forwards are recorded per number: for each winning bet number K the forwarded
 * share is (forwardedAmount(K) / totalSold(K)) of that number's winning payout.
 * Covers straight winners and Todd (rumble) winners alike.
 */
export function masterShareOf3D(
  winners: Array<{ betNumber: string; wonPayout: number }>,
  aggregates: { [num: string]: { totalSold: number; forwardedAmount: number } | undefined }
): number {
  const byNumber: { [num: string]: number } = {};
  winners.forEach(w => { byNumber[w.betNumber] = (byNumber[w.betNumber] || 0) + w.wonPayout; });
  let master = 0;
  Object.keys(byNumber).forEach(k => {
    const agg = aggregates[k];
    if (!agg || agg.totalSold <= 0 || agg.forwardedAmount <= 0) return;
    const share = Math.min(1, agg.forwardedAmount / agg.totalSold);
    master += byNumber[k] * share;
  });
  return safeRound(master);
}

/**
 * Calculates Master Bookie Payout (အထက်ဒိုင်ရဲ့ပေါက်ကြေး) strictly from
 * confirmed/submitted forward slips (ForwardSlip[]).
 * Never infers payouts from customer vouchers or aggregates, and only treats
 * forwarded items as Todd wins when explicitly marked betType === 'rumble'.
 */
export function calculate3DForwardMasterPayout(
  forwardSlips: ForwardSlip[],
  winningNumber: string,
  straightMultiplier: number,
  toddMultiplier: number
): number {
  if (!winningNumber) return 0;
  const winNum = winningNumber.trim().padStart(3, '0');
  if (winNum.length !== 3) return 0;

  const toddSet = new Set(getToddWinningNumbers(winNum));
  let totalMasterPayout = 0;

  forwardSlips.forEach((f) => {
    if ((f as any).deletedAt) return;

    (f.items || []).forEach((it) => {
      const num = String(it.number || '').trim().padStart(3, '0');
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;

      if (num === winNum) {
        if (straightMultiplier > 0) {
          totalMasterPayout += calculatePayout(amt, straightMultiplier);
        }
      } else if (toddMultiplier > 0 && toddSet.has(num)) {
        totalMasterPayout += calculatePayout(amt, toddMultiplier);
      }
    });
  });

  return safeRound(totalMasterPayout);
}
