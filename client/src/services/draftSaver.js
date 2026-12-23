import { saveNovedadesHojaRuta, saveRetornablesHojaRuta } from './api';
import {
  cacheNovedades,
  cacheRetornables,
  queuePendingControl
} from './offlineStorage';
import { getHojaRutaDraft, clearSectionDirty } from './draftStorage';

const NON_NEGATIVE_INT_REGEX = /^\d+$/;
const POSITIVE_INT_NONZERO = /^[1-9]\d*$/;

export function dataUrlToFile(dataUrl, fileName = 'foto_remito.jpg') {
  const parts = String(dataUrl || '').split(',');
  if (parts.length < 2) return null;
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  try {
    return new File([bytes], fileName, { type: mime });
  } catch {
    return new Blob([bytes], { type: mime });
  }
}

export function isConnectivityError(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err?.response) return true;
  const code = String(err.code || '').toUpperCase();
  if (code === 'ECONNABORTED' || code === 'ERR_NETWORK' || code === 'ETIMEDOUT') {
    return true;
  }
  const status = err.response.status;
  if ([502, 503, 504].includes(status)) return true;
  if (status === 500 && !err.response.data?.error) return true;
  return false;
}

export function dispatchDraftSaved(transaccionId, sections = [], lugar = '') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('dy-draft-saved', {
      detail: { transaccionId, sections, lugar }
    })
  );
}

export async function saveDraftSection(
  section,
  { email, hojaRuta, lugar = '', draftSection, refreshPendingCount }
) {
  if (!hojaRuta?.Transaccionid || !email) {
    throw new Error('Falta información de hoja de ruta o usuario.');
  }

  const txId = hojaRuta.Transaccionid;
  const draft = draftSection || getHojaRutaDraft(email, txId, lugar)[section];
  if (!draft) return { ok: true, skipped: true };

  if (section === 'novedades') {
    const targetLugar = draft.lugar || lugar || '';
    const rawNovedades = Array.isArray(draft.novedades) ? draft.novedades : [];
    const deletedIds = Array.isArray(draft.deletedIds) ? draft.deletedIds : [];
    const motivos = Array.isArray(draft.motivos) ? draft.motivos : [];
    const motivoByCode = new Map(motivos.map((m) => [Number(m.codigo), m]));
    const itemsAEntregar = Array.isArray(draft.itemsAEntregar) ? draft.itemsAEntregar : [];

    const payloadNovedades = [];
    for (const nv of rawNovedades) {
      const prodId = Number(nv.Productoid);
      if (!Number.isInteger(prodId) || prodId <= 0) {
        throw new Error('En Novedades, seleccioná un producto válido para cada fila.');
      }

      const cantStr = String(nv.Cantidad ?? '').trim();
      if (!POSITIVE_INT_NONZERO.test(cantStr)) {
        throw new Error(`En Novedades, "${nv.Producto || 'Producto'}" debe tener cantidad entera mayor a 0.`);
      }

      const codigoMotivo = Number(nv.codigo_motivo_dif);
      if (!Number.isInteger(codigoMotivo) || codigoMotivo <= 0) {
        throw new Error(`En Novedades, seleccioná un motivo para "${nv.Producto || 'Producto'}".`);
      }

      const motivoMeta = motivoByCode.get(codigoMotivo);
      const tipoMotivo = String(motivoMeta?.tipo_novedad || nv.tipo_novedad || 'ENTREGA o DEVOLUCION').trim();
      let tipoRegistro = nv.Tipo || null;

      if (tipoMotivo.toUpperCase() === 'NO APLICA') {
        throw new Error(
          `El motivo "${motivoMeta?.descripcion || nv.Producto || 'seleccionado'}" está marcado como "NO APLICA" y no puede utilizarse en novedades.`
        );
      }

      if (tipoMotivo === 'ENTREGA o DEVOLUCION') {
        if (!['ENTREGA_ACTUAL', 'DEVOLUCION_ANTERIOR'].includes(tipoRegistro)) {
          throw new Error(
            `Para "${motivoMeta?.descripcion || nv.Producto || 'la novedad'}", elegí "Entrega actual" o "Devolución de entregas anteriores".`
          );
        }
      } else if (tipoMotivo === 'DEVOLUCION') {
        tipoRegistro = 'DEVOLUCION';
      } else {
        tipoRegistro = 'ENTREGA';
      }

      let opItemId = nv.Operacionitemid_remito ? Number(nv.Operacionitemid_remito) : null;
      let idTxRemito = nv.Id_transaccion_remito ? Number(nv.Id_transaccion_remito) : null;
      let nroRemito = nv.Numeroremito || null;

      if (tipoRegistro === 'DEVOLUCION' || tipoRegistro === 'DEVOLUCION_ANTERIOR') {
        opItemId = null;
        idTxRemito = null;
        nroRemito = null;
      } else if (!opItemId) {
        const matches = itemsAEntregar.filter(
          (it) =>
            Number(it.Id_cliente || 0) === Number(nv.Id_cliente || 0) &&
            Number(it.Productoid || 0) === prodId
        );
        if (matches.length === 1) {
          opItemId = Number(matches[0].Operacionitemid_remito);
          idTxRemito = matches[0].Id_transaccion_remito || null;
          nroRemito = matches[0].Numeroremito || null;
        } else if (matches.length > 1) {
          throw new Error(
            `Para "${nv.Producto || 'Producto'}" hay ${matches.length} remitos posibles; seleccioná cuál corresponde.`
          );
        }
      }

      payloadNovedades.push({
        NovedadId: nv.NovedadId || null,
        Operacionitemid_remito: opItemId,
        Id_transaccion_remito: idTxRemito,
        Numeroremito: nroRemito,
        Id_etapa: nv.Id_etapa || null,
        Lugar_de_Entrega: nv.Lugar_de_Entrega || targetLugar,
        Id_cliente: nv.Id_cliente || null,
        Productoid: prodId,
        Producto: nv.Producto || '',
        Cantidad: parseInt(cantStr, 10),
        codigo_motivo_dif: codigoMotivo,
        Tipo: tipoRegistro
      });
    }

    const bodyPayload = {
      lugar: targetLugar || null,
      novedades: payloadNovedades,
      deleted_ids: deletedIds
    };

    let offlineQueued = false;
    let nextNovedades = payloadNovedades;

    if (navigator.onLine) {
      try {
        const res = await saveNovedadesHojaRuta(txId, bodyPayload);
        if (Array.isArray(res?.novedades)) {
          nextNovedades = res.novedades;
        }
      } catch (err) {
        if (!isConnectivityError(err)) throw err;
        await queuePendingControl({
          op_type: 'novedades',
          transaccionId: txId,
          lugar: targetLugar || null,
          payload: bodyPayload
        });
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      }
    } else {
      await queuePendingControl({
        op_type: 'novedades',
        transaccionId: txId,
        lugar: targetLugar || null,
        payload: bodyPayload
      });
      offlineQueued = true;
      if (refreshPendingCount) await refreshPendingCount();
    }

    await cacheNovedades(
      txId,
      {
        hoja_ruta: hojaRuta,
        lugar: targetLugar,
        novedades: nextNovedades
      },
      targetLugar
    );
    clearSectionDirty(email, txId, 'novedades', {}, targetLugar);
    dispatchDraftSaved(txId, ['novedades'], targetLugar);
    return { ok: true, offlineQueued };
  }

  if (section === 'retornables') {
    const targetLugar = draft.lugar || lugar || '';
    const items = Array.isArray(draft.items) ? draft.items : [];
    const payloadItems = [];

    for (const item of items) {
      const ce = String(item.cajones_entregados ?? '0').trim();
      const cd = String(item.cajones_devueltos ?? '0').trim();
      const pe = String(item.pallets_entregados ?? '0').trim();
      const pd = String(item.pallets_devueltos ?? '0').trim();
      if (
        !NON_NEGATIVE_INT_REGEX.test(ce) ||
        !NON_NEGATIVE_INT_REGEX.test(cd) ||
        !NON_NEGATIVE_INT_REGEX.test(pe) ||
        !NON_NEGATIVE_INT_REGEX.test(pd)
      ) {
        throw new Error(
          `En Retornables, "${item.Cliente || 'Cliente'}" solo admite números enteros mayores o iguales a 0.`
        );
      }

      payloadItems.push({
        Id_etapa: item.Id_etapa,
        Lugar_de_Entrega: item.Lugar_de_Entrega || targetLugar,
        id_cliente: item.id_cliente || null,
        Cliente: item.Cliente || 'Cliente',
        cajones_entregados: parseInt(ce, 10),
        cajones_devueltos: parseInt(cd, 10),
        pallets_entregados: parseInt(pe, 10),
        pallets_devueltos: parseInt(pd, 10),
        id_remito_entrega: item.id_remito_entrega || null,
        id_remito_devolucion: item.id_remito_devolucion || null,
        id_item_cajones_entrega: item.id_item_cajones_entrega || null,
        id_item_cajones_devolucion: item.id_item_cajones_devolucion || null,
        id_item_pallets_entrega: item.id_item_pallets_entrega || null,
        id_item_pallets_devolucion: item.id_item_pallets_devolucion || null
      });
    }

    let offlineQueued = false;
    let nextItems = payloadItems;

    if (navigator.onLine) {
      try {
        const res = await saveRetornablesHojaRuta(txId, payloadItems, targetLugar || null);
        if (Array.isArray(res?.items)) {
          nextItems = res.items;
        }
      } catch (err) {
        if (!isConnectivityError(err)) throw err;
        await queuePendingControl({
          op_type: 'retornables',
          transaccionId: txId,
          lugar: targetLugar || null,
          items: payloadItems
        });
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      }
    } else {
      await queuePendingControl({
        op_type: 'retornables',
        transaccionId: txId,
        lugar: targetLugar || null,
        items: payloadItems
      });
      offlineQueued = true;
      if (refreshPendingCount) await refreshPendingCount();
    }

    await cacheRetornables(
      txId,
      {
        hoja_ruta: hojaRuta,
        lugar: targetLugar,
        items: nextItems
      },
      targetLugar
    );
    clearSectionDirty(email, txId, 'retornables', {}, targetLugar);
    dispatchDraftSaved(txId, ['retornables'], targetLugar);
    return { ok: true, offlineQueued };
  }

  return { ok: true, skipped: true };
}
