// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { updateBlockStates } from './updater.js';
import { generate } from './build.js';
import { readCommands } from './reader.js';

const DEFAULTS = { spawnHeight: 1, selfCleaning: true };

test('26.2 to 26.3: Name and Properties are renamed inside BlockState', () => {
  const r = updateBlockStates('BlockState:{Name:"minecraft:oak_stairs",Properties:{facing:"north",half:"top"}}', '26.2', '26.3');
  assert.equal(r.text, 'BlockState:{id:"minecraft:oak_stairs",properties:{facing:"north",half:"top"}}');
  assert.equal(r.renamed, 2);
  assert.equal(r.expanded, 0);
});

test('26.3 to 26.2: id and properties are renamed back', () => {
  const r = updateBlockStates('BlockState:{id:stone,properties:{x:"y"}}', '26.3', '26.2');
  assert.equal(r.text, 'BlockState:{Name:stone,Properties:{x:"y"}}');
});

test('quoted keys keep their quotes', () => {
  assert.equal(updateBlockStates("BlockState:{\"Name\":\"minecraft:stone\"}", '26.2', '26.3').text, "BlockState:{\"id\":\"minecraft:stone\"}");
  assert.equal(updateBlockStates("BlockState:{'Name':'minecraft:stone'}", '26.2', '26.3').text, "BlockState:{'id':'minecraft:stone'}");
});

test('only keys directly inside BlockState are renamed; other NBT and say text are untouched', () => {
  const input = 'summon armor_stand ~ ~ ~ {CustomName:\'{"text":"a"}\',Name:keep,Properties:keep} ; say BlockState is a word';
  const r = updateBlockStates(input, '26.2', '26.3');
  assert.equal(r.text, input);
  assert.equal(r.renamed, 0);
  // a block property that happens to be called like a key is not a key of the BlockState compound
  const nested = updateBlockStates('BlockState:{Name:x,Properties:{Name:"v"}}', '26.2', '26.3');
  assert.equal(nested.text, 'BlockState:{id:x,properties:{Name:"v"}}');
});

test('26.3 to 26.2: a compact BlockState is written out as an object', () => {
  const r = updateBlockStates('{BlockState:redstone_block,Passengers:[{id:falling_block,BlockState:activator_rail}]}', '26.3', '26.2');
  assert.equal(r.text, '{BlockState:{Name:redstone_block},Passengers:[{id:falling_block,BlockState:{Name:activator_rail}}]}');
  assert.equal(r.expanded, 2);
  assert.equal(updateBlockStates('BlockState:"minecraft:stone"', '26.3', '26.2').text, 'BlockState:{Name:"minecraft:stone"}');
});

test('26.2 to 26.3 leaves a compact BlockState alone (it is already valid there)', () => {
  assert.equal(updateBlockStates('BlockState:redstone_block', '26.2', '26.3').text, 'BlockState:redstone_block');
});

test('converting a version to itself, or text with no BlockState, changes nothing', () => {
  const text = 'summon falling_block ~ ~1 ~ {BlockState:{Name:stone}}';
  assert.deepEqual(updateBlockStates(text, '26.2', '26.2'), { text, renamed: 0, expanded: 0 });
  assert.equal(updateBlockStates('say hello', '26.2', '26.3').text, 'say hello');
  assert.equal(updateBlockStates('', '26.3', '26.2').text, '');
});

test('round trip 26.2 -> 26.3 -> 26.2 returns the original, and a second pass changes nothing', () => {
  const original = 'BlockState:{Name:"minecraft:oak_stairs",Properties:{facing:"north"}} BlockState:{Name:stone}';
  const there = updateBlockStates(original, '26.2', '26.3');
  assert.equal(updateBlockStates(there.text, '26.2', '26.3').text, there.text, 'idempotent');
  assert.equal(updateBlockStates(there.text, '26.3', '26.2').text, original);
});

test('an unclosed BlockState compound is left exactly as written', () => {
  const text = 'BlockState:{Name:stone,Properties:{a:"b"';
  assert.equal(updateBlockStates(text, '26.2', '26.3').text, text);
});

test('a generated one-command converts between the profiles that differ only in block state syntax', () => {
  const object = generate('say Hello, world!', { ...DEFAULTS, version: '1.21.5-26.2' });
  const compact = generate('say Hello, world!', { ...DEFAULTS, version: '26.3+' });
  assert.ok(object.ok && compact.ok);
  // 26.2 -> 26.3: the object form with id (valid in 26.3), Time:1 left as it is.
  const forward = updateBlockStates(object.output, '26.2', '26.3').text;
  assert.ok(forward.includes('BlockState:{id:redstone_block}'));
  assert.ok(forward.includes('{id:falling_block,BlockState:{id:activator_rail},Time:1}'));
  assert.ok(!forward.includes('Name:'));
  // 26.3 -> 26.2: identical to the 26.2 profile's output once Time:1 (not part of this conversion) is removed.
  const backward = updateBlockStates(compact.output, '26.3', '26.2').text;
  assert.equal(backward, object.output.replaceAll(',Time:1', ''));
});

test('nested layers inside escaped Command strings are converted, escapes untouched', () => {
  const inner = 'summon falling_block ~ ~1 ~ {BlockState:{Name:redstone_block},Passengers:[{id:falling_block,BlockState:{Name:activator_rail}},{id:command_block_minecart,Command:"say deep"}]}';
  const outer = generate(inner, { ...DEFAULTS, version: '1.21.5-26.2', selfCleaning: false });
  assert.ok(outer.ok);
  const converted = updateBlockStates(outer.output, '26.2', '26.3');
  assert.equal(converted.renamed, 4, 'outer root + rail and inner root + rail');
  assert.ok(!converted.text.includes('Name:'));
  // The nested command still reads back as the same inner command after conversion.
  const read = readCommands(converted.text).commands.map((c) => c.text);
  assert.ok(read.some((text) => text.includes('{BlockState:{id:redstone_block},Passengers:')), read.join('\n'));
  // Quoted nested keys, with escaped quotes, keep their escapes.
  const escaped = 'Command:"summon falling_block ~ ~ ~ {BlockState:{\\"Name\\":\\"minecraft:stone\\"}}"';
  assert.equal(updateBlockStates(escaped, '26.2', '26.3').text, 'Command:"summon falling_block ~ ~ ~ {BlockState:{\\"id\\":\\"minecraft:stone\\"}}"');
});
