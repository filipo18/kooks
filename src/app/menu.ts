import type { Showing } from '../render/dress.ts';
import type { BreakId } from '../sim/surf/breaks.ts';
import { BOARD_IDS, RIDER_IDS, type BoardId, type RiderId } from '../sim/surf/gear.ts';
import { coastMap } from './coast.ts';
import { h, stars } from './page.ts';
import { GEAR, NAMES, PLACES, SURFERS, TRAITS, type Traits, type Voice } from './season/cast.ts';
import type { Plan } from './season/plan.ts';
import { FOR_FISH, FOR_HEAT, type News, type Progress } from './season/progress.ts';
import { PRACTICE_IDS, practiceBefore, PRACTICES, type Drill, type Practice } from './season/practice.ts';
import type { Run } from './season/run.ts';
import { asks, SESSIONS, sessionsAt, type Session } from './season/sessions.ts';
import { GIFTS, rivalOf, SAL_WINS, STORY, type Line } from './season/story.ts';

export interface MenuActions {
  /** Gets a wave ready while the player reads. */
  prepare(plan: Plan): void;
  start(plan: Plan): void;
  resume(): void;
  /** Ends the ride and forgets it. What was reached in it is kept. */
  leave(): void;
  rope(): void;
  settings(): void;
  /** Something about who rides, or on what, has changed. */
  picked(): void;
  tick(): void;
}

/** Right after a screen comes up by itself, a key pressed for the ride before it does nothing, ms. */
const GRACE = 450;
/** What each practice is called on a button. */
const LEARN: Record<Practice['id'], string> = { pump: 'pumping', air: 'an air' };
/** The names on Mo's wall that can still be read. Sal's is the thirtieth. */
const WALL = ['Ines', 'Big Tom', 'Kalea', 'Little Tom', 'R. Okoro', 'Juno', 'Sal', 'The Postman', 'Ada', 'Nobody Special', 'Wim'];

/**
 * Everything outside a ride. One screen at a time, all of it plain buttons, so mouse, keyboard and screen readers
 * work the same way. The arrow keys and WASD go from button to button.
 */
export class Menu {
  /** What stands behind the menu: someone on the beach, the ride itself, or nothing because the menu covers it all. */
  behind: Showing | 'ride' | 'nothing' = 'ride';
  private readonly root: HTMLElement;
  private readonly progress: Progress;
  private readonly act: MenuActions;
  private place: BreakId;
  private back: (() => void) | null = null;
  /** The session that sent the player to practise first, to go back to. */
  private meant: Session | null = null;
  private readonly told = new Set<string>();
  private readonly down = new Set<string>();
  /** Keys that were already held when this screen came up. They have to be let go before they count. */
  private readonly stale = new Set<string>();
  private since = 0;
  private grace = 0;

  constructor(root: HTMLElement, progress: Progress, act: MenuActions) {
    this.root = root;
    this.progress = progress;
    this.act = act;
    this.place = progress.next.place;
    window.addEventListener('keydown', (event) => this.key(event), true);
    window.addEventListener('keyup', (event) => {
      this.down.delete(event.code);
      if (this.stale.delete(event.code) && this.open) event.preventDefault();
    }, true);
    window.addEventListener('blur', () => {
      this.down.clear();
      this.stale.clear();
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** Puts up a screen. The first button marked data-first has the focus, or else the first of all. */
  private put(kind: string, behind: Menu['behind'], back: (() => void) | null, ...parts: (Node | null | false)[]): void {
    this.behind = behind;
    this.back = back;
    this.stale.clear();
    for (const code of this.down) this.stale.add(code);
    this.since = performance.now();
    this.grace = 0;
    this.root.className = kind;
    this.root.replaceChildren(...parts.filter((part): part is Node => Boolean(part)));
    this.root.hidden = false;
    this.root.scrollTop = 0;
    this.focus('[data-first]') || this.focus('button');
  }

  private focus(which: string): boolean {
    const found = this.root.querySelector<HTMLElement>(which);
    found?.focus({ preventScroll: true });
    return Boolean(found);
  }

  private key(event: KeyboardEvent): void {
    const { code } = event;
    const held = this.down.has(code);
    this.down.add(code);
    if (!this.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest('#panel, #corner')) return;
    const presses = code === 'Enter' || code === 'Space';
    const again = held || event.repeat || this.stale.has(code);
    if ((presses && (again || performance.now() - this.since < this.grace)) || (code === 'Escape' && again)) {
      this.stale.add(code);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (code === 'Escape' && this.back) {
      event.stopPropagation();
      this.back();
      return;
    }
    const step = ['ArrowDown', 'ArrowRight', 'KeyS', 'KeyD'].includes(code) ? 1 : ['ArrowUp', 'ArrowLeft', 'KeyW', 'KeyA'].includes(code) ? -1 : 0;
    if (step) {
      const { activeElement } = document;
      const sideways = ['ArrowRight', 'ArrowLeft', 'KeyD', 'KeyA'].includes(code);
      // Sideways goes along a row of choices and chooses. Up and down goes past it, by way of the one that is chosen.
      const row = sideways ? activeElement?.closest('.row') : null;
      const which = row ? 'button' : 'button:not(:disabled, [aria-checked="false"]), summary';
      const all = [...(row ?? this.root).querySelectorAll<HTMLElement>(which)].filter((one) => one.offsetParent !== null);
      const at = all.indexOf(activeElement as HTMLElement);
      all[at < 0 ? 0 : (at + step + all.length) % all.length]?.focus();
      this.act.tick();
      event.preventDefault();
    }
    // With the focus lost, Enter still goes on.
    if (code === 'Enter' && !this.root.contains(document.activeElement)) this.root.querySelector<HTMLElement>('[data-first]')?.click();
  }

  private button(text: string, run: () => void, more: Record<string, string | boolean | null> = {}): HTMLButtonElement {
    return h('button', { type: 'button', onclick: run, ...more }, text);
  }

  private get me(): Showing {
    return { rider: this.progress.rider, board: this.progress.board, focus: 'rider' };
  }

  title(): void {
    const { progress } = this;
    const go = () => (progress.begun ? this.coast() : this.who());
    this.put('title', 'ride', null,
      h('h1', {}, 'Kooks'),
      h('p', { class: 'lead' }, progress.finished ? 'Your name is on the wall. The waves are still there.' : progress.begun ? `${PLACES[progress.next.place].season}. ${progress.stars} of 45 stars.` : 'One coast, five waves, and until winter to stop being one.'),
      h('div', { class: 'choices' },
        this.button(progress.begun ? 'Back to the coast' : 'Begin the season', go, { 'data-first': true, class: 'main' }),
        this.button('Rope practice', () => this.act.rope()),
        this.button('Settings', () => this.act.settings())),
      this.keys());
  }

  private keys(open = false, roped = false): HTMLElement {
    const row = (keys: string[], text: string) => h('div', {}, h('dt', {}, ...keys.map((key) => h('kbd', {}, key))), h('dd', {}, text));
    if (roped) {
      return h('details', { open }, h('summary', {}, 'Keys'), h('dl', {},
        row(['A', 'D'], 'Lean on an edge to carve'), row(['W', 'S'], 'Weight forward, or back to brake'),
        row(['S', 'D'], 'Hold both to slide. S and A for the other side'), row(['Space'], 'Hold to crouch, let go to pop'),
        row(['↑', '↓'], 'Faster or slower tow'), row(['X'], 'Let go of the rope'),
        row(['V'], 'Waves on or off'), row(['R'], 'Start again'), row(['Esc'], 'Pause')));
    }
    return h('details', { open }, h('summary', {}, 'Keys'), h('dl', {},
      row(['A', 'D'], 'Carve. D up the wave, A down. The other way round on a left'),
      row(['W'], 'Lean forward for speed. To pump, press as you come over the top, let go to float up, and again'),
      row(['S'], 'Stall. With A or D it snaps the board round'),
      row(['Space'], 'Tuck to drive a tighter turn. Let go off the lip to fly'),
      row(['N'], 'Next wave'), row(['R'], 'Same wave again'), row(['Esc'], 'Pause')));
  }

  /** The first question of the season. */
  private who(): void {
    const { progress } = this;
    const about = h('div', { class: 'about', 'aria-live': 'polite' });
    const onwards = this.button('That’s me', () => {
      progress.begun = true;
      this.act.picked();
      this.briefing({ place: 'nursery', session: SESSIONS[0] });
    }, { class: 'main' });
    const row = this.surfers((rider) => {
      progress.rider = rider;
      this.behind = this.me;
      about.replaceChildren(...this.describe(SURFERS[rider]));
      this.act.picked();
    }, () => onwards.focus());
    this.put('choose', this.me, () => this.title(), h('h2', {}, 'Who are you?'), row, about, h('div', { class: 'choices' }, onwards, this.button('Back', () => this.title())));
  }

  /** The surfers as buttons. Going to one is choosing it, and pressing it is being sure. */
  private surfers(choose: (rider: RiderId) => void, sure: () => void): HTMLElement {
    return this.row('Surfer', RIDER_IDS, this.progress.riders, this.progress.rider, (id) => NAMES[id], { noa: 'After The Jetty', sal: 'After Razor Shelf' }, choose, sure);
  }

  private row<T extends string>(label: string, ids: readonly T[], owned: readonly T[], chosen: T, name: (id: T) => string, wait: Partial<Record<T, string>>, choose: (id: T) => void, sure: () => void): HTMLElement {
    const row = h('div', { class: 'row', role: 'radiogroup', 'aria-label': label });
    for (const id of ids) {
      if (!owned.includes(id)) {
        row.append(h('span', { class: 'locked' }, h('span', {}, name(id)), h('small', {}, wait[id] ?? '')));
        continue;
      }
      const pick = () => {
        for (const one of row.querySelectorAll('button')) {
          one.setAttribute('aria-checked', String(one === button));
          one.tabIndex = one === button ? 0 : -1;
        }
        choose(id);
      };
      // A click made with a key has no detail. Then this was the answer, and the next thing is to go on.
      const press = (event: Event) => {
        pick();
        if ((event as MouseEvent).detail === 0) sure();
      };
      const button: HTMLButtonElement = h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(id === chosen), 'data-first': id === chosen, tabindex: id === chosen ? '0' : '-1', onfocus: pick, onclick: press,
      }, name(id));
      row.append(button);
    }
    return row;
  }

  private describe({ name, about, traits, style }: { name: string; about: string; traits: Traits; style?: string }): Node[] {
    return [
      h('h3', {}, name, style ? h('small', {}, style) : null),
      h('p', {}, about),
      h('dl', { class: 'traits' }, ...(Object.keys(TRAITS) as (keyof Traits)[]).map((key) => h('div', {}, h('dt', {}, TRAITS[key]),
        h('dd', { 'aria-label': `${traits[key]} of 5` }, h('span', { class: 'bar', style: `--full:${traits[key] / 5}` }))))),
    ];
  }

  /** Who rides, and on what. */
  private gear(back: () => void): void {
    const { progress } = this;
    const about = h('div', { class: 'about', 'aria-live': 'polite' });
    const done = this.button('Done', back, { class: 'main' });
    const show = (focus: Showing['focus']) => {
      this.behind = { ...this.me, focus };
      about.replaceChildren(...this.describe(focus === 'rider' ? SURFERS[progress.rider] : GEAR[progress.board]));
      this.act.picked();
    };
    const riders = this.surfers((rider) => {
      progress.rider = rider;
      show('rider');
    }, () => done.focus());
    const boards = this.row<BoardId>('Board', BOARD_IDS, progress.boards, progress.board, (id) => GEAR[id].name.replace('The ', ''),
      { fish: `At ${FOR_FISH} stars`, needle: 'After The Jetty' }, (board) => {
        progress.board = board;
        show('board');
      }, () => done.focus());
    for (const one of boards.querySelectorAll('[data-first]')) one.removeAttribute('data-first');
    this.put('choose', this.me, back, h('h2', {}, 'Surfer and board'), riders, boards, about, h('div', { class: 'choices' }, done));
  }

  /** The map of the season. */
  coast(place = this.place): void {
    const { progress } = this;
    this.place = place;
    const open = progress.isOpen(place);
    const { name, season, about } = PLACES[place];
    const record = progress.records.get(place);
    const { next } = progress;
    const sessions = sessionsAt(place);
    const card = h('div', { class: 'card' },
      h('p', { class: 'lead' }, `${season}`),
      h('h2', {}, name),
      h('p', {}, open ? about : `Win the heat before it and Mo will tell you where it is.`),
      open && sessions.length > 0 && h('div', { class: 'sessions' }, ...sessions.map((session) => {
        const ready = progress.isReady(session);
        const met = progress.goals(session.id);
        return h('button', {
          type: 'button', disabled: !ready, 'data-first': session === next, class: session === next && !met[0] ? 'main' : null,
          onclick: () => this.briefing({ place, session }),
        }, h('span', {}, session.name, session.rival ? h('small', {}, ready ? `Heat against ${NAMES[rivalOf(session.rival.who, progress.rider)]}` : `Heat. Opens with ${FOR_HEAT} stars here`) : null), stars(met));
      })),
      open && h('div', { class: 'choices' },
        this.button('Free surf', () => this.act.start({ place, session: null }), sessions.length ? {} : { 'data-first': true, class: 'main' }),
        ...PRACTICE_IDS.map((id) => PRACTICES[id]).filter((practice) => practice.place === place).map((practice) =>
          this.button(`Practise ${LEARN[practice.id]}${progress.practised.has(practice.id) ? ' ✓' : ''}`, () => this.practise(practice)))),
      record ? h('p', { class: 'quiet' }, `Best wave here ${record.toFixed(1)}`) : null);
    this.put('coast', 'nothing', () => this.title(),
      coastMap(progress, place, (to) => {
        this.coast(to);
        this.focus(`[data-place="${to}"]`);
      }),
      h('div', { class: 'side' }, card,
        h('div', { class: 'foot' },
          h('p', {}, `${SURFERS[progress.rider].name} on ${GEAR[progress.board].name.replace('The', 'the')}`),
          this.button('Change', () => {
            // The beach they stand on is the one chosen on the map.
            this.act.prepare({ place: open ? place : next.place, session: null });
            this.gear(() => this.coast());
          }, { 'aria-label': 'Change surfer or board' }),
          progress.finished && this.button('The wall', () => this.wall()),
          this.button('Title', () => this.title()),
          h('p', { class: 'total' }, `${progress.stars} of 45 ★`))));
  }

  /** What is said, one line at a time, and then what to do. */
  briefing(plan: Plan & { session: Session }): void {
    const { session } = plan;
    this.place = plan.place;
    this.act.prepare(plan);
    const goals = () => this.goals(plan);
    const { before } = STORY[session.id];
    if (this.told.has(session.id) || this.progress.passed(session.id)) return goals();
    this.told.add(session.id);
    this.say(before, session, goals);
  }

  /** What there is to practise, and how. */
  private practise(practice: Practice, meant: Session | null = null): void {
    const { progress } = this;
    this.meant = meant;
    const back = () => (meant ? this.briefing({ place: meant.place, session: meant }) : this.coast());
    const plan: Plan = { place: practice.place, session: null, practice };
    this.place = practice.place;
    this.act.prepare(plan);
    const card = () => this.put('briefing', this.me, back,
      h('p', { class: 'lead' }, `Practice at ${PLACES[practice.place].name.replace('The', 'the')}`),
      h('h2', {}, practice.name),
      h('p', {}, `${practice.asks}, on as many waves as you like. There is nothing to lose here.`),
      h('p', { class: 'tip' }, `${practice.how}.`),
      h('div', { class: 'choices' },
        this.button('Paddle out', () => this.act.start(plan), { 'data-first': true, class: 'main' }),
        this.button(`${NAMES[progress.rider]}, ${GEAR[progress.board].name.replace('The', 'the')}`, () => this.gear(() => {
          this.act.prepare(plan);
          card();
        }), { 'aria-label': 'Change surfer or board' }),
        this.button('Back', back)));
    if (this.told.has(practice.id) || progress.practised.has(practice.id)) return card();
    this.told.add(practice.id);
    this.say(practice.opening, null, card);
  }

  /** The practice worked. */
  practised({ practice }: Drill, first: boolean): void {
    const next = this.meant ?? this.progress.next;
    const card = () => {
      this.put('result', this.me, () => this.coast(practice.place),
        h('p', { class: 'lead' }, practice.name),
        h('h2', {}, 'You’ve got it'),
        h('p', {}, practice.id === 'pump' ? 'It works on every wave. The faster you are at the bottom, the more you can do at the top.' : 'The same goes for every steep wave. The more speed you bring, the longer you stay up.'),
        h('div', { class: 'choices' },
          this.button(`Next: ${next.name}`, () => this.briefing({ place: next.place, session: next }), { 'data-first': true, class: 'main' }),
          this.button('Keep practising', () => this.act.start({ place: practice.place, session: null, practice })),
          this.button('The coast', () => this.coast(practice.place))));
      this.grace = GRACE;
    };
    if (!first) return card();
    this.say(practice.passed, null, card);
    this.grace = GRACE;
  }

  private who_(line: Line, session: Session | null): Voice {
    if (line.who === 'rival') return rivalOf(session?.rival?.who ?? 'teo', this.progress.rider);
    // Someone who has joined can be the one playing. Mo then says it for them.
    return line.who === this.progress.rider ? 'mo' : line.who;
  }

  private say(lines: readonly Line[], session: Session | null, then: () => void, at = 0): void {
    const line = lines[at];
    if (!line) return then();
    const who = this.who_(line, session);
    const next = () => this.say(lines, session, then, at + 1);
    const text = line.text.replaceAll('{name}', NAMES[this.progress.rider]);
    // Someone who surfs can be seen saying it.
    const behind: Showing = who === 'mo' || who === 'pip' ? this.me : { rider: who, board: ({ maya: 'shortboard', teo: 'shortboard', noa: 'fish', sal: 'needle' } as const)[who], focus: 'rider' };
    this.put('story', behind, then,
      h('blockquote', { 'aria-live': 'polite' }, h('p', { class: 'speaker' }, NAMES[who]), h('p', {}, text)),
      h('div', { class: 'choices' }, this.button('Go on', next, { 'data-first': true, class: 'main' }), lines.length - at > 1 && this.button('Skip', then)));
  }

  private rivalName(session: Session): string {
    return session.rival ? NAMES[rivalOf(session.rival.who, this.progress.rider)] : '';
  }

  private goalList(session: Session, met: readonly boolean[], fresh: readonly boolean[] = []): HTMLElement {
    return h('ol', { class: 'goals' }, ...session.goals.map((goal, i) => h('li', { class: met[i] ? 'done' : null },
      h('span', { class: `star${met[i] ? ' done' : ''}${fresh[i] ? ' fresh' : ''}`, 'aria-label': met[i] ? 'Done' : 'To do', role: 'img' }, '★'), asks(goal, this.rivalName(session)))));
  }

  /** How to do what a session asks for. */
  private tip({ tip }: Session): HTMLElement | null {
    return tip ? h('p', { class: 'tip' }, tip, tip.includes(' D') ? ' On a left, A and D swap.' : null) : null;
  }

  private goals(plan: Plan & { session: Session }): void {
    const { session, place } = plan;
    const { progress } = this;
    const practice = practiceBefore(session.id);
    const offered = practice && !progress.practised.has(practice.id) ? practice : null;
    this.put('briefing', this.me, () => this.coast(place),
      h('p', { class: 'lead' }, PLACES[place].name),
      h('h2', {}, session.name),
      h('p', {}, session.rival ? `${session.waves} waves each. The best two count.` : `${session.waves} waves. Do the first to get through.`),
      this.goalList(session, progress.goals(session.id)),
      this.tip(session),
      h('div', { class: 'choices' },
        this.button('Paddle out', () => this.act.start(plan), { 'data-first': true, class: 'main' }),
        offered && this.button(`Practise ${LEARN[offered.id]} first`, () => this.practise(offered, session)),
        this.button(`${NAMES[progress.rider]}, ${GEAR[progress.board].name.replace('The', 'the')}`, () => this.gear(() => {
          this.act.prepare(plan);
          this.goals(plan);
        }), { 'aria-label': 'Change surfer or board' }),
        this.button('Back', () => this.coast(place))),
      session === SESSIONS[0] && this.keys(innerWidth > 860));
  }

  /** How a session went. */
  result(run: Run, news: News): void {
    const { session } = run;
    const { progress } = this;
    const won = run.met[0];
    const name = this.rivalName(session);
    const headline = session.rival ? (won ? `You beat ${name}` : run.tied ? 'A tie' : `${name} wins`) : won ? 'You did it' : 'Not today';
    const gifts: string[] = [...news.boards, ...news.riders].map((id) => GIFTS[id as keyof typeof GIFTS]).filter(Boolean);
    if (news.places.length) gifts.push(`${PLACES[news.places[0]].name} is open.`);
    else if (news.heats.length) gifts.push(`The heat at ${PLACES[news.heats[0].place].name} is on.`);
    const plan = { place: session.place, session };
    const { next } = progress;
    const leave = () => this.coast(won ? next.place : session.place);
    const onwards = won && next !== session && !progress.finished;
    const last = session === SESSIONS[SESSIONS.length - 1];
    const done = () => {
      this.put('result', this.me, leave,
        h('p', { class: 'lead' }, session.name),
        h('h2', {}, headline),
        session.rival ? this.board(run, name) : h('p', {}, `Best wave ${run.best.toFixed(1)} of 10`),
        Boolean(session.rival) && !won && run.tied && h('p', {}, `That’s not enough. ${name} keeps it until you score more.`),
        this.goalList(session, progress.goals(session.id), news.stars),
        !won && this.tip(session),
        gifts.length > 0 && h('ul', { class: 'gifts' }, ...gifts.map((gift) => h('li', {}, gift))),
        h('div', { class: 'choices' },
          onwards && this.button(`Next: ${next.name}`, () => this.briefing({ place: next.place, session: next }), { 'data-first': true, class: 'main' }),
          !won && this.button('Try again', () => this.act.start(plan), { 'data-first': true, class: 'main' }),
          this.button('The coast', leave, won && !onwards ? { 'data-first': true, class: 'main' } : {}),
          won && this.button('Again', () => this.act.start(plan)),
          won && last && this.button('The wall', () => this.wall(done))));
      this.grace = GRACE;
    };
    const lines = news.passed ? (last && progress.rider === 'sal' ? SAL_WINS : STORY[session.id].passed) : won ? [] : STORY[session.id].failed.slice(0, 1);
    // Losing is quick: the line is read once, and then it is one key to try again.
    if (!news.passed && this.told.has(`${session.id} lost`)) return done();
    if (!won) this.told.add(`${session.id} lost`);
    this.say(lines, session, last && news.passed ? () => this.wall(done) : done);
    this.grace = GRACE;
  }

  private board(run: Run, rival: string): HTMLElement {
    const row = (name: string, scores: readonly number[], total: number, first: boolean) => {
      const best = [...scores].sort((a, b) => b - a).slice(0, 2);
      return h('tr', { class: first ? 'first' : null }, h('th', { scope: 'row' }, name), ...scores.map((score) => {
        const at = best.indexOf(score);
        if (at >= 0) best.splice(at, 1);
        return h('td', { class: at >= 0 ? 'counts' : null }, score.toFixed(1));
      }), h('td', { class: 'sum' }, total.toFixed(1)));
    };
    const ahead = run.total > run.rivalTotal;
    return h('table', {}, h('caption', { class: 'unseen' }, 'Every wave of the heat. The best two of each count.'),
      h('tbody', {}, row('You', run.scores, run.total, ahead), row(rival, run.rivalScores, run.rivalTotal, !ahead)));
  }

  /** The wall in Mo's shed, once the last name is on it. */
  private wall(then: () => void = () => this.coast()): void {
    const { progress } = this;
    this.put('wall', 'nothing', then,
      h('h2', {}, 'Everyone who ever rode The Widow'),
      h('ol', { class: 'names' }, ...WALL.map((name) => h('li', {}, name)), h('li', { class: 'new' }, NAMES[progress.winner ?? progress.rider]), h('li', { class: 'new' }, 'Mo')),
      h('p', {}, 'The season is over. The coast stays open, and so do the stars you left behind.'),
      h('div', { class: 'choices' }, this.button('Go on', then, { 'data-first': true, class: 'main' })));
  }

  pause(session: Session | null, met: readonly boolean[], roped: boolean, drill: Drill | null = null): void {
    this.put('pause', 'ride', () => this.act.resume(),
      h('h2', {}, 'Paused'),
      session && this.goalList(session, met),
      drill && h('p', { class: 'tip' }, `${drill.practice.how}.`),
      h('div', { class: 'choices' },
        this.button('Carry on', () => this.act.resume(), { 'data-first': true, class: 'main' }),
        this.button(roped ? 'Back to the title' : 'Leave the water', () => {
          this.act.leave();
          if (roped || !this.progress.begun) this.title();
          else this.coast();
        }),
        this.button('Settings', () => this.act.settings())),
      this.keys(false, roped));
  }
}
