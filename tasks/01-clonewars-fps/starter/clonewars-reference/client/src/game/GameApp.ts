import {
  FPS,
  DEFAULT_MAP_ID,
  Simulation,
  WEAPON_HOTKEYS,
  WEAPON_LABELS,
  WEAPON_ORDER,
  type Difficulty,
  type GameMode,
  type GamePreset,
  type GamePresetConfig,
  type GameOverResults,
  type LobbyState,
  type BalanceAppliedNotice,
  type SessionType,
  type WeaponType,
  type WorldState,
} from '@clonewars/shared';
import { fetchLeaderboard, sessionTypeLabel, submitScore } from '../api/leaderboard.js';
import { fetchActivePresets, findPreset, presetSelectHtml } from '../api/presets.js';
import {
  getCurrentPlayer,
  getGuestName,
  isClonewarsAdmin,
  isSupabaseConfigured,
  loginPlayer,
  logoutPlayer,
  onAuthStateChange,
  onPasswordRecovery,
  registerPlayer,
  sendPasswordReset,
  setGuestName,
  updatePassword,
  waitForRecoverySession,
  type PlayerAuthInfo,
} from '../api/auth.js';
import { verifyAdminAccess } from '../api/adminPresets.js';
import { BalanceStudio } from '../game/BalanceStudio.js';
import { InputHandler } from '../game/InputHandler.js';
import { MiniMap } from '../game/MiniMap.js';
import { Renderer } from '../game/Renderer.js';
import { GameClient, type NetStatus } from '../net/GameClient.js';
import { drawClonePreview, getCloneTintColor, setCloneTintColor } from './cloneTint.js';
import { VisualEffects } from './VisualEffects.js';
import { interpDelayFromRtt, SnapshotBuffer } from './StateInterpolator.js';

/** ~25 Hz. The server keeps the latest input only. */
const INPUT_SEND_MS = 40;
const PARTY_COLORS = ['#3ee0b0', '#3ec1ff', '#ffc14a', '#ff6b8a'];

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function partyColor(id: string, ids: string[]): string {
  const idx = [...ids].sort().indexOf(id);
  return PARTY_COLORS[(idx < 0 ? 0 : idx) % PARTY_COLORS.length];
}

function pingTier(ms: number): string {
  if (ms <= 80) return 'ping-good';
  if (ms <= 160) return 'ping-ok';
  return 'ping-bad';
}

type Screen = 'menu' | 'lobby' | 'game' | 'gameover' | 'pause' | 'login' | 'admin' | 'forgot-password' | 'reset-password';

export class GameApp {
  private root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private miniMapCanvas!: HTMLCanvasElement;
  private renderer!: Renderer;
  private miniMap!: MiniMap;
  private input!: InputHandler;
  private client: GameClient | null = null;
  private simulation: Simulation | null = null;
  private screen: Screen = 'menu';
  private localPlayerId: string | null = null;
  private currentState: WorldState | null = null;
  private loopId: number | null = null;
  private loopRunning = false;
  private playerName = getGuestName();
  private presetSlug: Difficulty = 'coop-easy';
  private presets: GamePreset[] = [];
  private mode: GameMode = 'coop';
  private lobby: LobbyState | null = null;
  private gameOverResults: GameOverResults | null = null;
  private isOnline = false;
  private lastCamera = { x: 0, y: 0 };
  private lastFrameAt = 0;
  private paused = false;
  private authPlayer: PlayerAuthInfo | null = null;
  private isAdmin = false;
  private balanceStudio: BalanceStudio | null = null;
  private balanceOpen = false;
  private hostTuning = false;
  private netStatus: NetStatus = 'connecting';
  private rttMs: number | null = null;
  private appliedPresetName: string | null = null;
  private snapshots = new SnapshotBuffer();
  private interpDelayMs = interpDelayFromRtt(null);
  private loginTab: 'login' | 'register' = 'login';
  private loginSuccessMessage = '';
  private lastHudUpdate = 0;
  private lastInputSent = 0;
  private cachedMap: { cover: WorldState['cover']; buildings: WorldState['buildings'] } | null = null;
  private spectateTargetId: string | null = null;
  private lobbyError: string | null = null;
  private visualEffects = new VisualEffects();
  private prevEffectState: WorldState | null = null;
  private activePresetConfig: GamePresetConfig | null = null;

  private hudEl!: HTMLElement;
  private scoreboardEl!: HTMLElement;
  private overlayEl!: HTMLElement;
  private partyEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private drawerEl!: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.renderShell();
    void this.initApp();
  }

  private async reloadPresets(): Promise<void> {
    const presets = await fetchActivePresets();
    this.presets = presets;
    if (!presets.some((p) => p.slug === this.presetSlug)) {
      this.presetSlug = presets[0]?.slug ?? 'coop-easy';
    }
  }

  private async initApp(): Promise<void> {
    if (isSupabaseConfigured()) {
      onAuthStateChange(() => void this.refreshAuthState());
      onPasswordRecovery(() => {
        window.location.hash = '#/reset-password';
        void this.showResetPassword();
      });
      await this.refreshAuthState();
    }
    await this.reloadPresets();
    await this.checkRecoveryLanding();
    this.handleRoute();
    window.addEventListener('hashchange', () => this.handleRoute());
  }

  /** User opened a recovery link — Supabase lands on app origin with ?code= or hash tokens */
  private async checkRecoveryLanding(): Promise<void> {
    if (!isSupabaseConfigured()) return;
    const hash = window.location.hash;
    const search = window.location.search;
    const looksLikeRecovery =
      search.includes('code=') ||
      hash.includes('type=recovery') ||
      hash.includes('access_token');
    if (!looksLikeRecovery && hash.replace(/^#\/?/, '').split('?')[0] !== 'reset-password') {
      return;
    }
    const ready = await waitForRecoverySession();
    if (ready) {
      window.location.hash = '#/reset-password';
      await this.showResetPassword();
    }
  }

  private async refreshAuthState(): Promise<void> {
    this.authPlayer = await getCurrentPlayer();
    this.isAdmin = await isClonewarsAdmin();
    if (this.authPlayer?.username && this.authPlayer.username !== 'Player') {
      this.playerName = this.authPlayer.username;
      setGuestName(this.playerName);
    }
    if (this.screen === 'menu') {
      this.showMenu();
    } else if (this.authPlayer && (this.screen === 'login' || this.screen === 'forgot-password')) {
      window.location.hash = '';
      this.showMenu();
    } else if (this.screen === 'login' || this.screen === 'admin') {
      this.handleRoute();
    }
  }

  private handleRoute(): void {
    const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0];
    if (hash === 'admin') {
      void this.showAdmin();
      return;
    }
    if (hash === 'reset-password') {
      void this.showResetPassword();
      return;
    }
    if (hash === 'forgot-password') {
      this.showForgotPassword();
      return;
    }
    if (hash === 'login') {
      if (this.authPlayer) {
        window.location.hash = '';
        this.showMenu();
      } else {
        this.showLogin();
      }
      return;
    }
    if (this.screen === 'admin' || this.screen === 'login' || this.screen === 'forgot-password' || this.screen === 'reset-password') {
      this.showMenu();
    }
  }

  private authBarHtml(): string {
    if (!isSupabaseConfigured()) return '';
    const label = this.authPlayer
      ? `Signed in as ${this.authPlayer.username !== 'Player' ? this.authPlayer.username : this.authPlayer.email}`
      : `Guest · ${this.playerName}`;
    return `
      <div class="auth-bar">
        <span class="auth-label">${label}</span>
        <div class="auth-actions">
          ${this.isAdmin ? '<button class="btn btn-sm" id="btn-admin">Admin</button>' : ''}
          ${
            this.authPlayer
              ? '<button class="btn btn-sm secondary" id="btn-logout">Logout</button>'
              : '<button class="btn btn-sm secondary" id="btn-login">Login</button>'
          }
        </div>
      </div>`;
  }

  private bindAuthBar(): void {
    this.overlayEl.querySelector('#btn-login')?.addEventListener('click', () => {
      window.location.hash = '#/login';
      this.showLogin();
    });
    this.overlayEl.querySelector('#btn-logout')?.addEventListener('click', () => void this.handleLogout());
    this.overlayEl.querySelector('#btn-admin')?.addEventListener('click', () => {
      window.location.hash = '#/admin';
      void this.showAdmin();
    });
  }

  private async handleLogout(): Promise<void> {
    await logoutPlayer();
    this.authPlayer = null;
    this.isAdmin = false;
    window.location.hash = '';
    this.showMenu();
  }

  private showLogin(): void {
    this.screen = 'login';
    const successMsg = this.loginSuccessMessage;
    this.loginSuccessMessage = '';
    this.miniMapCanvas?.classList.add('hidden');
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.hudEl.innerHTML = '';

    const isLogin = this.loginTab === 'login';
    this.overlayEl.innerHTML = `
      ${this.authBarHtml()}
      <div class="panel">
        <h2>${isLogin ? 'LOGIN' : 'REGISTER'}</h2>
        <p class="hint">Sync scores across devices. Guests can still play with a local name.</p>
        <div class="tab-row">
          <button class="btn btn-sm ${isLogin ? '' : 'secondary'}" id="tab-login">Login</button>
          <button class="btn btn-sm ${!isLogin ? '' : 'secondary'}" id="tab-register">Register</button>
        </div>
        ${
          isLogin
            ? `
          <input id="login-email" type="email" placeholder="Email" />
          <input id="login-password" type="password" placeholder="Password" />
          <p class="forgot-row"><button type="button" class="btn-link" id="btn-forgot">Forgot password?</button></p>
        `
            : `
          <input id="reg-email" type="email" placeholder="Email" />
          <input id="reg-password" type="password" placeholder="Password (min 6)" />
          <input id="reg-username" placeholder="Username" maxlength="50" value="${this.playerName === 'Clone' ? '' : this.playerName}" />
        `
        }
        <div class="error hidden" id="auth-err"></div>
        ${successMsg ? `<p class="success-msg">${successMsg}</p>` : ''}
        <button class="btn" id="auth-submit">${isLogin ? 'Sign in' : 'Create account'}</button>
        <button class="btn secondary" id="auth-guest">Continue as guest</button>
      </div>`;

    this.bindAuthBar();
    this.overlayEl.querySelector('#tab-login')!.addEventListener('click', () => {
      this.loginTab = 'login';
      this.showLogin();
    });
    this.overlayEl.querySelector('#tab-register')!.addEventListener('click', () => {
      this.loginTab = 'register';
      this.showLogin();
    });
    this.overlayEl.querySelector('#auth-guest')!.addEventListener('click', () => {
      window.location.hash = '';
      this.showMenu();
    });
    this.overlayEl.querySelector('#btn-forgot')?.addEventListener('click', () => {
      window.location.hash = '#/forgot-password';
      this.showForgotPassword();
    });
    this.overlayEl.querySelector('#auth-submit')!.addEventListener('click', () => void this.submitAuth());
  }

  private showForgotPassword(): void {
    this.screen = 'forgot-password';
    this.miniMapCanvas?.classList.add('hidden');
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.hudEl.innerHTML = '';

    this.overlayEl.innerHTML = `
      ${this.authBarHtml()}
      <div class="panel">
        <h2>RESET PASSWORD</h2>
        <p class="hint">We'll email you a link to set a new password.</p>
        <input id="forgot-email" type="email" placeholder="Email" />
        <div class="error hidden" id="auth-err"></div>
        <p class="success-msg hidden" id="forgot-sent">If an account exists for that email, you'll get a reset link shortly.</p>
        <button class="btn" id="forgot-submit">Send reset link</button>
        <button class="btn secondary" id="forgot-back">Back to login</button>
      </div>`;

    this.bindAuthBar();
    this.overlayEl.querySelector('#forgot-back')!.addEventListener('click', () => {
      window.location.hash = '#/login';
      this.loginTab = 'login';
      this.showLogin();
    });
    this.overlayEl.querySelector('#forgot-submit')!.addEventListener('click', () => void this.submitForgotPassword());
  }

  private async submitForgotPassword(): Promise<void> {
    const errEl = this.overlayEl.querySelector('#auth-err') as HTMLElement;
    const sentEl = this.overlayEl.querySelector('#forgot-sent') as HTMLElement;
    errEl.classList.add('hidden');
    sentEl.classList.add('hidden');
    try {
      const email = (this.overlayEl.querySelector('#forgot-email') as HTMLInputElement).value.trim();
      if (!email) throw new Error('Enter your email address');
      await sendPasswordReset(email);
      sentEl.classList.remove('hidden');
      (this.overlayEl.querySelector('#forgot-submit') as HTMLButtonElement).disabled = true;
    } catch (e) {
      errEl.textContent = e instanceof Error ? e.message : 'Could not send reset email';
      errEl.classList.remove('hidden');
    }
  }

  private async showResetPassword(): Promise<void> {
    this.screen = 'reset-password';
    this.miniMapCanvas?.classList.add('hidden');
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.hudEl.innerHTML = '';

    this.overlayEl.innerHTML = `
      ${this.authBarHtml()}
      <div class="panel">
        <h2>NEW PASSWORD</h2>
        <p class="hint" id="reset-status">Verifying reset link…</p>
        <div class="reset-form hidden" id="reset-form">
          <input id="reset-password" type="password" placeholder="New password (min 6)" autocomplete="new-password" />
          <input id="reset-confirm" type="password" placeholder="Confirm password" autocomplete="new-password" />
          <div class="error hidden" id="auth-err"></div>
          <p class="success-msg hidden" id="reset-done">Password updated. Sign in with your new password.</p>
          <button class="btn" id="reset-submit">Update password</button>
        </div>
        <button class="btn secondary hidden" id="reset-back">Back to login</button>
      </div>`;

    this.bindAuthBar();
    this.overlayEl.querySelector('#reset-back')!.addEventListener('click', () => {
      window.location.hash = '#/login';
      this.loginTab = 'login';
      this.showLogin();
    });
    this.overlayEl.querySelector('#reset-submit')?.addEventListener('click', () => void this.submitResetPassword());

    const ready = await waitForRecoverySession();
    const statusEl = this.overlayEl.querySelector('#reset-status') as HTMLElement;
    const formEl = this.overlayEl.querySelector('#reset-form') as HTMLElement;
    const backEl = this.overlayEl.querySelector('#reset-back') as HTMLElement;

    if (ready) {
      statusEl.textContent = 'Choose a new password for your account.';
      formEl.classList.remove('hidden');
      backEl.classList.add('hidden');
    } else {
      statusEl.textContent = 'This link is invalid or has expired.';
      formEl.classList.add('hidden');
      backEl.classList.remove('hidden');
    }
  }

  private async submitResetPassword(): Promise<void> {
    const errEl = this.overlayEl.querySelector('#auth-err') as HTMLElement;
    const doneEl = this.overlayEl.querySelector('#reset-done') as HTMLElement;
    errEl.classList.add('hidden');
    try {
      const password = (this.overlayEl.querySelector('#reset-password') as HTMLInputElement).value;
      const confirm = (this.overlayEl.querySelector('#reset-confirm') as HTMLInputElement).value;
      if (password.length < 6) throw new Error('Password must be at least 6 characters');
      if (password !== confirm) throw new Error('Passwords do not match');
      await updatePassword(password);
      await logoutPlayer();
      doneEl.classList.remove('hidden');
      (this.overlayEl.querySelector('#reset-submit') as HTMLButtonElement).disabled = true;
      this.loginSuccessMessage = 'Password updated — sign in with your new password.';
      setTimeout(() => {
        window.location.hash = '#/login';
        this.loginTab = 'login';
        this.showLogin();
      }, 1500);
    } catch (e) {
      errEl.textContent = e instanceof Error ? e.message : 'Could not update password';
      errEl.classList.remove('hidden');
    }
  }

  private async submitAuth(): Promise<void> {
    const errEl = this.overlayEl.querySelector('#auth-err') as HTMLElement;
    errEl.classList.add('hidden');
    try {
      if (this.loginTab === 'login') {
        const email = (this.overlayEl.querySelector('#login-email') as HTMLInputElement).value.trim();
        const password = (this.overlayEl.querySelector('#login-password') as HTMLInputElement).value;
        await loginPlayer(email, password);
      } else {
        const email = (this.overlayEl.querySelector('#reg-email') as HTMLInputElement).value.trim();
        const password = (this.overlayEl.querySelector('#reg-password') as HTMLInputElement).value;
        const username = (this.overlayEl.querySelector('#reg-username') as HTMLInputElement).value.trim();
        if (password.length < 6) throw new Error('Password must be at least 6 characters');
        if (username.length < 2) throw new Error('Username must be at least 2 characters');
        await registerPlayer(email, password, username);
      }
      this.authPlayer = await getCurrentPlayer();
      this.isAdmin = await isClonewarsAdmin();
      if (this.authPlayer?.username && this.authPlayer.username !== 'Player') {
        this.playerName = this.authPlayer.username;
        setGuestName(this.playerName);
      }
      window.location.hash = '';
      this.showMenu();
    } catch (e) {
      errEl.textContent = e instanceof Error ? e.message : 'Authentication failed';
      errEl.classList.remove('hidden');
    }
  }

  private async showAdmin(): Promise<void> {
    if (!isSupabaseConfigured()) {
      this.showMenu();
      return;
    }
    if (!this.authPlayer) {
      window.location.hash = '#/login';
      this.showLogin();
      return;
    }
    const ok = await verifyAdminAccess();
    if (!ok) {
      window.location.hash = '';
      this.showMenu();
      return;
    }

    this.screen = 'admin';
    this.overlayEl.classList.add('balance-fullscreen');
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.hudEl.innerHTML = '';
    this.balanceStudio = new BalanceStudio(this.overlayEl, {
      variant: 'admin',
      presets: [],
      selectedSlug: this.presetSlug,
      canSave: true,
      canApply: false,
      onClose: () => {
        this.overlayEl.classList.remove('balance-fullscreen');
        this.balanceStudio = null;
        window.location.hash = '';
        this.showMenu();
      },
      onSaved: () => { void this.reloadPresets(); },
    });
    await this.balanceStudio.open();
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <div class="game-wrap">
        <canvas id="game-canvas"></canvas>
        <canvas id="mini-map" class="mini-map hidden"></canvas>
        <div class="hud" id="hud"></div>
        <div class="party-strip hidden" id="party-strip"></div>
        <div class="toast hidden" id="toast"></div>
        <div class="scoreboard hidden" id="scoreboard"></div>
        <div class="overlay hidden" id="overlay"></div>
        <div class="balance-drawer hidden" id="balance-drawer"></div>
      </div>
    `;
    this.canvas = this.root.querySelector('#game-canvas')!;
    this.miniMapCanvas = this.root.querySelector('#mini-map')!;
    this.hudEl = this.root.querySelector('#hud')!;
    this.scoreboardEl = this.root.querySelector('#scoreboard')!;
    this.overlayEl = this.root.querySelector('#overlay')!;
    this.partyEl = this.root.querySelector('#party-strip')!;
    this.toastEl = this.root.querySelector('#toast')!;
    this.drawerEl = this.root.querySelector('#balance-drawer')!;
    this.renderer = new Renderer(this.canvas);
    this.renderer.setCloneTint(getCloneTintColor());
    this.miniMap = new MiniMap(this.miniMapCanvas);
    this.input = new InputHandler(this.canvas);
    this.input.onPause = () => {
      if (this.balanceOpen) {
        this.closeBalance();
        return;
      }
      this.togglePause();
    };
  }

  private showMenu(): void {
    this.screen = 'menu';
    this.overlayEl.classList.remove('balance-fullscreen');
    this.miniMapCanvas?.classList.add('hidden');
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.partyEl?.classList.add('hidden');
    this.hudEl.innerHTML = '';

    void this.reloadPresets().then(() => {
      const preset = findPreset(this.presets, this.presetSlug);
      return fetchLeaderboard(this.presetSlug, preset.mode, 5);
    }).then((entries) => {
      const preset = findPreset(this.presets, this.presetSlug);
      const lb = entries.length
        ? entries.map((e) => `<div>#${e.rank} ${e.username} — ${e.score}</div>`).join('')
        : '<div>No scores yet</div>';

      this.overlayEl.innerHTML = `
        ${this.authBarHtml()}
        <div class="panel">
          <h1>CLONE WARS</h1>
          <input id="player-name" value="${this.playerName}" placeholder="Your name" maxlength="16" ${this.authPlayer ? 'disabled' : ''} />
          <div class="clone-color-picker">
            <canvas id="clone-preview" width="72" height="72"></canvas>
            <label class="clone-color-label">
              Clone tint
              <input id="clone-color" type="color" value="${getCloneTintColor()}" />
            </label>
          </div>
          ${presetSelectHtml(this.presets.length ? this.presets : [preset], this.presetSlug)}
          <button class="btn" id="btn-sp">Single Player</button>
          <button class="btn" id="btn-create">Create Multiplayer Room</button>
          <button class="btn" id="btn-join">Join Room</button>
          <div style="margin-top:1rem;text-align:left;font-size:12px;color:#888">
            <strong>${sessionTypeLabel(preset.mode)} Leaderboard (${preset.name})</strong>
            ${lb}
          </div>
        </div>
      `;

      this.bindAuthBar();
      this.overlayEl.querySelector('#btn-sp')!.addEventListener('click', () => void this.startSinglePlayer());
      this.overlayEl.querySelector('#btn-create')!.addEventListener('click', () => this.showCreateLobby());
      this.overlayEl.querySelector('#btn-join')!.addEventListener('click', () => this.showJoinLobby());
      this.overlayEl.querySelector('#player-name')!.addEventListener('change', (e) => {
        if (this.authPlayer) return;
        this.playerName = (e.target as HTMLInputElement).value.slice(0, 16) || 'Clone';
        setGuestName(this.playerName);
      });
      this.overlayEl.querySelector('#preset')!.addEventListener('change', (e) => {
        this.presetSlug = (e.target as HTMLSelectElement).value as Difficulty;
        this.showMenu();
      });
      const previewCanvas = this.overlayEl.querySelector('#clone-preview') as HTMLCanvasElement;
      drawClonePreview(previewCanvas, getCloneTintColor());
      this.overlayEl.querySelector('#clone-color')!.addEventListener('input', (e) => {
        const color = (e.target as HTMLInputElement).value;
        setCloneTintColor(color);
        this.renderer.setCloneTint(color);
        drawClonePreview(previewCanvas, color);
      });
    });
  }

  private showCreateLobby(): void {
    this.playerName = (this.overlayEl.querySelector('#player-name') as HTMLInputElement)?.value.slice(0, 16) || this.playerName;
    setGuestName(this.playerName);

    this.overlayEl.innerHTML = `
      <div class="panel">
        <h2>CREATE ROOM</h2>
        ${presetSelectHtml(this.presets, this.presetSlug, 'preset')}
        <div class="error hidden" id="err"></div>
        <button class="btn" id="btn-create-room">Create</button>
        <button class="btn secondary" id="btn-back">Back</button>
      </div>
    `;

    this.overlayEl.querySelector('#btn-back')!.addEventListener('click', () => this.showMenu());
    this.overlayEl.querySelector('#btn-create-room')!.addEventListener('click', async () => {
      const preset = findPreset(this.presets, (this.overlayEl.querySelector('#preset') as HTMLSelectElement).value);
      await this.createOnlineRoom(preset);
    });
  }

  private showJoinLobby(): void {
    this.playerName = (this.overlayEl.querySelector('#player-name') as HTMLInputElement)?.value.slice(0, 16) || this.playerName;
    setGuestName(this.playerName);

    this.overlayEl.innerHTML = `
      <div class="panel">
        <h2>JOIN ROOM</h2>
        <input id="room-code" placeholder="Room code" maxlength="4" style="text-transform:uppercase" />
        <div class="error hidden" id="err"></div>
        <button class="btn" id="btn-join-room">Join</button>
        <button class="btn secondary" id="btn-back">Back</button>
      </div>
    `;

    this.overlayEl.querySelector('#btn-back')!.addEventListener('click', () => this.showMenu());
    this.overlayEl.querySelector('#btn-join-room')!.addEventListener('click', () => this.joinOnlineRoom());
  }

  private async createOnlineRoom(preset: GamePreset): Promise<void> {
    await this.reloadPresets();
    const livePreset = findPreset(this.presets, preset.slug);
    this.client = new GameClient();
    this.bindClient(this.client);

    const res = await this.client.createRoom(this.playerName, livePreset.mode, livePreset.slug, DEFAULT_MAP_ID);
    if (!res.ok) {
      this.showError(res.error || 'Failed to create room');
      return;
    }
    this.isOnline = true;
    this.localPlayerId = res.playerId ?? null;
    if (res.lobby) this.updateLobby(res.lobby);
  }

  private async joinOnlineRoom(): Promise<void> {
    const code = (this.overlayEl.querySelector('#room-code') as HTMLInputElement).value.toUpperCase();
    this.client = new GameClient();
    this.bindClient(this.client);

    const res = await this.client.joinRoom(code, this.playerName);
    if (!res.ok) {
      this.showError(res.error || 'Failed to join room');
      return;
    }
    this.isOnline = true;
    this.localPlayerId = res.playerId ?? null;
    if (res.lobby) this.updateLobby(res.lobby);
  }

  private showError(msg: string): void {
    const err = this.overlayEl.querySelector('#err');
    if (err) {
      err.textContent = msg;
      err.classList.remove('hidden');
      return;
    }
    this.showLobbyMessage(msg);
  }

  private showLobbyMessage(msg: string): void {
    this.lobbyError = msg;
    this.renderLobbyMessage();
  }

  private renderLobbyMessage(): void {
    if (!this.lobbyError) return;
    let note = this.overlayEl.querySelector('#lobby-msg');
    if (!note) {
      note = document.createElement('div');
      note.id = 'lobby-msg';
      note.className = 'error';
      this.overlayEl.querySelector('.panel')?.appendChild(note);
    }
    note.textContent = this.lobbyError;
    note.classList.remove('hidden');
  }

  private updateLobby(lobby: LobbyState): void {
    this.lobby = lobby;
    this.screen = 'lobby';
    this.partyEl.classList.add('hidden');
    this.mode = lobby.mode;
    this.presetSlug = lobby.difficulty;
    this.overlayEl.classList.remove('hidden');

    const me = lobby.players.find((p) => p.id === this.localPlayerId);
    const isHost = me?.isHost ?? false;
    const allReady = lobby.players.length >= 2 && lobby.players.every((p) => p.ready);
    const startBlockedReason = !allReady
      ? lobby.players.length < 2
        ? 'Waiting for at least 2 players…'
        : 'All players must click Ready'
      : null;
    const isStarting = lobby.status === 'playing';

    const playerRows = lobby.players
      .map(
        (p) =>
          `<div class="player-row"><span>${p.name}${p.isHost ? ' (host)' : ''}</span>` +
          `<span class="${p.ready ? 'ready-tag' : ''}">${p.ready ? 'Ready' : 'Not ready'}</span></div>`,
      )
      .join('');

    this.overlayEl.innerHTML = `
      <div class="panel">
        <h2>LOBBY</h2>
        <div data-party-slot>${this.lobbyNetHtml()}</div>
        <div class="room-code">${lobby.roomCode}</div>
        <button type="button" class="btn secondary" id="btn-copy-code">Copy room code</button>
        <p class="match-chip">${lobby.mode === 'ffa' ? 'FFA' : 'CO-OP'} · ${escHtml(lobby.balanceName || findPreset(this.presets, lobby.difficulty).name)}</p>
        ${lobby.players.length < 2 && !isStarting ? '<p class="hint">Waiting for players. Share the code so they can join.</p>' : ''}
        <div class="player-list">${playerRows}</div>
        ${isHost ? `
          ${presetSelectHtml(this.presets, lobby.difficulty, 'preset-select')}
        ` : ''}
        ${isHost ? `<button class="btn" id="btn-balance" ${isStarting ? 'disabled' : ''}>Balance</button>` : ''}
        <button class="btn" id="btn-ready" ${isStarting ? 'disabled' : ''}>${me?.ready ? 'Unready' : 'Ready'}</button>
        ${isHost ? `<button class="btn" id="btn-start" ${isStarting ? 'disabled' : ''}>${isStarting ? 'Starting…' : 'Start Game'}</button>` : ''}
        <button class="btn secondary" id="btn-leave">Leave</button>
        ${startBlockedReason && !isStarting ? `<div class="error" id="lobby-msg">${startBlockedReason}</div>` : ''}
        ${isStarting ? '<div class="error" id="lobby-msg">Starting game…</div>' : ''}
      </div>
    `;

    if (!isStarting && !startBlockedReason) this.renderLobbyMessage();
    else if (isStarting || startBlockedReason) this.lobbyError = null;

    this.overlayEl.querySelector('#btn-copy-code')?.addEventListener('click', () => {
      void navigator.clipboard.writeText(lobby.roomCode).then(
        () => this.toast('Room code copied'),
        () => this.toast(`Room code ${lobby.roomCode}`),
      );
    });
    this.overlayEl.querySelector('#btn-balance')?.addEventListener('click', () => this.openBalance());
    this.overlayEl.querySelector('#btn-ready')!.addEventListener('click', () => {
      if (isStarting) return;
      this.client?.setReady(!me?.ready);
    });
    this.overlayEl.querySelector('#btn-leave')!.addEventListener('click', () => this.leaveOnline());
    if (isHost) {
      this.overlayEl.querySelector('#btn-start')?.addEventListener('click', async () => {
        if (isStarting) return;
        if (startBlockedReason) {
          this.showLobbyMessage(startBlockedReason);
          return;
        }
        const res = await this.client?.startGame();
        if (res && !res.ok) {
          this.showLobbyMessage(res.error || 'Could not start game');
        }
      });
      this.overlayEl.querySelector('#preset-select')?.addEventListener('change', (e) => {
        this.client?.setPreset((e.target as HTMLSelectElement).value as Difficulty);
      });
    }

    if (lobby.status === 'playing') {
      this.startGameLoop();
    }
  }

  private bindClient(client: GameClient): void {
    client.onLobbyUpdate = (lobby) => this.onLobbyPacket(lobby);
    client.onGameState = (s) => this.onOnlineState(s);
    client.onGameOver = (r) => this.onGameOver({ ...r, sessionType: this.lobby?.mode ?? r.mode });
    client.onError = (m) => this.showError(m);
    client.onNetStatus = (status) => {
      this.netStatus = status;
      this.refreshNetChrome();
    };
    client.onRtt = (rtt) => {
      this.rttMs = rtt;
      this.interpDelayMs = interpDelayFromRtt(rtt);
      this.refreshNetChrome();
    };
    client.onSessionLost = () => this.handleSessionLost();
    client.onBalanceApplied = (notice) => this.handleBalanceApplied(notice);
    client.onApplyWait = (note) => {
      const status = this.drawerEl.querySelector('#balance-status');
      if (status) status.textContent = note;
    };
    client.onHostTuning = (open) => {
      this.hostTuning = open;
      if (this.lobby) this.lobby.hostTuning = open;
      this.refreshNetChrome();
    };
  }

  private onLobbyPacket(lobby: LobbyState): void {
    this.lobby = lobby;
    this.mode = lobby.mode;
    this.presetSlug = lobby.difficulty;
    this.hostTuning = !!lobby.hostTuning;
    if (lobby.balanceName) this.appliedPresetName = lobby.balanceName;
    this.syncBalanceLive();
    if (this.screen === 'game' || this.screen === 'pause') {
      this.refreshNetChrome();
      return;
    }
    this.updateLobby(lobby);
  }

  private isHost(): boolean {
    return !!this.lobby?.players.find((p) => p.id === this.localPlayerId)?.isHost;
  }

  private netChipHtml(): string {
    const label = this.netStatus === 'connected'
      ? 'Connected'
      : this.netStatus === 'reconnecting'
        ? 'Reconnecting'
        : this.netStatus === 'lost'
          ? 'Lost'
          : 'Connecting';
    const ping = this.rttMs == null ? '' : `<span class="net-ping ${pingTier(this.rttMs)}">${this.rttMs} ms</span>`;
    return `<span class="net-chip net-${this.netStatus}">${label}</span>${ping}`;
  }

  /** Lobby slot: connection chip only. Names live on the in-match strip. */
  private lobbyNetHtml(): string {
    const tuning = this.hostTuning && !this.isHost() ? '<span class="party-tuning">Host is tuning…</span>' : '';
    return `<div class="party-strip-inner">${this.netChipHtml()}${tuning}</div>`;
  }

  private partyStripHtml(): string {
    const players = this.lobby?.players ?? [];
    const ids = players.map((p) => p.id);
    const members = players.map((p) => {
      const alive = this.currentState?.players.find((w) => w.id === p.id)?.alive;
      const stateLabel = alive === false ? 'Down' : 'Alive';
      const ok = stateLabel === 'Alive';
      return `<span class="party-member"><i style="background:${partyColor(p.id, ids)}"></i><b>${escHtml(p.name)}</b>${p.isHost ? '<em>Host</em>' : ''}<small class="${ok ? 'ok' : ''}">${stateLabel}</small></span>`;
    }).join('');
    const tuning = this.hostTuning && !this.isHost() ? '<span class="party-tuning">Host is tuning…</span>' : '';
    return `<div class="party-strip-inner">${this.netChipHtml()}${members}${tuning}</div>`;
  }

  private refreshNetChrome(): void {
    const inMatch = this.isOnline && (this.screen === 'game' || this.screen === 'pause');
    this.partyEl.classList.toggle('hidden', !inMatch);
    if (inMatch) this.partyEl.innerHTML = this.partyStripHtml();
    const slot = this.overlayEl.querySelector('[data-party-slot]');
    if (slot) slot.innerHTML = this.lobbyNetHtml();
  }

  private matchChipHtml(): string {
    if (!this.isOnline) return '';
    const name = this.appliedPresetName
      ?? findPreset(this.presets, this.lobby?.difficulty ?? this.presetSlug).name;
    const mode = (this.lobby?.mode ?? this.mode) === 'ffa' ? 'FFA' : 'CO-OP';
    return `<div class="match-chip">${mode} · ${escHtml(name)}</div>${this.netChipHtml()}`;
  }

  private toast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.add('hidden'), 2800);
  }

  private handleBalanceApplied(notice: BalanceAppliedNotice): void {
    this.appliedPresetName = notice.name;
    this.activePresetConfig = notice.config;
    this.syncActivePresetConfig();
    if (this.lobby) {
      this.lobby.balanceName = notice.name;
      if (notice.modeApplied) {
        this.lobby.mode = notice.mode;
        this.lobby.difficulty = notice.slug;
        this.mode = notice.mode;
        this.presetSlug = notice.slug;
      }
    }
    if (!notice.quiet) this.toast(notice.note);
    this.refreshNetChrome();
  }

  private handleSessionLost(): void {
    this.closeBalance(false);
    this.toast('Lost — rejoin the room');
    if (this.screen === 'game' || this.screen === 'pause') {
      this.paused = true;
      this.screen = 'pause';
      this.overlayEl.classList.remove('hidden');
      this.overlayEl.innerHTML = `
        <div class="panel">
          <h2>LOST</h2>
          <p>The server dropped this session.</p>
          <button class="btn" id="btn-lost-leave">Leave</button>
        </div>`;
      this.overlayEl.querySelector('#btn-lost-leave')!.addEventListener('click', () => this.leaveOnline());
    } else if (this.screen === 'lobby') {
      this.showLobbyMessage('Lost — leave and rejoin the room.');
    }
    this.refreshNetChrome();
  }

  private openBalance(): void {
    if (!this.isOnline || !this.isHost() || !this.client) return;
    this.balanceOpen = true;
    this.drawerEl.classList.remove('hidden');
    this.balanceStudio = new BalanceStudio(this.drawerEl, {
      variant: 'drawer',
      presets: this.presets,
      selectedSlug: this.lobby?.difficulty ?? this.presetSlug,
      canSave: this.isAdmin,
      canApply: true,
      liveSync: this.balanceLiveSync(),
      onClose: () => this.closeBalance(),
      onApply: (payload) => this.client!.applyBalance(payload),
      onSaved: () => { void this.reloadPresets(); },
    });
    void this.balanceStudio.open();
    this.client.setBalanceTuning(true);
  }

  /** Quiet slider uploads only when someone else is in the room, or a match is running. */
  private balanceLiveSync(): boolean {
    const players = this.lobby?.players.length ?? 0;
    const inMatch = this.screen === 'game' || this.screen === 'pause';
    return players >= 2 || inMatch;
  }

  private syncBalanceLive(): void {
    this.balanceStudio?.setLiveSync(this.balanceLiveSync());
  }

  private closeBalance(notify = true): void {
    if (!this.balanceOpen && this.drawerEl.classList.contains('hidden')) return;
    this.balanceStudio?.flushPending();
    this.balanceOpen = false;
    this.drawerEl.classList.add('hidden');
    this.drawerEl.innerHTML = '';
    this.balanceStudio = null;
    if (notify) this.client?.setBalanceTuning(false);
  }

  private leaveOnline(): void {
    this.closeBalance();
    this.client?.leaveRoom();
    this.client?.disconnect();
    this.client = null;
    this.isOnline = false;
    this.spectateTargetId = null;
    this.lobbyError = null;
    this.cachedMap = null;
    this.snapshots.clear();
    this.appliedPresetName = null;
    this.hostTuning = false;
    this.visualEffects.clear();
    this.prevEffectState = null;
    this.stopGameLoop();
    this.showMenu();
  }

  private syncActivePresetConfig(): void {
    this.renderer?.setPresetConfig(this.activePresetConfig);
    this.visualEffects.setPresetConfig(this.activePresetConfig);
  }

  private async startSinglePlayer(): Promise<void> {
    this.playerName = (this.overlayEl.querySelector('#player-name') as HTMLInputElement)?.value.slice(0, 16) || this.playerName;
    setGuestName(this.playerName);
    await this.reloadPresets();
    this.isOnline = false;
    this.localPlayerId = 'local';
    const preset = findPreset(this.presets, this.presetSlug);
    this.mode = preset.mode;

    this.activePresetConfig = preset.config;
    this.syncActivePresetConfig();

    this.simulation = new Simulation({
      mode: preset.mode,
      difficulty: preset.slug,
      mapId: DEFAULT_MAP_ID,
      players: [{ id: 'local', name: this.playerName }],
      presetConfig: preset.config,
    });

    this.screen = 'game';
    this.paused = false;
    this.partyEl.classList.add('hidden');
    this.visualEffects.clear();
    this.prevEffectState = null;
    this.overlayEl.classList.add('hidden');
    this.miniMapCanvas.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.startGameLoop();
  }

  private onOnlineState(state: WorldState): void {
    if (state.cover.length > 0) {
      this.cachedMap = { cover: state.cover, buildings: state.buildings };
    }
    const merged = this.cachedMap
      ? { ...state, cover: this.cachedMap.cover, buildings: this.cachedMap.buildings }
      : state;
    this.snapshots.push(merged, performance.now());
    this.currentState = merged;
    if (this.screen !== 'game' && this.screen !== 'pause') {
      if (!this.appliedPresetName) {
        this.activePresetConfig = findPreset(this.presets, state.difficulty).config;
        this.syncActivePresetConfig();
      }
      this.spectateTargetId = null;
      this.screen = 'game';
      this.paused = false;
      this.overlayEl.classList.add('hidden');
      this.miniMapCanvas.classList.remove('hidden');
      this.scoreboardEl.classList.remove('hidden');
      this.startGameLoop();
      this.refreshNetChrome();
      this.syncBalanceLive();
    }
  }

  private togglePause(): void {
    if (this.screen !== 'game' && this.screen !== 'pause') return;
    this.paused = !this.paused;
    if (this.simulation) this.simulation.paused = this.paused;
    if (this.paused) {
      this.screen = 'pause';
      this.overlayEl.classList.remove('hidden');
      this.overlayEl.innerHTML = `
        <div class="panel">
          <h2>PAUSED</h2>
          ${this.isOnline && this.isHost() ? '<button class="btn" id="btn-balance">Balance</button>' : ''}
          <button class="btn" id="btn-resume">Resume (ESC)</button>
          <button class="btn secondary" id="btn-quit">Quit to Menu</button>
        </div>
      `;
      this.overlayEl.querySelector('#btn-balance')?.addEventListener('click', () => this.openBalance());
      this.overlayEl.querySelector('#btn-resume')!.addEventListener('click', () => this.togglePause());
      this.overlayEl.querySelector('#btn-quit')!.addEventListener('click', () => this.quitToMenu());
      this.refreshNetChrome();
    } else {
      this.screen = 'game';
      this.lastFrameAt = 0;
      this.overlayEl.classList.add('hidden');
      this.overlayEl.innerHTML = '';
      this.refreshNetChrome();
    }
  }

  private quitToMenu(): void {
    this.paused = false;
    this.spectateTargetId = null;
    this.stopGameLoop();
    this.simulation = null;
    this.currentState = null;
    this.cachedMap = null;
    this.snapshots.clear();
    this.visualEffects.clear();
    this.prevEffectState = null;
    this.activePresetConfig = null;
    this.syncActivePresetConfig();
    if (this.isOnline) {
      this.leaveOnline();
    } else {
      this.showMenu();
    }
  }

  private startGameLoop(): void {
    if (this.loopRunning) return;
    this.loopRunning = true;
    this.lastFrameAt = 0;
    const tick = () => {
      if (!this.loopRunning) return;
      this.gameFrame();
      if (this.loopRunning) {
        this.loopId = requestAnimationFrame(tick);
      }
    };
    this.loopId = requestAnimationFrame(tick);
  }

  private stopGameLoop(): void {
    this.loopRunning = false;
    if (this.loopId !== null) {
      cancelAnimationFrame(this.loopId);
      this.loopId = null;
    }
  }

  private getOnlineRenderState(): WorldState | null {
    return this.snapshots.render(performance.now(), this.interpDelayMs);
  }

  private gameFrame(): void {
    if (this.paused) return;

    const now = performance.now();
    const dtMs = this.lastFrameAt ? Math.min(now - this.lastFrameAt, 100) : 1000 / FPS;
    this.lastFrameAt = now;
    this.visualEffects.tick(dtMs);

    if (this.isOnline && this.client) {
      const state = this.getOnlineRenderState();
      if (!state) return;

      const authoritative = this.currentState!;
      this.visualEffects.observe(this.prevEffectState, authoritative);
      this.prevEffectState = authoritative;
      const local = authoritative.players.find((p) => p.id === this.localPlayerId);
      const spectating = !!local && !local.alive;

      if (local?.alive) {
        this.spectateTargetId = null;
        this.input.setWeaponsUnlocked(local.weaponsUnlocked);
        const viewLocal = state.players.find((p) => p.id === this.localPlayerId) ?? local;
        const aimCam = this.renderer.getCamera(state, this.localPlayerId);
        this.input.setAimFromWorld(viewLocal.x, viewLocal.y, aimCam.cameraX, aimCam.cameraY);
        const due = now - this.lastInputSent >= INPUT_SEND_MS || this.input.hasPendingEdge();
        if (this.client.connected && due) {
          this.client.sendInput(this.input.getInput());
          this.lastInputSent = now;
          this.input.clearOneShots();
        }
      } else if (spectating) {
        this.ensureSpectateTarget(state);
        if (this.input.consumeSpectatePrev()) this.cycleSpectateTarget(state, -1);
        if (this.input.consumeSpectateNext()) this.cycleSpectateTarget(state, 1);
        this.input.clearOneShots();
      }

      const cameraId = spectating ? this.spectateTargetId : this.localPlayerId;
      const cam = this.renderer.draw(state, this.localPlayerId, cameraId, this.visualEffects);
      this.lastCamera = { x: cam.cameraX, y: cam.cameraY };
      this.miniMap.draw(state, this.localPlayerId, cam.cameraX, cam.cameraY, cameraId);
      if (now - this.lastHudUpdate >= 100) {
        if (spectating) this.updateSpectatorHud(authoritative);
        else this.updateHud(authoritative);
        this.updateScoreboard(authoritative);
        this.lastHudUpdate = now;
      }
    } else if (this.simulation) {
      const state = this.simulation.state;
      const local = state.players[0];
      this.input.setWeaponsUnlocked(local.weaponsUnlocked);
      const preCam = this.renderer.getCamera(state, this.localPlayerId);
      this.input.setAimFromWorld(local.x, local.y, preCam.cameraX, preCam.cameraY);
      this.simulation.setInput('local', this.input.getInput());
      this.input.clearOneShots();
      this.simulation.tick(dtMs);
      const simState = this.simulation.getSnapshot();
      this.visualEffects.observe(this.prevEffectState, simState);
      this.prevEffectState = simState;
      const cam = this.renderer.draw(simState, this.localPlayerId, undefined, this.visualEffects);
      this.lastCamera = { x: cam.cameraX, y: cam.cameraY };
      this.miniMap.draw(this.simulation.state, this.localPlayerId, cam.cameraX, cam.cameraY);
      if (now - this.lastHudUpdate >= 100) {
        this.updateHud(this.simulation.state);
        this.lastHudUpdate = now;
      }

      if (this.simulation.state.gameOver) {
        const next = this.simulation.state;
        const preset = findPreset(this.presets, this.presetSlug);
        this.onGameOver({
          mode: preset.mode,
          sessionType: 'solo',
          teamScore: next.teamScore,
          players: next.players.map((p) => ({
            id: p.id,
            name: p.name,
            score: p.score,
            kills: p.kills,
            deaths: p.deaths,
            wave: next.wave,
          })),
        });
      }
    }
  }

  private ensureSpectateTarget(state: WorldState): void {
    const alive = state.players.filter((p) => p.alive);
    if (alive.length === 0) {
      this.spectateTargetId = null;
      return;
    }
    if (!this.spectateTargetId || !alive.some((p) => p.id === this.spectateTargetId)) {
      this.spectateTargetId = alive[0].id;
    }
  }

  private cycleSpectateTarget(state: WorldState, direction: 1 | -1): void {
    const alive = state.players.filter((p) => p.alive);
    if (alive.length === 0) return;
    const ids = alive.map((p) => p.id);
    const currentIdx = this.spectateTargetId ? ids.indexOf(this.spectateTargetId) : 0;
    const nextIdx = (currentIdx + direction + ids.length) % ids.length;
    this.spectateTargetId = ids[nextIdx];
  }

  private updateSpectatorHud(state: WorldState): void {
    const target = state.players.find((p) => p.id === this.spectateTargetId);
    const aliveCount = state.players.filter((p) => p.alive).length;

    this.hudEl.innerHTML = `
      ${this.matchChipHtml()}
      <div style="color:#fa0">SPECTATING${target ? `: ${escHtml(target.name)}` : ''}</div>
      <div>WAVE: ${state.wave}</div>
      <div>DROIDS: ${state.enemies.length}</div>
      ${state.waveComplete ? '<div style="color:#0f0">WAVE COMPLETE!</div>' : ''}
      ${target ? `<div>HEALTH: ${Math.ceil(target.health)}/${target.maxHealth}</div>` : ''}
      ${target?.shieldActive ? `<div style="color:#0af">SHIELD ON: ${Math.ceil(target.shieldTime / FPS)}s</div>` : target?.shieldTime ? `<div style="color:#0af">SHIELD: ${Math.ceil(target.shieldTime / FPS)}s</div>` : ''}
      <div>PLAYERS ALIVE: ${aliveCount}</div>
      ${state.mode === 'ffa' && state.matchTimeLeft !== undefined ? `<div>TIME: ${state.matchTimeLeft}s</div>` : ''}
      ${state.mode === 'coop' ? `<div>TEAM SCORE: ${state.teamScore}</div>` : ''}
      <div style="margin-top:8px;font-size:10px;color:#666">Q/E cycle players | ESC pause</div>
    `;
  }

  private weaponHudDamage(w: WeaponType): string {
    const cfg = this.activePresetConfig;
    if (w === 'sniper') return `${cfg?.sniperWeapon.bodyDamage ?? 12} dmg`;
    if (w === 'rocket') {
      const splash = cfg?.rocketWeapon.splashDamage ?? 14;
      return `${cfg?.rocketWeapon.bodyDamage ?? 18} + ${splash} splash`;
    }
    if (w === 'shotgun') return '3x5';
    if (w === 'dual') return '2x2';
    return '2 dmg';
  }

  private dropSlotLabel(slot: number): string {
    return slot === 0 ? 'AMMO' : slot === 1 ? 'GRN' : 'SHD';
  }

  private currentSessionType(results?: GameOverResults): SessionType {
    if (results?.sessionType) return results.sessionType;
    if (this.isOnline && this.lobby) return this.lobby.mode;
    return 'solo';
  }

  private finalScoreForResults(results: GameOverResults): number {
    if (results.mode === 'coop') return results.teamScore;
    const local = results.players.find((p) => p.id === this.localPlayerId);
    return local?.score ?? Math.max(...results.players.map((p) => p.score), 0);
  }

  private updateHud(state: WorldState): void {
    const local = state.players.find((p) => p.id === this.localPlayerId) ?? state.players[0];
    if (!local) return;

    const weaponLine = (w: WeaponType) => {
      const unlocked = local.weaponsUnlocked[w];
      const active = local.weapon === w;
      const key = WEAPON_HOTKEYS[w];
      const label = WEAPON_LABELS[w].toUpperCase();
      const ammo =
        w === 'blaster'
          ? '∞'
          : `${local.weaponAmmo[w]}/${local.weaponReserve[w]}`;
      return `<div style="color:${active ? '#0ff' : unlocked ? '#aaa' : '#444'}">${key}:${label} ${unlocked ? ammo : 'LOCKED'} ${unlocked ? `(${this.weaponHudDamage(w)})` : ''}</div>`;
    };

    this.hudEl.innerHTML = `
      ${this.matchChipHtml()}
      <div>YOUR SCORE: ${local.score}</div>
      <div>WAVE: ${state.wave}</div>
      <div>DROIDS: ${state.enemies.length}</div>
      ${state.waveComplete ? '<div style="color:#0f0">WAVE COMPLETE!</div>' : ''}
      <div>HEALTH: ${Math.ceil(local.health)}/${local.maxHealth}</div>
      ${local.shieldTime > 0 ? `<div style="color:#0af">SHIELD${local.shieldActive ? ' ON' : ''}: ${Math.ceil(local.shieldTime / 60)}s ${local.shieldActive ? '(F off)' : '(F on)'}</div>` : ''}
      ${WEAPON_ORDER.map((w) => weaponLine(w)).join('')}
      <div>GRENADES: ${local.grenades}</div>
      <div style="color:#888">DROP [V]: ${this.dropSlotLabel(local.dropSlot ?? 0)} | G drop</div>
      ${state.mode === 'ffa' && state.matchTimeLeft !== undefined ? `<div>TIME: ${state.matchTimeLeft}s</div>` : ''}
      ${state.mode === 'coop' ? `<div>TEAM SCORE: ${state.teamScore}</div>` : ''}
      <div style="margin-top:8px;font-size:10px;color:#666">ESC pause | Tab weapons | Shift roll | R reload | Space grenade | F shield toggle</div>
    `;
  }

  private updateScoreboard(state: WorldState): void {
    const rows = [...state.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => `<div>${p.name}: ${p.score} ${p.alive ? '' : '(dead)'}</div>`)
      .join('');
    this.scoreboardEl.innerHTML = `<h3>PLAYERS</h3>${rows}`;
  }

  private onGameOver(results: GameOverResults): void {
    if (this.screen === 'gameover') return;
    this.stopGameLoop();
    this.partyEl.classList.add('hidden');
    this.screen = 'gameover';
    this.gameOverResults = results;
    this.overlayEl.classList.remove('hidden');
    this.scoreboardEl.classList.add('hidden');

    const sessionType = this.currentSessionType(results);
    const finalScore = this.finalScoreForResults(results);
    void submitScore(this.playerName, finalScore, this.presetSlug, sessionType);

    void this.renderGameOverPanel(results, sessionType, finalScore);
  }

  private async renderGameOverPanel(
    results: GameOverResults,
    sessionType: SessionType,
    finalScore: number,
  ): Promise<void> {
    const lbEntries = await fetchLeaderboard(this.presetSlug, sessionType, 10);
    const lbRows = lbEntries.length
      ? lbEntries.map((e) => `<div>#${e.rank} ${e.username} — ${e.score}</div>`).join('')
      : '<div>No scores yet</div>';

    const rows = results.players
      .sort((a, b) => b.score - a.score)
      .map((p) => `<div>${p.name}: ${p.score} (K:${p.kills} D:${p.deaths})</div>`)
      .join('');

    const winner =
      results.mode === 'ffa' && results.winnerId
        ? results.players.find((p) => p.id === results.winnerId)?.name
        : null;

    const wave = results.players[0]?.wave ?? 1;
    const modeBadge = sessionTypeLabel(sessionType).toUpperCase();

    this.overlayEl.innerHTML = `
      <div class="panel">
        <h2>GAME OVER</h2>
        <p style="color:#888;font-size:12px">${modeBadge}</p>
        <p style="font-size:20px;margin:0.5rem 0">Final Score: <strong>${finalScore}</strong></p>
        <p>Wave reached: ${wave}</p>
        ${winner ? `<p>Winner: ${winner}</p>` : ''}
        ${results.mode === 'coop' ? `<p>Team score: ${results.teamScore}</p><p class="hint">Your score is personal. Team score is shared.</p>` : ''}
        <div class="player-list">${rows}</div>
        <div style="margin-top:1rem;text-align:left;font-size:12px;color:#888">
          <strong>${sessionTypeLabel(sessionType)} Leaderboard</strong>
          ${lbRows}
        </div>
        <button class="btn" id="btn-replay">Play Again</button>
        <button class="btn secondary" id="btn-menu">${this.isOnline ? 'Leave Room' : 'Main Menu'}</button>
      </div>
    `;

    this.overlayEl.querySelector('#btn-replay')!.addEventListener('click', () => {
      if (this.isOnline) {
        void this.client?.returnToLobby().then((res) => {
          if (res.ok && res.lobby) {
            this.lobby = res.lobby;
            this.screen = 'lobby';
            this.simulation = null;
            this.currentState = null;
            this.cachedMap = null;
            this.snapshots.clear();
            this.visualEffects.clear();
            this.prevEffectState = null;
            this.updateLobby(res.lobby);
          }
        });
      } else {
        void this.restartSinglePlayer();
      }
    });

    this.overlayEl.querySelector('#btn-menu')!.addEventListener('click', () => {
      this.stopGameLoop();
      this.simulation = null;
      this.currentState = null;
      this.miniMapCanvas.classList.add('hidden');
      this.hudEl.innerHTML = '';
      if (this.isOnline) {
        this.leaveOnline();
      } else {
        this.showMenu();
      }
    });
  }

  private async restartSinglePlayer(): Promise<void> {
    this.overlayEl.classList.add('hidden');
    this.screen = 'game';
    this.gameOverResults = null;
    this.visualEffects.clear();
    this.prevEffectState = null;
    await this.startSinglePlayer();
  }
}
