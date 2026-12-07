export interface ScriptSuggestionSpec {
  label: string;
  kind: 'property' | 'method' | 'snippet' | 'variable';
  detail: string;
  documentation?: string;
  insertText: string;
  isSnippet?: boolean;
}

/**
 * Computes context-aware autocomplete suggestions for Pigeon's JavaScript pre-request and test scripts.
 */
export function getScriptCompletionSpecs(
  textUntilPosition: string,
  envVariables: Array<{ key: string; value: string; secret?: boolean }>
): ScriptSuggestionSpec[] {
  // 1. Inside pigeon.env.get('...') or pigeon.env.set('...')
  const envArgMatch = textUntilPosition.match(/pigeon\.env\.(?:get|set)\(\s*(['"])([^'"]*)$/);
  if (envArgMatch) {
    return envVariables.map((v) => ({
      label: v.key,
      kind: 'variable',
      detail: v.secret ? 'Secret' : v.value || '""',
      documentation: `Active environment variable "${v.key}"`,
      insertText: v.key,
    }));
  }

  // 2. pigeon.env.
  if (/pigeon\.env\.[a-zA-Z0-9_]*$/.test(textUntilPosition)) {
    return [
      {
        label: 'get',
        kind: 'method',
        detail: '(key: string) => string | undefined',
        documentation: 'Reads an environment variable value.',
        insertText: "get('${1:varName}')",
        isSnippet: true,
      },
      {
        label: 'set',
        kind: 'method',
        detail: '(key: string, value: string) => void',
        documentation: 'Sets or updates an environment variable value.',
        insertText: "set('${1:varName}', ${2:'value'})",
        isSnippet: true,
      },
    ];
  }

  // 3. pigeon.request.
  if (/pigeon\.request\.[a-zA-Z0-9_]*$/.test(textUntilPosition)) {
    return [
      { label: 'url', kind: 'property', detail: 'string', documentation: 'Request URL', insertText: 'url' },
      { label: 'method', kind: 'property', detail: 'string', documentation: 'HTTP method', insertText: 'method' },
      { label: 'headers', kind: 'property', detail: 'Record<string, string>', documentation: 'Request headers map', insertText: 'headers' },
      { label: 'body', kind: 'property', detail: 'any', documentation: 'Request body', insertText: 'body' },
    ];
  }

  // 4. pigeon.response.
  if (/pigeon\.response\.[a-zA-Z0-9_]*$/.test(textUntilPosition)) {
    return [
      { label: 'status', kind: 'property', detail: 'number', documentation: 'HTTP status code', insertText: 'status' },
      { label: 'json', kind: 'method', detail: '() => any', documentation: 'Parses the response body as JSON.', insertText: 'json()' },
      { label: 'text', kind: 'method', detail: '() => string', documentation: 'Returns the raw response body as text.', insertText: 'text()' },
      { label: 'headers', kind: 'property', detail: 'Record<string, string>', documentation: 'Response headers map', insertText: 'headers' },
    ];
  }

  // 5. pigeon.expect(...).
  if (/pigeon\.expect\([^)]*\)\.[a-zA-Z0-9_]*$/.test(textUntilPosition)) {
    return [
      {
        label: 'toEqual',
        kind: 'method',
        detail: '(expected: any) => void',
        documentation: 'Asserts strict equality (===).',
        insertText: 'toEqual(${1:expected})',
        isSnippet: true,
      },
      {
        label: 'toBeGreaterThan',
        kind: 'method',
        detail: '(expected: number) => void',
        documentation: 'Asserts value > expected.',
        insertText: 'toBeGreaterThan(${1:0})',
        isSnippet: true,
      },
      {
        label: 'toBeLessThan',
        kind: 'method',
        detail: '(expected: number) => void',
        documentation: 'Asserts value < expected.',
        insertText: 'toBeLessThan(${1:1000})',
        isSnippet: true,
      },
      {
        label: 'toContain',
        kind: 'method',
        detail: '(expected: any) => void',
        documentation: 'Asserts string or array contains expected.',
        insertText: 'toContain(${1:expected})',
        isSnippet: true,
      },
    ];
  }

  // 6. pigeon.
  if (/pigeon\.[a-zA-Z0-9_]*$/.test(textUntilPosition)) {
    return [
      { label: 'response', kind: 'property', detail: 'ResponseContext', documentation: 'HTTP response object (status, json, text, headers)', insertText: 'response' },
      { label: 'request', kind: 'property', detail: 'RequestContext', documentation: 'HTTP request object (url, method, headers, body)', insertText: 'request' },
      { label: 'env', kind: 'property', detail: '{ get, set }', documentation: 'Active environment variable accessor', insertText: 'env' },
      {
        label: 'test',
        kind: 'method',
        detail: '(name: string, fn: () => void) => void',
        documentation: 'Defines a test assertion block.',
        insertText: "test('${1:Status code is 200}', () => {\n  ${2:pigeon.expect(pigeon.response.status).toEqual(200);}\n});",
        isSnippet: true,
      },
      {
        label: 'expect',
        kind: 'method',
        detail: '(val: any) => Expectation',
        documentation: 'Creates an assertion on a value.',
        insertText: 'expect(${1:pigeon.response.status}).toEqual(${2:200})',
        isSnippet: true,
      },
    ];
  }

  // 7. Top-level snippets & globals
  return [
    {
      label: 'pigeon',
      kind: 'property',
      detail: 'PigeonContext',
      documentation: 'Pigeon scripting API (response, request, env, test, expect)',
      insertText: 'pigeon',
    },
    {
      label: 'pigeon.test (Status 200)',
      kind: 'snippet',
      detail: 'Snippet: Assert HTTP 200 status',
      insertText: "pigeon.test('${1:Status code is 200}', () => {\n  pigeon.expect(pigeon.response.status).toEqual(${2:200});\n});",
      isSnippet: true,
    },
    {
      label: 'pigeon.test (JSON field)',
      kind: 'snippet',
      detail: 'Snippet: Parse JSON response and assert field',
      insertText: "pigeon.test('${1:Response has expected data}', () => {\n  const data = pigeon.response.json();\n  pigeon.expect(data.${2:id}).toEqual(${3:1});\n});",
      isSnippet: true,
    },
    {
      label: 'pigeon.env.set (From JSON response)',
      kind: 'snippet',
      detail: 'Snippet: Save response JSON field into environment variable',
      insertText: "const data = pigeon.response.json();\npigeon.env.set('${1:token}', data.${2:token});",
      isSnippet: true,
    },
  ];
}
