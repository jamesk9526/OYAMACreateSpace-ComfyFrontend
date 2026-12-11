import { _electron as electron, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Projects startup, turntable isolation, lifecycle, SQLite backup and restart', async () => {
  const root = path.resolve('artifacts/e2e', `projects-${Date.now()}`);
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    OYAMA_MOCK: '1',
    OYAMA_DATA_DIR: root,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ['.'], env });
  const errors: string[] = [];
  try {
    let page = await app.firstWindow();
    page.on('pageerror', (error) => errors.push(error.message));
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    await expect(page.locator('.navitem').filter({ hasText: /^Generate/ })).toBeDisabled();
    await expect(page.getByLabel('Tool mode')).toBeDisabled();
    await expect(page.getByText(/Integrity: ok/)).toBeVisible();
    await expect(page.locator('.canvasarea')).toHaveCount(0);
    await page.getByLabel('Project name', { exact: true }).fill('Production A');
    await page.getByLabel('Project description').fill('Project-owned turntables and model views');
    await page.getByRole('button', { name: 'Save project details', exact: true }).click();
    await page.getByRole('button', { name: 'Open project Production A', exact: true }).click();
    await expect(page.getByLabel('Prompt', { exact: true })).toBeVisible();
    await page.getByLabel('Prompt', { exact: true }).fill('Project A draft');
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, path.resolve('public/mock/reference.png'));
    await page.getByRole('button', { name: 'Import image', exact: true }).click();
    await expect(page.getByLabel('Source image', { exact: true })).not.toHaveValue('');
    const sourceA = await page.getByLabel('Source image', { exact: true }).inputValue();
    await page.getByRole('button', { name: 'Multiview turntable', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByLabel('Turnaround resolution').selectOption('768');
    await page.getByRole('button', { name: 'Generate turnaround & frames', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('Turnaround candidates').getByRole('button')).toHaveCount(12);
    await page.getByLabel('Turnaround candidates').getByRole('button').nth(3).click();
    const viewA = await page.getByLabel('left model view', { exact: true }).inputValue();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Save & close' }).click();
    await page.locator('.navitem').filter({ hasText: 'Project Files' }).click();
    await page.getByLabel('New project name').fill('Production B');
    await page.getByRole('button', { name: 'Create project', exact: true }).click();
    await expect(page.getByLabel('Prompt', { exact: true })).toHaveValue('');
    await expect(page.locator('.doctabs')).not.toContainText('Modeling');
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('Source image', { exact: true })).toHaveValue('');
    await expect(
      page.getByLabel('Source image', { exact: true }).locator(`option[value="${sourceA}"]`),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Multiview turntable', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    const projects = await page.evaluate(() => window.oyama.load());
    const first = projects.projects.find((p) => p.name === 'Production A')!;
    const second = projects.projects.find((p) => p.name === 'Production B')!;
    expect(first.assetCount).toBe(14);
    const isolation = await page.evaluate(
      async ({ projectId, source }) => {
        const data = await window.oyama.load(projectId);
        let blocked = false;
        try {
          await window.oyama.saveDraft({
            projectId,
            moduleId: 'modeling',
            values: { sourceImage: source },
          });
        } catch {
          blocked = true;
        }
        return { assetCount: data.assets.length, drafts: data.drafts, jobs: data.jobs, blocked };
      },
      { projectId: second.id, source: sourceA },
    );
    expect(isolation).toMatchObject({ assetCount: 0, drafts: [], jobs: [], blocked: true });
    await page
      .locator('.navitem')
      .filter({ hasText: /^Assets$/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Project assets', exact: true })).toBeVisible();
    await expect(page.locator('.asset-card')).toHaveCount(0);
    await page.locator('.navitem').filter({ hasText: 'Project Files' }).click();
    await page.getByRole('button', { name: 'Archive project', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open project Production B', exact: true }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Archived', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Restore Production B', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Restore Production B', exact: true }).click();
    await page.getByRole('button', { name: 'Recent', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open project Production B', exact: true }),
    ).toBeVisible();
    const backup = path.resolve('artifacts/e2e', `project-backup-${Date.now()}.sqlite`);
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    }, backup);
    await page.getByRole('button', { name: 'Back up database', exact: true }).click();
    await expect(page.getByText('Database backup saved.', { exact: true })).toBeVisible();
    expect((await fs.stat(backup)).size).toBeGreaterThan(0);
    await expect(page.locator('.canvasarea')).toHaveCount(0);
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]),
        size,
      );
      await page.screenshot({ path: `artifacts/projects-home-${size[0]}.png` });
    }
    await page.getByRole('button', { name: 'Open project Production A', exact: true }).click();
    await expect(page.getByLabel('Prompt', { exact: true })).toHaveValue('Project A draft');
    await page.locator('.navitem').filter({ hasText: 'Modeling' }).click();
    await expect(page.getByLabel('Source image', { exact: true })).toHaveValue(sourceA);
    await page.getByRole('button', { name: 'Multiview turntable', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('Turnaround resolution')).toHaveValue('768');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByLabel('left model view', { exact: true })).toHaveValue(viewA);
    await page.getByRole('button', { name: 'Save & close' }).click();
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Open project Production A', exact: true }),
    ).toBeVisible();
    const state = await page.evaluate(() => window.oyama.load());
    expect(state.projects.find((p) => p.id === first.id)?.description).toBe(
      'Project-owned turntables and model views',
    );
    expect(
      state.drafts.find((d) => d.projectId === first.id && d.moduleId === 'modeling')?.values
        .viewImages,
    ).toMatchObject({ left: viewA });
    expect(
      state.assets
        .filter((a) => a.derivation?.operation === 'frame')
        .every((a) => a.projectId === first.id),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
