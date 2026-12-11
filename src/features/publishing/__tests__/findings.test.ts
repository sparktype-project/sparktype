import { describe, expect, it } from 'vitest';
import type { PrePublishFinding } from '@/core/services/publishing/checks/prePublishChecks';
import { mapPageFindings, mapSiteFindings } from '../findings';

const FILE = 'content/about.md';

function finding(id: string, overrides: Partial<PrePublishFinding> = {}): PrePublishFinding {
  return {
    id,
    severity: 'warning',
    message: `Message for ${id}`,
    path: FILE,
    fixHref: `/sites/s1/edit/content/about`,
    ...overrides,
  };
}

function file(path: string, title: string) {
  return { path, frontmatter: { title, layout: 'page' } };
}

describe('mapPageFindings', () => {
  it('maps the inline field ids and leaves everything else as notes', () => {
    const fields = mapPageFindings(
      [
        finding(`empty-title:${FILE}`),
        finding(`empty-description:${FILE}`),
        finding(`missing-alt:${FILE}:frontmatter:assets/hero.jpg`),
        finding(`invalid-publish-at:${FILE}`),
        finding(`missing-image:${FILE}:assets/missing.jpg`, { severity: 'blocking' }),
        finding(`redirect-shadows-page:${FILE}:/old`, { severity: 'blocking' }),
        finding(`broken-link:${FILE}:/gone`),
      ],
      FILE,
    );

    expect(fields).toMatchObject({
      titleMissing: true,
      descriptionMissing: true,
      imageAltMissing: true,
      invalidSchedule: true,
    });
    expect(fields.blockingNotes.map((note) => note.id)).toEqual([
      `missing-image:${FILE}:assets/missing.jpg`,
      `redirect-shadows-page:${FILE}:/old`,
    ]);
    expect(fields.notes.map((note) => note.id)).toEqual([`broken-link:${FILE}:/gone`]);
  });

  it('ignores findings about another file, site-wide findings and info findings', () => {
    const fields = mapPageFindings(
      [
        finding('empty-title:content/elsewhere.md', { path: 'content/elsewhere.md' }),
        finding('site-origin-missing', { path: null }),
        finding('schedule-due', { path: null, severity: 'info' }),
        finding(`homepage-unpublished:${FILE}`, { severity: 'blocking' }),
        finding(`broken-link:${FILE}:/gone`, { severity: 'info' }),
      ],
      FILE,
    );

    expect(fields.titleMissing).toBe(false);
    expect(fields.blockingNotes).toEqual([]);
    expect(fields.notes).toEqual([]);
  });
});

describe('mapSiteFindings', () => {
  it('reads the homepage decision with the page title from the files', () => {
    const fields = mapSiteFindings(
      [
        finding('homepage-unpublished:content/home.md', {
          path: 'content/home.md',
          severity: 'blocking',
        }),
      ],
      [file('content/home.md', 'Home')],
    );

    expect(fields.homepage).toEqual({
      kind: 'unpublished',
      path: 'content/home.md',
      title: 'Home',
    });
  });

  it('knows a missing homepage and a scheduled homepage', () => {
    const missing = mapSiteFindings([finding('homepage-missing', { path: null, severity: 'blocking' })], []);
    expect(missing.homepage).toEqual({ kind: 'missing' });

    const scheduled = mapSiteFindings(
      [finding('homepage-scheduled:content/home.md', { path: 'content/home.md', severity: 'blocking' })],
      [file('content/home.md', 'Start')],
    );
    expect(scheduled.homepage).toMatchObject({ kind: 'scheduled', title: 'Start' });
  });

  it('keeps the first homepage finding only', () => {
    const fields = mapSiteFindings(
      [
        finding('homepage-missing', { path: null, severity: 'blocking' }),
        finding('homepage-unpublished:content/home.md', { path: 'content/home.md', severity: 'blocking' }),
      ],
      [file('content/home.md', 'Home')],
    );

    expect(fields.homepage).toEqual({ kind: 'missing' });
  });

  it('collects pages without a description once each, with their titles', () => {
    const fields = mapSiteFindings(
      [
        finding('empty-description:content/about.md', { path: 'content/about.md' }),
        finding('empty-description:content/team.md', { path: 'content/team.md' }),
        finding('empty-description:content/about.md', { path: 'content/about.md' }),
      ],
      [file('content/about.md', 'About'), file('content/team.md', 'Team')],
    );

    expect(fields.descriptionPages).toEqual([
      { path: 'content/about.md', title: 'About' },
      { path: 'content/team.md', title: 'Team' },
    ]);
  });

  it('keeps warnings and blocking problems as notes, and drops info', () => {
    const fields = mapSiteFindings(
      [
        finding('missing-image:content/about.md:assets/a.jpg', { path: 'content/about.md', severity: 'blocking' }),
        finding('broken-link:content/about.md:/gone', { path: 'content/about.md' }),
        finding('schedule-held-back', { path: null, severity: 'info' }),
      ],
      [],
    );

    expect(fields.notes.map((note) => note.id)).toEqual([
      'missing-image:content/about.md:assets/a.jpg',
      'broken-link:content/about.md:/gone',
    ]);
  });
});
