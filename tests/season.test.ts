import { expect, test } from 'vitest';
import { FOR_FISH, Progress } from '../src/app/season/progress.ts';
import { SESSIONS, sessionsAt } from '../src/app/season/sessions.ts';
import { STORY } from '../src/app/season/story.ts';

const result = (id: string, met = [true, false, false], best = 3) => ({ id, met, best, total: 2 * best });

test('a new season has the first break, two surfers and two boards', () => {
  const progress = new Progress();
  expect(progress.begun).toBe(false);
  expect(progress.isOpen('nursery')).toBe(true);
  expect(progress.isOpen('point')).toBe(false);
  expect(progress.riders).toEqual(['maya', 'teo']);
  expect(progress.boards).toEqual(['door', 'shortboard']);
  expect(progress.next).toBe(SESSIONS[0]);
  expect(progress.isReady(SESSIONS[2])).toBe(false);
});

test('one star in every session is enough to get to the end, and everything opens on the way', () => {
  const progress = new Progress();
  const opened: string[] = [];
  for (const session of SESSIONS) {
    expect(progress.next).toBe(session);
    const news = progress.finish(result(session.id));
    expect(news.passed).toBe(true);
    opened.push(...news.places, ...news.riders, ...news.boards);
  }
  expect(opened).toEqual(['point', 'fish', 'jetty', 'shelf', 'noa', 'needle', 'widow', 'sal']);
  expect(progress.finished).toBe(true);
  expect(progress.stars).toBe(15);
  expect(progress.stars).toBeGreaterThan(FOR_FISH);
});

test('stars add up over several goes, and a worse one takes nothing away', () => {
  const progress = new Progress();
  const { id } = SESSIONS[0];
  expect(progress.finish(result(id, [false, true, false])).passed).toBe(false);
  expect(progress.finish(result(id, [true, false, false], 5))).toMatchObject({ stars: [true, false, false], passed: true });
  expect(progress.finish(result(id, [false, false, false], 1))).toMatchObject({ stars: [false, false, false], passed: false, places: [], riders: [], boards: [] });
  expect(progress.goals(id)).toEqual([true, true, false]);
  expect(progress.records.get('nursery')).toBe(5);
});

test('winning a heat leads on, past anything that was skipped', () => {
  const progress = new Progress();
  progress.finish(result('nursery-1', [true, true, false]));
  progress.finish(result('nursery-3'));
  expect(progress.next.id).toBe('point-1');
});

test('the name on the wall is that of the first to win, whoever is played later', () => {
  const progress = new Progress();
  for (const { id } of SESSIONS) progress.finish(result(id));
  expect(progress.winner).toBe('maya');
  progress.rider = 'sal';
  progress.finish(result('widow-3'));
  const back = Progress.load(progress.save());
  expect(back.rider).toBe('sal');
  expect(back.winner).toBe('maya');
});

test('it comes back from what was saved', () => {
  const progress = new Progress();
  for (const { id } of [...sessionsAt('nursery'), ...sessionsAt('point')]) progress.finish(result(id, [true, true, false]));
  Object.assign(progress, { rider: 'teo', board: 'fish', begun: true });
  const back = Progress.load(progress.save());
  expect(back.save()).toBe(progress.save());
  expect(back.isOpen('jetty')).toBe(true);
});

test('broken or cheated saves start fresh or keep only what makes sense', () => {
  for (const text of [null, '', '{', '[]', '7', 'null', '{"version":2,"met":{"nursery-1":7}}']) expect(Progress.load(text).stars).toBe(0);
  const back = Progress.load('{"version":1,"begun":"yes","rider":"noa","board":"gold","met":{"nursery-1":3,"nursery-2":99,"point-1":"7","moon-1":7},"records":{"nursery":11,"point":4}}');
  expect(back.stars).toBe(2);
  expect(back.begun).toBe(false);
  // Noa hasn't been won yet.
  expect(back.rider).toBe('maya');
  expect(back.board).toBe('shortboard');
  expect([...back.records]).toEqual([['point', 4]]);
  // Nobody wins on the Widow without having got there.
  const cheat = Progress.load('{"version":1,"begun":true,"met":{"widow-3":1,"jetty-3":1}}');
  expect(cheat.finished).toBe(false);
  expect(cheat.riders).toEqual(['maya', 'teo']);
});

test('every session has something said before it, after getting through and after not', () => {
  for (const { id } of SESSIONS) {
    const { before, passed, failed } = STORY[id];
    for (const lines of [before, passed, failed]) {
      expect(lines.length).toBeGreaterThan(0);
      for (const { text } of lines) {
        expect(text.length).toBeLessThan(200);
        expect(text).not.toMatch(/—/);
      }
    }
  }
});

test('the trips north are open from the start and leave the season alone', () => {
  const progress = new Progress();
  const all = new Progress();
  for (const { id } of SESSIONS) all.finish(result(id));
  for (const place of ['lofoten', 'aurora'] as const) {
    expect(progress.isOpen(place)).toBe(true);
    expect(sessionsAt(place)).toEqual([]);
    expect(progress.surfed(place, 6)).toBe(true);
  }
  expect(progress.stars).toBe(0);
  expect(progress.next).toBe(SESSIONS[0]);
  expect(Progress.load(progress.save()).records.get('aurora')).toBe(6);
  expect(all.next).toBe(SESSIONS[14]);
  // Winning at the Widow leads nowhere further.
  expect(new Set(SESSIONS.map(({ place }) => place)).size).toBe(5);
});
