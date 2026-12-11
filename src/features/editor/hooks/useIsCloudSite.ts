/**
 * Whether the site the editor is open on lives on Sparktype Cloud.
 *
 * Kept behind one function so the editor can be pointed at a different source of truth without
 * touching every place that needs the answer.
 */
import { useSiteOnlineState } from '@/features/sites/useSiteOnlineState';

/** True once the site rows say the site is a cloud site. */
export function useIsCloudSite(siteId: string): boolean {
  return useSiteOnlineState(siteId).kind === 'cloud';
}
