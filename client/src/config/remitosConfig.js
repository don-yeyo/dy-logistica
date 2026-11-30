export function getRemitoValidationRules() {
  return {
    requirePhoto: String(import.meta.env.VITE_REMITO_REQUIRE_PHOTO ?? 'true').toLowerCase() !== 'false',
    requireSignature: String(import.meta.env.VITE_REMITO_REQUIRE_SIGNATURE ?? 'true').toLowerCase() !== 'false',
    requireDni: String(import.meta.env.VITE_REMITO_REQUIRE_DNI ?? 'true').toLowerCase() !== 'false'
  };
}
