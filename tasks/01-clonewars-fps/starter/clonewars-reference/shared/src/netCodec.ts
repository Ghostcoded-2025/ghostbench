import { decode, encode } from '@msgpack/msgpack';
import type { WorldState } from './entities.js';

export function encodeWorldState(state: WorldState): Uint8Array {
  return encode(state);
}

export function decodeWorldState(data: Uint8Array): WorldState {
  return decode(data) as WorldState;
}
