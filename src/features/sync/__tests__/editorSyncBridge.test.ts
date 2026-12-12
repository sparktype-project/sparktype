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

  test('passes the editor refusal back so the engine knows the text was kept', () => {
    registerEditorBridge({
      getOpenDirtyPath: () => 'content/a.md',
      reloadOpenPath: () => false,
    });

    expect(reloadOpenPath('site-a', 'content/a.md')).toBe(false);
    expect(editorSyncHooks.reloadOpenPath('site-a', 'content/a.md')).toBe(false);

    registerEditorBridge({
      getOpenDirtyPath: () => null,
      reloadOpenPath: () => true,
    });

    expect(reloadOpenPath('site-a', 'content/a.md')).toBe(true);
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
