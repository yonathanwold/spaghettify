import type { Vec3 } from './vec';

/** The five kinds of planet in the tray. `id` is the shader's switch value. */
export const PLANET_KINDS = [
  { id: 0, name: 'Ocean', radius: 0.62, tide: 3.7, debris: [0.35, 0.65, 1.0] as Vec3 },
  { id: 1, name: 'Desert', radius: 0.5, tide: 3.5, debris: [1.0, 0.6, 0.35] as Vec3 },
  { id: 2, name: 'Gas giant', radius: 0.95, tide: 5.0, debris: [1.0, 0.82, 0.62] as Vec3 },
  { id: 3, name: 'Lava', radius: 0.55, tide: 3.5, debris: [1.0, 0.3, 0.1] as Vec3 },
  { id: 4, name: 'Ice', radius: 0.7, tide: 4.1, debris: [0.7, 0.95, 1.0] as Vec3 },
] as const;

export type PlanetKind = (typeof PLANET_KINDS)[number];
