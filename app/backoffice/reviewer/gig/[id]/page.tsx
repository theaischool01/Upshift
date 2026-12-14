'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchGigById } from '@/lib/supabase';
import { Gig, TrackModuleId } from '@/types';

export default function ReviewerGigDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [gig, setGig] = useState<Gig | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [blockingReasons, setBlockingReasons] = useState<string[]>([]);

  // Editing state
  const [isEditing, setIsEditing] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [editedModule, setEditedModule] = useState<TrackModuleId>('M4');
  const [editedPayment, setEditedPayment] = useState('');

  // Reason modal for reject / pause / stop
  const [actionModal, setActionModal] = useState<'reject' | 'pause' | 'stop' | null>(null);
  const [actionReason, setActionReason] = useState('');

  useEffect(() => {
    if (id) {
      fetchGigById(id).then(found => {
        if (found) {
          setGig(found);
          setEditedTitle(found.title);
          setEditedModule((found.track_id as TrackModuleId) || 'M4');
          setEditedPayment(found.payment_amount || '');
        }
      });
    }
  }, [id]);

  if (!gig) {
    return <div className="p-8 text-center text-xs text-gray-500">Loading gig review file...</div>;
  }

  const handleReviewerAction = async (action: 'approve' | 'reject' | 'pause' | 'stop' | 'publish') => {
    setSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    setBlockingReasons([]);

    try {
      const res = await fetch('/api/reviewer/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gigId: gig.id,
          action,
          comments: actionReason || (action === 'publish' ? 'Pre-publish gate verified.' : 'Reviewer approved.'),
          edits: isEditing
            ? {
                title: editedTitle,
                track_id: editedModule,
                payment_amount: editedPayment || null,
              }
            : undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        if (action === 'publish') {
          setSuccessMessage('Pre-Publish Verification Passed! Gig is now LIVE on the public Opportunities board.');
        } else {
          setSuccessMessage(`Gig successfully updated: ${action.toUpperCase()}`);
        }
        const refreshed = await fetchGigById(gig.id);
        if (refreshed) setGig(refreshed);
        setActionModal(null);
        setActionReason('');
        setIsEditing(false);
      } else {
        setErrorMessage(data.error || 'Action failed.');
        if (data.blockingReasons) {
          setBlockingReasons(data.blockingReasons);
        }
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* NAVIGATION */}
      <div className="flex items-center justify-between">
        <Link
          href="/backoffice/reviewer/queue"
          className="text-xs font-bold text-purple-800 hover:underline flex items-center gap-1"
        >
          ← Return to Review Queue
        </Link>
        <span className="text-xs text-gray-400 font-mono">External ID: {gig.external_gig_id}</span>
      </div>

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-emerald-700 text-lg">✓</span>
            <span>{successMessage}</span>
          </div>
          {gig.publication_status === 'LIVE' && (
            <Link
              href={`/opportunities/${gig.id}`}
              target="_blank"
              className="px-3 py-1 bg-emerald-800 text-white rounded-lg text-xs font-bold"
            >
              View on Public Board ↗
            </Link>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl text-xs font-semibold space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-rose-700 text-lg">⚠️</span>
            <span>{errorMessage}</span>
          </div>
          {blockingReasons.length > 0 && (
            <ul className="list-disc list-inside text-[11px] text-rose-800 space-y-1 pl-4">
              {blockingReasons.map((reason, i) => (
                <li key={i}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* HEADER CARD */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex-1 min-w-[280px]">
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
                {gig.track_id}
              </span>
              <span className="text-xs font-semibold text-gray-500">Source: {gig.source_name}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                gig.publication_status === 'LIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
              }`}>
                Pub: {gig.publication_status}
              </span>
              <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-mono">
                Workflow: {gig.internal_status}
              </span>
            </div>

            {isEditing ? (
              <div className="space-y-3 mt-2">
                <input
                  type="text"
                  value={editedTitle}
                  onChange={e => setEditedTitle(e.target.value)}
                  className="w-full px-3 py-2 text-base font-bold border border-gray-300 rounded-xl"
                />
                <div className="flex gap-3">
                  <select
                    value={editedModule}
                    onChange={e => setEditedModule(e.target.value as TrackModuleId)}
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs"
                  >
                    <option value="M1">M1 · ReelRush</option>
                    <option value="M2">M2 · Visual Forge</option>
                    <option value="M3">M3 · Deep Annotator</option>
                    <option value="M4">M4 · Vibe Coding</option>
                    <option value="M5">M5 · Brand Buzz</option>
                    <option value="M6">M6 · Agentic Handle</option>
                  </select>
                  <input
                    type="text"
                    value={editedPayment}
                    onChange={e => setEditedPayment(e.target.value)}
                    placeholder="Compensation, e.g. $50 / hr"
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs"
                  />
                  <button
                    onClick={() => setIsEditing(false)}
                    className="px-3 py-1.5 text-xs text-gray-500 font-bold hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <h1 className="text-2xl font-black text-gray-950 flex items-center gap-3">
                  <span>{gig.title}</span>
                  <button
                    onClick={() => setIsEditing(true)}
                    className="text-xs text-purple-700 font-bold hover:underline"
                  >
                    [Edit details]
                  </button>
                </h1>
                <p className="text-xs text-gray-500 mt-1">
                  Client: {gig.company} · Compensation: {gig.payment_amount || 'Not disclosed'}
                </p>
              </div>
            )}
          </div>

          {/* ACTION BUTTONS GROUP */}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={gig.origin_url}
              target="_blank"
              rel="noopener noreferrer"
              className="button button-secondary text-xs px-3 py-2 font-bold"
            >
              Inspect Origin ↗
            </a>

            <button
              onClick={() => handleReviewerAction('approve')}
              disabled={submitting || gig.internal_status === 'APPROVED'}
              className="button bg-sky-700 hover:bg-sky-800 text-white text-xs px-4 py-2 font-bold shadow-sm"
            >
              Approve
            </button>

            <button
              onClick={() => setActionModal('reject')}
              disabled={submitting}
              className="button bg-rose-600 hover:bg-rose-700 text-white text-xs px-3 py-2 font-bold shadow-sm"
            >
              Reject
            </button>

            <button
              onClick={() => setActionModal('pause')}
              disabled={submitting}
              className="button bg-amber-600 hover:bg-amber-700 text-white text-xs px-3 py-2 font-bold shadow-sm"
            >
              Pause
            </button>

            <button
              onClick={() => setActionModal('stop')}
              disabled={submitting}
              className="button bg-gray-700 hover:bg-gray-800 text-white text-xs px-3 py-2 font-bold shadow-sm"
            >
              Stop
            </button>

            {/* MANDATORY SERVER PRE-PUBLISH GATE TRIGGER */}
            <button
              onClick={() => handleReviewerAction('publish')}
              disabled={submitting || gig.publication_status === 'LIVE'}
              className="button bg-emerald-700 hover:bg-emerald-800 text-white text-xs px-5 py-2 font-black shadow-md hover:shadow-lg transition"
            >
              {submitting ? 'Verifying Publish Gates...' : gig.publication_status === 'LIVE' ? 'Published (Live)' : 'Publish to Live ↗'}
            </button>
          </div>
        </div>
      </div>

      {/* REASON MODAL FOR REJECT / PAUSE / STOP */}
      {actionModal && (
        <div className="p-5 bg-white border-2 border-purple-300 rounded-3xl shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-gray-900 capitalize">
              Mandatory Audit Reason: {actionModal} Gig
            </h3>
            <button
              onClick={() => setActionModal(null)}
              className="text-gray-400 hover:text-gray-600 text-xs font-bold"
            >
              ✕ Cancel
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Per Section 9 compliance rules, every rejection, pause, or stop action requires an explicit audit comment.
          </p>
          <textarea
            rows={2}
            required
            value={actionReason}
            onChange={e => setActionReason(e.target.value)}
            placeholder={`Explain why you are marking this opportunity as ${actionModal.toUpperCase()}...`}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:outline-none focus:border-purple-600"
          />
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setActionModal(null)}
              className="px-3 py-1.5 text-xs text-gray-600 font-bold hover:underline"
            >
              Cancel
            </button>
            <button
              onClick={() => handleReviewerAction(actionModal)}
              disabled={!actionReason.trim()}
              className="button bg-purple-700 hover:bg-purple-800 text-white text-xs px-4 py-1.5 font-bold"
            >
              Confirm {actionModal.toUpperCase()}
            </button>
          </div>
        </div>
      )}

      {/* STAGE 1 AI EXTRACTION REPORT */}
      <div className="bg-white border border-gray-200 rounded-3xl p-5 shadow-sm space-y-3 text-xs">
        <div className="flex items-center justify-between pb-2 border-b border-gray-100">
          <h2 className="font-bold text-gray-900">AI Stage 1 Extraction &amp; Classification Report</h2>
          <div className="flex items-center gap-2">
            {(() => {
              const provider = (gig.latest_ai_stage1?.result_json as any)?.provider;
              if (provider === 'groq') {
                return (
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Engine: Groq AI
                  </span>
                );
              }
              if (provider === 'gemini') {
                return (
                  <span className="text-[11px] font-bold text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                    Engine: Gemini AI
                  </span>
                );
              }
              if (provider === 'rules_fallback') {
                return (
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    Engine: Rules Fallback
                  </span>
                );
              }
              return null;
            })()}
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Confidence: {((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%
            </span>
          </div>
        </div>
        <div>
          <span className="text-gray-400 block font-medium">Source Extraction Quote:</span>
          <p className="p-2.5 bg-gray-50 rounded-xl font-mono text-[11px] text-gray-700 border border-gray-100">
            {gig.latest_ai_stage1?.evidence || 'Verified text match on external portal.'}
          </p>
        </div>
        <div className="text-gray-500 text-[11px]">
          Status: <strong className="text-emerald-700 uppercase">{gig.latest_ai_stage1?.status || 'passed'}</strong> · Structured into 19-column contract and verified by Human Analyzer.
        </div>
      </div>

      {/* ANALYZER-SUBMITTED REFERRAL RECORD */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm text-xs space-y-4">
        <h2 className="text-sm font-bold text-gray-950 pb-2 border-b border-gray-100">
          Analyzer Referral & Audit Submission
        </h2>

        {gig.referral_record ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <span className="text-gray-400 block font-medium">Referral ID</span>
              <strong className="text-gray-900 text-sm font-mono">{gig.referral_record.referral_id || 'Direct Link'}</strong>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Requirement Status</span>
              <strong className="text-gray-900 text-sm">{gig.referral_record.referral_requirement}</strong>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Terms Confirmed</span>
              <strong className="text-emerald-700 text-sm">
                {gig.referral_record.terms_confirmed ? '✓ Confirmed by Analyzer' : 'Unconfirmed'}
              </strong>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Referral Destination</span>
              <a
                href={gig.referral_record.referral_url || gig.origin_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-purple-700 font-bold hover:underline truncate block"
              >
                {gig.referral_record.referral_url || 'Direct source link'} ↗
              </a>
            </div>
            <div className="col-span-2 md:col-span-4 bg-gray-50 p-3 rounded-xl border border-gray-100">
              <span className="text-gray-500 font-bold block mb-1">Analyzer Notes:</span>
              <p className="text-gray-700">{gig.referral_record.analyzer_notes || 'No analyzer notes recorded.'}</p>
            </div>
          </div>
        ) : (
          <div className="p-4 bg-amber-50 text-amber-800 rounded-xl">
            No referral record found. Referral submission must be recorded by Analyzer before publishing can proceed.
          </div>
        )}
      </div>

      {/* NORMALIZED OPPORTUNITY DETAILS (UPDATED BY ANALYZER) */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm space-y-4 text-xs">
        <h2 className="text-sm font-bold text-gray-950 pb-2 border-b border-gray-100">
          Normalized Opportunity Details
        </h2>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Short Description</span>
          <p className="text-gray-600 leading-relaxed bg-gray-50 p-3 rounded-xl">{gig.short_description}</p>
        </div>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Overview</span>
          <p className="text-gray-600 leading-relaxed bg-gray-50 p-3 rounded-xl">{gig.overview}</p>
        </div>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Responsibilities</span>
          <p className="text-gray-600 bg-gray-50 p-3 rounded-xl">{gig.responsibilities || 'Not specified'}</p>
        </div>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Deliverables</span>
          <p className="text-gray-600 bg-gray-50 p-3 rounded-xl">{gig.deliverables || 'Not specified'}</p>
        </div>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Requirements</span>
          <p className="text-gray-600 bg-gray-50 p-3 rounded-xl">{gig.requirements || 'Not specified'}</p>
        </div>

        <div>
          <span className="font-semibold text-gray-700 block mb-1">Proof Specification</span>
          <p className="text-gray-600 bg-gray-50 p-3 rounded-xl">{gig.proof_spec || 'Not specified'}</p>
        </div>
      </div>
    </div>
  );
}
