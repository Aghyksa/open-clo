import type { GraphicLayer } from '../types/cad';

export interface AssetResolveOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface ResolvedGraphicDataUrls {
  dataUrlsByAssetId: Map<string, string>;
  previewResolutionNames: string[];
}

export interface LoadedExportImages {
  getImage: (graphic: GraphicLayer) => CanvasImageSource | undefined;
  previewResolutionNames: string[];
  close: () => void;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function sniffImageMime(bytes: Uint8Array, headerType?: string | null): string {
  const clean = headerType?.split(';')[0].trim().toLowerCase();
  if (clean && clean.startsWith('image/')) return clean;
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  return 'image/png';
}

function bytesToBase64(bytes: Uint8Array): string {
  const g = globalThis as { Buffer?: { from: (data: Uint8Array) => { toString: (enc: string) => string } } };
  if (g.Buffer) {
    return g.Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let binary = '';
    for (let j = 0; j < sub.length; j++) {
      binary += String.fromCharCode(sub[j]);
    }
    parts.push(binary);
  }
  return btoa(parts.join(''));
}

function artworkLabel(g: GraphicLayer): string {
  return g.name?.trim() || 'Untitled artwork';
}

export function getInlinePreviewArtworkNames(graphics: Iterable<GraphicLayer>): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const g of graphics) {
    if (g.type !== 'image' || !g.content || g.assetId) continue;
    const label = artworkLabel(g);
    if (!seen.has(label)) {
      seen.add(label);
      names.push(label);
    }
  }
  return names;
}

export async function resolveGraphicAssetDataUrls(
  graphics: Iterable<GraphicLayer>,
  options: AssetResolveOptions = {}
): Promise<ResolvedGraphicDataUrls> {
  const list = Array.from(graphics).filter((g) => g.type === 'image' && Boolean(g.content));
  const dataUrlsByAssetId = new Map<string, string>();
  const assetIds = new Set<string>();
  for (const g of list) {
    if (g.assetId) assetIds.add(g.assetId);
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (assetIds.size > 0 && typeof fetchFn === 'function') {
    await Promise.all(
      [...assetIds].map(async (assetId) => {
        if (options.signal?.aborted) return;
        try {
          const response = await fetchFn('/api/assets/' + encodeURIComponent(assetId), {
            credentials: 'same-origin',
            signal: options.signal,
          });
          if (!response.ok) return;
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (!bytes.byteLength) return;
          const mime = sniffImageMime(bytes, response.headers.get('content-type'));
          dataUrlsByAssetId.set(assetId, `data:${mime};base64,${bytesToBase64(bytes)}`);
        } catch (error) {
          if (isAbortError(error)) throw error;
        }
      })
    );
  }

  const seenFallback = new Set<string>();
  const previewResolutionNames: string[] = [];
  for (const g of list) {
    const resolved = g.assetId ? dataUrlsByAssetId.get(g.assetId) : undefined;
    if (!resolved) {
      const label = artworkLabel(g);
      if (!seenFallback.has(label)) {
        seenFallback.add(label);
        previewResolutionNames.push(label);
      }
    }
  }

  return { dataUrlsByAssetId, previewResolutionNames };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadExportImageBitmaps(
  graphics: Iterable<GraphicLayer>,
  options: AssetResolveOptions = {}
): Promise<LoadedExportImages> {
  const list = Array.from(graphics).filter((g) => g.type === 'image' && Boolean(g.content));
  const byAssetId = new Map<string, ImageBitmap>();
  const byContentUrl = new Map<string, HTMLImageElement>();
  const bitmapsToClose: ImageBitmap[] = [];

  const close = () => {
    for (const bmp of bitmapsToClose) {
      try {
        bmp.close();
      } catch {
        // ignore double-close
      }
    }
    bitmapsToClose.length = 0;
    byAssetId.clear();
    byContentUrl.clear();
  };

  try {
    const assetIds = new Set<string>();
    for (const g of list) {
      if (g.assetId) assetIds.add(g.assetId);
    }

    const fetchFn = options.fetchImpl ?? globalThis.fetch;
    if (assetIds.size > 0 && typeof fetchFn === 'function' && typeof createImageBitmap === 'function') {
      await Promise.all(
        [...assetIds].map(async (assetId) => {
          if (options.signal?.aborted) return;
          try {
            const response = await fetchFn('/api/assets/' + encodeURIComponent(assetId), {
              credentials: 'same-origin',
              signal: options.signal,
            });
            if (!response.ok) return;
            const blob = await response.blob();
            if (options.signal?.aborted) return;
            const bitmap = await createImageBitmap(blob);
            if (options.signal?.aborted) {
              bitmap.close();
              return;
            }
            byAssetId.set(assetId, bitmap);
            bitmapsToClose.push(bitmap);
          } catch (error) {
            if (isAbortError(error)) throw error;
          }
        })
      );
    }

    if (options.signal?.aborted) {
      const err = new Error('PNG export cancelled.');
      err.name = 'AbortError';
      throw err;
    }

    const fallbackUrls = new Set<string>();
    const seenFallback = new Set<string>();
    const previewResolutionNames: string[] = [];

    for (const g of list) {
      if (g.assetId && byAssetId.has(g.assetId)) continue;
      fallbackUrls.add(g.content);
      const label = artworkLabel(g);
      if (!seenFallback.has(label)) {
        seenFallback.add(label);
        previewResolutionNames.push(label);
      }
    }

    if (fallbackUrls.size > 0) {
      await Promise.all(
        [...fallbackUrls].map(async (url) => {
          const img = await loadHtmlImage(url);
          if (img) byContentUrl.set(url, img);
        })
      );
    }

    return {
      getImage: (g) => {
        if (g.assetId) {
          const bmp = byAssetId.get(g.assetId);
          if (bmp) return bmp;
        }
        return byContentUrl.get(g.content);
      },
      previewResolutionNames,
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
