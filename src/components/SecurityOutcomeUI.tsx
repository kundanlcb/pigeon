import { useRef, useEffect, useState } from 'react';
import { Play, ChevronDown, ChevronRight, Check, AlertTriangle, Download, Shield, Filter, Search, X } from 'lucide-react';
import { RequestResponseDetails } from './RequestResponseDetails';
import type { AuditFinding } from '../utils/security/engine';

export interface RequestFindings {
  requestId: string;
  requestName: string;
  requestMethod: string;
  requestUrl?: string;
  findings: AuditFinding[];
}

interface SecurityOutcomeUIProps {
  isRunning: boolean;
  logs: string[];
  groupedFindings: RequestFindings[] | null;
  isLogsExpanded: boolean;
  setIsLogsExpanded: (val: boolean) => void;
  expandedFindingIds: Set<string>;
  toggleFindingExpand: (reqId: string) => void;
  exportReport?: (filteredFindings: RequestFindings[]) => void;
}

const renderLogWithHighlightedPaths = (log: string) => {
  // Split on anything that looks like a URL path or full URL
  // e.g. /api/users, /auth/login, https://example.com/api
  const parts = log.split(/((?:https?:\/\/[^\s"']+)|(?:\/[a-zA-Z0-9_\-./?&=]+))/g);
  return parts.map((part, i) => {
    if (part.startsWith('/') || part.startsWith('http')) {
      return <span key={i} className="text-blue-400 font-semibold">{part}</span>;
    }
    return <span key={i}>{part}</span>;
  });
};

const getRoute = (urlStr: string) => {
  try {
    if (urlStr.startsWith('http')) {
      const url = new URL(urlStr);
      return url.pathname;
    }
    const match = urlStr.match(/(\/[^?#]*)/);
    return match ? match[1] : urlStr;
  } catch {
    return urlStr;
  }
};

const SECURITY_CHECK_OPTIONS = [
  { id: 'ALL', label: 'All Checks' },
  { id: 'BASELINE', label: 'Baseline Check (Runner)' },
  { id: 'BROKEN_AUTH', label: 'Broken Authentication' },
  { id: 'BOLA', label: 'Broken Object Level Auth (BOLA)' },
  { id: 'MASS_ASSIGNMENT', label: 'Mass Assignment' },
  { id: 'VERB_TAMPERING', label: 'Verb Tampering' },
  { id: 'FUZZING', label: '1-Click Fuzzer' },
];

const CATEGORY_LABEL_MAP: Record<string, string> = {
  BASELINE: 'Baseline (Runner)',
  BROKEN_AUTH: 'Broken Authentication',
  BOLA: 'BOLA / IDOR',
  MASS_ASSIGNMENT: 'Mass Assignment',
  VERB_TAMPERING: 'Verb Tampering',
  FUZZING: '1-Click Fuzzer',
};

export function SecurityOutcomeUI({
  isRunning,
  logs,
  groupedFindings,
  isLogsExpanded,
  setIsLogsExpanded,
  expandedFindingIds,
  toggleFindingExpand,
  exportReport
}: SecurityOutcomeUIProps) {
  const terminalRef = useRef<HTMLDivElement>(null);
  const [filterCheckType, setFilterCheckType] = useState<string>('ALL');
  const [filterMethod, setFilterMethod] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');
  const [logLevelFilter, setLogLevelFilter] = useState<'ALL' | 'FAIL' | 'PASS' | 'SKIP' | 'INFO'>('ALL');

  const availableMethods = (() => {
    if (!groupedFindings) return [];
    return Array.from(new Set(groupedFindings.map(g => g.requestMethod.toUpperCase())));
  })();

  const availableStatusCodes = (() => {
    if (!groupedFindings) return [];
    const codes = new Set<number>();
    groupedFindings.forEach(g => {
      g.findings.forEach(f => {
        if (typeof f.statusCode === 'number') {
          codes.add(f.statusCode);
        }
      });
    });
    return Array.from(codes).sort((a, b) => a - b);
  })();

  const availableCheckOptions = (() => {
    if (!groupedFindings) return SECURITY_CHECK_OPTIONS;
    const existingIds = new Set(SECURITY_CHECK_OPTIONS.map(o => o.id));
    const extraOptions: { id: string; label: string }[] = [];
    groupedFindings.forEach(g => {
      g.findings.forEach(f => {
        if (f.category && !existingIds.has(f.category)) {
          existingIds.add(f.category);
          extraOptions.push({ id: f.category, label: CATEGORY_LABEL_MAP[f.category] || f.category });
        }
      });
    });
    return [...SECURITY_CHECK_OPTIONS, ...extraOptions];
  })();

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div className="flex-1 flex flex-col gap-6 min-h-0 w-full h-full">
      {/* Terminal / Live Logs */}
      <div className={`flex flex-col ${(!isRunning && groupedFindings && !isLogsExpanded) ? 'hidden' : 'flex-1'} bg-panel-bg border border-border-strong rounded-md overflow-hidden shadow-sm min-h-0`}>
        <div className="bg-app-bg px-4 py-2 border-b border-border-strong text-[11px] font-bold text-text-muted uppercase tracking-wider flex justify-between items-center shrink-0">
          <span>Execution Log</span>
          <div className="flex items-center space-x-3">
            {isRunning && <span className="flex items-center text-accent"><Play size={10} className="mr-1 animate-pulse" /> Live</span>}
            {!isRunning && isLogsExpanded && (
              <button
                onClick={() => setIsLogsExpanded(false)}
                className="flex items-center space-x-1 text-[10px] font-medium text-text-secondary hover:text-text-primary transition-colors bg-surface-hover/50 px-2 py-1 rounded"
              >
                <ChevronDown size={12} />
                <span>Back to Findings</span>
              </button>
            )}
          </div>
        </div>
        <div className="bg-surface-bg/60 px-3 py-1.5 border-b border-border-strong flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center flex-1 min-w-[180px] bg-app-bg border border-border-strong rounded px-2.5 py-1 focus-within:border-accent">
            <Search size={12} className="text-text-muted mr-2 shrink-0" />
            <input
              type="text"
              value={logSearchQuery}
              onChange={(e) => setLogSearchQuery(e.target.value)}
              placeholder="Search live execution logs..."
              className="w-full bg-transparent text-[11px] text-text-primary placeholder-text-muted outline-none"
            />
            {logSearchQuery && (
              <button
                type="button"
                onClick={() => setLogSearchQuery('')}
                className="text-text-muted hover:text-text-primary ml-1"
                title="Clear log search"
              >
                <X size={11} />
              </button>
            )}
          </div>
          <div className="flex items-center relative bg-app-bg border border-border-strong rounded px-2 py-1">
            <Filter size={11} className="text-text-muted mr-1.5 shrink-0" />
            <select
              title="Filter execution logs"
              className="bg-transparent text-[11px] font-medium text-text-secondary outline-none cursor-pointer hover:text-text-primary appearance-none pr-4"
              value={logLevelFilter}
              onChange={(e) => setLogLevelFilter(e.target.value as any)}
            >
              <option value="ALL" className="bg-panel-bg text-text-primary">All Logs</option>
              <option value="FAIL" className="bg-panel-bg text-text-primary">Issues / Errors [!]</option>
              <option value="PASS" className="bg-panel-bg text-text-primary">Passed [✓]</option>
              <option value="SKIP" className="bg-panel-bg text-text-primary">Skipped [-]</option>
              <option value="INFO" className="bg-panel-bg text-text-primary">Info [*]</option>
            </select>
            <ChevronDown size={10} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          </div>
        </div>
        <div ref={terminalRef} className="flex-1 overflow-y-auto custom-scrollbar p-4 font-mono text-[11px]">
          {logs
            .filter((log) => {
              const isSection = log.startsWith('__SECTION__');
              if (logLevelFilter !== 'ALL' && !isSection) {
                if (logLevelFilter === 'FAIL' && !log.includes('[!]') && !log.includes('Error')) return false;
                if (logLevelFilter === 'PASS' && !log.includes('[✓]')) return false;
                if (logLevelFilter === 'SKIP' && !log.includes('[-]')) return false;
                if (logLevelFilter === 'INFO' && !log.includes('[*]')) return false;
              }
              const lq = logSearchQuery.trim().toLowerCase();
              if (lq && !log.toLowerCase().includes(lq)) return false;
              return true;
            })
            .map((log, i) => {
            if (log.startsWith('__SECTION__STARTING_AUDIT_FOR__')) {
              const title = log.replace('__SECTION__STARTING_AUDIT_FOR__', '');
              return (
                <div key={i} className="mt-6 mb-2 py-1.5 px-3 bg-accent/10 border-l-2 border-accent text-accent font-bold">
                  Audit Target: {title}
                </div>
              );
            }
            if (log.startsWith('__SECTION__COMPLETED__')) {
              return (
                <div key={i} className="mt-6 py-2 text-center text-green-400 font-bold border-y border-green-400/20 bg-green-400/5">
                  {log.replace('__SECTION__COMPLETED__', '')}
                </div>
              );
            }
            return (
              <div key={i} className={`py-0.5 ${
                log.includes('[!]') || log.includes('Error') ? 'text-red-400' :
                log.includes('[✓]') ? 'text-green-400' :
                log.includes('[-]') ? 'text-text-muted' :
                'text-text-primary'
              }`}>
                <span className="leading-relaxed whitespace-pre-wrap">{renderLogWithHighlightedPaths(log)}</span>
              </div>
            );
          })}
          {isRunning && (
            <div className="flex items-center text-blue-300 opacity-50 mt-2">
              <ChevronRight size={14} className="shrink-0 mr-2" />
              <span className="animate-pulse">_</span>
            </div>
          )}
        </div>
      </div>

      {/* Findings List (Row by Row, grouped by Request) */}
      {(groupedFindings && (!isLogsExpanded || isRunning)) && (() => {
        const riskWeights: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, PASS: 0 };
        const q = searchQuery.trim().toLowerCase();

        const matchesBaseFilters = (f: AuditFinding, groupMatchesSearch: boolean, includePass: boolean) => {
          if (!includePass && f.risk === 'PASS') return false;
          if (filterCheckType !== 'ALL' && f.category !== filterCheckType) return false;
          if (filterStatus === 'PASSED' && f.risk !== 'PASS') return false;
          if (filterStatus === 'ISSUES' && f.risk === 'PASS') return false;
          if (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(filterStatus) && f.risk !== filterStatus) return false;
          if (filterStatus.startsWith('HTTP:')) {
            const targetCode = Number(filterStatus.slice(5));
            if (f.statusCode !== targetCode) return false;
          }
          if (q && !groupMatchesSearch) {
            const hay = `${f.title} ${f.description} ${f.payloadSent || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        };

        const processedGroups = groupedFindings
          .filter(group => filterMethod === 'ALL' || group.requestMethod.toUpperCase() === filterMethod)
          .map(group => {
            const groupSearchHay = `${group.requestName} ${group.requestUrl || ''} ${group.requestMethod}`.toLowerCase();
            const groupMatchesSearch = !q || groupSearchHay.includes(q);
            const vulns = group.findings
              .filter(f => matchesBaseFilters(f, groupMatchesSearch, false))
              .sort((a, b) => (riskWeights[b.risk] || 0) - (riskWeights[a.risk] || 0));

            const allFindings = group.findings
              .filter(f => matchesBaseFilters(f, groupMatchesSearch, true))
              .sort((a, b) => (riskWeights[b.risk] || 0) - (riskWeights[a.risk] || 0));

            const hasAnyMatchingFindingText = group.findings.some(f => {
              if (filterCheckType !== 'ALL' && f.category !== filterCheckType) return false;
              if (!q || groupMatchesSearch) return true;
              const hay = `${f.title} ${f.description} ${f.payloadSent || ''}`.toLowerCase();
              return hay.includes(q);
            });

            return {
              group,
              vulns,
              allFindings,
              hasMatchingVulns: vulns.length > 0,
              hasAnyMatchingFindingText,
            };
          });

        const visibleItems = processedGroups.filter(item => {
          if (q && !item.hasAnyMatchingFindingText) return false;
          if (filterStatus === 'ISSUES' || ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(filterStatus)) {
            return item.hasMatchingVulns;
          }
          if (filterStatus === 'PASSED') {
            return !item.hasMatchingVulns && item.allFindings.length > 0;
          }
          if (filterStatus.startsWith('HTTP:') || filterCheckType !== 'ALL') {
            return item.allFindings.length > 0;
          }
          return true;
        }).sort((a, b) => {
          const maxRiskA = a.vulns.length > 0 ? (riskWeights[a.vulns[0].risk] || 0) : 0;
          const maxRiskB = b.vulns.length > 0 ? (riskWeights[b.vulns[0].risk] || 0) : 0;
          return maxRiskB - maxRiskA;
        });

        let critical = 0, high = 0, medium = 0, low = 0, affected = 0;
        visibleItems.forEach(({ vulns }) => {
          if (vulns.length > 0) affected++;
          vulns.forEach(v => {
            if (v.risk === 'CRITICAL') critical++;
            else if (v.risk === 'HIGH') high++;
            else if (v.risk === 'MEDIUM') medium++;
            else if (v.risk === 'LOW') low++;
          });
        });

        const hasActiveFilters = Boolean(q) || filterMethod !== 'ALL' || filterStatus !== 'ALL' || filterCheckType !== 'ALL';

        return (
        <div className="flex flex-col flex-1 min-h-0 w-full bg-panel-bg border border-border-strong rounded-md overflow-hidden shadow-sm">
          <div className="bg-app-bg px-4 py-2 border-b border-border-strong text-[11px] font-bold text-text-muted uppercase tracking-wider flex justify-between items-center shrink-0">
            <span>Audit Findings</span>
            <div className="flex items-center space-x-3 text-[11px] font-medium text-text-secondary normal-case tracking-normal">
              {critical > 0 && <span className="text-purple-400">{critical} Critical</span>}
              {high > 0 && <span className="text-red-400">{high} High</span>}
              {medium > 0 && <span className="text-yellow-400">{medium} Medium</span>}
              {low > 0 && <span className="text-blue-400">{low} Low</span>}
              {(critical > 0 || high > 0 || medium > 0 || low > 0) && <span className="opacity-40">|</span>}
              <span>{affected} {affected === 1 ? 'endpoint' : 'endpoints'} affected</span>
              {exportReport && (
                <>
                  <div className="w-px h-3 bg-border-strong mx-1" />
                  <button
                    type="button"
                    onClick={() => {
                      const filtered = visibleItems
                        .filter(item => item.vulns.length > 0)
                        .map(item => ({ ...item.group, findings: item.vulns }));
                      exportReport(filtered);
                    }}
                    className="flex items-center justify-center p-1.5 rounded transition-all bg-surface-bg text-text-secondary border border-border-strong hover:bg-surface-hover hover:text-text-primary"
                    title="Export JSON Report"
                    aria-label="Export JSON Report"
                  >
                    <Download size={13} />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Search & Multi-Filter Bar */}
          <div className="bg-surface-bg/60 px-3 py-2 border-b border-border-strong flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center flex-1 min-w-[180px] bg-app-bg border border-border-strong rounded px-2.5 py-1 focus-within:border-accent">
              <Search size={12} className="text-text-muted mr-2 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search endpoint, URL, or finding..."
                className="w-full bg-transparent text-[11px] text-text-primary placeholder-text-muted outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-text-muted hover:text-text-primary ml-1"
                  title="Clear search"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* HTTP Method Filter */}
            <div className="flex items-center relative bg-app-bg border border-border-strong rounded px-2 py-1">
              <select
                title="Filter by HTTP Method"
                className="bg-transparent text-[11px] font-medium text-text-secondary outline-none cursor-pointer hover:text-text-primary appearance-none pr-4"
                value={filterMethod}
                onChange={(e) => setFilterMethod(e.target.value)}
              >
                <option value="ALL" className="bg-panel-bg text-text-primary">All Methods</option>
                {availableMethods.map(m => (
                  <option key={m} value={m} className="bg-panel-bg text-text-primary">{m}</option>
                ))}
              </select>
              <ChevronDown size={10} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            </div>

            {/* Audit Status Filter */}
            <div className="flex items-center relative bg-app-bg border border-border-strong rounded px-2 py-1">
              <select
                title="Filter by Audit Status"
                className="bg-transparent text-[11px] font-medium text-text-secondary outline-none cursor-pointer hover:text-text-primary appearance-none pr-4"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="ALL" className="bg-panel-bg text-text-primary">All Status</option>
                <option value="ISSUES" className="bg-panel-bg text-text-primary">Issues Only</option>
                <option value="PASSED" className="bg-panel-bg text-text-primary">Passed Only</option>
                <option value="CRITICAL" className="bg-panel-bg text-text-primary">Critical</option>
                <option value="HIGH" className="bg-panel-bg text-text-primary">High</option>
                <option value="MEDIUM" className="bg-panel-bg text-text-primary">Medium</option>
                <option value="LOW" className="bg-panel-bg text-text-primary">Low</option>
                {availableStatusCodes.length > 0 && (
                  <optgroup label="HTTP Status" className="bg-panel-bg text-text-muted">
                    {availableStatusCodes.map(code => (
                      <option key={code} value={`HTTP:${code}`} className="bg-panel-bg text-text-primary">
                        {code === 0 ? 'Network Error (0)' : `HTTP ${code}`}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <ChevronDown size={10} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            </div>

            {/* Security Mechanism Filter */}
            <div className="flex items-center relative bg-app-bg border border-border-strong rounded px-2 py-1">
              <Filter size={11} className="text-text-muted mr-1.5 shrink-0" />
              <select
                title="Filter by Security Mechanism"
                className="bg-transparent text-[11px] font-medium text-text-secondary outline-none cursor-pointer hover:text-text-primary appearance-none pr-4"
                value={filterCheckType}
                onChange={(e) => setFilterCheckType(e.target.value)}
              >
                {availableCheckOptions.map(opt => (
                  <option key={opt.id} value={opt.id} className="bg-panel-bg text-text-primary">
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={10} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setFilterMethod('ALL');
                  setFilterStatus('ALL');
                  setFilterCheckType('ALL');
                }}
                className="text-[11px] text-text-muted hover:text-text-primary px-1.5 py-1"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
            {visibleItems.length === 0 ? (
              <div className="text-[12px] text-text-muted text-center py-10">
                {hasActiveFilters
                  ? 'No audit findings match the current search or filters.'
                  : 'No findings to display.'}
              </div>
            ) : (
              visibleItems.map(({ group, vulns, allFindings, hasMatchingVulns }) => {
                const isExpanded = expandedFindingIds.has(group.requestId);
                const canExpand = allFindings.length > 0;

                return (
                  <div key={group.requestId} className="flex flex-col border-b border-border-subtle last:border-b-0">
                    {/* Request Row Header */}
                    <div 
                      onClick={() => canExpand && toggleFindingExpand(group.requestId)}
                      className={`flex items-center justify-between p-3 rounded-md text-[13px] ${
                        canExpand ? 'cursor-pointer hover:bg-surface-hover/50' : 'opacity-70'
                      } transition-colors`}
                    >
                      <div className="flex items-center space-x-2.5 flex-1 min-w-0 mr-4">
                        <div className="w-4 h-4 flex items-center justify-center text-text-muted shrink-0">
                          {canExpand ? (
                            isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                          ) : (
                            <Check size={14} className="text-green-500" />
                          )}
                        </div>
                        <span className={`font-bold text-[10px] w-[42px] text-left shrink-0 ${
                          group.requestMethod === 'GET' ? 'text-blue-400' :
                          group.requestMethod === 'POST' ? 'text-green-400' :
                          group.requestMethod === 'PUT' ? 'text-yellow-400' :
                          group.requestMethod === 'DELETE' ? 'text-red-400' : 'text-purple-400'
                        }`}>{group.requestMethod}</span>
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className={`font-medium truncate ${hasMatchingVulns ? 'text-text-primary' : 'text-text-secondary'}`}>{group.requestName}</span>
                          {group.requestUrl && (
                            <span className="text-[10px] text-text-muted truncate font-mono mt-0.5">
                              {getRoute(group.requestUrl)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        {hasMatchingVulns ? (
                          <span className="text-[11px] font-bold text-red-400 flex items-center">
                            <AlertTriangle size={12} className="mr-1.5" />
                            {vulns.length} {vulns.length === 1 ? 'Issue' : 'Issues'}
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-green-500 flex items-center">
                            <Check size={12} className="mr-1" />
                            Passed
                          </span>
                        )}
                        {allFindings.length > 0 && (
                          <span className="text-[10px] font-mono text-text-muted">
                            ({allFindings.length} {allFindings.length === 1 ? 'check' : 'checks'})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Collapsed Details Rows (All Scenarios & Checks) */}
                    {isExpanded && canExpand && (
                      <div className="pl-12 py-2 space-y-4 bg-surface-bg/30 rounded-b-md">
                        {allFindings.map((vuln, i) => {
                          const effectiveMethod =
                            vuln.category === 'VERB_TAMPERING' && vuln.payloadSent?.startsWith('Method: ')
                              ? vuln.payloadSent.replace('Method: ', '').trim()
                              : group.requestMethod;
                          return (
                          <div key={vuln.id || i} className="py-2 border-b border-border-subtle last:border-0 pr-4">
                            <div className="flex items-center flex-wrap gap-2 mb-1">
                              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                vuln.risk === 'PASS' ? 'bg-green-500/10 text-green-400' :
                                vuln.risk === 'CRITICAL' ? 'bg-red-500/10 text-red-500' :
                                vuln.risk === 'HIGH' ? 'bg-orange-500/10 text-orange-500' :
                                vuln.risk === 'LOW' ? 'bg-blue-500/10 text-blue-400' :
                                'bg-yellow-500/10 text-yellow-500'
                              }`}>
                                {vuln.risk}
                              </span>
                              <span className="text-[12px] font-semibold text-text-primary">{vuln.title}</span>
                              <span className="text-[10px] text-text-muted font-mono bg-surface-hover px-1.5 py-0.5 rounded">
                                {CATEGORY_LABEL_MAP[vuln.category] || vuln.category}
                              </span>
                              {typeof vuln.statusCode === 'number' && vuln.statusCode > 0 && (
                                <span className="text-[10px] font-mono text-text-muted ml-auto">
                                  HTTP {vuln.statusCode}{typeof vuln.responseTime === 'number' ? ` • ${vuln.responseTime}ms` : ''}
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-text-secondary leading-relaxed pl-[1px] mt-2 mb-3">
                              {vuln.description}
                            </div>
                            {vuln.remediation && (
                              <div className="text-[11px] pl-[1px] mt-1.5 text-text-secondary flex items-start">
                                <Shield size={12} className="mr-1.5 mt-0.5 text-accent shrink-0" />
                                <span><strong className="text-text-primary font-medium">Remediation:</strong> {vuln.remediation}</span>
                              </div>
                            )}
                            {vuln.payloadSent && (
                              <div className="mt-3">
                                <span className="text-[9px] uppercase tracking-wider font-bold block mb-1.5 text-text-muted">Payload / Target Sent:</span>
                                <div className="bg-app-bg border border-border-strong rounded p-3 text-[10.5px] font-mono text-text-secondary whitespace-pre-wrap overflow-x-auto shadow-inner">
                                  {vuln.payloadSent}
                                </div>
                              </div>
                            )}
                            
                            {(vuln.requestHeaders || vuln.requestBody || vuln.responseHeaders || vuln.responseBody || typeof vuln.statusCode === 'number') && (
                              <div className="mt-4 pt-3 border-t border-border-subtle/50">
                                <RequestResponseDetails 
                                  method={effectiveMethod}
                                  url={group.requestUrl}
                                  requestHeaders={vuln.requestHeaders}
                                  requestBody={vuln.requestBody}
                                  responseHeaders={vuln.responseHeaders}
                                  responseBody={vuln.responseBody}
                                  statusCode={vuln.statusCode}
                                  responseTime={vuln.responseTime}
                                />
                              </div>
                            )}
                          </div>
                        );})}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          
          {!isRunning && groupedFindings && !isLogsExpanded && (
            <div className="p-2 border-t border-border-strong bg-app-bg shrink-0 flex justify-center">
              <button
                onClick={() => setIsLogsExpanded(true)}
                className="flex items-center space-x-1.5 text-[11px] font-medium text-text-secondary hover:text-text-primary transition-colors py-1"
              >
                <ChevronRight size={14} />
                <span>View Raw Execution Logs</span>
              </button>
            </div>
          )}
        </div>
        );
      })()}
    </div>
  );
}
