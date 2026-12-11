import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));

vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

import ContentEditorHeader from '../ContentEditorHeader';

function renderHeader(props: Record<string, unknown> = {}) {
  return render(
    <MemoryRouter initialEntries={['/sites/s1/edit/content/about']}>
      <Routes>
        <Route
          path="/sites/:siteId/edit/content/:slug"
          element={<ContentEditorHeader {...props} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ContentEditorHeader', () => {
  beforeEach(() => {
    storeState.getSiteById = () => ({
      siteId: 's1',
      manifest: { title: 'Studio notes' },
      contentFiles: [
        { path: 'content/home.md', frontmatter: { title: 'Home', homepage: true } },
      ],
    });
  });

  test('the back control is an icon link named Back to pages', () => {
    renderHeader();
    expect(screen.getByRole('link', { name: 'Back to pages' })).toHaveAttribute('href', '/sites/s1/pages');
    expect(screen.queryByText('Pages')).not.toBeInTheDocument();
  });

  test('shows the page state, the page actions, Preview and the settings toggle', async () => {
    const onToggleDrawer = vi.fn();
    renderHeader({ status: <span>Draft</span>, actions: <button type="button">Publish</button>, onToggleDrawer, drawerOpen: false });

    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/sites/s1/view/about');
    await userEvent.click(screen.getByRole('button', { name: 'Page settings' }));
    expect(onToggleDrawer).toHaveBeenCalled();
  });

  test('keeps no site-level publishing controls of its own', () => {
    renderHeader();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
  });
});
