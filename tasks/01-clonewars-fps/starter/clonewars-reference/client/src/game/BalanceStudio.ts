import {
  DIFFICULTY_SETTINGS,
  ENEMY_TYPES,
  configFromDifficultySettings,
  getEnemyStats,
  normalizePresetConfig,
  type BalanceApplyPayload,
  type EnemyType,
  type GameMode,
  type GamePreset,
  type GamePresetConfig,
} from '@clonewars/shared';
import {
  applyDroidBaseSizeToAllPresets,
  archivePresetAdmin,
  createPresetAdmin,
  listAllPresetsAdmin,
  restorePresetAdmin,
  updatePresetAdmin,
} from '../api/adminPresets.js';

type Tab = 'droids' | 'waves' | 'player' | 'loot' | 'meta';

const TABS: { id: Tab; label: string }[] = [
  { id: 'droids', label: 'Droids' },
  { id: 'waves', label: 'Waves' },
  { id: 'player', label: 'Player & weapons' },
  { id: 'loot', label: 'Loot' },
  { id: 'meta', label: 'Preset meta' },
];

const DROID_ROLE: Record<EnemyType, string> = {
  battle_droid: 'Grunt. Fills whatever spawn % is left.',
  super_battle_droid: 'Tank. Slower, with much more HP.',
  droideka: 'Shielded roller. Fires a dual volley.',
  boss_grievous: 'Boss. Spawns on every 5th wave.',
  boss_commander: 'Boss. Spawns on every 5th wave.',
  charging_droid: 'Rusher. Fast close-in shots.',
  bomber_droid: 'Rusher. Detonates up close.',
  crab_droid: 'Melee. Contact damage on a cooldown.',
  sniper_droid: 'Sniper. Slow, hard-hitting shots.',
  kamikaze_droid: 'Rusher. Dies on contact.',
  support_droid: 'Support. Hangs back and shoots.',
  swarm_droid: 'Swarm. Small, low HP, many shots.',
};

const ENEMY_LABELS: Record<EnemyType, string> = {
  battle_droid: 'Battle droid',
  super_battle_droid: 'Super battle',
  droideka: 'Droideka',
  boss_grievous: 'Grievous',
  boss_commander: 'Commander',
  charging_droid: 'Charging',
  bomber_droid: 'Bomber',
  crab_droid: 'Crab',
  sniper_droid: 'Sniper',
  kamikaze_droid: 'Kamikaze',
  support_droid: 'Support',
  swarm_droid: 'Swarm',
};

const SPAWN_MIX: { key: keyof GamePresetConfig; label: string; color: string }[] = [
  { key: 'superBattleDroidRatio', label: 'Super', color: '#ff5c8a' },
  { key: 'droidekaRatio', label: 'Droideka', color: '#c084fc' },
  { key: 'chargingRatio', label: 'Charging', color: '#ffb020' },
  { key: 'bomberRatio', label: 'Bomber', color: '#ff7a45' },
  { key: 'crabRatio', label: 'Crab', color: '#f25c5c' },
  { key: 'sniperRatio', label: 'Sniper', color: '#4cc9ff' },
  { key: 'kamikazeRatio', label: 'Kamikaze', color: '#ff4d6d' },
  { key: 'supportRatio', label: 'Support', color: '#5ee0a0' },
  { key: 'swarmRatio', label: 'Swarm', color: '#7aa2ff' },
];

interface DraftMeta {
  id: string | null;
  name: string;
  slug: string;
  mode: GameMode;
  sortOrder: number;
  isActive: boolean;
  archivedAt: string | null;
}

/** Quiet slider uploads. Long enough that a drag does not flood the socket. */
const LIVE_APPLY_MS = 1800;

export interface BalanceStudioOptions {
  variant: 'admin' | 'drawer';
  presets: GamePreset[];
  selectedSlug: string;
  canSave: boolean;
  canApply: boolean;
  /**
   * Quiet live uploads. False when the host is alone in the lobby —
   * the draft stays local until Apply, drawer close, or this flips on.
   */
  liveSync?: boolean;
  onClose: () => void;
  onApply?: (payload: BalanceApplyPayload) => Promise<{ ok: boolean; error?: string; soft?: boolean }>;
  onSaved?: () => void;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function rangeField(
  path: string,
  label: string,
  stored: number,
  min: number,
  max: number,
  step: number,
  scale = 1,
  unit = '',
  tip = '',
): string {
  const shown = Math.round(stored * scale * 1000) / 1000;
  const title = tip ? ` title="${esc(tip)}"` : '';
  const unitHtml = unit ? `<small class="balance-unit">${esc(unit)}</small>` : '';
  const shownLabel = stripTrailingUnit(label, unit);
  return `<label class="balance-field"${title}><span>${shownLabel}${unit ? ` ${unitHtml}` : ''}</span><span class="balance-field-row">
    <input type="range" data-path="${path}" data-scale="${scale}" min="${min}" max="${max}" step="${step}" value="${shown}" />
    <input type="number" data-path="${path}" data-scale="${scale}" min="${min}" max="${max}" step="${step}" value="${shown}" />
  </span></label>`;
}

/** Drop a separate trailing unit token (`Bullet dmg` + `dmg` → `Bullet`). */
function stripTrailingUnit(label: string, unit: string): string {
  const token = unit.trim();
  if (!token) return label;
  const trimmed = label.trim();
  const cut = trimmed.length - token.length;
  if (cut < 0 || trimmed.slice(cut).toLowerCase() !== token.toLowerCase()) return label;
  if (cut > 0 && !/\s/.test(trimmed[cut - 1] ?? '')) return label;
  const next = trimmed.slice(0, cut).trim();
  return next || label;
}

function numField(path: string, label: string, value: number, step = 1, min?: number, max?: number): string {
  const minA = min !== undefined ? ` min="${min}"` : '';
  const maxA = max !== undefined ? ` max="${max}"` : '';
  return `<label class="balance-field"><span>${label}</span><input type="number" data-path="${path}" step="${step}" value="${value}"${minA}${maxA} /></label>`;
}

function weaponCard(title: string, prefix: 'sniperWeapon' | 'rocketWeapon', w: GamePresetConfig['sniperWeapon'], splash = false): string {
  return `<section class="balance-card"><h3>${title}</h3><div class="balance-card-grid">
    ${numField(`${prefix}.clipSize`, 'Clip', w.clipSize, 1, 1)}
    ${numField(`${prefix}.startingReserve`, 'Reserve', w.startingReserve, 1, 0)}
    ${numField(`${prefix}.ammoPickupClips`, 'Ammo clips', w.ammoPickupClips, 1, 0)}
    ${numField(`${prefix}.weaponPickupClips`, 'Weapon clips', w.weaponPickupClips, 1, 0)}
    ${numField(`${prefix}.bodyDamage`, 'Body dmg', w.bodyDamage, 1, 1)}
    ${numField(`${prefix}.shieldDamage`, 'Shield dmg', w.shieldDamage, 1, 0)}
    ${rangeField(`${prefix}.cooldownMult`, 'Cooldown ×', w.cooldownMult, 0.2, 8, 0.1)}
    ${rangeField(`${prefix}.overheatPerShot`, 'Overheat', w.overheatPerShot, 0, 80, 1)}
    ${rangeField(`${prefix}.lootDropWeight`, 'Loot weight', w.lootDropWeight, 0, 3, 0.05)}
    ${splash ? rangeField(`${prefix}.splashRadius`, 'Splash radius', w.splashRadius ?? 130, 20, 300, 5) : ''}
    ${splash ? numField(`${prefix}.splashDamage`, 'Splash dmg', w.splashDamage ?? 14, 1, 1) : ''}
  </div></section>`;
}

export class BalanceStudio {
  private presets: GamePreset[];
  private tab: Tab = 'droids';
  private droid: EnemyType = 'battle_droid';
  private droidQuery = '';
  private showArchived = false;
  private applyTimer: ReturnType<typeof setTimeout> | null = null;
  private applyInFlight = false;
  /** Latest apply waiting for the in-flight request. Non-quiet wins over quiet. */
  private queuedApply: { quiet: boolean } | null = null;
  /** Quiet uploads are off until GameApp says the room needs them. */
  private liveSync: boolean;
  /** Payload JSON already on the room (opened draft, or last successful apply). */
  private syncedJson = '';
  private draft!: GamePresetConfig;
  private meta!: DraftMeta;
  private baseline = '';
  private root: HTMLElement | null = null;

  constructor(
    private container: HTMLElement,
    private opts: BalanceStudioOptions,
  ) {
    this.presets = opts.presets;
    this.liveSync = !!opts.liveSync;
  }

  /** GameApp pushes lobby size and match screen. Turning on flushes the local draft once. */
  setLiveSync(enabled: boolean): void {
    if (this.liveSync === enabled) return;
    this.liveSync = enabled;
    if (enabled) this.flushPending();
    else this.clearLiveTimer();
  }

  async open(): Promise<void> {
    if (this.opts.variant === 'admin') {
      try {
        this.presets = await listAllPresetsAdmin();
      } catch (e) {
        this.container.innerHTML = `<div class="balance-studio"><p class="error">${esc(e instanceof Error ? e.message : 'Failed to load presets')}</p><button class="btn" id="balance-back">Back</button></div>`;
        this.container.querySelector('#balance-back')?.addEventListener('click', () => this.opts.onClose());
        return;
      }
    }
    const slug = this.presets.some((p) => p.slug === this.opts.selectedSlug)
      ? this.opts.selectedSlug
      : this.presets[0]?.slug;
    if (slug) this.loadSlug(slug);
    else this.loadFresh('coop');
    this.render();
  }

  private loadSlug(slug: string): void {
    this.clearLiveTimer();
    const preset = this.presets.find((p) => p.slug === slug) ?? this.presets[0];
    if (!preset) {
      this.loadFresh('coop');
      return;
    }
    this.meta = {
      id: preset.id,
      name: preset.name,
      slug: preset.slug,
      mode: preset.mode,
      sortOrder: preset.sortOrder,
      isActive: preset.isActive,
      archivedAt: preset.archivedAt,
    };
    this.draft = normalizePresetConfig(structuredClone(preset.config), preset.mode);
    this.baseline = this.snapshot();
    this.noteSyncedDraft();
  }

  private loadFresh(mode: GameMode): void {
    this.meta = {
      id: null,
      name: 'New preset',
      slug: '',
      mode,
      sortOrder: this.presets.length,
      isActive: true,
      archivedAt: null,
    };
    this.clearLiveTimer();
    this.draft = configFromDifficultySettings(mode, DIFFICULTY_SETTINGS.easy);
    this.baseline = this.snapshot();
    this.noteSyncedDraft();
  }

  private snapshot(): string {
    return JSON.stringify({
      name: this.meta.name,
      slug: this.meta.slug,
      mode: this.meta.mode,
      sortOrder: this.meta.sortOrder,
      isActive: this.meta.isActive,
      config: this.draft,
    });
  }

  private isDirty(): boolean {
    return this.snapshot() !== this.baseline;
  }

  private persisted(): boolean {
    return !!this.meta.id && !this.meta.id.startsWith('builtin-');
  }

  private visiblePresets(): GamePreset[] {
    return this.presets.filter((p) => this.showArchived || !p.archivedAt || p.slug === this.meta?.slug);
  }

  private render(): void {
    const dirty = this.isDirty();
    const options = this.visiblePresets()
      .map((p) => `<option value="${esc(p.slug)}" ${p.slug === this.meta.slug ? 'selected' : ''}>${esc(p.name)}${p.archivedAt ? ' (archived)' : ''}</option>`)
      .join('');
    const archivedToggle = this.opts.variant === 'admin'
      ? `<label class="balance-check"><input type="checkbox" id="balance-archived" ${this.showArchived ? 'checked' : ''} /> Show archived</label>`
      : '';
    this.container.innerHTML = `
      <div class="balance-studio">
        <header class="balance-chrome">
          <div class="balance-chrome-row">
            <strong>${this.opts.variant === 'drawer' ? 'Balance' : 'Balance Studio'}</strong>
            <select id="balance-preset" ${options ? '' : 'disabled'}>${options || '<option>No presets</option>'}</select>
            <span id="balance-dirty" class="balance-dirty ${dirty ? '' : 'hidden'}">Unsaved</span>
            ${archivedToggle}
            ${this.opts.variant === 'admin' ? '<button type="button" class="btn secondary" id="balance-new">New</button>' : ''}
          </div>
          <div class="balance-chrome-row">
            <button type="button" class="btn secondary" id="balance-reset">Reset</button>
            ${this.opts.canApply ? '<button type="button" class="btn" id="balance-apply">Apply to room</button>' : ''}
            <button type="button" class="btn" id="balance-save" ${this.opts.canSave ? '' : 'disabled title="Admin account required to save presets"'}>Save</button>
            <button type="button" class="btn secondary" id="balance-back">Back to game</button>
          </div>
          <p id="balance-status" class="balance-status"></p>
          ${this.opts.canApply ? '<p class="balance-hint">Sliders reach the room after a short pause. Save stores the preset. A mode change during a match waits for the next one.</p>' : ''}
        </header>
        <nav class="balance-tabs">
          ${TABS.map((t) => `<button type="button" data-tab="${t.id}" class="${t.id === this.tab ? 'active' : ''}">${t.label}</button>`).join('')}
        </nav>
        <div class="balance-body" id="balance-body"></div>
      </div>`;
    this.root = this.container.querySelector('.balance-studio');
    this.renderBody();
    this.bind();
  }

  private bind(): void {
    const root = this.root;
    if (!root) return;
    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        this.flushPending();
        this.opts.onClose();
      }
    });
    root.addEventListener('input', (e) => this.onInput(e));
    root.addEventListener('change', (e) => this.onInput(e));
    root.addEventListener('click', (e) => this.onClick(e));
  }

  private onClick(e: Event): void {
    const t = e.target as HTMLElement;
    if (t.id === 'balance-back') {
      this.flushPending();
      this.opts.onClose();
    } else if (t.id === 'balance-reset') this.resetToSaved();
    else if (t.id === 'balance-apply') void this.apply();
    else if (t.id === 'balance-save') void this.save();
    else if (t.id === 'balance-new') this.newPreset();
    else if (t.id === 'balance-duplicate') this.duplicate();
    else if (t.id === 'balance-archive') void this.archive();
    else if (t.id === 'balance-restore') void this.restore();
    else if (t.id === 'balance-apply-size') void this.applySizeAll();
    else if (t.dataset.tab) {
      this.tab = t.dataset.tab as Tab;
      this.root?.querySelectorAll('[data-tab]').forEach((btn) => btn.classList.toggle('active', (btn as HTMLElement).dataset.tab === this.tab));
      this.renderBody();
    } else {
      const mix = t.closest<HTMLElement>('[data-mix]');
      if (mix?.dataset.mix) {
        const slider = this.root?.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(mix.dataset.mix)}"]`);
        slider?.focus();
        slider?.closest('.balance-field')?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const droidBtn = t.closest<HTMLElement>('[data-droid]');
      if (droidBtn?.dataset.droid) {
        this.droid = droidBtn.dataset.droid as EnemyType;
        this.root?.querySelectorAll('[data-droid]').forEach((btn) => btn.classList.toggle('active', (btn as HTMLElement).dataset.droid === this.droid));
        this.renderDroidCard();
      }
    }
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLInputElement;
    if (el.id === 'droid-search') {
      this.droidQuery = el.value;
      this.paintDroidList();
      return;
    }
    if (el.id === 'balance-archived') {
      this.showArchived = el.checked;
      this.render();
      return;
    }
    if (el.id === 'balance-preset') {
      this.clearLiveTimer();
      if (this.isDirty() && !window.confirm('Discard unsaved balance changes?')) {
        el.value = this.meta.slug;
        return;
      }
      this.loadSlug(el.value);
      this.tab = 'droids';
      this.droid = 'battle_droid';
      this.render();
      return;
    }
    const metaKey = el.dataset.meta;
    if (metaKey) {
      if (el.type === 'checkbox') {
        if (metaKey === 'isActive') this.meta.isActive = el.checked;
      } else if (metaKey === 'sortOrder') this.meta.sortOrder = Number(el.value);
      else if (metaKey === 'name') this.meta.name = el.value;
      else if (metaKey === 'slug') this.meta.slug = el.value;
      else if (metaKey === 'mode') this.meta.mode = el.value === 'ffa' ? 'ffa' : 'coop';
      this.refreshDirty();
      return;
    }
    const path = el.dataset.path;
    if (!path) return;
    if (el.type === 'checkbox') this.setPath(path, el.checked);
    else if (el.tagName === 'SELECT') this.setPath(path, el.value);
    else {
      const scale = Number(el.dataset.scale || 1);
      const n = Number(el.value);
      if (!Number.isFinite(n)) return;
      this.setPath(path, n / scale);
      this.syncTwin(el);
    }
    this.refreshDirty();
    if (path.includes('Ratio')) this.paintMix();
    if (path === 'droidHealth' || path === 'droidBaseSize' || path.startsWith('droidSizeMultipliers')) this.paintHp();
    this.scheduleLiveApply();
  }

  private syncTwin(el: HTMLInputElement): void {
    const path = el.dataset.path;
    const row = el.closest('.balance-field');
    if (!path || !row) return;
    row.querySelectorAll<HTMLInputElement>(`[data-path="${CSS.escape(path)}"]`).forEach((other) => {
      if (other !== el) other.value = el.value;
    });
  }

  private setPath(path: string, value: number | boolean | string): void {
    const [a, b] = path.split('.');
    const draft = this.draft as unknown as Record<string, unknown>;
    if (!b) {
      draft[a] = value;
      return;
    }
    (draft[a] as Record<string, unknown>)[b] = value;
  }

  private refreshDirty(): void {
    this.root?.querySelector('#balance-dirty')?.classList.toggle('hidden', !this.isDirty());
  }

  private setStatus(msg: string): void {
    const el = this.root?.querySelector('#balance-status');
    if (el) el.textContent = msg;
  }

  private renderBody(): void {
    const body = this.root?.querySelector('#balance-body');
    if (!body) return;
    body.innerHTML = this.bodyHtml();
    if (this.tab === 'droids') {
      this.paintDroidList();
      this.renderDroidCard();
    }
    if (this.tab === 'waves') this.paintMix();
  }

  private bodyHtml(): string {
    if (this.tab === 'droids') return this.droidsHtml();
    if (this.tab === 'waves') return this.wavesHtml();
    if (this.tab === 'player') return this.playerHtml();
    if (this.tab === 'loot') return this.lootHtml();
    return this.metaHtml();
  }

  private droidsHtml(): string {
    const cfg = this.draft;
    return `
      <div class="droid-shared">
        ${numField('droidHealth', 'Base HP', cfg.droidHealth, 1, 1)}
        ${rangeField('droidBaseSize', 'Base size', cfg.droidBaseSize, 8, 96, 1, 1, 'px', 'World size before the per-type multiplier.')}
        ${rangeField('droidBaseSpeed', 'Base speed', cfg.droidBaseSpeed, 0.2, 6, 0.1, 1, '×', 'Movement before per-type speed.')}
        ${rangeField('droidShootRate', 'Fire rate', cfg.droidShootRate, 200, 5000, 50, 1, 'ms', 'Time between shots for most droids.')}
        ${this.opts.variant === 'admin' ? '<button type="button" class="btn secondary" id="balance-apply-size">Apply base size to all presets</button>' : ''}
      </div>
      <div class="droid-layout">
        <div class="droid-rail">
          <input id="droid-search" placeholder="Find droid" value="${esc(this.droidQuery)}" />
          <div class="droid-list" id="droid-list"></div>
        </div>
        <div id="droid-card"></div>
      </div>`;
  }

  private paintDroidList(): void {
    const list = this.root?.querySelector('#droid-list');
    if (!list) return;
    const q = this.droidQuery.trim().toLowerCase();
    const types = ENEMY_TYPES.filter((type) => !q || ENEMY_LABELS[type].toLowerCase().includes(q) || type.includes(q));
    list.innerHTML = types.length
      ? types.map((type) =>
        `<button type="button" data-droid="${type}" class="${type === this.droid ? 'active' : ''}">${ENEMY_LABELS[type]}</button>`,
      ).join('')
      : '<p class="balance-hint">No droid matches.</p>';
  }

  private renderDroidCard(): void {
    const card = this.root?.querySelector('#droid-card');
    if (!card) return;
    const type = this.droid;
    const cfg = this.draft;
    const contactPath = type === 'crab_droid' ? 'crabContactDamage' : `droidContactDamage.${type}`;
    const contactValue = type === 'crab_droid' ? cfg.crabContactDamage : cfg.droidContactDamage[type];
    card.innerHTML = `
      <section class="balance-card">
        <h3>${ENEMY_LABELS[type]}</h3>
        <p class="droid-role">${DROID_ROLE[type]}</p>
        <p class="droid-hp" id="droid-hp-hint"></p>
        <div class="balance-card-grid">
          ${rangeField(`droidSizeMultipliers.${type}`, 'Size', cfg.droidSizeMultipliers[type], 0.3, 6, 0.05, 1, '×', 'Multiplier on base droid size.')}
          ${rangeField(`droidBulletDamage.${type}`, 'Bullet', cfg.droidBulletDamage[type], 0, 40, 1, 1, 'dmg', 'Damage per projectile from this droid.')}
          ${rangeField(contactPath, 'Contact', contactValue, 0, 40, 1, 1, 'dmg', 'Damage when this droid touches a player.')}
          <label class="balance-check"><input type="checkbox" data-path="enemyLootDrop.${type}" ${cfg.enemyLootDrop[type] ? 'checked' : ''} /> Drops loot</label>
        </div>
        ${this.typeBehaviorHtml(type)}
      </section>`;
    this.paintHp();
  }

  private typeBehaviorHtml(type: EnemyType): string {
    const cfg = this.draft;
    if (type === 'droideka') {
      return `<div class="balance-card-grid">
        ${rangeField('droidekaShootRateMs', 'Volley ms', cfg.droidekaShootRateMs, 200, 4000, 50)}
        ${numField('droidekaShieldBase', 'Shield base', cfg.droidekaShieldBase, 1, 0)}
        ${numField('droidekaShieldPerHealth', 'Shield / HP', cfg.droidekaShieldPerHealth, 1, 0)}
      </div>`;
    }
    if (type === 'bomber_droid') {
      return `<div class="balance-card-grid">
        ${rangeField('bomberProximityRadius', 'Detonate range', cfg.bomberProximityRadius, 20, 200, 5)}
        ${rangeField('bomberExplosionRadius', 'Blast radius', cfg.bomberExplosionRadius, 20, 300, 5)}
        ${numField('bomberExplosionDamage', 'Blast dmg', cfg.bomberExplosionDamage, 1, 1)}
      </div>`;
    }
    if (type === 'crab_droid') {
      return `<div class="balance-card-grid">
        ${rangeField('crabContactCooldownMs', 'Hit cooldown ms', cfg.crabContactCooldownMs, 50, 2000, 50)}
      </div>`;
    }
    if (type === 'boss_grievous' || type === 'boss_commander') {
      return `<div class="balance-card-grid">
        ${numField('bossShieldHealth', 'Boss shield', cfg.bossShieldHealth, 10, 1)}
        ${rangeField('bossShieldRechargeSec', 'Shield recharge s', cfg.bossShieldRechargeSec, 1, 60, 1)}
      </div>`;
    }
    return '';
  }

  private paintHp(): void {
    const el = this.root?.querySelector('#droid-hp-hint');
    if (!el) return;
    const hp = getEnemyStats(this.droid, this.draft).health;
    const base = Math.max(1, this.draft.droidHealth);
    const scale = hp / base;
    const label = Math.abs(scale - Math.round(scale)) < 0.05 ? String(Math.round(scale)) : scale.toFixed(1);
    el.textContent = `HP ${hp} (${label}× base). Scale is fixed in the sim.`;
  }

  private wavesHtml(): string {
    const cfg = this.draft;
    const rows = SPAWN_MIX.map((row) =>
      rangeField(String(row.key), row.label, Number(cfg[row.key]) || 0, 0, 100, 1, 100, '%'),
    ).join('');
    return `
      <section class="balance-card"><h3>Wave size</h3><div class="balance-card-grid">
        ${rangeField('waveSpawnBase', 'Spawn base', cfg.waveSpawnBase, 1, 40, 1, 1, 'droids')}
        ${rangeField('waveSpawnCap', 'Spawn cap', cfg.waveSpawnCap, 1, 40, 1, 1, 'droids')}
        ${rangeField('waveSpawnScaling', 'Scaling', cfg.waveSpawnScaling, 0, 6, 0.1, 1, '×')}
        ${rangeField('waveMultiplier', 'Wave pressure', cfg.waveMultiplier, 0.2, 4, 0.1, 1, '×')}
      </div></section>
      <section class="balance-card"><h3>Spawn mix</h3>
        <p class="balance-hint">Remainder is always battle droids. Click a segment to jump to its slider. Bosses are not in this mix — Grievous and the Commander spawn on every 5th wave.</p>
        <div class="mix-bar" id="mix-bar"></div>
        <p class="mix-remainder" id="mix-remainder"></p>
        <div class="balance-card-grid">${rows}</div>
      </section>`;
  }

  private paintMix(): void {
    const bar = this.root?.querySelector('#mix-bar');
    const label = this.root?.querySelector('#mix-remainder');
    if (!bar || !label) return;
    let sumPct = 0;
    const parts = SPAWN_MIX.map((row) => {
      const pct = Math.max(0, Math.round((Number(this.draft[row.key]) || 0) * 100));
      sumPct += pct;
      return { ...row, pct };
    });
    const over = sumPct > 100;
    const scale = over && sumPct > 0 ? 100 / sumPct : 1;
    const rest = Math.max(0, 100 - sumPct);
    const segs = parts
      .filter((p) => p.pct > 0)
      .map((p) => `<button type="button" class="mix-seg" data-mix="${String(p.key)}" style="width:${p.pct * scale}%;background:${p.color}" title="${p.label} ${p.pct}%">${p.pct >= 12 ? `${p.label} ${p.pct}%` : ''}</button>`)
      .join('');
    const restSeg = rest > 0 ? `<span class="mix-seg" style="width:${rest}%;background:#8b9bb4" title="Battle droid ${rest}%">${rest >= 12 ? `Battle ${rest}%` : ''}</span>` : '';
    bar.innerHTML = segs + restSeg;
    label.textContent = over
      ? `Battle droid 0% — mix is ${sumPct}% (over 100, battle droids will not spawn)`
      : `Battle droid ${rest}% (remainder)`;
  }

  private playerHtml(): string {
    const cfg = this.draft;
    return `
      <section class="balance-card"><h3>Player</h3><div class="balance-card-grid">
        ${rangeField('playerSize', 'Size', cfg.playerSize, 8, 64, 1)}
        ${rangeField('playerSpeed', 'Speed', cfg.playerSpeed, 1, 12, 0.5)}
        ${rangeField('playerRollDistance', 'Roll', cfg.playerRollDistance, 40, 400, 5)}
        ${rangeField('bulletSpeed', 'Bullet speed', cfg.bulletSpeed, 2, 30, 0.5)}
        ${rangeField('bulletSize', 'Bullet size', cfg.bulletSize, 1, 16, 1)}
        ${rangeField('shootCooldownFrames', 'Fire cooldown', cfg.shootCooldownFrames, 1, 40, 1, 1, 'frames')}
        ${rangeField('playerShieldDurationSec', 'Shield seconds', cfg.playerShieldDurationSec, 1, 60, 1)}
        ${rangeField('playerShieldMaxCharges', 'Shield charges', cfg.playerShieldMaxCharges, 1, 12, 1)}
      </div></section>
      ${weaponCard('Sniper', 'sniperWeapon', cfg.sniperWeapon)}
      ${weaponCard('Rocket', 'rocketWeapon', cfg.rocketWeapon, true)}
      <section class="balance-card"><h3>Grenades</h3><div class="balance-card-grid">
        ${rangeField('grenadeThrowSpeed', 'Throw speed', cfg.grenadeThrowSpeed, 1, 24, 0.5)}
        ${rangeField('grenadeMaxRange', 'Range', cfg.grenadeMaxRange, 40, 400, 5)}
        ${rangeField('grenadeExplosionRadius', 'Blast radius', cfg.grenadeExplosionRadius, 20, 300, 5)}
        ${numField('grenadeDamage', 'Damage', cfg.grenadeDamage, 1, 1)}
        <label class="balance-field"><span>Fuse</span><select data-path="grenadeFuseMode">
          <option value="impact" ${cfg.grenadeFuseMode === 'impact' ? 'selected' : ''}>On impact</option>
          <option value="timed" ${cfg.grenadeFuseMode === 'timed' ? 'selected' : ''}>Timed</option>
        </select></label>
        ${rangeField('grenadeFuseSec', 'Fuse seconds', cfg.grenadeFuseSec, 0.5, 8, 0.5)}
      </div></section>`;
  }

  private lootHtml(): string {
    const cfg = this.draft;
    const chips = ENEMY_TYPES.map((type) =>
      `<label class="balance-chip"><input type="checkbox" data-path="enemyLootDrop.${type}" ${cfg.enemyLootDrop[type] ? 'checked' : ''} />${ENEMY_LABELS[type]}</label>`,
    ).join('');
    return `
      <section class="balance-card"><h3>Budget</h3><div class="balance-card-grid">
        ${rangeField('waveDropBudgetBase', 'Per wave', cfg.waveDropBudgetBase, 0, 40, 1)}
        ${rangeField('waveDropBudgetMaxScaling', 'Scaling cap', cfg.waveDropBudgetMaxScaling, 0, 20, 1)}
        ${rangeField('waveDropBossBonus', 'Boss bonus', cfg.waveDropBossBonus, 0, 20, 1)}
        ${rangeField('waveStartDropCount', 'At wave start', cfg.waveStartDropCount, 0, 20, 1)}
        ${rangeField('pickupLifetimeSec', 'Lifetime s', cfg.pickupLifetimeSec, 1, 30, 0.5)}
        ${rangeField('enemyDropChance', 'Kill drop', cfg.enemyDropChance, 0, 100, 1, 100, '%')}
        ${rangeField('bossDropChance', 'Boss drop', cfg.bossDropChance, 0, 100, 1, 100, '%')}
        ${rangeField('shieldLootDropWeight', 'Shield weight', cfg.shieldLootDropWeight, 0, 3, 0.05)}
        <label class="balance-check"><input type="checkbox" data-path="waveStartDropNearPlayers" ${cfg.waveStartDropNearPlayers ? 'checked' : ''} /> Wave loot near players</label>
      </div></section>
      <section class="balance-card"><h3>Who drops loot</h3><div class="balance-chips">${chips}</div></section>`;
  }

  private metaHtml(): string {
    const m = this.meta;
    const cfg = this.draft;
    return `
      <section class="balance-card"><h3>Preset</h3><div class="balance-card-grid">
        <label class="balance-field"><span>Name</span><input data-meta="name" value="${esc(m.name)}" /></label>
        <label class="balance-field"><span>Slug</span><input data-meta="slug" value="${esc(m.slug)}" ${this.persisted() ? 'disabled' : ''} /></label>
        <label class="balance-field"><span>Mode</span><select data-meta="mode">
          <option value="coop" ${m.mode === 'coop' ? 'selected' : ''}>Co-op</option>
          <option value="ffa" ${m.mode === 'ffa' ? 'selected' : ''}>FFA</option>
        </select></label>
        ${numField('ffaMatchDurationSec', 'FFA seconds', cfg.ffaMatchDurationSec, 30, 60)}
        <label class="balance-field"><span>Sort</span><input type="number" data-meta="sortOrder" value="${m.sortOrder}" /></label>
        <label class="balance-check"><input type="checkbox" data-meta="isActive" ${m.isActive ? 'checked' : ''} /> Active in menus</label>
        <label class="balance-check"><input type="checkbox" data-path="friendlyFire" ${cfg.friendlyFire ? 'checked' : ''} /> Friendly fire</label>
        <label class="balance-check"><input type="checkbox" data-path="sharedScore" ${cfg.sharedScore ? 'checked' : ''} /> Shared team score</label>
      </div>
      ${this.opts.canSave ? `<div class="balance-meta-actions">
        ${this.persisted() ? '<button type="button" class="btn secondary" id="balance-duplicate">Duplicate</button>' : ''}
        ${this.persisted() && !m.archivedAt ? '<button type="button" class="btn secondary" id="balance-archive">Archive</button>' : ''}
        ${this.persisted() && m.archivedAt ? '<button type="button" class="btn secondary" id="balance-restore">Restore</button>' : ''}
      </div>` : ''}
      </section>`;
  }

  private resetToSaved(): void {
    if (!this.isDirty()) return;
    if (!window.confirm('Discard unsaved edits and restore this preset?')) return;
    this.clearLiveTimer();
    if (this.meta.slug && this.presets.some((p) => p.slug === this.meta.slug)) this.loadSlug(this.meta.slug);
    else this.loadFresh(this.meta.mode);
    // The room may still have the dirty draft. Force the restored payload out.
    this.syncedJson = '';
    this.render();
    void this.apply(true);
    this.setStatus('Restored the last saved preset.');
  }

  /** Send the local draft once (drawer close, or live sync just turned on). */
  flushPending(): void {
    this.clearLiveTimer();
    if (!this.opts.canApply || !this.opts.onApply) return;
    if (this.payloadJson() === this.syncedJson) return;
    void this.apply(true);
  }

  private payload(): BalanceApplyPayload {
    return {
      slug: this.meta.slug.trim() || 'custom',
      name: this.meta.name.trim() || 'Balance',
      mode: this.meta.mode,
      config: normalizePresetConfig(this.draft, this.meta.mode),
    };
  }

  private clearLiveTimer(): void {
    if (this.applyTimer) clearTimeout(this.applyTimer);
    this.applyTimer = null;
  }

  private payloadJson(): string {
    return JSON.stringify(this.payload());
  }

  /** Treat the current draft as already on the room so an unchanged open does not upload. */
  private noteSyncedDraft(): void {
    this.syncedJson = this.payloadJson();
  }

  /** Feel sliders in the live room without a toast on every tick. Save stays explicit. */
  private scheduleLiveApply(): void {
    if (!this.liveSync || !this.opts.canApply || !this.opts.onApply) return;
    this.clearLiveTimer();
    this.applyTimer = setTimeout(() => {
      this.applyTimer = null;
      void this.apply(true);
    }, LIVE_APPLY_MS);
  }

  private async apply(quiet = false): Promise<void> {
    if (!this.opts.onApply) return;
    if (!quiet) this.clearLiveTimer();
    if (this.applyInFlight) {
      const keepLoud = this.queuedApply ? !this.queuedApply.quiet : false;
      this.queuedApply = { quiet: quiet && !keepLoud };
      return;
    }
    if (quiet && this.payloadJson() === this.syncedJson) return;
    const sentJson = this.payloadJson();
    this.applyInFlight = true;
    this.setStatus(quiet ? 'Live in this room.' : 'Applying…');
    try {
      const res = await this.opts.onApply({ ...this.payload(), quiet });
      if (res.soft) {
        // Quiet blips stay on the last good line. The client holds the payload and flushes after resume.
        if (!quiet) this.setStatus(res.error ?? 'Reconnecting — balance will retry');
      } else if (res.ok) {
        if (this.payloadJson() === sentJson) this.syncedJson = sentJson;
        this.setStatus(quiet ? 'Live in this room.' : 'Applied to this room.');
      } else this.setStatus(res.error ?? 'Apply failed');
    } catch (e) {
      this.setStatus(e instanceof Error ? e.message : 'Apply failed');
    } finally {
      this.applyInFlight = false;
      const next = this.queuedApply;
      this.queuedApply = null;
      if (next && this.root) void this.apply(next.quiet);
    }
  }

  private async save(): Promise<void> {
    if (!this.opts.canSave) {
      this.setStatus('Admin account required to save presets.');
      return;
    }
    const name = this.meta.name.trim();
    const slug = this.meta.slug.trim();
    if (!name || !slug) {
      this.setStatus('Name and slug are required.');
      return;
    }
    const config = normalizePresetConfig(this.draft, this.meta.mode);
    const row = {
      slug,
      name,
      mode: this.meta.mode,
      is_active: this.meta.isActive,
      sort_order: this.meta.sortOrder,
      config,
      description: null as string | null,
    };
    this.setStatus('Saving…');
    try {
      if (this.persisted() && this.meta.id) await updatePresetAdmin(this.meta.id, row);
      else await createPresetAdmin(row);
      if (this.opts.variant === 'admin') this.presets = await listAllPresetsAdmin();
      else {
        const idx = this.presets.findIndex((p) => p.slug === slug);
        const next: GamePreset = {
          id: this.meta.id ?? `local-${slug}`,
          slug,
          name,
          description: null,
          mode: this.meta.mode,
          isActive: this.meta.isActive,
          sortOrder: this.meta.sortOrder,
          archivedAt: this.meta.archivedAt,
          config,
        };
        if (idx >= 0) this.presets[idx] = next;
        else this.presets.push(next);
      }
      this.loadSlug(slug);
      this.render();
      this.setStatus('Saved.');
      this.opts.onSaved?.();
    } catch (e) {
      this.setStatus(e instanceof Error ? e.message : 'Save failed');
    }
  }

  private newPreset(): void {
    if (this.isDirty() && !window.confirm('Discard unsaved balance changes?')) return;
    this.loadFresh(this.meta?.mode ?? 'coop');
    this.tab = 'meta';
    this.render();
  }

  private duplicate(): void {
    this.clearLiveTimer();
    const base = this.meta.slug.replace(/-copy(-\d+)?$/, '') || 'preset';
    const taken = new Set(this.presets.map((p) => p.slug));
    let slug = `${base}-copy`;
    let n = 2;
    while (taken.has(slug)) slug = `${base}-copy-${n++}`;
    this.meta = { ...this.meta, id: null, name: `${this.meta.name} copy`, slug, archivedAt: null, isActive: true };
    this.baseline = '';
    this.tab = 'meta';
    this.render();
    this.setStatus('Copy is unsaved. Save to keep it.');
  }

  private async archive(): Promise<void> {
    if (!this.meta.id) return;
    await archivePresetAdmin(this.meta.id);
    this.presets = await listAllPresetsAdmin();
    this.loadSlug(this.meta.slug);
    this.render();
    this.opts.onSaved?.();
  }

  private async restore(): Promise<void> {
    if (!this.meta.id) return;
    await restorePresetAdmin(this.meta.id);
    this.presets = await listAllPresetsAdmin();
    this.loadSlug(this.meta.slug);
    this.render();
    this.opts.onSaved?.();
  }

  private async applySizeAll(): Promise<void> {
    const size = this.draft.droidBaseSize;
    if (!window.confirm(`Set base droid size to ${size} on every preset?`)) return;
    try {
      const count = await applyDroidBaseSizeToAllPresets(size);
      this.presets = await listAllPresetsAdmin();
      this.setStatus(`Base size ${size} saved on ${count} preset${count === 1 ? '' : 's'}.`);
      this.opts.onSaved?.();
    } catch (e) {
      this.setStatus(e instanceof Error ? e.message : 'Could not update droid size');
    }
  }
}
