import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeSnbtString } from './escape.js';
import { parseScript } from './parse.js';
import { generate } from './build.js';
import { MAX_COMMAND_CHARS } from './limits.js';
import { CHANNELS, KNOWN_CLEANUP_COMMANDS, PROFILES, PROFILE_LIST, compactBlockState, objectBlockState } from './profiles.js';

/** @type {import('./types').BuildSettings} */
const DEFAULTS = { version: '26.3+', spawnHeight: 1, selfCleaning: true };

// Output shown in the reference screenshot for `say Hello, world!`
// (26.3+, spawn height 1, self-cleaning on). The screenshot reports 382 characters.
const REFERENCE_OUTPUT =
  'summon falling_block ~ ~1 ~ {BlockState:redstone_block,Passengers:[' +
  '{id:falling_block,BlockState:activator_rail},' +
  '{id:command_block_minecart,Command:"say Hello, world!"},' +
  '{id:command_block_minecart,Command:"setblock ~ ~1 ~ command_block{Command:\\"fill ~ ~ ~ ~ ~-3 ~ air\\",auto:1}"},' +
  '{id:command_block_minecart,Command:"execute align xyz run kill @e[type=command_block_minecart,dy=0]"}]}';

test('escape: backslashes are doubled before quotes are escaped', () => {
  assert.equal(escapeSnbtString('say "hi"'), 'say \\"hi\\"');
  assert.equal(escapeSnbtString('a\\b'), 'a\\\\b');
  assert.equal(escapeSnbtString('\\"'), '\\\\\\"');
  assert.equal(escapeSnbtString('plain'), 'plain');
});

test('parse: skips blank lines and # comments, trims, strips one leading slash', () => {
  const { commands, diagnostics } = parseScript('# note\n\n  say one  \n/say two\r\n   \n#another\n//x');
  assert.deepEqual(
    commands.map((c) => [c.line, c.text]),
    [
      [3, 'say one'],
      [4, 'say two'],
      [7, '/x'],
    ],
  );
  assert.equal(diagnostics.length, 0);
});

test('parse: lone slash and control characters are errors with line numbers', () => {
  const { commands, diagnostics } = parseScript('say ok\n/\nsay bad\u0001');
  assert.equal(commands.length, 1);
  assert.deepEqual(
    diagnostics.map((d) => [d.severity, d.line]),
    [
      ['error', 2],
      ['error', 3],
    ],
  );
});

test('parse: trailing backslash is a warning, command kept', () => {
  const { commands, diagnostics } = parseScript('say hi\\');
  assert.equal(commands.length, 1);
  assert.equal(diagnostics[0].severity, 'warning');
  assert.equal(diagnostics[0].line, 1);
});

test('generate: matches the reference output and its reported 382 characters', () => {
  const result = generate('say Hello, world!', DEFAULTS);
  assert.equal(result.ok, true);
  assert.equal(result.output, REFERENCE_OUTPUT);
  assert.equal(result.outputLength, 382);
  assert.equal(result.commandCount, 1);
  assert.equal(result.commandChars, 17);
  assert.equal(result.chainBlocks, 0);
});

test('profiles: release and snapshot are distinct channels and every profile is grouped', () => {
  assert.equal(PROFILES['26.3+'].channel, 'release');
  assert.equal(PROFILES['26.4-snapshot-4'].channel, 'snapshot');
  assert.notEqual(PROFILES['26.3+'].label, PROFILES['26.4-snapshot-4'].label);
  const grouped = new Set(CHANNELS.map((channel) => channel.id));
  for (const profile of PROFILE_LIST) assert.ok(grouped.has(profile.channel), profile.id);
  for (const [id, profile] of Object.entries(PROFILES)) assert.equal(profile.id, id);
});

test('profiles: the snapshot profile is selected by the generator and the release profile is unchanged', () => {
  const release = generate('say Hello, world!', DEFAULTS);
  const snapshot = generate('say Hello, world!', { ...DEFAULTS, version: '26.4-snapshot-4' });
  assert.equal(release.profileId, '26.3+');
  assert.equal(snapshot.profileId, '26.4-snapshot-4');
  assert.equal(release.output, REFERENCE_OUTPUT);
  assert.equal(release.outputLength, 382);
  // Snapshot 4's notes list no change to this syntax, so its output matches 26.3+.
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.output, REFERENCE_OUTPUT);
});

test('profiles: snapshot respects spawn height and self-cleaning like any other profile', () => {
  const settings = { version: /** @type {const} */ ('26.4-snapshot-4'), spawnHeight: 7, selfCleaning: false };
  const { output } = generate('say x', settings);
  assert.ok(output.startsWith('summon falling_block ~ ~7 ~ {'));
  assert.ok(!output.includes('setblock'));
});

test('profiles: an unknown version still reports no profile', () => {
  const result = generate('say x', /** @type {any} */ ({ ...DEFAULTS, version: '26.4-snapshot-5' }));
  assert.equal(result.ok, false);
  assert.equal(result.profileId, null);
});

test('generate: commands keep script order, between the rail and the cleanup', () => {
  const { output } = generate('say one\nsay two\nsay three', DEFAULTS);
  const one = output.indexOf('"say one"');
  const two = output.indexOf('"say two"');
  const three = output.indexOf('"say three"');
  const cleanup = output.indexOf('setblock');
  assert.ok(output.indexOf('activator_rail') < one && one < two && two < three && three < cleanup);
});

test('generate: quotes and backslashes in commands are escaped', () => {
  const { output, ok } = generate('tellraw @a {"text":"a\\nb"}', DEFAULTS);
  assert.equal(ok, true);
  assert.ok(output.includes('Command:"tellraw @a {\\"text\\":\\"a\\\\nb\\"}"'));
});

test('generate: self-cleaning off omits the cleanup minecarts', () => {
  const { output } = generate('say hi', { ...DEFAULTS, selfCleaning: false });
  assert.ok(!output.includes('setblock'));
  assert.ok(!output.includes('kill'));
  assert.ok(output.endsWith('Command:"say hi"}]}'));
});

test('generate: spawn height drives the summon position', () => {
  assert.ok(generate('say x', { ...DEFAULTS, spawnHeight: 0 }).output.startsWith('summon falling_block ~ ~ ~ {'));
  assert.ok(generate('say x', { ...DEFAULTS, spawnHeight: 12 }).output.startsWith('summon falling_block ~ ~12 ~ {'));
  // WebSim allows spawning below the player, down to -16.
  assert.ok(generate('say x', { ...DEFAULTS, spawnHeight: -16 }).output.startsWith('summon falling_block ~ ~-16 ~ {'));
});

test('generate: invalid spawn heights are rejected', () => {
  for (const spawnHeight of [-17, 256, 1.5, Number.NaN]) {
    const result = generate('say x', { ...DEFAULTS, spawnHeight });
    assert.equal(result.ok, false, String(spawnHeight));
    assert.equal(result.output, '');
    assert.match(result.diagnostics[0].message, /Spawn height/);
  }
});

test('generate: empty or comment-only scripts give an error, not output', () => {
  for (const script of ['', '   \n\n', '# only a comment']) {
    const result = generate(script, DEFAULTS);
    assert.equal(result.ok, false);
    assert.equal(result.output, '');
    assert.match(result.diagnostics[0].message, /at least one command/);
  }
});

test('generate: a line error blocks output entirely', () => {
  const result = generate('say fine\n/', DEFAULTS);
  assert.equal(result.ok, false);
  assert.equal(result.output, '');
});

test('generate: unsupported version is rejected', () => {
  const result = generate('say x', /** @type {any} */ ({ ...DEFAULTS, version: '1.12' }));
  assert.equal(result.ok, false);
  assert.match(result.diagnostics[0].message, /Unsupported/);
});

test('generate: output over the command block limit is an error', () => {
  const script = Array.from({ length: 400 }, () => `say ${'x'.repeat(95)}`).join('\n');
  const result = generate(script, DEFAULTS);
  assert.equal(result.ok, false);
  assert.ok(result.outputLength > MAX_COMMAND_CHARS);
  assert.match(result.diagnostics.at(-1)?.message ?? '', /32,500/);
});

test('generate: output at the limit is accepted', () => {
  // Grow one command until the output is exactly the limit.
  const base = generate('say x', DEFAULTS).outputLength;
  const filler = 'x'.repeat(MAX_COMMAND_CHARS - base);
  const result = generate(`say x${filler}`, DEFAULTS);
  assert.equal(result.outputLength, MAX_COMMAND_CHARS);
  assert.equal(result.ok, true);
  assert.equal(generate(`say x${filler}x`, DEFAULTS).ok, false);
});

// ---------- Older versions: BlockState objects (1.13 to 26.2) and the 1.12 legacy form ----------

// 26.3 Snapshot 7 renamed Name -> id and Properties -> properties and added the compact form, so every version
// before it writes BlockState as {Name:...}. Time:1 is written before 26.3. Entity ids stay `id`.
// These strings were also compared, for every version and setting, against the WebSim tool's own generator.
const OBJECT_STATE_RANGES = /** @type {const} */ (['1.21.5-26.2', '1.20-1.21.4', '1.19-1.19.4', '1.13-1.18.2']);

const REFERENCE_OUTPUT_OBJECT_STATE =
  'summon falling_block ~ ~1 ~ {BlockState:{Name:redstone_block},Time:1,Passengers:[' +
  '{id:falling_block,BlockState:{Name:activator_rail},Time:1},' +
  '{id:command_block_minecart,Command:"say Hello, world!"},' +
  '{id:command_block_minecart,Command:"setblock ~ ~1 ~ command_block{Command:\\"fill ~ ~ ~ ~ ~-3 ~ air\\",auto:1}"},' +
  '{id:command_block_minecart,Command:"execute align xyz run kill @e[type=command_block_minecart,dy=0]"}]}';

const REFERENCE_OUTPUT_1_12 =
  'summon falling_block ~ ~1 ~ {Block:redstone_block,Time:1,Passengers:[' +
  '{id:falling_block,Block:activator_rail,Time:1},' +
  '{id:commandblock_minecart,Command:"say Hello, world!"},' +
  '{id:commandblock_minecart,Command:"setblock ~ ~1 ~ command_block 0 replace {Command:\\"fill ~ ~ ~ ~ ~-3 ~ air\\",auto:1b}"},' +
  '{id:commandblock_minecart,Command:"kill @e[type=commandblock_minecart,r=2]"}]}';

for (const version of OBJECT_STATE_RANGES) {
  test(`${version}: BlockState is an object with Name, Time:1 is written, and entity ids keep id`, () => {
    const result = generate('say Hello, world!', { ...DEFAULTS, version });
    assert.equal(result.ok, true);
    assert.equal(result.profileId, version);
    assert.equal(result.output, REFERENCE_OUTPUT_OBJECT_STATE);
    assert.ok(!result.output.includes('BlockState:redstone_block'), 'no compact form before 26.3');
    assert.ok(!result.output.includes('BlockState:activator_rail'), 'no compact form before 26.3');
  });
}

test('1.12: legacy ids, Block key, numeric data and the legacy cleanup commands', () => {
  const result = generate('say Hello, world!', { ...DEFAULTS, version: '1.12-1.12.2' });
  assert.equal(result.ok, true);
  assert.equal(result.output, REFERENCE_OUTPUT_1_12);
  assert.ok(!result.output.includes('command_block_minecart'), '1.12 calls it commandblock_minecart');
  assert.ok(!result.output.includes('execute'), '1.12 has no execute align');
});

test('older versions: only the block state, Time and cleanup differ from 26.3+; the commands are identical', () => {
  const current = generate('say a\nsay b', { ...DEFAULTS, selfCleaning: false }).output;
  const normalise = (/** @type {string} */ out) =>
    out.replaceAll(',Time:1', '').replaceAll('BlockState:{Name:redstone_block}', 'BS').replaceAll('BlockState:redstone_block', 'BS')
      .replaceAll('BlockState:{Name:activator_rail}', 'RAIL').replaceAll('BlockState:activator_rail', 'RAIL');
  for (const version of OBJECT_STATE_RANGES) {
    assert.equal(normalise(generate('say a\nsay b', { ...DEFAULTS, version, selfCleaning: false }).output), normalise(current), version);
  }
});

test('older versions: spawn height and self-cleaning are respected, and the 26.3+ reference output is untouched', () => {
  for (const version of ['1.21.5-26.2', '1.12-1.12.2']) {
    const { output } = generate('say x', { version, spawnHeight: 7, selfCleaning: false });
    assert.ok(output.startsWith('summon falling_block ~ ~7 ~ {'), version);
    assert.ok(!output.includes('setblock'), version);
  }
  assert.equal(generate('say Hello, world!', DEFAULTS).output, REFERENCE_OUTPUT);
});

test('older versions: release profiles with distinct labels; 26.3+ stays first (the default)', () => {
  const labels = new Set(PROFILE_LIST.map((profile) => profile.label));
  assert.equal(labels.size, PROFILE_LIST.length, 'labels are unique');
  for (const id of [...OBJECT_STATE_RANGES, '1.12-1.12.2']) assert.equal(PROFILES[id].channel, 'release');
  assert.equal(PROFILE_LIST[0].id, '26.3+');
});

test('cleanup commands of every profile are recognised by the Command Reader', () => {
  for (const profile of PROFILE_LIST) for (const command of profile.cleanupCommands) assert.ok(KNOWN_CLEANUP_COMMANDS.has(command), profile.id);
});

test('block states: Name/Properties in the object form, id/properties in the compact form', () => {
  assert.equal(objectBlockState('redstone_block'), '{Name:redstone_block}');
  assert.equal(objectBlockState('activator_rail', { powered: 'true', shape: 'north_south' }),
    '{Name:activator_rail,Properties:{powered:"true",shape:"north_south"}}');
  assert.equal(objectBlockState('stone', {}), '{Name:stone}');
  assert.equal(compactBlockState('redstone_block'), 'redstone_block');
  assert.equal(compactBlockState('activator_rail', { powered: 'true' }), '{id:activator_rail,properties:{powered:"true"}}');
});
