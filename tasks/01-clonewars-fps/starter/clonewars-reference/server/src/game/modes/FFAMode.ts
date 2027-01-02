import type { GameMode } from '@clonewars/shared';
import type { PlayerState } from '@clonewars/shared';

/** FFA: friendly fire on, individual scores, match timer */
export const FFAMode = {
  id: 'ffa' as GameMode,
  friendlyFire: true,
  sharedScore: false,
  matchDurationSec: 300,
  canDamagePlayer(attacker: PlayerState, target: PlayerState): boolean {
    return attacker.id !== target.id;
  },
};
