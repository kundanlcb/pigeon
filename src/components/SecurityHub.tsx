import { useState, useRef, useEffect } from 'react';
import { SecurityOutcomeUI, type RequestFindings } from './SecurityOutcomeUI';
import { Shield, Play, CheckSquare, Square, StopCircle, Plus, X, FileJson, Edit3, Settings2 } from 'lucide-react';
import { useStore } from '../store';
import { runSecurityAudit, type SecurityAuditConfig } from '../utils/security/engine';
import { buildBolaMutationCasesFromScenarios, resolveBodyEnvVariables, type BolaScenario } from '../utils/security/mutation';
import { hydrateEnvironmentSecrets, resolveAuditHeaders } from '../utils/security/authResolve';
import { parseJsonScenarios } from '../utils/bulkParse';
import { resolveEnvVariables } from '../utils/env';
import { BolaScenarioEditor } from './BolaScenarioEditor';
import { EnvironmentSelector } from './EnvironmentSelector';
import { DangerConfirmationModal } from './DangerConfirmationModal';
import { saveFileWithDialog } from '../utils/file';

interface SecurityHubProps {
  onManageEnvClick: () => void;
}

export function SecurityHub({ onManageEnvClick }: SecurityHubProps) {
  const selectedRequestIds = useStore(state => state.selectedSecurityRequestIds);
  const collections = useStore(state => state.collections);
  const environments = useStore(state => state.environments);
  const activeEnvironmentId = useStore(state => state.activeEnvironmentId);
  const activeEnvironment = environments.find(e => e.id === activeEnvironmentId);
  const activeSecurityScanId = useStore(state => state.activeSecurityScanId);
  const securityHistory = useStore(state => state.securityHistory);
  const addSecurityScan = useStore(state => state.addSecurityScan);
  const setActiveSecurityScanId = useStore(state => state.setActiveSecurityScanId);
  const bolaScenarios = useStore(state => state.bolaScenarios);
  const activeScenarioId = useStore(state => state.activeBolaScenarioId);
  const setBolaScenarios = useStore(state => state.setBolaScenarios);
  const setActiveScenarioId = useStore(state => state.setActiveBolaScenarioId);
  const showToast = useStore(state => state.showToast);

  const allValidRequestIds = new Set(collections.flatMap(c => c.requests.map(r => r.id)));
  const validSelectedIds = selectedRequestIds.filter(id => allValidRequestIds.has(id));
  const totalRequests = allValidRequestIds.size;
  
  const [config, setConfig] = useState<SecurityAuditConfig>({
    testBaseline: true,
    testBrokenAuth: true,
    testBOLA: false,
    testMassAssignment: true,
    testVerbTampering: true,
    testFuzzing: false,
    authHeaderName: 'Authorization',
    attackerAuthHeader: ''
  });

  const [isBolaBulk, setIsBolaBulk] = useState(false);
  const [isPasteJsonOpen, setIsPasteJsonOpen] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');
  const [pasteJsonError, setPasteJsonError] = useState<string | null>(null);

  const enabledEnvVars = (activeEnvironment?.variables || []).filter(
    v => v.enabled && v.key.trim() !== ''
  );

  const safeScenarios = bolaScenarios.length > 0
    ? bolaScenarios
    : [{ id: 'scenario-1', name: 'Scenario 1', variables: {}, disabledKeys: [] }];
  const activeScenario = safeScenarios.find(s => s.id === activeScenarioId) || safeScenarios[0];

  const updateActiveScenario = (updates: Partial<BolaScenario>) => {
    setBolaScenarios(prev =>
      prev.map(s => (s.id === activeScenario.id ? { ...s, ...updates } : s))
    );
  };

  const handleAddScenario = () => {
    const nextNum = bolaScenarios.length + 1;
    const newId = `scenario-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newScenario: BolaScenario = {
      id: newId,
      name: `Scenario ${nextNum}`,
      variables: {},
      disabledKeys: []
    };
    setBolaScenarios(prev => [...prev, newScenario]);
    setActiveScenarioId(newId);
    setIsPasteJsonOpen(false);
  };

  const handleRemoveScenario = (id: string) => {
    if (bolaScenarios.length <= 1) return;
    const idx = bolaScenarios.findIndex(s => s.id === id);
    const next = bolaScenarios.filter(s => s.id !== id);
    setBolaScenarios(next);
    if (activeScenarioId === id) {
      const fallback = next[Math.max(0, idx - 1)] || next[0];
      setActiveScenarioId(fallback.id);
    }
  };

  const handleApplyPasteJson = () => {
    try {
      const parsedScenarios = parseJsonScenarios(pasteJsonText);
      if (parsedScenarios.length === 1) {
        updateActiveScenario({
          variables: { ...activeScenario.variables, ...parsedScenarios[0] }
        });
      } else {
        const created: BolaScenario[] = parsedScenarios.map((vars, idx) => ({
          id: `scenario-${Date.now()}-${idx}`,
          name: `Scenario ${idx + 1}`,
          variables: vars,
          disabledKeys: []
        }));
        setBolaScenarios(created);
        setActiveScenarioId(created[0].id);
      }
      setPasteJsonError(null);
      setPasteJsonText('');
      setIsPasteJsonOpen(false);
    } catch (err: any) {
      setPasteJsonError(err.message || 'Invalid JSON');
    }
  };

  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [groupedFindings, setGroupedFindings] = useState<RequestFindings[] | null>(null);
  const [expandedFindingIds, setExpandedFindingIds] = useState<Set<string>>(new Set());
  const [isLogsExpanded, setIsLogsExpanded] = useState(false);
  
  const [progress, setProgress] = useState({ current: 0, total: 0, currentName: '', currentMethod: '', currentUrl: '' });
  const terminalRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTargetUrls, setModalTargetUrls] = useState<string[]>([]);
  const [modalExpectedMatch, setModalExpectedMatch] = useState('');

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    if (activeSecurityScanId) {
      const scan = securityHistory.find(s => s.id === activeSecurityScanId);
      if (scan) {
        setGroupedFindings(scan.findings);
        setLogs(scan.logs);
        setIsLogsExpanded(false);
        setExpandedFindingIds(new Set());
      }
    } else if (!isRunning) {
      setGroupedFindings(null);
      setLogs([]);
    }
  }, [activeSecurityScanId, securityHistory, isRunning]);

  const toggleFindingExpand = (reqId: string) => {
    const next = new Set(expandedFindingIds);
    if (next.has(reqId)) next.delete(reqId);
    else next.add(reqId);
    setExpandedFindingIds(next);
  };

  const clearResultsView = () => {
    setActiveSecurityScanId(null);
    setGroupedFindings(null);
    setLogs([]);
    setIsLogsExpanded(false);
    setExpandedFindingIds(new Set());
  };

  const onStartClick = () => {
    if (selectedRequestIds.length === 0) return;
    if (activeSecurityScanId) {
      clearResultsView();
    }
    
    const targetRequests = (collections || [])
      .flatMap(col => col?.requests || [])
      .filter(req => req && selectedRequestIds.includes(req.id));
      
    const resolvedUrls = Array.from(new Set(targetRequests.map(req => {
      let url = resolveEnvVariables(req.url, activeEnvironment);
      try {
        const urlObj = new URL(url.startsWith('http') ? url : `http://${url}`);
        return urlObj.hostname;
      } catch (e) {
        return url;
      }
    })));

    setModalTargetUrls(resolvedUrls);
    setModalExpectedMatch(resolvedUrls[0] || '');
    setIsModalOpen(true);
  };

  const startFleetAudit = async () => {
    if (selectedRequestIds.length === 0) return;
    
    setIsRunning(true);
    setActiveSecurityScanId(null);
    setIsLogsExpanded(false);
    let runLogs = ['[*] Initializing DevSecOps Fleet Audit...'];
    setLogs([...runLogs]);
    setGroupedFindings(null);
    setExpandedFindingIds(new Set());
    
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;
    let allGroupedFindings: RequestFindings[] = [];

    try {
      const targetRequests = (collections || [])
        .flatMap(col => col?.requests || [])
        .filter(req => req && selectedRequestIds.includes(req.id));

      const hydratedEnvironment = await hydrateEnvironmentSecrets(activeEnvironment);

      setProgress({ current: 0, total: targetRequests.length, currentName: '', currentMethod: '', currentUrl: '' });
      runLogs.push(`[*] Target Scope: ${targetRequests.length} endpoints.`);
      setLogs([...runLogs]);

      let currentIndex = 0;
    for (const req of targetRequests) {
      if (signal.aborted) break;
      currentIndex++;
      setProgress({ current: currentIndex, total: targetRequests.length, currentName: req.name, currentMethod: req.method, currentUrl: req.url });

      runLogs.push(`__SECTION__STARTING_AUDIT_FOR__[${req.method}] ${req.name}`);
      setLogs([...runLogs]);

      const parentCollection = (collections || []).find(col => col?.requests?.some(r => r.id === req.id));
      const resolvedUrl = resolveEnvVariables(req.url, hydratedEnvironment);
      const resolvedHeaders = await resolveAuditHeaders(req, parentCollection, hydratedEnvironment);
      const resolvedBody = resolveBodyEnvVariables(req.body, hydratedEnvironment);
      const bolaMutationCases = config.testBOLA
        ? buildBolaMutationCasesFromScenarios({ ...req, headers: resolvedHeaders }, hydratedEnvironment, bolaScenarios)
        : undefined;
      
      const context = { 
        url: resolvedUrl, 
        method: req.method, 
        headers: resolvedHeaders, 
        body: resolvedBody,
        authorizationHeaderKeychainRef: req.authorizationHeaderInKeychain ? req.authorizationHeaderKeychainRef : undefined
      };

      try {
        const endpointFindings = await runSecurityAudit(
          context,
          { ...config, bolaMutationCases },
          (msg) => {
            if (signal.aborted) return;
            runLogs.push(msg);
            setLogs([...runLogs]);
          },
          signal
        );

        allGroupedFindings.push({
          requestId: req.id,
          requestName: req.name,
          requestMethod: req.method,
          requestUrl: resolvedUrl,
          findings: endpointFindings
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || signal.aborted) {
          runLogs.push('[-] Audit aborted by user.');
          setLogs([...runLogs]);
          break;
        }
        runLogs.push(`[!] Error auditing ${req.name}: ${err.message}`);
        setLogs([...runLogs]);
      }
    }

      if (!signal.aborted) {
        runLogs.push('__SECTION__COMPLETED__Fleet Audit Completed.');
        setLogs([...runLogs]);
        setGroupedFindings(allGroupedFindings);
      } else if (allGroupedFindings.length > 0) {
        setGroupedFindings(allGroupedFindings);
      } else {
        setGroupedFindings(null);
      }
    } catch (err: any) {
      runLogs.push(`[!] Critical Error during initialization: ${err.message}`);
      setLogs([...runLogs]);
    } finally {
      setIsRunning(false);
      
      // Save to history automatically if we have findings or completed normally
      if (allGroupedFindings.length > 0 || !signal.aborted) {
        const newScan = {
          id: `scan-${Date.now()}`,
          timestamp: Date.now(),
          requestIds: selectedRequestIds,
          findings: allGroupedFindings,
          logs: runLogs
        };
        addSecurityScan(newScan);
        setActiveSecurityScanId(newScan.id);
      }
    }
  };

  const stopAudit = () => {
    if (abortControllerRef.current && !abortControllerRef.current.signal.aborted) {
      abortControllerRef.current.abort();
      setLogs(prev => [...prev, '[-] Stopping audit...']);
    }
    setIsRunning(false);
  };

  const exportReport = async (filteredFindings?: any[]) => {
    const findingsToExport = filteredFindings || groupedFindings;
    if (!findingsToExport) return;
    const report = {
      generatedAt: new Date().toISOString(),
      targetCount: findingsToExport.length,
      findings: findingsToExport
    };
    try {
      const saved = await saveFileWithDialog({
        defaultPath: `pigeon-security-report-${Date.now()}.json`,
        content: JSON.stringify(report, null, 2),
        filters: [{ name: 'JSON Report', extensions: ['json'] }]
      });
      if (saved) {
        showToast('Security report exported successfully!', 'success');
      }
    } catch (error) {
      showToast(`Error exporting report: ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  const renderConfigToggle = (label: string, description: string, checked: boolean, onChange: (val: boolean) => void) => (
    <div 
      className="flex items-start space-x-3 py-4 border-b border-border-subtle hover:bg-surface-hover/20 cursor-pointer transition-colors px-2 -mx-2 last:border-b-0"
      onClick={() => onChange(!checked)}
    >
      <div className="mt-0.5 text-accent">
        {checked ? <CheckSquare size={16} /> : <Square size={16} className="text-text-muted" />}
      </div>
      <div>
        <div className="text-[13px] font-medium">{label}</div>
        <div className="text-[11px] text-text-secondary mt-0.5">{description}</div>
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col h-full bg-app-bg text-text-primary">
      <div className="flex items-center justify-between px-4 h-[44px] border-b border-border-strong bg-panel-bg shrink-0">
        <div className="flex items-center space-x-6 overflow-hidden">
          <div className="flex items-center space-x-3 shrink-0">
            <Shield className="text-accent" size={16} />
            <h2 className="text-[13px] font-semibold text-text-primary whitespace-nowrap">DevSecOps Collection Scanner</h2>
          </div>

          <div className="w-[1px] h-4 bg-border-strong shrink-0" />
          <div className="flex items-center space-x-2 text-sm text-text-muted shrink-0">
            <span className="font-medium text-text-primary whitespace-nowrap">{validSelectedIds.length}/{totalRequests} APIs selected</span>
          </div>

          <div className="w-[1px] h-4 bg-border-strong" />
          <div className="shrink-0">
            <EnvironmentSelector onManageClick={onManageEnvClick} />
          </div>
        </div>
        
        {isRunning ? (
          <button
            onClick={stopAudit}
            className="flex items-center space-x-1.5 px-3 h-[28px] rounded text-[11px] font-medium transition-all shadow-sm bg-red-500/10 text-red-400 hover:bg-red-500/20"
          >
            <StopCircle size={14} />
            <span>Stop Audit</span>
          </button>
        ) : (
          <div className="flex items-center space-x-2">
            {(groupedFindings || activeSecurityScanId) && (
              <button
                type="button"
                onClick={clearResultsView}
                className="flex items-center justify-center w-[28px] h-[28px] rounded transition-all bg-surface-bg text-text-secondary border border-border-strong hover:bg-surface-hover hover:text-text-primary"
                title="Configure next audit"
                aria-label="Configure next audit"
              >
                <Settings2 size={14} />
              </button>
            )}
            <button
              onClick={onStartClick}
              disabled={selectedRequestIds.length === 0}
              className={`flex items-center space-x-1.5 px-3 h-[28px] rounded text-[11px] font-medium transition-all shadow-sm ${
                selectedRequestIds.length === 0
                  ? 'opacity-50 cursor-not-allowed bg-surface-hover text-text-muted'
                  : 'bg-accent text-white hover:bg-accent-hover'
              }`}
              title="Run Security Audit"
            >
              <Play size={13} />
              <span>Audit</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-hidden flex flex-col px-4 py-6">
        <div className="w-full h-full flex flex-col">
          
          {selectedRequestIds.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-text-muted mt-20">
              <Shield size={48} className="mb-4 opacity-20" />
              <h3 className="text-[13px] font-medium text-text-primary mb-2">Collection-Level Security Audit</h3>
              <p className="text-[12px] max-w-sm text-center leading-relaxed">
                Select target endpoints from the left sidebar to configure the master auth tokens and execute the complete security matrix against them.
              </p>
            </div>
          ) : isRunning || groupedFindings ? (
            <div className="flex-1 flex flex-col min-h-0 space-y-6">
              
              {/* Progress Summary Header */}
              {isRunning && (
                <div className="flex flex-col space-y-3 bg-panel-bg border border-border-strong rounded-md p-4 shrink-0 shadow-sm">
                  <div className="flex items-center justify-between text-[12px] font-medium">
                    <div className="flex items-center flex-1 min-w-0 mr-4">
                      <span className="text-text-secondary mr-2 shrink-0">Auditing:</span>
                      {progress.currentMethod && (
                        <span className={`font-bold text-[10px] mr-1 w-[42px] text-left shrink-0 ${
                          progress.currentMethod === 'GET' ? 'text-method-get' :
                          progress.currentMethod === 'POST' ? 'text-method-post' :
                          progress.currentMethod === 'PUT' ? 'text-method-put' :
                          progress.currentMethod === 'DELETE' ? 'text-method-delete' : 'text-purple-400'
                        }`}>{progress.currentMethod}</span>
                      )}
                      <span className="truncate font-semibold">{progress.currentName || 'Initializing...'}</span>
                      {progress.currentUrl && (
                        <span className="ml-1.5 text-[11px] text-text-secondary font-mono truncate max-w-[250px] shrink-0">
                          ({progress.currentUrl})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-4 shrink-0">
                      <div className="flex items-center space-x-3 text-text-secondary">
                        <span>{progress.current} of {progress.total}</span>
                        <span className="text-accent font-bold w-8 text-right">{progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%</span>
                      </div>
                      <div className="w-px h-3.5 bg-border-strong" />
                      <div className="flex items-center text-accent font-semibold animate-pulse">
                        <Shield size={13} className="mr-1.5" />
                        Audit in progress...
                      </div>
                    </div>
                  </div>
                  <div className="h-1.5 w-full bg-app-bg rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-accent transition-all duration-300"
                      style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Layout splits into two blocks if findings exist, or just terminal if running */}
              <div className="flex-1 flex flex-col gap-6 min-h-0">
                <SecurityOutcomeUI 
                  isRunning={isRunning}
                  logs={logs}
                  groupedFindings={groupedFindings}
                  isLogsExpanded={isLogsExpanded}
                  setIsLogsExpanded={setIsLogsExpanded}
                  expandedFindingIds={expandedFindingIds}
                  toggleFindingExpand={toggleFindingExpand}
                  exportReport={exportReport}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-10 overflow-y-auto h-full pb-10">
              
              {/* Authentication Context & BOLA Variable Mutation */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-text-primary">1. Global Authentication & BOLA Mutation Context</h3>
                  <span className="text-[11px] font-mono text-text-muted">
                    {activeEnvironment ? `Env: ${activeEnvironment.name}` : 'No active env'}
                  </span>
                </div>
                <div className="border border-border-strong rounded-md overflow-hidden bg-surface-bg shadow-sm">
                  <div className="grid grid-cols-[250px_1fr] border-b border-border-strong text-[11px] font-medium text-text-muted bg-panel-bg">
                    <div className="border-r border-border-strong px-4 py-2">Master Auth Header (e.g. Authorization)</div>
                    <div className="px-4 py-2">BOLA Strategy</div>
                  </div>
                  <div className="grid grid-cols-[250px_1fr]">
                    <div className="border-r border-border-strong h-[40px]">
                      <input 
                        type="text" 
                        value={config.authHeaderName}
                        onChange={e => setConfig({...config, authHeaderName: e.target.value})}
                        placeholder="Authorization"
                        className="w-full h-full bg-transparent px-4 text-[13px] font-mono focus:outline-none placeholder-text-muted transition-colors"
                      />
                    </div>
                    <div className="h-[40px] flex items-center px-4 text-[11px] text-text-muted">
                      {config.testBOLA
                        ? `Runs ${bolaScenarios.length} scenario(s) keeping your existing auth token unchanged.`
                        : 'Enable Broken Object Level Auth (BOLA) below to configure test scenarios.'}
                    </div>
                  </div>

                  {/* BOLA Scenario Tabs + Toolbar */}
                  <div className={`border-t border-border-strong ${!config.testBOLA ? 'opacity-50 pointer-events-none' : ''}`}>
                    <div className="flex items-center justify-between bg-panel-bg border-b border-border-strong px-2">
                      <div className="flex items-center overflow-x-auto no-scrollbar">
                        {bolaScenarios.map((scenario) => {
                          const isActive = scenario.id === activeScenario.id;
                          return (
                            <div
                              key={scenario.id}
                              onClick={() => {
                                setActiveScenarioId(scenario.id);
                                setIsPasteJsonOpen(false);
                              }}
                              className={`group flex items-center gap-1.5 px-3 py-2 text-[11px] font-medium cursor-pointer border-b-2 transition-colors whitespace-nowrap ${
                                isActive
                                  ? 'border-accent text-accent bg-surface-bg'
                                  : 'border-transparent text-text-muted hover:text-text-primary'
                              }`}
                            >
                              <span>{scenario.name}</span>
                              {bolaScenarios.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveScenario(scenario.id);
                                  }}
                                  className="p-0.5 rounded hover:bg-surface-hover text-text-muted hover:text-red-400 opacity-60 group-hover:opacity-100"
                                  title={`Remove ${scenario.name}`}
                                >
                                  <X size={11} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          onClick={handleAddScenario}
                          className="ml-1 p-1.5 rounded text-text-muted hover:text-accent hover:bg-surface-hover transition-colors shrink-0"
                          title="Add test scenario"
                        >
                          <Plus size={13} />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pl-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsPasteJsonOpen(prev => !prev);
                            setPasteJsonError(null);
                          }}
                          className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                            isPasteJsonOpen
                              ? 'bg-accent/15 text-accent'
                              : 'text-text-muted hover:text-text-primary hover:bg-surface-hover'
                          }`}
                        >
                          <FileJson size={12} />
                          <span>Paste JSON</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsBolaBulk(prev => !prev);
                            setIsPasteJsonOpen(false);
                          }}
                          className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                            isBolaBulk
                              ? 'bg-accent/15 text-accent'
                              : 'text-text-muted hover:text-text-primary hover:bg-surface-hover'
                          }`}
                        >
                          <Edit3 size={12} />
                          <span>{isBolaBulk ? 'Key-Value Edit' : 'Bulk Edit'}</span>
                        </button>
                      </div>
                    </div>

                    {isPasteJsonOpen ? (
                      <div className="p-3 space-y-2 bg-app-bg">
                        <div className="text-[11px] text-text-muted">
                          Paste a JSON object to populate <span className="font-mono text-text-primary">{activeScenario.name}</span>, or a JSON array of objects to create multiple scenarios:
                        </div>
                        <textarea
                          value={pasteJsonText}
                          onChange={(e) => {
                            setPasteJsonText(e.target.value);
                            setPasteJsonError(null);
                          }}
                          placeholder={'{"clientId": "99999", "loanId": "88888"}'}
                          className="w-full h-28 bg-surface-bg border border-border-strong rounded p-2.5 font-mono text-[12px] text-text-primary outline-none focus:border-accent resize-y"
                          spellCheck={false}
                        />
                        {pasteJsonError && (
                          <div className="text-[11px] text-red-400 font-mono">{pasteJsonError}</div>
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsPasteJsonOpen(false);
                              setPasteJsonError(null);
                            }}
                            className="px-2.5 py-1 rounded text-[11px] text-text-secondary hover:bg-surface-hover"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleApplyPasteJson}
                            className="px-3 py-1 rounded text-[11px] font-medium bg-accent hover:bg-accent-hover text-white"
                          >
                            Apply JSON
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={isBolaBulk ? 'p-3 bg-app-bg' : 'bg-app-bg'}>
                        <BolaScenarioEditor
                          key={activeScenario.id}
                          items={activeScenario.variables}
                          onChange={(variables) => updateActiveScenario({ variables })}
                          disabledKeys={activeScenario.disabledKeys}
                          onDisabledKeysChange={(disabledKeys) => updateActiveScenario({ disabledKeys })}
                          envVariables={enabledEnvVars}
                          isBulk={isBolaBulk}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Policies Matrix */}
              <div className="space-y-4">
                <h3 className="text-[13px] font-semibold text-text-primary">2. Security Matrix Policies</h3>
                <div className="border border-border-strong rounded-md bg-surface-bg p-4 flex flex-col shadow-sm">
                  {renderConfigToggle(
                    "Baseline Check (Runner)",
                    "Executes each selected request as-is and records its HTTP status, response time, and payload in Audit Outcomes.",
                    !!config.testBaseline,
                    (v) => setConfig({ ...config, testBaseline: v })
                  )}
                  {renderConfigToggle(
                    "Broken Authentication", 
                    `Strips ${config.authHeaderName} headers to ensure endpoint rejects unauthenticated access.`, 
                    config.testBrokenAuth,  
                    (v) => setConfig({ ...config, testBrokenAuth: v })
                  )}
                  {renderConfigToggle(
                    "Broken Object Level Auth (BOLA)", 
                    "Keeps the same auth token and mutates selected environment variables across N cases to detect IDOR.", 
                    config.testBOLA, 
                    (v) => setConfig({ ...config, testBOLA: v })
                  )}
                  {renderConfigToggle(
                    "Mass Assignment", 
                    "Injects elevated privilege properties (e.g. is_admin) into JSON payloads.", 
                    config.testMassAssignment, 
                    (v) => setConfig({ ...config, testMassAssignment: v })
                  )}
                  {renderConfigToggle(
                    "Verb Tampering", 
                    "Attempts to bypass routing restrictions using alternate HTTP methods.", 
                    config.testVerbTampering, 
                    (v) => setConfig({ ...config, testVerbTampering: v })
                  )}
                  {renderConfigToggle(
                    "1-Click Fuzzer", 
                    "Fires malformed payloads and edge-cases to detect 500 Internal Server Errors.", 
                    config.testFuzzing, 
                    (v) => setConfig({ ...config, testFuzzing: v })
                  )}
                </div>
              </div>

            </div>
          )}

        </div>
      </div>
      <DangerConfirmationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={() => {
          setIsModalOpen(false);
          startFleetAudit();
        }}
        title="Confirm Security Audit"
        warningText="This sends live attack payloads (SQL injection, privilege escalation, verb tampering) to this URL. Only run against systems you own or have permission to test."
        targetUrls={modalTargetUrls}
        requireTyping={true}
        expectedTypeMatch={modalExpectedMatch}
        confirmButtonText="I understand the risk, Start Audit"
      />
    </div>
  );
}
