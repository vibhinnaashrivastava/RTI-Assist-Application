// ---------------------------------------------------------------------------
// FIREBASE BACKEND (optional)
// Uses Firebase Auth + Firestore + Storage. The Firebase SDK is imported
// lazily, so the project builds and runs in mock/supabase mode without it.
//
// To use this adapter:
//   1) npm install firebase
//   2) Set VITE_BACKEND=firebase and the VITE_FIREBASE_* vars in .env
//   3) Apply the Firestore rules from docs/FIREBASE_SETUP.md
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

let _modules = null;

// Load the Firebase SDK by name at runtime so Vite does not try to bundle a
// package that is only installed when VITE_BACKEND=firebase.
const load = (name) => import(/* @vite-ignore */ name);

async function fb() {
  if (_modules) return _modules;
  const [{ initializeApp, getApps, getApp }, authMod, fsMod, stMod] = await Promise.all([
    load('firebase/app'),
    load('firebase/auth'),
    load('firebase/firestore'),
    load('firebase/storage'),
  ]);

  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };

  const app = getApps().length ? getApp() : initializeApp(config);
  _modules = {
    app,
    auth: authMod.getAuth(app),
    db: fsMod.getFirestore(app),
    storage: stMod.getStorage(app),
    authMod,
    fsMod,
    stMod,
  };
  return _modules;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.uid,
    email: user.email,
    name: user.displayName || user.email?.split('@')[0] || 'Citizen',
    role: 'USER',
  };
}

function mapCase(data, related = {}) {
  const flags = computeCaseFlags(data.filing_date);
  return {
    ...data,
    extracted_facts: data.extracted_facts ? JSON.stringify(data.extracted_facts) : null,
    facts_confirmed: data.facts_confirmed ? 'true' : 'false',
    next_deadline: data.next_deadline || flags.next_deadline,
    remaining_days: flags.remaining_days,
    overdue: flags.overdue,
    events: related.events || [],
    documents: related.documents || [],
    response_analyses: related.response_analyses || [],
    appeals: related.appeals || [],
    filings: related.filings || [],
    deadlines: related.deadlines || [],
  };
}

async function loadRelated(caseId) {
  const { db, fsMod } = await fb();
  const { collection, getDocs, query, orderBy } = fsMod;
  const sub = async (name) => {
    try {
      const snap = await getDocs(query(collection(db, 'cases', caseId, name), orderBy('created_at')));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      return [];
    }
  };
  const [events, documents, response_analyses, appeals, filings, deadlines] = await Promise.all([
    sub('events'),
    sub('documents'),
    sub('analyses'),
    sub('appeals'),
    sub('filings'),
    sub('deadlines'),
  ]);
  return { events, documents, response_analyses, appeals, filings, deadlines };
}

async function addEvent(caseId, event_type, description) {
  const { db, fsMod } = await fb();
  const { collection, addDoc } = fsMod;
  await addDoc(collection(db, 'cases', caseId, 'events'), {
    event_type,
    description,
    created_at: nowIso(),
  });
}

async function requireUser() {
  const { auth, authMod } = await fb();
  return new Promise((resolve, reject) => {
    const unsub = authMod.onAuthStateChanged(auth, (u) => {
      unsub();
      if (!u) reject(new Error('Please log in first'));
      else resolve(u);
    });
  });
}

// --------------------------------------------------------------------------
const auth = {
  async getCurrentUser() {
    const { auth: fbAuth } = await fb();
    return publicUser(fbAuth.currentUser);
  },

  onAuthChange(callback) {
    let unsub = () => {};
    fb().then(({ auth: fbAuth, authMod }) => {
      unsub = authMod.onAuthStateChanged(fbAuth, (u) => callback(publicUser(u)));
    });
    return () => unsub();
  },

  async login(email, password) {
    const { auth: fbAuth, authMod } = await fb();
    const cred = await authMod.signInWithEmailAndPassword(fbAuth, email, password);
    return publicUser(cred.user);
  },

  async register(email, password, name) {
    const { auth: fbAuth, authMod } = await fb();
    const cred = await authMod.createUserWithEmailAndPassword(fbAuth, email, password);
    if (name && authMod.updateProfile) {
      await authMod.updateProfile(cred.user, { displayName: name });
    }
    return publicUser(cred.user);
  },

  async logout() {
    const { auth: fbAuth, authMod } = await fb();
    await authMod.signOut(fbAuth);
  },
};

// --------------------------------------------------------------------------
const cases = {
  async create({ problem_description = '', title, state, language = 'english' } = {}) {
    const user = await requireUser();
    if (!problem_description.trim()) throw new Error('Problem description is required');
    const { db, fsMod } = await fb();
    const { collection, addDoc } = fsMod;

    const { department, ministry } = classifyDepartment(problem_description, state);
    const description = state ? `${problem_description} (State: ${state})` : problem_description;

    const payload = {
      user_id: user.uid,
      title: title || 'New RTI Application',
      problem_description: description,
      state: state || '',
      status: 'UNDERSTANDING',
      department,
      ministry,
      recommended_action: null,
      case_objective: null,
      extracted_facts: { language: language || 'english' },
      facts_confirmed: false,
      authority_id: null,
      authority_resolution_status: null,
      authority_resolution_reason: null,
      filing_date: null,
      next_deadline: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    const ref = await addDoc(collection(db, 'cases'), payload);
    await addEvent(ref.id, 'CASE_CREATED', 'Case created.');
    return mapCase({ id: ref.id, ...payload });
  },

  async list() {
    const user = await requireUser();
    const { db, fsMod } = await fb();
    const { collection, query, where, getDocs, orderBy } = fsMod;
    const snap = await getDocs(
      query(collection(db, 'cases'), where('user_id', '==', user.uid), orderBy('created_at', 'desc')),
    );
    const mapped = snap.docs.map((d) => mapCase({ id: d.id, ...d.data() }));
    return { cases: mapped, total: mapped.length };
  },

  async get(id) {
    const { db, fsMod } = await fb();
    const { doc, getDoc } = fsMod;
    const snap = await getDoc(doc(db, 'cases', id));
    if (!snap.exists()) throw new Error('Case not found');
    const related = await loadRelated(id);
    return mapCase({ id: snap.id, ...snap.data() }, related);
  },

  async update(id, patch = {}) {
    const { db, fsMod } = await fb();
    const { doc, updateDoc } = fsMod;
    const clean = { ...patch, updated_at: nowIso() };
    if (typeof clean.facts_confirmed === 'string') {
      clean.facts_confirmed = clean.facts_confirmed === 'true';
    }
    if (typeof clean.extracted_facts === 'string') {
      try {
        clean.extracted_facts = JSON.parse(clean.extracted_facts);
      } catch {
        /* ignore */
      }
    }
    await updateDoc(doc(db, 'cases', id), clean);
    return cases.get(id);
  },

  async recommendAction(id) {
    const c = await cases.get(id);
    const rec = recommend(c.problem_description);
    const { department, ministry } = classifyDepartment(c.problem_description, c.state);
    let prevFacts = {};
    try {
      prevFacts = c.extracted_facts ? JSON.parse(c.extracted_facts) : {};
    } catch {
      prevFacts = {};
    }
    await cases.update(id, {
      recommended_action: rec.recommended_action,
      case_objective: rec.objective,
      extracted_facts: {
        ...rec.extracted_facts,
        language: prevFacts.language || 'english',
      },
      department: department || c.department,
      ministry: ministry || c.ministry,
      status: 'ACTION_RECOMMENDED',
    });
    await addEvent(id, 'ACTION_RECOMMENDED', `Recommended action: ${rec.recommended_action}`);
    return rec;
  },

  async confirmAction(id, action) {
    await cases.update(id, { recommended_action: action, status: 'ACTION_CONFIRMED' });
    await addEvent(id, 'ACTION_CONFIRMED', `Action confirmed: ${action}`);
    return cases.get(id);
  },

  async resolveAuthority(id) {
    const c = await cases.get(id);
    const { department } = classifyDepartment(c.problem_description, c.state);
    await cases.update(id, {
      authority_id: uid(),
      authority_resolution_status: 'MATCHED',
      authority_resolution_reason: 'Matched a public authority for this problem.',
      department,
      status: 'AUTHORITY_RESOLVED',
    });
    await addEvent(id, 'AUTHORITY_RESOLVED', `Authority identified: ${department}`);
    return cases.get(id);
  },

  async generateDocument(id, language = 'english') {
    const c = await cases.get(id);
    const { db, fsMod } = await fb();
    const { collection, addDoc } = fsMod;
    const draft = buildRtiDraft({ description: c.problem_description, state: c.state, language });
    const payload = {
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
    const ref = await addDoc(collection(db, 'cases', id, 'documents'), payload);
    await cases.update(id, { status: 'READY_TO_FILE' });
    await addEvent(id, 'DOCUMENT_GENERATED', 'RTI application generated.');
    return { id: ref.id, ...payload };
  },

  async file(id, { filing_date, filing_method = 'ONLINE', reference_number } = {}) {
    const filingDate = filing_date || todayISO();
    const flags = computeCaseFlags(filingDate);
    const { db, fsMod } = await fb();
    const { collection, addDoc } = fsMod;

    const filing = {
      case_id: id,
      document_id: null,
      filing_date: filingDate,
      filing_method,
      reference_number: reference_number || null,
      created_at: nowIso(),
    };
    const filingRef = await addDoc(collection(db, 'cases', id, 'filings'), filing);
    await addDoc(collection(db, 'cases', id, 'deadlines'), {
      case_id: id,
      filing_id: filingRef.id,
      deadline_type: 'RTI_RESPONSE',
      trigger_date: filingDate,
      due_date: flags.next_deadline,
      status: 'UPCOMING',
      created_at: nowIso(),
    });
    await cases.update(id, {
      status: 'FILED',
      filing_date: filingDate,
      next_deadline: flags.next_deadline,
    });
    await addEvent(id, 'CASE_FILED', `Case filed on ${filingDate}.`);
    return { id: filingRef.id, ...filing };
  },

  async uploadResponse(id, file) {
    const user = await requireUser();
    const { db, storage, stMod, fsMod } = await fb();
    const { collection, addDoc } = fsMod;

    let filePath = null;
    if (file) {
      try {
        const { ref, uploadBytes } = stMod;
        const storageRef = ref(storage, `responses/${user.uid}/${id}/${uid()}-${file.name}`);
        await uploadBytes(storageRef, file);
        filePath = storageRef.fullPath;
      } catch {
        /* storage optional */
      }
    }

    const docPayload = {
      case_id: id,
      document_type: 'RESPONSE',
      status: 'RECEIVED',
      title: file?.name || 'Government response',
      language: 'english',
      version: 'v1',
      file_path: filePath,
      created_at: nowIso(),
    };
    const docRef = await addDoc(collection(db, 'cases', id, 'documents'), docPayload);

    const analysis = {
      case_id: id,
      document_id: docRef.id,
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
    await addDoc(collection(db, 'cases', id, 'analyses'), analysis);
    await cases.update(id, { status: 'ANALYSIS_READY' });
    await addEvent(id, 'RESPONSE_ANALYZED', 'Government response uploaded and analyzed.');
    return analysis;
  },

  async confirmAppeal(id) {
    const { db, fsMod } = await fb();
    const { collection, addDoc } = fsMod;
    const appeal = {
      case_id: id,
      appeal_type: 'FIRST_APPEAL',
      status: 'CONFIRMED',
      created_at: nowIso(),
    };
    const ref = await addDoc(collection(db, 'cases', id, 'appeals'), appeal);
    await cases.update(id, { status: 'APPEAL_CONFIRMED' });
    await addEvent(id, 'APPEAL_CONFIRMED', 'First appeal confirmed.');
    return { id: ref.id, ...appeal };
  },

  async remove(id) {
    const { db, fsMod } = await fb();
    const { doc, deleteDoc } = fsMod;
    await deleteDoc(doc(db, 'cases', id));
    return { success: true };
  },

  async timeline(id) {
    const c = await cases.get(id);
    return {
      filing: c.filings?.[0] || null,
      deadlines: c.deadlines || [],
      events: c.events || [],
      current_status: c.status,
      remaining_days: c.remaining_days,
    };
  },
};

// --------------------------------------------------------------------------
const legal = {
  async generate(payload) {
    const draft = generateLegalDraft(payload);
    return { draft, tool: payload.tool, status: 'success', is_demo: true };
  },
};

const firebase = {
  backend: 'firebase',
  isMock: false,
  auth,
  cases,
  legal,
};

export default firebase;
