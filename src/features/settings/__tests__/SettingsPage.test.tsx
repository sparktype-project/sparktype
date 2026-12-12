import { render, screen } from '@testing-library/react';
import SettingsPage from '../SettingsPage';

describe('SettingsPage', () => {
  test('uses the same column and padding as Pages, Menus and Collections', () => {
    const { container } = render(<SettingsPage title="Media">content</SettingsPage>);
    expect(container.firstElementChild).toHaveClass('mx-auto', 'w-full', 'max-w-[1000px]', 'p-6', 'md:p-10');
  });

  test('has the same heading as those screens: large and bold', () => {
    render(<SettingsPage title="Media">content</SettingsPage>);
    expect(screen.getByRole('heading', { level: 1, name: 'Media' })).toHaveClass('text-3xl', 'font-bold');
  });

  test('shows a description under the heading when there is one, and leaves the heading where it was', () => {
    render(<SettingsPage title="Media" description="Choose how images are stored.">content</SettingsPage>);
    const heading = screen.getByRole('heading', { level: 1, name: 'Media' });
    const description = screen.getByText('Choose how images are stored.');
    expect(heading.nextElementSibling).toBe(description);
    expect(description).toHaveClass('text-muted-foreground');
    expect(heading.parentElement).toHaveClass('mb-6');
  });

  test('without a description the heading has the same spacing', () => {
    render(<SettingsPage title="Media">content</SettingsPage>);
    expect(screen.getByRole('heading', { name: 'Media' }).parentElement).toHaveClass('mb-6');
    expect(screen.getByRole('heading', { name: 'Media' }).nextElementSibling).toBeNull();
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
