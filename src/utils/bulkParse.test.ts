import { describe, it, expect } from 'vitest';
import { formatBulkJson, parseBulkInput, parseBulkKeyValues, parseJsonScenarios } from './bulkParse';

describe('bulkParse', () => {
  it('parses key: value, KEY=VALUE, and JSON object formats', () => {
    expect(parseBulkKeyValues('clientId: 123\nloanId = 456\n# comment\n')).toEqual([
      { key: 'clientId', value: '123' },
      { key: 'loanId', value: '456' },
    ]);

    expect(parseBulkKeyValues('{"clientId": 999, "active": true}')).toEqual([
      { key: 'clientId', value: '999' },
      { key: 'active', value: 'true' },
    ]);
  });

  it('parses single JSON object or array of objects for scenarios', () => {
    expect(parseJsonScenarios('{"clientId": "111", "loanId": "222"}')).toEqual([
      { clientId: '111', loanId: '222' },
    ]);

    expect(parseJsonScenarios('[{"clientId": "111"}, {"clientId": "222"}]')).toEqual([
      { clientId: '111' },
      { clientId: '222' },
    ]);

    expect(() => parseJsonScenarios('[]')).toThrow();
  });

  it('formats record as comma-separated JSON and flags incomplete JSON while typing', () => {
    expect(formatBulkJson({ a: '1', b: '2' })).toBe('{\n  "a": "1",\n  "b": "2"\n}');
    expect(parseBulkInput('{"a": "1",')).toEqual({ pairs: [], isPendingJson: true });
    expect(parseBulkInput('{"a": "1", "b": "2"}')).toEqual({
      pairs: [
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ],
      isPendingJson: false,
    });
  });
});
