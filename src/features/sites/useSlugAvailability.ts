/**
 * Live availability for a cloud address.
 *
 * The person types a name or an address; this hook asks the service after a short pause and keeps
 * only the answer to the latest request. Local rules (empty, too short, invalid characters) never
 * reach the service. A failed check is not a refusal: creation is still allowed and the service
 * decides.
 */
import { useEffect, useRef, useState } from 'react';
import { getServiceClient } from '@/features/sync/engineInstance';
import type { ServiceClient, SlugCheck } from '@/core/services/sync/serviceClient';

export type SlugAvailabilityState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'taken'
  | 'too_short'
  | 'invalid'
  | 'reserved'
  | 'error';

export interface SlugAvailability {
  state: SlugAvailabilityState;
  suggestion?: string;
  /** The service's own wording for a refused address, shown instead of the generic line. */
  message?: string;
}

export const SLUG_CHECK_DEBOUNCE_MS = 400;
export const SLUG_MIN_LENGTH = 3;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The client the hook needs; tests inject a small fake. */
export type SlugCheckClient = Pick<ServiceClient, 'checkSlug'>;

export interface UseSlugAvailabilityOptions {
  enabled?: boolean;
  client?: SlugCheckClient;
}

function localAvailability(slug: string): SlugAvailability | null {
  if (!slug) return { state: 'idle' };
  if (slug.length < SLUG_MIN_LENGTH) return { state: 'too_short' };
  if (!SLUG_PATTERN.test(slug)) return { state: 'invalid' };
  return null;
}

function fromCheck(check: SlugCheck): SlugAvailability {
  if (check.available) return { state: 'available' };

  return {
    state: check.reason ?? 'invalid',
    ...(check.suggestion ? { suggestion: check.suggestion } : {}),
  };
}

export function useSlugAvailability(
  slug: string,
  { enabled = true, client }: UseSlugAvailabilityOptions = {},
): SlugAvailability {
  const [availability, setAvailability] = useState<SlugAvailability>({ state: 'idle' });
  const latestRequest = useRef(0);

  useEffect(() => {
    const local = localAvailability(slug);

    if (!enabled || local) {
      // Cancel anything in flight: its answer is for an address we are no longer showing.
      latestRequest.current += 1;
      setAvailability(local ?? { state: 'idle' });
      return;
    }

    setAvailability({ state: 'checking' });
    const requestId = ++latestRequest.current;

    const timer = setTimeout(async () => {
      try {
        const check = await (client ?? getServiceClient()).checkSlug(slug);
        if (latestRequest.current !== requestId) return;
        setAvailability(fromCheck(check));
      } catch {
        if (latestRequest.current !== requestId) return;
        setAvailability({ state: 'error' });
      }
    }, SLUG_CHECK_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      // A pending request is not cancelled by the timer clear, so its answer is ignored instead.
      if (latestRequest.current === requestId) latestRequest.current += 1;
    };
  }, [slug, enabled, client]);

  return availability;
}
