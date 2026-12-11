import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';
test('AI action presets, canonical options and safe setup boundary persist', async () => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  env.OYAMA_MOCK = '1';
  env.OYAMA_DATA_DIR = path.resolve('artifacts/e2e', `animation-${Date.now()}`);
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await page.getByLabel('Animation action').selectOption('Run');
    await expect(page.getByLabel('Motion prompt')).toHaveValue(/person runs/);
    await page.getByLabel('Animation rig type').selectOption('truebones');
    await expect(page.getByLabel('Motion prompt')).toHaveValue(/quadruped animal runs/);
    await page.getByLabel('Motion prompt').fill('A bear sprints up a slope.');
    await page.getByLabel('Animation rig type').selectOption('objaverse');
    await expect(page.getByLabel('Motion prompt')).toHaveValue('A bear sprints up a slope.');
    await page.getByRole('switch', { name: 'Blend loop seam' }).click();
    await page.getByText('Animation settings', { exact: true }).click();
    await expect(page.getByLabel('Motion reconstruction')).toHaveValue('human-ik');
    await page.getByLabel('Motion reconstruction').selectOption('fk');
    await page.getByRole('switch', { name: 'Human anatomy guidance' }).click();
    await page.getByRole('switch', { name: 'Smooth skin weights' }).click();
    await page.getByLabel('Motion seed', { exact: true }).fill('77');
    await expect(
      page.getByRole('button', { name: 'Generate AI animation', exact: true }),
    ).toBeDisabled();
    await page.locator('.connection').click();
    await expect(
      page.getByRole('button', { name: 'Auto setup / repair UniMate', exact: true }),
    ).toBeEnabled();
    const rejected = await page.evaluate(async () => {
      try {
        await window.oyama.setupMotion(-1);
        return false;
      } catch {
        return true;
      }
    });
    expect(rejected).toBe(true);
    expect((await page.evaluate(() => window.oyama.motionStatus())).phase).toBe('missing');
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]),
        size,
      );
      await page
        .getByRole('button', { name: 'Auto setup / repair UniMate', exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({ path: `artifacts/animation-settings-${size[0]}.png` });
    }
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.oyama.load())).drafts.find(
            (draft) => draft.moduleId === 'modeling',
          )?.values.motionSeed,
      )
      .toBe(77);
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('Animation action')).toHaveValue('Run');
    await page.getByText('Animation settings', { exact: true }).click();
    await expect(page.getByLabel('Motion reconstruction')).toHaveValue('fk');
    await expect(page.getByRole('switch', { name: 'Smooth skin weights' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('switch', { name: 'Human anatomy guidance' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(page.getByLabel('Motion prompt')).toHaveValue('A bear sprints up a slope.');
    await expect(page.getByRole('switch', { name: 'Blend loop seam' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  } finally {
    await app.close();
  }
});
