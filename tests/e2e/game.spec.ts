import { expect, test, type Page } from '@playwright/test';
import { startFromMenu } from './start-run';

type Zombie = { x: number; y: number; speed: number; hp: number; alive: boolean };
type Game = {
  bossDefeated: boolean;
  state: string;
  zombies: Map<number, Zombie>;
  time: number;
  width: number;
  height: number;
  infection: number;
  infectionEnabled: boolean;
  tainted: boolean;
  gold: number;
  xp: number;
  level: number;
  kills: number;
  combo: { count: number; highest: number };
  offers: { id: string }[];
  stats: Record<string, number>;
  queue: { size: number };
  rank: (id: string) => number;
  clearArena: () => void;
  spawn: (type: string, x: number, y: number) => Zombie | void;
  damage: (target: Zombie, amount: number) => void;
  burst: (x: number, y: number, radius: number, damage: number) => void;
};

declare global {
  interface Window {
    zomburst: { game: Game; renderer: object; input: object };
  }
}

const read = (page: Page) => page.evaluate(() => {
  const { game } = window.zomburst;
  return {
    state: game.state,
    time: game.time,
    infection: game.infection,
    gold: game.gold,
    xp: game.xp,
    level: game.level,
    kills: game.kills,
    population: game.zombies.size,
    pending: game.queue.size,
    combo: game.combo.count,
  };
});

async function play(page: Page) {
  await page.goto('/');
  await expect(page).toHaveTitle(/ZOMBURST/i);
  await startFromMenu(page);
  await expect.poll(async () => (await read(page)).state).toBe('PLAYING');
}

async function arena(page: Page) {
  const box = await page.locator('#arena').boundingBox();
  if (!box) throw new Error('Canvas has no visible bounds');
  return box;
}

test('loads a playable arena, pauses on demand, and exposes no browser errors', async ({ page }) => {
  const errors: string[] = [];
  const externalRequests: string[] = [];
  page.on('request', request => {
    if (!request.url().startsWith('http://127.0.0.1:5173/')) externalRequests.push(request.url());
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await play(page);
  await expect(page.locator('#arena')).toBeVisible();
  await expect.poll(async () => (await read(page)).population).toBeGreaterThanOrEqual(30);
  await page.locator('#pause').click();
  const paused = await read(page);
  expect(paused.state).toBe('PAUSED');
  await page.waitForTimeout(350);
  expect(await read(page)).toEqual(paused);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect.poll(async () => (await read(page)).time).toBeGreaterThan(paused.time);
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('remaps the arena after viewport changes', async ({ page }) => {
  await play(page);
  for (const viewport of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const box = await arena(page);
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(160);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    await expect(page.locator('#pause')).toBeVisible();
  }
});

test('reports animation frame times with 500 and 1,000 active zombies', async ({ page }) => {
  await play(page);
  for (const target of [500, 1000]) {
    const result = await page.evaluate(async requested => {
      const { game } = window.zomburst;
      game.clearArena();
      game.tainted = true;
      game.infectionEnabled = false;
      for (let index = 0; index < requested; index++) {
        game.spawn('normal', 40 + (index % 40) * 18, 75 + Math.floor(index / 40) * 16);
      }
      const population = game.zombies.size;
      const frameTimes = await new Promise<number[]>(resolve => {
        const durations: number[] = [];
        let previous: number | undefined;
        const sample = (now: number) => {
          if (previous !== undefined) durations.push(now - previous);
          previous = now;
          if (durations.length === 90) resolve(durations);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      frameTimes.sort((a, b) => a - b);
      const mean = frameTimes.reduce((sum, elapsed) => sum + elapsed, 0) / frameTimes.length;
      return { population, meanMs: mean, fps: 1000 / mean, p95Ms: frameTimes[85] };
    }, target);
    expect(result.population).toBe(target);
    console.log(`Stress sample ${target} zombies: ${JSON.stringify(result)}`);
    await expect(page.locator('#arena')).toBeVisible();
  }
});

async function encounter(page: Page, targets: { type: string; x: number; y: number }[]) {
  return page.evaluate(seeds => {
    const { game } = window.zomburst;
    game.clearArena();
    return seeds.map(({ type, x, y }) => {
      game.spawn(type, x, y);
      const entry = [...game.zombies.entries()].at(-1);
      if (!entry) throw new Error('The seeded zombie did not spawn');
      entry[1].speed = 0;
      return entry[0];
    });
  }, targets);
}

async function worldPoint(page: Page, x: number, y: number) {
  const box = await arena(page);
  const scale = Math.min(box.width / 640, box.height / 480);
  return {
    x: box.x + x * scale,
    y: box.y + y * scale,
  };
}

test('a fast mouse swipe kills along its path and a death propagates down a chain', async ({ page }) => {
  await play(page);
  await encounter(page, [
    { type: 'normal', x: 400, y: 300 },
    { type: 'normal', x: 400, y: 338 },
  ]);
  const start = await worldPoint(page, 330, 300);
  const end = await worldPoint(page, 475, 300);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 1 });
  await page.mouse.up();
  await expect.poll(async () => (await read(page)).kills).toBe(2);
  const result = await read(page);
  expect(result.gold).toBe(2);
  expect(result.xp).toBe(2);
});

test('a tank takes repeated cursor ticks before awarding its reward', async ({ page }) => {
  await play(page);
  const [tank] = await encounter(page, [{ type: 'tank', x: 325, y: 280 }]);
  const point = await worldPoint(page, 325, 280);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(id => window.zomburst.game.zombies.get(id)?.hp, tank))
    .toBeLessThan(5);
  expect((await read(page)).kills).toBe(0);
  await expect.poll(async () => (await read(page)).kills).toBe(1);
  await page.mouse.up();
  const result = await read(page);
  expect(result.gold).toBe(5);
  expect(result.xp).toBe(4);
});

test('level-up preserves overflow and freezes the run until one choice is made', async ({ page }) => {
  await play(page);
  await page.evaluate(() => {
    const { game } = window.zomburst;
    game.xp = 11;
    game.clearArena();
    game.spawn('tank', 450, 300);
    const tank = [...game.zombies.values()][0];
    game.damage(tank, 5);
  });
  await expect.poll(async () => (await read(page)).state).toBe('LEVEL_UP');
  const frozen = await read(page);
  expect(frozen.level).toBe(2);
  expect(frozen.xp).toBe(3);
  await page.waitForTimeout(400);
  expect(await read(page)).toEqual(frozen);
  const offers = await page.evaluate(() => window.zomburst.game.offers);
  expect(new Set(offers.map(offer => offer.id)).size).toBe(3);
  await page.getByRole('button').filter({ hasText: /cursor expansion|destruction power|rapid pulse|mega blast|blast power|chain master|critical blast|double detonation|lightning chain|toxic cloud|gravity well|fire trail/i }).first().click();
  await expect.poll(async () => (await read(page)).state).toBe('PLAYING');
  expect(await page.evaluate(ids => ids.reduce((sum, id) => sum + window.zomburst.game.rank(id), 0), offers.map(({ id }) => id))).toBe(1);
});

test('victory and defeat both reach results and restart with clean run data', async ({ page }) => {
  await play(page);
  await page.evaluate(() => { window.zomburst.game.bossDefeated = true; window.zomburst.game.time = 299.95; });
  await expect(page.getByRole('heading', { name: /victory/i })).toBeVisible();
  await page.getByRole('button', { name: 'Play Again', exact: true }).click();
  await expect.poll(async () => (await read(page)).state).toBe('PLAYING');
  expect(await read(page)).toMatchObject({ kills: 0, gold: 0, level: 1 });
  await page.evaluate(() => {
    const { game } = window.zomburst;
    game.clearArena();
    for (let index = 0; index < 500; index++) game.spawn('normal', 150 + index % 30, 150);
    game.infection = 99.99;
  });
  await expect(page.getByRole('heading', { name: /defeat|overrun|game over/i })).toBeVisible();
  await page.getByRole('button', { name: 'Play Again', exact: true }).click();
  await expect.poll(async () => (await read(page)).state).toBe('PLAYING');
  expect(await read(page)).toMatchObject({ kills: 0, gold: 0, level: 1 });
});

test.describe('mobile touch', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('a single touch drag kills in portrait and after rotation', async ({ page, context }) => {
    await play(page);
    const client = await context.newCDPSession(page);
    for (const [index, viewport] of [{ width: 390, height: 844 }, { width: 844, height: 390 }].entries()) {
      await page.setViewportSize(viewport);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await encounter(page, [{ type: 'normal', x: 325, y: 280 }]);
      const start = await worldPoint(page, 225, 280);
      const end = await worldPoint(page, 425, 280);
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(async () => (await read(page)).kills).toBe(index + 1);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }
  });
});


test('clears a held gesture when the window loses focus', async ({ page }) => {
  await play(page);
  const start = await worldPoint(page, 225, 280);
  const end = await worldPoint(page, 425, 280);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect.poll(async () => (await read(page)).state).toBe('PAUSED');
  await page.mouse.up();
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await encounter(page, [{ type: 'normal', x: 325, y: 280 }]);
  await page.mouse.move(end.x, end.y);
  await page.mouse.move(start.x, start.y, { steps: 1 });
  expect((await read(page)).kills).toBe(0);
});

test('combo pays its accumulated gold bonus once when it expires', async ({ page }) => {
  await play(page);
  await encounter(page, Array.from({ length: 10 }, (_, index) => ({
    type: 'normal',
    x: 269 + index * 13,
    y: 280,
  })));
  const start = await worldPoint(page, 215, 280);
  const end = await worldPoint(page, 460, 280);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 1 });
  await page.mouse.up();
  await expect.poll(async () => (await read(page)).kills).toBe(10);
  expect((await read(page)).gold).toBe(10);
  expect(await page.evaluate(() => window.zomburst.game.combo.highest)).toBe(10);
  await expect.poll(async () => (await read(page)).gold).toBe(11);
  await page.waitForTimeout(350);
  expect((await read(page)).gold).toBe(11);
});

for (const layout of [
  { name: 'desktop', width: 1440, height: 900, touch: false },
  { name: 'mobile', width: 390, height: 844, touch: true },
]) {
  test.describe(`${layout.name} gameplay evidence`, () => {
    test.use({
      viewport: { width: layout.width, height: layout.height },
      hasTouch: layout.touch,
      isMobile: layout.touch,
      deviceScaleFactor: layout.touch ? 2 : 1,
    });

    test('captures a live detonation and the run HUD', async ({ page, context }) => {
      await play(page);
      const targets = [
        ...Array.from({ length: 8 }, (_, index) => ({
          type: index === 3 ? 'exploder' : 'normal',
          x: 230 + (index % 4) * 36,
          y: 240 + Math.floor(index / 4) * 28,
        })),
        { type: 'tank', x: 432, y: 215 },
        { type: 'runner', x: 455, y: 335 },
        { type: 'normal', x: 200, y: 307 },
        { type: 'exploder', x: 390, y: 170 },
        { type: 'tank', x: 140, y: 150 },
        { type: 'runner', x: 110, y: 390 },
        { type: 'normal', x: 502, y: 365 },
      ];
      const center = await page.evaluate(() => {
        const { width, height } = window.zomburst.game;
        return { dx: width / 2 - 330, dy: height / 2 - 280 };
      });
      await encounter(page, targets.map(target => ({ ...target, x: target.x + center.dx, y: target.y + center.dy })));
      const start = await worldPoint(page, 215 + center.dx, 240 + center.dy);
      const end = await worldPoint(page, 350 + center.dx, 240 + center.dy);
      if (layout.touch) {
        const client = await context.newCDPSession(page);
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
      } else {
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 3 });
      }
      await expect.poll(async () => (await read(page)).kills, { intervals: [0, 15, 25, 50, 100] }).toBeGreaterThan(0);
      await page.screenshot({ path: `screenshots/${layout.name}-gameplay.png`, scale: 'css' });
      if (!layout.touch) await page.mouse.up();
    });
  });
}


test('keeps developer controls off the normal game surface', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /spawn 100/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});


test('Cursor Expansion changes the real attack reach after selection', async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0; });
  await play(page);
  await encounter(page, [{ type: 'normal', x: 361, y: 280 }]);
  const point = await worldPoint(page, 325, 280);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  expect((await read(page)).kills).toBe(0);
  await page.evaluate(() => {
    window.zomburst.game.xp = 12;
  });
  await expect(page.getByRole('button', { name: /cursor expansion/i })).toBeVisible();
  await page.getByRole('button', { name: /cursor expansion/i }).click();
  await expect.poll(async () => (await read(page)).state).toBe('PLAYING');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect.poll(async () => (await read(page)).kills).toBe(1);
  await page.mouse.up();
});



test('persists volume, mute, shake and reduced effects in local settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const volume = page.getByRole('slider', { name: 'Master volume' });
  await volume.fill('0.25');
  await page.getByRole('checkbox', { name: 'Mute' }).check();
  await page.getByRole('checkbox', { name: 'Screen shake' }).uncheck();
  await page.getByRole('checkbox', { name: 'Reduced effects' }).check();
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(volume).toHaveValue('0.25');
  await expect(page.getByRole('checkbox', { name: 'Mute' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Screen shake' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Reduced effects' })).toBeChecked();
});

test('developer controls taint the score and do not overwrite the personal best', async ({ page }) => {
  await page.goto('/?debug');
  await startFromMenu(page);
  await page.getByRole('button', { name: 'Spawn 100', exact: true }).click();
  expect(await page.evaluate(() => window.zomburst.game.tainted)).toBe(true);
  await expect.poll(async () => (await read(page)).population).toBeGreaterThanOrEqual(130);
  await page.evaluate(() => { window.zomburst.game.kills = 999; window.zomburst.game.bossDefeated = true; });
  await page.getByRole('spinbutton', { name: 'Run time in seconds' }).fill('300');
  await page.getByRole('button', { name: 'Set run time' }).click();
  await expect(page.getByRole('heading', { name: /victory/i })).toBeVisible();
  await expect(page.getByText('New personal best')).toHaveCount(0);
  const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('zomburst.profile') ?? 'null'));
  expect(profile.wallet.gold).toBe(0);
  expect(profile.progression.completedRuns).toBe(0);
  expect(profile.statistics.highestKills).toBe(0);
});
