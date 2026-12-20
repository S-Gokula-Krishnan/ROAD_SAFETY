import React, { useState } from 'react';
import {
  Map,
  Building2,
  ScanSearch,
  ScrollText,
  AlertTriangle,
  Radio,
  Settings2,
  Check,
} from 'lucide-react';
import { ConnectionMode, TabId } from '../types';
import { SAFETY_DISCLAIMER } from '../data/mockData';

interface TopBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  connectionMode: ConnectionMode;
  apiBaseUrl: string;
  onSaveApiBaseUrl: (url: string) => void;
  incidentCount: number;
}

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'map', label: 'Command Map', icon: Map },
  { id: 'inbox', label: 'Hospital Inbox', icon: Building2 },
  { id: 'detector', label: 'YOLOv8 Detector', icon: ScanSearch },
  { id: 'audit', label: 'Audit & Logs', icon: ScrollText },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onTabChange,
  connectionMode,
  apiBaseUrl,
  onSaveApiBaseUrl,
  incidentCount,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);

  const modeStyles =
    connectionMode === 'FLASK LIVE'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : 'border-violet-400/35 bg-violet-500/15 text-violet-200';

  return (
    <header className="rg-panel relative z-50 flex h-[54px] shrink-0 items-center justify-between border-b px-3 lg:px-4">
      {/* Brand Block */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-700 text-xs font-bold tracking-wider text-white shadow-lg shadow-sky-500/20">
          RG
        </div>
        <div className="hidden sm:block leading-tight truncate">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold tracking-tight text-slate-100">
              RoadGuard Emergency
            </span>
          </div>
          <p className="text-[10.5px] text-slate-400 truncate">
            Sriperumbudur–Chennai Corridor · Command Center · Mock capacity &amp; fleet
          </p>
        </div>
      </div>

      {/* 4 Primary Navigation Tabs */}
      <nav className="flex items-center gap-1 rounded-lg bg-[#060a13]/75 p-1 border border-slate-700/30">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => onTabChange(id)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                active
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/35 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">{label}</span>
              {id === 'map' && incidentCount > 0 && (
                <span className="tabular-mono rounded bg-red-500/25 px-1.5 py-0.5 text-[10px] text-red-300">
                  {incidentCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Right Safety & Mode Pills */}
      <div className="relative flex items-center gap-2">
        <div className="hidden xl:flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{SAFETY_DISCLAIMER}</span>
        </div>

        <button
          onClick={() => {
            setDraftUrl(apiBaseUrl);
            setPopoverOpen((v) => !v);
          }}
          title="Configure optional Flask API Base URL"
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide transition hover:brightness-110 ${modeStyles}`}
        >
          <Radio className="h-3 w-3 animate-pulse" />
          <span>{connectionMode}</span>
          <Settings2 className="h-3 w-3 opacity-70" />
        </button>

        {popoverOpen && (
          <div className="rg-panel absolute right-0 top-[46px] z-50 w-72 rounded-xl border p-3 shadow-2xl">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Flask Backend Endpoint
              </span>
              <span className="text-[10px] text-slate-400">Optional</span>
            </div>
            <p className="mb-2 text-[11px] text-slate-400 leading-relaxed">
              Leave blank for same-origin or enter local server (e.g.{' '}
              <code className="text-sky-300">http://127.0.0.1:5000</code>).
            </p>
            <input
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="http://127.0.0.1:5000"
              className="tabular-mono mb-2 w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-400"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                onClick={() => setPopoverOpen(false)}
                className="rounded-md px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onSaveApiBaseUrl(draftUrl);
                  setPopoverOpen(false);
                }}
                className="flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-500"
              >
                <Check className="h-3 w-3" /> Apply &amp; Probe
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
