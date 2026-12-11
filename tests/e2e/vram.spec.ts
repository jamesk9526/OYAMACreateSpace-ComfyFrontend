import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';

test('bottom bar clears ComfyUI VRAM through named IPC and refreshes GPU status', async () => {
  const live = process.env.OYAMA_VRAM_LIVE === '1';
  const env = {
    ...process.env,
    OYAMA_MOCK: live ? '0' : '1',
    OYAMA_DATA_DIR: path.resolve('artifacts/e2e', `vram-${Date.now()}`),
  } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: ['.'], env });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const button = page
      .locator('footer.status')
      .getByRole('button', { name: 'Clear VRAM', exact: true });
    const readiness = await page.evaluate(() => window.oyama.checkConnection());
    expect(readiness.connected).toBe(true);
    if (live && (readiness.queue?.running || readiness.queue?.pending)) {
      await expect(button).toBeDisabled();
      const failure = await page.evaluate(async () => {
        try {
          await window.oyama.clearVram();
          return '';
        } catch (error) {
          return String(error);
        }
      });
      expect(failure).toMatch(/running or queued jobs|rigging or animation work/);
    } else {
      await expect(button).toBeEnabled({ timeout: 30000 });
      await button.click();
      await expect(page.getByRole('button', { name: 'Clearing…', exact: true })).toBeDisabled();
      await expect(page.locator('footer.status').getByRole('status')).toHaveText(
        live ? 'VRAM clear requested' : 'Mock VRAM clear requested',
      );
      await expect(button).toBeEnabled({ timeout: 30000 });
    }
    for (const size of [
      [1440, 900],
      [1100, 760],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]),
        size,
      );
      await page.screenshot({ path: `artifacts/vram-${live ? 'live' : 'mock'}-${size[0]}.png` });
      await expect(button).toBeVisible();
    }
    if (!live) {
      await page.evaluate(async () => {
        const data = await window.oyama.load(null);
        await window.oyama.saveSettings({ ...data.settings, mockScenario: 'disconnected' });
        await window.oyama.checkConnection();
      });
      await expect(button).toBeDisabled();
      const failure = await page.evaluate(async () => {
        try {
          await window.oyama.clearVram();
          return '';
        } catch (error) {
          return String(error);
        }
      });
      expect(failure).toContain('offline');
    }
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
