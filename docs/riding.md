# Riding the first wave

Press Enter to start. R repeats the same wave, N takes the next one and P switches between surfing and rope practice. Turn on **Paddle into the wave** in Settings if you want to make the catch yourself.

The first wave breaks to the right. D goes up the face and A comes down. On a left those directions swap.

| Move | What to do |
|---|---|
| Carve | Tap A or D to adjust your line. Hold for a longer arc. |
| Snap | Turn with S held. The tail slides and the board sheds speed. |
| Drive | Hold Space as you turn, then let go as you climb to extend through the turn. |
| Pump | Press S for about a third of a second and shift to W for about three quarters of a second. Repeat to build speed. |
| Recover high on the face | Hold W to move over the front foot and aim downhill. A short S-to-W pump can help when the climb has cost you speed. |
| Stall | Hold S without steering to let the break catch up. |
| Barrel | Stall until the curtain comes close. Switch to W and Space to run low under it. On wave 0, try switching around 7.5 seconds into a standing start. |
| Air | Climb with Space held, begin turning back down and release Space while still rising. On wave 0, try D and Space at 1.5 seconds, change D to A at 2.25, release Space at 2.5 and release A at 2.8. |

## Checks and limits

The scripted rides in [surf-moves.test.ts](../tests/surf-moves.test.ts) exercise the controls against the same waves as the game. The air and barrel timings above were also checked in Chromium at 60 simulated frames a second. The margins for both moves depend on the wave and entry speed.

In six waves with two lead-ins per direction, the nose began turning in a median 0.05 to 0.08 seconds. The estimated tightest radii were 5.4 to 5.5 m for a carve, 2.4 to 2.8 m for a snap and 3.9 m for a drive. These estimates use speed divided by the nose's angular rate. The board travels a wider arc when the tail slides. The starts are fast, around 10 to 11 m/s in these trials. Linked turns settled near 8.4 m/s.

On the first wave a scripted floater is possible, but the exit is unreliable. The rider often stalls on the crest and falls behind the wave. The floater test on wave 1 checks the time spent riding across the lip. It does not check the return to the open face.

See [rendering.md](rendering.md) for graphics settings, measurements and limitations.
