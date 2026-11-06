// The walk the Lab makes (#141): built from measured walking -- where each
// foot is put and how it rolls, the hips' path and the pelvis's turns, from
// Fukuchi, Fukuchi & Duarte 2018 (CC BY 4.0, see gaitData.ts) -- with the
// legs worked out to reach the feet (legs.ts). The walk itself is in
// walking.ts; this is what the rest of the app takes from it.

export { PACE, PACES, X_PER_METRE, speedAt, walkKeys } from './walking';
export type { Walk } from './walking';
