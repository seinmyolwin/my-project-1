import express from 'express';
import type { Request, Response } from 'express';

export interface ThreeDHistoryRow {
  date: string;
  n: string;
  x: string[];
  packed: string;
}

const GLO_LATEST_URL = 'https://www.glo.or.th/api/lottery/getLatestLottery';
const GLO_BY_DATE_URL = 'https://www.glo.or.th/api/lottery/getLotteryAward';
const CACHE_TTL_MS = 15 * 60 * 1000;

let cachedPayload: { fetchedAt: number; draws: ThreeDHistoryRow[] } | null = null;

function extractGloDraw(resp: any): ThreeDHistoryRow | null {
  const date = typeof resp?.date === 'string' ? resp.date.slice(0, 10) : '';
  const d = resp?.data;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !d?.first?.number?.[0]?.value) return null;

  const sortRound = (arr: any) =>
    Array.isArray(arr) ? arr.slice().sort((a, b) => (a?.round || 0) - (b?.round || 0)) : [];
  const last3 = (v: any) => String(v || '').replace(/\D/g, '').slice(-3);

  const first = last3(d.first.number[0].value);
  if (!/^\d{3}$/.test(first)) return null;

  const l3f = sortRound(d.last3f?.number)
    .map((item: any) => String(item?.value || '').replace(/\D/g, '').padStart(3, '0').slice(-3))
    .filter((v: string) => /^\d{3}$/.test(v));
  const l3b = sortRound(d.last3b?.number)
    .map((item: any) => String(item?.value || '').replace(/\D/g, '').padStart(3, '0').slice(-3))
    .filter((v: string) => /^\d{3}$/.test(v));
  const sec = sortRound(d.second?.number)
    .map((item: any) => last3(item?.value))
    .filter((v: string) => /^\d{3}$/.test(v));
  const thr = sortRound(d.third?.number)
    .map((item: any) => last3(item?.value))
    .filter((v: string) => /^\d{3}$/.test(v));
  const fou = sortRound(d.fourth?.number)
    .map((item: any) => last3(item?.value))
    .filter((v: string) => /^\d{3}$/.test(v));

  const packed = [first, ...l3f, ...l3b, ...sec, ...thr, ...fou].join('');
  return { date, n: first, x: [...l3f, ...l3b], packed };
}

async function fetchGloLatest(): Promise<ThreeDHistoryRow | null> {
  const res = await fetch(GLO_LATEST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json?.status || !json?.response) return null;
  return extractGloDraw(json.response);
}

async function fetchGloByDate(day: number, month: number, year: number): Promise<ThreeDHistoryRow | null> {
  try {
    const res = await fetch(GLO_BY_DATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: String(day).padStart(2, '0'),
        month: String(month).padStart(2, '0'),
        year: String(year)
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json?.status || !json?.response) return null;
    return extractGloDraw(json.response);
  } catch {
    return null;
  }
}

export function createLiveThreeDRouter() {
  const router = express.Router();

  router.get('/3d/history', async (_req: Request, res: Response) => {
    try {
      const now = Date.now();
      if (cachedPayload && now - cachedPayload.fetchedAt < CACHE_TTL_MS) {
        return res.json({ ok: true, cached: true, draws: cachedPayload.draws });
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const map = new Map<string, ThreeDHistoryRow>();

      const latest = await fetchGloLatest();
      if (latest && latest.date <= todayIso) {
        map.set(latest.date, latest);
      }

      // Also check previous draw window (current month + previous month) so no draw is skipped
      const cur = new Date();
      const targets: Array<[number, number, number]> = [];
      for (let mBack = 0; mBack <= 1; mBack++) {
        const dt = new Date(cur.getFullYear(), cur.getMonth() - mBack, 1);
        const y = dt.getFullYear();
        const m = dt.getMonth() + 1;
        for (const day of [1, 2, 16, 17]) {
          targets.push([day, m, y]);
        }
      }
      const extras = await Promise.all(targets.map(([d, m, y]) => fetchGloByDate(d, m, y)));
      for (const row of extras) {
        if (row && row.date <= todayIso && !map.has(row.date)) {
          map.set(row.date, row);
        }
      }

      const draws = Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
      if (draws.length > 0) {
        cachedPayload = { fetchedAt: now, draws };
      }

      return res.json({ ok: true, cached: false, draws });
    } catch {
      return res.status(502).json({ ok: false, draws: [] });
    }
  });

  return router;
}
