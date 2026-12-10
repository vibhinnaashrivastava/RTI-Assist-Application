import React, { useEffect, useState } from 'react';
import { downloadDraftDocx } from '../../lib/docxDraft';
import { languageLabel } from '../../lib/logic';
import ai from '../../lib/ai';

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const DraftPreviewModal = ({ doc, caseId, context, onClose }) => {
  const [content, setContent] = useState(doc?.content || '');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiInfo, setAiInfo] = useState(null);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    setContent(doc?.content || '');
    setAiInfo(null);
    setAiError('');
    setAiBusy(false);
  }, [doc?.id, doc?.content]);

  if (!doc) return null;

  const originalContent = doc.content || '';
  const title = `${doc.document_type || 'RTI'} Draft`;
  const fileName = `${doc.document_type || 'RTI'}-${doc.language || 'english'}${
    aiInfo ? '-ai' : ''
  }-${(caseId || '').slice(0, 8)}.docx`;

  const handleDownload = () => {
    downloadDraftDocx(fileName, content);
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      alert('Please allow pop-ups to print or save this draft as PDF.');
      return;
    }
    win.document.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(
        title,
      )}</title><style>@page{size:A4;margin:2cm}body{font-family:'Times New Roman',serif;font-size:12pt;line-height:1.6;white-space:pre-wrap;color:#111}</style></head><body>${escapeHtml(
        content,
      )}</body></html>`,
    );
    win.document.close();
    win.focus();
    win.print();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      alert('Draft copied to clipboard.');
    } catch {
      alert('Copy failed. Please select the text manually.');
    }
  };

  const handleAiImprove = async () => {
    if (!doc) return;
    setAiBusy(true);
    setAiError('');

    const result = await ai.improveDraft({
      description: context?.description || '',
      state: context?.state || '',
      language: doc.language || 'english',
      department: context?.department || '',
      ministry: context?.ministry || '',
      template_draft: content || originalContent,
      case_id: caseId,
    });

    if (result?.draft) {
      setContent(result.draft);
      setAiInfo(result);
    } else {
      setAiError(
        ai.lastError() ||
          'AI is unavailable right now. Your template draft is unchanged — you can still download it.',
      );
    }
    setAiBusy(false);
  };

  const handleRestoreTemplate = () => {
    setContent(originalContent);
    setAiInfo(null);
    setAiError('');
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-black text-gray-900">📄 {title}</h3>
            <p className="text-xs text-gray-500 mt-1">
              {languageLabel(doc.language)} •{' '}
              {aiInfo ? (
                <span className="font-bold text-rti-blue">
                  ✨ AI-enhanced
                  {aiInfo.provider ? ` · ${aiInfo.provider}` : ''}
                  {aiInfo.model ? ` · ${aiInfo.model}` : ''}
                </span>
              ) : (
                'Fully editable MS Word document'
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-700 text-2xl leading-none"
            aria-label="Close draft preview"
          >
            ×
          </button>
        </div>

        <div className="p-4 md:p-6 overflow-y-auto bg-gray-50">
          <div className="bg-white border border-gray-200 rounded-lg shadow-sm p-6 md:p-8">
            <pre className="whitespace-pre-wrap break-words font-serif text-[13px] md:text-sm leading-7 text-gray-800">
              {content || 'No content available.'}
            </pre>
          </div>

          {aiInfo && (
            <p className="text-[11px] text-gray-500 mt-3">
              This AI version lives only in this preview. Download the Word file (or print/save as
              PDF) to keep it. Always review AI text before filing.
            </p>
          )}
          {aiError && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              {aiError}
            </div>
          )}
        </div>

        <div className="p-4 md:p-5 border-t border-gray-100 flex flex-wrap gap-3 justify-end">
          {ai.enabled && (
            <button
              onClick={handleAiImprove}
              disabled={aiBusy}
              className="px-4 py-2 bg-blue-50 text-rti-blue font-bold rounded-lg border border-blue-200 hover:bg-blue-100 transition disabled:opacity-60"
            >
              {aiBusy ? '✨ Improving…' : aiInfo ? '✨ Improve again' : '✨ Improve with AI'}
            </button>
          )}
          {aiInfo && (
            <button
              onClick={handleRestoreTemplate}
              className="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-lg hover:bg-gray-200 transition"
            >
              ↩ Use template
            </button>
          )}
          <button
            onClick={handleCopy}
            className="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-lg hover:bg-gray-200 transition"
          >
            Copy text
          </button>
          <button
            onClick={handlePrint}
            className="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-lg hover:bg-gray-200 transition"
          >
            Print / Save as PDF
          </button>
          <button
            onClick={handleDownload}
            className="px-4 py-2 bg-rti-blue text-white font-bold rounded-lg hover:bg-blue-700 transition"
          >
            ⬇ Download Word (.docx)
          </button>
        </div>
      </div>
    </div>
  );
};

export default DraftPreviewModal;
