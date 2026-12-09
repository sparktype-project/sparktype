import type { Manifest } from '@/core/types';

import { hasStoredEditProtection, requiresAuthentication } from '../authPolicy.service';

function createManifest(auth?: Manifest['auth']): Manifest {
  return {
    siteId: 'site-1',
    generatorVersion: '1.0.0',
    title: 'Policy Site',
    description: '',
    theme: { name: 'starter', config: {} },
    structure: [],
    auth,
  };
}

const protectedAuth: NonNullable<Manifest['auth']> = {
  publicKey: 'pk-1',
  credentialId: 'cred-1',
  requiresAuth: true,
  registeredAt: '2025-01-01T00:00:00.000Z',
};

describe('authPolicy.service', () => {
  test('requires authentication only for protected manifests', () => {
    expect(requiresAuthentication(createManifest(protectedAuth))).toBe(true);
    expect(requiresAuthentication(createManifest())).toBe(false);
    expect(requiresAuthentication(createManifest({ ...protectedAuth, requiresAuth: false }))).toBe(false);
  });

  test('reports stored edit protection for any manifest that carries credentials', () => {
    expect(hasStoredEditProtection(createManifest(protectedAuth))).toBe(true);
    expect(hasStoredEditProtection(createManifest())).toBe(false);
  });
});
