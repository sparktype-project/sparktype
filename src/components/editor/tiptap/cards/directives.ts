import type {
  JSONContent,
  MarkdownLexerConfiguration,
  MarkdownParseHelpers,
  MarkdownToken,
  MarkdownTokenizer,
} from '@tiptap/core';
import { parseDirectiveAttributes } from '../helpers';

/**
 * Directive attribute helpers.
 *
 * Stored form: `:::callout{color="blue" emoji="💡"}`.
 * Attribute names are lower-case; values are double-quoted. A `"` is written
 * as `&quot;` and a bare `&` as `&amp;`, because micromark's directive grammar
 * has no backslash escaping inside quoted values: `\"` ends the value at the
 * inner quote and the whole directive then fails to parse. Character
 * references are decoded by `mdast-util-directive`, so both sides read the
 * same value. Backslashes are still doubled so the tokenizer's quote-aware
 * attribute scan and `parseDirectiveAttributes` round-trip a literal `\`.
 * Braces stay literal: values are always quoted, and both the tokenizer and
 * the parser scan for the closing `}` with quote awareness, so `{x}` survives
 * unchanged (which is what `remark-directive` also expects). Defaults are the
 * caller's responsibility: `undefined`, `null`, `''` and `false` are omitted.
 */
const ATTRIBUTE_ESCAPE_PATTERN = /[\\&"]/g;
const QUOTE_ENTITY = '&quot;';
const AMPERSAND_ENTITY = '&amp;';

export type DirectiveAttributeValue = string | number | boolean | null | undefined;
export type DirectiveAttrs = Record<string, DirectiveAttributeValue>;

function escapeAttributeValue(value: string): string {
  return value.replace(ATTRIBUTE_ESCAPE_PATTERN, (character) => {
    if (character === '\\') {
      return '\\\\';
    }

    return character === '"' ? QUOTE_ENTITY : AMPERSAND_ENTITY;
  });
}

function unescapeAttributeValue(value: string): string {
  return value
    .replaceAll(QUOTE_ENTITY, '"')
    .replaceAll(AMPERSAND_ENTITY, '&')
    .replace(/\\(["\\])/g, '$1');
}

/** Parse a directive's raw attribute string, reversing {@link serializeDirectiveAttrs} escaping. */
export function parseDirectiveAttrs(raw: string): Record<string, string> {
  const parsed = parseDirectiveAttributes(raw);
  const attributes: Record<string, string> = {};

  for (const [key, value] of Object.entries(parsed)) {
    attributes[key] = unescapeAttributeValue(value);
  }

  return attributes;
}

/** Serialize attributes into a directive attribute string, omitting absent values. */
export function serializeDirectiveAttrs(attrs: DirectiveAttrs): string {
  return Object.entries(attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== false)
    .map(([key, value]) => `${key}="${escapeAttributeValue(String(value))}"`)
    .join(' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Scan for the `}` that closes an attribute block, ignoring escaped and quoted braces. */
function findAttributeBlockEnd(source: string, start: number): number {
  let quote: string | null = null;

  for (let index = start; index < source.length; index += 1) {
    const character = source[index];

    if (character === '\\') {
      index += 1;
      continue;
    }

    if (quote) {
      if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }

    if (character === '}') {
      return index;
    }
  }

  return -1;
}

interface OpeningLine {
  fence: number;
  attrsRaw: string;
}

/** Read `:::name` / `:::name{attrs}` from an opening line. */
function readOpeningLine(line: string, name: string): OpeningLine | undefined {
  const match = /^(:{3,})([A-Za-z0-9_-]+)/.exec(line);

  if (!match || match[2] !== name) {
    return undefined;
  }

  const fence = match[1].length;
  const rest = line.slice(match[0].length).trimEnd();

  if (rest === '') {
    return { fence, attrsRaw: '' };
  }

  if (!rest.startsWith('{')) {
    return undefined;
  }

  const end = findAttributeBlockEnd(rest, 1);

  if (end === -1 || rest.slice(end + 1).trim() !== '') {
    return undefined;
  }

  return { fence, attrsRaw: rest.slice(1, end) };
}

/**
 * Find the next opening of this directive anywhere in the remaining source.
 * Anchored to line starts so it only fires at block level.
 */
function findDirectiveStart(source: string, name: string): number {
  const pattern = new RegExp(`^:{3,}${escapeRegExp(name)}(?=$|[\\s{])`, 'm');
  const match = pattern.exec(source);

  return match ? match.index : -1;
}

const CLOSER_PATTERN = /^(:{3,})[ \t]*$/;
const OPENER_PATTERN = /^(:{3,})([A-Za-z0-9_-]+)(?=$|[\s{])/;

/**
 * Tokenize a container directive:
 *
 * ```text
 * :::callout{color="blue"}
 * body, parsed as normal markdown blocks
 * :::
 * ```
 *
 * A closer must use exactly the opening fence's colon count, so `::::` outer
 * and `:::callout` inner nest. A stack of nested container fences is kept so
 * an inner closer (of any directive, including one that uses the same fence
 * length as this container) is never taken for the outer one. An unclosed
 * directive returns `undefined`, which leaves the text as a plain paragraph
 * rather than swallowing the rest of the document.
 */
function tokenizeContainer(
  source: string,
  name: string,
  lexer: MarkdownLexerConfiguration,
): MarkdownToken | undefined {
  const lines = source.split('\n');
  const opening = readOpeningLine(lines[0] ?? '', name);

  if (!opening) {
    return undefined;
  }

  const { fence, attrsRaw } = opening;
  const stack: number[] = [];
  let closingLine = -1;

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    const closer = CLOSER_PATTERN.exec(line);

    if (closer) {
      const length = closer[1].length;
      const inner = stack[stack.length - 1];

      if (inner === undefined) {
        if (length === fence) {
          closingLine = index;
          break;
        }

        continue;
      }

      if (inner <= length) {
        stack.pop();
      }

      continue;
    }

    const opener = OPENER_PATTERN.exec(line);

    if (opener) {
      stack.push(opener[1].length);
    }
  }

  if (closingLine === -1) {
    return undefined;
  }

  const body = lines.slice(1, closingLine).join('\n');
  const hasTrailingNewline = closingLine < lines.length - 1;

  return {
    type: name,
    raw: `${lines.slice(0, closingLine + 1).join('\n')}${hasTrailingNewline ? '\n' : ''}`,
    text: body,
    attrs: attrsRaw,
    body,
    fence,
    tokens: lexer.blockTokens(body),
  };
}

export interface ContainerDirectiveToken {
  attrs: Record<string, string>;
  content: JSONContent[];
  fence: number;
  bodyMarkdown: string;
}

export interface ContainerDirectiveFactory {
  markdownTokenName: string;
  markdownTokenizer: MarkdownTokenizer;
  /** Turn a parsed token into node attributes plus block children. */
  tokenFor: (
    token: MarkdownToken,
    helpers: Pick<MarkdownParseHelpers, 'parseChildren'>,
  ) => ContainerDirectiveToken;
}

/**
 * Build the `markdownTokenName`, `markdownTokenizer` and `tokenFor` pieces a
 * card node needs for a container directive. The card supplies its own
 * `parseMarkdown` / `renderMarkdown` around these.
 */
export function createContainerDirective(name: string): ContainerDirectiveFactory {
  return {
    markdownTokenName: name,

    markdownTokenizer: {
      name,
      level: 'block',
      start: (source: string) => findDirectiveStart(source, name),
      tokenize: (source: string, _tokens: MarkdownToken[], lexer: MarkdownLexerConfiguration) =>
        tokenizeContainer(source, name, lexer),
    },

    tokenFor: (token, helpers) => {
      const bodyTokens = Array.isArray(token.tokens) ? (token.tokens as MarkdownToken[]) : [];

      return {
        attrs: parseDirectiveAttrs(String(token.attrs ?? '')),
        content: helpers.parseChildren(bodyTokens),
        fence: typeof token.fence === 'number' ? token.fence : 3,
        bodyMarkdown: typeof token.body === 'string' ? token.body : '',
      };
    },
  };
}

/** Serialize a container directive back to markdown, keeping its fence length. */
export function renderContainerDirective(
  name: string,
  attrs: DirectiveAttrs,
  bodyMarkdown: string,
  fence = 3,
): string {
  const fenceMark = ':'.repeat(Math.max(3, fence));
  const attrString = serializeDirectiveAttrs(attrs);
  const header = attrString ? `${fenceMark}${name}{${attrString}}` : `${fenceMark}${name}`;

  return `${header}\n${bodyMarkdown}\n${fenceMark}`;
}

/** Serialize a leaf directive (`::name{attrs}`), used for single-line cards. */
export function renderLeafDirective(name: string, attrs: DirectiveAttrs): string {
  const attrString = serializeDirectiveAttrs(attrs);

  return attrString ? `::${name}{${attrString}}` : `::${name}`;
}
