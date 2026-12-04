# How to make the Boids flock behave more like wild starlings

Review of the Schwa model in `apps/boids/model.schwa`, its WebGPU neighbour
search in `apps/boids.schwa`, and the CPU measurements in `tests/flock.schwa`
and `tests/flock.mjs`. The target is a winter roost flock of European
starlings, including both ordinary flight and escape from a falcon.

## Results for neighbour selection, banked flight and falcon escape

The previous version here is the pairwise-alignment model with 4/s damping.
Both versions use a 60 Hz flight clock. The code selects the nearest seven
visible birds within 3 m for alignment, cohesion and social alarm. It
selects the nearest body in any direction for avoidance. Repulsion has the
same range at every population. It reaches full strength at 0.38 m and
fades to zero at 1.35 m. The finite force permits closer approaches. The
GPU hash table has one chain link per living bird, so a crowded cell or a
hash collision no longer discards birds beyond slot 32. Both paths break
distance ties by bird ID. [Field geometry][r1] · [Social range][r12]

In a 64-bird dense-cell and hash-collision fixture, running the grid
kernels sequentially on the CPU in reverse insertion order reproduced
all 1,024 state values of the independent all-pairs search after a tick.
The browser suite also checks the actual WGSL dispatch on this fixture.
The sandbox blocked the local browser server during this run.

Bank now produces lateral acceleration. Lift acts along the banked body
axis, weight acts downward, and a height-dependent pitch target prevents
a sustained vertical climb. The old speed-restoring law is retained. I
calibrated roll response, spin and cohesion on 512 birds before testing
other flock sizes. The selected roll response time is 0.04 s with an
8 rad/s rate limit, a 500/s² ceiling on pairwise gain, 10/s spin damping
and 1.1 N cohesion. The lateral controller anticipates the roll lag from
the current change in spin. A 10 m/s test at ±30° bank measured a 17.66 m
radius and held altitude, consistent with $R=v^2/(g\tan\phi)$. These
gains describe the app. [StarDisplay flight mechanics][r14]

| Calm measurement, 512 birds after 60 s | Previous | Current |
|---|---:|---:|
| Birds in largest connected component | 396 | 289 |
| Mean nearest-neighbour distance in that component | 0.945 m | 0.958 m |
| Nearest distance p05/p50/p95 (m) | .69/.89/1.42 | .83/.93/1.15 |
| Speed SD in component | 1.07 m/s | 0.93 m/s |
| Absolute vertical fraction of component velocity | 0.037 | 0.061 |

With only social selection and spacing changed, the main component had
494 birds and mean spacing 0.972 m. The complete model produces smaller
groups in this snapshot. The outer and inner quarters of the final
component had mean spacing 0.953 and 0.941 m. Depth here uses 96 support
planes around the convex envelope, so deep concavities may be missed.
The snapshot shows little evidence for denser packing at the edge.

Four separate 15-second trials crossed 128 and 384 birds with initial
distances scaled by 0.8 or 1.2. Mean nearest spacing across the entire
population was 0.96–0.99 m. Birds retained 76–81% of their previous
social partners over the final second. Run `tests/flock.mjs` with
`--say` for the measurements from each trial.

| Followers matching the turn (%) | +40° old → new | −40° old → new |
|---|---:|---:|
| 256 birds | 24.7 → 40.3 | 23.9 → 15.6 |
| 512 birds | 3.6 → 3.7 | 7.1 → 5.7 |
| 768 birds | 10.5 → 5.2 | 5.7 → 6.5 |

Each pair started from the same previous-model state, with five leaders
at one tip. Neither model yielded a flock-wide wave-speed fit. In the
512-bird 4° trial, neither produced a 12° follower response.

A close, visible approach or a visible neighbour's bank can start an
escape. A directly threatened bird chooses a signed level or diving
turn from the bearing, closing speed, local exposure and an individual
draw. It keeps the choice through a refractory period. The following
192-bird passes and their unforced replays share the same initial flock.
Heights are relative to the matched bird half a second after onset.

| Attack | Level / diving turns | Mean height, level / diving |
|---|---:|---:|
| Rear | 150 / 42 | −0.39 / −0.80 m |
| Flank | 125 / 67 | −0.41 / −0.84 m |
| Above | 66 / 126 | −0.43 / −0.89 m |

Movie S2C documents both manoeuvres in one encounter. The table gives
simulation outcomes on three passes. The choice probabilities have
not been fitted to field frequencies. [Movie descriptions][r15]

For the overhead pass, I rasterized the app's bird vertex and pixel
functions on the CPU from a tracking side camera. Holding position,
velocity and wingbeat fixed, substituting the unforced banks reduced
darkening: the attacked poses covered 44% more total image area at
0.68 s than the same birds with their unforced banks. Separately, the
largest sampled change in mean 3D nearest-neighbour spacing between
the two flights was 0.22 m. This measures optical contrast and physical
spacing independently. The 10.63 m/s alarm result in the README times
onset in bird state. A speed for the optical front remains unmeasured.

## Earlier results for the turn experiment and pairwise alignment

Five adjacent birds at one tip initiate a 40° turn. Each follower's
acceleration is compared with its own unforced flight from identical
initial conditions. A match requires a signed heading change of at least
2° and vector correlation of at least 0.5 with the initiators' pulse.
The table gives the percentage of followers that matched for the same
512 initial birds, 6 seconds into flight. The two signs use opposite tips.

| Alignment | Spin damping | +40° | −40° |
|---|---:|---:|---:|
| Original | 1/s | 3.3% | 1.3% |
| Pairwise | 1/s | 0.4% | 0.2% |
| Original | 4/s | 5.5% | 5.9% |
| Pairwise | 4/s | 8.3% | 4.6% |

Increasing damping improved the response for both alignment rules at both
tips. With the higher damping, pairwise alignment helped at one tip and
reduced the response at the other. With 256 and 768 birds held out during
tuning, the two changes together improved the response at three of four
tips and tied at the fourth. None of the six final strong-turn trials
qualified for a flock-wide propagation speed. For the 512-bird case, a
4° input caused 0.7% of followers to exceed 12°, down from 7.2%. Neither
model showed a response in the unforced sham.

The experiment reports a speed only when at least half the followers
match, delays increase with distance from the tip (correlation ≥ 0.5),
and the first 60% of matches have at least four distinct delays with
a linear rank-distance fit (R² ≥ 0.7). These are acceptance criteria for
the simulation. A synthetic 25 m/s front checks the estimator independently.

The app uses a 60 Hz physics step. The tests exercise 30, 60 and 120 Hz
render schedules. The root README gives the command for reproducing the
paired comparison and the updated ordinary-flight measurements.

## Baseline before the turn experiment and alignment changes

I rebuilt the CPU test from source. Its WebAssembly binary was byte-identical
to the existing build. This review records the baseline. The updated
measurements are in the root README. The following measurements use the
repository’s deterministic initialization, 512 birds and a step of 1/60 s. The
snapshot after 60 seconds describes the largest component, defined by the test
as birds connected by gaps under 3 m.

| Measurement | Baseline |
|---|---:|
| Birds in largest component | 375 of 512 |
| Mean nearest-neighbour spacing | 1.090 m |
| Mean individual speed and within-component SD | 11.138 and 0.976 m/s |
| Polarization, the length of the mean unit heading | 0.971 |
| Neighbours within adaptive radius / visible to alignment | 6.429 / 6.256 |
| Width/thickness and length/thickness | 2.554 and 5.140 |
| Forced turn / induced roll propagation | 5.004 / 7.691 m/s |

- The calm snapshot excludes the other 137. Component sizes should accompany
  all summary statistics.
- Within the reported 0.68–1.51 m range of field **flock means**.
- The 2022 study gives about 12 m/s with typical fluctuations of 2 m/s.
  Event-specific distributions are better targets than one universal SD.
- The flock is strongly ordered.
- The middle 80% of visible counts span 4–8. Of the 375 birds, 68 reached the
  3 m ceiling.
- These use covariance-axis spreads. The field values 2.8 and 5.6 were
  obtained from geometric extents.
- Two different phenomena, measured by two different tests. The latter tracks
  a simulated roll flag.

Sources for the field comparisons are [Ballerini et al., structure and
geometry][r1], [Cavagna et al., speed distributions][r2], and [Hemelrijk et
al., optical waves][r3].

## 1. Correct the turn experiment before tuning the birds

The current fixture (`tests/flock.mjs`, lines 194–266) forces 74 of 512 birds
to hold one heading for three seconds. It counts any bird whose absolute
heading changes by more than 12° in either direction. With the forcing removed
and every other condition held fixed, **72.5%** still qualify. When only the
direction of the commanded turn counts, the unforced fraction falls to
**17.8%**. In the forced run all birds cross the signed threshold, yet the
estimated wave speed is still only 4.918 m/s. This experiment does establish a
response to forcing. Its participation statistic also responds strongly to
ordinary motion.

The early Attanasi manuscript gives **10–20 m/s**. The published paper reports
**20–40 m/s** in the flock’s frame, with little loss of peak radial
acceleration from first to last responders. The authors cross-correlated the
radial-acceleration traces, ranked birds by turning delay, and fitted the
early/intermediate slope of $x(t)=[r(t)/\rho]^{1/3}$, where $r(t)$ is the
number of birds reached and $\rho$ is flock density. The app fits median
absolute-heading threshold times in strips measured from a whole edge. Treat
the two estimates separately until the same event analysis is available for
both. [Early manuscript][r4] · [Published paper][r5] · [Author manuscript,
Fig. 2 and Methods][r6]

**Proposed fixture.** Save the same equilibrated state for a forced and an
unforced run. Apply a finite, smooth pulse to one bird or a small adjacent
group near a lateral tip. Measure signed response, radial-acceleration lag,
propagation distance, and peak amplitude by responder rank. Repeat across
disturbance strengths, flock sizes and initial conditions. Reject a wave fit
with inadequate coverage or no coherent lag ordering. For spontaneous turns,
replace the five-second world-grid lottery with a local, persistent heading
bias whose effect can build up in adjacent edge birds. Tracked turns often
began with persistent deviations near a lateral tip. Neighbouring birds then
took similar-radius paths about different centres. Those are independent
checks on what the manoeuvre should look like. [Attanasi et al., turn
initiation and geometry][r7]

## 2. Put the nonlinear alignment torque inside the neighbour loop

In `meet` and `advance` (model lines 271 and 373–401), the code computes a
mean heading difference $\bar d$ and applies a single gain
$\min(2000,40[1+5000|\bar d|^2])$. The cited Cavagna preprint, now published
in Physical Review Letters, applies the nonlinear weight **pair by pair**. The
reported simulation used $J=20$ and $J_4=10^5$, so the ratio 5000 is real.
Differentiating the quartic energy gives a **force coefficient** $2J_4$, and
the coefficients describe a simulation with its own inertia, damping and time
units. [Paper][r8] · [Equations and simulation parameters][r9]

With unit headings, define $d_{ij}=e_j-e_i$. A practical angular-acceleration
update is

$$
\dot\omega_i=e_i\times\frac{1}{k_i}\sum_{j\in N_i}(a+b|d_{ij}|^2)d_{ij}
-\gamma\omega_i.
$$

Here $a,b$ absorb the choice to average by the number of neighbours and the
conversion to simulation seconds. For a literal relative weighting of the
cited Hamiltonian, $b/a=2J_4/J$. Fit both gains and damping against the new
fixtures. For one dissenting neighbour among seven neighbours in total, cubing
a mean difference weakens the nonlinear contribution by a further factor of 49
compared with averaging pairwise cubics at equal coefficients, before any
caps. This is precisely the signal needed at the start of a local turn.

Keep spin. Reynolds supplies the attraction, separation and alignment
framework, and the 2015 inertial-spin model supplies a dynamical variable for
turning. [Reynolds, original model][r10] · [Cavagna et al., inertial
spin][r11]

Verify that small unforced fluctuations damp while a sizeable localized
perturbation can travel with little attenuation. Compare calm spectra and
triggered responses separately. Record how often torque, spin and acceleration
caps engage. The paper tested both regimes, and the current wave-speed test
constrains only a forced manoeuvre. [Cavagna et al., nonlinear response][r8]

## 3. Untangle a bird’s physical space from its social neighbourhood

The two Ballerini papers establish different quantities. One infers an
**effective interaction range averaging six to seven neighbours** from spatial
anisotropy. The other finds no significant density–population relationship in
its ten flocks, and finds greater packing near the border. It estimates a
hard-sphere radius near 0.19 m, corresponding to a **centre-to-centre
exclusion scale near 0.38 m**. The app’s `hard=0.2` is the distance of maximum
soft repulsion and cannot itself enforce a minimum separation. Its `room-of`
increases avoidance distance from 1.2 to 2.4 m with a count in nearby cells.
That count measures a local crowd, while the comment describes the population
of an entire flock. Pearce et al. propose visual projection as a control
mechanism. Their rule senses angular patches of sky and flock. A count of
nearby birds measures a different quantity. [Topological range][r12] ·
[Packing and density][r1] · [Visual projection][r13]

**Proposed comparison.** Start with a size-independent repulsion curve.
Measure the full nearest-neighbour distribution, rare close approaches and
spacing versus distance from the flock boundary. On the same trajectories
compare the adaptive-radius rule with a reference that selects the nearest
seven visible birds within a finite perception limit. Test the predicted
anisotropy by neighbour rank against field measurements. Preserve
all-direction close collision detection. Keep an isolated bird from aligning
with a distant flock across open sky. On the GPU, expand the grid search only
as far as needed and count truncated hash buckets. Exact cell-coordinate
checks reject hash collisions after insertion, but the 32 slots in a shared
bucket can already have filled. Compare against a CPU reference that uses the
same crowd definition as the GPU. Use angular sky occupancy as a separate
experiment if spacing and edge packing leave systematic errors.

StarDisplay versions differ in their neighbourhood and force definitions. For
example, the original study gives 10 m/s, 80 g, a 50 ms reaction interval and
a 100 m maximum perception radius as model settings. The later StarEscape
table explicitly uses one neighbour for avoidance and seven for alignment and
cohesion. The Boids 3 m limit, 36° rear cone and per-frame response deserve
their own sensitivity tests. The 2015 agitation paper’s main text was
available for this review, but its separate equation supplement could not be
verified line by line. [Original StarDisplay][r14] · [2015 StarDisplay][r3] ·
[StarEscape paper, Supplementary Information, Table S1][r15]

## 4. Let bank steer the bird, and keep the speed-restoring law

At model lines 334 and 401–419, spin and transverse social force turn the
velocity. The resulting acceleration then sets the desired bank. Physical bank
affects the vertical lift term, while the extra alarm roll rotates only the
drawn bird. In StarDisplay, lift tilts with the body and directly contributes
centripetal acceleration. This difference matters most during the sharp turns
and dives that distinguish a murmuration visually. [Hildenbrandt et al.,
flight dynamics][r14]

Use the social model to request a lateral acceleration, then realize it once
through banked lift. With the app’s level-right and upright axes, the lift
direction is $\cos\phi\,e_{up}+\sin\phi\,e_{right}$, and weight acts
vertically downward in world coordinates. Integrate the resulting acceleration
with limited roll rate and available lift. In a coordinated, constant-altitude
turn, $a_{lat}=g\tan\phi$ and $R=s^2/(g\tan\phi)$. At 10 m/s and 30° bank this
gives a radius of about 17.7 m. If lift stays at its level-cruise magnitude
during roll-in, allow height loss. Remove the duplicate lateral steering and
gravitational terms when changing how acceleration is integrated.

With $u=s/s_0$, the current longitudinal term $u(1-u^2)^3$ has the correct
sign and shape for the negative derivative of Cavagna’s
$V\propto(s^2-s_0^2)^4$. Keep that term. Speed matching, thrust, drag, hard
speed limits and noise determine its observed effect. Count clamp hits and
compare the spatial correlation of speed fluctuations across flock sizes.
Independently measure how quickly birds exchange neighbours and how their
displacement varies with direction in the flock frame. Field tracking found
anisotropic superdiffusion. Those data can constrain the gust and jitter
strengths. [Marginal speed control, Eq. 11][r2] · [Field correlations][r16] ·
[Social speed coupling][r17] · [Within-flock diffusion][r18]

## 5. Give attacked birds more than one physical escape response

The app chooses the nearest falcon, flees sideways from its flight line inside
16 m and passes fear to neighbours inside the adaptive radius. Roll copying
uses the `in` flag, so a neighbour behind the blind cone can trigger an
ostensibly visual response. The 50 m alert and 16 m flee distances should be
labelled as app parameters. Papadopoulou’s 2022 study concerns pigeons. The
2024 starling preprint appeared in 2026 with field footage, a model, a data
release and annotated companion movies. The footage shows individual level and
diving turns during the same encounter. Wild-peregrine observations also found
more flash expansions after fast attacks and attacks from above. [Pigeon
study][r19] · [Starling study][r15] · [Study data][r20] · [Annotated
movies][r21] · [Wild attacks][r22]

Give each bird an alert state and a choice of a banked level turn or a diving
turn. Use relative bearing and closing motion, local exposure, and a visible
neighbour’s reaction as candidate cues. Allow individual responses to differ
during one attack and include recovery time. Keep the side-roll as a candidate
explanation for dark bands. Measure the band in rendered, side-view footage as
well as in bird state, then measure local density separately. The empirical
study measured an optical front. The 2015 model showed how orientation alone
could generate one. Vary the predator pass across rear, flank and overhead
scenarios and compare the frequency of splits, turns and flash expansions.
[Observed waves][r23] · [Orientation mechanism][r3] · [Hunting sequences][r24]

## Calibration order

1. Fix the measurement definitions. Include matched controls and use one
   simulation clock. The GPU currently clamps integration to 1/30 s and drives
   gusts and initiators with wall time. Below 30 frames/s those clocks
   diverge. Compare controlled runs at 30, 60 and 120 rendered frames/s.
2. Compare the existing and pairwise torques with identical neighbours and
   seeds. Then compare neighbourhood rules using the selected torque. Sweep
   flock density independently of population. Report uncertainty across
   initial conditions and hold out combinations of density, size and turn
   strength.
3. Add banked flight and evaluate turn radius, peak acceleration, attenuation
   and height loss. Compare calm correlations and neighbour exchange with
   gusts, the moving altitude target and artificial initiators switched off
   individually.
4. Fit escape behaviour last using withheld attack footage. For a GPU check,
   compare sampled neighbour identities and short one-step state updates
   against the CPU before interpreting large-flock differences. The current
   CPU test uses a centred 9 m cube for crowd while the app uses 27 grid cells
   and a bounded hash list. This review measured only the CPU trajectory.

For shape, implement the field study’s geometric extents alongside the current
covariance measures. For climb, compare the absolute vertical component of the
normalized **flock velocity** with the reported 0.13. Averaging each bird’s
absolute vertical component also counts climbs and dives that cancel in the
flock’s motion. These changes make the test output directly interpretable as
measurements of real behaviour.

[r1]: https://doi.org/10.1016/j.anbehav.2008.02.004
[r2]: https://doi.org/10.1038/s41467-022-29883-4
[r3]: https://doi.org/10.1007/s00265-015-1891-3
[r4]: https://arxiv.org/abs/1303.7097
[r5]: https://doi.org/10.1038/nphys3035
[r6]: https://pmc.ncbi.nlm.nih.gov/articles/PMC4173114/
[r7]: https://doi.org/10.1098/rsif.2015.0319
[r8]: https://doi.org/10.1103/sppm-qsnb
[r9]: https://arxiv.org/html/2505.19665v2
[r10]: https://www.cs.toronto.edu/~dt/siggraph97-course/cwr87/
[r11]: https://doi.org/10.1007/s10955-014-1119-3
[r12]: https://doi.org/10.1073/pnas.0711437105
[r13]: https://doi.org/10.1073/pnas.1402202111
[r14]: https://doi.org/10.1093/beheco/arq149
[r15]: https://doi.org/10.1038/s42003-026-10173-4
[r16]: https://doi.org/10.1073/pnas.1005766107
[r17]: https://doi.org/10.1073/pnas.1324045111
[r18]: https://doi.org/10.1098/rspb.2012.2484
[r19]: https://doi.org/10.1371/journal.pcbi.1009772
[r20]: https://zenodo.org/records/19628928
[r21]: https://doi.org/10.6084/m9.figshare.27606744
[r22]: https://doi.org/10.1007/s00265-018-2609-0
[r23]: https://www.sciencedirect.com/science/article/pii/S0003347211002867
[r24]: https://doi.org/10.1111/j.1600-048X.2010.04974.x
