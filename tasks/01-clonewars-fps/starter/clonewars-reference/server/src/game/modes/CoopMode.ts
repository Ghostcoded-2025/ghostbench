import type { GameMode } from '@clonewars/shared';
import type { PlayerState } from '@clonewars/shared';

/** Co-op: friendly fire off, shared team score */
export const CoopMode = {
  id: 'coop' as GameMode,
  friendlyFire: false,
  sharedScore: true,
  canDamagePlayer(_attacker: PlayerState, _target: PlayerState): boolean {
    return false;
  },
};
