import React, { useState } from 'react';
import { X, AlertOctagon, PhoneCall } from 'lucide-react';

interface CitizenModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: {
    vehicles: string;
    lat: number;
    lon: number;
    injuriesObserved: 'yes' | 'unknown' | 'no';
    notes: string;
  }) => void;
}

export const CitizenModal: React.FC<CitizenModalProps> = ({ open, onClose, onSubmit }) => {
  const [vehicles, setVehicles] = useState('truck,motorcycle');
  const [lat, setLat] = useState('12.9672');
  const [lon, setLon] = useState('79.9461');
  const [injuriesObserved, setInjuriesObserved] = useState<'yes' | 'unknown' | 'no'>('yes');
  const [notes, setNotes] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLat = Number(lat);
    const parsedLon = Number(lon);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLon)) return;
    onSubmit({
      vehicles,
      lat: parsedLat,
      lon: parsedLon,
      injuriesObserved,
      notes: notes.trim(),
    });
    setNotes('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="rg-panel w-full max-w-md rounded-2xl border p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertOctagon className="h-5 w-5 text-red-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Submit Citizen Crash Report (DEMO)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mandatory emergency banner */}
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200">
          <PhoneCall className="h-4 w-4 shrink-0 text-amber-400" />
          <span>If this is a real emergency, call 112 / 108 immediately</span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Vehicle Types
            </label>
            <select
              value={vehicles}
              onChange={(e) => setVehicles(e.target.value)}
              className="w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400"
            >
              <option value="truck,motorcycle">truck,motorcycle</option>
              <option value="car,motorcycle">car,motorcycle</option>
              <option value="bus,car">bus,car</option>
              <option value="car">car</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Crash Latitude
              </label>
              <input
                type="number"
                step="0.0001"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                required
                className="tabular-mono w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Crash Longitude
              </label>
              <input
                type="number"
                step="0.0001"
                value={lon}
                onChange={(e) => setLon(e.target.value)}
                required
                className="tabular-mono w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Injuries Observed
            </label>
            <select
              value={injuriesObserved}
              onChange={(e) =>
                setInjuriesObserved(e.target.value as 'yes' | 'unknown' | 'no')
              }
              className="w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400"
            >
              <option value="yes">yes</option>
              <option value="unknown">unknown</option>
              <option value="no">no</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Notes (no names/plates)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Eastbound lane blocked near junction..."
              className="w-full rounded-lg border border-slate-700/60 bg-[#060a13] px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400"
            />
          </div>

          <p className="text-[10.5px] text-slate-400">
            Correlation rule: reports within 150 m Haversine of an active incident merge
            into it (<span className="text-sky-300 font-semibold">BOTH</span>) and elevate
            standby alerts.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700/60 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 shadow-lg shadow-red-600/25"
            >
              Submit Report
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
