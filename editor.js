// @ts-check
import { MAX_SCRIPT_CHARS } from './limits.js';
import { button, createStatus, el, formatNumber, input, select, textarea } from './dom.js';
import { parseScript } from './parse.js';
import { DEFAULT_START, ROW_SHAPES, chainRows, formatRowSelection, parseRowSelection } from './chain-rows.js';
import { buildMatcher, findAll, lineOf, replaceAll, replaceOne } from './find-replace.js';
import { createScriptHistory } from './script-history.js';

/** @typedef {import('./types').GenerateResult} GenerateResult */

/** Keep in sync with --code-lh in components.css. */
const LINE_HEIGHT = 24;
const MAX_IMPORT_BYTES = 1_000_000;

/**
 * Script editor: textarea + line-number gutter, wrap toggle and .mcfunction import.
 * @param {HTMLElement} root
 * @param {ReturnType<typeof import('./store.js').createStore>} store
 * @param {{ onGenerate: () => void, confirmReplace: () => boolean }} options
 */
export function initEditor(root, store, { onGenerate, confirmReplace }) {
  const code = textarea(root, '#code');
  const gutter = el(root, '#gutter');
  const mirror = el(root, '#mirror');
  const wrapSelect = select(root, '#wrap');
  const importButton = button(root, '#import-btn');
  const fileInput = input(root, '#import-file');
  const stats = el(root, '#script-stats');
  const setStatus = createStatus(el(root, '#script-status'));
  const bands = el(root, '#row-bands-inner');
  const selectToggle = button(root, '#select-rows');
  const drawer = el(root, '#rows-drawer');
  const rowsSummary = el(root, '#rows-summary');
  const rowsInput = input(root, '#rows-input');
  const rowsShape = select(root, '#rows-shape');
  const rowsStart = input(root, '#rows-start');
  const applyButton = button(root, '#rows-apply');
  const allButton = button(root, '#rows-all');
  const noneButton = button(root, '#rows-none');
  const rowsError = el(root, '#rows-error');
  const panel = el(root, '#script');
  const editorBox = el(root, '.editor');
  const undoBtn = button(root, '#script-undo');
  const redoBtn = button(root, '#script-redo');
  const findToggle = button(root, '#find-toggle');
  const findDrawer = el(root, '#find-drawer');
  const findInput = input(root, '#find-input');
  const replaceInput = input(root, '#replace-input');
  const caseToggle = button(root, '#find-case');
  const wordToggle = button(root, '#find-word');
  const regexToggle = button(root, '#find-regex');
  const prevButton = button(root, '#find-prev');
  const nextButton = button(root, '#find-next');
  const replaceOneButton = button(root, '#replace-one');
  const replaceAllButton = button(root, '#replace-all');
  const findCount = el(root, '#find-count');
  const findError = el(root, '#find-error');

  let wrapOn = false;
  /** @type {Set<number>} */
  let errorLines = new Set();

  // ---------- row selection ----------
  let selecting = false;
  /** Rows (1-based) chosen for conversion into command blocks. */
  /** @type {Set<number>} */
  let selected = new Set();
  /** Rows that hold a command: the only rows that can be chosen. */
  /** @type {Set<number>} */
  let commandRows = new Set();
  /** The row last clicked, the start of a Shift-click range. */
  let anchor = 0;
  /** Row count when the selection was made; a different count means rows moved, so the selection is dropped. */
  let selectedLineCount = 0;
  /** Rows that hold a match of the search, and the row of the match that is selected. */
  /** @type {Set<number>} */
  let findRows = new Set();
  let currentRow = 0;
  /** @type {import('./find-replace.js').Match[]} */
  let findMatches = [];
  /** Top and height of every row in pixels, from the first row. Kept for the bands and for revealing a row. */
  /** @type {number[]} */
  let rowTops = [];
  /** @type {number[]} */
  let rowHeights = [];
  /** True while the Rows box is being typed in, so it is not rewritten under the cursor. */
  let typingRows = false;
  /** An in-progress drag across row numbers. */
  /** @type {{ start: number, mode: 'add' | 'remove', base: Set<number>, lastY: number } | null} */
  let drag = null;
  let synced = false;
  const history = createScriptHistory();
  rowsShape.replaceChildren(...ROW_SHAPES.map((shape) => new Option(shape.label, shape.id)));
  rowsStart.value = DEFAULT_START;

  /** Heights of each logical line, accounting for soft wrapping. */
  function measureLines() {
    const lines = code.value.split('\n');
    if (!wrapOn) return lines.map(() => LINE_HEIGHT);

    mirror.style.width = `${code.clientWidth}px`;
    mirror.replaceChildren(
      ...lines.map((line) => {
        const row = document.createElement('div');
        row.textContent = line === '' ? '​' : line;
        return row;
      }),
    );
    return Array.from(mirror.children, (row) => Math.max(LINE_HEIGHT, /** @type {HTMLElement} */ (row).offsetHeight));
  }

  function renderGutter() {
    const heights = measureLines();
    rowHeights = heights;
    let top = 0;
    rowTops = heights.map((height) => {
      const at = top;
      top += height;
      return at;
    });
    commandRows = new Set(parseScript(code.value).commands.map((command) => command.line));
    // Rows can move when lines are added or removed; a selection made before that no longer points at the same rows.
    if (selected.size > 0 && heights.length !== selectedLineCount) selected = new Set();
    selected = new Set([...selected].filter((line) => commandRows.has(line)));

    gutter.replaceChildren(
      ...heights.map((height, index) => {
        const line = index + 1;
        const row = document.createElement('div');
        row.textContent = `${line}.`;
        row.dataset.line = String(line);
        row.style.height = `${height}px`;
        const classes = [];
        if (errorLines.has(line)) classes.push('has-error');
        if (selecting && commandRows.has(line)) classes.push('is-selectable');
        if (selected.has(line)) classes.push('is-selected');
        row.className = classes.join(' ');
        return row;
      }),
    );
    gutter.classList.toggle('is-selecting', selecting);
    renderBands();
    gutter.scrollTop = code.scrollTop;
    renderDrawer();
    renderHistoryButtons();
    if (!findDrawer.hidden) refreshFind();
  }

  /** A tint behind each line that holds a match, the line of the current match, and each chosen row. */
  function renderBands() {
    /** @param {number} line @param {string} className */
    const band = (line, className) => {
      const node = document.createElement('div');
      node.className = className;
      node.style.top = `${16 + rowTops[line - 1]}px`;
      node.style.height = `${rowHeights[line - 1]}px`;
      return node;
    };
    bands.replaceChildren(
      ...[...findRows].filter((line) => line <= rowHeights.length).map((line) => band(line, line === currentRow ? 'find-band is-current' : 'find-band')),
      ...[...selected].map((line) => band(line, 'select-band')),
    );
    bands.style.transform = `translateY(${-code.scrollTop}px)`;
  }

  function renderHistoryButtons() {
    undoBtn.disabled = !history.canUndo();
    redoBtn.disabled = !history.canRedo();
  }

  function renderDrawer() {
    drawer.hidden = !selecting;
    selectToggle.setAttribute('aria-pressed', String(selecting));
    selectToggle.textContent = selecting ? 'Done selecting' : 'Select rows';
    // While a drag is going the text above the script must not change: if its height changed the script would jump
    // under the pointer and the drag would pick up the wrong row. It is updated when the pointer is released.
    if (!selecting || drag) return;
    const count = selected.size;
    rowsSummary.textContent =
      count === 0
        ? 'Click row numbers to choose rows, drag across them to choose many, Shift-click for a range, or type them below.'
        : `${count} ${count === 1 ? 'row' : 'rows'} chosen: ${count === 1 ? 'it becomes a repeating command block.' : 'the first becomes a repeating command block, the other ' + (count - 1) + (count === 2 ? ' a chain command block.' : ' chain command blocks.')}`;
    if (!typingRows) rowsInput.value = formatRowSelection([...selected]);
    applyButton.disabled = count === 0;
  }

  /** Change the chosen rows. @param {Iterable<number>} rows */
  function setSelected(rows) {
    selected = new Set(rows);
    selectedLineCount = code.value.split('\n').length;
    rowsError.hidden = true;
    renderGutter();
  }

  /**
   * The row under a pointer height, clamped to the first and last row (so a drag that leaves the numbers keeps going).
   * @param {number} clientY
   */
  function rowAt(clientY) {
    if (rowTops.length === 0) return 0;
    const y = clientY - gutter.getBoundingClientRect().top - 16 + gutter.scrollTop;
    if (y <= 0) return 1;
    let low = 0;
    let high = rowTops.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (rowTops[mid] <= y) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  }

  /** Apply a drag from its first row to `line`: every command row in between is added (or removed). @param {number} line */
  function applyDrag(line) {
    if (!drag || line < 1) return;
    const [from, to] = drag.start < line ? [drag.start, line] : [line, drag.start];
    const next = new Set(drag.base);
    for (let row = from; row <= to; row++) {
      if (!commandRows.has(row)) continue;
      if (drag.mode === 'add') next.add(row);
      else next.delete(row);
    }
    // The drag loop runs every frame; only redraw when the chosen rows actually changed.
    if (next.size === selected.size && [...next].every((row) => selected.has(row))) return;
    setSelected(next);
  }

  /** While the pointer is held near the top or bottom of the script, scroll it and keep extending the drag. */
  function dragTick() {
    if (!drag) return;
    const rect = code.getBoundingClientRect();
    const edge = 28;
    if (drag.lastY < rect.top + edge) code.scrollTop -= Math.min(24, rect.top + edge - drag.lastY);
    else if (drag.lastY > rect.bottom - edge) code.scrollTop += Math.min(24, drag.lastY - (rect.bottom - edge));
    applyDrag(rowAt(drag.lastY));
    requestAnimationFrame(dragTick);
  }

  gutter.addEventListener('pointerdown', (event) => {
    if (!selecting || event.button !== 0) return;
    const line = rowAt(event.clientY);
    if (line < 1) return;
    event.preventDefault();
    if (!commandRows.has(line)) {
      setStatus(`Row ${line} is blank or a comment, so it cannot be chosen.`, 'info');
      return;
    }
    if (event.shiftKey && anchor > 0) {
      const next = new Set(selected);
      const [from, to] = anchor < line ? [anchor, line] : [line, anchor];
      for (let row = from; row <= to; row++) if (commandRows.has(row)) next.add(row);
      anchor = line;
      setSelected(next);
      return;
    }
    // Pressing on a chosen row and dragging un-chooses rows; pressing on an unchosen row and dragging chooses them.
    drag = { start: line, mode: selected.has(line) ? 'remove' : 'add', base: new Set(selected), lastY: event.clientY };
    anchor = line;
    gutter.setPointerCapture(event.pointerId);
    applyDrag(line);
    requestAnimationFrame(dragTick);
  });
  gutter.addEventListener('pointermove', (event) => {
    if (drag) drag.lastY = event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    gutter.addEventListener(type, () => {
      if (!drag) return;
      drag = null;
      renderDrawer();
    });
  }

  selectToggle.addEventListener('click', () => {
    selecting = !selecting;
    if (!selecting) {
      selected = new Set();
      rowsError.hidden = true;
    }
    renderGutter();
    if (selecting) rowsInput.focus();
  });

  rowsInput.addEventListener('input', () => {
    const result = parseRowSelection(rowsInput.value, commandRows);
    if (!result.ok) {
      rowsError.textContent = result.error;
      rowsError.hidden = false;
      return;
    }
    // Do not rewrite the box while it is being typed in ("1-" would turn into "1").
    typingRows = true;
    setSelected(result.rows);
    typingRows = false;
  });
  rowsInput.addEventListener('blur', () => {
    rowsInput.value = formatRowSelection([...selected]);
  });
  allButton.addEventListener('click', () => setSelected(commandRows));
  noneButton.addEventListener('click', () => setSelected([]));

  applyButton.addEventListener('click', () => {
    const { settings } = store.get();
    const result = chainRows(code.value, [...selected], {
      version: settings.version,
      shape: /** @type {import('./chain-rows.js').RowShape} */ (rowsShape.value),
      start: rowsStart.value,
      selfCleaning: settings.selfCleaning,
    });
    if (!result.ok) {
      rowsError.textContent = result.error;
      rowsError.hidden = false;
      return;
    }
    rowsError.hidden = true;
    selected = new Set();
    applyScript(result.script);
    const word = result.converted === 1 ? 'row' : 'rows';
    setStatus(`Made ${result.converted} ${word} into command blocks. Press Ctrl+Z to undo.${result.warnings.length ? ' ' + result.warnings.join(' ') : ''}`, result.warnings.length ? 'info' : 'ok');
  });

  // ---------- undo and redo ----------

  /** Put the script text in the editor and the store, as one undoable step (not for typing). @param {string} value */
  function applyScript(value, start = Math.min(code.selectionStart, value.length), end = start) {
    code.value = value;
    code.setSelectionRange(start, end);
    store.set({ script: value });
    history.record(value, start, end, 'edit', performance.now());
    renderGutter();
  }

  /** @param {import('./script-history.js').Snapshot} snapshot */
  function restore(snapshot) {
    code.value = snapshot.value;
    code.setSelectionRange(snapshot.start, snapshot.end);
    store.set({ script: snapshot.value });
    renderGutter();
    revealIndex(snapshot.start);
  }

  function undo() {
    const snapshot = history.undo();
    if (snapshot) restore(snapshot);
    else setStatus('Nothing to undo.', 'info');
  }

  function redo() {
    const snapshot = history.redo();
    if (snapshot) restore(snapshot);
    else setStatus('Nothing to redo.', 'info');
  }

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  /** Typing groups into one undo step; a paste, a cut or a drop is a step of its own. */
  const TYPING = new Set(['insertText', 'insertCompositionText', 'deleteContentBackward', 'deleteContentForward', 'deleteWordBackward', 'deleteWordForward', 'insertLineBreak', 'insertParagraph']);

  code.addEventListener('input', (event) => {
    store.set({ script: code.value });
    history.record(code.value, code.selectionStart, code.selectionEnd, TYPING.has(/** @type {InputEvent} */ (event).inputType) ? 'type' : 'edit', performance.now());
    renderGutter();
  });
  // The browser's own undo cannot see changes made from code, so the editor's history is used instead.
  code.addEventListener('beforeinput', (event) => {
    const type = /** @type {InputEvent} */ (event).inputType;
    if (type !== 'historyUndo' && type !== 'historyRedo') return;
    event.preventDefault();
    if (type === 'historyUndo') undo();
    else redo();
  });
  // Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z undo and redo the script wherever focus is (a button that just became disabled
  // drops focus to the page), as long as the script is on screen and nothing else wants the key: another text box
  // keeps its own undo, and so does an open dialog.
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
    if (panel.getClientRects().length === 0) return; // the script panel is not showing (another tab or page)
    const key = event.key.toLowerCase();
    const target = event.target;
    if (key === 'f' && target === code) {
      event.preventDefault();
      openFind();
      return;
    }
    if (key !== 'z' && key !== 'y') return;
    const typingElsewhere =
      target !== code && target instanceof HTMLElement && (target.isContentEditable || target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'file'].includes(target.type)));
    if (typingElsewhere || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) redo();
    else undo();
  });

  // ---------- find and replace ----------

  /** @type {{ matchCase: boolean, wholeWord: boolean, regex: boolean }} */
  const findOptions = { matchCase: false, wholeWord: false, regex: false };
  let charWidth = 0;

  /** Width of one character of the script font, measured once. */
  function measureCharWidth() {
    if (charWidth > 0) return charWidth;
    const probe = document.createElement('span');
    probe.className = 'code-metrics';
    probe.style.cssText = 'position:absolute;visibility:hidden;padding:0;white-space:pre';
    probe.textContent = '0'.repeat(100);
    editorBox.append(probe);
    charWidth = probe.getBoundingClientRect().width / 100 || 8.4;
    probe.remove();
    return charWidth;
  }

  /** Scroll the script so the character at `index` is in view. @param {number} index */
  function revealIndex(index) {
    const text = code.value;
    const line = lineOf(text, index);
    const top = 16 + (rowTops[line - 1] ?? 0);
    const height = rowHeights[line - 1] ?? LINE_HEIGHT;
    if (top < code.scrollTop + 8) code.scrollTop = Math.max(0, top - 40);
    else if (top + height > code.scrollTop + code.clientHeight - 24) code.scrollTop = top + height - code.clientHeight + 40;
    if (!wrapOn) {
      const column = index - (text.lastIndexOf('\n', index - 1) + 1);
      const x = 5 + column * measureCharWidth();
      if (x < code.scrollLeft + 20) code.scrollLeft = Math.max(0, x - 40);
      else if (x > code.scrollLeft + code.clientWidth - 40) code.scrollLeft = x - code.clientWidth + 80;
    }
  }

  function currentMatcher() {
    const built = buildMatcher(findInput.value, findOptions);
    findError.hidden = built.ok;
    if (!built.ok) findError.textContent = built.error;
    return built.ok ? built.matcher : null;
  }

  /** The match that is exactly what is selected in the script, if any. */
  function selectedMatchIndex() {
    return findMatches.findIndex((match) => match.index === code.selectionStart && match.index + match.length === code.selectionEnd);
  }

  function updateFindCount(truncated = false) {
    const total = findMatches.length;
    const current = selectedMatchIndex();
    if (findInput.value === '') findCount.textContent = 'Type to search the script.';
    else if (!findError.hidden) findCount.textContent = '';
    else if (total === 0) findCount.textContent = 'No matches.';
    else if (truncated) findCount.textContent = `Over ${total.toLocaleString('en-US')} matches.`;
    else findCount.textContent = current >= 0 ? `Match ${current + 1} of ${total.toLocaleString('en-US')}.` : `${total.toLocaleString('en-US')} ${total === 1 ? 'match' : 'matches'}.`;
    for (const control of [prevButton, nextButton, replaceOneButton, replaceAllButton]) control.disabled = total === 0;
    currentRow = current >= 0 ? lineOf(code.value, findMatches[current].index) : 0;
  }

  /** Search again: the matches, the tinted rows and the count. */
  function refreshFind() {
    const matcher = currentMatcher();
    let truncated = false;
    if (matcher) {
      const found = findAll(code.value, matcher);
      findMatches = found.matches;
      truncated = found.truncated;
    } else {
      findMatches = [];
    }
    // Rows that hold a match, found in one pass over the matches (they are in order).
    findRows = new Set();
    let line = 1;
    let at = 0;
    for (const match of findMatches) {
      for (let i = code.value.indexOf('\n', at); i !== -1 && i < match.index; i = code.value.indexOf('\n', at)) {
        line++;
        at = i + 1;
      }
      findRows.add(line);
    }
    updateFindCount(truncated);
    renderBands();
  }

  /** @param {import('./find-replace.js').Match} match */
  function selectMatch(match) {
    code.setSelectionRange(match.index, match.index + match.length);
    revealIndex(match.index);
    updateFindCount();
    renderBands();
  }

  /** Go to the next (1) or previous (-1) match, wrapping round. @param {1 | -1} direction */
  function step(direction) {
    refreshFind();
    if (findMatches.length === 0) return;
    const target =
      direction > 0
        ? (findMatches.find((match) => match.index >= code.selectionEnd) ?? findMatches[0])
        : ([...findMatches].reverse().find((match) => match.index + match.length <= code.selectionStart) ?? findMatches[findMatches.length - 1]);
    selectMatch(target);
  }

  function replaceCurrent() {
    const matcher = currentMatcher();
    if (!matcher) return;
    refreshFind();
    const current = selectedMatchIndex();
    if (current < 0) {
      step(1); // the first press only finds the next match, so nothing is replaced unseen
      return;
    }
    const result = replaceOne(code.value, matcher, replaceInput.value, findMatches[current]);
    applyScript(result.text, result.end, result.end);
    step(1);
    findCount.textContent = `Replaced. ${findCount.textContent}`;
  }

  function replaceEverything() {
    const matcher = currentMatcher();
    if (!matcher) return;
    const result = replaceAll(code.value, matcher, replaceInput.value);
    if (result.count === 0) {
      findCount.textContent = 'No matches to replace.';
      return;
    }
    if (result.text.length > MAX_SCRIPT_CHARS) {
      setStatus(`That would make the script longer than ${formatNumber(MAX_SCRIPT_CHARS)} characters, so nothing was replaced.`, 'error');
      return;
    }
    applyScript(result.text);
    setStatus(`Replaced ${formatNumber(result.count)} ${result.count === 1 ? 'match' : 'matches'}. Press Ctrl+Z to undo.`, 'ok');
  }

  function openFind() {
    findDrawer.hidden = false;
    findToggle.setAttribute('aria-pressed', 'true');
    const picked = code.value.slice(code.selectionStart, code.selectionEnd);
    if (picked !== '' && !picked.includes('\n') && picked.length <= 200) findInput.value = picked;
    findInput.focus();
    findInput.select();
    refreshFind();
  }

  function closeFind() {
    findDrawer.hidden = true;
    findToggle.setAttribute('aria-pressed', 'false');
    findRows = new Set();
    currentRow = 0;
    findMatches = [];
    renderBands();
  }

  findToggle.addEventListener('click', () => (findDrawer.hidden ? openFind() : closeFind()));
  findInput.addEventListener('input', refreshFind);
  for (const [toggle, key] of /** @type {const} */ ([[caseToggle, 'matchCase'], [wordToggle, 'wholeWord'], [regexToggle, 'regex']])) {
    toggle.addEventListener('click', () => {
      findOptions[key] = !findOptions[key];
      toggle.setAttribute('aria-pressed', String(findOptions[key]));
      refreshFind();
    });
  }
  prevButton.addEventListener('click', () => step(-1));
  nextButton.addEventListener('click', () => step(1));
  replaceOneButton.addEventListener('click', replaceCurrent);
  replaceAllButton.addEventListener('click', replaceEverything);
  findInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  });
  replaceInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    replaceCurrent();
  });
  findDrawer.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    closeFind();
    code.focus();
  });

  code.addEventListener('scroll', () => {
    gutter.scrollTop = code.scrollTop;
    bands.style.transform = `translateY(${-code.scrollTop}px)`;
  });
  code.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      onGenerate();
    }
  });
  new ResizeObserver(() => {
    if (wrapOn) renderGutter();
  }).observe(code);
  document.fonts?.ready.then(renderGutter);

  wrapSelect.addEventListener('change', () => {
    wrapOn = wrapSelect.value === 'on';
    code.classList.toggle('is-wrapped', wrapOn);
    mirror.classList.toggle('is-wrapped', wrapOn);
    code.wrap = wrapOn ? 'soft' : 'off';
    renderGutter();
  });

  importButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      setStatus(`${file.name} is larger than 1 MB, so it was not imported.`, 'error');
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      setStatus(`${file.name} could not be read.`, 'error');
      return;
    }
    if (text.includes('\u0000')) {
      setStatus(`${file.name} does not look like a text file, so it was not imported.`, 'error');
      return;
    }
    text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (text.length > MAX_SCRIPT_CHARS) {
      setStatus(`${file.name} is too long to import (over ${formatNumber(MAX_SCRIPT_CHARS)} characters).`, 'error');
      return;
    }
    if (!confirmReplace()) return;

    store.set({ script: text });
    setStatus(`Imported ${file.name}.`, 'ok');
  });

  return {
    /** Sync the textarea when the script was changed from elsewhere (examples, links). */
    syncFromState() {
      const script = store.get().script;
      if (!synced) {
        // The first sync is loading the saved script, not a change to undo.
        synced = true;
        if (code.value !== script) code.value = script;
        history.reset(script);
        renderGutter();
        return;
      }
      if (code.value !== script) {
        code.value = script;
        // The script came from somewhere else (an example, an import), so the rows chosen before no longer apply.
        selected = new Set();
        history.record(script, script.length, script.length, 'edit', performance.now());
        renderGutter();
      }
    },

    /** @param {GenerateResult} result */
    update(result) {
      errorLines = new Set(result.diagnostics.filter((d) => d.severity === 'error' && d.line).map((d) => /** @type {number} */ (d.line)));
      const n = result.commandCount;
      stats.textContent = `${formatNumber(n)} ${n === 1 ? 'command' : 'commands'} · ${formatNumber(result.commandChars)} ${result.commandChars === 1 ? 'character' : 'characters'}`;
      renderGutter();
    },

    focus() {
      code.focus();
    },
  };
}
