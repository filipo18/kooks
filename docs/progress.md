# Progress

**Stage 1, board behind a tow rope: awaiting playtest**

| Stage | Status |
|---|---|
| 1. Board behind a tow rope | awaiting playtest |
| 2. Look test | not started |
| 3. Kite | not started |
| 4. Swell | not started |
| 5. Jumps | not started |
| 6. Surfing | not started |
| 7. Looks | not started |

## Stage 1 notes

Measured on an i7-14700 with a GTX 1050 Ti, Linux, on 22 December 2026. Run `pnpm measure` and `pnpm playtest` to repeat it.

| | Result |
|---|---|
| Steady ride | 8.0 m/s, rope 139 N |
| Full carve | radius 9.5 m, 54 degrees a second |
| Full carve, assists off | radius 7.3 m, 75 degrees a second |
| Biggest slide | 49 degrees at the tail, after a pop, with S and an edge |
| Best pop | 29 cm, 0.43 s of air |
| Rope let go | stopped after 4.6 s and 40 m |
| Energy not accounted for | 0.3 J out of 31 kJ over 20 s |
| Physics step | 0.026 ms typical, 0.049 ms at the 99th percentile, in Node |
| Chromium 161, 1080p | steady 60 frames a second, no frame over 20 ms, 1.8 ms a frame when uncapped |

Not tested: any Mac, Safari, Firefox, sound, and how the ride feels.

### Differences from the build prompt

- With the fins in the water, an edge slips only about 5 degrees, and 11 with S. A big slide needs the board to be light first.
- A rider who stops slips off the board and treads water, with no crash.
- The arms take up a slack rope over a moment, so it doesn't snatch.
- A restart rides 6 seconds out of sight, so play begins settled.
- T opens tuning and Esc pauses.

### Known weak spots

- At a 2 m/s tow, S with a tap on an edge falls.
- With assists off, a full tap on an edge falls at a 6 m/s tow, and with W at 8 m/s.
- W with an edge right after letting go of the rope falls.

### MacBook Air checklist

Try it in Safari and in Chrome, on battery.

1. The board's deck stays visible while riding straight. The water must not cover it.
2. Hold D, W, Space and the up arrow together. All four should work at once. Then try A, S, Space and the down arrow.
3. Ride for 10 minutes and note the frame time at the bottom right, at the start and at the end.
4. Water and wind sound starts after the first key press, and stops when paused.
5. Cmd+Tab away with A held. The game should pause, and the rider should not still be leaning when you return.
