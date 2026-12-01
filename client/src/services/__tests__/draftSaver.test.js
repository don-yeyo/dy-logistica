jest.mock('../api', () => ({
  saveEntregasHojaRuta: jest.fn(),
  saveDevolucionesHojaRuta: jest.fn(),
  saveCajonesHojaRuta: jest.fn(),
  submitControlRemito: jest.fn(),
  uploadFotoRemito: jest.fn()
}));

jest.mock('../offlineStorage', () => ({
  cacheEntregas: jest.fn().mockResolvedValue(undefined),
  cacheDevoluciones: jest.fn().mockResolvedValue(undefined),
  cacheCajones: jest.fn().mockResolvedValue(undefined),
  queuePendingControl: jest.fn().mockResolvedValue(1)
}));

import {
  saveEntregasHojaRuta,
  saveDevolucionesHojaRuta,
  saveCajonesHojaRuta,
  submitControlRemito,
  uploadFotoRemito
} from '../api';
import { cacheEntregas, cacheDevoluciones, cacheCajones, queuePendingControl } from '../offlineStorage';
import { clearAllDrafts } from '../draftStorage';
import { dataUrlToFile, isConnectivityError, saveDraftSection } from '../draftSaver';

describe('draftSaver', () => {
  const email = 'chofer@donyeyo.com.ar';
  const hojaRuta = { Transaccionid: 2140486, Hoja_de_ruta: '25952', Fecha: '2026-11-30' };
  const lugar = 'BULNES 1756';

  beforeEach(() => {
    localStorage.clear();
    clearAllDrafts();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  test('dataUrlToFile e isConnectivityError cubren fallback Blob y tipos de error', () => {
    expect(dataUrlToFile('sin-coma')).toBeNull();
    const f1 = dataUrlToFile('data:image/jpeg;base64,SGVsbG8=', 'foto.jpg');
    expect(f1).toBeTruthy();

    // Fallback Blob cuando File constructor falla
    const OrigFile = global.File;
    global.File = function ThrowingFile() {
      throw new Error('File unsupported');
    };
    const b1 = dataUrlToFile('data:;base64,SGVsbG8=');
    expect(b1).toBeTruthy();
    global.File = OrigFile;

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(isConnectivityError(new Error('any'))).toBe(true);

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    expect(isConnectivityError({ message: 'No response' })).toBe(true);
    expect(isConnectivityError({ code: 'ECONNABORTED', response: { status: 0 } })).toBe(true);
    expect(isConnectivityError({ code: 'ERR_NETWORK', response: { status: 0 } })).toBe(true);
    expect(isConnectivityError({ code: 'ETIMEDOUT', response: { status: 0 } })).toBe(true);
    expect(isConnectivityError({ response: { status: 502 } })).toBe(true);
    expect(isConnectivityError({ response: { status: 500, data: {} } })).toBe(true);
    expect(isConnectivityError({ response: { status: 400, data: { error: 'Validación' } } })).toBe(false);
  });

  test('entregas: skip sin cambios, legacy Hojarutaitemid, error conectividad y error no-red', async () => {
    await expect(saveDraftSection('entregas', { email: null, hojaRuta: null })).rejects.toThrow(/Falta información/);

    const skipped = await saveDraftSection('entregas', { email, hojaRuta, lugar });
    expect(skipped.skipped).toBe(true);

    // Sin ítems modificados limpia dirty y retorna
    const noDiff = await saveDraftSection('entregas', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        lugar,
        items: [{ Productoid: 1, Producto: 'Salame', Remitido: 5, Entregado: 5 }],
        entregadoMap: { 1: '5' }
      }
    });
    expect(noDiff).toEqual({ ok: true, offlineQueued: false });

    // Error validación
    await expect(
      saveDraftSection('entregas', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          lugar,
          items: [{ Productoid: 1, Producto: 'Salame', Remitido: 5, Entregado: 5 }],
          entregadoMap: { 1: 'abc' }
        }
      })
    ).rejects.toThrow(/cantidad entera válida/);

    // Modo legacy Hojarutaitemid + error de conectividad
    const refreshPendingCount = jest.fn();
    saveEntregasHojaRuta.mockRejectedValueOnce({ code: 'ERR_NETWORK', response: { status: 0 } });
    const legacyNetErr = await saveDraftSection('entregas', {
      email,
      hojaRuta,
      lugar,
      refreshPendingCount,
      draftSection: {
        items: [{ Hojarutaitemid: 901, Producto: 'Queso', Remitido: 3, Entregado: null }],
        entregadoMap: { 901: '2' }
      }
    });
    expect(legacyNetErr.offlineQueued).toBe(true);
    expect(cacheEntregas).toHaveBeenCalled();

    // Error 400 no de conectividad se relanza
    saveEntregasHojaRuta.mockRejectedValueOnce({ response: { status: 400, data: { error: 'Bad' } } });
    await expect(
      saveDraftSection('entregas', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          items: [{ Productoid: 1, Producto: 'P1', Remitido: 5, Entregado: 1 }],
          entregadoMap: { 1: '4' }
        }
      })
    ).rejects.toBeTruthy();

    // Online exitoso
    saveEntregasHojaRuta.mockResolvedValueOnce({ ok: true, items: [{ Productoid: 1, Entregado: 4 }] });
    const onlineOk = await saveDraftSection('entregas', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        lugar,
        items: [{ Productoid: 1, Producto: 'P1', Remitido: 5, Entregado: 5 }],
        entregadoMap: { 1: '4' }
      }
    });
    expect(onlineOk.offlineQueued).toBe(false);

    // Offline directo
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const offlineOk = await saveDraftSection('entregas', {
      email,
      hojaRuta,
      lugar,
      refreshPendingCount,
      draftSection: {
        items: [{ Productoid: 2, Producto: 'P2', Remitido: 3, Entregado: null }],
        entregadoMap: { 2: '3' }
      }
    });
    expect(offlineOk.offlineQueued).toBe(true);
  });

  test('devoluciones: validaciones, online, conectividad error y offline (flattenGruposToRows)', async () => {
    await expect(
      saveDraftSection('devoluciones', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          grupos: [{ lugar, clientes: [{ Cliente: 'Cli', id_cliente: 1, productos: [{ Cantidad: '1' }] }] }]
        }
      })
    ).rejects.toThrow(/producto válido/);

    await expect(
      saveDraftSection('devoluciones', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          grupos: [{ lugar, clientes: [{ Cliente: 'Cli', id_cliente: 1, productos: [{ id_producto: 1, Cantidad: '0', Motivo: 'R' }] }] }]
        }
      })
    ).rejects.toThrow(/cantidad > 0/);

    await expect(
      saveDraftSection('devoluciones', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          grupos: [{ lugar, clientes: [{ Cliente: 'Cli', id_cliente: 1, productos: [{ id_producto: 1, Cantidad: '2', Motivo: '' }] }] }]
        }
      })
    ).rejects.toThrow(/motivo es obligatorio/);

    // Error de conectividad -> queue offline + flattenGruposToRows (con cliente con y sin productos)
    const refreshPendingCount = jest.fn();
    saveDevolucionesHojaRuta.mockRejectedValueOnce({ code: 'ECONNABORTED', response: { status: 0 } });
    const devFallback = await saveDraftSection('devoluciones', {
      email,
      hojaRuta,
      lugar,
      refreshPendingCount,
      draftSection: {
        lugar,
        grupos: [
          {
            lugar,
            clientes: [
              { id_cliente: 1, Cliente: 'Cli Sin Prods', productos: [] },
              {
                id_cliente: 2,
                Cliente: 'Cli Con Prods',
                productos: [
                  { id_producto: 10, Producto: 'Salame', Cantidad: '2', codigo_motivo_dif: 1, Motivo: 'Rotura', Tipo: 'Virtual' }
                ]
              }
            ]
          }
        ]
      }
    });
    expect(devFallback.offlineQueued).toBe(true);
    expect(cacheDevoluciones).toHaveBeenCalled();

    // Online exitoso
    saveDevolucionesHojaRuta.mockResolvedValueOnce({
      ok: true,
      rows: [{ Lugar_de_Entrega: lugar, id_remito_devoluciones_item: 1 }]
    });
    const devOnline = await saveDraftSection('devoluciones', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        lugar,
        grupos: [
          {
            lugar,
            clientes: [
              {
                id_cliente: 2,
                Cliente: 'Cli Con Prods',
                productos: [{ id_producto: 10, Producto: 'Salame', Cantidad: '1', codigo_motivo_dif: 1, Motivo: 'Vencido', Tipo: 'Físico' }]
              }
            ]
          }
        ]
      }
    });
    expect(devOnline.offlineQueued).toBe(false);

    // Offline directo
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const devOffline = await saveDraftSection('devoluciones', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        grupos: [
          {
            lugar,
            clientes: [
              {
                id_cliente: 2,
                Cliente: 'Cli Con Prods',
                productos: [{ id_producto: 10, Producto: 'Salame', Cantidad: '1', codigo_motivo_dif: 1, Motivo: 'Vencido', Tipo: 'Físico' }]
              }
            ]
          }
        ]
      }
    });
    expect(devOffline.offlineQueued).toBe(true);
  });

  test('cajones: validaciones, fallback red y offline directo', async () => {
    await expect(
      saveDraftSection('cajones', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          items: [{ Cliente: 'Cli', cajones_entregados: '-2' }]
        }
      })
    ).rejects.toThrow(/enteros >= 0/);

    saveCajonesHojaRuta.mockRejectedValueOnce({ code: 'ERR_NETWORK', message: 'timeout' });
    const cajNet = await saveDraftSection('cajones', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        lugar,
        items: [{ Id_etapa: '2140486-1', id_cliente: 1, Cliente: 'Cli', cajones_entregados: '5', cajones_devueltos: '2', pallets_entregados: '1', pallets_devueltos: '0', observaciones: 'Ok' }]
      }
    });
    expect(cajNet.offlineQueued).toBe(true);
    expect(cacheCajones).toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const cajOff = await saveDraftSection('cajones', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        items: [{ id_cliente: 1, Cliente: 'Cli', cajones_entregados: '1', cajones_devueltos: '0', pallets_entregados: '0', pallets_devueltos: '0' }]
      }
    });
    expect(cajOff.offlineQueued).toBe(true);
  });

  test('remitos: validaciones, formato control único, reglas configurables, fallo uploadFoto y offline', async () => {
    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: { byRemitoId: { 1: { remitoId: 1, ejemplaresMap: {} } } }
      })
    ).rejects.toThrow(/completar la confirmación/);

    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: { byRemitoId: { 1: { remitoId: 1, control: { firmado_cliente: false, firmado_intermediario: false } } } }
      })
    ).rejects.toThrow(/al menos un firmante/);

    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: { byRemitoId: { 1: { remitoId: 1, control: { firmado_cliente: true } } } }
      })
    ).rejects.toThrow(/fotografía/);

    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: { byRemitoId: { 1: { remitoId: 1, control: { firmado_cliente: true, foto_url: '/u/f.jpg' } } } }
      })
    ).rejects.toThrow(/firma digital/);

    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          byRemitoId: {
            1: {
              remitoId: 1,
              control: { firmado_cliente: true, foto_url: '/u/f.jpg', firma_digital_base64: 'data:sig', firma_receptor_dni: 'ABC' }
            }
          }
        }
      })
    ).rejects.toThrow(/DNI numérico/);

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    uploadFotoRemito.mockRejectedValueOnce(new Error('Upload down'));
    submitControlRemito.mockRejectedValueOnce({ code: 'ERR_NETWORK', response: { status: 0 } });
    const refreshPendingCount = jest.fn();

    const remNetErr = await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      refreshPendingCount,
      draftSection: {
        byRemitoId: {
          777: {
            remitoId: 777,
            comprobante: 'R-777',
            signatureInfo: {
              firma_digital_base64: 'data:image/png;base64,LEGACY',
              firma_receptor_aclaracion: 'Leg',
              firma_receptor_dni: '30111222'
            },
            ejemplaresMap: {
              CUSTOM_EJ: {
                ejemplar: 'OTRO',
                firmado_cliente: false,
                firmado_intermediario: true,
                no_firmado: false,
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8='
              }
            }
          }
        }
      }
    });
    expect(remNetErr.offlineQueued).toBe(true);
    expect(queuePendingControl).toHaveBeenCalled();
    warnSpy.mockRestore();

    // Offline directo en remitos con nuevo formato plano `control` + FIRMADO_AMBOS y reglas opcionales en false
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const remOff = await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      refreshPendingCount,
      remitoRules: { requirePhoto: false, requireSignature: false, requireDni: false },
      draftSection: {
        byRemitoId: {
          778: {
            remitoId: 778,
            control: { firmado_cliente: true, firmado_intermediario: true, observaciones: 'Doble firma' }
          }
        }
      }
    });
    expect(remOff.offlineQueued).toBe(true);

    const unknownRes = await saveDraftSection('desconocida', {
      email,
      hojaRuta,
      lugar,
      draftSection: { dummy: true }
    });
    expect(unknownRes).toEqual({ ok: false });
  });

  test('remitos cubre uploadFoto con ok=false y hojaRuta sin Fecha', async () => {
    uploadFotoRemito.mockResolvedValueOnce({ ok: false });
    submitControlRemito.mockResolvedValueOnce({ ok: true });

    const res = await saveDraftSection('remitos', {
      email,
      hojaRuta: { Transaccionid: 2140486 },
      lugar,
      draftSection: {
        byRemitoId: {
          779: {
            remitoId: 779,
            ejemplaresMap: {
              ORIGINAL: {
                ejemplar: 'ORIGINAL',
                firmado_cliente: false,
                firmado_intermediario: false,
                no_firmado: true,
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8='
              }
            }
          }
        }
      }
    });
    expect(res.ok).toBe(true);
  });

  test('remitos cubre uploadFoto ok=true, foto_url existente, error de subida, legacySig vacío y ejemplar extra', async () => {
    uploadFotoRemito
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/f.jpg', fileName: 'f.jpg', sharepointUrl: 'https://sp/f.jpg' }
      })
      .mockRejectedValueOnce(new Error('upload crash'));
    submitControlRemito.mockResolvedValue({ ok: true });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const res = await saveDraftSection('remitos', {
      email,
      hojaRuta: { Transaccionid: 2140486 },
      lugar,
      draftSection: {
        byRemitoId: {
          880: {
            remitoId: 880,
            signatureInfo: {
              firma_digital_base64: 'data:image/png;base64,QUFB',
              firma_receptor_dni: '30111222'
            },
            ejemplaresMap: {
              ORIGINAL: {
                ejemplar: 'ORIGINAL',
                firmado_cliente: true,
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8='
              },
              DUPLICADO: {
                ejemplar: 'DUPLICADO',
                firmado_intermediario: true,
                foto_url: '/uploads/ya-subida.jpg',
                firma_digital_base64: 'data:image/png;base64,BBB',
                firma_receptor_dni: '30111222'
              },
              QUINTUPLICADO: {
                ejemplar: 'QUINTUPLICADO',
                no_firmado: true,
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8='
              }
            }
          }
        }
      }
    });

    expect(res.ok).toBe(true);
    expect(uploadFotoRemito).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test('entregas, devoluciones y cajones cubren campos opcionales omitidos y fallbacks', async () => {
    saveEntregasHojaRuta.mockResolvedValueOnce({ ok: true });
    saveDevolucionesHojaRuta.mockResolvedValueOnce({ ok: true, rows: [{ Lugar_de_Entrega: 'DEPOSITO X' }] });
    saveCajonesHojaRuta.mockResolvedValueOnce({ ok: true });

    const r1 = await saveDraftSection('entregas', {
      email,
      hojaRuta: { Transaccionid: 2140486 },
      lugar: '',
      draftSection: {
        items: [
          { Productoid: 10, Producto: 'Soda', Remitido: 5, Entregado: null },
          { Hojarutaitemid: 20, Producto: 'Agua', Remitido: 3, Entregado: 3 }
        ],
        entregadoMap: { 10: '5', 20: '2' }
      }
    });
    expect(r1.ok).toBe(true);
    expect(cacheEntregas).toHaveBeenCalled();

    const r2 = await saveDraftSection('devoluciones', {
      email,
      hojaRuta: { Transaccionid: 2140486 },
      lugar: '',
      draftSection: {
        lugar: 'DEPOSITO X',
        grupos: [
          {
            clientes: [
              { id_cliente: 1, Cliente: 'Vacío', productos: [] },
              {
                id_cliente: 2,
                Cliente: 'Bar Centro',
                productos: [
                  {
                    id_producto: 500,
                    Producto: 'Bidón 20L',
                    Cantidad: 2,
                    codigo_motivo_dif: 'M1',
                    Motivo: '  Roto  ',
                    Tipo: 'Virtual'
                  }
                ]
              }
            ]
          }
        ]
      }
    });
    expect(r2.ok).toBe(true);
    expect(cacheDevoluciones).toHaveBeenCalled();

    const r3 = await saveDraftSection('cajones', {
      email,
      hojaRuta: { Transaccionid: 2140486 },
      lugar: '',
      draftSection: {
        items: [
          {
            Cliente: 'Bar Centro',
            cajones_entregados: '',
            cajones_devueltos: null,
            pallets_entregados: undefined,
            pallets_devueltos: 1
          }
        ]
      }
    });
    expect(r3.ok).toBe(true);
    expect(cacheCajones).toHaveBeenCalled();
  });

  test('remitos soporta múltiples evidencias (subida por cada foto, validaciones por evidencia y límite máximo)', async () => {
    // Excede límite
    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        remitoRules: { maxEvidencias: 2 },
        draftSection: {
          byRemitoId: {
            901: {
              remitoId: 901,
              firmado_cliente: true,
              evidencias: [{}, {}, {}]
            }
          }
        }
      })
    ).rejects.toThrow(/máximo de 2/);

    // Evidencia #2 sin foto
    await expect(
      saveDraftSection('remitos', {
        email,
        hojaRuta,
        lugar,
        draftSection: {
          byRemitoId: {
            901: {
              remitoId: 901,
              firmado_cliente: true,
              evidencias: [
                { foto_url: '/u/1.jpg', firma_digital_base64: 'data:s1', firma_receptor_dni: '30111222' },
                { firma_digital_base64: 'data:s2', firma_receptor_dni: '30222333' }
              ]
            }
          }
        }
      })
    ).rejects.toThrow(/Evidencia #2.*fotografía/i);

    // Guarda 2 evidencias online subiendo las 2 fotos capturadas
    uploadFotoRemito
      .mockResolvedValueOnce({ ok: true, foto: { url: '/uploads/ev1.jpg', fileName: 'ev1.jpg', sharepointUrl: null } })
      .mockResolvedValueOnce({ ok: true, foto: { url: '/uploads/ev2.jpg', fileName: 'ev2.jpg', sharepointUrl: null } });
    submitControlRemito.mockResolvedValueOnce({ ok: true });

    const resOk = await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        byRemitoId: {
          902: {
            remitoId: 902,
            comprobante: 'R-902',
            firmado_cliente: true,
            observaciones: 'Dos fotos y firmas',
            evidencias: [
              {
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
                firma_digital_base64: 'data:s1',
                firma_receptor_dni: '30111222',
                firma_receptor_aclaracion: 'Juan'
              },
              {
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
                firma_digital_base64: 'data:s2',
                firma_receptor_dni: '28999111',
                firma_receptor_aclaracion: 'Pedro'
              }
            ]
          }
        }
      }
    });
    expect(resOk.ok).toBe(true);
    expect(uploadFotoRemito).toHaveBeenCalledTimes(2);
    expect(submitControlRemito).toHaveBeenCalledWith(
      902,
      expect.objectContaining({
        firmado_cliente: true,
        evidencias: expect.arrayContaining([
          expect.objectContaining({
            index: 1,
            foto_url: '/uploads/ev1.jpg',
            foto_preview_base64: 'data:image/jpeg;base64,SGVsbG8=',
            firma_receptor_dni: '30111222'
          }),
          expect.objectContaining({
            index: 2,
            foto_url: '/uploads/ev2.jpg',
            foto_preview_base64: 'data:image/jpeg;base64,SGVsbG8=',
            firma_receptor_dni: '28999111'
          })
        ])
      })
    );

    // Reemplazo de foto cuando ya existía foto_url previa -> vuelve a subir la nueva foto
    uploadFotoRemito.mockClear();
    uploadFotoRemito.mockResolvedValueOnce({
      ok: true,
      foto: { url: '/uploads/ev1-new.jpg', fileName: 'ev1-new.jpg', sharepointUrl: null }
    });
    submitControlRemito.mockResolvedValueOnce({ ok: true });

    await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        byRemitoId: {
          903: {
            remitoId: 903,
            comprobante: 'R-903',
            firmado_cliente: true,
            evidencias: [
              {
                foto_url: '/uploads/ev1-old.jpg',
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
                firma_digital_base64: 'data:s1',
                firma_receptor_dni: '30111222'
              }
            ]
          }
        }
      }
    });
    expect(uploadFotoRemito).toHaveBeenCalledTimes(1);
    expect(submitControlRemito).toHaveBeenCalledWith(
      903,
      expect.objectContaining({
        foto_url: '/uploads/ev1-new.jpg',
        foto_preview_base64: 'data:image/jpeg;base64,SGVsbG8='
      })
    );

    // Subida paralela de foto + firma (capturedFirmaDataUrl -> tipo='firma' y firma_digital_base64=null en MySQL)
    uploadFotoRemito.mockClear();
    uploadFotoRemito
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/f904.jpg', fileName: 'f904.jpg', sharepointUrl: 'https://sp/f904.jpg' }
      })
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/sig904.png', fileName: 'sig904.png', sharepointUrl: 'https://sp/sig904.png' }
      });
    submitControlRemito.mockResolvedValueOnce({ ok: true });

    await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        byRemitoId: {
          904: {
            remitoId: 904,
            comprobante: 'R-904',
            firmado_cliente: true,
            evidencias: [
              {
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
                capturedFirmaDataUrl: 'data:image/png;base64,SGVsbG8=',
                firma_receptor_dni: '30111222',
                firma_receptor_aclaracion: 'Juan'
              }
            ]
          }
        }
      }
    });
    expect(uploadFotoRemito).toHaveBeenCalledTimes(2);
    expect(submitControlRemito).toHaveBeenCalledWith(
      904,
      expect.objectContaining({
        foto_sharepoint_url: 'https://sp/f904.jpg',
        firma_url: '/uploads/sig904.png',
        firma_sharepoint_url: 'https://sp/sig904.png',
        firma_nombre_archivo: 'sig904.png',
        firma_digital_base64: null
      })
    );

    // En modo offline guarda pendingPhotoDataUrl y pendingFirmaDataUrl para subida diferida
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineRes = await saveDraftSection('remitos', {
      email,
      hojaRuta,
      lugar,
      draftSection: {
        byRemitoId: {
          905: {
            remitoId: 905,
            comprobante: 'R-905',
            firmado_cliente: true,
            evidencias: [
              {
                capturedPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
                capturedFirmaDataUrl: 'data:image/png;base64,SGVsbG8=',
                firma_receptor_dni: '30111222'
              }
            ]
          }
        }
      }
    });
    expect(offlineRes.offlineQueued).toBe(true);
    expect(queuePendingControl).toHaveBeenCalledWith(
      expect.objectContaining({
        remito_id: 905,
        evidencias: [
          expect.objectContaining({
            pendingPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
            pendingFirmaDataUrl: 'data:image/png;base64,SGVsbG8='
          })
        ]
      })
    );
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });
});
