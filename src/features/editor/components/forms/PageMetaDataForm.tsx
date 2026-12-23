// src/features/editor/components/forms/PageMetadataForm.tsx

import { useMemo } from 'react';
import type { MarkdownFrontmatter, LayoutManifest } from '@/core/types';
import SchemaDrivenForm from '@/core/components/SchemaDrivenForm';
import { getMetadataSchema, type FieldPlacement } from './metadataSchema';

interface PageMetadataFormProps {
  /** The ID of the site, passed down for context to custom widgets like the image uploader. */
  siteId: string;

  /** The complete frontmatter object for the current page being edited. */
  frontmatter: MarkdownFrontmatter;

  /** A callback to update the parent component's frontmatter state. */
  onFrontmatterChange: (update: Partial<MarkdownFrontmatter>) => void;

  /** The manifest of the page's layout, which can define its own fields. Null if none is selected. */
  layoutManifest: LayoutManifest | null;

  /** Which part of the editor this form is in; it shows only the fields placed there. */
  placement: FieldPlacement;
}

/**
 * The form for a page's core and layout-specific fields. The editor shows it twice, in the
 * sidebar and in the main column, each with its own share of the fields.
 */
export default function PageMetadataForm({
  siteId,
  frontmatter,
  onFrontmatterChange,
  layoutManifest,
  placement,
}: PageMetadataFormProps) {
  const { schema, uiSchema } = useMemo(
    () => getMetadataSchema(layoutManifest, placement),
    [layoutManifest, placement],
  );
  const fields = Object.keys(schema.properties ?? {});

  if (fields.length === 0) return null;

  return (
    <SchemaDrivenForm
      idPrefix={placement}
      schema={schema}
      uiSchema={uiSchema}
      formData={frontmatter}
      // The form returns the whole frontmatter. Passing on only this form's fields stops it
      // overwriting what the other form, or the title, has just changed.
      onFormChange={(data) => {
        const values = data as Record<string, unknown>;
        const changed = fields.filter((field) => field in values || field in frontmatter);
        onFrontmatterChange(Object.fromEntries(changed.map((field) => [field, values[field]])));
      }}
      formContext={{ siteId }}
    />
  );
}
