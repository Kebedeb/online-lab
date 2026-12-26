# Stern–Gerlach

Send silver atoms through magnets that sort their spin, chain the magnets in any order, and bring beams back together. Whatever the arrangement, the results follow quantum mechanics.

The model is plain TypeScript in `src/`, with no packages and no imports from the website. Its tests are in `tests/`. The page that shows it is a build-it-yourself lab in `web/src/views/physics/quantum_mechanics/stern_gerlach/`: visitors connect up to 4 devices, see the probability at every channel, and fire particles. The page itself explains nothing; this file does.

## The pieces

| Piece | Takes in | Sends out |
|---|---|---|
| **Oven** (exactly one) | nothing | one beam of unpolarized atoms |
| **Machine** at angle θ | one beam | a + beam and a − beam |
| **Combiner** at angle θ | a + port and a − port; either may be empty | the combined beam, and two "missed" beams |
| **Counter** | one beam | nothing |

θ is the machine's axis, measured from +z toward +x, from 0° to 180°. SG_z is 0°, SG_x is 90°, and SG_θ is any other angle. They are one kind of piece; the name follows the angle. Turning a machine a further 180° only swaps its + and − outputs, so 0° to 180° covers every axis in the plane of z and x.

Rules for an experiment:
- Each output goes to at most one input, because a beam cannot be copied. Each input takes at most one beam.
- No loops.
- Every piece must be reachable from the oven.
- At most 12 machines and combiners.
- Any output left unconnected ends at its own counter. This is also how a path is blocked. So every atom ends at exactly one counter.

A broken experiment is rejected with messages that name the piece, for example "The input of SG_x (m2) receives two beams. Each input takes one beam; use a combiner to bring two together."

## The physics

In the z basis, the two states of a machine at angle θ are

- |+θ⟩ = cos(θ/2)|+z⟩ + sin(θ/2)|−z⟩
- |−θ⟩ = sin(θ/2)|+z⟩ − cos(θ/2)|−z⟩

P₊ and P₋ are the projections onto them.

**A machine does not measure.** It only splits an atom's state between two paths: an incoming amplitude ψ becomes P₊ψ on the + path and P₋ψ on the − path. The atom is measured only when a counter detects it.

This is the most important rule in the model. A simpler program might pick a random output at every machine. That gives the right answer while paths stay apart, but it is wrong as soon as two paths are brought back together: the atom would already have "chosen", and the two parts of its state could no longer add back up.

**A combiner is a machine run backwards.** With ψa on its + port and ψb on its − port:

- combined beam: P₊ψa + P₋ψb
- missed beam from the + port: P₋ψa
- missed beam from the − port: P₊ψb

A combiner brings atoms together only if their spin matches the port they entered, measured along its own axis. The rest are bent away and counted as missed.

**Why combiners can miss atoms.** The tempting alternative is to add the two incoming beams' amplitudes. That can give a probability above 1: two beams of +z atoms, each 1/2 of all atoms, would add to amplitude 2 × (1/√2) and probability 2. A real combiner (a reversed magnet) cannot do that either. It can only accept, at each port, the part of the state that the reversed magnet would have sent there.

With the rule above, P₊ψa and P₋ψb are orthogonal, so the combined beam carries exactly |P₊ψa|² + |P₋ψb|². The missed beams carry the rest, and nothing is created or lost. Visitors may connect any two beams to a combiner, and the counters always add up to exactly 1.

**The oven** sends out unpolarized atoms: an equal mixture of |+z⟩ and |−z⟩. The model carries the two through the whole experiment separately, each with weight ½, and adds their probabilities only at the end. It never adds their amplitudes together, which would describe a single polarized state (+x), not an unpolarized beam.

**Amplitudes are complex numbers** (`src/complex.ts`), although this version only produces real ones. A phase control between paths is planned.

### What the model returns

1. **Exact:** the fraction of all atoms reaching each counter.
2. **For every beam:**
   - the fraction of atoms that would be found there if a counter were placed there;
   - their spin direction α, in degrees from +z toward +x;
   - their polarization r, from 0 (unpolarized) to 1 (fully aligned).

   α is left out when r is 0 or the beam is empty. These come from the beam's spin (Bloch) vector.
3. **Simulated:** atoms sent one at a time. Each lands at one counter, drawn from the exact final fractions using a random number generator with a seed. The same seed gives the same atoms.

### The chance of + for a known spin

For a machine at θ receiving atoms with polarization r and spin direction α, the chance of the + output is

P(+) = ½[1 + r cos(θ − α)]

- For a fully aligned beam (r = 1), this is cos²((θ − α)/2).
- For an unpolarized beam (r = 0), it is ½ at every angle.

The tests check that this equation matches the model's own split at every machine atoms reach, in 1,500 random experiments. The lab's plot of P(+) and P(−) against θ uses it, with the r and α of the particles actually reaching the device.

This form assumes every spin lies in the plane of z and x, which is true here. A future phase control would add a y part, and the equation would then use only the part of the spin in the x–z plane.

## The lab: benches, channel percentages, and combining

The lab works on a **bench** (`src/bench.ts`), a simpler description than a full experiment:

- the oven (always there);
- up to 4 **devices**, each of type SG_z (0°), SG_x (90°) or SG_θ (any angle from 0° to 180°). An SG_θ keeps its type even at exactly 0° or 90°;
- **junctions**, each joining two open beams into one. Junctions do not count toward the 4.

`benchToExperiment` turns a bench into an ordinary experiment: each device becomes a machine, and each junction becomes a combiner. Open channels and lost beams end at the model's automatic counters. Nothing about the physics changes; the lab only decides the combiner's angle and ports, as follows.

### The combining rule

A visitor joins two beams without choosing an angle or ports. The junction works them out every time the bench changes:

1. Find the **last device, in the order particles meet them, that separated the two beams**: one beam came through its + channel and the other through its − channel. A beam's history includes everything that fed it, through earlier junctions too.
2. The junction is a combiner at **that device's angle**. The beam from the device's + side goes into the + port, and the other into the − port.
3. If both assignments are possible for that device, the beam chosen first is the + side.

Because the angle is looked up each time, a junction follows its device when the device's angle changes.

Combining both channels of one device therefore always restores the beam that entered it exactly: the combiner is that same device run backwards. When the beams do not match, for example when one of them passed through another device first, part of each cannot rejoin. The two missed beams are shown together as one **lost** beam.

Example ("Z → X → Z on one path → combine → Z"): X splits the +z particles into +x and −x. A further SG_z on the +x path sends half of them on as +z. Joining that +z beam with X's −x beam uses X's angle (90°). The −x beam passes completely; the +z beam passes only its +x part. Of the particles entering the junction, 5/6 leave combined and 1/6 are lost. The final SG_z then shows 90% and 10%.

### The numbers at each channel

- **A device's channel** shows the chance that a particle entering that device leaves there: the share of all particles in that channel divided by the share entering the device. So + and − always add up to 100%. If no particles can reach the device, both show "–".
- **A junction's combined beam** shows the share of the particles entering the junction that leave in it: 100% for a perfect recombination. **Lost** shows the rest.
- These numbers come from the exact calculation, never from counts. Where paths are later combined, a number along the way means the chance of finding the particle there if you looked; the model never chooses an outcome at a device.

`formatPercent` shows at most one decimal ("50%", "93.3%"). Rounding never misleads: a value that is not exactly 0 or 1 shows as "<0.1%" or ">99.9%", and differences below 1e-12 count as exact.

### Editing

`src/bench-edit.ts` holds the editing actions: add a device to an open channel, combine two open channels, change a type or angle, and remove. Each returns a new bench and never changes the old one, so the page can keep an undo history.

Removing a part closes the gap:

- **A device:** whatever was on its + channel attaches to the beam that entered it. If + had nothing on it, whatever was on − attaches instead. The other branch is removed.
- **A junction:** whatever followed it attaches to the beam from its + side; the other beam becomes open.
- **A junction left with only one beam** is removed, and whatever followed it attaches to that beam. So if both channels of a removed device led to the same junction, nothing after the junction is lost.
- Removing the last device leaves only the oven, with one open beam at 100%.

The five ready-made benches are `BENCH_EXAMPLES` in `src/bench.ts`. The older experiments in `src/examples.ts` are used by the model's tests.

## Assumptions and limits

- Path lengths match exactly, so no extra phase appears between paths.
- Machines, combiners and counters are perfect.
- Atoms do not interact with one another.
- All axes lie in the z–x plane.
- The lab's picture is a flat diagram. The outcomes are calculated, but real beams split along each machine's axis, not across the page.

## How it fits the site's model agreement

The site's shared agreement (`web/src/runners/model.ts`) is start, step, return. `SternGerlachModel` (`src/model.ts`) follows it without importing it:

1. `start({ experiment, seed })` checks the experiment and calculates it exactly.
2. `step(count)` sends that many atoms. It returns the counter each one landed at.
3. `results()` returns numbers: each counter's exact fraction and count, and each beam's fraction, polarization and direction.

### sim.json, and why the arrangement is separate

`sim.json` lists one input, the machine angle θ in degrees (0 to 180), and one output, the share of particles at each open channel (a lost beam also ends at its own counter, so it is counted the same way). That describes the quantity every machine and combiner has.

The arrangement of pieces is not a quantity with a range. It is a choice, so it cannot be a `sim.json` input. Instead it is passed to `start()` as `experiment`, plain data that can be saved as JSON:

```json
{
  "pieces": [
    { "id": "oven", "kind": "oven" },
    { "id": "m1", "kind": "machine", "angle": 0 },
    { "id": "m2", "kind": "machine", "angle": 90 }
  ],
  "connections": [
    { "from": { "piece": "oven", "port": "out" }, "to": { "piece": "m1", "port": "in" } },
    { "from": { "piece": "m1", "port": "plus" }, "to": { "piece": "m2", "port": "in" } }
  ]
}
```

Each machine's and combiner's θ lives in its piece.

The ports are:
- oven: `out`;
- machine: `in` → `plus`, `minus`;
- combiner: `plus`, `minus` → `out`, `missedPlus`, `missedMinus`;
- counter: `in`.

Counters added for free outputs are named `<piece>.<port>`, for example `m2.minus`.

The lab builds experiments from benches (see above). The experiments used by the model's tests are in `src/examples.ts`.

## Tests

Run from `web/`:

```sh
npx vitest run ../physics/quantum_mechanics/stern_gerlach
```

- `known-answers.test.ts`: every row of the known-answer table, within 1e-12. Examples:
  - one machine gives 1/2 and 1/2 at any angle;
  - "Change one path" gives 9/32, 1/32, 1/16 missed, and 1/8 at the extra SG_z's − output.
- `random-experiments.test.ts`: 1,500 random valid experiments of up to 12 pieces, with a fixed seed. It checks that:
  - fractions add up to 1;
  - the oven's two states stay orthogonal;
  - the equation matches each reachable machine's split;
  - recombining both outputs of a machine at its own angle gives back the original beam.
- `validation.test.ts`: each kind of broken experiment is rejected with a useful message.
- `bench.test.ts`: the lab's numbers, as a known-answer table. One device gives 50/50 at any angle; Z → Z gives 100/0; Z → X → θ at 60° gives exactly cos²15° and sin²15°; Z → X → combine → Z combines 100% and the last device gives 100/0; Z → X → Z on one path → combine → Z combines 5/6, loses 1/6, and the last device gives 90/10. It also covers each removal rule, the 4-device limit, and percentage formatting.

The page's own tests (in the view folder, run with the rest) build 2,000 random benches only through the editing actions, mixing in undo and redo. After every step they check that the bench is a valid experiment with at most 4 devices, every junction has a device that defines it, and the open and lost shares add up to 1 within 1e-10. A layout test checks that no labels, numbers, parts or beams overlap on 1,000 more random benches.
- `sampling.test.ts`: 100,000 simulated atoms per experiment, with fixed seeds. It checks that:
  - counts agree with the exact fractions within 5 standard deviations;
  - impossible counters stay at 0;
  - every atom is counted once.
