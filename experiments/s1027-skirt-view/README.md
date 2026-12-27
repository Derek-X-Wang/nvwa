# S1027 rough reference skirt view

One offline page made from the exact states of the frozen skirt trial
`0611e39cd5aa01df1e9a2dc9f96f7f6ceddb1891` / run
[52031699068](https://github.com/Derek-X-Wang/nvwa/actions/runs/52031699068).
No new physics, setting, shape or fit. The page is built in memory, checked and
deleted. It is not delivered until an independent numerical review and this
check have both passed.

- The trial files are unchanged (blob identities are checked) and run whole. All
  28 printed receipts in `accepted.txt` must match exactly; only elapsed time is
  ignored. The first difference stops the job.
- 51 computed states, one each 0.1 s, are shown as they are: the shared settled
  start, 3 s of growth and 2 s of hold. No in-between frames or exaggeration.
- The page is the accepted swatch player (`73eb2c7`) with new words, dots on the
  36 held waist points and a pixel readout. Same camera on both sides, 45° and
  side, plus its side outline overlay.
- Displayed Float32 coordinates repeat the crossing, self crossing and stretch
  checks in all 102 pairs and the inside check at 0, 3 and 5 s.
- The page reads back every position buffer. In addition, at 0, 1.2, 2.4, 3.6
  and 5 s, in both views and both panes, a separate ray cast predicts whether
  background, body or skirt is in front at a lattice of pixels. Pixels within
  0.7 px of a boundary or 6 px of a dot are skipped; no mismatch is allowed.

## Receipt: page checked, not delivered

Source `f77ece55f900e28506b150738fcd56ea666f1304`, run
[52032463417](https://github.com/Derek-X-Wang/nvwa/actions/runs/52032463417),
first and only run, 131 s. No artifact, export, upload or saved page.

- All 28 trial receipts matched. Display rounding is at most 0.00003 mm.
- All 102 displayed pairs: 0 crossings, 0 self crossings, 0 points inside in 6
  checks, smallest gap 2.25 mm. The still waistband never moved; the other moved
  2.99-13.41 mm. The 15.21 mm peak is three rings below the waist.
- Chrome 158 drew all 51 states with 204 exact buffer readbacks, no other request
  and no page error. Five seconds played in 5.01 s with 50 frame changes.
- Pixel prediction over 20 sets: 45,516 background, 3,327 body and 5,510 skirt
  pixels, **0 mismatches**. Waist dots were visible in every set.
- At the start both sides were pixel-identical in both views. At 5 s the side
  outlines differed by 1,434 body and 1,162 skirt pixels. The scale is 379.4
  pixels per metre, so the peak change is under 6 pixels: small and not enlarged.

| Identity | SHA-256 |
| --- | --- |
| Float64 states | `b94c3d47a21de733294d355e5d59ae1b526c0548b48e3ca99b8728584ca2ba9c` |
| Displayed coordinates | `c75a32fa091fffeb75d9abcd931640caf2f7dad9aaab840ace8320d2f4936161` |
| Complete page, 12,539,775 bytes | `9224f8c79d5ee0bf4e9c6d2f0468f84b58ab799c3ff5774a4e8d08b88ea98393` |

Nobody has looked at the page. Pixel checks prove it draws the computed states,
not that the skirt looks good. Hosted Linux with software rendering only.

## Correction after the independent visual audit

**The runs above did not do what this file promised.** The inside check was
promised at 0, 3 and 5 s, but the code ran it at frames 0, 36 and 50: 0, 3.6 and
5 s. The end of growth, frame 30 at 3 s, was never given a full inside check on
displayed coordinates. This applies to runs 52032463417, 52033240496 and
52033812964. Their receipts stay as printed; "0 points inside in 6 checks" there
means 0, 3.6 and 5 s. The crossing, self-crossing, gap and stretch checks covered
all 51 states and are not affected.

The code now checks frames 0, 30 and 50 for both bodies, refuses any other set
and prints the frame numbers. Physics, states and other limits are unchanged.

The page also said the waistband points move "outward". Only distance was
measured, not direction, so it now says waistband point movement of 3.0-13.4 mm.
This changes the complete page SHA-256; the displayed coordinates must not change.

### Corrected receipt

Source `24b196d27a4fad5c703a77a2b353511dd1274fc1`, run
[52034659340](https://github.com/Derek-X-Wang/nvwa/actions/runs/52034659340), one
Linux run, first attempt, 109 s.

- Inside check at frames 0, 30 and 50 for both bodies: **0 points inside**.
- 28 trial receipts, the 51 Float64 states, all 102 display checks, displayed
  coordinates and face indices: identical to before.
- Chrome drew all 51 states: 204 exact buffer readbacks, 0 pixel mismatches over
  20 sets, no other request, no page error.
- Corrected page: 12,539,812 bytes, SHA-256
  `d1d6832c971749e9f616fcfe93d736a2249bf8397d7287bff7c84d8b7ae33a13`. It replaces
  `9224f8c7...a98393`, which must not be delivered.

**Which limits this skirt passed.** Its own preregistered ones, listed in the
[trial README](../s1027-skirt-reference/README.md): response of at least 3.0 mm
maximum, 0.5 mm RMS and 2.25 mm forward. It would not meet the older S1008 wall
swatch limits: 25 mm maximum (here 15.21 mm) and 12.5 mm mean forward hem (here
even the largest forward change is 11.19 mm).

## Local Mac entry: written, rehearsed on hosted runners only

**Impact of the correction.** The rehearsals below are exact for the earlier page
at `62f52e2`, including its 0, 3.6 and 5 s inside check. The entry now names the
corrected source, page hash and size, and expects the inside frame numbers;
nothing else in it changed. This updated entry has not been run on any host. The
hosted arm64 Mac matched the same states and displayed coordinates, but has not
run the frame 30 inside check or built the corrected page. The local run does
both and stops with no page on any difference.

`local.cjs` rebuilds the same page with an explicit mode. It never pretends to be
CI, sets no Mac baseline and allows no tolerance. It loads the exact `24b196d`
view and changes only the host identity lines and the audit worker entry. The
host, checkout and private-file guards are the V15 launcher's own (`fc2ccb0`).

Before any file exists, all of these must match the hosted run: 28 trial
receipts, including the settled, growing-end and unchanged-end state hashes; the
hash of all 51 states; the 102 displayed pairs; the displayed-coordinate and
both face-index hashes; and the complete page SHA-256 `d1d6832c...e33a13`. The
first difference stops with no page and no retry.

The page is then written once as a new 0600 file in a real, owner-only 0700
folder outside every checkout, read back and hashed. The entry does not open or
draw it. Matching bytes are the bytes Chrome was checked on, but only on hosted
Linux with software rendering: Mac graphics output has not been checked.

### Rehearsal receipt

Entry `62f52e2424680ad66b923791cdee13a3361b391f`, run
[52033812964](https://github.com/Derek-X-Wang/nvwa/actions/runs/52033812964):

| Host | Node | 28 receipts, 102 pairs, all hashes | Complete page |
| --- | --- | --- | --- |
| Ubuntu x64 | 22.23.5 | identical | `9224f8c7...a98393` |
| macOS 15 arm64, one run | 22.24.0 | identical | `9224f8c7...a98393` |

Fifteen guard refusals passed on each host. No page was kept, opened or drawn.

- The first attempt, run
  [52033240577](https://github.com/Derek-X-Wang/nvwa/actions/runs/52033240577)
  at `590dc5f`, failed on Linux before any calculation: the workflow checkout
  lacked files that `pins.sh` copies. Only that checkout step changed. The Mac
  job had been skipped, so the arm64 preflight ran once.
- That push also re-ran the earlier page check through its broad file filter
  (run 52033240496). It matched again.
- The page's Details say this skirt "has not been computed or drawn on any Mac".
  The computed half is now out of date: a hosted Mac computed it. The later
  correction kept to the audit's request and left this line. No Mac has drawn it.

### Shortest later run

Only with a granted slot on an idle Mac. The owner's Mac was seen with
macOS 27, Python 3.9.6, default Node 24.22.2 and an installed Node 22.22.0, which
is used here as the closest to the rehearsed 22.x. A match there is unproven; a
mismatch stops with no page. `REVIEWED` is the approved
entry commit, already checked out clean here:

```sh
base=$(experiments/s1027-skirt-view/pins.sh "$PWD" /private/tmp/nvwa-skirt-pins) &&
mkdir -m 700 "$HOME/nvwa-skirt-view" &&
NVWA_SKIRT_SLOT=granted NVWA_SKIRT_ENTRY_SHA=REVIEWED \
  "$HOME/.nvm/versions/node/v22.22.0/bin/node" \
  experiments/s1027-skirt-view/local.cjs --mac-private "$base" "$HOME/nvwa-skirt-view" &&
open -a "Google Chrome" "$HOME/nvwa-skirt-view/v15-reference-skirt.html"
```

The page opens only if every check passed.
