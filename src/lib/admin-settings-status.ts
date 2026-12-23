/** Visible copy for the server presence flag. Never includes secret names or values. */
export function requiredVariablesStatus(configured: boolean): string {
  return configured ? 'Variables requeridas presentes' : 'Faltan variables requeridas';
}

export const REQUIRED_VARIABLES_STATUS_NOTE = 'Esto solo comprueba presencia y formato básico; no valida que las credenciales funcionen ni que apunten al proyecto correcto. Tampoco demuestra que Supabase responda ni que la migración requerida esté aplicada.';

/** Fallback copy when no live runtime check has succeeded. */
export const PERSISTENCE_STATUS = 'Persistencia en Supabase: no verificada en runtime';

export const PERSISTENCE_STATUS_NOTE = 'El servidor no comprueba la conexión con la base, que la migración requerida esté aplicada ni que guardar y consultar un borrador o registrar una decisión de auditoría funcione. Que el código esté implementado o que las pruebas sintéticas pasen no lo demuestra; requiere una prueba E2E real.';

export const PERSISTENCE_VERIFIED_STATUS = 'Persistencia en Supabase: verificada en runtime';

export const PERSISTENCE_VERIFIED_NOTE = 'Comprobación real de solo lectura ejecutada ahora: las tablas editoriales (informes, revisiones y uso), la identidad administrativa en base y la función RPC de revisión respondieron correctamente.';

export const PERSISTENCE_FAILED_STATUS = 'Persistencia en Supabase: error en la verificación de runtime';

export const PERSISTENCE_FAILED_NOTE = 'El servidor intentó consultar la base configurada, pero no pudo confirmar las tablas editoriales o la migración/RPC requerida. Revisá la base en Supabase antes de operar.';

export type RuntimeCheckSummary = {
  checked?: boolean;
  ok?: boolean;
  tablesOk?: boolean;
  rpcOk?: boolean;
  checkedAt?: string | null;
};

export function persistenceStatusSummary(
  persistence: string | null | undefined,
  runtimeCheck?: RuntimeCheckSummary | null,
): { status: string; note: string } {
  if (persistence === 'verified_at_runtime' && runtimeCheck?.checked === true && runtimeCheck?.ok === true) {
    return { status: PERSISTENCE_VERIFIED_STATUS, note: PERSISTENCE_VERIFIED_NOTE };
  }
  if (persistence === 'runtime_check_failed') {
    const details = runtimeCheck?.checked
      ? ` (Tablas: ${runtimeCheck.tablesOk ? 'OK' : 'fallo'} · RPC: ${runtimeCheck.rpcOk ? 'OK' : 'fallo'})`
      : '';
    return { status: PERSISTENCE_FAILED_STATUS, note: `${PERSISTENCE_FAILED_NOTE}${details}` };
  }
  return { status: PERSISTENCE_STATUS, note: PERSISTENCE_STATUS_NOTE };
}

export function requiredVariablesNote(
  configured: boolean | null,
  persistence: string | null | undefined,
  runtimeCheck?: RuntimeCheckSummary | null,
): string {
  if (configured && persistence === 'verified_at_runtime' && runtimeCheck?.checked === true && runtimeCheck?.ok === true) {
    return 'Las credenciales configuradas respondieron correctamente en la comprobación en vivo de solo lectura.';
  }
  return REQUIRED_VARIABLES_STATUS_NOTE;
}
