import { parentPort } from 'node:worker_threads';
import { convertCdrToSvg } from './cdrImport.mjs';

parentPort.once('message', (message) => {
  try {
    if (message?.type !== 'cdr-convert' || !(message.source instanceof ArrayBuffer)) throw new Error('The pattern conversion request is invalid.');
    parentPort.postMessage({ type: 'cdr-result', result: convertCdrToSvg(Buffer.from(message.source)) });
  } catch (error) {
    parentPort.postMessage({ type: 'cdr-error', error: error instanceof Error ? error.message : 'Unable to read this CorelDRAW file.' });
  }
  parentPort.close();
});
