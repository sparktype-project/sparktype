import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LocalSiteData, StructureNode } from '@/core/types';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from 'sonner';
import MenusPage from '../MenusPage';
import { applyMenuDrop } from '@/features/menus/applyMenuDrop';
import { getMenuRows } from '@/features/menus/menuTree';

const node = (path: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title: path.split('/').pop()!.replace('.md', ''), slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});
const file = (path: string, frontmatter: Record<string, unknown> = {}) => ({
  slug: path, path, content: '', frontmatter: { title: path.split('/').pop()!.replace('.md', ''), layout: 'page', ...frontmatter },
});

function makeSite(structure: StructureNode[], files = structure.flatMap(function flat(n): ReturnType<typeof file>[] {
  return [file(n.path), ...(n.children ?? []).flatMap(flat)];
})) {
  return { siteId: 's1', manifest: { siteId: 's1', title: 'T', structure }, contentFiles: files } as unknown as LocalSiteData;
}

const full = () => makeSite(
  [
    node('content/index.md', { title: 'Home', navOrder: 0 }),
    node('content/about.md', { title: 'About', navOrder: 1, children: [node('content/about/team.md', { title: 'Team', navOrder: 1 })] }),
    node('content/careers.md', { title: 'Careers' }),
  ],
  [
    file('content/index.md', { title: 'Home' }), file('content/about.md', { title: 'About' }),
    file('content/about/team.md', { title: 'Team', published: false }), file('content/careers.md', { title: 'Careers' }),
  ],
);

function renderPage(site: LocalSiteData, setNavVisibility: unknown = vi.fn()) {
  storeState.getSiteById = () => site;
  storeState.repositionNode = vi.fn();
  storeState.setNavVisibility = setNavVisibility;
  storeState.updateContentFileOnly = vi.fn();
  return render(
    <MemoryRouter initialEntries={['/sites/s1/menus']}>
      <Routes><Route path="/sites/:siteId/menus" element={<MenusPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('MenusPage', () => {
  test('lists the header pages in order with address, and a Draft tag', () => {
    renderPage(full());
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(within(items[1]).getByText('/about')).toBeInTheDocument();
    expect(within(items[2]).getByText('/about/team')).toBeInTheDocument();
    expect(within(items[2]).getByText('Draft')).toBeInTheDocument();
  });

  test('the homepage row cannot be dragged', () => {
    renderPage(full());
    expect(screen.queryByRole('button', { name: 'Move Home' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move About' })).toBeInTheDocument();
  });

  test('an empty site says so', () => {
    renderPage(makeSite([]));
    expect(screen.getByText('No pages yet')).toBeInTheDocument();
  });

  test('every page is listed, hidden ones dimmed, with an eye toggle, the homepage included', () => {
    renderPage(full());
    expect(screen.getByText('Careers')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide Home from the menu' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Hide About from the menu' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Show Careers in the menu' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('the eye shows or hides a page', async () => {
    renderPage(full());
    await userEvent.click(screen.getByRole('button', { name: 'Show Careers in the menu' }));
    expect(storeState.setNavVisibility).toHaveBeenCalledWith('s1', 'content/careers.md', true);
    await userEvent.click(screen.getByRole('button', { name: 'Hide Team from the menu' }));
    expect(storeState.setNavVisibility).toHaveBeenCalledWith('s1', 'content/about/team.md', false);
  });

  test('a page under a hidden parent cannot be toggled and says why', () => {
    const site = full();
    delete (site.manifest.structure[1] as { navOrder?: number }).navOrder;
    renderPage(site);
    expect(screen.getByRole('button', { name: 'Hide Team from the menu' })).toBeDisabled();
    expect(screen.getByText('Hidden with About')).toBeInTheDocument();
  });

  test('there is no add to menu or remove from header', async () => {
    renderPage(full());
    expect(screen.queryByRole('button', { name: 'Add to menu' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for About' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Remove from header' })).not.toBeInTheDocument();
  });

  test('renaming writes the menu title', async () => {
    renderPage(full());
    await userEvent.click(screen.getByRole('button', { name: 'Actions for About' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByRole('textbox', { name: 'Menu label for About' });
    await userEvent.clear(input);
    await userEvent.type(input, 'About us{Enter}');
    const saved = (storeState.updateContentFileOnly as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(saved[0]).toBe('s1');
    expect(saved[1].frontmatter.menuTitle).toBe('About us');
  });
});

describe('MenusPage deferred fixes', () => {
  test('shows a loading state until the site is available', () => {
    storeState.getSiteById = () => undefined;
    storeState.repositionNode = vi.fn(); storeState.setNavVisibility = vi.fn(); storeState.updateContentFileOnly = vi.fn();
    render(<MemoryRouter initialEntries={['/sites/s1/menus']}><Routes><Route path="/sites/:siteId/menus" element={<MenusPage />} /></Routes></MemoryRouter>);
    expect(screen.getByText('Loading menus')).toBeInTheDocument();
    expect(screen.queryByText('No pages in the header yet')).not.toBeInTheDocument();
  });

  test('a failed toggle shows an error', async () => {
    renderPage(full(), vi.fn().mockRejectedValue(new Error('boom')));
    await userEvent.click(screen.getByRole('button', { name: 'Show Careers in the menu' }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't update the menu"));
  });

  test('a draft row is read-only: no drag handle and no rename, but it can be hidden', () => {
    renderPage(full());
    expect(screen.queryByRole('button', { name: 'Move Team' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for Team' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide Team from the menu' })).toBeInTheDocument();
  });
});

describe('applyMenuDrop', () => {
  const site = full();
  const rows = getMenuRows(site);
  const base = { structure: site.manifest.structure, rows };

  test('a move that changes the parent asks first and does not reposition', () => {
    const reposition = vi.fn(); const askToConfirm = vi.fn(); const refuse = vi.fn();
    applyMenuDrop({ ...base, activePath: 'content/about/team.md', overPath: 'content/about.md', offsetX: -24, reposition, askToConfirm, refuse });
    expect(reposition).not.toHaveBeenCalled();
    expect(askToConfirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Move Team to the top level?', from: '/about/team', to: '/team', parentPath: null,
    }));
  });

  test('dropping a page back in place with a little sideways drift changes nothing', () => {
    const reposition = vi.fn(); const askToConfirm = vi.fn(); const refuse = vi.fn();
    applyMenuDrop({ ...base, activePath: 'content/about.md', overPath: 'content/about.md', offsetX: 5, reposition, askToConfirm, refuse });
    expect(reposition).not.toHaveBeenCalled();
    expect(askToConfirm).not.toHaveBeenCalled();
    expect(refuse).not.toHaveBeenCalled();
  });

  test('the confirm for a page with pages under it says how many change too', () => {
    const reposition = vi.fn(); const askToConfirm = vi.fn(); const refuse = vi.fn();
    applyMenuDrop({ ...base, activePath: 'content/about.md', overPath: 'content/careers.md', offsetX: 24, reposition, askToConfirm, refuse });
    expect(askToConfirm).toHaveBeenCalledWith(expect.objectContaining({ affectedCount: 1 }));
  });

  test('a collection page dropped under another parent still moves, even at the same index', () => {
    const collectionSite = makeSite(
      [
        node('content/index.md', { title: 'Home', navOrder: 0 }),
        node('content/news.md', { title: 'News', navOrder: 1 }),
        node('content/about.md', { title: 'About', navOrder: 2, children: [node('content/about/team.md', { title: 'Team', navOrder: 1 }), node('content/about/careers.md', { title: 'Careers', navOrder: 2 })] }),
      ],
      [file('content/index.md'), file('content/about.md'), file('content/about/team.md'), file('content/about/careers.md'), file('content/news.md', { collection: 'news' })],
    );
    const rows2 = getMenuRows(collectionSite);
    const reposition = vi.fn(); const askToConfirm = vi.fn(); const refuse = vi.fn();
    // News (top-level index 1) dragged down over Team and one indent right becomes About's first-after-Team child, also index 1.
    applyMenuDrop({ structure: collectionSite.manifest.structure, rows: rows2, activePath: 'content/news.md', overPath: 'content/about/team.md', offsetX: 24, reposition, askToConfirm, refuse });
    expect(askToConfirm).not.toHaveBeenCalled();
    expect(reposition).toHaveBeenCalledWith('content/news.md', 'content/about.md', 1);
  });

  test('a refused drop shows the reason and changes nothing', () => {
    const reposition = vi.fn(); const askToConfirm = vi.fn(); const refuse = vi.fn();
    applyMenuDrop({ ...base, activePath: 'content/index.md', overPath: 'content/about.md', offsetX: 0, reposition, askToConfirm, refuse });
    expect(refuse).toHaveBeenCalledWith('The homepage stays where it is');
    expect(reposition).not.toHaveBeenCalled();
    expect(askToConfirm).not.toHaveBeenCalled();
  });
});
