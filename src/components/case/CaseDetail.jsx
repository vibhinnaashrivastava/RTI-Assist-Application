import React, { useState, useEffect } from 'react';
import { services } from '../../lib/service';
import FirstAppealModal from '../rti/FirstAppealModal';
import DraftPreviewModal from '../rti/DraftPreviewModal';
import { downloadDraftDocx } from '../../lib/docxDraft';
import { getCitizenStatus, LANGUAGES } from '../../lib/constants';
import { languageLabel } from '../../lib/logic';

const CaseDetail = ({ caseId, setActiveTab }) => {
  const [caseData, setCaseData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAppealModalOpen, setIsAppealModalOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [fileToUpload, setFileToUpload] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [draftLanguage, setDraftLanguage] = useState(
    () => localStorage.getItem(`rtiDraftLang:${caseId}`) || 'english',
  );

  const fetchCase = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await services.cases.get(caseId);
      setCaseData(data);
      // Restore the draft language chosen at creation time (kept in
      // extracted_facts so it follows the case across devices).
      try {
        const saved = localStorage.getItem(`rtiDraftLang:${caseId}`);
        if (!saved) {
          const facts =
            typeof data.extracted_facts === 'string'
              ? JSON.parse(data.extracted_facts || '{}')
              : data.extracted_facts || {};
          if (facts.language) setDraftLanguage(facts.language);
        }
      } catch {
        /* keep the current selection */
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (caseId) fetchCase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId]);

  // Keep the language picker in sync when the citizen switches cases.
  useEffect(() => {
    if (!caseId) return;
    const saved = localStorage.getItem(`rtiDraftLang:${caseId}`);
    setDraftLanguage(saved || 'english');
  }, [caseId]);

  if (loading) return <div className="p-8 text-center text-gray-500">Loading Case...</div>;
  if (error) return <div className="p-8 text-center text-red-500">Error: {error}</div>;
  if (!caseData) return null;

  const handleConfirmFacts = async () => {
    try {
      await services.cases.update(caseId, { facts_confirmed: 'true' });
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error confirming facts');
    }
  };

  const handleConfirmAction = async (action) => {
    try {
      await services.cases.confirmAction(caseId, action);
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error confirming action');
    }
  };

  const handleResolveAuthority = async () => {
    try {
      await services.cases.resolveAuthority(caseId);
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error resolving authority');
    }
  };

  const handleGenerateDocument = async () => {
    setIsGenerating(true);
    try {
      localStorage.setItem(`rtiDraftLang:${caseId}`, draftLanguage);
      const doc = await services.cases.generateDocument(caseId, draftLanguage);
      setPreviewDoc(doc);
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error generating document');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleFileCase = async () => {
    try {
      await services.cases.file(caseId, {
        filing_date: new Date().toISOString().split('T')[0],
        filing_method: 'ONLINE',
      });
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error filing case');
    }
  };

  const handleUploadResponse = async () => {
    if (!fileToUpload) return alert('Please select a file');
    setIsUploading(true);
    try {
      await services.cases.uploadResponse(caseId, fileToUpload);
      setFileToUpload(null);
      fetchCase();
    } catch (err) {
      alert(err.message || 'Error uploading response');
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmAppeal = async () => {
    await services.cases.confirmAppeal(caseId);
    await fetchCase();
  };

  let facts = null;
  if (caseData.extracted_facts) {
    try {
      facts = JSON.parse(caseData.extracted_facts);
    } catch {
      facts = null;
    }
  }

  return (
    <div className="w-full max-w-4xl mx-auto p-4 md:p-8 animate-fade-in space-y-6">
      <button onClick={() => setActiveTab('tracker')} className="text-rti-blue font-semibold mb-4">
        ← Back to Tracker
      </button>

      {/* HEADER */}
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-start md:items-center">
        <div>
          <h2 className="text-2xl font-black text-gray-900">{caseData.title || 'Case Detail'}</h2>
          <div className="text-gray-500 mt-1">
            Status:{' '}
            <span className="font-bold text-gray-800">{getCitizenStatus(caseData.status)}</span>
          </div>
        </div>
        <div className="text-sm text-gray-400 mt-4 md:mt-0">
          Created: {new Date(caseData.created_at).toLocaleDateString()}
        </div>
      </div>

      {/* PROBLEM */}
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
        <h3 className="text-lg font-bold text-gray-900 mb-2">Your Problem</h3>
        <p className="text-gray-700 whitespace-pre-wrap">{caseData.problem_description}</p>
      </div>

      {/* FACTS */}
      {caseData.case_objective && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Here's what we understood</h3>
          <div className="space-y-3 mb-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 py-2 border-b border-gray-100">
              <div className="text-gray-500 text-sm font-medium">Your goal</div>
              <div className="md:col-span-2 text-gray-800 font-medium">{caseData.case_objective}</div>
            </div>
            {facts &&
              Object.entries(facts)
                .filter(
                  ([key]) =>
                    !['language', 'keywords', 'has_dates', 'has_state', 'ai'].includes(key),
                )
                .map(([key, val]) => (
                  <div
                    key={key}
                    className="grid grid-cols-1 md:grid-cols-3 gap-2 py-2 border-b border-gray-100"
                  >
                    <div className="text-gray-500 text-sm font-medium capitalize">
                      {key.replace(/_/g, ' ')}
                    </div>
                    <div className="md:col-span-2 text-gray-800 font-medium">
                      {Array.isArray(val) ? val.join(', ') : String(val)}
                    </div>
                  </div>
                ))}
          </div>

          {facts?.ai && (
            <div className="mb-5 rounded-lg border border-blue-200 bg-blue-50 p-4">
              <div className="text-xs font-black uppercase tracking-wide text-rti-blue mb-2">
                ✨ AI assessment
              </div>
              {facts.ai.department && (
                <p className="text-sm text-gray-800">
                  Suggested department:{' '}
                  <span className="font-bold">{facts.ai.department}</span>
                </p>
              )}
              {typeof facts.ai.confidence === 'number' && (
                <p className="text-sm text-gray-700 mt-1">
                  Confidence: <span className="font-bold">{Math.round(facts.ai.confidence * 100)}%</span>
                </p>
              )}
              {facts.ai.reasoning && (
                <p className="text-sm text-gray-700 mt-2">{facts.ai.reasoning}</p>
              )}
              <p className="text-[11px] text-gray-500 mt-2">
                {facts.ai.provider ? `Powered by ${facts.ai.provider}` : 'AI assisted'}
                {facts.ai.model ? ` · ${facts.ai.model}` : ''}. AI output is guidance, not legal
                advice.
              </p>
            </div>
          )}

          {caseData.facts_confirmed !== 'true' ? (
            <button
              onClick={handleConfirmFacts}
              className="px-4 py-2 bg-green-600 text-white font-bold rounded-lg hover:bg-green-700 transition"
            >
              Confirm Understanding
            </button>
          ) : (
            <div className="text-sm font-bold text-green-600">✓ Facts Confirmed</div>
          )}
        </div>
      )}

      {/* CLARIFICATION */}
      {caseData.recommended_action === 'NEEDS_CLARIFICATION' && (
        <div className="bg-yellow-50 p-6 rounded-xl shadow-sm border border-yellow-200">
          <h3 className="text-lg font-bold text-yellow-900 mb-2">
            Before we continue, we need a little more information.
          </h3>
          <p className="text-yellow-800 mb-4">
            Please create a new application with a more detailed description.
          </p>
          <button
            onClick={() => setActiveTab('home')}
            className="px-4 py-2 bg-yellow-600 text-white font-bold rounded-lg hover:bg-yellow-700 transition"
          >
            Provide More Information
          </button>
        </div>
      )}

      {/* ACTION RECOMMENDATION */}
      {caseData.recommended_action && caseData.recommended_action !== 'NEEDS_CLARIFICATION' && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Based on what you told us</h3>
          <div className="mb-4">
            <div className="text-sm text-gray-500 mb-1">Recommended next step:</div>
            <div className="text-xl font-bold text-rti-blue">
              {caseData.recommended_action.replace(/_/g, ' ')}
            </div>
          </div>
          {caseData.status === 'ACTION_RECOMMENDED' && (
            <div className="flex gap-4">
              <button
                onClick={() => handleConfirmAction(caseData.recommended_action)}
                className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition"
              >
                Confirm Action
              </button>
            </div>
          )}
          {[
            'ACTION_CONFIRMED',
            'AUTHORITY_RESOLVED',
            'READY_TO_FILE',
            'FILED',
            'RESPONSE_RECEIVED',
            'ANALYSIS_READY',
            'APPEAL_RECOMMENDED',
            'CLOSED',
          ].includes(caseData.status) && (
            <div className="text-sm font-bold text-green-600 mt-2">✓ Action Confirmed</div>
          )}
        </div>
      )}

      {/* AUTHORITY RESOLUTION */}
      {caseData.status === 'ACTION_CONFIRMED' && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 text-center">
          <h3 className="text-lg font-bold text-gray-900 mb-4">
            Next, we need to find the correct authority.
          </h3>
          <button
            onClick={handleResolveAuthority}
            className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition"
          >
            Identify Receiving Authority
          </button>
        </div>
      )}

      {/* RECEIVING AUTHORITY */}
      {(caseData.authority_id ||
        [
          'AUTHORITY_RESOLVED',
          'READY_TO_FILE',
          'FILED',
          'AWAITING_RESPONSE',
          'RESPONSE_RECEIVED',
          'ANALYSIS_READY',
          'APPEAL_RECOMMENDED',
          'APPEAL_CONFIRMED',
          'APPEAL_FILED',
          'CLOSED',
        ].includes(caseData.status)) && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Where your request should go</h3>
          {caseData.authority_id ? (
            <div className="text-sm font-bold text-green-600 mb-2">✓ Verified Authority</div>
          ) : (
            <div className="text-sm font-bold text-rti-blue mb-2">✓ Department matched</div>
          )}
          <div className="text-sm text-gray-600">
            {caseData.department || 'Public Information Officer (Concerned Department)'}
          </div>
          {caseData.ministry && (
            <div className="text-xs text-gray-500 mt-1">{caseData.ministry}</div>
          )}

          {caseData.status === 'AUTHORITY_RESOLVED' && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <label
                htmlFor="draftLanguage"
                className="block text-xs font-bold text-gray-500 mb-1"
              >
                Draft language / ड्राफ्ट की भाषा
              </label>
              <select
                id="draftLanguage"
                value={draftLanguage}
                onChange={(e) => {
                  setDraftLanguage(e.target.value);
                  localStorage.setItem(`rtiDraftLang:${caseId}`, e.target.value);
                }}
                className="w-full px-3 py-2 mb-3 border border-gray-200 rounded-lg text-sm bg-white font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-rti-blue"
              >
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <button
                onClick={handleGenerateDocument}
                disabled={isGenerating}
                className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition disabled:opacity-60"
              >
                {isGenerating ? 'Preparing...' : 'Prepare Document'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* AUTHORITY REVIEW REQUIRED */}
      {caseData.status === 'AUTHORITY_REVIEW_REQUIRED' && (
        <div className="bg-yellow-50 p-6 rounded-xl shadow-sm border border-yellow-200">
          <h3 className="text-lg font-bold text-yellow-900 mb-2">
            This authority needs verification before we can safely prepare your document.
          </h3>
          <p className="text-yellow-800">Our system found multiple or low-confidence matches.</p>
        </div>
      )}

      {/* DOCUMENT */}
      {caseData.documents && caseData.documents.length > 0 && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Your Documents</h3>
          {caseData.documents.map((doc) => (
            <div
              key={doc.id}
              className="flex justify-between items-center border-b border-gray-100 py-3 last:border-0"
            >
              <div>
                <div className="font-bold text-gray-800">
                  {doc.document_type} (Version {doc.version || 1})
                </div>
                <div className="text-xs text-gray-500">
                  Created: {doc.created_at ? new Date(doc.created_at).toLocaleString() : '—'}
                  {doc.language ? ` • ${languageLabel(doc.language)}` : ''}
                </div>
              </div>
              <div className="flex gap-2">
                {doc.content ? (
                  <>
                    <button
                      onClick={() => setPreviewDoc(doc)}
                      className="px-3 py-1 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200"
                    >
                      📄 Open
                    </button>
                    <button
                      onClick={() =>
                        downloadDraftDocx(
                          `${doc.document_type || 'RTI'}-${doc.language || 'english'}-${caseId.slice(0, 8)}.docx`,
                          doc.content,
                        )
                      }
                      className="px-3 py-1 bg-rti-blue text-white rounded-lg text-sm font-bold hover:bg-blue-700"
                    >
                      ⬇ Word
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-gray-400">No preview</span>
                )}
              </div>
            </div>
          ))}

          {caseData.status === 'READY_TO_FILE' && (
            <div className="mt-6 pt-6 border-t border-gray-100">
              <h4 className="font-bold text-gray-900 mb-2">File Your Request</h4>
              <p className="text-sm text-gray-600 mb-4">
                Once you have filed this document online or via post, let us know.
              </p>
              <button
                onClick={handleFileCase}
                className="px-4 py-2 bg-green-600 text-white font-bold rounded-lg hover:bg-green-700 transition"
              >
                Mark as Filed
              </button>
            </div>
          )}
        </div>
      )}

      {/* FILING & TIMELINE */}
      {['FILED', 'RESPONSE_RECEIVED', 'ANALYSIS_READY', 'APPEAL_RECOMMENDED'].includes(
        caseData.status,
      ) && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Timeline</h3>
          {caseData.filing_date && (
            <div className="text-sm text-gray-800 mb-1">
              Filed on: <span className="font-bold">{caseData.filing_date}</span>
            </div>
          )}
          {caseData.next_deadline && (
            <div className="text-sm text-gray-800 mb-4">
              Expected Response: <span className="font-bold">{caseData.next_deadline}</span>
              {caseData.overdue ? (
                <span className="text-red-500 ml-2 font-bold">
                  ({Math.abs(caseData.remaining_days)} days overdue)
                </span>
              ) : (
                <span className="text-orange-500 ml-2 font-bold">
                  ({caseData.remaining_days} days remaining)
                </span>
              )}
            </div>
          )}

          {caseData.status === 'FILED' && (
            <div className="mt-6 pt-6 border-t border-gray-100">
              <h4 className="font-bold text-gray-900 mb-2">Have you received a response?</h4>
              <p className="text-sm text-gray-600 mb-4">
                Upload the government response (PDF/image) to analyze it.
              </p>
              <div className="flex items-center gap-4">
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => setFileToUpload(e.target.files[0])}
                  className="text-sm"
                />
                <button
                  onClick={handleUploadResponse}
                  disabled={isUploading}
                  className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition"
                >
                  {isUploading ? 'Uploading...' : 'Upload & Analyze'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* RESPONSE ANALYSIS */}
      {caseData.response_analyses && caseData.response_analyses.length > 0 && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Response Analysis</h3>
          {caseData.response_analyses.map((analysis) => (
            <div key={analysis.id} className="space-y-6">
              <div className="bg-gray-50 p-4 rounded-lg">
                <div className="font-bold text-gray-800 mb-2">Summary</div>
                <div className="text-sm text-gray-700">
                  Answered: {(analysis.answered || []).length}
                </div>
                <div className="text-sm text-gray-700">
                  Not Answered: {(analysis.not_answered || []).length}
                </div>
              </div>

              {analysis.request_mapping && analysis.request_mapping.length > 0 && (
                <div className="space-y-4 mt-4">
                  <h4 className="font-bold text-gray-800">Request Mapping</h4>
                  {analysis.request_mapping.map((mapping, idx) => (
                    <div key={idx} className="border border-gray-200 rounded-lg p-4">
                      <div className="text-sm font-bold text-gray-900 mb-2">
                        Your request #{idx + 1}
                      </div>
                      <p className="text-sm text-gray-700 mb-2 bg-gray-50 p-2 rounded">
                        {mapping.request_text}
                      </p>

                      <div
                        className={`text-xs font-bold px-2 py-1 inline-block rounded mb-2 ${
                          mapping.status === 'Answered'
                            ? 'bg-green-100 text-green-800'
                            : mapping.status === 'Partially answered'
                            ? 'bg-yellow-100 text-yellow-800'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        Status: {mapping.status}
                      </div>

                      {mapping.evidence_excerpt && (
                        <div className="text-sm text-gray-600 bg-blue-50 p-2 rounded mt-2">
                          <span className="font-bold text-rti-blue">
                            Evidence (Page {mapping.page_number || 'Unknown'}):
                          </span>{' '}
                          {mapping.evidence_excerpt}
                          {mapping.is_ocr_derived && (
                            <span className="ml-2 text-xs text-orange-500 font-bold">
                              (OCR Derived)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-6 border-t border-gray-100 pt-6">
                <h4 className="font-bold text-gray-800 mb-2">Recommended Next Step</h4>
                <div className="text-lg font-bold text-rti-blue mb-2">
                  {(analysis.recommended_action || '').replace(/_/g, ' ')}
                </div>
                {analysis.recommended_action === 'FIRST_APPEAL' &&
                  caseData.status === 'ANALYSIS_READY' && (
                    <button
                      onClick={() => setIsAppealModalOpen(true)}
                      className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition"
                    >
                      Start First Appeal
                    </button>
                  )}
              </div>
            </div>
          ))}
        </div>
      )}

      <FirstAppealModal
        isOpen={isAppealModalOpen}
        onClose={() => setIsAppealModalOpen(false)}
        onConfirm={handleConfirmAppeal}
      />

      <DraftPreviewModal
        doc={previewDoc}
        caseId={caseId}
        context={{
          description: caseData.problem_description,
          state: caseData.state,
          department: caseData.department,
          ministry: caseData.ministry,
        }}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
};

export default CaseDetail;
