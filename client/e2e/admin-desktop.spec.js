import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

test.describe('Gestor de Escritorio V2.0 (SysAdmin)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'gabrielt@donyeyo.com.ar');
    });
  });

  test('navega secciones V2.0, edita motivo y envía sugerencia', async ({ page }) => {
    const mock = await installMockApi(page, 'gabrielt@donyeyo.com.ar');
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Resumen Operativo V2.0' })).toBeVisible();
    await expect(page.getByText('Balance de Pallets')).toBeVisible();

    await page.locator('.admin-nav-item', { hasText: 'Novedades & Motivos' }).click();
    await expect(page.getByText('DEVOLUCION_ANTERIOR')).toBeVisible();
    await page.getByRole('button', { name: /Clasificación de Motivos/i }).click();
    await page.getByLabel('Tipo de motivo ROTO').selectOption('DEVOLUCION');
    await expect(page.getByText(/Motivo #4 actualizado a "DEVOLUCION"/)).toBeVisible();
    expect(mock.getState().calls.motivosPut).toBe(1);

    await page.locator('.admin-nav-item', { hasText: 'Retornables' }).click();
    await expect(page.getByText('Pal. Ent.')).toBeVisible();

    await page.locator('.admin-nav-item', { hasText: 'Usuarios y Roles' }).click();
    await expect(page.getByText('Gustavo Gorrese')).toBeVisible();

    await page.locator('.admin-nav-item', { hasText: 'Auditoría DB' }).click();
    await expect(page.getByText('v2_REMITOS_FIRMADOS')).toBeVisible();

    await page.locator('.admin-avatar-btn').click();
    await page.locator('.admin-dropdown-item', { hasText: 'Sugerir una mejora' }).click();
    await page.locator('#sugerencia-asunto').fill('Exportar auditoría V2');
    await page.locator('#sugerencia-mensaje').fill('Agregar botón de descarga CSV.');
    await page.getByRole('button', { name: 'Enviar sugerencia' }).click();
    await expect(page.getByText('¡Sugerencia enviada!')).toBeVisible();
    expect(mock.getState().calls.sugerenciasPost).toBe(1);
  });
});
