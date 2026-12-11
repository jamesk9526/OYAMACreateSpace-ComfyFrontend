import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';
test('standalone setup controls, validated IPC and persisted rigging options', async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    OYAMA_MOCK: '1',
    OYAMA_DATA_DIR: path.resolve('artifacts/e2e', `skintokens-${Date.now()}`),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.connection').click();
    await expect(
      page.getByRole('button', { name: 'Auto setup / repair SkinTokens' }),
    ).toBeEnabled();
    await expect(page.getByRole('dialog')).toContainText('Ubuntu / WSL');
    const rejected = await page.evaluate(async () => {
      try {
        await window.oyama.setupSkinTokens(-1);
        return false;
      } catch {
        return true;
      }
    });
    expect(rejected).toBe(true);
    expect((await page.evaluate(() => window.oyama.skinTokensStatus())).phase).toBe('missing');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByRole('button', { name: 'Rig model · SkinTokens' })).toBeDisabled();
    await page.getByRole('switch', { name: 'Skin existing skeleton' }).click();
    await page.getByRole('switch', { name: 'Voxel skin cleanup' }).click();
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]),
        size,
      );
      await page.screenshot({ path: `artifacts/skintokens-controls-${size[0]}.png` });
    }
    await expect
      .poll(async () => {
        const snapshot = await page.evaluate(() => window.oyama.load());
        return snapshot.drafts.find((draft) => draft.moduleId === 'modeling')?.values
          .rigPostprocess;
      })
      .toBe(true);
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByRole('switch', { name: 'Skin existing skeleton' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('switch', { name: 'Voxel skin cleanup' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  } finally {
    await app.close();
  }
});
