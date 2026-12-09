import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockSave = vi.fn();
const mockWriteTextFile = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: (...args: any[]) => mockSave(...args)
}));

vi.mock('@tauri-apps/plugin-fs', () => ({
  writeTextFile: (...args: any[]) => mockWriteTextFile(...args)
}));

import { saveFileWithDialog } from './file';

describe('saveFileWithDialog', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('uses Tauri save dialog and writeTextFile when running in Tauri', async () => {
    globalThis.window = { __TAURI_INTERNALS__: {} } as any;
    mockSave.mockResolvedValue('/Users/tester/Documents/my-report.json');
    mockWriteTextFile.mockResolvedValue(undefined);

    const saved = await saveFileWithDialog({
      defaultPath: 'pigeon-security-report.json',
      content: '{"ok":true}',
      filters: [{ name: 'JSON Report', extensions: ['json'] }]
    });

    expect(saved).toBe(true);
    expect(mockSave).toHaveBeenCalledWith({
      defaultPath: 'pigeon-security-report.json',
      filters: [{ name: 'JSON Report', extensions: ['json'] }]
    });
    expect(mockWriteTextFile).toHaveBeenCalledWith('/Users/tester/Documents/my-report.json', '{"ok":true}');
  });

  it('returns false without writing when user cancels the Tauri save dialog', async () => {
    globalThis.window = { __TAURI_INTERNALS__: {} } as any;
    mockSave.mockResolvedValue(null);

    const saved = await saveFileWithDialog({
      defaultPath: 'pigeon-security-report.json',
      content: '{"ok":true}'
    });

    expect(saved).toBe(false);
    expect(mockWriteTextFile).not.toHaveBeenCalled();
  });

  it('falls back to browser blob download when not running in Tauri', async () => {
    globalThis.window = {} as any;
    const click = vi.fn();
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    const anchor: any = { click, href: '', download: '' };

    globalThis.document = {
      createElement: vi.fn(() => anchor),
      body: { appendChild, removeChild }
    } as any;
    URL.createObjectURL = vi.fn(() => 'blob:mock-report');
    URL.revokeObjectURL = vi.fn();

    const saved = await saveFileWithDialog({
      defaultPath: 'pigeon-runner-report.json',
      content: '{"ok":true}'
    });

    expect(saved).toBe(true);
    expect(mockSave).not.toHaveBeenCalled();
    expect(anchor.download).toBe('pigeon-runner-report.json');
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-report');
  });
});
