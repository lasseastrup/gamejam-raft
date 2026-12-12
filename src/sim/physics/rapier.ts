// Rapier, in its deterministic build: the same inputs give the same bits in Node and in every browser. Its
// WebAssembly starts once per process (or page); every Sim awaits it.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';

let ready: Promise<void> | null = null;

export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export { RAPIER };
export type World = InstanceType<typeof RAPIER.World>;
export type RigidBody = InstanceType<typeof RAPIER.RigidBody>;
export type Collider = InstanceType<typeof RAPIER.Collider>;
export type ContactManifold = InstanceType<typeof RAPIER.TempContactManifold>;
