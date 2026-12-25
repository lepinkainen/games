# Horde balance

Why the numbers in `games/horde/sim.js` are what they are, and how to change them.
Values are in the code; this file quotes them only where the reasoning needs them.

## Model

Damage is both economy and defence, and the squad can aim at only one lane at a time.

- `dps = squad * damage * rate`. Gates grow the squad, crates multiply damage or rate.
- `hpScale(t) = (1 + t/tau)^power * exp((t/tail)^2)` multiplies enemy hp, crate hp and gate cost.
  - The power term keeps pace with a good player's growth. A plain exponential was tried: it was slack from 40 to 90 s, then ended runs abruptly.
  - The `exp` term outgrows any economy, so every run ends. Raise `tail` for longer runs.
- `gateScale(t) = exp(t/75)` multiplies gate values and the flat cost of a leak.
- A leak costs the larger of `bite * gateScale` and `share` of the current squad. Without `share`, leaks stop mattering once the squad is large.
- Difficulty follows time, never the player's actual dps. Otherwise it rubber-bands and good play is not rewarded.
- `RANGE` is shorter than the field, so formations are seen before they can be shot. With full range they died in a blob at the spawn line.
- Formations supply the rhythm: sizes cycle small, medium, large with a gap after each, and every sixth is led by a boss.
- Each 15 s wave has one crate and a gate on the opposite side, so there is always something to give up.

## Pacing guide

Rules of thumb used as a starting point, not measured data:

| Event | Interval |
|---|---|
| Small reward (kill, gate tick) | 0.3-1 s |
| Lane decision | 3-5 s |
| Visible power jump | 10-15 s |
| Difficulty spike | 20-30 s |

Danger ratio = `horde hp / (dps * seconds until contact)`. Let it swing between about 0.5 and 0.95; a flat ratio is dull.

## Targets

Measured with `tests/horde-tune.mjs` (41 seeds, a bot decision every 0.25 s). Current values:

| Bot | p10 / p50 / p90 |
|---|---|
| `expert` | 99 / 138 / 167 s |
| `careful` | 15 / 34 / 112 s |

- `expert` is the reference. It was accepted because on version 1 it had a median squad of 1014 at 137 s, and a real run had about 1000 at 1372 m.
- Watch `front`, the closest any enemy gets (the squad stands at y = 1.8, range ends at 10.5). A value above about 7 mid-run means that stretch is slack.
- `squad lost` should be small until the end. Both rows count only runs that survived the stretch, so late columns favour lucky runs.
- Bots measure difficulty, not fun. Play it before trusting a change.

## Tuning

```sh
node tests/horde-tune.mjs                                  # current values
node tests/horde-tune.mjs tau=20,tail=90 hp=1.2,items=1.1  # compare variants
node --test tests/horde.test.mjs                           # after editing sim.js
```

`hp` and `items` multiply the current values; other keys replace them. The script changes nothing: copy the chosen values into `sim.js`, and update the targets above.

| Complaint | Try |
|---|---|
| Start too easy or hard | `hp` |
| Ramps too fast in the middle | lower `power` or raise `tau` |
| Runs drag on or end too suddenly | `tail` |
| Upgrades too easy to get | `items` |

Small changes go a long way: moving `tail` from 75 to 85-100 with slightly lower `power` added 60-100 s to `expert` runs. If a change makes old distances incomparable, bump the `horde-best-N` key in `index.html`. The shared leaderboard keeps its old scores.

## History

| Version | Feedback | Change | `expert` p50 |
|---|---|---|---|
| 1 | "Way too easy", horde bunches at the top | First version: full range, flat leak cost | 165 s |
| 2 | "Much better", ramps a bit fast, start a touch too easy | Formations, limited range, leak share, power curve | 115 s |
| 3 | "Looks good" | hp +25%, items +10%, `power` 2.5 to 2.4, `tail` 75 to 85 | 138 s |

Feedback is on the version in the same row. Version 1 was measured with an earlier script (21 seeds, 0.2 s decisions).

## Known gap

`expert` loses almost nobody from about 50 to 110 s. If that feels flat in play, add variety (a new enemy, mixed formations) before adding hp.
