import { simulations as discovered } from 'virtual:simulations'
import type { Simulation } from './schema'

/** Every simulation found at build time. Already checked by the build. */
export const simulations = discovered as Simulation[]

export const AREA_LABELS = {
  ee: 'Electrical engineering',
  physics: 'Physics',
} as const
