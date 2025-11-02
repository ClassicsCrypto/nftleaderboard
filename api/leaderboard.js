import { kv } from '@vercel/kv';

export const maxDuration = 60;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Get collection address from request query
    const { collectionAddress } = req.query;

    // Return 400 error if collectionAddress is missing
    if (!collectionAddress) {
      return res.status(400).json({ error: 'collectionAddress is required' });
    }

    // Fetch leaderboard data from Vercel KV using dynamic keys
    const ethLeaderboard = await kv.hgetall(`leaderboard:${collectionAddress}:eth`);
    const apeLeaderboard = await kv.hgetall(`leaderboard:${collectionAddress}:ape`);

    // Return JSON response
    return res.status(200).json({
      ethLeaderboard,
      apeLeaderboard
    });
  } catch (error) {
    console.error('Error fetching leaderboard data:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
