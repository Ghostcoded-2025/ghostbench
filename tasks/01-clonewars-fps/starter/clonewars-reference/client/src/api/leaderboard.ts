import type { SessionType } from '@clonewars/shared';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

function headers() {
  return {
    'Content-Type': 'application/json',
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
}

function browserId(): string {
  const key = 'clonewars_browser_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `browser_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export async function getOrCreatePlayer(username: string): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;

  const bid = browserId();
  const find = await fetch(
    `${SUPABASE_URL}/rest/v1/game_players?browser_id=eq.${encodeURIComponent(bid)}&select=player_id`,
    { headers: headers() },
  );
  if (find.ok) {
    const rows = await find.json();
    if (rows.length > 0) return rows[0].player_id;
  }

  const create = await fetch(`${SUPABASE_URL}/rest/v1/game_players`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ browser_id: bid, username }),
  });
  if (create.ok) {
    const row = await create.json();
    return row[0]?.player_id ?? null;
  }
  return null;
}

export async function submitScore(
  username: string,
  score: number,
  difficulty: string,
  sessionType: SessionType = 'solo',
): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn('Supabase not configured — score not saved');
    return;
  }

  const playerId = await getOrCreatePlayer(username);
  if (!playerId) return;

  await fetch(`${SUPABASE_URL}/rest/v1/game_scores`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      player_id: playerId,
      game_name: 'clonewars',
      score,
      difficulty,
      session_type: sessionType,
    }),
  });
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  score: number;
}

export function sessionTypeLabel(sessionType: SessionType): string {
  switch (sessionType) {
    case 'solo':
      return 'Solo';
    case 'coop':
      return 'Co-op';
    case 'ffa':
      return 'FFA';
  }
}

export async function fetchLeaderboard(
  difficulty: string,
  sessionType: SessionType,
  limit = 10,
): Promise<LeaderboardEntry[]> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return [];

  const url =
    `${SUPABASE_URL}/rest/v1/game_scores?game_name=eq.clonewars` +
    `&difficulty=eq.${encodeURIComponent(difficulty)}` +
    `&session_type=eq.${encodeURIComponent(sessionType)}` +
    `&select=score,player_id&order=score.desc&limit=100`;

  const res = await fetch(url, { headers: headers() });
  if (!res.ok) return [];

  const scores = await res.json();
  const topByPlayer = new Map<string, number>();
  for (const s of scores) {
    if (!topByPlayer.has(s.player_id) || s.score > topByPlayer.get(s.player_id)!) {
      topByPlayer.set(s.player_id, s.score);
    }
  }

  const playerIds = [...topByPlayer.keys()];
  if (playerIds.length === 0) return [];

  const namesRes = await fetch(
    `${SUPABASE_URL}/rest/v1/game_players?player_id=in.(${playerIds.join(',')})&select=player_id,username`,
    { headers: headers() },
  );
  const names = namesRes.ok ? await namesRes.json() : [];
  const nameMap = new Map(names.map((n: { player_id: string; username: string }) => [n.player_id, n.username]));

  return [...topByPlayer.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([pid, score], i) => ({
      rank: i + 1,
      username: (nameMap.get(pid) as string) || 'Unknown',
      score,
    }));
}
