import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe('App Móvil Chofer V2.0 - Flujo Encadenado', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'chofer.perez@donyeyo.com.ar');
      localStorage.removeItem('dy_selected_hoja_ruta');
      localStorage.removeItem('dy_selected_lugar');
    });
  });

  test('completa wizard Inicio -> Lugares -> Novedades -> Retornables -> Firmas (foto + editar firmante + eliminar) -> Sugerencias', async ({ page }) => {
    const mock = await installMockApi(page, 'chofer.perez@donyeyo.com.ar');
    await page.goto('/');

    // Paso 1: Hojas de Ruta
    await expect(page.getByText('Hojas de Ruta a Entregar')).toBeVisible();
    await expect(page.getByText('25952')).toBeVisible();

    // Seleccionar HR -> Lugares
    await page.locator('.hr-card.interactive').first().click();
    await expect(page.getByRole('heading', { name: 'Lugares de Entrega' })).toBeVisible();
    await page.locator('.lugar-select-card', { hasText: mock.LUGAR_CAPILLA }).click();

    // Paso 3: Novedades (salta automáticamente aquí)
    await expect(page.getByText('BRANDING TEAM S.A.')).toBeVisible();
    await page.getByRole('button', { name: 'Escanear producto' }).click();
    await page.getByRole('button', { name: 'Ingresar MTX manualmente' }).click();
    await page.locator('.scanner-manual-input').fill('7795293202158');
    await page.getByRole('button', { name: 'Seleccionar Producto' }).click();

    // Elegir motivo "ROTO" (ENTREGA o DEVOLUCION) -> pide elegir entre "Entrega actual" y "Devolución de entregas anteriores"
    await page.getByLabel('Motivo de novedad').selectOption('4');
    await expect(page.getByRole('button', { name: 'Entrega actual' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Devolución de entregas anteriores' })).toBeVisible();
    await page.getByRole('button', { name: 'Entrega actual' }).click();
    await expect(page.getByText('R-0050-008001')).toBeVisible();

    // Agregar cliente de otros viajes
    await page.getByRole('button', { name: /Agregar cliente de otros viajes/i }).click();
    await page.locator('.dev-client-picker-item', { hasText: 'CLIENTE OTRO VIAJE SRL' }).click();
    await expect(page.getByText('CLIENTE OTRO VIAJE SRL')).toBeVisible();

    // Guardar vía SaveFab global
    await page.locator('.save-fab').click();
    await expect(page.getByText('Cambios Confirmados')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.novedadesPost).toBe(1);

    // Paso 4: Retornables (Cajones y Pallets)
    await page.locator('.bottom-nav-btn', { hasText: 'Retorn.' }).click();
    await expect(page.getByText('CAJONES ENTREGADOS')).toBeVisible();
    await expect(page.getByText('PALLETS ENTREGADOS')).toBeVisible();
    await page.getByLabel('Sumar CAJONES ENTREGADOS de BRANDING TEAM S.A.').click();
    await page.getByLabel('Sumar PALLETS ENTREGADOS de BRANDING TEAM S.A.').click();
    await page.locator('.save-fab').click();
    await expect(page.getByText('Cambios Confirmados')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.retornablesPost).toBe(1);

    // Paso 5: Firmas (firmante obligatorio -> cámara -> listado -> editar -> eliminar)
    await page.locator('.bottom-nav-btn', { hasText: 'Firmas' }).click();
    await page.getByRole('button', { name: 'Fotografiar' }).click();
    const contBtn = page.getByRole('button', { name: 'Continuar a Cámara' });
    await expect(contBtn).toBeDisabled();
    await page.getByRole('button', { name: 'Firma Cliente' }).click();
    await expect(contBtn).toBeEnabled();
    await contBtn.click();

    await page.locator('input[type="file"]').first().setInputFiles({
      name: 'remito_firmado.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_1X1_BASE64, 'base64')
    });
    await expect(page.getByText('Registro guardado')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.firmasPost).toBe(1);

    // Verificar thumbnail y editar firmante
    await expect(page.locator('img.firma-thumb-img').first()).toBeVisible();
    await page.getByLabel('Cambiar firmante').click();
    await page.getByRole('button', { name: 'Ambas firmas' }).click();
    await page.getByRole('button', { name: 'Guardar' }).click();
    expect(mock.getState().calls.firmasPatch).toBe(1);

    // Eliminar firma
    await page.getByLabel('Eliminar imagen').click();
    await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
    await expect(page.getByText('Todavía no hay fotos de remitos firmados')).toBeVisible();
    expect(mock.getState().calls.firmasDelete).toBe(1);

    // Sugerencia desde Drawer
    await page.getByTitle('Abrir menú').click();
    await page.getByRole('button', { name: 'Sugerir una mejora' }).click();
    await page.locator('#sugerencia-asunto').fill('Mejora V2');
    await page.locator('#sugerencia-mensaje').fill('Excelente flujo unificado.');
    await page.getByRole('button', { name: 'Enviar sugerencia' }).click();
    await expect(page.getByText('¡Sugerencia enviada!')).toBeVisible();
    expect(mock.getState().calls.sugerenciasPost).toBe(1);
  });
});
