import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeString, defaultImportMode, mergeIntoScript, readCommands } from './reader.js';
import { generate } from './build.js';
import { parseScript } from './parse.js';

/** @param {string} source */
const texts = (source) => readCommands(source).commands.map((c) => c.text);

test('reader: reads several Command fields in the order they appear', () => {
  const source = '{id:command_block_minecart,Command:"say 1"},{id:command_block_minecart,Command:\'say 2\'},{id:command_block_minecart,Command:"say 3"}';
  const result = readCommands(source);
  assert.deepEqual(result.commands.map((c) => c.text), ['say 1', 'say 2', 'say 3']);
  assert.equal(result.skipped.length, 0);
  assert.equal(result.error, null);
});

test('reader: order follows the text, not the content, and duplicates are kept', () => {
  assert.deepEqual(texts('Command:"b" Command:"a" Command:"b"'), ['b', 'a', 'b']);
});

test('reader: reports the line of each field', () => {
  const result = readCommands('Command:"say 1"\n\nCommand:"say 2"');
  assert.deepEqual(result.commands.map((c) => c.line), [1, 3]);
});

test('reader: decodes escaped quotes, backslashes and unicode escapes', () => {
  assert.deepEqual(texts('Command:"say \\"hi\\" \\\\ there"'), ['say "hi" \\ there']);
  assert.deepEqual(texts("Command:'say it\\'s ok'"), ["say it's ok"]);
  assert.deepEqual(texts('Command:"say caf\\u00e9 \\ud83d\\ude42 \\x41"'), ['say café 🙂 A']);
  assert.deepEqual(texts('{"Command":"tellraw @a {\\"text\\":\\"x\\"}"}'), ['tellraw @a {"text":"x"}']);
});

test('reader: an escaped line break cannot live in a one-line script, so it is skipped with a reason', () => {
  const result = readCommands('Command:"say a\\nsay b"');
  assert.equal(result.commands.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].message, /line break/);
});

test('reader: unknown escapes are kept as written and reported, not dropped', () => {
  const result = readCommands('Command:"say a\\qb"');
  assert.deepEqual(result.commands.map((c) => c.text), ['say a\\qb']);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].message, /\\q/);
  assert.deepEqual(decodeString('\\u12').warnings.length, 1);
});

test('reader: command text is preserved exactly (spacing, leading slash)', () => {
  assert.deepEqual(texts('Command:"  /say  hi  "'), ['  /say  hi  ']);
});

test('reader: a Command:"..." that sits inside another string is not read as a command', () => {
  // The generator's own output nests Command:\"...\" inside the setblock command string.
  const output = generate('say Hello, world!', { version: '26.3+', spawnHeight: 1, selfCleaning: true }).output;
  const result = readCommands(output);
  assert.deepEqual(result.commands.map((c) => c.text), [
    'say Hello, world!',
    'setblock ~ ~1 ~ command_block{Command:"fill ~ ~ ~ ~ ~-3 ~ air",auto:1}',
    'execute align xyz run kill @e[type=command_block_minecart,dy=0]',
  ]);
  assert.equal(result.skipped.length, 0);
});

test('reader: nested-looking text in other fields and quote styles is ignored', () => {
  const source =
    '{CustomName:\'{"text":"Command:\\"fake\\""}\',LastOutput:"Command:\\"also fake\\"",Command:"real"}';
  assert.deepEqual(texts(source), ['real']);
  assert.deepEqual(texts('{Command:"say Command:\\"inner\\" done"}'), ['say Command:"inner" done']);
});

test('reader: a recognisable copy of generator output round-trips every command faithfully', () => {
  const script = 'say "quoted"\ntellraw @a {"text":"a\\nb"}\nexecute as @a run say \\\\done';
  for (const selfCleaning of [false, true]) {
    const output = generate(script, { version: '26.3+', spawnHeight: 2, selfCleaning }).output;
    const read = texts(output);
    const original = parseScript(script).commands.map((c) => c.text);
    assert.deepEqual(read.slice(0, original.length), original, `selfCleaning=${selfCleaning}`);
    assert.equal(read.length, original.length + (selfCleaning ? 2 : 0));
  }
});

test('reader: warns when the cleanup commands this tool adds are read back in', () => {
  const output = generate('say hi', { version: '26.3+', spawnHeight: 1, selfCleaning: true }).output;
  const withCleanup = readCommands(output);
  assert.ok(withCleanup.warnings.some((w) => /Self-cleaning/.test(w.message)));
  const without = readCommands(generate('say hi', { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output);
  assert.equal(without.warnings.length, 0);
});

test('reader: malformed fields are skipped with reasons and the good ones still import', () => {
  const result = readCommands('{Command:"ok1"},{Command:5},{Command:},{Command:{}},{Command:""},{Command:"ok2"}');
  assert.deepEqual(result.commands.map((c) => c.text), ['ok1', 'ok2']);
  assert.equal(result.skipped.length, 4);
  assert.match(result.skipped[0].message, /not a quoted string/);
  assert.match(result.skipped[1].message, /no value/);
  assert.match(result.skipped[2].message, /compound or list/);
  assert.match(result.skipped[3].message, /empty/);
});

test('reader: an unterminated string and a field with nothing after it are reported', () => {
  const open = readCommands('{Command:"ok"},{Command:"never closed');
  assert.deepEqual(open.commands.map((c) => c.text), ['ok']);
  assert.match(open.skipped[0].message, /never closed/);
  const bare = readCommands('say hi Command:');
  assert.equal(bare.commands.length, 0);
  assert.match(bare.skipped[0].message, /no value/);
});

test('reader: a command that would be a comment in the script is skipped, not lost silently', () => {
  const result = readCommands('Command:"# note"');
  assert.equal(result.commands.length, 0);
  assert.match(result.skipped[0].message, /comment/);
});

test('reader: text that sits inside another string (escaped copy) is explained, not misread', () => {
  const result = readCommands('Command:\\"say hi\\"');
  assert.equal(result.commands.length, 0);
  assert.equal(result.skipped.length, 1);
  assert.match(result.skipped[0].message, /backslash/);
});

test('reader: empty or whitespace-only input is an error, never an import', () => {
  for (const source of ['', '   ', '\n\t\n']) {
    const result = readCommands(source);
    assert.ok(result.error, JSON.stringify(source));
    assert.equal(result.commands.length, 0);
  }
});

test('reader: text with no Command fields finds nothing and skips nothing', () => {
  const result = readCommands('Just some notes: "say hi" and {a:1}');
  assert.equal(result.error, null);
  assert.equal(result.commands.length, 0);
  assert.equal(result.skipped.length, 0);
});

test('reader: unrelated fields are never imported', () => {
  const source =
    '{CustomName:\'"Command"\',LastOutput:"say no",command:"say lower",Commands:"x",Command2:"y",CommandStats:{},TrackOutput:1b,auto:1b,Command:"say yes"}';
  assert.deepEqual(texts(source), ['say yes']);
});

test('reader: prose around the data does not confuse it, including apostrophes', () => {
  assert.deepEqual(texts("don't worry, here it is: {Command:\"say ok\"} and that's all"), ['say ok']);
});

test('reader: /data get output, JSON keys and item data all work', () => {
  assert.deepEqual(texts('{Command: "say hi", LastOutput: \'{"text":"hi"}\', auto: 0b, powered: 0b}'), ['say hi']);
  assert.deepEqual(texts('{"Command":"say json"}'), ['say json']);
  assert.deepEqual(texts("{'Command':'say single'}"), ['say single']);
  assert.deepEqual(texts('give @p command_block[block_entity_data={id:command_block,Command:"say item"}]'), ['say item']);
  assert.deepEqual(texts('give @p command_block{BlockEntityTag:{Command:"say old"}}'), ['say old']);
});

test('reader: bare Command lines pasted one per line', () => {
  assert.deepEqual(texts('Command:"say 1"\nCommand:"say 2"'), ['say 1', 'say 2']);
});

test('reader: very long commands import with a warning', () => {
  const long = `say ${'x'.repeat(32_600)}`;
  const result = readCommands(`Command:"${long}"`);
  assert.equal(result.commands.length, 1);
  assert.match(result.warnings[0].message, /32,500/);
});

test('reader: huge input is refused', () => {
  const result = readCommands('x'.repeat(1_000_001));
  assert.ok(result.error);
});

test('merge: append keeps existing commands first and the read order after', () => {
  const commands = [
    { text: 'say b', line: 1 },
    { text: 'say c', line: 2 },
  ];
  assert.equal(mergeIntoScript('say a', commands, 'append'), 'say a\nsay b\nsay c');
  assert.equal(mergeIntoScript('say a\n\n', commands, 'append'), 'say a\nsay b\nsay c');
  assert.equal(mergeIntoScript('say a', commands, 'replace'), 'say b\nsay c');
  assert.equal(mergeIntoScript('   \n', commands, 'append'), 'say b\nsay c');
});

test('merge: the merged script parses back to the same commands in order', () => {
  const read = readCommands('{Command:"say 2"},{Command:"say 3"}').commands;
  const merged = mergeIntoScript('say 1', read, 'append');
  assert.deepEqual(parseScript(merged).commands.map((c) => c.text), ['say 1', 'say 2', 'say 3']);
});

test('merge: default mode replaces an untouched or empty script and appends to real work', () => {
  assert.equal(defaultImportMode('say Hello, world!', 'say Hello, world!', 1), 'replace');
  assert.equal(defaultImportMode('', 'say Hello, world!', 0), 'replace');
  assert.equal(defaultImportMode('say mine', 'say Hello, world!', 1), 'append');
});

test('reader: the 26.2 output reads back the same commands as the 26.3+ output', () => {
  const script = 'say "quoted"\nsay two';
  for (const selfCleaning of [false, true]) {
    const old = texts(generate(script, { version: '1.21.5-26.2', spawnHeight: 1, selfCleaning }).output);
    const current = texts(generate(script, { version: '26.3+', spawnHeight: 1, selfCleaning }).output);
    assert.deepEqual(old, current, `selfCleaning=${selfCleaning}`);
  }
});

// ---------- carriers: what a Command field belongs to ----------

/** @param {string} source */
const carriers = (source) => readCommands(source).commands.map((c) => [c.carrier, c.auto]);

test('carrier: a command block minecart is a minecart (1.12 spelling too)', () => {
  assert.deepEqual(carriers('{id:command_block_minecart,Command:"say a"}'), [['minecart', null]]);
  assert.deepEqual(carriers('{id:"minecraft:command_block_minecart",Command:"say a"}'), [['minecart', null]]);
  assert.deepEqual(carriers('{id:commandblock_minecart,Command:"say a"}'), [['minecart', null]]);
});

test('carrier: a command block entity is its block, with its auto flag', () => {
  assert.deepEqual(carriers('{id:"minecraft:command_block",Command:"a",auto:1b}'), [['command_block', true]]);
  assert.deepEqual(carriers('{id:chain_command_block,Command:"a",auto:0b}'), [['chain_command_block', false]]);
  assert.deepEqual(carriers('{id:repeating_command_block,Command:"a"}'), [['repeating_command_block', null]]);
  assert.deepEqual(carriers('{id:command_block,Command:"a",auto:true}'), [['command_block', true]]);
});

test('carrier: falling command blocks are read in every block state form', () => {
  // 26.2 object form
  assert.deepEqual(carriers('{id:falling_block,BlockState:{Name:chain_command_block},TileEntityData:{Command:"a",auto:1b}}'), [['chain_command_block', true]]);
  // 26.3 object form (id / properties)
  assert.deepEqual(carriers('{id:falling_block,BlockState:{id:"minecraft:command_block",properties:{facing:"up"}},TileEntityData:{Command:"a"}}'), [['command_block', null]]);
  // 26.3 compact form
  assert.deepEqual(carriers('{id:falling_block,BlockState:chain_command_block,TileEntityData:{Command:"a",auto:0b}}'), [['chain_command_block', false]]);
  // 1.12
  assert.deepEqual(carriers('{id:falling_block,Block:repeating_command_block,TileEntityData:{Command:"a"}}'), [['repeating_command_block', null]]);
});

test('carrier: each command takes the carrier of its own compound, not a sibling', () => {
  const source = '[{id:command_block_minecart,Command:"m"},{id:falling_block,BlockState:chain_command_block,TileEntityData:{Command:"c",auto:1b}},{id:command_block_minecart,Command:"n"}]';
  assert.deepEqual(carriers(source), [['minecart', null], ['chain_command_block', true], ['minecart', null]]);
});

test('carrier: unknown when the text does not say, and unrelated ids are ignored', () => {
  assert.deepEqual(carriers('{Command:"a"}'), [[null, null]]);
  assert.deepEqual(carriers('Command:"a"'), [[null, null]]);
  assert.deepEqual(carriers('{id:armor_stand,Command:"a"}'), [[null, null]]);
});

test('carrier: a generated one-command is all minecarts, in every version', () => {
  for (const version of ['26.3+', '1.21.5-26.2', '1.12-1.12.2']) {
    const out = generate('say a\nsay b', { version, spawnHeight: 1, selfCleaning: true }).output;
    const read = readCommands(out).commands;
    assert.equal(read.length, 4, version);
    assert.ok(read.every((c) => c.carrier === 'minecart'), version);
  }
});

// ---------- nested one-commands ----------

/** A summon set whose minecarts run the given commands. */
const layer = (/** @type {string[]} */ commands) =>
  generate(commands.join('\n'), { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output;

test('nested: by default a nested summon stays one command', () => {
  const outer = generate(layer(['say deep 1', 'say deep 2']), { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output;
  const result = readCommands(outer);
  assert.equal(result.commands.length, 1);
  assert.ok(result.commands[0].text.startsWith('summon falling_block'));
  assert.equal(result.nestedSets, 0);
});

test('nested: openNested replaces the summon by the commands inside it, in order', () => {
  const outer = generate(`say before\n${layer(['say deep 1', 'say deep 2'])}\nsay after`, { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output;
  const result = readCommands(outer, { openNested: true });
  assert.deepEqual(result.commands.map((c) => c.text), ['say before', 'say deep 1', 'say deep 2', 'say after']);
  assert.deepEqual(result.commands.map((c) => c.depth ?? 0), [0, 1, 1, 0]);
  assert.equal(result.nestedSets, 1);
  assert.ok(result.commands.every((c) => c.carrier === 'minecart'));
});

test('nested: layers inside layers are opened, and each is counted', () => {
  const inner = layer(['say innermost']);
  const middle = layer([inner, 'say middle']);
  const outer = generate(middle, { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output;
  const result = readCommands(outer, { openNested: true });
  assert.deepEqual(result.commands.map((c) => c.text), ['say innermost', 'say middle']);
  assert.equal(result.nestedSets, 2);
});

test('nested: readInner keeps the outer command and adds Command values written inside it', () => {
  const outer = generate('summon command_block_minecart ~ ~ ~ {Command:"say inner"}\nsay plain', { version: '26.3+', spawnHeight: 1, selfCleaning: false }).output;
  const plain = readCommands(outer);
  assert.deepEqual(plain.commands.map((c) => c.text), ['summon command_block_minecart ~ ~ ~ {Command:"say inner"}', 'say plain']);
  const inner = readCommands(outer, { readInner: true });
  assert.deepEqual(inner.commands.map((c) => c.text), ['summon command_block_minecart ~ ~ ~ {Command:"say inner"}', 'say inner', 'say plain']);
  assert.equal(inner.nestedSets, 0);
});

test('nested: the depth guard stops runaway nesting with a warning and still returns', () => {
  let text = layer(['say bottom']);
  for (let i = 0; i < 15; i++) text = layer([text]);
  const result = readCommands(text, { openNested: true });
  assert.equal(result.error, null);
  assert.ok(result.commands.length >= 1);
  assert.ok(result.warnings.some((w) => /levels deep/.test(w.message)), result.warnings.map((w) => w.message).join('|'));
});

test('nested: a summon with no commands inside is kept as the command it is', () => {
  const result = readCommands('{id:command_block_minecart,Command:"summon falling_block ~ ~1 ~ {BlockState:stone}"}', { openNested: true });
  assert.deepEqual(result.commands.map((c) => c.text), ['summon falling_block ~ ~1 ~ {BlockState:stone}']);
  assert.equal(result.nestedSets, 0);
});
