import Editor, { useMonaco, loader } from '@monaco-editor/react';
import { useEffect } from 'react';
import { useStore } from '../store';
import { getScriptCompletionSpecs } from '../utils/scriptAutocomplete';

// Bundle Monaco locally instead of fetching from CDN to support offline/corporate proxy environments
import * as monacoLocal from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker';

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') {
      return new jsonWorker();
    }
    if (label === 'html' || label === 'handlebars' || label === 'razor') {
      return new htmlWorker();
    }
    return new editorWorker();
  },
};

loader.config({ monaco: monacoLocal });

let providersRegistered = false;

function registerProviders(monaco: any) {
  if (providersRegistered) return;
  providersRegistered = true;
  
  const langs = ['json', 'javascript', 'html', 'xml', 'plaintext', 'graphql'];
  langs.forEach(l => {
    // Autocomplete Provider
    monaco.languages.registerCompletionItemProvider(l, {
      triggerCharacters: ['{'],
      provideCompletionItems: (model: any, position: any) => {
        const textUntilPosition = model.getValueInRange({
          startLineNumber: position.lineNumber,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column
        });
        
        const match = textUntilPosition.match(/\{\{([^}]*)$/);
        if (!match) return { suggestions: [] };
        
        const range = {
           startLineNumber: position.lineNumber,
           endLineNumber: position.lineNumber,
           startColumn: position.column - match[1].length,
           endColumn: position.column,
        };

        const state = useStore.getState();
        const activeEnv = state.environments.find(e => e.id === state.activeEnvironmentId);
        const vars = activeEnv ? activeEnv.variables.filter(v => v.enabled) : [];

        const suggestions = vars.map(v => ({
          label: v.key,
          kind: monaco.languages.CompletionItemKind.Variable,
          detail: v.secret ? 'Secret' : v.value,
          insertText: v.key + '}}',
          range: range
        }));
        
        return { suggestions };
      }
    });

    // Hover Provider
    monaco.languages.registerHoverProvider(l, {
      provideHover: (model: any, position: any) => {
        const matches = model.findMatches('{{[^}]+}}', false, true, false, null, true);
        const match = matches.find((m: any) => 
          position.lineNumber >= m.range.startLineNumber && 
          position.lineNumber <= m.range.endLineNumber &&
          position.column >= m.range.startColumn && 
          position.column <= m.range.endColumn
        );

        if (match) {
          const varName = model.getValueInRange(match.range).slice(2, -2).trim();
          const state = useStore.getState();
          const activeEnv = state.environments.find(e => e.id === state.activeEnvironmentId);
          const v = activeEnv?.variables.find(v => v.key === varName && v.enabled);
          
          if (v) {
            return {
              range: match.range,
              contents: [
                { value: `**Environment Variable**` },
                { value: `\`${v.key}\` = ${v.secret ? '*•••••• (Secret)*' : v.value}` }
              ]
            };
          } else {
            return {
              range: match.range,
              contents: [
                { value: `**Environment Variable**` },
                { value: `⚠️ \`${varName}\` is not defined in the active environment.` }
              ]
            };
          }
        }
        return null;
      }
    });
  });

  // JavaScript Pre-Request & Post-Response Test Script Autocomplete
  monaco.languages.registerCompletionItemProvider('javascript', {
    triggerCharacters: ['.', "'", '"'],
    provideCompletionItems: (model: any, position: any) => {
      const textUntilPosition = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      if (/\{\{([^}]*)$/.test(textUntilPosition)) {
        return { suggestions: [] };
      }

      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const state = useStore.getState();
      const activeEnv = state.environments.find(e => e.id === state.activeEnvironmentId);
      const envVars = activeEnv ? activeEnv.variables.filter(v => v.enabled && v.key.trim()) : [];

      const specs = getScriptCompletionSpecs(textUntilPosition, envVars);
      const kindMap = {
        property: monaco.languages.CompletionItemKind.Property,
        method: monaco.languages.CompletionItemKind.Method,
        snippet: monaco.languages.CompletionItemKind.Snippet,
        variable: monaco.languages.CompletionItemKind.Variable,
      };

      return {
        suggestions: specs.map(spec => ({
          label: spec.label,
          kind: kindMap[spec.kind],
          detail: spec.detail,
          documentation: spec.documentation,
          insertText: spec.insertText,
          insertTextRules: spec.isSnippet
            ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : undefined,
          range,
        })),
      };
    },
  });
}

interface JsonEditorProps {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  bgType?: 'app' | 'panel';
  language?: string;
  autoFormat?: boolean;
}

export function JsonEditor({ value, onChange, readOnly = false, bgType = 'app', language = 'json', autoFormat = false }: JsonEditorProps) {
  const monaco = useMonaco();
  const theme = useStore(state => state.theme);
  
  const handleEditorDidMount = (editor: any, _monacoInstance: any) => {
    let oldDecorations: string[] = [];
    
    const updateDecorations = () => {
      const model = editor.getModel();
      if (!model) return;
      const matches = model.findMatches('{{[^}]+}}', false, true, false, null, true);
      const newDecorations = matches.map((m: any) => ({
        range: m.range,
        options: {
          inlineClassName: '!text-accent !font-bold',
        }
      }));
      oldDecorations = editor.deltaDecorations(oldDecorations, newDecorations);
    };

    editor.onDidChangeModelContent(updateDecorations);
    updateDecorations();

    if (autoFormat) {
      setTimeout(() => {
        editor.getAction('editor.action.formatDocument')?.run();
      }, 100);
    }
  };
  
/**
 * Normalizes CSS colors (including 3-digit hex like #fff, rgb, rgba) to strict 6-digit hex
 * required by Monaco Editor's token color validator (/^#?([0-9A-Fa-f]{6})([0-9A-Fa-f]{2})?$/).
 */
function normalizeHexColor(colorStr: string, fallback: string): string {
  if (!colorStr) return fallback.replace('#', '');
  const trimmed = colorStr.trim();
  
  // Handle rgb / rgba e.g. rgb(255, 255, 255)
  const rgbMatch = trimmed.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, parseInt(rgbMatch[1], 10))).toString(16).padStart(2, '0');
    const g = Math.min(255, Math.max(0, parseInt(rgbMatch[2], 10))).toString(16).padStart(2, '0');
    const b = Math.min(255, Math.max(0, parseInt(rgbMatch[3], 10))).toString(16).padStart(2, '0');
    return `${r}${g}${b}`;
  }

  const hex = trimmed.replace('#', '');
  // Shorthand 3-digit hex: #fff -> #ffffff
  if (hex.length === 3 && /^[0-9A-Fa-f]{3}$/.test(hex)) {
    return hex.split('').map(ch => ch + ch).join('');
  }
  // Shorthand 4-digit hex: #ffff -> #ffffffff
  if (hex.length === 4 && /^[0-9A-Fa-f]{4}$/.test(hex)) {
    return hex.split('').map(ch => ch + ch).join('');
  }
  // Standard 6 or 8-digit hex
  if ((hex.length === 6 || hex.length === 8) && /^[0-9A-Fa-f]+$/.test(hex)) {
    return hex;
  }

  return fallback.replace('#', '');
}

  useEffect(() => {
    if (monaco) {
      registerProviders(monaco);
      // Small timeout ensures CSS variables are updated in the DOM after theme toggle
      setTimeout(() => {
        try {
          const rootStyle = getComputedStyle(document.documentElement);
          const getVar = (name: string, fallback: string) => rootStyle.getPropertyValue(name).trim() || fallback;
          
          const keyColor = getVar('--color-syntax-key', '#60a5fa');
          const stringColor = getVar('--color-syntax-string', '#fb923c');
          const numberColor = getVar('--color-syntax-number', '#4ade80');
          const booleanColor = getVar('--color-syntax-boolean', '#c084fc');
          
          const background = bgType === 'panel' ? getVar('--color-panel-bg', '#121214') : getVar('--color-app-bg', '#09090b');
          const lineHighlight = getVar('--color-surface-bg', '#18181b');
          const lineNumber = getVar('--color-text-muted', '#52525b');
          
          const baseTheme = theme === 'light' ? 'vs' : 'vs-dark';
          const themeName = `pigeon-${theme}-${bgType}`;

          monaco.editor.defineTheme(themeName, {
            base: baseTheme,
            inherit: true,
            rules: [
              { token: 'string.key.json', foreground: normalizeHexColor(keyColor, '60a5fa') },
              { token: 'string.value.json', foreground: normalizeHexColor(stringColor, 'fb923c') },
              { token: 'number', foreground: normalizeHexColor(numberColor, '4ade80') },
              { token: 'keyword.json', foreground: normalizeHexColor(booleanColor, 'c084fc') },
            ],
            colors: {
              'editor.background': '#' + normalizeHexColor(background, '09090b'), 
              'editor.lineHighlightBackground': '#' + normalizeHexColor(lineHighlight, '18181b'),
              'editorLineNumber.foreground': '#' + normalizeHexColor(lineNumber, '52525b'),
            }
          });
          monaco.editor.setTheme(themeName);
        } catch (themeError) {
          console.error('Failed to configure custom Monaco theme:', themeError);
          monaco.editor.setTheme(theme === 'light' ? 'vs' : 'vs-dark');
        }
      }, 0);
    }
  }, [monaco, theme, bgType]);

  return (
    <Editor
      height="100%"
      language={language}
      theme={`pigeon-${theme}-${bgType}`}
      value={value}
      onChange={(val) => onChange && onChange(val || '')}
      onMount={handleEditorDidMount}
      options={{
        minimap: { enabled: false },
        readOnly: readOnly,
        quickSuggestions: language === 'javascript' ? { other: true, comments: false, strings: true } : undefined,
        suggestOnTriggerCharacters: true,
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
        scrollBeyondLastLine: false,
        lineNumbers: 'on',
        folding: true,
        wordWrap: 'on',
        padding: { top: 16, bottom: 16 },
        renderLineHighlight: 'all',
        hideCursorInOverviewRuler: true,
        overviewRulerBorder: false,
        lineHeight: 22,
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
          verticalSliderSize: 8,
          horizontalSliderSize: 8,
        },
      }}
      loading={<div className="p-4 text-text-muted text-sm flex items-center justify-center h-full">Loading Editor...</div>}
    />
  );
}
