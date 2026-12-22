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
| Full carve | radius 9.3 m, 55 degrees a second |
| Full carve, assists off | radius 7.3 m, 75 degrees a second |
| Slide | S and an edge hold it at 36 to 37 degrees, or 39 to 41 out of a pop |
| Best pop | 29 cm, 0.43 s of air |
| Rope let go | stopped after 4.6 s and 40 m |
| Energy not accounted for | 0.3 J out of 32 kJ over 20 s |
| Physics step | 0.028 ms typical, 0.054 ms at the 99th percentile, in Node |
| Chromium 161, 1080p | steady 60 frames a second, no frame over 20 ms, 1.8 ms a frame when uncapped |

Not tested: any Mac, Safari, Firefox, sound, and how the ride feels.

### First playtest, 22 December

"Sliding doesn't really slide and mostly crashes immediately." Right on both counts. From a straight run at 8 m/s with a pop first it worked, but already turning, or on a faster tow, it fell 70 to 95% of the time. The grip came back all at once at a big angle and shot the board out from under the rider. Fixed. Tests now slide at 8, 11 and 14 m/s, start some of the slides in the middle of a turn, and come out of them in five different ways.

### Second playtest, 22 December

Turning hard and then back towards the rope leaves it slack, "and then it catches up and pulls hard". With the board pointing along the pull, that shouldn't crash. Right again. The rope came tight with a pull of about 1,600 N, twice the rider's weight, and gave the whole speed difference to the rider in a third of a second. The board did not keep up. The rider pushed on the front foot to stop falling forward, the nose went under, and they flew over it. At a 5 m/s tow this threw them 1 time in 3 with the nose along the pull.

Fixed. The pull now starts from nothing while there is still slack, builds up over about half a second, and peaks at 540 to 740 N. It builds in a quarter of a second, up to about 1,300 N, if you hold the edge against it. The rider gets their hips back quickly when they are too far forward, leans less between about 5 and 8 m/s, and can use the whole front foot until the nose is below level. Over 7,200 rides with random timing, falls from a pull within 40 degrees of the nose went from 192 to 31. All 31 had W or S in the mix, 25 of them at a 5 m/s tow. With the nose further off, the rope can still throw you. Tests now ride out hard, cut back and make small corrections at 5, 8, 11 and 14 m/s.

### Differences from the build prompt

- A slide starts from S and an edge on the water, with no pop first. Once the fins break loose, air stays down them until the board runs nearly straight, so the slide lasts as long as the keys are held.
- A rider who stops slips off the board and treads water, with no crash.
- A slack rope pulls the rider back up to speed over a second or two, starting before the last of the slack is gone, so it doesn't snatch. That stands in for the rope dragging through the water and the arms giving with it.
- A restart rides 6 seconds out of sight, so play begins settled.
- T opens tuning and Esc pauses.

### Known weak spots

- Tapping S over and over in a full turn, about four times a second, can fall. Worst at an 11 m/s tow.
- W in or just after a hard turn can still catch the nose at a 14 m/s tow, less than 1 time in 100.
- S straight from a hard turn into the other edge falls about 1 time in 5 at a 14 m/s tow.
- S in a full turn at a 14 m/s tow only slips about 13 degrees. Start the slide from a straight run instead.
- Popping out of a full turn into a slide falls about 1 time in 20 at 8 and 11 m/s.
- With assists off, S in a full turn falls up to 3 times in 10, and nearly always at a 5 m/s tow.
- A 2.4 m board falls in linked turns.
- With assists off, a full tap on an edge falls at a 6 m/s tow, and 1 time in 3 at 7 m/s. With W held as well it falls about half the time at 8 m/s.
- W with an edge right after letting go of the rope falls about 1 time in 10 at 8 m/s.
- At a 5 m/s tow, W with a full edge on a slack rope can put the nose under as the pull comes, about 1 time in 13.
- At a 5 m/s tow, a board that has nearly stopped can sink before the slack is gone. The rider ends up swimming.

### MacBook Air checklist

Try it in Safari and in Chrome, on battery.

1. The board's deck stays visible while riding straight. The water must not cover it.
2. Hold D, W, Space and the up arrow together. All four should work at once. Then try A, S, Space and the down arrow.
3. Ride for 10 minutes and note the frame time at the bottom right, at the start and at the end.
4. Water and wind sound starts after the first key press, and stops when paused.
5. Cmd+Tab away with A held. The game should pause, and the rider should not still be leaning when you return.
