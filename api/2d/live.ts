import { fetchLiveTwoDData } from '../../server/liveTwoDService.js';

export const config = {
  maxDuration: 30,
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
    const payload = await fetchLiveTwoDData();
    return res.status(200).json(payload);
  } catch (err: any) {
    console.error('Vercel /api/2d/live Error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to fetch 2D live feed',
    });
  }
}
