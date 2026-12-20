import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import confetti from 'canvas-confetti';
import {
  DrawRound,
  Voucher,
  ForwardSlip,
  AppSettings,
  NumberLimit,
  BlockedNumbers,
  NumberAggregate,
  RoundSummary,
  LowStockAlert,
  VoucherItem,
  BlockedBetRecord,
  BlockedBetSource,
  BlockedBetStatus
} from '../types';
import {
  DEFAULT_SETTINGS,
  INITIAL_ROUNDS,
  INITIAL_LIMITS,
  INITIAL_BLOCKED,
  INITIAL_VOUCHERS,
  INITIAL_FORWARD_SLIPS,
  STORAGE_KEYS,
  loadStoredData,
  saveStoredData,
  saveMultipleAtomic
} from '../utils/storage';
import {
  getUplineCommission,
  getUplineCommissionRates,
  getAllRoundUplineCommissions,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions,
  resolveCustomerCommissionRate,
  pruneRoundCommissionKeys,
  COMMISSION_UPDATED_EVENT
} from '../utils/commissionUtils';
import { calculateThreeDSingleRoundStatement, getVoucherGrossTurnover } from '../utils/statementUtils';
import { evaluateWinnings, exportLotteryDataToExcel, calculate3DForwardMasterPayout, getToddWinningNumbers } from '../utils/lotteryUtils';
import { getLocalDateString, safeRound, calculatePayout } from '../utils/moneyUtils';
import { generateUpToDate3DRounds } from '../utils/thaiLotteryApi';
import { generateSubmissionFingerprint, isDuplicateSubmission } from '../utils/transactionUtils';
import { merge3DVouchersNoDuplicates } from '../utils/deduplicationUtils';
import { clearRawClipsByCategory } from '../utils/rawClipsUtils';
import { updateTelegramOrderOnServer } from '../utils/telegramIntegration';
import { TELEGRAM_STORAGE_KEYS } from '../utils/backupUtils';
import { triggerRibbonsCelebration } from '../utils/audioUtils';
import { runIdMigration } from '../utils/idMigration';
import { runPhonePurgeMigration } from '../utils/migrationUtils';
import { generateUUID } from '../utils/restorePoints';
import { getDeviceShortCode } from '../utils/deviceId';
import { assertDateOpen, dateOfRound } from '../utils/periodGuard';
import { delete3DVouchersAndForwardsBatch } from '../utils/orphanCleanupUtils';
import { sort3DRoundsCanonical } from '../utils/roundSortUtils';
import {
  reconcileForwardedBlockedBets,
  revertBlockedBetsOnForwardSlipDelete,
  restoreBlockedBetsAndReconcileVouchers,
  ReconcileBlockedDraftItem
} from '../utils/blockedBetReconciliation';

function normalizeLoaded3DVouchers(loaded: unknown): Voucher[] {
  if (!loaded || !Array.isArray(loaded)) return [];
  return loaded.map((v: Voucher) => {
    const gross = getVoucherGrossTurnover(v);
    if (gross > 0 && (v.subtotal !== gross || (v.subtotal % 50 !== 0))) {
      const disc = v.discountPercent ? safeRound((gross * v.discountPercent) / 100) : safeRound(v.discountAmount || 0);
      return {
        ...v,
        subtotal: gross,
        discountAmount: disc,
        netPayable: Math.max(0, safeRound(gross - disc))
      };
    }
    return v;
  });
}

interface LotteryContextType {
  settings: AppSettings;
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  rounds: DrawRound[];
  activeRoundId: string;
  activeRound: DrawRound | undefined;
  setActiveRoundId: (id: string) => void;
  createRound: (round: Omit<DrawRound, 'id'>) => DrawRound;
  updateRound: (roundId: string, data: Partial<DrawRound>) => void;
  deleteRound: (roundId: string, reason?: string) => void;
  syncLiveRounds: () => Promise<void>;

  vouchers: Voucher[];
  activeRoundVouchers: Voucher[];
  addVoucher: (voucher: Omit<Voucher, 'id' | 'voucherNo' | 'createdAt'>) => Voucher;
  createVoucher: (
    items: VoucherItem[],
    customerName?: string,
    customerPhone?: string,
    discountPercent?: number,
    notes?: string
  ) => Voucher;
  updateVoucher: (id: string, data: Partial<Voucher>) => void;
  deleteVoucher: (id: string, reason?: string) => void;
  deleteVouchersBatch: (ids: string[], reason?: string, forwardIds?: string[]) => number;
  deleteAllOrphaned: (reason?: string) => { deletedVouchers: number; deletedForwards: number; deletedClips: number };

  forwardSlips: ForwardSlip[];
  activeRoundForwardSlips: ForwardSlip[];
  addForwardSlip: (
    slip: Omit<ForwardSlip, 'id' | 'slipNo' | 'createdAt'>,
    options?: { reconcileBlockedBets?: boolean; draftItems?: ReconcileBlockedDraftItem[] }
  ) => ForwardSlip & { reconciledBlockedVouchersCount?: number; reconciledBlockedAmount?: number };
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

  aggregates: { [num: string]: NumberAggregate };
  hotNumbers: NumberAggregate[];
  lowStockAlerts: LowStockAlert[];
  roundSummary: RoundSummary;

  settleWinningNumber: (winningNumber: string, multiplier?: number, toddMultiplier?: number) => void;
  clearWinningSettlement: (targetRoundId?: string) => void;
  exportToExcel: () => void;
  resetToSampleData: () => void;
  clearAllData: () => void;
  exportJSONBackup: () => string;
  importJSONBackup: (jsonString: string) => boolean;
  importRoundWithVouchers: (round: Omit<DrawRound, 'id'>, vouchers: Voucher[]) => void;
}

export const LotteryContext = createContext<LotteryContextType | undefined>(undefined);

export const useLottery = () => {
  const context = useContext(LotteryContext);
  if (!context) {
    throw new Error('useLottery must be used within a LotteryProvider');
  }
  return context;
};

export const LotteryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [migrationDone, setMigrationDone] = useState(false);

  useEffect(() => {
    let active = true;
    runIdMigration()
      .then(() => runPhonePurgeMigration())
      .catch((err) => {
        console.error('[LotteryContext] Migration error (continuing boot safely):', err);
      })
      .finally(() => {
        if (!active) return;
        // Reload potentially migrated data so state stays synchronized with localStorage
        setRounds(loadStoredData(STORAGE_KEYS.ROUNDS, INITIAL_ROUNDS));
        setVouchers(normalizeLoaded3DVouchers(loadStoredData<Voucher[]>(STORAGE_KEYS.VOUCHERS, [])));
        setForwardSlips(loadStoredData<ForwardSlip[]>(STORAGE_KEYS.FORWARD_SLIPS, []));
        setMigrationDone(true);
      });
    return () => { active = false; };
  }, []);

  // 1. Core State
  const [settings, setSettingsState] = useState<AppSettings>(() =>
    loadStoredData(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS)
  );

  const [rawRounds, setRounds] = useState<DrawRound[]>(() =>
    loadStoredData(STORAGE_KEYS.ROUNDS, INITIAL_ROUNDS)
  );
  // Consumers never see tombstoned (deleted) rounds; keep canonical sort (open/reopened first, then closed/settled latest-first).
  const rounds = useMemo(() => sort3DRoundsCanonical(rawRounds.filter(r => !(r as any).deletedAt)), [rawRounds]);

  // 3D Round Rollover and Auto-Closing Check (Rule 7A) — run after startup migration finishes
  useEffect(() => {
    if (!migrationDone) return;
    const checkAndSync3DRounds = () => {
      const todayStr = getLocalDateString();
      const now = new Date();
      const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      setRounds(prev => {
        let changed = false;
        const updated = prev.map(r => {
          if (r.status === 'settled' || r.status === 'closed' || !!r.winningNumber || r.reopenedForEdit) return r;
          // Past date rounds (drawDate < today) with no result yet -> status = 'closed'
          if (r.drawDate < todayStr && r.status === 'open') {
            changed = true;
            return { ...r, status: 'closed' as const };
          }
          // Today round check against round.closingTime
          if (r.drawDate === todayStr && r.status === 'open') {
            if (r.closingTime && currentTimeStr >= r.closingTime) {
              changed = true;
              return { ...r, status: 'closed' as const };
            }
          }
          return r;
        });
        return changed ? updated : prev;
      });
    };

    checkAndSync3DRounds();
    const intervalId = setInterval(checkAndSync3DRounds, 60000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndSync3DRounds();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [migrationDone]);

  const [activeRoundId, setActiveRoundIdState] = useState<string>(() => {
    const saved = loadStoredData<string>(STORAGE_KEYS.ACTIVE_ROUND_ID, '');
    const todayStr = getLocalDateString();
    if (saved) {
      const savedRound = rounds.find(r => r.id === saved);
      if (savedRound && (savedRound.reopenedForEdit || (savedRound.drawDate === todayStr && savedRound.status === 'open'))) {
        return saved;
      }
    }
    const reopenedOpen = rounds.find(r => r.status === 'open' && r.reopenedForEdit);
    if (reopenedOpen) return reopenedOpen.id;
    const todayOpen = rounds.find(r => r.drawDate === todayStr && r.status === 'open');
    if (todayOpen) return todayOpen.id;
    const openRound = rounds.find(r => r.status === 'open');
    if (openRound) return openRound.id;
    if (saved && rounds.some(r => r.id === saved)) return saved;
    return rounds[0]?.id || '';
  });

  const [rawVouchers, setVouchers] = useState<Voucher[]>(() => {
    const loaded = loadStoredData<Voucher[]>(STORAGE_KEYS.VOUCHERS, []);
    return normalizeLoaded3DVouchers(loaded);
  });
  const vouchers = useMemo(() => rawVouchers.filter(v => !v.deletedAt && v.status !== 'cancelled'), [rawVouchers]);

  const [rawForwardSlips, setForwardSlips] = useState<ForwardSlip[]>(() => {
    const loaded = loadStoredData<ForwardSlip[]>(STORAGE_KEYS.FORWARD_SLIPS, []);
    if (!Array.isArray(loaded)) return [];
    try {
      if (localStorage.getItem('forward_all_3d_cleanup_v1') !== 'true') {
        const cleaned = loaded.filter(
          (f) => f.notes !== 'ရှိသမျှအကွက်အားလုံး အထက်ဒိုင်တင်ခြင်း' && f.notes !== 'Forwarded all bets'
        );
        if (cleaned.length !== loaded.length) {
          saveStoredData(STORAGE_KEYS.FORWARD_SLIPS, cleaned);
        }
        localStorage.setItem('forward_all_3d_cleanup_v1', 'true');
        return cleaned;
      }
    } catch {
      // ignore
    }
    return loaded;
  });
  const forwardSlips = useMemo(() => rawForwardSlips.filter(f => !(f as any).deletedAt), [rawForwardSlips]);

  const [limits, setLimits] = useState<NumberLimit>(() =>
    loadStoredData(STORAGE_KEYS.LIMITS, INITIAL_LIMITS)
  );

  const [blockedNumbers, setBlockedNumbers] = useState<BlockedNumbers>(() =>
    loadStoredData(STORAGE_KEYS.BLOCKED, INITIAL_BLOCKED)
  );

  const [blockedBetLogs, setBlockedBetLogs] = useState<BlockedBetRecord[]>(() => {
    const loaded = loadStoredData<BlockedBetRecord[]>(STORAGE_KEYS.BLOCKED_BETS_3D, []);
    return Array.isArray(loaded) ? loaded : [];
  });

  // Sync to localStorage (only after migrations settle so pre-migration state never overwrites migrated keys)
  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.SETTINGS, settings);
  }, [settings, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.ROUNDS, rawRounds);
  }, [rawRounds, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.ACTIVE_ROUND_ID, activeRoundId);
  }, [activeRoundId, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.VOUCHERS, rawVouchers);
  }, [rawVouchers, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.FORWARD_SLIPS, rawForwardSlips);
  }, [rawForwardSlips, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.LIMITS, limits);
  }, [limits, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.BLOCKED, blockedNumbers);
  }, [blockedNumbers, migrationDone]);

  useEffect(() => {
    if (!migrationDone) return;
    saveStoredData(STORAGE_KEYS.BLOCKED_BETS_3D, blockedBetLogs);
  }, [blockedBetLogs, migrationDone]);

  const activeRound = useMemo(() => {
    return rounds.find(r => r.id === activeRoundId) || rounds[0];
  }, [rounds, activeRoundId]);

  // Keep activeRoundId state in sync with resolved activeRound?.id
  useEffect(() => {
    if (migrationDone && activeRound?.id && activeRound.id !== activeRoundId) {
      setActiveRoundIdState(activeRound.id);
    }
  }, [migrationDone, activeRound?.id, activeRoundId]);

  const activeRoundVouchers = useMemo(() => {
    const curRoundId = activeRound?.id || activeRoundId;
    return vouchers.filter(v =>
      (v.roundId === curRoundId || (v.roundId === activeRoundId && activeRoundId)) &&
      !v.deletedAt &&
      v.status !== 'cancelled'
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
      const cleanNum = String(entry.number || '').trim().padStart(3, '0');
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
    const numSet = opts.numbers ? new Set(opts.numbers.map(n => String(n).trim().padStart(3, '0'))) : null;
    if (!idSet && !numSet) return;
    const nowIso = new Date().toISOString();
    setBlockedBetLogs(prev => prev.map(b => {
      if (b.status !== 'pending') return b;
      if (targetRoundId && b.roundId !== targetRoundId) return b;
      const matchesId = idSet ? idSet.has(b.id) : false;
      const matchesNum = numSet ? numSet.has(String(b.number).trim().padStart(3, '0')) : false;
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
    const numSet = opts.numbers ? new Set(opts.numbers.map(n => String(n).trim().padStart(3, '0'))) : null;
    if (!idSet && !numSet) return;
    const nowIso = new Date().toISOString();
    setBlockedBetLogs(prev => prev.map(b => {
      if (b.status !== 'pending') return b;
      if (targetRoundId && b.roundId !== targetRoundId) return b;
      const matchesId = idSet ? idSet.has(b.id) : false;
      const matchesNum = numSet ? numSet.has(String(b.number).trim().padStart(3, '0')) : false;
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
        assertDateOpen('3D', dateOfRound('3D', rId), 'ပိတ်ဂဏန်း ပြန်ယူခြင်း');
      });
    }
    const nowIso = new Date().toISOString();
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const reconciled = restoreBlockedBetsAndReconcileVouchers<Voucher>({
      mode: '3d',
      ids,
      blockedBetLogs,
      vouchers: rawVouchers,
      defaultCustomerDiscount: defaultRate,
      nowIso
    });
    if (reconciled.vouchersModified) {
      const saved = saveMultipleAtomic({
        [STORAGE_KEYS.BLOCKED_BETS_3D]: reconciled.updatedBlockedBetLogs,
        [STORAGE_KEYS.VOUCHERS]: reconciled.updatedVouchers
      });
      if (!saved) {
        throw new Error('ပိတ်ဂဏန်း ပြန်ယူမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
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

  const updateSettings = useCallback((newSettings: Partial<AppSettings>) => {
    setSettingsState(prev => ({ ...prev, ...newSettings }));
    setRounds(prev => prev.map(r => {
      if (r.status === 'open') {
        return {
          ...r,
          multiplier: typeof newSettings.defaultMultiplier === 'number'
            ? newSettings.defaultMultiplier
            : r.multiplier,
          toddMultiplier: typeof newSettings.defaultToddMultiplier === 'number'
            ? newSettings.defaultToddMultiplier
            : r.toddMultiplier,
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

  const createRound = useCallback((roundData: Omit<DrawRound, 'id'>) => {
    assertDateOpen('3D', roundData.drawDate, 'ပွဲစဉ်ဖွင့်ခြင်း');
    const todayStr = getLocalDateString();
    const now = new Date();
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const isPastSchedule =
      roundData.drawDate < todayStr ||
      (roundData.drawDate === todayStr && !!roundData.closingTime && currentTimeStr >= roundData.closingTime);

    const nowIso = new Date().toISOString();
    const newRound: DrawRound = {
      ...roundData,
      reopenedForEdit: roundData.reopenedForEdit ?? (roundData.status === 'open' && isPastSchedule ? true : undefined),
      multiplier: roundData.multiplier ?? settings.defaultMultiplier,
      toddMultiplier: roundData.toddMultiplier ?? settings.defaultToddMultiplier,
      commissionRate: roundData.commissionRate ?? settings.defaultCommissionRate,
      id: generateUUID(),
      updatedAt: nowIso
    } as DrawRound;
    setRounds(prev => [newRound, ...prev]);
    setActiveRoundIdState(newRound.id);
    return newRound;
  }, [settings.defaultMultiplier, settings.defaultToddMultiplier, settings.defaultCommissionRate]);

  const updateRound = useCallback((roundId: string, data: Partial<DrawRound>) => {
    const existingTarget = rawRounds.find(r => r.id === roundId && !(r as any).deletedAt);
    if (existingTarget) {
      assertDateOpen('3D', existingTarget.drawDate, 'ပွဲစဉ် ပြင်ဆင်ခြင်း');
      if (data.drawDate && data.drawDate !== existingTarget.drawDate) {
        assertDateOpen('3D', data.drawDate, 'ပွဲစဉ် ရက်စွဲပြောင်းခြင်း');
      }
    } else {
      assertDateOpen('3D', dateOfRound('3D', roundId), 'ပွဲစဉ် ပြင်ဆင်ခြင်း');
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

  // Cascade Round Deletion (Rule 6B)
  const deleteRound = useCallback((roundId: string, reason: string = 'user-deleted') => {
    const targetRoundObj = rawRounds.find(r => r.id === roundId);
    assertDateOpen('3D', targetRoundObj?.drawDate || dateOfRound('3D', roundId), 'ပွဲစဉ်ဖျက်ခြင်း');
    const nowIso = new Date().toISOString();
    // Tombstones only: nothing is physically removed (audit + merge safety)
    const updatedRounds = rawRounds.map(r =>
      r.id === roundId ? ({ ...r, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any) : r);
    const updatedVouchers = rawVouchers.map(v =>
      v.roundId === roundId ? ({ ...v, status: 'cancelled' as const, deletedAt: nowIso, deletedReason: reason, deletedBy: 'user', updatedAt: nowIso } as any) : v);
    const updatedForwards = rawForwardSlips.map(f =>
      f.roundId === roundId ? ({ ...f, deletedAt: nowIso, deletedReason: reason, deletedBy: 'user', updatedAt: nowIso } as any) : f);

    const roundVouchers = rawVouchers.filter(v => v.roundId === roundId);
    const deletedVoucherIds = new Set(roundVouchers.map(v => v.id));
    const deletedVoucherNos = new Set(roundVouchers.map(v => v.voucherNo).filter(Boolean));
    const toSave: Record<string, any> = {
      [STORAGE_KEYS.ROUNDS]: updatedRounds,
      [STORAGE_KEYS.VOUCHERS]: updatedVouchers,
      [STORAGE_KEYS.FORWARD_SLIPS]: updatedForwards,
    };

    let rawClipsChanged = false;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed)) {
          const updatedClips = parsed.map((c: any) => {
            if (!c || c.deletedAt) return c;
            const is3DClip = !c.category || c.category === '3d';
            const matchesRound = c.roundId === roundId;
            const matchesVoucher =
              (c.voucherNumber && (deletedVoucherNos.has(c.voucherNumber) || deletedVoucherIds.has(c.voucherNumber))) ||
              (c.id && deletedVoucherIds.has(c.id));
            if (is3DClip && (matchesRound || matchesVoucher)) {
              rawClipsChanged = true;
              return { ...c, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso };
            }
            return c;
          });
          if (rawClipsChanged) {
            toSave['shwe_mingalar_copied_raw_texts'] = updatedClips;
          }
        }
      }
    } catch {
      // ignore malformed raw clips storage
    }

    const resetOrderIds: string[] = [];
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          const updatedOrders = parsed.map((o: any) => {
            const matchedById = o.voucherId && deletedVoucherIds.has(o.voucherId);
            const matchedByNote =
              (!o.category || o.category === '3d') &&
              o.notes &&
              Array.from(deletedVoucherNos).some((vNo) => vNo && String(o.notes).includes(vNo));
            if (matchedById || matchedByNote) {
              if (o.id) resetOrderIds.push(o.id);
              return { ...o, status: 'pending_review', voucherId: undefined };
            }
            return o;
          });
          if (resetOrderIds.length > 0) {
            toSave[TELEGRAM_STORAGE_KEYS.ORDERS] = updatedOrders;
          }
        }
      }
    } catch {
      // ignore malformed telegram storage
    }

    const remainingRounds = sort3DRoundsCanonical(updatedRounds.filter(r => !(r as any).deletedAt));
    let nextActiveId = activeRoundId;
    if (!activeRoundId || activeRoundId === roundId || !remainingRounds.some(r => r.id === activeRoundId)) {
      const todayStr = getLocalDateString();
      const reopenedOpen = remainingRounds.find(r => r.status === 'open' && r.reopenedForEdit);
      const todayOpen = remainingRounds.find(r => r.drawDate === todayStr && r.status === 'open');
      nextActiveId = reopenedOpen ? reopenedOpen.id : (todayOpen ? todayOpen.id : (remainingRounds[0]?.id || ''));
    }
    toSave[STORAGE_KEYS.ACTIVE_ROUND_ID] = nextActiveId;

    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ပွဲစဉ်ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ (မူလဒေတာများကို ပြန်လည်ထိန်းသိမ်းထားပါသည်)');
    }
    pruneRoundCommissionKeys('3d', roundId);
    if (rawClipsChanged && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
    }
    if (resetOrderIds.length > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
      resetOrderIds.forEach((oid) => {
        updateTelegramOrderOnServer(oid, { status: 'pending_review' }).catch(() => {});
      });
    }
    setRounds(updatedRounds);
    setActiveRoundIdState(nextActiveId);
    setVouchers(updatedVouchers);
    setForwardSlips(updatedForwards);
  }, [activeRoundId, rawRounds, rawVouchers, rawForwardSlips]);

  const syncLiveRounds = useCallback(async () => {
    // Sync live 3D rounds if needed
  }, []);

  const addVoucher = useCallback((voucherData: Omit<Voucher, 'id' | 'voucherNo' | 'createdAt'>) => {
    assertDateOpen('3D', dateOfRound('3D', voucherData.roundId), 'ဘောင်ချာထည့်ခြင်း');
    const targetRound = rounds.find(r => r.id === voucherData.roundId);
    if (!targetRound || targetRound.status !== 'open') {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် စာရင်း ထည့်သွင်း၍ မရတော့ပါ');
    }

    if (!settings.defaultMultiplier || settings.defaultMultiplier <= 0) {
      throw new Error('ပေါက်ကြေး သတ်မှတ်ထားခြင်း မရှိသေးပါ (Settings တွင် ပြင်ဆင်ပါ)');
    }

    // Strip customerPhone (Rule 5F)
    const { customerPhone: _discardPhone, ...cleanVoucherData } = voucherData as any;
    const normalizedCustomerName = (cleanVoucherData.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';

    const fp = generateSubmissionFingerprint('3D_ADD_VOUCHER', {
      roundId: cleanVoucherData.roundId,
      customerName: normalizedCustomerName,
      items: Array.isArray(cleanVoucherData.items)
        ? cleanVoucherData.items.map((i: any) => `${String(i.number || '').trim()}:${Number(i.amount) || 0}:${i.betType || 'straight'}`)
        : [],
      subtotal: Number(cleanVoucherData.subtotal) || 0
    });
    if (isDuplicateSubmission(fp, 1500)) {
      throw new Error('ဘောင်ချာ ထပ်မံတင်သွင်းခြင်းကို တားဆီးထားပါသည် (Duplicate blocked)');
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('voucher_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxExisting = rawVouchers.reduce((max, v) => {
      const match = v.voucherNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxExisting + 1);
    localStorage.setItem('voucher_counter_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    const gross = getVoucherGrossTurnover(cleanVoucherData);
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const resolvedComm = resolveCustomerCommissionRate({
      mode: '3d',
      roundKey: `3d-${cleanVoucherData.roundId}`,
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
    const newVoucher: Voucher = {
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
      payoutMultiplier: settings.defaultMultiplier,
      snapshotSource: 'created'
    } as Voucher;

    setVouchers(prev => [newVoucher, ...prev]);
    return newVoucher;
  }, [rawVouchers, rounds, settings]);

  const createVoucher = useCallback((
    items: VoucherItem[],
    customerName?: string,
    customerPhone?: string,
    _discountPercent: number = 0,
    notes?: string
  ): Voucher => {
    if (!activeRound || activeRound.status !== 'open') {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် စာရင်း ထည့်သွင်း၍ မရတော့ပါ');
    }
    const finalCustomerName = (customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
    const subtotal = safeRound(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number'
      ? settings.defaultCustomerDiscount
      : 0;
    const effectiveDiscountPct = resolveCustomerCommissionRate({
      mode: '3d',
      roundKey: `3d-${activeRound.id}`,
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

  const updateVoucher = useCallback((id: string, data: Partial<Voucher>) => {
    const existingVoucher = rawVouchers.find(v => v.id === id && !v.deletedAt);
    if (existingVoucher) {
      assertDateOpen('3D', dateOfRound('3D', existingVoucher.roundId), 'ဘောင်ချာပြင်ဆင်ခြင်း');
      if (data.customerName && data.customerName !== existingVoucher.customerName) {
        try {
          const parsedClips = loadStoredData<any[]>('shwe_mingalar_copied_raw_texts', []);
          if (Array.isArray(parsedClips) && parsedClips.length > 0) {
            let clipsChanged = false;
            const updatedClips = parsedClips.map((c: any) => {
              if (c && (!c.category || c.category === '3d') && (c.voucherNumber === existingVoucher.voucherNo || c.voucherNumber === id || c.id === id)) {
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
    setVouchers(prev => {
      return prev.map(v => {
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
          mode: '3d',
          roundKey: `3d-${merged.roundId}`,
          customerName: nextCustomerName,
          defaultRate
        });
        const effectiveRate =
          data.discountPercent !== undefined
            ? data.discountPercent
            : resolved.rate;
        const discountAmount = effectiveRate > 0 ? safeRound((gross * effectiveRate) / 100) : 0;
        const netPayable = Math.max(0, safeRound(gross - discountAmount));
        return {
          ...merged,
          customerName: nextCustomerName,
          subtotal: gross,
          discountPercent: effectiveRate,
          discountAmount,
          netPayable,
          lowerCommissionRate: effectiveRate,
          updatedAt: nowIso
        };
      });
    });
  }, [rawVouchers, settings.defaultCustomerDiscount]);

  const deleteVouchersBatch = useCallback((ids: string[], reason: string = 'user-deleted', forwardIds: string[] = []): number => {
    const result = delete3DVouchersAndForwardsBatch({
      rawVouchers,
      rawForwardSlips,
      voucherIds: ids,
      forwardIds,
      reason
    });
    if (result.resetOrderIds.length > 0) {
      result.resetOrderIds.forEach((oid) => {
        updateTelegramOrderOnServer(oid, { status: 'pending_review' }).catch(() => {});
      });
    }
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
          const rev = revertBlockedBetsOnForwardSlipDelete<Voucher>({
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
            [STORAGE_KEYS.VOUCHERS]: nextVouchers,
            [STORAGE_KEYS.BLOCKED_BETS_3D]: nextBlockedLogs
          });
          setVouchers(nextVouchers);
          setBlockedBetLogs(nextBlockedLogs);
        }
      }
    }
    return result.deletedVouchers + result.deletedForwards;
  }, [rawVouchers, rawForwardSlips, blockedBetLogs]);

  const deleteAllOrphaned = useCallback((reason: string = 'orphan-cleanup') => {
    const activeRoundIds = new Set(rounds.map(r => r.id));

    const orphanVoucherIds = rawVouchers
      .filter(v => v && !v.deletedAt && v.status !== 'cancelled' && (!v.roundId || !activeRoundIds.has(v.roundId)))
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
    rawRounds.forEach(r => {
      if ((r as any).deletedAt && r.id) orphanRoundIdsForClips.add(r.id);
    });

    const result = delete3DVouchersAndForwardsBatch({
      rawVouchers,
      rawForwardSlips,
      voucherIds: orphanVoucherIds,
      forwardIds: orphanForwardIds,
      orphanRoundIdsForClips: Array.from(orphanRoundIdsForClips),
      reason
    });

    if (result.resetOrderIds.length > 0) {
      result.resetOrderIds.forEach((oid) => {
        updateTelegramOrderOnServer(oid, { status: 'pending_review' }).catch(() => {});
      });
    }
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
  }, [rounds, rawRounds, rawVouchers, rawForwardSlips]);

  const deleteVoucher = useCallback((id: string, reason: string = 'user-deleted') => {
    deleteVouchersBatch([id], reason);
  }, [deleteVouchersBatch]);

  const addForwardSlip = useCallback((
    slipData: Omit<ForwardSlip, 'id' | 'slipNo' | 'createdAt'>,
    options?: { reconcileBlockedBets?: boolean; draftItems?: ReconcileBlockedDraftItem[] }
  ): ForwardSlip & { reconciledBlockedVouchersCount?: number; reconciledBlockedAmount?: number } => {
    const resolvedRoundId = (slipData.roundId && slipData.roundId !== 'default') ? slipData.roundId : (activeRound?.id || activeRoundId);
    assertDateOpen('3D', dateOfRound('3D', resolvedRoundId), 'ဒိုင်လွှဲထည့်ခြင်း');
    const targetRound = rounds.find(r => r.id === resolvedRoundId);
    if (!targetRound || targetRound.status !== 'open') {
      throw new Error('ထီပွဲစဉ် ပိတ်သွားပြီဖြစ်သဖြင့် အထက်ဒိုင်ဆီ လွှဲတင်၍ မရတော့ပါ');
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('forward_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxExistingFwd = rawForwardSlips.reduce((max, f) => {
      const match = f.slipNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxExistingFwd + 1);
    localStorage.setItem('forward_counter_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    const commRate = typeof slipData.commissionRate === 'number'
      ? slipData.commissionRate
      : getUplineCommission(slipData.masterAgentName || '', settings.defaultCommissionRate ?? 0, '3d');
    if (!Number.isFinite(commRate)) throw new Error('ကော်မရှင်နှုန်း သတ်မှတ်ထားခြင်း မရှိပါ — Settings တွင် သတ်မှတ်ပါ');
    const commAmt = commRate > 0 ? safeRound((slipData.totalAmount * commRate) / 100) : 0;
    const netPaid = safeRound(slipData.totalAmount - commAmt);

    const nowIso = new Date().toISOString();
    const slipId = generateUUID();
    const slipNo = `${shortCode}-FWD3D-${pad}`;
    const newSlip: ForwardSlip = {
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
    } as ForwardSlip;

    let reconciledCount = 0;
    let reconciledAmount = 0;

    if (options?.reconcileBlockedBets) {
      const soldByNum: Record<string, number> = {};
      vouchers.forEach((v) => {
        if (v.roundId !== resolvedRoundId || v.deletedAt || v.status === 'cancelled') return;
        v.items.forEach((it) => {
          const n = String(it.number || '').trim().padStart(3, '0');
          soldByNum[n] = (soldByNum[n] || 0) + (Number(it.amount) || 0);
        });
      });
      const fwdByNum: Record<string, number> = {};
      forwardSlips.forEach((f) => {
        if (f.roundId !== resolvedRoundId) return;
        f.items.forEach((it) => {
          const n = String(it.number || '').trim().padStart(3, '0');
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
        const storedVCount = localStorage.getItem('voucher_counter_v1');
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

      const recResult = reconcileForwardedBlockedBets<Voucher>({
        mode: '3d',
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
        payoutMultiplier: targetRound.multiplier || settings.defaultMultiplier
      });

      if (recResult.createdVouchers.length > 0) {
        newSlip.linkedBlockedVoucherIds = recResult.linkedVoucherIds;
        reconciledCount = recResult.createdVouchers.length;
        reconciledAmount = recResult.allocatedTotal;

        const nextForwardSlips = [newSlip, ...rawForwardSlips];
        const nextVouchers = [...recResult.createdVouchers, ...rawVouchers];

        const saved = saveMultipleAtomic({
          [STORAGE_KEYS.FORWARD_SLIPS]: nextForwardSlips,
          [STORAGE_KEYS.VOUCHERS]: nextVouchers,
          [STORAGE_KEYS.BLOCKED_BETS_3D]: recResult.updatedBlockedBetLogs
        });
        if (!saved) {
          throw new Error('ပိတ်ဂဏန်း အထက်တင်စာရင်းနှင့် ဘောင်ချာများ Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
        }
        try {
          localStorage.setItem('voucher_counter_v1', String(recResult.nextVoucherCounter));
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
    activeRound?.id,
    activeRoundId,
    rounds,
    rawForwardSlips,
    forwardSlips,
    rawVouchers,
    vouchers,
    blockedBetLogs,
    settings.defaultCommissionRate,
    settings.defaultCustomerDiscount,
    settings.defaultMultiplier
  ]);

  const deleteForwardSlip = useCallback((id: string, reason: string = 'user-deleted') => {
    const existingFwd = rawForwardSlips.find(f => f.id === id);
    if (existingFwd) {
      assertDateOpen('3D', dateOfRound('3D', existingFwd.roundId), 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
    const nowIso = new Date().toISOString();
    const updatedForwards = rawForwardSlips.map(f =>
      f.id === id ? ({ ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any) : f
    );
    const rev = revertBlockedBetsOnForwardSlipDelete<Voucher>({
      forwardSlipId: id,
      linkedBlockedVoucherIds: existingFwd?.linkedBlockedVoucherIds,
      vouchers: rawVouchers,
      blockedBetLogs,
      reason,
      nowIso
    });
    if (rev.revertedVoucherCount > 0 || rev.revertedBlockedCount > 0) {
      const saved = saveMultipleAtomic({
        [STORAGE_KEYS.FORWARD_SLIPS]: updatedForwards,
        [STORAGE_KEYS.VOUCHERS]: rev.updatedVouchers,
        [STORAGE_KEYS.BLOCKED_BETS_3D]: rev.updatedBlockedBetLogs
      });
      if (!saved) {
        throw new Error('အိုးစည်လေး အထက်တင်စလစ် ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
      }
      setForwardSlips(updatedForwards);
      setVouchers(rev.updatedVouchers);
      setBlockedBetLogs(rev.updatedBlockedBetLogs);
      return;
    }
    setForwardSlips(updatedForwards);
  }, [rawForwardSlips, rawVouchers, blockedBetLogs]);

  const setNumberLimit = useCallback((num: string, limit: number) => {
    const formatted = num.padStart(3, '0');
    setLimits(prev => ({ ...prev, [formatted]: limit }));
  }, []);

  const setBatchLimits = useCallback((numbers: string[], limit: number) => {
    setLimits(prev => {
      const next = { ...prev };
      numbers.forEach(num => {
        next[num.padStart(3, '0')] = limit;
      });
      return next;
    });
  }, []);

  const removeNumberLimit = useCallback((num: string) => {
    const formatted = num.padStart(3, '0');
    setLimits(prev => {
      const next = { ...prev };
      delete next[formatted];
      return next;
    });
  }, []);

  const toggleBlockNumber = useCallback((num: string) => {
    const formatted = num.padStart(3, '0');
    setBlockedNumbers(prev => ({
      ...prev,
      [formatted]: !prev[formatted]
    }));
  }, []);

  const setBlockNumber = useCallback((num: string, blocked: boolean) => {
    const formatted = num.padStart(3, '0');
    setBlockedNumbers(prev => ({
      ...prev,
      [formatted]: blocked
    }));
  }, []);

  const setBatchBlocked = useCallback((numbers: string[], blocked: boolean) => {
    setBlockedNumbers(prev => {
      const next = { ...prev };
      numbers.forEach(num => {
        next[num.padStart(3, '0')] = blocked;
      });
      return next;
    });
  }, []);

  const isNumberBlocked = useCallback((num: string) => {
    const formatted = num.padStart(3, '0');
    if (blockedNumbers[formatted]) return true;
    if (limits[formatted] === 0) return true;
    if (limits[formatted] === undefined && settings.globalStockLimit === 0) return true;
    return false;
  }, [blockedNumbers, limits, settings.globalStockLimit]);

  const getNumberLimit = useCallback((num: string) => {
    const formatted = num.padStart(3, '0');
    return limits[formatted] ?? settings.globalStockLimit;
  }, [limits, settings.globalStockLimit]);

  // Aggregates calculation
  const aggregates = useMemo(() => {
    const isFrozen = activeRound?.status === 'settled' || activeRound?.status === 'closed' || !!activeRound?.winningNumber;
    const mult = isFrozen && typeof activeRound?.multiplier === 'number' && activeRound.multiplier > 0
      ? activeRound.multiplier
      : (typeof settings.defaultMultiplier === 'number' ? settings.defaultMultiplier : 0);
    const agg: { [num: string]: NumberAggregate } = {};

    activeRoundVouchers.forEach(v => {
      v.items.forEach(item => {
        const n = item.number.padStart(3, '0');
        if (!agg[n]) {
          const lmt = limits[n] ?? settings.globalStockLimit;
          agg[n] = {
            number: n,
            totalSold: 0,
            forwardedAmount: 0,
            retainedAmount: 0,
            limit: lmt,
            isBlocked: !!blockedNumbers[n] || lmt === 0,
            betCount: 0,
            estimatedPayout: 0,
            netRisk: 0,
            riskLevel: 'safe'
          };
        }
        agg[n].totalSold += item.amount;
        agg[n].betCount += 1;
      });
    });

    activeRoundForwardSlips.forEach(f => {
      f.items.forEach(item => {
        const n = item.number.padStart(3, '0');
        if (!agg[n]) {
          const lmt = limits[n] ?? settings.globalStockLimit;
          agg[n] = {
            number: n,
            totalSold: 0,
            forwardedAmount: 0,
            retainedAmount: 0,
            limit: lmt,
            isBlocked: !!blockedNumbers[n] || lmt === 0,
            betCount: 0,
            estimatedPayout: 0,
            netRisk: 0,
            riskLevel: 'safe'
          };
        }
        agg[n].forwardedAmount += item.amount;
      });
    });

    Object.keys(agg).forEach(k => {
      const item = agg[k];
      item.retainedAmount = safeRound(item.totalSold - item.forwardedAmount);
      item.estimatedPayout = safeRound(item.retainedAmount * mult);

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
  }, [activeRound, settings.defaultMultiplier, settings.globalStockLimit, settings.lowStockAlertPercentage, limits, blockedNumbers, activeRoundVouchers, activeRoundForwardSlips]);

  const hotNumbers = useMemo(() => {
    return (Object.values(aggregates) as NumberAggregate[])
      .filter(a => a.totalSold > 0)
      .sort((a, b) => b.totalSold - a.totalSold)
      .slice(0, 20);
  }, [aggregates]);

  const lowStockAlerts = useMemo(() => {
    const alerts: LowStockAlert[] = [];
    const thresholdPct = settings.lowStockAlertPercentage;
    if (!thresholdPct || thresholdPct <= 0) return alerts;

    (Object.values(aggregates) as NumberAggregate[]).forEach(agg => {
      if (agg.limit <= 0) return;
      const netRetained = Math.max(0, agg.retainedAmount);
      const pct = Math.round((netRetained / agg.limit) * 100);

      if (agg.isBlocked) {
        alerts.push({
          id: `alert-3d-${agg.number}-blk`,
          number: agg.number,
          soldAmount: netRetained,
          limit: agg.limit,
          percentage: pct,
          timestamp: new Date().toISOString(),
          type: 'blocked'
        });
      } else if (pct >= 100) {
        alerts.push({
          id: `alert-3d-${agg.number}-full`,
          number: agg.number,
          soldAmount: netRetained,
          limit: agg.limit,
          percentage: pct,
          timestamp: new Date().toISOString(),
          type: 'limit_reached'
        });
      } else if (pct >= thresholdPct) {
        alerts.push({
          id: `alert-3d-${agg.number}-near`,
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

  const roundSummary = useMemo<RoundSummary>(() => {
    const stmt = calculateThreeDSingleRoundStatement({
      round: activeRound || null,
      vouchers: activeRoundVouchers,
      forwardSlips: activeRoundForwardSlips,
      winningNumber: activeRound?.winningNumber,
      multiplier: settings.defaultMultiplier,
      toddMultiplier: settings.defaultToddMultiplier,
      settings,
      globalRates: getCustomerCommissionRates('3d'),
      roundRates: getAllRoundCustomerCommissions(),
      uplineGlobalRates: getUplineCommissionRates('3d'),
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
      winningNumber: activeRound?.winningNumber,
      totalWinnersCount: stmt.winnersCount,
      netProfit: stmt.netProfit,
      isProfit: stmt.isProfit
    };
  }, [
    activeRound,
    activeRoundVouchers,
    activeRoundForwardSlips,
    settings,
    commissionRevision
  ]);

  const settleWinningNumber = useCallback((winningNum: string, customMultiplier?: number, customToddMultiplier?: number) => {
    if (!activeRound) return;
    assertDateOpen('3D', activeRound.drawDate || dateOfRound('3D', activeRoundId), 'ပေါက်ဂဏန်း သတ်မှတ်ခြင်း');

    const mult = typeof customMultiplier === 'number' && customMultiplier > 0
      ? customMultiplier
      : (typeof settings.defaultMultiplier === 'number' ? settings.defaultMultiplier : 0);
    const toddMult = typeof customToddMultiplier === 'number' && customToddMultiplier >= 0
      ? customToddMultiplier
      : (typeof settings.defaultToddMultiplier === 'number' ? settings.defaultToddMultiplier : 0);
    if (!mult || mult <= 0) {
      throw new Error('Settings တွင် ပေါက်ကြေးအဆ (Multiplier) ဦးစွာ သတ်မှတ်ပါ');
    }
    if (!Number.isFinite(toddMult) || toddMult < 0) {
      throw new Error('Todd ပေါက်ကြေးအဆ သတ်မှတ်ထားခြင်း မရှိပါ — Settings တွင် သတ်မှတ်ပါ');
    }

    const fp = generateSubmissionFingerprint('3D_SETTLE_ROUND', {
      activeRoundId: activeRound.id,
      winningNum,
      mult,
      toddMult,
      status: activeRound.status,
      settledAt: activeRound.settledAt || ''
    });
    if (isDuplicateSubmission(fp, 5000)) {
      return;
    }

    const formattedNum = winningNum.padStart(3, '0');
    const nowIso = new Date().toISOString();

    const toddSet = new Set(getToddWinningNumbers(formattedNum));

    setVouchers(prev =>
      prev.map(v => {
        if (v.roundId !== activeRound.id || v.status === 'cancelled' || (v as any).deletedAt) {
          return v;
        }
        let hasWin = false;
        const updatedItems = v.items.map(item => {
          const itemNum = String(item.number || '').trim().padStart(3, '0');
          if (itemNum === formattedNum) {
            hasWin = true;
            return { ...item, isWon: true, wonAmount: calculatePayout(item.amount, mult) };
          }
          if (toddMult > 0 && toddSet.has(itemNum)) {
            hasWin = true;
            return { ...item, isWon: true, wonAmount: calculatePayout(item.amount, toddMult) };
          }
          return { ...item, isWon: false, wonAmount: 0 };
        });
        return { ...v, status: hasWin ? 'settled' : 'active', items: updatedItems, updatedAt: nowIso };
      })
    );

    setForwardSlips(prev =>
      prev.map(f => {
        if (f.roundId === activeRound.id && !(f as any).deletedAt) {
          const payout = calculate3DForwardMasterPayout([f], formattedNum, mult, toddMult);
          return { ...f, actualPayout: payout, updatedAt: nowIso };
        }
        return f;
      })
    );

    setRounds(prev =>
      prev.map(r =>
        r.id === activeRound.id
          ? {
              ...r,
              status: 'settled',
              winningNumber: formattedNum,
              multiplier: mult,
              toddMultiplier: toddMult,
              commissionRate: settings.defaultCommissionRate ?? 0,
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
  }, [activeRound, activeRoundId, settings.defaultMultiplier, settings.defaultToddMultiplier, settings.defaultCommissionRate]);

  const clearWinningSettlement = useCallback((targetRoundId?: string) => {
    const resolvedRound = rounds.find(r => r.id === (targetRoundId || activeRound?.id));
    if (!resolvedRound) return;
    assertDateOpen('3D', resolvedRound.drawDate, 'ပေါက်ဂဏန်း ပယ်ဖျက်ခြင်း');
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

  const exportToExcel = useCallback(() => {
    if (!activeRound) return;
    const isFrozen = activeRound.status === 'settled' || activeRound.status === 'closed' || !!activeRound.winningNumber;
    const mult = isFrozen && typeof activeRound.multiplier === 'number' && activeRound.multiplier > 0
      ? activeRound.multiplier
      : (settings.defaultMultiplier ?? 0);
    const toddMult = isFrozen && typeof activeRound.toddMultiplier === 'number' && activeRound.toddMultiplier >= 0
      ? activeRound.toddMultiplier
      : (settings.defaultToddMultiplier ?? 0);
    exportLotteryDataToExcel(
      activeRound,
      activeRoundVouchers,
      activeRoundForwardSlips,
      aggregates as any,
      activeRound.winningNumber,
      mult,
      toddMult
    );
  }, [activeRound, aggregates, activeRoundVouchers, activeRoundForwardSlips, settings.defaultMultiplier, settings.defaultToddMultiplier]);

  const resetToSampleData = useCallback(() => {
    setSettingsState(DEFAULT_SETTINGS);
    const freshRounds = sort3DRoundsCanonical(
      generateUpToDate3DRounds(
        DEFAULT_SETTINGS.defaultMultiplier,
        DEFAULT_SETTINGS.defaultToddMultiplier,
        DEFAULT_SETTINGS.defaultCommissionRate
      )
    );
    setRounds(freshRounds);
    if (freshRounds.length > 0) setActiveRoundIdState(freshRounds[0].id);
    setVouchers([]);
    setForwardSlips([]);
    setLimits(INITIAL_LIMITS);
    setBlockedNumbers(INITIAL_BLOCKED);
    setBlockedBetLogs([]);
    clearRawClipsByCategory('3d');
    pruneRoundCommissionKeys('3d');
  }, []);

  const clearAllData = useCallback(() => {
    setVouchers([]);
    setForwardSlips([]);
    setLimits({});
    setBlockedNumbers({});
    setBlockedBetLogs([]);
    clearRawClipsByCategory('3d');
    pruneRoundCommissionKeys('3d');
  }, []);

  const exportJSONBackup = useCallback(() => {
    const backupObj = {
      app: '3D Ledger Pro',
      version: '2.0',
      exportedAt: new Date().toISOString(),
      storageType: '3D_LOTTERY_ISOLATED',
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

  const importJSONBackup = useCallback((jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const data = parsed.data || parsed;

      if (data.settings && typeof data.settings === 'object') {
        setSettingsState({ ...DEFAULT_SETTINGS, ...data.settings });
      }

      if (Array.isArray(data.rounds)) {
        setRounds(data.rounds);
      }

      if (data.activeRoundId) setActiveRoundIdState(data.activeRoundId);
      if (Array.isArray(data.vouchers)) setVouchers(data.vouchers);
      if (Array.isArray(data.forwardSlips)) setForwardSlips(data.forwardSlips);
      if (data.limits && typeof data.limits === 'object') setLimits(data.limits);
      if (data.blockedNumbers && typeof data.blockedNumbers === 'object') setBlockedNumbers(data.blockedNumbers);
      if (Array.isArray(data.blockedBetLogs)) setBlockedBetLogs(data.blockedBetLogs);

      return true;
    } catch (err) {
      console.error('Failed to import 3D backup:', err);
      return false;
    }
  }, []);

  const importRoundWithVouchers = useCallback((roundData: Omit<DrawRound, 'id'>, importedVouchers: Voucher[]) => {
    assertDateOpen('3D', roundData.drawDate, 'Excel ပွဲစဉ်တင်သွင်းခြင်း');
    const existingRound = rounds.find(r => r.drawDate === roundData.drawDate);
    const targetRoundId = existingRound ? existingRound.id : generateUUID();
    const nowIso = new Date().toISOString();

    const shouldSettle = Boolean(roundData.winningNumber && roundData.status === 'settled');
    const mult = typeof roundData.multiplier === 'number' && roundData.multiplier > 0
      ? roundData.multiplier
      : (typeof settings.defaultMultiplier === 'number' ? settings.defaultMultiplier : 0);
    const toddMult = typeof roundData.toddMultiplier === 'number' && roundData.toddMultiplier >= 0
      ? roundData.toddMultiplier
      : (typeof settings.defaultToddMultiplier === 'number' ? settings.defaultToddMultiplier : 0);

    if (shouldSettle && (!mult || mult <= 0)) {
      throw new Error('Settings တွင် ပေါက်ကြေးအဆ (Multiplier) ဦးစွာ သတ်မှတ်ပါ');
    }

    const formattedWin = shouldSettle ? roundData.winningNumber!.padStart(3, '0') : undefined;
    const toddSet = formattedWin ? new Set(getToddWinningNumbers(formattedWin)) : null;

    if (!existingRound) {
      const newRound: DrawRound = {
        ...roundData,
        id: targetRoundId,
        status: shouldSettle ? 'settled' : roundData.status,
        winningNumber: formattedWin ?? roundData.winningNumber,
        multiplier: mult || roundData.multiplier,
        toddMultiplier: toddMult,
        settledAt: shouldSettle ? nowIso : undefined,
        firstSettledAt: shouldSettle ? nowIso : undefined,
        updatedAt: nowIso
      } as DrawRound;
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
                toddMultiplier: toddMult,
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
      const merged = merge3DVouchersNoDuplicates(prev, stampedVouchers).merged;
      if (!shouldSettle || !formattedWin || !toddSet) return merged;
      return merged.map(v => {
        if (v.roundId !== targetRoundId || v.status === 'cancelled' || (v as any).deletedAt) return v;
        let hasWin = false;
        const updatedItems = v.items.map(item => {
          const itemNum = String(item.number || '').trim().padStart(3, '0');
          if (itemNum === formattedWin) {
            hasWin = true;
            return { ...item, isWon: true, wonAmount: calculatePayout(item.amount, mult) };
          }
          if (toddMult > 0 && toddSet.has(itemNum)) {
            hasWin = true;
            return { ...item, isWon: true, wonAmount: calculatePayout(item.amount, toddMult) };
          }
          return { ...item, isWon: false, wonAmount: 0 };
        });
        return { ...v, status: hasWin ? 'settled' : 'active', items: updatedItems, updatedAt: nowIso };
      });
    });

    if (shouldSettle && formattedWin) {
      setForwardSlips(prev =>
        prev.map(f => {
          if (f.roundId === targetRoundId && !(f as any).deletedAt) {
            const payout = calculate3DForwardMasterPayout([f], formattedWin, mult, toddMult);
            return { ...f, actualPayout: payout, updatedAt: nowIso };
          }
          return f;
        })
      );
    }
  }, [rounds, settings.defaultMultiplier, settings.defaultToddMultiplier]);

  if (!migrationDone) return null;

  return (
    <LotteryContext.Provider
      value={{
        settings,
        updateSettings,
        rounds,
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
    </LotteryContext.Provider>
  );
};
