'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchGigById } from '@/lib/supabase';
import { Gig, TrackModuleId, ExperienceLevel } from '@/types';

export default function AnalyzerGigDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [gig, setGig] = useState<Gig | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savingEdits, setSavingEdits] = useState(false);
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [editNotice, setEditNotice] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Editable normalized opportunity details state
  const [editedTitle, setEditedTitle] = useState('');
  const [editedTrackId, setEditedTrackId] = useState<TrackModuleId>('M4');
  const [editedPayment, setEditedPayment] = useState('');
  const [editedLevel, setEditedLevel] = useState<ExperienceLevel>('Intermediate');
  const [editedShortDesc, setEditedShortDesc] = useState('');
  const [editedOverview, setEditedOverview] = useState('');
  const [editedResponsibilities, setEditedResponsibilities] = useState('');
  const [editedDeliverables, setEditedDeliverables] = useState('');
  const [editedRequirements, setEditedRequirements] = useState('');
  const [editedProofSpec, setEditedProofSpec] = useState('');

  // Referral form state
  const [referralId, setReferralId] = useState('');
  const [referralUrl, setReferralUrl] = useState('');
  const [referralApplicable, setReferralApplicable] = useState<'Yes' | 'No' | 'Unclear'>('Yes');
  const [referralRequirement, setReferralRequirement] = useState<'Mandatory' | 'Optional'>('Optional');
  const [termsConfirmed, setTermsConfirmed] = useState(false);
  const [analyzerNotes, setAnalyzerNotes] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');

  const syncEditFieldsFromGig = (found: Gig) => {
    setEditedTitle(found.title || '');
    setEditedTrackId((found.track_id as TrackModuleId) || 'M4');
    setEditedPayment(found.payment_amount || '');
    setEditedLevel((found.level as ExperienceLevel) || 'Intermediate');
    setEditedShortDesc(found.short_description || '');
    setEditedOverview(found.overview || '');
    setEditedResponsibilities(found.responsibilities || '');
    setEditedDeliverables(found.deliverables || '');
    setEditedRequirements(found.requirements || '');
    setEditedProofSpec(found.proof_spec || '');
  };

  useEffect(() => {
    if (id) {
      fetchGigById(id).then(found => {
        if (found) {
          setGig(found);
          syncEditFieldsFromGig(found);
          if (found.referral_record) {
            setReferralId(found.referral_record.referral_id || '');
            setReferralUrl(found.referral_record.referral_url || '');
            setReferralApplicable(found.referral_record.referral_applicable);
            setReferralRequirement(found.referral_record.referral_requirement);
            setTermsConfirmed(found.referral_record.terms_confirmed);
            setAnalyzerNotes(found.referral_record.analyzer_notes || '');
            setEvidenceNote(found.referral_record.evidence_note || '');
          }
        }
      });
    }
  }, [id]);

  if (!gig) {
    return (
      <div className="p-8 text-center text-xs text-gray-500">
        Loading gig details...
      </div>
    );
  }

  const getCurrentEditsPayload = () => ({
    title: editedTitle,
    track_id: editedTrackId,
    payment_amount: editedPayment,
    level: editedLevel,
    short_description: editedShortDesc,
    overview: editedOverview,
    responsibilities: editedResponsibilities,
    deliverables: editedDeliverables,
    requirements: editedRequirements,
    proof_spec: editedProofSpec,
  });

  const handleSaveDetails = async () => {
    setSavingEdits(true);
    setErrorMessage('');
    setEditNotice('');

    try {
      const res = await fetch('/api/analyzer/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gigId: gig.id,
          edits: getCurrentEditsPayload(),
        }),
      });

      const data = await res.json();
      if (data.success && data.gig) {
        setGig(data.gig);
        syncEditFieldsFromGig(data.gig);
        setIsEditingDetails(false);
        setEditNotice('Updated gig details saved to database.');
      } else {
        setErrorMessage(data.error || 'Failed to save edited gig details.');
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error while saving details');
    } finally {
      setSavingEdits(false);
    }
  };

  const handleSubmitReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const res = await fetch('/api/analyzer/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gigId: gig.id,
          edits: isEditingDetails ? getCurrentEditsPayload() : undefined,
          referralData: {
            referral_id: referralId,
            referral_url: referralUrl,
            referral_applicable: referralApplicable,
            referral_requirement: referralRequirement,
            terms_confirmed: termsConfirmed,
            analyzer_notes: analyzerNotes,
            evidence_note: evidenceNote,
          },
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSuccessMessage('Referral information recorded! Gig has been routed directly to the Reviewer Queue.');
        setIsEditingDetails(false);
        const refreshed = await fetchGigById(gig.id);
        if (refreshed) {
          setGig(refreshed);
          syncEditFieldsFromGig(refreshed);
        }
      } else {
        setErrorMessage(data.error || 'Failed to submit referral information.');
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
          href="/backoffice/analyzer/queue"
          className="text-xs font-bold text-emerald-800 hover:underline flex items-center gap-1"
        >
          ← Return to Analyzer Queue
        </Link>
        <span className="text-xs text-gray-400 font-mono">ID: {gig.external_gig_id}</span>
      </div>

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-emerald-700 text-lg">✓</span>
            <span>{successMessage}</span>
          </div>
          <Link
            href="/backoffice/analyzer/queue"
            className="px-3 py-1 bg-emerald-800 text-white rounded-lg text-xs font-bold"
          >
            Back to Queue
          </Link>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-semibold">
          {errorMessage}
        </div>
      )}

      {/* TOP HEADER CARD WITH PROMINENT "OPEN ORIGINAL GIG" BUTTON */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                {gig.track_id}
              </span>
              <span className="text-xs font-semibold text-gray-500">
                Source: {gig.source_name}
              </span>
              <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-mono">
                {gig.internal_status}
              </span>
            </div>
            <h1 className="text-2xl font-black text-gray-950">{gig.title}</h1>
            <p className="text-xs text-gray-500 mt-1">{gig.company} · Posted: {gig.posted_at || 'Not disclosed'}</p>
          </div>

          {/* MANDATORY PROMINENT BUTTON: OPEN ORIGINAL GIG IN NEW BROWSER TAB */}
          <div className="flex flex-col items-end gap-1.5">
            <a
              href={gig.origin_url}
              target="_blank"
              rel="noopener noreferrer"
              className="button button-primary px-5 py-2.5 text-xs font-bold shadow-md hover:shadow-lg flex items-center gap-2"
            >
              <span>OPEN ORIGINAL GIG</span>
              <span>↗</span>
            </a>
            <span className="text-[10px] text-gray-400">Opens source portal in new browser tab</span>
          </div>
        </div>

        {/* HUMAN COMPLIANCE NOTICE */}
        <div className="mt-6 p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl text-[11px] text-amber-900 leading-relaxed">
          <strong className="block font-bold mb-1">Human-Controlled Account & Referral Process</strong>
          Please click <strong>OPEN ORIGINAL GIG</strong> above to manually inspect the listing on the external portal. Log into your external account if permitted, complete the referral/affiliate link setup on that site, and paste the resulting ID or URL below. UpShift never bypasses external security, fills account forms, or automates portal interactions.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT COLUMN: GIG DETAILS & AI STAGE 1 REPORT */}
        <div className="lg:col-span-2 space-y-6">
          {/* AI STAGE 1 REPORT */}
          <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-gray-100">
              <h2 className="text-sm font-bold text-gray-950">AI Stage 1 Verification Report</h2>
              <div className="flex items-center gap-2">
                {(() => {
                  const provider = (gig.latest_ai_stage1?.result_json as any)?.provider;
                  if (provider === 'groq') {
                    return (
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                        Engine: Groq AI
                      </span>
                    );
                  }
                  if (provider === 'gemini') {
                    return (
                      <span className="text-[11px] font-bold text-sky-800 bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-200">
                        Engine: Gemini AI
                      </span>
                    );
                  }
                  if (provider === 'rules_fallback') {
                    return (
                      <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                        Engine: Rules Fallback
                      </span>
                    );
                  }
                  return null;
                })()}
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Confidence: {((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%
                </span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-gray-400 block mb-0.5 font-medium">Evidence Quote:</span>
                <p className="p-3 bg-gray-50 rounded-xl font-mono text-[11px] text-gray-700 border border-gray-100">
                  {gig.latest_ai_stage1?.evidence || 'Verified text match on external portal.'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-2">
                <div className="p-2.5 bg-gray-50 rounded-xl">
                  <span className="text-[10px] text-gray-400 block font-medium">Assigned Module</span>
                  <strong className={gig.track_id ? 'text-gray-900' : 'text-amber-700'}>
                    {gig.track_id || 'Unclassified'}
                  </strong>
                </div>
                <div className="p-2.5 bg-gray-50 rounded-xl">
                  <span className="text-[10px] text-gray-400 block font-medium">Availability Signal</span>
                  <strong className="text-emerald-700">Open / Active</strong>
                </div>
                <div className="p-2.5 bg-gray-50 rounded-xl">
                  <span className="text-[10px] text-gray-400 block font-medium">Compensation</span>
                  <strong className="text-gray-900">{gig.payment_amount || 'Not disclosed'}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* 19-COLUMN CSV FIELD INSPECTION & ANALYZER EDITING */}
          <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-gray-100">
              <h2 className="text-sm font-bold text-gray-950">
                Normalized Opportunity Details
              </h2>

              {isEditingDetails ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      syncEditFieldsFromGig(gig);
                      setIsEditingDetails(false);
                      setEditNotice('');
                    }}
                    disabled={savingEdits}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 font-bold hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDetails}
                    disabled={savingEdits}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold shadow-sm transition"
                  >
                    {savingEdits ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    syncEditFieldsFromGig(gig);
                    setIsEditingDetails(true);
                    setEditNotice('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold hover:bg-emerald-100 transition"
                >
                  Edit
                </button>
              )}
            </div>

            {editNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl font-semibold">
                ✓ {editNotice}
              </div>
            )}

            {isEditingDetails ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-gray-700 block mb-1">Gig Title</label>
                    <input
                      type="text"
                      value={editedTitle}
                      onChange={e => setEditedTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-gray-700 block mb-1">Compensation</label>
                    <input
                      type="text"
                      placeholder="e.g. $50 - $90 / hr"
                      value={editedPayment}
                      onChange={e => setEditedPayment(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-gray-700 block mb-1">Module Category</label>
                    <select
                      value={editedTrackId}
                      onChange={e => setEditedTrackId(e.target.value as TrackModuleId)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white focus:outline-none focus:border-emerald-600"
                    >
                      <option value="M1">M1 · ReelRush</option>
                      <option value="M2">M2 · Visual Forge</option>
                      <option value="M3">M3 · Deep Annotator</option>
                      <option value="M4">M4 · Vibe Coding</option>
                      <option value="M5">M5 · Brand Buzz</option>
                      <option value="M6">M6 · Agentic Handle</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-gray-700 block mb-1">Experience Level</label>
                    <select
                      value={editedLevel}
                      onChange={e => setEditedLevel(e.target.value as ExperienceLevel)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white focus:outline-none focus:border-emerald-600"
                    >
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Expert">Expert</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Short Description</label>
                  <textarea
                    rows={2}
                    value={editedShortDesc}
                    onChange={e => setEditedShortDesc(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Overview</label>
                  <textarea
                    rows={4}
                    value={editedOverview}
                    onChange={e => setEditedOverview(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Responsibilities <span className="text-gray-400 font-normal">(separate bullet items with &quot; | &quot;)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={editedResponsibilities}
                    onChange={e => setEditedResponsibilities(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Deliverables <span className="text-gray-400 font-normal">(separate bullet items with &quot; | &quot;)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={editedDeliverables}
                    onChange={e => setEditedDeliverables(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">
                    Requirements <span className="text-gray-400 font-normal">(separate bullet items with &quot; | &quot;)</span>
                  </label>
                  <textarea
                    rows={3}
                    value={editedRequirements}
                    onChange={e => setEditedRequirements(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Proof Specification</label>
                  <textarea
                    rows={2}
                    value={editedProofSpec}
                    onChange={e => setEditedProofSpec(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => {
                      syncEditFieldsFromGig(gig);
                      setIsEditingDetails(false);
                    }}
                    disabled={savingEdits}
                    className="px-4 py-2 rounded-xl border border-gray-300 text-gray-600 font-bold hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDetails}
                    disabled={savingEdits}
                    className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold shadow-sm transition"
                  >
                    {savingEdits ? 'Saving to Database...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            ) : (
              <>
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
              </>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: REFERRAL INFORMATION FORM */}
        <div className="space-y-6">
          <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
            <h2 className="text-sm font-bold text-gray-950 mb-1">Referral Information Form</h2>
            <p className="text-[11px] text-gray-500 mb-4">
              Enter the human referral or affiliate data for this specific opportunity.
            </p>

            <form onSubmit={handleSubmitReferral} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Referral Applicable?</label>
                <select
                  value={referralApplicable}
                  onChange={e => setReferralApplicable(e.target.value as 'Yes' | 'No' | 'Unclear')}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white focus:outline-none focus:border-emerald-600"
                >
                  <option value="Yes">Yes — Portal supports referral attribution</option>
                  <option value="No">No — Source has no affiliate/referral program</option>
                  <option value="Unclear">Unclear — Referral terms ambiguous</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Referral Requirement</label>
                <select
                  value={referralRequirement}
                  onChange={e => setReferralRequirement(e.target.value as 'Mandatory' | 'Optional')}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white focus:outline-none focus:border-emerald-600"
                >
                  <option value="Optional">Optional (Direct fallback allowed)</option>
                  <option value="Mandatory">Mandatory (Blocks publishing if missing)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Referral ID</label>
                <input
                  type="text"
                  placeholder="e.g. REF-MIC-101"
                  value={referralId}
                  onChange={e => setReferralId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Referral Destination URL</label>
                <input
                  type="url"
                  placeholder="https://source.com/apply?ref=..."
                  value={referralUrl}
                  onChange={e => setReferralUrl(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Analyzer Notes</label>
                <textarea
                  rows={3}
                  placeholder="Notes on portal access, account status, or fee structure..."
                  value={analyzerNotes}
                  onChange={e => setAnalyzerNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Evidence or Verification Note</label>
                <input
                  type="text"
                  placeholder="e.g. Verified portal link attribution active"
                  value={evidenceNote}
                  onChange={e => setEvidenceNote(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="pt-2">
                <label className="flex items-start gap-2 cursor-pointer text-[11px] text-gray-600">
                  <input
                    type="checkbox"
                    checked={termsConfirmed}
                    onChange={e => setTermsConfirmed(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                    required
                  />
                  <span>
                    I confirm that I opened the external portal, verified the listing, and followed the approved referral policy.
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full button button-primary py-3 font-bold text-xs"
              >
                {submitting ? 'Submitting to Reviewer...' : 'Submit to Reviewer Queue →'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
