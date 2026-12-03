/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Save original capture and converted viewer bytes together under the admitted Native person's package data.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { MAX_MODEL_BYTES } from './native-import-format';
import { splatBounds } from './native-splat-format';

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const MAX_CAPTURES = 20;
const ABANDONED_MS = 10 * 60 * 1000;
type Extension = '.ply' | '.splat';
type Capture = {
  id: string; title: string; sourceName: string; sourceBytes: number; extension: Extension;
  provider: 'import'; status: 'ready'; sourceKind: 'model'; gaussianCount: number; updatedAt: string;
  dimensions: ReturnType<typeof splatBounds>;
};
type CaptureInput = Pick<Capture, 'title' | 'sourceName' | 'extension'> & { bytes: Buffer };

export class CaptureError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function convert(bytes: Buffer, extension: Extension): Promise<{bytes: Buffer; count: number}> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'native-import-worker.js'), {
      workerData: {bytes, extension}, resourceLimits: {maxOldGenerationSizeMb: 96},
    });
    const timer = setTimeout(() => {
      reject(new CaptureError(422, 'This capture took too long to read.'));
      void worker.terminate();
    }, 15000);
    worker.once('message', (reply: {bytes: Uint8Array; count: number}) => {
      clearTimeout(timer);
      resolve({bytes: Buffer.from(reply.bytes.buffer, reply.bytes.byteOffset, reply.bytes.byteLength), count: reply.count});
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

async function readOrMissing<T>(read: Promise<T>): Promise<T | null> {
  try { return await read; } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function retireAbandoned(directory: string, names: string[]): Promise<void> {
  await Promise.all(names.filter(name => name.startsWith('.staging-') || name.startsWith('.deleted-')).map(async name => {
    const path = join(directory, name);
    const info = await readOrMissing(stat(path));
    if (info && Date.now() - info.mtimeMs > ABANDONED_MS) await rm(path, {recursive: true, force: true});
  }));
}

export class NativeCaptureStore {
  private readonly directory: string;

  constructor(dataRoot: string, principal: string) {
    const owner = createHash('sha256').update(principal).digest('hex');
    this.directory = join(dataRoot, 'imported-captures', owner);
  }

  async import(input: CaptureInput): Promise<Capture> {
    if (!input.bytes.length) throw new CaptureError(400, 'Choose a 3D capture file.');
    if (input.bytes.length > MAX_MODEL_BYTES) throw new CaptureError(413, 'Captures must be 8 MiB or smaller.');
    const id = randomUUID();
    const work = join(this.directory, '.staging-' + id);
    await mkdir(this.directory, {recursive: true, mode: 0o700});
    await retireAbandoned(this.directory, await readdir(this.directory));
    await mkdir(work, {mode: 0o700});
    try {
      const reserved = (await readdir(this.directory)).filter(name => ID.test(name.replace(/^\.staging-/, '')));
      if (reserved.length > MAX_CAPTURES) throw new CaptureError(429, 'Remove a saved capture before importing another.');
      const model = await convert(input.bytes, input.extension);
      const dimensions = splatBounds(model.bytes);
      if (!dimensions) throw new CaptureError(422, 'This capture has no readable geometry.');
      const record: Capture = {
        id, title: input.title, sourceName: input.sourceName, sourceBytes: input.bytes.length,
        extension: input.extension, provider: 'import', status: 'ready', sourceKind: 'model',
        gaussianCount: model.count, updatedAt: new Date().toISOString(), dimensions,
      };
      await writeFile(join(work, 'source' + input.extension), input.bytes, {mode: 0o600});
      if (input.extension === '.ply') await writeFile(join(work, 'viewer.splat'), model.bytes, {mode: 0o600});
      await writeFile(join(work, 'record.json'), JSON.stringify(record), {mode: 0o600});
      await rename(work, join(this.directory, id));
      return record;
    } finally {
      await rm(work, {recursive: true, force: true});
    }
  }

  async get(id: string): Promise<Capture | null> {
    if (!ID.test(id)) return null;
    const record = await readOrMissing(readFile(join(this.directory, id, 'record.json'), 'utf8'));
    return record ? JSON.parse(record) as Capture : null;
  }

  async list(): Promise<Capture[]> {
    const names = await readOrMissing(readdir(this.directory));
    const records = await Promise.all((names || []).filter(name => ID.test(name)).map(id => this.get(id)));
    return records.filter((record): record is Capture => record !== null)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async bytes(id: string, original: boolean): Promise<{bytes: Buffer; extension: Extension} | null> {
    const record = await this.get(id);
    if (!record) return null;
    const source = original || record.extension === '.splat';
    const name = source ? 'source' + record.extension : 'viewer.splat';
    const bytes = await readOrMissing(readFile(join(this.directory, id, name)));
    return bytes ? {bytes, extension: source ? record.extension : '.splat'} : null;
  }

  async remove(id: string): Promise<boolean> {
    if (!ID.test(id)) return false;
    const retired = join(this.directory, '.deleted-' + randomUUID());
    try { await rename(join(this.directory, id), retired); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
    await rm(retired, {recursive: true, force: true});
    return true;
  }
}
