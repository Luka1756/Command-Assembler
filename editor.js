// @ts-check
import { MAX_SCRIPT_CHARS } from './limits.js';
import { button, createStatus, el, formatNumber, input, select, textarea } from './dom.js';
import { parseScript } from './parse.js';
import { DEFAULT_START, ROW_SHAPES, chainRows, formatRowSelection, parseRowSelection } from './chain-rows.js';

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
  const undoButton = button(root, '#rows-undo');
  const rowsError = el(root, '#rows-error');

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
  /** The script before the last conversion, and the script the conversion produced. */
  /** @type {{ before: string, after: string } | null} */
  let lastConversion = null;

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

    // A band behind each chosen line, so the chosen commands are easy to see in the text too.
    let top = 0;
    const tops = heights.map((height) => {
      const at = top;
      top += height;
      return at;
    });
    bands.replaceChildren(
      ...[...selected].map((line) => {
        const band = document.createElement('div');
        band.style.top = `${16 + tops[line - 1]}px`;
        band.style.height = `${heights[line - 1]}px`;
        return band;
      }),
    );
    bands.style.transform = `translateY(${-code.scrollTop}px)`;
    gutter.scrollTop = code.scrollTop;
    renderDrawer();
  }

  function renderDrawer() {
    drawer.hidden = !selecting;
    selectToggle.setAttribute('aria-pressed', String(selecting));
    selectToggle.textContent = selecting ? 'Done selecting' : 'Select rows';
    if (!selecting) return;
    const count = selected.size;
    rowsSummary.textContent =
      count === 0
        ? 'Click row numbers to choose rows (Shift-click for a range), or type them below.'
        : `${count} ${count === 1 ? 'row' : 'rows'} chosen: ${count === 1 ? 'it becomes a repeating command block.' : 'the first becomes a repeating command block, the other ' + (count - 1) + (count === 2 ? ' a chain command block.' : ' chain command blocks.')}`;
    if (document.activeElement !== rowsInput) rowsInput.value = formatRowSelection([...selected]);
    applyButton.disabled = count === 0;
  }

  /** Change the chosen rows. @param {Iterable<number>} rows */
  function setSelected(rows) {
    selected = new Set(rows);
    selectedLineCount = code.value.split('\n').length;
    rowsError.hidden = true;
    renderGutter();
  }

  gutter.addEventListener('click', (event) => {
    if (!selecting) return;
    const target = /** @type {HTMLElement} */ (event.target).closest('[data-line]');
    if (!(target instanceof HTMLElement)) return;
    const line = Number(target.dataset.line);
    if (!commandRows.has(line)) {
      setStatus(`Row ${line} is blank or a comment, so it cannot be chosen.`, 'info');
      return;
    }
    const next = new Set(selected);
    if (event.shiftKey && anchor > 0) {
      const [from, to] = anchor < line ? [anchor, line] : [line, anchor];
      for (let row = from; row <= to; row++) if (commandRows.has(row)) next.add(row);
    } else if (next.has(line)) {
      next.delete(line);
    } else {
      next.add(line);
    }
    anchor = line;
    setSelected(next);
  });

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
    setSelected(result.rows);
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
    lastConversion = { before: code.value, after: result.script };
    code.value = result.script;
    store.set({ script: result.script });
    selected = new Set();
    undoButton.hidden = false;
    renderGutter();
    const word = result.converted === 1 ? 'row' : 'rows';
    setStatus(`Made ${result.converted} ${word} into command blocks.${result.warnings.length ? ' ' + result.warnings.join(' ') : ''}`, result.warnings.length ? 'info' : 'ok');
  });

  undoButton.addEventListener('click', () => {
    if (!lastConversion) return;
    if (code.value !== lastConversion.after) {
      setStatus('The script changed after the conversion, so it was not undone.', 'info');
      undoButton.hidden = true;
      lastConversion = null;
      return;
    }
    code.value = lastConversion.before;
    store.set({ script: lastConversion.before });
    lastConversion = null;
    undoButton.hidden = true;
    renderGutter();
    setStatus('Conversion undone.', 'ok');
  });

  code.addEventListener('input', () => {
    store.set({ script: code.value });
    // Editing the script ends the one-step undo of a conversion.
    if (lastConversion) {
      lastConversion = null;
      undoButton.hidden = true;
    }
    renderGutter();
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
      if (code.value !== script) {
        code.value = script;
        // The script came from somewhere else, so the rows chosen before no longer apply.
        selected = new Set();
        lastConversion = null;
        undoButton.hidden = true;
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
