/**
 * The cloud address field: a lowercase input with the fixed domain suffix and one status line.
 *
 * The same field is used by the create dialog today and by move-to-cloud later, so the wording
 * and the accessibility wiring live here rather than being repeated at each call site.
 */
import { useId } from 'react';
import { CheckCircle2, Info, Loader2, XCircle } from 'lucide-react';
import { Input } from '@/core/components/ui/input';
import { cn } from '@/core/libraries/utils';
import { CLOUD_DOMAIN } from './siteAddress';
import type { SlugAvailability, SlugAvailabilityState } from './useSlugAvailability';

interface AddressFieldProps {
  value: string;
  onChange: (value: string) => void;
  availability: SlugAvailability;
  disabled?: boolean;
}

const INVALID_STATES: SlugAvailabilityState[] = ['taken', 'too_short', 'invalid', 'reserved'];

export function AddressField({ value, onChange, availability, disabled }: AddressFieldProps) {
  const id = useId();
  const statusId = `${id}-status`;
  const { state, suggestion } = availability;
  const invalid = INVALID_STATES.includes(state);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        Address
      </label>

      <div
        className={cn(
          'flex items-stretch overflow-hidden rounded-md border border-input shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
          invalid && 'border-destructive focus-within:border-destructive focus-within:ring-destructive/20',
          disabled && 'opacity-50',
        )}
      >
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
          disabled={disabled}
          aria-invalid={invalid}
          aria-describedby={state === 'idle' ? undefined : statusId}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="rounded-none border-0 shadow-none focus-visible:ring-0 aria-invalid:border-0 aria-invalid:ring-0"
        />
        <span className="flex shrink-0 items-center border-l border-input bg-muted/40 px-3 text-sm text-muted-foreground">
          .{CLOUD_DOMAIN}
        </span>
      </div>

      {state !== 'idle' && (
        <p
          id={statusId}
          role="status"
          className={cn(
            'flex items-start gap-1.5 text-sm',
            state === 'available' && 'text-green-600 dark:text-green-400',
            invalid && 'text-destructive',
            (state === 'checking' || state === 'error') && 'text-muted-foreground',
          )}
        >
          <StatusIcon state={state} />
          <span>
            <StatusText
              state={state}
              slug={value}
              suggestion={suggestion}
              message={availability.message}
              onChange={onChange}
            />
          </span>
        </p>
      )}
    </div>
  );
}

function StatusIcon({ state }: { state: SlugAvailabilityState }) {
  if (state === 'checking') {
    return <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />;
  }

  if (state === 'available') {
    return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;
  }

  if (INVALID_STATES.includes(state)) {
    return <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;
  }

  return <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;
}

function StatusText({
  state,
  slug,
  suggestion,
  message,
  onChange,
}: {
  state: SlugAvailabilityState;
  slug: string;
  suggestion?: string;
  message?: string;
  onChange: (value: string) => void;
}) {
  switch (state) {
    case 'checking':
      return <>Checking {slug}.{CLOUD_DOMAIN}</>;
    case 'available':
      return (
        <>
          {slug}.{CLOUD_DOMAIN} is available
        </>
      );
    case 'taken':
      return suggestion ? (
        <>
          {slug} is taken. Try{' '}
          <button
            type="button"
            onClick={() => onChange(suggestion)}
            className="font-medium underline underline-offset-4"
          >
            {suggestion}
          </button>
        </>
      ) : (
        <>{slug} is taken. Try another address.</>
      );
    case 'too_short':
      return <>Use at least 3 characters.</>;
    case 'invalid':
      return message ? <>{message}</> : <>Use lowercase letters, numbers and hyphens.</>;
    case 'reserved':
      return <>That address isn&apos;t available.</>;
    case 'error':
      return <>We couldn&apos;t check this address. You can still continue.</>;
    default:
      return null;
  }
}
