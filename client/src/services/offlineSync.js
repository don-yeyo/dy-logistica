import { dataUrlToFile } from './draftSaver';

/**
 * Sube la foto pendiente de una firma V2.0 a SharePoint antes de registrar
 * sus metadatos en v2_REMITOS_FIRMADOS.
 */
export async function uploadPendingFirmaMedia(firmaItem, uploadFotoFn) {
  if (!firmaItem || typeof uploadFotoFn !== 'function') {
    return firmaItem;
  }

  const next = { ...firmaItem };
  if (next.pendingPhotoDataUrl) {
    const fileObj = dataUrlToFile(
      next.pendingPhotoDataUrl,
      `firma_v2_${next.Id_etapa || next.Transaccionid || 'img'}.jpg`
    );
    if (fileObj) {
      const fd = new FormData();
      fd.append('foto', fileObj);
      fd.append('id_etapa', next.Id_etapa || '');
      if (next.Id_transaccion_remito) fd.append('remito_id', String(next.Id_transaccion_remito));
      if (next.Nro_remito) fd.append('comprobante', String(next.Nro_remito));

      const res = await uploadFotoFn(fd);
      if (!res || !res.ok || !res.foto) {
        throw new Error(`No se pudo subir la imagen pendiente de la etapa ${next.Id_etapa || ''}.`);
      }
      next.Url_imagen = res.foto.effectiveUrl || res.foto.sharepointUrl || res.foto.url;
      next.Sharepoint_url = res.foto.sharepointUrl || null;
      next.Nombre_archivo = res.foto.fileName || null;
      delete next.pendingPhotoDataUrl;
    }
  }
  return next;
}

/**
 * Sincroniza la cola offline unificada V2.0:
 * - op_type === 'firma_v2' -> sube foto a SharePoint y envía a createFirmaRemito / syncOfflineBatch
 * - op_type === 'novedades' -> saveNovedadesHojaRuta
 * - op_type === 'retornables' -> saveRetornablesHojaRuta
 */
export async function syncPendingOfflineQueue({
  getPendingControls,
  clearPendingControls,
  uploadFotoRemito,
  syncOfflineBatch,
  saveNovedadesHojaRuta,
  saveRetornablesHojaRuta
}) {
  const pending = await getPendingControls();
  if (!pending || pending.length === 0) {
    return { syncedIds: [], failedCount: 0 };
  }

  const firmaItems = pending.filter((p) => !p.op_type || p.op_type === 'firma_v2');
  const otherItems = pending.filter((p) => p.op_type && p.op_type !== 'firma_v2');
  const syncedIds = [];
  let failedCount = 0;

  if (firmaItems.length > 0) {
    const readyItems = [];
    for (const item of firmaItems) {
      try {
        readyItems.push(await uploadPendingFirmaMedia(item, uploadFotoRemito));
      } catch (mediaErr) {
        failedCount += 1;
        console.warn('[Sync] Queda firma pendiente por fallo al subir imagen:', mediaErr.message);
      }
    }

    if (readyItems.length > 0) {
      try {
        const response = await syncOfflineBatch(readyItems);
        if (response && response.ok) {
          const erroredQueueIds = new Set(
            (response.errores || []).map((e) => e.queue_id).filter(Boolean)
          );
          for (const item of readyItems) {
            if (!erroredQueueIds.has(item.queue_id)) {
              syncedIds.push(item.queue_id);
            } else {
              failedCount += 1;
            }
          }
        }
      } catch (err) {
        failedCount += readyItems.length;
        console.error('[Sync] Error sincronizando firmas offline:', err);
      }
    }
  }

  for (const op of otherItems) {
    try {
      if (op.op_type === 'novedades') {
        await saveNovedadesHojaRuta(op.transaccionId, op.payload);
        syncedIds.push(op.queue_id);
      } else if (op.op_type === 'retornables') {
        await saveRetornablesHojaRuta(op.transaccionId, op.items, op.lugar || null);
        syncedIds.push(op.queue_id);
      }
    } catch (opErr) {
      failedCount += 1;
      console.error(`[Sync] Error sincronizando operación ${op.op_type}:`, opErr);
    }
  }

  if (syncedIds.length > 0) {
    await clearPendingControls(syncedIds);
  }

  return { syncedIds, failedCount };
}
