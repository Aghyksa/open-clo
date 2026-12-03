import { createHash, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const MAX_ASSET_BYTES = 95 * 1024 * 1024;
export const ASSET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$(?!\s)/;
const MAX_PIXELS = 64_000_000;
const QUOTA_BYTES = 1024 ** 3;
const GRACE_MS = 24 * 60 * 60 * 1000;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export class AssetError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function imageDimensions(file, bytes) {
  const handle = await open(file);
  try {
    const header = Buffer.alloc(Math.min(64 * 1024, bytes));
    let offset = 0;
    let { bytesRead } = await handle.read(header, 0, header.length, offset);
    const fourCC = (start) => header.toString('latin1', start, start + 4);
    if (bytes >= 33 && header.subarray(0, 8).equals(PNG_SIGNATURE)
      && header.readUInt32BE(8) === 13 && fourCC(12) === 'IHDR') {
      return { mime: 'image/png', width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
    }
    if (bytes >= 20 && fourCC(0) === 'RIFF' && fourCC(8) === 'WEBP'
      && header.readUInt32LE(4) === bytes - 8 && header.readUInt32LE(16) <= bytes - 20) {
      const chunkBytes = header.readUInt32LE(16);
      if (fourCC(12) === 'VP8X' && chunkBytes === 10) {
        return { mime: 'image/webp', width: header.readUIntLE(24, 3) + 1, height: header.readUIntLE(27, 3) + 1 };
      }
      if (fourCC(12) === 'VP8L' && chunkBytes >= 5 && header[20] === 0x2f) {
        const bits = header.readUInt32LE(21);
        return { mime: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      if (fourCC(12) === 'VP8 ' && chunkBytes >= 10 && !(header[20] & 1) && header.readUIntLE(23, 3) === 0x2a019d) {
        return { mime: 'image/webp', width: header.readUInt16LE(26) & 0x3fff, height: header.readUInt16LE(28) & 0x3fff };
      }
    }
    if (header[0] === 0xff && header[1] === 0xd8) {
      let position = 2;
      while (position + 4 <= bytes) {
        if (position + 10 > offset + bytesRead && offset + bytesRead < bytes) {
          offset = position;
          ({ bytesRead } = await handle.read(header, 0, header.length, offset));
        }
        const index = position - offset;
        if (header[index] !== 0xff) break;
        const marker = header[index + 1];
        if (marker === 0xff) { position++; continue; }
        if (marker === 0 || marker === 0xda || marker === 0xd9) break;
        const length = header.readUInt16BE(index + 2);
        if (length < 2 || position + 2 + length > bytes) break;
        if (JPEG_FRAMES.has(marker) && length >= 11) {
          return { mime: 'image/jpeg', width: header.readUInt16BE(index + 7), height: header.readUInt16BE(index + 5) };
        }
        position += 2 + length;
      }
    }
    throw new AssetError(415, 'Choose a PNG, JPEG, or WebP image with a valid header.');
  } finally { await handle.close(); }
}

export function createArtworkAssets(db, databasePath) {
  const temporary = databasePath === ':memory:';
  const directory = temporary ? mkdtempSync(join(tmpdir(), 'openclo-assets-')) : resolve(databasePath + '.assets');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  db.exec(`CREATE TABLE IF NOT EXISTS artwork_assets (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sha256 TEXT NOT NULL, mime TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
    bytes INTEGER NOT NULL, created INTEGER NOT NULL, last_upload INTEGER NOT NULL, UNIQUE(owner, sha256)
  );
  CREATE INDEX IF NOT EXISTS artwork_assets_sha ON artwork_assets(sha256);
  CREATE INDEX IF NOT EXISTS artwork_assets_gc ON artwork_assets(owner, last_upload);
  CREATE INDEX IF NOT EXISTS artwork_assets_age ON artwork_assets(last_upload, owner);`);
  const byHash = db.prepare('SELECT id,mime,width,height,bytes FROM artwork_assets WHERE owner=? AND sha256=?');
  const byId = db.prepare('SELECT sha256,mime,bytes FROM artwork_assets WHERE owner=? AND id=?');
  const unusedHashes = db.prepare(`SELECT DISTINCT j.value AS sha256 FROM json_each(?) j
    WHERE NOT EXISTS (SELECT 1 FROM artwork_assets WHERE sha256=j.value)`);
  const usage = db.prepare('SELECT COALESCE(SUM(bytes),0) AS bytes FROM artwork_assets WHERE owner=?');
  const touch = db.prepare('UPDATE artwork_assets SET last_upload=? WHERE id=?');
  const insert = db.prepare('INSERT INTO artwork_assets VALUES(?,?,?,?,?,?,?,?,?)');
  const oldOwners = db.prepare('SELECT DISTINCT owner FROM artwork_assets WHERE last_upload<?');
  const ownerHashes = db.prepare('SELECT sha256 FROM artwork_assets WHERE owner=?');
  const available = db.prepare("SELECT id FROM artwork_assets WHERE owner=? AND id IN (SELECT value FROM json_each(?))");
  const unreferenced = db.prepare(`WITH retained AS MATERIALIZED (
    SELECT DISTINCT json_extract(g.value,'$.assetId') AS id
    FROM projects p, json_each(p.data,'$.pieces') piece, json_each(piece.value,'$.graphics') g
    WHERE p.user_id=? AND json_extract(g.value,'$.assetId') IS NOT NULL
  ) DELETE FROM artwork_assets WHERE owner=? AND last_upload<?
  AND id NOT IN (SELECT id FROM retained) RETURNING sha256`);
  const filePath = (sha) => join(directory, sha);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function removeUnusedFiles(hashes) {
    transaction(() => {
      for (const { sha256 } of unusedHashes.all(JSON.stringify(hashes))) {
        try { rmSync(filePath(sha256), { force: true }); }
        catch (error) { console.error('Could not remove artwork file:', error.code); }
      }
    });
  }
  function collect(owner, cutoff = Date.now() - GRACE_MS) {
    const removed = transaction(() => unreferenced.all(owner, owner, cutoff));
    if (removed.length) removeUnusedFiles(removed.map(({ sha256 }) => sha256));
  }
  const cutoff = Date.now() - GRACE_MS;
  for (const { owner } of oldOwners.all(cutoff)) collect(owner, cutoff);
  // ponytail: recover interrupted writes on startup; committed uploads and project deletes clean up inline.
  const oldFiles = readdirSync(directory).filter((name) => /^(?:[0-9a-f]{64}|upload-[0-9a-f-]{36})$/.test(name)
    && statSync(filePath(name), { throwIfNoEntry: false })?.mtimeMs < cutoff);
  if (oldFiles.length) removeUnusedFiles(oldFiles);

  return {
    get(owner, id) {
      const asset = byId.get(owner, id);
      return asset && { ...asset, file: filePath(asset.sha256) };
    },
    restrictProjects(owner, projects) {
      const graphics = [];
      for (const { project } of projects) {
        for (const piece of project.pieces) {
          for (const graphic of piece.graphics ?? []) {
            if (graphic.assetId) graphics.push(graphic);
          }
        }
      }
      if (graphics.length === 0) return 0;
      const ids = new Set(graphics.map((graphic) => graphic.assetId));
      const owned = new Set(available.all(owner, JSON.stringify([...ids])).map(({ id }) => id));
      let missing = 0;
      for (const graphic of graphics) {
        if (owned.has(graphic.assetId)) continue;
        delete graphic.assetId;
        missing++;
      }
      return missing;
    },
    async upload(request, owner, assertSession) {
      const tooLarge = () => new AssetError(413, `Artwork uploads must be ${MAX_ASSET_BYTES / 2 ** 20} MB or smaller.`);
      if (Number(request.headers['content-length']) > MAX_ASSET_BYTES) throw tooLarge();
      const staged = filePath('upload-' + randomUUID());
      const hash = createHash('sha256');
      let bytes = 0;
      try {
        const file = await open(staged, 'wx', 0o600);
        try {
          for await (const chunk of request.iterator({ destroyOnReturn: false })) {
            bytes += chunk.length;
            if (bytes > MAX_ASSET_BYTES) throw tooLarge();
            hash.update(chunk);
            await file.writeFile(chunk);
          }
        } finally { await file.close(); }
        const image = await imageDimensions(staged, bytes);
        if (!image.width || !image.height) throw new AssetError(422, 'This image has invalid dimensions.');
        if (image.width * image.height > MAX_PIXELS) throw new AssetError(422, 'Artwork must be 64 megapixels or smaller.');
        const sha256 = hash.digest('hex');
        assertSession();
        return transaction(() => {
          const duplicate = byHash.get(owner, sha256);
          if (!duplicate && usage.get(owner).bytes + bytes > QUOTA_BYTES) throw new AssetError(413, 'Your artwork storage is full (1 GB). Remove unused designs before uploading more.');
          try { linkSync(staged, filePath(sha256)); }
          catch (error) { if (error.code !== 'EEXIST') throw error; }
          const now = Date.now();
          if (duplicate) { touch.run(now, duplicate.id); return duplicate; }
          const id = randomUUID();
          insert.run(id, owner, sha256, image.mime, image.width, image.height, bytes, now, now);
          return { id, ...image, bytes };
        });
      } catch (error) {
        request.resume();
        throw error;
      } finally {
        await rm(staged, { force: true });
      }
    },
    collect,
    deleteAccount(owner, deleteUser) {
      const hashes = transaction(() => {
        const hashes = ownerHashes.all(owner);
        deleteUser(owner);
        return hashes;
      });
      if (hashes.length) removeUnusedFiles(hashes.map(({ sha256 }) => sha256));
    },
    close() { if (temporary) rmSync(directory, { recursive: true, force: true }); },
  };
}
