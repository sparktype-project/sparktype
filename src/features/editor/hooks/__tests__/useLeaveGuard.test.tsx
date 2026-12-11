import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HashRouter, Route, Routes, useNavigate } from 'react-router-dom';
import LeaveGuardDialog from '@/features/editor/components/LeaveGuardDialog';
import { useLeaveGuard } from '../useLeaveGuard';

function Editor({ active, onDiscard }: { active: boolean; onDiscard: () => void }) {
  const guard = useLeaveGuard(active);
  const navigate = useNavigate();
  return (
    <div>
      <p>Editor</p>
      <button type="button" onClick={() => navigate('/other')}>Go elsewhere</button>
      <button type="button" onClick={() => navigate('/editor?tab=2')}>Same page tab</button>
      <LeaveGuardDialog guard={guard} title="My post" onDiscard={onDiscard} />
    </div>
  );
}

function renderGuard(active: boolean, onDiscard = vi.fn()) {
  window.history.replaceState(null, '', '#/editor');
  return render(
    <HashRouter>
      <Routes>
        <Route path="/editor" element={<Editor active={active} onDiscard={onDiscard} />} />
        <Route path="/other" element={<p>Other page</p>} />
      </Routes>
    </HashRouter>,
  );
}

describe('useLeaveGuard', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '#/');
  });

  test('does not block when nothing is dirty', async () => {
    renderGuard(false);
    await userEvent.click(screen.getByRole('button', { name: 'Go elsewhere' }));
    expect(await screen.findByText('Other page')).toBeInTheDocument();
    expect(screen.queryByText('Leave without updating?')).not.toBeInTheDocument();
  });

  test('blocks a route change while dirty and keeps the editor after Keep editing', async () => {
    renderGuard(true);
    await userEvent.click(screen.getByRole('button', { name: 'Go elsewhere' }));

    expect(screen.getByText('Leave without updating?')).toBeInTheDocument();
    expect(screen.getByText(/Your changes to My post aren't saved\./)).toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

    expect(screen.queryByText('Leave without updating?')).not.toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
  });

  test('Discard changes restores the page and completes the navigation', async () => {
    const onDiscard = vi.fn();
    renderGuard(true, onDiscard);

    await userEvent.click(screen.getByRole('button', { name: 'Go elsewhere' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));

    expect(onDiscard).toHaveBeenCalled();
    expect(await screen.findByText('Other page')).toBeInTheDocument();
  });

  test('does not fire when the hash changes within the same editor page', async () => {
    renderGuard(true);
    await userEvent.click(screen.getByRole('button', { name: 'Same page tab' }));

    expect(screen.queryByText('Leave without updating?')).not.toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
  });

  test('the browser back button is blocked and the editor is restored', async () => {
    window.history.replaceState(null, '', '#/other');
    window.history.pushState(null, '', '#/editor');

    render(
      <HashRouter>
        <Routes>
          <Route path="/editor" element={<Editor active onDiscard={vi.fn()} />} />
          <Route path="/other" element={<p>Other page</p>} />
        </Routes>
      </HashRouter>,
    );

    window.history.back();

    expect(await screen.findByText('Leave without updating?')).toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe('#/editor'));

    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Other page')).toBeInTheDocument();
  });
});
