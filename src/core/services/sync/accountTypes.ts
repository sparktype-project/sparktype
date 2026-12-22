/**
 * The account surface the account store depends on. The billing and sign-out calls live on
 * `ServiceClient`; the account summary and the terms reads live on the auth client. The store
 * takes only the narrow slice it needs so tests can inject a small fake.
 */
import type { AuthAccount } from './authClient';
import type { BillingSummary, ServiceClient } from './serviceClient';

export type { BillingSummary };

export type BillingState = BillingSummary['state'];

/** What the account store needs from the service and auth clients. */
export type AccountClient = Pick<
  ServiceClient,
  'me' | 'listSites' | 'getSite' | 'getBilling' | 'signOut'
> & {
  /** `GET /v1/account`: the terms version and marketing choice the store shows. */
  getAccount(): Promise<AuthAccount>;
};
