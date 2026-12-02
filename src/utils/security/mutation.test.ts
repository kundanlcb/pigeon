import { describe, it, expect } from 'vitest';
import { mutateEnvValue, buildBolaMutationCases, buildBolaMutationCasesFromScenarios, resolveBodyEnvVariables } from './mutation';
import type { Environment } from '../../store';

describe('security/mutation', () => {
  it('mutates numeric, UUID, trailing-digit, and string values deterministically', () => {
    expect(mutateEnvValue('100', 0)).toBe('101');
    expect(mutateEnvValue('100', 1)).toBe('99');
    expect(mutateEnvValue('usr_42', 0)).toBe('usr_43');
    expect(mutateEnvValue('usr_42', 1)).toBe('usr_44');

    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    const mutUuid = mutateEnvValue(uuid, 0);
    expect(mutUuid).not.toBe(uuid);
    expect(mutUuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    expect(mutateEnvValue('alpha', 0)).toBe('alpha_mut1');
  });

  it('resolves environment variables recursively inside request bodies', () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Test',
      variables: [
        { id: 'v1', key: 'userId', value: '10', enabled: true },
        { id: 'v2', key: 'orgId', value: 'org_1', enabled: true },
      ],
    };

    const resolved = resolveBodyEnvVariables(
      { type: 'json', raw: '{"user":"{{userId}}","org":"{{orgId}}"}' },
      env,
      { userId: '99' }
    );
    expect(resolved).toEqual({ type: 'json', raw: '{"user":"99","org":"org_1"}' });
  });

  it('builds N mutation cases mutating all selected variables together with optional overrides', () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Test',
      variables: [
        { id: 'v1', key: 'baseUrl', value: 'https://api.example.com', enabled: true },
        { id: 'v2', key: 'userId', value: '10', enabled: true },
        { id: 'v3', key: 'accountId', value: 'acc_1', enabled: true },
      ],
    };

    const cases = buildBolaMutationCases(
      {
        url: '{{baseUrl}}/users/{{userId}}/accounts/{{accountId}}',
        headers: { Authorization: 'Bearer keep-me', 'X-User': '{{userId}}' },
        body: { type: 'raw', raw: '{"target":"{{accountId}}"}' },
      },
      env,
      ['userId', 'accountId'],
      2,
      { 1: { userId: '999' } }
    );

    expect(cases).toHaveLength(2);
    expect(cases[0].caseNumber).toBe(1);
    expect(cases[0].mutatedVariables).toEqual({ userId: '11', accountId: 'acc_2' });
    expect(cases[0].url).toBe('https://api.example.com/users/11/accounts/acc_2');
    expect(cases[0].headers).toEqual({ Authorization: 'Bearer keep-me', 'X-User': '11' });
    expect(cases[0].body).toEqual({ type: 'raw', raw: '{"target":"acc_2"}' });

    expect(cases[1].caseNumber).toBe(2);
    expect(cases[1].mutatedVariables).toEqual({ userId: '999', accountId: 'acc_3' });
    expect(cases[1].url).toBe('https://api.example.com/users/999/accounts/acc_3');
  });

  it('filters out selected variables not referenced by an endpoint and skips endpoints using none', () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Test',
      variables: [
        { id: 'v1', key: 'baseUrl', value: 'https://api.example.com', enabled: true },
        { id: 'v2', key: 'userId', value: '10', enabled: true },
        { id: 'v3', key: 'orderId', value: '20', enabled: true },
        { id: 'v4', key: 'orgId', value: '30', enabled: true },
      ],
    };

    const partialCases = buildBolaMutationCases(
      { url: '{{baseUrl}}/users/{{userId}}', headers: {} },
      env,
      ['userId', 'orderId', 'orgId'],
      2
    );
    expect(partialCases).toHaveLength(2);
    expect(partialCases[0].mutatedVariables).toEqual({ userId: '11' });

    const unusedCases = buildBolaMutationCases(
      { url: '{{baseUrl}}/health', headers: {} },
      env,
      ['userId', 'orderId', 'orgId'],
      2
    );
    expect(unusedCases).toEqual([]);
  });

  it('builds BOLA cases from scenario tabs respecting disabledKeys and referenced vars', () => {
    const env: Environment = {
      id: 'env-1',
      name: 'Test',
      variables: [
        { id: 'v1', key: 'baseUrl', value: 'https://api.example.com', enabled: true },
        { id: 'v2', key: 'clientId', value: '12345', enabled: true },
        { id: 'v3', key: 'loanId', value: '23323', enabled: true },
      ],
    };

    const cases = buildBolaMutationCasesFromScenarios(
      { url: '{{baseUrl}}/clients/{{clientId}}', headers: {} },
      env,
      [
        { id: 's1', name: 'Scenario 1', variables: { clientId: '999', loanId: '888' }, disabledKeys: [] },
        { id: 's2', name: 'Scenario 2', variables: { clientId: '777' }, disabledKeys: ['clientId'] },
      ]
    );

    expect(cases).toHaveLength(1);
    expect(cases[0].scenarioName).toBe('Scenario 1');
    expect(cases[0].mutatedVariables).toEqual({ clientId: '999' });
    expect(cases[0].url).toBe('https://api.example.com/clients/999');
  });
});
