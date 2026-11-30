import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

test.describe('App Móvil Chofer - Flujo Encadenado por Lugar de Entrega', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'chofer.perez@donyeyo.com.ar');
      localStorage.removeItem('dy_selected_hoja_ruta');
      localStorage.removeItem('dy_selected_lugar');
    });
  });

  test('completa wizard Inicio -> Lugares -> Entregas -> Devoluciones -> Cajones/Pallets -> Remitos -> Sugerencias', async ({ page }) => {
    const mock = await installMockApi(page, 'chofer.perez@donyeyo.com.ar');
    await page.goto('/');

    // Paso 1: Pantalla Inicio (Hojas de Ruta)
    await expect(page.getByText('Hojas de Ruta a Entregar')).toBeVisible();
    await expect(page.getByText('25952')).toBeVisible();

    // Sin HR seleccionada, intentar ir a Entregas muestra modal "Seleccione una Hoja de Ruta"
    await page.locator('.bottom-nav-btn', { hasText: 'Entregas' }).click();
    await expect(page.getByText('Seleccione una Hoja de Ruta')).toBeVisible();
    await page.getByRole('button', { name: 'Entendido' }).click();

    // Seleccionar Hoja de Ruta -> salta automáticamente a Paso 2 (Lugares)
    await page.locator('.hr-card.interactive').first().click();
    await expect(page.getByRole('heading', { name: 'Lugares de Entrega' })).toBeVisible();
    await expect(page.getByText(mock.LUGAR_CAPILLA)).toBeVisible();

    // Sin Lugar seleccionado, intentar ir a Entregas muestra modal "Seleccione un Lugar de Entrega"
    await page.locator('.bottom-nav-btn', { hasText: 'Entregas' }).click();
    await expect(page.getByText('Seleccione un Lugar de Entrega')).toBeVisible();
    await page.getByRole('button', { name: 'Entendido' }).click();

    // Elegir Lugar de Entrega -> salta automáticamente a Entregas consolidadas por producto
    await page.locator('.lugar-select-card', { hasText: mock.LUGAR_CAPILLA }).click();
    await expect(page.getByText('SALAME MILÁN X KG')).toBeVisible();
    await expect(page.getByText('Acumulado de 2 líneas')).toBeVisible();

    // Incrementar entregado y verificar SaveFab + guardado global
    await page.getByRole('button', { name: 'Incrementar entregado de SALAME MILÁN X KG' }).click();
    const saveFab = page.locator('.save-fab');
    await expect(saveFab).toBeVisible();
    await saveFab.click();
    await expect(page.getByText('Cambios Confirmados')).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.entregasPut).toBeGreaterThanOrEqual(1);

    // Devoluciones: con 1 cliente el acordeón abre automáticamente; modal solo muestra habituales
    await page.locator('.bottom-nav-btn', { hasText: 'Devol.' }).click();
    await expect(page.getByText('BRANDING TEAM S.A.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Agregar producto a devolver' })).toBeVisible();

    await page.getByRole('button', { name: 'Agregar producto a devolver' }).click();
    await expect(page.getByText('Con retorno del producto')).toBeVisible();

    // Verificar modal acotado de clientes habituales
    await page.getByRole('button', { name: /Agregar cliente para devolución/i }).click();
    await expect(page.getByText(`Clientes habituales en ${mock.LUGAR_CAPILLA}`)).toBeVisible();
    await expect(page.getByText('WAGGON S.R.L. (Habitual)')).toBeVisible();
    await page.locator('.dev-client-picker-item', { hasText: 'WAGGON S.R.L.' }).click();

    // Cajones y Pallets: con 1 cliente no muestra resumen; al agregar 2do cliente habitual sí lo muestra
    await page.locator('.bottom-nav-btn', { hasText: 'Cajones' }).click();
    await expect(page.getByText('PALLETS ENTREGADOS')).toBeVisible();
    await expect(page.locator('.cajones-pallets-summary')).toHaveCount(0);

    await page.getByRole('button', { name: /Agregar cliente en este lugar/i }).click();
    await page.locator('.dev-client-picker-item', { hasText: 'WAGGON S.R.L.' }).click();
    await expect(page.locator('.cajones-pallets-summary')).toBeVisible();
    await expect(page.getByText('Resumen del lugar · 2 clientes')).toBeVisible();

    // Remitos: actuales + viajes anteriores pendientes, formularios apilados, firma por ejemplar y "Volver a Remitos"
    await page.locator('.bottom-nav-btn', { hasText: 'Remitos' }).click();
    await expect(page.getByText('R-0050-008001')).toBeVisible();
    await expect(page.getByText('R-0050-007900')).toBeVisible();

    await page.getByText('R-0050-008001').click();
    await expect(page.getByText('¿Qué ejemplares recibiste?')).toBeVisible();
    await expect(page.getByRole('button', { name: /Volver a Remitos/i })).toBeVisible();

    // Seleccionar Triplicado y Cuatriplicado -> ambos formularios visibles apilados con firma individual
    await page.locator('.ejemplar-btn-triplicado').click();
    await page.locator('.ejemplar-btn-cuatriplicado').click();
    await expect(page.locator('.ejemplar-editor-panel')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /Registrar Firma Digital · Triplicado/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Registrar Firma Digital · Cuatriplicado/i })).toBeVisible();

    // Marcar Cliente en ambos ejemplares y confirmar
    const cards = page.locator('.ejemplar-editor-panel');
    await cards.nth(0).getByRole('button', { name: 'Cliente' }).click();
    await cards.nth(1).getByRole('button', { name: 'Cliente' }).click();
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await expect(page.getByText('¡Control Registrado!')).toBeVisible();
    expect(mock.getState().calls.remitoControlPut).toBe(1);

    // Esperar retorno a lista de remitos
    await expect(page.getByText('¡Control Registrado!')).toBeHidden({ timeout: 5000 });
    await expect(page.getByText('R-0050-008001').first()).toBeVisible({ timeout: 5000 });

    // Enviar sugerencia de mejora desde el Drawer
    await page.getByTitle('Abrir menú').click();
    await page.getByRole('button', { name: 'Sugerir una mejora' }).click();
    await expect(page.getByRole('heading', { name: 'Sugerir una mejora' })).toBeVisible();
    await page.locator('#sugerencia-asunto').fill('Agregar filtro rápido en entregas');
    await page.locator('#sugerencia-mensaje').fill('Sería muy útil filtrar productos por categoría al descargar.');
    await page.getByRole('button', { name: 'Enviar sugerencia' }).click();
    await expect(page.getByText('¡Sugerencia enviada!')).toBeVisible();
    expect(mock.getState().calls.sugerenciasPost).toBe(1);
    await page.getByRole('button', { name: 'Volver al sistema' }).click();
  });
});
