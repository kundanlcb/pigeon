import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runSecurityAudit } from './engine';

const mockFetch = vi.fn();

vi.mock('@tauri-apps/plugin-http', () => ({
  fetch: (...args: any[]) => mockFetch(...args),
}));

vi.mock('../secrets', () => ({
  getSecret: vi.fn().mockResolvedValue(null),
}));

function makeResponse(status: number, body = '{}') {
  return {
    status,
    text: async () => body,
    headers: new Map<string, string>([['content-type', 'application/json']]),
  };
}

describe('security/engine', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('records Baseline Check (Runner) finding when testBaseline is enabled', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(200, '{"ok":true}'));

    const findings = await runSecurityAudit(
      { url: 'https://api.example.com/me', method: 'GET', headers: { Authorization: 'Bearer tok' } },
      {
        authHeaderName: 'Authorization',
        testBaseline: true,
        testBOLA: false,
        attackerAuthHeader: '',
        testBrokenAuth: false,
        testMassAssignment: false,
        testVerbTampering: false,
        testFuzzing: false,
      },
      () => {}
    );

    expect(findings).toHaveLength(1);
    expect(findings[0].category).toBe('BASELINE');
    expect(findings[0].risk).toBe('PASS');
    expect(findings[0].statusCode).toBe(200);
    expect(findings[0].responseBody).toBe('{"ok":true}');
  });

  it('marks BOLA as an issue (not PASS) when baseline request fails with non-2xx', async () => {
    mockFetch
      .mockResolvedValueOnce(makeResponse(401, '{"error":"unauthorized"}')) // baseline fails
      .mockResolvedValueOnce(makeResponse(401, '{"error":"unauthorized"}')); // mutated BOLA request

    const findings = await runSecurityAudit(
      { url: 'https://api.example.com/users/1', method: 'GET', headers: { Authorization: 'Bearer bad' } },
      {
        authHeaderName: 'Authorization',
        testBaseline: true,
        testBOLA: true,
        attackerAuthHeader: '',
        bolaMutationCases: [
          {
            caseNumber: 1,
            scenarioName: 'Scenario 1',
            mutatedVariables: { userId: '2' },
            url: 'https://api.example.com/users/2',
            headers: { Authorization: 'Bearer bad' },
          },
        ],
        testBrokenAuth: false,
        testMassAssignment: false,
        testVerbTampering: false,
        testFuzzing: false,
      },
      () => {}
    );

    const bolaFinding = findings.find(f => f.category === 'BOLA');
    expect(bolaFinding).toBeDefined();
    expect(bolaFinding!.risk).toBe('HIGH');
    expect(bolaFinding!.title).toContain('Baseline Unhealthy');
  });

  it('aborts immediately with AbortError when signal is aborted mid-request', async () => {
    const controller = new AbortController();
    mockFetch.mockImplementationOnce(() => new Promise(() => {})); // never resolves

    const promise = runSecurityAudit(
      { url: 'https://api.example.com/slow', method: 'GET', headers: {} },
      {
        authHeaderName: 'Authorization',
        testBaseline: true,
        testBOLA: false,
        attackerAuthHeader: '',
        testBrokenAuth: false,
        testMassAssignment: false,
        testVerbTampering: false,
        testFuzzing: false,
      },
      () => {},
      controller.signal
    );

    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });
});
