import type { Bench } from '@physics/quantum_mechanics/stern_gerlach/src'

/*
 * Undo and redo for the bench. Every change is one step, except that changes
 * made under the same group (one slider drag, or a run of arrow-key presses
 * on the slider) replace each other and count as a single step.
 */

export interface History {
  past: Bench[]
  present: Bench
  future: Bench[]
  /** The group of the last change; a new change in it joins that step. */
  group: string | null
}

export function startHistory(bench: Bench): History {
  return { past: [], present: bench, future: [], group: null }
}

export function change(h: History, next: Bench, group: string | null = null): History {
  if (next === h.present) return h
  if (group !== null && group === h.group) return { ...h, present: next, future: [] }
  return { past: [...h.past, h.present], present: next, future: [], group }
}

/** Close the current group, so the next change is a new step. */
export function endGroup(h: History): History {
  return h.group === null ? h : { ...h, group: null }
}

export function undo(h: History): History {
  if (h.past.length === 0) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], group: null }
}

export function redo(h: History): History {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), group: null }
}
