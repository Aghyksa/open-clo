import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApplication } from './server/app.mjs';
import { createCdrFixture } from './check-cdr-import.mjs';

const directory = await mkdtemp(join(tmpdir(), 'openclo-accounts-'));
const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const { normalizeProject, createDefaultProject } = await vite.ssrLoadModule('/src/utils/projectData.ts');
const { parsePatternSvg, candidatesToPatternPieces } = await vite.ssrLoadModule('/src/utils/patternImport.ts');
const { exportPatternsToSvg } = await vite.ssrLoadModule('/src/utils/patternPresets.ts');
const { getPatternBounds, PATTERN_UNITS_PER_CM } = await vite.ssrLoadModule('/src/utils/patternGeometry.ts');
const app = createApplication({ databasePath: join(directory, 'test.sqlite'), normalizeProject, secureCookies: false });
await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${app.server.address().port}`;
const request = async (path, method = 'GET', body, cookie, origin = base) => {
  const response = await fetch(base + path, { method, headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0], headers: response.headers };
};
const importCdr = async (source, cookie, account, origin = base, contentType = 'application/octet-stream') => {
  const response = await fetch(base + '/api/patterns/cdr', { method: 'POST', body: source,
    headers: { Origin: origin, 'Content-Type': contentType, ...(cookie ? { Cookie: cookie } : {}),
      ...(account ? { 'X-OpenCLO-Account': account } : {}) } });
  return { status: response.status, data: await response.json() };
};
const close = (value, expected) => assert.ok(Math.abs(value - expected) < .0001, `${value} should equal ${expected}`);
try {
  assert.equal((await request('/api/projects')).status, 401, 'private workspaces require authentication');
  assert.equal((await request('/api/auth/register', 'POST', { email: 'alice@example.test', name: 'Alice', password: 'safe-password-1234' }, undefined, 'https://attacker.test')).status, 403, 'foreign origins cannot create sessions');
  const alice = await request('/api/auth/register', 'POST', { email: 'alice@example.test', name: 'Alice', password: 'safe-password-1234' });
  assert.equal(alice.status, 201);
  assert.match(alice.headers.get('set-cookie'), /HttpOnly/);
  assert.match(alice.headers.get('set-cookie'), /SameSite=Lax/);
  const bob = await request('/api/auth/register', 'POST', { email: 'bob@example.test', name: 'Bob', password: 'another-password-1234' });
  assert.equal(bob.status, 201);
  const bobRecovery = bob.data.recoveryCode;
  const cdr = createCdrFixture();
  assert.equal((await importCdr(cdr)).status, 401, 'pattern conversion requires authentication');
  assert.equal((await importCdr(cdr, alice.cookie, alice.data.user.id, 'https://attacker.test')).status, 403,
    'foreign origins cannot submit private pattern files');
  assert.equal((await importCdr(cdr, alice.cookie, bob.data.user.id)).status, 409,
    'binary imports enforce the original account across tab changes');
  assert.equal((await importCdr(cdr, alice.cookie, alice.data.user.id, base, 'application/json')).status, 415);
  assert.equal((await importCdr(Buffer.from('invalid pattern'), alice.cookie, alice.data.user.id)).status, 422,
    'malformed CDR files return a validation error from the converter worker');
  const converted = await importCdr(cdr, alice.cookie, alice.data.user.id);
  assert.equal(converted.status, 200, 'a failed import does not consume the conversion slot');
  assert.equal(converted.data.outlines, 2); assert.equal(converted.data.pages, 1);
  assert.equal(converted.data.pageWidthMm, 100); assert.equal(converted.data.pageHeightMm, 200);
  assert.ok(converted.data.warnings.some((warning) => warning.includes('Bitmap')));
  const previousWatchReporting = process.env.WATCH_REPORT_DEPENDENCIES;
  process.env.WATCH_REPORT_DEPENDENCIES = '1';
  try {
    const watchedConversion = await importCdr(cdr, alice.cookie, alice.data.user.id);
    assert.equal(watchedConversion.status, 200);
    assert.deepEqual(watchedConversion.data, converted.data,
      'Node watch dependency messages are ignored until the actual typed conversion result arrives');
    assert.equal((await importCdr(Buffer.from('invalid pattern'), alice.cookie, alice.data.user.id)).status, 422,
      'watch messages cannot mask a conversion error');
  } finally {
    if (previousWatchReporting === undefined) delete process.env.WATCH_REPORT_DEPENDENCIES;
    else process.env.WATCH_REPORT_DEPENDENCIES = previousWatchReporting;
  }
  const imported = parsePatternSvg(converted.data.svg);
  assert.equal(imported.hasPhysicalScale, true); assert.equal(imported.candidates.length, 2);
  imported.candidates.forEach((panel, i) => { close(panel.widthCm, [5, 1][i]); close(panel.heightCm, [3, 4][i]); });
  const importedProject = normalizeProject({ ...createDefaultProject('tshirt', 'Private imported pattern'),
    templateId: 'custom-pattern', patternSource: { format: 'cdr', name: 'synthetic-size-6.cdr' }, seams: [],
    pieces: candidatesToPatternPieces(imported.candidates).map((piece, i) => ({ ...piece, role: i ? 'back' : 'front',
      cutting: { quantity: 2, onFold: false, grainlineAngle: 15, seamAllowanceMm: 7,
        notches: [{ edgeIndex: 0, param: .25, count: 2 }] } })) });
  const importedSave = await request('/api/projects/batch', 'POST', { upserts: [{ project: importedProject, version: 0 }], deletes: [] }, alice.cookie);
  assert.equal(importedSave.status, 200, 'an imported custom pattern passes the actual storage contract');
  assert.equal((await request(`/api/projects/${importedProject.id}`, 'GET', undefined, bob.cookie)).status, 404);
  const reopenedImport = await request(`/api/projects/${importedProject.id}`, 'GET', undefined, alice.cookie);
  assert.equal(reopenedImport.status, 200);
  const restored = reopenedImport.data.project;
  assert.equal(restored.templateId, 'custom-pattern'); assert.deepEqual(restored.patternSource, importedProject.patternSource);
  assert.equal(restored.seams.length, 0, 'imported outlines never acquire invented sewing connections');
  restored.pieces.forEach((piece, i) => {
    assert.deepEqual(piece.cutting, importedProject.pieces[i].cutting); assert.equal(piece.role, i ? 'back' : 'front');
    const bounds = getPatternBounds(piece);
    close(bounds.width / PATTERN_UNITS_PER_CM, imported.candidates[i].widthCm);
    close(bounds.height / PATTERN_UNITS_PER_CM, imported.candidates[i].heightCm);
  });
  const exportedImport = parsePatternSvg(exportPatternsToSvg(restored.pieces));
  assert.equal(exportedImport.hasPhysicalScale, true, 'production export records physical print units');
  restored.pieces.forEach((piece, i) => {
    const panel = exportedImport.candidates.find((candidate) => candidate.name === piece.id);
    assert.ok(panel, 'the original panel remains selectable after export');
    close(panel.widthCm, imported.candidates[i].widthCm); close(panel.heightCm, imported.candidates[i].heightCm);
  });
  assert.equal((await request('/api/projects/batch', 'POST', { upserts: [], deletes: [{ id: importedProject.id, version: 1 }] }, alice.cookie)).status, 200);
  const project = createDefaultProject('tshirt', 'Alice private design');
  let saved = await request('/api/projects/batch', 'POST', { upserts: [{ project, version: 0 }], deletes: [] }, alice.cookie);
  assert.equal(saved.status, 200);
  assert.equal((await request('/api/projects', 'GET', undefined, alice.cookie)).data.items.length, 1);
  assert.equal((await request('/api/projects', 'GET', undefined, bob.cookie)).data.items.length, 0, 'another account sees no private designs');
  assert.equal((await request(`/api/projects/${project.id}`, 'GET', undefined, bob.cookie)).status, 404, 'knowing an ID does not expose a design');
  assert.equal((await request('/api/projects/batch', 'POST', { upserts: [], deletes: [{ id: project.id, version: 1 }] }, bob.cookie)).status, 409);
  assert.equal((await request(`/api/projects/${project.id}`, 'GET', undefined, alice.cookie)).data.project.name, 'Alice private design');
  assert.equal((await request('/api/projects/batch', 'POST', { upserts: [{ project: { ...project, name: 'stale tab' }, version: 0 }], deletes: [] }, alice.cookie)).status, 409, 'stale tabs cannot silently overwrite newer work');
  assert.equal((await request('/api/projects/batch', 'POST', { upserts: [{ project: { pieces: [] }, version: 0 }], deletes: [] }, alice.cookie)).status, 422);
  assert.equal((await request('/api/auth/login', 'POST', { email: 'alice@example.test', password: 'wrong-password-123' })).status, 401);
  const login = await request('/api/auth/login', 'POST', { email: 'alice@example.test', password: 'safe-password-1234' });
  assert.equal(login.status, 200);
  assert.equal((await request('/api/auth/me', 'GET', undefined, login.cookie)).data.user.name, 'Alice');
  assert.equal((await request('/api/auth/password', 'POST', { currentPassword: 'safe-password-1234', password: 'changed-password-123' }, login.cookie)).status, 200);
  assert.equal((await request('/api/auth/me', 'GET', undefined, alice.cookie)).status, 401, 'password change revokes other sessions');
  assert.equal((await request('/api/auth/logout', 'POST', {}, login.cookie)).status, 200);
  assert.equal((await request('/api/auth/me', 'GET', undefined, login.cookie)).status, 401);
  const recovered = await request('/api/auth/recover', 'POST', { email: 'bob@example.test', recoveryCode: bobRecovery, password: 'recovered-password-123' });
  assert.equal(recovered.status, 200);
  assert.notEqual(recovered.data.recoveryCode, bobRecovery);
  assert.equal((await request('/api/auth/me', 'GET', undefined, bob.cookie)).status, 401, 'recovery revokes old sessions');
  assert.equal((await request('/api/auth/recover', 'POST', { email: 'bob@example.test', recoveryCode: bobRecovery, password: 'recovered-password-123' })).status, 401, 'recovery codes are single use');
  bob.cookie = recovered.cookie;
  await new Promise((resolve) => app.server.close(resolve));
  app.close();
  const restarted = createApplication({ databasePath: join(directory, 'test.sqlite'), normalizeProject, secureCookies: false });
  await new Promise((resolve) => restarted.server.listen(0, '127.0.0.1', resolve));
  const response = await fetch(`http://127.0.0.1:${restarted.server.address().port}/api/auth/me`, { headers: { Cookie: bob.cookie } });
  assert.equal(response.status, 200, 'sessions survive a server restart');
  await new Promise((resolve) => restarted.server.close(resolve)); restarted.close();
  console.log('account check OK: login, private workspace isolation, bounded binary CDR import, metric pattern save/reopen/export, atomic validation, conflict protection, cookies, CSRF, password change, logout and persistence');
} finally {
  if (app.server.listening) await new Promise((resolve) => app.server.close(resolve));
  app.close();
  await vite.close(); await rm(directory, { recursive: true, force: true });
}
