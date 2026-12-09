import { useEffect, useState } from 'react';
import { X, Sparkles, Shield, Zap, CheckCircle2, Copy, KeyRound, Terminal, BarChart2 } from 'lucide-react';
import { getVersion } from '@tauri-apps/api/app';
import { createPortal } from 'react-dom';

const RELEASE_NOTES: Record<string, { title: string; date: string; features: { icon: any; title: string; desc: string }[] }> = {
  '2.1.15': {
    title: 'Native Save Dialog for Report Exports',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Choose Folder & File Name on Export',
        desc: 'Exporting Security Audit and Collection Runner JSON reports now opens the native Save As dialog so you can pick the destination folder and file name.'
      }
    ]
  },
  '2.1.14': {
    title: 'Compact Security Hub Action Buttons',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Compact Icon Controls',
        desc: 'Replaced Configure and Export with compact icon buttons and shortened Start Audit to Audit in Security Hub.'
      }
    ]
  },
  '2.1.13': {
    title: 'Close Audit Results & Reconfigure Next Run',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Configure Button in Security Hub',
        desc: 'Added a Configure button next to Start Audit to close completed or historical audit results and select security checks for the next run.'
      }
    ]
  },
  '2.1.12': {
    title: 'Security Hub Auth & Secret Header Resolution Fix',
    date: 'December 2026',
    features: [
      {
        icon: KeyRound,
        title: 'Preserve Authorization Headers in Security Audit',
        desc: 'Security Hub now resolves collection-inherited headers, Auth tab credentials (Bearer, Basic, API Key, OAuth2), and keychain-stored secret environment variables.'
      }
    ]
  },
  '2.1.11': {
    title: 'HTTP Status Code Filter in Audit Outcomes',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Filter Audit Outcomes by HTTP Status Code',
        desc: 'Filter security audit outcomes and scenario checks by exact HTTP status code (e.g. HTTP 200, 401, 403, 500) directly from the Status filter.'
      }
    ]
  },
  '2.1.10': {
    title: 'Script Autosuggestions & Audit Outcome Crash Fix',
    date: 'December 2026',
    features: [
      {
        icon: Terminal,
        title: 'Test & Pre-Request Script Autosuggestions',
        desc: 'Added context-aware autocomplete for pigeon.response, pigeon.request, pigeon.env (including live env variable keys), pigeon.test, and pigeon.expect.'
      },
      {
        icon: Shield,
        title: 'Audit Outcome Request Body Fix',
        desc: 'Fixed e.requestBody.replace crash when inspecting security audit findings with JSON/object request bodies.'
      }
    ]
  },
  '2.1.9': {
    title: 'Runner Merged into Security Hub, IndexedDB Storage & Reliability Fixes',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Baseline Check (Runner) & Reliable Audit Stop',
        desc: 'Merged the Runner tab into Security Hub as Baseline Check, marks BOLA as an issue when baseline fails, and stops audits immediately.'
      },
      {
        icon: Zap,
        title: 'IndexedDB Storage & Loader Fixes',
        desc: 'Migrated workspace persistence from 5MB localStorage to IndexedDB for large OpenAPI imports, fixed environment dropdown clipping, and ensured request loaders always clear.'
      }
    ]
  },
  '2.1.7': {
    title: 'Auto-Scroll Active Request Tab',
    date: 'December 2026',
    features: [
      {
        icon: Zap,
        title: 'Keep Active Tab Visible on Overflow',
        desc: 'Automatically scrolls the request tab bar horizontally to keep newly opened or selected tabs visible when tabs overflow.'
      }
    ]
  },
  '2.1.6': {
    title: 'Persistent BOLA Scenarios & Values',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Persisted BOLA Test Scenarios',
        desc: 'BOLA test scenarios, variable keys, and mutated values now stay saved across tab switches and app restarts until manually removed.'
      }
    ]
  },
  '2.1.5': {
    title: 'Full Scenario Inspection in Audit Outcomes',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Expandable Passed & Failed Audit Rows',
        desc: 'Expand any endpoint in Audit Outcomes (collapsed by default) to inspect every executed scenario and check with its exact request and response.'
      }
    ]
  },
  '2.1.4': {
    title: 'Auto-Env on Import, JSON Bulk Edit & Live Log Filters',
    date: 'December 2026',
    features: [
      {
        icon: KeyRound,
        title: 'Auto-Environment on Collection & OpenAPI Import',
        desc: 'Automatically creates a default environment with baseUrl, server/path variables, and collection variables on import.'
      },
      {
        icon: Copy,
        title: 'JSON Format Across All Bulk Editors',
        desc: 'All Bulk Edit views (Params, Headers, Environments, BOLA Scenarios) now format and accept comma-separated JSON.'
      },
      {
        icon: Shield,
        title: 'Live Execution Log Search & Filtering',
        desc: 'Search and filter live security audit logs by severity/status while an audit is in progress.'
      }
    ]
  },
  '2.1.3': {
    title: 'Audit Findings Search/Filters & Compact Method Badges',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Audit Findings Search & Multi-Filters',
        desc: 'Search security audit findings and filter by HTTP method, audit status/severity, and security mechanism.'
      },
      {
        icon: Zap,
        title: 'Compact HTTP Method Spacing',
        desc: 'Tightened spacing between HTTP methods and request names across all tabs without clipping longer methods.'
      }
    ]
  },
  '2.1.2': {
    title: 'Searchable Env Variable Dropdown for BOLA',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Searchable Env Variable Dropdown',
        desc: 'Select environment variables from a searchable dropdown in each BOLA test scenario tab.'
      }
    ]
  },
  '2.1.1': {
    title: 'BOLA Scenario Tabs, Paste JSON & Env Bulk Edit',
    date: 'December 2026',
    features: [
      {
        icon: Shield,
        title: 'Multi-Scenario BOLA Tabs',
        desc: 'Configure multiple BOLA test scenarios with dedicated tabs, env variable autocomplete, Bulk Edit, and Paste JSON.'
      },
      {
        icon: Zap,
        title: 'Bulk Edit for Environment Variables',
        desc: 'Quickly edit or paste environment variables in key: value, KEY=VALUE, or JSON format across both the Environment Editor and Manager.'
      }
    ]
  },
  '2.1.0': {
    title: 'Smart cURL Naming & Variable-Mutation BOLA',
    date: 'December 2026',
    features: [
      {
        icon: Terminal,
        title: 'Custom Request Name on cURL Import',
        desc: 'Set a custom request name when importing cURL commands, automatically pre-filled with the HTTP method and endpoint path.'
      },
      {
        icon: Shield,
        title: 'Reversed BOLA (Environment Variable Mutation)',
        desc: 'Run N configurable BOLA/IDOR test cases in Security Hub using your existing auth token while mutating one or more environment variables.'
      }
    ]
  },
  '2.0.53': {
    title: 'Runner Analytics, Variable Export & Duplication',
    date: 'October 2026',
    features: [
      {
        icon: BarChart2,
        title: 'Runner Analytics & Filtering',
        desc: 'Comprehensive execution metadata with passed/failed counts, test assertions, avg response times, live progress counters, and report JSON export.'
      },
      {
        icon: Copy,
        title: 'Request & Folder Duplication',
        desc: 'Duplicate any request or complete folder hierarchy with all nested subfolders and endpoints preserved in one click.'
      },
      {
        icon: KeyRound,
        title: 'Flexible Environment Secrets',
        desc: 'Environment secrets are now masked locally by default without enforcing system keychain storage unless explicitly chosen.'
      },
      {
        icon: Terminal,
        title: 'Environment Resolution in cURL Export',
        desc: 'Optionally substitute active environment variables into generated cURL commands when exporting requests.'
      }
    ]
  },
  '2.0.12': {
    title: 'DevSecOps Suite & UI Polish',
    date: 'October 2026',
    features: [
      {
        icon: Shield,
        title: 'DevSecOps Collection Scanner',
        desc: 'Execute 50+ security checks (BOLA, Mass Assignment, SQLi) across entire API collections instantly.'
      },
      {
        icon: Zap,
        title: 'Export Security Reports',
        desc: 'Download fully structured JSON reports of your fleet audits to share with your security team.'
      },
      {
        icon: CheckCircle2,
        title: 'Bulk Selection & UI Upgrades',
        desc: 'Easily select/deselect hundreds of endpoints at once. Added syntax highlighting to payloads and fixed layout glitches on small screens.'
      }
    ]
  }
};

export function WhatsNewModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentVersion, setCurrentVersion] = useState<string>('');

  useEffect(() => {
    const checkVersion = async () => {
      try {
        const appVersion = await getVersion();
        setCurrentVersion(appVersion);
        
        const lastSeen = localStorage.getItem('pigeon_last_seen_version');
        if (lastSeen !== appVersion) {
          setIsOpen(true);
          localStorage.setItem('pigeon_last_seen_version', appVersion);
        }
      } catch (err) {
        // Fallback for web mode
        const fallbackVersion = '2.1.15';
        setCurrentVersion(fallbackVersion);
        const lastSeen = localStorage.getItem('pigeon_last_seen_version');
        if (lastSeen !== fallbackVersion) {
          setIsOpen(true);
          localStorage.setItem('pigeon_last_seen_version', fallbackVersion);
        }
      }
    };
    
    checkVersion();
  }, []);

  if (!isOpen) return null;

  const notes = RELEASE_NOTES[currentVersion] || RELEASE_NOTES['2.1.15'];

  return createPortal(
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
      <div 
        className="bg-panel-bg border border-border-strong rounded-xl shadow-2xl flex flex-col w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="relative h-32 bg-gradient-to-br from-accent/20 to-panel-bg flex flex-col items-center justify-center border-b border-border-strong overflow-hidden">
          <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9InJnYmEoMjU1LDI1NSwyNTUsMC4wNSkiLz48L3N2Zz4=')] [mask-image:linear-gradient(to_bottom,white,transparent)]" />
          <div className="absolute top-4 right-4 z-10">
            <button 
              onClick={() => setIsOpen(false)}
              className="p-1.5 bg-black/20 hover:bg-black/40 text-white/70 hover:text-white rounded-full transition-colors backdrop-blur-md"
            >
              <X size={16} />
            </button>
          </div>
          <Sparkles className="text-accent mb-2" size={32} />
          <h2 className="text-xl font-bold text-text-primary z-10">What's New in Pigeon</h2>
          <span className="text-xs font-medium bg-accent/20 text-accent px-2 py-0.5 rounded-full mt-2 z-10">
            v{currentVersion}
          </span>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          <div className="text-center">
            <h3 className="text-lg font-semibold text-text-primary">{notes.title}</h3>
            <p className="text-xs text-text-muted mt-1">{notes.date}</p>
          </div>

          <div className="space-y-4">
            {notes.features.map((feat, i) => (
              <div key={i} className="flex gap-4 p-3 rounded-lg hover:bg-surface-hover/50 transition-colors">
                <div className="mt-0.5 flex-shrink-0">
                  <div className="w-8 h-8 rounded-full bg-accent/10 flex items-center justify-center">
                    <feat.icon size={16} className="text-accent" />
                  </div>
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-text-primary">{feat.title}</h4>
                  <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                    {feat.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border-strong bg-surface-bg flex justify-end">
          <button 
            onClick={() => setIsOpen(false)}
            className="px-6 py-2 bg-accent hover:bg-accent-hover text-white text-sm font-medium rounded-lg transition-colors shadow-sm"
          >
            Awesome, let's go!
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
