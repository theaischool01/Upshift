'use client';

import { useState, useEffect, useMemo } from 'react';
import { fetchAuditLogs } from '@/lib/supabase';
import { AuditLog } from '@/types';

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const loadLogs = async () => {
    setLoading(true);
    try {
      const data = await fetchAuditLogs();
      setLogs(data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const role = (log.actor_role || 'SYSTEM').toUpperCase();
      if (roleFilter !== 'ALL' && role !== roleFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const detailsStr = JSON.stringify(log.details || {}).toLowerCase();
        if (
          !log.action.toLowerCase().includes(q) &&
          !log.entity_type.toLowerCase().includes(q) &&
          !log.entity_id.toLowerCase().includes(q) &&
          !detailsStr.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [logs, roleFilter, search]);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Audit Trail &amp; Activity Logs</h1>
          <p className="text-xs text-gray-500 mt-1">
            Live Supabase log of all human actions (Analyzer, Reviewer, Admin) and automated system events (Discovery, Auto-Close, Daily AI Health Checks).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadLogs}
            disabled={loading}
            className="button button-secondary text-xs px-3 py-1.5 font-bold"
          >
            {loading ? 'Refreshing...' : 'Refresh ↻'}
          </button>
          <div className="text-xs font-bold text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
            {filteredLogs.length} {filteredLogs.length === 1 ? 'Entry' : 'Entries'}
          </div>
        </div>
      </div>

      {/* FILTERS */}
      <div className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-wrap items-center gap-3 text-xs">
        <input
          type="search"
          placeholder="Search action, gig title, entity ID, details..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[220px] px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {['ALL', 'SYSTEM', 'ADMIN', 'ANALYZER', 'REVIEWER'].map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition ${
                roleFilter === role
                  ? 'bg-emerald-950 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-12 text-center text-xs text-gray-400">Loading live audit trail from Supabase...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center text-xs text-gray-400">
            No audit log entries yet. Run a source fetch, AI live-gig health check, Analyzer submission, or Reviewer action to see events appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-500 font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Role / Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-[11px]">
                {filteredLogs.map((log) => {
                  const role = (log.actor_role || 'SYSTEM').toUpperCase();
                  return (
                    <tr key={log.id} className="hover:bg-gray-50/60">
                      <td className="py-3 px-4 text-gray-500 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            role === 'ANALYZER'
                              ? 'bg-sky-100 text-sky-800'
                              : role === 'REVIEWER'
                              ? 'bg-purple-100 text-purple-800'
                              : role === 'ADMIN'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {role}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-gray-900 whitespace-nowrap">{log.action}</td>
                      <td className="py-3 px-4 text-gray-600 whitespace-nowrap">
                        {log.entity_type} · {String(log.entity_id || '').slice(-8)}
                      </td>
                      <td
                        className="py-3 px-4 text-gray-600 max-w-md truncate"
                        title={JSON.stringify(log.details || {}, null, 2)}
                      >
                        {JSON.stringify(log.details || {})}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
