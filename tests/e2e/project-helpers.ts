import { expect, type Page } from '@playwright/test';

export async function openFirstProject(page: Page, projectId?: string | null) {
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  if (projectId) {
    const name = await page.evaluate(async (id) => {
      const project = (await window.oyama.load(null)).projects.find((item) => item.id === id);
      if (!project) throw new Error('Expected project not found');
      return project.name;
    }, projectId);
    await page.getByRole('button', { name: `Open project ${name}`, exact: true }).click();
  } else await page.locator('.project-open').first().click();
  await expect(page.getByLabel('Prompt', { exact: true })).toBeVisible();
}
