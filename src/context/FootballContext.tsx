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
  getUplineCommissionRates,
  getAllRoundUplineCommissions,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions,
  resolveCustomerCommissionRate,
  resolveUplineCommissionRate,
  COMMISSION_UPDATED_EVENT
} from '../utils/commissionUtils';
import { getResolvedVoucherCommission, getResolvedForwardCommission } from '../utils/statementUtils';
import { TELEGRAM_STORAGE_KEYS } from '../utils/backupUtils';
import { updateTelegramOrderOnServer } from '../utils/telegramIntegration';
import { deleteFootballSlipsAndForwardsBatch } from '../utils/orphanCleanupUtils';
import { sortFootballMatchesCanonical } from '../utils/roundSortUtils';
import { fetchOfficialFootballDirectFallback } from '../utils/officialFootballFallback';


export interface OfficialFootballSyncConfig {
  autoSyncEnabled: boolean;
  selectedLeagueKeys: string[];
  daysAhead: number;
}

export interface OfficialFootballSyncResult {
  success: boolean;
  syncedAt: string;
  leaguesUpdated: number;
  teamsTotal: number;
  addedMatches: number;
  updatedMatches: number;
  warnings: string[];
  error?: string;
}

export const ALL_OFFICIAL_LEAGUE_KEYS = [
  'epl',
  'ucl',
  'laliga',
  'seriea',
  'bundesliga',
  'ligue1',
  'uel',
  'championship',
  'mls',
  'brasileirao',
  'jleague',
  'kleague'
];

const OFFICIAL_SYNC_CONFIG_KEY = 'football_official_autosync_v1';
const DEFAULT_OFFICIAL_SYNC_CONFIG: OfficialFootballSyncConfig = {
  autoSyncEnabled: true,
  selectedLeagueKeys: ALL_OFFICIAL_LEAGUE_KEYS,
  daysAhead: 4
};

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

  // Official Feed Auto-Sync & Match Arrangement
  officialSyncConfig: OfficialFootballSyncConfig;
  updateOfficialSyncConfig: (patch: Partial<OfficialFootballSyncConfig>) => void;
  isSyncingOfficial: boolean;
  lastOfficialSyncResult: OfficialFootballSyncResult | null;
  syncOfficialFootballData: (opts?: {
    leagueKeys?: string[];
    forceRefresh?: boolean;
    silent?: boolean;
  }) => Promise<OfficialFootballSyncResult>;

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
  const rawMatchesRef = useRef(rawMatches);
  rawMatchesRef.current = rawMatches;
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
  const rawSlipsRef = useRef(rawSlips);
  rawSlipsRef.current = rawSlips;
  const slips = useMemo(() => rawSlips.filter(x => !(x as any).deletedAt && x.status !== 'cancelled'), [rawSlips]);

  const [rawForwardSlips, setForwardSlips] = useState<FootballForwardSlip[]>(() =>
    loadStoredData<FootballForwardSlip[]>(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, [])
  );
  const rawForwardSlipsRef = useRef(rawForwardSlips);
  rawForwardSlipsRef.current = rawForwardSlips;
  const forwardSlips = useMemo(() => rawForwardSlips.filter(f => !(f as any).deletedAt), [rawForwardSlips]);

  const [rawLeagues, setLeagues] = useState<FootballLeague[]>(() => {
    const loaded = loadStoredData(STORAGE_KEYS.LEAGUES_FOOTBALL, DEFAULT_FOOTBALL_LEAGUES);
    const list = Array.isArray(loaded) ? [...loaded] : [...DEFAULT_FOOTBALL_LEAGUES];
    const existingIds = new Set(list.map(l => l.id));
    const existingKeys = new Set(list.map(l => l.officialKey).filter(Boolean));
    const existingNames = new Set(list.map(l => (l.name || '').toLowerCase().trim()));
    for (const def of DEFAULT_FOOTBALL_LEAGUES) {
      const hasById = existingIds.has(def.id);
      const hasByKey = def.officialKey ? existingKeys.has(def.officialKey) : false;
      const hasByName = existingNames.has(def.name.toLowerCase().trim());
      if (!hasById && !hasByKey && !hasByName) {
        list.push(def);
      } else {
        // Ensure officialKey / myanmarName metadata are attached if missing
        const idx = list.findIndex(
          l => l.id === def.id || (def.officialKey && l.officialKey === def.officialKey) || l.name.toLowerCase().trim() === def.name.toLowerCase().trim()
        );
        if (idx !== -1 && !(list[idx] as any).deletedAt) {
          if (def.officialKey && !list[idx].officialKey) {
            list[idx] = { ...list[idx], officialKey: def.officialKey, myanmarName: list[idx].myanmarName || def.myanmarName };
          }
        }
      }
    }
    return list;
  });
  const rawLeaguesRef = useRef(rawLeagues);
  rawLeaguesRef.current = rawLeagues;
  const leagues = useMemo(() => rawLeagues.filter(l => !(l as any).deletedAt), [rawLeagues]);

  const [officialSyncConfig, setOfficialSyncConfigState] = useState<OfficialFootballSyncConfig>(() => {
    const stored = loadStoredData<OfficialFootballSyncConfig>(OFFICIAL_SYNC_CONFIG_KEY, DEFAULT_OFFICIAL_SYNC_CONFIG);
    return {
      autoSyncEnabled: typeof stored?.autoSyncEnabled === 'boolean' ? stored.autoSyncEnabled : true,
      selectedLeagueKeys:
        Array.isArray(stored?.selectedLeagueKeys) && stored.selectedLeagueKeys.length > 0
          ? stored.selectedLeagueKeys
          : ALL_OFFICIAL_LEAGUE_KEYS,
      daysAhead: typeof stored?.daysAhead === 'number' && stored.daysAhead >= 1 && stored.daysAhead <= 7 ? stored.daysAhead : 4
    };
  });
  const officialSyncConfigRef = useRef(officialSyncConfig);
  officialSyncConfigRef.current = officialSyncConfig;
  const [isSyncingOfficial, setIsSyncingOfficial] = useState(false);
  const [lastOfficialSyncResult, setLastOfficialSyncResult] = useState<OfficialFootballSyncResult | null>(null);
  const syncInFlightRef = useRef<Promise<OfficialFootballSyncResult> | null>(null);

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

  // Automated match results settlement for all active tickets (idempotent, loop-free)
  const settleMatches = useCallback((customMatches?: FootballMatch[]) => {
    const targetMatches = (customMatches || rawMatchesRef.current).filter(m => !(m as any).deletedAt);
    const matchesMap = targetMatches.reduce((acc, m) => {
      acc[m.id] = m;
      return acc;
    }, {} as { [id: string]: FootballMatch });

    let newlyWon = false;
    let slipsChanged = false;
    const evaluatedSlipMap = new Map<string, FootballSlip>();
    const nowIso = new Date().toISOString();

    const prevSlips = rawSlipsRef.current;
    const nextSlips = prevSlips.map(slip => {
      // Never settle cancelled tickets or tickets inside a closed period
      const slipDate = toLocalDateKey(slip.roundDate) || toLocalDateKey(slip.createdAt);
      if (slip.status === 'cancelled' || (slip as any).deletedAt || isDateClosed('FB', slipDate)) {
        return slip;
      }

      const res = calculateSlipSettlement(slip, matchesMap);
      const nextStatus: FootballSlip['status'] = res.outcome !== 'pending' ? 'settled' : 'active';
      const nextOutcome: FootballSlip['outcome'] = res.outcome !== 'pending' ? res.outcome : 'pending';
      const nextActualPayout = res.outcome !== 'pending' ? res.actualPayout : undefined;

      const prevSelections = slip.selections || [];
      const selectionsChanged =
        prevSelections.length !== res.evaluatedSelections.length ||
        prevSelections.some((sel, idx) => sel.outcome !== res.evaluatedSelections[idx]?.outcome);

      const slipChanged =
        slip.status !== nextStatus ||
        slip.outcome !== nextOutcome ||
        slip.actualPayout !== nextActualPayout ||
        selectionsChanged;

      if (!slipChanged) {
        evaluatedSlipMap.set(slip.id, slip);
        return slip;
      }

      slipsChanged = true;
      if (
        slip.outcome !== nextOutcome &&
        (nextOutcome === 'won' || nextOutcome === 'half_won')
      ) {
        newlyWon = true;
      }

      const updatedSlip: FootballSlip = {
        ...slip,
        status: nextStatus,
        outcome: nextOutcome,
        actualPayout: nextActualPayout,
        selections: res.evaluatedSelections,
        updatedAt: nowIso
      } as FootballSlip;
      evaluatedSlipMap.set(slip.id, updatedSlip);
      return updatedSlip;
    });

    if (slipsChanged) {
      rawSlipsRef.current = nextSlips;
      setSlips(nextSlips);
    }

    // Always synchronize associated forward slips (only update state if something actually changed)
    const evaluatedByNo = new Map<string, FootballSlip>();
    evaluatedSlipMap.forEach(s => {
      if (s.slipNo) evaluatedByNo.set(s.slipNo, s);
    });

    let fwdsChanged = false;
    const prevFwds = rawForwardSlipsRef.current;
    const nextFwds = prevFwds.map(fwd => {
      if ((fwd as any).deletedAt) return fwd;
      const parentSlip =
        (fwd.slipId ? evaluatedSlipMap.get(fwd.slipId) : undefined) ||
        (fwd.slipNo ? evaluatedByNo.get(fwd.slipNo) : undefined);

      if (!parentSlip) return fwd;

      const nextFwdStatus: FootballForwardSlip['status'] =
        parentSlip.status === 'settled' ? 'settled' : 'active';
      let nextFwdPayout: number | undefined = undefined;
      if (parentSlip.status === 'settled') {
        nextFwdPayout =
          parentSlip.stakeAmount > 0
            ? safeRound(fwd.stakeAmount * ((parentSlip.actualPayout || 0) / parentSlip.stakeAmount))
            : 0;
      }

      if (fwd.status === nextFwdStatus && fwd.actualPayout === nextFwdPayout) {
        return fwd;
      }

      fwdsChanged = true;
      return {
        ...fwd,
        status: nextFwdStatus,
        actualPayout: nextFwdPayout,
        updatedAt: nowIso
      } as FootballForwardSlip;
    });

    if (fwdsChanged) {
      rawForwardSlipsRef.current = nextFwds;
      setForwardSlips(nextFwds);
    }

    if (newlyWon) {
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
  }, []);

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
    const updated = rawMatchesRef.current.map(m =>
      m.id === id ? { ...m, ...data, updatedAt: nowIso } : m
    );
    rawMatchesRef.current = updated;
    setMatches(updated);
    settleMatches(updated);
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
    const updated = rawMatchesRef.current.map(m =>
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
    rawMatchesRef.current = updated;
    setMatches(updated);
    settleMatches(updated);
  }, [settleMatches]);

  const addSlip = useCallback((slipData: Omit<FootballSlip, 'id' | 'slipNo' | 'createdAt'>) => {
    assertDateOpen('FB', slipData.roundDate, 'ဘောင်ချာထည့်ခြင်း');
    const normalizedCustomerName = (slipData.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
    const stake = safeRound(Number(slipData.stakeAmount) || 0);
    const roundDateKey = toLocalDateKey(slipData.roundDate) || activeDate;
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
    const resolvedComm = resolveCustomerCommissionRate({
      mode: 'football',
      roundKey: roundDateKey ? `football-${roundDateKey}` : undefined,
      customerName: normalizedCustomerName,
      defaultRate
    });
    const effectiveRate = resolvedComm.isExplicit
      ? resolvedComm.rate
      : (typeof slipData.discountPercent === 'number' && slipData.discountPercent >= 0
          ? slipData.discountPercent
          : resolvedComm.rate);
    const discountAmount = effectiveRate > 0 ? safeRound((stake * effectiveRate) / 100) : 0;
    const netPayable = Math.max(0, safeRound(stake - discountAmount));

    const enrichedSlipData = {
      ...slipData,
      customerName: normalizedCustomerName,
      stakeAmount: stake,
      discountPercent: effectiveRate,
      discountAmount,
      netPayable
    };

    // Duplicate Protection: Prevent same football slip submit twice within 4 seconds
    const fp = generateSubmissionFingerprint('FOOTBALL_SLIP_SAVE', {
      roundDate: enrichedSlipData.roundDate,
      customerName: enrichedSlipData.customerName,
      stakeAmount: enrichedSlipData.stakeAmount,
      netPayable: enrichedSlipData.netPayable,
      selections: enrichedSlipData.selections
    });
    if (isDuplicateSubmission(fp, 4000)) {
      console.warn('Duplicate football slip submission detected and blocked!');
      const existing = slips.find(s =>
        s.roundDate === enrichedSlipData.roundDate &&
        s.customerName === enrichedSlipData.customerName &&
        s.stakeAmount === enrichedSlipData.stakeAmount &&
        JSON.stringify(s.selections) === JSON.stringify(enrichedSlipData.selections)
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
    const cleanSlipData = { ...enrichedSlipData } as any;

    const nowIso = new Date().toISOString();
    const newSlip: FootballSlip = {
      ...cleanSlipData,
      id: generateUUID(),
      slipNo: `${shortCode}-V-${pad}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      lowerCommissionRate: effectiveRate,
      payoutOdds: enrichedSlipData.combinedOdds,
      snapshotSource: 'created'
    } as FootballSlip;
    setSlips(prev => [newSlip, ...prev]);
    return newSlip;
  }, [slips, rawSlips, settings.defaultCustomerDiscount, activeDate]);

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
      prev.map(s => {
        if (s.id !== id) return s;
        const merged = { ...s, ...data, updatedAt: nowIso };
        const shouldRecalc =
          data.customerName !== undefined ||
          data.stakeAmount !== undefined ||
          data.discountPercent !== undefined;
        if (!shouldRecalc) return merged;

        const nextCustomerName = (merged.customerName || 'အထွေထွေ').trim() || 'အထွေထွေ';
        const stake = safeRound(Number(merged.stakeAmount) || 0);
        const roundDateKey = toLocalDateKey(merged.roundDate) || toLocalDateKey(merged.createdAt) || activeDate;
        const defaultRate = typeof settings.defaultCustomerDiscount === 'number' ? settings.defaultCustomerDiscount : 0;
        const resolved = resolveCustomerCommissionRate({
          mode: 'football',
          roundKey: roundDateKey ? `football-${roundDateKey}` : undefined,
          customerName: nextCustomerName,
          defaultRate
        });
        const nextRate = data.discountPercent !== undefined ? data.discountPercent : resolved.rate;
        const nextDiscountAmount = nextRate > 0 ? safeRound((stake * nextRate) / 100) : 0;
        const nextNetPayable = Math.max(0, safeRound(stake - nextDiscountAmount));
        return {
          ...merged,
          customerName: nextCustomerName,
          stakeAmount: stake,
          discountPercent: nextRate,
          discountAmount: nextDiscountAmount,
          netPayable: nextNetPayable,
          lowerCommissionRate: nextRate
        };
      })
    );
  }, [rawSlips, settings.defaultCustomerDiscount, activeDate]);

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

    const roundDateKey = toLocalDateKey(slipData.roundDate) || activeDate;
    const resolvedRate = typeof slipData.commissionRate === 'number'
      ? slipData.commissionRate
      : resolveUplineCommissionRate({
          mode: 'football',
          roundKey: roundDateKey ? `football-${roundDateKey}` : undefined,
          masterAgentName: slipData.masterAgentName,
          defaultRate: typeof settings.defaultCommissionRate === 'number' ? settings.defaultCommissionRate : 0
        }).rate;
    const resolvedAmount = typeof slipData.commissionAmount === 'number'
      ? safeRound(slipData.commissionAmount)
      : (resolvedRate > 0 ? safeRound(((slipData.stakeAmount || 0) * resolvedRate) / 100) : 0);
    const resolvedNetPaid = typeof slipData.netPaid === 'number'
      ? safeRound(slipData.netPaid)
      : Math.max(0, safeRound((slipData.stakeAmount || 0) - resolvedAmount));

    const nowIso = new Date().toISOString();
    const newSlip: FootballForwardSlip = {
      ...slipData,
      commissionRate: resolvedRate,
      commissionAmount: resolvedAmount,
      netPaid: resolvedNetPaid,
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
  }, [forwardSlips, rawForwardSlips, slips, settings.defaultCommissionRate, activeDate]);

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

  const updateOfficialSyncConfig = useCallback((patch: Partial<OfficialFootballSyncConfig>) => {
    setOfficialSyncConfigState(prev => {
      const next = { ...prev, ...patch };
      saveStoredData(OFFICIAL_SYNC_CONFIG_KEY, next);
      return next;
    });
  }, []);

  const syncOfficialFootballData = useCallback(async (opts?: {
    leagueKeys?: string[];
    forceRefresh?: boolean;
    silent?: boolean;
  }): Promise<OfficialFootballSyncResult> => {
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const cfg = officialSyncConfigRef.current;
    const targetKeys =
      opts?.leagueKeys && opts.leagueKeys.length > 0
        ? opts.leagueKeys
        : (cfg.selectedLeagueKeys.length > 0 ? cfg.selectedLeagueKeys : ALL_OFFICIAL_LEAGUE_KEYS);

    const run = (async (): Promise<OfficialFootballSyncResult> => {
      if (!opts?.silent) setIsSyncingOfficial(true);
      try {
        const params = new URLSearchParams();
        params.set('leagueKeys', targetKeys.join(','));
        params.set('daysBack', '1');
        params.set('daysAhead', String(cfg.daysAhead || 4));
        if (opts?.forceRefresh) params.set('refresh', '1');

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new Error('အင်တာနက် ချိတ်ဆက်မှု မရှိပါ (Offline)');
        }

        let data: any = null;
        let backendErrorMsg = '';
        const backendController = new AbortController();
        const backendTimer = setTimeout(() => backendController.abort(), 15000);
        try {
          const resp = await fetch(`/api/football/live?${params.toString()}`, {
            cache: 'no-store',
            signal: backendController.signal
          });
          const contentType = resp.headers.get('content-type') || '';
          if (resp.ok && contentType.includes('application/json')) {
            const parsed = await resp.json();
            if (parsed && parsed.success) {
              data = parsed;
            } else {
              backendErrorMsg = parsed?.error || 'Official feed unavailable';
            }
          } else {
            if (contentType.includes('application/json')) {
              const errJson = await resp.json().catch(() => null);
              backendErrorMsg = errJson?.error || `HTTP ${resp.status}`;
            } else {
              backendErrorMsg = `HTTP ${resp.status}`;
            }
          }
        } catch (fetchErr: any) {
          backendErrorMsg = fetchErr?.message || 'Network error';
        } finally {
          clearTimeout(backendTimer);
        }

        if (!data) {
          // Seamless fallback directly to official CORS-enabled ESPN & TheSportsDB feeds
          try {
            data = await fetchOfficialFootballDirectFallback({
              leagueKeys: targetKeys,
              daysBack: 1,
              daysAhead: cfg.daysAhead || 4
            });
          } catch (fallbackErr: any) {
            throw new Error(fallbackErr?.message || backendErrorMsg || 'Official feed unavailable');
          }
        }

        const nowIso = new Date().toISOString();
        const syncedLeagues: any[] = Array.isArray(data.leagues) ? data.leagues : [];
        const syncedMatches: any[] = Array.isArray(data.matches) ? data.matches : [];

        // 1. Update & merge official leagues + official team rosters
        const currentLeagues = [...rawLeaguesRef.current];
        let leaguesChanged = false;
        let leaguesUpdated = 0;

        for (const extL of syncedLeagues) {
          if (!extL || !extL.name) continue;
          const idx = currentLeagues.findIndex(
            (l) =>
              l.officialKey === extL.key ||
              l.id === extL.id ||
              (l.name || '').toLowerCase().trim() === String(extL.name).toLowerCase().trim()
          );

          const incomingTeams: string[] = Array.isArray(extL.teams) ? extL.teams : [];
          if (idx !== -1) {
            const existing = currentLeagues[idx];
            if ((existing as any).deletedAt) continue;
            const mergedTeams = Array.from(new Set([...incomingTeams, ...(existing.teams || [])]))
              .filter((t) => Boolean(t && t.trim()))
              .sort((a, b) => a.localeCompare(b));
            const teamsDiffer =
              mergedTeams.length !== (existing.teams || []).length ||
              mergedTeams.some((t, i) => t !== existing.teams[i]);
            const metaDiffers =
              existing.officialKey !== extL.key ||
              existing.myanmarName !== extL.myanmarName;
            if (teamsDiffer || metaDiffers) {
              currentLeagues[idx] = {
                ...existing,
                officialKey: extL.key,
                myanmarName: extL.myanmarName,
                teams: mergedTeams,
                lastSyncedAt: nowIso
              };
              leaguesChanged = true;
            }
            leaguesUpdated++;
          } else {
            currentLeagues.push({
              id: extL.id || `league-${extL.key}`,
              officialKey: extL.key,
              name: extL.name,
              myanmarName: extL.myanmarName,
              teams: incomingTeams,
              lastSyncedAt: nowIso
            });
            leaguesChanged = true;
            leaguesUpdated++;
          }
        }

        if (leaguesChanged) {
          rawLeaguesRef.current = currentLeagues;
          setLeagues(currentLeagues);
        }

        // 2. Upsert & arrange matches idempotently (respecting closed periods and dealer-set odds)
        const normalizeTeam = (s?: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const activeSlipMatchIds = new Set<string>();
        rawSlipsRef.current.forEach((sl) => {
          if (sl.status !== 'cancelled' && !(sl as any).deletedAt) {
            (sl.selections || []).forEach((sel) => activeSlipMatchIds.add(sel.matchId));
          }
        });

        const nextMatches = [...rawMatchesRef.current];
        let matchesChanged = false;
        let addedMatches = 0;
        let updatedMatches = 0;

        for (const extM of syncedMatches) {
          if (!extM || !extM.homeTeam || !extM.awayTeam || !extM.matchDate) continue;
          if (isDateClosed('FB', extM.matchDate)) continue;

          const existingIdx = nextMatches.findIndex((m) => {
            if ((m as any).deletedAt) return false;
            if (m.externalId && extM.externalId && m.externalId === extM.externalId) return true;
            return (
              normalizeTeam(m.homeTeam) === normalizeTeam(extM.homeTeam) &&
              normalizeTeam(m.awayTeam) === normalizeTeam(extM.awayTeam) &&
              m.matchDate === extM.matchDate
            );
          });

          if (existingIdx !== -1) {
            const ex = nextMatches[existingIdx];
            if (isDateClosed('FB', ex.matchDate)) continue;

            const nextHomeScore = extM.homeScore !== undefined ? extM.homeScore : ex.homeScore;
            const nextAwayScore = extM.awayScore !== undefined ? extM.awayScore : ex.awayScore;
            const canUpgradeOdds =
              ex.source === 'official_api' &&
              !ex.hasOfficialOdds &&
              Boolean(extM.hasOfficialOdds) &&
              ex.status === 'upcoming' &&
              !activeSlipMatchIds.has(ex.id);

            const hasDiff =
              ex.status !== extM.status ||
              ex.homeScore !== nextHomeScore ||
              ex.awayScore !== nextAwayScore ||
              ex.kickoffTime !== extM.kickoffTime ||
              ex.matchDate !== extM.matchDate ||
              ex.liveClock !== extM.liveClock ||
              ex.externalId !== extM.externalId ||
              canUpgradeOdds;

            if (hasDiff) {
              nextMatches[existingIdx] = {
                ...ex,
                externalId: extM.externalId,
                matchDate: extM.matchDate,
                kickoffTime: extM.kickoffTime,
                status: extM.status,
                homeScore: nextHomeScore,
                awayScore: nextAwayScore,
                liveClock: extM.liveClock,
                ...(canUpgradeOdds
                  ? {
                      handicapTeam: extM.handicapTeam,
                      handicapValue: extM.handicapValue,
                      overUnderValue: extM.overUnderValue,
                      hasOfficialOdds: true
                    }
                  : {}),
                updatedAt: nowIso
              };
              matchesChanged = true;
              updatedMatches++;
            }
          } else {
            nextMatches.push({
              id: generateUUID(),
              externalId: extM.externalId,
              league: extM.league,
              homeTeam: extM.homeTeam,
              awayTeam: extM.awayTeam,
              matchDate: extM.matchDate,
              kickoffTime: extM.kickoffTime,
              handicapTeam: extM.handicapTeam,
              handicapValue: extM.handicapValue,
              overUnderValue: extM.overUnderValue,
              bodyOdds: extM.bodyOdds || 1.90,
              goalOdds: extM.goalOdds || 1.90,
              homeScore: extM.homeScore,
              awayScore: extM.awayScore,
              status: extM.status,
              hasOfficialOdds: Boolean(extM.hasOfficialOdds),
              liveClock: extM.liveClock,
              source: 'official_api',
              updatedAt: nowIso
            });
            matchesChanged = true;
            addedMatches++;
          }
        }

        if (matchesChanged) {
          rawMatchesRef.current = nextMatches;
          setMatches(nextMatches);
          settleMatches(nextMatches);
        }

        const result: OfficialFootballSyncResult = {
          success: true,
          syncedAt: nowIso,
          leaguesUpdated,
          teamsTotal: Number(data?.stats?.teamsCount || 0),
          addedMatches,
          updatedMatches,
          warnings: Array.isArray(data.warnings) ? data.warnings : []
        };
        setLastOfficialSyncResult(result);
        return result;
      } catch (err: any) {
        const failRes: OfficialFootballSyncResult = {
          success: false,
          syncedAt: new Date().toISOString(),
          leaguesUpdated: 0,
          teamsTotal: 0,
          addedMatches: 0,
          updatedMatches: 0,
          warnings: [],
          error: err?.message || 'တရားဝင် ဘောလုံးဒေတာ ရယူ၍ မရပါ'
        };
        setLastOfficialSyncResult(failRes);
        return failRes;
      } finally {
        setIsSyncingOfficial(false);
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = run;
    return run;
  }, [settleMatches]);

  // Automatic periodic official sync (every 2 minutes while enabled & visible)
  useEffect(() => {
    if (!officialSyncConfig.autoSyncEnabled) return;

    const initialTimer = setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        syncOfficialFootballData({ silent: true }).catch(() => {});
      }
    }, 1500);

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      syncOfficialFootballData({ silent: true }).catch(() => {});
    }, 120_000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalId);
    };
  }, [officialSyncConfig.autoSyncEnabled, syncOfficialFootballData]);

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
        officialSyncConfig,
        updateOfficialSyncConfig,
        isSyncingOfficial,
        lastOfficialSyncResult,
        syncOfficialFootballData,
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
