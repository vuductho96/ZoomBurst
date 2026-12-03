import { expect, type Page } from '@playwright/test';

export async function startFromMenu(page: Page) {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Start Run', exact: true }).click();
  await expect(page.locator('#pause')).toBeVisible();
}
