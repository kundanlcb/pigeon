import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, Trash2, Check } from 'lucide-react';
import type { EnvironmentVariable } from '../store';
import { formatBulkJson, parseBulkInput } from '../utils/bulkParse';

interface ScenarioRow {
  key: string;
  value: string;
}

interface BolaScenarioEditorProps {
  items: Record<string, string>;
  onChange: (items: Record<string, string>) => void;
  disabledKeys: string[];
  onDisabledKeysChange: (disabledKeys: string[]) => void;
  envVariables: EnvironmentVariable[];
  isBulk?: boolean;
}

function buildRowsFromItems(items: Record<string, string>): ScenarioRow[] {
  const rows = Object.entries(items || {}).map(([key, value]) => ({ key, value }));
  rows.push({ key: '', value: '' });
  return rows;
}

export function BolaScenarioEditor({
  items,
  onChange,
  disabledKeys,
  onDisabledKeysChange,
  envVariables,
  isBulk = false,
}: BolaScenarioEditorProps) {
  const [rows, setRows] = useState<ScenarioRow[]>(() => buildRowsFromItems(items));
  const [bulkDraft, setBulkDraft] = useState<string>(() => formatBulkJson(items || {}));
  const [isBulkJsonPending, setIsBulkJsonPending] = useState(false);
  const [openRowIdx, setOpenRowIdx] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isBulk) {
      setBulkDraft(formatBulkJson(items || {}));
      setIsBulkJsonPending(false);
    }
  }, [isBulk]);

  useEffect(() => {
    const currentRecord: Record<string, string> = {};
    for (const r of rows) {
      if (r.key.trim()) currentRecord[r.key.trim()] = r.value;
    }
    if (JSON.stringify(currentRecord) !== JSON.stringify(items || {})) {
      setRows(buildRowsFromItems(items));
    }
  }, [items]);

  useEffect(() => {
    if (isBulk) {
      setBulkDraft(formatBulkJson(items || {}));
      setIsBulkJsonPending(false);
    }
  }, [isBulk]);

  useEffect(() => {
    if (openRowIdx === null) return;
    setTimeout(() => searchInputRef.current?.focus(), 0);

    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenRowIdx(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenRowIdx(null);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openRowIdx]);

  const syncToParent = (nextRows: ScenarioRow[]) => {
    const record: Record<string, string> = {};
    for (const r of nextRows) {
      const k = r.key.trim();
      if (k) record[k] = r.value;
    }
    onChange(record);
    const nextDisabled = disabledKeys.filter(k => Object.hasOwn(record, k));
    if (nextDisabled.length !== disabledKeys.length) {
      onDisabledKeysChange(nextDisabled);
    }
  };

  const namedKeys = rows.map(r => r.key.trim()).filter(Boolean);
  const selectedCount = namedKeys.filter(k => !disabledKeys.includes(k)).length;
  const allSelected = namedKeys.length > 0 && selectedCount === namedKeys.length;

  const toggleAll = () => {
    onDisabledKeysChange(allSelected ? namedKeys : []);
  };

  const toggleKey = (key: string) => {
    onDisabledKeysChange(
      disabledKeys.includes(key)
        ? disabledKeys.filter(k => k !== key)
        : [...disabledKeys, key]
    );
  };

  const handleSelectEnvVar = (rowIdx: number, varKey: string) => {
    const nextRows = rows.map((r, i) => (i === rowIdx ? { ...r, key: varKey } : r));
    if (rowIdx === nextRows.length - 1 && varKey.trim()) {
      nextRows.push({ key: '', value: '' });
    }
    setRows(nextRows);
    syncToParent(nextRows);
    setOpenRowIdx(null);
    setSearchQuery('');
  };

  const handleValueChange = (rowIdx: number, value: string) => {
    const nextRows = rows.map((r, i) => (i === rowIdx ? { ...r, value } : r));
    setRows(nextRows);
    syncToParent(nextRows);
  };

  const handleDeleteRow = (rowIdx: number) => {
    const nextRows = rows.filter((_, i) => i !== rowIdx);
    if (nextRows.length === 0 || nextRows[nextRows.length - 1].key.trim() !== '') {
      nextRows.push({ key: '', value: '' });
    }
    setRows(nextRows);
    syncToParent(nextRows);
  };

  if (isBulk) {
    return (
      <div className="flex flex-col w-full space-y-1.5">
        <textarea
          value={bulkDraft}
          onChange={(e) => {
            const text = e.target.value;
            setBulkDraft(text);
            const { pairs, isPendingJson } = parseBulkInput(text);
            setIsBulkJsonPending(isPendingJson);
            if (!isPendingJson) {
              const record: Record<string, string> = {};
              for (const p of pairs) {
                if (p.key.trim()) record[p.key.trim()] = p.value;
              }
              onChange(record);
            }
          }}
          placeholder={'{\n  "clientId": "99999",\n  "loanId": "88888"\n}'}
          className="w-full h-36 bg-surface-bg border border-border-strong rounded p-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent resize-y leading-relaxed"
          spellCheck={false}
        />
        {isBulkJsonPending && (
          <div className="text-[11px] text-yellow-400 font-mono">
            Waiting for valid JSON syntax...
          </div>
        )}
      </div>
    );
  }

  const filteredEnvVars = envVariables.filter(v =>
    v.key.toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  return (
    <div className="flex flex-col p-2">
      <div className="border border-border-strong rounded-lg overflow-hidden">
        <div
          className="grid gap-px bg-border-strong text-[11px] font-semibold text-text-secondary uppercase tracking-wider border-b border-border-strong"
          style={{ gridTemplateColumns: '40px 250px minmax(0, 1fr) 40px' }}
        >
          <div className="py-1.5 px-2 bg-surface-bg text-center flex items-center justify-center">
            <input
              type="checkbox"
              aria-label="Select all variables"
              checked={allSelected}
              onChange={toggleAll}
              className="accent-accent w-3.5 h-3.5 cursor-pointer"
            />
          </div>
          <div className="py-1.5 px-3 bg-surface-bg flex items-center">Env Variable</div>
          <div className="py-1.5 px-3 bg-surface-bg flex items-center">Mutated Value</div>
          <div className="py-1.5 px-2 bg-surface-bg" />
        </div>

        {rows.map((row, idx) => {
          const trimmedKey = row.key.trim();
          const isLastEmpty = idx === rows.length - 1 && !trimmedKey;
          return (
            <div
              key={idx}
              className="grid gap-px bg-border-strong text-[13px] group border-b border-border-strong last:border-b-0"
              style={{ gridTemplateColumns: '40px 250px minmax(0, 1fr) 40px' }}
            >
              <div className="bg-app-bg flex items-center justify-center">
                {trimmedKey && (
                  <input
                    type="checkbox"
                    aria-label={`Use ${trimmedKey}`}
                    checked={!disabledKeys.includes(trimmedKey)}
                    onChange={() => toggleKey(trimmedKey)}
                    className="accent-accent w-3.5 h-3.5 cursor-pointer"
                  />
                )}
              </div>

              <div className="bg-app-bg relative min-h-[34px]">
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setDropdownRect({ top: rect.bottom + 2, left: rect.left, width: Math.max(rect.width, 240) });
                    setSearchQuery('');
                    setOpenRowIdx(openRowIdx === idx ? null : idx);
                  }}
                  className="w-full h-full px-3 py-1.5 flex items-center justify-between text-left font-mono text-[12px] hover:bg-surface-hover/40 transition-colors focus:outline-none focus:ring-1 focus:ring-inset focus:ring-accent"
                >
                  <span className={`truncate ${trimmedKey ? 'text-text-primary' : 'text-text-muted'}`}>
                    {trimmedKey || 'Select env variable...'}
                  </span>
                  <ChevronDown size={13} className="text-text-muted shrink-0 ml-2" />
                </button>
              </div>

              <div className="bg-app-bg min-h-[34px]">
                <input
                  type="text"
                  value={row.value}
                  onChange={(e) => handleValueChange(idx, e.target.value)}
                  placeholder="Mutated Value"
                  className="w-full h-full px-3 py-1.5 bg-transparent font-mono text-[12px] text-text-primary placeholder-text-muted outline-none focus:ring-1 focus:ring-inset focus:ring-accent"
                />
              </div>

              <div className="bg-app-bg flex items-center justify-center">
                {!isLastEmpty && (
                  <button
                    type="button"
                    onClick={() => handleDeleteRow(idx)}
                    className="p-1 text-text-muted hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove row"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {openRowIdx !== null && dropdownRect && createPortal(
        <div
          ref={popoverRef}
          className="fixed z-[9999] bg-panel-bg border border-border-strong rounded-lg shadow-2xl overflow-hidden flex flex-col"
          style={{ top: dropdownRect.top, left: dropdownRect.left, width: dropdownRect.width }}
        >
          <div className="flex items-center gap-2 px-2.5 py-2 border-b border-border-subtle bg-surface-bg">
            <Search size={13} className="text-text-muted shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search env variable..."
              className="w-full bg-transparent text-[12px] font-mono text-text-primary placeholder-text-muted outline-none"
            />
          </div>

          <div className="max-h-52 overflow-y-auto py-1">
            {envVariables.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-text-muted italic">
                No enabled variables in active environment.
              </div>
            ) : filteredEnvVars.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-text-muted italic">
                No matching variables.
              </div>
            ) : (
              filteredEnvVars.map((envVar) => {
                const currentKey = rows[openRowIdx]?.key.trim();
                const isSelected = currentKey === envVar.key;
                return (
                  <button
                    key={envVar.id}
                    type="button"
                    onClick={() => handleSelectEnvVar(openRowIdx, envVar.key)}
                    className={`w-full px-3 py-1.5 flex items-center justify-between text-left text-[12px] font-mono transition-colors ${
                      isSelected
                        ? 'bg-accent/15 text-accent'
                        : 'text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate">{envVar.key}</span>
                      <span className="text-[10px] text-text-muted truncate max-w-[110px]">
                        ={envVar.secret ? '•••' : (envVar.value || '""')}
                      </span>
                    </div>
                    {isSelected && <Check size={12} className="shrink-0 ml-2" />}
                  </button>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
