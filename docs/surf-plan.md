# Surf plan

Draft, 23 December 2026, by Claude and Astra. Waiting for approval. Nothing here is built.

Kooks becomes a wave surfing game first. The kite is parked: its switch goes away and its code stays. The tow rope stays as a practice mode, because its turns are the feel we want to keep. Once this is approved, it replaces the stage order in [build-prompt.md](build-prompt.md). The rules there on computers, tests and how the code is split still hold.

## How we work this time

The kite passed about 200 tests and two reviews, and was still bad to play. So:

- Every step ends with something to play and one question. The next step waits for the answer.
- The first version of each step is rough and early.
- Tests catch broken physics. They don't decide whether it feels good.
- If two rounds of tuning keep trading one move against another, we change the model.

## What we tested

Today's board on a wave wall that moves but never breaks, with no rope:

| Test | Result |
|---|---|
| No keys, faces up to 28 degrees | Rides on for the full 20 s, at about 7 m/s |
| Gentle lines up and down the face | Rides on, at 8 to 9 m/s. Moving up and down already gives speed |
| Bigger turns, 40 degrees up and down | Goes over the back of the wave after two turns, in all 48 tries |
| Faces of 36 degrees and more | Most rides end within a few seconds. The cause isn't settled, and part may be how the test starts |
| Vertical face (Astra) | The physics breaks down at once |

These used a scripted rider. A person may do better or worse.

## What's missing

### Physics

1. **A wave that breaks.** Today's sea is gentle swell. It needs a face that steepens, a lip, whitewater, and a break that travels along the wave.
2. **Tighter turns.** A full carve is about 9 m in radius. The face of a 1.5 to 2 m wave is only 3 to 5 m from top to bottom, so big turns don't fit. This matters most for feel, because the turns are the part that's liked.
3. **A rider who stands on a slope.** Much of the balance code works from level ground and averages the water over 4 m. On a wave, that mixes the bottom, the face and the top. The rider has to balance against the water under the board, with gravity still pointing down.
4. **Legs that push by degrees.** Letting go of Space always gives a full jump. Pumping and turning need small pushes too.
5. **No rope leftovers.** Without a rope, the rider sits back when slow, spins the board on a timer and leans less on swell. S also brakes. All of that was made for flat water and gets in the way here.
6. **Water above you.** A barrel needs the physics to tell the water you ride on from the lip over your head. This can wait until step 5.

### Mechanics

| | Moves |
|---|---|
| First fun ride | Hold a line high or low, bottom turn, top turn, cutback, gain speed by pumping, restart at once |
| Next | Catch the wave, wipe out and get the next one, floater, stall, barrel |
| Later | Airs, sets of different waves, scoring, paddling back out |

### Keys

| Key | On a wave |
|---|---|
| A and D | Lean on an edge, as now |
| W | Weight forward: faster, and a longer line |
| S | Weight on the tail: tighter turns with an edge, stall on its own |
| Space | Bend the legs. Letting go pushes, and a deeper bend pushes harder |
| R | Same wave again |
| N | Next wave, from step 4 |

## How to build the wave

| Way | For | Against |
|---|---|---|
| A moving hill, one height for each spot | Quick to build. Enough for turns | Can never throw a lip or a barrel |
| **Wave shapes drawn by hand, blended along the wave** | We control the peel, the lip and the barrel, and can vary each wave | Finding the nearest water is harder, and the speed of the water has to be designed too |
| Record a real fluid simulation and play it back | The most lifelike motion | Large files, and hard to vary or to change for feel |

**Our pick:** start with the moving hill in step 1, and replace it with drawn shapes in step 3. Both answer the same question the physics asks now (how deep, which way is out, how fast is the water moving), so the board code doesn't care which one it gets. The picture is drawn from the same shape.

## Steps

| # | Build | Question for you |
|---|---|---|
| 1 | **An endless wave.** Head-high, never breaks. You start standing on it, heading along the face. A new camera shows the top and the bottom of the wave. The rope and kite are out of the way | Can you pick a high or low line, and does it feel like a wave is pushing you? |
| 2 | **Turns that fit the wave.** Tighter turns, a rider who balances on the face, steeper faces, pushes from the legs | Can you link three turns, and is it still the board you liked? |
| 3 | **A wave that breaks.** Steep pocket, whitewater behind you, a slower shoulder ahead. Pumping and cutbacks start to matter | Can you make speed on purpose, and get back to the powerful part? |
| 4 | **Catching and losing it.** Start just ahead of the wave, catch it and stand up. Miss it, nose dive, wipe out, next wave | Does catching it feel earned, and losing it feel fair? |
| 5 | **Lip and barrel.** Stall, tuck in, get out, or float over the top | Can you tell when to stall and when to run? |
| 6 | **Airs, sets and scoring** | Do you want one more wave? |
| 7 | **Looks.** Realistic water, foam, spray, light, beaches | Does it look the way you pictured it? |

Step 1 is the smallest thing worth playing. Steps 1 to 3 together are the first real surfing game.

### Who builds what

Several subagents at once, split so that they don't touch the same files:

- **Step 1:** one builds the wave and its picture. One builds the start, the camera and the surf mode.
- **Step 2:** one builds the rider's balance on slopes, then the tighter turns. One builds test riders that surf by script, to catch falls before a playtest.
- **Step 3:** one builds the breaking wave's shape and water speed. One draws it, with rough foam and spray. One does pumping.

Each step gets one independent review, before it reaches you.

## Biggest risks, first one first

1. **Tight turns change the feel you like.** Step 2 keeps the rope ride as it is and compares the two.
2. **Steep faces throw the rider.** We find the cause before changing anything.
3. **Pumping becomes button mashing.** Good timing has to beat random pressing on the same wave, or the model changes.
4. **The barrel confuses the physics.** Left until step 5, so it can't hold up the fun part.
5. **Speed on a MacBook Air.** The physics asks about the water at least 393 times a step. A drawn wave costs more for each one, so we measure it in step 3. Still untested on any Mac.

## Our choices, easy to change

- A wave of about 2 m, head-high. Smaller leaves little room to turn, and bigger comes later.
- A wave to the right first, then its mirror image.
- A long open wall made for turns comes before barrels and airs.
- You start already standing. Catching the wave comes in step 4.
