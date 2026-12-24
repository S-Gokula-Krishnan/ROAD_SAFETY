import React, { useState } from 'react';
import {
  Map, Building2, ScanSearch, ScrollText, Radio, Settings2, Check,
  LayoutDashboard, ListChecks, Radar, Cpu, Ambulance, Settings,
} from 'lucide-react';
import { ConnectionMode, TabId } from '../types';
import { BRAND } from '../brand';

interface TopBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  connectionMode: ConnectionMode;
  apiBaseUrl: string;
  onSaveApiBaseUrl: (url: string) => void;
  incidentCount: number;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
}

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'map', label: 'Command Map', icon: Map },
  { id: 'incidents', label: 'Incidents', icon: ListChecks },
  { id: 'coverage', label: 'Coverage', icon: Radar },
  { id: 'sensors', label: 'Vehicle Safety', icon: Cpu },
  { id: 'inbox', label: 'Hospital Inbox', icon: Building2 },
  { id: 'detector', label: 'YOLOv8 Detector', icon: ScanSearch },
  { id: 'fleet', label: 'Ambulance Fleet', icon: Ambulance },
  { id: 'audit', label: 'Audit & Logs', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onTabChange,
  connectionMode,
  apiBaseUrl,
  onSaveApiBaseUrl,
  incidentCount,
  drawerOpen,
  onCloseDrawer,
}) => {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);

  const modeStyles =
    connectionMode === 'FLASK LIVE'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : 'border-violet-400/35 bg-violet-500/15 text-violet-200';

  return (
    <>
    {drawerOpen && <button aria-label="Close navigation" onClick={onCloseDrawer} className="fixed inset-0 z-[19] bg-black/60 lg:hidden" />}
    <aside className={`${drawerOpen?'flex':'hidden'} fixed inset-y-0 left-0 z-[20] h-screen w-[232px] shrink-0 flex-col border-r border-[#1c2a44] px-[14px] py-[22px] text-[#cbd5e1] backdrop-blur-[14px] lg:sticky lg:top-0 lg:flex`} style={{background:'rgba(8,14,28,.82)',backdropFilter:'blur(14px)',WebkitBackdropFilter:'blur(14px)'}}>
      <div className="mb-2 flex items-center gap-[10px] px-2 pb-[18px]">
        <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#2563eb] to-[#38bdf8] text-sm font-bold text-[#04162b]">
          {BRAND.shortName}
        </div>
        <div className="min-w-0">
          <div className="font-[\'Space_Grotesk\'] text-[16px] font-bold leading-tight text-slate-100">{BRAND.name}</div>
          <div className="mt-0.5 text-[10px] leading-tight text-[#8b9bb2]">{BRAND.subtitle}</div>
          <div className="mt-0.5 text-[9px] leading-tight text-[#94a3b8]">{BRAND.tagline}</div>
        </div>
      </div>
      <nav aria-label="Primary navigation" className="flex flex-col gap-1">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => { onTabChange(id); onCloseDrawer(); }}
              className={`nav-item flex min-h-[44px] items-center gap-3 rounded-[10px] px-3 text-left text-[13px] transition ${
                active
                  ? 'nav-item is-active border border-sky-400/10 text-[#7dd3fc]'
                  : 'border border-transparent text-[#a9b6c9] hover:bg-slate-800/40 hover:text-slate-100'
              }`}
            >
              <Icon className="h-[20px] w-[20px] shrink-0" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {id === 'map' && incidentCount > 0 ? (
                <span className="tabular-mono rounded-full border border-red-500/30 bg-red-500/15 px-2 py-0.5 text-[10px] text-red-200">
                  {incidentCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
      <div className="flex-1" />
      <div className="mb-3 relative z-[100]">
        <button
          onClick={() => { setDraftUrl(apiBaseUrl); setPopoverOpen((v) => !v); }}
          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] border px-3 text-[11px] font-semibold ${modeStyles}`}
          title="Configure optional Flask API Base URL"
        >
          <Radio className="h-3 w-3 animate-pulse" />
          <span>{connectionMode === 'FLASK LIVE' ? 'Backend live' : 'Preview mode'}</span>
          <Settings2 className="h-3 w-3 opacity-70" />
        </button>
        {popoverOpen && (
          <div className="rg-panel absolute bottom-[56px] left-0 z-[100] w-[260px] rounded-xl border p-3 shadow-2xl">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">Flask Backend Endpoint</span>
              <span className="text-[10px] text-slate-400">Optional</span>
            </div>
            <p className="mb-2 text-[11px] text-slate-400 leading-relaxed">
              Leave blank for same-origin or enter local server.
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
                onClick={() => { onSaveApiBaseUrl(draftUrl); setPopoverOpen(false); }}
                className="flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-500"
              >
                <Check className="h-3 w-3" /> Apply &amp; Probe
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
