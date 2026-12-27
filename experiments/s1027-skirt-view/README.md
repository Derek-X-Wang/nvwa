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

## Later Mac viewing, not written or run

Cheapest honest route, after the independent review passes and a slot is granted:
add one local mode that replays the same pins and builds the same page. Require
the 28 receipts and the complete page SHA-256 above, then write one private 0600
file and open it in the installed Chrome. A matching page is byte for byte the
one checked here, and it re-checks its own data when it opens, so no Mac browser
automation is needed. Only the graphics output would be new. Any mismatch stops
with no page, no tolerance and no Mac-specific baseline. The host checks in the
frozen files and their audit workers are the only parts needing a local path.
Whether this skirt reproduces exactly on a Mac is unknown.
