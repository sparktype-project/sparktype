import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

function renderPicker(filePath: string) {
  storeState.getSiteById = () => site;
  storeState.repositionNode = vi.fn();
  return render(<ParentPagePicker siteId="s1" filePath={filePath} />);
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
    expect(storeState.repositionNode).toHaveBeenCalledWith('s1', 'content/careers.md', 'content/about.md', 1);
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
