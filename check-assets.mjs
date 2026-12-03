import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer as createViteServer } from 'vite';
import { createApplication } from './server/app.mjs';
import { MAX_ASSET_BYTES } from './server/artworkAssets.mjs';

const start = performance.now();
const directory = await mkdtemp(join(tmpdir(), 'openclo-artwork-'));
const databasePath = join(directory, 'test.sqlite');
const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const { createDefaultProject, normalizeProject } = await vite.ssrLoadModule('/src/utils/projectData.ts');
const { MAX_ARTWORK_ASSET_BYTES, MAX_ARTWORK_PREVIEW_CHARS } = await vite.ssrLoadModule('/src/utils/artworkAssetLimits.ts');
assert.equal(MAX_ASSET_BYTES, MAX_ARTWORK_ASSET_BYTES);

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAABY2lDQ1BrQ0dDb2xvclNwYWNlRGlzcGxheVAzAAAokX2QsUvDUBDGv1aloHUQHRwcMolDlJIKuji0FURxCFXB6pS+pqmQxkeSIgU3/4GC/4EKzm4Whzo6OAiik+jm5KTgouV5L4mkInqP435877vjOCA5bnBu9wOoO75bXMorm6UtJfWMBL0gDObxnK6vSv6uP+P9PvTeTstZv///jcGK6TGqn5QZxl0fSKjE+p7PJe8Tj7m0FHFLshXyieRyyOeBZ71YIL4mVljNqBC/EKvlHt3q4brdYNEOcvu06WysyTmUE1jEDjxw2DDQhAId2T/8s4G/gF1yN+FSn4UafOrJkSInmMTLcMAwA5VYQ4ZSk3eO7ncX3U+NtYMnYKEjhLiItZUOcDZHJ2vH2tQ8MDIEXLW54RqB1EeZrFaB11NguASM3lDPtlfNauH26Tww8CjE2ySQOgS6LSE+joToHlPzA3DpfAEDp2ITpJYOWwAAAARjSUNQDA0AAW4D4+8AAAA4ZVhJZk1NACoAAAAIAAGHaQAEAAAAAQAAABoAAAAAAAKgAgAEAAAAAQAAAAGgAwAEAAAAAQAAAAEAAAAA2uq/xAAAAAxJREFUCB1j6JtUCQADSwGadyg3ogAAAABJRU5ErkJggg==', 'base64');
const preview = 'data:image/png;base64,' + png.toString('base64');
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAgAAAwACAAD/4gIoSUNDX1BST0ZJTEUAAQEAAAIYYXBwbAQAAABtbnRyUkdCIFhZWiAH5gABAAEAAAAAAABhY3NwQVBQTAAAAABBUFBMAAAAAAAAAAAAAAAAAAAAAAAA9tYAAQAAAADTLWFwcGwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApkZXNjAAAA/AAAADBjcHJ0AAABLAAAAFB3dHB0AAABfAAAABRyWFlaAAABkAAAABRnWFlaAAABpAAAABRiWFlaAAABuAAAABRyVFJDAAABzAAAACBjaGFkAAAB7AAAACxiVFJDAAABzAAAACBnVFJDAAABzAAAACBtbHVjAAAAAAAAAAEAAAAMZW5VUwAAABQAAAAcAEQAaQBzAHAAbABhAHkAIABQADNtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADQAAAAcAEMAbwBwAHkAcgBpAGcAaAB0ACAAQQBwAHAAbABlACAASQBuAGMALgAsACAAMgAwADIAMlhZWiAAAAAAAAD21QABAAAAANMsWFlaIAAAAAAAAIPfAAA9v////7tYWVogAAAAAAAASr8AALE3AAAKuVhZWiAAAAAAAAAoOAAAEQsAAMi5cGFyYQAAAAAAAwAAAAJmZgAA8qcAAA1ZAAAT0AAACltzZjMyAAAAAAABDEIAAAXe///zJgAAB5MAAP2Q///7ov///aMAAAPcAADAbv/+ABBMYXZjNjIuMjguMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAEAQEBAAAAAAAAAAAAAAAAAAAABBABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIAAEAAQMBIgACEQADEQD/2gAMAwEAAhEDEQA/ALgEY//Z', 'base64');
const webp = Buffer.from('UklGRioAAABXRUJQVlA4IB4AAAAwAQCdASoBAAEAAgA0JQAAbgAA/tju/8GyRTXYAAA=', 'base64');
const grace = 24 * 60 * 60 * 1000;
let app;
let base;
let database;
async function listen() {
  app = createApplication({ databasePath, normalizeProject, secureCookies: false });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
}
async function close() {
  if (!app) return;
  await new Promise((resolve) => app.server.close(resolve));
  app.close();
  app = undefined;
}
function request(path, { method = 'GET', cookie, origin = base, account, body, type, duplex } = {}) {
  return fetch(base + '/api' + path, { method, body, duplex,
    headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(type && { 'Content-Type': type }),
      ...(account && { 'X-OpenCLO-Account': account }) } });
}
function post(path, data, cookie) {
  return request(path, { method: 'POST', cookie, type: 'application/json', body: JSON.stringify(data) });
}
async function register(name) {
  const result = await post('/auth/register', { name, email: name + '@example.test', password: 'test-artwork-phrase-123' });
  assert.equal(result.status, 201);
  const { user } = await result.json();
  return { id: user.id, cookie: result.headers.get('set-cookie').split(';')[0] };
}
function upload(body, cookie, options = {}) {
  return request('/assets', { method: 'POST', cookie, body, type: 'application/octet-stream', ...options });
}
async function uploaded(body, cookie, mime, options) {
  const response = await upload(body, cookie, options);
  assert.equal(response.status, 201, await response.clone().text());
  const asset = await response.json();
  assert.deepEqual({ ...asset, id: typeof asset.id }, { id: 'string', mime, width: 1, height: 1, bytes: body.length });
  return asset;
}
function getAsset(id, cookie, method) {
  return request('/assets/' + id, { method, cookie });
}
function save(project, cookie) {
  return post('/projects/batch', { upserts: [{ project, version: 0 }], deletes: [] }, cookie);
}
async function deleteProject(id, cookie) {
  assert.equal((await post('/projects/batch', { upserts: [], deletes: [{ id, version: 1 }] }, cookie)).status, 200);
}
async function reopen(id, cookie) {
  const result = await request('/projects/' + id, { cookie });
  assert.equal(result.status, 200);
  return (await result.json()).project;
}

try {
  await listen();
  const alice = await register('alice');
  const bob = await register('bob');
  assert.equal((await upload(png)).status, 401);
  assert.equal((await upload(png, alice.cookie, { origin: 'https://other.example.test' })).status, 403);
  assert.equal((await upload(png, alice.cookie, { account: bob.id })).status, 409);
  for (const source of ['not a picture', '<html>not a picture</html>', '<svg xmlns="http://www.w3.org/2000/svg"/>']) {
    assert.equal((await upload(Buffer.from(source), alice.cookie, { type: 'image/png' })).status, 415);
  }
  assert.equal((await upload(Buffer.alloc(MAX_ASSET_BYTES + 1), alice.cookie)).status, 413);
  async function* oversizedStream() {
    const chunk = Buffer.alloc(1024 ** 2);
    for (let i = 0; i <= MAX_ASSET_BYTES / chunk.length; i++) yield chunk;
  }
  assert.equal((await upload(oversizedStream(), alice.cookie, { duplex: 'half' })).status, 413);
  const tooManyPixels = Buffer.from(png);
  tooManyPixels.writeUInt32BE(8001, 16);
  tooManyPixels.writeUInt32BE(8000, 20);
  assert.equal((await upload(tooManyPixels, alice.cookie)).status, 422);

  const image = await uploaded(png, alice.cookie, 'image/png', { type: 'image/jpeg' });
  assert.equal((await uploaded(png, alice.cookie, 'image/png')).id, image.id);
  const sharedBlob = await uploaded(png, bob.cookie, 'image/png');
  const recent = await uploaded(jpeg, alice.cookie, 'image/jpeg');
  const old = await uploaded(webp, alice.cookie, 'image/webp');
  assert.notEqual(sharedBlob.id, image.id);
  assert.equal((await readdir(databasePath + '.assets')).length, 3, 'SHA-256 deduplicates files across accounts');
  const download = await getAsset(image.id, alice.cookie);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'image/png');
  assert.equal(download.headers.get('content-length'), String(png.length));
  assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(download.headers.get('content-security-policy'), "default-src 'none'");
  assert.equal(download.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  assert.equal(download.headers.get('vary'), 'Cookie');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
  assert.equal((await getAsset(image.id, bob.cookie)).status, 404);
  assert.equal((await getAsset(image.id, bob.cookie, 'HEAD')).status, 404);
  assert.equal((await getAsset(image.id)).status, 401);

  const project = createDefaultProject('tshirt', 'Asset check');
  project.pieces[0].graphics = [{ id: 'image', type: 'image', content: preview, assetId: image.id }];
  const layer = (design) => design.pieces[0].graphics[0];
  assert.throws(() => normalizeProject({ ...project, pieces: [{ ...project.pieces[0],
    graphics: [{ ...layer(project), assetId: '../invalid' }] }, ...project.pieces.slice(1)] }), /asset ID/);
  const legacyLayer = { ...layer(project), assetId: undefined, content: preview + 'A'.repeat(MAX_ARTWORK_PREVIEW_CHARS) };
  const withLayer = (graphic) => ({ ...project, pieces: [{ ...project.pieces[0], graphics: [graphic] }, ...project.pieces.slice(1)] });
  assert.doesNotThrow(() => normalizeProject(withLayer(legacyLayer)));
  assert.throws(() => normalizeProject(withLayer({ ...legacyLayer, assetId: image.id })), /too long/);
  assert.equal((await save(project, alice.cookie)).status, 200);
  const restored = await reopen(project.id, alice.cookie);
  assert.equal(layer(restored).assetId, image.id);
  assert.equal(layer(restored).content, preview);
  const copy = { ...restored, id: randomUUID() };
  assert.equal((await save(copy, alice.cookie)).status, 200);
  assert.equal(layer(await reopen(copy.id, alice.cookie)).assetId, image.id);
  const imported = await save(copy, bob.cookie);
  assert.equal(imported.status, 200);
  assert.equal((await imported.json()).previewOnlyArtwork, 1);
  const crossAccount = layer(await reopen(copy.id, bob.cookie));
  assert.equal(crossAccount.assetId, undefined);
  assert.equal(crossAccount.content, preview);

  database = new DatabaseSync(databasePath);
  const age = database.prepare('UPDATE artwork_assets SET created=?, last_upload=? WHERE id=?');
  const yesterday = Date.now() - grace - 1000;
  age.run(yesterday, yesterday, image.id);
  age.run(yesterday, yesterday, old.id);
  const quota = database.prepare('UPDATE artwork_assets SET bytes=? WHERE id=?');
  quota.run(1024 ** 3, recent.id);
  const anotherImage = Buffer.concat([jpeg, Buffer.from([0])]);
  const quotaResponse = await upload(anotherImage, alice.cookie);
  assert.equal(quotaResponse.status, 413);
  assert.match((await quotaResponse.json()).error.message, /storage is full/);
  quota.run(jpeg.length, recent.id);

  await deleteProject(project.id, alice.cookie);
  assert.equal((await getAsset(image.id, alice.cookie, 'HEAD')).status, 200, 'a copy keeps the original asset alive');
  assert.equal((await getAsset(recent.id, alice.cookie, 'HEAD')).status, 200, 'unreferenced artwork under 24 hours old is retained');
  assert.equal((await getAsset(old.id, alice.cookie, 'HEAD')).status, 404, 'a project delete collects old unreferenced artwork');
  await deleteProject(copy.id, alice.cookie);
  assert.equal((await getAsset(image.id, alice.cookie, 'HEAD')).status, 404);
  assert.equal((await getAsset(sharedBlob.id, bob.cookie, 'HEAD')).status, 200, 'cleaning one account preserves a shared file');

  age.run(yesterday, yesterday, recent.id);
  await close();
  await listen();
  assert.equal((await getAsset(recent.id, alice.cookie, 'HEAD')).status, 404, 'startup collects old unreferenced artwork');
  const expectedHash = createHash('sha256').update(png).digest('hex');
  assert.deepEqual(await readdir(databasePath + '.assets'), [expectedHash]);
  console.log(`assets check OK in ${Math.round(performance.now() - start)} ms: PNG/JPEG/WebP, ${MAX_ASSET_BYTES / 2 ** 20} MiB / 64 MP / 1 GiB limits, owner isolation, backups and copies, 24-hour collection`);
} finally {
  database?.close();
  await close();
  await vite.close();
  await rm(directory, { recursive: true, force: true });
}
