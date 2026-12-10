// ---------------------------------------------------------------------------
// SUPABASE BACKEND
// Implements the same service interface as the mock adapter, but talks to
// Supabase Auth + Postgres (with Row Level Security) + Storage.
//
// See /supabase/schema.sql for the required tables and policies.
// ---------------------------------------------------------------------------

import { getSupabase, SUPABASE_BUCKET } from '../supabaseClient.js';
import ai from '../ai.js';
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

function sb() {
  return getSupabase();
}

async function requireUser() {
  const { data, error } = await sb().auth.getUser();
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('Please log in first');
  return data.user;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.user_metadata?.name || user.email?.split('@')[0] || 'Citizen',
    role: user.user_metadata?.role || 'USER',
  };
}

function mapCase(row, related = {}) {
  const flags = computeCaseFlags(row.filing_date);
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    problem_description: row.problem_description,
    state: row.state,
    status: row.status,
    priority: row.priority,
    recommended_action: row.recommended_action,
    case_objective: row.case_objective,
    // components expect a JSON string
    extracted_facts: row.extracted_facts ? JSON.stringify(row.extracted_facts) : null,
    facts_confirmed: row.facts_confirmed ? 'true' : 'false',
    authority_id: row.authority_id,
    authority_resolution_status: row.authority_resolution_status,
    authority_resolution_reason: row.authority_resolution_reason,
    department: row.department,
    ministry: row.ministry,
    filing_date: row.filing_date,
    next_deadline: row.next_deadline || flags.next_deadline,
    remaining_days: flags.remaining_days,
    overdue: flags.overdue,
    created_at: row.created_at,
    updated_at: row.updated_at,
    events: related.events || [],
    documents: related.documents || [],
    response_analyses: related.response_analyses || [],
    appeals: related.appeals || [],
    filings: related.filings || [],
    deadlines: related.deadlines || [],
  };
}

function mapDocument(d) {
  return {
    id: d.id,
    case_id: d.case_id,
    document_type: d.document_type,
    status: d.status,
    title: d.title,
    content: d.content,
    language: d.language,
    version: d.version,
    quality_score: d.quality_score,
    mime_type: d.mime_type,
    created_at: d.created_at,
  };
}

async function loadRelated(caseId) {
  const [events, documents, analyses, appeals, filings, deadlines] = await Promise.all([
    sb().from('case_events').select('*').eq('case_id', caseId).order('created_at'),
    sb().from('documents').select('*').eq('case_id', caseId).order('created_at'),
    sb().from('response_analyses').select('*').eq('case_id', caseId).order('created_at'),
    sb().from('appeals').select('*').eq('case_id', caseId).order('created_at'),
    sb().from('filings').select('*').eq('case_id', caseId).order('created_at'),
    sb().from('deadlines').select('*').eq('case_id', caseId).order('created_at'),
  ]);
  return {
    events: events.data || [],
    documents: (documents.data || []).map(mapDocument),
    response_analyses: analyses.data || [],
    appeals: appeals.data || [],
    filings: filings.data || [],
    deadlines: deadlines.data || [],
  };
}

async function getCaseOrThrow(id) {
  const { data, error } = await sb().from('cases').select('*').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data;
}

async function addEvent(caseId, event_type, description) {
  await sb().from('case_events').insert({ case_id: caseId, event_type, description });
}

// --------------------------------------------------------------------------
const auth = {
  async getCurrentUser() {
    const { data } = await sb().auth.getUser();
    return publicUser(data?.user);
  },

  onAuthChange(callback) {
    const { data } = sb().auth.onAuthStateChange((_event, session) => {
      callback(publicUser(session?.user));
    });
    return () => data?.subscription?.unsubscribe?.();
  },

  async login(email, password) {
    const { data, error } = await sb().auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    return publicUser(data.user);
  },

  async register(email, password, name) {
    const { data, error } = await sb().auth.signUp({
      email,
      password,
      options: { data: { name: name || email.split('@')[0] } },
    });
    if (error) throw new Error(error.message);
    if (!data.session) {
      throw new Error(
        'Account created, but email confirmation is ON. Confirm your email (or disable "Confirm email" in Supabase Auth settings) and then log in.',
      );
    }
    return publicUser(data.user);
  },

  async logout() {
    await sb().auth.signOut();
  },
};

// --------------------------------------------------------------------------
const cases = {
  async create({ problem_description = '', title, state, language = 'english' } = {}) {
    const user = await requireUser();
    if (!problem_description.trim()) throw new Error('Problem description is required');

    const { department, ministry } = classifyDepartment(problem_description, state);
    const description = state ? `${problem_description} (State: ${state})` : problem_description;

    const { data, error } = await sb()
      .from('cases')
      .insert({
        user_id: user.id,
        title: title || 'New RTI Application',
        problem_description: description,
        state: state || '',
        status: 'UNDERSTANDING',
        department,
        ministry,
        extracted_facts: { language: language || 'english' },
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    await addEvent(data.id, 'CASE_CREATED', 'Case created.');
    return mapCase(data);
  },

  async list() {
    const user = await requireUser();
    const { data, error } = await sb()
      .from('cases')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const mapped = (data || []).map((row) => mapCase(row));
    return { cases: mapped, total: mapped.length };
  },

  async get(id) {
    const row = await getCaseOrThrow(id);
    const related = await loadRelated(id);
    return mapCase(row, related);
  },

  async update(id, patch = {}) {
    const dbPatch = { ...patch, updated_at: nowIso() };
    if (typeof dbPatch.facts_confirmed === 'string') {
      dbPatch.facts_confirmed = dbPatch.facts_confirmed === 'true';
    }
    if (typeof dbPatch.extracted_facts === 'string') {
      try {
        dbPatch.extracted_facts = JSON.parse(dbPatch.extracted_facts);
      } catch {
        /* keep as-is */
      }
    }
    const { data, error } = await sb()
      .from('cases')
      .update(dbPatch)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return mapCase(data);
  },

  async recommendAction(id) {
    const c = await getCaseOrThrow(id);
    const rec = recommend(c.problem_description);
    const { department, ministry } = classifyDepartment(c.problem_description, c.state);

    const existingFacts =
      c.extracted_facts && typeof c.extracted_facts === 'object' ? c.extracted_facts : {};

    // Optional AI enrichment. If the function is disabled, not deployed, or
    // rate-limited, extractFacts() returns null and the rule-based output is
    // saved exactly as before. This keeps the demo working offline.
    const aiResult = ai.enabled
      ? await ai.extractFacts({
          description: c.problem_description,
          state: c.state,
          case_id: id,
        })
      : null;

    const aiFacts =
      aiResult?.facts && typeof aiResult.facts === 'object' ? aiResult.facts : {};
    const aiConfidence =
      typeof aiResult?.confidence === 'number' ? aiResult.confidence : null;

    const aiDepartment =
      aiResult && (aiConfidence === null || aiConfidence >= 0.5)
        ? aiResult.department || aiFacts.department || ''
        : '';

    const mergedFacts = {
      ...rec.extracted_facts,
      ...Object.fromEntries(
        Object.entries(aiFacts).filter(([, value]) => value !== '' && value != null),
      ),
      language: existingFacts.language || 'english',
    };

    if (aiResult) {
      mergedFacts.ai = {
        department: aiResult.department || aiFacts.department || '',
        ministry: aiResult.ministry || '',
        confidence: aiConfidence,
        reasoning: aiResult.reasoning || '',
        provider: aiResult.provider || '',
        model: aiResult.model || '',
      };
    }

    const finalDepartment = aiDepartment || department || c.department;
    const finalMinistry = aiResult?.ministry || ministry || c.ministry;
    const objective = aiResult?.objective || rec.objective;

    const { data, error } = await sb()
      .from('cases')
      .update({
        recommended_action: rec.recommended_action,
        case_objective: objective,
        extracted_facts: mergedFacts,
        department: finalDepartment,
        ministry: finalMinistry,
        status: 'ACTION_RECOMMENDED',
        updated_at: nowIso(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    const aiNote = aiDepartment
      ? ` (AI suggested ${aiDepartment}${
          aiConfidence != null ? `, ${Math.round(aiConfidence * 100)}% confidence` : ''
        })`
      : '';
    await addEvent(id, 'ACTION_RECOMMENDED', `Recommended action: ${rec.recommended_action}${aiNote}`);
    return { ...rec, ai: aiResult || null, case: mapCase(data) };
  },

  async confirmAction(id, action) {
    const { data, error } = await sb()
      .from('cases')
      .update({ recommended_action: action, status: 'ACTION_CONFIRMED', updated_at: nowIso() })
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    await addEvent(id, 'ACTION_CONFIRMED', `Action confirmed: ${action}`);
    return mapCase(data);
  },

  async resolveAuthority(id) {
    const c = await getCaseOrThrow(id);
    const { department: ruleDepartment } = classifyDepartment(c.problem_description, c.state);

    const facts =
      c.extracted_facts && typeof c.extracted_facts === 'object' ? c.extracted_facts : {};
    const aiMeta = facts.ai && typeof facts.ai === 'object' ? facts.ai : null;
    // Only prefer the AI department when it cleared the confidence threshold
    // used during recommendAction(). Low-confidence guesses stay advisory and
    // the rule-based department remains the matching input.
    const aiDepartment =
      aiMeta &&
      (typeof aiMeta.confidence !== 'number' || aiMeta.confidence >= 0.5)
        ? aiMeta.department || ''
        : '';

    // authorities is a catalogue, not a required dependency: when a matching
    // row exists link it, otherwise leave authority_id null. (Writing a random
    // uuid here would violate the foreign key on cases.authority_id.)
    //
    // Prefer the AI suggestion, then the rule-based department, then whatever
    // is already stored. Try an exact match first, then a partial match.
    const candidates = [...new Set([aiDepartment, ruleDepartment, c.department].filter(Boolean))];
    let authorityId = null;
    let matchedDepartment = '';
    let matchedMinistry = '';

    for (const name of candidates) {
      const { data } = await sb()
        .from('authorities')
        .select('id, department, ministry')
        .eq('department', name)
        .order('verified', { ascending: false })
        .limit(1);
      if (data?.[0]) {
        authorityId = data[0].id;
        matchedDepartment = data[0].department || name;
        matchedMinistry = data[0].ministry || '';
        break;
      }
    }

    if (!authorityId) {
      for (const name of candidates) {
        const { data } = await sb()
          .from('authorities')
          .select('id, department, ministry')
          .ilike('department', `%${name}%`)
          .order('verified', { ascending: false })
          .limit(1);
        if (data?.[0]) {
          authorityId = data[0].id;
          matchedDepartment = data[0].department || name;
          matchedMinistry = data[0].ministry || '';
          break;
        }
      }
    }

    const finalDepartment =
      matchedDepartment || aiDepartment || ruleDepartment || c.department || null;
    const finalMinistry = matchedMinistry || aiMeta?.ministry || c.ministry || null;

    const reason = aiDepartment
      ? `AI suggested ${aiDepartment}${
          typeof aiMeta?.confidence === 'number'
            ? ` (${Math.round(aiMeta.confidence * 100)}% confidence)`
            : ''
        }${
          matchedDepartment
            ? `; matched catalogue entry: ${matchedDepartment}`
            : '; no catalogue row matched'
        }`
      : 'Matched a public authority for this problem.';

    const { data, error } = await sb()
      .from('cases')
      .update({
        authority_id: authorityId,
        authority_resolution_status: 'MATCHED',
        authority_resolution_reason: reason,
        department: finalDepartment,
        ministry: finalMinistry,
        status: 'AUTHORITY_RESOLVED',
        updated_at: nowIso(),
      })
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    await addEvent(
      id,
      'AUTHORITY_RESOLVED',
      `Authority identified: ${finalDepartment || 'Concerned PIO'}`,
    );
    return mapCase(data);
  },

  async generateDocument(id, language = 'english') {
    const c = await getCaseOrThrow(id);
    const draft = buildRtiDraft({
      description: c.problem_description,
      state: c.state,
      language,
    });

    const { data: doc, error: docErr } = await sb()
      .from('documents')
      .insert({
        case_id: id,
        document_type: 'RTI',
        status: 'READY_TO_FILE',
        title: 'RTI Application',
        content: draft,
        language,
        version: 'v1',
        quality_score: '85',
      })
      .select('*')
      .single();
    if (docErr) throw new Error(docErr.message);

    const { error } = await sb()
      .from('cases')
      .update({ status: 'READY_TO_FILE', updated_at: nowIso() })
      .eq('id', id);
    if (error) throw new Error(error.message);

    await addEvent(id, 'DOCUMENT_GENERATED', 'RTI application generated.');
    return mapDocument(doc);
  },

  async file(id, { filing_date, filing_method = 'ONLINE', reference_number } = {}) {
    const filingDate = filing_date || todayISO();
    const flags = computeCaseFlags(filingDate);

    const docs = await sb()
      .from('documents')
      .select('*')
      .eq('case_id', id)
      .eq('document_type', 'RTI')
      .order('created_at', { ascending: false })
      .limit(1);
    const documentId = docs.data?.[0]?.id || null;

    const { data: filing, error: fErr } = await sb()
      .from('filings')
      .insert({
        case_id: id,
        document_id: documentId,
        filing_date: filingDate,
        filing_method,
        reference_number: reference_number || null,
      })
      .select('*')
      .single();
    if (fErr) throw new Error(fErr.message);

    await sb().from('deadlines').insert({
      case_id: id,
      filing_id: filing.id,
      deadline_type: 'RTI_RESPONSE',
      trigger_date: filingDate,
      due_date: flags.next_deadline,
      status: 'UPCOMING',
    });

    const { error } = await sb()
      .from('cases')
      .update({
        status: 'FILED',
        filing_date: filingDate,
        next_deadline: flags.next_deadline,
        updated_at: nowIso(),
      })
      .eq('id', id);
    if (error) throw new Error(error.message);

    await addEvent(id, 'CASE_FILED', `Case filed on ${filingDate}.`);
    return filing;
  },

  async uploadResponse(id, file) {
    const user = await requireUser();
    let filePath = null;

    if (file) {
      const path = `${user.id}/${id}/${uid()}-${file.name}`;
      const { error: upErr } = await sb()
        .storage.from(SUPABASE_BUCKET)
        .upload(path, file, { upsert: false });
      if (!upErr) filePath = path;
    }

    const { data: doc, error: docErr } = await sb()
      .from('documents')
      .insert({
        case_id: id,
        document_type: 'RESPONSE',
        status: 'RECEIVED',
        title: file?.name || 'Government response',
        language: 'english',
        version: 'v1',
        file_path: filePath,
        mime_type: file?.type || null,
      })
      .select('*')
      .single();
    if (docErr) throw new Error(docErr.message);

    const { data: analysis, error: aErr } = await sb()
      .from('response_analyses')
      .insert({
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
      })
      .select('*')
      .single();
    if (aErr) throw new Error(aErr.message);

    await sb()
      .from('cases')
      .update({ status: 'ANALYSIS_READY', updated_at: nowIso() })
      .eq('id', id);
    await addEvent(id, 'RESPONSE_ANALYZED', 'Government response uploaded and analyzed.');
    return analysis;
  },

  async confirmAppeal(id) {
    const { data: appeal, error } = await sb()
      .from('appeals')
      .insert({ case_id: id, appeal_type: 'FIRST_APPEAL', status: 'CONFIRMED' })
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    await sb()
      .from('cases')
      .update({ status: 'APPEAL_CONFIRMED', updated_at: nowIso() })
      .eq('id', id);
    await addEvent(id, 'APPEAL_CONFIRMED', 'First appeal confirmed.');
    return appeal;
  },

  async remove(id) {
    const { error } = await sb().from('cases').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return { success: true };
  },

  async timeline(id) {
    const related = await loadRelated(id);
    const row = await getCaseOrThrow(id);
    return {
      filing: related.filings?.[0] || null,
      deadlines: related.deadlines || [],
      events: related.events || [],
      current_status: row.status,
      remaining_days: computeCaseFlags(row.filing_date).remaining_days,
    };
  },
};

// --------------------------------------------------------------------------
const legal = {
  async generate(payload) {
    const draft = generateLegalDraft(payload);
    // Persisting is optional; ignore failures gracefully.
    try {
      await sb().from('legal_documents').insert({
        user_id: (await requireUser()).id,
        tool: payload.tool,
        draft,
      });
    } catch {
      /* table may not exist — still return the draft */
    }
    return { draft, tool: payload.tool, status: 'success', is_demo: true };
  },
};

const supabase = {
  backend: 'supabase',
  isMock: false,
  auth,
  cases,
  legal,
};

export default supabase;
