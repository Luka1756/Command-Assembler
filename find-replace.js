// @ts-check

/**
 * Find and replace in the script text.
 *
 * Plain search is literal. Regular expressions use JavaScript syntax, and ^ and $ match at the start and end of every
 * line, since a script is one command per line. A match of no characters is never counted or replaced.
 */

/** Most matches found; more than this is reported as "over". */
export const MAX_MATCHES = 20_000;
/** Longest search text accepted. */
export const MAX_QUERY_CHARS = 500;

/** @typedef {{ matchCase?: boolean, wholeWord?: boolean, regex?: boolean }} FindOptions */
/** @typedef {{ regex: RegExp, literal: boolean }} Matcher */
/** @typedef {{ index: number, length: number, match: RegExpExecArray }} Match */

/** @param {string} text */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {string} query
 * @param {FindOptions} [options]
 * @returns {{ ok: true, matcher: Matcher | null } | { ok: false, error: string }}  matcher is null for an empty query
 */
export function buildMatcher(query, options = {}) {
  if (query === '') return { ok: true, matcher: null };
  if (query.length > MAX_QUERY_CHARS) return { ok: false, error: `Search text is limited to ${MAX_QUERY_CHARS} characters.` };
  const literal = !options.regex;
  let body = literal ? escapeRegExp(query) : query;
  // Whole word: no letter, digit or underscore directly before or after (so "@a" can be matched as a word too).
  if (options.wholeWord) body = `(?<![A-Za-z0-9_])(?:${body})(?![A-Za-z0-9_])`;
  try {
    return { ok: true, matcher: { regex: new RegExp(body, `gm${options.matchCase ? '' : 'i'}`), literal } };
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/^Invalid regular expression: /, '').replace(/^\/.*\/[a-z]*: /, '') : 'It is not valid.';
    return { ok: false, error: `Not a valid regular expression: ${reason}` };
  }
}

/**
 * @param {string} text
 * @param {Matcher} matcher
 * @returns {{ matches: Match[], truncated: boolean }}
 */
export function findAll(text, matcher) {
  /** @type {Match[]} */
  const matches = [];
  const regex = new RegExp(matcher.regex.source, matcher.regex.flags);
  for (let found = regex.exec(text); found; found = regex.exec(text)) {
    if (found[0] === '') {
      regex.lastIndex++; // never stand still on an empty match
      continue;
    }
    if (matches.length >= MAX_MATCHES) return { matches, truncated: true };
    matches.push({ index: found.index, length: found[0].length, match: found });
  }
  return { matches, truncated: false };
}

/**
 * Expand $&, $1, $<name>, $$, $` and $' in a regular-expression replacement, as String.replace does.
 * @param {string} template
 * @param {RegExpExecArray} match
 * @param {string} text  the text the match was found in
 */
export function expandReplacement(template, match, text) {
  const groups = match.length - 1;
  let out = '';
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    if (ch !== '$' || i === template.length - 1) {
      out += ch;
      continue;
    }
    const next = template[i + 1];
    if (next === '$') {
      out += '$';
      i++;
    } else if (next === '&') {
      out += match[0];
      i++;
    } else if (next === '`') {
      out += text.slice(0, match.index);
      i++;
    } else if (next === "'") {
      out += text.slice(match.index + match[0].length);
      i++;
    } else if (next === '<' && match.groups) {
      const close = template.indexOf('>', i + 2);
      if (close < 0) {
        out += ch;
        continue;
      }
      out += match.groups[template.slice(i + 2, close)] ?? '';
      i = close;
    } else if (/\d/.test(next)) {
      const two = /^\d\d/.test(template.slice(i + 1, i + 3)) ? Number(template.slice(i + 1, i + 3)) : -1;
      if (two >= 1 && two <= groups) {
        out += match[two] ?? '';
        i += 2;
      } else if (Number(next) >= 1 && Number(next) <= groups) {
        out += match[Number(next)] ?? '';
        i++;
      } else {
        out += ch;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * @param {Matcher} matcher
 * @param {string} template
 * @param {Match} found
 * @param {string} text
 */
function replacementFor(matcher, template, found, text) {
  return matcher.literal ? template : expandReplacement(template, found.match, text);
}

/**
 * Replace every match.
 * @param {string} text
 * @param {Matcher} matcher
 * @param {string} template
 * @returns {{ text: string, count: number }}
 */
export function replaceAll(text, matcher, template) {
  const { matches } = findAll(text, matcher);
  let out = '';
  let at = 0;
  for (const found of matches) {
    out += text.slice(at, found.index) + replacementFor(matcher, template, found, text);
    at = found.index + found.length;
  }
  return { text: out + text.slice(at), count: matches.length };
}

/**
 * Replace one match.
 * @param {string} text
 * @param {Matcher} matcher
 * @param {string} template
 * @param {Match} found
 * @returns {{ text: string, end: number }}  `end` is where the replacement ends, to carry on searching from
 */
export function replaceOne(text, matcher, template, found) {
  const replacement = replacementFor(matcher, template, found, text);
  return { text: text.slice(0, found.index) + replacement + text.slice(found.index + found.length), end: found.index + replacement.length };
}

/**
 * The 1-based line an index falls on.
 * @param {string} text
 * @param {number} index
 */
export function lineOf(text, index) {
  let line = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) line++;
  return line;
}
