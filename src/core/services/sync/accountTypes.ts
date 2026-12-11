/**
 * The account surface Sparktype Services will expose once E1 lands.
 *
 * E1 adds `getBilling` and `signOut` to `ServiceClient`; until both changes are merged this file
 * carries the contract so the account store can compile and be tested on its own. The store
 * depends on `AccountClient`, not on the whole `ServiceClient`, so the real client satisfies it
 * after the merge without any further change here.
 */
import type { ServiceClient } from './serviceClient';

export type BillingState = 'none' | 'active' | 'past_due' | 'suspended' | 'canceled';

/** `GET /v1/billing`, as returned by the service. */
export interface BillingSummary {
  /** False while billing is switched off for the service: every subscription state is ignored. */
  enforced: boolean;
  state: BillingState;
  via?: string;
  plan: string;
  limits: { maxSites: number; [key: string]: unknown };
  graceUntil: string | null;
  currentPeriodEnd: string | null;
  canceledAt: string | null;
  usage: Record<string, unknown>;
}

/** The account methods E1 adds to `ServiceClient`. */
export interface AccountMethods {
  getBilling(): Promise<BillingSummary>;
  signOut(): Promise<void>;
}

/** What the account store needs: `me` and `listSites` plus E1's account methods. */
export type AccountClient = Pick<ServiceClient, 'me' | 'listSites'> & AccountMethods;
