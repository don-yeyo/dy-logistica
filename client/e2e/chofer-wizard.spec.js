import { test, expect } from '@playwright/test';
import { installMockApi } from './fixtures/mockApi.js';

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe('App Móvil Chofer - Flujo Encadenado por Lugar de Entrega', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('dy_impersonated_email', 'chofer.perez@donyeyo.com.ar');
      localStorage.removeItem('dy_selected_hoja_ruta');
      localStorage.removeItem('dy_selected_lugar');
    });
  });

  test('completa wizard Inicio -> Lugares -> Entregas -> Devoluciones (escaneo) -> Cajones -> Remitos (Camera-First sin ejemplares) -> Sugerencias', async ({ page }) => {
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

    // Sin Lugar seleccionado, intentar ir a Remitos exige elegir Lugar primero (auditoría)
    await page.locator('.bottom-nav-btn', { hasText: 'Remitos' }).click();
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

    // Devoluciones: flujo único sin devolución libre, escaneo MTX destacado + clientes habituales
    await page.locator('.bottom-nav-btn', { hasText: 'Devol.' }).click();
    await expect(page.getByText('BRANDING TEAM S.A.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Escanear producto' })).toBeVisible();

    // Probar agregado por escaneo manual MTX
    await page.getByRole('button', { name: 'Escanear producto' }).click();
    await expect(page.getByText('Escanear Producto (MTX)')).toBeVisible();
    await page.getByRole('button', { name: 'Ingresar MTX manualmente' }).click();
    await page.locator('.scanner-manual-input').fill('7795293202158');
    await page.getByRole('button', { name: 'Seleccionar Producto' }).click();
    await expect(page.getByText('Con retorno del producto')).toBeVisible();

    // Seleccionar motivo en la fila recién agregada y verificar comprobante digital al guardar
    await page.locator('select.dev-green-input').first().selectOption('1');
    await expect(saveFab).toBeVisible();
    await saveFab.click();
    await expect(page.getByText('Cambios Confirmados')).toBeVisible();
    await expect(page.getByText(/comprobante enviado por email/i)).toBeVisible();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    expect(mock.getState().calls.devolucionesPost).toBe(1);

    // Verificar modal acotado de clientes habituales en Devoluciones
    await page.getByRole('button', { name: /Agregar cliente para devolución/i }).click();
    await expect(page.getByText(`Clientes habituales en ${mock.LUGAR_CAPILLA}`)).toBeVisible();
    await expect(page.getByText('WAGGON S.R.L. (Habitual)')).toBeVisible();
    await page.locator('.dev-client-picker-item', { hasText: 'WAGGON S.R.L.' }).click();

    // Cajones y Pallets
    await page.locator('.bottom-nav-btn', { hasText: 'Cajones' }).click();
    await expect(page.getByText('PALLETS ENTREGADOS')).toBeVisible();
    await expect(page.locator('.cajones-pallets-summary')).toHaveCount(0);

    await page.getByRole('button', { name: /Agregar cliente en este lugar/i }).click();
    await page.locator('.dev-client-picker-item', { hasText: 'WAGGON S.R.L.' }).click();
    await expect(page.locator('.cajones-pallets-summary')).toBeVisible();
    await expect(page.getByText('Resumen del lugar · 2 clientes')).toBeVisible();

    // Remitos: vista por defecto Camera-First + botón secundario "Ver pendientes"
    await page.locator('.bottom-nav-btn', { hasText: 'Remitos' }).click();
    await expect(page.getByRole('heading', { name: 'Escanear Remito' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Ver pendientes/i })).toBeVisible();

    // Buscar manualmente remito de OTRO recorrido / hoja de ruta (990001)
    await page.getByRole('button', { name: 'Ingresar número manualmente' }).click();
    await page.locator('.scanner-manual-input').fill('990001');
    await page.getByRole('button', { name: 'Buscar Remito' }).click();

    await expect(page.getByText('R-0099-000123')).toBeVisible();
    await expect(page.getByText(/Este remito pertenece a otra Hoja de Ruta/i)).toBeVisible();
    await expect(page.getByText('¿Qué ejemplares recibiste?')).toHaveCount(0);

    // Confirmar / Guardar Remito deshabilitado hasta completar Firmante + Evidencia #1
    const confirmBtn = page.getByRole('button', { name: /Confirmar \/ Guardar Remito/i });
    await expect(confirmBtn).toBeDisabled();
    await expect(page.getByText('Tocar para tomar una foto')).toBeVisible();
    await expect(page.getByText('Tocar para firmar')).toBeVisible();

    await page.getByRole('button', { name: 'Firma Cliente', exact: true }).click();
    await expect(confirmBtn).toBeDisabled();

    // Evidencia #1: cargar fotografía física en card táctil
    await page.locator('input[type="file"]').nth(0).setInputFiles({
      name: 'remito1.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_1X1_BASE64, 'base64')
    });
    await expect(page.getByText(/Foto adjunta/)).toBeVisible();
    await expect(confirmBtn).toBeDisabled();

    // Evidencia #1: tocar card "Tocar para firmar" -> modal full-screen con firma + DNI + Aclaración
    await page.getByRole('button', { name: 'Tocar para firmar' }).click();
    await expect(page.getByText('Firma y Datos del Firmante')).toBeVisible();
    const canvasBox1 = await page.locator('canvas.signature-canvas-full').boundingBox();
    await page.mouse.move(canvasBox1.x + 30, canvasBox1.y + 40);
    await page.mouse.down();
    await page.mouse.move(canvasBox1.x + 150, canvasBox1.y + 90);
    await page.mouse.up();
    await page.getByLabel('DNI del firmante').fill('30123456');
    await page.getByLabel('Aclaración del firmante').fill('Juan Pérez');
    await page.getByRole('button', { name: 'Confirmar Firma' }).click();
    await expect(page.getByText('DNI 30123456')).toBeVisible();
    await expect(confirmBtn).toBeEnabled();

    // Agregar Evidencia #2 -> deshabilita guardar hasta completar Foto + Firma + DNI
    await page.getByRole('button', { name: /Agregar otra evidencia/i }).click();
    await expect(page.getByText('Evidencia #2', { exact: true })).toBeVisible();
    await expect(confirmBtn).toBeDisabled();

    await page.locator('input[type="file"]').nth(1).setInputFiles({
      name: 'remito2.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_1X1_BASE64, 'base64')
    });
    await page.getByRole('button', { name: 'Tocar para firmar' }).click();
    const canvasBox2 = await page.locator('canvas.signature-canvas-full').boundingBox();
    await page.mouse.move(canvasBox2.x + 30, canvasBox2.y + 40);
    await page.mouse.down();
    await page.mouse.move(canvasBox2.x + 150, canvasBox2.y + 90);
    await page.mouse.up();
    await page.getByLabel('DNI del firmante').fill('28999111');
    await page.getByLabel('Aclaración del firmante').fill('María López');
    await page.getByRole('button', { name: 'Confirmar Firma' }).click();
    await expect(page.getByText('DNI 28999111')).toBeVisible();
    await expect(confirmBtn).toBeEnabled();

    await confirmBtn.click();
    await expect(page.getByText('¡Control Registrado!')).toBeVisible();
    expect(mock.getState().calls.remitoControlPut).toBe(1);
    expect(mock.getState().lastControlPayload.evidencias).toHaveLength(2);
    expect(mock.getState().lastControlPayload.evidencias[0].firma_url).toBe('/uploads/FIRMA_CHOFER_mock.png');
    expect(mock.getState().lastControlPayload.evidencias[0].firma_digital_base64).toBeNull();
    await expect(page.getByText('¡Control Registrado!')).toBeHidden({ timeout: 5000 });

    // Ir al listado secundario ("Ver pendientes") y re-abrir un remito ya registrado para sumar firma faltante
    await page.getByRole('button', { name: /Ver pendientes/i }).click();
    await expect(page.getByText('R-0050-008001')).toBeVisible();
    await expect(page.getByText('R-0050-007900')).toBeVisible();

    await page.getByText('R-0050-007900').click();
    await expect(page.getByText(/Remito ya registrado/i)).toBeVisible();
    // Verificar que al reabrir un remito ya guardado con foto + firma en SharePoint, ambas vistas previas cargan realmente
    const previewImg = page.locator('img.evidence-tile-img').first();
    await expect(previewImg).toBeVisible();
    await expect(previewImg).toHaveAttribute('src', /\/api\/remitos\/evidencias\/\d+\/foto/);
    await expect.poll(() => previewImg.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);

    const sigImg = page.locator('img.evidence-sig-img').first();
    await expect(sigImg).toBeVisible();
    await expect(sigImg).toHaveAttribute('src', /\/api\/remitos\/evidencias\/\d+\/firma/);
    await expect.poll(() => sigImg.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);
    await page.getByRole('button', { name: /Firma Distribuidor \/ Intermediario/i }).click();
    await page.getByRole('button', { name: /Confirmar \/ Guardar Remito/i }).click();
    await expect(page.getByText('¿Actualizar remito registrado?')).toBeVisible();
    await page.getByRole('button', { name: 'Sí, actualizar' }).click();
    await expect(page.getByText('¡Control Registrado!')).toBeVisible();
    expect(mock.getState().calls.remitoControlPut).toBe(2);
    await expect(page.getByText('¡Control Registrado!')).toBeHidden({ timeout: 5000 });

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
