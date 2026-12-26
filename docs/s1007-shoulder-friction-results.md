# S1007 bounded tangential contact candidate — FIT FAIL / HOLD

## Exact identities

| Evidence | Exact SHA | Hosted run |
| --- | --- | --- |
| Frozen control, FIT FAIL | bac21cef927f6141d8d86a4e0f52b45a7a45d685 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51985523097 |
| Rejected seam-only candidate, FIT FAIL | ab2dc29238b9c016b82bc86b0163bdcd68fdf617 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51986499137 |
| Read-only original contact trace, FIT FAIL retained | e952c145908b6930c9c469732cccdfb31ec96ad1 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51988046596 |
| Matched zero / .30 friction test | 2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931 | https://github.com/Derek-X-Wang/nvwa/actions/runs/51990085324 |

The one candidate uses the original 12 bend compliance everywhere, not the rejected seam intervention. The only change is the preregistered .30 bounded tangential response at genuine body contact. The original normal response, rest targets, pattern, body, +15.624794269166285% maximum grade, timing, and fit/geometry thresholds remain frozen. All source identity guards, synthetic mechanical controls and the matched zero path pass. The job is red for the complete candidate's actual failed recovery gate, not an execution error.

## Mechanical checks

The zero path exactly reproduces the original first failure at tick 1335 (original sampled failure 1338), worst hold margin -.0268030, exact input return, static/gesture recovery vectors, stretch, area and prior relative tangent windows. Eighteen selected zero-coefficient steps also match the **complete** unmodified solver state. The synthetic active common rigid-motion contact receives one original normal correction and zero tangent corrections. Separated contact receives zero normal or tangential corrections. The synthetic sliding event respects the .30 cap, and zero matches the original projector.

Across the .30 candidate's 3,480 solved ticks, there are 2,016,137 active normal events, 2,016,136 tangent responses and 1,839,302 capped responses. Maximum response/normal ratio .30000000000000016 (binary64 roundoff); maximum normal leak 1.7753810574450135e-18. The measured corrections always oppose the computed tangent displacement. Correcting any active triangle contact uniformly leaves vertex 208 only as an observation landmark.

## Full trajectory comparison

Both conditions complete the same initial release and settle to 300, growth and settle to 840, static physical shrink and settle to 1380, and the independently computed full turn/raise/hold/lower/yaw return/shrink/settle to 2940. Both return exact body and live rest targets. Both meet the original quiet criteria in every applicable phase. The candidate avoids the sampled shoulder envelope breach on every solved tick, including the lower path, but misses the final recovery limits.

| Metric | Friction off | Friction .30 |
| --- | ---: | ---: |
| Initial settled shoulder L/R | .0648113 / .0708557 | .0673601 / .0675931 |
| Grown settled shoulder L/R | .0538611 / .0735299 | .0650997 / .0640503 |
| First shoulder failure, one-tick sampling | 1335 / 59.486876711° | none observed |
| Worst right shoulder margin in 75° hold | -.0268030 at 1527 | +.0003104 at 1620 |
| Lowest right shoulder margin in lower path | -.0262396 at 1620 | +.0002718 at 1645 |
| Static shrink recovery | PASS | PASS |
| Static recovery vertex RMS | .0372228 | .0087481 |
| Static recovery shape RMS | .0343487 | .0087000 |
| Static neck recovery L/R | .0484346 / .0487648 | .0047881 / .0029134 |
| Gesture recovery | FAIL | FAIL |
| Gesture recovery vertex RMS | .0489686 | .0432130 |
| Gesture recovery vertex max | .2082596 | .0751828 |
| Gesture recovery shape RMS (limit .04) | .0453617 | .0401843 |
| Gesture neck recovery L/R (limit .05 each) | .0607375 / .0617027 | .0553462 / .0548527 |
| Gesture physical return hem | .0315528 | .0312314 |
| Gesture physical return cuff L/R | .0529284 / .0447731 | .0445519 / .0471596 |
| Exact input return on both forks | true | true |

The friction-on candidate's final shoulder margins are positive, but the unchanged neck and shape recovery criteria fail. No corrected demo or passing visual claim.

| Gesture phase | Off minimum L (tick) | Off minimum R (tick) | On minimum L (tick) | On minimum R (tick) | On end L/R |
| --- | ---: | ---: | ---: | ---: | --- |
| Turn | .0444987 (975) | .0683725 (954) | .0640222 (1083) | .0627196 (964) | .0640364 / .0631046 |
| Raise + hold | .0495153 (1289) | -.0268030 (1527) | .0640168 (1302) | .0003104 (1620) | .0786307 / .0003104 |
| Lower | .0762593 (1684) | -.0262396 (1620) | .0783776 (1754) | .0002718 (1645) | .0784554 / .0094376 |
| Yaw return | .0738439 (2400) | .0150563 (2147) | .0784396 (2100) | .0088122 (2183) | .0784693 / .0089447 |
| Shrink | .0085658 (2760) | .0554907 (2400) | .0773191 (2749) | .0089002 (2426) | .0773204 / .0126897 |
| Return settle | .0017630 (2787) | .0771854 (2778) | .0773204 (2760) | .0126897 (2760) | .0773215 / .0127159 |

75° hold left minimum .0775295 (off, 1522) / .0786307 (on, 1618). Static recovery minimum shoulder margins remain positive in both cases. All shoulder observations are discrete solved ticks; a near-zero positive margin leaves very little reserve.

## Contact motion, jitter and penetration

Relative tangent values use the same previous-nearest moving support convention as trace 51988046596. The five-point span is sampled only for measurement; solver response is uniform at active contacts. Tangent path is accumulated solved relative displacement, not a force.

| Window | Off 208 net tangent X,Y,Z | On 208 net tangent X,Y,Z | Off / on tangent path 208 | Off / on span mean path |
| --- | --- | --- | ---: | ---: |
| 1200–1290 before slip | .0042989,-.0009686,-.0003922 | -.0005301,.0001549,.0001576 | .0047212 / .0006849 | .0045208 / .0009061 |
| 1291–1334 approach | -.0782717,.0253805,-.0032468 | -.0257740,.0043190,.0000491 | .0910748 / .0265400 | .0902432 / .0271821 |
| 1335 original breach | -.0009169,.0064937,-.0009411 | -.0011872,.0002645,.0002169 | .0066253 / .0012355 | .0073289 / .0012340 |
| 1336–1439 | -.0229553,.0898092,-.0092592 | -.0330567,.0047264,.0003728 | .0940925 / .0382136 | .1056040 / .0415884 |
| 1440–1620 hold | -.0031715,-.0039061,-.0039486 | .0000139,-.0000090,-.0000199 | .0098838 / .0002678 | .0092152 / .0012762 |
| 1621–2040 lower | .0473661,-.1055783,.0184351 | .0040475,.0013401,-.0002789 | .1335482 / .0143370 | .1428274 / .0244154 |
| 2041–2400 yaw return | .0354474,-.0050237,.0010413 | .0022176,.0001176,.0010778 | .0639703 / .0031938 | .0582380 / .0043039 |
| 2401–2760 shrink | .1024824,-.0266763,-.0025894 | .0255988,-.0071220,-.0080489 | .1073574 / .0291436 | .1106902 / .0266692 |
| 2761–2940 return settle | .0058957,-.0026695,-.0014321 | .0000277,-.0000317,-.0000568 | .0159530 / .0000708 | .0162503 / .0000361 |

At the original breach, the candidate vertex 208 is nearest upper chest and receives no active correction on that particular tick, while three of five collar vertices have active correction. It remains nearest upper chest for all 181 hold ticks, with actual correction on all 181. The original has nearest neck and active correction on all 181 hold ticks. During final settle the original 208 receives no correction while the candidate remains in active chest contact throughout. Lower and return tangential travel are much smaller in the candidate, consistent with reduced sliding and slow/stuck-in-displaced-shape recovery. This association does not identify a single causal mechanism or justify breaking contact.

| Jitter / geometry proxy | Off | On |
| --- | ---: | ---: |
| Hold 208 relative tangent velocity-change RMS | .0006929 | .0000224 |
| Hold span velocity-change RMS | .0009017 | .0000654 |
| Hold quiet peak vertex speed | .0146599 | .1146725 |
| Hold quiet vertex RMS drift | .0014242 | .0010972 |
| Raise active vertex status changes (all cloth) | 324 | 252 |
| Lower active vertex status changes (all cloth) | 220 | 239 |
| Final settle active vertex status changes (all cloth) | 17 | 0 |
| Final quiet peak vertex speed | .0150574 | .0004854 |
| Final quiet vertex RMS drift | .0004632 | .0000254 |
| Maximum every-tick edge ratio (limit 1.35) | 1.2265062614401443 | 1.2831783546609328 |
| Min intrinsic area ratio (inc. release) | .8860751 | .8844779 |
| Sampled V / E / F body clearance minima | .0090000 / .0089974 / .0089877 | .0089793 / .0089644 / .0089489 |
| Sampled self clearance minimum | .0062715 | .0054484 |
| Interior playback min body clearance | .0086626 | .0088226 |
| Interior playback min self clearance | .0062771 | .0054591 |
| Every six-tick geometry + between samples | PASS | PASS |

The candidate reduced collar jitter during hold and final settle, but the global hold peak cloth speed increased; lower-phase contact toggles and peak stretch also increased. Both remain within the frozen quiet/stretch gates. No observed V/E/F body crossing, self transverse/coplanar/boundary intersection, intrinsic rank loss or adjacent foldover on either trajectory. Each includes 1740 interior playback samples (150 initial settlement plus 1590 original path) with no observed crossing/foldover. These are sampled checks and exact consecutive-tick area/stretch audits, without a continuous collision guarantee.

## Drape

Identical pinned proxies: signed outward inclination at actual hem relative to adjacent material ring, and actual hinge angle RMS change from paper for each sleeve.

| Tick | Hem maximum outward angle / count off | On | Right sleeve RMS change off / on (degrees) | Left sleeve off / on |
| --- | --- | --- | ---: | ---: |
| 840 grown settled | -4.5001° / 0 | -4.7363° / 0 | 13.5826 / 13.1701 | 14.0289 / 13.3291 |
| 1200 before lift | -4.2803° / 0 | -4.6442° / 0 | 12.8726 / 14.0842 | 13.5024 / 13.2831 |
| 1338 prior breach | +8.1361° / 6 | +5.6063° / 4 | 10.8693 / 14.1336 | 13.8166 / 13.6906 |
| 1620 75° hold end | +7.6567° / 4 | +5.3798° / 5 | 17.5673 / 16.1652 | 15.4299 / 16.8379 |
| 2940 actual return settle | -1.4154° / 0 | +5.4505° / 2 | 12.7625 / 12.9874 | 18.5658 / 15.3453 |

Hem maximum flare improves during lift and hold, but remains outward at recovered size compared with the original. Sleeve proxy changes are mixed. There is no visual realism acceptance.

**Disposition:** Preserve the original, rejected seam trial and observational trace. The single bounded contact response substantially improved shoulder retention and reduced relative sliding, including passing the original static recovery. The overall gesture recovery still fails, with greatly reduced margin reserve and some worse cloth proxies. Retain exact .30 result as FIT FAIL / HOLD, no further variants, larger grade, material or fit-policy changes, passing player or visual acceptance this round.

One free standard scoped hosted job, no Mac runtime, syntax check, build or browser, no assets, private files, artifacts, uploads, installations, new resources, deployment, merge or delegation.
