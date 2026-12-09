import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddToMenuDialog from '../AddToMenuDialog';

const pages = [
  { path: 'content/careers.md', title: 'Careers', address: '/careers' },
  { path: 'content/contact.md', title: 'Contact', address: '/contact' },
];

function setup(list = pages) {
  const onAdd = vi.fn();
  render(<AddToMenuDialog open pages={list} onAdd={onAdd} onOpenChange={vi.fn()} />);
  return { onAdd };
}

describe('AddToMenuDialog', () => {
  test('adds the page that was chosen', async () => {
    const { onAdd } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Add Careers' }));
    expect(onAdd).toHaveBeenCalledWith('content/careers.md');
  });

  test('typing narrows the list', async () => {
    setup();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search pages' }), 'cont');
    expect(screen.queryByRole('button', { name: 'Add Careers' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Contact' })).toBeInTheDocument();
  });

  test('says so when every page is already in the menu', () => {
    setup([]);
    expect(screen.getByText('Every page is already in the menu')).toBeInTheDocument();
  });
});
