// @ts-check
import { PROFILES } from './profiles.js';

/** @typedef {import('./types').ReadCommand} ReadCommand */
/** @typedef {import('./types').VersionId} VersionId */
/** @typedef {import('./nbt.js').StructureBlock} StructureBlock */

/**
 * Turns what the Command Reader found into script lines.
 *
 * A command that only has to run once, in order (a minecart command, or an always-active impulse block) becomes the
 * plain command, which is what the one-command machine runs. A chain block, a repeating block, or an impulse block that
 * is not always active has to stay a block, so it becomes a `setblock` line that places it. Those blocks are laid out
 * from a start position, as a straight column, a square, or a cube, with each block facing the next.
 */

/** @typedef {'straight' | 'square' | 'cube'} ChainLayout */

/** @type {readonly { id: ChainLayout, label: string }[]} */
export const LAYOUTS = [
  { id: 'straight', label: 'Straight columns' },
  { id: 'square', label: 'Square (snaking rows)' },
  { id: 'cube', label: 'Cube (snaking layers)' },
];

/** Starts one block beside the machine, below it, clear of the cleanup column. */
export const DEFAULT_START = '~ ~-2 ~1';
export const STACK_HEIGHT_MAX = 512;
export const COLUMN_SPACING_MAX = 128;

const COORDINATE = /^(?:~(?:-?\d+)?|-?\d+)$/;

/**
 * @typedef {object} LayoutOptions
 * @property {VersionId} version  decides the placement syntax (1.12 uses numeric block data)
 * @property {ChainLayout} layout
 * @property {number} stackHeight  blocks in one column (straight layout)
 * @property {number} columnSpacing  blocks between columns (straight layout)
 * @property {string} start  three coordinates, such as "~ ~-2 ~1" or "20000 -64 ~"
 * @property {boolean} keepImpulse  keep always-active impulse blocks as blocks instead of plain commands
 * @property {boolean} [selfCleaning]  warn when blocks sit in the column that self-cleaning clears
 */

/**
 * @typedef {object} ImportItem
 * @property {string} text  the script line
 * @property {string} label  where it came from ("line 4", "block 1, 0, 2")
 * @property {boolean} block  true when the line places a command block (or structure block)
 */

/**
 * @typedef {object} ImportPlan
 * @property {ImportItem[]} items
 * @property {number} plain  lines that are plain commands
 * @property {number} blocks  lines that place blocks
 * @property {string[]} warnings
 */

/**
 * @param {string} text
 * @returns {[string, string, string] | null}
 */
export function parseStart(text) {
  const tokens = String(text ?? '').trim().split(/\s+/);
  if (tokens.length !== 3 || tokens.some((token) => !COORDINATE.test(token))) return null;
  return /** @type {[string, string, string]} */ (tokens);
}

/**
 * Add a whole number of blocks to a coordinate: "~" + 2 is "~2", "~-1" + 1 is "~", "10" + 2 is "12".
 * @param {string} token
 * @param {number} offset
 */
export function offsetToken(token, offset) {
  if (!offset) return token;
  if (token.startsWith('~')) {
    const total = (token.length > 1 ? Number(token.slice(1)) : 0) + offset;
    return total === 0 ? '~' : `~${total}`;
  }
  return String(Number(token) + offset);
}

/** @param {string} token the offset of a relative coordinate, or null for an absolute one */
const relativeOffset = (token) => (token.startsWith('~') ? (token.length > 1 ? Number(token.slice(1)) : 0) : null);

/**
 * Is this position in the column self-cleaning clears (the machine's own x and z, from 2 below to 1 above)?
 * @param {string} x
 * @param {string} y
 * @param {string} z
 */
export function inCleanupColumn(x, y, z) {
  const [rx, ry, rz] = [relativeOffset(x), relativeOffset(y), relativeOffset(z)];
  return rx === 0 && rz === 0 && ry !== null && ry >= -2 && ry <= 1;
}

/**
 * @param {LayoutOptions} options
 * @returns {string | null} a message, or null when the options are usable
 */
export function validateLayout(options) {
  if (!parseStart(options.start)) return 'Enter three whole-number coordinates, such as ~ ~-2 ~1 or 20000 -64 ~.';
  if (!Number.isInteger(options.stackHeight) || options.stackHeight < 1 || options.stackHeight > STACK_HEIGHT_MAX) {
    return `Blocks per column must be a whole number from 1 to ${STACK_HEIGHT_MAX}.`;
  }
  if (!Number.isInteger(options.columnSpacing) || options.columnSpacing < 1 || options.columnSpacing > COLUMN_SPACING_MAX) {
    return `Column spacing must be a whole number from 1 to ${COLUMN_SPACING_MAX}.`;
  }
  return null;
}

/**
 * Position of block `index` of `total` along a snaking path.
 * @param {number} index
 * @param {number} total
 * @param {'square' | 'cube'} layout
 */
export function pathPoint(index, total, layout) {
  if (layout === 'square') {
    const side = Math.max(1, Math.ceil(Math.sqrt(total)));
    const row = Math.floor(index / side);
    const step = index % side;
    return { x: row % 2 ? side - 1 - step : step, y: row, z: 0 };
  }
  const side = Math.max(1, Math.ceil(Math.cbrt(total)));
  const layer = Math.floor(index / (side * side));
  const within = index % (side * side);
  const row = Math.floor(within / side);
  const step = within % side;
  const globalRow = layer * side + row;
  return { x: globalRow % 2 ? side - 1 - step : step, y: layer % 2 ? side - 1 - row : row, z: layer };
}

/**
 * The direction block `index` faces so the chain runs on to the next block (the last block repeats the previous heading).
 * @param {number} index
 * @param {number} total
 * @param {ChainLayout} layout
 */
export function pathFacing(index, total, layout) {
  if (layout === 'straight' || total < 2) return 'up';
  const here = pathPoint(index, total, layout);
  const there = pathPoint(index < total - 1 ? index + 1 : index - 1, total, layout);
  const sign = index < total - 1 ? 1 : -1;
  const dx = (there.x - here.x) * sign;
  const dy = (there.y - here.y) * sign;
  const dz = (there.z - here.z) * sign;
  if (dx > 0) return 'east';
  if (dx < 0) return 'west';
  if (dy > 0) return 'up';
  if (dy < 0) return 'down';
  if (dz > 0) return 'south';
  if (dz < 0) return 'north';
  return 'up';
}

/**
 * Must this command stay a block? Chain and repeating blocks always; an impulse block unless it is always active
 * (then it runs once, like a minecart command) or `keepImpulse` is on. Minecarts and unknown carriers never.
 * @param {ReadCommand} command
 * @param {boolean} keepImpulse
 */
export function staysBlock(command, keepImpulse) {
  if (command.carrier === 'chain_command_block' || command.carrier === 'repeating_command_block') return true;
  if (command.carrier === 'command_block') return keepImpulse || command.auto !== true;
  return false;
}

/**
 * @param {ReadCommand[]} commands
 * @param {LayoutOptions} options
 * @returns {{ ok: true, plan: ImportPlan } | { ok: false, error: string }}
 */
export function planCommands(commands, options) {
  const total = commands.filter((command) => staysBlock(command, options.keepImpulse)).length;
  // Placement options only matter when something is placed; plain commands import whatever they say.
  const invalid = total > 0 ? validateLayout(options) : null;
  if (invalid) return { ok: false, error: invalid };
  const start = parseStart(options.start) ?? /** @type {[string, string, string]} */ (['~', '~', '~']);
  const placement = PROFILES[options.version].placement;

  /** @type {ImportItem[]} */
  const items = [];
  /** @type {string[]} */
  const warnings = [];
  let placed = 0;
  let crosses = false;

  for (const command of commands) {
    const label = `line ${command.line}`;
    if (!staysBlock(command, options.keepImpulse)) {
      items.push({ text: command.text, label, block: false });
      continue;
    }
    const index = placed++;
    /** @type {[number, number, number]} */
    let offset;
    if (options.layout === 'straight') {
      offset = [Math.floor(index / options.stackHeight) * options.columnSpacing, index % options.stackHeight, 0];
    } else {
      const point = pathPoint(index, total, options.layout);
      offset = [point.x, point.y, point.z];
    }
    const [x, y, z] = [offsetToken(start[0], offset[0]), offsetToken(start[1], offset[1]), offsetToken(start[2], offset[2])];
    if (inCleanupColumn(x, y, z)) crosses = true;
    const block = command.carrier === 'chain_command_block' || command.carrier === 'repeating_command_block' ? command.carrier : 'command_block';
    items.push({
      text: placement.commandBlock(`${x} ${y} ${z}`, `minecraft:${block}`, pathFacing(index, total, options.layout), command.text, command.auto === true),
      label,
      block: true,
    });
  }

  if (options.selfCleaning && crosses) {
    warnings.push('Some blocks sit in the column that Self-cleaning clears (the machine\'s own x and z, from 2 below to 1 above). Start at least one block to the side, such as ~ ~-2 ~1.');
  }
  return { ok: true, plan: { items, plain: items.length - placed, blocks: placed, warnings } };
}

// ---------- structure files ----------

const COMMAND_BLOCKS = new Set(['command_block', 'chain_command_block', 'repeating_command_block']);
const NO_BLOCK = new Set(['air', 'cave_air', 'void_air', 'structure_void']);
/** 1.12 command block data: the facing, plus 8 when conditional. */
const LEGACY_FACING = /** @type {Record<string, number>} */ ({ down: 0, up: 1, north: 2, south: 3, west: 4, east: 5 });

/**
 * One `setblock` per structure block, from the start position. Air is skipped. Always-active impulse command
 * blocks become plain commands unless `keepImpulse` is on, as with pasted text.
 * @param {StructureBlock[]} blocks
 * @param {LayoutOptions} options  only version, start, keepImpulse and selfCleaning are used
 * @returns {{ ok: true, plan: ImportPlan } | { ok: false, error: string }}
 */
export function planStructure(blocks, options) {
  const start = parseStart(options.start);
  if (!start) return { ok: false, error: 'Enter three whole-number coordinates, such as ~ ~-2 ~1 or 20000 -64 ~.' };
  const legacy = options.version === '1.12-1.12.2';

  /** @type {ImportItem[]} */
  const items = [];
  const warnings = [];
  let air = 0;
  let plain = 0;
  let droppedData = 0;
  let droppedState = 0;
  let foreignData = 0;
  let crosses = false;

  for (const block of blocks) {
    const bare = block.name.replace(/^minecraft:/, '');
    if (NO_BLOCK.has(bare)) {
      air++;
      continue;
    }
    const label = `block ${block.pos.join(', ')}`;
    const isCommandBlock = COMMAND_BLOCKS.has(bare);
    if (bare === 'command_block' && block.command !== null && block.auto === true && !options.keepImpulse) {
      items.push({ text: block.command, label, block: false });
      plain++;
      continue;
    }
    const [x, y, z] = [offsetToken(start[0], block.pos[0]), offsetToken(start[1], block.pos[1]), offsetToken(start[2], block.pos[2])];
    if (inCleanupColumn(x, y, z)) crosses = true;
    const pos = `${x} ${y} ${z}`;

    if (legacy) {
      if (isCommandBlock && block.nbt) {
        const data = (LEGACY_FACING[block.properties.facing] ?? 1) + (block.properties.conditional === 'true' ? 8 : 0);
        items.push({ text: `setblock ${pos} ${block.name} ${data} replace ${block.nbt}`, label, block: true });
      } else {
        items.push({ text: `setblock ${pos} ${block.name}`, label, block: true });
        if (Object.keys(block.properties).length > 0) droppedState++;
        if (block.nbt) droppedData++;
      }
      continue;
    }
    const states = Object.entries(block.properties).map(([key, value]) => `${key}=${value}`).join(',');
    if (block.nbt && !isCommandBlock) foreignData++;
    items.push({ text: `setblock ${pos} ${block.name}${states ? `[${states}]` : ''}${block.nbt ?? ''}`, label, block: true });
  }

  if (air > 0) warnings.push(`${air.toLocaleString('en-US')} air block${air === 1 ? ' was' : 's were'} skipped, so the structure is placed over whatever is already there.`);
  if (droppedState > 0) warnings.push('1.12 has no block states, so those blocks are placed in their default state.');
  if (droppedData > 0) warnings.push(`${droppedData.toLocaleString('en-US')} block${droppedData === 1 ? '' : 's'} had data (such as chest contents) that 1.12 cannot take from this format, so it was left out.`);
  if (foreignData > 0) warnings.push(`${foreignData.toLocaleString('en-US')} block${foreignData === 1 ? ' has' : 's have'} saved data (such as chest contents) that is copied as it was saved; it may need changes for the selected version.`);
  if (options.selfCleaning && crosses) warnings.push("Some blocks sit in the column that Self-cleaning clears (the machine's own x and z, from 2 below to 1 above). Start at least one block to the side.");
  if (items.length === 0) return { ok: false, error: 'This structure only holds air, so there is nothing to place.' };
  return { ok: true, plan: { items, plain, blocks: items.length - plain, warnings } };
}
