'use client';

import { useState, useEffect } from 'react';
import { appStore } from '@/lib/store';
import { AuditLog } from '@/types';

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    setLogs(appStore.getAuditLogs());
  }, []);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Audit Trail & Workflow Logs</h1>
          <p className="text-xs text-gray-500 mt-1">
            Immutable log of all human actions, automated stage transitions, referral changes, review decisions, and publication events.
          </p>
        </div>
        <div className="text-xs font-bold text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
          {logs.length} Audit Entries
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
        {logs.length === 0 ? (
          <div className="p-12 text-center text-xs text-gray-400">
            No audit logs generated yet.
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
                {logs.map(log => (
                  <tr key={log.id} className="hover:bg-gray-50/60">
                    <td className="py-3 px-4 text-gray-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        log.actor_role === 'ANALYZER' ? 'bg-sky-100 text-sky-800' :
                        log.actor_role === 'REVIEWER' ? 'bg-purple-100 text-purple-800' :
                        'bg-gray-100 text-gray-800'
                      }`}>
                        {log.actor_role || 'SYSTEM'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-bold text-gray-900">{log.action}</td>
                    <td className="py-3 px-4 text-gray-600">
                      {log.entity_type} · {log.entity_id.slice(-8)}
                    </td>
                    <td className="py-3 px-4 text-gray-500 max-w-xs truncate">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
