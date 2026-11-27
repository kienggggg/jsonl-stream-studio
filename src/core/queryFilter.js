'use strict';

/**
 * Safe dot/bracket path accessor and structured query filter compiler.
 * Avoids eval/new Function and blocks prototype-chain key traversal.
 */

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * Parses a dot/bracket path such as `choices[0].message.role` into segments.
 * @param {string} pathStr
 * @returns {(string|number)[]}
 */
function parsePathSegments(pathStr) {
  if (!pathStr || typeof pathStr !== 'string') {
    return [];
  }
  const segments = [];
  const regex = /[^.[\]]+|\[(\d+|"[^"]*"|'[^']*')\]/g;
  let match;
  while ((match = regex.exec(pathStr)) !== null) {
    let token = match[1] !== undefined ? match[1] : match[0];
    if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
      token = token.slice(1, -1);
    } else if (/^\d+$/.test(token) && match[1] !== undefined) {
      token = Number(token);
    }
    if (typeof token === 'string' && FORBIDDEN_SEGMENTS.has(token)) {
      return [];
    }
    segments.push(token);
  }
  return segments;
}

/**
 * Safely retrieves a nested value from a JSON object/array using a path string.
 * @param {unknown} obj
 * @param {string} pathStr
 * @returns {unknown}
 */
function getByPath(obj, pathStr) {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(obj, pathStr) && !FORBIDDEN_SEGMENTS.has(pathStr)) {
    return obj[pathStr];
  }
  const segments = parsePathSegments(pathStr);
  if (segments.length === 0) {
    return undefined;
  }
  let curr = obj;
  for (const seg of segments) {
    if (curr === null || curr === undefined || typeof curr !== 'object') {
      return undefined;
    }
    if (typeof seg === 'number') {
      if (!Array.isArray(curr) || seg < 0 || seg >= curr.length) {
        return undefined;
      }
      curr = curr[seg];
    } else {
      if (!Object.prototype.hasOwnProperty.call(curr, seg)) {
        return undefined;
      }
      curr = curr[seg];
    }
  }
  return curr;
}

/**
 * Tokenizes a structured filter expression.
 * Supported: field paths, literals ("str", 'str', numbers, true/false/null, /regex/flags),
 * operators (==, !=, >=, <=, >, <, contains, icontains, startswith, matches, exists),
 * combinators (&&, ||, AND, OR, !, NOT), and parentheses.
 * @param {string} input
 * @returns {{ type: string, value: unknown }[]}
 */
function tokenizeFilter(input) {
  const tokens = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch, value: ch });
      i++;
      continue;
    }

    if (input.startsWith('&&', i) || input.startsWith('||', i)) {
      tokens.push({ type: 'LOGIC', value: input.slice(i, i + 2) });
      i += 2;
      continue;
    }

    if (input.startsWith('==', i) || input.startsWith('!=', i) || input.startsWith('>=', i) || input.startsWith('<=', i)) {
      tokens.push({ type: 'OP', value: input.slice(i, i + 2) });
      i += 2;
      continue;
    }

    if (ch === '>' || ch === '<') {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (ch === '!') {
      tokens.push({ type: 'NOT', value: '!' });
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let str = '';
      while (i < len && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < len) {
          i++;
        }
        str += input[i];
        i++;
      }
      if (i >= len) {
        throw new Error('Unterminated string literal in filter');
      }
      i++;
      tokens.push({ type: 'LITERAL', value: str });
      continue;
    }

    if (ch === '/') {
      i++;
      let pattern = '';
      while (i < len && input[i] !== '/') {
        if (input[i] === '\\' && i + 1 < len) {
          pattern += input[i] + input[i + 1];
          i += 2;
          continue;
        }
        pattern += input[i];
        i++;
      }
      if (i >= len) {
        throw new Error('Unterminated regex literal in filter');
      }
      i++;
      let flags = '';
      while (i < len && /[gimsuy]/.test(input[i])) {
        flags += input[i];
        i++;
      }
      tokens.push({ type: 'REGEX', value: new RegExp(pattern, flags.replace(/g/g, '')) });
      continue;
    }

    // Number literal (including negative numbers)
    if (/[0-9]/.test(ch) || (ch === '-' && i + 1 < len && /[0-9]/.test(input[i + 1]))) {
      const match = /^-?\d+(\.\d+)?/.exec(input.slice(i));
      if (match) {
        tokens.push({ type: 'LITERAL', value: Number(match[0]) });
        i += match[0].length;
        continue;
      }
    }

    // Identifiers, paths, keywords
    const wordMatch = /^[A-Za-z_$][A-Za-z0-9_$.[\]"'-]*/.exec(input.slice(i));
    if (!wordMatch) {
      throw new Error(`Unexpected token near "${input.slice(i, i + 16)}"`);
    }
    const word = wordMatch[0];
    i += word.length;
    const upper = word.toUpperCase();
    const lower = word.toLowerCase();

    if (upper === 'AND') {
      tokens.push({ type: 'LOGIC', value: '&&' });
    } else if (upper === 'OR') {
      tokens.push({ type: 'LOGIC', value: '||' });
    } else if (upper === 'NOT') {
      tokens.push({ type: 'NOT', value: '!' });
    } else if (lower === 'true') {
      tokens.push({ type: 'LITERAL', value: true });
    } else if (lower === 'false') {
      tokens.push({ type: 'LITERAL', value: false });
    } else if (lower === 'null') {
      tokens.push({ type: 'LITERAL', value: null });
    } else if (['contains', 'icontains', 'startswith', 'matches', 'exists'].includes(lower)) {
      tokens.push({ type: 'OP', value: lower });
    } else {
      tokens.push({ type: 'IDENT', value: word });
    }
  }

  return tokens;
}

/**
 * Evaluates a single comparison between a field value and an expected operand.
 * @param {unknown} left
 * @param {string} op
 * @param {unknown} right
 * @returns {boolean}
 */
function evaluateComparison(left, op, right) {
  if (op === 'exists') {
    return left !== undefined;
  }
  if (op === '==') {
    return left === right;
  }
  if (op === '!=') {
    return left !== right;
  }
  if (left === undefined || left === null) {
    return false;
  }
  if (op === '>' || op === '>=' || op === '<' || op === '<=') {
    const lNum = typeof left === 'number' ? left : Number(left);
    const rNum = typeof right === 'number' ? right : Number(right);
    if (!Number.isNaN(lNum) && !Number.isNaN(rNum)) {
      if (op === '>') return lNum > rNum;
      if (op === '>=') return lNum >= rNum;
      if (op === '<') return lNum < rNum;
      return lNum <= rNum;
    }
    const lStr = String(left);
    const rStr = String(right);
    if (op === '>') return lStr > rStr;
    if (op === '>=') return lStr >= rStr;
    if (op === '<') return lStr < rStr;
    return lStr <= rStr;
  }

  const text = typeof left === 'string' ? left : JSON.stringify(left);
  if (op === 'contains') {
    return text.includes(String(right));
  }
  if (op === 'icontains') {
    return text.toLowerCase().includes(String(right).toLowerCase());
  }
  if (op === 'startswith') {
    return text.startsWith(String(right));
  }
  if (op === 'matches') {
    const regex = right instanceof RegExp ? right : new RegExp(String(right));
    return regex.test(text);
  }
  return false;
}

/**
 * Parses tokens into a predicate function `(record, rawText) => boolean`.
 * @param {string} query
 * @returns {{ mode: 'all'|'text'|'regex'|'structured', test: (parsed: unknown, rawText: string) => boolean }}
 */
function compileQuery(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) {
    return { mode: 'all', test: () => true };
  }

  // Standalone regex literal `/pattern/i`
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    const lastSlash = trimmed.lastIndexOf('/');
    const pattern = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1);
    if (/^[imsuy]*$/.test(flags)) {
      const rx = new RegExp(pattern, flags);
      return {
        mode: 'regex',
        test: (_parsed, rawText) => rx.test(rawText)
      };
    }
  }

  // Heuristic: treat as structured expression if it contains structured operators
  const looksStructured = /(==|!=|>=|<=|>|<|\bcontains\b|\bicontains\b|\bstartswith\b|\bmatches\b|\bexists\b|&&|\|\|)/i.test(trimmed);
  if (!looksStructured) {
    const needle = trimmed.toLowerCase();
    return {
      mode: 'text',
      test: (_parsed, rawText) => rawText.toLowerCase().includes(needle)
    };
  }

  const tokens = tokenizeFilter(trimmed);
  let pos = 0;

  function peek() {
    return tokens[pos];
  }

  function consume() {
    return tokens[pos++];
  }

  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().type === 'LOGIC' && peek().value === '||') {
      consume();
      const right = parseAnd();
      const prev = left;
      left = (parsed, raw) => prev(parsed, raw) || right(parsed, raw);
    }
    return left;
  }

  function parseAnd() {
    let left = parseUnary();
    while (peek() && peek().type === 'LOGIC' && peek().value === '&&') {
      consume();
      const right = parseUnary();
      const prev = left;
      left = (parsed, raw) => prev(parsed, raw) && right(parsed, raw);
    }
    return left;
  }

  function parseUnary() {
    if (peek() && peek().type === 'NOT') {
      consume();
      const inner = parseUnary();
      return (parsed, raw) => !inner(parsed, raw);
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      throw new Error('Unexpected end of filter expression');
    }
    if (tok.type === '(') {
      consume();
      const expr = parseOr();
      if (!peek() || peek().type !== ')') {
        throw new Error('Missing closing parenthesis ")"');
      }
      consume();
      return expr;
    }

    if (tok.type !== 'IDENT') {
      throw new Error(`Expected field name, got ${tok.type}`);
    }
    const fieldName = String(consume().value);
    const opTok = peek();
    if (!opTok || opTok.type !== 'OP') {
      throw new Error(`Expected comparison operator after "${fieldName}"`);
    }
    const op = String(consume().value);
    if (op === 'exists') {
      return (parsed) => evaluateComparison(getByPath(parsed, fieldName), 'exists', true);
    }

    const valTok = consume();
    if (!valTok || (valTok.type !== 'LITERAL' && valTok.type !== 'REGEX' && valTok.type !== 'IDENT')) {
      throw new Error(`Expected value after "${fieldName} ${op}"`);
    }
    const expected = valTok.value;
    return (parsed) => evaluateComparison(getByPath(parsed, fieldName), op, expected);
  }

  const predicate = parseOr();
  if (pos < tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}"`);
  }

  return { mode: 'structured', test: predicate };
}

module.exports = {
  getByPath,
  parsePathSegments,
  compileQuery
};
