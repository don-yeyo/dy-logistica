jest.mock('../api', () => ({}));

import { uploadPendingRemitoMedia, syncPendingOfflineQueue } from '../offlineSync';

describe('offlineSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uploadPendingRemitoMedia sube fotos y firmas pendientes en paralelo antes de sincronizar con RDS', async () => {
    const uploadFn = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/f1.jpg', fileName: 'f1.jpg', sharepointUrl: 'https://sp/f1.jpg' }
      })
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/s1.png', fileName: 's1.png', sharepointUrl: 'https://sp/s1.png' }
      });

    const prepared = await uploadPendingRemitoMedia(
      {
        queue_id: 1,
        remito_id: 501,
        comprobante: 'R-501',
        evidencias: [
          {
            index: 1,
            pendingPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
            pendingFirmaDataUrl: 'data:image/png;base64,SGVsbG8=',
            firma_digital_base64: 'data:image/png;base64,SGVsbG8=',
            firma_receptor_dni: '30111222'
          }
        ]
      },
      uploadFn
    );

    expect(uploadFn).toHaveBeenCalledTimes(2);
    expect(prepared.foto_url).toBe('/uploads/f1.jpg');
    expect(prepared.foto_sharepoint_url).toBe('https://sp/f1.jpg');
    expect(prepared.firma_url).toBe('/uploads/s1.png');
    expect(prepared.firma_sharepoint_url).toBe('https://sp/s1.png');
    expect(prepared.firma_digital_base64).toBeNull();
    expect(prepared.evidencias[0].pendingPhotoDataUrl).toBeUndefined();
    expect(prepared.evidencias[0].pendingFirmaDataUrl).toBeUndefined();
  });

  test('uploadPendingRemitoMedia soporta formato legacy plano y falla si upload devuelve ok=false', async () => {
    const noop = await uploadPendingRemitoMedia(null, null);
    expect(noop).toBeNull();

    const failUpload = jest.fn().mockResolvedValueOnce({ ok: false });
    await expect(
      uploadPendingRemitoMedia(
        {
          remito_id: 502,
          foto_preview_base64: 'data:image/jpeg;base64,SGVsbG8='
        },
        failUpload
      )
    ).rejects.toThrow(/No se pudo subir la foto/);

    const failSigUpload = jest.fn().mockResolvedValueOnce({ ok: false });
    await expect(
      uploadPendingRemitoMedia(
        {
          remito_id: 503,
          firma_digital_base64: 'data:image/png;base64,SGVsbG8='
        },
        failSigUpload
      )
    ).rejects.toThrow(/No se pudo subir la firma/);
  });

  test('syncPendingOfflineQueue mantiene en cola ítems que fallan al subir a SharePoint o en syncOfflineBatch parcial', async () => {
    const empty = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValue([])
    });
    expect(empty).toEqual({ syncedIds: [], failedCount: 0 });

    const queue = [
      {
        queue_id: 10,
        op_type: 'remito',
        remito_id: 601,
        comprobante: 'R-601',
        evidencias: [
          {
            pendingPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=',
            pendingFirmaDataUrl: 'data:image/png;base64,SGVsbG8='
          }
        ]
      },
      {
        queue_id: 11,
        op_type: 'remito',
        remito_id: 602,
        comprobante: 'R-602',
        evidencias: [{ pendingPhotoDataUrl: 'data:image/jpeg;base64,SGVsbG8=' }]
      },
      {
        queue_id: 12,
        op_type: 'remito',
        remito_id: 603,
        comprobante: 'R-603',
        evidencias: [{ foto_url: '/uploads/ya.jpg', firma_url: '/uploads/ya.png' }]
      },
      { queue_id: 13, op_type: 'entregas', transaccionId: 100, items: [], lugar: 'L1' },
      { queue_id: 14, op_type: 'devoluciones', transaccionId: 100, clientes: [] },
      { queue_id: 15, op_type: 'cajones', transaccionId: 100, items: [] }
    ];

    const uploadFotoRemito = jest
      .fn()
      // remito 601: foto + firma ok
      .mockResolvedValueOnce({ ok: true, foto: { url: '/u/601.jpg', fileName: '601.jpg', sharepointUrl: 'https://sp/601.jpg' } })
      .mockResolvedValueOnce({ ok: true, foto: { url: '/u/601.png', fileName: '601.png', sharepointUrl: 'https://sp/601.png' } })
      // remito 602: falla SharePoint/red -> debe quedar en cola (no entra a syncOfflineBatch)
      .mockRejectedValueOnce(new Error('Network down'));

    const syncOfflineBatch = jest.fn().mockResolvedValueOnce({
      ok: true,
      procesados: 1,
      errores: [{ remito_id: 603, error: 'DB lock' }]
    });

    const clearPendingControls = jest.fn().mockResolvedValue();
    const saveEntregasHojaRuta = jest.fn().mockResolvedValue({ ok: true });
    const saveDevolucionesHojaRuta = jest.fn().mockResolvedValue({ ok: true });
    const saveCajonesHojaRuta = jest.fn().mockRejectedValueOnce(new Error('Cajones error'));

    const res = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValue(queue),
      clearPendingControls,
      uploadFotoRemito,
      syncOfflineBatch,
      saveEntregasHojaRuta,
      saveDevolucionesHojaRuta,
      saveCajonesHojaRuta
    });

    // Solo 601 y 603 entraron a syncOfflineBatch (602 falló subida SharePoint)
    expect(syncOfflineBatch).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ remito_id: 601, foto_sharepoint_url: 'https://sp/601.jpg' }),
        expect.objectContaining({ remito_id: 603 })
      ])
    );
    expect(syncOfflineBatch.mock.calls[0][0]).toHaveLength(2);

    // Solo se limpian 10 (601), 13 (entregas) y 14 (devoluciones). Quedan 11 (602 fallo media), 12 (603 error batch) y 15 (cajones error)
    expect(clearPendingControls).toHaveBeenCalledWith([10, 13, 14]);
    expect(res).toEqual({ syncedIds: [10, 13, 14], failedCount: 3 });

    // Si falla todo syncOfflineBatch también incrementa failedCount sin borrar remitos
    const syncFailBatch = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValue([{ queue_id: 20, remito_id: 700, evidencias: [] }]),
      clearPendingControls: jest.fn(),
      uploadFotoRemito: jest.fn(),
      syncOfflineBatch: jest.fn().mockRejectedValueOnce(new Error('500'))
    });
    expect(syncFailBatch).toEqual({ syncedIds: [], failedCount: 1 });
  });
});
