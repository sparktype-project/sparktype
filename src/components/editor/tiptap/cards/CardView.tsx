import type { ReactNode } from 'react';
import { NodeViewWrapper, useCurrentEditor } from '@tiptap/react';

export interface CardViewProps {
  /** Whether the card node is selected in the editor. */
  selected: boolean;
  /** Human-readable card name, used as the accessible name of the wrapper. */
  label: string;
  /** Floating toolbar rendered above the card while selected. */
  toolbar?: ReactNode;
  /** Settings panel rendered below the card while selected. */
  settings?: ReactNode;
  /**
   * Forces read-only rendering. Card node views should pass
   * `!editor.isEditable`; when omitted, the card follows the current editor
   * context if there is one.
   */
  readOnly?: boolean;
  children: ReactNode;
}

/**
 * Shared wrapper for card node views: selection state, a floating toolbar
 * above the card and an optional settings panel below it. Editable card
 * content goes in `children` (typically a `NodeViewContent`).
 */
export function CardView({
  selected,
  label,
  toolbar,
  settings,
  readOnly,
  children,
}: CardViewProps) {
  const { editor } = useCurrentEditor();
  const isReadOnly = readOnly ?? (editor ? !editor.isEditable : false);
  const showChrome = selected && !isReadOnly;

  return (
    <NodeViewWrapper
      role="group"
      aria-label={label}
      data-card=""
      data-card-label={label}
      data-selected={showChrome ? 'true' : 'false'}
      className={`card-chrome${showChrome ? ' card-chrome--selected' : ''}`}
    >
      {showChrome && toolbar ? (
        <div
          role="toolbar"
          aria-label={`${label} tools`}
          className="card-chrome__toolbar"
          contentEditable={false}
        >
          {toolbar}
        </div>
      ) : null}

      <div className="card-chrome__body">{children}</div>

      {showChrome && settings ? (
        <div
          role="region"
          aria-label={`${label} settings`}
          className="card-chrome__settings"
          contentEditable={false}
        >
          {settings}
        </div>
      ) : null}
    </NodeViewWrapper>
  );
}
