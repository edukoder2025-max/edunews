import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  PERSISTENCE_FAILED_STATUS,
  PERSISTENCE_STATUS,
  PERSISTENCE_STATUS_NOTE,
  PERSISTENCE_VERIFIED_STATUS,
  REQUIRED_VARIABLES_STATUS_NOTE,
  persistenceStatusSummary,
  requiredVariablesNote,
  requiredVariablesStatus,
} from '../src/lib/admin-settings-status';

test('required variable status distinguishes presence from connectivity and applied migrations without secret material', () => {
  assert.equal(requiredVariablesStatus(true), 'Variables requeridas presentes');
  assert.equal(requiredVariablesStatus(false), 'Faltan variables requeridas');
  assert.match(REQUIRED_VARIABLES_STATUS_NOTE, /presencia y formato básico/);
  assert.match(REQUIRED_VARIABLES_STATUS_NOTE, /no valida que las credenciales funcionen ni que apunten al proyecto correcto/);
  assert.match(REQUIRED_VARIABLES_STATUS_NOTE, /tampoco demuestra que Supabase responda ni que la migración requerida esté aplicada/i);
  const visible = `${requiredVariablesStatus(true)} ${requiredVariablesStatus(false)} ${REQUIRED_VARIABLES_STATUS_NOTE} ${PERSISTENCE_STATUS} ${PERSISTENCE_STATUS_NOTE} ${PERSISTENCE_VERIFIED_STATUS} ${PERSISTENCE_FAILED_STATUS}`;
  assert.doesNotMatch(visible, /SUPABASE_|GEMINI_|ADMIN_EMAIL|SERVICE_ROLE|API_KEY|sk-|eyJ/);
});

test('persistenceStatusSummary requires an actual checked ok probe before reporting verified', () => {
  assert.equal(persistenceStatusSummary('not_verified_at_runtime').status, PERSISTENCE_STATUS);
  assert.equal(
    persistenceStatusSummary('verified_at_runtime', { checked: false, ok: false }).status,
    PERSISTENCE_STATUS,
  );
  assert.equal(
    persistenceStatusSummary('verified_at_runtime', { checked: true, ok: true, tablesOk: true, rpcOk: true }).status,
    PERSISTENCE_VERIFIED_STATUS,
  );
  const failed = persistenceStatusSummary('runtime_check_failed', { checked: true, ok: false, tablesOk: true, rpcOk: false });
  assert.equal(failed.status, PERSISTENCE_FAILED_STATUS);
  assert.match(failed.note, /Tablas: OK · RPC: fallo/);

  assert.equal(requiredVariablesNote(true, 'not_verified_at_runtime'), REQUIRED_VARIABLES_STATUS_NOTE);
  assert.match(
    requiredVariablesNote(true, 'verified_at_runtime', { checked: true, ok: true }),
    /respondieron correctamente en la comprobación en vivo/i,
  );
});

test('settings panel derives persistence status from live server response and keeps the session check', async () => {
  const source = await readFile(new URL('../src/components/admin-workspace.tsx', import.meta.url), 'utf8');
  const settingsLoader = source.slice(source.indexOf("if (view === 'settings')"), source.indexOf("const res = await fetch('/api/admin/queue'"));
  const settingsView = source.slice(source.indexOf("{view === 'settings'"));

  assert.match(settingsLoader, /setSecretsConfigured\(data\.secretsConfigured === true\)/);
  assert.match(settingsLoader, /res\.status === 401 \? 'Acceso cerrado: no hay una sesión de administrador verificada\.' : 'No se pudieron cargar los ajustes\.'/);
  assert.match(settingsLoader, /persistenceStatusSummary/);
  assert.doesNotMatch(settingsLoader, /conectadas en Preview|supabase_service_role_atomic_review_rpc/i);

  assert.match(settingsView, /persistenceStatusSummary/);
  assert.match(settingsView, /requiredVariablesStatus\(secretsConfigured\)/);
  assert.match(settingsView, /REQUIRED_VARIABLES_STATUS_NOTE/);
  assert.doesNotMatch(
    settingsView,
    /Supabase Preview con RPC atómico|auditoría persistente|secretsConfigured:\s*true|sin credenciales ni claves|ADMIN_EMAIL|SUPABASE_|GEMINI_|SERVICE_ROLE|API_KEY/i,
  );
});
