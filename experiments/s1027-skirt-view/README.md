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
