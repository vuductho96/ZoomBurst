import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { startFromMenu } from './start-run';

type Point = { x: number; y: number };
type Profile = {
  schemaVersion: number;
  revision: number;
  wallet: { gold: number; lifetimeGoldEarned: number; lifetimeGoldSpent: number };
  permanentUpgrades: Record<string, number>;
  progression: { selectedDifficultyId: string; completedRuns: number; victories: number; defeats: number };
  statistics: { lifetimeKills: number; highestKills: number };
  recentSettledRunIds: string[];
  settings: { language: string; volume: number; mute: boolean };
};
type Zombie = Point & { id: number; hp: number; speed: number };
type Game = {
  state: string; time: number; width: number; height: number;
  kills: number; gold: number; baseGold: number; comboGold: number; xp: number;
  cursorDamage: number; ranks: Record<string, number>; infection: number;
  runStats: { difficulty: { id: string; spawnMultiplier: number; risk: number; rewardMultiplier: number } };
  zombies: Map<number, Zombie>;
  clearArena(): void;
  spawn(type: 'normal' | 'tank', x: number, y: number): Zombie;
};
type Hooks = { game: Game; profileStore: { profile: Profile }; renderer: { worldToScreen(x: number, y: number): Point } };

const walletKey = 'zomburst.profile';
const backupKey = 'zomburst.profile.backup';

const profile = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null') as Profile | null, walletKey);

const snapshot = (page: Page) => page.evaluate(() => {
  const { game } = (window as unknown as { zomburst: Hooks }).zomburst;
  return {
    state: game.state, time: game.time, kills: game.kills, gold: game.gold, baseGold: game.baseGold,
    comboGold: game.comboGold, cursorDamage: game.cursorDamage, difficulty: game.runStats.difficulty.id, ranks: game.ranks,
    population: game.zombies.size, horde: game.runStats.difficulty,
  };
});

async function menu(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { zomburst?: Hooks }).zomburst?.profileStore));
}

async function lab(page: Page) {
  await page.getByRole('button', { name: 'Mutation Lab', exact: true }).click();
  await expect(page.getByRole('heading', { name: /mutation lab/i })).toBeVisible();
}

const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);
const quantity = (page: Page, count: string) => page.locator(`[data-quantity="${count}"]`);
const purchase = (page: Page) => page.getByRole('button', { name: 'Purchase', exact: true });
const difficulty = (page: Page, id: string) => page.locator(`[data-difficulty="${id}"]`);

async function expectRank(page: Page, id: string, rank: number) {
  await expect.poll(async () => (await profile(page))?.permanentUpgrades[id] ?? 0).toBe(rank);
}

async function forceWallet(page: Page, gold: number, levels: Record<string, number> = {}) {
  await menu(page);
  await page.evaluate(({ walletKey, gold, levels }) => {
    const store = (window as unknown as { zomburst: Hooks }).zomburst.profileStore;
    const saved = structuredClone(store.profile);
    saved.wallet.gold = gold;
    saved.wallet.lifetimeGoldEarned = gold;
    saved.permanentUpgrades = levels;
    localStorage.setItem(walletKey, JSON.stringify(saved));
  }, { walletKey, gold, levels });
  await page.reload();
}

async function targetTanks(page: Page, count: number) {
  return page.evaluate(count => {
    const { game, renderer } = (window as unknown as { zomburst: Hooks }).zomburst;
    game.clearArena();
    game.xp = -1_000_000;
    const x = game.width / 2;
    const y = game.height / 2;
    const ids = [];
    for (let index = 0; index < count; index++) {
      const z = game.spawn('tank', x + (index % 9 - 4) * 10, y + (Math.floor(index / 9) % 9 - 4) * 10);
      z.speed = 0;
      ids.push(z.id);
    }
    return { point: renderer.worldToScreen(x, y), ids };
  }, count);
}

async function meteorFarm(page: Page, count: number, expectedRunKills: number) {
  const { point } = await targetTanks(page, count);
  await page.mouse.move(point.x, point.y);
  await page.keyboard.press('1');
  await expect.poll(async () => (await snapshot(page)).kills).toBe(expectedRunKills);
}

async function finishRun(page: Page, won: boolean) {
  await page.evaluate(won => {
    const { game } = (window as unknown as { zomburst: Hooks }).zomburst;
    if (won) { Object.assign(game, { bossDefeated:true, time:299.99 }); return; }
    game.clearArena();
    for (let index = 0; index < 500; index++) game.spawn('normal', 150 + index % 30, 150);
    game.infection = 99.99;
  }, won);
  await expect(page.getByRole('heading', { name: won ? /victory/i : /overrun/i })).toBeVisible();
}

test('plays two runs, settles each once, reloads a purchase, and unlocks a higher horde', async ({ page }) => {
  await menu(page);
  await startFromMenu(page);
  await expect.poll(async () => (await snapshot(page)).state).toBe('PLAYING');
  expect((await snapshot(page)).cursorDamage).toBe(1);
  await meteorFarm(page, 25, 25);
  expect((await snapshot(page)).baseGold).toBe(125);
  expect((await profile(page))!.wallet.gold).toBe(0);
  await finishRun(page, true);
  const victory = await snapshot(page);
  const afterVictory = (await profile(page))!;
  expect(victory.comboGold).toBe(31);
  expect(afterVictory.wallet.gold).toBe(187);
  expect(afterVictory.wallet.lifetimeGoldEarned).toBe(187);
  expect(afterVictory.progression).toMatchObject({ completedRuns: 1, victories: 1, defeats: 0 });
  expect(afterVictory.statistics).toMatchObject({ lifetimeKills: 25, highestKills: 25 });
  expect(afterVictory.recentSettledRunIds).toHaveLength(1);
  const settlement = await page.locator('#panel').innerText();
  expect(settlement).toMatch(/combo bonus/i);
  expect(settlement).toMatch(/victory bonus/i);
  expect(settlement).toMatch(/187/);
  await page.screenshot({ path: 'screenshots/phase03-desktop-settlement.png', scale: 'css' });

  await lab(page);
  await node(page, 'D01').click();
  await purchase(page).click();
  await expectRank(page, 'D01', 1);
  expect((await profile(page))!.wallet.gold).toBe(87);
  await page.getByRole('button', { name: 'Inspect Stats', exact: true }).click();
  await expect(page.getByRole('row', { name: /cursor damage/i })).toContainText('1.2');
  await page.reload();
  await expectRank(page, 'D01', 1);
  expect((await profile(page))!.recentSettledRunIds).toEqual(afterVictory.recentSettledRunIds);

  await startFromMenu(page);
  const first = await snapshot(page);
  expect(first.cursorDamage).toBeCloseTo(1.2, 8);
  expect(first.ranks).toEqual({});
  const { ids } = await targetTanks(page, 1);
  const screen = await page.evaluate(id => {
    const { game, renderer } = (window as unknown as { zomburst: Hooks }).zomburst;
    const z = game.zombies.get(id)!;
    return renderer.worldToScreen(z.x, z.y);
  }, ids[0]);
  await page.mouse.click(screen.x, screen.y);
  const hp = () => page.evaluate(id => (window as unknown as { zomburst: Hooks }).zomburst.game.zombies.get(id)?.hp, ids[0]);
  await expect.poll(hp).toBeCloseTo(3.8, 8);
  await meteorFarm(page, 240, 240);
  await finishRun(page, false);
  const afterDefeat = (await profile(page))!;
  const defeat = await snapshot(page);
  expect(afterDefeat.wallet.gold).toBe(87 + defeat.baseGold + defeat.comboGold);
  expect(afterDefeat.progression).toMatchObject({ completedRuns: 2, victories: 1, defeats: 1 });
  expect(afterDefeat.statistics.lifetimeKills).toBe(265);
  expect(afterDefeat.recentSettledRunIds).toHaveLength(2);

  await lab(page);
  await node(page, 'H01').click();
  await quantity(page, '5').click();
  await purchase(page).click();
  await expectRank(page, 'H01', 5);
  await node(page, 'H03').click();
  await quantity(page, '1').click();
  await purchase(page).click();
  await expectRank(page, 'H03', 1);
  await menu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await difficulty(page, 'infested').click();
  await expect.poll(async () => (await profile(page))?.progression.selectedDifficultyId).toBe('infested');
  await page.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).difficulty).toBe('infested');
  expect((await snapshot(page)).horde).toMatchObject({ spawnMultiplier: 1.25, risk: 1.08 });
  expect((await profile(page))!.progression.selectedDifficultyId).toBe('infested');
});

test('resolves a victory before refresh only once and keeps temporary upgrades out of the profile', async ({ page }) => {
  await menu(page);
  await startFromMenu(page);
  await page.evaluate(() => {
    const { game } = (window as unknown as { zomburst: Hooks }).zomburst;
    game.xp = 12;
  });
  await expect.poll(async () => (await snapshot(page)).state).toBe('LEVEL_UP');
  const choice = page.locator('[data-upgrade]').first();
  const rank = (await choice.getAttribute('data-upgrade'))!;
  await choice.click();
  expect((await snapshot(page)).ranks[rank]).toBe(1);
  await meteorFarm(page, 8, 8);
  await finishRun(page, true);
  const settled = (await profile(page))!;
  expect(settled.wallet.gold).toBe(48);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const reloaded = (await profile(page))!;
  expect(reloaded.wallet).toEqual(settled.wallet);
  expect(reloaded.recentSettledRunIds).toEqual(settled.recentSettledRunIds);
  expect(reloaded.permanentUpgrades).toEqual({});
  await startFromMenu(page);
  expect((await snapshot(page)).ranks).toEqual({});
});

test('requires confirmation to abandon and pays no pending rewards', async ({ page }) => {
  await menu(page);
  await startFromMenu(page);
  await meteorFarm(page, 4, 4);
  expect((await snapshot(page)).baseGold).toBe(20);
  await page.locator('#pause').click();
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click();
  await expect(page.locator('#panel')).toContainText(/gold|reward/i);
  await page.getByRole('button', { name: 'Abandon Run', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect((await profile(page))!.wallet.gold).toBe(0);
  expect((await profile(page))!.progression.completedRuns).toBe(0);
  expect((await profile(page))!.statistics.lifetimeKills).toBe(0);
});

test('BUY 5 previews partial affordability and duplicate dispatch cannot overspend', async ({ page }) => {
  await forceWallet(page, 250);
  await lab(page);
  await node(page, 'D02').click();
  await expect(purchase(page)).toBeDisabled();
  await node(page, 'D01').click();
  await quantity(page, '5').click();
  await expect(page.locator('body')).toContainText(/230/);
  await expect(purchase(page)).toBeEnabled();
  await purchase(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expectRank(page, 'D01', 2);
  const saved = (await profile(page))!;
  expect(saved.wallet).toMatchObject({ gold: 20, lifetimeGoldSpent: 230 });
  await expect(purchase(page)).toBeDisabled();
  await node(page, 'D02').click();
  await expect(purchase(page)).toBeDisabled();
  expect((await profile(page))!.permanentUpgrades.D02 ?? 0).toBe(0);
});

test('a pointer double-click buys one quoted rank even when the next rank is affordable', async ({ page }) => {
  await forceWallet(page, 500);
  await lab(page);
  await node(page, 'D01').click();
  await purchase(page).dblclick();
  await expectRank(page, 'D01', 1);
  const saved = (await profile(page))!;
  expect(saved.wallet.gold).toBe(400);
});

test('BUY MAX charges the compounded sequence up to the cap and reloads', async ({ page }) => {
  const total = Array.from({ length: 20 }, (_, i) => Math.ceil(100 * 1.30 ** i)).reduce((a, b) => a + b, 0);
  await forceWallet(page, 100_000);
  await lab(page);
  await node(page, 'D01').click();
  await quantity(page, 'max').click();
  await purchase(page).click();
  await expectRank(page, 'D01', 20);
  expect((await profile(page))!.wallet).toMatchObject({ gold: 100_000 - total, lifetimeGoldSpent: total });
  await expect(purchase(page)).toBeDisabled();
  await node(page, 'D02').click();
  await quantity(page, '1').click();
  await expect(purchase(page)).toBeEnabled();
  await purchase(page).click();
  await expectRank(page, 'D02', 1);
  await page.reload();
  expect((await profile(page))!.permanentUpgrades).toMatchObject({ D01: 20, D02: 1 });
});

test('migrates legitimate legacy settings and high score without minting gold', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('zomburst.profile')) return;
    localStorage.setItem('zomburst.settings', JSON.stringify({ volume: 0.23, mute: true, language: 'vi-VN' }));
    localStorage.setItem('zomburst.record', '123');
  });
  await menu(page);
  const migrated = (await profile(page))!;
  expect(migrated.schemaVersion).toBe(1);
  expect(migrated.wallet.gold).toBe(0);
  expect(migrated.statistics.highestKills).toBe(123);
  expect(migrated.statistics.lifetimeKills).toBe(0);
  expect(migrated.settings).toMatchObject({ volume: 0.23, mute: true, language: 'vi-VN' });
  expect(await page.evaluate(() => localStorage.getItem('zomburst.record'))).toBe('123');
  await page.getByRole('button', { name: 'Records', exact: true }).click();
  await expect(page.getByRole('heading', { name: /records/i })).toBeVisible();
  await expect(page.locator('#panel')).toContainText('123');
  await page.reload();
  expect((await profile(page))!.wallet.gold).toBe(0);
});

test('restores the last valid backup when the authoritative save is corrupted', async ({ page }) => {
  await forceWallet(page, 340, { D01: 1 });
  const valid = (await profile(page))!;
  await page.evaluate(({ walletKey, backupKey, valid }) => {
    localStorage.setItem(backupKey, JSON.stringify(valid));
    localStorage.setItem(walletKey, '{"broken":');
  }, { walletKey, backupKey, valid });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect((await profile(page))!.wallet.gold).toBe(340);
  expect((await profile(page))!.permanentUpgrades.D01).toBe(1);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null').wallet.gold, backupKey)).toBe(340);
  await expect(page.locator('body')).toContainText(/restored|recovered/i);
});

test('exports valid profile JSON, rejects malformed imports, confirms replacement and confirms reset', async ({ page }) => {
  await forceWallet(page, 350, { D01: 1 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const exportedPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /export profile/i }).click();
  const exported = await exportedPromise;
  const exportedPath = await exported.path();
  expect(exportedPath).not.toBeNull();
  const data = JSON.parse(await readFile(exportedPath!, 'utf8')) as Profile;
  expect(data.wallet.gold).toBe(350);
  expect(data.permanentUpgrades.D01).toBe(1);
  expect(JSON.stringify(data)).not.toMatch(/transcript/i);

  const file = page.locator('#profile-file');
  await file.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...data, wallet: { ...data.wallet, gold: -1 } })),
  });
  await expect(page.locator('body')).toContainText(/invalid|could not import|cannot import/i);
  expect((await profile(page))!.wallet.gold).toBe(350);

  const replacement = { ...data, wallet: { gold: 901, lifetimeGoldEarned: 901, lifetimeGoldSpent: 0 } };
  await file.setInputFiles({
    name: 'valid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(replacement)),
  });
  const confirmation = page.getByRole('button', { name: /confirm import|replace profile|import profile/i }).last();
  await expect(confirmation).toBeVisible();
  expect((await profile(page))!.wallet.gold).toBe(350);
  await confirmation.click();
  await expect.poll(async () => (await profile(page))?.wallet.gold).toBe(901);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null').wallet.gold, backupKey)).toBe(350);

  await page.getByRole('button', { name: 'Reset Progress', exact: true }).click();
  expect((await profile(page))!.wallet.gold).toBe(901);
  await page.getByRole('button', { name: /confirm reset|reset progress/i }).last().click();
  await expect.poll(async () => (await profile(page))?.wallet.gold).toBe(0);
  expect((await profile(page))!.permanentUpgrades).toEqual({});
});

test('shows storage write failure and does not falsely persist a purchase', async ({ page }) => {
  await forceWallet(page, 230);
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (target, data) {
      if (target === key) throw new DOMException('Simulated quota exhaustion', 'QuotaExceededError');
      original.call(this, target, data);
    };
  }, walletKey);
  await lab(page);
  await node(page, 'D01').click();
  await purchase(page).click();
  await expect(page.locator('body')).toContainText(/unable to save|could not save|cannot save|failed to save|storage/i);
  expect((await profile(page))!.wallet.gold).toBe(230);
  expect((await profile(page))!.permanentUpgrades.D01 ?? 0).toBe(0);
});

test('browser tabs serialize economy updates and never open two active runs', async ({ page, context }) => {
  await forceWallet(page, 250);
  const other = await context.newPage();
  await menu(other);
  await lab(page);
  await lab(other);
  await Promise.all([node(page, 'D01').click(), node(other, 'D01').click()]);
  await Promise.all([quantity(page, '5').click(), quantity(other, '5').click()]);
  const dispatch = (tab: Page) => purchase(tab).evaluate((button: HTMLButtonElement) => button.click());
  await Promise.all([dispatch(page), dispatch(other)]);
  await expectRank(page, 'D01', 2);
  expect((await profile(page))!.wallet.gold).toBe(20);
  await menu(page);
  await menu(other);
  await startFromMenu(page);
  await expect.poll(async () => (await snapshot(page)).state).toMatch(/playing|paused/i);
  await other.getByRole('button', { name: 'Play', exact: true }).click();
  await other.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect(other.locator('body')).toContainText(/another tab|already active|active run/i);
  expect((await snapshot(other)).state).toBe('MAIN_MENU');
  if ((await snapshot(page)).state === 'PLAYING') await page.locator('#pause').click();
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Abandon Run', exact: true }).click();
  await other.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect.poll(async () => (await snapshot(other)).state).toBe('PLAYING');
  expect((await snapshot(other)).cursorDamage).toBeCloseTo(1.4, 8);
});

test('unlocked horde choice stays optional and persistent after reload', async ({ page }) => {
  await forceWallet(page, 0, { H01: 5, H03: 1 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(difficulty(page, 'infested')).toBeEnabled();
  await expect(difficulty(page, 'normal')).toBeEnabled();
  const locked = difficulty(page, 'outbreak');
  const unavailable = await locked.isDisabled() || await locked.getAttribute('aria-disabled') === 'true';
  if (!unavailable) await locked.click();
  expect((await profile(page))!.progression.selectedDifficultyId).toBe('normal');
  await difficulty(page, 'infested').click();
  await expect.poll(async () => (await profile(page))?.progression.selectedDifficultyId).toBe('infested');
  await page.reload();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await difficulty(page, 'normal').click();
  await page.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).difficulty).toBe('normal');
  expect((await profile(page))!.progression.selectedDifficultyId).toBe('normal');
});

async function expectTreeFits(page: Page) {
  const geometry = await page.evaluate(() => {
    const visible = (element: HTMLElement) => element.getBoundingClientRect().width > 0;
    const boxes = [...document.querySelectorAll<HTMLElement>('[data-node]')].filter(visible)
      .map(element => ({ id: element.dataset.node, box: element.getBoundingClientRect() }));
    const overlap: string[] = [];
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const width = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const height = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (width > 1 && height > 1) overlap.push(a.id + '/' + b.id);
      }
    }
    const overlay = document.querySelector<HTMLElement>('#overlay')!;
    const right = overlay.getBoundingClientRect().right;
    const walletBox = document.querySelector<HTMLElement>('.wallet')!.getBoundingClientRect();
    const purchaseBox = document.querySelector<HTMLElement>('[data-action="purchase"]')!.getBoundingClientRect();
    return { overlap, right, walletRight: walletBox.right, purchaseRight: purchaseBox.right, overflow: overlay.scrollWidth - overlay.clientWidth };
  });
  expect(geometry.overlap).toEqual([]);
  expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(geometry.walletRight).toBeLessThanOrEqual(geometry.right + 1);
  expect(geometry.purchaseRight).toBeLessThanOrEqual(geometry.right + 1);
}

test('captures the five desktop branches and the selected node purchase preview', async ({ page }) => {
  await forceWallet(page, 1850, { D01: 4, D02: 2, C01: 3, A01: 3, H01: 5, H03: 1, E01: 3 });
  await lab(page);
  await expect(page.locator('[data-node]')).toHaveCount(25);
  await node(page, 'D02').click();
  await expect(purchase(page)).toBeEnabled();
  await expectTreeFits(page);
  await page.screenshot({ path: 'screenshots/phase03-desktop-mutation-lab.png', scale: 'css' });
});

test.describe('Mutation Lab on a touch viewport', () => {
  test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

  test('shows branch selection, a usable purchase panel and no horizontal overflow', async ({ page }) => {
    await forceWallet(page, 1200, { D01: 3, C01: 3, A01: 3 });
    await lab(page);
    const arcane = page.getByRole('button', { name: /arcane mastery/i }).first();
    await arcane.tap();
    await node(page, 'A02').tap();
    await expect(purchase(page)).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await expectTreeFits(page);
    await page.screenshot({ path: 'screenshots/phase03-mobile-mutation-lab.png', scale: 'css' });
    await purchase(page).tap();
    await expectRank(page, 'A02', 1);
  });
});

test('captures permanent boosts at run start even when a second tab buys more', async ({ page, context }) => {
  await forceWallet(page, 500);
  const other = await context.newPage();
  await menu(other);
  await startFromMenu(page);
  expect((await snapshot(page)).cursorDamage).toBe(1);
  await lab(other);
  await node(other, 'D01').click();
  await purchase(other).click();
  await expectRank(other, 'D01', 1);
  expect((await snapshot(page)).cursorDamage).toBe(1);
  if ((await snapshot(page)).state === 'PLAYING') await page.locator('#pause').click();
  await page.getByRole('button', { name: 'Main Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Abandon Run', exact: true }).click();
  await startFromMenu(page);
  expect((await snapshot(page)).cursorDamage).toBeCloseTo(1.2, 8);
});

test('settles horde gold and permanent extraction exactly once at the selected tier', async ({ page }) => {
  await forceWallet(page, 0, { E01: 3, H01: 10, H02: 5, H03: 5, H04: 5 });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await difficulty(page, 'infested').click();
  await expect.poll(async () => (await profile(page))?.progression.selectedDifficultyId).toBe('infested');
  await page.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).state).toBe('PLAYING');
  await meteorFarm(page, 8, 8);
  const run = await snapshot(page);
  expect(run.horde.rewardMultiplier).toBeCloseTo(1 + 0.15 * 0.35, 8);
  const raw = 8 * 5 * 1.09 * (1 + 0.15 * 0.35);
  expect(run.baseGold).toBeCloseTo(raw, 8);
  await finishRun(page, false);
  expect((await profile(page))!.wallet.gold).toBe(Math.floor(raw));
});

test('reports a failed settlement and credits exactly once after explicit retry', async ({ page }) => {
  await menu(page);
  await startFromMenu(page);
  await meteorFarm(page, 6, 6);
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    const state = window as unknown as { allowSave?: boolean };
    Storage.prototype.setItem = function (target, data) {
      if (target === key && !state.allowSave) throw new DOMException('Simulated quota exhaustion', 'QuotaExceededError');
      original.call(this, target, data);
    };
  }, walletKey);
  await finishRun(page, true);
  await expect(page.locator('#app-notice')).toContainText(/gold was not saved/i);
  expect((await profile(page))!.wallet.gold).toBe(0);
  expect((await profile(page))!.recentSettledRunIds).toHaveLength(0);
  await page.evaluate(() => { (window as unknown as { allowSave: boolean }).allowSave = true; });
  await page.getByRole('button', { name: 'Retry Saving', exact: true }).click();
  await expect.poll(async () => (await profile(page))?.wallet.gold).toBe(36);
  expect((await profile(page))!.recentSettledRunIds).toHaveLength(1);
  await page.reload();
  expect((await profile(page))!.wallet.gold).toBe(36);
});

test('missing tab locks preserves practice play without promising progression', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
  await menu(page);
  await expect(page.locator('#app-notice')).toContainText(/read-only/i);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Start Practice', exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).state).toBe('PLAYING');
  await meteorFarm(page, 4, 4);
  await finishRun(page, true);
  await expect(page.locator('#app-notice')).toContainText(/practice run.*excluded/i);
  expect(await profile(page)).toBeNull();
});
