import { expect, test, type Page } from '@playwright/test';
import { startFromMenu } from './start-run';

type Skill = 'meteor' | 'thunder' | 'freeze';
type SkillSource = 'keyboard' | 'button' | 'voice';
type Point = { x: number; y: number };
type Target = Point & { type: 'normal' | 'tank' | 'exploder'; moving?: boolean };
type Zombie = Point & { id: number; hp: number; speed: number };
type Game = {
  state: string; time: number; kills: number; gold: number; xp: number; infectionEnabled: boolean;
  tainted: boolean; width: number; height: number; zombies: Map<number, Zombie>; queue: { size: number };
  clearArena(): void;
  spawn(type: Target['type'], x: number, y: number, target?: Point): Zombie;
  burst(x: number, y: number, radius: number, damage: number): void;
  skills: { frozen: boolean; freezeStarted: number; activeCount: number; remaining(skill: Skill): number; activations: Record<SkillSource, number> };
};
type Mock = {
  starts: number; aborts: number; maxConcurrent: number; lang(): string;
  emit(text: string, isFinal?: boolean): void;
  replay(): void;
  error(code: string): void;
  end(): void;
  captureResult(): void;
  emitLate(): void;
};

async function openRun(page: Page) {
  await page.goto('/');
  await startFromMenu(page);
  await expect(page.locator('#skill-bar')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { zomburst: { game: Game } }).zomburst.game.state))
    .toBe('PLAYING');
}

const skill = (page: Page, id: Skill) => page.locator(`[data-skill="${id}"]`);
const mic = (page: Page) => page.locator('#mic-toggle');
const micStatus = (page: Page) => page.locator('#mic-status');

async function seed(page: Page, targets: Target[], disableLevel = false) {
  return page.evaluate(({ targets, disableLevel }) => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    game.clearArena();
    if (disableLevel) game.xp = -10000;
    return targets.map(target => {
      const z = game.spawn(target.type, target.x, target.y, target.moving ? { x: target.x + 180, y: target.y } : undefined);
      if (!target.moving) z.speed = 0;
      return z.id;
    });
  }, { targets, disableLevel });
}

const snapshot = (page: Page) => page.evaluate(() => {
  const { game, input } = (window as unknown as { zomburst: { game: Game; input: { active: Point | null } } }).zomburst;
  return {
    state: game.state, time: game.time, kills: game.kills, gold: game.gold, xp: game.xp,
    pointer: input.active, queued: game.queue.size, population: game.zombies.size,
    frozen: game.skills.frozen, activations: game.skills.activations,
    effects: game.skills.activeCount,
    remaining: { meteor: game.skills.remaining('meteor'), thunder: game.skills.remaining('thunder'), freeze: game.skills.remaining('freeze') },
  };
});

const locate = (page: Page, point: Point) => page.evaluate(p => {
  const { renderer } = (window as unknown as { zomburst: { renderer: { worldToScreen(x: number, y: number): Point } } }).zomburst;
  return renderer.worldToScreen(p.x, p.y);
}, point);

const zombies = (page: Page, ids: number[]) => page.evaluate(ids => {
  const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
  return ids.map(id => game.zombies.get(id) ?? null);
}, ids);

function setupSpeech(page: Page, mode: 'standard' | 'webkit' | 'unsupported' = 'standard') {
  return page.addInitScript(mode => {
    type RecognitionResult = Array<{ transcript: string }> & { isFinal: boolean };
    type ResultEvent = { resultIndex: number; results: RecognitionResult[] };
    type ResultHandler = (event: ResultEvent) => void;
    let active = 0;
    let latest: Recognition | undefined;
    let late: ResultHandler | null | undefined;
    const result = (text: string, isFinal = true) => Object.assign([{ transcript: text }], { isFinal });
    const mock: Mock = {
      starts: 0, aborts: 0, maxConcurrent: 0,
      lang: () => latest?.lang ?? '',
      emit: (text, isFinal = true) => latest?.emit(text, isFinal),
      replay: () => { if (latest?.last) latest.onresult?.(latest.last); },
      error: code => {
        latest?.onerror?.({ error: code });
        latest?.terminate();
      },
      end: () => latest?.terminate(),
      captureResult: () => { late = latest?.onresult; },
      emitLate: () => late?.({ resultIndex: 0, results: [result('Freeze')] }),
    };
    class Recognition {
      lang = '';
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onresult: ResultHandler | null = null;
      running = false;
      results: RecognitionResult[] = [];
      last?: ResultEvent;
      emit(text: string, isFinal: boolean) {
        const index = this.results.findIndex(entry => !entry.isFinal);
        const resultIndex = index < 0 ? this.results.length : index;
        this.results = [...this.results.slice(0, resultIndex), result(text, isFinal)];
        this.last = { resultIndex, results: this.results };
        this.onresult?.(this.last);
      }
      constructor() { latest = this; }
      start() {
        if (this.running) throw new DOMException('Already started', 'InvalidStateError');
        this.running = true;
        mock.starts++;
        mock.maxConcurrent = Math.max(mock.maxConcurrent, ++active);
        queueMicrotask(() => { if (this.running) this.onstart?.(); });
      }
      terminate() {
        if (!this.running) return;
        this.running = false;
        active--;
        queueMicrotask(() => this.onend?.());
      }
      abort() { mock.aborts++; this.terminate(); }
      stop() { this.terminate(); }
    }
    Object.defineProperties(window, {
      SpeechRecognition: { configurable: true, value: mode === 'standard' ? Recognition : undefined },
      webkitSpeechRecognition: { configurable: true, value: mode === 'webkit' ? Recognition : undefined },
      speechMock: { configurable: true, value: mock },
    });
  }, mode);
}

const starts = (page: Page) => page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.starts);
const emit = (page: Page, text: string, isFinal = true) => page.evaluate(({ text, isFinal }) => {
  (window as unknown as { speechMock: Mock }).speechMock.emit(text, isFinal);
}, { text, isFinal });

test('Meteor snapshots its target, impacts after a delay, and rewards an outer chain kill', async ({ page }) => {
  await openRun(page);
  const [tank, chain, safe] = await seed(page, [
    { type: 'tank', x: 420, y: 260 },
    { type: 'normal', x: 453, y: 260 },
    { type: 'normal', x: 590, y: 260 },
  ]);
  const origin = await locate(page, { x: 325, y: 260 });
  await page.mouse.move(origin.x, origin.y);
  await page.keyboard.press('1');
  const cast = await snapshot(page);
  expect(cast.activations.keyboard).toBe(1);
  expect(cast.remaining.meteor).toBeGreaterThan(14);
  const elsewhere = await locate(page, { x: 590, y: 260 });
  await page.mouse.move(elsewhere.x, elsewhere.y);
  expect((await zombies(page, [tank]))[0]?.hp).toBe(5);
  await expect.poll(async () => (await snapshot(page)).kills).toBe(2);
  expect(await snapshot(page)).toMatchObject({ gold: 6, xp: 5 });
  expect((await zombies(page, [tank, chain, safe])).map(z => Boolean(z))).toEqual([false, false, true]);
  await page.keyboard.press('1');
  expect((await snapshot(page)).activations.keyboard).toBe(1);
});

test('Thunder starts near the pointer and stops after 20 unique tank hits', async ({ page }) => {
  await openRun(page);
  const ids = await seed(page, Array.from({ length: 22 }, (_, index) => ({
    type: 'tank', x: 170 + 29 * index, y: 270,
  })), true);
  const start = await locate(page, { x: 170, y: 270 });
  await page.mouse.move(start.x, start.y);
  await page.keyboard.press('2');
  await expect.poll(async () => (await zombies(page, [ids[0]]))[0]).toBeNull();
  await expect.poll(async () => (await snapshot(page)).kills).toBe(20);
  const remaining = await zombies(page, ids.slice(20));
  expect(remaining.every(Boolean)).toBe(true);
  expect((await snapshot(page)).gold).toBe(100);
});

test('Freeze holds existing and new zombies in place while simulation and damage continue', async ({ page }) => {
  await openRun(page);
  const [existing, victim] = await seed(page, [
    { type: 'tank', x: 270, y: 260, moving: true },
    { type: 'normal', x: 500, y: 300 },
  ]);
  await page.keyboard.press('3');
  await expect.poll(async () => (await snapshot(page)).frozen).toBe(true);
  const frozenAt = await snapshot(page);
  const position = (await zombies(page, [existing]))[0]!;
  const newborn = await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    return game.spawn('tank', 340, 310, { x: 550, y: 310 }).id;
  });
  const aim = await locate(page, { x: 500, y: 300 });
  await page.mouse.click(aim.x, aim.y);
  await expect.poll(async () => (await zombies(page, [victim]))[0]).toBeNull();
  const after = await zombies(page, [existing, newborn]);
  expect(after[0]?.x).toBe(position.x);
  expect(after[1]?.x).toBe(340);
  expect((await snapshot(page)).time).toBeGreaterThan(frozenAt.time);
  const observedFreezeDuration = await page.evaluate(() => new Promise<number>(resolve => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    const observe = () => {
      if (game.skills.frozen) requestAnimationFrame(observe);
      else resolve(game.time - game.skills.freezeStarted);
    };
    requestAnimationFrame(observe);
  }));
  expect(observedFreezeDuration).toBeGreaterThanOrEqual(2.99);
  expect(observedFreezeDuration).toBeLessThan(3.12);
  await expect.poll(async () => (await zombies(page, [newborn]))[0]?.x).toBeGreaterThan(340);
});

test('unsupported recognition leaves keyboard and button skills playable', async ({ page }) => {
  await setupSpeech(page, 'unsupported');
  await openRun(page);
  await expect(micStatus(page)).toHaveText(/unsupported/i);
  await expect.poll(() => page.evaluate(() => window.zomburst.game.zombies.size)).toBeGreaterThan(0);
  await page.keyboard.press('3');
  await expect.poll(async () => (await snapshot(page)).frozen).toBe(true);
  await skill(page, 'thunder').click();
  expect((await snapshot(page)).activations.button).toBe(1);
});

test('microphone opt-in handles permission denial and preserves skill fallback', async ({ page }) => {
  await setupSpeech(page);
  await openRun(page);
  expect(await starts(page)).toBe(0);
  await expect(micStatus(page)).toHaveText(/off/i);
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.error('not-allowed'));
  await expect(micStatus(page)).toHaveText(/permission denied/i);
  const count = await starts(page);
  await page.waitForTimeout(750);
  expect(await starts(page)).toBe(count);
  await page.keyboard.press('3');
  await expect.poll(async () => (await snapshot(page)).frozen).toBe(true);
});

test('Vietnamese finalized aliases route through WebKit while swiping and reject duplicates and cooldowns', async ({ page }) => {
  await setupSpeech(page, 'webkit');
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Recognition language').selectOption('vi-VN');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await startFromMenu(page);
  expect(await starts(page)).toBe(0);
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  expect(await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.lang())).toBe('vi-VN');
  const ids = await seed(page, [
    { type: 'normal', x: 280, y: 285 },
    { type: 'normal', x: 350, y: 285 },
    { type: 'tank', x: 400, y: 330 },
  ]);
  await emit(page, 'meteorology');
  await emit(page, 'Meteor Thunder');
  await emit(page, 'Thiên thạch', false);
  expect((await snapshot(page)).activations.voice).toBe(0);
  const from = await locate(page, { x: 220, y: 285 });
  const middle = await locate(page, { x: 310, y: 285 });
  const to = await locate(page, { x: 360, y: 285 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(middle.x, middle.y, { steps: 1 });
  await expect.poll(async () => (await zombies(page, [ids[0]]))[0]).toBeNull();
  await emit(page, '  THIÊN   THẠCH?! ');
  expect((await snapshot(page)).pointer).not.toBeNull();
  await expect.poll(async () => (await snapshot(page)).activations.voice).toBe(1);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.replay());
  expect((await snapshot(page)).activations.voice).toBe(1);
  await emit(page, '  THIÊN   THẠCH?! ');
  expect((await snapshot(page)).activations.voice).toBe(1);
  await expect(page.locator('#voice-command')).toContainText(/duplicate/i);
  await page.mouse.move(to.x, to.y, { steps: 1 });
  await expect.poll(async () => (await zombies(page, [ids[1]]))[0]).toBeNull();
  expect((await snapshot(page)).pointer).not.toBeNull();
  await page.mouse.up();
  await expect.poll(async () => (await zombies(page, [ids[2]]))[0]).toBeNull();
  await expect(page.locator('#voice-command')).toContainText(/meteor|thiên\s+thạch/i);

  await page.keyboard.press('3');
  await emit(page, 'Đóng băng');
  expect((await snapshot(page)).activations.voice).toBe(1);
  await expect(page.locator('#voice-command')).toContainText(/cooldown|ready|\ds/i);
});

test('pauses, resumes, opts out, and isolates old callbacks from a new run', async ({ page }) => {
  await setupSpeech(page);
  await openRun(page);
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  const firstStarts = await starts(page);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.captureResult());
  await page.locator('#pause').click();
  expect((await snapshot(page)).state).toBe('PAUSED');
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.emitLate());
  expect((await snapshot(page)).activations.voice).toBe(0);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  expect(await starts(page)).toBe(firstStarts + 1);

  await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    game.xp = 12;
  });
  await expect.poll(async () => (await snapshot(page)).state).toBe('LEVEL_UP');
  const pausedStarts = await starts(page);
  await emit(page, 'Thunder');
  expect((await snapshot(page)).activations.voice).toBe(0);
  await page.locator('[data-upgrade]').first().click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  expect(await starts(page)).toBe(pausedStarts + 1);

  await page.locator('#pause').click();
  await expect(micStatus(page)).toHaveText('SUSPENDED');
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/off/i);
  const stoppedStarts = await starts(page);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(micStatus(page)).toHaveText(/off/i);
  expect(await starts(page)).toBe(stoppedStarts);

  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  await page.evaluate(() => {
    const h = window as unknown as { speechMock: Mock; zomburst: { game: Game } };
    h.speechMock.captureResult();
    h.zomburst.game.time = 299.99;
  });
  await expect(page.getByRole('heading', { name: /time up/i })).toBeVisible();
  await page.getByRole('button', { name: 'Play Again', exact: true }).click();
  await expect(micStatus(page)).toHaveText(/off/i);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.emitLate());
  expect((await snapshot(page)).activations.voice).toBe(0);
  await page.keyboard.press('3');
  expect((await snapshot(page)).activations.keyboard).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.maxConcurrent)).toBe(1);
});

test('reconnects after an unexpected end without creating overlapping recognition sessions', async ({ page }) => {
  await setupSpeech(page);
  await openRun(page);
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.end());
  await expect.poll(() => starts(page)).toBe(2);
  await expect(micStatus(page)).toHaveText(/listening/i);
  await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.end());
  await mic(page).click();
  const disabled = await starts(page);
  await expect(micStatus(page)).toHaveText(/off/i);
  await page.waitForTimeout(1250);
  expect(await starts(page)).toBe(disabled);
  expect(await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.maxConcurrent)).toBe(1);
});

test.describe('Phase 02 mobile skill inputs', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('touch casts all three skills and keeps the arena available after rotation', async ({ page }) => {
    await setupSpeech(page, 'unsupported');
    await openRun(page);
    const ids: Skill[] = ['meteor', 'thunder', 'freeze'];
    for (const [index, id] of ids.entries()) {
      if (index === 1) await page.setViewportSize({ width: 844, height: 390 });
      await seed(page, [{ type: 'tank', x: 330, y: 235 }], true);
      await skill(page, id).tap();
      expect((await snapshot(page)).activations.button).toBe(index + 1);
      expect((await snapshot(page)).pointer).toBeNull();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const canvas = await page.locator('#arena').boundingBox();
      expect(canvas?.height).toBeGreaterThan(150);
    }
  });
});


test('500 and 1,000 active zombies with mock voice off and on, then mass skills', async ({ page }) => {
  test.setTimeout(45000);
  await setupSpeech(page);
  await openRun(page);
  for (const enabled of [false, true]) {
    if (enabled) {
      await mic(page).click();
      await expect(micStatus(page)).toHaveText(/listening/i);
    }
    for (const count of [500, 1000]) {
      const stats = await page.evaluate(async count => {
        const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
        game.clearArena();
        game.tainted = true;
        game.infectionEnabled = false;
        game.xp = -10000;
        const columns = 40;
        for (let index = 0; index < count; index++) {
          const x = game.width * (0.4 + (index % columns) / columns * 0.2);
          const y = game.height * (0.25 + Math.floor(index / columns) / Math.ceil(count / columns) * 0.5);
          game.spawn(index % 23 ? 'normal' : 'tank', x, y);
        }
        const before = game.zombies.size;
        const times = await new Promise<number[]>(resolve => {
          let prior: number | undefined;
          const samples: number[] = [];
          const frame = (now: number) => {
            if (prior !== undefined) samples.push(now - prior);
            prior = now;
            if (samples.length === 90) resolve(samples);
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        const mean = times.reduce((total, interval) => total + interval, 0) / times.length;
        times.sort((a, b) => a - b);
        return { before, after: game.zombies.size, mean, fps: 1000 / mean, p95: times[85] };
      }, count);
      expect(stats.before).toBe(count);
      expect(stats.after).toBe(count);
      console.log(`Phase 02 sample voice=${enabled ? 'mock on' : 'off'}, zombies=${count}: ${JSON.stringify(stats)}`);
    }
  }

  const center = await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    return { x: game.width / 2, y: game.height / 2 };
  });
  const point = await locate(page, center);
  await page.mouse.move(point.x, point.y);
  await page.evaluate(center => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    game.burst(center.x, center.y, 65, 1);
  }, center);
  await emit(page, 'Meteor');
  await emit(page, 'Thunder');
  await expect.poll(async () => (await snapshot(page)).activations.voice).toBe(2);
  await expect.poll(async () => (await snapshot(page)).kills).toBeGreaterThan(500);

  await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    game.clearArena();
    game.time = 240;
  });
  await emit(page, 'Freeze');
  await expect.poll(async () => (await snapshot(page)).frozen).toBe(true);
  await expect.poll(async () => (await snapshot(page)).population).toBeGreaterThanOrEqual(8);
  const frozenSpawn = await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    const entry = [...game.zombies.values()][0];
    return { id: entry.id, x: entry.x, y: entry.y };
  });
  await page.waitForTimeout(200);
  expect((await zombies(page, [frozenSpawn.id]))[0]).toMatchObject(frozenSpawn);
});

test('captures desktop Meteor impact with a recognized command and live cooldown', async ({ page }) => {
  await setupSpeech(page);
  await openRun(page);
  const center = await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
    return { x: game.width / 2, y: game.height / 2 };
  });
  await seed(page, Array.from({ length: 16 }, (_, i) => ({
    type: i % 5 === 0 ? 'tank' : 'normal', x: center.x + (i % 4 - 1.5) * 38, y: center.y + (Math.floor(i / 4) - 1.5) * 44,
  })), true);
  await mic(page).click();
  await expect(micStatus(page)).toHaveText(/listening/i);
  const point = await locate(page, center);
  await page.mouse.move(point.x, point.y);
  await emit(page, 'Meteor');
  await expect.poll(async () => (await snapshot(page)).kills, { intervals: [15, 30, 45] }).toBeGreaterThanOrEqual(12);
  await page.screenshot({ path: 'screenshots/phase02-desktop-meteor.png', scale: 'css' });
});

test.describe('Phase 02 mobile gameplay evidence', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('captures active Freeze and skill HUD', async ({ page }) => {
    await setupSpeech(page, 'unsupported');
    await openRun(page);
    const center = await page.evaluate(() => {
      const { game } = (window as unknown as { zomburst: { game: Game } }).zomburst;
      return { x: game.width / 2, y: game.height / 2 };
    });
    await seed(page, Array.from({ length: 27 }, (_, i) => ({
      type: i % 7 === 0 ? 'tank' : i % 4 === 0 ? 'exploder' : 'normal',
      x: center.x + (i % 5 - 2) * 64 + (i % 2) * 23,
      y: center.y + (Math.floor(i / 5) - 2.5) * 100 + (i % 3) * 20,
    })), true);
    await skill(page, 'freeze').tap();
    await expect.poll(async () => (await snapshot(page)).frozen).toBe(true);
    await page.waitForTimeout(100);
    await page.screenshot({ path: 'screenshots/phase02-mobile-freeze.png', scale: 'css' });
  });
});


test('network error recovery stops after the configured retry budget', async ({ page }) => {
  await setupSpeech(page);
  await openRun(page);
  await mic(page).click();
  for (let attempt = 1; attempt <= 4; attempt++) {
    await expect.poll(() => starts(page)).toBe(attempt);
    await expect(micStatus(page)).toHaveText(/listening/i);
    await page.evaluate(() => (window as unknown as { speechMock: Mock }).speechMock.error('network'));
  }
  await expect(micStatus(page)).toHaveText(/error/i);
  await page.waitForTimeout(1000);
  expect(await starts(page)).toBe(4);
  await page.keyboard.press('3');
  expect((await snapshot(page)).frozen).toBe(true);
});
