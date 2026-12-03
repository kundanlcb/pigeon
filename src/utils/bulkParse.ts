export interface ParsedKeyValue {
  key: string;
  value: string;
}

function normalizeJsonObject(obj: Record<string, unknown>): ParsedKeyValue[] {
  const result: ParsedKeyValue[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = k.trim();
    if (!key) continue;
    let value = '';
    if (v !== null && v !== undefined) {
      value = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    result.push({ key, value });
  }
  return result;
}

export function formatBulkJson(record: Record<string, string>): string {
  return JSON.stringify(record || {}, null, 2);
}

/**
 * Parses bulk text in JSON object `{ "key": "value" }`, `key: value`, or `KEY=VALUE` format.
 * Returns `{ pairs, isPendingJson }` where `isPendingJson` is true if the user is typing
 * a JSON object that isn't valid JSON yet.
 */
export function parseBulkInput(text: string): { pairs: ParsedKeyValue[]; isPendingJson: boolean } {
  const trimmed = text.trim();
  if (!trimmed) return { pairs: [], isPendingJson: false };

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { pairs: normalizeJsonObject(parsed as Record<string, unknown>), isPendingJson: false };
      }
      return { pairs: [], isPendingJson: true };
    } catch {
      return { pairs: [], isPendingJson: true };
    }
  }

  return { pairs: parseBulkKeyValues(text), isPendingJson: false };
}
/**
 * Parses bulk text in `key: value`, `KEY=VALUE`, or JSON object `{ "key": "value" }` format.
 */
export function parseBulkKeyValues(text: string): ParsedKeyValue[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return normalizeJsonObject(parsed as Record<string, unknown>);
      }
    } catch {
      // Fall through to line-based parsing if not valid JSON
    }
  }

  const pairs: ParsedKeyValue[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const colonIdx = line.indexOf(':');
    const eqIdx = line.indexOf('=');

    let sepIdx = -1;
    if (colonIdx !== -1 && eqIdx !== -1) {
      sepIdx = Math.min(colonIdx, eqIdx);
    } else {
      sepIdx = colonIdx !== -1 ? colonIdx : eqIdx;
    }

    if (sepIdx === -1) {
      pairs.push({ key: line, value: '' });
    } else {
      const key = line.substring(0, sepIdx).trim();
      const value = line.substring(sepIdx + 1).trim();
      if (key || value) {
        pairs.push({ key, value });
      }
    }
  }
  return pairs;
}

/**
 * Parses a pasted JSON string into one or more key-value scenario maps.
 * Supports either a single JSON object `{ "var": "val" }` or an array of objects.
 */
export function parseJsonScenarios(text: string): Array<Record<string, string>> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('JSON input is empty.');
  }

  const parsed = JSON.parse(trimmed);

  const toRecord = (item: unknown): Record<string, string> => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Each scenario must be a JSON object of key-value pairs.');
    }
    const record: Record<string, string> = {};
    for (const { key, value } of normalizeJsonObject(item as Record<string, unknown>)) {
      record[key] = value;
    }
    return record;
  };

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new Error('JSON array must contain at least one scenario object.');
    }
    return parsed.map(toRecord);
  }

  return [toRecord(parsed)];
}
