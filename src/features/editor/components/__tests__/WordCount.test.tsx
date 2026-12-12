import { render, screen } from '@testing-library/react';
import WordCount from '../WordCount';

describe('WordCount', () => {
  test.each([[0, '0 words'], [1, '1 word'], [31, '31 words']])('%i reads %s', (count, text) => {
    render(<WordCount count={count} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
