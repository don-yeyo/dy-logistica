import {
  saveEntregasHojaRuta,
  saveDevolucionesHojaRuta,
  saveCajonesHojaRuta,
  submitControlRemito,
  uploadFotoRemito
} from './api';
import {
  cacheEntregas,
  cacheDevoluciones,
  cacheCajones,
  queuePendingControl
} from './offlineStorage';
import { getHojaRutaDraft, clearSectionDirty } from './draftStorage';

const NON_NEGATIVE_INT_REGEX = /^\d+$/;
const POSITIVE_INT_NONZERO = /^[1-9]\d*$/;
const EJEMPLAR_ORDER = [
  'ORIGINAL',
  'DUPLICADO',
  'TRIPLICADO',
  'CUATRIPLICADO',
  'RECEPCION_VALORIZADA',
  'OTRO'
];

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

function flattenGruposToRows(grupos = [], txId, headerInfo = {}) {
  const rows = [];
  const defaultFecha = headerInfo?.Fecha
    ? String(headerInfo.Fecha).slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  for (const grupo of grupos) {
    for (const cli of grupo.clientes || []) {
      const prods = Array.isArray(cli.productos) ? cli.productos : [];
      if (prods.length === 0) {
        rows.push({
          Transaccionid: txId,
          id_etapa: cli.id_etapa || `${txId}-${cli.id_cliente}`,
          fecha: cli.fecha || defaultFecha,
          Lugar_de_Entrega: cli.Lugar_de_Entrega || grupo.lugar,
          id_cliente: cli.id_cliente || null,
          Cliente: cli.Cliente || '',
          id_remito_devoluciones: cli.id_remito_devoluciones || null
        });
      } else {
        for (const p of prods) {
          rows.push({
            Transaccionid: txId,
            id_etapa: cli.id_etapa || `${txId}-${cli.id_cliente}`,
            fecha: cli.fecha || defaultFecha,
            Lugar_de_Entrega: cli.Lugar_de_Entrega || grupo.lugar,
            id_cliente: cli.id_cliente || null,
            Cliente: cli.Cliente || '',
            id_remito_devoluciones: cli.id_remito_devoluciones || null,
            id_remito_devoluciones_item: p.id_remito_devoluciones_item || null,
            id_producto: p.id_producto || null,
            Producto: p.Producto || '',
            Cantidad: parseInt(String(p.Cantidad || '1').trim(), 10) || 1,
            Vencimiento: p.Vencimiento || null,
            codigo_motivo_dif: p.codigo_motivo_dif || null,
            Motivo: p.Motivo || '',
            Tipo: p.Tipo === 'Virtual' ? 'Virtual' : 'Físico'
          });
        }
      }
    }
  }
  return rows;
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
  { email, hojaRuta, lugar = '', draftSection, refreshPendingCount, remitoRules }
) {
  if (!hojaRuta?.Transaccionid || !email) {
    throw new Error('Falta información de hoja de ruta o usuario.');
  }

  const txId = hojaRuta.Transaccionid;
  const draft = draftSection || getHojaRutaDraft(email, txId, lugar)[section];
  if (!draft) return { ok: true, skipped: true };

  if (section === 'entregas') {
    const items = draft.items || [];
    const entregadoMap = draft.entregadoMap || {};
    const targetLugar = draft.lugar || lugar || '';
    const payloadItems = [];

    for (const item of items) {
      const itemKey = item.Productoid ?? item.Hojarutaitemid;
      const valStr = String(entregadoMap[itemKey] ?? '').trim();
      if (!NON_NEGATIVE_INT_REGEX.test(valStr)) {
        throw new Error(
          `En Entregas, "${item.Producto || 'Producto'}" debe tener una cantidad entera válida (>= 0).`
        );
      }
      const nextVal = parseInt(valStr, 10);
      const isUnconfirmed = item.Entregado === null || item.Entregado === undefined;
      if (isUnconfirmed || Number(item.Entregado) !== nextVal) {
        if (item.Productoid) {
          payloadItems.push({
            Productoid: item.Productoid,
            Producto: item.Producto,
            Remitido: item.Remitido,
            Entregado: nextVal,
            codigo_motivo_dif: item.codigo_motivo_dif || null
          });
        } else {
          payloadItems.push({
            Hojarutaitemid: item.Hojarutaitemid,
            Entregado: nextVal
          });
        }
      }
    }

    if (payloadItems.length === 0) {
      clearSectionDirty(email, txId, 'entregas', { unconfirmedDb: false }, targetLugar);
      return { ok: true, offlineQueued: false };
    }

    const updatedItemsList = items.map((it) => {
      const itemKey = it.Productoid ?? it.Hojarutaitemid;
      return {
        ...it,
        Entregado: parseInt(String(entregadoMap[itemKey]).trim(), 10)
      };
    });

    let offlineQueued = false;
    let cachedItems = updatedItemsList;

    if (navigator.onLine) {
      try {
        const res = await saveEntregasHojaRuta(txId, payloadItems, targetLugar || null);
        cachedItems = res?.items || updatedItemsList;
      } catch (err) {
        if (!isConnectivityError(err)) throw err;
        await queuePendingControl({
          op_type: 'entregas',
          transaccionId: txId,
          lugar: targetLugar || null,
          items: payloadItems
        });
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      }
    } else {
      await queuePendingControl({
        op_type: 'entregas',
        transaccionId: txId,
        lugar: targetLugar || null,
        items: payloadItems
      });
      offlineQueued = true;
      if (refreshPendingCount) await refreshPendingCount();
    }

    await cacheEntregas(
      txId,
      {
        hoja_ruta: draft.headerInfo || hojaRuta,
        lugar: targetLugar,
        items: cachedItems
      },
      targetLugar
    );

    clearSectionDirty(email, txId, 'entregas', { unconfirmedDb: false }, targetLugar);
    dispatchDraftSaved(txId, ['entregas'], targetLugar);
    return { ok: true, offlineQueued };
  }

  if (section === 'devoluciones') {
    const grupos = draft.grupos || [];
    const headerInfo = draft.headerInfo || hojaRuta;
    const targetLugar = draft.lugar || lugar || '';
    const clientesConProductos = [];

    for (const grupo of grupos) {
      for (const cli of grupo.clientes || []) {
        if (!cli.productos || cli.productos.length === 0) continue;

        for (const prod of cli.productos) {
          if (!prod.id_producto) {
            throw new Error(
              `En Devoluciones (${cli.Cliente}), debés seleccionar un producto válido de la lista.`
            );
          }
          const cantStr = String(prod.Cantidad ?? '').trim();
          if (!POSITIVE_INT_NONZERO.test(cantStr)) {
            throw new Error(
              `En Devoluciones (${cli.Cliente}), "${prod.Producto || 'Producto'}" debe tener cantidad > 0.`
            );
          }
          if (!prod.codigo_motivo_dif || !prod.Motivo || !String(prod.Motivo).trim()) {
            throw new Error(
              `En Devoluciones (${cli.Cliente}), el motivo es obligatorio para "${prod.Producto || 'Producto'}".`
            );
          }
        }

        clientesConProductos.push({
          Lugar_de_Entrega: cli.Lugar_de_Entrega || targetLugar,
          id_cliente: cli.id_cliente,
          Cliente: cli.Cliente,
          id_etapa: cli.id_etapa || `${txId}-${cli.id_cliente}`,
          fecha:
            cli.fecha ||
            (headerInfo?.Fecha ? String(headerInfo.Fecha).slice(0, 10) : new Date().toISOString().slice(0, 10)),
          id_remito_devoluciones: cli.id_remito_devoluciones || null,
          productos: cli.productos.map((p) => ({
            id_remito_devoluciones_item: p.id_remito_devoluciones_item || null,
            id_producto: p.id_producto,
            Producto: p.Producto,
            Cantidad: parseInt(String(p.Cantidad).trim(), 10),
            Vencimiento: p.Vencimiento || null,
            codigo_motivo_dif: p.codigo_motivo_dif || null,
            Motivo: p.Motivo.trim(),
            Tipo: p.Tipo === 'Virtual' ? 'Virtual' : 'Físico'
          }))
        });
      }
    }

    let offlineQueued = false;
    let notificacionesEmail = null;
    if (clientesConProductos.length > 0) {
      const saveOfflineDev = async () => {
        await queuePendingControl({
          op_type: 'devoluciones',
          transaccionId: txId,
          lugar: targetLugar || null,
          clientes: clientesConProductos
        });
        await cacheDevoluciones(
          txId,
          {
            hoja_ruta: headerInfo,
            lugar: targetLugar,
            rows: flattenGruposToRows(grupos, txId, headerInfo),
            catalogos: draft.catalogos || { productos: [], clientes: [], motivos: [] }
          },
          targetLugar
        );
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      };

      if (navigator.onLine) {
        try {
          const res = await saveDevolucionesHojaRuta(txId, clientesConProductos, targetLugar || null);
          if (res && res.ok) {
            notificacionesEmail = res.notificaciones_email || null;
            const filteredRows = targetLugar
              ? (res.rows || []).filter(
                  (r) =>
                    String(r.Lugar_de_Entrega || '').trim().toLowerCase() ===
                    String(targetLugar).trim().toLowerCase()
                )
              : res.rows;
            await cacheDevoluciones(
              txId,
              {
                hoja_ruta: headerInfo,
                lugar: targetLugar,
                rows: filteredRows,
                catalogos: draft.catalogos || { productos: [], clientes: [], motivos: [] }
              },
              targetLugar
            );
          }
        } catch (err) {
          if (!isConnectivityError(err)) throw err;
          await saveOfflineDev();
        }
      } else {
        await saveOfflineDev();
      }
    }

    clearSectionDirty(
      email,
      txId,
      'devoluciones',
      {
        expandedLugares: draft.expandedLugares || {},
        expandedClientes: draft.expandedClientes || {}
      },
      targetLugar
    );
    dispatchDraftSaved(txId, ['devoluciones'], targetLugar);
    return { ok: true, offlineQueued, notificacionesEmail };
  }

  if (section === 'cajones') {
    const items = draft.items || [];
    const headerInfo = draft.headerInfo || hojaRuta;
    const targetLugar = draft.lugar || lugar || '';
    const payloadItems = [];

    for (const it of items) {
      const entStr = String(it.cajones_entregados ?? '').trim() || '0';
      const devStr = String(it.cajones_devueltos ?? '').trim() || '0';
      const palEntStr = String(it.pallets_entregados ?? '').trim() || '0';
      const palDevStr = String(it.pallets_devueltos ?? '').trim() || '0';
      if (
        !NON_NEGATIVE_INT_REGEX.test(entStr) ||
        !NON_NEGATIVE_INT_REGEX.test(devStr) ||
        !NON_NEGATIVE_INT_REGEX.test(palEntStr) ||
        !NON_NEGATIVE_INT_REGEX.test(palDevStr)
      ) {
        throw new Error(
          `En Cajones y Pallets ("${it.Cliente}"), las cantidades deben ser enteros >= 0.`
        );
      }
      payloadItems.push({
        Id_etapa: it.Id_etapa || null,
        Lugar_de_Entrega: it.Lugar_de_Entrega || targetLugar,
        id_cliente: it.id_cliente || null,
        Cliente: it.Cliente,
        cajones_entregados: parseInt(entStr, 10),
        cajones_devueltos: parseInt(devStr, 10),
        pallets_entregados: parseInt(palEntStr, 10),
        pallets_devueltos: parseInt(palDevStr, 10),
        id_remito_cajones_entrega: it.id_remito_cajones_entrega || null,
        id_remito_cajones_item_entrega: it.id_remito_cajones_item_entrega || null,
        id_remito_cajones_devolucion: it.id_remito_cajones_devolucion || null,
        id_remito_cajones_item_devolucion: it.id_remito_cajones_item_devolucion || null,
        observaciones: it.observaciones || ''
      });
    }

    let offlineQueued = false;
    if (payloadItems.length > 0) {
      const saveOfflineCajones = async () => {
        await queuePendingControl({
          op_type: 'cajones',
          transaccionId: txId,
          lugar: targetLugar || null,
          items: payloadItems
        });
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      };

      if (navigator.onLine) {
        try {
          await saveCajonesHojaRuta(txId, payloadItems, targetLugar || null);
        } catch (err) {
          if (!isConnectivityError(err)) throw err;
          await saveOfflineCajones();
        }
      } else {
        await saveOfflineCajones();
      }

      await cacheCajones(
        txId,
        {
          hoja_ruta: headerInfo,
          lugar: targetLugar,
          items: payloadItems,
          clientes_catalogo: draft.clientesCatalogo || []
        },
        targetLugar
      );
    }

    clearSectionDirty(email, txId, 'cajones', {}, targetLugar);
    dispatchDraftSaved(txId, ['cajones'], targetLugar);
    return { ok: true, offlineQueued };
  }

  if (section === 'remitos') {
    const entries = Object.values(draft.byRemitoId || {});
    const rawMaxEv = parseInt(remitoRules?.maxEvidencias || '4', 10);
    const rules = {
      requirePhoto: remitoRules?.requirePhoto !== false,
      requireSignature: remitoRules?.requireSignature !== false,
      requireDni: remitoRules?.requireDni !== false,
      maxEvidencias: Math.min(Math.max(Number.isInteger(rawMaxEv) ? rawMaxEv : 4, 1), 6)
    };
    const DNI_REGEX = /^\d{6,12}$/;
    let offlineQueued = false;

    for (const entry of entries) {
      const labelRemito = entry.comprobante || entry.remitoId;
      let orderedEjemplares = [];

      if (Array.isArray(entry?.evidencias)) {
        if (entry.evidencias.length > rules.maxEvidencias) {
          throw new Error(
            `En Remitos (${labelRemito}), se permite un máximo de ${rules.maxEvidencias} evidencias.`
          );
        }
        orderedEjemplares = entry.evidencias.map((ev, idx) => ({
          ejemplar: EJEMPLAR_ORDER[idx] || 'OTRO',
          firmado_cliente: Boolean(entry.firmado_cliente),
          firmado_intermediario: Boolean(entry.firmado_intermediario),
          no_firmado: Boolean(entry.no_firmado),
          observaciones: ev.observaciones !== undefined ? ev.observaciones : idx === 0 ? entry.observaciones || '' : '',
          foto_url: ev.foto_url || null,
          foto_sharepoint_url: ev.foto_sharepoint_url || null,
          foto_nombre_archivo: ev.foto_nombre_archivo || null,
          foto_preview_url: ev.foto_preview_url || null,
          capturedPhotoDataUrl: ev.capturedPhotoDataUrl || null,
          firma_url: ev.firma_url || null,
          firma_sharepoint_url: ev.firma_sharepoint_url || null,
          firma_nombre_archivo: ev.firma_nombre_archivo || null,
          firma_preview_url: ev.firma_preview_url || null,
          tiene_firma_digital: Boolean(ev.tiene_firma_digital),
          capturedFirmaDataUrl: ev.capturedFirmaDataUrl || null,
          firma_digital_base64: ev.firma_digital_base64 || null,
          firma_receptor_aclaracion: ev.firma_receptor_aclaracion || '',
          firma_receptor_dni: ev.firma_receptor_dni || ''
        }));
      } else if (entry?.control) {
        orderedEjemplares = [{ ejemplar: 'ORIGINAL', ...entry.control }];
      } else {
        const ejMap = entry?.ejemplaresMap || {};
        orderedEjemplares = EJEMPLAR_ORDER.filter((k) => Boolean(ejMap[k])).map((k) => ejMap[k]);
        const extraKeys = Object.keys(ejMap).filter((k) => !EJEMPLAR_ORDER.includes(k));
        for (const k of extraKeys) {
          if (ejMap[k]) orderedEjemplares.push(ejMap[k]);
        }
      }

      if (orderedEjemplares.length === 0) {
        throw new Error(
          `En Remitos (${labelRemito}), debés completar la confirmación del remito antes de guardar.`
        );
      }

      for (let ejIdx = 0; ejIdx < orderedEjemplares.length; ejIdx += 1) {
        const ej = orderedEjemplares[ejIdx];
        const prefix = orderedEjemplares.length > 1 ? `Evidencia #${ejIdx + 1}: ` : '';
        if (!ej.no_firmado && !ej.firmado_cliente && !ej.firmado_intermediario) {
          throw new Error(
            `En Remitos (${labelRemito}), debés marcar al menos un firmante (Cliente o Distribuidor / Intermediario).`
          );
        }

        if (!ej.no_firmado) {
          const hasPhoto = Boolean(
            ej.foto_url || ej.foto_sharepoint_url || ej.foto_preview_url || ej.capturedPhotoDataUrl
          );
          if (rules.requirePhoto && !hasPhoto) {
            throw new Error(
              `En Remitos (${labelRemito}), ${prefix}la fotografía del remito físico es obligatoria.`
            );
          }

          const legacySig = entry.signatureInfo || {};
          const effectiveSig =
            ej.capturedFirmaDataUrl ||
            ej.firma_digital_base64 ||
            ej.firma_url ||
            ej.firma_sharepoint_url ||
            ej.firma_preview_url ||
            ej.tiene_firma_digital ||
            (ejIdx === 0 ? legacySig.firma_digital_base64 : null);
          if (rules.requireSignature && !effectiveSig) {
            throw new Error(
              `En Remitos (${labelRemito}), ${prefix}la firma digital en pantalla es obligatoria.`
            );
          }

          const effectiveDni = String(
            ej.firma_receptor_dni || (ejIdx === 0 ? legacySig.firma_receptor_dni : '') || ''
          ).trim();
          if (rules.requireDni && !DNI_REGEX.test(effectiveDni)) {
            throw new Error(
              `En Remitos (${labelRemito}), ${prefix}debés ingresar un DNI numérico válido (6 a 12 dígitos).`
            );
          }
        }
      }

      const serializedEjemplares = [];
      let uploadConnectivityLost = false;
      for (let ejIdx = 0; ejIdx < orderedEjemplares.length; ejIdx += 1) {
        const ej = orderedEjemplares[ejIdx];
        let fotoUrl = ej.foto_url || null;
        let fotoSharepointUrl = ej.foto_sharepoint_url || null;
        let fotoNombreArchivo = ej.foto_nombre_archivo || null;

        let firmaUrl = ej.firma_url || null;
        let firmaSharepointUrl = ej.firma_sharepoint_url || null;
        let firmaNombreArchivo = ej.firma_nombre_archivo || null;

        if (navigator.onLine && !uploadConnectivityLost) {
          const uploadTasks = [];

          if (ej.capturedPhotoDataUrl) {
            const fileObj = dataUrlToFile(
              ej.capturedPhotoDataUrl,
              `remito_${entry.remitoId}_ev${ejIdx + 1}.jpg`
            );
            if (fileObj) {
              const formData = new FormData();
              formData.append('foto', fileObj);
              formData.append('remito_id', entry.remitoId);
              formData.append('comprobante', entry.comprobante || '');
              formData.append('ejemplar', ej.ejemplar || 'ORIGINAL');
              formData.append('tipo', 'foto');

              uploadTasks.push(
                uploadFotoRemito(formData)
                  .then((uploadRes) => {
                    if (uploadRes && uploadRes.ok && uploadRes.foto) {
                      fotoUrl = uploadRes.foto.url;
                      fotoNombreArchivo = uploadRes.foto.fileName;
                      fotoSharepointUrl = uploadRes.foto.sharepointUrl;
                    }
                  })
                  .catch((uploadErr) => {
                    if (isConnectivityError(uploadErr)) uploadConnectivityLost = true;
                    console.warn(`[DraftSaver] Error subiendo foto de remito ${entry.remitoId}:`, uploadErr);
                  })
              );
            }
          }

          if (ej.capturedFirmaDataUrl) {
            const firmaFile = dataUrlToFile(
              ej.capturedFirmaDataUrl,
              `remito_${entry.remitoId}_firma${ejIdx + 1}.png`
            );
            if (firmaFile) {
              const fdFirma = new FormData();
              fdFirma.append('foto', firmaFile);
              fdFirma.append('remito_id', entry.remitoId);
              fdFirma.append('comprobante', entry.comprobante || '');
              fdFirma.append('ejemplar', ej.ejemplar || 'ORIGINAL');
              fdFirma.append('tipo', 'firma');

              uploadTasks.push(
                uploadFotoRemito(fdFirma)
                  .then((uploadRes) => {
                    if (uploadRes && uploadRes.ok && uploadRes.foto) {
                      firmaUrl = uploadRes.foto.url;
                      firmaNombreArchivo = uploadRes.foto.fileName;
                      firmaSharepointUrl = uploadRes.foto.sharepointUrl;
                    }
                  })
                  .catch((uploadErr) => {
                    if (isConnectivityError(uploadErr)) uploadConnectivityLost = true;
                    console.warn(`[DraftSaver] Error subiendo firma de remito ${entry.remitoId}:`, uploadErr);
                  })
              );
            }
          }

          if (uploadTasks.length > 0) {
            await Promise.all(uploadTasks);
          }
        }

        const legacySig = entry.signatureInfo || {};
        const useLegacySig =
          ejIdx === 0 && !ej.firma_digital_base64 && !ej.capturedFirmaDataUrl && Boolean(legacySig.firma_digital_base64);
        const hasRemoteOrLocalFirma = Boolean(firmaUrl || firmaSharepointUrl || firmaNombreArchivo);

        serializedEjemplares.push({
          ejemplar: ej.ejemplar || 'ORIGINAL',
          firmado_cliente: Boolean(ej.firmado_cliente),
          firmado_intermediario: Boolean(ej.firmado_intermediario),
          no_firmado: Boolean(ej.no_firmado),
          observaciones: ej.observaciones || '',
          foto_url: fotoUrl,
          foto_sharepoint_url: fotoSharepointUrl,
          foto_nombre_archivo: fotoNombreArchivo,
          foto_preview_base64: ej.capturedPhotoDataUrl || null,
          pendingPhotoDataUrl: !fotoUrl && ej.capturedPhotoDataUrl ? ej.capturedPhotoDataUrl : undefined,
          firma_url: firmaUrl,
          firma_sharepoint_url: firmaSharepointUrl,
          firma_nombre_archivo: firmaNombreArchivo,
          tiene_firma_digital: Boolean(
            hasRemoteOrLocalFirma || ej.capturedFirmaDataUrl || ej.firma_digital_base64 || ej.tiene_firma_digital || useLegacySig
          ),
          firma_digital_base64: hasRemoteOrLocalFirma
            ? null
            : useLegacySig
              ? legacySig.firma_digital_base64
              : ej.capturedFirmaDataUrl || ej.firma_digital_base64 || null,
          pendingFirmaDataUrl: !firmaUrl && ej.capturedFirmaDataUrl ? ej.capturedFirmaDataUrl : undefined,
          firma_receptor_aclaracion: useLegacySig
            ? legacySig.firma_receptor_aclaracion || null
            : ej.firma_receptor_aclaracion || null,
          firma_receptor_dni: useLegacySig
            ? legacySig.firma_receptor_dni || null
            : ej.firma_receptor_dni || null
        });
      }

      const firstItem = serializedEjemplares[0];
      const anyCliente = serializedEjemplares.some((e) => e.firmado_cliente);
      const anyInterm = serializedEjemplares.some((e) => e.firmado_intermediario);
      const firstSigned = serializedEjemplares.find(
        (e) => e.firma_url || e.firma_sharepoint_url || e.firma_digital_base64 || e.tiene_firma_digital
      );
      const estadoFirmaConsolidado =
        anyCliente && anyInterm
          ? 'FIRMADO_AMBOS'
          : anyCliente
          ? 'FIRMADO_CLIENTE'
          : anyInterm
          ? 'FIRMADO_INTERMEDIARIO'
          : 'NO_FIRMADO';

      const shouldQueueOffline = !navigator.onLine || uploadConnectivityLost;
      const cleanEjemplaresForOnline = serializedEjemplares.map(
        ({ pendingPhotoDataUrl, pendingFirmaDataUrl, ...rest }) => rest
      );

      const payload = {
        firmado_cliente: anyCliente,
        firmado_intermediario: anyInterm,
        no_firmado: !anyCliente && !anyInterm,
        observaciones: firstItem.observaciones || '',
        foto_url: firstItem.foto_url || null,
        foto_sharepoint_url: firstItem.foto_sharepoint_url || null,
        foto_nombre_archivo: firstItem.foto_nombre_archivo || null,
        foto_preview_base64: firstItem.foto_preview_base64 || null,
        evidencias: cleanEjemplaresForOnline.map((e, idx) => ({
          index: idx + 1,
          foto_url: e.foto_url,
          foto_sharepoint_url: e.foto_sharepoint_url,
          foto_nombre_archivo: e.foto_nombre_archivo,
          foto_preview_base64: e.foto_preview_base64 || null,
          firma_url: e.firma_url || null,
          firma_sharepoint_url: e.firma_sharepoint_url || null,
          firma_nombre_archivo: e.firma_nombre_archivo || null,
          tiene_firma_digital: Boolean(e.tiene_firma_digital),
          firma_digital_base64: e.firma_digital_base64,
          firma_receptor_aclaracion: e.firma_receptor_aclaracion,
          firma_receptor_dni: e.firma_receptor_dni,
          observaciones: e.observaciones
        })),
        ejemplares: cleanEjemplaresForOnline,
        ejemplar: firstItem.ejemplar || 'ORIGINAL',
        estado_firma: estadoFirmaConsolidado,
        firma_url: firstSigned?.firma_url || null,
        firma_sharepoint_url: firstSigned?.firma_sharepoint_url || null,
        firma_nombre_archivo: firstSigned?.firma_nombre_archivo || null,
        tiene_firma_digital: Boolean(firstSigned?.tiene_firma_digital),
        firma_digital_base64: firstSigned?.firma_digital_base64 || null,
        firma_receptor_aclaracion: firstSigned?.firma_receptor_aclaracion || null,
        firma_receptor_dni: firstSigned?.firma_receptor_dni || null,
        id_etapa: entry.id_etapa || null,
        comprobante: entry.comprobante || null,
        sincronizado_offline: shouldQueueOffline ? 1 : 0
      };

      const offlinePayload = {
        ...payload,
        evidencias: serializedEjemplares.map((e, idx) => ({
          index: idx + 1,
          foto_url: e.foto_url,
          foto_sharepoint_url: e.foto_sharepoint_url,
          foto_nombre_archivo: e.foto_nombre_archivo,
          foto_preview_base64: e.foto_preview_base64 || null,
          pendingPhotoDataUrl: e.pendingPhotoDataUrl,
          firma_url: e.firma_url || null,
          firma_sharepoint_url: e.firma_sharepoint_url || null,
          firma_nombre_archivo: e.firma_nombre_archivo || null,
          tiene_firma_digital: Boolean(e.tiene_firma_digital),
          firma_digital_base64: e.firma_digital_base64,
          pendingFirmaDataUrl: e.pendingFirmaDataUrl,
          firma_receptor_aclaracion: e.firma_receptor_aclaracion,
          firma_receptor_dni: e.firma_receptor_dni,
          observaciones: e.observaciones
        })),
        ejemplares: serializedEjemplares
      };

      if (!shouldQueueOffline) {
        try {
          await submitControlRemito(entry.remitoId, payload);
        } catch (err) {
          if (!isConnectivityError(err)) throw err;
          await queuePendingControl({
            op_type: 'remito',
            remito_id: entry.remitoId,
            comprobante: entry.comprobante,
            ...offlinePayload,
            sincronizado_offline: 1
          });
          offlineQueued = true;
          if (refreshPendingCount) await refreshPendingCount();
        }
      } else {
        await queuePendingControl({
          op_type: 'remito',
          remito_id: entry.remitoId,
          comprobante: entry.comprobante,
          ...offlinePayload
        });
        offlineQueued = true;
        if (refreshPendingCount) await refreshPendingCount();
      }
    }

    clearSectionDirty(email, txId, 'remitos', { byRemitoId: {} }, lugar);
    dispatchDraftSaved(txId, ['remitos'], lugar);
    return { ok: true, offlineQueued };
  }

  return { ok: false };
}
