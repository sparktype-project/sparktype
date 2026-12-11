import { useEffect } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';
import { useIsCloudSite } from '@/features/editor/hooks/useIsCloudSite';
import { useServicesSyncStore } from '@/core/services/sync/servicesSyncStore';
import { EditorProvider } from '../EditorProvider';
import { useEditor } from '../useEditor';

vi.mock('@/features/sites/useSiteOnlineState', () => ({ useSiteOnlineState: vi.fn() }));
vi.mock('@/features/editor/hooks/useIsCloudSite', () => ({ useIsCloudSite: vi.fn() }));

const mockOnlineState = vi.mocked(useSiteOnlineState);
const mockIsCloudSite = vi.mocked(useIsCloudSite);

function state(kind: 'local' | 'cloud' | 'unknown') {
  return { kind, online: false, suspended: false, siteUrl: null, goingOnline: false };
}

function Probe({ published }: { published: boolean }) {
  const { editMode, registerPageInfo } = useEditor();
  useEffect(() => {
    registerPageInfo({ siteId: 's1', title: 'Post', published });
  }, [published, registerPageInfo]);
  return <output data-testid="mode">{editMode}</output>;
}

function renderProvider(published: boolean) {
  return render(
    <EditorProvider>
      <Probe published={published} />
    </EditorProvider>,
  );
}

describe('EditorProvider edit mode', () => {
  beforeEach(() => {
    useServicesSyncStore.setState({ statuses: {} });
    mockOnlineState.mockReturnValue(state('cloud'));
    mockIsCloudSite.mockReturnValue(true);
  });

  test('a published cloud page holds its edits', async () => {
    renderProvider(true);
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('held'));
  });

  test('a draft on a cloud site autosaves', async () => {
    renderProvider(false);
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('autosave'));
  });

  test('a published page on a local site keeps autosaving', async () => {
    mockIsCloudSite.mockReturnValue(false);
    mockOnlineState.mockReturnValue(state('local'));
    renderProvider(true);
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('autosave'));
  });

  test('an unknown site without sync state is treated as not cloud', async () => {
    mockIsCloudSite.mockReturnValue(false);
    mockOnlineState.mockReturnValue(state('unknown'));
    renderProvider(true);
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('autosave'));
  });

  test('an unknown site that is already syncing holds a published page', async () => {
    mockIsCloudSite.mockReturnValue(false);
    mockOnlineState.mockReturnValue(state('unknown'));
    useServicesSyncStore.setState({ statuses: { s1: { status: 'synced' } } });
    renderProvider(true);
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('held'));
  });
});
