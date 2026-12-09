// ---------------------------------------------------------------------------
// MOCK BACKEND — stores everything in localStorage.
// Zero setup: lets the whole app run and be demoed without a server.
// Good enough for a minor-project demo; swap to Supabase/Firebase for real use.
// ---------------------------------------------------------------------------

import {
  uid,
  nowIso,
  todayISO,
  recommend,
  buildRtiDraft,
  generateLegalDraft,
  classifyDepartment,
  computeCaseFlags,
} from '../logic.js';

const KEYS = {
  users: 'rtiassist.mock.users',
  session: 'rtiassist.mock.session',
  cases: 'rtiassist.mock.cases',
  legal: 'rtiassist.mock.legal',
};

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const delay = (ms = 220) => new Promise((r) => setTimeout(r, ms));

// Seed a demo account on first run -----------------------------------------
function ensureSeed() {
  let users = read(KEYS.users, null);
  if (!users) {
    users = [
      {
        id: uid(),
        email: 'demo@rtiassist.app',
        password: 'demo1234',
        name: 'Demo Citizen',
        created_at: nowIso(),
      },
    ];
    write(KEYS.users, users);
  }
  return users;
}

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role || 'USER' };
}

// --------------------------------------------------------------------------
// Case helpers
// --------------------------------------------------------------------------
function allCases() {
  return read(KEYS.cases, []);
}
function saveCases(cases) {
  write(KEYS.cases, cases);
}

function withComputedFlags(c) {
  const flags = computeCaseFlags(c.filing_date);
  return {
    ...c,
    next_deadline: c.next_deadline || flags.next_deadline,
    remaining_days: flags.remaining_days,
    overdue: flags.overdue,
    events: c.events || [],
    documents: c.documents || [],
    response_analyses: c.response_analyses || [],
    appeals: c.appeals || [],
    extracted_facts: c.extracted_facts || null,
    facts_confirmed: c.facts_confirmed || 'false',
  };
}

function findCase(id) {
  const c = allCases().find((x) => x.id === id);
  if (!c) throw new Error('Case not found');
  return c;
}

function mutateCase(id, mutator) {
  const cases = allCases();
  const idx = cases.findIndex((x) => x.id === id);
  if (idx === -1) throw new Error('Case not found');
  const updated = mutator(cases[idx]);
  cases[idx] = updated;
  saveCases(cases);
  return withComputedFlags(updated);
}

function pushEvent(c, event_type, description) {
  c.events = c.events || [];
  c.events.push({ id: uid(), event_type, description, created_at: nowIso() });
}

// --------------------------------------------------------------------------
// Auth
// --------------------------------------------------------------------------
const auth = {
  async getCurrentUser() {
    ensureSeed();
    const userId = read(KEYS.session, null);
    if (!userId) return null;
    const users = ensureSeed();
    return publicUser(users.find((u) => u.id === userId));
  },

  onAuthChange(callback) {
    // Re-sync across tabs using the storage event.
    const handler = (e) => {
      if (e.key === KEYS.session) {
        auth.getCurrentUser().then(callback);
      }
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  },

  async login(email, password) {
    ensureSeed();
    await delay();
    const users = ensureSeed();
    const user = users.find(
      (u) => u.email.toLowerCase() === String(email).toLowerCase() && u.password === password,
    );
    if (!user) throw new Error('Invalid email or password');
    write(KEYS.session, user.id);
    return publicUser(user);
  },

  async register(email, password) {
    ensureSeed();
    await delay();
    const users = ensureSeed();
    if (users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
      throw new Error('An account with this email already exists');
    }
    const user = {
      id: uid(),
      email,
      password,
      name: email.split('@')[0],
      created_at: nowIso(),
    };
    users.push(user);
    write(KEYS.users, users);
    write(KEYS.session, user.id);
    return publicUser(user);
  },

  async logout() {
    localStorage.removeItem(KEYS.session);
  },
};

// --------------------------------------------------------------------------
// Cases
// --------------------------------------------------------------------------
const cases = {
  async create({ problem_description = '', title, state, language = 'english' } = {}) {
    await delay();
    const user = await auth.getCurrentUser();
    if (!user) throw new Error('Please log in first');
    if (!problem_description.trim()) throw new Error('Problem description is required');

    const { department, ministry } = classifyDepartment(problem_description, state);
    const description = state
      ? `${problem_description} (State: ${state})`
      : problem_description;

    const c = {
      id: uid(),
      user_id: user.id,
      title: title || 'New RTI Application',
      problem_description: description,
      state: state || '',
      status: 'UNDERSTANDING',
      priority: null,
      recommended_action: null,
      case_objective: null,
      extracted_facts: JSON.stringify({ language: language || 'english' }),
      facts_confirmed: 'false',
      authority_id: null,
      authority_resolution_status: null,
      authority_resolution_reason: null,
      department,
      ministry,
      filing_date: null,
      next_deadline: null,
      created_at: nowIso(),
      updated_at: nowIso(),
      events: [],
      documents: [],
      response_analyses: [],
      appeals: [],
      filings: [],
      deadlines: [],
    };
    pushEvent(c, 'CASE_CREATED', 'Case created.');

    const all = allCases();
    all.unshift(c);
    saveCases(all);
    return withComputedFlags(c);
  },

  async list() {
    await delay();
    const user = await auth.getCurrentUser();
    if (!user) throw new Error('Please log in first');
    const mine = allCases()
      .filter((c) => c.user_id === user.id)
      .map(withComputedFlags);
    return { cases: mine, total: mine.length };
  },

  async get(id) {
    await delay();
    return withComputedFlags(findCase(id));
  },

  async update(id, patch = {}) {
    await delay();
    return mutateCase(id, (c) => ({ ...c, ...patch, updated_at: nowIso() }));
  },

  async recommendAction(id) {
    await delay(400);
    const c = findCase(id);
    const rec = recommend(c.problem_description);
    // enrich with department classification
    const { department, ministry } = classifyDepartment(
      c.problem_description,
      c.state,
    );

    const updated = mutateCase(id, (prev) => {
      let prevFacts = {};
      try {
        prevFacts = prev.extracted_facts ? JSON.parse(prev.extracted_facts) : {};
      } catch {
        prevFacts = {};
      }
      const next = {
        ...prev,
        recommended_action: rec.recommended_action,
        case_objective: rec.objective,
        extracted_facts: JSON.stringify({
          ...rec.extracted_facts,
          language: prevFacts.language || 'english',
        }),
        department: department || prev.department,
        ministry: ministry || prev.ministry,
        status: 'ACTION_RECOMMENDED',
        updated_at: nowIso(),
      };
      pushEvent(
        next,
        'ACTION_RECOMMENDED',
        `Recommended action: ${rec.recommended_action}`,
      );
      return next;
    });

    return { ...rec, case: updated };
  },

  async confirmAction(id, action) {
    await delay();
    return mutateCase(id, (c) => {
      const next = {
        ...c,
        recommended_action: action,
        status: 'ACTION_CONFIRMED',
        updated_at: nowIso(),
      };
      pushEvent(next, 'ACTION_CONFIRMED', `Action confirmed: ${action}`);
      return next;
    });
  },

  async resolveAuthority(id) {
    await delay(400);
    return mutateCase(id, (c) => {
      const { department } = classifyDepartment(c.problem_description, c.state);
      const next = {
        ...c,
        authority_id: uid(),
        authority_resolution_status: 'MATCHED',
        authority_resolution_reason: 'Matched a verified public authority for this problem.',
        department,
        status: 'AUTHORITY_RESOLVED',
        updated_at: nowIso(),
      };
      pushEvent(next, 'AUTHORITY_RESOLVED', `Authority identified: ${department}`);
      return next;
    });
  },

  async generateDocument(id, language = 'english') {
    await delay(600);
    const c = findCase(id);
    const draft = buildRtiDraft({
      description: c.problem_description,
      state: c.state,
      language,
    });
    const doc = {
      id: uid(),
      case_id: id,
      document_type: 'RTI',
      status: 'READY_TO_FILE',
      title: 'RTI Application',
      content: draft,
      language,
      version: 'v1',
      quality_score: '85',
      created_at: nowIso(),
    };
    mutateCase(id, (prev) => {
      const next = {
        ...prev,
        status: 'READY_TO_FILE',
        documents: [...(prev.documents || []), doc],
        updated_at: nowIso(),
      };
      pushEvent(next, 'DOCUMENT_GENERATED', 'RTI application generated.');
      return next;
    });
    return doc;
  },

  async file(id, { filing_date, filing_method = 'ONLINE', reference_number } = {}) {
    await delay();
    const filingDate = filing_date || todayISO();
    const flags = computeCaseFlags(filingDate);
    const filing = {
      id: uid(),
      case_id: id,
      document_id: (findCase(id).documents || []).slice(-1)[0]?.id || null,
      filing_date: filingDate,
      filing_method,
      reference_number: reference_number || null,
      acknowledgement_number: null,
      notes: null,
      created_at: nowIso(),
    };
    const deadline = {
      id: uid(),
      case_id: id,
      filing_id: filing.id,
      deadline_type: 'RTI_RESPONSE',
      trigger_date: filingDate,
      due_date: flags.next_deadline,
      status: 'UPCOMING',
    };
    mutateCase(id, (c) => {
      const next = {
        ...c,
        status: 'FILED',
        filing_date: filingDate,
        next_deadline: flags.next_deadline,
        filings: [...(c.filings || []), filing],
        deadlines: [...(c.deadlines || []), deadline],
        updated_at: nowIso(),
      };
      pushEvent(next, 'CASE_FILED', `Case filed on ${filingDate}.`);
      return next;
    });
    return filing;
  },

  async uploadResponse(id, file) {
    await delay(800);
    const doc = {
      id: uid(),
      case_id: id,
      document_type: 'RESPONSE',
      status: 'RECEIVED',
      title: file?.name || 'Government response',
      content: '',
      language: 'english',
      version: 'v1',
      created_at: nowIso(),
    };
    const analysis = {
      id: uid(),
      case_id: id,
      document_id: doc.id,
      status: 'PARTIALLY_ANSWERED',
      answered: ['Acknowledged receipt of the application'],
      not_answered: ['Specific details requested in the application'],
      recommended_action: 'FIRST_APPEAL',
      request_mapping: [
        {
          request_text: 'Original information requested',
          status: 'Partially answered',
          evidence_excerpt: 'Response did not fully address the request.',
          page_number: 1,
          is_ocr_derived: false,
        },
      ],
      created_at: nowIso(),
    };
    mutateCase(id, (c) => {
      const next = {
        ...c,
        status: 'ANALYSIS_READY',
        documents: [...(c.documents || []), doc],
        response_analyses: [...(c.response_analyses || []), analysis],
        updated_at: nowIso(),
      };
      pushEvent(next, 'RESPONSE_ANALYZED', 'Government response uploaded and analyzed.');
      return next;
    });
    return analysis;
  },

  async confirmAppeal(id) {
    await delay();
    const appeal = {
      id: uid(),
      case_id: id,
      appeal_type: 'FIRST_APPEAL',
      status: 'CONFIRMED',
      created_at: nowIso(),
    };
    mutateCase(id, (c) => {
      const next = {
        ...c,
        status: 'APPEAL_CONFIRMED',
        appeals: [...(c.appeals || []), appeal],
        updated_at: nowIso(),
      };
      pushEvent(next, 'APPEAL_CONFIRMED', 'First appeal confirmed.');
      return next;
    });
    return appeal;
  },

  async remove(id) {
    await delay();
    saveCases(allCases().filter((c) => c.id !== id));
    return { success: true };
  },

  async timeline(id) {
    await delay();
    const c = withComputedFlags(findCase(id));
    return {
      filing: (c.filings || [])[0] || null,
      deadlines: c.deadlines || [],
      events: c.events || [],
      current_status: c.status,
      remaining_days: c.remaining_days,
    };
  },
};

// --------------------------------------------------------------------------
// Legal tools
// --------------------------------------------------------------------------
const legal = {
  async generate(payload) {
    await delay(700);
    const draft = generateLegalDraft(payload);
    const stored = read(KEYS.legal, []);
    stored.unshift({ id: uid(), tool: payload.tool, draft, created_at: nowIso() });
    write(KEYS.legal, stored.slice(0, 50));
    return { draft, tool: payload.tool, status: 'success', is_demo: true };
  },
};

const mock = {
  backend: 'mock',
  isMock: true,
  auth,
  cases,
  legal,
};

export default mock;
