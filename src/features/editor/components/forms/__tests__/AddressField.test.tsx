import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { LocalSiteData, StructureNode } from '@/core/types';
import { EditorContext, type EditorContextType } from '@/features/editor/contexts/EditorContext';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from 'sonner';
import AddressField from '../AddressField';

const node = (path: string, title: string, extra: Partial<StructureNode> = {}): StructureNode => ({
  type: 'page', title, slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, ...extra,
});
const file = (path: string, frontmatter: Record<string, unknown> = {}) => ({
  slug: path.replace(/^content\//, '').replace(/\.md$/, ''), path, content: '', frontmatter: { title: path, layout: 'page', ...frontmatter },
});

const site = {
  siteId: 's1',
  manifest: {
    siteId: 's1', title: 'T',
    collections: [
      { id: 'news', name: 'News', contentPath: 'content/news', defaultItemLayout: 'post' },
      { id: 'blog', name: 'Blog', contentPath: 'content/posts', defaultItemLayout: 'post' },
    ],
    structure: [
      node('content/index.md', 'Home'),
      node('content/about.md', 'About', { children: [node('content/about/team.md', 'Team', { children: [node('content/about/team/lead.md', 'Lead')] }), node('content/about/careers.md', 'Careers')] }),
      node('content/our-news.md', 'Our news'),
    ],
  },
  contentFiles: [
    file('content/index.md', { homepage: true }), file('content/about.md'), file('content/about/team.md'), file('content/about/team/lead.md'),
    file('content/about/careers.md'), file('content/our-news.md', { collection: 'news' }),
  ],
} as unknown as LocalSiteData;

const calls: string[] = [];

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderField(filePath: string, rename: ReturnType<typeof vi.fn> = vi.fn(async () => ({ success: true, newFilePath: 'x' }))) {
  calls.length = 0;
  storeState.getSiteById = () => site;
  storeState.renamePageKeepingAddress = rename;
  const editor = { triggerSave: vi.fn(async () => { calls.push('save'); }) } as unknown as EditorContextType;
  render(
    <MemoryRouter initialEntries={[`/sites/s1/edit/content/${filePath.replace(/^content\//, '').replace(/\.md$/, '')}`]}>
      <EditorContext.Provider value={editor}>
        <Routes><Route path="*" element={<><AddressField siteId="s1" filePath={filePath} /><Where /></>} /></Routes>
      </EditorContext.Provider>
    </MemoryRouter>,
  );
  return { rename };
}

async function typeAndEnter(text: string) {
  const input = screen.getByRole('textbox', { name: 'Address' });
  await userEvent.clear(input);
  await userEvent.type(input, `${text}{Enter}`);
}

describe('AddressField', () => {
  test('shows the parent as text and the last segment as the editable part', () => {
    renderField('content/about/team.md');
    expect(screen.getByText('/about/')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('team');
  });

  test('a top-level page has just a slash in front', () => {
    renderField('content/about.md');
    expect(screen.getByText('/')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('about');
  });

  test('changing it and pressing Enter asks first, with the address now and after and the pages under it', async () => {
    const { rename } = renderField('content/about/team.md');
    await typeAndEnter('squad');
    expect(screen.getByText('Change the address of Team?')).toBeInTheDocument();
    expect(screen.getByText('/about/team')).toBeInTheDocument();
    expect(screen.getByText('/about/squad')).toBeInTheDocument();
    expect(screen.getByText('1 page under it changes too.')).toBeInTheDocument();
    expect(rename).not.toHaveBeenCalled();
  });

  test('cancel puts the old address back', async () => {
    const { rename } = renderField('content/about/team.md');
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('team');
    expect(rename).not.toHaveBeenCalled();
  });

  test('confirming saves first, renames keeping the old address, then follows the page', async () => {
    const rename = vi.fn(async () => { calls.push('rename'); return { success: true, newFilePath: 'content/about/squad.md' }; });
    renderField('content/about/team.md', rename);
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/edit/content/about/squad'));
    expect(rename).toHaveBeenCalledWith('s1', 'content/about/team.md', 'about/squad', true);
    expect(calls).toEqual(['save', 'rename']);
  });

  test('a held address change is kept for Update and does not rename the file now', async () => {
    calls.length = 0;
    storeState.getSiteById = () => site;
    storeState.renamePageKeepingAddress = vi.fn();
    const onSlugChange = vi.fn();
    render(
      <MemoryRouter initialEntries={['/sites/s1/edit/content/about/team']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <AddressField
                  siteId="s1"
                  filePath="content/about/team.md"
                  slug="about/team"
                  holdChanges
                  onSlugChange={onSlugChange}
                />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));

    expect(onSlugChange).toHaveBeenCalledWith('about/squad');
    expect(storeState.renamePageKeepingAddress).not.toHaveBeenCalled();
    expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/edit/content/about/team');
  });

  test('unticking keep the old address passes false', async () => {
    const { rename } = renderField('content/about/team.md');
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep the old address working' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    await vi.waitFor(() => expect(rename).toHaveBeenCalledWith('s1', 'content/about/team.md', 'about/squad', false));
  });

  test('makes the typed text into a web address', async () => {
    renderField('content/about/team.md');
    await typeAndEnter('Our Squad!');
    expect(screen.getByText('/about/our-squad')).toBeInTheDocument();
  });

  test('empty is refused with a message and no dialog', async () => {
    renderField('content/about/team.md');
    const input = screen.getByRole('textbox', { name: 'Address' });
    await userEvent.clear(input);
    await userEvent.type(input, '{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent("Address can't be empty");
    expect(screen.queryByText(/Change the address/)).not.toBeInTheDocument();
  });

  test('an address another page already has is refused', async () => {
    renderField('content/about/team.md');
    await typeAndEnter('careers');
    expect(screen.getByRole('alert')).toHaveTextContent('Another page has that address');
    expect(screen.queryByText(/Change the address/)).not.toBeInTheDocument();
  });

  test('an address that a collection page already serves is refused, though no file has that name', async () => {
    renderField('content/about.md');
    await typeAndEnter('news');
    expect(screen.getByRole('alert')).toHaveTextContent('Another page has that address');
  });

  test('an address that is a collection folder is refused', async () => {
    renderField('content/about.md');
    await typeAndEnter('posts');
    expect(screen.getByRole('alert')).toHaveTextContent('A collection uses that address');
  });

  test('switching to another page shows that page, not the last one', () => {
    storeState.getSiteById = () => site;
    storeState.renamePageKeepingAddress = vi.fn();
    const ui = (filePath: string) => <MemoryRouter><AddressField siteId="s1" filePath={filePath} /></MemoryRouter>;
    const { rerender } = render(ui('content/about/team.md'));
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('team');
    rerender(ui('content/about.md'));
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('about');
  });

  test('an unchanged value does nothing', async () => {
    const { rename } = renderField('content/about/team.md');
    await typeAndEnter('team');
    expect(screen.queryByText(/Change the address/)).not.toBeInTheDocument();
    expect(rename).not.toHaveBeenCalled();
  });

  test('Escape puts the old address back', async () => {
    renderField('content/about/team.md');
    const input = screen.getByRole('textbox', { name: 'Address' });
    await userEvent.clear(input);
    await userEvent.type(input, 'abc{Escape}');
    expect(input).toHaveValue('team');
  });

  test('a failed rename shows the reason and does not follow', async () => {
    const rename = vi.fn(async () => ({ success: false, error: 'No can do' }));
    renderField('content/about/team.md', rename);
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No can do'));
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue('team');
    expect(screen.getByTestId('where')).toHaveTextContent('/sites/s1/edit/content/about/team');
  });

  test('pressing Enter again while the rename runs does not start a second one', async () => {
    let finish: (value: { success: boolean; newFilePath: string }) => void = () => {};
    const rename = vi.fn(() => new Promise<{ success: boolean; newFilePath: string }>((resolve) => { finish = resolve; }));
    renderField('content/about/team.md', rename);
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    await vi.waitFor(() => expect(rename).toHaveBeenCalledTimes(1));
    await userEvent.type(screen.getByRole('textbox', { name: 'Address' }), '{Enter}');
    expect(screen.queryByText(/Change the address/)).not.toBeInTheDocument();
    finish({ success: true, newFilePath: 'content/about/squad.md' });
    expect(rename).toHaveBeenCalledTimes(1);
  });

  test('a save that fails says nothing was changed', async () => {
    const rename = vi.fn();
    renderField('content/about/team.md', rename);
    const editor = { triggerSave: vi.fn(async () => { throw new Error('disk full'); }) } as unknown as EditorContextType;
    cleanup();
    storeState.getSiteById = () => site;
    storeState.renamePageKeepingAddress = rename;
    render(
      <MemoryRouter initialEntries={['/sites/s1/edit/content/about/team']}>
        <EditorContext.Provider value={editor}><AddressField siteId="s1" filePath="content/about/team.md" /></EditorContext.Provider>
      </MemoryRouter>,
    );
    await typeAndEnter('squad');
    await userEvent.click(screen.getByRole('button', { name: 'Change address' }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Your changes couldn't be saved, so the address wasn't changed."));
    expect(rename).not.toHaveBeenCalled();
  });

  test('text with no letters or numbers in it says so, rather than that it is empty', async () => {
    renderField('content/about/team.md');
    await typeAndEnter('！？');
    expect(screen.getByRole('alert')).toHaveTextContent('Use letters or numbers in the address');
  });

  test('the homepage address is just text', () => {
    renderField('content/index.md');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('page-address')).toHaveTextContent('/');
  });

  test('a collection page shows its collection address as text', () => {
    renderField('content/our-news.md');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('page-address')).toHaveTextContent('/news');
    cleanup();
  });
});
