import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { getCards } from '../../cards/cardRegistry';
import { SlashMenu, type SlashMenuRef } from '../SlashMenu';

function listOf(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-slash-menu-list="true"]');
}

describe('SlashMenu list height', () => {
  test('a max height of 0 is applied, not treated as unlimited', () => {
    const { container } = render(
      <SlashMenu ref={createRef<SlashMenuRef>()} items={getCards()} query="" command={vi.fn()} listMaxHeight={0} />,
    );

    expect(listOf(container)?.style.maxHeight).toBe('0px');
  });

  test('a positive max height is applied', () => {
    const { container } = render(
      <SlashMenu ref={createRef<SlashMenuRef>()} items={getCards()} query="" command={vi.fn()} listMaxHeight={208} />,
    );

    expect(listOf(container)?.style.maxHeight).toBe('208px');
  });

  test('no max height is set only when none is given', () => {
    const { container } = render(
      <SlashMenu ref={createRef<SlashMenuRef>()} items={getCards()} query="" command={vi.fn()} />,
    );

    expect(listOf(container)?.style.maxHeight).toBe('');
  });
});
