/**
 * The account surface the account store depends on. The billing and sign-out calls live on
 * `ServiceClient`; the store takes only the narrow slice it needs so tests can inject a small fake.
 */
import type { BillingSummary, ServiceClient } from './serviceClient';

export type { BillingSummary };

export type BillingState = BillingSummary['state'];

/** What the account store needs from the service client. */
export type AccountClient = Pick<ServiceClient, 'me' | 'listSites' | 'getBilling' | 'signOut'>;
