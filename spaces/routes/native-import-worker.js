"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Convert admitted capture bytes off the package request loop.
 */
const node_worker_threads_1 = require("node:worker_threads");
const native_import_format_1 = require("./native-import-format");
if (node_worker_threads_1.parentPort) {
    const { bytes, extension } = node_worker_threads_1.workerData;
    const source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const model = (0, native_import_format_1.convertToSplat)(source, extension);
    const output = Uint8Array.from(model.buffer);
    node_worker_threads_1.parentPort.postMessage({ bytes: output, count: model.count }, [output.buffer]);
}
