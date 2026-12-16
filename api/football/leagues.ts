import { OFFICIAL_FOOTBALL_LEAGUES } from '../../server/liveFootballService.js';

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.status(200).json({
    success: true,
    leagues: OFFICIAL_FOOTBALL_LEAGUES,
  });
}
