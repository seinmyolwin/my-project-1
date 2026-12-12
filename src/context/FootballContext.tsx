import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  FootballMatch,
  FootballSlip,
  FootballForwardSlip,
  FootballSettings,
  FootballSummary,
  FootballLeague
} from '../types';
import {
  DEFAULT_FOOTBALL_SETTINGS,
  DEFAULT_FOOTBALL_LEAGUES,
  INITIAL_FOOTBALL_MATCHES,
  INITIAL_FOOTBALL_SLIPS,
  INITIAL_FOOTBALL_FORWARD_SLIPS,
  STORAGE_KEYS,
  loadStoredData,
  saveStoredData,
  saveMultipleAtomic
} from '../utils/storage';
import { createTombstone } from '../utils/tombstoneUtils';
import { generateUUID } from '../utils/restorePoints';
import { getDeviceShortCode } from '../utils/deviceId';

import { calculateSlipSettlement, exportFootballDataToExcel } from '../utils/footballUtils';
import { generateSubmissionFingerprint, isDuplicateSubmission } from '../utils/transactionUtils';
import { getLocalDateString, safeRound, toLocalDateKey } from '../utils/moneyUtils';
import { assertDateOpen, dateOfRound, isDateClosed } from '../utils/periodGuard';
import {
  getUplineCommission,
  getUplineCommissionRates,
  getAllRoundUplineCommissions,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions,
  COMMISSION_UPDATED_EVENT
} from '../utils/commissionUtils';
import { getResolvedVoucherCommission, getResolvedForwardCommission } from '../utils/statementUtils';
import { TELEGRAM_STORAGE_KEYS } from '../utils/backupUtils';
import { updateTelegramOrderOnServer } from '../utils/telegramIntegration';
import { deleteFootballSlipsAndForwardsBatch } from '../utils/orphanCleanupUtils';
import { sortFootballMatchesCanonical } from '../utils/roundSortUtils';


interface FootballContextType {
  settings: FootballSettings;
  updateSettings: (newSettings: Partial<FootballSettings>) => void;
  matches: FootballMatch[];
  activeDate: string;
  setActiveDate: (date: string) => void;
  createMatch: (match: Omit<FootballMatch, 'id'>) => FootballMatch;
  updateMatch: (id: string, data: Partial<FootballMatch>) => void;
  deleteMatch: (id: string, reason: string) => void;

  setMatchScore: (id: string, homeScore: number, awayScore: number) => void;

  // Leagues & Teams Management
  leagues: FootballLeague[];
  allTeams: string[];
  addLeague: (name: string, initialTeams?: string[]) => FootballLeague;
  updateLeague: (id: string, name: string) => void;
  deleteLeague: (id: string) => void;
  addTeamToLeague: (leagueIdOrName: string, teamName: string) => void;
  updateTeamInLeague: (leagueId: string, oldTeamName: string, newTeamName: string) => void;
  deleteTeamFromLeague: (leagueId: string, teamName: string) => void;
  resetLeaguesToDefault: () => void;

  slips: FootballSlip[];
  activeDateSlips: FootballSlip[];
  addSlip: (slip: Omit<FootballSlip, 'id' | 'slipNo' | 'createdAt'>) => FootballSlip;
  updateSlip: (id: string, data: Partial<FootballSlip>) => void;
  deleteSlip: (id: string, reason?: string) => void;
  deleteSlipsBatch: (slipIds: string[], forwardIds?: string[], reason?: string) => number;

  forwardSlips: FootballForwardSlip[];
  activeDateForwardSlips: FootballForwardSlip[];
  addForwardSlip: (slip: Omit<FootballForwardSlip, 'id' | 'slipNo' | 'createdAt'>) => FootballForwardSlip;
  deleteForwardSlip: (id: string, reason?: string) => void;

  settleMatches: (customMatches?: FootballMatch[]) => void;
  summary: FootballSummary;
  exportToExcel: () => void;
  resetToSampleData: () => void;
  clearAllData: () => void;
  exportJSONBackup: () => string;
  importJSONBackup: (jsonString: string) => boolean;
}

const FootballContext = createContext<FootballContextType | undefined>(undefined);

export const FootballProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Core State with LocalStorage Persistence (Strictly Football Keys)
  const [settings, setSettingsState] = useState<FootballSettings>(() =>
    loadStoredData(STORAGE_KEYS.SETTINGS_FOOTBALL, DEFAULT_FOOTBALL_SETTINGS)
  );

  const [rawMatches, setMatches] = useState<FootballMatch[]>(() =>
    loadStoredData(STORAGE_KEYS.MATCHES_FOOTBALL, INITIAL_FOOTBALL_MATCHES)
  );
  const matches = useMemo(() => sortFootballMatchesCanonical(rawMatches.filter(m => !(m as any).deletedAt)), [rawMatches]);

  const [activeDate, setActiveDateState] = useState<string>(() => {
    const saved = loadStoredData<string>(STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, '');
    if (saved) return saved;
    return getLocalDateString();
  });

  const [rawSlips, setSlips] = useState<FootballSlip[]>(() => {
    const raw = loadStoredData<FootballSlip[]>(STORAGE_KEYS.SLIPS_FOOTBALL, []);
    return raw || [];
  });
  const slips = useMemo(() => rawSlips.filter(x => !(x as any).deletedAt && x.status !== 'cancelled'), [rawSlips]);

  const [rawForwardSlips, setForwardSlips] = useState<FootballForwardSlip[]>(() =>
    loadStoredData<FootballForwardSlip[]>(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, [])
  );
  const forwardSlips = useMemo(() => rawForwardSlips.filter(f => !(f as any).deletedAt), [rawForwardSlips]);

  const [rawLeagues, setLeagues] = useState<FootballLeague[]>(() =>
    loadStoredData(STORAGE_KEYS.LEAGUES_FOOTBALL, DEFAULT_FOOTBALL_LEAGUES)
  );
  const leagues = useMemo(() => rawLeagues.filter(l => !(l as any).deletedAt), [rawLeagues]);

  // Sync to localStorage ONLY after initial mount (prevents clobbering _backup on startup)
  const mountedSettingsRef = useRef(false);
  useEffect(() => {
    if (!mountedSettingsRef.current) {
      mountedSettingsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.SETTINGS_FOOTBALL, settings);
  }, [settings]);

  const mountedMatchesRef = useRef(false);
  useEffect(() => {
    if (!mountedMatchesRef.current) {
      mountedMatchesRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.MATCHES_FOOTBALL, rawMatches);
  }, [rawMatches]);

  const mountedActiveDateRef = useRef(false);
  useEffect(() => {
    if (!mountedActiveDateRef.current) {
      mountedActiveDateRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.ACTIVE_DATE_FOOTBALL, activeDate);
  }, [activeDate]);

  const mountedSlipsRef = useRef(false);
  useEffect(() => {
    if (!mountedSlipsRef.current) {
      mountedSlipsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.SLIPS_FOOTBALL, rawSlips);
  }, [rawSlips]);

  const mountedForwardsRef = useRef(false);
  useEffect(() => {
    if (!mountedForwardsRef.current) {
      mountedForwardsRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, rawForwardSlips);
  }, [rawForwardSlips]);

  const mountedLeaguesRef = useRef(false);
  useEffect(() => {
    if (!mountedLeaguesRef.current) {
      mountedLeaguesRef.current = true;
      return;
    }
    saveStoredData(STORAGE_KEYS.LEAGUES_FOOTBALL, rawLeagues);
  }, [rawLeagues]);

  // Combined sorted list of all unique team names across leagues
  const allTeams = useMemo(() => {
    const set = new Set<string>();
    leagues.forEach(l => {
      l.teams.forEach(t => {
        if (t && t.trim()) set.add(t.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [leagues]);

  const addLeague = useCallback((name: string, initialTeams: string[] = []) => {
    const trimmed = name.trim();
    if (!trimmed) return leagues[0];
    const newLeague: FootballLeague = {
      id: generateUUID(),
      name: trimmed,
      teams: initialTeams.filter(t => t && t.trim())
    };
    setLeagues(prev => [...prev, newLeague]);
    return newLeague;
  }, [leagues]);

  const updateLeague = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setLeagues(prev => prev.map(l => l.id === id ? { ...l, name: trimmed } : l));
  }, []);

  const deleteLeague = useCallback((id: string) => {
    const targetLeague = leagues.find(l => l.id === id);
    if (!targetLeague) return;

    const nowIso = new Date().toISOString();
    const updatedLeagues = rawLeagues.map(l => l.id === id ? ({ ...l, deletedAt: nowIso, deletedReason: 'league-deleted' } as any) : l);
    const matchesToDelete = matches.filter(m => m.league === targetLeague.name || (m as any).leagueId === id);
    const matchIdsToDelete = new Set(matchesToDelete.map(m => m.id));

    const updatedMatches = rawMatches.map(m => matchIdsToDelete.has(m.id) ? ({ ...m, deletedAt: nowIso, deletedReason: 'league-deleted' } as any) : m);
    const matchesMap = updatedMatches
      .filter(m => !(m as any).deletedAt)
      .reduce((acc, m) => {
        acc[m.id] = m;
        return acc;
      }, {} as { [id: string]: FootballMatch });

    const settledSlipIds = new Set<string>();
    const updatedSlips = rawSlips.map(slip => {
      if (slip.status === 'cancelled') return slip;

      const hasAffected = slip.selections.some(s => matchIdsToDelete.has(s.matchId));
      let workingSlip = slip;
      if (hasAffected) {
        workingSlip = {
          ...slip,
          selections: slip.selections.map(s =>
            matchIdsToDelete.has(s.matchId) ? { ...s, outcome: 'void' as const, odds: 1.0 } : s
          )
        };
      }

      const res = calculateSlipSettlement(workingSlip, matchesMap);
      if (res.outcome !== 'pending') {
        settledSlipIds.add(workingSlip.id);
        return {
          ...workingSlip,
          status: 'settled' as const,
          outcome: res.outcome,
          actualPayout: res.actualPayout,
          selections: res.evaluatedSelections
        };
      }

      return {
        ...workingSlip,
        status: 'active' as const,
        outcome: 'pending' as const,
        actualPayout: undefined,
        selections: res.evaluatedSelections
      };
    });

    const updatedSlipMap = new Map<string, FootballSlip>();
    const updatedSlipByNo = new Map<string, FootballSlip>();
    updatedSlips.forEach(s => {
      updatedSlipMap.set(s.id, s);
      if (s.slipNo) updatedSlipByNo.set(s.slipNo, s);
    });

    const updatedFwds = rawForwardSlips.map(fwd => {
      const parentSlip =
        (fwd.slipId ? updatedSlipMap.get(fwd.slipId) : undefined) ||
        (fwd.slipNo ? updatedSlipByNo.get(fwd.slipNo) : undefined);
      if (!parentSlip) return fwd;
      if (parentSlip.status === 'settled' && settledSlipIds.has(parentSlip.id)) {
        let fwdPayout = 0;
        const pStake = Number(parentSlip.stakeAmount) || 0;
        if (pStake > 0) {
          const mult = (parentSlip.actualPayout || 0) / pStake;
          fwdPayout = safeRound((fwd.stakeAmount || 0) * mult);
        }
        return { ...fwd, status: 'settled' as const, actualPayout: fwdPayout };
      }
      if (parentSlip.status === 'active') {
        return { ...fwd, status: 'active' as const, actualPayout: undefined };
      }
      return fwd;
    });

    const toSave: Record<string, any> = {
      [STORAGE_KEYS.LEAGUES_FOOTBALL]: updatedLeagues,
      [STORAGE_KEYS.MATCHES_FOOTBALL]: updatedMatches,
      [STORAGE_KEYS.SLIPS_FOOTBALL]: updatedSlips,
      [STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL]: updatedFwds
    };

    let rawClipsChanged = false;
    try {
      const parsed = loadStoredData<any[]>('shwe_mingalar_copied_raw_texts', []);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const remainingRawClips = parsed.map((c: any) => {
          if (c && matchIdsToDelete.has(c.matchId) && !c.deletedAt) {
            rawClipsChanged = true;
            return { ...c, deletedAt: nowIso, deletedReason: 'league-deleted' };
          }
          return c;
        });
        if (rawClipsChanged) {
          toSave['shwe_mingalar_copied_raw_texts'] = remainingRawClips;
        }
      }
    } catch {
      // ignore malformed raw clips without overwriting
    }

    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('လိဂ်ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
    if (rawClipsChanged && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
    }

    setLeagues(updatedLeagues);
    setMatches(updatedMatches);
    setSlips(updatedSlips);
    setForwardSlips(updatedFwds);
  }, [rawLeagues, rawMatches, rawSlips, rawForwardSlips, matches, slips, forwardSlips]);

  const addTeamToLeague = useCallback((leagueIdOrName: string, teamName: string) => {
    const trimmedTeam = teamName.trim();
    if (!trimmedTeam) return;

    setLeagues(prev => {
      // Find league by id or name
      const targetIdx = prev.findIndex(l => l.id === leagueIdOrName || l.name.toLowerCase() === leagueIdOrName.toLowerCase());
      if (targetIdx === -1) {
        // Create new league if not found
        const newL: FootballLeague = {
          id: `league-${Date.now()}`,
          name: leagueIdOrName.trim() || 'Custom League',
          teams: [trimmedTeam]
        };
        return [...prev, newL];
      }

      const target = prev[targetIdx];
      if (target.teams.some(t => t.toLowerCase() === trimmedTeam.toLowerCase())) {
        return prev; // already exists
      }

      const updated = [...prev];
      updated[targetIdx] = {
        ...target,
        teams: [...target.teams, trimmedTeam]
      };
      return updated;
    });
  }, []);

  const updateTeamInLeague = useCallback((leagueId: string, oldTeamName: string, newTeamName: string) => {
    const trimmedNew = newTeamName.trim();
    if (!trimmedNew) return;
    setLeagues(prev =>
      prev.map(l => {
        if (l.id !== leagueId) return l;
        return {
          ...l,
          teams: l.teams.map(t => (t === oldTeamName ? trimmedNew : t))
        };
      })
    );
    // Also update existing matches containing this team name
    setMatches(prev =>
      prev.map(m => {
        let updatedHome = m.homeTeam;
        let updatedAway = m.awayTeam;
        if (m.homeTeam === oldTeamName) updatedHome = trimmedNew;
        if (m.awayTeam === oldTeamName) updatedAway = trimmedNew;
        if (updatedHome !== m.homeTeam || updatedAway !== m.awayTeam) {
          return {
            ...m,
            homeTeam: updatedHome,
            awayTeam: updatedAway
          };
        }
        return m;
      })
    );
  }, []);

  const deleteTeamFromLeague = useCallback((leagueId: string, teamName: string) => {
    setLeagues(prev =>
      prev.map(l => {
        if (l.id !== leagueId) return l;
        return {
          ...l,
          teams: l.teams.filter(t => t !== teamName)
        };
      })
    );
  }, []);

  const resetLeaguesToDefault = useCallback(() => {
    setLeagues(DEFAULT_FOOTBALL_LEAGUES);
  }, []);

  const updateSettings = useCallback((newSettings: Partial<FootballSettings>) => {
    setSettingsState(prev => ({ ...prev, ...newSettings }));
  }, []);

  const setActiveDate = useCallback((date: string) => {
    setActiveDateState(date);
  }, []);

  const activeDateSlips = useMemo(() => {
    return slips.filter(s => s.roundDate === activeDate && s.status !== 'cancelled');
  }, [slips, activeDate]);

  const activeDateForwardSlips = useMemo(() => {
    return forwardSlips.filter(f => f.roundDate === activeDate);
  }, [forwardSlips, activeDate]);

  // Automated match results settlement for all active tickets
  const settleMatches = useCallback((customMatches?: FootballMatch[]) => {
    const targetMatches = (customMatches || matches).filter(m => !(m as any).deletedAt);
    const matchesMap = targetMatches.reduce((acc, m) => {
      acc[m.id] = m;
      return acc;
    }, {} as { [id: string]: FootballMatch });

    let anyWon = false;
    const evaluatedSlipMap = new Map<string, FootballSlip>();

    const nowIso = new Date().toISOString();
    setSlips(prevSlips =>
      prevSlips.map(slip => {
        // Never settle cancelled tickets or tickets inside a closed period
        const slipDate = toLocalDateKey(slip.roundDate) || toLocalDateKey(slip.createdAt);
        if (slip.status === 'cancelled' || (slip as any).deletedAt || isDateClosed('FB', slipDate)) {
          return slip;
        }

        const res = calculateSlipSettlement(slip, matchesMap);
        if (res.outcome !== 'pending') {
          if (res.outcome === 'won' || res.outcome === 'half_won') {
            anyWon = true;
          }
          const updatedSlip: FootballSlip = {
            ...slip,
            status: 'settled',
            outcome: res.outcome,
            actualPayout: res.actualPayout,
            selections: res.evaluatedSelections,
            updatedAt: nowIso
          } as FootballSlip;
          evaluatedSlipMap.set(slip.id, updatedSlip);
          return updatedSlip;
        }

        // If match was deleted or score was reset/invalidated, revert to active and reset payout
        const revertedSlip: FootballSlip = {
          ...slip,
          status: 'active',
          outcome: 'pending',
          actualPayout: undefined,
          selections: res.evaluatedSelections,
          updatedAt: nowIso
        } as FootballSlip;
        evaluatedSlipMap.set(slip.id, revertedSlip);
        return revertedSlip;
      })
    );

    // Always synchronize associated forward slips (settle or revert to active when scores change/reset)
    const evaluatedByNo = new Map<string, FootballSlip>();
    evaluatedSlipMap.forEach(s => {
      if (s.slipNo) evaluatedByNo.set(s.slipNo, s);
    });
    setForwardSlips(prevFwds =>
      prevFwds.map(fwd => {
        if ((fwd as any).deletedAt) return fwd;
        const parentSlip =
          (fwd.slipId ? evaluatedSlipMap.get(fwd.slipId) : undefined) ||
          (fwd.slipNo ? evaluatedByNo.get(fwd.slipNo) : undefined);

        if (!parentSlip) return fwd;

        if (parentSlip.status === 'settled') {
          let fwdPayout = 0;
          if (parentSlip.stakeAmount > 0) {
            const multiplier = (parentSlip.actualPayout || 0) / parentSlip.stakeAmount;
            fwdPayout = safeRound(fwd.stakeAmount * multiplier);
          }
          return {
            ...fwd,
            status: 'settled' as const,
            actualPayout: fwdPayout,
            updatedAt: nowIso
          } as FootballForwardSlip;
        }

        return {
          ...fwd,
          status: 'active' as const,
          actualPayout: undefined,
          updatedAt: nowIso
        } as FootballForwardSlip;
      })
    );

    if (anyWon) {
      try {
        confetti({
          particleCount: 75,
          spread: 60,
          origin: { y: 0.6 }
        });
      } catch (e) {
        // Safe fail
      }
    }
  }, [matches, slips]);

  const createMatch = useCallback((matchData: Omit<FootballMatch, 'id'>) => {
    const nowIso = new Date().toISOString();
    const newMatch: FootballMatch = {
      ...matchData,
      id: generateUUID(),
      updatedAt: nowIso
    } as FootballMatch;
    setMatches(prev => [newMatch, ...prev]);
    return newMatch;
  }, []);

  const updateMatch = useCallback((id: string, data: Partial<FootballMatch>) => {
    const nowIso = new Date().toISOString();
    setMatches(prev => {
      const updated = prev.map(m => (m.id === id ? { ...m, ...data, updatedAt: nowIso } : m));
      settleMatches(updated);
      return updated;
    });
  }, [settleMatches]);

  const deleteMatch = useCallback((id: string, reason: string = 'user-deleted') => {
    const targetMatch = rawMatches.find(m => m.id === id);
    if (targetMatch?.matchDate) {
      assertDateOpen('FB', targetMatch.matchDate, 'ပွဲစဉ်ဖျက်ခြင်း');
    }
    const nowIso = new Date().toISOString();
    const updatedMatches = rawMatches.map(m =>
      m.id === id ? ({ ...m, ...createTombstone(reason), updatedAt: nowIso } as any) : m
    );
    const activeMatchesMap = updatedMatches
      .filter(m => !(m as any).deletedAt)
      .reduce((acc, m) => {
        acc[m.id] = m;
        return acc;
      }, {} as { [id: string]: FootballMatch });

    const deletedSingleSlipIds = new Set<string>();
    const deletedSingleSlipNos = new Set<string>();
    const updatedSlipMap = new Map<string, FootballSlip>();
    const updatedSlipByNo = new Map<string, FootballSlip>();

    const updatedSlips = rawSlips.map(slip => {
      if ((slip as any).deletedAt || slip.status === 'cancelled') return slip;
      const slipDate = toLocalDateKey(slip.roundDate) || toLocalDateKey(slip.createdAt);
      if (isDateClosed('FB', slipDate)) return slip;

      const hasMatch = slip.selections.some(s => s.matchId === id);
      if (!hasMatch) return slip;

      const onlyThisMatch = slip.selections.length > 0 && slip.selections.every(s => s.matchId === id);
      if (onlyThisMatch) {
        deletedSingleSlipIds.add(slip.id);
        if (slip.slipNo) deletedSingleSlipNos.add(slip.slipNo);
        return {
          ...slip,
          status: 'cancelled' as const,
          deletedAt: nowIso,
          deletedReason: reason,
          deletedBy: 'user',
          updatedAt: nowIso
        } as any;
      }

      const workingSlip: FootballSlip = {
        ...slip,
        selections: slip.selections.map(s =>
          s.matchId === id ? { ...s, outcome: 'void' as const, odds: 1.0 } : s
        )
      };
      const res = calculateSlipSettlement(workingSlip, activeMatchesMap);
      const nextSlip: FootballSlip = res.outcome !== 'pending'
        ? {
            ...workingSlip,
            status: 'settled' as const,
            outcome: res.outcome,
            actualPayout: res.actualPayout,
            selections: res.evaluatedSelections,
            updatedAt: nowIso
          } as FootballSlip
        : {
            ...workingSlip,
            status: 'active' as const,
            outcome: 'pending' as const,
            actualPayout: undefined,
            selections: res.evaluatedSelections,
            updatedAt: nowIso
          } as FootballSlip;
      updatedSlipMap.set(nextSlip.id, nextSlip);
      if (nextSlip.slipNo) updatedSlipByNo.set(nextSlip.slipNo, nextSlip);
      return nextSlip;
    });

    const updatedFwds = rawForwardSlips.map(fwd => {
      if ((fwd as any).deletedAt) return fwd;
      const matchesDeletedParent =
        (fwd.slipId && deletedSingleSlipIds.has(fwd.slipId)) ||
        (fwd.slipNo && deletedSingleSlipNos.has(fwd.slipNo));
      if (matchesDeletedParent) {
        return {
          ...fwd,
          deletedAt: nowIso,
          deletedReason: reason,
          deletedBy: 'user',
          updatedAt: nowIso
        } as any;
      }

      const parentSlip =
        (fwd.slipId ? updatedSlipMap.get(fwd.slipId) : undefined) ||
        (fwd.slipNo ? updatedSlipByNo.get(fwd.slipNo) : undefined);
      if (!parentSlip) return fwd;

      if (parentSlip.status === 'settled') {
        const pStake = Number(parentSlip.stakeAmount) || 0;
        const mult = pStake > 0 ? (parentSlip.actualPayout || 0) / pStake : 0;
        return {
          ...fwd,
          status: 'settled' as const,
          actualPayout: safeRound((fwd.stakeAmount || 0) * mult),
          updatedAt: nowIso
        } as FootballForwardSlip;
      }
      return {
        ...fwd,
        status: 'active' as const,
        actualPayout: undefined,
        updatedAt: nowIso
      } as FootballForwardSlip;
    });

    const toSave: Record<string, any> = {
      [STORAGE_KEYS.MATCHES_FOOTBALL]: updatedMatches,
      [STORAGE_KEYS.SLIPS_FOOTBALL]: updatedSlips,
      [STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL]: updatedFwds
    };

    let rawClipsChanged = false;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const updatedClips = parsed.map((c: any) => {
            if (!c || c.deletedAt) return c;
            const isFBClip = !c.category || c.category === 'football';
            const matchesMatch = c.matchId === id;
            const matchesVoucher =
              (c.voucherNumber && (deletedSingleSlipNos.has(c.voucherNumber) || deletedSingleSlipIds.has(c.voucherNumber))) ||
              (c.id && deletedSingleSlipIds.has(c.id));
            if (isFBClip && (matchesMatch || matchesVoucher)) {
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
      // ignore malformed raw clips
    }

    const resetOrderIds: string[] = [];
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          const updatedOrders = parsed.map((o: any) => {
            const matchedById = o.voucherId && deletedSingleSlipIds.has(o.voucherId);
            const matchedByNote =
              (!o.category || o.category === 'football') &&
              o.notes &&
              Array.from(deletedSingleSlipNos).some((sNo) => sNo && String(o.notes).includes(sNo));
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
      // ignore malformed telegram orders
    }

    const saved = saveMultipleAtomic(toSave);
    if (!saved) {
      throw new Error('ဘောလုံးပွဲစဉ် ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }

    if (rawClipsChanged && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_raw_clips_updated'));
    }
    if (resetOrderIds.length > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shwe_telegram_orders_updated'));
      resetOrderIds.forEach((oid) => {
        updateTelegramOrderOnServer(oid, { status: 'pending_review' }).catch(() => {});
      });
    }

    setMatches(updatedMatches);
    setSlips(updatedSlips);
    setForwardSlips(updatedFwds);
  }, [rawMatches, rawSlips, rawForwardSlips]);

  const setMatchScore = useCallback((id: string, homeScore: number, awayScore: number) => {
    const nowIso = new Date().toISOString();
    setMatches(prev => {
      const updated = prev.map(m =>
        m.id === id
          ? {
              ...m,
              homeScore,
              awayScore,
              status: 'finished' as const,
              updatedAt: nowIso
            }
          : m
      );
      settleMatches(updated);
      return updated;
    });
  }, [settleMatches]);

  const addSlip = useCallback((slipData: Omit<FootballSlip, 'id' | 'slipNo' | 'createdAt'>) => {
    assertDateOpen('FB', slipData.roundDate, 'ဘောင်ချာထည့်ခြင်း');
    // No discounts: every slip is paid at full stake
    slipData = { ...slipData, discountAmount: 0, netPayable: slipData.stakeAmount };
    // Duplicate Protection: Prevent same football slip submit twice within 4 seconds
    const fp = generateSubmissionFingerprint('FOOTBALL_SLIP_SAVE', {
      roundDate: slipData.roundDate,
      customerName: slipData.customerName,
      stakeAmount: slipData.stakeAmount,
      netPayable: slipData.netPayable,
      selections: slipData.selections
    });
    if (isDuplicateSubmission(fp, 4000)) {
      console.warn('Duplicate football slip submission detected and blocked!');
      const existing = slips.find(s =>
        s.roundDate === slipData.roundDate &&
        s.customerName === slipData.customerName &&
        s.stakeAmount === slipData.stakeAmount &&
        JSON.stringify(s.selections) === JSON.stringify(slipData.selections)
      );
      if (existing) return existing;
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('voucher_counter_fb_v1') || localStorage.getItem('voucher_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxSeq = rawSlips.reduce((max, s) => {
      const match = s.slipNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxSeq + 1);
    localStorage.setItem('voucher_counter_fb_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    // Never save customerPhone
    const cleanSlipData = { ...slipData } as any;

    const nowIso = new Date().toISOString();
    const newSlip: FootballSlip = {
      ...cleanSlipData,

      id: generateUUID(),
      slipNo: `${shortCode}-V-${pad}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      lowerCommissionRate: settings.defaultCustomerDiscount ?? 0,
      payoutOdds: slipData.combinedOdds,
      snapshotSource: 'created'
    } as FootballSlip;
    setSlips(prev => [newSlip, ...prev]);
    return newSlip;
  }, [slips, rawSlips, settings.defaultCustomerDiscount]);

  const updateSlip = useCallback((id: string, data: Partial<FootballSlip>) => {
    const existingSlip = rawSlips.find(s => s.id === id);
    if (existingSlip) {
      assertDateOpen('FB', toLocalDateKey(existingSlip.roundDate) || toLocalDateKey(existingSlip.createdAt), 'ဘောင်ချာပြင်ဆင်ခြင်း');
    }
    if (existingSlip && data.customerName && data.customerName !== existingSlip.customerName) {
      try {
        const parsedClips = loadStoredData<any[]>('shwe_mingalar_copied_raw_texts', []);
        if (Array.isArray(parsedClips) && parsedClips.length > 0) {
          let clipsChanged = false;
          const updatedClips = parsedClips.map((c: any) => {
            if (c && (!c.category || c.category === 'football') && (c.voucherNumber === existingSlip.slipNo || c.voucherNumber === id)) {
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
    const nowIso = new Date().toISOString();
    setSlips(prev =>
      prev.map(s => (s.id === id ? { ...s, ...data, updatedAt: nowIso } : s))
    );
  }, [rawSlips]);

  const deleteSlipsBatch = useCallback((slipIds: string[], forwardIds: string[] = [], reason: string = 'user-deleted'): number => {
    const result = deleteFootballSlipsAndForwardsBatch({
      rawSlips,
      rawForwardSlips,
      slipIds,
      forwardIds,
      reason
    });
    if (result.deletedSlips > 0) {
      setSlips(result.updatedSlips);
    }
    if (result.deletedForwards > 0) {
      setForwardSlips(result.updatedForwardSlips);
    }
    return result.deletedSlips + result.deletedForwards;
  }, [rawSlips, rawForwardSlips]);

  const deleteSlip = useCallback((id: string, reason: string = 'user-deleted') => {
    deleteSlipsBatch([id], [], reason);
  }, [deleteSlipsBatch]);

  const addForwardSlip = useCallback((slipData: Omit<FootballForwardSlip, 'id' | 'slipNo' | 'createdAt'>) => {
    assertDateOpen('FB', slipData.roundDate, 'ဒိုင်လွှဲထည့်ခြင်း');
    let finalSlipId = slipData.slipId;
    const anyData = slipData as any;
    if (!finalSlipId && anyData.slipNo) {
      const parent = slips.find(s => s.slipNo === anyData.slipNo);
      if (parent) {
        finalSlipId = parent.id;
      }
    }

    if (finalSlipId) {
      const parentSlip = slips.find(s => s.id === finalSlipId);
      if (parentSlip) {
        const existingForwarded = forwardSlips
          .filter(f => f.slipId === finalSlipId)
          .reduce((sum, f) => sum + f.stakeAmount, 0);
        if (existingForwarded + slipData.stakeAmount > parentSlip.stakeAmount) {
          throw new Error(`ဒိုင်လွှဲငွေ ပမာဏသည် ဘောင်ချာ၏ ထိုးကြေးငွေ (${parentSlip.stakeAmount}) ထက် ကျော်လွန်၍ မရပါ!`);
        }
      }
    }

    const shortCode = getDeviceShortCode();
    let counter = 1;
    try {
      const storedCount = localStorage.getItem('forward_counter_fb_v1') || localStorage.getItem('forward_counter_v1');
      if (storedCount) counter = parseInt(storedCount, 10) + 1;
    } catch {
      // ignore
    }
    const maxSeqFwd = rawForwardSlips.reduce((max, f) => {
      const match = f.slipNo?.match(/\d+$/);
      return match ? Math.max(max, parseInt(match[0], 10)) : max;
    }, 0);
    counter = Math.max(counter, maxSeqFwd + 1);
    localStorage.setItem('forward_counter_fb_v1', String(counter));
    const pad = String(counter).padStart(6, '0');

    const resolvedRate = typeof slipData.commissionRate === 'number'
      ? slipData.commissionRate
      : getUplineCommission(slipData.masterAgentName || '', settings.defaultCommissionRate ?? 0, 'football');
    const resolvedAmount = typeof slipData.commissionAmount === 'number'
      ? slipData.commissionAmount
      : Math.round(((slipData.stakeAmount || 0) * resolvedRate) / 100);

    const nowIso = new Date().toISOString();
    const newSlip: FootballForwardSlip = {
      ...slipData,
      commissionRate: resolvedRate,
      commissionAmount: resolvedAmount,
      slipId: finalSlipId,
      id: generateUUID(),
      slipNo: `${shortCode}-FWDFB-${pad}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      upperCommissionRate: resolvedRate,
      snapshotSource: 'created'
    } as FootballForwardSlip;
    setForwardSlips(prev => [newSlip, ...prev]);
    return newSlip;
  }, [forwardSlips, rawForwardSlips, slips, settings.defaultCommissionRate]);

  const deleteForwardSlip = useCallback((id: string, reason: string = 'user-deleted') => {
    const existingFwd = rawForwardSlips.find(f => f.id === id);
    if (existingFwd) {
      assertDateOpen('FB', toLocalDateKey(existingFwd.roundDate) || toLocalDateKey(existingFwd.createdAt), 'ဒိုင်လွှဲဖျက်ခြင်း');
    }
    const nowIso = new Date().toISOString();
    const updated = rawForwardSlips.map(f => f.id === id ? { ...f, deletedAt: nowIso, deletedReason: reason, updatedAt: nowIso } as any : f);
    const saved = saveMultipleAtomic({
      [STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL]: updated
    });
    if (!saved) {
      throw new Error('ဘောလုံး အထက်တင်စလစ် ဖျက်သိမ်းမှု Storage ထဲသို့ သိမ်းဆည်း၍ မရပါ');
    }
    setForwardSlips(updated);
  }, [rawForwardSlips]);

  const [commissionRevision, setCommissionRevision] = useState(0);
  useEffect(() => {
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
  }, []);

  // Overall financial summary for active date (Unified with statementUtils Single Source of Truth)
  const summary = useMemo<FootballSummary>(() => {
    const globalRates = getCustomerCommissionRates('football');
    const roundRates = getAllRoundCustomerCommissions();
    const uplineGlobalRates = getUplineCommissionRates('football');
    const uplineRoundRates = getAllRoundUplineCommissions();
    const roundKeyFB = `football-${activeDate}`;
    const defaultDownlineFB = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const defaultUplineFB = typeof settings.defaultCommissionRate === 'number' ? settings.defaultCommissionRate : 0;

    let totalStake = 0;
    let totalBodyStake = 0;
    let totalMaungStake = 0;
    let totalDiscount = 0;
    let totalPayout = 0;
    let retainedPayout = 0;
    let wonTicketsCount = 0;
    let lostTicketsCount = 0;
    let pendingTicketsCount = 0;

    activeDateSlips.forEach(s => {
      const resolvedSlip = getResolvedVoucherCommission({
        voucher: s,
        mode: 'football',
        roundKey: roundKeyFB,
        defaultDownlineRate: defaultDownlineFB,
        globalRates,
        roundRates
      });
      const stake = resolvedSlip.gross;
      totalStake += stake;
      totalDiscount += resolvedSlip.amount;

      if (s.slipType === 'body_single') {
        totalBodyStake += stake;
      } else {
        totalMaungStake += stake;
      }

      // Calculate forwarded ratio for this slip
      const forwardedStakeForSlip = activeDateForwardSlips
        .filter(f => f.slipId === s.id || (f.slipNo && f.slipNo === s.slipNo))
        .reduce((sum, f) => sum + f.stakeAmount, 0);
      const forwardRatio = stake > 0 ? Math.min(1, forwardedStakeForSlip / stake) : 0;

      const isSettledOrEvaluated =
        s.status === 'settled' ||
        s.outcome === 'won' ||
        s.outcome === 'half_won' ||
        s.outcome === 'draw' ||
        s.outcome === 'half_lost' ||
        s.outcome === 'lost';
      const actPayout = !isSettledOrEvaluated
        ? 0
        : typeof s.actualPayout === 'number'
        ? s.actualPayout
        : (s.outcome === 'won' || s.outcome === 'half_won')
        ? (s.potentialPayout || 0)
        : 0;
      totalPayout += actPayout;
      retainedPayout += actPayout * (1 - forwardRatio);

      if (s.outcome === 'won' || s.outcome === 'half_won') {
        wonTicketsCount++;
      } else if (s.outcome === 'lost') {
        lostTicketsCount++;
      } else {
        pendingTicketsCount++;
      }
    });

    let totalForwarded = 0;
    let forwardedCommission = 0;
    activeDateForwardSlips.forEach(f => {
      totalForwarded += (f.stakeAmount || (f as any).totalAmount || 0);
      const resolvedFwd = getResolvedForwardCommission({
        forwardSlip: f,
        mode: 'football',
        roundKey: roundKeyFB,
        defaultUplineRate: defaultUplineFB,
        uplineGlobalRates,
        uplineRoundRates
      });
      forwardedCommission += resolvedFwd.amount;
    });

    const netRevenue = totalStake - totalDiscount;
    const netPaid = totalForwarded - forwardedCommission;
    const netProfit = netRevenue - netPaid - retainedPayout;

    return {
      totalStake,
      totalTickets: activeDateSlips.length,
      totalBodyStake,
      totalMaungStake,
      totalDiscount,
      netRevenue,
      totalForwarded,
      forwardedCommission,
      totalPayout,
      retainedPayout,
      netProfit,
      isProfit: netProfit >= 0,
      wonTicketsCount,
      lostTicketsCount,
      pendingTicketsCount
    };
  }, [activeDate, activeDateSlips, activeDateForwardSlips, settings.defaultCustomerDiscount, settings.defaultCommissionRate, commissionRevision]);

  const exportToExcel = useCallback(() => {
    exportFootballDataToExcel(
      activeDate,
      matches,
      activeDateSlips,
      activeDateForwardSlips,
      summary,
      settings.shopName
    );
  }, [activeDate, matches, activeDateSlips, activeDateForwardSlips, summary, settings.shopName]);

  const resetToSampleData = useCallback(() => {
    setSettingsState(DEFAULT_FOOTBALL_SETTINGS);
    setMatches(INITIAL_FOOTBALL_MATCHES);
    setSlips(INITIAL_FOOTBALL_SLIPS);
    setForwardSlips(INITIAL_FOOTBALL_FORWARD_SLIPS);
    setLeagues(DEFAULT_FOOTBALL_LEAGUES);
    setActiveDateState(getLocalDateString());
  }, []);

  const clearAllData = useCallback(() => {
    setSlips([]);
    setForwardSlips([]);
  }, []);

  // Dedicated Football JSON Backup Export
  const exportJSONBackup = useCallback(() => {
    const backupObj = {
      app: 'Football Ledger Pro',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      storageType: 'FOOTBALL_BETTING_ISOLATED',
      data: {
        settings,
        matches,
        slips,
        forwardSlips,
        activeDate,
        leagues
      }
    };
    return JSON.stringify(backupObj, null, 2);
  }, [settings, matches, slips, forwardSlips, activeDate, leagues]);

  // Dedicated Football JSON Backup Import
  const importJSONBackup = useCallback((jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const data = parsed.data || parsed;

      if (data.settings) setSettingsState(data.settings);
      if (Array.isArray(data.matches)) setMatches(data.matches);
      if (Array.isArray(data.slips)) {
        setSlips(data.slips);
      }
      if (Array.isArray(data.forwardSlips)) setForwardSlips(data.forwardSlips);
      if (Array.isArray(data.leagues)) setLeagues(data.leagues);
      if (data.activeDate) setActiveDateState(data.activeDate);

      return true;
    } catch (err) {
      console.error('Failed to import Football backup:', err);
      return false;
    }
  }, []);

  return (
    <FootballContext.Provider
      value={{
        settings,
        updateSettings,
        matches,
        activeDate,
        setActiveDate,
        createMatch,
        updateMatch,
        deleteMatch,
        setMatchScore,
        leagues,
        allTeams,
        addLeague,
        updateLeague,
        deleteLeague,
        addTeamToLeague,
        updateTeamInLeague,
        deleteTeamFromLeague,
        resetLeaguesToDefault,
        slips,
        activeDateSlips,
        addSlip,
        updateSlip,
        deleteSlip,
        deleteSlipsBatch,
        forwardSlips,
        activeDateForwardSlips,
        addForwardSlip,
        deleteForwardSlip,
        settleMatches,
        summary,
        exportToExcel,
        resetToSampleData,
        clearAllData,
        exportJSONBackup,
        importJSONBackup
      }}
    >
      {children}
    </FootballContext.Provider>
  );
};

export const useFootball = () => {
  const context = useContext(FootballContext);
  if (!context) {
    throw new Error('useFootball must be used within a FootballProvider');
  }
  return context;
};
