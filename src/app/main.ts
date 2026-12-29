import './style.css';
import { Sound } from '../audio/sound.ts';
import { Keyboard } from '../input/keyboard.ts';
import { View } from '../render/view.ts';
import { neutralControls } from '../sim/controls.ts';
import { clamp } from '../sim/math.ts';
import type { Setting } from '../sim/recording.ts';
import { BREAK_IDS, type BreakId } from '../sim/surf/breaks.ts';
import { BOARD_IDS, RIDER_IDS, type BoardId, type RiderId } from '../sim/surf/gear.ts';
import { defaultTuning } from '../sim/tuning.ts';
import { Game } from './game.ts';
import { Hints, type Hint } from './hints.ts';
import { KiteReadout } from './kiteReadout.ts';
import { Menu } from './menu.ts';
import { Meter } from './meter.ts';
import { h } from './page.ts';
import { Panel } from './panel.ts';
import { NAMES } from './season/cast.ts';
import { Progress } from './season/progress.ts';
import { tripFor, type Plan } from './season/plan.ts';
import { Drill } from './season/practice.ts';
import { Run, standingOf } from './season/run.ts';
import { asks } from './season/sessions.ts';
import { rivalOf } from './season/story.ts';
import { again, called, callout, direction, earned, ended, hinted, paddling, standing, timing } from './words.ts';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = find<HTMLCanvasElement>('view');
const message = find('message');
const score = find('score');
const told = find('told');
const after = find('after');
const move = find('move');
const pushed = find('timing');
const hint = find('hint');
const star = find('star');
const worth = find('worth');
const panel = find('session');
/** The name of a move, and a goal that was met, stay up this long, ms. */
const MOVE_SHOWN = 1500;
const STAR_SHOWN = 3200;
/** How a push was timed stays up this long, ms. */
const PUSH_SHOWN = 650;
/** What this browser remembers: the hints the player no longer needs, and the season. */
const LEARNED = 'kooks-learned';
const SEASON = 'kooks-season';
const panelBox = find('panel');
const panelButton = find<HTMLButtonElement>('panel-button');

function stopWith(text: string): void {
  document.body.dataset.state = 'broken';
  find('broken').hidden = false;
  find('broken').textContent = text;
}

if (!document.createElement('canvas').getContext('webgl2')) {
  stopWith('This browser can’t draw the game. It needs WebGL2, so try a current version of Chrome, Edge, Safari or Firefox, and check that hardware acceleration is on.');
} else {
  start();
}

/** A browser can refuse to remember things. The game then starts over on the next visit, and nothing breaks. */
function read(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}
function keep(name: string, text: string): void {
  try {
    localStorage.setItem(name, text);
  } catch {
    // Nothing to do about it.
  }
}

function hintsLearned(): Hint[] {
  try {
    const known: unknown = JSON.parse(read(LEARNED) ?? '[]');
    return Array.isArray(known) ? known : [];
  } catch {
    return [];
  }
}

/** For trying things out: ?ride=jetty/teo/fish skips the menus and surfs there. */
function shortcut(): { place: BreakId; rider: RiderId; board: BoardId } | null {
  const [place, rider = 'maya', board = 'shortboard'] = (new URLSearchParams(location.search).get('ride') ?? '').split('/');
  const known = BREAK_IDS.includes(place as BreakId) && RIDER_IDS.includes(rider as RiderId) && BOARD_IDS.includes(board as BoardId);
  return known ? { place: place as BreakId, rider: rider as RiderId, board: board as BoardId } : null;
}

function start(): void {
  const game = new Game(defaultTuning(), { steadyCarving: true, softLanding: true, kiteParking: true, stallRecovery: true });
  game.hints = new Hints(hintsLearned(), () => keep(LEARNED, JSON.stringify([...game.hints.done])));
  const progress = Progress.load(read(SEASON));
  const view = new View(canvas, game.tuning, game.switches.surf);
  const keyboard = new Keyboard();
  const sound = new Sound();
  const meter = new Meter(find('meter'));
  const speed = find('speed');
  const pull = find('pull');
  const kiteReadout = new KiteReadout(pull, find('wind'), find('wind-arrow'), find('kite-marker'));
  type State = 'menu' | 'playing' | 'paused' | 'broken';
  let state: State = 'menu';
  let last = 0;
  /** The picture under a pause has to be drawn again. */
  let stale = false;
  const quick = shortcut();

  function change(key: Setting, value: number): boolean {
    const fresh = game.change(key, value);
    showWhatWorks();
    // A surfboard curves up more at the ends than the one on the rope.
    if (fresh) view.rebuild(game.tuning, game.switches.surf);
    stale = true;
    return fresh;
  }

  const settings = new Panel(panelBox, game.tuning, game.assists, {
    change,
    sound: (on) => (sound.on = on),
    lighter: (on) => view.lighter(on),
    ride: () => JSON.stringify(game.recording),
  });

  /** Shows only the buttons and settings that do something on this kind of ride. */
  function showWhatWorks(): void {
    const ride = game.switches.surf ? 'surf' : game.switches.kite ? 'kite' : 'rope';
    for (const part of document.querySelectorAll<HTMLElement>('[data-for]')) part.hidden = !part.dataset.for!.split(' ').includes(ride);
  }
  showWhatWorks();

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const setCalm = () => (view.chase.calm = calm.matches);
  calm.addEventListener('change', setCalm);
  setCalm();

  function go(next: State): void {
    if (state === 'broken') return;
    state = next;
    stale = true;
    document.body.dataset.state = next;
    keyboard.releaseAll();
    keyboard.enabled = next === 'playing';
    game.stepper.reset();
    meter.reset();
    last = 0;
    if (next === 'playing') {
      menu.close();
      sound.start();
      // The keys belong to the ride now, not to the button that began it.
      (document.activeElement as HTMLElement | null)?.blur();
    } else sound.update(null);
  }

  function pause(): void {
    if (state !== 'playing') return;
    go('paused');
    menu.pause(game.run?.session ?? null, game.run?.met ?? [], !game.switches.surf, game.drill);
  }

  function toggleSettings(): void {
    panelBox.hidden = !panelBox.hidden;
    panelButton.setAttribute('aria-expanded', String(!panelBox.hidden));
  }

  /** What is ready to be ridden, so that reading the goals again doesn't make the wave again. */
  let ready = '';
  /** Dresses the ride and gets its first wave going. */
  function setOut({ place, session, practice }: Plan, again = false): void {
    const { rider, board } = progress;
    const wanted = [place, session?.id, practice?.id, rider, board].join();
    if (!again && wanted === ready) return;
    ready = wanted;
    game.switches.surf = true;
    game.equip(rider, board);
    settings.refresh();
    view.dress({ rider, board, place });
    game.setOut(tripFor({ place, session, practice }), session && new Run(session), practice ? new Drill(practice) : null);
    view.rebuild(game.tuning, true);
    showWhatWorks();
    announced = undefined;
    movedAt = starredAt = -Infinity;
    drawn = '';
  }

  /** A ride from a shortcut isn't part of the season. */
  const store = (text: string) => {
    if (!quick) keep(SEASON, text);
  };
  const save = () => store(progress.save());
  /** Goals count from the moment they are met, even if the page is closed before the session is over. */
  function saveSoFar(): void {
    const { run } = game;
    if (!run) return save();
    const copy = Progress.load(progress.save());
    copy.finish(run.result);
    store(copy.save());
  }

  const menu = new Menu(find('menu'), progress, {
    prepare: setOut,
    start(plan) {
      // A ride that is ready and hasn't begun is the one to take.
      setOut(plan, game.finished || game.world.time > 0);
      go('playing');
    },
    resume: () => go('playing'),
    leave() {
      if (game.run) progress.finish(game.run.result);
      game.run = game.drill = null;
      save();
      idle();
      go('menu');
    },
    rope() {
      ready = '';
      game.run = game.drill = null;
      game.finished = false;
      game.equip('maya', 'shortboard');
      settings.refresh();
      view.dress({ rider: 'maya', board: 'shortboard', place: null });
      change('surf', 0);
      go('playing');
    },
    settings: toggleSettings,
    picked: save,
    tick: () => sound.chime('tick'),
  });

  /** The ride that goes on behind the title. */
  function idle(): void {
    setOut({ place: progress.next.place, session: null }, true);
    ready = '';
    game.hints.on = false;
  }

  let starredAt = -Infinity;
  const rival = () => (game.run?.session.rival ? NAMES[rivalOf(game.run.session.rival.who, progress.rider)] : '');
  game.onGoals = (goals) => {
    if (state !== 'playing') return;
    write(star, `★ ${goals.map((goal) => asks(goal, rival())).join('\n★ ')}`);
    starredAt = performance.now();
    sound.chime('goal');
    saveSoFar();
  };
  let pushedAt = -Infinity;
  let rode = -1;
  game.onPush = (push) => {
    if (state !== 'playing') return;
    write(pushed, timing(push, push.move === 'pump' ? game.rhythm.row : 0));
    pushed.classList.toggle('good', push.timing === 'good');
    pushedAt = performance.now();
    if (push.timing === 'good' && push.move === 'pump') sound.pump(game.rhythm.row);
  };
  let firstTime = false;
  game.onPractised = ({ practice }) => {
    if (state !== 'playing') return;
    firstTime = !progress.practised.has(practice.id);
    progress.practised.add(practice.id);
    save();
    game.hints.know(practice.id);
    write(star, `★ ${practice.asks}`);
    starredAt = performance.now();
    sound.chime('goal');
  };
  function endPractice(drill: Drill): void {
    ready = '';
    go('menu');
    menu.practised(drill, firstTime);
  }
  /** Whether the ride that just ended was the best one here. */
  let bestHere = false;
  game.onRide = ({ score: points }) => {
    bestHere = false;
    // Every wave of a session is kept, even if the page is closed before the last one.
    if (state === 'playing' && game.run && points !== null) saveSoFar();
    if (state !== 'playing' || game.run || game.drill || !game.place || points === null) return;
    bestHere = progress.records.has(game.place);
    bestHere = progress.surfed(game.place, points) && bestHere;
    save();
  };

  function endSession(run: Run): void {
    const news = progress.finish(run.result);
    save();
    ready = '';
    go('menu');
    sound.chime(run.met[0] ? 'won' : 'lost');
    menu.result(run, news);
  }

  const wavesButton = find<HTMLButtonElement>('waves-button');
  function flipWaves(): void {
    if (wavesButton.hidden) return;
    change('waves', game.switches.waves ? 0 : 1);
    wavesButton.setAttribute('aria-pressed', String(game.switches.waves));
  }
  // After a mouse click, hand the keyboard back to the game.
  const onClick = (button: HTMLButtonElement, run: () => void) => button.addEventListener('click', (event) => {
    run();
    if (event.detail > 0) button.blur();
  });
  onClick(wavesButton, flipWaves);
  onClick(panelButton, toggleSettings);
  onClick(find<HTMLButtonElement>('pause-button'), pause);

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || state === 'broken') return;
    if (event.target instanceof Element && event.target.closest('input, textarea')) return;
    if (event.code === 'KeyT') toggleSettings();
    else if (state === 'playing' && event.code === 'KeyV') flipWaves();
    else if (state === 'playing' && event.code === 'Escape') pause();
  });
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  window.addEventListener('resize', () => {
    view.resize();
    stale = true;
  });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    menu.close();
    go('paused');
    state = 'broken';
    stopWith('The graphics card stopped responding. Reload the page to carry on.');
  });

  const neutral = neutralControls();
  const said = new Map<HTMLElement, string>();
  /** Touches the page only when there is something new to say. */
  function write(where: HTMLElement, text: string): void {
    if (said.get(where) === text) return;
    said.set(where, text);
    where.textContent = text;
  }
  let announced: ReturnType<typeof callout>;
  let movedAt = -Infinity;
  /** What the ride was worth before the last move. */
  let before = 0;
  function callMoves(now: number): void {
    const latest = callout(game.judge.moves);
    const { soFar } = game.judge;
    if (latest !== announced) {
      announced = latest;
      if (latest) {
        const more = soFar - before;
        write(move, `${called(latest)}${more >= 0.1 ? `  +${more.toFixed(1)}` : ''}`);
        sound.chime('move');
      }
      movedAt = latest ? now : -Infinity;
    }
    before = soFar;
    move.classList.toggle('shown', now - movedAt < MOVE_SHOWN && !game.watch.ending);
    star.classList.toggle('shown', now - starredAt < STAR_SHOWN);
  }

  /** What the session panel says, so it is only made again when that changes. */
  let drawn = '';
  function drawSession(): void {
    const { run, drill, judge, world } = game;
    panel.hidden = !run && !drill;
    if (drill) {
      const { practice, have, done } = drill;
      const now = `${practice.id} ${have}`;
      if (now === drawn) return;
      drawn = now;
      panel.replaceChildren(h('p', { class: 'title' }, h('b', {}, practice.name), ' Practice'),
        h('ul', {}, h('li', { class: done ? 'done' : null }, h('span', { class: `star${done ? ' done' : ''}`, 'aria-hidden': 'true' }, '★'), practice.asks, practice.need > 1 && h('small', {}, `${have} of ${practice.need}`))));
    }
    if (!run) return;
    const { session, met } = run;
    const riding = judge.ride ? null : judge;
    const lines = session.goals.map((goal, i) => {
      const { have, need } = standingOf(goal, riding?.seconds ?? 0, riding?.moves ?? [], world.wave?.side ?? 1);
      return { text: asks(goal, rival()), done: met[i], count: met[i] || need < 2 ? '' : goal.kind === 'ride' ? `${have} s` : `${have} of ${need}` };
    });
    const heat = session.rival && { mine: run.total.toFixed(1), theirs: run.rivalTotal.toFixed(1), need: run.over ? null : run.needed };
    const now = JSON.stringify([session.id, run.wave, lines, heat]);
    if (now === drawn) return;
    drawn = now;
    panel.replaceChildren(
      h('p', { class: 'title' }, h('b', {}, session.name), ` Wave ${run.wave} of ${session.waves}`),
      ...(heat ? [h('p', { class: 'heat' }, h('span', {}, 'You ', h('b', {}, heat.mine)), h('span', {}, `${rival()} `, h('b', {}, heat.theirs))),
        h('p', { class: 'need' }, run.over ? (run.tied ? `A tie. ${rival()} keeps it` : run.total > run.rivalTotal ? `You beat ${rival()}` : `${rival()} wins`) : run.scores.length === 0 ? 'Best two waves count' : heat.need === null ? (run.total > run.rivalTotal ? 'You’re ahead' : 'You need two good ones') : `You need ${heat.need.toFixed(1)} to lead`)] : []),
      h('ul', {}, ...lines.map(({ text, done, count }) => h('li', { class: done ? 'done' : null }, h('span', { class: `star${done ? ' done' : ''}`, 'aria-hidden': 'true' }, '★'), text, count && h('small', {}, count)))),
    );
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (state === 'broken') return;
    const took = last ? now - last : 0;
    last = now;
    const dt = Math.min(0.1, took / 1000);
    for (const sheet of game.waves.ready) view.prepare(sheet);
    if (state !== 'playing' && menu.behind !== 'ride') {
      if (menu.behind !== 'nothing') view.show(menu.behind, dt);
      return;
    }
    if (state === 'paused') {
      // Nothing moves, so one picture is enough until something changes.
      if (stale) view.render(game.pose, 0);
      stale = false;
      return;
    }
    game.frame(took / 1000, () => (state === 'playing' ? keyboard.read() : neutral));
    if (state === 'playing' && game.finished && game.run) {
      endSession(game.run);
      return;
    }
    if (state === 'playing' && game.finished && game.drill) {
      endPractice(game.drill);
      return;
    }
    view.render(game.pose, dt);
    if (state === 'playing') sound.update(game.pose);
    if (took) meter.add(took, game.physicsTime, game.physicsSteps, game.stepper.dropped);

    const { pose, world, watch, visit, run, drill } = game;
    write(speed, String(Math.round(pose.speed * 3.6)));
    write(worth, pose.wave && game.judge.seconds > 2 ? `This ride ${game.judge.soFar.toFixed(1)}` : '');
    if (!pose.kite) {
      const text = pose.wave ? (run || drill ? '' : standing(world, visit)) : pose.roped ? `Tow ${world.towSpeed.toFixed(1)} m/s` : 'Rope let go';
      // The kite writes here too, so this looks at the page itself.
      if (pull.textContent !== text) pull.textContent = text;
    }
    kiteReadout.update(game, view, state === 'playing');
    const { ride } = game.judge;
    const points = watch.ending && ride && ride.score !== null ? ride.score.toFixed(1) : '';
    const text = watch.ending ? ended(watch.ending, world) : paddling(world, watch.caught) || direction(world, game.judge.seconds) || kiteReadout.advice(game);
    write(score, points && `${points} out of 10`);
    write(told, text);
    const better = !run && (bestHere ? '. Your best here yet' : '');
    write(after, watch.ending ? [points && ride && `${earned(ride)}${better || ''}`, drill?.done ? 'That’s all it takes' : again(world, visit, run, rival())].filter(Boolean).join('\n') : '');
    message.hidden = !text;
    write(hint, text ? '' : drill && world.mode === 'riding' ? drill.advice : game.hints.now ? hinted(game.hints.now, world) : '');
    // What was said on the last ride has nothing to do with this one.
    if (world.restarts !== rode) pushedAt = -Infinity;
    rode = world.restarts;
    const fresh = now - pushedAt < PUSH_SHOWN && !watch.ending;
    pushed.classList.toggle('shown', fresh);
    if (fresh) {
      const { x, y } = view.findRider(pose);
      const [across, down, wide] = [(0.5 + x / 2) * innerWidth, (0.5 - y / 2) * innerHeight - 40, pushed.offsetWidth];
      // Behind the surfer, or on the other side where there is no room for it.
      const left = across + 46 + wide > innerWidth - 8 ? across - 46 - wide : across + 46;
      pushed.style.transform = `translate(${Math.max(8, left).toFixed(0)}px, ${clamp(down, 8, innerHeight - 40).toFixed(0)}px)`;
    }
    callMoves(now);
    drawSession();
  }

  if (quick) {
    Object.assign(progress, { rider: quick.rider, board: quick.board });
    setOut({ place: quick.place, session: null });
    go('playing');
  } else {
    idle();
    document.body.dataset.state = 'menu';
    menu.title();
  }
  requestAnimationFrame(frame);
}
