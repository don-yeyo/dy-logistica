import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe('App Móvil Chofer V2.1 - Flujo Encadenado', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'chofer.perez@donyeyo.com.ar');
      localStorage.removeItem('dy_selected_hoja_ruta');
      localStorage.removeItem('dy_selected_lugar');
    });
  });

  test('completa wizard Inicio -> Lugares -> Novedades -> Retornables -> Firmas -> Cierre -> Sugerencias', async ({ page }) => {
    const mock = await installMockApi(page, 'chofer.perez@donyeyo.com.ar');
    await page.goto('/');

    // Paso 1: Hojas de Ruta
    await expect(page.getByText('Hojas de Ruta a Entregar')).toBeVisible();
    await expect(page.getByText('25952')).toBeVisible();

    // Seleccionar HR -> Lugares
    await page.locator('.hr-card.interactive').first().click();
    await expect(page.getByRole('heading', { name: 'Lugares de Entrega' })).toBeVisible();
    await page.locator('.lugar-select-card', { hasText: mock.LUGAR_CAPILLA }).click();

    // Paso 3: Novedades (motivo primero, controles deshabilitados hasta elegir motivo)
    await expect(page.getByText('BRANDING TEAM S.A.')).toBeVisible();
    await page.getByRole('button', { name: 'Agregar novedad' }).click();

    const scanBtn = page.getByRole('button', { name: 'Escanear producto' });
    await expect(scanBtn).toBeDisabled();

    // MotivoSelect muestra solo ENTREGA y DEVOLUCION con badges
    await page.getByLabel('Motivo de novedad').click();
    await expect(page.getByRole('option', { name: /FALTANTE DE ORIGEN/i })).toBeVisible();
    await expect(page.getByRole('option', { name: /DEVOLUCIONES LIBRES/i })).toBeVisible();
    await page.getByRole('option', { name: /FALTANTE DE ORIGEN/i }).click();

    await expect(scanBtn).toBeEnabled();
    await scanBtn.click();
    await expect(page.getByRole('heading', { name: 'Escanear Producto' })).toBeVisible();
    await page.getByRole('button', { name: 'Ingresar manualmente' }).click();
    await page.locator('.scanner-manual-input').fill('7795293202158');
    await page.getByRole('button', { name: 'Seleccionar Producto' }).click();
    await expect(page.getByText('R-0050-008001')).toBeVisible();

    // Agregar cliente habitual del destino
    await page.getByRole('button', { name: /Agregar cliente de otros viajes/i }).click();
    await expect(page.getByRole('heading', { name: 'Clientes habituales del destino' })).toBeVisible();
    await page.locator('.dev-client-picker-item', { hasText: 'CLIENTE OTRO VIAJE SRL' }).click();
    await expect(page.getByText('CLIENTE OTRO VIAJE SRL')).toBeVisible();

    // SaveFab siempre visible: probar que si intenta cerrar faltan retornables y foto de remito
    await expect(page.locator('.save-fab')).toBeVisible();

    // Paso 4: Retornables (Cajones y Pallets con etiquetas cortas mobile y dif dev - ent)
    await page.locator('.bottom-nav-btn', { hasText: 'Retorn.' }).click();
    await expect(page.getByText('Cajones entr.')).toBeVisible();
    await expect(page.getByText('Pallets dev.')).toBeVisible();
    await page.getByLabel('Sumar CAJONES ENTREGADOS de BRANDING TEAM S.A.').click();
    await page.getByLabel('Sumar PALLETS DEVUELTOS de BRANDING TEAM S.A.').click();

    // Paso 5: Firmas (abre scanner primero -> Remitos de [cliente] -> switches -> cámara directa)
    await page.locator('.bottom-nav-btn', { hasText: 'Firmas' }).click();
    await expect(page.getByText('Falta fotografía de Remito R-0050-008001')).toBeVisible();
    await page.getByRole('button', { name: 'Registrar Remito' }).click();
    await expect(page.getByRole('heading', { name: 'Escanear código de barras del remito' })).toBeVisible();
    await page.getByRole('button', { name: 'Ingresar número manualmente' }).click();
    await page.locator('.scanner-manual-input').fill('005000008001');
    await page.getByRole('button', { name: 'Usar Remito' }).click();

    await expect(page.getByRole('heading', { name: 'Remitos de BRANDING TEAM S.A.' })).toBeVisible();
    await expect(page.getByLabel('Código de remito escaneado')).toHaveValue('R-0050-008001');
    await expect(page.getByRole('button', { name: 'Volver a Escanear' })).toBeVisible();
    await page.getByText('Firmado por Cliente').click();

    // Capturar fotografía a través del input nativo de cámara
    await page.locator('input[type="file"]').first().setInputFiles({
      name: 'remito_firmado.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_1X1_BASE64, 'base64')
    });
    await expect(page.getByText('Registro guardado')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.firmasPost).toBe(1);
    await expect(page.getByRole('button', { name: 'Registrar otro Remito' })).toBeVisible();
    await expect(page.getByText('Falta fotografía de Remito R-0050-008001')).toHaveCount(0);

    // Editar firmante con switches
    await expect(page.locator('img.firma-thumb-img').first()).toBeVisible();
    await page.getByLabel('Cambiar firmante').click();
    await page.getByText('Firmado por Distribuidor u Operador').click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    expect(mock.getState().calls.firmasPatch).toBe(1);

    // Cerrar informe desde SaveFab (botones separados)
    await page.locator('.save-fab').click();
    await expect(page.getByRole('button', { name: 'Continuar informando' })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar el informe y enviar' }).click();
    await expect(page.getByText('Cambios Confirmados')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.novedadesPost).toBe(1);
    expect(mock.getState().calls.retornablesPost).toBe(1);
    expect(mock.getState().calls.cerrarPost).toBe(1);

    // Cliente queda en estado cerrado (gris)
    await expect(page.getByText('Informe cerrado')).toBeVisible();

    // Sugerencia desde Drawer
    await page.getByTitle('Abrir menú').click();
    await page.getByRole('button', { name: 'Sugerir una mejora' }).click();
    await page.locator('#sugerencia-asunto').fill('Mejora V2.1');
    await page.locator('#sugerencia-mensaje').fill('Excelente flujo actualizado.');
    await page.getByRole('button', { name: 'Enviar sugerencia' }).click();
    await expect(page.getByText('¡Sugerencia enviada!')).toBeVisible();
    expect(mock.getState().calls.sugerenciasPost).toBe(1);
  });
});
