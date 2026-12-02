import type { Environment, RequestItem } from '../../store';
import { resolveEnvVariables } from '../env';

export interface BolaMutationCase {
  caseNumber: number;
  scenarioName?: string;
  mutatedVariables: Record<string, string>;
  url: string;
  headers: Record<string, string>;
  body?: any;
}

export interface BolaScenario {
  id: string;
  name: string;
  variables: Record<string, string>;
  disabledKeys: string[];
}

/**
 * Deterministically mutates an environment variable value for a given 0-based case index,
 * preserving numeric, UUID, or trailing-digit ID formats where possible.
 */
export function mutateEnvValue(originalValue: string, caseIndex: number): string {
  const trimmed = (originalValue ?? '').trim();
  if (!trimmed) {
    return `mutated_${caseIndex + 1}`;
  }

  // Integer ID
  if (/^-?\d+$/.test(trimmed)) {
    const num = Number.parseInt(trimmed, 10);
    const offsets = [1, -1, 2, -2, 10, 100, 999999, 0];
    const offset = caseIndex < offsets.length ? offsets[caseIndex] : caseIndex + 1;
    let candidate = offset === 0 && num !== 0 ? 0 : offset === 999999 && num !== 999999 ? 999999 : num + offset;
    if (num > 0 && candidate < 0) {
      candidate = num + caseIndex + 2;
    }
    if (String(candidate) === trimmed) {
      candidate = num + caseIndex + 1;
    }
    return String(candidate);
  }

  // Decimal / Float
  if (/^-?\d+\.\d+$/.test(trimmed)) {
    const num = Number.parseFloat(trimmed);
    return (num + caseIndex + 1).toFixed(trimmed.split('.')[1]?.length || 2);
  }

  // UUID v4-like format
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    const hexChars = '0123456789abcdef';
    const chars = trimmed.toLowerCase().split('');
    // Mutate the last 4 hex characters deterministically
    for (let offset = 0; offset < 4; offset++) {
      const idx = chars.length - 1 - offset;
      const curIdx = hexChars.indexOf(chars[idx]);
      const nextIdx = (curIdx + caseIndex + 1 + offset) % 16;
      chars[idx] = hexChars[nextIdx];
    }
    const mutated = chars.join('');
    return mutated === trimmed.toLowerCase()
      ? `${trimmed.slice(0, -1)}${trimmed.endsWith('0') ? '1' : '0'}`
      : mutated;
  }

  // Prefix + trailing digits (e.g. usr_101, order-42)
  const trailingDigits = trimmed.match(/^(.*?)(\d+)$/);
  if (trailingDigits) {
    const [, prefix, digits] = trailingDigits;
    const nextNum = Number.parseInt(digits, 10) + caseIndex + 1;
    return `${prefix}${nextNum}`;
  }

  // Generic string
  return `${trimmed}_mut${caseIndex + 1}`;
}

/**
 * Recursively resolves {{variable}} placeholders in a request body.
 */
export function resolveBodyEnvVariables(
  body: any,
  environment?: Environment | null,
  localVars?: Record<string, string>
): any {
  if (body == null) return body;
  if (typeof body === 'string') {
    return resolveEnvVariables(body, environment, localVars);
  }
  if (Array.isArray(body)) {
    return body.map(item => resolveBodyEnvVariables(item, environment, localVars));
  }
  if (typeof body === 'object') {
    const resolved: Record<string, any> = {};
    for (const [k, v] of Object.entries(body)) {
      resolved[k] = resolveBodyEnvVariables(v, environment, localVars);
    }
    return resolved;
  }
  return body;
}

/**
 * Extracts all {{variable}} keys referenced anywhere in a request's URL, headers, or body.
 */
export function extractReferencedEnvVars(
  req: Pick<RequestItem, 'url' | 'headers' | 'body'>
): Set<string> {
  const referenced = new Set<string>();
  const regex = /\{\{([^}]+)\}\}/g;

  const scanText = (text: string) => {
    if (!text) return;
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;
    while ((match = regex.exec(text)) !== null) {
      const key = match[1].trim();
      if (key) referenced.add(key);
    }
  };

  const scanAny = (val: any) => {
    if (val == null) return;
    if (typeof val === 'string') {
      scanText(val);
    } else if (Array.isArray(val)) {
      val.forEach(scanAny);
    } else if (typeof val === 'object') {
      Object.values(val).forEach(scanAny);
    }
  };

  scanText(req.url);
  for (const v of Object.values(req.headers || {})) {
    scanText(v);
  }
  scanAny(req.body);

  return referenced;
}

/**
 * Generates N BOLA mutation cases for a request by overriding selected environment variables
 * that are actually referenced by that request, while keeping the authentication token unchanged.
 */
export function buildBolaMutationCases(
  req: Pick<RequestItem, 'url' | 'headers' | 'body'>,
  activeEnvironment: Environment | undefined | null,
  selectedVarKeys: string[],
  caseCount: number,
  overrides?: Record<number, Record<string, string>>
): BolaMutationCase[] {
  if (!activeEnvironment || selectedVarKeys.length === 0 || caseCount <= 0) {
    return [];
  }

  const referencedVars = extractReferencedEnvVars(req);
  const applicableVarKeys = selectedVarKeys.filter(key => referencedVars.has(key));
  if (applicableVarKeys.length === 0) {
    return [];
  }

  const baseVarMap = activeEnvironment.variables
    .filter(v => v.enabled && v.key.trim() !== '')
    .reduce((acc, v) => {
      acc[v.key] = v.value;
      return acc;
    }, {} as Record<string, string>);

  const cases: BolaMutationCase[] = [];
  for (let i = 0; i < caseCount; i++) {
    const mutatedVariables: Record<string, string> = {};
    for (const key of applicableVarKeys) {
      const overrideVal = overrides?.[i]?.[key];
      if (overrideVal !== undefined && overrideVal.trim() !== '') {
        mutatedVariables[key] = overrideVal;
      } else {
        mutatedVariables[key] = mutateEnvValue(baseVarMap[key] ?? '', i);
      }
    }

    const resolvedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers || {})) {
      resolvedHeaders[k] = resolveEnvVariables(v, activeEnvironment, mutatedVariables);
    }

    cases.push({
      caseNumber: i + 1,
      mutatedVariables,
      url: resolveEnvVariables(req.url, activeEnvironment, mutatedVariables),
      headers: resolvedHeaders,
      body: resolveBodyEnvVariables(req.body, activeEnvironment, mutatedVariables),
    });
  }

  return cases;
}

/**
 * Generates BOLA mutation cases from user-defined scenario tabs, filtering each scenario's
 * variables to only those actually referenced by the target request.
 */
export function buildBolaMutationCasesFromScenarios(
  req: Pick<RequestItem, 'url' | 'headers' | 'body'>,
  activeEnvironment: Environment | undefined | null,
  scenarios: BolaScenario[]
): BolaMutationCase[] {
  if (scenarios.length === 0) {
    return [];
  }

  const referencedVars = extractReferencedEnvVars(req);
  const cases: BolaMutationCase[] = [];

  scenarios.forEach((scenario, idx) => {
    const mutatedVariables: Record<string, string> = {};
    for (const [rawKey, val] of Object.entries(scenario.variables || {})) {
      const key = rawKey.trim();
      if (!key || scenario.disabledKeys?.includes(key)) continue;
      if (!referencedVars.has(key)) continue;
      mutatedVariables[key] = val;
    }

    if (Object.keys(mutatedVariables).length === 0) {
      return;
    }

    const resolvedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers || {})) {
      resolvedHeaders[k] = resolveEnvVariables(v, activeEnvironment, mutatedVariables);
    }

    cases.push({
      caseNumber: idx + 1,
      scenarioName: scenario.name,
      mutatedVariables,
      url: resolveEnvVariables(req.url, activeEnvironment, mutatedVariables),
      headers: resolvedHeaders,
      body: resolveBodyEnvVariables(req.body, activeEnvironment, mutatedVariables),
    });
  });

  return cases;
}
