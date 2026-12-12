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

/**
 * Whether the manifest carries stored edit-protection credentials.
 *
 * Use this for anything that reacts to the *contents* of a site — export
 * warnings, backup guidance.
 */
export function hasStoredEditProtection(manifest: Manifest): boolean {
  return manifest.auth?.requiresAuth === true;
}
