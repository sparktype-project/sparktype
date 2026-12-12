const {
  startRegistrationMock,
  startAuthenticationMock,
} = vi.hoisted(() => ({
  startRegistrationMock: vi.fn(),
  startAuthenticationMock: vi.fn(),
}));

vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: startRegistrationMock,
  startAuthentication: startAuthenticationMock,
}));

import { WebAuthnService } from '../webauthn.service';

describe('webauthn.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    Object.defineProperty(window, 'location', {
      value: { hostname: 'localhost' },
      configurable: true,
    });
    Object.defineProperty(window, 'navigator', {
      value: { credentials: {} },
      configurable: true,
    });
    Reflect.set(WebAuthnService as object, 'instance', undefined);
  });

  test('detects browser support and registers credentials in web mode', async () => {
    const service = WebAuthnService.getInstance();
    startRegistrationMock.mockResolvedValue({
      id: 'cred-1',
      response: { publicKey: 'pk-1' },
    });

    expect(service.isSupported()).toBe(true);
    await expect(service.registerCredential('site-1', 'Fixture Site', 'Owner')).resolves.toEqual({
      success: true,
      authConfig: expect.objectContaining({
        credentialId: 'cred-1',
        publicKey: 'pk-1',
        requiresAuth: true,
        userDisplayName: 'Owner',
      }),
    });
  });

  test('authenticates browser credentials and rejects mismatches', async () => {
    const service = WebAuthnService.getInstance();
    startAuthenticationMock.mockResolvedValueOnce({ id: 'cred-1' });
    startAuthenticationMock.mockResolvedValueOnce({ id: 'wrong-id' });

    await expect(
      service.authenticateForSite('site-1', {
        publicKey: 'pk-1',
        credentialId: 'cred-1',
        requiresAuth: true,
        registeredAt: '2025-01-01T00:00:00.000Z',
      })
    ).resolves.toEqual({ success: true, credentialId: 'cred-1' });

    await expect(
      service.authenticateForSite('site-1', {
        publicKey: 'pk-1',
        credentialId: 'cred-1',
        requiresAuth: true,
        registeredAt: '2025-01-01T00:00:00.000Z',
      })
    ).resolves.toEqual({ success: false, error: 'Credential verification failed' });
  });
});
