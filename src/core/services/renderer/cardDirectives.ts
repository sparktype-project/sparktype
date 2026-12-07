// src/core/services/renderer/cardDirectives.ts

import { CARD_RENDER_HANDLERS } from './cardHandlers';
import type { MdastDirectiveNode } from './render.types';

/**
 * Shared remark plugin for Sparktype card directives.
 *
 * Cards are stored as `remark-directive` syntax (`:::callout{...}`) and rendered by mapping the
 * mdast directive node onto hast through `data.hName` / `data.hProperties`, which
 * `mdast-util-to-hast` honours without a placeholder-then-replace step. Card tasks register one
 * handler each; the build pipeline and the in-app viewer both run this plugin, so they cannot
 * drift.
 *
 * `collection_view` is deliberately not handled here: the build pipeline turns it into a
 * `data-collection-directive` placeholder in its own earlier stage. Unknown names are left alone
 * so `remark-directive`'s default conversion applies and content is never swallowed.
 */

/** A handler mutates the directive node's `data` to control the emitted hast element. */
export type CardHandler = (node: MdastDirectiveNode) => void;

/** Name of the directive the collection pipeline stage owns; cards must not touch it. */
export const COLLECTION_VIEW_DIRECTIVE = 'collection_view';

const cardHandlers = new Map<string, CardHandler>(Object.entries(CARD_RENDER_HANDLERS));

/** Register the render handler for one card directive name. Re-registering replaces the handler. */
export function registerCardHandler(name: string, handler: CardHandler): void {
  cardHandlers.set(name, handler);
}

type DirectiveTree = MdastDirectiveNode & { children?: DirectiveTree[] };

/** Depth-first walk over the mdast tree, including children of directive containers. */
function walkDirectives(node: DirectiveTree): void {
  if (node.type === 'containerDirective' || node.type === 'leafDirective') {
    if (node.name && node.name !== COLLECTION_VIEW_DIRECTIVE) {
      const handler = cardHandlers.get(node.name);

      if (handler) {
        handler(node);
      }
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      walkDirectives(child);
    }
  }
}

/** Remark plugin: apply registered card handlers to container and leaf directives. */
export function remarkSparktypeCards() {
  return (tree: unknown): void => {
    if (!tree || typeof tree !== 'object') {
      return;
    }

    walkDirectives(tree as DirectiveTree);
  };
}
