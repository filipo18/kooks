# Riding the breaks

Measured at 120 physics steps a second. Airs and scores were checked again on 28 December 2026. See [airs.md](airs.md) for takeoffs, landings and sources. The rides below start standing. Every input is a key press. The [ride tests](../tests/surf-break-rides.test.ts) keep the first cutback, air and barrel, and a 15 second ride on the biggest Widow.

## Waves

The measurements are for the fixed opening wave at each break. The sets column gives the heights used on later visits. Each later wave varies by up to 5 cm around its set, within the listed extremes.

| Break | Sets in m | First | Face | Speed toward shore | Mean peel | Hollow time | Before closeout |
|---|---|---|---:|---:|---:|---:|---:|
| The Nursery | 1.2, 1.4, 1.5, 1.6 | 1.5 m right | 29.8° | 5.72 m/s | 3.22 m/s | 0 s | 48 s |
| Long Point | 1.6, 1.8, 2, 2.1 | 2 m right | 36.0° | 6.60 m/s | 3.42 m/s | 1.75 s | 78 s |
| The Jetty | 1.5, 1.7, 1.85, 2 | 1.85 m right | 39.4° | 6.35 m/s | 3.83 m/s | 1.43 s | 32 s |
| Razor Shelf | 1.9, 2.1, 2.25, 2.4 | 2.25 m left | 38.8° | 7.00 m/s | 3.52 m/s | 1.91 s | 45 s |
| The Widow | 2.6, 2.8, 3, 3.2 | 2.6 m right | 37.9° | 7.52 m/s | 4.12 m/s | 2.02 s | 53 s |
| Lofoten Islands | 1.8, 2, 2.2, 2.4 | 2 m right | 37.1° | 6.60 m/s | 3.66 m/s | 1.7 s | 55 s |
| Lofoten Islands at night | 1.6, 1.8, 1.95, 2.1 | 1.8 m right | 35.0° | 6.26 m/s | 3.43 m/s | 1.5 s | 70 s |

Face is the steepest angle on the clean wall two wave heights ahead of the break. Peel is the distance the break travels along the crest divided by its duration. Hollow time measures how long the opening lip passes over one place along the crest. Count rows with at least 0.3 wave heights of overhang above 0.8 of the height, multiply by row spacing and divide by initial peel speed. Riding along with the lip can keep someone inside much longer. The Nursery spills without any overhang. Half the Jetty waves, four in five at Razor Shelf and two in five at Lofoten by day go left. The others go right.

The two Lofoten waves are one bay by day and by night. They are outside the season: open from the start, for free surfing, with a best score and no stars. Over 24 waves with Maya on the Shortboard, holding S until the lip arrives and then W + Space gives a barrel of half a second or more on 12 by day and 20 at night (17 at Razor Shelf, 6 at Long Point). Out of 96 airs where everything is let go at take-off, Maya lands 83 by day and 74 at night.

## Boards and surfers

Each turn cell gives the tightest radius in metres and the time to turn the nose through 60° in seconds. A is the carve down the face, A + Space drives through it and A + S snaps off the tail. These are separate runs on the original beach, seed 0. Hold D for 0.35 s, coast for 0.4 s, then turn for 1 s. Divide speed through the water by the mean rate of turn over the last 0.25 s, as in the [turn tests](../tests/surf-ride.test.ts).

| Maya rides | Length × width, volume | A | A + Space | A + S | Top m/s | Pump m/s | Air m | Barrel s | Falls / 20 |
|---|---|---|---|---|---:|---:|---:|---:|---:|
| Door | 2.40 × 0.56 m, 64 L | 6.80 / 0.80 | 5.10 / 0.64 | 2.94 / 0.40 | 9.75 | +1.89 | 0.96 | 2.35 | 1 |
| Shortboard | 1.78 × 0.48 m, 28 L | 5.84 / 0.68 | 4.46 / 0.55 | 2.47 / 0.34 | 9.83 | +1.68 | 0.92 | 1.77 | 3 |
| Fish | 1.68 × 0.53 m, 32 L | 5.20 / 0.61 | 4.03 / 0.50 | 2.39 / 0.33 | 9.93 | +1.78 | 0.84 | 2.28 | 2 |
| Needle | 2.05 × 0.47 m, 34 L | 6.56 / 0.74 | 4.96 / 0.59 | 2.76 / 0.38 | 9.84 | +1.66 | 0.92 | 1.98 | 2 |

| On the Shortboard | A | A + Space | A + S | Top m/s | Pump m/s | Air m | Barrel s | Falls / 20 |
|---|---|---|---|---:|---:|---:|---:|---:|
| Maya | 5.84 / 0.68 | 4.46 / 0.55 | 2.47 / 0.34 | 9.83 | +1.68 | 0.92 | 1.77 | 3 |
| Teo | 6.44 / 0.70 | 3.92 / 0.50 | 2.54 / 0.36 | 9.86 | +1.72 | 0.84 | 2.19 | 2 |
| Noa | 5.69 / 0.67 | 4.77 / 0.57 | 2.39 / 0.34 | 9.78 | +1.73 | 1.14 | 1.61 | 3 |
| Sal | 6.00 / 0.68 | 4.44 / 0.55 | 3.03 / 0.39 | 9.84 | +1.78 | 0.74 | 2.37 | 0 |

Top is peak rider speed over ground in 8 s, holding W after 1 s. Pump is speed regained in one second from high on the face. Coast for 190 ticks, climb with D + Space to 69% of wave height, then hold S for 0.325 s and W for the rest. Gravity contributes to that gain. Maya on the Shortboard gains 1.30 m/s coasting from the same spot.

Air and barrel are means over ten attempts each, counting misses as zero. Falls count crashes in these twenty attempts. Use waves 0 to 9 at the Jetty for air and Razor Shelf for barrel. Judge the air at 6 s and the barrel at 17 s, or when the ride ends. An air measures clearance above the water. Use the longest scored barrel on each wave and count only the time inside.

- **Air.** At 1.50 s hold D + Space, swap D for A at 2.15 s, release Space at 2.35 s and A at 2.45 s. Mirror the keys on lefts.
- **Barrel.** Hold S until the break reaches the board, then W + Space. Sal came out without a crash on all four boards in all ten sets. On the Shortboard he scored at least one second inside on nine waves.
- **Cutback.** Hold A + S from 1.50 to 2.45 s on a right. Reverse on a left. The judge credited a cutback on all ten opening Long Point seeds.

On a 1.2 m Nursery wave (9), Maya went 35.65 m down the line on the Fish in the 8 s W test, against 31.97 m on the Shortboard. The Door glided furthest at 36.91 m. On a 3.2 m Widow (3), a 0.6 s driven turn down the face after 1.2 s of coasting gave Maya 3.3° of peak slide on the Needle, 8.3° on the Shortboard and 8.8° on the Fish. Holding an edge for a whole second can still skid, especially on the Fish. A snap deliberately releases the tail.

## Setting the rivals

Each score is out of 10 for one wave. Maya rides the Shortboard except on the Widow, where she rides the Needle. The [plain keyboard player](../tests/helpers-surf.ts) links turns with A and D, sees the wave 0.2 s late and has 0.1 s timing error. For each break, use wave numbers 0 to 29 and player seed one greater than the wave number. Run to the first RideWatch ending and take the final Judge score, including any lost move. The median averages the middle two scores. The 80th percentile is the 24th of 30 scores in ascending order.

| Break | Board | Median | 80th percentile | Best plain | Best scripted | Wave number and opening |
|---|---|---:|---:|---:|---:|---|
| The Nursery | Shortboard | 2.15 | 2.9 | 3.7 | 4.4 | 4, air and cutback |
| Long Point | Shortboard | 2.85 | 3.8 | 4.6 | 6.6 | 1, barrel |
| The Jetty | Shortboard | 1.40 | 2.0 | 3.4 | 7.2 | 3, air then barrel |
| Razor Shelf | Shortboard | 1.95 | 3.2 | 4.5 | 8.4 | 0, air then barrel |
| The Widow | Needle | 2.60 | 3.5 | 5.5 | 9.1 | 4, air, cutback and barrel |

Best scripted is the highest observed score across three openings on waves 0 to 9, then the same plain player takes over. Try the barrel alone, the air followed by a cutback attempt from 4.80 to 5.75 s, or both in sequence. After the cutback attempt coast until 7.80 s. For a barrel hold S until the break reaches the board, then W + Space for at least 6 s and until a metre clear. Skip the barrel on the Nursery when combining moves. These are challenging targets. On the Widow, attempting all three moves got caught on nine waves out of ten. Stopping after the first two gave a median of 6.85.

## Goals

Counts are successful rides out of 30 with the plain player above. Each barrel target is for a single scored barrel. **Easy** means at least 24 successes, **fair** means 9 to 23, and **hard** means fewer than 9. Each time and bottom turn target, and one top turn, was easy everywhere. Cutbacks were fair at the Nursery, Point and Shelf, hard at the Jetty and Widow. Airs, floaters and barrels were hard everywhere with plain steering. A Nursery barrel is impossible.

| Break | 10 s | 20 s | 30 s | 1 bottom | 2 bottoms | Top | Cutback | Air | Floater | Barrel 1 s | Barrel 2 s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| The Nursery | 30 | 30 | 29 | 30 | 29 | 30 | 12 | 0 | 0 | 0 | 0 |
| Long Point | 30 | 30 | 30 | 30 | 30 | 30 | 18 | 0 | 0 | 0 | 0 |
| The Jetty | 30 | 30 | 30 | 30 | 26 | 30 | 3 | 0 | 0 | 0 | 0 |
| Razor Shelf | 30 | 30 | 30 | 30 | 28 | 30 | 10 | 0 | 0 | 0 | 0 |
| The Widow | 30 | 30 | 30 | 30 | 30 | 30 | 7 | 0 | 0 | 0 | 0 |

A player who knows the keys has much better odds. The timed air landed on 10 of 10 Jetty waves with Maya on the Shortboard. A deliberate stall and tuck gave her a 2 s barrel on 6 of 10 Shelf waves and 2 of 10 Widow waves on the Needle. A floater is a poor required goal. The old beach timing, climbing from 1.8 m clear, failed to give a clean, sustained exit on any of the ten Jetty waves.

## Ride checks

All 16 pairings rode all ten seeds (0 to 9) for 20 s at both the Nursery and Long Point, and 12 s at each other break. All rode 15 s on the 3.2 m Widow in the test suite. In the 800 rides, the mean time per step including keys, RideWatch and Judge was 0.091 ms. The slowest ride averaged 0.217 ms per step. This excludes wave construction and rendering. The first 2,000 nonzero seeds at each break included every advertised size and direction.

The longer boards held trim with the same foot placement. All 16 pairings stayed up for 8 s both hands off and pressing W after 1 s, on the 1.2 m Nursery and 3.2 m Widow. Teo on the Fish needs care on small Jetty waves. Four of his ten air attempts ended in a swim by 6 s. The same timing with Noa reached more height. Long holds on the Fish can slide, and an early or late stall at the Shelf can put even the Needle under the lip.
