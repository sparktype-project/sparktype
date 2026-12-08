import { Extension } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { NODE_NAMES } from './constants';

/**
 * True when the position sits inside a `:::column`, and therefore inside a
 * top-level `::::columns` card. A pasted or dropped columns card must not be
 * inserted there: the schema has no nested columns, so ProseMirror would split
 * the enclosing card instead.
 */
function isInsideColumn(doc: ProseMirrorNode, pos: number): boolean {
  const $pos = doc.resolve(pos);

  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === NODE_NAMES.column) {
      return true;
    }
  }

  return false;
}

/**
 * Where card content should land when the caret is inside a column: after the
 * enclosing top-level block, matching the slash-menu insert in
 * `cardRegistry.ts`. Returns null when the caret is not inside a column.
 */
export function columnSafeInsertPos(doc: ProseMirrorNode, pos: number): number | null {
  if (!isInsideColumn(doc, pos)) {
    return null;
  }

  return doc.resolve(pos).after(1);
}

function jsonHasColumns(content: JSONContent[] | undefined): boolean {
  return (content ?? []).some((node) => node.type === NODE_NAMES.columns);
}

/** True when a dropped slice contains a columns card anywhere. */
export function sliceHasColumns(slice: Slice): boolean {
  let found = false;

  slice.content.descendants((node) => {
    if (node.type.name === NODE_NAMES.columns) {
      found = true;
      return false;
    }

    return true;
  });

  return found;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeInlineWhitespace(value: string): string {
  return value
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderInline(node: ChildNode): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }

  if (!(node instanceof HTMLElement)) {
    return '';
  }

  const tag = node.tagName.toLowerCase();
  const content = Array.from(node.childNodes).map(renderInline).join('');

  switch (tag) {
    case 'strong':
    case 'b':
      return content.trim() ? `**${content.trim()}**` : '';
    case 'em':
    case 'i':
      return content.trim() ? `*${content.trim()}*` : '';
    case 's':
    case 'strike':
    case 'del':
      return content.trim() ? `~~${content.trim()}~~` : '';
    case 'code':
      return `\`${normalizeWhitespace(node.textContent ?? '')}\``;
    case 'a': {
      const href = node.getAttribute('href');
      const label = normalizeWhitespace(content || href || '');

      return href ? `[${label}](${href})` : label;
    }
    case 'br':
      return '\n';
    case 'img': {
      const src = node.getAttribute('src');
      const alt = node.getAttribute('alt') ?? '';

      return src ? `![${alt}](${src})` : '';
    }
    default:
      return content;
  }
}

function renderBlock(node: ChildNode, listDepth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return normalizeWhitespace(node.textContent ?? '');
  }

  if (!(node instanceof HTMLElement)) {
    return '';
  }

  const tag = node.tagName.toLowerCase();

  if (tag === 'ul' || tag === 'ol') {
    const items = Array.from(node.children)
      .filter((child): child is HTMLElement => child instanceof HTMLElement && child.tagName.toLowerCase() === 'li')
      .map((child, index) => {
        const bullet = tag === 'ol' ? `${index + 1}. ` : '- ';
        const parts = Array.from(child.childNodes).map((grandchild) => {
          if (grandchild instanceof HTMLElement && ['ul', 'ol'].includes(grandchild.tagName.toLowerCase())) {
            const nested = renderBlock(grandchild, listDepth + 1).trimEnd();
            const indent = '  '.repeat(listDepth + 1);

            return `\n${nested
              .split('\n')
              .map((line) => (line ? `${indent}${line}` : line))
              .join('\n')}`;
          }

          return renderInline(grandchild);
        });

        const line = normalizeInlineWhitespace(parts.join(''));
        return `${'  '.repeat(listDepth)}${bullet}${line}`;
      })
      .join('\n');

    return `${items}\n\n`;
  }

  if (tag === 'pre') {
    const code = (node.textContent ?? '').replace(/\n+$/, '');
    return `\`\`\`\n${code}\n\`\`\`\n\n`;
  }

  if (tag === 'blockquote') {
    const content = Array.from(node.childNodes)
      .map((child) => renderBlock(child, listDepth))
      .join('')
      .trim();

    const quoted = content
      .split('\n')
      .filter(Boolean)
      .map((line) => `> ${line}`)
      .join('\n');

    return `${quoted}\n\n`;
  }

  if (tag === 'hr') {
    return '---\n\n';
  }

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    const text = normalizeWhitespace(Array.from(node.childNodes).map(renderInline).join(''));
    return `${'#'.repeat(level)} ${text}\n\n`;
  }

  if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
    const text = Array.from(node.childNodes).map((child) => {
      if (child instanceof HTMLElement && ['ul', 'ol', 'pre', 'blockquote', 'hr'].includes(child.tagName.toLowerCase())) {
        return `\n${renderBlock(child, listDepth)}`;
      }

      return renderInline(child);
    }).join('');

    const normalized = normalizeInlineWhitespace(text);

    return normalized ? `${normalized}\n\n` : '';
  }

  const content = Array.from(node.childNodes).map((child) => renderBlock(child, listDepth)).join('');
  return content;
}

export function convertPastedHtmlToMarkdown(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const markdown = Array.from(doc.body.childNodes)
    .map((node) => renderBlock(node))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return markdown;
}

export function looksLikeMarkdown(text: string): boolean {
  return (
    /^:{3,}[a-z]/m.test(text) ||
    /^#{1,6}\s/m.test(text) ||
    /^>\s/m.test(text) ||
    /^[-*+]\s/m.test(text) ||
    /^\d+\.\s/m.test(text) ||
    /^```/m.test(text) ||
    /\*\*[^*]+\*\*/.test(text) ||
    /_[^_]+_/.test(text) ||
    /~~[^~]+~~/.test(text) ||
    /`[^`]+`/.test(text) ||
    /!\[[^\]]*]\([^)]+\)/.test(text) ||
    /\[[^\]]+]\([^)]+\)/.test(text)
  );
}

export const PasteMarkdown = Extension.create({
  name: 'pasteMarkdown',

  addProseMirrorPlugins() {
    const editor = this.editor;

    return [
      new Plugin({
        props: {
          handlePaste(_view, event) {
            const clipboardData = event.clipboardData;

            if (!clipboardData) {
              return false;
            }

            if (clipboardData.files.length > 0) {
              return false;
            }

            const rawText = clipboardData.getData('text/plain');
            const text = rawText.trim();
            const html = clipboardData.getData('text/html').trim();

            let markdown = '';

            if (text && looksLikeMarkdown(text)) {
              markdown = rawText;
            } else if (html) {
              markdown = convertPastedHtmlToMarkdown(html);
            }

            if (!markdown || !editor.markdown) {
              return false;
            }

            const json = editor.markdown.parse(markdown);
            const insertPos = jsonHasColumns(json.content)
              ? columnSafeInsertPos(editor.state.doc, editor.state.selection.from)
              : null;

            if (insertPos !== null) {
              editor.chain().focus().insertContentAt(insertPos, json).run();
            } else {
              editor.chain().focus().insertContent(json).run();
            }

            return true;
          },
          handleDrop(view, event, slice, moved) {
            if (moved || !sliceHasColumns(slice)) {
              return false;
            }

            const eventPos = view.posAtCoords({ left: event.clientX, top: event.clientY });
            const insertPos = eventPos
              ? columnSafeInsertPos(view.state.doc, eventPos.pos)
              : null;

            if (insertPos === null) {
              return false;
            }

            view.dispatch(view.state.tr.replace(insertPos, insertPos, slice));
            event.preventDefault();
            return true;
          },
        },
      }),
    ];
  },
});
