import { DrawRound, TwoDDrawRound, FootballMatch } from '../types';

function compareStrDesc(a?: string, b?: string): number {
  const sa = (a || '').trim();
  const sb = (b || '').trim();
  if (sb > sa) return 1;
  if (sb < sa) return -1;
  return 0;
}

function normalizeTimeHHMM(raw?: string, fallback: string = '00:00'): string {
  const t = (raw || '').trim();
  const m = t.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return fallback;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export function get2DSessionRank(round: Pick<TwoDDrawRound, 'session' | 'name' | 'closingTime'>): number {
  if (round.session === 'evening') return 3;
  if (round.session === 'special') return 2;
  if (round.session === 'morning') return 1;
  const n = (round.name || '').toLowerCase();
  if (n.includes('ညနေ') || n.includes('04:30') || n.includes('16:30') || n.includes('evening')) return 3;
  if (n.includes('မနက်') || n.includes('12:01') || n.includes('morning')) return 1;
  const ct = normalizeTimeHHMM(round.closingTime, '');
  if (ct >= '15:00') return 3;
  if (ct > '12:30') return 2;
  return 1;
}

function get2DEffectiveTime(round: Pick<TwoDDrawRound, 'session' | 'name' | 'closingTime'>): string {
  const ct = normalizeTimeHHMM(round.closingTime, '');
  if (ct) return ct;
  const rank = get2DSessionRank(round);
  if (rank === 3) return '16:25';
  if (rank === 2) return '14:00';
  return '12:00';
}

/**
 * Canonical 3D round order:
 * 1. Open rounds always at the top (with reopenedForEdit rounds at the very top sorted by latest activity).
 * 2. Closed / Settled rounds below, strictly ordered by latest drawDate desc, then closingTime desc, then settledAt/updatedAt desc.
 */
export function sort3DRoundsCanonical<T extends DrawRound>(rounds: T[]): T[] {
  return [...rounds].sort((a, b) => {
    const aOpen = a.status === 'open' ? 1 : 0;
    const bOpen = b.status === 'open' ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;

    if (aOpen === 1 && bOpen === 1) {
      const aReopened = a.reopenedForEdit ? 1 : 0;
      const bReopened = b.reopenedForEdit ? 1 : 0;
      if (aReopened !== bReopened) return bReopened - aReopened;
      if (aReopened === 1 && bReopened === 1) {
        const activityCmp = compareStrDesc(
          a.updatedAt || a.lastEditedAt || '',
          b.updatedAt || b.lastEditedAt || ''
        );
        if (activityCmp !== 0) return activityCmp;
      }
    }

    const dateCmp = compareStrDesc(a.drawDate, b.drawDate);
    if (dateCmp !== 0) return dateCmp;

    const timeCmp = compareStrDesc(
      normalizeTimeHHMM(a.closingTime, '15:00'),
      normalizeTimeHHMM(b.closingTime, '15:00')
    );
    if (timeCmp !== 0) return timeCmp;

    const tsCmp = compareStrDesc(
      a.settledAt || a.firstSettledAt || a.updatedAt || '',
      b.settledAt || b.firstSettledAt || b.updatedAt || ''
    );
    if (tsCmp !== 0) return tsCmp;

    const nameCmp = compareStrDesc(a.name, b.name);
    if (nameCmp !== 0) return nameCmp;

    return compareStrDesc(a.id, b.id);
  });
}

/**
 * Canonical 2D round order:
 * 1. Open rounds always at the top (with reopenedForEdit rounds at the very top sorted by latest activity).
 * 2. Closed / Settled rounds below, strictly ordered by latest drawDate desc, then closingTime / session (evening > special > morning) desc.
 */
export function sort2DRoundsCanonical<T extends TwoDDrawRound>(rounds: T[]): T[] {
  return [...rounds].sort((a, b) => {
    const aOpen = a.status === 'open' ? 1 : 0;
    const bOpen = b.status === 'open' ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;

    if (aOpen === 1 && bOpen === 1) {
      const aReopened = a.reopenedForEdit ? 1 : 0;
      const bReopened = b.reopenedForEdit ? 1 : 0;
      if (aReopened !== bReopened) return bReopened - aReopened;
      if (aReopened === 1 && bReopened === 1) {
        const activityCmp = compareStrDesc(
          a.updatedAt || a.lastEditedAt || '',
          b.updatedAt || b.lastEditedAt || ''
        );
        if (activityCmp !== 0) return activityCmp;
      }
    }

    const dateCmp = compareStrDesc(a.drawDate, b.drawDate);
    if (dateCmp !== 0) return dateCmp;

    const timeCmp = compareStrDesc(get2DEffectiveTime(a), get2DEffectiveTime(b));
    if (timeCmp !== 0) return timeCmp;

    const sessionCmp = get2DSessionRank(b) - get2DSessionRank(a);
    if (sessionCmp !== 0) return sessionCmp;

    const tsCmp = compareStrDesc(
      a.settledAt || a.firstSettledAt || a.updatedAt || '',
      b.settledAt || b.firstSettledAt || b.updatedAt || ''
    );
    if (tsCmp !== 0) return tsCmp;

    const nameCmp = compareStrDesc(a.name, b.name);
    if (nameCmp !== 0) return nameCmp;

    return compareStrDesc(a.id, b.id);
  });
}

/**
 * Canonical Football match order:
 * 1. Non-finished (live, upcoming, postponed, void) at top (live first, then matchDate desc, kickoffTime desc).
 * 2. Finished matches below, strictly ordered by matchDate desc, kickoffTime desc.
 */
export function sortFootballMatchesCanonical<T extends FootballMatch>(matches: T[]): T[] {
  return [...matches].sort((a, b) => {
    const aUnfinished = a.status !== 'finished' ? 1 : 0;
    const bUnfinished = b.status !== 'finished' ? 1 : 0;
    if (aUnfinished !== bUnfinished) return bUnfinished - aUnfinished;

    if (aUnfinished === 1 && bUnfinished === 1) {
      const aLive = a.status === 'live' ? 1 : 0;
      const bLive = b.status === 'live' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
    }

    const dateCmp = compareStrDesc(a.matchDate, b.matchDate);
    if (dateCmp !== 0) return dateCmp;

    const timeCmp = compareStrDesc(
      normalizeTimeHHMM(a.kickoffTime, '00:00'),
      normalizeTimeHHMM(b.kickoffTime, '00:00')
    );
    if (timeCmp !== 0) return timeCmp;

    const tsCmp = compareStrDesc(a.updatedAt || '', b.updatedAt || '');
    if (tsCmp !== 0) return tsCmp;

    return compareStrDesc(a.id, b.id);
  });
}

export function sortSettled3DByDateDesc<T extends DrawRound>(rounds: T[]): T[] {
  return [...rounds].sort((a, b) => {
    const dateCmp = compareStrDesc(a.drawDate, b.drawDate);
    if (dateCmp !== 0) return dateCmp;
    const timeCmp = compareStrDesc(
      normalizeTimeHHMM(a.closingTime, '15:00'),
      normalizeTimeHHMM(b.closingTime, '15:00')
    );
    if (timeCmp !== 0) return timeCmp;
    return compareStrDesc(a.settledAt || a.updatedAt || '', b.settledAt || b.updatedAt || '');
  });
}

export function sortSettled2DByDateDesc<T extends TwoDDrawRound>(rounds: T[]): T[] {
  return [...rounds].sort((a, b) => {
    const dateCmp = compareStrDesc(a.drawDate, b.drawDate);
    if (dateCmp !== 0) return dateCmp;
    const timeCmp = compareStrDesc(get2DEffectiveTime(a), get2DEffectiveTime(b));
    if (timeCmp !== 0) return timeCmp;
    const sessionCmp = get2DSessionRank(b) - get2DSessionRank(a);
    if (sessionCmp !== 0) return sessionCmp;
    return compareStrDesc(a.settledAt || a.updatedAt || '', b.settledAt || b.updatedAt || '');
  });
}
