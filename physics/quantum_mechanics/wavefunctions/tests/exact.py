"""Exact answers, computed from their formulas (not copied from a table).

Only NumPy is used, so special functions are written out here.
"""

import numpy as np

from units import COULOMB, HBAR2_2M


def bisect(f, lo, hi, tol=1e-14):
    flo = f(lo)
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        fm = f(mid)
        if (fm > 0) == (flo > 0):
            lo, flo = mid, fm
        else:
            hi = mid
        if hi - lo < tol:
            break
    return 0.5 * (lo + hi)


def infinite_well(width, n, mass=1.0):
    return HBAR2_2M / mass * (n * np.pi / width) ** 2


def finite_well_from_bottom(width, depth, mass=1.0):
    """Bound energies above the bottom of a square well of the given width and depth.

    With z = k w/2 and z0 = (w/2) sqrt(depth m / (hbar^2/2m_e)):
    even levels solve z tan z = sqrt(z0^2 - z^2), odd ones -z cot z = sqrt(z0^2 - z^2).
    """
    z0 = (width / 2) * np.sqrt(depth * mass / HBAR2_2M)
    roots = []
    j = 0
    while j * np.pi / 2 < z0:
        lo = j * np.pi / 2 + 1e-12
        hi = min((j + 1) * np.pi / 2 - 1e-12, z0)
        if j % 2 == 0:
            f = lambda z: z * np.tan(z) - np.sqrt(max(z0**2 - z**2, 0.0))  # noqa: E731
        else:
            f = lambda z: -z / np.tan(z) - np.sqrt(max(z0**2 - z**2, 0.0))  # noqa: E731
        if f(lo) < 0 < f(hi) or f(lo) > 0 > f(hi):
            roots.append(bisect(f, lo, hi))
        j += 1
    z = np.array(roots)
    return HBAR2_2M / mass * (2 * z / width) ** 2


def harmonic(k, n, mass=1.0):
    hw = np.sqrt(2 * HBAR2_2M / mass * k)  # hbar omega = hbar sqrt(k/m)
    return hw * (n + 0.5)


# Airy function by its power series, accurate for the first zeros (|z| < 7).
_C1 = 0.355028053887817239
_C2 = 0.258819403792806798


def _airy_series(z):
    """Ai(z) and Ai'(z) from their power series (z must not be 0)."""
    f, g = 1.0, z
    sf, sg = f, g
    fp, gp = 0.0, 1.0
    for k in range(1, 120):
        f *= z**3 / ((3 * k) * (3 * k - 1))
        g *= z**3 / ((3 * k + 1) * (3 * k))
        sf += f
        sg += g
        fp += f * 3 * k / z
        gp += g * (3 * k + 1) / z
    return _C1 * sf - _C2 * sg, _C1 * fp - _C2 * gp


def airy_zeros(count, derivative=False):
    """The first `count` zeros of Ai (or Ai'), all negative."""
    which = 1 if derivative else 0
    zs, z, step = [], -0.05, 0.01
    prev = _airy_series(z)[which]
    while len(zs) < count:
        z2 = z - step
        cur = _airy_series(z2)[which]
        if (cur > 0) != (prev > 0):
            zs.append(bisect(lambda q: _airy_series(q)[which], z2, z))
        z, prev = z2, cur
    return np.array(zs)


def v_shaped(slope, count, mass=1.0):
    """Levels of V = F|x|: even ones at zeros of Ai', odd ones at zeros of Ai."""
    scale = (HBAR2_2M / mass * slope**2) ** (1 / 3)
    n_even = (count + 1) // 2
    n_odd = count // 2
    zs = np.sort(np.concatenate([-airy_zeros(n_even, True), -airy_zeros(n_odd, False)]))
    return scale * zs


def morse(depth, a, mass=1.0):
    """All bound levels of V = D (1 - exp(-a x))^2, measured from its bottom."""
    lam = np.sqrt(depth * mass / HBAR2_2M) / a
    n = np.arange(int(np.floor(lam - 0.5)) + 1)
    n = n[n < lam - 0.5]
    return depth * (1 - (1 - (n + 0.5) / lam) ** 2)


def poschl_teller(lam, a, mass=1.0):
    """All bound levels of V = -(hbar^2 a^2 / 2m) lam (lam + 1) sech^2(a x)."""
    n = np.arange(int(np.ceil(lam)))
    n = n[n < lam]
    return -HBAR2_2M / mass * a**2 * (lam - n) ** 2


def hydrogen(n):
    """-Ry / n^2, with Ry = (e^2/4 pi eps0)^2 / (4 hbar^2/2m_e)."""
    rydberg = COULOMB**2 / (4 * HBAR2_2M)
    return -rydberg / np.asarray(n, dtype=float) ** 2


def barrier_transmission(E, height, width, mass=1.0):
    """Chance that a plane wave of energy E passes a square barrier."""
    E = np.asarray(E, dtype=float)
    out = np.zeros_like(E)
    lo = (E > 0) & (E < height)
    hi = E > height
    k = np.sqrt((height - E[lo]) * mass / HBAR2_2M)
    out[lo] = 1 / (1 + height**2 * np.sinh(k * width) ** 2 / (4 * E[lo] * (height - E[lo])))
    q = np.sqrt((E[hi] - height) * mass / HBAR2_2M)
    out[hi] = 1 / (1 + height**2 * np.sin(q * width) ** 2 / (4 * E[hi] * (E[hi] - height)))
    return out


def packet_transmission(energy, sigma_x, height, width, mass=1.0):
    """The plane-wave chance averaged over a Gaussian packet's momenta
    (|Psi|^2 with standard deviation sigma_x, so sigma_k = 1 / (2 sigma_x))."""
    k0 = np.sqrt(energy * mass / HBAR2_2M)
    sk = 1 / (2 * sigma_x)
    k = np.linspace(max(k0 - 10 * sk, 1e-9), k0 + 10 * sk, 200_001)
    w = np.exp(-((k - k0) ** 2) / (2 * sk**2))
    w /= np.trapezoid(w, k)
    return float(np.trapezoid(barrier_transmission(HBAR2_2M / mass * k**2, height, width, mass) * w, k))
