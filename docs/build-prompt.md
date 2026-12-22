# Build Kooks

Build Kooks, a 3D kitesurfing game that runs in a desktop browser. Work through the stages below in order. Build one stage, prove it works, then stop so I can play it. Never start the next stage until I approve the current one.

Keep `docs/progress.md` up to date with the current stage and its status: building, awaiting playtest, or approved. If the file exists, read it first and carry on from there. If a stage is awaiting playtest, stay on it and act on my feedback until I approve it. If the file doesn't exist, start stage 1.

## What I want

You ride a surfboard pulled by a kite over open water. Later you surf breaking waves without the kite. It should feel like a real board on real water: speed you build, an edge that bites and then slips, legs that soak up chop and pop you into the air.

Physics comes first. I won't judge looks until the riding is great. After that, the water and surf should look as real as a browser can manage.

True Surf, the mobile game, is an inspiration for these things:

- Direct, continuous control, with no canned trick buttons.
- Pumping for speed is a skill you learn with your hands.
- Every wave has its own shape and peels along its length, and where you sit on it matters.
- Short sessions. One more wave, one more run.

Unlike True Surf, airs should be learnable in an evening. Don't copy its name, art, interface, levels or text.

"Kook" is surf slang for a beginner who thinks they're good. Crashes should be funny and quick to recover from.

## Fixed decisions

- TypeScript, Vite, pnpm and Three.js, with Vitest for tests. Check the docs for the versions you install, since Three.js changes often.
- Our own physics code, with no physics engine. Reconsider only when there are solid objects to hit.
- A static build that any ordinary web host can serve, at the root or in a subfolder. No server code, no special headers, no outside services while playing.
- WebGL2 is enough to play. If it's missing, show a clear message.
- Use Three.js's standard `WebGLRenderer` and built-in materials in stage 1, with no custom shaders. Custom shaders written for it don't work in `WebGPURenderer`, so stage 2 decides which renderer we use from then on.
- Units are metres, kilograms, seconds and newtons. Y is up.
- Out of scope: multiplayer, accounts, money, progression, mobile and touch.

## Computers it must run on

- **Main target.** A MacBook Air M4 with the 8-core GPU, in Safari and Chrome, at 60 fps. It has no fan, so it must still hold 60 fps after 20 minutes.
- **Also at 60 fps.** A Linux desktop with a GTX 1050 Ti.
- **Reduced quality, steady 30 fps or more.** A Windows laptop with integrated graphics such as Intel Iris Xe.
- Current versions of Chrome, Edge, Safari and Firefox.

Draw at most 1920 x 1080 pixels' worth to begin with, whatever the screen's own resolution. From stage 2, lower that only after sustained missed frames, and raise it again when there's room.

On a 60 Hz screen, the time between frames reads about 16.7 ms even when the computer is half idle, so don't use it to judge spare capacity. Measure physics, drawing calls and GPU time separately where the browser allows. A physics step should stay under 0.5 ms. Treat that as a reason to investigate, not a reason to fail a stage.

Stage 1 needs only a frame time and physics time counter. From stage 2, add a hidden performance readout that reports the last five minutes: median and 95th percentile frame time, share of frames over 20 ms, and the resolution used. Fewer than 5% over 20 ms is the goal. You probably can't test on a MacBook Air, so give me a short checklist to run there. Never report a result for a computer you didn't use.

## Controls

MacBook players have a trackpad, so the game must be fully playable from the keyboard alone.

| | Keyboard | Gamepad, from stage 3 |
|---|---|---|
| Steer kite | Left and right arrows | Right stick left and right |
| Power up or down | Up and down arrows | Right stick up and down |
| Edge the board | A and D | Left stick left and right |
| Weight forward or back | W and S | Left stick up and down |
| Crouch, release to pop | Space | A |
| Restart | R | Menu |
| Let go of the rope, stage 1 only | X | |

Add an optional pointer mode for mouse or trackpad. In stage 3, the kite steers itself toward the spot in the sky under the pointer. In stage 6, the surfer carves toward the pointer. Use the pointer's position on screen, so a trackpad never needs repeated swipes.

- Keys are on or off, so ramp them into smooth values, timed by the simulation. The ramps are part of the feel.
- Start play and sound from a click or key press, because browsers block sound until then.
- Mapped keys must not scroll the page. Leave browser shortcuts alone.
- When the tab is hidden or loses focus, pause and release every held key.
- Restart takes under a second.
- Some laptop keyboards drop keys when several are held. Include steering, edging, power and crouching together in the checklist you give me.

Beginner assists are on by default and can each be switched off: steadier carving and landing absorption from stage 1, kite parking and stall recovery from stage 3. Assists act only through the same controls the player has. They never push the board or rider directly. Landing absorption bends the legs and stands back up slowly, so it never sets off a pop.

## How the code is split

- `src/sim` holds the physics. It imports nothing from Three.js or the browser, and runs in Node. A test enforces this.
- `src/render` draws the simulation's state and never changes it.
- `src/input` turns devices into one small set of control values, recorded on every physics step.
- `src/app` connects them.

Physics runs at a fixed 120 steps a second, and drawing blends between the last two steps. Allow enough steps per frame for a computer running at 30 fps. After a long stall, drop the extra time and count it.

Keep the handling numbers in one file, each with its unit and a short note. Show them in a live tuning panel, where I can copy and paste the full set as text.

## Physics

These are starting points. Change the model if the ride is better for it, and tell me what you changed and why.

**The main rule.** Motion comes from forces. Never set the board's or rider's speed or rotation directly while riding.

**Water.** The physics asks one function about the water. `sample(point, time)` returns how deep the point is, which way is out, and how fast the water is moving there. This works for flat water, swell, and the inside of a barrel, where there is water above and below. Return the speed of the water, not of the wave's shape. In open swell the shape travels much faster than the water. At a breaking lip, the water catches up with it.

**Board.** A rigid body that moves and rotates freely. Spread about 30 sample points over the bottom and rails, each with a position, a direction and a share of the board's area and volume. At each point, use its own speed relative to the water, including the board's rotation. Apply the forces there, so they also turn the board. Blend contact smoothly as points enter and leave the water.

The forces are planing lift, drag, buoyancy, and sideways grip from the sunken rail and the fins. Grip builds, peaks, then lets go gradually. Leaning on a rail and shifting weight must turn the board through these forces, with no separate steering force. Doubling the number of points should barely change the ride.

Start with a 1.78 m, 28 litre surfboard. Length, width, volume, rocker and fins are settings. A board this size can't float a standing rider. It holds them up only at speed, so when they slow down, it sinks and they settle into the water.

**Rider.** A 75 kg mass above the board, with two feet at separate places on it. A and D shift the rider sideways to press a rail down. W and S move weight between the feet. Space bends the legs, and letting go extends them. The legs and ankles always work to hold the stance the player asks for, within limits on travel, force and power. This is how a person stands, not an assist, so the rider must stay up with every assist off. Every push on the rider pushes back on the board. The feet stay attached until a crash. In the water, the rider floats and drags.

**Crashing.** The rider crashes when their upper body hits the water, the board flips too far to save, or a landing is harder than the legs can take. The feet and the rope come loose, and the rider tumbles. R restarts at once, and the game restarts by itself after 3 seconds. Slowing down until the board sinks is not a crash. Getting up again from the water can wait until stage 3.

**Kite, from stage 3.** A 12 square metre kite on 24 m lines, in 18 knots of wind, which is 9.3 m/s. While the lines are tight, it moves on a sphere around the rider. It turns faster the faster it flies. Work out lift and drag from the wind the kite feels, including its own motion and the rider's. Line pull is whatever force keeps the lines at full length. If that would be negative, the lines are slack until they tighten again. Solve the kite, lines, rider and board together so the pull never lags a step.

**Waves, from stage 4.** One shared list of waves drives the physics and the picture. The picture may add ripples too small for the board to feel, and nothing else. Pick waves by how much they change the slope and flow under the board, not only by height. A list like this can't make a barrel. In stage 6, a separate breaking wave with its own overhanging shape blends into the swell, and `sample` covers both. Leave room for that in stage 4.

**Rough checks, not targets to force.** The rider weighs 736 N. A parked kite pulls a standing rider with several hundred newtons, and a powered dive can multiply that. A 5 m jump lasts about 2 seconds with no help from the kite, and longer with it.

**Energy.** From stage 1, compare the change in the system's energy with the work done by the rope, water, wind and legs, and the losses to drag and damping. Report the leftover error. A huge jump that comes from a calculation error is a bug, even if it looks great.

## Feedback the player needs

Speed and grip can't be felt on blank water. From stage 1, add a readable water texture, a wake, spray that scales with force, wind and water sound, and a camera that reacts to speed. Keep it plain. The rider can be a simple mannequin.

## Stages

1. **Board behind a tow rope.** Flat water. The tow point moves in a straight line, 2.5 m above the water, at 8 m/s. The up and down arrows change that from 0 to 14 m/s. An 18 m rope that doesn't stretch pulls at the rider's harness, about 1 m above the board, and only when tight. Solve the rope together with the rider and board, not as a stiff spring. Start already riding, straight behind the tow point. Include carving, sliding, stopping, popping and crashing. *Done when* I can do each of those on purpose, and I want to keep riding.
2. **Look test.** Throwaway code in its own folder: a patch of realistic ocean and one frozen breaking wave, seen from rider height, with stand-ins for the cost of the rider, wake and spray. Try it with both Three.js renderers, compare looks and speed, and recommend one. It must still look good on WebGL2. *Done when* I've run it for 20 minutes on a MacBook Air in Safari and Chrome, and agreed a target look and a renderer. Only then delete the code. Keep the screenshots, the numbers and a note on how the water was made in `docs/look-target.md`.
3. **Kite.** Steady wind, kite, assists, starting from the water, riding upwind. Add gamepad and pointer mode. *Done when* I can ride upwind in both directions and get back to where I started.
4. **Swell.** Rolling swell and chop. *Done when* I can cross crests and ride a swell with the kite, and small waves never launch me by accident.
5. **Jumps.** Sending the kite, slack lines, gusts, loops and landings. *Done when* I can repeat a jump on purpose, and a bad landing feels like my fault.
6. **Surfing.** No kite. Breaking waves shaped by hand, changing from swell to steep face to throwing lip to whitewater as the break travels along the wave. No two waves are the same. Waves come in sets, and one key puts you on the next one. Pumping works because of the board, rail and leg physics, with no hidden boost. Test that good pumping beats standing still on the same wave. *Done when* I can catch a wave, pump for speed, cut back, ride a barrel, and want one more wave.
7. **Looks.** Realistic water, foam, spray, light, rider animation and beaches. *Done when* it matches the look from stage 2, still meets the frame rates above, and every physics test still passes.

## Prove each stage

Automated tests, run in Node:

- Record the controls on every physics step, with the starting state, settings and random seed. Replay the same number of steps with drawing at 30, 60 and 144 fps. The final state is exactly the same. Compare after equal steps, not equal seconds, because rounding can leave 144 fps one step behind.
- Ten simulated minutes of random, rough riding at a fixed 8 m/s tow never produces a broken number, a speed over 25 m/s, or a rope stretched by more than 1%. Leave out letting go of the rope, and restart straight after each crash, so most of that time is spent riding.
- With no rope, wind or waves, and legs that only damp, total energy never rises beyond the calculation error. Test it from an 8 m/s glide and from a board released under water. Count the energy stored in the water the board pushes aside, or a correct build will fail.

For stage 1, also test that:

- with every assist off, a rider who does nothing planes steadily for 30 seconds without a growing wobble
- left and right edge turn the board opposite ways, by the same amount
- a harder edge can break grip, and easing off brings it back
- letting go of the rope brings the rider below 0.5 m/s
- a timed crouch and release gets the board into the air, even if only a little, and doing nothing doesn't
- leaning much too far causes a crash that frees the feet and rope, and restarting gives a clean ride

Report the steady speed, the tightest turn in a full carve, the biggest slide angle and the best pop height. Later stages add their own tests in the same spirit.

Then run the real game in a browser, play it with scripted input, take screenshots, check for errors, and measure performance.

You can't judge feel. I can. When the tests pass and the game runs, stop and tell me:

- how to start it, and what to try
- what you measured, on which computer
- what you think feels wrong, and which three numbers I should play with first
- anything you changed from this prompt

If fixing one move keeps breaking another, find out why the two are linked before tuning further. If the model is the cause, change the model.

## How to work

- Start a git repository if there isn't one, and commit in small working steps.
- Choose sensible defaults for small things and tell me. Ask me only when the answer changes what gets built.
- Build only what the current stage needs.
