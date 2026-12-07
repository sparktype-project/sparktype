import type { Extension } from '@tiptap/core';
import { Gallery } from './Gallery';

export { CardView } from './CardView';
export type { CardViewProps } from './CardView';
export { CardToolbar, CardToolbarButton, CardToolbarSeparator } from './CardToolbar';
export type { CardToolbarButtonProps, CardToolbarProps } from './CardToolbar';
export { ColorSetting, SegmentedSetting, SettingsPanel, ToggleSetting } from './SettingsPanel';
export type {
  ColorSettingOption,
  ColorSettingProps,
  SegmentedSettingOption,
  SegmentedSettingProps,
  SettingsPanelProps,
  ToggleSettingProps,
} from './SettingsPanel';

/**
 * The card extension registration point: each card adds one entry here.
 * `siteId` and `collections` are passed through to cards that need site data.
 */
export function getCardExtensions(
  opts: { siteId?: string; collections?: Array<{ id: string; name: string }> } = {},
): Extension[] {
  return [Gallery.configure({ siteId: opts.siteId }) as unknown as Extension];
}
