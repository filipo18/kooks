import type { RiderId } from '../../sim/surf/gear.ts';
import type { Voice } from './cast.ts';

/** Something somebody says. {name} is the surfer being played, and {rival} the one they are up against. */
export interface Line {
  who: Voice | 'rival';
  text: string;
}
interface Chapter {
  before: Line[];
  passed: Line[];
  failed: Line[];
}
const mo = (text: string): Line => ({ who: 'mo', text });
const rival = (text: string): Line => ({ who: 'rival', text });

/** What is said round each session. Mo calls the player kook until the very end. */
export const STORY: Record<string, Chapter> = {
  'nursery-1': {
    before: [
      mo('You’re dripping on my floor, kook. That’s what we call someone who can’t surf. Don’t take it personally. Take it as information.'),
      mo('See the wall? Forty-one names. Everyone who ever rode The Widow. She breaks once a year, in the last big swell of winter.'),
      mo('You want to be forty-two. They all do. So go down to The Nursery, and stand up on something that can’t hurt you.'),
    ],
    passed: [mo('You stood up. You looked like a dropped pie, but you stood up. Come back tomorrow.')],
    failed: [mo('The sea will be there tomorrow. So will I, unfortunately. Go again.')],
  },
  'nursery-2': {
    before: [mo('Going straight is just falling slowly. Turn up the wave to climb, turn down it for speed. Up, down, up. That’s all surfing is, and nobody ever finishes learning it.')],
    passed: [mo('That was a turn. An ugly one. I’ll have it framed.')],
    failed: [mo('Wait until you’re low, then turn up. Everybody turns too early. I turned too early into two marriages.')],
  },
  'nursery-3': {
    before: [
      { who: 'pip', text: 'Mo says you’re the new kook. I’m eleven. I’ve been surfing since I was five, so I’ve been better than you for more than half my life.' },
      mo('A heat. You each take your waves, the best two count. Try not to cry in front of Pip. Pip keeps a list.'),
    ],
    passed: [
      { who: 'pip', text: 'I had a stomach ache. And the sun was in my eyes. And I let you.' },
      mo('You beat a child. Enjoy it, it’s the last easy thing I’ll send you to. Long Point next.'),
    ],
    failed: [{ who: 'pip', text: 'You’re on the list.' }],
  },
  'point-1': {
    before: [mo('Long Point runs all the way to the harbour if you let it. Most people get bored of being careful and fall off. Don’t get bored.')],
    passed: [mo('I finished my tea while you were on that wave. That’s a compliment.')],
    failed: [mo('You ran out in front of it. No wave under you, no ride. Stay near the white water. It only bites a little.')],
  },
  'point-2': {
    before: [mo('When you get too far ahead, turn round and go back to the foam. Then turn again. It’s called a cutback, and it’s the first thing you’ll do that looks like you mean it.')],
    passed: [mo('Somebody on the beach asked me who you were. I said nobody. But they asked.')],
    failed: [mo('Go out on to the shoulder with speed, then hold the turn until you’re looking at where you came from. Longer than feels sensible.')],
  },
  'point-3': {
    before: [
      rival('So you’re the other one. Mo took two of us on this spring and says the wall only has room for one name a year.'),
      rival('No hard feelings. Best two waves?'),
    ],
    passed: [
      rival('All right. That was better than mine, and I hate that I know enough now to see it.'),
      mo('One name a year. I made that up. You were both getting lazy. The Jetty, when the leaves turn.'),
    ],
    failed: [rival('Again tomorrow? I like this. I like it more when I win.')],
  },
  'jetty-1': {
    before: [mo('The Jetty goes both ways and it’s over in a blink. On a left your keys swap: A takes you up, D brings you down. Your body will object.')],
    passed: [mo('Left and right. You’re half as useless as you were.')],
    failed: [mo('Lefts feel like writing with the wrong hand. Then one day they don’t. That day isn’t today.')],
  },
  'jetty-2': {
    before: [
      { who: 'noa', text: 'You’re stopping at the top. Why? The wave stops there. You don’t have to.' },
      { who: 'noa', text: 'Crouch on the way up, turn down just before the lip, and let go while you’re still climbing. Then think of something nice.' },
    ],
    passed: [{ who: 'noa', text: 'See? Nothing up there but you. Now do it when it counts, against me.' }],
    failed: [{ who: 'noa', text: 'You let go too late. Up there is easy. It’s leaving that takes nerve.' }],
  },
  'jetty-3': {
    before: [
      { who: 'noa', text: 'I land about half of what I try. The other half is why nobody sits near me.' },
      mo('Noa’s good waves are very good. Don’t chase them. Put two solid ones down and let the odds do the rest.'),
    ],
    passed: [
      { who: 'noa', text: 'Beaten by somebody patient. Disgusting. Take me with you, I want to see where this goes.' },
      mo('Winter’s coming. Take the Needle. It’s long and it’s fast and it was mine. Razor Shelf doesn’t like short boards.'),
    ],
    failed: [{ who: 'noa', text: 'That was one of the good halves. Come back for the other one.' }],
  },
  'shelf-1': {
    before: [
      { who: 'sal', text: 'Everyone comes to the Shelf and tries to outrun it. Then they wonder why they never see the inside.' },
      { who: 'sal', text: 'Put your weight back. Let the lip come to you. When it covers you, lean forward, stay low, and look at the light.' },
    ],
    passed: [{ who: 'sal', text: 'Quiet in there, isn’t it?' }],
    failed: [{ who: 'sal', text: 'You left. It was just about to begin.' }],
  },
  'shelf-2': {
    before: [{ who: 'sal', text: 'The first time is luck. Go deeper now. The trick is to be slower than you want to be and braver than you are.' }],
    passed: [{ who: 'sal', text: 'I counted. I won’t tell you how long. You’d only try to beat it.' }],
    failed: [{ who: 'sal', text: 'Forty years, and it still shuts on me one time in three. You’re in good company down there.' }],
  },
  'shelf-3': {
    before: [
      { who: 'sal', text: 'I’m number thirty on the wall. I was fifty-one. Everybody else that day was faster than me, and in more of a hurry.' },
      { who: 'sal', text: 'Show me you can wait.' },
    ],
    passed: [
      { who: 'sal', text: 'You didn’t chase a single one. You’re ready. I’ll come along, if you’ll have an old man in the boat.' },
      mo('Kook. Look at the forecast. That red thing in the corner? She’s coming.'),
    ],
    failed: [{ who: 'sal', text: 'You wanted it too much. Sit down. Have some soup. Go again.' }],
  },
  'widow-1': {
    before: [
      mo('There she is. Don’t be clever today. Take the drop, get to the bottom, get out. You’re only saying hello.'),
    ],
    passed: [mo('Your knees are shaking. Good. Mine too, and I was on the boat.')],
    failed: [mo('She does that to everybody the first time. Did it to me too. Rest your arms.')],
  },
  'widow-2': {
    before: [mo('Now use what you were taught. The Nursery’s turns, the Point’s patience, whatever it is Noa does. She’s only a wave. A very large wave with no manners.')],
    passed: [
      mo('That’s it, then. That’s a name for the wall.'),
      mo('Wait with the paint, though. There’s something I have to tell you first.'),
    ],
    failed: [mo('Low and early at the bottom. If you wait to see what she does, she’s already done it.')],
  },
  'widow-3': {
    before: [
      mo('I’ve painted forty-one names on that wall. Did you never look for mine?'),
      mo('Thirty years I’ve watched her from the shed and found somebody braver to send. I’m sixty-eight, and the swell is good, and I’m tired of holding the brush.'),
      mo('So move over, kook. I’m paddling out with you. Best two waves, and don’t you dare go easy.'),
    ],
    passed: [
      mo('Did you see me? Did you SEE me? Oh, you won, yes, well done. But did you see me?'),
      mo('Forty-two: {name}. Forty-three: Mo. Hold the ladder, {name}. And stop dripping on my floor.'),
    ],
    failed: [mo('Beaten by a pensioner. I’m not even sorry. She’s still breaking. Come on, once more.')],
  },
};

/** What Mo says instead when it is Sal who wins, whose name is up there already. */
export const SAL_WINS: Line[] = [
  mo('Did you see me? Did you SEE me? Oh, you won, yes, well done. But did you see me?'),
  mo('Number thirty, Sal. And number forty-two, Sal. Nobody was ever on there twice. Forty-three: Mo. Hold the ladder, old man.'),
];

/** Said when a board or a surfer comes along. */
export const GIFTS = {
  fish: 'Mo leaves a board on your step: the Fish. “It was in the way,” says the note.',
  needle: 'Mo lends you the Needle, her own board for big days.',
  noa: 'Noa surfs with you from now on. You can ride as her.',
  sal: 'Sal surfs with you from now on. You can ride as him.',
} as const;

/** Who a heat is against. Nobody rides against themselves, so the surfer being played is swapped for someone else. */
export function rivalOf(who: Voice, playing: RiderId): Voice {
  if (who === 'teo' || who === playing) return playing === 'maya' ? 'teo' : 'maya';
  return who;
}
