import type { Collection, Environment, EnvironmentVariable, RequestItem } from '../store';
import { extractReferencedEnvVars } from './security/mutation';

/**
 * Builds an Environment from a map of key -> { value, enabled } entries.
 */
export function buildEnvironmentFromMap(
  name: string,
  varMap: Map<string, { value: string; enabled: boolean }>
): Environment {
  const variables: EnvironmentVariable[] = [];
  for (const [key, entry] of varMap.entries()) {
    const trimmedKey = key.trim();
    if (!trimmedKey) continue;
    variables.push({
      id: `var-${crypto.randomUUID()}`,
      key: trimmedKey,
      value: entry.value,
      enabled: entry.enabled,
      secret: false,
    });
  }

  return {
    id: `env-${crypto.randomUUID()}`,
    name,
    variables,
  };
}

/**
 * Adds any {{variable}} placeholders referenced in requests that are not already in varMap.
 */
export function collectMissingRequestVars(
  requests: Array<Pick<RequestItem, 'url' | 'headers' | 'body'>>,
  varMap: Map<string, { value: string; enabled: boolean }>
): void {
  for (const req of requests) {
    const refs = extractReferencedEnvVars(req);
    for (const key of refs) {
      if (!varMap.has(key)) {
        varMap.set(key, { value: '', enabled: true });
      }
    }
  }
}

/**
 * Extracts collection-level variables and referenced {{var}} placeholders
 * from an imported Postman or Pigeon collection JSON into a default Environment.
 */
export function extractEnvironmentFromCollection(
  rawJson: any,
  collection: Collection
): Environment | null {
  const varMap = new Map<string, { value: string; enabled: boolean }>();

  const rawVars = Array.isArray(rawJson?.variable)
    ? rawJson.variable
    : Array.isArray(rawJson?.variables)
      ? rawJson.variables
      : [];

  for (const v of rawVars) {
    const key = String(v?.key || v?.name || '').trim();
    if (!key) continue;
    varMap.set(key, {
      value: v?.value !== undefined && v?.value !== null ? String(v.value) : '',
      enabled: v?.disabled !== true && v?.enabled !== false,
    });
  }

  collectMissingRequestVars(collection.requests || [], varMap);

  if (varMap.size === 0) {
    return null;
  }

  return buildEnvironmentFromMap(collection.name, varMap);
}
