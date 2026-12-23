# Progress

**Playing now: the board on a rope, with the kite and the waves on switches of their own**

| Stage | Status |
|---|---|
| 1. Board behind a tow rope | feels right to the player, physics still being polished |
| 2. Look test | put off, physics first |
| 3. Kite | second version in, awaiting playtest |
| 4. Swell | first version in, awaiting playtest |
| 5. Jumps | about 1 m high on the kite, awaiting playtest |
| 6. Surfing | not started, needs breaking waves |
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

Not tested: any Mac, Safari, Firefox and sound.

### First playtest, 22 December

"Sliding doesn't really slide and mostly crashes immediately." Right on both counts. From a straight run at 8 m/s with a pop first it worked, but already turning, or on a faster tow, it fell 70 to 95% of the time. The grip came back all at once at a big angle and shot the board out from under the rider. Fixed. Tests now slide at 8, 11 and 14 m/s, start some of the slides in the middle of a turn, and come out of them in five different ways.

### Second playtest, 22 December

Turning hard and then back towards the rope leaves it slack, "and then it catches up and pulls hard". With the board pointing along the pull, that shouldn't crash. Right again. The rope came tight with a pull of about 1,600 N, twice the rider's weight, and gave the whole speed difference to the rider in a third of a second. The board did not keep up. The rider pushed on the front foot to stop falling forward, the nose went under, and they flew over it. At a 5 m/s tow this threw them 1 time in 3 with the nose along the pull.

Fixed. The pull now starts from nothing while there is still slack, builds up over 0.4 to 1 s, and peaks at 540 to 740 N. If you hold the edge against it, it builds in 0.2 to 0.4 s, up to about 1,700 N. The rider gets their hips back quickly when they are too far forward, leans less between about 5 and 8 m/s, and can use the whole front foot until the nose is below level. In a turn on a slack rope, W puts only a little weight forward. Over 7,200 rides with random timing, falls from a pull within 40 degrees of the nose went from 192 to 8, all but one with W or S in the mix. With the nose further off, the rope can still throw you. Tests now ride out hard, cut back and make small corrections at 5, 8, 11 and 14 m/s.

### Third playtest, 22 December

"Turns feel super nice." What didn't:

- **Drifting back behind the rope took too long.** The rider stood upright, so nothing but the sideways part of the pull turned the board. Now they lean towards the rope and straighten up as they arrive. After a 1.5 s turn at 8 m/s that takes 6.6 s instead of 10.2, and they go half a metre past the middle instead of 4. After a 4 s turn it is hardly sooner, because the board is thrown so wide.
- **S and an edge after letting go didn't turn the board round.** It skidded nearly straight. Now S drives the turn: 149, 197 and 242 degrees in all from 8, 11 and 14 m/s, where it was 94, 122 and 145. At a 5 m/s tow the ride bends 62 degrees before the board stops. From 14 m/s, D first and then S about 4.5 s after letting go spins the nose round a full circle. The extra lean is the Turn drive setting.
- **S in hard turns threw the rider.** Now 0 falls in 1,200 rides at 5 to 14 m/s.
- **A rope that catches during a jump should throw the upper body forward and the legs back.** It pulled on the hips and nothing turned. Now it takes hold above the hips, and with no water under the board that tips the body, about 17 degrees at 8 m/s and 20 at 11. In about 1 jump in 3 at 8 m/s, half of them at 11 and 9 in 10 at 14 the legs also swing back by more than 6 degrees, and come home before the board lands. Holding S through such a jump no longer throws the rider. The arms and hips brake the tip. Past 75 degrees the rider falls.
- **S on its own should brake and keep the rope tight.** It only tipped the board a little, and from 8 m/s up it even made it drag less. Now the rider sits back over the tail with bent knees, the nose comes up 15 to 22 degrees and the hull digs in. Held at a steady tow, the rope pulls 1.49 times as hard at 5 m/s, 1.34 at 8 and 1.05 at 14. Leaning back once the board points at the rope after a cut back leaves 1.3 m of slack where it was 1.7. Real surfers get less braking than that at 8 m/s, by calculation 1.0 to 1.2 times. Held from the end of a turn, it takes the rider 1.3 m past the middle at 8 m/s and 2.2 m at 11, further than without S.

A jump out of a hard edge now goes higher than one off a flat board, if the edge is let go as the legs push: 1.14 times at 8 m/s and 1.58 at 11.

The ride was also compared with footage and published measurements of surfing, water skiing and kitesurfing. Turning, lean, gliding and slowing down match. Hard cuts run faster and wider than a real rider's: 1.6 to 1.8 times the tow speed, where skiers reach 1.2 to 1.4. That is left alone because the turns feel right.

### Kite and waves

K turns the kite on, V the waves. Each works without the other, and with both off the ride is exactly what it was.

- **Kite:** 12 m², 24 m lines, 18 knots of wind. With no keys the rider crosses the wind at 8.9 m/s. Holding the edge away from the kite takes them 27 m upwind in 20 s, and works up to about 55% power. Turning round and back works with assists on. An arrow with the edge on the same side turns the rider and the kite together. The bar stays where you leave it. A kite in the water drifts to the edge of the wind and climbs off there. The camera moves back when the kite is overhead.
- **Kite jump, riding right:** hold A for 3 s, with Space for the last second of it, then press → as well. One second later let go of A and Space and hold ↑ for 0.7 s. Let go of → 2 s after pressing it. Press ↓ on landing, then ↑ to get the power back. Parking brings the kite forward again, and the rider rides on at 8 to 11 m/s. That gives about 1.1 m and 2 s of air, and 1 fall in 60 with the timing off by up to 0.2 s. Riding left, use D and ← instead. Speed sets the height: about 1.8 m from 9 m/s, 0.3 m from 6 m/s after a long time on the edge.
- **Waves:** two swells and six short chop waves, 1 m high at the start. The tuning panel sets height, length, direction and chop. The board gains speed down a face and loses it going up one.

### Differences from the build prompt

- A slide starts from S and an edge on the water, with no pop first. Once the fins break loose, air stays down them until the board runs nearly straight, so the slide lasts as long as the keys are held.
- A rider who stops slips off the board and treads water, with no crash.
- The rider's arms draw the handle in by up to 0.55 m as the rope loosens, and give it back as it pulls. Overtake the rope by more than that and it goes slack. It then pulls the rider back up to speed over a second or two, starting before the last of the slack is gone, so it doesn't snatch. That early start stands in for the rope dragging through the water. The arms have taken over a quarter to a half of its work, and give way when it pulls harder than they can hold.
- A restart rides 6 seconds out of sight, so play begins settled.
- T opens tuning and Esc pauses.

### Known weak spots

- W in or just after a hard turn can still catch the nose at a 14 m/s tow, less than 1 time in 100.
- With assists off, S in a full turn falls up to 3 times in 10, and nearly always at a 5 m/s tow.
- A 2.4 m board falls in linked turns.
- S held on the way home behind a 14 m/s tow makes the rider weave for half a minute.
- With assists off, a full tap on an edge falls at a 6 m/s tow, and 1 time in 3 at 7 m/s. With W held as well it falls about half the time at 8 m/s.
- W with an edge right after letting go of the rope falls about 1 time in 10 at 8 m/s.
- At a 5 m/s tow, a hard cut back that leaves the rope slack ends in a fall about 1 time in 40, with W or without.
- At a 5 m/s tow, a board that has nearly stopped can sink before the slack is gone. The rider ends up swimming.
- Turning after letting go of the rope with assists off nearly always ends in a fall.
- Jumping again and again while turning on the rope falls more since the pull tips the body: 259 of 2,400 rides of 12 s, against 200 with the tipping off.
- At 8 m/s a hop is short, so the feet end up behind the hips in only about 1 jump in 3.
- On the kite, pulling the bar 1.7 s or more after the arrow in a jump flips the rider, and so can less than 0.8 s. On the 1 m swell half the jumps end the ride. Holding the edge for seconds after landing ends 1 in 10.
- On the kite, with the arrows and edges pressed at random, 35 rides of 200 end within 30 s. With every key pressed at random nearly all of them do.
- An 18 m² kite in 14 m/s of wind lifts the rider off at once. A 110 kg rider can't turn round.
- The camera loses an overhead kite about half the time in a tall, narrow window.
- Turning the kite rider round fails with assists off. Above about 60% power the edge no longer holds, and relaunching works in about half of the crashes.
- On 2 m swell, 1 ride in 3 with jumps out of turns ends in a fall. The same swell straight at the rider at an 11 m/s tow throws them with no keys held.
- On swell, turns after letting go of the rope come round less. Tapping S in them falls about 1 time in 40 on the 1 m swell, and 1 in 8 at 2 m.
- Letting go at a 5 m/s tow with assists off, S in a turn always ends in a fall.

### MacBook Air checklist

Try it in Safari and in Chrome, on battery.

1. The board's deck stays visible while riding straight. The water must not cover it.
2. Hold D, W, Space and the up arrow together. All four should work at once. Then try A, S, Space and the down arrow.
3. Ride for 10 minutes and note the frame time at the bottom right, at the start and at the end.
4. Water and wind sound starts after the first key press, and stops when paused.
5. Cmd+Tab away with A held. The game should pause, and the rider should not still be leaning when you return.
