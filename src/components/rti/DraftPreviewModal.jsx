import React from 'react';
import { downloadDraftDocx } from '../../lib/docxDraft';
import { languageLabel } from '../../lib/logic';

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const DraftPreviewModal = ({ doc, caseId, onClose }) => {
  if (!doc) return null;

  const title = `${doc.document_type || 'RTI'} Draft`;
  const fileName = `${doc.document_type || 'RTI'}-${doc.language || 'english'}-${(
    caseId || ''
  ).slice(0, 8)}.docx`;

  const handleDownload = () => {
    downloadDraftDocx(fileName, doc.content || '');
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
        doc.content || '',
      )}</body></html>`,
    );
    win.document.close();
    win.focus();
    win.print();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(doc.content || '');
      alert('Draft copied to clipboard.');
    } catch {
      alert('Copy failed. Please select the text manually.');
    }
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
              {languageLabel(doc.language)} • Fully editable MS Word document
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
              {doc.content || 'No content available.'}
            </pre>
          </div>
        </div>

        <div className="p-4 md:p-5 border-t border-gray-100 flex flex-wrap gap-3 justify-end">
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
