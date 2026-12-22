jest.mock('../api', () => ({
  saveNovedadesHojaRuta: jest.fn(),
  saveRetornablesHojaRuta: jest.fn()
}));

jest.mock('../offlineStorage', () => ({
  cacheNovedades: jest.fn(),
  cacheRetornables: jest.fn(),
  queuePendingControl: jest.fn()
}));

import { saveNovedadesHojaRuta, saveRetornablesHojaRuta } from '../api';
import { cacheNovedades, cacheRetornables, queuePendingControl } from '../offlineStorage';
import { patchSectionDraft, getDirtySummary } from '../draftStorage';
import { dataUrlToFile, isConnectivityError, saveDraftSection } from '../draftSaver';

const HR = { Transaccionid: 2140486, Hoja_de_ruta: '25952' };

describe('draftSaver V2.0', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  test('dataUrlToFile e isConnectivityError cubren casos válidos y de borde', () => {
    expect(dataUrlToFile('invalid')).toBeNull();
    const f = dataUrlToFile('data:image/png;base64,iVBORw0KGgo=', 't.png');
    expect(f).toBeTruthy();

    expect(isConnectivityError({})).toBe(true);
    expect(isConnectivityError({ code: 'ECONNABORTED', response: {} })).toBe(true);
    expect(isConnectivityError({ response: { status: 503 } })).toBe(true);
    expect(isConnectivityError({ response: { status: 500, data: {} } })).toBe(true);
    expect(isConnectivityError({ response: { status: 400, data: { error: 'bad' } } })).toBe(false);
  });

  test('saveDraftSection novedades: validaciones, autocompletado de remito, guardado online y offline', async () => {
    await expect(saveDraftSection('novedades', { email: '', hojaRuta: null })).rejects.toThrow(/Falta información/);
    const skip = await saveDraftSection('novedades', { email: 'c@dy.com', hojaRuta: HR, lugar: 'L1' });
    expect(skip.skipped).toBe(true);

    // Producto inválido
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: { novedades: [{ Productoid: 0, Cantidad: '1', codigo_motivo_dif: 2 }] }
      })
    ).rejects.toThrow(/producto válido/);

    // Cantidad inválida
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: { novedades: [{ Productoid: 10, Cantidad: '0', codigo_motivo_dif: 2 }] }
      })
    ).rejects.toThrow(/mayor a 0/);

    // Sin motivo
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: { novedades: [{ Productoid: 10, Cantidad: '2', codigo_motivo_dif: '' }] }
      })
    ).rejects.toThrow(/motivo/);

    // ENTREGA o DEVOLUCION sin elegir Tipo
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' }],
          novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 4 }]
        }
      })
    ).rejects.toThrow(/Entrega actual/);

    // Múltiples remitos sin elegir
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' }],
          itemsAEntregar: [
            { Id_cliente: 5, Productoid: 10, Operacionitemid_remito: 1 },
            { Id_cliente: 5, Productoid: 10, Operacionitemid_remito: 2 }
          ],
          novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 2 }]
        }
      })
    ).rejects.toThrow(/remitos posibles/);

    // Online ok (autocompleta 1 remito y limpia en DEVOLUCION)
    patchSectionDraft('c@dy.com', HR.Transaccionid, 'novedades', {
      lugar: 'L1',
      dirty: true,
      motivos: [
        { codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' },
        { codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' },
        { codigo: 4, descripcion: 'ROTO', tipo_novedad: 'ENTREGA o DEVOLUCION' }
      ],
      itemsAEntregar: [{ Id_cliente: 5, Productoid: 10, Operacionitemid_remito: 77, Id_transaccion_remito: 99, Numeroremito: 'R-99' }],
      novedades: [
        { Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 2 },
        { Id_cliente: 5, Productoid: 10, Cantidad: '2', codigo_motivo_dif: 11, Operacionitemid_remito: 1 },
        { Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 4, Tipo: 'DEVOLUCION_ANTERIOR', Operacionitemid_remito: 5 },
        { Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 4, Tipo: 'ENTREGA_ACTUAL', Operacionitemid_remito: 88, Id_transaccion_remito: 99, Numeroremito: 'R-99' }
      ],
      deletedIds: [3]
    }, 'L1');
    saveNovedadesHojaRuta.mockResolvedValueOnce({ ok: true, novedades: [{ NovedadId: 1 }] });

    const okRes = await saveDraftSection('novedades', { email: 'c@dy.com', hojaRuta: HR, lugar: 'L1' });
    expect(okRes.offlineQueued).toBe(false);
    expect(saveNovedadesHojaRuta).toHaveBeenCalledWith(
      HR.Transaccionid,
      expect.objectContaining({
        deleted_ids: [3],
        novedades: [
          expect.objectContaining({ Operacionitemid_remito: 77, Numeroremito: 'R-99', Tipo: 'ENTREGA' }),
          expect.objectContaining({ Operacionitemid_remito: null, Tipo: 'DEVOLUCION' }),
          expect.objectContaining({ Operacionitemid_remito: null, Tipo: 'DEVOLUCION_ANTERIOR' }),
          expect.objectContaining({ Operacionitemid_remito: 88, Tipo: 'ENTREGA_ACTUAL' })
        ]
      })
    );
    expect(cacheNovedades).toHaveBeenCalled();
    expect(getDirtySummary('c@dy.com', HR.Transaccionid, 'L1').novedades).toBe(false);

    // Error de red mientras online -> encola novedades
    saveNovedadesHojaRuta.mockRejectedValueOnce({ code: 'ERR_NETWORK' });
    const netNov = await saveDraftSection('novedades', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      refreshPendingCount: jest.fn(),
      draftSection: {
        lugar: 'L1',
        motivos: [{ codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }],
        novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11 }]
      }
    });
    expect(netNov.offlineQueued).toBe(true);

    // Error 400 del servidor -> propaga
    saveNovedadesHojaRuta.mockRejectedValueOnce({ response: { status: 400, data: { error: 'bad' } } });
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          lugar: 'L1',
          motivos: [{ codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }],
          novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11 }]
        }
      })
    ).rejects.toBeTruthy();

    // Offline fallback
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const refreshPendingCount = jest.fn();
    const offRes = await saveDraftSection('novedades', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      refreshPendingCount,
      draftSection: {
        lugar: 'L1',
        motivos: [{ codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }],
        novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11 }]
      }
    });
    expect(offRes.offlineQueued).toBe(true);
    expect(queuePendingControl).toHaveBeenCalledWith(expect.objectContaining({ op_type: 'novedades' }));
    expect(refreshPendingCount).toHaveBeenCalled();
  });

  test('saveDraftSection retornables: validación, online, fallback red y offline', async () => {
    await expect(
      saveDraftSection('retornables', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: { items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '-1' }] }
      })
    ).rejects.toThrow(/mayores o iguales a 0/);

    saveRetornablesHojaRuta.mockResolvedValueOnce({ ok: true, items: [{ Id_etapa: 'E1' }] });
    const okRes = await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      draftSection: {
        lugar: 'L1',
        items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '3', cajones_devueltos: '1', pallets_entregados: '2', pallets_devueltos: '0' }]
      }
    });
    expect(okRes.offlineQueued).toBe(false);
    expect(cacheRetornables).toHaveBeenCalled();

    // Error de red mientras online -> encola
    saveRetornablesHojaRuta.mockRejectedValueOnce({ code: 'ERR_NETWORK' });
    const netRes = await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      draftSection: {
        lugar: 'L1',
        items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '2', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
      }
    });
    expect(netRes.offlineQueued).toBe(true);

    // Offline directo -> encola
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const offRes = await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      draftSection: {
        lugar: 'L1',
        items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '1', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
      }
    });
    expect(offRes.offlineQueued).toBe(true);

    // Sección desconocida -> skipped
    expect((await saveDraftSection('otra', { email: 'c@dy.com', hojaRuta: HR, draftSection: {} })).skipped).toBe(true);

    // Error 400 del servidor en retornables -> propaga
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    saveRetornablesHojaRuta.mockRejectedValueOnce({ response: { status: 400, data: { error: 'bad ret' } } });
    await expect(
      saveDraftSection('retornables', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          lugar: 'L1',
          items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '1', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
        }
      })
    ).rejects.toBeTruthy();

    // dataUrlToFile sin mime ';' y con fallback Blob cuando File lanza error
    const origFile = global.File;
    global.File = class { constructor() { throw new Error('no File'); } };
    expect(dataUrlToFile('data:,YQ==')).toBeTruthy();
    global.File = origFile;

    // isConnectivityError cuando navigator.onLine es false
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(isConnectivityError({ response: { status: 400, data: { error: 'x' } } })).toBe(true);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

    // saveDraftSection novedades con 0 matches de remito y NovedadId existente
    saveNovedadesHojaRuta.mockResolvedValueOnce({ ok: true });
    const zeroMatch = await saveDraftSection('novedades', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      draftSection: {
        motivos: [{ codigo: 2, descripcion: 'F', tipo_novedad: 'ENTREGA' }],
        itemsAEntregar: [],
        novedades: [{ NovedadId: 55, Id_cliente: 1, Productoid: 99, Cantidad: '2', codigo_motivo_dif: 2 }]
      }
    });
    expect(zeroMatch.ok).toBe(true);

    // Cobertura extra de fallbacks (novedades/motivos/items vacíos o nulos, lugar vacío)
    saveNovedadesHojaRuta.mockResolvedValueOnce({ ok: true, novedades: [] });
    await saveDraftSection('novedades', {
      email: 'c@dy.com',
      hojaRuta: HR,
      draftSection: { novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 99, Tipo: 'DEVOLUCION_ANTERIOR' }] }
    });

    // retornables con valores undefined y sin lugar y con res.items vacío
    saveRetornablesHojaRuta.mockResolvedValueOnce({ ok: true });
    await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      draftSection: { items: [{ Id_etapa: 'E2' }] }
    });

    // dataUrlToFile con default fileName
    expect(dataUrlToFile('data:image/jpeg;base64,AA==')).toBeTruthy();

    // Error de conectividad 502 y sin error data
    expect(isConnectivityError({ code: 'ETIMEDOUT', response: {} })).toBe(true);
    expect(isConnectivityError({ response: { status: 502 } })).toBe(true);
    expect(isConnectivityError({ response: { status: 504 } })).toBe(true);

    // saveDraftSection novedades: validaciones con Producto vacío
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        draftSection: { novedades: [{ Productoid: 10, Cantidad: '', codigo_motivo_dif: 2 }] }
      })
    ).rejects.toThrow();
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        draftSection: { novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 0 }] }
      })
    ).rejects.toThrow();
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        draftSection: {
          motivos: [{ codigo: 4, tipo_novedad: 'ENTREGA o DEVOLUCION' }],
          novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 4 }]
        }
      })
    ).rejects.toThrow();
  });
});
