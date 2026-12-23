import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getLayoutManifest } from '@/core/services/config/configHelpers.service';
import type { LayoutManifest, Manifest, MarkdownFrontmatter } from '@/core/types';
import { useLayoutManifest } from '@/features/editor/hooks/useLayoutManifest';
import PageMetadataForm from '../PageMetaDataForm';
import { countContentFieldWords } from '../metadataSchema';

vi.mock('@/core/services/config/configHelpers.service', () => ({ getLayoutManifest: vi.fn() }));
vi.mock('@/features/editor/contexts/useEditor', () => ({
  useEditor: () => ({ beginProviderUpload: vi.fn(), endProviderUpload: vi.fn() }),
}));

const review = {
  id: 'review',
  layoutType: 'item',
  schema: {
    type: 'object',
    required: ['summary', 'genre'],
    properties: {
      summary: { type: 'string', title: 'What is it about?', description: 'Keep the ending a secret.' },
      genre: { type: 'string', title: 'Kind of book', description: 'For example, funny.' },
      spoilers: { type: 'boolean', title: 'Gives away a surprise', description: 'Adds a warning.' },
    },
  },
  uiSchema: { spoilers: { 'ui:widget': 'switch' }, summary: { 'ui:widget': 'textarea', 'ui:options': { placement: 'content' } } },
} as unknown as LayoutManifest;

const manifest = { siteId: 's1' } as unknown as Manifest;
const start = { title: 'Matilda', layout: 'review', summary: 'A clever girl', genre: 'Funny' } as MarkdownFrontmatter;

/** Both halves of the editor sharing one page, as the real editor has them. */
function Editor({ layoutId = 'review', onChange = () => {} }: { layoutId?: string; onChange?: (update: object) => void }) {
  const [frontmatter, setFrontmatter] = useState(start);
  const layoutManifest = useLayoutManifest('s1', manifest, layoutId);
  const change = (update: Partial<MarkdownFrontmatter>) => {
    onChange(update);
    setFrontmatter((previous) => ({ ...previous, ...update }));
  };
  return (
    <>
      <main>
        <PageMetadataForm siteId="s1" frontmatter={frontmatter} onFrontmatterChange={change} layoutManifest={layoutManifest} placement="content" />
      </main>
      <aside>
        <PageMetadataForm siteId="s1" frontmatter={frontmatter} onFrontmatterChange={change} layoutManifest={review} placement="sidebar" />
      </aside>
      <output>{JSON.stringify(frontmatter)}</output>
    </>
  );
}

describe('PageMetadataForm', () => {
  beforeEach(() => {
    // jsdom has none, and the switch measures itself.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.mocked(getLayoutManifest).mockImplementation(async (_site, id) =>
      id === 'review' ? review : ({ id, layoutType: 'page' } as LayoutManifest));
  });

  test('a field placed with the content is in the main column only; the rest stay in the sidebar', async () => {
    render(<Editor />);
    const summary = await screen.findByLabelText(/What is it about/);
    expect(summary.closest('main')).not.toBeNull();
    expect(screen.getAllByLabelText(/What is it about/)).toHaveLength(1);
    expect(screen.getByLabelText(/Kind of book/).closest('aside')).not.toBeNull();
    expect(screen.getByLabelText('Author').closest('aside')).not.toBeNull();
  });

  test('editing in both places keeps both changes, and each form reports only its own fields', async () => {
    const onChange = vi.fn();
    render(<Editor onChange={onChange} />);
    await userEvent.type(await screen.findByLabelText(/What is it about/), '!');
    expect(onChange).toHaveBeenLastCalledWith({ summary: 'A clever girl!' });

    await userEvent.type(screen.getByLabelText(/Kind of book/), '!');
    expect(onChange.mock.lastCall?.[0]).not.toHaveProperty('summary');
    expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toMatchObject({
      title: 'Matilda', summary: 'A clever girl!', genre: 'Funny!',
    });
  });

  test('clearing a field removes its text', async () => {
    render(<Editor />);
    await userEvent.clear(await screen.findByLabelText(/What is it about/));
    expect(JSON.parse(screen.getByRole('status').textContent ?? '').summary ?? '').toBe('');
  });

  test('a layout with no content fields adds nothing, and switching layout removes the old fields', async () => {
    const { container, rerender } = render(<Editor />);
    await screen.findByLabelText(/What is it about/);
    rerender(<Editor layoutId="page" />);
    expect(container.querySelector('main')).toBeEmptyDOMElement();
    await vi.waitFor(() => expect(getLayoutManifest).toHaveBeenLastCalledWith(expect.anything(), 'page'));
    expect(container.querySelector('main')).toBeEmptyDOMElement();
  });

  test('each field shows its description, which describes the control', async () => {
    render(<Editor />);
    expect(await screen.findByLabelText(/What is it about/)).toHaveAccessibleDescription('Keep the ending a secret.');
    expect(screen.getByLabelText(/Kind of book/)).toHaveAccessibleDescription('For example, funny.');
    expect(screen.getByRole('switch')).toHaveAccessibleDescription('Adds a warning.');
    expect(screen.getAllByText('Adds a warning.')).toHaveLength(1);
  });
});

describe('countContentFieldWords', () => {
  const layout = {
    id: 'review',
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        change: { type: 'string' },
        mood: { type: 'string', enum: ['Very happy'] },
        cover: { type: 'string' },
        genre: { type: 'string' },
      },
    },
    uiSchema: {
      summary: { 'ui:widget': 'textarea', 'ui:options': { placement: 'content' } },
      change: { 'ui:options': { placement: 'content' } },
      mood: { 'ui:options': { placement: 'content' } },
      cover: { 'ui:widget': 'imageUploader', 'ui:options': { placement: 'content' } },
    },
  } as unknown as LayoutManifest;

  test('counts text fields in the main column, not choices, images or the sidebar', () => {
    const frontmatter = {
      title: 'Matilda', layout: 'review', summary: 'A clever girl', change: 'Nothing', mood: 'Very happy', cover: 'my cover.jpg', genre: 'Funny',
    } as MarkdownFrontmatter;
    expect(countContentFieldWords(layout, frontmatter)).toBe(4);
  });

  test('is zero with no layout, no answers or no page', () => {
    expect(countContentFieldWords(null, start)).toBe(0);
    expect(countContentFieldWords(layout, { title: 'Matilda', layout: 'review' } as MarkdownFrontmatter)).toBe(0);
    expect(countContentFieldWords(layout, null)).toBe(0);
  });
});
