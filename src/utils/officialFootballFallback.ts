// Client-side direct CORS fallback for the 12 official football leagues.
// Used automatically if /api/football/live returns an HTTP error or is unreachable.

interface OfficialLeagueDef {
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

export interface ClientSyncedLeaguePayload {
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

export interface ClientSyncedMatchPayload {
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

export interface ClientLiveFootballPayload {
  success: boolean;
  fetchedAt: number;
  serverTime: string;
  leagues: ClientSyncedLeaguePayload[];
  matches: ClientSyncedMatchPayload[];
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

const OFFICIAL_LEAGUE_DEFS: OfficialLeagueDef[] = [
  { id: 'league-epl', key: 'epl', name: 'English Premier League', shortName: 'EPL', myanmarName: 'အင်္ဂလန် ပရီးမီးယားလိဂ်', region: 'Europe', espnSlug: 'eng.1' },
  { id: 'league-ucl', key: 'ucl', name: 'UEFA Champions League', shortName: 'UCL', myanmarName: 'ဥရောပ ချန်ပီယံလိဂ်', region: 'Europe', espnSlug: 'uefa.champions' },
  { id: 'league-laliga', key: 'laliga', name: 'Spanish La Liga', shortName: 'La Liga', myanmarName: 'စပိန် လာလီဂါ', region: 'Europe', espnSlug: 'esp.1' },
  { id: 'league-seriea', key: 'seriea', name: 'Italian Serie A', shortName: 'Serie A', myanmarName: 'အီတလီ စီးရီးအေ', region: 'Europe', espnSlug: 'ita.1' },
  { id: 'league-bundesliga', key: 'bundesliga', name: 'German Bundesliga', shortName: 'Bundesliga', myanmarName: 'ဂျာမန် ဘွန်ဒက်စ်လီဂါ', region: 'Europe', espnSlug: 'ger.1' },
  { id: 'league-ligue1', key: 'ligue1', name: 'French Ligue 1', shortName: 'Ligue 1', myanmarName: 'ပြင်သစ် လီဂူးဝမ်း', region: 'Europe', espnSlug: 'fra.1' },
  { id: 'league-uel', key: 'uel', name: 'UEFA Europa League', shortName: 'UEL', myanmarName: 'ဥရောပ ယူရိုပါလိဂ်', region: 'Europe', espnSlug: 'uefa.europa' },
  { id: 'league-championship', key: 'championship', name: 'EFL Championship', shortName: 'Championship', myanmarName: 'အင်္ဂလန် ချန်ပီယံရှစ်', region: 'Europe', espnSlug: 'eng.2' },
  { id: 'league-mls', key: 'mls', name: 'MLS (Major League Soccer)', shortName: 'MLS', myanmarName: 'အမေရိကန် မေဂျာလိဂ်', region: 'Americas', espnSlug: 'usa.1' },
  { id: 'league-brasileirao', key: 'brasileirao', name: 'Brazilian Serie A (Brasileirão)', shortName: 'Brasileirão', myanmarName: 'ဘရာဇီး စီးရီးအေ', region: 'Americas', espnSlug: 'bra.1' },
  { id: 'league-jleague', key: 'jleague', name: 'Japanese J1 League', shortName: 'J-League', myanmarName: 'ဂျပန် ဂျေလိဂ်', region: 'Asia', espnSlug: 'jpn.1' },
  { id: 'league-kleague', key: 'kleague', name: 'South Korean K League 1', shortName: 'K-League', myanmarName: 'တောင်ကိုရီးယား ကေလိဂ်', region: 'Asia', tsdbId: '4689', tsdbLeagueName: 'South Korean K League 1' }
];

const MMT_OFFSET_MS = 6.5 * 60 * 60 * 1000;

function toMyanmarDateAndTime(utcIsoOrDate: string, fallbackTime = '21:00'): { matchDate: string; kickoffTime: string } {
  const parsed = new Date(utcIsoOrDate);
  if (!isNaN(parsed.getTime())) {
    const mmt = new Date(parsed.getTime() + MMT_OFFSET_MS);
    const yyyy = mmt.getUTCFullYear();
    const mm = String(mmt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(mmt.getUTCDate()).padStart(2, '0');
    const hh = String(mmt.getUTCHours()).padStart(2, '0');
    const min = String(mmt.getUTCMinutes()).padStart(2, '0');
    return { matchDate: `${yyyy}-${mm}-${dd}`, kickoffTime: `${hh}:${min}` };
  }
  const nowMmt = new Date(Date.now() + MMT_OFFSET_MS);
  return { matchDate: nowMmt.toISOString().slice(0, 10), kickoffTime: fallbackTime };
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

const ESPN_DIRECT_HOSTS = [
  'https://site.api.espn.com',
  'https://site.web.api.espn.com'
];

const directTeamsCache = new Map<string, { teams: string[]; fetchedAt: number }>();
const directTsdbSeasonCache = new Map<string, { events: any[]; fetchedAt: number }>();
const DIRECT_TEAMS_TTL_MS = 6 * 60 * 60 * 1000;
const DIRECT_TSDB_SEASON_TTL_MS = 30 * 60 * 1000;

async function fetchJsonSimpleCors(url: string, timeoutMs = 9500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Plain simple GET with no custom headers or cache directives to maximize CORS/proxy compatibility
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEspnDirectPath(pathAndQuery: string, timeoutMs = 9500): Promise<any> {
  let lastErr: any;
  for (const host of ESPN_DIRECT_HOSTS) {
    try {
      return await fetchJsonSimpleCors(`${host}${pathAndQuery}`, timeoutMs);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('ESPN direct fetch failed');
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

function mapEspnEvent(event: any, spec: OfficialLeagueDef): ClientSyncedMatchPayload | null {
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

  let status: ClientSyncedMatchPayload['status'] = 'upcoming';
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

function mapTsdbEvent(ev: any, spec: OfficialLeagueDef): ClientSyncedMatchPayload | null {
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

  let status: ClientSyncedMatchPayload['status'] = 'upcoming';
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

export async function fetchOfficialFootballDirectFallback(options?: {
  leagueKeys?: string[];
  daysBack?: number;
  daysAhead?: number;
}): Promise<ClientLiveFootballPayload> {
  const daysBack = Math.min(3, Math.max(0, options?.daysBack ?? 1));
  const daysAhead = Math.min(7, Math.max(1, options?.daysAhead ?? 4));

  const requestedKeys =
    Array.isArray(options?.leagueKeys) && options!.leagueKeys.length > 0
      ? options!.leagueKeys.map((k) => k.trim().toLowerCase()).filter(Boolean)
      : OFFICIAL_LEAGUE_DEFS.map((l) => l.key);

  const selectedSpecs = OFFICIAL_LEAGUE_DEFS.filter((l) => requestedKeys.includes(l.key));
  const effectiveSpecs = selectedSpecs.length > 0 ? selectedSpecs : OFFICIAL_LEAGUE_DEFS;
  const dateCompactList = getMyanmarDateCompactList(daysBack, daysAhead);

  const warnings: string[] = [];
  let succeededCount = 0;

  const results = await mapWithConcurrency(effectiveSpecs, 3, async (spec) => {
    try {
      if (spec.espnSlug) {
        // ESPN scoreboard & teams endpoints allow CORS (*) directly from browser; use dual hosts & bounded concurrency (<= 6 total)
        const cachedTeams = directTeamsCache.get(spec.key);
        const teamsPromise =
          cachedTeams && Date.now() - cachedTeams.fetchedAt < DIRECT_TEAMS_TTL_MS
            ? Promise.resolve(cachedTeams.teams)
            : fetchEspnDirectPath(`/apis/site/v2/sports/soccer/${spec.espnSlug}/teams?limit=100`, 9500)
                .then((data) => {
                  const rawTeams: any[] = data?.sports?.[0]?.leagues?.[0]?.teams || [];
                  const tSet = new Set<string>();
                  for (const entry of rawTeams) {
                    const t = entry?.team || entry;
                    const name = String(t?.displayName || t?.shortDisplayName || t?.name || '').trim();
                    if (name) tSet.add(name);
                  }
                  const list = Array.from(tSet).sort((a, b) => a.localeCompare(b));
                  if (list.length > 0) {
                    directTeamsCache.set(spec.key, { teams: list, fetchedAt: Date.now() });
                  }
                  return list;
                })
                .catch(() => cachedTeams?.teams || []);

        const paths = [
          `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard`,
          ...dateCompactList.map(
            (d) => `/apis/site/v2/sports/soccer/${spec.espnSlug}/scoreboard?dates=${d}`
          )
        ];
        const boards = await mapWithConcurrency(paths, 2, async (p) => {
          try {
            return await fetchEspnDirectPath(p, 9500);
          } catch {
            return null;
          }
        });
        const anyBoardOk = boards.some((b) => b !== null);
        const leagueTeams = await teamsPromise;
        if (anyBoardOk || leagueTeams.length > 0) succeededCount++;

        const eventsById = new Map<string, any>();
        for (const b of boards) {
          const events: any[] = Array.isArray(b?.events) ? b.events : [];
          for (const ev of events) {
            if (ev?.id) eventsById.set(String(ev.id), ev);
          }
        }

        const matches: ClientSyncedMatchPayload[] = [];
        const teamSet = new Set<string>(leagueTeams);
        for (const ev of eventsById.values()) {
          const mapped = mapEspnEvent(ev, spec);
          if (mapped) {
            matches.push(mapped);
            teamSet.add(mapped.homeTeam);
            teamSet.add(mapped.awayTeam);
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
            teams: Array.from(teamSet).sort((a, b) => a.localeCompare(b)),
            source: 'ESPN Official Direct Feed',
            matchCount: matches.length
          } as ClientSyncedLeaguePayload,
          matches
        };
      }

      // K-League via TheSportsDB (CORS *) — query gently to avoid 429 rate-limiting
      const year = new Date(Date.now() + MMT_OFFSET_MS).getUTCFullYear();
      const cachedTeams = directTeamsCache.get(spec.key);
      const cachedSeason = directTsdbSeasonCache.get(spec.key);
      const needTeams = !cachedTeams || Date.now() - cachedTeams.fetchedAt >= DIRECT_TEAMS_TTL_MS;
      const needSeason = !cachedSeason || Date.now() - cachedSeason.fetchedAt >= DIRECT_TSDB_SEASON_TTL_MS;

      const nextRes = await fetchJsonSimpleCors(
        `https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=${spec.tsdbId}`,
        9500
      ).catch(() => null);
      const pastRes = await fetchJsonSimpleCors(
        `https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=${spec.tsdbId}`,
        9500
      ).catch(() => null);
      const seasonRes = needSeason
        ? await fetchJsonSimpleCors(
            `https://www.thesportsdb.com/api/v1/json/123/eventsseason.php?id=${spec.tsdbId}&s=${year}`,
            9500
          ).catch(() => null)
        : { events: cachedSeason?.events || [] };
      if (Array.isArray(seasonRes?.events) && seasonRes.events.length > 0 && needSeason) {
        directTsdbSeasonCache.set(spec.key, { events: seasonRes.events, fetchedAt: Date.now() });
      }
      const teamsRes =
        needTeams && spec.tsdbLeagueName
          ? await fetchJsonSimpleCors(
              `https://www.thesportsdb.com/api/v1/json/123/search_all_teams.php?l=${encodeURIComponent(spec.tsdbLeagueName)}`,
              9500
            ).catch(() => null)
          : null;

      if (teamsRes || (Array.isArray(seasonRes?.events) && seasonRes.events.length > 0) || nextRes || pastRes) {
        succeededCount++;
      }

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

      const matches: ClientSyncedMatchPayload[] = [];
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
        directTeamsCache.set(spec.key, { teams, fetchedAt: Date.now() });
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
          source: 'TheSportsDB Official Direct Feed',
          matchCount: matches.length
        } as ClientSyncedLeaguePayload,
        matches
      };
    } catch (err: any) {
      const msg = `${spec.name}: ${err?.message || 'Direct fetch failed'}`;
      warnings.push(msg);
      return {
        league: {
          id: spec.id,
          key: spec.key,
          name: spec.name,
          shortName: spec.shortName,
          myanmarName: spec.myanmarName,
          region: spec.region,
          teams: directTeamsCache.get(spec.key)?.teams || [],
          source: spec.espnSlug ? 'ESPN Official Direct Feed' : 'TheSportsDB Official Direct Feed',
          matchCount: 0,
          error: msg
        } as ClientSyncedLeaguePayload,
        matches: [] as ClientSyncedMatchPayload[]
      };
    }
  });

  if (succeededCount === 0) {
    throw new Error('တရားဝင် ဘောလုံးပွဲစဉ် ဆာဗာနှင့် ချိတ်ဆက်၍ မရပါ (Network / Upstream unavailable)');
  }

  const leagues: ClientSyncedLeaguePayload[] = [];
  const matchMap = new Map<string, ClientSyncedMatchPayload>();
  for (const r of results) {
    leagues.push(r.league);
    for (const m of r.matches) {
      matchMap.set(m.externalId, m);
    }
  }

  const matches = Array.from(matchMap.values()).sort((a, b) =>
    `${a.matchDate} ${a.kickoffTime}`.localeCompare(`${b.matchDate} ${b.kickoffTime}`)
  );

  const nowMmt = new Date(Date.now() + MMT_OFFSET_MS);
  return {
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
}
