import express from 'express';
import type { Request, Response } from 'express';

export interface OfficialLeagueSpec {
  id: string;
  key: string;
  name: string;
  shortName: string;
  myanmarName: string;
  region: 'Europe' | 'Americas' | 'Asia';
  espnSlug?: string;
  tsdbId?: string;
  tsdbLeagueName?: string;
}

export interface SyncedLeaguePayload {
  id: string;
  key: string;
  name: string;
  shortName: string;
  myanmarName: string;
  region: 'Europe' | 'Americas' | 'Asia';
  teams: string[];
  source: string;
  matchCount: number;
  error?: string;
}

export interface SyncedMatchPayload {
  externalId: string;
  leagueId: string;
  leagueKey: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  matchDate: string;
  kickoffTime: string;
  handicapTeam: 'home' | 'away' | 'level';
  handicapValue: string;
  overUnderValue: string;
  bodyOdds: number;
  goalOdds: number;
  homeScore?: number;
  awayScore?: number;
  status: 'upcoming' | 'live' | 'finished' | 'postponed' | 'void';
  hasOfficialOdds: boolean;
  liveClock?: string;
  source: 'official_api';
}

export interface LiveFootballPayload {
  success: boolean;
  fetchedAt: number;
  serverTime: string;
  leagues: SyncedLeaguePayload[];
  matches: SyncedMatchPayload[];
  stats: {
    leaguesCount: number;
    teamsCount: number;
    matchesCount: number;
    upcomingCount: number;
    liveCount: number;
    finishedCount: number;
  };
  warnings: string[];
}

export const OFFICIAL_FOOTBALL_LEAGUES: OfficialLeagueSpec[] = [
  {
    id: 'league-epl',
    key: 'epl',
    name: 'English Premier League',
    shortName: 'EPL',
    myanmarName: 'အင်္ဂလန် ပရီးမီးယားလိဂ်',
    region: 'Europe',
    espnSlug: 'eng.1'
  },
  {
    id: 'league-ucl',
    key: 'ucl',
    name: 'UEFA Champions League',
    shortName: 'UCL',
    myanmarName: 'ဥရောပ ချန်ပီယံလိဂ်',
    region: 'Europe',
    espnSlug: 'uefa.champions'
  },
  {
    id: 'league-laliga',
    key: 'laliga',
    name: 'Spanish La Liga',
    shortName: 'La Liga',
    myanmarName: 'စပိန် လာလီဂါ',
    region: 'Europe',
    espnSlug: 'esp.1'
  },
  {
    id: 'league-seriea',
    key: 'seriea',
    name: 'Italian Serie A',
    shortName: 'Serie A',
    myanmarName: 'အီတလီ စီးရီးအေ',
    region: 'Europe',
    espnSlug: 'ita.1'
  },
  {
    id: 'league-bundesliga',
    key: 'bundesliga',
    name: 'German Bundesliga',
    shortName: 'Bundesliga',
    myanmarName: 'ဂျာမန် ဘွန်ဒက်စ်လီဂါ',
    region: 'Europe',
    espnSlug: 'ger.1'
  },
  {
    id: 'league-ligue1',
    key: 'ligue1',
    name: 'French Ligue 1',
    shortName: 'Ligue 1',
    myanmarName: 'ပြင်သစ် လီဂူးဝမ်း',
    region: 'Europe',
    espnSlug: 'fra.1'
  },
  {
    id: 'league-uel',
    key: 'uel',
    name: 'UEFA Europa League',
    shortName: 'UEL',
    myanmarName: 'ဥရောပ ယူရိုပါလိဂ်',
    region: 'Europe',
    espnSlug: 'uefa.europa'
  },
  {
    id: 'league-championship',
    key: 'championship',
    name: 'EFL Championship',
    shortName: 'Championship',
    myanmarName: 'အင်္ဂလန် ချန်ပီယံရှစ်',
    region: 'Europe',
    espnSlug: 'eng.2'
  },
  {
    id: 'league-mls',
    key: 'mls',
    name: 'MLS (Major League Soccer)',
    shortName: 'MLS',
    myanmarName: 'အမေရိကန် မေဂျာလိဂ်',
    region: 'Americas',
    espnSlug: 'usa.1'
  },
  {
    id: 'league-brasileirao',
    key: 'brasileirao',
    name: 'Brazilian Serie A (Brasileirão)',
    shortName: 'Brasileirão',
    myanmarName: 'ဘရာဇီး စီးရီးအေ',
    region: 'Americas',
    espnSlug: 'bra.1'
  },
  {
    id: 'league-jleague',
    key: 'jleague',
    name: 'Japanese J1 League',
    shortName: 'J-League',
    myanmarName: 'ဂျပန် ဂျေလိဂ်',
    region: 'Asia',
    espnSlug: 'jpn.1'
  },
  {
    id: 'league-kleague',
    key: 'kleague',
    name: 'South Korean K League 1',
    shortName: 'K-League',
    myanmarName: 'တောင်ကိုရီးယား ကေလိဂ်',
    region: 'Asia',
    tsdbId: '4689',
    tsdbLeagueName: 'South Korean K League 1'
  }
];

const MMT_OFFSET_MS = 6.5 * 60 * 60 * 1000;
const TEAMS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const TSDB_SEASON_CACHE_TTL_MS = 30 * 60 * 1000;
const PAYLOAD_CACHE_TTL_MS = 45 * 1000;

const ESPN_HOSTS = [
  'https://site.api.espn.com',
  'https://site.web.api.espn.com'
];

const teamsCache = new Map<string, { teams: string[]; fetchedAt: number }>();
const tsdbSeasonCache = new Map<string, { events: any[]; fetchedAt: number }>();
const payloadCache = new Map<string, { payload: LiveFootballPayload; fetchedAt: number }>();
const inFlightRequests = new Map<string, Promise<LiveFootballPayload>>();

function toMyanmarDateAndTime(utcIsoOrDate: string, fallbackTime = '21:00'): { matchDate: string; kickoffTime: string } {
  const parsed = new Date(utcIsoOrDate);
  if (!isNaN(parsed.getTime())) {
    const mmt = new Date(parsed.getTime() + MMT_OFFSET_MS);
    const yyyy = mmt.getUTCFullYear();
    const mm = String(mmt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(mmt.getUTCDate()).padStart(2, '0');
    const hh = String(mmt.getUTCHours()).padStart(2, '0');
    const min = String(mmt.getUTCMinutes()).padStart(2, '0');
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

function getMyanmarDateCompactList(daysBack: number, daysAhead: number): string[] {
  const dates: string[] = [];
  const nowMmt = Date.now() + MMT_OFFSET_MS;
  for (let d = -daysBack; d <= daysAhead; d++) {
    const dt = new Date(nowMmt + d * 24 * 60 * 60 * 1000);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    dates.push(`${yyyy}${mm}${dd}`);
  }
  return dates;
}

function formatMyanmarHandicapValue(absLine: number): string {
  const rounded = Math.round(absLine * 100) / 100;
  if (rounded === 0) return '0=0 (တူတူ)';
  if (rounded === 0.25) return '0-50 (သရေ ၅၀ ရှုံး)';
  if (rounded === 0.5) return '0.5 (ဝက်နိုင်)';
  if (rounded === 0.75) return '0.5-1 (တစ်လုံး ၅၀ စား)';
  if (rounded === 1) return '1.0 (တစ်လုံးနိုင်)';
  if (rounded === 1.25) return '1=1.5 (၁ ပြား ၇၀)';
  if (rounded === 1.5) return '1.5 (တစ်လုံးခွဲ)';
  if (rounded === 1.75) return '1.5-2 (နှစ်လုံး ၅၀ စား)';
  if (rounded === 2) return '2.0 (နှစ်လုံး)';
  if (rounded === 2.25) return '2-50 (နှစ်လုံး ၅၀ ရှုံး)';
  if (rounded === 2.5) return '2.5 (နှစ်လုံးခွဲ)';
  if (rounded === 2.75) return '2.5-3 (နှစ်လုံးခွဲ ၃ လုံးရှုံး)';
  if (rounded === 3) return '3.0 (၃ လုံး)';
  return String(rounded);
}

function formatMyanmarOverUnderValue(ouLine: number): string {
  const rounded = Math.round(ouLine * 100) / 100;
  if (rounded === 1.5) return '1.5 (၁ လုံးခွဲ)';
  if (rounded === 2) return '2.0 (၂ လုံးသရေ)';
  if (rounded === 2.25) return '2-50 (၂ လုံး ၅၀ ရှုံး)';
  if (rounded === 2.5) return '2.5 (၂ လုံးခွဲ)';
  if (rounded === 2.75) return '2.5-3 (၂ လုံးခွဲ ၃ လုံးရှုံး)';
  if (rounded === 3) return '3.0 (၃ လုံးသရေ)';
  if (rounded === 3.25) return '3=3.5 (၃ ပြား ၇၀)';
  if (rounded === 3.5) return '3.5 (၃ လုံးခွဲ)';
  if (rounded === 4) return '4.0 (၄ လုံးသရေ)';
  return String(rounded);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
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

async function fetchJsonWithTimeout(url: string, timeoutMs = 7500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; FootballLedgerSync/1.0)'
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

async function fetchEspnPath(pathAndQuery: string, timeoutMs = 7500): Promise<any> {
  let lastErr: any;
  for (const host of ESPN_HOSTS) {
    try {
      return await fetchJsonWithTimeout(`${host}${pathAndQuery}`, timeoutMs);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`ESPN fetch failed for ${pathAndQuery}`);
}

async function fetchEspnLeagueTeams(spec: OfficialLeagueSpec, forceRefresh: boolean): Promise<string[]> {
  if (!spec.espnSlug) return [];
  const cached = teamsCache.get(spec.key);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < TEAMS_CACHE_TTL_MS) {
    return cached.teams;
  }

  const data = await fetchEspnPath(
    `/apis/site/v2/sports/soccer/${spec.espnSlug}/teams?limit=100`
  );
  const rawTeams: any[] = data?.sports?.[0]?.leagues?.[0]?.teams || [];
  const set = new Set<string>();
  for (const entry of rawTeams) {
    const t = entry?.team || entry;
    const name = String(t?.displayName || t?.shortDisplayName || t?.name || '').trim();
    if (name) set.add(name);
  }
  const teams = Array.from(set).sort((a, b) => a.localeCompare(b));
  if (teams.length > 0) {
    teamsCache.set(spec.key, { teams, fetchedAt: Date.now() });
  }
  return teams;
}

function parseEspnOdds(comp: any): {
  handicapTeam: 'home' | 'away' | 'level';
  handicapValue: string;
  overUnderValue: string;
  hasOfficialOdds: boolean;
} {
  const oddsList: any[] = Array.isArray(comp?.odds) ? comp.odds : [];
  const primary = oddsList[0];
  if (!primary) {
    return {
      handicapTeam: 'level',
      handicapValue: '0=0 (တူတူ)',
      overUnderValue: '2.5 (၂ လုံးခွဲ)',
      hasOfficialOdds: false
    };
  }

  let handicapTeam: 'home' | 'away' | 'level' = 'level';
  let handicapValue = '0=0 (တူတူ)';
  let hasSpread = false;

  const homeSpreadStr =
    primary?.pointSpread?.home?.close?.line ??
    primary?.pointSpread?.home?.open?.line;
  if (homeSpreadStr !== undefined && homeSpreadStr !== null && homeSpreadStr !== '') {
    const spreadNum = parseFloat(String(homeSpreadStr).replace(/[^\d.+-]/g, ''));
    if (!isNaN(spreadNum)) {
      hasSpread = true;
      if (spreadNum < 0) {
        handicapTeam = 'home';
        handicapValue = formatMyanmarHandicapValue(Math.abs(spreadNum));
      } else if (spreadNum > 0) {
        handicapTeam = 'away';
        handicapValue = formatMyanmarHandicapValue(Math.abs(spreadNum));
      } else {
        handicapTeam = 'level';
        handicapValue = '0=0 (တူတူ)';
      }
    }
  }

  let overUnderValue = '2.5 (၂ လုံးခွဲ)';
  let hasOu = false;
  const rawOu =
    primary?.overUnder ??
    primary?.total?.over?.close?.line ??
    primary?.total?.over?.open?.line;
  if (rawOu !== undefined && rawOu !== null && rawOu !== '') {
    const ouNum = parseFloat(String(rawOu).replace(/[^\d.]/g, ''));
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

function mapEspnEvent(event: any, spec: OfficialLeagueSpec): SyncedMatchPayload | null {
  const comp = event?.competitions?.[0];
  if (!comp) return null;

  const competitors: any[] = Array.isArray(comp.competitors) ? comp.competitors : [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];
  if (!homeComp || !awayComp) return null;

  const homeTeam = String(homeComp?.team?.displayName || homeComp?.team?.shortDisplayName || '').trim();
  const awayTeam = String(awayComp?.team?.displayName || awayComp?.team?.shortDisplayName || '').trim();
  if (!homeTeam || !awayTeam) return null;

  const statusType = comp?.status?.type || event?.status?.type || {};
  const state = String(statusType.state || 'pre');
  const statusName = String(statusType.name || '').toUpperCase();

  let status: SyncedMatchPayload['status'] = 'upcoming';
  if (statusName.includes('POSTPONED')) {
    status = 'postponed';
  } else if (statusName.includes('CANCELED') || statusName.includes('CANCELLED') || statusName.includes('ABANDONED')) {
    status = 'void';
  } else if (state === 'post' || statusType.completed === true) {
    status = 'finished';
  } else if (state === 'in') {
    status = 'live';
  }

  const parsedHomeScore = parseInt(String(homeComp.score ?? ''), 10);
  const parsedAwayScore = parseInt(String(awayComp.score ?? ''), 10);
  const includeScore = status === 'live' || status === 'finished';

  const { matchDate, kickoffTime } = toMyanmarDateAndTime(String(event.date || comp.date || ''));
  const odds = parseEspnOdds(comp);

  const displayClock = String(comp?.status?.displayClock || statusType.shortDetail || '').trim();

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
    bodyOdds: 1.90,
    goalOdds: 1.90,
    homeScore: includeScore && !isNaN(parsedHomeScore) ? parsedHomeScore : undefined,
    awayScore: includeScore && !isNaN(parsedAwayScore) ? parsedAwayScore : undefined,
    status,
    hasOfficialOdds: odds.hasOfficialOdds,
    liveClock: status === 'live' && displayClock ? displayClock : undefined,
    source: 'official_api'
  };
}

async function fetchEspnLeagueData(
  spec: OfficialLeagueSpec,
  dateCompactList: string[],
  forceRefresh: boolean
): Promise<{ league: SyncedLeaguePayload; matches: SyncedMatchPayload[]; warning?: string; ok: boolean }> {
  const teamsPromise = fetchEspnLeagueTeams(spec, forceRefresh).catch((err) => {
    return { err: err?.message || 'Teams fetch failed' };
  });

  // Fetch default scoreboard (current matchday) + target rolling dates with multi-host fallback
  const paths = [
    `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard`,
    ...dateCompactList.map(
      (d) => `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard?dates=${d}`
    )
  ];

  const boardResults = await mapWithConcurrency(paths, 3, async (pathStr) => {
    try {
      return await fetchEspnPath(pathStr, 7000);
    } catch {
      return null;
    }
  });

  const anyBoardOk = boardResults.some((b) => b !== null);
  const eventsById = new Map<string, any>();
  for (const board of boardResults) {
    const events: any[] = Array.isArray(board?.events) ? board.events : [];
    for (const ev of events) {
      if (ev?.id) eventsById.set(String(ev.id), ev);
    }
  }

  const matches: SyncedMatchPayload[] = [];
  const discoveredTeams = new Set<string>();
  for (const ev of eventsById.values()) {
    const mapped = mapEspnEvent(ev, spec);
    if (mapped) {
      matches.push(mapped);
      discoveredTeams.add(mapped.homeTeam);
      discoveredTeams.add(mapped.awayTeam);
    }
  }

  const teamsResult = await teamsPromise;
  let teams: string[] = [];
  let warning: string | undefined;
  if (Array.isArray(teamsResult)) {
    teamsResult.forEach((t) => discoveredTeams.add(t));
    teams = Array.from(discoveredTeams).sort((a, b) => a.localeCompare(b));
  } else {
    const staleTeams = teamsCache.get(spec.key)?.teams || [];
    staleTeams.forEach((t) => discoveredTeams.add(t));
    teams = Array.from(discoveredTeams).sort((a, b) => a.localeCompare(b));
    if (!anyBoardOk) {
      warning = `${spec.name}: ${(teamsResult as any)?.err || 'Upstream unreachable'}`;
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
      source: 'ESPN Official Feed',
      matchCount: matches.length,
      error: warning
    },
    matches,
    warning,
    ok: anyBoardOk || Array.isArray(teamsResult)
  };
}

function mapTsdbEvent(ev: any, spec: OfficialLeagueSpec): SyncedMatchPayload | null {
  const homeTeam = String(ev?.strHomeTeam || '').trim();
  const awayTeam = String(ev?.strAwayTeam || '').trim();
  if (!homeTeam || !awayTeam || !ev?.idEvent) return null;

  const tsInput = ev.strTimestamp
    ? String(ev.strTimestamp)
    : `${ev.dateEvent || ''}T${ev.strTime || '07:00:00'}Z`;
  const { matchDate, kickoffTime } = toMyanmarDateAndTime(tsInput, '14:00');

  const rawStatus = String(ev.strStatus || '').toUpperCase();
  const hasScores =
    ev.intHomeScore !== null &&
    ev.intHomeScore !== undefined &&
    ev.intHomeScore !== '' &&
    ev.intAwayScore !== null &&
    ev.intAwayScore !== undefined &&
    ev.intAwayScore !== '';

  let status: SyncedMatchPayload['status'] = 'upcoming';
  if (rawStatus.includes('POST')) status = 'postponed';
  else if (rawStatus.includes('CANC') || rawStatus.includes('ABAN')) status = 'void';
  else if (rawStatus.includes('FT') || rawStatus.includes('FINISHED') || rawStatus.includes('AET') || hasScores) {
    status = 'finished';
  } else if (rawStatus.includes('LIVE') || rawStatus.includes('HT') || rawStatus.includes('1H') || rawStatus.includes('2H')) {
    status = 'live';
  }

  const hs = parseInt(String(ev.intHomeScore ?? ''), 10);
  const as = parseInt(String(ev.intAwayScore ?? ''), 10);

  return {
    externalId: `tsdb:${spec.tsdbId}:${ev.idEvent}`,
    leagueId: spec.id,
    leagueKey: spec.key,
    league: spec.name,
    homeTeam,
    awayTeam,
    matchDate,
    kickoffTime,
    handicapTeam: 'level',
    handicapValue: '0=0 (တူတူ)',
    overUnderValue: '2.5 (၂ လုံးခွဲ)',
    bodyOdds: 1.90,
    goalOdds: 1.90,
    homeScore: (status === 'finished' || status === 'live') && !isNaN(hs) ? hs : undefined,
    awayScore: (status === 'finished' || status === 'live') && !isNaN(as) ? as : undefined,
    status,
    hasOfficialOdds: false,
    source: 'official_api'
  };
}

async function fetchKLeagueData(
  spec: OfficialLeagueSpec,
  daysBack: number,
  daysAhead: number,
  forceRefresh: boolean
): Promise<{ league: SyncedLeaguePayload; matches: SyncedMatchPayload[]; warning?: string; ok: boolean }> {
  const year = new Date(Date.now() + MMT_OFFSET_MS).getUTCFullYear();
  const cachedTeams = teamsCache.get(spec.key);
  const needTeams = forceRefresh || !cachedTeams || Date.now() - cachedTeams.fetchedAt >= TEAMS_CACHE_TTL_MS;
  const cachedSeason = tsdbSeasonCache.get(spec.key);
  const needSeason = !cachedSeason || Date.now() - cachedSeason.fetchedAt >= TSDB_SEASON_CACHE_TTL_MS;

  // Query TheSportsDB gently (sequentially for optional endpoints) to avoid 429 rate-limit bursts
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

  const seasonRes = needSeason
    ? await fetchJsonWithTimeout(
        `https://www.thesportsdb.com/api/v1/json/123/eventsseason.php?id=${spec.tsdbId}&s=${year}`,
        7500
      ).catch(() => null)
    : { events: cachedSeason?.events || [] };

  if (Array.isArray(seasonRes?.events) && seasonRes.events.length > 0 && needSeason) {
    tsdbSeasonCache.set(spec.key, { events: seasonRes.events, fetchedAt: Date.now() });
  }

  const teamsRes =
    needTeams && spec.tsdbLeagueName
      ? await fetchJsonWithTimeout(
          `https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=${encodeURIComponent(spec.tsdbLeagueName)}`,
          7500
        ).catch(() => null)
      : null;

  const anyOk = Boolean(nextRes || pastRes || (Array.isArray(seasonRes?.events) && seasonRes.events.length > 0) || teamsRes);

  const teamSet = new Set<string>(cachedTeams?.teams || []);
  for (const t of teamsRes?.teams || []) {
    const name = String(t?.strTeam || '').trim();
    if (name) teamSet.add(name);
  }
  const effectiveSeasonEvents = Array.isArray(seasonRes?.events) ? seasonRes.events : (cachedSeason?.events || []);
  for (const ev of effectiveSeasonEvents) {
    if (ev?.strHomeTeam) teamSet.add(String(ev.strHomeTeam).trim());
    if (ev?.strAwayTeam) teamSet.add(String(ev.strAwayTeam).trim());
  }

  const nowMmtMs = Date.now() + MMT_OFFSET_MS;
  const minDateStr = new Date(nowMmtMs - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const maxDateStr = new Date(nowMmtMs + daysAhead * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const eventMap = new Map<string, any>();
  for (const ev of [...(nextRes?.events || []), ...(pastRes?.events || []), ...effectiveSeasonEvents]) {
    if (!ev?.idEvent) continue;
    const d = String(ev.dateEvent || '').slice(0, 10);
    const fromNextOrPast =
      (nextRes?.events || []).some((n: any) => n?.idEvent === ev.idEvent) ||
      (pastRes?.events || []).some((p: any) => p?.idEvent === ev.idEvent);
    if (fromNextOrPast || (d >= minDateStr && d <= maxDateStr)) {
      eventMap.set(String(ev.idEvent), ev);
    }
  }

  const matches: SyncedMatchPayload[] = [];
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
      source: 'TheSportsDB Official Feed',
      matchCount: matches.length
    },
    matches,
    ok: anyOk
  };
}

export async function fetchOfficialFootballFeed(options?: {
  leagueKeys?: string[];
  daysBack?: number;
  daysAhead?: number;
  forceRefresh?: boolean;
}): Promise<LiveFootballPayload> {
  const daysBack = Math.min(3, Math.max(0, options?.daysBack ?? 1));
  const daysAhead = Math.min(7, Math.max(1, options?.daysAhead ?? 4));
  const forceRefresh = Boolean(options?.forceRefresh);

  const requestedKeys = Array.isArray(options?.leagueKeys) && options!.leagueKeys.length > 0
    ? options!.leagueKeys.map((k) => k.trim().toLowerCase()).filter(Boolean)
    : OFFICIAL_FOOTBALL_LEAGUES.map((l) => l.key);

  const selectedSpecs = OFFICIAL_FOOTBALL_LEAGUES.filter((l) => requestedKeys.includes(l.key));
  const effectiveSpecs = selectedSpecs.length > 0 ? selectedSpecs : OFFICIAL_FOOTBALL_LEAGUES;

  const cacheKey = `${effectiveSpecs.map((s) => s.key).sort().join(',')}|${daysBack}|${daysAhead}`;
  const cached = payloadCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < PAYLOAD_CACHE_TTL_MS) {
    return cached.payload;
  }

  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runPromise = (async (): Promise<LiveFootballPayload> => {
    const dateCompactList = getMyanmarDateCompactList(daysBack, daysAhead);
    const warnings: string[] = [];

    const results = await mapWithConcurrency(effectiveSpecs, 3, async (spec) => {
      try {
        if (spec.espnSlug) {
          return await fetchEspnLeagueData(spec, dateCompactList, forceRefresh);
        }
        return await fetchKLeagueData(spec, daysBack, daysAhead, forceRefresh);
      } catch (err: any) {
        const msg = `${spec.name}: ${err?.message || 'Fetch error'}`;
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
            source: spec.espnSlug ? 'ESPN Official Feed' : 'TheSportsDB Official Feed',
            matchCount: 0,
            error: msg
          },
          matches: [] as SyncedMatchPayload[],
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
      throw new Error('Upstream football feeds temporarily unreachable');
    }

    const leagues: SyncedLeaguePayload[] = [];
    const matchMap = new Map<string, SyncedMatchPayload>();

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
    const payload: LiveFootballPayload = {
      success: true,
      fetchedAt: Date.now(),
      serverTime: `${nowMmt.toISOString().slice(0, 19).replace('T', ' ')} MMT`,
      leagues,
      matches,
      stats: {
        leaguesCount: leagues.length,
        teamsCount: leagues.reduce((acc, l) => acc + l.teams.length, 0),
        matchesCount: matches.length,
        upcomingCount: matches.filter((m) => m.status === 'upcoming').length,
        liveCount: matches.filter((m) => m.status === 'live').length,
        finishedCount: matches.filter((m) => m.status === 'finished').length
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
    console.error('[LiveFootball] Feed error:', err);
    if (cached?.payload) {
      return cached.payload;
    }
    throw err;
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}

export function createLiveFootballRouter() {
  const router = express.Router();

  router.get('/football/leagues', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json({
      success: true,
      leagues: OFFICIAL_FOOTBALL_LEAGUES
    });
  });

  router.get('/football/live', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const rawKeys = typeof req.query.leagueKeys === 'string' ? req.query.leagueKeys : '';
      const leagueKeys = rawKeys
        ? rawKeys.split(',').map((k) => k.trim()).filter(Boolean)
        : undefined;
      const daysBack = req.query.daysBack !== undefined ? Number(req.query.daysBack) : 1;
      const daysAhead = req.query.daysAhead !== undefined ? Number(req.query.daysAhead) : 4;
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

      const payload = await fetchOfficialFootballFeed({
        leagueKeys,
        daysBack: isNaN(daysBack) ? 1 : daysBack,
        daysAhead: isNaN(daysAhead) ? 4 : daysAhead,
        forceRefresh
      });
      return res.json(payload);
    } catch (err: any) {
      console.error('[LiveFootball] Route /football/live error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to fetch official football feed'
      });
    }
  });

  return router;
}
