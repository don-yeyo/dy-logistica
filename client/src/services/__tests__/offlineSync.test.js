jest.mock('../api', () => ({}));
jest.mock('../offlineStorage', () => ({}));

import { uploadPendingFirmaMedia, syncPendingOfflineQueue } from '../offlineSync';

describe('offlineSync V2.0', () => {
  test('uploadPendingFirmaMedia sube foto pendiente a SharePoint y limpia pendingPhotoDataUrl', async () => {
    const uploadFotoFn = jest.fn().mockResolvedValueOnce({
      ok: true,
      foto: {
        url: '/uploads/f.jpg',
        sharepointUrl: 'https://sp/f.jpg',
        effectiveUrl: 'https://sp/f.jpg',
        fileName: 'f.jpg'
      }
    });

    const out = await uploadPendingFirmaMedia(
      {
        queue_id: 1,
        Id_etapa: 'E1',
        Transaccionid: 100,
        Id_transaccion_remito: 500,
        Nro_remito: 'R-500',
        pendingPhotoDataUrl: 'data:image/jpeg;base64,/9j/4AAQ'
      },
      uploadFotoFn
    );

    expect(out.Sharepoint_url).toBe('https://sp/f.jpg');
    expect(out.Nombre_archivo).toBe('f.jpg');
    expect(out.pendingPhotoDataUrl).toBeUndefined();
    expect(uploadFotoFn).toHaveBeenCalledTimes(1);

    // Sin fn devuelve intacto
    const untouched = await uploadPendingFirmaMedia({ Id_etapa: 'E1' }, null);
    expect(untouched.Id_etapa).toBe('E1');
  });

  test('syncPendingOfflineQueue sincroniza firma_v2, novedades y retornables conservando fallos', async () => {
    const empty = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([])
    });
    expect(empty).toEqual({ syncedIds: [], failedCount: 0 });

    const clearPendingControls = jest.fn();
    const uploadFotoRemito = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        foto: { url: '/uploads/ok.jpg', sharepointUrl: 'https://sp/ok.jpg', fileName: 'ok.jpg' }
      })
      .mockRejectedValueOnce(new Error('No network'));

    const syncOfflineBatch = jest.fn().mockResolvedValueOnce({
      ok: true,
      errores: []
    });
    const saveNovedadesHojaRuta = jest.fn().mockResolvedValueOnce({ ok: true });
    const saveRetornablesHojaRuta = jest.fn().mockRejectedValueOnce(new Error('500'));

    const res = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([
        { queue_id: 1, op_type: 'firma_v2', Id_etapa: 'E1', Transaccionid: 100, pendingPhotoDataUrl: 'data:image/jpeg;base64,AA==' },
        { queue_id: 2, op_type: 'firma_v2', Id_etapa: 'E2', Transaccionid: 100, pendingPhotoDataUrl: 'data:image/jpeg;base64,BB==' },
        { queue_id: 3, op_type: 'novedades', transaccionId: 100, payload: { novedades: [] } },
        { queue_id: 4, op_type: 'retornables', transaccionId: 100, items: [], lugar: 'L1' }
      ]),
      clearPendingControls,
      uploadFotoRemito,
      syncOfflineBatch,
      saveNovedadesHojaRuta,
      saveRetornablesHojaRuta
    });

    expect(res.syncedIds).toEqual([1, 3]);
    expect(res.failedCount).toBe(2);
    expect(clearPendingControls).toHaveBeenCalledWith([1, 3]);
  });

  test('syncPendingOfflineQueue tolera fallo de syncOfflineBatch y errores por queue_id', async () => {
    const res1 = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([
        { queue_id: 10, op_type: 'firma_v2', Id_etapa: 'E1', Url_imagen: 'https://sp/1.jpg' },
        { queue_id: 11, op_type: 'firma_v2', Id_etapa: 'E1', Url_imagen: 'https://sp/2.jpg' }
      ]),
      clearPendingControls: jest.fn(),
      uploadFotoRemito: jest.fn(),
      syncOfflineBatch: jest.fn().mockResolvedValueOnce({ ok: true, errores: [{ queue_id: 11 }] })
    });
    expect(res1.syncedIds).toEqual([10]);
    expect(res1.failedCount).toBe(1);

    const res2 = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([
        { queue_id: 12, op_type: 'firma_v2', Id_etapa: 'E1', Url_imagen: 'https://sp/3.jpg' }
      ]),
      clearPendingControls: jest.fn(),
      uploadFotoRemito: jest.fn(),
      syncOfflineBatch: jest.fn().mockRejectedValueOnce(new Error('500'))
    });
    expect(res2.failedCount).toBe(1);

    // uploadPendingFirmaMedia cuando uploadFotoFn devuelve ok:false -> lanza error
    await expect(
      uploadPendingFirmaMedia(
        { queue_id: 20, Id_etapa: 'E5', pendingPhotoDataUrl: 'data:image/jpeg;base64,AA==' },
        jest.fn().mockResolvedValueOnce({ ok: false })
      )
    ).rejects.toThrow(/No se pudo subir la imagen pendiente/);

    // uploadPendingFirmaMedia sin pendingPhotoDataUrl -> retorna copia intacta
    const noPhoto = await uploadPendingFirmaMedia({ queue_id: 21, Id_etapa: 'E6' }, jest.fn());
    expect(noPhoto.queue_id).toBe(21);

    // syncPendingOfflineQueue con op_type desconocido y syncOfflineBatch { ok: false }
    const res3 = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([
        { queue_id: 30, op_type: 'firma_v2', Id_etapa: 'E1', Url_imagen: 'https://sp/x.jpg' },
        { queue_id: 31, op_type: 'desconocido' }
      ]),
      clearPendingControls: jest.fn(),
      uploadFotoRemito: jest.fn(),
      syncOfflineBatch: jest.fn().mockResolvedValueOnce({ ok: false })
    });
    expect(res3.syncedIds).toEqual([]);

    // uploadPendingFirmaMedia con dataUrl inválido (no crea archivo), y retornables ok
    const badData = await uploadPendingFirmaMedia(
      { queue_id: 40, pendingPhotoDataUrl: 'invalid' },
      jest.fn()
    );
    expect(badData.queue_id).toBe(40);

    const res4 = await syncPendingOfflineQueue({
      getPendingControls: jest.fn().mockResolvedValueOnce([
        { queue_id: 41, op_type: 'retornables', transaccionId: 10, items: [] },
        { queue_id: 42, op_type: 'firma_v2', Id_etapa: 'E1', Url_imagen: 'u' }
      ]),
      clearPendingControls: jest.fn(),
      uploadFotoRemito: jest.fn(),
      syncOfflineBatch: jest.fn().mockResolvedValueOnce({ ok: true }),
      saveRetornablesHojaRuta: jest.fn().mockResolvedValueOnce({ ok: true })
    });
    expect(res4.syncedIds).toEqual([42, 41]);
  });
});
