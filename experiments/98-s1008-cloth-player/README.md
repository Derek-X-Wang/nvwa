# S1008 offline cloth and body player

One local page that plays the accepted swatch proof side by side: bodies moving
on the left, bodies still on the right, same camera and same time. It changes
no wall, cloth or contact value and adds no cloth case. It is one-way (bodies
push cloth), one synthetic square held by its fixed top row, not a garment.
The shoulder garment stays FIT FAIL / HOLD.

## Fixed inputs

| Part | Commit |
| --- | --- |
| Accepted proof, [run 51999424977](https://github.com/Derek-X-Wang/nvwa/actions/runs/51999424977) | `b577886d149ed8c20d54553e659b51af5bf28df8` |
| Its written result | `22d5d0d660f1f41e599edf52375941ba632932f7` |
| Wall bodies, cloth step, triangle audit | the proof's own three pins, unchanged |

`accepted.txt` holds the 38 result lines of that run, without commit, Node
version and duration.

## How the frames are made

The proof kept no states, so `build.cjs` runs its exact `check.cjs` again. The
only change is that it returns the states it already recorded instead of
exiting. All 38 lines must match the accepted text exactly. The page then holds
every state at 1/60 s for 19 s (1141 frames) of the moving bodies and of both
cloths, starting after the original 6 s settle. Values are rounded to 32-bit.

There is no interpolation: the page shows whole stored frames only and skips
frames on a slow screen. Shapes are not smoothed. Only the light is softened
over the coarse faces, and the cloth is drawn slightly see-through.

## Checks, fixed before the first run

1. A small made-up scene passes the browser check first.
2. The 38 lines match and all 13 original gates pass.
3. The frames decoded back out of the finished page equal the recorded ones,
   and all 2282 shown pairs have no crossing, no cloth point inside a body, a
   fixed top row, and gap and stretch no worse than recorded (within 1e-6).
4. Chrome on the hosted runner opens the page as a local file with the network
   off: first drawing under 3 s, both panes framed and equal at the start,
   scrub, play at real speed, pause, replay, both views, Details, a narrow
   screen and reload. Every pane must draw the exact stored frame. The page
   makes no other request.

The page and browser profile exist only in the runner's memory and are deleted.
There is no artifact, cache, upload, credential or image; the log holds text
only. These checks are at sampled moments and are not a person's judgement.

Prior work reused: exact replay and local file check from the s992 player, WebGL
look and pixel evidence from the s986 wall slider. The requested kb skill was
not at its known paths, so the task went ahead without it, as allowed.

## Result

Source `eb7616fc04dc150eedcfbc65f507f0df4a11149d`,
[run 52001903126](https://github.com/Derek-X-Wang/nvwa/actions/runs/52001903126): all checks pass.
The first run, `0d0994338e2eef42d844fa86463c18e1dfeed065`,
[run 52001060822](https://github.com/Derek-X-Wang/nvwa/actions/runs/52001060822), passed too. The second
only turns the side view text map back on in the log; the page is the same and
both runs made identical frames.

| Check | Result |
| --- | --- |
| Accepted lines repeated | 38 of 38 identical, 13 of 13 gates |
| Shown pairs checked again | 2282; 0 crossings, 0 points inside, top row fixed |
| Smallest shown gap / largest stretch | .008996 / 3.56%, same as recorded |
| Largest rounding of a stored value | .00000012 |
| First drawing, network off | .62 s, both panes identical at the start |
| Play speed | 59.9 frames per second of time; the runner drew 31 of them |
| Other requests / page errors | 0 / 0 |
| Page size | 24.1 MB, one file |
| SHA-256 of the frames | `3fb9674c045810a0eeed945a583b79de29167388a106be2623af4cf1b4d7d41b` |
| SHA-256 of the page | `2604e88533d7d5b97e1e6a50a6bdf368d5cc8827c52bf6f40e7e7dabce4962c0` |

Not shown by this: how it looks to a person, playback on a Mac or in Safari,
and anything between two computed moments.

## Private Mac package, not started

Needs an explicit packaging slot. No page exists yet: the hosted copy was
deleted, so the Mac has to compute the same frames again. The hosted step took
6 to 8 minutes; the Mac was not timed.

1. Make a new owner-only folder outside every checkout, and in a temporary
   folder five clean detached checkouts: this player at the source above, and
   the proof, wall, cloth and audit pins. No install, server or network use
   after the checkouts.
2. With Node 22, run once:

   ```sh
   S1008_PACKAGE_SLOT=granted node player/experiments/98-s1008-cloth-player/build.cjs \
     --private proof wall cloth audit /private/owner-only/s1008-cloth-player.html
   ```

   It refuses a dirty or wrong source, an existing output, any accepted line
   that differs and any failed frame check. It writes one new file, mode 600.
3. Compare the printed frame fingerprint with the one above. If it differs, the
   Mac rounded differently; the 38 lines and frame checks still had to pass.
   Say so with the file. If the build refuses, stop and report; do not loosen it.
4. Open the file from disk with the network off. Check first drawing, play,
   pause, scrub, both views and Details, then hand it to the owner to judge.
5. Remove the temporary checkouts. The approved wall demo stays the shown one.
