# S1008 wall bodies against one hanging swatch

A small interface proof: can the verified wall-body surfaces act as moving
collision geometry for the existing cloth step? It is not a garment, a fit
result or a release. The shoulder garment stays FIT FAIL / HOLD. No wall
shape, growth, shear or cloth material value is tuned here.

## Fixed inputs

| Part | Commit | Use |
| --- | --- | --- |
| Wall bodies, balanced growth, upper shear 7 | `4bbd5769fa4b6223fe72588575b2453b1732f18b`, [run 51988109033](https://github.com/Derek-X-Wang/nvwa/actions/runs/51988109033), report `bad7a36c532647d7892a1be485002d680263ab15` | Replayed with all its own gates, compared with the recorded values, surfaces recorded |
| Hanging square cloth, Cotton preset | `49cb68572cadce25e15f17f3c31306a0f33c85d4` | `Cloth.step()` unmodified |
| Triangle pair and self audit | `6ea5ba96c9600b7af8ddc610040915a1d09c6411` | Independent crossing check, unmodified |

The wall input is numerically accepted only; its kink and flattening are
partial. The older `5093c044706b912992eeed5566264223441fa540` is a fallback
for an exact schema blocker only.

## Interface

- Every surface point of both bodies is added to the cloth arrays with zero
  inverse mass, and every body face to the cloth face list. The cloth's own
  triangle contact (clearance .009) then handles cloth against body.
- The existing `traceStep` hook sets the next body position after prediction,
  so contact sees both the old and the new body position. The same hook keeps
  cloth points at least .009 in front of the wall.
- Bodies run at 1/60 s, cloth at 1/120 s. The halfway body position is linear.
- Bodies drive cloth only. The bodies are solved first and recorded. After
  every cloth step each body point must still be exactly its recorded value.
- There is no friction, tether, spring or attachment between cloth and body.

## Support

The only support is the fixture's existing fixed top row: 21 points on a
straight line at height 1.95, .10 in front of the wall, above the raised upper
body. The hem and both sides are free. The flat 2.4 square starts unstrained,
tilted 30 degrees away from the wall, clear of both bodies. It then falls onto
the still bodies for 6 s before they move.

## Arms

`moving`: recorded 5 s growth to 3x, 3 s hold, 5 s release, 6 s settle.
`static`: the same bodies stay at their first frame. `off`: the bodies move
but have no contact with the cloth. All else is equal, and `moving` and
`static` must be bit-identical when the bodies start to move.

At the end of the hold, a copy of the cloth has the bodies moved far away. It
must then match a copy with no colliders bit for bit and fall toward the wall.

## Gates, in order, fixed before the first run

1. complete: all 3001 cloth states of each arm are finite and checked.
2. oneWay: the recorded body frames are unchanged.
3. matchedStart: clear start, identical state in both contact arms.
4. actualContact: in every state of the last .5 s of the hold, cloth is within
   .012 of both the upper and the lower body, and the contact push is outward.
5. bodyCrossing, wallCrossing, selfCrossing: zero crossing pairs, zero cloth
   points inside a body and nothing behind the wall, in both contact arms.
6. noColliderControl: without contact, the cloth does cross both bodies.
7. noAdhesion: the detached copy above.
8. stretch: every edge at most 1.35 times rest (existing garment limit).
9. response: at hold end the largest move from `static` is at least .10 and
   the hem moves out by at least .05.
10. hold: over the last .5 s, largest drift .01, mean speed under .16 and
    center drift under .05 (the last two are existing limits).
11. return: at the end, every point is within .05 of `static`.

Checks are at the end of each cloth step. They do not prove anything between
steps or how it looks to a person. The job is text only on a free standard
hosted runner; no asset, image or artifact is made. Nothing was run on the Mac.
The requested kb skill was not at the known paths, so the task went ahead
without it, as allowed.

## Result

Source `b577886d149ed8c20d54553e659b51af5bf28df8`,
[run 51999424977](https://github.com/Derek-X-Wang/nvwa/actions/runs/51999424977), 5m37s, first and only run.
All gates pass. There is no failing gate. The upper-shear-7 wall input
replayed to within 1e-10 of its record, so the older fallback was not used.

| Measure | Bodies moving | Bodies still | No collider |
| --- | ---: | ---: | ---: |
| Cloth faces near lower / upper, hold end | 101 / 50 | 7 / 44 | crosses both |
| Peak crossing pairs, lower / upper | 0 / 0 | 0 / 0 | 79 / 138 |
| Peak cloth points inside, lower / upper | 0 / 0 | 0 / 0 | 171 / 106 |
| Smallest sampled gap to a body | .0090 | .0090 | |
| Self crossings / points behind wall | 0 / 0 | 0 / 0 | 0 / 0 |
| Largest edge stretch / compression, whole run | 3.56% / 1.90% | 2.94% / .92% | 1.46% / .53% |
| Hem distance from wall, hold end | .988 | .517 | .100 |

- Response at hold end against still bodies: largest point move .555, mean
  .217. The hem moves out .471 and up .165.
- Hold, last .5 s: largest drift .0047, center drift .00010, highest mean
  speed .0015. The fastest single point still reaches .101 units/s, so a
  small local chatter remains.
- Return: within .05 of still bodies from the end of the release. At the end
  the largest difference is .0170 and the mean .0010. The largest difference
  stays at .017 from 1 s after the release on, so it is a small local offset
  that did not settle out, not a slow recovery. Its cause was not examined.
- No adhesion: with the bodies removed, the cloth equals the no-collider copy
  bit for bit for .5 s and falls .107 toward the wall.

Not exercised: the cloth never came within .025 of itself, and in the contact
arms it never reached the wall clearance. Those zeros show no violation here;
they do not test folding or wall contact. Friction, finer cloth, sleeves or
sewn shapes, and contact between steps are also untested.

## Offline plan, not started

1. Needs an explicit slot. Freeze this source and run; no solver change.
2. Record body and cloth points every 1/60 s for `moving` and `static`, with a
   hash per frame, and check them against the values above.
3. Make one local page that only plays those frames, side by side, from the
   side and at 45 degrees. It does not solve anything or use the network.
4. A person then judges it. The approved wall demo stays the shown version.
