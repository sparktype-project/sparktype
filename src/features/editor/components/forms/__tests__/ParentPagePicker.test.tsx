import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { EditorContext, type EditorContextType } from '@/features/editor/contexts/EditorContext';
import type { LocalSiteData, StructureNode } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

import ParentPagePicker from '../ParentPagePicker';

const node = (path: string, title: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, navOrder: 1, ...extra,
});

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1', title: 'T',
    structure: [
      node('content/index.md', 'Home'),
      node('content/about.md', 'About', { children: [node('content/about/team.md', 'Team')] }),
      node('content/careers.md', 'Careers'),
      node('content/news.md', 'News'),
    ],
  },
  contentFiles: [{ slug: 'news', path: 'content/news.md', content: '', frontmatter: { title: 'News', layout: 'page', collection: 'news' } }],
} as unknown as LocalSiteData;

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

const calls: string[] = [];

function renderPicker(filePath: string) {
  calls.length = 0;
  storeState.getSiteById = () => site;
  storeState.repositionNode = vi.fn(async () => { calls.push('move'); });
  const editor = { triggerSave: vi.fn(async () => { calls.push('save'); }) } as unknown as EditorContextType;
  return render(
    <MemoryRouter initialEntries={[`/sites/s1/edit/content/${filePath.replace(/^content\//, '').replace(/\.md$/, '')}`]}>
      <EditorContext.Provider value={editor}>
        <Routes><Route path="*" element={<><ParentPagePicker siteId="s1" filePath={filePath} /><Link to="/sites/s1/pages">Leave</Link><Where /></>} /></Routes>
      </EditorContext.Provider>
    </MemoryRouter>,
  );
}

describe('ParentPagePicker', () => {
  test('shows where the page is now', () => {
    renderPicker('content/about/team.md');
    expect(screen.getByRole('combobox', { name: 'Parent page' })).toHaveTextContent('About');
  });

  test('a top-level page reads Top level', () => {
    renderPicker('content/careers.md');
    expect(screen.getByRole('combobox', { name: 'Parent page' })).toHaveTextContent('Top level');
  });

  test('offers the top level and pages it can go under, not itself, its pages, collections or the homepage', async () => {
    renderPicker('content/about.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    const names = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(names).toEqual(['Top level', 'Careers']);
  });

  test('choosing a parent asks first and moves nothing until confirmed', async () => {
    renderPicker('content/careers.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    expect(screen.getByText('Move Careers under About?')).toBeInTheDocument();
    expect(screen.getByText('/careers')).toBeInTheDocument();
    expect(screen.getByText('/about/careers')).toBeInTheDocument();
    expect(storeState.repositionNode).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Move Careers' }));
    expect(storeState.repositionNode).toHaveBeenCalledWith('s1', 'content/careers.md', 'content/about.md', 1, { keepOldAddress: true });
  });

  test('refuses to move while a published page is holding edits', async () => {
    storeState.getSiteById = () => site;
    storeState.repositionNode = vi.fn();
    render(
      <MemoryRouter initialEntries={['/sites/s1/edit/content/careers']}>
        <Routes>
          <Route path="*" element={<ParentPagePicker siteId="s1" filePath="content/careers.md" blockedReason="Update or discard your changes before moving this page" />} />
        </Routes>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));

    expect(screen.queryByText('Move Careers under About?')).not.toBeInTheDocument();
    expect(storeState.repositionNode).not.toHaveBeenCalled();
  });

  test('confirming saves first, then moves, then follows the page to its new address', async () => {
    renderPicker('content/careers.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Careers' }));
    await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/edit/content/about/careers'));
    expect(calls).toEqual(['save', 'move']);
  });

  test('a parent that would give the page an address another page already has is disabled', async () => {
    const clashSite = {
      siteId: 's1',
      manifest: { siteId: 's1', title: 'T', structure: [
        node('content/index.md', 'Home'),
        node('content/team.md', 'Team'),
        node('content/about.md', 'About', { children: [node('content/about/team.md', 'About team')] }),
      ] },
      contentFiles: [],
    } as unknown as LocalSiteData;
    renderPicker('content/about/team.md');
    storeState.getSiteById = () => clashSite;
    cleanup();
    render(
      <MemoryRouter><ParentPagePicker siteId="s1" filePath="content/about/team.md" /></MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    const top = await screen.findByRole('option', { name: /Top level/ });
    expect(top).toHaveAttribute('aria-disabled', 'true');
    expect(top).toHaveTextContent('Another page has that address');
  });

  test('if the person has already left the editor, the move does not pull them back', async () => {
    renderPicker('content/careers.md');
    let finish: () => void = () => {};
    storeState.repositionNode = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Careers' }));
    await userEvent.click(screen.getByRole('link', { name: 'Leave' }));
    finish();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/pages');
  });

  test('a current parent that is not an option still shows, disabled', async () => {
    const underHome = {
      siteId: 's1',
      manifest: { siteId: 's1', title: 'T', structure: [
        node('content/index.md', 'Home', { children: [node('content/index/kid.md', 'Kid')] }),
        node('content/about.md', 'About'),
      ] },
      contentFiles: [],
    } as unknown as LocalSiteData;
    storeState.getSiteById = () => underHome;
    storeState.repositionNode = vi.fn();
    render(<MemoryRouter><ParentPagePicker siteId="s1" filePath="content/index/kid.md" /></MemoryRouter>);
    const trigger = screen.getByRole('combobox', { name: 'Parent page' });
    expect(trigger).toHaveTextContent('Home');
    await userEvent.click(trigger);
    expect(await screen.findByRole('option', { name: 'Home' })).toHaveAttribute('aria-disabled', 'true');
  });

  test('unticking keep the old address passes that on', async () => {
    renderPicker('content/careers.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep the old address working' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Careers' }));
    expect(storeState.repositionNode).toHaveBeenCalledWith('s1', 'content/careers.md', 'content/about.md', 1, { keepOldAddress: false });
  });

  test('the dialog says how many pages under the page change too', async () => {
    renderPicker('content/about.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Careers' }));
    expect(screen.getByText('1 page under it changes too.')).toBeInTheDocument();
  });

  test('a collection page keeps its address, so it moves without asking', async () => {
    const collectionSite = {
      siteId: 's1',
      manifest: { siteId: 's1', title: 'T', structure: [
        node('content/index.md', 'Home'),
        node('content/about.md', 'About'),
        node('content/our-news.md', 'Our news'),
      ], collections: [{ id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' }] },
      contentFiles: [{ slug: 'our-news', path: 'content/our-news.md', content: '', frontmatter: { title: 'Our news', layout: 'page', collection: 'news' } }],
    } as unknown as LocalSiteData;
    storeState.getSiteById = () => collectionSite;
    storeState.repositionNode = vi.fn(async () => {});
    render(<MemoryRouter initialEntries={['/sites/s1/edit/content/our-news']}><ParentPagePicker siteId="s1" filePath="content/our-news.md" /><Where /></MemoryRouter>);
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    expect(screen.queryByText(/^Move Our news/)).not.toBeInTheDocument();
    await vi.waitFor(() => expect(storeState.repositionNode).toHaveBeenCalledWith('s1', 'content/our-news.md', 'content/about.md', 0, { keepOldAddress: false }));
    // The editor follows the moved file, not the collection address it still serves.
    await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/edit/content/about/our-news'));
  });

  test('cancel leaves the page where it was', async () => {
    renderPicker('content/careers.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(storeState.repositionNode).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Parent page' })).toHaveTextContent('Top level');
  });

  test('moving a nested page to the top level says so', async () => {
    renderPicker('content/about/team.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Top level' }));
    expect(screen.getByText('Move Team to the top level?')).toBeInTheDocument();
  });

  test('choosing the current parent does nothing', async () => {
    renderPicker('content/about/team.md');
    await userEvent.click(screen.getByRole('combobox', { name: 'Parent page' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    expect(screen.queryByText(/^Move Team/)).not.toBeInTheDocument();
    expect(storeState.repositionNode).not.toHaveBeenCalled();
  });

  test('the homepage has no picker', () => {
    renderPicker('content/index.md');
    expect(screen.queryByRole('combobox', { name: 'Parent page' })).not.toBeInTheDocument();
  });
});
