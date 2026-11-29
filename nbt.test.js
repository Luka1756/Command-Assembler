// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, deflateSync } from 'node:zlib';
import { decodeNbt, readNbtFile, readStructure, toSnbt } from './nbt.js';
import * as w from './nbt-fixtures.js';

/** @param {Buffer} b */
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

test('decode: every tag type, in order, with the file name', () => {
  const buffer = w.file(
    w.compound([
      ['b', w.byte(-3)],
      ['s', w.short(-300)],
      ['i', w.int(70000)],
      ['l', w.long(-5n)],
      ['f', w.float(1.5)],
      ['d', w.double(2.25)],
      ['str', w.string('héllo "q"')],
      ['ba', w.byteArray([1, -2, 3])],
      ['ia', w.intArray([1, -2])],
      ['la', w.longArray([9n, -9n])],
      ['list', w.list(3, [w.int(1), w.int(2)])],
      ['nested', w.compound([['x', w.byte(1)]])],
    ]),
    'root',
  );
  const { name, root } = decodeNbt(buffer);
  assert.equal(name, 'root');
  assert.deepEqual([...root.value.keys()], ['b', 's', 'i', 'l', 'f', 'd', 'str', 'ba', 'ia', 'la', 'list', 'nested']);
  assert.equal(root.value.get('b').value, -3);
  assert.equal(root.value.get('s').value, -300);
  assert.equal(root.value.get('i').value, 70000);
  assert.equal(root.value.get('l').value, -5n);
  assert.equal(root.value.get('f').value, 1.5);
  assert.equal(root.value.get('d').value, 2.25);
  assert.equal(root.value.get('str').value, 'héllo "q"');
  assert.deepEqual(root.value.get('ba').value, [1, -2, 3]);
  assert.deepEqual(root.value.get('la').value, [9n, -9n]);
  assert.equal(root.value.get('list').value.length, 2);
});

test('toSnbt: type suffixes, arrays, lists, nested compounds, quoted keys and skipped keys', () => {
  const { root } = decodeNbt(
    w.file(
      w.compound([
        ['b', w.byte(1)],
        ['s', w.short(2)],
        ['i', w.int(3)],
        ['l', w.long(4n)],
        ['f', w.float(0.1)],
        ['d', w.double(0.5)],
        ['text', w.string('say "hi" \\ there')],
        ['ba', w.byteArray([1, 2])],
        ['ia', w.intArray([1, 2])],
        ['la', w.longArray([1n])],
        ['li', w.list(3, [w.int(1)])],
        ['empty', w.list(0, [])],
        ['a key', w.byte(0)],
        ['inner', w.compound([['id', w.string('keep')]])],
        ['id', w.string('dropped')],
        ['x', w.int(5)],
      ]),
    ),
  );
  const snbt = toSnbt(root, { skipKeys: new Set(['id', 'x', 'y', 'z']) });
  assert.equal(
    snbt,
    '{b:1b,s:2s,i:3,l:4L,f:0.1f,d:0.5d,text:"say \\"hi\\" \\\\ there",ba:[B;1b,2b],ia:[I;1,2],la:[L;1L],li:[1],empty:[],"a key":0b,inner:{id:"keep"}}',
  );
  // skipKeys only applies to the outermost compound
  assert.ok(snbt.includes('inner:{id:"keep"}'));
});

test('toSnbt: floats are written with the shortest text that reads back as the same value', () => {
  for (const value of [0.1, 1.5, 3.14159, 1e-7, 123456.79]) {
    const f = Math.fround(value);
    const { root } = decodeNbt(w.file(w.compound([['f', w.float(value)]])));
    const text = toSnbt(root.value.get('f'));
    assert.ok(text.endsWith('f'));
    assert.equal(Math.fround(Number(text.slice(0, -1))), f, text);
    assert.ok(text.length <= 12, text);
  }
});

test('decode: truncated, wrong-root, and hostile files fail with a message, never hang', () => {
  const good = new Uint8Array(w.file(w.compound([['a', w.string('hello world')]])));
  for (let cut = 1; cut < good.length; cut++) {
    assert.throws(() => decodeNbt(good.slice(0, cut).buffer), /incomplete|damaged/, `cut at ${cut}`);
  }
  assert.throws(() => decodeNbt(new Uint8Array([9, 0, 0]).buffer), /not a Minecraft/);
  // a list that claims a huge length with almost no data
  const huge = new Uint8Array([10, 0, 0, 9, 0, 1, 97, 3, 0x7f, 0xff, 0xff, 0xff, 0, 0]);
  assert.throws(() => decodeNbt(huge.buffer), /incomplete|damaged/);
  // an int array that claims a huge length
  const hugeArray = new Uint8Array([10, 0, 0, 11, 0, 1, 97, 0x7f, 0xff, 0xff, 0xff, 0]);
  assert.throws(() => decodeNbt(hugeArray.buffer), /incomplete|damaged/);
  // a negative length
  const negative = new Uint8Array([10, 0, 0, 7, 0, 1, 97, 0xff, 0xff, 0xff, 0xff, 0]);
  assert.throws(() => decodeNbt(negative.buffer), /negative/);
  // an unknown tag type
  assert.throws(() => decodeNbt(new Uint8Array([10, 0, 0, 99, 0, 1, 97, 0]).buffer), /unknown tag/);
});

test('decode: deeply nested compounds are refused', () => {
  const bytes = [10, 0, 0];
  for (let i = 0; i < 200; i++) bytes.push(10, 0, 1, 97);
  for (let i = 0; i < 201; i++) bytes.push(0);
  assert.throws(() => decodeNbt(new Uint8Array(bytes).buffer), /nested too deeply/);
});

test('readNbtFile: gzip, zlib and raw files all load', async () => {
  const raw = Buffer.from(w.file(w.compound([['a', w.int(7)]]), 'r'));
  for (const [label, bytes] of /** @type {const} */ ([['gzip', gzipSync(raw)], ['zlib', deflateSync(raw)], ['raw', raw]])) {
    const { name, root } = await readNbtFile(ab(bytes));
    assert.equal(name, 'r', label);
    assert.equal(root.value.get('a').value, 7, label);
  }
});

test('readNbtFile: empty, text and corrupt files give a message', async () => {
  await assert.rejects(readNbtFile(new ArrayBuffer(0)), /empty/);
  await assert.rejects(readNbtFile(ab(Buffer.from('this is not nbt'))), /does not look like/);
  const bad = gzipSync(Buffer.from('not nbt either'));
  await assert.rejects(readNbtFile(ab(bad)), /not a Minecraft|does not look like/);
  const truncated = gzipSync(Buffer.from(w.file(w.compound([['a', w.string('x'.repeat(50))]])))).subarray(0, 20);
  await assert.rejects(readNbtFile(ab(truncated)), /Minecraft|damaged|incomplete/);
});

// ---------- structure files ----------

const PALETTE = [
  { name: 'minecraft:stone' },
  { name: 'minecraft:chain_command_block', properties: { facing: 'up', conditional: 'false' } },
  { name: 'minecraft:command_block', properties: { facing: 'north', conditional: 'true' } },
  { name: 'minecraft:air' },
];

test('readStructure: blocks, palette states and command block data', async () => {
  const buffer = w.structure({
    palette: PALETTE,
    blocks: [
      { state: 0, pos: [0, 0, 0] },
      { state: 1, pos: [1, 0, 2], nbt: w.commandBlockData('say chain', true) },
      { state: 2, pos: [-1, 3, 0], nbt: w.commandBlockData('say impulse', false) },
      { state: 3, pos: [2, 2, 2] },
    ],
  });
  const { root } = await readNbtFile(buffer);
  const result = readStructure(root);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.blocks.length, 4);
  assert.deepEqual(result.size, [4, 4, 4]);
  assert.deepEqual(result.blocks[0], { pos: [0, 0, 0], name: 'minecraft:stone', properties: {}, nbt: null, command: null, auto: null });
  assert.equal(result.blocks[1].name, 'minecraft:chain_command_block');
  assert.deepEqual(result.blocks[1].properties, { facing: 'up', conditional: 'false' });
  assert.equal(result.blocks[1].command, 'say chain');
  assert.equal(result.blocks[1].auto, true);
  assert.equal(result.blocks[1].nbt, '{Command:"say chain",auto:1b}', 'id / x / y / z are left out of the block data');
  assert.deepEqual(result.blocks[2].pos, [-1, 3, 0]);
  assert.equal(result.blocks[2].auto, false);
});

test('readStructure: palettes (several palettes) use the first one', () => {
  const buffer = w.file(
    w.compound([
      ['palettes', w.list(9, [w.list(10, [w.compound([['Name', w.string('minecraft:dirt')]])]), w.list(10, [w.compound([['Name', w.string('minecraft:sand')]])])])],
      ['blocks', w.list(10, [w.compound([['state', w.int(0)], ['pos', w.list(3, [w.int(0), w.int(0), w.int(0)])]])])],
    ]),
  );
  const result = readStructure(decodeNbt(buffer).root);
  assert.ok(result.ok && result.blocks[0].name === 'minecraft:dirt');
});

test('readStructure: skips malformed entries and reports files that are not structures', () => {
  const notStructure = readStructure(decodeNbt(w.file(w.compound([['Data', w.int(1)]]))).root);
  assert.equal(notStructure.ok, false);
  assert.match(/** @type {any} */ (notStructure).error, /not a structure file/);

  const buffer = w.file(
    w.compound([
      ['palette', w.list(10, [w.compound([['Name', w.string('minecraft:stone')]])])],
      [
        'blocks',
        w.list(10, [
          w.compound([['state', w.int(5)], ['pos', w.list(3, [w.int(0), w.int(0), w.int(0)])]]), // no such state
          w.compound([['state', w.int(0)], ['pos', w.list(3, [w.int(0), w.int(0)])]]), // two coordinates
          w.compound([['state', w.int(0)], ['pos', w.list(3, [w.int(1), w.int(2), w.int(3)])]]), // fine
        ]),
      ],
    ]),
  );
  const result = readStructure(decodeNbt(buffer).root);
  assert.ok(result.ok);
  if (result.ok) assert.deepEqual(result.blocks.map((b) => b.pos), [[1, 2, 3]]);

  const none = readStructure(decodeNbt(w.file(w.compound([['palette', w.list(10, [])], ['blocks', w.list(10, [])]]))).root);
  assert.equal(none.ok, false);
});
