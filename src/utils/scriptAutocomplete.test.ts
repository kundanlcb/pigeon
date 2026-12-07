import { describe, it, expect } from 'vitest';
import { getScriptCompletionSpecs } from './scriptAutocomplete';

describe('scriptAutocomplete', () => {
  const envVars = [
    { key: 'baseUrl', value: 'https://api.example.com' },
    { key: 'authToken', value: 'secret', secret: true },
  ];

  it('suggests pigeon members after pigeon.', () => {
    const specs = getScriptCompletionSpecs('pigeon.', envVars);
    expect(specs.map(s => s.label)).toEqual(['response', 'request', 'env', 'test', 'expect']);
  });

  it('suggests response members after pigeon.response.', () => {
    const specs = getScriptCompletionSpecs('const s = pigeon.response.', envVars);
    expect(specs.map(s => s.label)).toEqual(['status', 'json', 'text', 'headers']);
  });

  it('suggests assertion matchers after pigeon.expect(...).', () => {
    const specs = getScriptCompletionSpecs('pigeon.expect(pigeon.response.status).', envVars);
    expect(specs.map(s => s.label)).toEqual(['toEqual', 'toBeGreaterThan', 'toBeLessThan', 'toContain']);
  });

  it('suggests active environment variables inside pigeon.env.get/set strings', () => {
    const specs = getScriptCompletionSpecs("pigeon.env.get('", envVars);
    expect(specs.map(s => s.label)).toEqual(['baseUrl', 'authToken']);
    expect(specs[1].detail).toBe('Secret');
  });
});
