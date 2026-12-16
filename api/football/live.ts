import { fetchOfficialFootballFeed } from '../../server/liveFootballService.js';

export const config = {
  maxDuration: 60,
};

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const query = req.query || {};
    const rawKeys = typeof query.leagueKeys === 'string' ? query.leagueKeys : '';
    const leagueKeys = rawKeys
      ? rawKeys.split(',').map((k: string) => k.trim()).filter(Boolean)
      : undefined;
    const daysBack = query.daysBack !== undefined ? Number(query.daysBack) : 1;
    const daysAhead = query.daysAhead !== undefined ? Number(query.daysAhead) : 4;
    const forceRefresh = query.refresh === '1' || query.refresh === 'true';

    const payload = await fetchOfficialFootballFeed({
      leagueKeys,
      daysBack: isNaN(daysBack) ? 1 : daysBack,
      daysAhead: isNaN(daysAhead) ? 4 : daysAhead,
      forceRefresh,
    });
    return res.status(200).json(payload);
  } catch (err: any) {
    console.error('Vercel /api/football/live Error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to fetch official football feed',
    });
  }
}
