import { afterEach, describe, expect, it } from 'vitest'
import { parseHash, routeKey, setPartOwners, splitPart } from './hashRoute'

describe('parts of a page', () => {
  afterEach(() => setPartOwners(() => false))

  it('belong to the page that owns them, which is not rebuilt between them', () => {
    setPartOwners((p) => p === 'physics/quantum_mechanics/wavefunctions')
    expect(splitPart('physics/quantum_mechanics/wavefunctions')).toEqual({ page: 'physics/quantum_mechanics/wavefunctions', part: null })
    expect(splitPart('physics/quantum_mechanics/wavefunctions/superposition')).toEqual({
      page: 'physics/quantum_mechanics/wavefunctions',
      part: 'superposition',
    })
    const a = parseHash('#/physics/quantum_mechanics/wavefunctions')
    const b = parseHash('#/physics/quantum_mechanics/wavefunctions/superposition')
    expect(routeKey(a)).toBe(routeKey(b))
  })

  it('leave other pages as they were', () => {
    setPartOwners((p) => p === 'physics/quantum_mechanics/wavefunctions')
    expect(splitPart('physics/quantum_mechanics/stern_gerlach')).toEqual({ page: 'physics/quantum_mechanics/stern_gerlach', part: null })
    expect(splitPart('credits')).toEqual({ page: 'credits', part: null })
    expect(routeKey(parseHash('#/physics/quantum_mechanics/stern_gerlach'))).not.toBe(routeKey(parseHash('#/physics/quantum_mechanics/wavefunctions')))
    // Only one segment below an owner is a part.
    expect(splitPart('physics/quantum_mechanics/wavefunctions/a/b').page).toBe('physics/quantum_mechanics/wavefunctions/a/b')
  })
})
