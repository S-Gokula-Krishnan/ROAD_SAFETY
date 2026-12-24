import React, { useMemo, useState } from 'react';
import { Search, MapPin, ClipboardCheck, CheckSquare, Square } from 'lucide-react';
import { HospitalRecord, Incident } from '../types';
import {
  BASE_READINESS_CHECKLIST,
  VULNERABLE_ROAD_USER_CHECKLIST,
} from '../data/mockData';
import { fmtNum, haversineMeters } from '../utils/geoOsrm';
import HospitalResponseAnimation, { HState } from './animations/HospitalResponseAnimation';
import { normalizeHospitalReplyState } from '../utils/hospitalState';

interface HospitalInboxTabProps {
  hospitals: HospitalRecord[];
  activeIncident: Incident | null;
  onViewOnMap: (lat: number, lon: number) => void;
}

export const HospitalInboxTab: React.FC<HospitalInboxTabProps> = ({
  hospitals,
  activeIncident,
  onViewOnMap,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'nearby25' | 'all'>('nearby25');
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  const checklistItems = useMemo(() => {
    const vehicles = activeIncident?.vehicles ?? '';
    const hasVulnerable = /motor|bike|pedestrian|cycl/i.test(vehicles);
    return hasVulnerable
      ? [...BASE_READINESS_CHECKLIST, ...VULNERABLE_ROAD_USER_CHECKLIST]
      : BASE_READINESS_CHECKLIST;
  }, [activeIncident?.vehicles]);

  const toggleCheck = (item: string) => {
    const key = `${activeIncident?.id ?? 'global'}::${item}`;
    setCheckedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const enriched = hospitals.map((h) => {
      const incState = activeIncident?.hospitals.find(
        (ih) => ih.hospitalId === h.id
      );
      const estKm =
        incState?.straightDistKm ??
        (activeIncident
          ? haversineMeters(activeIncident.lat, activeIncident.lon, h.lat, h.lon) / 1000
          : null);
      return {
        hospital: h,
        status: incState ? normalizeHospitalReplyState(incState.status) : 'STAND_DOWN',
        roadKm: incState?.roadDistKm ?? null,
        estKm,
      };
    });

    enriched.sort((a, b) => (a.estKm ?? 999) - (b.estKm ?? 999));

    const filtered = enriched.filter((r) =>
      !q ? true : r.hospital.name.toLowerCase().includes(q)
    );

    return filterMode === 'nearby25' ? filtered.slice(0, 25) : filtered;
  }, [hospitals, activeIncident, search, filterMode]);

  return (
    <div className="rg-scroll h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-7xl grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Readiness Checklist Panel */}
        <section className="rg-card rounded-2xl p-4 lg:col-span-1 h-fit">
          <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <ClipboardCheck className="h-4 w-4 text-emerald-400" />
            <span>Active Incident Readiness Checklist</span>
          </div>
          <p className="mb-3 text-[11px] text-amber-300/90">
            Suggested items · Hospital protocol governs
          </p>

          {activeIncident && (
            <div className="mb-3 rounded-lg border border-slate-700/50 bg-[#060a13]/70 px-3 py-2 text-[11px]">
              <span className="tabular-mono font-semibold text-sky-300">
                {activeIncident.id}
              </span>{' '}
              · Vehicles: <span className="text-slate-200">{activeIncident.vehicles}</span>
            </div>
          )}

          <div className="space-y-1.5">
            {checklistItems.map((item) => {
              const key = `${activeIncident?.id ?? 'global'}::${item}`;
              const checked = Boolean(checkedItems[key]);
              return (
                <button
                  key={item}
                  onClick={() => toggleCheck(item)}
                  className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                    checked
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-slate-700/40 bg-[#060a13]/40 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#a9b6c9]" />
                  )}
                  <span>{item}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Hospital Directory & Dispatch Table */}
        <section className="rg-card rounded-2xl p-4 lg:col-span-2">
          <div className="mb-4">
            <HospitalResponseAnimation
              demo
              items={rows.slice(0, 8).map(({ hospital, status }) => {
                const state: HState = status as HState;
                return { name: hospital.name, state, tier: 'Hospital response' };
              })}
            />
          </div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Hospital Pre-Alert Inbox
              </h2>
              <p className="text-[11px] text-slate-400">
                Mock bed &amp; trauma availability for command simulation
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search hospital name..."
                  className="rounded-lg border border-slate-700/60 bg-[#060a13] py-1.5 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-sky-400"
                />
              </div>
              <select
                value={filterMode}
                onChange={(e) =>
                  setFilterMode(e.target.value as 'nearby25' | 'all')
                }
                className="rounded-lg border border-slate-700/60 bg-[#060a13] px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-400"
              >
                <option value="nearby25">Nearby / Alerted (Top 25)</option>
                <option value="all">Show All Loaded ({hospitals.length})</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-700/50 text-[10.5px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Hospital</th>
                  <th className="py-2 pr-3">Source / Coords</th>
                  <th className="py-2 pr-3">Road / Est. Dist</th>
                  <th className="py-2 pr-3">Trauma (MOCK)</th>
                  <th className="py-2 pr-3">Beds (MOCK)</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rows.map(({ hospital, status, roadKm, estKm }) => (
                  <tr key={hospital.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-medium text-slate-100">
                      {hospital.name}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="text-[10px] text-slate-400">
                        {hospital.source}
                      </div>
                      <div className="tabular-mono text-[11px] text-slate-300">
                        {fmtNum(hospital.lat, 4)}, {fmtNum(hospital.lon, 4)}
                      </div>
                    </td>
                    <td className="tabular-mono py-2.5 pr-3 text-slate-200">
                      {roadKm !== null
                        ? `${fmtNum(roadKm, 2)} km road`
                        : estKm !== null
                        ? `~${fmtNum(estKm, 2)} km est`
                        : '--'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          hospital.trauma === true
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-700/60 text-slate-400'
                        }`}
                      >
                        {hospital.trauma === null ? 'UNKNOWN' : hospital.trauma ? 'TRAUMA' : 'GENERAL'}
                      </span>
                    </td>
                    <td className="tabular-mono py-2.5 pr-3 text-slate-200">
                      {hospital.beds ?? 'Unknown'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="tabular-mono rounded bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                        {status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => onViewOnMap(hospital.lat, hospital.lon)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>View on Map</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
