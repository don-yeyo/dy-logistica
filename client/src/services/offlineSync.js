import { dataUrlToFile } from './draftSaver';

/**
 * Sube las fotos y firmas pendientes de un ítem de remito encolado en IndexedDB
 * (en paralelo) antes de registrar los metadatos en /api/remitos/sync-offline.
 */
export async function uploadPendingRemitoMedia(remitoItem, uploadFotoFn) {
  if (!remitoItem || typeof uploadFotoFn !== 'function') {
    return remitoItem;
  }

  const comprobante = remitoItem.comprobante || '';
  const remitoId = remitoItem.remito_id;

  const processEntry = async (ev, idx) => {
    const updated = { ...ev };
    const exemplarTag = ev.ejemplar || `EV_${idx + 1}`;
    const tasks = [];

    const pendingPhoto =
      ev.pendingPhotoDataUrl ||
      (!ev.foto_sharepoint_url && !ev.foto_url ? ev.foto_preview_base64 : null);
    if (pendingPhoto && (!ev.foto_sharepoint_url || ev.pendingPhotoDataUrl)) {
      const fileObj = dataUrlToFile(pendingPhoto, `remito_${remitoId}_ev${idx + 1}.jpg`);
      if (fileObj) {
        const fd = new FormData();
        fd.append('foto', fileObj);
        fd.append('remito_id', remitoId);
        fd.append('comprobante', comprobante);
        fd.append('ejemplar', exemplarTag);
        fd.append('tipo', 'foto');

        tasks.push(
          uploadFotoFn(fd).then((res) => {
            if (!res || !res.ok || !res.foto) {
              throw new Error(`No se pudo subir la foto pendiente del remito ${remitoId}.`);
            }
            updated.foto_url = res.foto.url;
            updated.foto_nombre_archivo = res.foto.fileName;
            updated.foto_sharepoint_url = res.foto.sharepointUrl || null;
            delete updated.pendingPhotoDataUrl;
            updated.foto_preview_base64 = null;
          })
        );
      }
    }

    const pendingFirma =
      ev.pendingFirmaDataUrl ||
      (!ev.firma_sharepoint_url && !ev.firma_url && ev.firma_digital_base64 &&
      String(ev.firma_digital_base64).startsWith('data:image/')
        ? ev.firma_digital_base64
        : null);
    if (pendingFirma && (!ev.firma_sharepoint_url || ev.pendingFirmaDataUrl)) {
      const firmaFile = dataUrlToFile(pendingFirma, `remito_${remitoId}_firma_${idx + 1}.png`);
      if (firmaFile) {
        const fd = new FormData();
        fd.append('foto', firmaFile);
        fd.append('remito_id', remitoId);
        fd.append('comprobante', comprobante);
        fd.append('ejemplar', exemplarTag);
        fd.append('tipo', 'firma');

        tasks.push(
          uploadFotoFn(fd).then((res) => {
            if (!res || !res.ok || !res.foto) {
              throw new Error(`No se pudo subir la firma pendiente del remito ${remitoId}.`);
            }
            updated.firma_url = res.foto.url;
            updated.firma_nombre_archivo = res.foto.fileName;
            updated.firma_sharepoint_url = res.foto.sharepointUrl || null;
            delete updated.pendingFirmaDataUrl;
            updated.firma_digital_base64 = null;
          })
        );
      }
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
    return updated;
  };

  let nextItem = { ...remitoItem };

  if (Array.isArray(nextItem.evidencias) && nextItem.evidencias.length > 0) {
    const processedEvs = [];
    for (let idx = 0; idx < nextItem.evidencias.length; idx += 1) {
      processedEvs.push(await processEntry(nextItem.evidencias[idx], idx));
    }
    nextItem.evidencias = processedEvs;
    const first = processedEvs[0];
    nextItem.foto_url = first.foto_url || nextItem.foto_url || null;
    nextItem.foto_sharepoint_url = first.foto_sharepoint_url || nextItem.foto_sharepoint_url || null;
    nextItem.foto_nombre_archivo = first.foto_nombre_archivo || nextItem.foto_nombre_archivo || null;
    nextItem.foto_preview_base64 = null;
    nextItem.firma_url = first.firma_url || nextItem.firma_url || null;
    nextItem.firma_sharepoint_url = first.firma_sharepoint_url || nextItem.firma_sharepoint_url || null;
    nextItem.firma_nombre_archivo = first.firma_nombre_archivo || nextItem.firma_nombre_archivo || null;
    nextItem.firma_digital_base64 = first.firma_digital_base64 || null;
    delete nextItem.pendingPhotoDataUrl;
    delete nextItem.pendingFirmaDataUrl;
  } else {
    nextItem = await processEntry(nextItem, 0);
  }

  return nextItem;
}

/**
 * Sincroniza la cola offline unificada:
 * 1) Sube fotos y firmas pendientes de remitos a SharePoint.
 * 2) Envía solo los remitos cuyas imágenes subieron correctamente a syncOfflineBatch.
 * 3) Solo elimina de IndexedDB los elementos efectivamente confirmados sin error.
 */
export async function syncPendingOfflineQueue({
  getPendingControls,
  clearPendingControls,
  uploadFotoRemito,
  syncOfflineBatch,
  saveEntregasHojaRuta,
  saveDevolucionesHojaRuta,
  saveCajonesHojaRuta
}) {
  const pending = await getPendingControls();
  if (!pending || pending.length === 0) {
    return { syncedIds: [], failedCount: 0 };
  }

  const remitoItems = pending.filter((p) => !p.op_type || p.op_type === 'remito');
  const otherItems = pending.filter((p) => p.op_type && p.op_type !== 'remito');
  const syncedIds = [];
  let failedCount = 0;

  if (remitoItems.length > 0) {
    const readyItems = [];
    for (const item of remitoItems) {
      try {
        const prepared = await uploadPendingRemitoMedia(item, uploadFotoRemito);
        readyItems.push(prepared);
      } catch (mediaErr) {
        failedCount += 1;
        console.warn(`[Sync] Queda pendiente remito ${item.remito_id} por fallo al subir multimedia:`, mediaErr.message);
      }
    }

    if (readyItems.length > 0) {
      try {
        const response = await syncOfflineBatch(readyItems);
        if (response && response.ok) {
          const erroredIds = new Set(
            (response.errores || []).map((e) => Number(e.remito_id)).filter(Boolean)
          );
          for (const item of readyItems) {
            if (!erroredIds.has(Number(item.remito_id))) {
              syncedIds.push(item.queue_id);
            } else {
              failedCount += 1;
            }
          }
        }
      } catch (err) {
        failedCount += readyItems.length;
        console.error('[Sync] Error sincronizando remitos offline:', err);
      }
    }
  }

  for (const op of otherItems) {
    try {
      if (op.op_type === 'entregas') {
        await saveEntregasHojaRuta(op.transaccionId, op.items, op.lugar || null);
        syncedIds.push(op.queue_id);
      } else if (op.op_type === 'devoluciones') {
        await saveDevolucionesHojaRuta(op.transaccionId, op.clientes, op.lugar || null);
        syncedIds.push(op.queue_id);
      } else if (op.op_type === 'cajones') {
        await saveCajonesHojaRuta(op.transaccionId, op.items, op.lugar || null);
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
