import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store';
import { ChevronDown, Settings, Check, Globe } from 'lucide-react';

interface EnvironmentSelectorProps {
  onManageClick: () => void;
}

export function EnvironmentSelector({ onManageClick }: EnvironmentSelectorProps) {
  const environments = useStore(state => state.environments);
  const activeEnvironmentId = useStore(state => state.activeEnvironmentId);
  const setActiveEnvironment = useStore(state => state.setActiveEnvironment);
  
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  
  const activeEnv = environments.find(e => e.id === activeEnvironmentId);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const menuWidth = 256; // w-64
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      setMenuPos({ top: rect.bottom + 4, left });
    }
    setIsOpen(prev => !prev);
  };

  return (
    <div className="relative" ref={triggerRef}>
      <div 
        onClick={toggleOpen}
        className="flex items-center space-x-1.5 px-2 py-1 rounded cursor-pointer text-xs font-medium text-accent border border-accent/40 bg-accent/5 hover:bg-accent/10 hover:border-accent transition-all"
      >
        <Globe size={13} className={activeEnvironmentId ? 'text-emerald-400' : 'text-accent'} />
        <span className="truncate max-w-[110px]">{activeEnv ? activeEnv.name : 'No Environment'}</span>
        <ChevronDown size={11} className="shrink-0" />
      </div>
      
      {isOpen && menuPos && createPortal(
        <div
          ref={menuRef}
          style={{ top: menuPos.top, left: menuPos.left }}
          className="fixed w-64 bg-panel-bg border border-border-strong rounded-lg shadow-xl overflow-hidden z-[9999] flex flex-col max-h-96"
        >
          <div className="px-3 py-2 text-xs font-semibold text-text-muted border-b border-border-subtle flex justify-between items-center">
            <span>Environments</span>
            <button 
              onClick={(e) => { e.stopPropagation(); onManageClick(); setIsOpen(false); }}
              className="p-1 hover:bg-surface-hover hover:text-text-primary rounded transition-colors"
              title="Manage Environments"
            >
              <Settings size={14} />
            </button>
          </div>
          
          <div className="overflow-y-auto flex-1 p-1">
            <div 
              onClick={() => { setActiveEnvironment(null); setIsOpen(false); }}
              className={`flex items-center px-3 py-2 text-sm rounded cursor-pointer group ${!activeEnvironmentId ? 'bg-accent/10 text-accent' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
            >
              <span className="flex-1">No Environment</span>
              {!activeEnvironmentId && <Check size={14} />}
            </div>
            
            {environments.map(env => (
              <div 
                key={env.id}
                onClick={() => { setActiveEnvironment(env.id); setIsOpen(false); }}
                className={`flex items-center px-3 py-2 text-sm rounded cursor-pointer group ${activeEnvironmentId === env.id ? 'bg-accent/10 text-accent' : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}`}
              >
                <span className="flex-1 truncate">{env.name}</span>
                {activeEnvironmentId === env.id && <Check size={14} />}
              </div>
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
