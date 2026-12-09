import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PrimaryContentFields from '../PrimaryContentFields';

describe('PrimaryContentFields', () => {
  test('the title is the large input itself, with no visible label, found by its accessible name', async () => {
    const onChange = vi.fn();
    render(<PrimaryContentFields frontmatter={{ title: 'About us' }} onFrontmatterChange={onChange} />);

    const input = screen.getByLabelText('Title');
    expect(input).toHaveValue('About us');
    expect(screen.queryByText('Title', { selector: 'label' })).not.toBeInTheDocument();

    await userEvent.type(input, '!');
    expect(onChange).toHaveBeenCalledWith({ title: 'About us!' });
  });
});
