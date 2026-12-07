import { describe, it, expect, vi } from 'vitest';
import { hydrateEnvironmentSecrets, resolveAuditHeaders } from './authResolve';
import type { Environment } from '../../store';

vi.mock('../secrets', () => ({
  getSecret: vi.fn(async (scope: string, key: string) => {
    if (scope === 'env-1' && key === 'apiToken') return 'keychain-env-token';
    if (scope === 'request-auth' && key === 'req-bearer-ref') return 'keychain-bearer-token';
    return null;
  }),
}));

describe('security/authResolve', () => {
  it('hydrates keychain-stored secret environment variables', async () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Prod',
      variables: [
        { id: 'v1', key: 'apiToken', value: '', enabled: true, secret: true, secretStored: true },
        { id: 'v2', key: 'baseUrl', value: 'https://api.example.com', enabled: true },
      ],
    };

    const hydrated = await hydrateEnvironmentSecrets(env);
    expect(hydrated?.variables[0].value).toBe('keychain-env-token');
    expect(hydrated?.variables[1].value).toBe('https://api.example.com');
  });

  it('merges collection headers, filters disabled headers, and injects bearer auth', async () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Prod',
      variables: [{ id: 'v1', key: 'apiToken', value: 'secret-123', enabled: true }],
    };

    const headers = await resolveAuditHeaders(
      {
        headers: { 'X-Drop': 'nope', Accept: 'application/json' },
        disabledHeaders: ['x-drop'],
        auth: { type: 'bearer', bearerToken: '{{apiToken}}' },
      },
      {
        headers: { 'X-Org': 'acme', Authorization: 'Bearer collection-fallback' },
      },
      env
    );

    expect(headers).toEqual({
      Accept: 'application/json',
      'X-Org': 'acme',
      Authorization: 'Bearer collection-fallback',
    });

    // When collection doesn't set Authorization, request bearer auth is injected
    const headersFromReqAuth = await resolveAuditHeaders(
      {
        headers: {},
        auth: { type: 'bearer', bearerTokenInKeychain: true, bearerTokenKeychainRef: 'req-bearer-ref' },
      },
      { headers: {} },
      env
    );

    expect(headersFromReqAuth).toEqual({
      Authorization: 'Bearer keychain-bearer-token',
    });
  });
});
