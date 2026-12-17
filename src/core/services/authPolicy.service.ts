// src/core/services/authPolicy.service.ts

import type { Manifest } from '@/core/types';

/**
 * Whether edit protection must be enforced for a site.
 *
 * `manifest.auth` is never removed, nulled, or rewritten by this check.
 */
export function requiresAuthentication(manifest: Manifest): boolean {
  return manifest.auth?.requiresAuth === true;
}
