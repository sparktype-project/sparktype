import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

const { storeState, addOrUpdateContentFile, navigate } = vi.hoisted(() => ({
  storeState: {} as Record<string, unknown>,
  addOrUpdateContentFile: vi.fn<(siteId: string, path: string, markdown: string) => Promise<boolean>>(
    async () => true,
  ),
  navigate: vi.fn(),
}));

vi.mock('@/core/state/useAppStore', () => {
  const useAppStore = (selector: (state: Record<string, unknown>) => unknown) => selector(storeState);
  Object.assign(useAppStore, {
    getState: () => ({ addOrUpdateContentFile }),
  });
  return { useAppStore };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import NewPageDialog from '../NewPageDialog';

describe('NewPageDialog', () => {
  beforeEach(() => {
    addOrUpdateContentFile.mockClear();
    navigate.mockClear();
    storeState.getSiteById = () => ({ contentFiles: [] });
  });

  test('creates a new page as a draft and opens it', async () => {
    render(
      <MemoryRouter>
        <NewPageDialog siteId="s1" open onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Page title'), 'About us');
    await userEvent.click(screen.getByRole('button', { name: 'Create page' }));

    await waitFor(() => expect(addOrUpdateContentFile).toHaveBeenCalled());
    const [, path, markdown] = addOrUpdateContentFile.mock.calls[0];
    expect(path).toBe('content/about-us.md');
    expect(markdown).toContain('published: false');
    expect(navigate).toHaveBeenCalledWith('/sites/s1/edit/content/about-us');
  });
});
