// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MATCHES, buildMatcher, expandReplacement, findAll, lineOf, replaceAll, replaceOne } from './find-replace.js';

/** @param {string} q @param {import('./find-replace.js').FindOptions} [o] */
const matcher = (q, o) => {
  const r = buildMatcher(q, o);
  assert.ok(r.ok && r.matcher, q);
  return /** @type {import('./find-replace.js').Matcher} */ (/** @type {any} */ (r).matcher);
};
const at = (/** @type {string} */ text, /** @type {string} */ q, /** @type {any} */ o) => findAll(text, matcher(q, o)).matches.map((m) => m.index);

test('find: plain text is literal, so punctuation needs no escaping', () => {
  assert.deepEqual(at('a.b a+b a.b', 'a.b'), [0, 8]);
  assert.deepEqual(at('say $1 (x) [y]', '(x)'), [7]);
  assert.deepEqual(at('@a and @e', '@a'), [0]);
});

test('find: case is ignored unless Match case is on', () => {
  assert.deepEqual(at('Say say SAY', 'say'), [0, 4, 8]);
  assert.deepEqual(at('Say say SAY', 'say', { matchCase: true }), [4]);
});

test('find: whole word skips matches inside longer words, and works around symbols', () => {
  assert.deepEqual(at('say sayhi hisay say', 'say', { wholeWord: true }), [0, 16]);
  assert.deepEqual(at('tp @a ~ ~ ~\ntp @aa', '@a', { wholeWord: true }), [3]);
  assert.deepEqual(at('x_1 x', 'x', { wholeWord: true }), [4], 'an underscore or digit joins a word');
});

test('find: regular expressions, with ^ and $ at every line', () => {
  assert.deepEqual(at('say a\ntp b\nsay c', '^say', { regex: true }), [0, 11]);
  assert.deepEqual(at('say a\ntp b', 'b$', { regex: true }), [9]);
  assert.deepEqual(at('x1 x22 x', 'x\\d+', { regex: true }), [0, 3]);
});

test('find: empty matches are never counted, so patterns like a* cannot hang', () => {
  assert.deepEqual(at('baab', 'a*', { regex: true }), [1]);
  assert.deepEqual(at('abc', '^', { regex: true }), []);
  assert.deepEqual(at('', 'x'), []);
});

test('find: an empty query means no search, and a bad pattern explains itself', () => {
  assert.deepEqual(buildMatcher(''), { ok: true, matcher: null });
  const bad = buildMatcher('(', { regex: true });
  assert.equal(bad.ok, false);
  assert.match(/** @type {any} */ (bad).error, /Not a valid regular expression/);
  assert.equal(buildMatcher('x'.repeat(501)).ok, false);
  assert.equal(buildMatcher('(', { regex: false }).ok, true, 'a bracket is only special in regex mode');
});

test('find: stops at the match limit and says so', () => {
  const text = 'a '.repeat(MAX_MATCHES + 50);
  const { matches, truncated } = findAll(text, matcher('a'));
  assert.equal(matches.length, MAX_MATCHES);
  assert.equal(truncated, true);
});

test('replace all: plain text replaces literally, including $ and backslashes', () => {
  const r = replaceAll('say a\nsay b', matcher('say'), 'tellraw $1 \\n $&');
  assert.deepEqual(r, { text: 'tellraw $1 \\n $& a\ntellraw $1 \\n $& b', count: 2 });
  assert.deepEqual(replaceAll('abc', matcher('z'), 'y'), { text: 'abc', count: 0 });
  assert.deepEqual(replaceAll('aaa', matcher('a'), ''), { text: '', count: 3 }, 'replacing with nothing deletes');
});

test('replace all: regular expressions use $1, $&, $$ and named groups', () => {
  const m = matcher('(\\w+) (\\d+)', { regex: true });
  assert.equal(replaceAll('give 64 and take 8', m, '$2x $1').text, '64x give and 8x take');
  assert.equal(replaceAll('tp 5', matcher('\\d', { regex: true }), '[$&]$$').text, 'tp [5]$');
  assert.equal(replaceAll('k=v', matcher('(?<k>\\w)=(?<v>\\w)', { regex: true }), '$<v>=$<k>').text, 'v=k');
  assert.equal(replaceAll('ab', matcher('(a)', { regex: true }), '$2$').text, '$2$b', 'a group that does not exist stays as written');
});

test('replace all: matches the same results as String.replace for regular expressions', () => {
  const cases = [
    ['x1 y22 z333', '([a-z])(\\d+)', '$2$1'],
    ['hello world', 'o', '0'],
    ['a-b-c', '-', '$&$&'],
  ];
  for (const [text, pattern, replacement] of cases) {
    assert.equal(replaceAll(text, matcher(pattern, { regex: true }), replacement).text, text.replace(new RegExp(pattern, 'gi'), replacement));
  }
});

test('replace one: replaces just that match and says where to carry on', () => {
  const m = matcher('say');
  const found = findAll('say a say b', m).matches[1];
  assert.deepEqual(replaceOne('say a say b', m, 'tell', found), { text: 'say a tell b', end: 10 });
  const group = matcher('(\\w)=(\\w)', { regex: true });
  const f = findAll('a=b c=d', group).matches[1];
  assert.equal(replaceOne('a=b c=d', group, '$2=$1', f).text, 'a=b d=c');
});

test('expandReplacement: $ with nothing special after it is kept, and before/after text expand like String.replace', () => {
  const text = 'axb';
  const match = /(x)/.exec(text);
  assert.ok(match);
  if (!match) return;
  assert.equal(expandReplacement('cost $', match, text), 'cost $');
  assert.equal(expandReplacement('$x $ $9', match, text), '$x $ $9');
  assert.equal(expandReplacement("[$`|$']", match, text), "[a|b]");
  assert.equal(text.replace(/(x)/, "[$`|$']"), `a${expandReplacement("[$`|$']", match, text)}b`);
});

test('lineOf: counts lines from 1', () => {
  assert.equal(lineOf('a\nb\nc', 0), 1);
  assert.equal(lineOf('a\nb\nc', 2), 2);
  assert.equal(lineOf('a\nb\nc', 4), 3);
});
