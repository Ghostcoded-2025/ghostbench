import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

const BROWSER_ID_KEY = 'clonewars_browser_id';
const NAME_KEY = 'clonewars_name';
const CLONE_HUE_KEY = 'clonewars_clone_hue';

let supabase: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured');
  }
  if (!supabase) {
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return supabase;
}

/** Canonical app origin for Clone Wars — not the main arcade site (YOUR_MAIN_ARCADE_ORIGIN). */
export function getClonewarsAppUrl(): string {
  const fromEnv = import.meta.env.VITE_CLONEWARS_APP_URL?.replace(/\/$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') return window.location.origin.replace(/\/$/, '');
  return 'YOUR_CLONEWARS_APP_URL';
}

/**
 * Password reset redirect — must exactly match an entry in Supabase Auth → Redirect URLs.
 * Note: wildcard redirect URLs may not match paths with a trailing slash; add exact URLs.
 * Add exact URLs: `YOUR_CLONEWARS_APP_URL` and `YOUR_CLONEWARS_APP_URL/`
 */
export function getPasswordResetRedirectUrl(): string {
  return getClonewarsAppUrl();
}

export function getBrowserId(): string {
  let id = localStorage.getItem(BROWSER_ID_KEY);
  if (!id) {
    id = `browser_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(BROWSER_ID_KEY, id);
  }
  return id;
}

export function getGuestName(): string {
  return localStorage.getItem(NAME_KEY) || 'Clone';
}

export function setGuestName(name: string): void {
  localStorage.setItem(NAME_KEY, name.slice(0, 16) || 'Clone');
}

export function getCloneHue(): number {
  const raw = localStorage.getItem(CLONE_HUE_KEY);
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(360, n)) : 0;
}

export function setCloneHue(hue: number): void {
  localStorage.setItem(CLONE_HUE_KEY, String(Math.max(0, Math.min(360, Math.round(hue)))));
}

export interface PlayerAuthInfo {
  player_id: string;
  auth_user_id: string | null;
  email: string | null;
  username: string;
  is_authenticated: boolean;
  browser_id: string | null;
}

async function linkPlayerToAuth(authUserId: string, email: string): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/link_player_to_auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({
      browser_id_param: getBrowserId(),
      auth_user_id_param: authUserId,
      email_param: email,
    }),
  });
  if (!res.ok) throw new Error('Failed to link player account');
  return res.json() as Promise<string>;
}

async function updateUsernameIfUnset(playerId: string, username: string): Promise<void> {
  const check = await fetch(
    `${SUPABASE_URL}/rest/v1/game_players?player_id=eq.${playerId}&select=username`,
    {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    },
  );
  if (!check.ok) return;
  const rows = await check.json();
  const current = rows[0]?.username;
  if (current && current !== 'Player') return;

  await fetch(`${SUPABASE_URL}/rest/v1/game_players?player_id=eq.${playerId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ username: username.trim() }),
  });
}

export async function getCurrentPlayer(): Promise<PlayerAuthInfo | null> {
  if (!isSupabaseConfigured()) return null;
  const sb = getSupabase();
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.user) return null;

  const playerIdRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_player_id_by_auth`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ auth_user_id_param: session.user.id }),
  });
  if (!playerIdRes.ok) return null;
  const playerId = await playerIdRes.json();
  if (!playerId) return null;

  const infoRes = await fetch(
    `${SUPABASE_URL}/rest/v1/game_players?player_id=eq.${playerId}&select=player_id,auth_user_id,email,username,is_authenticated,browser_id`,
    { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
  );
  if (!infoRes.ok) return null;
  const rows = await infoRes.json();
  if (!rows.length) return null;

  const player = rows[0] as PlayerAuthInfo;
  if (player.username && player.username !== 'Player') {
    setGuestName(player.username);
  }
  return player;
}

export async function loginPlayer(email: string, password: string): Promise<PlayerAuthInfo> {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  if (!data.user) throw new Error('Login failed');

  await linkPlayerToAuth(data.user.id, email);
  const player = await getCurrentPlayer();
  if (!player) throw new Error('Could not load player profile');
  return player;
}

export async function registerPlayer(
  email: string,
  password: string,
  username: string,
): Promise<PlayerAuthInfo> {
  const sb = getSupabase();
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) throw error;
  if (!data.user) throw new Error('Registration failed');

  const playerId = await linkPlayerToAuth(data.user.id, email);
  await updateUsernameIfUnset(playerId, username);

  const player = await getCurrentPlayer();
  if (!player) {
    return {
      player_id: playerId,
      auth_user_id: data.user.id,
      email,
      username: username.trim() || 'Player',
      is_authenticated: true,
      browser_id: getBrowserId(),
    };
  }
  return player;
}

export async function logoutPlayer(): Promise<void> {
  const sb = getSupabase();
  await sb.auth.signOut();
}

export async function isAuthenticated(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { data: { session } } = await getSupabase().auth.getSession();
  return Boolean(session?.user);
}

export async function isClonewarsAdmin(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const sb = getSupabase();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return false;
  const { data, error } = await sb.rpc('is_clonewars_admin_user');
  if (error) return false;
  return data === true;
}

export function onAuthStateChange(cb: () => void): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const { data: { subscription } } = getSupabase().auth.onAuthStateChange(() => cb());
  return () => subscription.unsubscribe();
}

export async function getAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const { data: { session } } = await getSupabase().auth.getSession();
  return session?.access_token ?? null;
}

/** Sends password recovery email — add getPasswordResetRedirectUrl() to Supabase Auth redirect URLs. */
export async function sendPasswordReset(email: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: getPasswordResetRedirectUrl(),
  });
  if (error) throw error;
}

/** Set new password while holding a recovery session from the email link. */
export async function updatePassword(newPassword: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function hasAuthSession(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { data: { session } } = await getSupabase().auth.getSession();
  return Boolean(session);
}

/** Wait for Supabase to exchange the email recovery link for a session. */
export async function waitForRecoverySession(timeoutMs = 2500): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const sb = getSupabase();
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      sub.unsubscribe();
      resolve(ok);
    };

    const { data: { subscription: sub } } = sb.auth.onAuthStateChange((event, session) => {
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && session) {
        finish(true);
      }
    });

    const poll = async () => {
      const { data: { session } } = await sb.auth.getSession();
      if (session) {
        finish(true);
        return;
      }
      if (Date.now() >= deadline) {
        finish(false);
        return;
      }
      setTimeout(poll, 200);
    };

    void poll();
  });
}

export function onPasswordRecovery(cb: () => void): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const { data: { subscription } } = getSupabase().auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') cb();
  });
  return () => subscription.unsubscribe();
}
