import { useId, useState, type FormEvent } from 'react';
import type { PaletteColor } from '@/core/types';
import { isPaletteName, makeCustomColor, mergePalette } from '@/core/services/palette.service';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';

export interface PaletteEditorProps {
  /** The resolved palette: theme colours merged with the site's entries. */
  palette: PaletteColor[];
  /** The active theme's own palette, used to tell theme colours from custom ones. */
  themePalette: PaletteColor[];
  /** Receives the site's palette entries, ready for `manifest.theme.palette`. */
  onChange: (next: PaletteColor[]) => void;
}

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function labelForName(name: string): string {
  return name
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function sameColor(a: PaletteColor, b: PaletteColor): boolean {
  return a.bg === b.bg && a.fg === b.fg && a.border === b.border;
}

/**
 * Edits the site's palette entries. Theme colours can be restyled or reset;
 * custom colours can be added and removed. Content still stores only a name,
 * and the build emits the CSS from these values.
 */
export function PaletteEditor({ palette, themePalette, onChange }: PaletteEditorProps) {
  const nameId = useId();
  const colourId = useId();
  const errorId = useId();
  const [name, setName] = useState('');
  const [bg, setBg] = useState('#336699');
  const [error, setError] = useState<string | null>(null);

  const themeColors = mergePalette(themePalette, undefined);
  const themeByName = new Map(themeColors.map((color) => [color.name, color]));
  const sitePalette = palette.filter((color) => {
    const themeColor = themeByName.get(color.name);

    return !themeColor || !sameColor(themeColor, color);
  });

  const upsert = (entry: PaletteColor) => {
    onChange([...sitePalette.filter((color) => color.name !== entry.name), entry]);
  };

  const remove = (target: string) => {
    onChange(sitePalette.filter((color) => color.name !== target));
  };

  const handleAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmed = name.trim();

    if (!isPaletteName(trimmed)) {
      setError('Use a lowercase name: letters, numbers and hyphens.');
      return;
    }

    if (palette.some((color) => color.name === trimmed)) {
      setError('That name is already in the palette. Restyle it above, or pick another name.');
      return;
    }

    const color = makeCustomColor(trimmed, labelForName(trimmed), bg);

    if (!color) {
      setError('Choose a background colour.');
      return;
    }

    setError(null);
    setName('');
    onChange([...sitePalette, color]);
  };

  return (
    <div>
      <ul className="space-y-3">
        {palette.map((color) => {
          const themeColor = themeByName.get(color.name);
          const isThemeColor = Boolean(themeColor);
          const overridden = themeColor ? !sameColor(themeColor, color) : false;
          const canOverride = HEX_COLOR_PATTERN.test(color.bg);
          const hintId = `${nameId}-${color.name}-hint`;

          return (
            <li key={color.name} className="flex flex-wrap items-center gap-3">
              <span
                aria-hidden="true"
                className="h-8 w-8 rounded border"
                style={{ backgroundColor: color.bg, borderColor: color.border }}
              />
              <span className="min-w-32 flex-1">
                <span className="block text-sm font-medium">{color.label}</span>
                <span className="block text-xs text-muted-foreground">{color.name}</span>
              </span>
              {isThemeColor ? (
                <>
                  <input
                    type="color"
                    aria-label={`Change ${color.label} background`}
                    aria-describedby={canOverride ? undefined : hintId}
                    value={canOverride ? color.bg : '#000000'}
                    disabled={!canOverride}
                    onChange={(event) => {
                      const next = makeCustomColor(color.name, color.label, event.target.value);

                      if (next) {
                        upsert(next);
                      }
                    }}
                    className="h-8 w-12 cursor-pointer rounded border disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  {canOverride ? null : (
                    <p id={hintId} className="basis-full text-xs text-muted-foreground">
                      This colour is generated from the theme's primary colour.
                    </p>
                  )}
                  {overridden ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => remove(color.name)}
                    >
                      Reset {color.label}
                    </Button>
                  ) : null}
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(color.name)}
                >
                  Remove {color.label}
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <form onSubmit={handleAdd} className="mt-6 space-y-3 border-t pt-4">
        <h4 className="text-sm font-medium">Add a colour</h4>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor={nameId} className="text-sm font-medium">
              Colour name
            </label>
            <Input
              id={nameId}
              value={name}
              placeholder="brand"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={colourId} className="text-sm font-medium">
              Colour
            </label>
            <input
              id={colourId}
              type="color"
              value={bg}
              onChange={(event) => setBg(event.target.value)}
              className="h-9 w-14 cursor-pointer rounded border"
            />
          </div>
          <Button type="submit">Add colour</Button>
        </div>
        {error ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
