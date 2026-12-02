const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const len = data.byteLength;
  const chunk = new Uint8Array(new ArrayBuffer(12 + len));
  const view = new DataView(chunk.buffer);
  view.setUint32(0, len, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  view.setUint32(8 + len, crc32(chunk.subarray(4, 8 + len)), false);
  return chunk;
}

function createAbortError(): Error {
  const err = new Error('PNG export cancelled.');
  err.name = 'AbortError';
  return err;
}

export type PngColorType = 'rgb' | 'rgba';

export interface StreamingPngOptions {
  width: number;
  height: number;
  dpi: number;
  colorType?: PngColorType;
  signal?: AbortSignal;
}

export interface StreamingPngResult {
  chunks: Uint8Array<ArrayBuffer>[];
  byteLength: number;
}

export class StreamingPngEncoder {
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
  readonly colorType: PngColorType;
  private readonly bpp: number;
  private readonly rowBytes: number;
  private readonly scanlineBytes: number;
  private readonly rowsPerWrite: number;
  private readonly signal?: AbortSignal;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly parts: Uint8Array<ArrayBuffer>[] = [];
  private readonly drainPromise: Promise<void>;
  private byteLength = 0;
  private rowsWritten = 0;
  private closed = false;
  private prevRow: Uint8Array;
  private currRow: Uint8Array;
  private bufUp: Uint8Array;
  private bufSub: Uint8Array;

  constructor(options: StreamingPngOptions) {
    if (!Number.isInteger(options.width) || options.width < 1) {
      throw new Error('PNG width must be a positive integer.');
    }
    if (!Number.isInteger(options.height) || options.height < 1) {
      throw new Error('PNG height must be a positive integer.');
    }
    if (typeof CompressionStream === 'undefined') {
      throw new Error('CompressionStream is not available in this browser.');
    }

    this.width = options.width;
    this.height = options.height;
    this.dpi = options.dpi;
    this.colorType = options.colorType ?? 'rgb';
    this.bpp = this.colorType === 'rgb' ? 3 : 4;
    this.rowBytes = this.width * this.bpp;
    this.scanlineBytes = this.rowBytes + 1;
    this.rowsPerWrite = Math.max(1, Math.floor(262_144 / this.scanlineBytes));
    this.signal = options.signal;

    this.prevRow = new Uint8Array(this.rowBytes);
    this.currRow = new Uint8Array(this.rowBytes);
    this.bufUp = new Uint8Array(this.rowBytes);
    this.bufSub = new Uint8Array(this.rowBytes);

    this.pushPart(new Uint8Array(PNG_SIGNATURE));
    this.pushPart(this.buildIhdr());
    this.pushPart(this.buildPhys());

    const stream = new CompressionStream('deflate');
    this.writer = stream.writable.getWriter();
    this.reader = stream.readable.getReader();
    this.drainPromise = this.drain();
  }

  private pushPart(part: Uint8Array<ArrayBuffer>) {
    this.parts.push(part);
    this.byteLength += part.byteLength;
  }

  private buildIhdr(): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(13);
    const view = new DataView(data.buffer);
    view.setUint32(0, this.width, false);
    view.setUint32(4, this.height, false);
    data[8] = 8;
    data[9] = this.colorType === 'rgb' ? 2 : 6;
    data[10] = 0;
    data[11] = 0;
    data[12] = 0;
    return makeChunk('IHDR', data);
  }

  private buildPhys(): Uint8Array<ArrayBuffer> {
    const ppm = Math.max(1, Math.round(this.dpi / 0.0254));
    const data = new Uint8Array(9);
    const view = new DataView(data.buffer);
    view.setUint32(0, ppm, false);
    view.setUint32(4, ppm, false);
    data[8] = 1;
    return makeChunk('pHYs', data);
  }

  private async drain(): Promise<void> {
    while (true) {
      const { value, done } = await this.reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        this.pushPart(makeChunk('IDAT', value));
      }
    }
  }

  private filterRow(rgba: Uint8Array | Uint8ClampedArray, rowInStrip: number, out: Uint8Array, outOffset: number) {
    const srcStart = rowInStrip * this.width * 4;
    const curr = this.currRow;
    const prev = this.prevRow;
    const rowBytes = this.rowBytes;
    const bpp = this.bpp;

    if (bpp === 4) {
      curr.set(rgba.subarray(srcStart, srcStart + rowBytes));
    } else {
      for (let x = 0, s = srcStart, d = 0; x < this.width; x++, s += 4, d += 3) {
        curr[d] = rgba[s];
        curr[d + 1] = rgba[s + 1];
        curr[d + 2] = rgba[s + 2];
      }
    }

    let bestType = 0;
    let bestSum = Infinity;
    let bestBuf: Uint8Array = curr;

    if (this.rowsWritten > 0) {
      const bufUp = this.bufUp;
      let upSum = 0;
      for (let i = 0; i < rowBytes; i++) {
        const v = (curr[i] - prev[i]) & 0xff;
        bufUp[i] = v;
        upSum += v > 127 ? 256 - v : v;
      }
      bestType = 2;
      bestSum = upSum;
      bestBuf = bufUp;
    }

    if (bestSum > 0) {
      const bufSub = this.bufSub;
      let subSum = 0;
      for (let i = 0; i < bpp; i++) {
        const v = curr[i];
        bufSub[i] = v;
        subSum += v > 127 ? 256 - v : v;
      }
      if (subSum < bestSum) {
        for (let i = bpp; i < rowBytes; i++) {
          const v = (curr[i] - curr[i - bpp]) & 0xff;
          bufSub[i] = v;
          subSum += v > 127 ? 256 - v : v;
          if (subSum >= bestSum) break;
        }
      }
      if (subSum < bestSum) {
        bestType = 1;
        bestSum = subSum;
        bestBuf = bufSub;
      }
    }

    if (bestSum > 0) {
      let noneSum = 0;
      for (let i = 0; i < rowBytes; i++) {
        const v = curr[i];
        noneSum += v > 127 ? 256 - v : v;
        if (noneSum >= bestSum) break;
      }
      if (noneSum < bestSum) {
        bestType = 0;
        bestBuf = curr;
      }
    }

    out[outOffset] = bestType;
    out.set(bestBuf, outOffset + 1);

    this.prevRow = curr;
    this.currRow = prev;
    this.rowsWritten++;
  }

  async writeStrip(rgba: Uint8Array | Uint8ClampedArray, stripHeight: number): Promise<void> {
    if (this.closed) throw new Error('PNG encoder is already closed.');
    if (stripHeight <= 0) return;
    if (this.rowsWritten + stripHeight > this.height) {
      throw new Error('Too many rows written to PNG encoder.');
    }
    const expectedBytes = this.width * stripHeight * 4;
    if (rgba.byteLength < expectedBytes) {
      throw new Error('RGBA buffer is smaller than strip dimensions.');
    }

    let row = 0;
    while (row < stripHeight) {
      if (this.signal?.aborted) {
        await this.abort();
        throw createAbortError();
      }
      const batchRows = Math.min(this.rowsPerWrite, stripHeight - row);
      const batch = new Uint8Array(new ArrayBuffer(batchRows * this.scanlineBytes));
      for (let i = 0; i < batchRows; i++) {
        this.filterRow(rgba, row + i, batch, i * this.scanlineBytes);
      }
      await this.writer.write(batch);
      row += batchRows;
    }
  }

  async finish(): Promise<StreamingPngResult> {
    if (this.closed) throw new Error('PNG encoder is already closed.');
    if (this.signal?.aborted) {
      await this.abort();
      throw createAbortError();
    }
    if (this.rowsWritten !== this.height) {
      await this.abort();
      throw new Error(`Expected ${this.height} rows, received ${this.rowsWritten}.`);
    }
    this.closed = true;
    await this.writer.close();
    await this.drainPromise;
    this.pushPart(makeChunk('IEND', new Uint8Array(0)));
    return { chunks: this.parts, byteLength: this.byteLength };
  }

  async abort(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.writer.abort(createAbortError()).catch(() => {});
    await this.reader.cancel().catch(() => {});
    await this.drainPromise.catch(() => {});
  }
}

export async function encodePngStrips(
  options: StreamingPngOptions & {
    stripHeight: number;
    renderStrip: (yStart: number, stripHeight: number, stripIndex: number, stripCount: number) => Promise<Uint8Array | Uint8ClampedArray> | Uint8Array | Uint8ClampedArray;
    onProgress?: (stripIndex: number, stripCount: number) => void;
    yieldBetweenStrips?: () => Promise<void>;
  }
): Promise<StreamingPngResult> {
  const encoder = new StreamingPngEncoder(options);
  const stripHeight = Math.max(1, Math.min(options.height, options.stripHeight));
  const stripCount = Math.ceil(options.height / stripHeight);

  try {
    for (let i = 0; i < stripCount; i++) {
      if (options.signal?.aborted) {
        await encoder.abort();
        throw createAbortError();
      }
      const yStart = i * stripHeight;
      const h = Math.min(stripHeight, options.height - yStart);
      const rgba = await options.renderStrip(yStart, h, i, stripCount);
      await encoder.writeStrip(rgba, h);
      options.onProgress?.(i + 1, stripCount);
      if (i + 1 < stripCount && options.yieldBetweenStrips) {
        await options.yieldBetweenStrips();
      }
    }
    return await encoder.finish();
  } catch (error) {
    await encoder.abort();
    throw error;
  }
}
