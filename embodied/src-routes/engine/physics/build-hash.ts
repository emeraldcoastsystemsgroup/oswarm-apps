
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The files whose bytes define an engine build (RUNTIME_FILES in embodied_engine_bridge.py). */
export const ENGINE_RUNTIME_FILES = ['embodied_worker.py', 'container/embodied_engine_bridge.py', 'requirements.txt', 'requirements-lock.txt', 'tasks/hover_leg.py', 'container/embodied_engine_node.py', 'container/embodied_px4_node.py', 'embodied_arm.py', 'tasks/reach_grasp.py', 'embodied_hexapod.py', 'hexapod_gaits.py', 'tasks/hexapod_walk.py', 'tasks/hexapod_certify.py', 'embodied_plant.py', 'tasks/plant_reach.py'] as const;

/** @description The build hash of the engine tree under `engineDir`, or null when the tree is not there.
 * @param engineDir - The package's `engine/` directory. @returns Hex sha256 or null. */
export function engineBuildHash(engineDir: string): string | null {
  if (!fs.existsSync(path.join(engineDir, 'embodied_worker.py'))) return null;
  const digest = createHash('sha256');
  for (const rel of ENGINE_RUNTIME_FILES) {
    const file = path.join(engineDir, rel);
    digest.update(Buffer.from(`${rel}\0`, 'utf8'));
    if (fs.existsSync(file)) digest.update(fs.readFileSync(file).toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    digest.update(Buffer.from('\0', 'utf8'));
  }
  return digest.digest('hex');
}
