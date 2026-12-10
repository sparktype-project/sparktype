import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const { storeState } = vi.hoisted(() => ({ storeState: {} as Record<string, unknown> }));
vi.mock('@/core/state/useAppStore', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(storeState),
}));

import MenuSettings from '../MenuSettings';

function renderIt(navOrder: number | undefined, extra: { menuTitle?: string; onMenuTitleChange?: () => void } = {}) {
  storeState.setNavVisibility = vi.fn();
  storeState.getSiteById = () => ({ manifest: { structure: [
    { type: 'page', title: 'Home', slug: 'index', path: 'content/index.md', navOrder: 0 },
    { type: 'page', title: 'About', slug: 'about', path: 'content/about.md', navOrder },
  ] } });
  const onMenuTitleChange = extra.onMenuTitleChange ?? vi.fn();
  render(<MenuSettings siteId="s1" filePath="content/about.md" menuTitle={extra.menuTitle ?? ''} onMenuTitleChange={onMenuTitleChange} />);
  return { onMenuTitleChange };
}

describe('MenuSettings', () => {
  test('the switch reflects the menu flag and changes it', async () => {
    renderIt(undefined);
    const toggle = screen.getByRole('switch', { name: 'Show in header menu' });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(storeState.setNavVisibility).toHaveBeenCalledWith('s1', 'content/about.md', true);
  });

  test('a page in the menu has the switch on', () => {
    renderIt(2);
    expect(screen.getByRole('switch', { name: 'Show in header menu' })).toBeChecked();
  });

  test('the label shows the title as a placeholder, saves what is typed and clears when emptied', async () => {
    const { onMenuTitleChange } = renderIt(2, { menuTitle: '' });
    const input = screen.getByRole('textbox', { name: 'Menu label' });
    expect(input).toHaveAttribute('placeholder', 'About');
    await userEvent.type(input, 'Us');
    expect(onMenuTitleChange).toHaveBeenLastCalledWith('Us');
    await userEvent.clear(input);
    expect(onMenuTitleChange).toHaveBeenLastCalledWith(undefined);
  });

  test('a page under a hidden parent has the switch disabled and says why', () => {
    storeState.setNavVisibility = vi.fn();
    storeState.getSiteById = () => ({ manifest: { structure: [
      { type: 'page', title: 'Home', slug: 'index', path: 'content/index.md', navOrder: 0 },
      { type: 'page', title: 'Company', slug: 'company', path: 'content/company.md', children: [
        { type: 'page', title: 'About', slug: 'company/about', path: 'content/company/about.md', navOrder: 1 },
      ] },
    ] }, contentFiles: [] });
    render(<MenuSettings siteId="s1" filePath="content/company/about.md" menuTitle="" onMenuTitleChange={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'Show in header menu' })).toBeDisabled();
    expect(screen.getByText('Hidden with Company')).toBeInTheDocument();
  });

  test('renders nothing for a page that is not in the structure', () => {
    storeState.getSiteById = () => ({ manifest: { structure: [] } });
    const { container } = render(<MenuSettings siteId="s1" filePath="content/x.md" menuTitle="" onMenuTitleChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
