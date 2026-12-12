/**
 * Turns the pre-publish findings into the field model the two publish flows render.
 *
 * Pure: no stores, no I/O and no clock. The page flow asks for one file's fields; the site flow
 * asks for the site-wide decisions (homepage, descriptions and the notes left over). Finding ids
 * come from `prePublishChecks.ts` and are matched by their prefix, so an id that carries a path
 * or an image source still maps to the right field.
 */
import type { ParsedMarkdownFile } from '@/core/types';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';

/** The inline fields and notes one page's findings ask for. */
export interface PageFindingFields {
  /** `empty-title:<path>` */
  titleMissing: boolean;
  /** `empty-description:<path>` */
  descriptionMissing: boolean;
  /** `missing-alt:<path>:<key>` */
  imageAltMissing: boolean;
  /** `invalid-publish-at:<path>` */
  invalidSchedule: boolean;
  /** Problems that stop the publish and cannot be fixed in this flow. */
  blockingNotes: PrePublishFinding[];
  /** Other notes that cannot be fixed in this flow, each with a link to the editor. */
  notes: PrePublishFinding[];
}

/** What the site flow has to ask about the homepage, if anything. */
export type HomepageFinding =
  | { kind: 'missing' }
  | { kind: 'unpublished'; path: string; title: string }
  | { kind: 'scheduled'; path: string; title: string };

/** The step 1 model for taking a site online. */
export interface SiteFindingFields {
  homepage: HomepageFinding | null;
  /** Pages with `empty-description:<path>`, in the order the checks reported them. */
  descriptionPages: Array<{ path: string; title: string }>;
  /** Warnings and blocking findings that are not one of the decisions above. */
  notes: PrePublishFinding[];
}

type FileLike = Pick<ParsedMarkdownFile, 'path' | 'frontmatter'>;

/** The leading segment of an id, before the first `:`. */
function idKind(id: string): string {
  const index = id.indexOf(':');
  return index === -1 ? id : id.slice(0, index);
}

/** Everything after the first `:`, or `''` when the id carries no detail. */
function idDetail(id: string): string {
  const index = id.indexOf(':');
  return index === -1 ? '' : id.slice(index + 1);
}

function titleOf(files: FileLike[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  const title = file?.frontmatter.title;
  return typeof title === 'string' && title.trim() ? title : path;
}

/**
 * The fields for one content file. Findings about other files and site-wide findings (a `null`
 * path) are ignored; `info` findings never need action. Homepage findings are left to the site
 * flow even when the page being published is the homepage, because publishing it already fixes
 * them.
 */
export function mapPageFindings(findings: PrePublishFinding[], path: string): PageFindingFields {
  const fields: PageFindingFields = {
    titleMissing: false,
    descriptionMissing: false,
    imageAltMissing: false,
    invalidSchedule: false,
    blockingNotes: [],
    notes: [],
  };

  for (const finding of findings) {
    if (finding.path !== path) continue;
    if (finding.severity === 'info') continue;

    const kind = idKind(finding.id);
    if (kind.startsWith('homepage-')) continue;

    switch (kind) {
      case 'empty-title':
        fields.titleMissing = true;
        continue;
      case 'empty-description':
        fields.descriptionMissing = true;
        continue;
      case 'missing-alt':
        fields.imageAltMissing = true;
        continue;
      case 'invalid-publish-at':
        fields.invalidSchedule = true;
        continue;
      default:
        if (finding.severity === 'blocking') fields.blockingNotes.push(finding);
        else fields.notes.push(finding);
    }
  }

  return fields;
}

/**
 * The site-wide model. The homepage is the only blocking decision, so only its first finding is
 * kept; descriptions are collected as an editable list and everything else becomes a note.
 */
export function mapSiteFindings(findings: PrePublishFinding[], files: FileLike[]): SiteFindingFields {
  let homepage: HomepageFinding | null = null;
  const descriptionPages: Array<{ path: string; title: string }> = [];
  const seenDescriptions = new Set<string>();
  const notes: PrePublishFinding[] = [];

  for (const finding of findings) {
    if (finding.severity === 'info') continue;

    const kind = idKind(finding.id);
    if (kind === 'homepage-missing') {
      homepage ??= { kind: 'missing' };
      continue;
    }
    if (kind === 'homepage-unpublished' || kind === 'homepage-scheduled') {
      const path = idDetail(finding.id);
      homepage ??= {
        kind: kind === 'homepage-unpublished' ? 'unpublished' : 'scheduled',
        path,
        title: titleOf(files, path),
      };
      continue;
    }
    if (kind === 'empty-description') {
      const path = idDetail(finding.id);
      if (seenDescriptions.has(path)) continue;
      seenDescriptions.add(path);
      descriptionPages.push({ path, title: titleOf(files, path) });
      continue;
    }

    notes.push(finding);
  }

  return { homepage, descriptionPages, notes };
}
