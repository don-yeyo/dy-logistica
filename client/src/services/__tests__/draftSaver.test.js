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

describe('draftSaver V2.1', () => {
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

  test('saveDraftSection novedades: validaciones por motivo (ENTREGA / DEVOLUCION), vencimiento, remito, online y offline', async () => {
    await expect(saveDraftSection('novedades', { email: '', hojaRuta: null })).rejects.toThrow(/Falta información/);
    const skip = await saveDraftSection('novedades', { email: 'c@dy.com', hojaRuta: HR, lugar: 'L1' });
    expect(skip.skipped).toBe(true);

    // Motivo faltante
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: { novedades: [{ Productoid: 10, Cantidad: '2', codigo_motivo_dif: '' }] }
      })
    ).rejects.toThrow(/motivo/);

    // Motivo inválido (no ENTREGA ni DEVOLUCION)
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 12, descripcion: 'DTO FINANCIERO', tipo_novedad: 'NO APLICA' }],
          novedades: [{ Productoid: 10, Cantidad: '1', codigo_motivo_dif: 12 }]
        }
      })
    ).rejects.toThrow(/no es de tipo ENTREGA ni DEVOLUCION/);

    // Producto inválido
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' }],
          novedades: [{ Productoid: 0, Cantidad: '1', codigo_motivo_dif: 2 }]
        }
      })
    ).rejects.toThrow(/producto válido/);

    // ENTREGA cantidad 0 -> error
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' }],
          itemsAEntregar: [{ Id_cliente: 5, Productoid: 10, Operacionitemid_remito: 1 }],
          novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '0', codigo_motivo_dif: 2 }]
        }
      })
    ).rejects.toThrow(/distinta de cero/);

    // DEVOLUCION cantidad 0 o negativa -> error
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }],
          novedades: [{ Productoid: 10, Cantidad: '-1', codigo_motivo_dif: 11, fecha_vencimiento: '2027-01-10' }]
        }
      })
    ).rejects.toThrow(/positiva/);

    // DEVOLUCION sin fecha_vencimiento -> error
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }],
          novedades: [{ Productoid: 10, Cantidad: '2', codigo_motivo_dif: 11 }]
        }
      })
    ).rejects.toThrow(/fecha de vencimiento/);

    // ENTREGA producto fuera de remitos -> error
    await expect(
      saveDraftSection('novedades', {
        email: 'c@dy.com',
        hojaRuta: HR,
        lugar: 'L1',
        draftSection: {
          motivos: [{ codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' }],
          itemsAEntregar: [],
          novedades: [{ Id_cliente: 5, Productoid: 99, Cantidad: '-1', codigo_motivo_dif: 2 }]
        }
      })
    ).rejects.toThrow(/no pertenece a los remitos/);

    // Múltiples remitos sin elegir -> error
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
          novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '-2', codigo_motivo_dif: 2 }]
        }
      })
    ).rejects.toThrow(/remitos posibles/);

    // Online ok (ENTREGA negativa autocompleta remito + DEVOLUCION positiva con fecha_vencimiento limpia remito)
    patchSectionDraft('c@dy.com', HR.Transaccionid, 'novedades', {
      lugar: 'L1',
      dirty: true,
      motivos: [
        { codigo: 2, descripcion: 'FALTANTE', tipo_novedad: 'ENTREGA' },
        { codigo: 11, descripcion: 'DEV', tipo_novedad: 'DEVOLUCION' }
      ],
      itemsAEntregar: [{ Id_cliente: 5, Productoid: 10, Operacionitemid_remito: 77, Id_transaccion_remito: 99, Numeroremito: 'R-99' }],
      novedades: [
        { Id_cliente: 5, Productoid: 10, Cantidad: '-2', codigo_motivo_dif: 2 },
        { Id_cliente: 5, Productoid: 10, Cantidad: '3', codigo_motivo_dif: 11, Operacionitemid_remito: 1, fecha_vencimiento: '2027-02-15' },
        { NovedadId: 40, Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 2, Operacionitemid_remito: 77, Id_transaccion_remito: 99, Numeroremito: 'R-99' }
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
          expect.objectContaining({ Operacionitemid_remito: 77, Numeroremito: 'R-99', Tipo: 'ENTREGA', Cantidad: -2, fecha_vencimiento: null }),
          expect.objectContaining({ Operacionitemid_remito: null, Tipo: 'DEVOLUCION', Cantidad: 3, fecha_vencimiento: '2027-02-15' }),
          expect.objectContaining({ NovedadId: 40, Operacionitemid_remito: 77, Tipo: 'ENTREGA', Cantidad: 1 })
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
        novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11, fecha_vencimiento: '2027-03-01' }]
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
          novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11, fecha_vencimiento: '2027-03-01' }]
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
        novedades: [{ Id_cliente: 5, Productoid: 10, Cantidad: '1', codigo_motivo_dif: 11, fecha_vencimiento: '2027-03-01' }]
      }
    });
    expect(offRes.offlineQueued).toBe(true);
    expect(queuePendingControl).toHaveBeenCalledWith(expect.objectContaining({ op_type: 'novedades' }));
    expect(refreshPendingCount).toHaveBeenCalled();
  });

  test('saveDraftSection retornables y helpers cubren validación, online, fallback red y offline', async () => {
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

    saveRetornablesHojaRuta.mockRejectedValueOnce({ code: 'ERR_NETWORK' });
    const netRes = await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      refreshPendingCount: jest.fn(),
      draftSection: {
        lugar: 'L1',
        items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '2', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
      }
    });
    expect(netRes.offlineQueued).toBe(true);

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const offRes = await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      lugar: 'L1',
      refreshPendingCount: jest.fn(),
      draftSection: {
        lugar: 'L1',
        items: [{ Id_etapa: 'E1', Cliente: 'C1', cajones_entregados: '1', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
      }
    });
    expect(offRes.offlineQueued).toBe(true);

    expect((await saveDraftSection('otra', { email: 'c@dy.com', hojaRuta: HR, draftSection: {} })).skipped).toBe(true);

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

    // dataUrlToFile fallback Blob cuando File lanza error
    const origFile = global.File;
    global.File = class { constructor() { throw new Error('no File'); } };
    expect(dataUrlToFile('data:,YQ==')).toBeTruthy();
    global.File = origFile;
    expect(dataUrlToFile('data:image/jpeg;base64,AA==')).toBeTruthy();

    // isConnectivityError extra
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(isConnectivityError({ response: { status: 400, data: { error: 'x' } } })).toBe(true);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    expect(isConnectivityError({ code: 'ETIMEDOUT', response: {} })).toBe(true);
    expect(isConnectivityError({ response: { status: 502 } })).toBe(true);
    expect(isConnectivityError({ response: { status: 504 } })).toBe(true);

    // retornables con valores undefined y sin lugar
    saveRetornablesHojaRuta.mockResolvedValueOnce({ ok: true });
    await saveDraftSection('retornables', {
      email: 'c@dy.com',
      hojaRuta: HR,
      draftSection: { items: [{ Id_etapa: 'E2' }] }
    });
  });
});
