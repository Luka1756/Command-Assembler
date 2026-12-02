// @ts-check
import { MAX_COMMAND_CHARS } from './limits.js';
import { parseScript } from './parse.js';
import { PROFILES } from './profiles.js';
import { DEFAULT_START, inCleanupColumn, offsetToken, parseStart, pathFacing, pathPoint } from './reader-layout.js';

/** @typedef {import('./types').VersionId} VersionId */

/**
 * Turn chosen script rows into command blocks.
 *
 * The first chosen row becomes a repeating command block and every other chosen row a chain command block, all
 * always active, placed with `setblock` from a start position. The rows keep their place in the script; rows that
 * were not chosen are left exactly as they are.
 */

/** @typedef {'straight' | 'square' | 'cube'} RowShape */

/** @type {readonly { id: RowShape, label: string }[]} */
export const ROW_SHAPES = [
  { id: 'straight', label: 'Straight chain' },
  { id: 'square', label: 'Square' },
  { id: 'cube', label: 'Cube' },
];

export { DEFAULT_START };

/**
 * Rows as people write them: "1-3, 5, 7-8".
 * @param {number[]} rows  whole row numbers
 * @returns {string}
 */
export function formatRowSelection(rows) {
  const sorted = [...new Set(rows)].sort((a, b) => a - b);
  /** @type {string[]} */
  const parts = [];
  for (let i = 0; i < sorted.length; ) {
    let end = i;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    parts.push(end === i ? String(sorted[i]) : `${sorted[i]}-${sorted[end]}`);
    i = end + 1;
  }
  return parts.join(', ');
}

/**
 * Read "1-3, 5" into row numbers. Only rows that hold a command can be chosen.
 * @param {string} text
 * @param {ReadonlySet<number>} commandRows  the rows that hold a command
 * @returns {{ ok: true, rows: number[] } | { ok: false, error: string }}
 */
export function parseRowSelection(text, commandRows) {
  const source = text.trim();
  if (source === '') return { ok: true, rows: [] };
  /** @type {Set<number>} */
  const rows = new Set();
  for (const part of source.split(/[\s,;]+/)) {
    if (part === '') continue;
    const match = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!match) return { ok: false, error: `"${part}" is not a row number or a range such as 3-6.` };
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (to < from) return { ok: false, error: `"${part}" counts backwards. Write the smaller row first, such as ${to}-${from}.` };
    if (from < 1) return { ok: false, error: 'Rows start at 1.' };
    if (to - from > 100_000) return { ok: false, error: `"${part}" is too long a range.` };
    for (let row = from; row <= to; row++) if (commandRows.has(row)) rows.add(row);
    if (![...Array(to - from + 1).keys()].some((offset) => commandRows.has(from + offset))) {
      return { ok: false, error: from === to ? `Row ${from} is blank, a comment, or past the end of the script.` : `Rows ${from}-${to} hold no command.` };
    }
  }
  return { ok: true, rows: [...rows].sort((a, b) => a - b) };
}

/**
 * @typedef {object} ChainOptions
 * @property {VersionId} version  decides the placement syntax
 * @property {RowShape} shape
 * @property {string} start  three coordinates, such as "~ ~-2 ~1"
 * @property {boolean} [selfCleaning]  warn when blocks sit in the column that self-cleaning clears
 */

/**
 * @param {string} script
 * @param {number[]} rows  1-based row numbers to convert
 * @param {ChainOptions} options
 * @returns {{ ok: true, script: string, converted: number, warnings: string[] } | { ok: false, error: string }}
 */
export function chainRows(script, rows, options) {
  const chosen = [...new Set(rows)].sort((a, b) => a - b);
  if (chosen.length === 0) return { ok: false, error: 'Select at least one row first.' };
  const start = parseStart(options.start);
  if (!start) return { ok: false, error: 'Enter three whole-number coordinates for the start, such as ~ ~-2 ~1 or 20000 -64 ~.' };

  const byLine = new Map(parseScript(script).commands.map((command) => [command.line, command.text]));
  for (const row of chosen) {
    if (!byLine.has(row)) return { ok: false, error: `Row ${row} is blank, a comment, or has an error, so it cannot become a command block.` };
  }

  const placement = PROFILES[options.version].placement;
  const total = chosen.length;
  const lines = script.split(/\r\n|\r|\n/);
  let crosses = false;

  chosen.forEach((row, index) => {
    /** @type {[number, number, number]} */
    let offset;
    let facing;
    if (options.shape === 'straight') {
      offset = [index, 0, 0];
      facing = 'east';
    } else {
      const point = pathPoint(index, total, options.shape);
      offset = [point.x, point.y, point.z];
      facing = pathFacing(index, total, options.shape);
    }
    const [x, y, z] = [offsetToken(start[0], offset[0]), offsetToken(start[1], offset[1]), offsetToken(start[2], offset[2])];
    if (inCleanupColumn(x, y, z)) crosses = true;
    const block = index === 0 ? 'repeating_command_block' : 'chain_command_block';
    lines[row - 1] = placement.commandBlock(`${x} ${y} ${z}`, `minecraft:${block}`, facing, /** @type {string} */ (byLine.get(row)), true);
  });

  for (const row of chosen) {
    if (lines[row - 1].length > MAX_COMMAND_CHARS) {
      return { ok: false, error: `Row ${row} would be longer than ${MAX_COMMAND_CHARS.toLocaleString('en-US')} characters as a command block.` };
    }
  }

  /** @type {string[]} */
  const warnings = [];
  if (options.selfCleaning && crosses) {
    warnings.push("Some blocks sit in the column that Self-cleaning clears (the machine's own x and z, from 2 below to 1 above). Start at least one block to the side, such as ~ ~-2 ~1.");
  }
  return { ok: true, script: lines.join('\n'), converted: total, warnings };
}
