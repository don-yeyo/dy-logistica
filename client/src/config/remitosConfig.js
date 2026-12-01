export function getRemitoValidationRules() {
  const rawMax = parseInt(import.meta.env.VITE_REMITO_MAX_EVIDENCIAS || '4', 10);
  const maxEvidencias = Math.min(Math.max(Number.isInteger(rawMax) ? rawMax : 4, 1), 6);

  return {
    requirePhoto: String(import.meta.env.VITE_REMITO_REQUIRE_PHOTO ?? 'true').toLowerCase() !== 'false',
    requireSignature: String(import.meta.env.VITE_REMITO_REQUIRE_SIGNATURE ?? 'true').toLowerCase() !== 'false',
    requireDni: String(import.meta.env.VITE_REMITO_REQUIRE_DNI ?? 'true').toLowerCase() !== 'false',
    maxEvidencias
  };
}
