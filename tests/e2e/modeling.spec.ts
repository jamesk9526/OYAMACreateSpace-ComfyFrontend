import { openFirstProject } from './project-helpers';
import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';
test('Modeling modes, ZImage input and canonical draft restart', async () => {
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    OYAMA_MOCK: '1',
    OYAMA_DATA_DIR: path.resolve('artifacts/e2e', `modeling-${Date.now()}`),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await openFirstProject(page);
    await expect(page.getByText('Mock ComfyUI', { exact: true })).toBeVisible();
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await page.getByLabel('Mode', { exact: true }).selectOption('character');
    await page.getByLabel('Look', { exact: true }).selectOption('animated');
    await page.getByLabel('Modeling description').fill('A forest explorer');
    await expect(page.getByRole('button', { name: 'GENERATE MODEL', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Create image · ZImage' }).click();
    await expect(page.getByRole('dialog')).toContainText('Create Modeling input');
    await expect(page.getByRole('dialog').locator('textarea').first()).toHaveValue(
      /A forest explorer[\s\S]*neutral A-pose/,
    );
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Character pose').selectOption('t');
    await expect(dialog.locator('textarea').first()).toHaveValue(/T-pose/);
    await dialog.locator('textarea').first().fill('An edited explorer');
    await dialog.getByRole('button', { name: 'Augment prompt' }).click();
    await expect(dialog.locator('textarea').first()).toHaveValue(/An edited explorer[\s\S]*T-pose/);
    await dialog.getByLabel('Character pose').selectOption('none');
    await expect(dialog.locator('textarea').first()).not.toHaveValue(/T-pose|A-pose/);
    await dialog.getByLabel('Character pose').selectOption('t');
    await dialog.getByLabel('Image background').selectOption('gray');
    await dialog.getByLabel('Image lighting').selectOption('flat');
    await dialog.getByRole('button', { name: 'Generate image', exact: true }).click();
    await expect
      .poll(async () => {
        const state = await page.evaluate(() => window.oyama.load());
        const job = state.jobs.find((j) => j.moduleId === 'zimage' && j.status === 'complete');
        return job?.snapshot.prompt;
      })
      .toMatch(
        /An edited explorer[\s\S]*T-pose[\s\S]*plain gray background[\s\S]*Flat even reference lighting/,
      );
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]),
        size,
      );
      await page.screenshot({ path: `artifacts/modeling-augmentation-${size[0]}.png` });
    }
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: 'Match Comfy settings' }).click();
    await expect(page.getByLabel('Shape resolution', { exact: true })).toHaveValue('1536');
    await expect(page.getByLabel('Target triangles', { exact: true })).toHaveValue('700000');
    await expect(page.getByLabel('Texture size', { exact: true })).toHaveValue('4096');
    await expect(page.getByLabel('Shape seed', { exact: true })).toHaveValue('42');
    await expect(page.getByLabel('Texture seed', { exact: true })).toHaveValue('43');
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, path.resolve('public/mock/reference.png'));
    await page.getByRole('button', { name: 'Import image', exact: true }).click();
    await expect(page.getByLabel('Source image', { exact: true })).not.toHaveValue('');
    for (const [width, height] of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]),
        [width, height],
      );
      await page.screenshot({ path: `artifacts/modeling-controls-${width}.png` });
    }
    await expect
      .poll(async () => {
        const s = await page.evaluate(() => window.oyama.load());
        return s.drafts.find((d) => d.moduleId === 'modeling')?.values.description;
      })
      .toBe('A forest explorer');
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await expect(page.getByText('Mock ComfyUI', { exact: true })).toBeVisible();
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('Mode', { exact: true })).toHaveValue('character');
    await expect(page.getByLabel('Look', { exact: true })).toHaveValue('animated');
    await expect(page.getByLabel('Modeling description')).toHaveValue('A forest explorer');
    await expect(page.getByLabel('Character pose')).toHaveValue('t');
    await expect(page.getByLabel('Image background')).toHaveValue('gray');
    await page.getByRole('button', { name: 'Multiview turntable', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Step 1 of 4');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('Turnaround resolution')).toHaveValue('1024');
    await page.getByLabel('Turnaround orbit').selectOption('counterclockwise');
    await page.getByRole('button', { name: 'Generate turnaround & frames', exact: true }).click();
    await expect
      .poll(
        async () => {
          const state = await page.evaluate(() => window.oyama.load());
          return state.jobs.find((j) => j.moduleId === 'ltx')?.status;
        },
        { timeout: 30000 },
      )
      .toBe('complete');
    const turn = await page.evaluate(async () => {
      const state = await window.oyama.load();
      return {
        job: state.jobs.find((j) => j.moduleId === 'ltx')!,
        source: state.drafts.find((d) => d.moduleId === 'modeling')?.values.sourceImage,
      };
    });
    expect(turn.job.snapshot).toMatchObject({
      firstFrame: turn.source,
      mode: 'turnaround',
      width: 1024,
      height: 1024,
      profile: 'quality',
      modelFrameSamples: 12,
      msr: { enabled: false },
    });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('Turnaround candidates').getByRole('button')).toHaveCount(12);
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await page.getByLabel('Turnaround candidates').getByRole('button').nth(3).click();
    await expect(page.getByLabel('left model view', { exact: true })).not.toHaveValue('');
    await page.getByLabel('Assign candidate to').selectOption('back');
    await page.getByLabel('Turnaround candidates').getByRole('button').nth(6).click();
    await page.getByLabel('Manual frame index').fill('7');
    await page.getByRole('button', { name: 'Extract selected frame', exact: true }).click();
    await expect(page.getByLabel('Turnaround candidates').getByRole('button')).toHaveCount(13);
    const leftView = await page.getByLabel('left model view', { exact: true }).inputValue();
    await page.getByLabel('right model view', { exact: true }).selectOption(leftView);
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await page.getByLabel('right model view', { exact: true }).selectOption('');
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.oyama.load())).drafts.find(
            (d) => d.moduleId === 'modeling',
          )?.values.turnaroundDirection,
      )
      .toBe('counterclockwise');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 760));
    await page.getByLabel('Turnaround candidates').scrollIntoViewIfNeeded();
    expect(
      await page
        .getByLabel('Turnaround candidates')
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    ).toBe(true);
    await page.screenshot({ path: 'artifacts/turnaround-controls-1100.png' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 900));
    await page.getByLabel('Turnaround candidates').scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'artifacts/turnaround-controls-1440.png' });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Render model', exact: true })).toBeDisabled();
    await expect(page.getByRole('dialog')).toContainText('Pixal3D requires live ComfyUI.');
    await page.getByRole('dialog').getByLabel('Target triangles', { exact: true }).fill('20000');
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]),
        size,
      );
      await page.screenshot({ path: `artifacts/turnaround-render-${size[0]}.png` });
    }
    await page.getByRole('button', { name: 'Save & close' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.oyama.load())).drafts.find(
            (d) => d.moduleId === 'modeling',
          )?.values.targetFaces,
      )
      .toBe(20000);
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await openFirstProject(page);
    await expect(page.getByText('Mock ComfyUI', { exact: true })).toBeVisible();
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('Target triangles', { exact: true })).toHaveValue('20000');
    await page.getByRole('button', { name: 'Multiview turntable', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('Turnaround orbit')).toHaveValue('counterclockwise');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('left model view', { exact: true })).not.toHaveValue('');
    await expect(page.getByLabel('back model view', { exact: true })).not.toHaveValue('');
    await expect(page.getByLabel('Turnaround candidates').getByRole('button')).toHaveCount(13);
    const frames = await page.evaluate(async () =>
      (await window.oyama.load()).assets.filter((a) => a.derivation?.operation === 'frame'),
    );
    expect(frames).toHaveLength(13);
    expect(new Set(frames.map((a) => a.parentAssetId)).size).toBe(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    // A selected candidate image must not become the legacy LTX video extraction source.
    await page
      .locator('.navitem')
      .filter({ hasText: /^Assets$/ })
      .click();
    await page.locator('.asset-card').filter({ hasText: /frame/ }).first().click();
    await page.locator('.navitem').filter({ hasText: 'LTX 2.5 Video' }).first().click();
    await page.getByLabel('LTX mode').selectOption('turnaround');
    await page.getByRole('button', { name: 'Save 4 views', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.oyama.load())).assets.filter(
            (a) => a.derivation?.operation === 'frame',
          ).length,
      )
      .toBe(17);
  } finally {
    await app.close();
  }
});
