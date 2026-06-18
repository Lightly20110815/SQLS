// Workspace data model (DOM-free). A workspace is a list of "scripts"; each
// script is a vertical stack of blocks positioned freely on the canvas.
// script = { id, x, y, blocks: Block[] }
// block  = { id, type, fields }

import { BLOCKS, uid, isHead } from './blockdefs.js';

export function createBlock(type) {
  const def = BLOCKS[type];
  if (!def) throw new Error(`unknown block type: ${type}`);
  return { id: uid(), type, fields: def.make() };
}

export function createWorkspace() {
  return { scripts: [] };
}

export function addScript(ws, block, x = 48, y = 48) {
  const script = { id: uid('s'), x, y, blocks: [block] };
  ws.scripts.push(script);
  return script;
}

export function findScript(ws, scriptId) {
  return ws.scripts.find((s) => s.id === scriptId) || null;
}

export function blockIndex(script, blockId) {
  return script.blocks.findIndex((b) => b.id === blockId);
}

// Detach a block and everything below it from its script, returning the
// removed sub-stack. Empty scripts are pruned.
export function detachFrom(ws, scriptId, blockId) {
  const script = findScript(ws, scriptId);
  if (!script) return [];
  const idx = blockIndex(script, blockId);
  if (idx < 0) return [];
  const removed = script.blocks.splice(idx);
  if (script.blocks.length === 0) {
    ws.scripts = ws.scripts.filter((s) => s.id !== scriptId);
  }
  return removed;
}

// Insert a sub-stack into a script immediately after the given block.
export function insertAfter(ws, scriptId, afterBlockId, stack) {
  const script = findScript(ws, scriptId);
  if (!script) return;
  const idx = blockIndex(script, afterBlockId);
  script.blocks.splice(idx + 1, 0, ...stack);
}

// Remove a whole script (e.g. dropped on the trash).
export function removeScript(ws, scriptId) {
  ws.scripts = ws.scripts.filter((s) => s.id !== scriptId);
}

// A script is "runnable" if it begins with a statement head.
export function isRunnable(script) {
  return script.blocks.length > 0 && isHead(script.blocks[0].type);
}
