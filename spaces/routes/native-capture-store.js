"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeCaptureStore = exports.CaptureError = void 0;
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Save original capture and converted viewer bytes together under the admitted Native person's package data.
 */
const node_crypto_1 = require("node:crypto");
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const node_worker_threads_1 = require("node:worker_threads");
const native_import_format_1 = require("./native-import-format");
const native_splat_format_1 = require("./native-splat-format");
const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MAX_CAPTURES = 20;
const ABANDONED_MS = 10 * 60 * 1000;
class CaptureError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
exports.CaptureError = CaptureError;
function convert(bytes, extension) {
    return new Promise((resolve, reject) => {
        const worker = new node_worker_threads_1.Worker((0, node_path_1.join)(__dirname, 'native-import-worker.js'), {
            workerData: { bytes, extension }, resourceLimits: { maxOldGenerationSizeMb: 96 },
        });
        const timer = setTimeout(() => {
            reject(new CaptureError(422, 'This capture took too long to read.'));
            void worker.terminate();
        }, 15000);
        worker.once('message', (reply) => {
            clearTimeout(timer);
            resolve({ bytes: Buffer.from(reply.bytes.buffer, reply.bytes.byteOffset, reply.bytes.byteLength), count: reply.count });
        });
        worker.once('error', () => {
            clearTimeout(timer);
            reject(new CaptureError(422, 'Spaces could not read this capture. Choose a valid PLY or SPLAT model.'));
        });
        worker.once('exit', () => {
            clearTimeout(timer);
            reject(new CaptureError(422, 'Spaces could not finish reading this capture.'));
        });
    });
}
async function readOrMissing(read) {
    try {
        return await read;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return null;
        throw error;
    }
}
async function retireAbandoned(directory, names) {
    await Promise.all(names.filter(name => name.startsWith('.staging-') || name.startsWith('.deleted-')).map(async (name) => {
        const path = (0, node_path_1.join)(directory, name);
        const info = await readOrMissing((0, promises_1.stat)(path));
        if (info && Date.now() - info.mtimeMs > ABANDONED_MS)
            await (0, promises_1.rm)(path, { recursive: true, force: true });
    }));
}
class NativeCaptureStore {
    directory;
    constructor(dataRoot, principal) {
        const owner = (0, node_crypto_1.createHash)('sha256').update(principal).digest('hex');
        this.directory = (0, node_path_1.join)(dataRoot, 'imported-captures', owner);
    }
    async import(input) {
        if (!input.bytes.length)
            throw new CaptureError(400, 'Choose a 3D capture file.');
        if (input.bytes.length > native_import_format_1.MAX_MODEL_BYTES)
            throw new CaptureError(413, 'Captures must be 8 MiB or smaller.');
        const id = (0, node_crypto_1.randomUUID)();
        const work = (0, node_path_1.join)(this.directory, '.staging-' + id);
        await (0, promises_1.mkdir)(this.directory, { recursive: true, mode: 0o700 });
        await retireAbandoned(this.directory, await (0, promises_1.readdir)(this.directory));
        await (0, promises_1.mkdir)(work, { mode: 0o700 });
        try {
            const reserved = (await (0, promises_1.readdir)(this.directory)).filter(name => ID.test(name.replace(/^\.staging-/, '')));
            if (reserved.length > MAX_CAPTURES)
                throw new CaptureError(429, 'Remove a saved capture before importing another.');
            const model = await convert(input.bytes, input.extension);
            const dimensions = (0, native_splat_format_1.splatBounds)(model.bytes);
            if (!dimensions)
                throw new CaptureError(422, 'This capture has no readable geometry.');
            const record = {
                id, title: input.title, sourceName: input.sourceName, sourceBytes: input.bytes.length,
                extension: input.extension, provider: 'import', status: 'ready', sourceKind: 'model',
                gaussianCount: model.count, updatedAt: new Date().toISOString(), dimensions,
            };
            await (0, promises_1.writeFile)((0, node_path_1.join)(work, 'source' + input.extension), input.bytes, { mode: 0o600 });
            if (input.extension === '.ply')
                await (0, promises_1.writeFile)((0, node_path_1.join)(work, 'viewer.splat'), model.bytes, { mode: 0o600 });
            await (0, promises_1.writeFile)((0, node_path_1.join)(work, 'record.json'), JSON.stringify(record), { mode: 0o600 });
            await (0, promises_1.rename)(work, (0, node_path_1.join)(this.directory, id));
            return record;
        }
        finally {
            await (0, promises_1.rm)(work, { recursive: true, force: true });
        }
    }
    async get(id) {
        if (!ID.test(id))
            return null;
        const record = await readOrMissing((0, promises_1.readFile)((0, node_path_1.join)(this.directory, id, 'record.json'), 'utf8'));
        return record ? JSON.parse(record) : null;
    }
    async list() {
        const names = await readOrMissing((0, promises_1.readdir)(this.directory));
        const records = await Promise.all((names || []).filter(name => ID.test(name)).map(id => this.get(id)));
        return records.filter((record) => record !== null)
            .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    }
    async bytes(id, original) {
        const record = await this.get(id);
        if (!record)
            return null;
        const source = original || record.extension === '.splat';
        const name = source ? 'source' + record.extension : 'viewer.splat';
        const bytes = await readOrMissing((0, promises_1.readFile)((0, node_path_1.join)(this.directory, id, name)));
        return bytes ? { bytes, extension: source ? record.extension : '.splat' } : null;
    }
    async remove(id) {
        if (!ID.test(id))
            return false;
        const retired = (0, node_path_1.join)(this.directory, '.deleted-' + (0, node_crypto_1.randomUUID)());
        try {
            await (0, promises_1.rename)((0, node_path_1.join)(this.directory, id), retired);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return false;
            throw error;
        }
        await (0, promises_1.rm)(retired, { recursive: true, force: true });
        return true;
    }
}
exports.NativeCaptureStore = NativeCaptureStore;
