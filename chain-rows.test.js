// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { chainRows, formatRowSelection, parseRowSelection, DEFAULT_START } from './chain-rows.js';
import { generate } from './build.js';
import { parseScript } from './parse.js';
import { readCommands } from './reader.js';
import { pathPoint } from './reader-layout.js';

const SCRIPT = ['say one', '# a comment', '', '/say two', 'say three', 'say four', 'say five'].join('\n');
const COMMAND_ROWS = new Set(parseScript(SCRIPT).commands.map((c) => c.line));
/** @type {import('./chain-rows.js').ChainOptions} */
const OPTS = { version: '26.3+', shape: 'straight', start: DEFAULT_START, selfCleaning: true };

test('rows: format collapses runs into ranges', () => {
  assert.equal(formatRowSelection([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.equal(formatRowSelection([4]), '4');
  assert.equal(formatRowSelection([]), '');
  assert.equal(formatRowSelection([3, 1, 2, 2]), '1-3');
});

test('rows: parse reads numbers and ranges, and keeps only rows that hold a command', () => {
  assert.deepEqual(parseRowSelection('1, 4-6', COMMAND_ROWS), { ok: true, rows: [1, 4, 5, 6] });
  assert.deepEqual(parseRowSelection('  ', COMMAND_ROWS), { ok: true, rows: [] });
  assert.deepEqual(parseRowSelection('1-7', COMMAND_ROWS), { ok: true, rows: [1, 4, 5, 6, 7] }, 'comment and blank rows inside a range are skipped');
  assert.deepEqual(parseRowSelection('5 6;7', COMMAND_ROWS), { ok: true, rows: [5, 6, 7] });
});

test('rows: parse explains bad input', () => {
  for (const [text, pattern] of /** @type {const} */ ([
    ['a', /not a row number/],
    ['1-', /not a row number/],
    ['6-4', /counts backwards/],
    ['0', /start at 1|blank/],
    ['2', /blank, a comment/],
    ['2-3', /hold no command/],
    ['99', /past the end/],
  ])) {
    const result = parseRowSelection(text, COMMAND_ROWS);
    assert.equal(result.ok, false, text);
    assert.match(/** @type {any} */ (result).error, pattern, text);
  }
});

test('chain: first row is a repeating block, the rest are chain blocks, replaced in place', () => {
  const result = chainRows(SCRIPT, [1, 4, 5], OPTS);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.script.split('\n'), [
    'setblock ~ ~-2 ~1 minecraft:repeating_command_block[facing=east]{Command:"say one",auto:1}',
    '# a comment',
    '',
    'setblock ~1 ~-2 ~1 minecraft:chain_command_block[facing=east]{Command:"say two",auto:1}',
    'setblock ~2 ~-2 ~1 minecraft:chain_command_block[facing=east]{Command:"say three",auto:1}',
    'say four',
    'say five',
  ]);
  assert.equal(result.converted, 3);
});

test('chain: the leading slash is dropped and quotes inside the command are escaped', () => {
  const script = 'tellraw @a {"text":"hi"}\n/say two';
  const result = chainRows(script, [1, 2], OPTS);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.match(result.script, /Command:"tellraw @a \{\\"text\\":\\"hi\\"\}"/);
  assert.match(result.script, /Command:"say two"/);
});

test('chain: square and cube shapes follow the path, with each block facing the next', () => {
  const six = Array.from({ length: 6 }, (_, i) => `say ${i}`).join('\n');
  for (const shape of /** @type {const} */ (['square', 'cube'])) {
    const result = chainRows(six, [1, 2, 3, 4, 5, 6], { ...OPTS, shape, start: '10 64 10', selfCleaning: false });
    assert.ok(result.ok, shape);
    if (!result.ok) continue;
    const lines = result.script.split('\n');
    lines.forEach((line, index) => {
      const p = pathPoint(index, 6, shape);
      assert.ok(line.startsWith(`setblock ${10 + p.x} ${64 + p.y} ${10 + p.z} `), `${shape} ${index}: ${line}`);
    });
    assert.ok(lines[0].includes('repeating_command_block'));
    assert.ok(lines.slice(1).every((l) => l.includes('chain_command_block')));
  }
});

test('chain: one chosen row is just a repeating command block', () => {
  const result = chainRows('say only', [1], OPTS);
  assert.ok(result.ok);
  if (result.ok) assert.equal(result.script, 'setblock ~ ~-2 ~1 minecraft:repeating_command_block[facing=east]{Command:"say only",auto:1}');
});

test('chain: uses the placement syntax of the selected version (1.12 numeric data)', () => {
  const result = chainRows('say a\nsay b', [1, 2], { ...OPTS, version: '1.12-1.12.2' });
  assert.ok(result.ok);
  if (result.ok) {
    assert.deepEqual(result.script.split('\n'), [
      'setblock ~ ~-2 ~1 minecraft:repeating_command_block 5 replace {Command:"say a",auto:1b}',
      'setblock ~1 ~-2 ~1 minecraft:chain_command_block 5 replace {Command:"say b",auto:1b}',
    ]);
  }
});

test('chain: refuses empty selections, bad starts and rows that hold no command', () => {
  assert.equal(chainRows(SCRIPT, [], OPTS).ok, false);
  assert.match(/** @type {any} */ (chainRows(SCRIPT, [1], { ...OPTS, start: 'nope' })).error, /coordinates/);
  assert.match(/** @type {any} */ (chainRows(SCRIPT, [2], OPTS)).error, /Row 2 is blank, a comment/);
  assert.match(/** @type {any} */ (chainRows(SCRIPT, [99], OPTS)).error, /Row 99/);
});

test('chain: warns about the cleanup column only when self-cleaning is on', () => {
  const inside = { ...OPTS, start: '~ ~-2 ~' };
  const on = chainRows('say a', [1], inside);
  const off = chainRows('say a', [1], { ...inside, selfCleaning: false });
  assert.ok(on.ok && off.ok);
  if (on.ok) assert.match(on.warnings[0], /Self-cleaning/);
  if (off.ok) assert.deepEqual(off.warnings, []);
});

test('chain: refuses a row that would grow past the command length limit', () => {
  const long = `say ${'x'.repeat(32_480)}`;
  const result = chainRows(long, [1], OPTS);
  assert.equal(result.ok, false);
  assert.match(/** @type {any} */ (result).error, /longer than/);
});

test('chain: the converted script still builds, and the blocks read back as the right carriers', () => {
  const result = chainRows(SCRIPT, [1, 4, 5], { ...OPTS, selfCleaning: false });
  assert.ok(result.ok);
  if (!result.ok) return;
  const built = generate(result.script, { version: '26.3+', spawnHeight: 1, selfCleaning: false });
  assert.ok(built.ok, JSON.stringify(built.diagnostics));
  assert.equal(built.commandCount, 5);
  const back = readCommands(built.output).commands.map((c) => c.text);
  assert.equal(back.length, 5);
  assert.ok(back[0].startsWith('setblock ~ ~-2 ~1 minecraft:repeating_command_block'));
  assert.equal(back[3], 'say four');
});
