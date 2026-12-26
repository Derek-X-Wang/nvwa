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
