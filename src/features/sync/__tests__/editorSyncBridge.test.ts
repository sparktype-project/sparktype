import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  editorSyncHooks,
  getOpenDirtyPath,
  registerEditorBridge,
  reloadOpenPath,
} from '../editorSyncBridge';

describe('editorSyncBridge', () => {
  afterEach(() => {
    registerEditorBridge(null);
  });

  test('returns no-ops when nothing is registered and forwards to a registered editor', () => {
    const reload = vi.fn();

    expect(getOpenDirtyPath('site-a')).toBeNull();
    expect(() => reloadOpenPath('site-a', 'content/a.md')).not.toThrow();
    expect(editorSyncHooks.getOpenDirtyPath('site-a')).toBeNull();
    expect(() => editorSyncHooks.reloadOpenPath('site-a', 'content/a.md')).not.toThrow();

    registerEditorBridge({
      getOpenDirtyPath: (siteId) => (siteId === 'site-a' ? 'content/a.md' : null),
      reloadOpenPath: reload,
    });

    expect(getOpenDirtyPath('site-a')).toBe('content/a.md');
    expect(getOpenDirtyPath('site-b')).toBeNull();
    expect(editorSyncHooks.getOpenDirtyPath('site-a')).toBe('content/a.md');

    editorSyncHooks.reloadOpenPath('site-a', 'content/a.md');
    expect(reload).toHaveBeenCalledWith('site-a', 'content/a.md');
  });

  test('swallows a bridge that throws so a sync cycle keeps going', () => {
    registerEditorBridge({
      getOpenDirtyPath: () => {
        throw new Error('editor is gone');
      },
      reloadOpenPath: () => {
        throw new Error('editor is gone');
      },
    });

    expect(getOpenDirtyPath('site-a')).toBeNull();
    expect(() => reloadOpenPath('site-a', 'content/a.md')).not.toThrow();
  });
});
