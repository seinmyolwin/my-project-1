import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { PeriodClosing, GameType } from '../types';
import { STORAGE_KEYS, loadStoredData, saveBatchTransactional, saveStoredData } from '../utils/storage';
import { generateUUID, createRestorePoint } from '../utils/restorePoints';
import { periodRecordsHash, verifyClosedPeriods } from '../utils/periodGuard';
import { verifyOwnerPassword, hashPassword } from '../utils/securityUtils';

interface PeriodContextType {
  periodClosings: PeriodClosing[];
  isPeriodClosed: (game: GameType, date: string) => boolean;
  closePeriod: (period: Partial<PeriodClosing> & { game: GameType; periodStart: string; periodEnd: string; totals: any }) => Promise<PeriodClosing>;
  reopenPeriod: (id: string, pin: string, reason: string) => Promise<boolean>;
  /** ids of closings whose stored hash no longer matches the records (tamper detected) */
  tamperedPeriodIds: string[];
}

const PeriodContext = createContext<PeriodContextType | undefined>(undefined);

export const PeriodProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [periodClosings, setPeriodClosings] = useState<PeriodClosing[]>(() =>
    loadStoredData(STORAGE_KEYS.PERIOD_CLOSINGS, [])
  );

  const didMountClosingsRef = useRef(false);
  useEffect(() => {
    if (!didMountClosingsRef.current) {
      didMountClosingsRef.current = true;
      return;
    }
    const ok = saveStoredData(STORAGE_KEYS.PERIOD_CLOSINGS, periodClosings);
    if (!ok) {
      console.error('[PeriodContext] Failed to persist periodClosings update.');
    }
  }, [periodClosings]);

  const isPeriodClosed = useCallback((game: GameType, date: string) => {
    return periodClosings.some(pc => 
      pc.game === game && date >= pc.periodStart && date <= pc.periodEnd
    );
  }, [periodClosings]);

  const closePeriod = useCallback(async (periodData: Partial<PeriodClosing> & { game: GameType; periodStart: string; periodEnd: string; totals: any }): Promise<PeriodClosing> => {
    // 1. Create restore point before closing period
    try {
      await createRestorePoint('before-period-close', { game: periodData.game, start: periodData.periodStart, end: periodData.periodEnd });
    } catch {
      // safe fallback
    }

    const contentHash = await periodRecordsHash(periodData.game, periodData.periodStart, periodData.periodEnd);
    const newClosing: PeriodClosing = {
      id: generateUUID(),
      closedAt: new Date().toISOString(),
      ...periodData,
      game: periodData.game,
      periodStart: periodData.periodStart,
      periodEnd: periodData.periodEnd,
      totals: periodData.totals,
      contentHash,
      contentHashVersion: 2
    } as PeriodClosing;

    const nextClosings = [...periodClosings, newClosing];
    const saved = saveStoredData(STORAGE_KEYS.PERIOD_CLOSINGS, nextClosings);
    if (!saved) {
      throw new Error('စာရင်းပိတ်မှတ်တမ်းကို Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }

    setPeriodClosings(nextClosings);
    return newClosing;
  }, [periodClosings]);

  const reopenPeriod = useCallback(async (id: string, pin: string, reason: string): Promise<boolean> => {
    if (!verifyOwnerPassword(pin)) {
      throw new Error('Owner PIN Code မမှန်ကန်ပါ');
    }
    if (!reason || !reason.trim()) {
      throw new Error('ပြန်ဖွင့်ရန် အကြောင်းပြချက် ထည့်ပါ');
    }

    const target = periodClosings.find(pc => pc.id === id);
    if (!target) return false;

    const pinHash = await hashPassword(pin);
    const auditLogItem = {
      id: generateUUID(),
      periodId: id,
      reopenedAt: new Date().toISOString(),
      reason,
      previousHash: target.contentHash,
      pinHash
    };

    const existingLogs = loadStoredData<any[]>('shwe_period_reopen_audit_log', []);
    const nextLogs = Array.isArray(existingLogs) ? [...existingLogs, auditLogItem] : [auditLogItem];
    const nextClosings = periodClosings.filter(pc => pc.id !== id);

    const saved = saveBatchTransactional({
      shwe_period_reopen_audit_log: nextLogs,
      [STORAGE_KEYS.PERIOD_CLOSINGS]: nextClosings
    });
    if (!saved) {
      throw new Error('ကာလပြန်ဖွင့် Audit Log နှင့် စာရင်းသိမ်းဆည်းမှု မအောင်မြင်ပါ');
    }

    setPeriodClosings(nextClosings);
    return true;
  }, [periodClosings]);

  const [tamperedPeriodIds, setTampered] = useState<string[]>([]);
  useEffect(() => {
    verifyClosedPeriods().then(setTampered).catch(() => setTampered([]));
  }, [periodClosings]);

  return (
    <PeriodContext.Provider value={{ periodClosings, isPeriodClosed, closePeriod, reopenPeriod, tamperedPeriodIds }}>
      {children}
    </PeriodContext.Provider>
  );
};

export const usePeriod = () => {
  const context = useContext(PeriodContext);
  if (!context) throw new Error('usePeriod must be used within a PeriodProvider');
  return context;
};

