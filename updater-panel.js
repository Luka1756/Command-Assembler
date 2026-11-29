// @ts-check
import { copyText } from './clipboard.js';
import { UPDATER_VERSIONS, updateBlockStates } from './updater.js';
import { button, createStatus, el, formatNumber, select, textarea } from './dom.js';

/** @typedef {import('./updater.js').UpdaterVersion} UpdaterVersion */

/**
 * Block state updater panel: paste a command, pick the direction, read the converted text.
 * It never touches the script; the result is copied by hand.
 * @param {HTMLElement} root
 */
export function initUpdaterPanel(root) {
  const from = select(root, '#updater-from');
  const to = select(root, '#updater-to');
  const input = textarea(root, '#updater-input');
  const output = textarea(root, '#updater-output');
  const runButton = button(root, '#updater-run');
  const swapButton = button(root, '#updater-swap');
  const clearButton = button(root, '#updater-clear');
  const copyButton = button(root, '#updater-copy');
  const setStatus = createStatus(el(root, '#updater-status'));

  for (const field of [from, to]) field.replaceChildren(...UPDATER_VERSIONS.map((v) => new Option(v.label, v.id)));
  from.value = '26.2';
  to.value = '26.3';

  /** @param {number} n @param {string} noun */
  const plural = (n, noun) => `${formatNumber(n)} ${noun}${n === 1 ? '' : 's'}`;

  function clearResult() {
    output.value = '';
    copyButton.disabled = true;
  }

  function run() {
    if (input.value.trim() === '') {
      clearResult();
      setStatus('Paste a command first.', 'error');
      return;
    }
    const source = /** @type {UpdaterVersion} */ (from.value);
    const target = /** @type {UpdaterVersion} */ (to.value);
    if (source === target) {
      clearResult();
      setStatus('Pick two different versions.', 'error');
      return;
    }
    const result = updateBlockStates(input.value, source, target);
    output.value = result.text;
    copyButton.disabled = false;
    const changed = result.renamed + result.expanded;
    if (changed === 0) {
      setStatus(`Nothing to change: no BlockState needed updating from ${source} to ${target}. The text is copied as it was.`, 'info');
      return;
    }
    const parts = [`${plural(result.renamed, 'key')} renamed`];
    if (result.expanded > 0) parts.push(`${plural(result.expanded, 'compact block state')} written out as {Name:…}`);
    setStatus(`Updated from ${source} to ${target}: ${parts.join(', ')}.`, 'ok');
  }

  runButton.addEventListener('click', run);
  input.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      run();
    }
  });
  // Editing the input makes the result stale.
  input.addEventListener('input', () => {
    if (output.value !== '') {
      clearResult();
      setStatus('The text changed. Press Update to convert it again.', 'info');
    }
  });
  for (const field of [from, to]) {
    field.addEventListener('change', () => {
      if (output.value !== '') {
        clearResult();
        setStatus('The direction changed. Press Update to convert again.', 'info');
      }
    });
  }
  swapButton.addEventListener('click', () => {
    [from.value, to.value] = [to.value, from.value];
    if (output.value !== '') {
      // Carry the result back in as the new input, so converting back and forth is one click each way.
      input.value = output.value;
      run();
    }
  });
  clearButton.addEventListener('click', () => {
    input.value = '';
    clearResult();
    setStatus('');
    input.focus();
  });
  copyButton.addEventListener('click', async () => {
    setStatus((await copyText(output.value)) ? 'Result copied to the clipboard.' : 'Copying was blocked by the browser. Select the result and copy it by hand.', 'ok');
  });
}
