const MAX_MYSQL_INT = 2147483647;
const WITH_SEPARATORS_REGEX = /^(?:([A-Z])[\s\-_/]*)?(\d{1,4})[\s\-_/]+(\d{1,8})$/;
const COMPACT_REGEX = /^([A-Z])?(\d{4})(\d{8})$/;
const SAFE_TX_ID_REGEX = /^\d{1,10}$/;
const SHORT_DIGITS_REGEX = /^\d{1,8}$/;

/**
 * Normaliza un número de remito fiscal a formato estándar `X-PPPP-NNNNNNNN`
 * (por defecto letra `R`).
 */
export function normalizeRemitoNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const upper = String(raw).trim().toUpperCase();
  if (!upper) return null;

  const sepMatch = upper.match(WITH_SEPARATORS_REGEX);
  if (sepMatch) {
    const letter = sepMatch[1] || 'R';
    const pv = sepMatch[2].padStart(4, '0');
    const nro = sepMatch[3].padStart(8, '0');
    return `${letter}-${pv}-${nro}`;
  }

  const compactMatch = upper.match(COMPACT_REGEX);
  if (compactMatch) {
    const letter = compactMatch[1] || 'R';
    const pv = compactMatch[2];
    const nro = compactMatch[3];
    return `${letter}-${pv}-${nro}`;
  }

  return null;
}

/**
 * Parsea un Id_transaccion_remito seguro para MySQL INT.
 * Si el valor tiene formato de comprobante fiscal (ej. `000500505912`),
 * devuelve `null` para evitar guardar el número fiscal truncado como ID.
 */
export function parseSafeTransaccionId(raw) {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim();
  if (!clean) return null;
  if (normalizeRemitoNumber(clean) !== null) return null;
  if (!SAFE_TX_ID_REGEX.test(clean)) return null;
  const num = Number(clean);
  if (!Number.isInteger(num) || num <= 0 || num > MAX_MYSQL_INT) return null;
  return num;
}

/**
 * Compara dos números de remito tolerando diferencias de prefijo `R`,
 * guiones, espacios o ceros a la izquierda en punto de venta/número.
 */
export function remitoNumbersMatch(a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  const cleanA = String(a).trim().toUpperCase();
  const cleanB = String(b).trim().toUpperCase();
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;

  const normA = normalizeRemitoNumber(cleanA);
  const normB = normalizeRemitoNumber(cleanB);
  return Boolean(normA && normB && normA === normB);
}

/**
 * Busca un remito coincidente dentro de una lista local (`etapa.remitos`).
 * Prioridad: Id_transaccion_remito -> Numeroremito normalizado -> número secuencial único.
 */
export function findMatchingRemitoInList(rawCode, remitosList = []) {
  if (!Array.isArray(remitosList) || remitosList.length === 0) return null;
  const clean = String(rawCode ?? '').trim();
  if (!clean) return null;

  const safeTxId = parseSafeTransaccionId(clean);
  if (safeTxId !== null) {
    const byId = remitosList.find((r) => Number(r.Id_transaccion_remito) === safeTxId);
    if (byId) return byId;
  }

  const byNro = remitosList.find((r) => remitoNumbersMatch(clean, r.Numeroremito));
  if (byNro) return byNro;

  if (SHORT_DIGITS_REGEX.test(clean)) {
    const targetSeq = Number(clean);
    const seqMatches = remitosList.filter((r) => {
      const norm = normalizeRemitoNumber(r.Numeroremito);
      if (!norm) return false;
      const parts = norm.split('-');
      return parts.length === 3 && Number(parts[2]) === targetSeq;
    });
    if (seqMatches.length === 1) return seqMatches[0];
  }

  return null;
}
