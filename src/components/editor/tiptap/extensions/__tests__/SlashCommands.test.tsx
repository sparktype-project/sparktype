import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Editor, Range } from '@tiptap/core';
import { SlashMenu } from '../../menus/SlashMenu';
import { getCards, type CardDefinition } from '../../cards/cardRegistry';
import { runSlashCard, shouldCloseSlashMenu } from '../SlashCommands';

describe('SlashMenu', () => {
  test('renders group headings and exposes descriptions as tooltips', () => {
    render(<SlashMenu items={getCards()} query="" command={() => {}} />);

    expect(screen.getByText('Media')).toBeInTheDocument();
    expect(screen.getByText('Layout')).toBeInTheDocument();
    expect(screen.getByTitle('Plain paragraph')).toHaveTextContent('Text');
    expect(screen.getByTitle('Upload an image or paste a URL')).toHaveTextContent('Image');
  });

  test('selecting an item passes it and the query to the command', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const command = vi.fn();

    render(<SlashMenu items={getCards()} query="image https://x.com/a.png" command={command} />);

    await user.click(screen.getByText('Image'));

    const selected = command.mock.calls[0]?.[0] as CardDefinition;
    expect(selected.id).toBe('image');
    expect(command.mock.calls[0]?.[1]).toBe('image https://x.com/a.png');
  });

  test('shows no results when nothing matches', () => {
    render(<SlashMenu items={[]} query="zzz" command={() => {}} />);

    expect(screen.getByText('No results')).toBeInTheDocument();
  });
});

describe('shouldCloseSlashMenu', () => {
  test('closes a menu with no matches once a space has been typed', () => {
    expect(shouldCloseSlashMenu('zzz ')).toBe(true);
  });

  test('stays open while the query can still match', () => {
    expect(shouldCloseSlashMenu('zzz')).toBe(false);
    expect(shouldCloseSlashMenu('image https://x.com/a.png')).toBe(false);
  });
});

describe('runSlashCard', () => {
  test('calls the card insert with the parsed parameter', () => {
    const insert = vi.fn();
    const card: CardDefinition = {
      id: 'image',
      title: 'Image',
      description: 'Upload an image or paste a URL',
      group: 'media',
      keywords: ['image'],
      icon: null,
      acceptsParam: true,
      insert,
    };
    const editor = {} as Editor;
    const range: Range = { from: 3, to: 9 };

    runSlashCard(card, { editor, range, query: 'image https://x.com/a.png' });

    expect(insert).toHaveBeenCalledWith({
      editor,
      range,
      param: 'https://x.com/a.png',
    });
  });

  test('does not pass a parameter to a card that does not accept one', () => {
    const insert = vi.fn();
    const card: CardDefinition = {
      id: 'table',
      title: 'Table',
      description: 'Grid of rows and columns',
      group: 'text',
      keywords: ['table'],
      icon: null,
      insert,
    };
    const editor = {} as Editor;
    const range: Range = { from: 1, to: 2 };

    runSlashCard(card, { editor, range, query: 'table 3' });

    expect(insert).toHaveBeenCalledWith({ editor, range, param: undefined });
  });
});
