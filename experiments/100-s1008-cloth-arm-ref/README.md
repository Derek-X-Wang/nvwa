# S1008 native Mac arm64 reference of the wall and swatch proof

The accepted Ubuntu result stays as it is: player `eb7616f`,
[run 52001903126](https://github.com/Derek-X-Wang/nvwa/actions/runs/52001903126), strict and unchanged.
A Mac cannot repeat its bits, because `Math.pow` differs in the last digit
(`1a9e3be`, [run 52004512687](https://github.com/Derek-X-Wang/nvwa/actions/runs/52004512687);
`338ef23`, [run 52006204676](https://github.com/Derek-X-Wang/nvwa/actions/runs/52006204676)).

This folder does not call the two equal and allows no tolerance. It makes a
second, separate reference: the same frozen sources and the same physical
gates, computed natively on macOS arm64.

## What is frozen and what changes

`native.cjs` loads the frozen files by commit and edits their text in memory at
points that must each occur exactly once.

| Part | Commit | Edit |
| --- | --- | --- |
| Proof | `b577886` | returns its states; the Ubuntu returned gap is no longer compared; the label says so |
| Wall, cloth, triangle audit | the proof's own pins | none |
| Player page | `eb7616f` | none; only the source line under Details names the Mac |
| Frame packing and frame checks | `eb7616f` | none |
| Browser check | `eb7616f` | Chrome path, temporary folder, no keychain prompt, Metal drawing instead of software drawing; all limits unchanged |

## Physical acceptance and identity guard

These are two separate questions.

**Physical acceptance** uses only frozen limits: the wall run's 8 gates, the
proof's 13 gates, and all 2282 shown pairs decoded from the page (no crossing,
no cloth point inside, no self crossing, fixed top row, gap and stretch no
worse than this run recorded, within 1e-6). The returned gap has its own
physical gate in the wall run: over .02 with no contact. The sources, setup,
limits and gate results must be word for word the accepted lines. The five held
body values must still equal Ubuntu to 1e-10.

**Identity guard**: replaced only for values that asked "is this the Ubuntu
number?": the returned gap, the printed outputs, the near counts, the frame
hash. The Mac record holds every value unrounded, plus hashes of the unrounded
states, the shown frames and the page. A repeat must be exactly the same text.
The differences from Ubuntu are printed as information, never as a match.

## Rules fixed before the first run

1. First run on the standard hosted `macos-15` arm64 machine, which is free
   while the repository is public. The page must also pass the browser check
   there. A made-up scene tests page and browser before anything is computed;
   only that step may be repaired.
2. The same commit runs independently on a second fresh machine through the
   `-repeat` branch. The runs may overlap; neither sees the other.
   All `MAC` lines must be identical.
   - Repaired twice, before anything was computed. `fb27269`
     ([run 52007674817](https://github.com/Derek-X-Wang/nvwa/actions/runs/52007674817)) and `992a947`
     ([run 52007783251](https://github.com/Derek-X-Wang/nvwa/actions/runs/52007783251)) stopped at the made-up
     scene: first drawing 3.85 s in software and 3.78 s through Metal, limit 3 s.
   - `d7251cb` ([run 52007911604](https://github.com/Derek-X-Wang/nvwa/actions/runs/52007911604)) only timed four
     launches in one job: 3.57, 1.95, 2.34 and .64 s. The first Chrome start
     on a new virtual Mac is slow; every other page check passed in all four.
   - So one warm-up launch comes first. Its time is printed and not judged. The
     made-up scene and the real page both keep the 3 s limit after it. The
     Ubuntu page was also measured after an earlier launch. A page opened by a
     cold Chrome on such a machine does take more than 3 s.
3. If a gate, a frame check or the repeat fails, stop. No solver edit, no
   tolerance, no export.
4. Only text stays, in the run logs. The page and browser profile exist in the
   runner's temporary folder and are deleted. No artifact, cache or upload.
5. After both runs agree, their text becomes `mac-reference.txt`. `--private`
   refuses without it, without a slot, on another V8 family, or on any
   difference. The page contains no commit of this folder, so a later local
   build must give the exact file that was checked here.

The requested kb skill is not installed at its known paths. Reused instead: the
player's replay method, and the `macos-15` finding from the portable check.

## Result

Source `0700e2dd266eb968756b56689eb90bb35bc407a3`, two fresh machines, both pass, all 43 record lines
identical. `mac-reference.txt` is that text, SHA-256
`9a506c92e47ea9393fdf939bb907ad83d02150c9e6ebea0589b8eb4e72e71f56`.

| | [run 52008103671](https://github.com/Derek-X-Wang/nvwa/actions/runs/52008103671) | [run 52008105763](https://github.com/Derek-X-Wang/nvwa/actions/runs/52008105763) |
| --- | --- | --- |
| Physical: wall gates / proof gates | 8 of 8 / 13 of 13 | 8 of 8 / 13 of 13 |
| Physical: shown pairs checked | 2282; 0 crossings, 0 inside, 0 self | same |
| Smallest shown gap / largest stretch | .008996 / 3.56% | same |
| First drawing, network off | .94 s | .79 s |
| Warm-up launch, not judged | 2.43 s | 2.05 s |
| Play speed / pictures drawn each second | 60.0 / 10 | 59.5 / 14 |

| Identity | Value |
| --- | --- |
| Shown frames | `2bbf68b957c220083f16b747072236d35b3cdc3972d82dea8c3e87dea4cfd790` |
| Page, 24,099,439 bytes | `338fef52493ac0f6a973db3edf03defbc7c007108c6a607e0f88e8866f8ae063` |
| Returned gap | .030000664817510136, the value the owner's Mac printed earlier |

Against Ubuntu, for information: 31 of 38 printed lines are the same text. The
other 7 all belong to the cloth over the moving bodies, including one near
count of 43 instead of 42. These are two references, not one.

## Limits

- Tested: macOS 15.8.3, Apple M1 (Virtual), Node 22.24.0, V8
  12.4.254.21-node.57, Chrome 159.0.8154.59. Both machines used the same image.
- The owner's Mac has macOS 27.0.1 and Node 22.22.0, V8 12.4.254.21-node.33. It
  is the same V8 family but not the same build or system. Only its returned gap
  is known to agree. The cloth part never ran there. Its default Node 24 is
  another V8 family and is refused.
- `--private` has not been run. If the owner's Mac gives any other digit, it
  writes nothing and that is the answer.
- Checks are at computed moments only. No person has looked at the page. This is
  one synthetic square, not a garment; the shoulder garment stays FIT FAIL / HOLD.

## Next, not started

Needs an independent review and then an explicit packaging slot. Use six clean
checkouts (this folder and the five pins) and Node 22, once, network off:

```sh
S1008_PACKAGE_SLOT=granted node source/experiments/100-s1008-cloth-arm-ref/native.cjs \
  --private player proof wall cloth audit /private/owner-only/s1008-cloth-player-mac.html
```

Do not edit `native.cjs` before that: its own hash is part of the page.
