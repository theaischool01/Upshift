'use client';

import { useState } from 'react';

const WORKFLOWS = [
  {
    id: 'wf1_source_fetch',
    name: 'Workflow 1: Scheduled & Manual Source Fetching',
    schedule: 'Daily at 06:00 + Manual Backoffice Trigger',
    description: 'Reads enabled sources (Micro1, Mercor, Aligner, Trainplex, Turing), executes adapters, logs per-source status.',
    jsonFile: 'workflow_1_source_fetching.json',
  },
  {
    id: 'wf2_ai_stage1',
    name: 'Workflow 2: AI Stage 1 Extraction & Classification',
    schedule: 'Event-driven on new raw listing',
    description: 'Extracts exact 19 CSV fields, classifies M1-M6, checks availability signals, generates confidence/evidence, routes to Analyzer queue.',
    jsonFile: 'workflow_2_ai_stage1_extraction.json',
  },
  {
    id: 'wf3_deduplication',
    name: 'Workflow 3: Deduplication & Versioning Engine',
    schedule: 'Inline during ingestion',
    description: 'Matches external ID -> canonical URL -> title/company similarity. Updates existing or flags duplicate candidates.',
    jsonFile: 'workflow_3_deduplication.json',
  },
  {
    id: 'wf4_ai_stage2',
    name: 'Workflow 4: AI Stage 2 Verification',
    schedule: 'Triggered upon Human Analyzer referral submission',
    description: 'Permitted recheck of source portal, compares Stage 1 vs 2, validates referral requirements, routes passing gigs to Reviewer queue.',
    jsonFile: 'workflow_4_ai_stage2_verification.json',
  },
  {
    id: 'wf5_pre_publish',
    name: 'Workflow 5: Final Pre-Publish 12-Gate Verification',
    schedule: 'Triggered when Reviewer clicks Publish',
    description: 'Server-side gate: verifies 12 conditions (Stage 1, Analyzer, Referral, Stage 2, Approval, CSV fields, Active status, Live recheck).',
    jsonFile: 'workflow_5_pre_publish_gate.json',
  },
  {
    id: 'wf6_health_sweep',
    name: 'Workflow 6: Daily Health Sweep & Closed Opportunity Sweep',
    schedule: 'Daily at 03:00',
    description: 'Rechecks all LIVE gigs. Moves closed gigs to Recently Closed (30-day retention). Updates last_checked timestamp.',
    jsonFile: 'workflow_6_daily_health_sweep.json',
  },
  {
    id: 'wf7_notifications',
    name: 'Workflow 7: Module Subscriber & Failure Notifications',
    schedule: 'Event-driven on gig publish or source failure',
    description: 'Dispatches notifications to subscribed learners for published modules; alerts admins on source/AI anomalies.',
    jsonFile: 'workflow_7_notifications.json',
  },
];

export default function WorkflowsPage() {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [executionLog, setExecutionLog] = useState<any>(null);

  const handleRunWorkflow = async (workflowId: string) => {
    setRunningId(workflowId);
    setExecutionLog(null);

    try {
      const res = await fetch('/api/workflows/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId }),
      });
      const data = await res.json();
      setExecutionLog(data);
    } catch (err: unknown) {
      setExecutionLog({ success: false, error: err instanceof Error ? err.message : 'Execution error' });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">n8n Automation Workflows</h1>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
            Simulation & JSON Exports Ready
          </span>
        </div>
        <p className="text-xs text-gray-500">
          7 modular workflows orchestrating the end-to-end UpShift pipeline. You can trigger an interactive local simulation below or import the exported JSON templates into your n8n instance.
        </p>
      </div>

      {executionLog && (
        <div className="p-5 bg-slate-900 text-slate-100 rounded-3xl border border-slate-800 font-mono text-xs shadow-xl space-y-2">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800 text-emerald-400 font-bold">
            <span>⚡ Workflow Execution Log (Local Simulation)</span>
            <span className="text-slate-400 text-[10px] font-normal">{new Date().toLocaleTimeString()}</span>
          </div>
          <pre className="overflow-x-auto text-[11px] leading-relaxed text-slate-300">
            {JSON.stringify(executionLog, null, 2)}
          </pre>
        </div>
      )}

      {/* 7 WORKFLOW CARDS */}
      <div className="grid grid-cols-1 gap-4">
        {WORKFLOWS.map((wf, idx) => (
          <div key={wf.id} className="p-6 bg-white border border-gray-200 rounded-3xl shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black grid place-items-center">
                  {idx + 1}
                </span>
                <h2 className="text-sm font-bold text-gray-950">{wf.name}</h2>
              </div>
              <p className="text-xs text-gray-600 leading-relaxed pl-7">{wf.description}</p>
              <div className="pl-7 pt-1 flex items-center gap-3 text-[11px] text-gray-400 font-mono">
                <span>Trigger: {wf.schedule}</span>
                <span>·</span>
                <span className="text-emerald-700">JSON: {wf.jsonFile}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pl-7 md:pl-0">
              <button
                onClick={() => handleRunWorkflow(wf.id)}
                disabled={runningId !== null}
                className="button button-primary text-xs px-4 py-2 font-bold shadow-sm"
              >
                {runningId === wf.id ? 'Running Simulation...' : 'Run Simulation ⚡'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
