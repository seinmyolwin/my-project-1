import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  TwoDDrawRound,
  TwoDVoucher,
  TwoDVoucherItem,
  TwoDForwardSlip,
  TwoDAppSettings,
  NumberLimit,
  BlockedNumbers,
  TwoDNumberAggregate,
  TwoDRoundSummary,
  LowStockAlert,
  BlockedBetRecord,
  BlockedBetSource,
  BlockedBetStatus
} from '../types';
import {
  DEFAULT_2D_SETTINGS,
  INITIAL_2D_ROUNDS,
  INITIAL_2D_LIMITS,
  INITIAL_2D_BLOCKED,
  INITIAL_2D_VOUCHERS,
  INITIAL_2D_FORWARD_SLIPS,
  STORAGE_KEYS,
  loadStoredData,
  saveStoredData,
  saveMultipleAtomic
} from '../utils/storage';
import { evaluateTwoDWinnings, exportTwoDLotteryToExcel, is2DRoundClosed, normalizeTwoDMultiplier } from '../utils/twoDLotteryUtils';
import { generateUpToDate2DRounds } from '../utils/thaiLotteryApi';
import { generateSubmissionFingerprint, isDuplicateSubmission } from '../utils/transactionUtils';
import { getLocalDateString, safeRound, toLocalDateKey } from '../utils/moneyUtils';
import {
  getUplineCommissionRates,
  getAllRoundUplineCommissions,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions,
  resolveCustomerCommissionRate,
  resolveUplineCommissionRate,
  pruneRoundCommissionKeys,
  COMMISSION_UPDATED_EVENT
} from '../utils/commissionUtils';
import { calculateTwoDSingleRoundStatement, getVoucherGrossTurnover } from '../utils/statementUtils';
import { TELEGRAM_STORAGE_KEYS } from '../utils/backupUtils';
import { merge2DVouchersNoDuplicates } from '../utils/deduplicationUtils';
import { clearRawClipsByCategory } from '../utils/rawClipsUtils';
import { updateTelegramOrderOnServer } from '../utils/telegramIntegration';
import { triggerRibbonsCelebration } from '../utils/audioUtils';
import { generateUUID } from '../utils/restorePoints';
import { getDeviceShortCode } from '../utils/deviceId';
import { createTombstone } from '../utils/tombstoneUtils';
import { assertDateOpen, dateOfRound } from '../utils/periodGuard';
import { delete2DVouchersAndForwardsBatch } from '../utils/orphanCleanupUtils';
import { sort2DRoundsCanonical } from '../utils/roundSortUtils';
import {
  reconcileForwardedBlockedBets,
  revertBlockedBetsOnForwardSlipDelete,
  restoreBlockedBetsAndReconcileVouchers,
  ReconcileBlockedDraftItem
} from '../utils/blockedBetReconciliation';

interface TwoDLotteryContextType {
  settings: TwoDAppSettings;
  updateSettings: (newSettings: Partial<TwoDAppSettings>) => void;
  rounds: TwoDDrawRound[];
  activeRoundId: string;
  activeRound: TwoDDrawRound | undefined;
  setActiveRoundId: (id: string) => void;
  createRound: (round: Omit<TwoDDrawRound, 'id'>) => TwoDDrawRound;
  updateRound: (roundId: string, data: Partial<TwoDDrawRound>) => void;
  deleteRound: (roundId: string) => void;
  syncLiveRounds: () => Promise<void>;

  vouchers: TwoDVoucher[];
  activeRoundVouchers: TwoDVoucher[];
  addVoucher: (voucher: Omit<TwoDVoucher, 'id' | 'voucherNo' | 'createdAt'>) => TwoDVoucher;
  createVoucher: (
    items: TwoDVoucherItem[],
    customerName?: string,
    customerPhone?: string,
    discountPercent?: number,
    notes?: string
  ) => TwoDVoucher;
  updateVoucher: (id: string, data: Partial<TwoDVoucher>) => void;
  deleteVoucher: (id: string, reason?: string) => void;
  deleteVouchersBatch: (ids: string[], reason?: string, forwardIds?: string[]) => number;
  deleteAllOrphaned: (reason?: string) => { deletedVouchers: number; deletedForwards: number; deletedClips: number };

  forwardSlips: TwoDForwardSlip[];
  activeRoundForwardSlips: TwoDForwardSlip[];
  addForwardSlip: (
    slip: Omit<TwoDForwardSlip, 'id' | 'slipNo' | 'createdAt'>,
    options?: { reconcileBlockedBets?: boolean; draftItems?: ReconcileBlockedDraftItem[] }
  ) => TwoDForwardSlip & { reconciledBlockedVouchersCount?: number; reconciledBlockedAmount?: number };
  deleteForwardSlip: (id: string, reason?: string) => void;

  limits: NumberLimit;
  blockedNumbers: BlockedNumbers;
  setNumberLimit: (number: string, limit: number) => void;
  setBatchLimits: (numbers: string[], limit: number) => void;
  removeNumberLimit: (number: string) => void;
  toggleBlockNumber: (number: string) => void;
  setBlockNumber: (number: string, blocked: boolean) => void;
  setBatchBlocked: (numbers: string[], blocked: boolean) => void;
  isNumberBlocked: (number: string) => boolean;
  getNumberLimit: (number: string) => number;

  blockedBetLogs: BlockedBetRecord[];
  activeRoundBlockedBets: BlockedBetRecord[];
  recordBlockedBets: (
    entries: Array<{
      number: string;
      amount: number;
      betType?: string;
      customerName?: string;
      source?: BlockedBetSource;
      originalInput?: string;
    }>,
    roundIdOverride?: string
  ) => void;
  markBlockedBetsForwarded: (opts: {
    ids?: string[];
    numbers?: string[];
    roundId?: string;
    slipId?: string;
    slipNo?: string;
    masterAgentName?: string;
  }) => void;
  dismissBlockedBets: (opts: { ids?: string[]; numbers?: string[]; roundId?: string }) => void;
  restoreBlockedBetsToPending: (ids: string[]) => void;
  deleteBlockedBetLogs: (ids: string[]) => void;
  clearRoundBlockedBets: (roundId?: string, statusFilter?: BlockedBetStatus) => void;

  aggregates: { [num: string]: TwoDNumberAggregate };
  hotNumbers: TwoDNumberAggregate[];
  lowStockAlerts: LowStockAlert[];
  roundSummary: TwoDRoundSummary;

  settleWinningNumber: (winningNumber: string, multiplier?: number) => void;
  clearWinningSettlement: (targetRoundId?: string) => void;
  exportToExcel: (overrideRound?: TwoDDrawRound | any, overrideVouchers?: TwoDVoucher[], overrideSummary?: TwoDRoundSummary) => void;
  resetToSampleData: () => void;
  clearAllData: () => void;
  exportJSONBackup: () => string;
  importJSONBackup: (jsonString: string) => boolean;
  importRoundWithVouchers: (round: Omit<TwoDDrawRound, 'id'>, vouchers: TwoDVoucher[]) => void;
}

const TwoDLotteryContext = createContext<TwoDLotteryContextType | undefined>(undefined);

export const TwoDLotteryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Core State with LocalStorage Persistence (Strictly 2D Keys)
  const [settings, setSettingsState] = useState<TwoDAppSettings>(() => {
    const loaded = loadStoredData(STORAGE_KEYS.SETTINGS_2D, DEFAULT_2D_SETTINGS);
    let mult = normalizeTwoDMultiplier(loaded.defaultMultiplier);
    return {
      ...loaded,
      defaultMultiplier: mult
    };
  });

  const [deletedRoundIds, setDeletedRoundIds] = useState<string[]>(() => {
    return loadStoredData<string[]>('2d_ledger_deleted_rounds_v1', []);
  });

  const [rawRounds, setRounds] = useState<TwoDDrawRound[]>(() => {
    const stored = loadStoredData<TwoDDrawRound[]>(STORAGE_KEYS.ROUNDS_2D, []);
    const upToDate = generateUpToDate2DRounds(settings.defaultMultiplier, settings.defaultCommissionRate);
    const deleted = loadStoredData<string[]>('2d_ledger_deleted_rounds_v1', []);
    const deletedSet = new Set(deleted);
    const todayStr = getLocalDateString();

    const storedMap = new Map<string, TwoDDrawRound>();
    stored.forEach(r => {
      if (!deletedSet.has(r.id)) {
        if (r.status === 'settled' || r.status === 'closed' || (r.multiplier && r.multiplier > 0)) {
          storedMap.set(r.id, r);
        } else {
          const mult = normalizeTwoDMultiplier(r.multiplier || settings.defaultMultiplier);
          storedMap.set(r.id, { ...r, multiplier: mult });
        }
      }
    });

    upToDate.forEach(r => {
      if (!storedMap.has(r.id) && !deletedSet.has(r.id)) {
        storedMap.set(r.id, r);
      }
    });

    return Array.from(storedMap.values());
  });
  // Consumers never see tombstoned rounds; keep canonical sort (open/reopened first, then closed/settled latest-first).
  const rounds = useMemo(() => sort2DRoundsCanonical(rawRounds.filter(r => !(r as any).deletedAt)), [rawRounds]);

  // Keep today's rounds available without force-closing past open rounds
  useEffect(() => {
    let lastDateStr = getLocalDateString();

    const checkAndSyncRounds = () => {
      const todayStr = getLocalDateString();
      const now = new Date();
      const currentHours = now.getHours();
      const currentMinutes = now.getMinutes();
      const currentTimeStr = `${String(currentHours).padStart(2, '0')}:${String(currentMinutes).padStart(2, '0')}`;

      setRounds(prev => {
        const upToDate = generateUpToDate2DRounds(settings.defaultMultiplier, settings.defaultCommissionRate);
        const map = new Map<string, TwoDDrawRound>();
        let changed = false;

        const deleted = loadStoredData<string[]>('2d_ledger_deleted_rounds_v1', []);
        const deletedSet = new Set(deleted);

        prev.forEach(r => {
          if (!deletedSet.has(r.id)) {
            if (r.status === 'settled' || r.status === 'closed' || !!r.winningNumber || r.reopenedForEdit) {
              map.set(r.id, r);
            } else if (r.drawDate < todayStr && r.status === 'open') {
              map.set(r.id, { ...r, status: 'closed' });
              changed = true;
            } else if (r.drawDate === todayStr && r.status === 'open' && r.closingTime && currentTimeStr >= r.closingTime) {
              map.set(r.id, { ...r, status: 'closed' });
              changed = true;
            } else {
              map.set(r.id, r);
            }
          } else {
            changed = true;
          }
        });

        upToDate.forEach(r => {
          if (!map.has(r.id) && !deletedSet.has(r.id)) {
            if (r.drawDate < todayStr && r.status === 'open') {
              map.set(r.id, { ...r, status: 'closed' });
            } else if (r.drawDate === todayStr && r.status === 'open' && r.closingTime && currentTimeStr >= r.closingTime) {
              map.set(r.id, { ...r, status: 'closed' });
            } else {
              map.set(r.id, r);
            }
            changed = true;
          }
        });

        return changed ? Array.from(map.values()) : prev;
      });
      lastDateStr = todayStr;
    };

    // Run on mount
    checkAndSyncRounds();

    // Run every minute (60,000 ms)
    const intervalId = setInterval(checkAndSyncRounds, 60000);

    // Run on visibility change
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndSyncRounds();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [settings.defaultMultiplier, settings.defaultCommissionRate]);

  const [activeRoundId, setActiveRoundIdState] = useState<string>(() => {
    const saved = loadStoredData<string>(STORAGE_KEYS.ACTIVE_ROUND_ID_2D, '');
    const todayStr = getLocalDateString();

    if (saved) {
      const savedRound = rounds.find((r) => r.id === saved);
      if (savedRound && (savedRound.reopenedForEdit || savedRound.drawDate === todayStr)) {
        return saved;
      }
    }

    const reopenedOpen = rounds.find((r) => r.status === 'open' && r.reopenedForEdit);
    if (reopenedOpen) return reopenedOpen.id;

    // Priority: ယနေ့ရက်ရဲ့ open round ကိုသာ ဦးစားပေးပါ
    const todayOpen = rounds.find(
      (r) => r.drawDate === todayStr && r.status === 'open'
    );
    if (todayOpen) return todayOpen.id;

    // Today's round even if closed
    const todayAny = rounds.find((r) => r.drawDate === todayStr);
    if (todayAny) return todayAny.id;

    // Any open round
    const anyOpen = rounds.find((r) => r.status === 'open');
    if (anyOpen) return anyOpen.id;

    return rounds[0]?.id || '';
  });

  const [rawVouchers, setVouchers] = useState<TwoDVoucher[]>(() => {
    const loaded = loadStoredData<TwoDVoucher[]>(STORAGE_KEYS.VOUCHERS_2D, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const vouchers = useMemo(() => rawVouchers.filter(v => !(v as any).deletedAt && v.status !== 'cancelled'), [rawVouchers]);

  const [rawForwardSlips, setForwardSlips] = useState<TwoDForwardSlip[]>(() => {
    const loaded = loadStoredData<TwoDForwardSlip[]>(STORAGE_KEYS.FORWARD_SLIPS_2D, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const forwardSlips = useMemo(() => rawForwardSlips.filter(f => !(f as any).deletedAt), [rawForwardSlips]);

  const [limits, setLimits] = useState<NumberLimit>(() =>
    loadStoredData(STORAGE_KEYS.LIMITS_2D, INITIAL_2D_LIMITS)
  );

  const [blockedNumbers, setBlockedNumbers] = useState<BlockedNumbers>(() =>
    loadStoredData(STORAGE_KEYS.BLOCKED_2D, INITIAL_2D_BLOCKED)
  );

  const [blockedBetLogs, setBlockedBetLogs] = useState<BlockedBetRecord[]>(() => {
    const loaded = loadStoredData<BlockedBetRecord[]>(STORAGE_KEYS.BLOCKED_BETS_2D, []);
    return Array.isArray(loaded) ? loaded : [];
  });

  // Sync to localStorage ONLY after initial mount (prevents clobbering _backup on startup)
  const mountedSettingsRef = useRef(false);
  useEffect(() => {
    if (!mountedSettingsRef.current) {
      mountedSettingsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.SETTINGS_2D, settings);
  }, [settings]);

  const mountedRoundsRef = useRef(false);
  useEffect(() => {
    if (!mountedRoundsRef.current) {
      mountedRoundsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.ROUNDS_2D, rawRounds);
  }, [rawRounds]);

  const mountedActiveIdRef = useRef(false);
  useEffect(() => {
    if (!mountedActiveIdRef.current) {
      mountedActiveIdRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.ACTIVE_ROUND_ID_2D, activeRoundId);
  }, [activeRoundId]);

  const mountedVouchersRef = useRef(false);
  useEffect(() => {
    if (!mountedVouchersRef.current) {
      mountedVouchersRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.VOUCHERS_2D, rawVouchers);
  }, [rawVouchers]);

  const mountedForwardsRef = useRef(false);
  useEffect(() => {
    if (!mountedForwardsRef.current) {
      mountedForwardsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.FORWARD_SLIPS_2D, rawForwardSlips);
  }, [rawForwardSlips]);

  const mountedLimitsRef = useRef(false);
  useEffect(() => {
    if (!mountedLimitsRef.current) {
      mountedLimitsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.LIMITS_2D, limits);
  }, [limits]);

  const mountedBlockedRef = useRef(false);
  useEffect(() => {
    if (!mountedBlockedRef.current) {
      mountedBlockedRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.BLOCKED_2D, blockedNumbers);
  }, [blockedNumbers]);

  const mountedBlockedBetsRef = useRef(false);
  useEffect(() => {
    if (!mountedBlockedBetsRef.current) {
      mountedBlockedBetsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.BLOCKED_BETS_2D, blockedBetLogs);
  }, [blockedBetLogs]);

  // All non-deleted rounds are visible regardless of drawDate (never hide historical rounds)
  const visibleRounds = rounds;

  const activeRound = useMemo(() => {
    return visibleRounds.find(r => r.id === activeRoundId) || visibleRounds[0];
  }, [visibleRounds, activeRoundId]);

  // Keep activeRoundId state in sync with activeRound?.id
  useEffect(() => {
    if (activeRound?.id && activeRound.id !== activeRoundId) {
      setActiveRoundIdState(activeRound.id);
    }
  }, [activeRound?.id, activeRoundId]);

  const activeRoundVouchers = useMemo(() => {
    const curRoundId = activeRound?.id || activeRoundId;
    return vouchers.filter(v =>
      (v.roundId === curRoundId || (v.roundId === activeRoundId && activeRoundId)) &&
      v.status !== 'cancelled' &&
      !v.deletedAt
    );
  }, [vouchers, activeRound?.id, activeRoundId]);

  const activeRoundForwardSlips = useMemo(() => {
    const curRoundId = activeRound?.id || activeRoundId;
    return forwardSlips.filter(f =>
      f.roundId === curRoundId || (f.roundId === activeRoundId && activeRoundId)
    );
  }, [forwardSlips, activeRound?.id, activeRoundId]);

  const activeRoundBlockedBets = useMemo(() => {
    const curRoundId = activeRound?.id || activeRoundId;
    return blockedBetLogs.filter(b =>
      b.roundId === curRoundId || (b.roundId === activeRoundId && activeRoundId)
    );
  }, [blockedBetLogs, activeRound?.id, activeRoundId]);

  const recordBlockedBets = useCallback((
    entries: Array<{
      number: string;
      amount: number;
      betType?: string;
      customerName?: string;
      source?: BlockedBetSource;
      originalInput?: string;
    }>,
    roundIdOverride?: string
  ) => {
    const targetRoundId = roundIdOverride || activeRound?.id || activeRoundId;
    if (!targetRoundId || !Array.isArray(entries) || entries.length === 0) return;
    const nowIso = new Date().toISOString();
    const validRecords: BlockedBetRecord[] = [];
    for (const entry of entries) {
      const cleanNum = String(entry.number || '').trim().padStart(2, '0');
      const amt = Number(entry.amount) || 0;
      if (!cleanNum || amt <= 0) continue;
      validRecords.push({
        id: generateUUID(),
        roundId: targetRoundId,
        number: cleanNum,
        amount: amt,
        betType: entry.betType,
        customerName: entry.customerName?.trim() || undefined,
        source: entry.source || 'other',
        originalInput: entry.originalInput,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso
      });
    }
    if (validRecords.length === 0) return;
    setBlockedBetLogs(prev => [...validRecords, ...prev]);
  }, [activeRound?.id, activeRoundId]);

  const markBlockedBetsForwarded = useCallback((opts: {
    ids?: string[];
    numbers?: string[];
    roundId?: string;
    slipId?: string;
    slipNo?: string;
    masterAgentName?: string;
  }) => {
    const targetRoundId = opts.roundId || activeRound?.id || activeRoundId;
    const idSet = opts.ids ? new Set(opts.ids) : null;
    const numSet = opts.numbers ? new Set(opts.numbers.map(n => String(n).trim().padStart(2, '0'))) : null;
    if (!idSet && !numSet) return;
    const nowIso = new Date().toISOString();
    setBlockedBetLogs(prev => prev.map(b => {
      if (b.status !== 'pending') return b;
      if (targetRoundId && b.roundId !== targetRoundId) return b;
      const matchesId = idSet ? idSet.has(b.id) : false;
      const matchesNum = numSet ? numSet.has(String(b.number).trim().padStart(2, '0')) : false;
      if (!matchesId && !matchesNum) return b;
      return {
        ...b,
        status: 'forwarded',
        forwardedAmount: b.amount,
        forwardedSlipId: opts.slipId,
        forwardedSlipNo: opts.slipNo,
        forwardedTo: opts.masterAgentName,
        updatedAt: nowIso
      };
    }));
  }, [activeRound?.id, activeRoundId]);

  const dismissBlockedBets = useCallback((opts: { ids?: string[]; numbers?: string[]; roundId?: string }) => {
    const targetRoundId = opts.roundId || activeRound?.id || activeRoundId;
    const idSet = opts.ids ? new Set(opts.ids) : null;
    const numSet = opts.numbers ? new Set(opts.numbers.map(n => String(n).trim().padStart(2, '0'))) : null;
    if (!idSet && !numSet) return;
    const nowIso = new Date().toISOString();
    setBlockedBetLogs(prev => prev.map(b => {
      if (b.status !== 'pending') return b;
      if (targetRoundId && b.roundId !== targetRoundId) return b;
      const matchesId = idSet ? idSet.has(b.id) : false;
      const matchesNum = numSet ? numSet.has(String(b.number).trim().padStart(2, '0')) : false;
      if (!matchesId && !matchesNum) return b;
      return {
        ...b,
        status: 'dismissed',
        updatedAt: nowIso
      };
    }));
  }, [activeRound?.id, activeRoundId]);

  const restoreBlockedBetsToPending = useCallback((ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    const affectedForwarded = blockedBetLogs.filter((b) => idSet.has(b.id) && b.status === 'forwarded' && b.linkedVoucherId);
    if (affectedForwarded.length > 0) {
      const uniqueRounds = Array.from(new Set(affectedForwarded.map((b) => b.roundId)));
      uniqueRounds.forEach((rId) => {
        assertDateOpen('2D', dateOfRound('2D', rId), 'ပိတ်ဂဏန်း ပြန်ယူခြင်း');
      });
    }
    const nowIso = new Date().toISOString();
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const reconciled = restoreBlockedBetsAndReconcileVouchers<TwoDVoucher>({
      mode: '2d',
      ids,
      blockedBetLogs,
      vouchers: rawVouchers,
      defaultCustomerDiscount: defaultRate,
      nowIso
    });
    if (reconciled.vouchersModified) {
      const saved = saveMultipleAtomic({
        [STORAGE_KEYS.BLOCKED_BETS_2D]: reconciled.updatedBlockedBetLogs,
        [STORAGE_KEYS.VOUCHERS_2D]: reconciled.updatedVouchers
      });
      if (!saved) {
        throw new Error('ဇီးကွက် ပိတ်ဂဏန်း ပြန်ယူမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
      }
      setVouchers(reconciled.updatedVouchers);
    }
    setBlockedBetLogs(reconciled.updatedBlockedBetLogs);
  }, [blockedBetLogs, rawVouchers, settings.defaultCustomerDiscount]);

  const deleteBlockedBetLogs = useCallback((ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    setBlockedBetLogs(prev => prev.filter(b => !idSet.has(b.id)));
  }, []);

  const clearRoundBlockedBets = useCallback((roundId?: string, statusFilter?: BlockedBetStatus) => {
    const targetRoundId = roundId || activeRound?.id || activeRoundId;
    setBlockedBetLogs(prev => prev.filter(b => {
      if (b.roundId !== targetRoundId) return true;
      if (statusFilter && b.status !== statusFilter) return true;
      return false;
    }));
  }, [activeRound?.id, activeRoundId]);

  const updateSettings = useCallback((newSettings: Partial<TwoDAppSettings>) => {
    setSettingsState(prev => ({ ...prev, ...newSettings }));
    // Synchronize multiplier and commission into open rounds so calculations immediately reflect Settings
    setRounds(prev => prev.map(r => {
      if (r.status === 'open') {
        return {
          ...r,
          multiplier: typeof newSettings.defaultMultiplier === 'number' && newSettings.defaultMultiplier > 0
            ? newSettings.defaultMultiplier
            : r.multiplier,
          commissionRate: typeof newSettings.defaultCommissionRate === 'number'
            ? newSettings.defaultCommissionRate
            : r.commissionRate
        };
      }
      return r;
    }));
  }, []);

  const setActiveRoundId = useCallback((id: string) => {
    setActiveRoundIdState(id);
  }, []);

  const createRound = useCallback((roundData: Omit<TwoDDrawRound, 'id'>) => {
    assertDateOpen('2D', roundData.drawDate, 'ပွဲစဉ်ဖွင့်ခြင်း');
    const todayStr = getLocalDateString();
    const now = new Date();
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const isPastSchedule =
      roundData.drawDate < todayStr ||
      (roundData.drawDate === todayStr && !!roundData.closingTime && currentTimeStr >= roundData.closingTime);

    const nowIso = new Date().toISOString();
    const newRound: TwoDDrawRound = {
      ...roundData,
      reopenedForEdit: roundData.reopenedForEdit ?? (roundData.status === 'open' && isPastSchedule ? true : undefined),
      multiplier: roundData.multiplier ?? settings.defaultMultiplier,
      commissionRate: roundData.commissionRate ?? settings.defaultCommissionRate,
      id: generateUUID(),
      updatedAt: nowIso
    } as TwoDDrawRound;
    setRounds(prev => [newRound, ...prev]);
    setActiveRoundIdState(newRound.id);
    return newRound;
  }, [settings.defaultMultiplier, settings.defaultCommissionRate]);

  const updateRound = useCallback((roundId: string, data: Partial<TwoDDrawRound>) => {
    const existingTarget = rawRounds.find(r => r.id === roundId && !(r as any).deletedAt);
    if (existingTarget) {
      assertDateOpen('2D', existingTarget.drawDate, '2D ပွဲစဉ် ပြင်ဆင်ခြင်း');
      if (data.drawDate && data.drawDate !== existingTarget.drawDate) {
        assertDateOpen('2D', data.drawDate, '2D ပွဲစဉ် ရက်စွဲပြောင်းခြင်း');
      }
    } else {
      assertDateOpen('2D', dateOfRound('2D', roundId), '2D ပွဲစဉ် ပြင်ဆင်ခြင်း');
    }

    const todayStr = getLocalDateString();
    const now = new Date();
    const nowIso = now.toISOString();
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    setRounds(prev =>
      prev.map(r => {
        if (r.id !== roundId) return r;
        const nextStatus = data.status ?? r.status;
        const nextDate = data.drawDate ?? r.drawDate;
        const nextClose = data.closingTime ?? r.closingTime;
        const isPastSchedule =
          nextDate < todayStr ||
          (nextDate === todayStr && !!nextClose && currentTimeStr >= nextClose);

        let nextReopened = data.reopenedForEdit;
        if (nextReopened === undefined) {
          if (nextStatus === 'open' && (isPastSchedule || r.status !== 'open')) {
            nextReopened = true;
          } else if (nextStatus === 'closed' || nextStatus === 'settled') {
            nextReopened = false;
          } else {
            nextReopened = r.reopenedForEdit;
          }
        }
        return { ...r, ...data, status: nextStatus, reopenedForEdit: nextReopened, updatedAt: nowIso };
      })
    );
  }, [rawRounds]);

  const deleteRound = useCallback((roundId: string, reason: string = 'round-deleted') => {
    const roundObj = rawRounds.find(r => r.id === roundId);
    assertDateOpen('2D', roundObj?.drawDate || dateOfRound('2D', roundId), 'ပွဲစဉ်ဖျက်ခြင်း');
    const nowIso = new Date().toISOString();
    const todayStr = getLocalDateString();
    const updatedRoundsRaw = rawRounds.map(r => r.id === roundId ? ({ ...r, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any) : r);
    const remainingRounds = sort2DRoundsCanonical(updatedRoundsRaw.filter(r => !(r as any).deletedAt));
    const updatedDeletedRoundIds = [...deletedRoundIds.filter(id => id !== roundId), roundId];

    let nextActiveId = activeRoundId;
    if (!activeRoundId || activeRoundId === roundId || !remainingRounds.some(r => r.id === activeRoundId)) {
      const reopenedOpen = remainingRounds.find(r => r.status === 'open' && r.reopenedForEdit);
      const todayOpen = remainingRounds.find(r => r.drawDate === todayStr && r.status === 'open' && !is2DRoundClosed(r));
      nextActiveId = reopenedOpen ? reopenedOpen.id : (todayOpen ? todayOpen.id : (remainingRounds[0]?.id || ''));
    }

    const roundDate = roundObj?.drawDate;
    const deletedVoucherIds = new Set<string>();
    const deletedVoucherNos = new Set<string>();

    // Tombstone vouchers for this round OR orphaned vouchers created on round drawDate
    const updatedVouchers = rawVouchers.map(v => {
      const vDate = toLocalDateKey(v.createdAt);
      const matchesRoundId = v.roundId === roundId;
      const matchesOrphanDate = roundDate && (!v.roundId || v.roundId === '') && vDate === roundDate;
      if (matchesRoundId || matchesOrphanDate) {
        deletedVoucherIds.add(v.id);
        if (v.voucherNo) deletedVoucherNos.add(v.voucherNo);
        return { ...v, status: 'cancelled' as const, deletedAt: nowIso, deletedReason: reason, deletedBy: 'user', updatedAt: nowIso } as any;
      }
      return v;
    });

    // Tombstone forward slips for this round
    const updatedForwardSlips = rawForwardSlips.map(f =>
      f.roundId === roundId ? ({ ...f, deletedAt: nowIso, deletedReason: reason, deletedBy: 'user', updatedAt: nowIso } as any) : f
    );

    const toSave: Record<string, any> = {
      [STORAGE_KEYS.ROUNDS_2D]: updatedRoundsRaw,
      '2d_ledger_deleted_rounds_v1': updatedDeletedRoundIds,
      [STORAGE_KEYS.ACTIVE_ROUND_ID_2D]: nextActiveId,
      [STORAGE_KEYS.VOUCHERS_2D]: updatedVouchers,
      [STORAGE_KEYS.FORWARD_SLIPS_2D]: updatedForwardSlips
    };

    let rawClipsChanged = false;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const remainingRawClips = parsed.map((c: any) => {
            if (!c || c.deletedAt) return c;
            const is2DClip = !c.category || c.category === '2d';
            const matchesRound = c.roundId === roundId;
            const matchesVoucher =
              (c.voucherNumber && (deletedVoucherNos.has(c.voucherNumber) || deletedVoucherIds.has(c.voucherNumber))) ||
              (c.id && deletedVoucherIds.has(c.id));
            if (is2DClip && (matchesRound || matchesVoucher)) {
              rawClipsChanged = true;
              return { ...c, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso };
            }
            return c;
          });
          if (rawClipsChanged) {
            toSave['shwe_mingalar_copied_raw_texts'] = remainingRawClips;
          }
        }
      }
    } catch {
      // ignore malformed raw clips without overwriting storage
    }

    const resetOrderIds: string[] = [];
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          const updatedTelegramOrders = parsed.map((o: any) => {
            const matchedById = o.voucherId && deletedVoucherIds.has(o.voucherId);
            const matchedByNote =
              (!o.category || o.category === '2d') &&
              o.notes &&
              Array.from(deletedVoucherNos).some((vNo) => vNo && String(o.notes).includes(vNo));
            if (matchedById || matchedByNote) {
              if (o.id) resetOrderIds.push(o.id);
              return { ...o, status: 'pending_review', voucherId: undefined };
            }
            return o;
          });
          if (resetOrderIds.length > 0) {
            toSave[TELEGRAM_STORAGE_KEYS.ORDERS] = updatedTelegramOrders;
          }
        }
      }
    } catch {
      // ignore malformed telegram storage without overwriting
    }

    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ဇီးကွက် ပွဲစဉ်ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }

    pruneRoundCommissionKeys('2d', roundId);
    if (rawClipsChanged && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
    }
    if (resetOrderIds.length > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
      resetOrderIds.forEach((oid) => {
        updateTelegramOrderOnServer(oid, { status: 'pending_review' }).catch(() => {});
      });
    }

    setRounds(updatedRoundsRaw);
    setDeletedRoundIds(updatedDeletedRoundIds);
    setActiveRoundIdState(nextActiveId);
    setVouchers(updatedVouchers);
    setForwardSlips(updatedForwardSlips);
  }, [activeRoundId, rawRounds, rawVouchers, rawForwardSlips, deletedRoundIds]);

  const syncLiveRounds = useCallback(async () => {
    // 2D rounds and winning numbers are managed manually by the operator
  }, []);

  const addVoucher = useCallback((voucherData: Omit<TwoDVoucher, 'id' | 'voucherNo' | 'createdAt'>) => {
    assertDateOpen('2D', dateOfRound('2D', voucherData.roundId), 'ဘောင်ချာထည့်ခြင်း');
    // 1. Check target round status
    const targetRound = rounds.find(r => r.id === voucherData.roundId);
    if (!targetRound || targetRound.status !== 'open' || is2DRoundClosed(targetRound)) {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် စာရင်း ထည့်သွင်း၍ မရတော့ပါ');
    }

    // 2. Check target round multiplier & commission
    if (!(Number(targetRound.multiplier) > 0) || typeof targetRound.commissionRate !== 'number' || targetRound.commissionRate < 0) {
      throw new Error('ပေါက်ကြေး သို့မဟုတ် ကော်မရှင် သတ်မှတ်ထားခြင်း မရှိသေးပါ (Settings တွင် ပြင်ဆင်ပါ)');
    }

    // Duplicate Protection: Prevent same voucher submit twice within 4 seconds
    const fp = generateSubmissionFingerprint('2D_VOUCHER_SAVE', {
      roundId: voucherData.roundId,
      customerName: voucherData.customerName,
      subtotal: voucherData.subtotal,
      netPayable: voucherData.netPayable,
      items: voucherData.items
    });
    if (isDuplicateSubmission(fp, 4000)) {
      console.warn('Duplicate 2D voucher submission detected and blocked!');
      const existing = vouchers.find(v =>
        v.roundId === voucherData.roundId &&
        v.customerName === voucherData.customerName &&
        v.netPayable === voucherData.netPayable &&
        JSON.stringify(v.items) === JSON.stringify(voucherData.items)
      );
      if (existing) {
        return { ...existing, isDuplicate: true } as any;
      }
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('voucher_counter_2d_v1') || localStorage.getItem('voucher_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxExisting = rawVouchers.reduce((max, v) => {
      const match = v.voucherNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxExisting + 1);
    localStorage.setItem('voucher_counter_2d_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    // Never save customerPhone
    const { customerPhone: _discardPhone, ...cleanVoucherData } = voucherData as any;
    const normalizedCustomerName = (cleanVoucherData.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
    const gross = getVoucherGrossTurnover(cleanVoucherData);
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const resolvedComm = resolveCustomerCommissionRate({
      mode: '2d',
      roundKey: `2d-${cleanVoucherData.roundId}`,
      customerName: normalizedCustomerName,
      defaultRate
    });
    const effectiveRate = resolvedComm.isExplicit
      ? resolvedComm.rate
      : (typeof cleanVoucherData.discountPercent === 'number' && cleanVoucherData.discountPercent >= 0
          ? cleanVoucherData.discountPercent
          : resolvedComm.rate);
    const discountAmount = effectiveRate > 0 ? safeRound((gross * effectiveRate) / 100) : 0;
    const netPayable = Math.max(0, safeRound(gross - discountAmount));

    const nowIso = new Date().toISOString();
    const newVoucher: TwoDVoucher = {
      ...cleanVoucherData,
      customerName: normalizedCustomerName,
      customerPhone: undefined,
      subtotal: gross,
      discountPercent: effectiveRate,
      discountAmount,
      netPayable,
      id: generateUUID(),
      voucherNo: `${shortCode}-V-${pad}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      lowerCommissionRate: effectiveRate,
      payoutMultiplier: targetRound.multiplier,
      snapshotSource: 'created'
    } as TwoDVoucher;
    setVouchers(prev => [newVoucher, ...prev]);
    return newVoucher;
  }, [vouchers, rawVouchers, rounds, settings]);

  const createVoucher = useCallback((
    items: TwoDVoucherItem[],
    customerName?: string,
    _customerPhone?: string,
    _discountPercent: number = 0,
    notes?: string
  ): TwoDVoucher => {
    if (!activeRound || activeRound.status !== 'open' || is2DRoundClosed(activeRound)) {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် စာရင်း ထည့်သွင်း၍ မရတော့ပါ');
    }
    const finalCustomerName = (customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
    const subtotal = safeRound(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const effectiveDiscountPct = resolveCustomerCommissionRate({
      mode: '2d',
      roundKey: `2d-${activeRound.id}`,
      customerName: finalCustomerName,
      defaultRate
    }).rate;
    const discountAmount = effectiveDiscountPct > 0 ? safeRound((subtotal * effectiveDiscountPct) / 100) : 0;
    const netPayable = Math.max(0, safeRound(subtotal - discountAmount));
    return addVoucher({
      roundId: activeRound.id,
      customerName: finalCustomerName,
      items,
      subtotal,
      discountPercent: effectiveDiscountPct,
      discountAmount,
      netPayable,
      notes,
      isPaid: true,
      status: 'active'
    });
  }, [activeRound, addVoucher, settings.defaultCustomerDiscount]);

  const updateVoucher = useCallback((id: string, data: Partial<TwoDVoucher>) => {
    const existingVoucher = vouchers.find(v => v.id === id);
    if (existingVoucher) {
      assertDateOpen('2D', dateOfRound('2D', existingVoucher.roundId), 'ဘောင်ချာပြင်ဆင်ခြင်း');
      if (data.customerName && data.customerName !== existingVoucher.customerName) {
        try {
          const parsedClips = loadStoredData<any[]>('shwe_mingalar_copied_raw_texts', []);
          if (Array.isArray(parsedClips) && parsedClips.length > 0) {
            let clipsChanged = false;
            const updatedClips = parsedClips.map((c: any) => {
              if (c && (!c.category || c.category === '2d') && (c.voucherNumber === existingVoucher.voucherNo || c.voucherNumber === id)) {
                clipsChanged = true;
                return { ...c, customerName: data.customerName };
              }
              return c;
            });
            if (clipsChanged && saveStoredData('shwe_mingalar_copied_raw_texts', updatedClips) && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
            }
          }
        } catch {
          // ignore
        }
      }
    }
    const nowIso = new Date().toISOString();
    setVouchers(prev => prev.map(v => {
      if (v.id !== id) return v;
      const merged = { ...v, ...data, updatedAt: nowIso };
      const shouldRecalcFinancials =
        data.customerName !== undefined ||
        data.items !== undefined ||
        data.subtotal !== undefined ||
        data.discountPercent !== undefined;
      if (!shouldRecalcFinancials) return merged;

      const nextCustomerName = (merged.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
      const gross = getVoucherGrossTurnover(merged);
      const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
      const resolved = resolveCustomerCommissionRate({
        mode: '2d',
        roundKey: `2d-${merged.roundId}`,
        customerName: nextCustomerName,
        defaultRate
      });
      const nextRate = data.discountPercent !== undefined ? data.discountPercent : resolved.rate;
      const nextDiscountAmount = nextRate > 0 ? safeRound((gross * nextRate) / 100) : 0;
      const nextNetPayable = Math.max(0, safeRound(gross - nextDiscountAmount));
      return {
        ...merged,
        customerName: nextCustomerName,
        subtotal: gross,
        discountPercent: nextRate,
        discountAmount: nextDiscountAmount,
        netPayable: nextNetPayable,
        lowerCommissionRate: nextRate
      };
    }));
  }, [vouchers, settings.defaultCustomerDiscount]);

  const deleteVouchersBatch = useCallback((ids: string[], reason: string = 'user-deleted', forwardIds: string[] = []): number => {
    const result = delete2DVouchersAndForwardsBatch({
      rawVouchers,
      rawForwardSlips,
      voucherIds: ids,
      forwardIds,
      reason
    });
    if (result.deletedVouchers > 0) {
      setVouchers(result.updatedVouchers);
    }
    if (result.deletedForwards > 0) {
      setForwardSlips(result.updatedForwardSlips);
      if (forwardIds.length > 0) {
        const nowIso = new Date().toISOString();
        let nextVouchers = result.deletedVouchers > 0 ? result.updatedVouchers : rawVouchers;
        let nextBlockedLogs = blockedBetLogs;
        let revertedAny = false;
        forwardIds.forEach((fId) => {
          const existingFwd = rawForwardSlips.find((f) => f.id === fId);
          const rev = revertBlockedBetsOnForwardSlipDelete<TwoDVoucher>({
            forwardSlipId: fId,
            linkedBlockedVoucherIds: existingFwd?.linkedBlockedVoucherIds,
            vouchers: nextVouchers,
            blockedBetLogs: nextBlockedLogs,
            reason,
            nowIso
          });
          if (rev.revertedVoucherCount > 0 || rev.revertedBlockedCount > 0) {
            revertedAny = true;
            nextVouchers = rev.updatedVouchers;
            nextBlockedLogs = rev.updatedBlockedBetLogs;
          }
        });
        if (revertedAny) {
          saveMultipleAtomic({
            [STORAGE_KEYS.VOUCHERS_2D]: nextVouchers,
            [STORAGE_KEYS.BLOCKED_BETS_2D]: nextBlockedLogs
          });
          setVouchers(nextVouchers);
          setBlockedBetLogs(nextBlockedLogs);
        }
      }
    }
    return result.deletedVouchers + result.deletedForwards;
  }, [rawVouchers, rawForwardSlips, blockedBetLogs]);

  const deleteAllOrphaned = useCallback((reason: string = 'orphan-cleanup') => {
    const deletedSet = new Set(deletedRoundIds);
    const activeRoundIds = new Set(rounds.filter(r => !deletedSet.has(r.id)).map(r => r.id));

    const orphanVoucherIds = rawVouchers
      .filter(v => v && !(v as any).deletedAt && v.status !== 'cancelled' && (!v.roundId || !activeRoundIds.has(v.roundId)))
      .map(v => v.id);
    const orphanForwardIds = rawForwardSlips
      .filter(f => f && !(f as any).deletedAt && (!f.roundId || !activeRoundIds.has(f.roundId)))
      .map(f => f.id);

    const orphanRoundIdsForClips = new Set<string>();
    rawVouchers.forEach(v => {
      if (v.roundId && !activeRoundIds.has(v.roundId)) orphanRoundIdsForClips.add(v.roundId);
    });
    rawForwardSlips.forEach(f => {
      if (f.roundId && !activeRoundIds.has(f.roundId)) orphanRoundIdsForClips.add(f.roundId);
    });
    deletedRoundIds.forEach(id => orphanRoundIdsForClips.add(id));

    const result = delete2DVouchersAndForwardsBatch({
      rawVouchers,
      rawForwardSlips,
      voucherIds: orphanVoucherIds,
      forwardIds: orphanForwardIds,
      orphanRoundIdsForClips: Array.from(orphanRoundIdsForClips),
      reason
    });

    if (result.deletedVouchers > 0) {
      setVouchers(result.updatedVouchers);
    }
    if (result.deletedForwards > 0) {
      setForwardSlips(result.updatedForwardSlips);
    }

    return {
      deletedVouchers: result.deletedVouchers,
      deletedForwards: result.deletedForwards,
      deletedClips: result.deletedClips
    };
  }, [rounds, deletedRoundIds, rawVouchers, rawForwardSlips]);

  const deleteVoucher = useCallback((id: string, reason: string = 'user-deleted') => {
    deleteVouchersBatch([id], reason);
  }, [deleteVouchersBatch]);

  const addForwardSlip = useCallback((
    slipData: Omit<TwoDForwardSlip, 'id' | 'slipNo' | 'createdAt'>,
    options?: { reconcileBlockedBets?: boolean; draftItems?: ReconcileBlockedDraftItem[] }
  ): TwoDForwardSlip & { reconciledBlockedVouchersCount?: number; reconciledBlockedAmount?: number } => {
    const resolvedRoundId = (slipData.roundId && slipData.roundId !== 'default') ? slipData.roundId : (activeRound?.id || activeRoundId);
    assertDateOpen('2D', dateOfRound('2D', resolvedRoundId), 'ဒိုင်လွှဲထည့်ခြင်း');
    const targetRound = rounds.find(r => r.id === resolvedRoundId);
    if (!targetRound || targetRound.status !== 'open' || is2DRoundClosed(targetRound)) {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် အထက်ဒိုင်ဆီ လွှဲတင်၍ မရတော့ပါ');
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('forward_counter_2d_v1') || localStorage.getItem('forward_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxExistingFwd = rawForwardSlips.reduce((max, f) => {
      const match = f.slipNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxExistingFwd + 1);
    localStorage.setItem('forward_counter_2d_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    const commRate = typeof slipData.commissionRate === 'number'
      ? slipData.commissionRate
      : resolveUplineCommissionRate({
          mode: '2d',
          roundKey: `2d-${resolvedRoundId}`,
          masterAgentName: slipData.masterAgentName,
          defaultRate: typeof settings.defaultCommissionRate === 'number' ? settings.defaultCommissionRate : 0
        }).rate;
    if (!Number.isFinite(commRate)) throw new Error('ကော်မရှင်နှုန်း သတ်မှတ်ထားခြင်း မရှိပါ — Settings တွင် သတ်မှတ်ပါ');
    const commAmt = commRate > 0 ? safeRound((slipData.totalAmount * commRate) / 100) : 0;
    const netPaid = Math.max(0, safeRound(slipData.totalAmount - commAmt));

    const nowIso = new Date().toISOString();
    const slipId = generateUUID();
    const slipNo = `${shortCode}-FWD2D-${pad}`;
    const newSlip: TwoDForwardSlip = {
      ...slipData,
      roundId: resolvedRoundId,
      commissionRate: commRate,
      commissionAmount: commAmt,
      netPaid,
      id: slipId,
      slipNo,
      createdAt: nowIso,
      updatedAt: nowIso,
      upperCommissionRate: commRate,
      snapshotSource: 'created'
    } as TwoDForwardSlip;

    let reconciledCount = 0;
    let reconciledAmount = 0;

    if (options?.reconcileBlockedBets) {
      const soldByNum: Record<string, number> = {};
      vouchers.forEach((v) => {
        if (v.roundId !== resolvedRoundId || (v as any).deletedAt || v.status === 'cancelled') return;
        v.items.forEach((it) => {
          const n = String(it.number || '').trim().padStart(2, '0');
          soldByNum[n] = (soldByNum[n] || 0) + (Number(it.amount) || 0);
        });
      });
      const fwdByNum: Record<string, number> = {};
      forwardSlips.forEach((f) => {
        if (f.roundId !== resolvedRoundId) return;
        f.items.forEach((it) => {
          const n = String(it.number || '').trim().padStart(2, '0');
          fwdByNum[n] = (fwdByNum[n] || 0) + (Number(it.amount) || 0);
        });
      });
      const unforwardedNormalByNumber: Record<string, number> = {};
      Object.keys(soldByNum).forEach((n) => {
        const rem = Math.max(0, soldByNum[n] - (fwdByNum[n] || 0));
        if (rem > 0) unforwardedNormalByNumber[n] = rem;
      });

      let vCounter = 1;
      try {
        const storedVCount = localStorage.getItem('voucher_counter_2d_v1') || localStorage.getItem('voucher_counter_v1');
        if (storedVCount) vCounter = parseInt(storedVCount, 10) + 1;
      } catch {
        // ignore
      }
      const maxExistingV = rawVouchers.reduce((max, v) => {
        const match = v.voucherNo?.match(/\d+$/);
        return match ? Math.max(max, parseInt(match[0], 10)) : max;
      }, 0);
      vCounter = Math.max(vCounter, maxExistingV + 1);

      const reconcileItems: ReconcileBlockedDraftItem[] =
        options.draftItems && options.draftItems.length > 0
          ? options.draftItems
          : slipData.items.map((it) => ({ number: it.number, amount: it.amount }));

      const recResult = reconcileForwardedBlockedBets<TwoDVoucher>({
        mode: '2d',
        roundId: resolvedRoundId,
        forwardSlipId: slipId,
        forwardSlipNo: slipNo,
        masterAgentName: slipData.masterAgentName,
        forwardedItems: reconcileItems,
        blockedBetLogs,
        unforwardedNormalByNumber,
        defaultCustomerDiscount: typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0,
        nowIso,
        startVoucherCounter: vCounter,
        shortCode,
        payoutMultiplier: normalizeTwoDMultiplier(targetRound.multiplier || settings.defaultMultiplier)
      });

      if (recResult.createdVouchers.length > 0) {
        newSlip.linkedBlockedVoucherIds = recResult.linkedVoucherIds;
        reconciledCount = recResult.createdVouchers.length;
        reconciledAmount = recResult.allocatedTotal;

        const nextForwardSlips = [newSlip, ...rawForwardSlips];
        const nextVouchers = [...recResult.createdVouchers, ...rawVouchers];

        const saved = saveMultipleAtomic({
          [STORAGE_KEYS.FORWARD_SLIPS_2D]: nextForwardSlips,
          [STORAGE_KEYS.VOUCHERS_2D]: nextVouchers,
          [STORAGE_KEYS.BLOCKED_BETS_2D]: recResult.updatedBlockedBetLogs
        });
        if (!saved) {
          throw new Error('ဇီးကွက် ပိတ်ဂဏန်း အထက်တင်စာရင်းနှင့် ဘောင်ချာများ Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
        }
        try {
          localStorage.setItem('voucher_counter_2d_v1', String(recResult.nextVoucherCounter));
        } catch {
          // ignore
        }
        setForwardSlips(nextForwardSlips);
        setVouchers(nextVouchers);
        setBlockedBetLogs(recResult.updatedBlockedBetLogs);
        return {
          ...newSlip,
          reconciledBlockedVouchersCount: reconciledCount,
          reconciledBlockedAmount: reconciledAmount
        };
      }
    }

    setForwardSlips(prev => [newSlip, ...prev]);
    return {
      ...newSlip,
      reconciledBlockedVouchersCount: reconciledCount,
      reconciledBlockedAmount: reconciledAmount
    };
  }, [
    rawForwardSlips,
    forwardSlips,
    rawVouchers,
    vouchers,
    blockedBetLogs,
    settings.defaultCommissionRate,
    settings.defaultCustomerDiscount,
    settings.defaultMultiplier,
    activeRound?.id,
    activeRoundId,
    rounds
  ]);

  const deleteForwardSlip = useCallback((id: string, reason: string = 'user-deleted') => {
    const existingFwd = rawForwardSlips.find(f => f.id === id);
    if (existingFwd) {
      assertDateOpen('2D', dateOfRound('2D', existingFwd.roundId), 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
    const nowIso = new Date().toISOString();
    const updated = rawForwardSlips.map(f => f.id === id ? { ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any : f);
    const rev = revertBlockedBetsOnForwardSlipDelete<TwoDVoucher>({
      forwardSlipId: id,
      linkedBlockedVoucherIds: existingFwd?.linkedBlockedVoucherIds,
      vouchers: rawVouchers,
      blockedBetLogs,
      reason,
      nowIso
    });
    const toSave: Record<string, any> = {
      [STORAGE_KEYS.FORWARD_SLIPS_2D]: updated
    };
    if (rev.revertedVoucherCount > 0 || rev.revertedBlockedCount > 0) {
      toSave[STORAGE_KEYS.VOUCHERS_2D] = rev.updatedVouchers;
      toSave[STORAGE_KEYS.BLOCKED_BETS_2D] = rev.updatedBlockedBetLogs;
    }
    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ဇီးကွက် အထက်တင်စလစ် ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
    setForwardSlips(updated);
    if (rev.revertedVoucherCount > 0 || rev.revertedBlockedCount > 0) {
      setVouchers(rev.updatedVouchers);
      setBlockedBetLogs(rev.updatedBlockedBetLogs);
    }
  }, [rawForwardSlips, rawVouchers, blockedBetLogs]);

  // Limit & Block methods
  const setNumberLimit = useCallback((num: string, limit: number) => {
    const formatted = num.padStart(2, '0');
    setLimits(prev => ({ ...prev, [formatted]: limit }));
  }, []);

  const setBatchLimits = useCallback((numbers: string[], limit: number) => {
    setLimits(prev => {
      const next = { ...prev };
      numbers.forEach(num => {
        next[num.padStart(2, '0')] = limit;
      });
      return next;
    });
  }, []);

  const removeNumberLimit = useCallback((num: string) => {
    const formatted = num.padStart(2, '0');
    setLimits(prev => {
      const next = { ...prev };
      delete next[formatted];
      return next;
    });
  }, []);

  const toggleBlockNumber = useCallback((num: string) => {
    const formatted = num.padStart(2, '0');
    setBlockedNumbers(prev => ({
      ...prev,
      [formatted]: !prev[formatted]
    }));
  }, []);

  const setBlockNumber = useCallback((num: string, blocked: boolean) => {
    const formatted = num.padStart(2, '0');
    setBlockedNumbers(prev => ({
      ...prev,
      [formatted]: blocked
    }));
  }, []);

  const setBatchBlocked = useCallback((numbers: string[], blocked: boolean) => {
    setBlockedNumbers(prev => {
      const next = { ...prev };
      numbers.forEach(num => {
        next[num.padStart(2, '0')] = blocked;
      });
      return next;
    });
  }, []);

  const isNumberBlocked = useCallback((num: string) => {
    const formatted = num.padStart(2, '0');
    if (blockedNumbers[formatted]) return true;
    if (limits[formatted] === 0) return true;
    if (limits[formatted] === undefined && settings.globalStockLimit === 0) return true;
    return false;
  }, [blockedNumbers, limits, settings.globalStockLimit]);

  const getNumberLimit = useCallback((num: string) => {
    const formatted = num.padStart(2, '0');
    return limits[formatted] ?? settings.globalStockLimit;
  }, [limits, settings.globalStockLimit]);

  // 2D Aggregates calculation (00 - 99: exactly 100 combinations)
  const aggregates = useMemo(() => {
    const mult = normalizeTwoDMultiplier(activeRound?.multiplier || settings.defaultMultiplier);
    const agg: { [num: string]: TwoDNumberAggregate } = {};

    // Initialize all 100 numbers (00 to 99)
    for (let i = 0; i <= 99; i++) {
      const numStr = i.toString().padStart(2, '0');
      const lmt = limits[numStr] ?? settings.globalStockLimit;
      const isBlk = !!blockedNumbers[numStr] || lmt === 0;

      agg[numStr] = {
        number: numStr,
        totalSold: 0,
        forwardedAmount: 0,
        retainedAmount: 0,
        limit: lmt,
        isBlocked: isBlk,
        betCount: 0,
        estimatedPayout: 0,
        netRisk: 0,
        riskLevel: 'safe'
      };
    }

    // Accumulate customer sales
    activeRoundVouchers.forEach(v => {
      v.items.forEach(item => {
        const n = item.number.padStart(2, '0');
        if (agg[n]) {
          agg[n].totalSold += item.amount;
          agg[n].betCount += 1;
        }
      });
    });

    // Accumulate forwarded amounts to dealer
    activeRoundForwardSlips.forEach(f => {
      f.items.forEach(item => {
        const n = item.number.padStart(2, '0');
        if (agg[n]) {
          agg[n].forwardedAmount += item.amount;
        }
      });
    });

    // Calculate retained, payouts, and risk levels
    Object.keys(agg).forEach(k => {
      const item = agg[k];
      item.retainedAmount = safeRound(item.totalSold - item.forwardedAmount);
      item.estimatedPayout = mult > 0 ? safeRound(item.retainedAmount * mult) : 0;

      const netRetained = Math.max(0, item.retainedAmount);
      const usageRatio = item.limit > 0 ? netRetained / item.limit : 0;
      if (item.isBlocked || usageRatio >= 1.0) {
        item.riskLevel = 'danger';
      } else if (usageRatio >= (settings.lowStockAlertPercentage / 100)) {
        item.riskLevel = 'warning';
      } else {
        item.riskLevel = 'safe';
      }
    });

    return agg;
  }, [
    activeRound,
    settings.defaultMultiplier,
    settings.globalStockLimit,
    settings.lowStockAlertPercentage,
    limits,
    blockedNumbers,
    activeRoundVouchers,
    activeRoundForwardSlips
  ]);

  // Hot numbers (sorted by totalSold descending)
  const hotNumbers = useMemo(() => {
    return (Object.values(aggregates) as TwoDNumberAggregate[])
      .filter(a => a.totalSold > 0)
      .sort((a, b) => b.totalSold - a.totalSold)
      .slice(0, 20);
  }, [aggregates]);

  // Low stock / high risk alerts
  const lowStockAlerts = useMemo(() => {
    const alerts: LowStockAlert[] = [];
    const thresholdPct = settings.lowStockAlertPercentage;
    if (!thresholdPct || thresholdPct <= 0) return alerts;

    (Object.values(aggregates) as TwoDNumberAggregate[]).forEach(agg => {
      if (agg.limit <= 0) return;
      const netRetained = Math.max(0, agg.retainedAmount);
      const pct = Math.round((netRetained / agg.limit) * 100);

      if (agg.isBlocked) {
        alerts.push({
          id: `alert-2d-${agg.number}-blk`,
          number: agg.number,
          soldAmount: netRetained,
          limit: agg.limit,
          percentage: pct,
          timestamp: new Date().toISOString(),
          type: 'blocked'
        });
      } else if (pct >= 100) {
        alerts.push({
          id: `alert-2d-${agg.number}-full`,
          number: agg.number,
          soldAmount: netRetained,
          limit: agg.limit,
          percentage: pct,
          timestamp: new Date().toISOString(),
          type: 'limit_reached'
        });
      } else if (pct >= thresholdPct) {
        alerts.push({
          id: `alert-2d-${agg.number}-near`,
          number: agg.number,
          soldAmount: netRetained,
          limit: agg.limit,
          percentage: pct,
          timestamp: new Date().toISOString(),
          type: 'near_limit'
        });
      }
    });

    return alerts.sort((a, b) => b.percentage - a.percentage);
  }, [aggregates, settings.lowStockAlertPercentage]);

  const [commissionRevision, setCommissionRevision] = useState(0);
  useEffect(() => {
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
  }, []);

  // Round summary (Unified Single Source of Truth matching TwoDWinningPayoutView & Header)
  const roundSummary = useMemo<TwoDRoundSummary>(() => {
    const stmt = calculateTwoDSingleRoundStatement({
      round: activeRound || null,
      vouchers: activeRoundVouchers,
      forwardSlips: activeRoundForwardSlips as any,
      winningNumber: activeRound?.winningNumber,
      multiplier: normalizeTwoDMultiplier(
        typeof activeRound?.multiplier === 'number' ? activeRound.multiplier : settings.defaultMultiplier
      ),
      settings,
      globalRates: getCustomerCommissionRates('2d'),
      roundRates: getAllRoundCustomerCommissions(),
      uplineGlobalRates: getUplineCommissionRates('2d'),
      uplineRoundRates: getAllRoundUplineCommissions()
    });

    const netRevenue = safeRound(stmt.turnover - stmt.agentCommission);

    return {
      totalSales: stmt.turnover,
      totalVouchers: stmt.vouchersCount,
      totalDiscount: stmt.agentCommission,
      netRevenue,
      totalForwarded: stmt.totalForwarded,
      forwardedCommission: stmt.forwardCommission,
      totalPayout: stmt.totalPayout,
      retainedPayout: stmt.retainedPayout,
      winningNumber: activeRound?.winningNumber,
      totalWinnersCount: stmt.winnersCount,
      netProfit: stmt.netProfit,
      isProfit: stmt.isProfit
    };
  }, [activeRound, activeRoundVouchers, activeRoundForwardSlips, settings, commissionRevision]);

  // Settle winning number
  const settleWinningNumber = useCallback((winningNum: string, multiplier?: number) => {
    if (!activeRound) return;
    assertDateOpen('2D', activeRound.drawDate || dateOfRound('2D', activeRoundId), 'ပေါက်ဂဏန်း သတ်မှတ်ခြင်း');

    const mult = normalizeTwoDMultiplier(multiplier ?? activeRound.multiplier ?? settings.defaultMultiplier);
    if (!Number.isFinite(mult) || mult <= 0) {
      throw new Error('ပေါက်ကြေးအဆ သတ်မှတ်ထားခြင်း မရှိပါ — Settings တွင် သတ်မှတ်ပါ');
    }

    // Duplicate Protection: Prevent duplicate settlement calls
    const fp = generateSubmissionFingerprint('2D_SETTLE_ROUND', {
      activeRoundId: activeRound.id,
      winningNum,
      multiplier: mult,
      status: activeRound.status,
      settledAt: activeRound.settledAt || ''
    });
    if (isDuplicateSubmission(fp, 5000)) {
      console.warn('Duplicate 2D settlement attempt blocked!');
      return;
    }

    const formattedNum = winningNum.padStart(2, '0');
    const nowIso = new Date().toISOString();

    const evalResult = evaluateTwoDWinnings(activeRoundVouchers, formattedNum, mult);

    // Update vouchers
    setVouchers(prev =>
      prev.map(v => {
        const found = evalResult.settledVouchers.find(sv => sv.id === v.id);
        return found ? ({ ...found, updatedAt: nowIso } as TwoDVoucher) : v;
      })
    );

    // Update forward slips with actualPayout (Master Agent Payout)
    setForwardSlips(prev =>
      prev.map(f => {
        if (f.roundId === activeRound.id && !(f as any).deletedAt) {
          let payout = 0;
          f.items.forEach(it => {
            if (String(it.number || '').trim().padStart(2, '0') === formattedNum) payout += it.amount * mult;
          });
          return { ...f, actualPayout: payout, updatedAt: nowIso };
        }
        return f;
      })
    );

    // Update round status
    setRounds(prev =>
      prev.map(r =>
        r.id === activeRound.id
          ? {
              ...r,
              status: 'settled',
              winningNumber: formattedNum,
              multiplier: mult,
              firstSettledAt: r.firstSettledAt || r.settledAt || nowIso,
              settledAt: nowIso,
              lastEditedAt: (r.status === 'settled' || r.reopenedForEdit) ? nowIso : r.lastEditedAt,
              updatedAt: nowIso,
              reopenedForEdit: false
            }
          : r
      )
    );

    try {
      triggerRibbonsCelebration();
    } catch {
      // Safe fail
    }
  }, [activeRound, activeRoundId, activeRoundVouchers, settings.defaultMultiplier, settings.language]);

  const clearWinningSettlement = useCallback((targetRoundId?: string) => {
    const resolvedRound = rounds.find(r => r.id === (targetRoundId || activeRound?.id));
    if (!resolvedRound) return;
    assertDateOpen('2D', resolvedRound.drawDate, 'ပေါက်ဂဏန်း ပယ်ဖျက်ခြင်း');
    const nowIso = new Date().toISOString();

    setVouchers(prev =>
      prev.map(v => {
        if (v.roundId === resolvedRound.id) {
          const newStatus = v.status === 'cancelled' ? 'cancelled' : 'active';
          return {
            ...v,
            status: newStatus,
            updatedAt: nowIso,
            items: v.items.map(i => ({ ...i, isWon: false, wonAmount: 0 }))
          };
        }
        return v;
      })
    );

    // Clear forward slips actualPayout
    setForwardSlips(prev =>
      prev.map(f => {
        if (f.roundId === resolvedRound.id) {
          return { ...f, actualPayout: undefined, updatedAt: nowIso };
        }
        return f;
      })
    );

    setRounds(prev =>
      prev.map(r =>
        r.id === resolvedRound.id
          ? {
              ...r,
              status: 'open',
              winningNumber: undefined,
              firstSettledAt: r.firstSettledAt || r.settledAt,
              settledAt: undefined,
              updatedAt: nowIso,
              reopenedForEdit: true
            }
          : r
      )
    );
  }, [rounds, activeRound]);

  const exportToExcel = useCallback((overrideRound?: TwoDDrawRound | any, overrideVouchers?: TwoDVoucher[], overrideSummary?: TwoDRoundSummary) => {
    const validRound = (overrideRound && typeof overrideRound === 'object' && 'id' in overrideRound && 'drawDate' in overrideRound) ? (overrideRound as TwoDDrawRound) : undefined;
    const targetRound = validRound || activeRound;
    if (!targetRound) return;
    const isSameActive = targetRound.id === activeRound?.id;
    const targetVouchers = overrideVouchers || (isSameActive ? activeRoundVouchers : vouchers.filter(v => v.roundId === targetRound.id && v.status !== 'cancelled' && !v.deletedAt));
    const targetForwards = isSameActive ? activeRoundForwardSlips : forwardSlips.filter(f => f.roundId === targetRound.id);
    const targetSummary = overrideSummary || (isSameActive ? roundSummary : (() => {
      const stmt = calculateTwoDSingleRoundStatement({
        round: targetRound,
        vouchers: targetVouchers,
        forwardSlips: targetForwards as any,
        winningNumber: targetRound.winningNumber,
        multiplier: normalizeTwoDMultiplier(typeof targetRound.multiplier === 'number' ? targetRound.multiplier : settings.defaultMultiplier),
        settings,
        globalRates: getCustomerCommissionRates('2d'),
        roundRates: getAllRoundCustomerCommissions(),
        uplineGlobalRates: getUplineCommissionRates('2d'),
        uplineRoundRates: getAllRoundUplineCommissions()
      });
      return {
        totalSales: stmt.turnover,
        totalVouchers: stmt.vouchersCount,
        totalDiscount: stmt.agentCommission,
        netRevenue: safeRound(stmt.turnover - stmt.agentCommission),
        totalForwarded: stmt.totalForwarded,
        forwardedCommission: stmt.forwardCommission,
        totalPayout: stmt.totalPayout,
        retainedPayout: stmt.retainedPayout,
        winningNumber: targetRound.winningNumber,
        totalWinnersCount: stmt.winnersCount,
        netProfit: stmt.netProfit,
        isProfit: stmt.isProfit
      };
    })());
    exportTwoDLotteryToExcel(
      targetRound,
      aggregates,
      targetVouchers,
      targetForwards,
      targetSummary,
      settings.shopName
    );
  }, [activeRound, aggregates, activeRoundVouchers, activeRoundForwardSlips, vouchers, forwardSlips, roundSummary, settings]);

  const resetToSampleData = useCallback(() => {
    setSettingsState(DEFAULT_2D_SETTINGS);
    const freshRounds = sort2DRoundsCanonical(
      generateUpToDate2DRounds(DEFAULT_2D_SETTINGS.defaultMultiplier, DEFAULT_2D_SETTINGS.defaultCommissionRate)
    );
    setRounds(freshRounds);
    if (freshRounds.length > 0) setActiveRoundIdState(freshRounds[0].id);
    setVouchers(INITIAL_2D_VOUCHERS);
    setForwardSlips(INITIAL_2D_FORWARD_SLIPS);
    setLimits(INITIAL_2D_LIMITS);
    setBlockedNumbers(INITIAL_2D_BLOCKED);
    setBlockedBetLogs([]);
    clearRawClipsByCategory('2d');
    pruneRoundCommissionKeys('2d');
  }, []);

  const clearAllData = useCallback(() => {
    setVouchers([]);
    setForwardSlips([]);
    setLimits({});
    setBlockedNumbers({});
    setBlockedBetLogs([]);
    clearRawClipsByCategory('2d');
    pruneRoundCommissionKeys('2d');
  }, []);

  // Dedicated 2D JSON Backup Export
  const exportJSONBackup = useCallback(() => {
    const backupObj = {
      app: '2D Ledger Pro',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      storageType: '2D_LOTTERY_ISOLATED',
      data: {
        settings,
        rounds,
        activeRoundId,
        vouchers,
        forwardSlips,
        limits,
        blockedNumbers,
        blockedBetLogs
      }
    };
    return JSON.stringify(backupObj, null, 2);
  }, [settings, rounds, activeRoundId, vouchers, forwardSlips, limits, blockedNumbers, blockedBetLogs]);

  // Dedicated 2D JSON Backup Import
  const importJSONBackup = useCallback((jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const data = parsed.data || parsed;

      if (data.settings && typeof data.settings === 'object') {
        setSettingsState({ ...DEFAULT_2D_SETTINGS, ...data.settings });
      }
      
      if (Array.isArray(data.rounds)) {
        setRounds(prev => {
          const map = new Map<string, TwoDDrawRound>();
          prev.forEach(r => map.set(r.id, r));

          data.rounds.forEach((r: TwoDDrawRound) => {
            const existing = map.get(r.id);
            let mergedRound = { ...r };

            // Determine if the imported round's date is old
            const todayStr = getLocalDateString();
            const isPastDate = r.drawDate < todayStr;

            // If the imported round is 'open' and it's a past date (and not explicitly reopened for edit), change its status to 'closed'
            if (mergedRound.status === 'open' && isPastDate && !mergedRound.reopenedForEdit) {
              mergedRound.status = 'closed';
            }

            if (existing) {
              const existingIsEmptyAutoShell =
                !(existing as any).deletedAt &&
                !existing.winningNumber &&
                !existing.settledAt &&
                !existing.firstSettledAt &&
                !existing.lastEditedAt &&
                !(existing as any).updatedAt &&
                !existing.reopenedForEdit &&
                /^round-2d-/i.test(String(existing.id || ''));

              // Protect real closed/settled rounds, but never let an empty auto-generated shell clobber an imported round
              if (!existingIsEmptyAutoShell && (existing.status === 'settled' || (existing.status === 'closed' && (!r.winningNumber || !!existing.winningNumber)))) {
                mergedRound.status = existing.status;
                mergedRound.winningNumber = existing.winningNumber || mergedRound.winningNumber;
                mergedRound.settledAt = existing.settledAt || mergedRound.settledAt;
                mergedRound.firstSettledAt = existing.firstSettledAt || mergedRound.firstSettledAt;
              }
            }

            map.set(r.id, mergedRound);
          });
          return Array.from(map.values());
        });
      }

      if (data.activeRoundId) setActiveRoundIdState(data.activeRoundId);
      if (Array.isArray(data.vouchers)) {
        setVouchers(data.vouchers);
      }
      if (Array.isArray(data.forwardSlips)) setForwardSlips(data.forwardSlips);
      if (data.limits && typeof data.limits === 'object') setLimits(data.limits);
      if (data.blockedNumbers && typeof data.blockedNumbers === 'object') setBlockedNumbers(data.blockedNumbers);
      if (Array.isArray(data.blockedBetLogs)) setBlockedBetLogs(data.blockedBetLogs);

      return true;
    } catch (err) {
      console.error('Failed to import 2D backup:', err);
      return false;
    }
  }, []);

  const importRoundWithVouchers = useCallback((roundData: Omit<TwoDDrawRound, 'id'>, importedVouchers: TwoDVoucher[]) => {
    assertDateOpen('2D', roundData.drawDate, 'Excel ပွဲစဉ်တင်သွင်းခြင်း');
    const existingRound = rounds.find(r => r.drawDate === roundData.drawDate && (!roundData.session || r.session === roundData.session));
    const targetRoundId = existingRound ? existingRound.id : generateUUID();
    const nowIso = new Date().toISOString();

    const shouldSettle = Boolean(roundData.winningNumber && roundData.status === 'settled');
    const mult = normalizeTwoDMultiplier(roundData.multiplier ?? existingRound?.multiplier ?? settings.defaultMultiplier);
    if (shouldSettle && (!Number.isFinite(mult) || mult <= 0)) {
      throw new Error('ပေါက်ကြေးအဆ သတ်မှတ်ထားခြင်း မရှိပါ — Settings တွင် သတ်မှတ်ပါ');
    }
    const formattedWin = shouldSettle ? roundData.winningNumber!.padStart(2, '0') : undefined;

    if (!existingRound) {
      const newRound: TwoDDrawRound = {
        ...roundData,
        id: targetRoundId,
        status: shouldSettle ? 'settled' : roundData.status,
        winningNumber: formattedWin ?? roundData.winningNumber,
        multiplier: mult || roundData.multiplier,
        settledAt: shouldSettle ? nowIso : undefined,
        firstSettledAt: shouldSettle ? nowIso : undefined,
        updatedAt: nowIso
      } as TwoDDrawRound;
      setRounds(prev => [newRound, ...prev]);
    } else if (shouldSettle && formattedWin) {
      setRounds(prev =>
        prev.map(r =>
          r.id === targetRoundId
            ? {
                ...r,
                status: 'settled',
                winningNumber: formattedWin,
                multiplier: mult,
                firstSettledAt: r.firstSettledAt || r.settledAt || nowIso,
                settledAt: nowIso,
                updatedAt: nowIso,
                reopenedForEdit: false
              }
            : r
        )
      );
    }
    setActiveRoundIdState(targetRoundId);

    const stampedVouchers = importedVouchers.map((v) => ({
      ...v,
      id: v.id || generateUUID(),
      roundId: targetRoundId,
      updatedAt: (v as any).updatedAt || nowIso
    }));

    setVouchers(prev => {
      const merged = merge2DVouchersNoDuplicates(prev, stampedVouchers).merged;
      if (!shouldSettle || !formattedWin) return merged;
      const targetVouchers = merged.filter(v => v.roundId === targetRoundId && v.status !== 'cancelled' && !(v as any).deletedAt);
      const evalResult = evaluateTwoDWinnings(targetVouchers, formattedWin, mult);
      return merged.map(v => {
        const found = evalResult.settledVouchers.find(sv => sv.id === v.id);
        return found ? ({ ...found, updatedAt: nowIso } as TwoDVoucher) : v;
      });
    });

    if (shouldSettle && formattedWin) {
      setForwardSlips(prev =>
        prev.map(f => {
          if (f.roundId === targetRoundId && !(f as any).deletedAt) {
            let payout = 0;
            f.items.forEach(it => {
              if (String(it.number || '').trim().padStart(2, '0') === formattedWin) payout += it.amount * mult;
            });
            return { ...f, actualPayout: payout, updatedAt: nowIso };
          }
          return f;
        })
      );
    }
  }, [rounds, settings.defaultMultiplier]);

  return (
    <TwoDLotteryContext.Provider
      value={{
        settings,
        updateSettings,
        rounds: visibleRounds,
        activeRoundId,
        activeRound,
        setActiveRoundId,
        createRound,
        updateRound,
        deleteRound,
        syncLiveRounds,
        vouchers,
        activeRoundVouchers,
        addVoucher,
        createVoucher,
        updateVoucher,
        deleteVoucher,
        deleteVouchersBatch,
        deleteAllOrphaned,
        forwardSlips,
        activeRoundForwardSlips,
        addForwardSlip,
        deleteForwardSlip,
        limits,
        blockedNumbers,
        setNumberLimit,
        setBatchLimits,
        removeNumberLimit,
        toggleBlockNumber,
        setBlockNumber,
        setBatchBlocked,
        isNumberBlocked,
        getNumberLimit,
        blockedBetLogs,
        activeRoundBlockedBets,
        recordBlockedBets,
        markBlockedBetsForwarded,
        dismissBlockedBets,
        restoreBlockedBetsToPending,
        deleteBlockedBetLogs,
        clearRoundBlockedBets,
        aggregates,
        hotNumbers,
        lowStockAlerts,
        roundSummary,
        settleWinningNumber,
        clearWinningSettlement,
        exportToExcel,
        resetToSampleData,
        clearAllData,
        exportJSONBackup,
        importJSONBackup,
        importRoundWithVouchers
      }}
    >
      {children}
    </TwoDLotteryContext.Provider>
  );
};

export const useTwoDLottery = () => {
  const context = useContext(TwoDLotteryContext);
  if (!context) {
    throw new Error('useTwoDLottery must be used within a TwoDLotteryProvider');
  }
  return context;
};
