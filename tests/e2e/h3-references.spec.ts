import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';

test('Ref2VA shows character thumbnails and deduplicated attached media across restart', async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    OYAMA_MOCK: '1',
    OYAMA_DATA_DIR: path.resolve('artifacts/e2e', `h3-references-${Date.now()}`),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await openFirstProject(page);
    await expect(page.getByText('Mock ComfyUI', { exact: true })).toBeVisible();
    await page.locator('.navitem').filter({ hasText: 'Characters' }).click();
    await page.getByRole('button', { name: 'New character', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill('Mara');
    await page.getByRole('button', { name: 'Create master in ZImage' }).click();
    await page.getByRole('button', { name: 'Generate image', exact: true }).click();
    await expect(page.getByText('Image ready for review')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'Use image' }).click();
    await page.getByRole('button', { name: 'Save character' }).click();
    await page.locator('.navitem').filter({ hasText: 'Generate' }).click();
    await page.getByLabel('Mode', { exact: true }).selectOption('reference');
    await page
      .locator('.composer-tabs')
      .getByRole('button', { name: 'References', exact: true })
      .click();
    // Select the global master directly, then also through its character.
    const state = await page.evaluate(() => window.oyama.load());
    const record = state.records.find((item) => item.name === 'Mara')!;
    const master = state.assets.find((item) => item.id === record.masterAssetId)!;
    await page
      .locator('.h3-reference-choice')
      .filter({ has: page.locator(`img[src="oyama://thumbnail/${master.id}"]`) })
      .locator('input')
      .check();
    await page.getByRole('button', { name: 'Character', exact: true }).first().click();
    const choice = page.locator('.h3-reference-choice').filter({ hasText: 'Mara' });
    await expect
      .poll(() => choice.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await choice.locator('input').check();
    const attached = page.getByLabel('Attached references', { exact: true });
    await expect(attached.locator('.h3-reference-row')).toHaveCount(1);
    await expect(attached).toContainText('character: Mara');
    await expect(attached).toContainText('Direct reference');
    await expect(attached).toContainText('Attached · image 1');
    for (const [width, height] of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]),
        [width, height],
      );
      await expect(attached).toBeVisible();
      await page.screenshot({ path: `artifacts/h3-references-${width}.png` });
    }
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await expect(page.getByLabel('Attached references', { exact: true })).toContainText(
      'character: Mara',
    );
    await page.getByRole('button', { name: 'Choose characters' }).click();
    await page
      .locator('.h3-reference-choice')
      .filter({ hasText: 'Mara' })
      .locator('input')
      .uncheck();
    await expect(page.getByLabel('Attached references', { exact: true })).not.toContainText(
      'character: Mara',
    );
    await page.getByRole('button', { name: 'Edit references' }).click();
    await page
      .locator('.h3-reference-choice')
      .filter({ has: page.locator(`img[src="oyama://thumbnail/${master.id}"]`) })
      .locator('input')
      .uncheck();
    await expect(page.getByLabel('Attached references', { exact: true })).toContainText(
      'No reference media attached',
    );
  } finally {
    await app.close();
  }
});
