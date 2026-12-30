"""The potentials, in eV, as functions of position in nm.

Each kind is built from a dict of settings by `make_potential`. A Potential
knows:

- V(x): the potential energy at positions x (an array).
- region: the interval [a, b] the solver works in. Its ends are hard walls.
- view: the interval worth showing. It can be smaller than the region, so
  that moving packets have room beyond the visible graph.
- jumps: positions where V jumps. The solver averages V over the cell that
  holds a jump, and uses the value at the middle of every other cell.
- limit: the energy at which the potential levels off (its lower edge, for a
  potential that levels off at two different heights). Levels below it are
  bound. None means the potential keeps rising (harmonic, V-shaped), so the
  limit is the potential at the region's ends.
- walls: True when the region's ends are part of the physics (infinite well,
  a drawn potential). Otherwise they are only there to keep the
  calculation finite.
- threshold: True when `limit` is where the continuum really begins: far
  from the wells, on every side that is open, the potential settles at or
  above it. Then every level the solver finds below the limit is a real
  bound level, because hard walls can only raise energies (see
  solver.bound_levels), so none is thrown away. When False (hydrogen,
  rising potentials, wells tilted by a field), levels that reach the walls
  are not counted as bound.

Energies of the finite, stepped, double and several wells are measured from
the well's floor: the floor is 0 eV and the surroundings are at +depth (for a
stepped well, the deeper part's floor is 0; with a field, the floor at the
center, x = 0, is 0). Hydrogen, Morse and Pöschl–Teller keep their usual
zero. Moving the zero only adds a constant to every energy: level spacings,
wavefunctions and the number of levels stay the same.

Sizes are limited to ranges the solver handles well with 100 to 200 box
states. A setting outside its range raises ValueError with a plain message.
"""

from dataclasses import dataclass, field

import numpy as np

from units import COULOMB, HBAR2_2M


@dataclass
class Potential:
    kind: str
    V: object  # callable: array -> array
    region: tuple
    view: tuple
    jumps: list = field(default_factory=list)
    limit: float | None = None
    walls: bool = False
    #: For hydrogen: position is the distance from the nucleus.
    radial: bool = False
    #: The limit is where the continuum begins (see the module notes).
    threshold: bool = False


def _get(settings, name, default, low, high, label, unit=""):
    value = settings.get(name, default)
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label} must be a number.") from None
    if not np.isfinite(value) or value < low or value > high:
        u = f" {unit}" if unit else ""
        raise ValueError(f"{label} must be between {low:g} and {high:g}{u}.")
    return value


def _get_int(settings, name, default, low, high, label):
    value = _get(settings, name, default, low, high, label)
    if value != int(value):
        raise ValueError(f"{label} must be a whole number.")
    return int(value)


def _box(x, lo, hi):
    """1 inside [lo, hi), 0 outside."""
    return ((x >= lo) & (x < hi)).astype(float)


# ---------------------------------------------------------------- bound wells


def infinite_well(s):
    w = _get(s, "width", 1.0, 0.1, 10.0, "The width", "nm")
    half = w / 2
    pad = 0.2 * w
    return Potential(
        "infinite",
        lambda x: np.zeros_like(x, dtype=float),
        region=(-half, half),
        view=(-half - pad, half + pad),
        limit=np.inf,
        walls=True,
    )


def _margin(w, mass):
    """Room between a well and the region's walls (nm): the wider of the well
    and 1.5 nm / sqrt(mass). A level e below the rim decays as exp(-kappa x)
    with kappa = sqrt(e m) / sqrt(hbar^2/2m_e); it is still found while kappa
    times the margin is above about 0.9 (tests/test_known_answers.py), and
    scaling the margin with 1/sqrt(m) makes that the same e for every mass:
    every level more than 0.015 eV below the rim is found. Heavy particles
    also get a smaller region, which keeps their deep levels accurate."""
    return max(w, 1.5 / np.sqrt(mass))


def finite_well(s, mass=1.0):
    w = _get(s, "width", 1.0, 0.1, 10.0, "The width", "nm")
    d = _get(s, "depth", 10.0, 0.1, 50.0, "The depth", "eV")
    half = w / 2
    margin = _margin(w, mass)
    return Potential(
        "finite",
        lambda x: d - d * _box(x, -half, half),
        region=(-half - margin, half + margin),
        view=(-half - 0.6 * margin, half + 0.6 * margin),
        jumps=[-half, half],
        limit=d,
        threshold=True,
    )


def stepped_well(s, mass=1.0):
    w = _get(s, "width", 2.0, 0.2, 10.0, "The width", "nm")
    d1 = _get(s, "depth_left", 10.0, 0.0, 50.0, "The depth of the left part", "eV")
    d2 = _get(s, "depth_right", 5.0, 0.0, 50.0, "The depth of the right part", "eV")
    f = _get(s, "step_at", 0.5, 0.1, 0.9, "The step position (as a share of the width)")
    if max(d1, d2) < 0.1:
        raise ValueError("At least one part of the stepped well must be 0.1 eV deep or more.")
    half = w / 2
    xs = -half + f * w
    margin = _margin(w, mass)

    top = max(d1, d2)

    def V(x):
        return top - d1 * _box(x, -half, xs) - d2 * _box(x, xs, half)

    return Potential(
        "stepped",
        V,
        region=(-half - margin, half + margin),
        view=(-half - 0.6 * margin, half + 0.6 * margin),
        jumps=[-half, xs, half],
        limit=top,
        threshold=True,
    )


def harmonic(s, mass):
    k = _get(s, "k", 8.0, 0.5, 100.0, "The spring constant k", "eV/nm²")
    hw = np.sqrt(2 * HBAR2_2M / mass * k)
    # Room for about 25 levels before the region's walls matter.
    top = 25 * hw
    h = 1.15 * np.sqrt(2 * top / k)
    return Potential(
        "harmonic",
        lambda x: 0.5 * k * x**2,
        region=(-h, h),
        view=(-h / 1.15, h / 1.15),
    )


def v_shaped(s, mass):
    F = _get(s, "slope", 10.0, 0.5, 100.0, "The slope", "eV/nm")
    scale = (HBAR2_2M / mass * F**2) ** (1 / 3)
    # Room for about 25 levels (the n-th level is near scale * (3 pi n / 2)^(2/3)).
    top = scale * (1.5 * np.pi * 25) ** (2 / 3)
    h = 1.15 * top / F
    return Potential(
        "v-shaped",
        lambda x: F * np.abs(x),
        region=(-h, h),
        view=(-h / 1.15, h / 1.15),
    )


def morse(s, mass):
    D = _get(s, "depth", 5.0, 0.5, 20.0, "The depth", "eV")
    a = _get(s, "a", 4.0, 0.5, 10.0, "The width parameter a", "1/nm")
    # Left: where V reaches about 40 D, so even the lowest level has died away.
    # Right: far enough for the top levels, whose tails decay slowly, to end
    # before the wall.
    left = -np.log(1 + np.sqrt(40)) / a
    right = max(30.0 / a, 6.0)
    return Potential(
        "morse",
        lambda x: D * (1 - np.exp(-a * x)) ** 2,
        region=(left, right),
        view=(left, min(right, 6.0 / a)),
        limit=D,
        threshold=True,
    )


def poschl_teller(s, mass):
    lam = _get(s, "lam", 6.0, 0.5, 20.0, "λ")
    a = _get(s, "a", 2.5, 0.5, 10.0, "The width parameter a", "1/nm")
    V0 = HBAR2_2M / mass * a**2 * lam * (lam + 1)
    h = max(10.0 / a, 2.0)
    return Potential(
        "poschl-teller",
        lambda x: -V0 / np.cosh(a * x) ** 2,
        region=(-h, h),
        view=(-min(h, 4.0 / a), min(h, 4.0 / a)),
        limit=0.0,
        threshold=True,
    )


def _wells(centers, w, d):
    """Wells of depth d with their floors at 0 eV (the surroundings at d)."""
    half = w / 2
    jumps = []
    for c in centers:
        jumps += [c - half, c + half]

    def V(x):
        out = np.full_like(x, d, dtype=float)
        for c in centers:
            out -= d * _box(x, c - half, c + half)
        return out

    return V, jumps


def double_well(s, mass=1.0):
    w = _get(s, "width", 1.0, 0.1, 5.0, "The width of each well", "nm")
    d = _get(s, "depth", 10.0, 0.1, 50.0, "The depth", "eV")
    sep = _get(s, "separation", 1.2, 0.1, 10.0, "The distance between the centers", "nm")
    if sep < w:
        raise ValueError("The wells would overlap: the distance between their centers must be at least their width.")
    V, jumps = _wells([-sep / 2, sep / 2], w, d)
    edge = sep / 2 + w / 2
    margin = _margin(w, mass)
    return Potential(
        "double",
        V,
        region=(-edge - margin, edge + margin),
        view=(-edge - 0.6 * margin, edge + 0.6 * margin),
        jumps=jumps,
        limit=d,
        threshold=True,
    )


def several_wells(s, mass=1.0):
    n = _get_int(s, "count", 4, 1, 8, "The number of wells")
    w = _get(s, "width", 0.4, 0.1, 3.0, "The width of each well", "nm")
    d = _get(s, "depth", 10.0, 0.1, 50.0, "The depth", "eV")
    sp = _get(s, "spacing", 0.6, 0.1, 5.0, "The distance between centers", "nm")
    F = _get(s, "field", 0.0, -10.0, 10.0, "The electric field (slope)", "eV/nm")
    if n > 1 and sp < w:
        raise ValueError("The wells would overlap: the distance between their centers must be at least their width.")
    centers = [(i - (n - 1) / 2) * sp for i in range(n)]
    Vw, jumps = _wells(centers, w, d)
    edge = centers[-1] + w / 2
    margin = _margin(w, mass)
    region = (-edge - margin, edge + margin)
    # The field tilts everything about the center: V = wells + F x, so the
    # floor at x = 0 stays at 0 eV.
    limit = d if F == 0 else d + min(F * region[0], F * region[1])
    return Potential(
        "several",
        lambda x: Vw(x) + F * x,
        region=region,
        view=(-edge - 0.6 * margin, edge + 0.6 * margin),
        jumps=jumps,
        limit=limit,
        threshold=F == 0,
    )


def hydrogen(s, mass):
    ell = _get_int(s, "l", 0, 0, 3, "ℓ")
    R = _get(s, "radius", 3.0, 1.0, 20.0, "The largest distance", "nm")
    c = HBAR2_2M / mass * ell * (ell + 1)

    def V(r):
        r = np.asarray(r, dtype=float)
        with np.errstate(divide="ignore"):
            return np.where(r > 0, -COULOMB / r + c / r**2, -np.inf)

    return Potential("hydrogen", V, region=(0.0, R), view=(0.0, R), limit=0.0, radial=True)


# ------------------------------------------------------------ open surroundings

#: Moving packets get this much more room than the view, on each side.
ROOM = 1.0  # as a share of the view's width


def _open(kind, V, view, jumps=()):
    a, b = view
    pad = ROOM * (b - a)
    return Potential(kind, V, region=(a - pad, b + pad), view=view, jumps=list(jumps), limit=None)


def _view(s):
    half = _get(s, "view", 10.0, 2.0, 40.0, "The visible half-width", "nm")
    return (-half, half)


def barrier(s):
    h = _get(s, "height", 6.0, -30.0, 30.0, "The height", "eV")
    w = _get(s, "width", 0.2, 0.01, 5.0, "The width", "nm")
    lo, hi = -w / 2, w / 2
    return _open("barrier", lambda x: h * _box(x, lo, hi), _view(s), [lo, hi])


def step(s):
    h = _get(s, "height", 3.0, -30.0, 30.0, "The height", "eV")
    return _open("step", lambda x: h * (np.asarray(x) >= 0).astype(float), _view(s), [0.0])


def two_barriers(s):
    h = _get(s, "height", 6.0, -30.0, 30.0, "The height", "eV")
    w = _get(s, "width", 0.2, 0.01, 5.0, "The width of each barrier", "nm")
    g = _get(s, "gap", 1.0, 0.05, 10.0, "The gap between them", "nm")
    l1, r1 = -g / 2 - w, -g / 2
    l2, r2 = g / 2, g / 2 + w
    return _open(
        "two-barriers",
        lambda x: h * (_box(x, l1, r1) + _box(x, l2, r2)),
        _view(s),
        [l1, r1, l2, r2],
    )


def empty(s):
    return _open("empty", lambda x: np.zeros_like(x, dtype=float), _view(s))


def open_well(s):
    """A well in open surroundings: 0 eV outside (where the particle travels),
    -depth inside. For moving packets; the bound-state wells keep their floor at 0."""
    d = _get(s, "depth", 5.0, 0.0, 30.0, "The depth", "eV")
    w = _get(s, "width", 1.0, 0.01, 5.0, "The width", "nm")
    lo, hi = -w / 2, w / 2
    return _open("open-well", lambda x: -d * _box(x, lo, hi), _view(s), [lo, hi])


# ------------------------------------------------------------------- drawn

#: Two drawn points closer than this (in nm) count as one vertical jump.
JUMP_GAP = 1e-9


def drawn(s):
    """A potential given as points (x, V), joined by straight lines.

    Points must be in order of x. Two points at the same x make a vertical
    jump. The ends of the drawing are hard walls, as on the page, unless
    "open" is true: then the potential goes on beyond each end at the height
    the drawing ends with, and the region is wider than the view (as for the
    other open surroundings), with the view given by "view" (half-width, nm).
    """
    pts = s.get("points")
    if not isinstance(pts, (list, tuple)) or len(pts) < 2:
        raise ValueError("A drawn potential needs at least 2 points.")
    if len(pts) > 5000:
        raise ValueError("A drawn potential can have at most 5,000 points.")
    try:
        arr = np.asarray(pts, dtype=float)
    except (TypeError, ValueError):
        raise ValueError("Each drawn point must be a pair of numbers (x, V).") from None
    if arr.ndim != 2 or arr.shape[1] != 2:
        raise ValueError("Each drawn point must be a pair of numbers (x, V).")
    if not np.all(np.isfinite(arr)):
        raise ValueError("The drawn points must be ordinary numbers (no infinity or NaN).")
    x, v = arr[:, 0], arr[:, 1]
    if np.any(np.diff(x) < 0):
        raise ValueError("The drawn points must be in order from left to right.")
    if x[-1] - x[0] < 0.1 or x[-1] - x[0] > 40:
        raise ValueError("The drawing must be between 0.1 and 40 nm wide.")
    if np.max(np.abs(v)) > 100:
        raise ValueError("The drawn energies must be between −100 and 100 eV.")
    gaps = np.diff(x)
    jumps = [float(x[i]) for i in np.nonzero(gaps <= JUMP_GAP)[0] if v[i] != v[i + 1]]

    def V(q):
        # At a repeated x, np.interp picks one side. Only the cell holding the
        # jump sees that point, and that cell is averaged.
        return np.interp(q, x, v)

    if s.get("open"):
        # np.interp continues at the end values beyond the drawing.
        view = _view(s)
        if x[0] < view[0] or x[-1] > view[1]:
            raise ValueError("An open drawing must lie inside the visible graph.")
        return _open("drawn", V, view, jumps)
    region = (float(x[0]), float(x[-1]))
    return Potential("drawn", V, region=region, view=region, jumps=jumps, limit=np.inf, walls=True)


# ------------------------------------------------------------------- lookup

_PLAIN = {
    "infinite": infinite_well,
    "barrier": barrier,
    "step": step,
    "two-barriers": two_barriers,
    "empty": empty,
    "open-well": open_well,
    "drawn": drawn,
}
_WITH_MASS = {
    "finite": finite_well,
    "stepped": stepped_well,
    "double": double_well,
    "several": several_wells,
    "harmonic": harmonic,
    "v-shaped": v_shaped,
    "morse": morse,
    "poschl-teller": poschl_teller,
    "hydrogen": hydrogen,
}

KINDS = sorted([*_PLAIN, *_WITH_MASS])


def particle_mass(settings):
    return _get(settings, "mass", 1.0, 0.1, 10.0, "The mass (in electron masses)")


def make_potential(settings):
    kind = settings.get("kind")
    mass = particle_mass(settings)
    if kind in _PLAIN:
        return _PLAIN[kind](settings)
    if kind in _WITH_MASS:
        return _WITH_MASS[kind](settings, mass)
    raise ValueError(f"Unknown potential {kind!r}. Choose one of: {', '.join(KINDS)}.")
