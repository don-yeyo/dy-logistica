import { openDB } from 'idb';

const DB_NAME = 'dy_logistica_offline_db';
const DB_VERSION = 5;

function buildLugarCacheKey(transaccionId, lugar = '') {
  const cleanLugar = String(lugar || '').trim().toLowerCase();
  return cleanLugar ? `${Number(transaccionId)}::${cleanLugar}` : Number(transaccionId);
}

export async function initOfflineDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('remitos_cache')) {
        db.createObjectStore('remitos_cache', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('pending_controls')) {
        const store = db.createObjectStore('pending_controls', { keyPath: 'queue_id', autoIncrement: true });
        store.createIndex('by_remito', 'remito_id', { unique: false });
      }
      if (!db.objectStoreNames.contains('hojas_ruta_cache')) {
        db.createObjectStore('hojas_ruta_cache', { keyPath: 'Transaccionid' });
      }
      if (!db.objectStoreNames.contains('lugares_cache')) {
        db.createObjectStore('lugares_cache', { keyPath: 'Transaccionid' });
      }
      if (!db.objectStoreNames.contains('novedades_cache')) {
        db.createObjectStore('novedades_cache', { keyPath: 'Transaccionid' });
      }
      if (!db.objectStoreNames.contains('retornables_cache')) {
        db.createObjectStore('retornables_cache', { keyPath: 'Transaccionid' });
      }
      if (!db.objectStoreNames.contains('firmas_cache')) {
        db.createObjectStore('firmas_cache', { keyPath: 'Transaccionid' });
      }
      if (!db.objectStoreNames.contains('productos_cliente_cache')) {
        db.createObjectStore('productos_cliente_cache', { keyPath: 'cacheKey' });
      }
    }
  });
}

export async function cacheHojasRuta(hojasList) {
  try {
    const db = await initOfflineDB();
    const tx = db.transaction('hojas_ruta_cache', 'readwrite');
    await tx.store.clear();
    for (const hr of hojasList) {
      await tx.store.put(hr);
    }
    await tx.done;
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear hojas de ruta:', error);
  }
}

export async function getCachedHojasRuta() {
  try {
    const db = await initOfflineDB();
    return await db.getAll('hojas_ruta_cache');
  } catch (error) {
    console.warn('[OfflineDB] Error al leer caché de hojas de ruta:', error);
    return [];
  }
}

export async function cacheLugares(transaccionId, payload) {
  try {
    const db = await initOfflineDB();
    await db.put('lugares_cache', { ...payload, Transaccionid: Number(transaccionId) });
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear lugares:', error);
  }
}

export async function getCachedLugares(transaccionId) {
  try {
    const db = await initOfflineDB();
    return await db.get('lugares_cache', Number(transaccionId));
  } catch (error) {
    console.warn('[OfflineDB] Error al leer lugares cacheados:', error);
    return null;
  }
}

export async function cacheNovedades(transaccionId, payload, lugar = '') {
  try {
    const db = await initOfflineDB();
    await db.put('novedades_cache', {
      ...payload,
      Transaccionid: buildLugarCacheKey(transaccionId, lugar)
    });
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear novedades:', error);
  }
}

export async function getCachedNovedades(transaccionId, lugar = '') {
  try {
    const db = await initOfflineDB();
    return await db.get('novedades_cache', buildLugarCacheKey(transaccionId, lugar));
  } catch (error) {
    console.warn('[OfflineDB] Error al leer novedades cacheadas:', error);
    return null;
  }
}

export async function cacheRetornables(transaccionId, payload, lugar = '') {
  try {
    const db = await initOfflineDB();
    await db.put('retornables_cache', {
      ...payload,
      Transaccionid: buildLugarCacheKey(transaccionId, lugar)
    });
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear retornables:', error);
  }
}

export async function getCachedRetornables(transaccionId, lugar = '') {
  try {
    const db = await initOfflineDB();
    return await db.get('retornables_cache', buildLugarCacheKey(transaccionId, lugar));
  } catch (error) {
    console.warn('[OfflineDB] Error al leer retornables cacheados:', error);
    return null;
  }
}

export async function cacheFirmasEtapa(transaccionId, payload, lugar = '') {
  try {
    const db = await initOfflineDB();
    await db.put('firmas_cache', {
      ...payload,
      Transaccionid: buildLugarCacheKey(transaccionId, lugar)
    });
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear firmas:', error);
  }
}

export async function getCachedFirmasEtapa(transaccionId, lugar = '') {
  try {
    const db = await initOfflineDB();
    return await db.get('firmas_cache', buildLugarCacheKey(transaccionId, lugar));
  } catch (error) {
    console.warn('[OfflineDB] Error al leer firmas cacheadas:', error);
    return null;
  }
}

export async function cacheProductosCliente(clienteKey, payload) {
  try {
    const db = await initOfflineDB();
    await db.put('productos_cliente_cache', {
      ...payload,
      cacheKey: String(clienteKey || '').trim().toLowerCase(),
      cachedAt: Date.now()
    });
  } catch (error) {
    console.warn('[OfflineDB] Error al cachear productos del cliente:', error);
  }
}

export async function getCachedProductosCliente(clienteKey) {
  try {
    const db = await initOfflineDB();
    return await db.get('productos_cliente_cache', String(clienteKey || '').trim().toLowerCase());
  } catch (error) {
    console.warn('[OfflineDB] Error al leer productos cacheados del cliente:', error);
    return null;
  }
}

export async function queuePendingControl(controlPayload) {
  try {
    const db = await initOfflineDB();
    const item = {
      op_type: controlPayload.op_type || 'firma_v2',
      ...controlPayload,
      queued_at: new Date().toISOString()
    };
    const queueId = await db.add('pending_controls', item);
    return queueId;
  } catch (error) {
    console.error('[OfflineDB] Error al encolar operación offline:', error);
    throw error;
  }
}

export async function getPendingControls() {
  try {
    const db = await initOfflineDB();
    return await db.getAll('pending_controls');
  } catch (error) {
    console.warn('[OfflineDB] Error al obtener pendientes offline:', error);
    return [];
  }
}

export async function clearPendingControls(queueIds = null) {
  try {
    const db = await initOfflineDB();
    if (!queueIds) {
      await db.clear('pending_controls');
    } else {
      const tx = db.transaction('pending_controls', 'readwrite');
      for (const qId of queueIds) {
        await tx.store.delete(qId);
      }
      await tx.done;
    }
  } catch (error) {
    console.warn('[OfflineDB] Error al limpiar cola de pendientes:', error);
  }
}
