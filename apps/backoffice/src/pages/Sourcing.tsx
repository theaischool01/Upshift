import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorText, MODULES, type Gig, type Me } from '../api';
import { Banner, Confidence, fmtDate } from '../ui';

type Provider = { provider: 'groq' | 'gemini'; label: string; enabled: boolean; keyConfigured: boolean; ready: boolean; health: string; healthMessage: string | null };
type StartedRun = { provider: string; label: string; runId: number };

// The FRD statuses, in plain words. The colour comes from the existing badge classes.
const STATUS_LABEL: Record<string, string> = { active: 'Open (Active)', stopped: 'Closed (Stopped)', paused: 'Paused', needs_review: 'Needs review' };
const STAGES = [['searching', 'Searching'], ['importing', 'Saving'], ['classifying', 'Classifying'], ['verifying', 'Validating'], ['done', 'Done']] as const;

export default function Sourcing({ me }: { me: Me }) {
  const qc = useQueryClient();
  const canRun = me.role === 'admin' || me.role === 'reviewer';
  const [chosen, setChosen] = useState<string[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [keywords, setKeywords] = useState('');
  const [limit, setLimit] = useState(10);
  const [useFallback, setUseFallback] = useState(true);
  const [runs, setRuns] = useState<StartedRun[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [preselected, setPreselected] = useState(false);

  const providers = useQuery({ queryKey: ['sourcing-providers'], queryFn: () => api<{ data: Provider[]; primary: string; maxPerRun: number }>('GET', '/api/v1/sourcing/providers') });
  const recent = useQuery({ queryKey: ['sourcing-recent'], queryFn: () => api<{ data: Gig[] }>('GET', '/api/v1/sourcing/runs') });
  const start = useMutation({
    mutationFn: () => api<{ runs: StartedRun[] }>('POST', '/api/v1/sourcing/runs', { providers: chosen, moduleIds: modules, keywords, limit, useFallback }),
    onSuccess: (r) => { setMessage(null); setRuns(r.runs); qc.invalidateQueries({ queryKey: ['sourcing-recent'] }); },
    onError: (e) => setMessage(errorText(e)),
  });
  // Start with the configured primary provider ticked (once), if it is usable
  useEffect(() => {
    const primary = providers.data?.data.find((p) => p.provider === providers.data?.primary && p.ready);
    if (primary && !preselected && canRun) { setPreselected(true); setChosen([primary.provider]); }
  }, [providers.data, preselected, canRun]);
  const toggle = (list: string[], set: (x: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const max = providers.data?.maxPerRun ?? 10;

  return (
    <div>
      <h2>Find gigs with AI</h2>
      <p className="muted">
        Groq and Gemini search the web for open gigs. Every result is saved to the Review queue, then checked automatically: the page must exist, match the gig and show whether it is
        open, paused or closed. Anything unclear is marked <em>Needs review</em>. Nothing is published without a person.
      </p>

      {providers.isError && <Banner kind="error">{errorText(providers.error)}</Banner>}
      <div className="panel"><header><h3>1. Choose where to search</h3></header><div className="panel-body">
        {providers.data?.data.map((p) => (
          <label key={p.provider} className="check" style={{ display: 'block', margin: '6px 0' }}>
            <input type="checkbox" disabled={!p.ready || !canRun} checked={chosen.includes(p.provider)} onChange={() => toggle(chosen, setChosen, p.provider)} /> {p.label}{' '}
            {p.ready ? <span className="badge b-active">ready</span>
              : !p.enabled ? <span className="badge b-needs_review" title="An admin must review the terms and enable it on the Sources page">not enabled</span>
              : <span className="badge b-stopped">no API key on the server</span>}
            {p.health === 'unavailable' && <span className="small muted"> last run failed: {p.healthMessage}</span>}
          </label>
        ))}
        <label className="check" style={{ display: 'block', margin: '8px 0' }}>
          <input type="checkbox" checked={useFallback} disabled={!canRun || chosen.length !== 1} onChange={(e) => setUseFallback(e.target.checked)} /> If the chosen provider fails, let the other one take over automatically
        </label>
        {!canRun && <p className="small muted">Your role can view results but cannot start a search.</p>}
      </div></div>

      <div className="panel"><header><h3>2. What to look for</h3></header><div className="panel-body">
        <div>
          {Object.entries(MODULES).map(([id, name]) => (
            <label key={id} className="check" style={{ marginRight: 14 }}><input type="checkbox" checked={modules.includes(id)} onChange={() => toggle(modules, setModules, id)} /> {id} {name}</label>
          ))}
          <p className="small muted">Leave all unticked to search every area. The module on each saved gig is still decided by the classifier.</p>
        </div>
        <div className="row wrap">
          <label>Extra keywords (optional)<input value={keywords} maxLength={200} onChange={(e) => setKeywords(e.target.value)} placeholder="e.g. remote, part-time" /></label>
          <label style={{ maxWidth: 140 }}>How many gigs<input type="number" min={1} max={max} value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} /></label>
          <button className="primary" disabled={!canRun || chosen.length === 0 || start.isPending} onClick={() => { setMessage(null); start.mutate(); }}>
            {start.isPending ? 'Starting...' : 'Find gigs'}
          </button>
        </div>
        {message && <Banner kind="error">{message}</Banner>}
      </div></div>

      {runs.map((r) => <RunPanel key={r.runId} runId={r.runId} label={r.label} onFallback={(id, label) => setRuns((x) => (x.some((y) => y.runId === id) ? x : [{ provider: '', label, runId: id }, ...x]))} />)}

      <h3>Recent AI searches</h3>
      <table className="table">
        <thead><tr><th>Run</th><th>Source</th><th>Status</th><th>Started</th><th>Found</th><th>New</th><th>Problems</th><th></th></tr></thead>
        <tbody>
          {recent.data?.data.map((r) => (
            <tr key={r.id}>
              <td>#{r.id}</td><td>{r.source_code}</td>
              <td><span className={`badge b-${r.status === 'succeeded' ? 'active' : r.status === 'failed' ? 'stopped' : r.status === 'partial' ? 'paused' : 'needs_review'}`}>{r.status}</span></td>
              <td>{fmtDate(r.started_at)}</td><td>{r.found_count}</td><td>{r.created_count}</td><td>{r.failed_count}</td>
              <td><button onClick={() => setRuns((x) => (x.some((y) => y.runId === r.id) ? x : [{ provider: r.provider, label: r.source_code, runId: r.id }, ...x]))}>View</button></td>
            </tr>
          ))}
          {recent.data?.data.length === 0 && <tr><td colSpan={8} className="muted">No AI searches yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function RunPanel({ runId, label, onFallback }: { runId: number; label: string; onFallback: (id: number, label: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['sourcing-run', runId],
    queryFn: async () => {
      const d = await api<{ run: Gig; stage: string; fallbackRunId: number | null; gigs: Gig[]; errors: Gig[] }>('GET', `/api/v1/sourcing/runs/${runId}`);
      if (d.fallbackRunId) onFallback(d.fallbackRunId, 'Fallback provider');
      if (d.run.status !== 'running') { qc.invalidateQueries({ queryKey: ['gigs'] }); qc.invalidateQueries({ queryKey: ['sourcing-recent'] }); qc.invalidateQueries({ queryKey: ['sourcing-providers'] }); }
      return d;
    },
    refetchInterval: (query) => (query.state.data && query.state.data.run.status !== 'running' ? false : 2000),
  });
  const d = q.data; const running = d?.run.status === 'running';
  const stageIdx = d ? STAGES.findIndex(([k]) => k === d.stage) : 0;
  const tally: Record<string, number> = {};
  d?.gigs.forEach((g) => { tally[g.availability_status] = (tally[g.availability_status] ?? 0) + 1; });

  return (
    <div className="panel" aria-label={`Run ${runId}`}>
      <header><h3>{label} <span className="muted small">run #{runId}</span></h3>{d && <span className={`badge b-${running ? 'needs_review' : d.run.status === 'succeeded' ? 'active' : d.run.status === 'failed' ? 'stopped' : 'paused'}`}>{d.run.status}</span>}</header>
      <div className="panel-body">
        {q.isError && <Banner kind="error">{errorText(q.error)}</Banner>}
        {running && <p role="status">{STAGES.map(([k, name], i) => <span key={k} style={{ marginRight: 12, fontWeight: i === stageIdx ? 700 : 400, opacity: i > stageIdx ? 0.4 : 1 }}>{i < stageIdx ? '✓' : i === stageIdx ? '…' : '○'} {name}</span>)}</p>}
        {d && !running && (
          <p>
            Found <strong>{d.run.found_count}</strong> · saved as new <strong>{d.run.created_count}</strong> · already known <strong>{d.run.duplicate_count}</strong> · problems <strong>{d.run.failed_count}</strong>
            {' — '}{Object.entries(STATUS_LABEL).map(([k, name]) => <span key={k} className={`badge b-${k}`}>{name}: {tally[k] ?? 0}</span>)}
          </p>
        )}
        {d && d.gigs.length > 0 && (
          <table className="table">
            <thead><tr><th>Gig</th><th>Result</th><th>Module</th><th>Validation</th><th>Confidence</th><th>Why</th></tr></thead>
            <tbody>
              {d.gigs.map((g) => {
                const reasons: string[] = Array.isArray(g.verification_reasons) ? g.verification_reasons : [];
                return (
                  <tr key={g.id}>
                    <td><Link to={`/gigs/${g.id}`}>{g.title ?? '(no title)'}</Link><div className="small"><a href={g.origin_url} target="_blank" rel="noreferrer noopener">{g.origin_url}</a></div></td>
                    <td>{g.is_new ? <span className="badge b-discovered">new</span> : <span className="badge">already known</span>}{g.duplicate_state !== 'none' && <span className="badge b-paused">duplicate {g.duplicate_state}</span>}</td>
                    <td>{g.track_id ?? <span className="badge b-needs_review">no module</span>}</td>
                    <td><span className={`badge b-${g.availability_status}`}>{STATUS_LABEL[g.availability_status] ?? g.availability_status}</span></td>
                    <td><Confidence value={g.verification_confidence} /></td>
                    <td className="small">{reasons.length ? reasons[reasons.length - 1] : <span className="muted">not checked yet</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {d && !running && d.gigs.length === 0 && <p className="muted">No gigs were saved by this run.</p>}
        {d && d.errors.length > 0 && (
          <><h4>Rejected or failed ({d.errors.length})</h4>
            <ul>{d.errors.map((e) => <li key={e.id}><strong>{e.stage}</strong> {e.error_code}: {e.message}</li>)}</ul></>
        )}
        {d && !running && d.gigs.length > 0 && <p className="small muted">Open a gig to see the evidence, then approve or reject it in the Review queue.</p>}
      </div>
    </div>
  );
}
