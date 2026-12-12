import type { Extensions } from '@tiptap/core';
import { Callout } from './Callout';
import { CallToAction } from './CallToAction';
import { Column, Columns, ColumnsDocument } from './Columns';
import { Gallery } from './Gallery';

export { Callout } from './Callout';
export { CallToAction } from './CallToAction';
export { Column, Columns, ColumnsDocument, ColumnsNodeView } from './Columns';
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
): Extensions {
  return [
    ColumnsDocument,
    Columns.configure({ siteId: opts.siteId ?? '' }),
    Column,
    Gallery.configure({ siteId: opts.siteId }),
    Callout.configure({ siteId: opts.siteId ?? '' }),
    CallToAction.configure({ siteId: opts.siteId ?? '' }),
  ];
}
