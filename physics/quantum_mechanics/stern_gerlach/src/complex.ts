/**
 * A small complex number type for amplitudes. This version only produces real
 * amplitudes, but a phase control is planned, so every amplitude is complex
 * from the start.
 */
export interface Complex {
  readonly re: number
  readonly im: number
}

export const ZERO: Complex = { re: 0, im: 0 }

export function complex(re: number, im = 0): Complex {
  return { re, im }
}

export function add(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im }
}

export function sub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im }
}

export function mul(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }
}

export function scale(a: Complex, k: number): Complex {
  return { re: a.re * k, im: a.im * k }
}

export function conj(a: Complex): Complex {
  return { re: a.re, im: -a.im }
}

/** |a|² */
export function abs2(a: Complex): number {
  return a.re * a.re + a.im * a.im
}
