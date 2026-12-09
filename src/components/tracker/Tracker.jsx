import React, { useState, useEffect } from 'react';
import FirstAppealModal from '../rti/FirstAppealModal';
import { useAuth } from '../../context/AuthContext';
import { services } from '../../lib/service';
import { getFrontendStatus, getStatusColor } from '../../lib/constants';

const Tracker = ({ setActiveTab, setSelectedCaseId }) => {
  const { user } = useAuth();
  const [rtis, setRtis] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [isAppealModalOpen, setIsAppealModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (user) loadCases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const loadCases = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await services.cases.list();
      const list = Array.isArray(data) ? data : data.cases || [];
      const formatted = list.map((c) => ({
        id: c.id,
        date: c.filing_date || c.created_at,
        department: c.title || (c.problem_description || '').slice(0, 50) + '…',
        description: c.problem_description,
        status: getFrontendStatus(c.status),
        backend_status: c.status,
        next_deadline: c.next_deadline,
        remaining_days: c.remaining_days,
        overdue: c.overdue,
      }));
      setRtis(formatted);
    } catch (e) {
      setError(e.message || 'Failed to load cases');
    } finally {
      setIsLoading(false);
    }
  };

  const deleteRTI = async (id) => {
    if (!window.confirm('Delete this RTI case? This cannot be undone.')) return;
    try {
      if (services.cases.remove) {
        await services.cases.remove(id);
      } else {
        await services.cases.update(id, { status: 'CLOSED' });
      }
      setRtis((prev) => prev.filter((r) => r.id !== id));
    } catch (e) {
      alert(e.message || 'Could not delete the case.');
    }
  };

  const filteredRTIs = rtis.filter((rti) => {
    const matchesFilter = filter === 'all' || rti.status === filter;
    const q = search.toLowerCase();
    const matchesSearch =
      search === '' ||
      (rti.department && rti.department.toLowerCase().includes(q)) ||
      (rti.description && rti.description.toLowerCase().includes(q));
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="w-full max-w-5xl mx-auto p-4 md:p-8 animate-fade-in">
      {!user ? (
        <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center flex flex-col items-center justify-center">
          <div className="text-4xl mb-4">🔒</div>
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Authentication Required</h2>
          <p className="text-gray-600 mb-6">
            Please log in to manage your RTI applications and track deadlines.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-8">
            <h2 className="text-3xl font-black text-gray-900 mb-2">📋 My RTI Applications</h2>
            <p className="text-gray-600">
              Track all your filed RTIs. Search, filter, and manage deadlines.
            </p>
          </div>

          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl">
              <strong>❌ Error:</strong> {error}
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 text-center">
              <div className="text-2xl font-bold text-gray-800">{rtis.length}</div>
              <div className="text-xs font-semibold text-gray-500 uppercase mt-1">Total RTIs</div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 text-center">
              <div className="text-2xl font-bold text-yellow-600">
                {rtis.filter((r) => r.status === 'pending' || r.status === 'filed').length}
              </div>
              <div className="text-xs font-semibold text-gray-500 uppercase mt-1">Active / Pending</div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 text-center">
              <div className="text-2xl font-bold text-green-600">
                {rtis.filter((r) => r.status === 'received').length}
              </div>
              <div className="text-xs font-semibold text-gray-500 uppercase mt-1">Received</div>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 text-center">
              <div className="text-2xl font-bold text-red-600">
                {rtis.filter((r) => r.status === 'rejected').length}
              </div>
              <div className="text-xs font-semibold text-gray-500 uppercase mt-1">Rejected</div>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-6 flex flex-col md:flex-row gap-4">
            <input
              type="text"
              placeholder="🔍 Search by department, description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-rti-blue"
            />
            <div className="flex flex-wrap gap-2 items-center">
              {['all', 'filed', 'pending', 'received', 'rejected', 'closed'].map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors border
                    ${
                      filter === f
                        ? 'bg-gray-800 text-white border-gray-800'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* List */}
          <div className="space-y-4">
            {isLoading ? (
              <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center text-gray-500">
                Loading your RTIs…
              </div>
            ) : filteredRTIs.length === 0 ? (
              <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center text-gray-500">
                {search || filter !== 'all'
                  ? 'No RTIs match your filters.'
                  : "You haven't created any RTIs yet. Start from the RTI tab."}
              </div>
            ) : (
              filteredRTIs.map((rti) => {
                const isLate = rti.overdue;
                const daysLeft = rti.remaining_days !== null ? rti.remaining_days : 0;
                return (
                  <div
                    key={rti.id}
                    className="bg-white p-5 rounded-xl shadow-sm border border-gray-100 flex flex-col md:flex-row gap-4 items-start md:items-center hover:shadow-md transition-shadow"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-bold capitalize ${getStatusColor(
                            rti.status,
                          )}`}
                        >
                          {rti.status}
                        </span>
                        <span className="text-xs text-gray-400 font-mono">
                          {rti.date ? new Date(rti.date).toLocaleDateString() : '—'}
                        </span>
                      </div>
                      <h4 className="font-bold text-gray-800 mb-1">{rti.department}</h4>
                      <p className="text-sm text-gray-600 line-clamp-2">{rti.description}</p>
                    </div>

                    <div className="flex flex-col md:items-end gap-3 w-full md:w-auto mt-4 md:mt-0 border-t md:border-t-0 border-gray-100 pt-4 md:pt-0">
                      <div className="text-center md:text-right flex flex-col gap-2">
                        {rti.remaining_days !== null && (
                          <div className={`text-sm font-bold ${isLate ? 'text-red-600' : 'text-orange-500'}`}>
                            {isLate
                              ? `⚠️ ${Math.abs(daysLeft)} Days Overdue`
                              : `⏰ ${daysLeft} Days Left`}
                          </div>
                        )}
                        <button
                          onClick={() => {
                            setSelectedCaseId(rti.id);
                            setActiveTab('case-detail');
                          }}
                          className="text-xs font-bold text-rti-blue bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1 rounded transition-colors"
                        >
                          View Case
                        </button>
                        {rti.backend_status === 'ANALYSIS_READY' && (
                          <button
                            onClick={() => setIsAppealModalOpen(true)}
                            className="text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 px-2 py-1 rounded transition-colors"
                          >
                            📝 File Appeal
                          </button>
                        )}
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => deleteRTI(rti.id)}
                          className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete"
                        >
                          🗑️ Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <FirstAppealModal
            isOpen={isAppealModalOpen}
            onClose={() => setIsAppealModalOpen(false)}
          />
        </>
      )}
    </div>
  );
};

export default Tracker;
