// src/features/editor/components/forms/metadataSchema.ts

import type { RJSFSchema, UiSchema } from '@rjsf/utils';
import type { LayoutManifest, MarkdownFrontmatter } from '@/core/types';
import { BASE_SCHEMA } from '@/config/editorConfig';
import { countWords } from '@/features/editor/utils/wordCount';

/** Where a field is edited: the Page settings sidebar, or the main column with the page's content. */
export type FieldPlacement = 'sidebar' | 'content';

/** Edited by their own controls in the sidebar, so left out of both forms. */
const FIELDS_WITH_OWN_CONTROLS = ['menuTitle', 'published'];

/** A layout moves a field to the main column with `"ui:options": { "placement": "content" }`. */
function getPlacement(uiSchema: UiSchema, field: string): FieldPlacement {
  return uiSchema[field]?.['ui:options']?.placement === 'content' ? 'content' : 'sidebar';
}

/**
 * The form for one part of the editor: the core fields merged with those the layout defines,
 * keeping only the ones placed there. A layout's field replaces a core field of the same name.
 */
export function getMetadataSchema(
  layoutManifest: LayoutManifest | null,
  placement: FieldPlacement,
): { schema: RJSFSchema; uiSchema: UiSchema } {
  const uiSchema: UiSchema = { ...BASE_SCHEMA.uiSchema, ...layoutManifest?.uiSchema };
  const coreProperties = BASE_SCHEMA.schema.properties as RJSFSchema['properties'];
  const properties = Object.fromEntries(
    Object.entries({ ...coreProperties, ...layoutManifest?.schema?.properties }).filter(
      ([field]) => !FIELDS_WITH_OWN_CONTROLS.includes(field) && getPlacement(uiSchema, field) === placement,
    ),
  );
  const required = [...new Set([...(BASE_SCHEMA.schema.required ?? []), ...(layoutManifest?.schema?.required ?? [])])];

  return {
    schema: { ...BASE_SCHEMA.schema, properties, required: required.filter((field) => field in properties) },
    uiSchema,
  };
}

/** The words written in the main column's text fields. Choices, dates and images are not writing. */
export function countContentFieldWords(
  layoutManifest: LayoutManifest | null,
  frontmatter: MarkdownFrontmatter | null,
): number {
  if (!frontmatter) return 0;
  const { schema, uiSchema } = getMetadataSchema(layoutManifest, 'content');
  return Object.entries(schema.properties ?? {}).reduce((total, [field, property]) => {
    const value = frontmatter[field];
    const widget = uiSchema[field]?.['ui:widget'] ?? 'text';
    const isWriting =
      typeof property === 'object' && !property.enum && !property.format && (widget === 'text' || widget === 'textarea');
    return isWriting && typeof value === 'string' ? total + countWords(value) : total;
  }, 0);
}
