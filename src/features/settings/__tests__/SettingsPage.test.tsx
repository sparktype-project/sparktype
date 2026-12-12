import { render, screen } from '@testing-library/react';
import SettingsPage from '../SettingsPage';

describe('SettingsPage', () => {
  test('uses the same column and padding as Pages, Menus and Collections', () => {
    const { container } = render(<SettingsPage title="Media">content</SettingsPage>);
    expect(container.firstElementChild).toHaveClass('mx-auto', 'w-full', 'max-w-[1000px]', 'p-6', 'md:p-10');
  });

  test('has the same heading as those screens: large, bold, no subtitle', () => {
    render(<SettingsPage title="Media">content</SettingsPage>);
    const heading = screen.getByRole('heading', { level: 1, name: 'Media' });
    expect(heading).toHaveClass('text-3xl', 'font-bold', 'mb-6');
    expect(heading.nextElementSibling).not.toHaveClass('text-muted-foreground');
  });

  test('keeps forms to a readable width inside the column', () => {
    render(<SettingsPage title="Media"><p>content</p></SettingsPage>);
    expect(screen.getByText('content').parentElement).toHaveClass('max-w-2xl', 'space-y-6');
  });

  test('a wide page uses the whole column', () => {
    render(<SettingsPage title="Theme" wide><p>content</p></SettingsPage>);
    expect(screen.getByText('content').parentElement).not.toHaveClass('max-w-2xl');
  });
});
