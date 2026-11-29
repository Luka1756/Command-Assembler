// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_START, inCleanupColumn, offsetToken, parseStart, pathFacing, pathPoint, planCommands, planStructure, staysBlock, validateLayout } from './reader-layout.js';
import { readNbtFile, readStructure } from './nbt.js';
import { readCommands } from './reader.js';
import { generate } from './build.js';
import { parseScript } from './parse.js';
import * as w from './nbt-fixtures.js';

/** @type {import('./reader-layout.js').LayoutOptions} */
const OPTS = { version: '26.3+', layout: 'straight', stackHeight: 3, columnSpacing: 2, start: '~ ~-2 ~1', keepImpulse: false, selfCleaning: true };

/** @param {Partial<import('./types').ReadCommand>} c @returns {import('./types').ReadCommand} */
const cmd = (c) => ({ text: 'say x', line: 1, carrier: null, auto: null, ...c });

test('coordinates: parse, offset and the cleanup column', () => {
  assert.deepEqual(parseStart('~ ~-2 ~1'), ['~', '~-2', '~1']);
  assert.deepEqual(parseStart('  20000   -64  ~ '), ['20000', '-64', '~']);
  for (const bad of ['', '~ ~', '~ ~ ~ ~', 'a b c', '~1.5 ~ ~', '1~ ~ ~']) assert.equal(parseStart(bad), null, bad);
  assert.equal(offsetToken('~', 2), '~2');
  assert.equal(offsetToken('~-1', 1), '~');
  assert.equal(offsetToken('~3', 0), '~3');
  assert.equal(offsetToken('10', 2), '12');
  assert.equal(offsetToken('-5', 5), '0');
  assert.equal(inCleanupColumn('~', '~-2', '~'), true);
  assert.equal(inCleanupColumn('~', '~1', '~'), true);
  assert.equal(inCleanupColumn('~', '~2', '~'), false);
  assert.equal(inCleanupColumn('~1', '~-2', '~'), false);
  assert.equal(inCleanupColumn('0', '-1', '0'), false, 'absolute coordinates are not the machine column');
  assert.equal(parseStart(DEFAULT_START) !== null && !inCleanupColumn(...parseStart(DEFAULT_START)), true);
});

test('validateLayout: start, column height and spacing', () => {
  assert.equal(validateLayout(OPTS), null);
  assert.match(String(validateLayout({ ...OPTS, start: 'x' })), /coordinates/);
  for (const stackHeight of [0, 513, 1.5]) assert.match(String(validateLayout({ ...OPTS, stackHeight })), /per column/);
  for (const columnSpacing of [0, 129, 2.5]) assert.match(String(validateLayout({ ...OPTS, columnSpacing })), /spacing/);
});

test('staysBlock: minecarts and unknown carriers run as commands; chain, repeat and non-auto impulse stay blocks', () => {
  assert.equal(staysBlock(cmd({ carrier: 'minecart' }), false), false);
  assert.equal(staysBlock(cmd({ carrier: null }), true), false);
  assert.equal(staysBlock(cmd({ carrier: 'chain_command_block', auto: true }), false), true);
  assert.equal(staysBlock(cmd({ carrier: 'repeating_command_block' }), false), true);
  assert.equal(staysBlock(cmd({ carrier: 'command_block', auto: true }), false), false);
  assert.equal(staysBlock(cmd({ carrier: 'command_block', auto: true }), true), true, 'keep impulse');
  assert.equal(staysBlock(cmd({ carrier: 'command_block', auto: false }), false), true);
  assert.equal(staysBlock(cmd({ carrier: 'command_block', auto: null }), false), true);
});

test('planCommands: plain commands stay in order between placed blocks', () => {
  const read = readCommands('[{id:command_block_minecart,Command:"say a"},{id:chain_command_block,Command:"say b",auto:1b},{id:command_block_minecart,Command:"say c"}]').commands;
  const result = planCommands(read, OPTS);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.plan.items.map((i) => i.text), [
    'say a',
    'setblock ~ ~-2 ~1 minecraft:chain_command_block[facing=up]{Command:"say b",auto:1}',
    'say c',
  ]);
  assert.deepEqual([result.plan.plain, result.plan.blocks], [2, 1]);
});

test('planCommands: straight columns fill upward, then step sideways by the spacing', () => {
  const chain = Array.from({ length: 7 }, (_, i) => cmd({ text: `say ${i}`, line: i + 1, carrier: 'chain_command_block', auto: true }));
  const result = planCommands(chain, { ...OPTS, start: '~ ~-2 ~2', selfCleaning: false });
  assert.ok(result.ok);
  if (!result.ok) return;
  const at = result.plan.items.map((i) => /setblock (\S+ \S+ \S+)/.exec(i.text)?.[1]);
  assert.deepEqual(at, ['~ ~-2 ~2', '~ ~-1 ~2', '~ ~ ~2', '~2 ~-2 ~2', '~2 ~-1 ~2', '~2 ~ ~2', '~4 ~-2 ~2']);
  assert.ok(result.plan.items.every((i) => i.text.includes('[facing=up]')));
});

test('planCommands: square and cube paths visit every cell once and each block faces the next', () => {
  for (const layout of /** @type {const} */ (['square', 'cube'])) {
    for (const total of [1, 2, 5, 9, 10, 27, 30]) {
      const seen = new Set();
      for (let i = 0; i < total; i++) {
        const p = pathPoint(i, total, layout);
        const key = `${p.x},${p.y},${p.z}`;
        assert.ok(!seen.has(key), `${layout} ${total}: cell ${key} reused`);
        seen.add(key);
        if (i < total - 1) {
          const q = pathPoint(i + 1, total, layout);
          const dist = Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z);
          assert.equal(dist, 1, `${layout} ${total}: step ${i} is not adjacent`);
          const dir = { east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], south: [0, 0, 1], north: [0, 0, -1] }[pathFacing(i, total, layout)];
          assert.deepEqual(dir, [q.x - p.x, q.y - p.y, q.z - p.z], `${layout} ${total}: facing at ${i}`);
        }
      }
    }
  }
  assert.equal(pathFacing(0, 1, 'square'), 'up');
  assert.equal(pathFacing(3, 9, 'straight'), 'up');
});

test('planCommands: uses the placement syntax of the chosen version, including 1.12 numeric data', () => {
  const one = [cmd({ text: 'say hi', carrier: 'repeating_command_block', auto: true })];
  const modern = planCommands(one, { ...OPTS, version: '1.21.5-26.2' });
  const legacy = planCommands(one, { ...OPTS, version: '1.12-1.12.2' });
  assert.ok(modern.ok && legacy.ok);
  if (modern.ok) assert.equal(modern.plan.items[0].text, 'setblock ~ ~-2 ~1 minecraft:repeating_command_block[facing=up]{Command:"say hi",auto:1}');
  if (legacy.ok) assert.equal(legacy.plan.items[0].text, 'setblock ~ ~-2 ~1 minecraft:repeating_command_block 1 replace {Command:"say hi",auto:1b}');
});

test('planCommands: warns about the cleanup column only when self-cleaning is on', () => {
  const one = [cmd({ carrier: 'chain_command_block' })];
  const inside = { ...OPTS, start: '~ ~-2 ~' };
  const on = planCommands(one, inside);
  const off = planCommands(one, { ...inside, selfCleaning: false });
  assert.ok(on.ok && off.ok);
  if (on.ok) assert.match(on.plan.warnings[0], /Self-cleaning/);
  if (off.ok) assert.deepEqual(off.plan.warnings, []);
});

test('planCommands: every produced line is a valid script line, and quotes survive', () => {
  const read = readCommands('{id:chain_command_block,Command:"tellraw @a {\\"text\\":\\"hi\\"}",auto:1b}').commands;
  const result = planCommands(read, OPTS);
  assert.ok(result.ok);
  if (!result.ok) return;
  const parsed = parseScript(result.plan.items.map((i) => i.text).join('\n'));
  assert.equal(parsed.diagnostics.filter((d) => d.severity === 'error').length, 0);
  // and the whole thing builds and reads back to the same command
  const built = generate(result.plan.items.map((i) => i.text).join('\n'), { version: '26.3+', spawnHeight: 1, selfCleaning: false });
  assert.ok(built.ok);
  const back = readCommands(built.output).commands.map((c) => c.text);
  assert.equal(back[0], result.plan.items[0].text);
});

// ---------- structures ----------

const PALETTE = [
  { name: 'minecraft:stone' },
  { name: 'minecraft:chain_command_block', properties: { facing: 'east', conditional: 'true' } },
  { name: 'minecraft:command_block', properties: { facing: 'north', conditional: 'false' } },
  { name: 'minecraft:air' },
  { name: 'minecraft:chest', properties: { facing: 'north' } },
];

/** @param {import('./nbt-fixtures.js').Out} [chestData] */
async function sampleStructure(chestData) {
  const { root } = await readNbtFile(
    w.structure({
      palette: PALETTE,
      blocks: [
        { state: 0, pos: [0, 0, 0] },
        { state: 1, pos: [1, 0, 2], nbt: w.commandBlockData('say chain', true) },
        { state: 2, pos: [2, 0, 0], nbt: w.commandBlockData('say auto impulse', true) },
        { state: 2, pos: [3, 0, 0], nbt: w.commandBlockData('say manual impulse', false) },
        { state: 3, pos: [4, 0, 0] },
        ...(chestData ? [{ state: 4, pos: /** @type {[number, number, number]} */ ([5, 0, 0]), nbt: chestData }] : []),
      ],
    }),
  );
  const result = readStructure(root);
  if (!result.ok) throw new Error(result.error);
  return result.blocks;
}

test('planStructure: setblock per block with state and data; air skipped; auto impulse becomes a command', async () => {
  const blocks = await sampleStructure();
  const result = planStructure(blocks, { ...OPTS, start: '~ ~-2 ~1', selfCleaning: false });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.plan.items.map((i) => i.text), [
    'setblock ~ ~-2 ~1 minecraft:stone',
    'setblock ~1 ~-2 ~3 minecraft:chain_command_block[facing=east,conditional=true]{Command:"say chain",auto:1b}',
    'say auto impulse',
    'setblock ~3 ~-2 ~1 minecraft:command_block[facing=north,conditional=false]{Command:"say manual impulse",auto:0b}',
  ]);
  assert.deepEqual([result.plan.plain, result.plan.blocks], [1, 3]);
  assert.ok(result.plan.warnings.some((m) => /1 air block was skipped/.test(m)));
});

test('planStructure: keepImpulse places the always-active impulse block too', async () => {
  const blocks = await sampleStructure();
  const result = planStructure(blocks, { ...OPTS, selfCleaning: false, keepImpulse: true });
  assert.ok(result.ok);
  if (result.ok) assert.equal(result.plan.plain, 0);
});

test('planStructure: absolute start coordinates are offset by the block position', async () => {
  const blocks = await sampleStructure();
  const result = planStructure(blocks, { ...OPTS, start: '100 64 -20', selfCleaning: false });
  assert.ok(result.ok);
  if (result.ok) assert.ok(result.plan.items[1].text.startsWith('setblock 101 64 -18 '));
});

test('planStructure: 1.12 writes numeric data with replace, and says what it cannot keep', async () => {
  const chest = w.compound([['id', w.string('minecraft:chest')], ['Items', w.list(10, [])], ['x', w.int(0)], ['y', w.int(0)], ['z', w.int(0)]]);
  const blocks = await sampleStructure(chest);
  const result = planStructure(blocks, { ...OPTS, version: '1.12-1.12.2', selfCleaning: false });
  assert.ok(result.ok);
  if (!result.ok) return;
  const texts = result.plan.items.map((i) => i.text);
  assert.ok(texts.includes('setblock ~1 ~-2 ~3 minecraft:chain_command_block 13 replace {Command:"say chain",auto:1b}'), texts.join('\n')); // east=5 + conditional 8
  assert.ok(texts.includes('setblock ~3 ~-2 ~1 minecraft:command_block 2 replace {Command:"say manual impulse",auto:0b}'));
  assert.ok(texts.includes('setblock ~5 ~-2 ~1 minecraft:chest'));
  assert.ok(result.plan.warnings.some((m) => /no block states/.test(m)));
  assert.ok(result.plan.warnings.some((m) => /cannot take/.test(m)));
});

test('planStructure: other versions warn that saved block data is copied as it was saved', async () => {
  const chest = w.compound([['id', w.string('minecraft:chest')], ['Items', w.list(10, [])]]);
  const result = planStructure(await sampleStructure(chest), { ...OPTS, selfCleaning: false });
  assert.ok(result.ok);
  if (result.ok) {
    assert.ok(result.plan.items.some((i) => i.text === 'setblock ~5 ~-2 ~1 minecraft:chest[facing=north]{Items:[]}'));
    assert.ok(result.plan.warnings.some((m) => /saved data/.test(m)));
  }
});

test('planStructure: all-air structures and bad start positions are refused', async () => {
  const air = [{ pos: /** @type {[number, number, number]} */ ([0, 0, 0]), name: 'minecraft:air', properties: {}, nbt: null, command: null, auto: null }];
  const none = planStructure(air, OPTS);
  assert.equal(none.ok, false);
  assert.equal(planStructure(await sampleStructure(), { ...OPTS, start: 'nope' }).ok, false);
});

test('planCommands: bad placement options only matter when a block has to be placed', () => {
  const plainOnly = [cmd({ carrier: 'minecart' }), cmd({ carrier: null, text: 'say y' })];
  const bad = { ...OPTS, start: 'nope', stackHeight: 0 };
  const ok = planCommands(plainOnly, bad);
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual([ok.plan.plain, ok.plan.blocks], [2, 0]);
  const needs = planCommands([cmd({ carrier: 'chain_command_block' })], bad);
  assert.equal(needs.ok, false);
});
