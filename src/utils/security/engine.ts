import { fetch } from '@tauri-apps/plugin-http';
import { getSecret } from '../secrets';
import type { BolaMutationCase } from './mutation';

export type { BolaMutationCase };

export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'PASS';
export type TestCategory = 'BASELINE' | 'BOLA' | 'MASS_ASSIGNMENT' | 'BROKEN_AUTH' | 'VERB_TAMPERING' | 'FUZZING';

export interface AuditFinding {
  requestHeaders?: Record<string, string>;
  requestBody?: string;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
  statusCode?: number;
  responseTime?: number;
  id: string;
  category: TestCategory;
  title: string;
  description: string;
  risk: RiskLevel;
  remediation: string;
  payloadSent?: string;
}

export interface SecurityAuditContext {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: any;
  authorizationHeaderKeychainRef?: string;
}

export interface SecurityAuditConfig {
  authHeaderName: string;
  testBaseline?: boolean;
  testBOLA: boolean;
  attackerAuthHeader: string;
  bolaMutationCases?: BolaMutationCase[];
  testBrokenAuth: boolean;
  testMassAssignment: boolean;
  testVerbTampering: boolean;
  testFuzzing: boolean;
}

function createAbortError(message = 'Audit manually aborted by user.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

const sendAuditRequest = async (url: string, method: string, headers: Record<string, string>, body?: any, signal?: AbortSignal) => {
  if (signal?.aborted) throw createAbortError();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 second timeout for non-prod environments
  let onAbortListener: (() => void) | null = null;

  try {
    const abortPromise = new Promise<never>((_, reject) => {
      if (!signal) return;
      onAbortListener = () => {
        clearTimeout(timeoutId);
        controller.abort();
        reject(createAbortError());
      };
      signal.addEventListener('abort', onAbortListener, { once: true });
    });

    const startTime = Date.now();
    const fetchAndRead = async () => {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
        signal: controller.signal
      });
      const responseText = await response.text();
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      return { status: response.status, body: responseText, duration: Date.now() - startTime, headers: responseHeaders };
    };

    const result = await Promise.race([fetchAndRead(), abortPromise]);
    clearTimeout(timeoutId);
    return result;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (signal?.aborted || err?.name === 'AbortError') {
      if (signal?.aborted) {
        throw createAbortError();
      }
      return { status: 0, body: 'Request timed out', duration: 60000, headers: {} };
    }
    return { status: 0, body: String(err), duration: 0, headers: {} };
  } finally {
    if (signal && onAbortListener) {
      signal.removeEventListener('abort', onAbortListener);
    }
  }
};

export async function runSecurityAudit(
  base: SecurityAuditContext,
  config: SecurityAuditConfig,
  onProgress: (msg: string) => void,
  abortSignal?: AbortSignal
): Promise<AuditFinding[]> {
  const findings: AuditFinding[] = [];

  const checkAbort = () => {
    if (abortSignal?.aborted) throw createAbortError();
  };
  
  // Resolve keychain auth header for baseline if needed
  const resolvedBase = { ...base, headers: { ...base.headers } };
  const hasAuthHeader = Object.keys(resolvedBase.headers).some(key => key.toLowerCase() === config.authHeaderName.toLowerCase());
  if (base.authorizationHeaderKeychainRef && !hasAuthHeader) {
    try {
      const secret = await getSecret('request-auth', base.authorizationHeaderKeychainRef!);
      if (secret) {
        // Find existing auth header name or default to configured
        const existingAuthKey = Object.keys(resolvedBase.headers).find(
          key => key.toLowerCase() === config.authHeaderName.toLowerCase()
        ) || config.authHeaderName;
        resolvedBase.headers[existingAuthKey] = secret;
      } else {
        onProgress('[!] Warning: Authorization header could not be resolved from system keychain.');
      }
    } catch (e) {
      onProgress(`[!] Warning: Failed to access system keychain - ${e}`);
    }
  }

  // 0. Pre-flight Liveness & Baseline Check (Runner)
  checkAbort();
  onProgress('[*] Establishing baseline connection (Pre-flight)...');
  const baselineRes = await sendAuditRequest(resolvedBase.url, resolvedBase.method, resolvedBase.headers, resolvedBase.body, abortSignal);
  if (baselineRes.status === 0) {
    findings.push({
      id: 'baseline-fail',
      category: config.testBaseline ? 'BASELINE' : 'BOLA',
      title: 'Baseline Connection Failed',
      description: `The security engine could not establish a connection to ${resolvedBase.url}. The request may have timed out, or the server is completely unresponsive.`,
      risk: 'CRITICAL',
      remediation: 'Ensure the server is running and the URL is correct before attempting a security audit.',
      payloadSent: `Error Details: ${baselineRes.body}`, requestHeaders: resolvedBase.headers, requestBody: resolvedBase.body, responseHeaders: baselineRes.headers, responseBody: baselineRes.body, statusCode: baselineRes.status, responseTime: baselineRes.duration});
    onProgress(`[!] Audit Aborted: Target Unreachable (${baselineRes.body}).`);
    return findings;
  }

  const isBaselineSuccess = baselineRes.status >= 200 && baselineRes.status < 300;
  if (isBaselineSuccess) {
    onProgress(`[✓] Baseline connection successful [${baselineRes.status}] (${baselineRes.duration}ms).`);
  } else {
    onProgress(`[!] Baseline returned non-2xx status [${baselineRes.status}] (${baselineRes.duration}ms).`);
  }

  if (config.testBaseline) {
    findings.push({
      id: isBaselineSuccess ? 'baseline-pass' : 'baseline-http-fail',
      category: 'BASELINE',
      title: isBaselineSuccess ? 'Baseline Request (Runner)' : 'Baseline Request Failed (Runner)',
      description: isBaselineSuccess
        ? `Baseline request succeeded with HTTP ${baselineRes.status} (${baselineRes.duration}ms).`
        : `Baseline request failed with HTTP ${baselineRes.status} (${baselineRes.duration}ms).`,
      risk: isBaselineSuccess ? 'PASS' : (baselineRes.status >= 500 ? 'HIGH' : 'MEDIUM'),
      remediation: isBaselineSuccess ? '' : 'Verify endpoint URL, auth credentials, and request payload.',
      requestHeaders: resolvedBase.headers,
      requestBody: typeof resolvedBase.body === 'string' ? resolvedBase.body : (resolvedBase.body ? JSON.stringify(resolvedBase.body, null, 2) : undefined),
      responseHeaders: baselineRes.headers,
      responseBody: baselineRes.body,
      statusCode: baselineRes.status,
      responseTime: baselineRes.duration,
    });
  }

  // 1. Broken Object Level Authorization (BOLA)
  checkAbort();
  if (config.testBOLA && config.bolaMutationCases && config.bolaMutationCases.length > 0) {
    onProgress(`[*] Queueing BOLA / IDOR variable-mutation tests (${config.bolaMutationCases.length} case(s), keeping auth token unchanged)...`);
    const resolvedAuthKey = Object.keys(resolvedBase.headers).find(
      key => key.toLowerCase() === config.authHeaderName.toLowerCase()
    );
    const resolvedAuthVal = resolvedAuthKey ? resolvedBase.headers[resolvedAuthKey] : undefined;

    for (const caseItem of config.bolaMutationCases) {
      checkAbort();
      const caseHeaders = { ...caseItem.headers };
      if (resolvedAuthKey && resolvedAuthVal) {
        const hasCaseAuth = Object.keys(caseHeaders).some(
          k => k.toLowerCase() === config.authHeaderName.toLowerCase()
        );
        if (!hasCaseAuth) {
          caseHeaders[resolvedAuthKey] = resolvedAuthVal;
        }
      }

      const caseLabel = caseItem.scenarioName || `Case #${caseItem.caseNumber}`;
      const mutatedSummary = Object.entries(caseItem.mutatedVariables)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');

      onProgress(`    [*] ${caseLabel}: ${mutatedSummary}`);
      const bolaRes = await sendAuditRequest(caseItem.url, resolvedBase.method, caseHeaders, caseItem.body, abortSignal);

      if (!isBaselineSuccess) {
        onProgress(`    [!] BOLA ${caseLabel} marked as issue: Baseline failed [${baselineRes.status}], mutated returned [${bolaRes.status}] (${mutatedSummary})`);
        findings.push({
          id: `bola-mut-baseline-fail-${caseItem.caseNumber}`,
          category: 'BOLA',
          title: `BOLA Check Failed — Baseline Unhealthy (${caseLabel})`,
          description: `Baseline request failed with HTTP ${baselineRes.status}, so BOLA authorization cannot be marked as passed (mutated request returned ${bolaRes.status} for: ${mutatedSummary}).`,
          risk: 'HIGH',
          remediation: 'Ensure the baseline request succeeds (2xx) before relying on BOLA authorization checks.',
          payloadSent: `Mutated: { ${mutatedSummary} } | URL: ${caseItem.url}`,
          requestHeaders: caseHeaders,
          requestBody: caseItem.body,
          responseHeaders: bolaRes.headers,
          responseBody: bolaRes.body,
          statusCode: bolaRes.status,
          responseTime: bolaRes.duration
        });
      } else if (bolaRes.status >= 200 && bolaRes.status < 300) {
        onProgress(`    [!] BOLA ${caseLabel} failed: Endpoint returned [${bolaRes.status}] with same token (${mutatedSummary})`);
        findings.push({
          id: `bola-mut-${caseItem.caseNumber}`,
          category: 'BOLA',
          title: `Broken Object Level Authorization (${caseLabel})`,
          description: `The server returned ${bolaRes.status} with the same auth token when mutating: ${mutatedSummary}.`,
          risk: 'CRITICAL',
          remediation: 'Ensure the backend verifies that the authenticated user owns or is authorized to access the mutated resource.',
          payloadSent: `Mutated: { ${mutatedSummary} } | URL: ${caseItem.url}`,
          requestHeaders: caseHeaders,
          requestBody: caseItem.body,
          responseHeaders: bolaRes.headers,
          responseBody: bolaRes.body,
          statusCode: bolaRes.status,
          responseTime: bolaRes.duration
        });
      } else {
        onProgress(`    [✓] BOLA ${caseLabel} passed: Server rejected [${bolaRes.status}] (${mutatedSummary})`);
        findings.push({
          id: `bola-mut-pass-${caseItem.caseNumber}`,
          category: 'BOLA',
          title: `BOLA / IDOR Check (${caseLabel})`,
          description: `Server rejected mutated request (${mutatedSummary}) with status ${bolaRes.status}.`,
          risk: 'PASS',
          remediation: '',
          payloadSent: `Mutated: { ${mutatedSummary} } | URL: ${caseItem.url}`,
          requestHeaders: caseHeaders,
          requestBody: caseItem.body,
          responseHeaders: bolaRes.headers,
          responseBody: bolaRes.body,
          statusCode: bolaRes.status,
          responseTime: bolaRes.duration
        });
      }
    }
  } else if (config.testBOLA && config.attackerAuthHeader) {
    onProgress('[*] Queueing BOLA / IDOR test...');
    const bolaHeaders = { ...resolvedBase.headers };
    
    // Remove the original auth header case-insensitively so the attacker token takes precedence
    const bolaHeaderKeyToRemove = Object.keys(bolaHeaders).find(
      key => key.toLowerCase() === config.authHeaderName.toLowerCase()
    );
    if (bolaHeaderKeyToRemove) {
      delete bolaHeaders[bolaHeaderKeyToRemove];
    }
    
    bolaHeaders[config.authHeaderName] = config.attackerAuthHeader;
    const bolaRes = await sendAuditRequest(resolvedBase.url, resolvedBase.method, bolaHeaders, resolvedBase.body, abortSignal);
    
    if (!isBaselineSuccess) {
      onProgress(`[!] BOLA test marked as issue: Baseline failed [${baselineRes.status}], secondary token returned [${bolaRes.status}]`);
      findings.push({
        id: 'bola-baseline-fail',
        category: 'BOLA',
        title: 'BOLA Check Failed — Baseline Unhealthy',
        description: `Baseline request failed with HTTP ${baselineRes.status}, so BOLA authorization cannot be marked as passed (secondary token returned ${bolaRes.status}).`,
        risk: 'HIGH',
        remediation: 'Ensure the baseline request succeeds (2xx) before relying on BOLA authorization checks.',
        payloadSent: `Headers: { ${config.authHeaderName}: ${config.attackerAuthHeader.substring(0, 15)}... }`,
        requestHeaders: bolaHeaders,
        requestBody: resolvedBase.body,
        responseHeaders: bolaRes.headers,
        responseBody: bolaRes.body,
        statusCode: bolaRes.status,
        responseTime: bolaRes.duration
      });
    } else if (bolaRes.status >= 200 && bolaRes.status < 300) {
      onProgress(`[!] BOLA test failed: Endpoint accepted secondary token [${bolaRes.status}]`);
      findings.push({
        id: 'bola-1',
        category: 'BOLA',
        title: 'Broken Object Level Authorization (IDOR)',
        description: 'The server accepted a request for a resource using a different user\'s token.',
        risk: 'CRITICAL',
        remediation: 'Ensure the backend verifies that the requested resource ID belongs to the user associated with the provided token.',
        payloadSent: `Headers: { ${config.authHeaderName}: ${config.attackerAuthHeader.substring(0, 15)}... }`, requestHeaders: bolaHeaders, requestBody: resolvedBase.body, responseHeaders: bolaRes.headers, responseBody: bolaRes.body, statusCode: bolaRes.status, responseTime: bolaRes.duration});
    } else {
      findings.push({
        id: 'bola-pass',
        category: 'BOLA',
        title: 'BOLA / IDOR Check',
        description: `Server correctly rejected the secondary token with status ${bolaRes.status}.`,
        risk: 'PASS',
        remediation: '', requestHeaders: bolaHeaders, requestBody: resolvedBase.body, responseHeaders: bolaRes.headers, responseBody: bolaRes.body, statusCode: bolaRes.status, responseTime: bolaRes.duration});
      onProgress(`[✓] BOLA test passed: Server rejected secondary token [${bolaRes.status}]`);
    }
  } else if (config.testBOLA) {
    onProgress('[-] Skipping BOLA test (Endpoint does not reference any selected mutation variables).');
  } else if (!config.testBOLA) {
    onProgress('[-] Skipping BOLA test (Disabled).');
  }

  // 2. Broken Authentication
  checkAbort();
  if (config.testBrokenAuth) {
    onProgress(`[*] Queueing Broken Authentication test (Stripping ${config.authHeaderName})...`);
    const noAuthHeaders = { ...resolvedBase.headers };
    
    // Attempt to remove the configured auth header (case-insensitive)
    const headerKeyToRemove = Object.keys(noAuthHeaders).find(
      key => key.toLowerCase() === config.authHeaderName.toLowerCase()
    );
    if (headerKeyToRemove) {
      delete noAuthHeaders[headerKeyToRemove];
    }
    
    const noAuthRes = await sendAuditRequest(resolvedBase.url, resolvedBase.method, noAuthHeaders, resolvedBase.body, abortSignal);
    if (noAuthRes.status >= 200 && noAuthRes.status < 300) {
      onProgress(`[!] Broken Authentication test failed: Endpoint allowed unauthenticated access [${noAuthRes.status}]`);
      findings.push({
        id: 'auth-1',
        category: 'BROKEN_AUTH',
        title: 'Missing Authentication',
        description: `The endpoint returned a successful response even when the ${config.authHeaderName} header was completely removed.`,
        risk: 'CRITICAL',
        remediation: 'Enforce strict authentication middleware on this endpoint.',
        payloadSent: `Headers: (Removed ${config.authHeaderName})`, requestHeaders: noAuthHeaders, requestBody: resolvedBase.body, responseHeaders: noAuthRes.headers, responseBody: noAuthRes.body, statusCode: noAuthRes.status, responseTime: noAuthRes.duration});
    } else {
      onProgress(`[✓] Broken Authentication test passed: Server rejected missing auth [${noAuthRes.status}]`);
      findings.push({
        id: 'auth-pass',
        category: 'BROKEN_AUTH',
        title: 'Authentication Check',
        description: `Server rejected unauthenticated request with status ${noAuthRes.status}.`,
        risk: 'PASS',
        remediation: '', requestHeaders: noAuthHeaders, requestBody: resolvedBase.body, responseHeaders: noAuthRes.headers, responseBody: noAuthRes.body, statusCode: noAuthRes.status, responseTime: noAuthRes.duration});
    }
  } else {
    onProgress('[-] Skipping Broken Authentication test (Disabled).');
  }

  // 3. Mass Assignment
  checkAbort();
  if (config.testMassAssignment && resolvedBase.method !== 'GET' && resolvedBase.body && typeof resolvedBase.body === 'object') {
    onProgress('[*] Queueing Mass Assignment test...');
    const maliciousBody = { 
      ...resolvedBase.body, 
      is_admin: true, 
      role: 'admin',
      permissions: 'superadmin' 
    };
    const massRes = await sendAuditRequest(resolvedBase.url, resolvedBase.method, resolvedBase.headers, maliciousBody, abortSignal);
    if (massRes.status >= 200 && massRes.status < 300) {
      onProgress(`[!] Mass Assignment test failed: Server accepted injected privilege flags [${massRes.status}]`);
      findings.push({
        id: 'mass-1',
        category: 'MASS_ASSIGNMENT',
        title: 'Mass Assignment / Property Injection',
        description: 'The server accepted an injected payload containing restricted privilege flags (e.g. is_admin: true).',
        risk: 'HIGH',
        remediation: 'Use strict schema validation (e.g., Zod or Joi) to explicitly reject unknown or protected properties.',
        payloadSent: JSON.stringify(maliciousBody, null, 2),
        requestHeaders: resolvedBase.headers,
        requestBody: JSON.stringify(maliciousBody, null, 2),
        responseHeaders: massRes.headers,
        responseBody: massRes.body,
        statusCode: massRes.status,
        responseTime: massRes.duration
      });
    } else {
      onProgress(`[✓] Mass Assignment test passed: Server rejected injected flags [${massRes.status}]`);
      findings.push({
        id: 'mass-pass',
        category: 'MASS_ASSIGNMENT',
        title: 'Mass Assignment Check',
        description: `Server rejected injected privilege flags with status ${massRes.status}.`,
        risk: 'PASS',
        remediation: '',
        payloadSent: JSON.stringify(maliciousBody, null, 2),
        requestHeaders: resolvedBase.headers,
        requestBody: JSON.stringify(maliciousBody, null, 2),
        responseHeaders: massRes.headers,
        responseBody: massRes.body,
        statusCode: massRes.status,
        responseTime: massRes.duration
      });
    }
  } else if (!config.testMassAssignment) {
    onProgress('[-] Skipping Mass Assignment test (Disabled).');
  } else {
    onProgress('[-] Skipping Mass Assignment test (Not applicable to GET/empty requests).');
  }

  // 4. Verb Tampering
  checkAbort();
  if (config.testVerbTampering) {
    onProgress('[*] Queueing HTTP Verb Tampering tests...');
    const verbsToTest = ['DELETE', 'PUT', 'PATCH'].filter(v => v !== resolvedBase.method);
    let verbFailures = 0;
    for (const verb of verbsToTest) {
      checkAbort();
      onProgress(`    [*] Testing method: ${verb}...`);
      const verbRes = await sendAuditRequest(resolvedBase.url, verb, resolvedBase.headers, resolvedBase.body, abortSignal);
      if (verbRes.status >= 200 && verbRes.status < 300) {
        verbFailures++;
        onProgress(`    [!] Verb Tampering failed: Endpoint unexpectedly allowed ${verb} [${verbRes.status}]`);
        findings.push({
          id: `verb-${verb}`,
          category: 'VERB_TAMPERING',
          title: `Broken Function Level Auth (${verb})`,
          description: `The endpoint unexpectedly allowed a ${verb} request.`,
          risk: 'HIGH',
          remediation: `Ensure routing strictly denies ${verb} methods for this path unless explicitly authorized.`,
          payloadSent: `Method: ${verb}`,
          requestHeaders: resolvedBase.headers,
          requestBody: resolvedBase.body,
          responseHeaders: verbRes.headers,
          responseBody: verbRes.body,
          statusCode: verbRes.status,
          responseTime: verbRes.duration
        });
      } else {
        onProgress(`    [✓] Server correctly rejected ${verb} [${verbRes.status}]`);
        findings.push({
          id: `verb-pass-${verb}`,
          category: 'VERB_TAMPERING',
          title: `Verb Tampering Check (${verb})`,
          description: `Server correctly rejected ${verb} request with status ${verbRes.status}.`,
          risk: 'PASS',
          remediation: '',
          payloadSent: `Method: ${verb}`,
          requestHeaders: resolvedBase.headers,
          requestBody: resolvedBase.body,
          responseHeaders: verbRes.headers,
          responseBody: verbRes.body,
          statusCode: verbRes.status,
          responseTime: verbRes.duration
        });
      }
    }
    if (verbFailures === 0) {
      onProgress(`[✓] Verb Tampering tests passed.`);
    }
  } else {
    onProgress('[-] Skipping HTTP Verb Tampering tests (Disabled).');
  }

  // 5. 1-Click Fuzzer
  checkAbort();
  if (config.testFuzzing) {
    onProgress('[*] Queueing 1-Click Fuzzer (Edge-case payloads)...');
    const fuzzedBodies = [
      null,
      {},
      { id: "' OR 1=1 --" },
      { test: "A".repeat(10000) }
    ];
    
    if (resolvedBase.method !== 'GET') {
      let fuzzerCrashes = 0;
      let executed = 0;
      const fuzzResults = await Promise.all(fuzzedBodies.map(async (fuzzBody, idx) => {
        checkAbort();
        const res = await sendAuditRequest(resolvedBase.url, resolvedBase.method, resolvedBase.headers, fuzzBody, abortSignal);
        executed++;
        onProgress(`    [*] Fuzz payload ${executed}/${fuzzedBodies.length} completed [${res.status}].`);
        if (res.status >= 500) fuzzerCrashes++;
        return { idx, fuzzBody, res };
      }));

      for (const { idx, fuzzBody, res } of fuzzResults) {
        const payloadPreview = JSON.stringify(fuzzBody);
        if (res.status >= 500) {
          findings.push({
            id: `fuzz-${idx + 1}`,
            category: 'FUZZING',
            title: `Server Instability Detected (Fuzz #${idx + 1})`,
            description: `The server returned a ${res.status} error when presented with malformed edge-case payload.`,
            risk: 'MEDIUM',
            remediation: 'Implement robust global error handling to prevent 500 crashes and avoid leaking stack traces.',
            payloadSent: payloadPreview,
            requestHeaders: resolvedBase.headers,
            requestBody: fuzzBody ? JSON.stringify(fuzzBody, null, 2) : undefined,
            responseHeaders: res.headers,
            responseBody: res.body,
            statusCode: res.status,
            responseTime: res.duration
          });
        } else {
          findings.push({
            id: `fuzz-pass-${idx + 1}`,
            category: 'FUZZING',
            title: `Fuzzing Check (Payload #${idx + 1})`,
            description: `Server handled edge-case payload without crashing (status ${res.status}).`,
            risk: 'PASS',
            remediation: '',
            payloadSent: payloadPreview,
            requestHeaders: resolvedBase.headers,
            requestBody: fuzzBody ? JSON.stringify(fuzzBody, null, 2) : undefined,
            responseHeaders: res.headers,
            responseBody: res.body,
            statusCode: res.status,
            responseTime: res.duration
          });
        }
      }

      if (fuzzerCrashes > 0) {
        onProgress(`[!] Fuzzer test failed: Server crashed ${fuzzerCrashes} time(s).`);
      } else {
        onProgress(`[✓] Fuzzer test passed: No crashes detected.`);
      }
    } else {
      onProgress('[-] Skipping Fuzzer test (Not applicable to GET requests).');
    }
  } else {
    onProgress('[-] Skipping 1-Click Fuzzer (Disabled).');
  }

  onProgress('[🏁] Audit Matrix Execution Complete.');
  return findings;
}
