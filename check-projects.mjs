import assert from 'node:assert/strict';
import { createCheckServer } from './check-vite.mjs';

const values = new Map();
let storageFails = false;
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => { if (storageFails) throw new Error('QuotaExceededError'); values.set(key, value); },
  removeItem: (key) => values.delete(key),
};
const server = await createCheckServer('error');
try {
  const { useCloStore: store } = await server.ssrLoadModule('/src/store/useCloStore.ts');
  const data = await server.ssrLoadModule('/src/utils/projectData.ts');
  const presets = await server.ssrLoadModule('/src/utils/patternPresets.ts');
  for (const template of presets.GARMENT_TEMPLATES) assert.doesNotThrow(() => data.normalizeProject(data.createDefaultProject(template.id)), `${template.id} can be saved and reopened`);
  const original = store.getState();
  const reset = () => { storageFails = false; store.getState().endEdit?.(); store.setState({ ...original, undoStack: [], redoStack: [] }); };
  const artwork = { type: 'text', content: 'Studio', name: 'Studio', position: { x: 0, y: 0 }, scale: 1,
    rotation: 0, viewTarget: 'front', blendMode: 'normal', opacity: 1, width: 80, height: 24 };

  reset();
  store.getState().setColorZone('body', '#d97706');
  store.getState().undo();
  assert.equal(store.getState().colorZones.body, original.colorZones.body, 'undo restores garment colors');
  store.getState().redo();
  assert.equal(store.getState().colorZones.body, '#d97706', 'redo restores garment colors');

  reset();
  const id = store.getState().addDecal(artwork);
  store.getState().undo();
  assert.ok(!store.getState().decals.some((item) => item.id === id), 'undo removes added artwork');
  store.getState().redo();
  store.getState().beginEdit();
  for (const x of [10, 20, 30]) store.getState().updateDecal(id, { position: { x, y: 12 } });
  store.getState().endEdit();
  store.getState().undo();
  assert.deepEqual(store.getState().decals.find((item) => item.id === id).position, { x: 0, y: 0 }, 'a drag is one undo step');
  store.getState().beginEdit();
  store.getState().updateDecal(id, { scale: 2 });
  store.getState().cancelEdit();
  assert.equal(store.getState().decals.find((item) => item.id === id).scale, 1, 'cancel restores the gesture without adding history');

  reset();
  store.getState().loadPreset('heavyweight-hoodie');
  store.getState().undo();
  assert.equal(store.getState().activeTemplateId, original.activeTemplateId, 'undo restores the template together with its geometry');
  assert.equal(store.getState().currentMaterial.id, original.currentMaterial.id, 'undo restores the fabric');
  assert.deepEqual(store.getState().pieces, original.pieces, 'undo restores the pattern');

  reset();
  store.getState().setColorZone('body', '#be123c');
  assert.equal(store.getState().isSaved, false, 'pending storage writes are not shown as saved');
  store.getState().saveActiveProject();
  assert.equal(store.getState().isSaved, true, 'successful storage write marks saved');
  assert.equal(JSON.parse(values.get('openclo_projects_v2'))[0].colorZones.body, '#be123c', 'manual save contains the current colorway');
  storageFails = true;
  store.getState().setColorZone('body', '#2563eb');
  store.getState().saveActiveProject();
  assert.equal(store.getState().isSaved, false, 'quota failure never claims that the project was saved');
  assert.ok(store.getState().saveError, 'storage failure has an actionable message');
  assert.equal(store.getState().colorZones.body, '#2563eb', 'storage failure preserves the in-memory design');
  storageFails = false;
  store.getState().saveActiveProject();
  assert.equal(store.getState().saveError, null, 'retry clears the storage failure');

  reset();
  const projectId = store.getState().activeProjectId;
  store.getState().scalePiece(store.getState().pieces[0].id, 1.1);
  store.getState().createNewProject('Other design');
  const secondId = store.getState().activeProjectId;
  store.getState().setColorZone('body', '#dc2626');
  store.getState().deleteProject(secondId);
  assert.equal(store.getState().activeProjectId, projectId, 'deleting the active project selects an existing project');
  store.getState().undo();
  assert.equal(store.getState().colorZones.body, original.colorZones.body, 'project history never crosses project boundaries');

  reset();
  const beforeImport = store.getState().projects;
  assert.throws(() => store.getState().importProjectData({ pieces: [{ points: [{ x: 'bad', y: 0 }] }] }), /pattern|point|project/i,
    'invalid imports fail before reaching the editor');
  assert.deepEqual(store.getState().projects, beforeImport, 'invalid imports are atomic');
  store.getState().importProjectData({ name: 'Legacy design', pieces: original.pieces, seams: original.seams });
  assert.equal(store.getState().projects[0].name, 'Legacy design', 'legacy pattern exports remain importable');
  assert.ok(store.getState().avatar.height > 0 && store.getState().currentMaterial.density > 0, 'legacy imports receive safe complete defaults');
  assert.equal(store.getState().undoStack.length, 0, 'import starts a new project history');

  reset();
  const targetPiece = store.getState().pieces[0];
  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  store.getState().setPieceFillColor(targetPiece.id, '#B1472A');
  const gid = store.getState().addGraphicLayer(targetPiece.id, {
    name: 'Motif', type: 'image', content: samplePng, x: 12, y: -8, width: 100, height: 80, scale: 1.1, rotation: 0.2, color: '#ffffff', opacity: 1,
  });
  store.getState().addReferenceImage({ name: 'Customer Ref', content: samplePng, x: 400, y: 200, width: 200, height: 260, locked: true, opacity: 0.9 });
  store.getState().saveActiveProject();
  const savedJson = JSON.parse(values.get('openclo_projects_v2'));
  const normalized = data.normalizeProject(savedJson[0]);
  const savedPiece = normalized.pieces.find((p) => p.id === targetPiece.id);
  assert.equal(savedPiece.fillColor, '#B1472A', 'piece base fill survives save and normalizeProject');
  assert.equal(savedPiece.graphics.length, 1, 'clipped piece artwork survives save and normalizeProject');
  assert.equal(savedPiece.graphics[0].type, 'image');
  assert.equal(savedPiece.graphics[0].content, samplePng);
  assert.equal(normalized.referenceImages.length, 1, 'reference photo survives save and normalizeProject');
  assert.throws(() => data.normalizeProject({
    ...savedJson[0],
    pieces: savedJson[0].pieces.map((p) => p.id === targetPiece.id ? { ...p, graphics: [{ ...savedPiece.graphics[0], content: 'https://evil.example/a.png' }] } : p),
  }), /PNG, JPEG, WebP/i, 'external URLs are rejected in piece image artwork');
  store.getState().undo(); // undo reference image
  assert.equal(store.getState().referenceImages.length, 0, 'undo removes reference image');
  store.getState().undo(); // undo graphic layer
  assert.equal((store.getState().pieces.find((p) => p.id === targetPiece.id).graphics || []).length, 0, 'undo removes clipped artwork');
  store.getState().redo();
  assert.equal(store.getState().pieces.find((p) => p.id === targetPiece.id).graphics[0].id, gid, 'redo restores clipped artwork');

  reset();
  store.getState().saveActiveProject();
  console.log('project check OK: full-design undo, gestures, template restore, durable save, quota retry, isolation and import validation');
} finally { await server.close(); }
