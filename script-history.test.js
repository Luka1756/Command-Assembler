// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createScriptHistory } from './script-history.js';

test('history: undo and redo walk back and forward through changes', () => {
  const h = createScriptHistory();
  h.reset('a');
  h.record('ab', 2, 2, 'edit', 0);
  h.record('abc', 3, 3, 'edit', 1);
  h.record('abcd', 4, 4, 'edit', 2);
  assert.equal(h.depth(), 3);
  assert.equal(h.undo()?.value, 'abc');
  assert.equal(h.undo()?.value, 'ab');
  assert.equal(h.undo()?.value, 'a');
  assert.equal(h.undo(), null);
  assert.equal(h.canUndo(), false);
  assert.equal(h.redo()?.value, 'ab');
  assert.equal(h.redo()?.value, 'abc');
  assert.equal(h.redo()?.value, 'abcd');
  assert.equal(h.redo(), null);
});

test('history: undo works at least twice in a row after two conversions', () => {
  const h = createScriptHistory();
  h.reset('say a\nsay b');
  h.record('setblock A\nsay b', 0, 0, 'edit', 10);
  h.record('setblock A\nsetblock B', 0, 0, 'edit', 11);
  assert.equal(h.undo()?.value, 'setblock A\nsay b');
  assert.equal(h.undo()?.value, 'say a\nsay b');
});

test('history: a burst of typing is one step, a pause starts a new one', () => {
  const h = createScriptHistory({ mergeMs: 1000 });
  h.reset('');
  h.record('s', 1, 1, 'type', 0);
  h.record('sa', 2, 2, 'type', 200);
  h.record('say', 3, 3, 'type', 400);
  assert.equal(h.depth(), 1, 'three keystrokes, one step');
  h.record('say h', 5, 5, 'type', 2500); // paused
  assert.equal(h.depth(), 2);
  assert.equal(h.undo()?.value, 'say');
  assert.equal(h.undo()?.value, '');
});

test('history: an edit (paste, replace, conversion) is never merged into typing', () => {
  const h = createScriptHistory();
  h.reset('');
  h.record('a', 1, 1, 'type', 0);
  h.record('a', 1, 1, 'type', 10); // same text: nothing recorded
  h.record('ab', 2, 2, 'edit', 20);
  h.record('abc', 3, 3, 'type', 30);
  assert.equal(h.depth(), 3);
});

test('history: a change after undoing ends the redo trail', () => {
  const h = createScriptHistory();
  h.reset('1');
  h.record('2', 1, 1, 'edit', 0);
  h.record('3', 1, 1, 'edit', 1);
  h.undo();
  assert.equal(h.canRedo(), true);
  h.record('4', 1, 1, 'edit', 2);
  assert.equal(h.canRedo(), false);
  assert.equal(h.undo()?.value, '2');
});

test('history: only the caret moving is not a step, but the caret is remembered', () => {
  const h = createScriptHistory();
  h.reset('abc', 3);
  assert.equal(h.record('abc', 1, 1, 'type', 0), false);
  assert.equal(h.canUndo(), false);
  h.record('abcd', 4, 4, 'edit', 1);
  assert.deepEqual(h.undo(), { value: 'abc', start: 1, end: 1 });
});

test('history: the limit drops the oldest steps and keeps undo working', () => {
  const h = createScriptHistory({ limit: 5 });
  h.reset('0');
  for (let i = 1; i <= 20; i++) h.record(String(i), 0, 0, 'edit', i);
  assert.equal(h.depth(), 4);
  for (let i = 19; i >= 16; i--) assert.equal(h.undo()?.value, String(i));
  assert.equal(h.undo(), null);
});

test('history: reset forgets everything', () => {
  const h = createScriptHistory();
  h.reset('x');
  h.record('y', 0, 0, 'edit', 0);
  h.reset('z');
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
});
