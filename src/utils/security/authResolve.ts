import type { Auth, Collection, Environment, RequestItem } from '../../store';
import { resolveEnvVariables } from '../env';
import { getSecret } from '../secrets';
import { getCachedOAuthToken, getOAuthCacheKey } from '../oauth';

/**
 * Returns a copy of the environment with any keychain-stored secret variables hydrated.
 */
export async function hydrateEnvironmentSecrets(
  environment?: Environment | null
): Promise<Environment | undefined> {
  if (!environment) return undefined;

  const variables = await Promise.all(
    environment.variables.map(async (v) => {
      if (v.enabled && v.key.trim() && v.secret && v.secretStored) {
        try {
          const secretVal = await getSecret(environment.id, v.key);
          if (secretVal !== null && secretVal !== undefined) {
            return { ...v, value: secretVal };
          }
        } catch {
          // Keep existing value if keychain lookup fails
        }
      }
      return v;
    })
  );

  return { ...environment, variables };
}

/**
 * Merges collection-level headers, filters disabled headers, resolves {{var}} placeholders,
 * and injects Authorization/API-Key headers from request or collection auth settings.
 */
export async function resolveAuditHeaders(
  req: Pick<RequestItem, 'headers' | 'disabledHeaders' | 'auth'>,
  collection: Pick<Collection, 'headers'> | undefined | null,
  environment?: Environment | null
): Promise<Record<string, string>> {
  const disabledSet = new Set((req.disabledHeaders || []).map((k) => k.toLowerCase()));
  const rawMerged: Record<string, string> = {};

  for (const [k, v] of Object.entries(req.headers || {})) {
    if (!k.trim() || disabledSet.has(k.toLowerCase())) continue;
    rawMerged[k] = v;
  }

  if (collection?.headers) {
    const existingLower = new Set(Object.keys(rawMerged).map((k) => k.toLowerCase()));
    for (const [k, v] of Object.entries(collection.headers)) {
      if (k.trim() && v && !existingLower.has(k.toLowerCase()) && !disabledSet.has(k.toLowerCase())) {
        rawMerged[k] = v;
      }
    }
  }

  const resolvedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMerged)) {
    const resolvedKey = resolveEnvVariables(k, environment);
    resolvedHeaders[resolvedKey] = resolveEnvVariables(v, environment);
  }

  const hasHeaderCI = (name: string) =>
    Object.keys(resolvedHeaders).some((k) => k.toLowerCase() === name.toLowerCase());

  const effectiveAuth: Auth | undefined = req.auth;

  if (!effectiveAuth || effectiveAuth.type === 'none') {
    return resolvedHeaders;
  }

  if (effectiveAuth.type === 'bearer' && !hasHeaderCI('Authorization')) {
    let token = effectiveAuth.bearerToken || '';
    if (effectiveAuth.bearerTokenInKeychain && effectiveAuth.bearerTokenKeychainRef) {
      try {
        token = (await getSecret('request-auth', effectiveAuth.bearerTokenKeychainRef)) ?? token;
      } catch {
        // Fallback to stored token if keychain unavailable
      }
    }
    const resolvedToken = resolveEnvVariables(token, environment);
    if (resolvedToken) {
      resolvedHeaders['Authorization'] = `Bearer ${resolvedToken}`;
    }
  } else if (effectiveAuth.type === 'basic' && !hasHeaderCI('Authorization')) {
    const username = resolveEnvVariables(effectiveAuth.basicUsername || '', environment);
    let password = effectiveAuth.basicPassword || '';
    if (effectiveAuth.basicPasswordInKeychain && effectiveAuth.basicPasswordKeychainRef) {
      try {
        password = (await getSecret('request-auth', effectiveAuth.basicPasswordKeychainRef)) ?? password;
      } catch {
        // Fallback to stored password
      }
    }
    const resolvedPassword = resolveEnvVariables(password, environment);
    if (username || resolvedPassword) {
      resolvedHeaders['Authorization'] = `Basic ${btoa(`${username}:${resolvedPassword}`)}`;
    }
  } else if (effectiveAuth.type === 'api_key' && effectiveAuth.apiKeyIn !== 'query') {
    const keyName = resolveEnvVariables(effectiveAuth.apiKeyKey || '', environment).trim();
    let keyVal = effectiveAuth.apiKeyValue || '';
    if (effectiveAuth.apiKeyValueInKeychain && effectiveAuth.apiKeyValueKeychainRef) {
      try {
        keyVal = (await getSecret('request-auth', effectiveAuth.apiKeyValueKeychainRef)) ?? keyVal;
      } catch {
        // Fallback
      }
    }
    const resolvedVal = resolveEnvVariables(keyVal, environment);
    if (keyName && resolvedVal && !hasHeaderCI(keyName)) {
      resolvedHeaders[keyName] = resolvedVal;
    }
  } else if (effectiveAuth.type === 'oauth2_client_credentials' && !hasHeaderCI('Authorization')) {
    const tokenUrl = resolveEnvVariables(effectiveAuth.tokenUrl || '', environment);
    const clientId = resolveEnvVariables(effectiveAuth.clientId || '', environment);
    const scope = effectiveAuth.scope ? resolveEnvVariables(effectiveAuth.scope, environment) : undefined;
    if (tokenUrl && clientId) {
      const cached = getCachedOAuthToken(getOAuthCacheKey(tokenUrl, clientId, scope));
      if (cached) {
        resolvedHeaders['Authorization'] = `Bearer ${cached}`;
      }
    }
  }

  return resolvedHeaders;
}
