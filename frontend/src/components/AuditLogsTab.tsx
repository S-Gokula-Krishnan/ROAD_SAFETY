import React from 'react';
import { GitCompareArrows, Terminal } from 'lucide-react';
import { AuditComparisonRow, HospitalRecord, TimelineLogEntry } from '../types';
import { fmtNum } from '../utils/geoOsrm';

interface AuditLogsTabProps {
  comparisons: AuditComparisonRow[];
  logs: TimelineLogEntry[];
  hospitals: HospitalRecord[];
}

export const AuditLogsTab: React.FC<AuditLogsTabProps> = ({ comparisons, logs, hospitals }) => {
  const hospitalName = (id: string) => hospitals.find((hospital) => hospital.id === id)?.name
    || `Hospital (OSM id ${id})`;
  const readableLog = (message: string) => message.replace(/(?:OSM-node-|node\/)?([0-9]{6,})(?![0-9])/gi, (raw, id) =>
    hospitals.find((hospital) => hospital.id === raw || hospital.id.endsWith(id))?.name
      || `Hospital (OSM id ${id})`
  ).replace(/\b(?:H-[A-Z0-9]+)\b/g, (raw) =>
    hospitals.find((hospital) => hospital.id === raw)?.name || raw
  );
  return (
    <div className="rg-scroll h-full overflow-y-auto p-4 lg:p-6">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Session-Only Ambulance Selection Comparison */}
        <section className="rg-card rounded-2xl p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <GitCompareArrows className="h-4 w-4 text-sky-400" />
              <span>Ambulance Selection Comparison (Session-Only)</span>
            </div>
            <span className="tabular-mono rounded bg-violet-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-violet-200">
              STATIC_OSM_ESTIMATE · Top-3 OSRM Shortlist
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-700/50 text-[10.5px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Incident</th>
                  <th className="py-2 pr-3">Nearest by Straight-Line (Haversine)</th>
                  <th className="py-2 pr-3">Fastest by Road (OSRM Top 3)</th>
                  <th className="py-2 pr-3">Differed?</th>
                  <th className="py-2 pr-3">Road ETA (STATIC_OSM_ESTIMATE)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {comparisons.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      Simulate or report an incident to record Haversine vs. Road OSRM
                      comparisons.
                    </td>
                  </tr>
                ) : (
                  comparisons.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-800/30">
                      <td className="tabular-mono py-2.5 pr-3 font-semibold text-slate-100">
                        {row.incidentId}
                      </td>
                      <td className="tabular-mono py-2.5 pr-3 text-slate-300">
                        {hospitalName(row.nearestHaversineId)} ({fmtNum(row.nearestHaversineKm, 2)} km)
                      </td>
                      <td className="tabular-mono py-2.5 pr-3 text-sky-300 font-medium">
                        {hospitalName(row.fastestRoadId)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10.5px] font-bold ${
                            row.differed
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-700/50 text-slate-300'
                          }`}
                        >
                          {row.differed ? 'YES' : 'No'}
                        </span>
                      </td>
                      <td className="tabular-mono py-2.5 pr-3 text-emerald-300">
                        {fmtNum(row.fastestRoadMin, 1)} min ·{' '}
                        <span className="text-[10px] text-slate-400">{row.engine}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Append-only Event Timeline Terminal */}
        <section className="rg-card rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Terminal className="h-4 w-4 text-violet-400" />
              <span>Event Timeline (Append-Only · Max 200)</span>
            </div>
            <span className="tabular-mono text-[11px] text-slate-400">
              {logs.length} / 200 entries
            </span>
          </div>

          <div className="rg-scroll tabular-mono max-h-80 overflow-y-auto rounded-xl border border-slate-800 bg-[#060a13] p-3 text-[11px] space-y-1.5">
            {logs.map((entry) => {
              const color =
                entry.level === 'ALERT'
                  ? 'text-red-300'
                  : entry.level === 'WARN'
                  ? 'text-amber-300'
                  : entry.level === 'SYSTEM'
                  ? 'text-violet-300'
                  : 'text-sky-300';
              return (
                <div key={entry.id} className="flex gap-2.5 leading-relaxed">
                  <span className="shrink-0 text-[#a9b6c9]">[{entry.timestamp}]</span>
                  <span className={`shrink-0 font-bold ${color}`}>{entry.level}</span>
                  <span className="text-slate-200">{readableLog(entry.message)}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
