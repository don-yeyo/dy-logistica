import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

test.describe('Gestor de Escritorio (SysAdmin)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'gabrielt@donyeyo.com.ar');
    });
  });

  test('navega secciones del gestor y envía sugerencia desde menú del avatar', async ({ page }) => {
    const mock = await installMockApi(page, 'gabrielt@donyeyo.com.ar');
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Resumen Operativo' })).toBeVisible();
    await expect(page.getByText('25952')).toBeVisible();

    await page.locator('.admin-nav-item', { hasText: 'Usuarios y Roles' }).click();
    await expect(page.getByText('Gustavo Gorrese')).toBeVisible();

    await page.locator('.admin-nav-item', { hasText: 'Auditoría DB' }).click();
    await expect(page.getByText('APP_SUGERENCIAS')).toBeVisible();

    // Menú desplegable del avatar -> Sugerir una mejora
    await page.locator('.admin-avatar-btn').click();
    await page.locator('.admin-dropdown-item', { hasText: 'Sugerir una mejora' }).click();
    await expect(page.getByText('Gestor · Auditoría DB')).toBeVisible();

    await page.locator('#sugerencia-asunto').fill('Exportar auditoría a CSV');
    await page.locator('#sugerencia-mensaje').fill('Permitir descargar los registros filtrados en Excel/CSV.');
    await page.getByRole('button', { name: 'Enviar sugerencia' }).click();
    await expect(page.getByText('¡Sugerencia enviada!')).toBeVisible();
    expect(mock.getState().calls.sugerenciasPost).toBe(1);
  });
});
