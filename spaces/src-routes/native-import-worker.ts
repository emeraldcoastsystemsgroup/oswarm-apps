/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Convert admitted capture bytes off the package request loop.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { convertToSplat } from './native-import-format';

if (parentPort) {
  const { bytes, extension } = workerData as {bytes: Uint8Array; extension: string};
  const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const model = convertToSplat(source, extension);
  const output = Uint8Array.from(model.buffer);
  parentPort.postMessage({bytes: output, count: model.count}, [output.buffer]);
}
