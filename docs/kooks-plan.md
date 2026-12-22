# Kooks plan

Draft, 22 December 2026. Argued out between Claude and Astra over three rounds. Nothing is built yet.

The instructions to build from are in [build-prompt.md](build-prompt.md), which is newer. Where the two differ, the build prompt wins. The main changes since this plan: a MacBook Air M4 is the main target, the keyboard is the default control because MacBooks have trackpads, and True Surf is an inspiration.

## What Filip asked for

- A 3D game, playable in a desktop browser first. Mobile maybe later.
- Kitesurfing first, on a surf-style board. Wave surfing is the second discipline, or possibly the first.
- Physics that feel really nice before any work on looks.
- Water and surf that end up super realistic.

Everything below is our proposal.

## Order: tow, kite, swell, jumps, breaking waves

Kiting and surfing share the board, the rider's balance and the water. So the first thing to build is a board pulled by a rope. The kite then replaces the rope, and later a wave replaces the kite.

We considered building surfing first. One endless wave needs fewer controls and no kite, and it tests the look you care about most. But in surfing the wave is the ground, the engine and the level all at once. If the board felt bad, we couldn't tell whether the board or the wave was at fault. Kiting works on simple water, so it lets us fix the board first.

## Stages

Each stage ends when its test passes.

| # | Build | Done when |
|---|---|---|
| 1 | Board behind a tow rope on flat water, with bending legs, carving, wake, spray and sound | You can carve, stop and pop on purpose, and want to keep riding |
| 2 | Throwaway look test: a patch of ocean and one frozen breaking wave | We know the frame rate at 1080p on your graphics card and agree on a target look |
| 3 | Kite in steady wind, with beginner assists | You can ride upwind in both directions. First test with outside players |
| 4 | Swell and chop | You can cross crests and ride a swell with the kite, with no fake launches |
| 5 | Jumps, slack lines, gusts, loops, landings | Jumps are repeatable and landings feel fair. Second test with outside players |
| 6 | Breaking waves | You can surf with no kite, pump for speed and cut back |
| 7 | Realistic water, rider animation, beaches | It matches the look agreed in stage 2, and the physics tests still pass |

Stage 2 comes early because realistic water is the biggest technical unknown. Its code gets deleted afterwards.

## Physics

- **Our own code, in plain TypeScript.** Rider, board and kite are solved together in one step, 120 times a second. It runs without graphics, so automated tests can drive it. We add a physics library when there are beaches, piers or ragdolls to hit.
- **Board.** It moves and rotates freely. About 30 points on the underside each feel lift, drag and sideways grip, based on how fast the water moves past them. Length, volume and fin are settings, so a surfboard and a paddle board use the same code.
- **Rider.** A weight on springy legs that can lean. The legs have limited strength, or players could pump for unlimited speed.
- **Kite.** It flies on a sphere whose radius is the line length, and turns faster the faster it flies. Line pull comes from keeping the line at full length, so a diving kite pulls harder than a parked one. If the pull would drop below zero, the lines go slack.
- **Water.** The physics asks one function for height, slope and flow at any point. It must allow several heights at one spot, because a barrel has water above and below you.
- **Waves.** One shared list of waves drives both the physics and the picture, so the board never floats above the water you see. The graphics add only ripples too small for the board to feel.

## Controls

| | Mouse and keyboard | Gamepad |
|---|---|---|
| Steer kite | Mouse left and right | Right stick left and right |
| Power up or down | Mouse up and down | Right stick up and down |
| Edge the board | A and D | Left stick left and right |
| Weight forward or back | W and S | Left stick up and down |
| Crouch, release to pop | Space | A button |

Beginners start with edging and kite steering only. The game handles kite parking, stall recovery, front and back balance, and landing absorption until they turn that off.

## Technology

TypeScript, Vite and Three.js. The basic version runs on WebGL2, which works everywhere. The realistic water targets WebGPU, a newer browser graphics system, and other browsers get a plainer sea.

## Checks at every stage

- The same recorded input gives the same ride at 30, 60 and 144 frames per second.
- Ten minutes of rough riding without the simulation blowing up.
- Energy is tracked from the start, so a great jump can't secretly be a bug.
- A physics step should take under 0.5 ms. This is a target. A fun game at 0.7 ms still moves on.
- If fixing one move keeps breaking another for two rounds of tuning, change the model instead of the numbers.

## Limits we know about

- A full simulation of breaking ocean waves, with foam and spray, is not realistic in a browser today. That is our judgement. We would shape the breaking waves by hand and layer foam and spray on top.
- The development machine has a GTX 1050 Ti. An open-source browser ocean, [web-ocean](https://github.com/noniv/web-ocean), takes 6 to 8 ms per frame at 1440p on an RTX 5070 Ti, a far faster card, and it has no breaking waves.
- Stable Firefox on Linux did not have WebGPU on by default in the sources we checked ([status page](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)). Chrome 147 or newer lists support for NVIDIA cards on Wayland.

## Left out for now

Multiplayer, accounts, progression, money, mobile, tricks beyond basic jumps and loops.

## Open question

What "kite with paddle board" means: a kite on a surfboard, or on a big stand-up paddle board. The plan assumes a surfboard.
