// src/features/editor/components/widgets/index.ts

import type { ComponentType } from 'react';
import type { WidgetProps } from '@rjsf/utils';

// Widget imports
import ImageUploadWidget from './ImageUploadWidget';
import DataSourceSelectWidget from './DataSourceSelectWidget';
import SwitchWidget from './SwitchWidget';
import PartialSelectorWidget from './PartialSelectorWidget';
import ScheduleWidget from './ScheduleWidget';
import ColorWidget from './ColorWidget';

/**
 * Registry of all available editor widgets for RJSF forms.
 * These widgets are used in block content and config schemas.
 */
export const editorWidgets: Record<string, ComponentType<WidgetProps>> = {
  // Existing widgets (moved from other locations)
  imageUploader: ImageUploadWidget,
  dataSourceSelect: DataSourceSelectWidget,
  switch: SwitchWidget,
  schedule: ScheduleWidget,

  // Fields with `format: "color"` use this instead of the browser's plain colour input.
  ColorWidget,

  // New block-specific widgets
  partialSelector: PartialSelectorWidget,
};

/**
 * Helper function to get a widget by name with type safety
 */
export function getWidget(widgetName: string): ComponentType<WidgetProps> | undefined {
  return editorWidgets[widgetName];
}

/**
 * Get all available widget names
 */
export function getAvailableWidgets(): string[] {
  return Object.keys(editorWidgets);
}

// Re-export individual widgets for direct imports
export { default as ImageUploadWidget } from './ImageUploadWidget';
export { default as DataSourceSelectWidget } from './DataSourceSelectWidget';
export { default as SwitchWidget } from './SwitchWidget';
export { default as PartialSelectorWidget } from './PartialSelectorWidget';
export { default as ScheduleWidget } from './ScheduleWidget';
export { default as ColorWidget } from './ColorWidget';
