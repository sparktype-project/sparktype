import { useEffect, useRef, useState } from 'react';
import type { WidgetProps } from '@rjsf/utils';
import { Input } from '@/core/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/core/components/ui/popover';
import { cn } from '@/core/libraries/utils';
import { normalizeHexColour } from './colourValue';

const EMPTY_SWATCH = '#f4f4f5';

/**
 * A colour field: a swatch that opens the picker, and the colour as hex text. Typing works too;
 * a colour that is not finished is not a change, and the field says what it wants until it is.
 */
export default function ColorWidget(props: WidgetProps) {
  const { id, value, onChange, label, schema, disabled, readonly, formContext } = props;
  const name = label || schema.title || 'colour';
  const current = typeof value === 'string' ? value : '';

  const [draft, setDraft] = useState(current);
  const [seen, setSeen] = useState(current);
  const [invalid, setInvalid] = useState(false);

  // The value can change from outside (a theme switch, a reset): the text follows it.
  if (current !== seen) {
    setSeen(current);
    setDraft(current);
    setInvalid(false);
  }

  // The form cannot see text that is not a colour yet, so the field tells the page, which can
  // then hold back Save. The report is withdrawn when the problem goes or the field goes.
  const report = useRef(formContext?.reportColourValidity as ((id: string, name: string, invalid: boolean) => void) | undefined);
  report.current = formContext?.reportColourValidity;
  useEffect(() => {
    report.current?.(id, name, invalid);
    return () => report.current?.(id, name, false);
  }, [id, name, invalid]);

  const locked = disabled || readonly;
  const swatchColour = normalizeHexColour(draft) ?? (normalizeHexColour(current) ?? EMPTY_SWATCH);

  const type = (typed: string) => {
    setDraft(typed);
    const colour = normalizeHexColour(typed);
    if (colour) {
      setInvalid(false);
      onChange(colour);
    } else {
      setInvalid(typed.trim() !== '');
    }
  };

  const pick = (colour: string) => {
    setDraft(colour);
    setInvalid(false);
    onChange(colour);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={locked}
              aria-label={`Choose a colour for ${name}`}
              className="size-9 shrink-0 rounded-md border border-input shadow-xs outline-none transition-[box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ backgroundColor: swatchColour }}
            />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-3">
            <input
              type="color"
              aria-label={`Pick a colour for ${name}`}
              value={normalizeHexColour(current) ?? '#000000'}
              onChange={(event) => pick(event.target.value)}
              className="block h-28 w-44 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </PopoverContent>
        </Popover>

        <Input
          id={id}
          aria-label={name}
          value={draft}
          onChange={(event) => type(event.target.value)}
          disabled={locked}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          placeholder="#000000"
          className={cn('w-32 font-mono text-sm', invalid && 'border-destructive')}
        />
      </div>
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          Enter a 6-digit colour, like #0d6efd.
        </p>
      )}
    </div>
  );
}
