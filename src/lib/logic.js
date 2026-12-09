// ---------------------------------------------------------------------------
// Shared, backend-agnostic domain logic.
// Used by every adapter (mock / supabase / firebase / rest) so the generated
// content and date math are always consistent.
// ---------------------------------------------------------------------------

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ||
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    }));

export const nowIso = () => new Date().toISOString();

export const todayISO = () => new Date().toISOString().split('T')[0];

/** Add n days to a YYYY-MM-DD (or Date) value and return YYYY-MM-DD. */
export function addDays(dateInput, n) {
  const d = new Date(dateInput);
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
}

/** Whole days remaining until a future date (negative = overdue). */
export function daysUntil(dateInput) {
  if (!dateInput) return null;
  const today = new Date(todayISO());
  const target = new Date(dateInput);
  return Math.round((target - today) / 86400000);
}

/** Standard RTI deadline block (30-day response window). */
export function computeCaseFlags(filingDate) {
  if (!filingDate) {
    return { next_deadline: null, remaining_days: null, overdue: false };
  }
  const next_deadline = addDays(filingDate, 30);
  const remaining_days = daysUntil(next_deadline);
  return {
    next_deadline,
    remaining_days,
    overdue: remaining_days !== null && remaining_days < 0,
  };
}

// ---------------------------------------------------------------------------
// Simple, transparent classification (keyword based).
// Replace with an AI/Edge Function later if you want smarter routing.
// ---------------------------------------------------------------------------
const DEPARTMENT_RULES = [
  {
    dept: 'Food & Public Distribution Department',
    ministry: 'Ministry of Consumer Affairs, Food and Public Distribution',
    keywords: ['ration', 'food', 'pds', 'grain', 'public distribution', 'bpl'],
  },
  {
    dept: 'Revenue & Land Records Department',
    ministry: 'Ministry of Rural Development',
    keywords: ['land', 'mutation', 'property', 'revenue', 'registry', 'tehsil', 'plot'],
  },
  {
    dept: 'Regional Passport Office',
    ministry: 'Ministry of External Affairs',
    keywords: ['passport', 'visa', 'police verification', 'emigration'],
  },
  {
    dept: 'Social Welfare / Pension Department',
    ministry: 'Ministry of Social Justice and Empowerment',
    keywords: ['pension', 'widow', 'disability', 'old age', 'social security'],
  },
  {
    dept: 'Department of School & Higher Education',
    ministry: 'Ministry of Education',
    keywords: ['scholarship', 'school', 'college', 'education', 'student', 'exam', 'admission'],
  },
  {
    dept: 'Municipal Corporation / Urban Local Body',
    ministry: 'Ministry of Housing and Urban Affairs',
    keywords: ['water', 'road', 'garbage', 'drainage', 'nali', 'street', 'municipal', 'sewage', 'electricity'],
  },
  {
    dept: 'Public Works Department (PWD)',
    ministry: 'Ministry of Road Transport and Highways',
    keywords: ['road', 'bridge', 'construction', 'contractor', 'tender', 'pwd'],
  },
  {
    dept: 'Police Department',
    ministry: 'Ministry of Home Affairs',
    keywords: ['fir', 'police', 'complaint', 'crime', 'theft', 'chargesheet'],
  },
  {
    dept: 'Health & Family Welfare Department',
    ministry: 'Ministry of Health and Family Welfare',
    keywords: ['health', 'hospital', 'doctor', 'medicine', 'ambulance', 'treatment'],
  },
];

export function classifyDepartment(description = '', state = '') {
  const text = `${description} ${state}`.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const rule of DEPARTMENT_RULES) {
    const score = rule.keywords.reduce(
      (acc, kw) => (text.includes(kw) ? acc + 1 : acc),
      0,
    );
    if (score > bestScore) {
      best = rule;
      bestScore = score;
    }
  }
  if (!best) {
    best = {
      dept: 'Public Information Officer (Concerned Department)',
      ministry: 'Government of India',
    };
  }
  return {
    department: best.dept,
    ministry: best.ministry,
    government_level: state ? 'STATE' : 'CENTRAL',
  };
}

/**
 * Decide the next best action for a case.
 * Returns a shape compatible with the original ActionRecommendation schema.
 */
export function recommend(description = '') {
  const text = (description || '').trim();
  const lower = text.toLowerCase();

  const extracted_facts = {
    keywords: lower
      .split(/[^a-z0-9\u0900-\u097F]+/i)
      .filter((w) => w.length > 3)
      .slice(0, 8),
    has_dates: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4}|\d{1,2}\s*(day|month|year)s?)\b/i.test(
      text,
    ),
    has_state: /\b(maharashtra|delhi|karnataka|tamil nadu|uttar pradesh|gujarat|bihar|kerala|punjab|rajasthan|bengal|telangana|odisha)\b/i.test(
      text,
    ),
  };

  if (text.length < 20) {
    return {
      recommended_action: 'NEEDS_CLARIFICATION',
      confidence: 0.4,
      objective: 'Clarify the problem so the right action can be chosen.',
      reasoning: ['The description is too short to identify a government department.'],
      alternative_actions: [],
      missing_information: [
        'What information or action you want',
        'The department or service involved',
        'Dates and location where relevant',
      ],
      required_documents: [],
      urgency: 'normal',
      supported: false,
      warnings: ['Please add more detail before continuing.'],
      extracted_facts,
    };
  }

  return {
    recommended_action: 'FILE_RTI',
    confidence: 0.86,
    objective:
      'Obtain the requested information from the concerned public authority under the RTI Act, 2005.',
    reasoning: [
      'The problem relates to a government service or record.',
      'A Right to Information application is the correct legal route.',
    ],
    alternative_actions: ['FIRST_APPEAL', 'LEGAL_NOTICE'],
    missing_information: [],
    required_documents: ['Proof of identity (optional)', 'Application fee / IPO if filing offline'],
    urgency: /urgent|life|threat|emergency/i.test(lower) ? 'high' : 'normal',
    supported: true,
    warnings: [],
    extracted_facts,
  };
}

// ---------------------------------------------------------------------------
// RTI draft generation
// ---------------------------------------------------------------------------
const LANGUAGE_LABELS = {
  english: 'English',
  hindi: 'हिंदी',
  marathi: 'मराठी',
  tamil: 'தமிழ்',
  telugu: 'తెలుగు',
  kannada: 'ಕನ್ನಡ',
  bengali: 'বাংলা',
  gujarati: 'ગુજરાતી',
  punjabi: 'ਪੰਜਾਬੀ',
  malayalam: 'മലയാളം',
  odia: 'ଓଡ଼ିଆ',
};

export const languageLabel = (code) => LANGUAGE_LABELS[code] || 'English';

export function buildRtiDraft({ description = '', department, ministry, state, language = 'english' }) {
  const { department: dept, ministry: min } = classifyDepartment(description, state);
  const authority = department || dept;
  const ministryName = ministry || min;
  const place = state || 'Central Government';
  const date = todayISO();

  return `BEFORE THE PUBLIC INFORMATION OFFICER
Under Section 6(1) of the Right to Information Act, 2005

To,
The Public Information Officer (PIO)
${authority}
${ministryName ? `(${ministryName})` : ''}
${place}

Date: ${date}

Subject: Request for information under the Right to Information Act, 2005 — language: ${languageLabel(
    language,
  )}

Respected Sir/Madam,

1. NAME OF APPLICANT: [Your full name]
2. ADDRESS: [Your full address with PIN code]
3. CONTACT: [Phone number / Email]

4. INFORMATION REQUIRED:
   ${description.trim()}

5. PERIOD TO WHICH THE INFORMATION RELATES:
   [Please specify the relevant period, e.g. "January 2025 to present"]

6. MODE OF ACCESS REQUESTED:
   Certified copies / photocopies of the relevant documents, file notings and correspondence.

7. APPLICATION FEE:
   ₹10 (paid by Indian Postal Order / Court Fee Stamp / Online as applicable).

8. DECLARATION:
   I state that I am a citizen of India and the information sought does not fall
   under any of the exemptions under Section 8 of the RTI Act, 2005.

Yours faithfully,

Signature: ______________________
Name: ___________________________
Date: ${date}

--------------------------------------------------------------------
Note: PIO is required to respond within 30 days (48 hours for matters
concerning the life or liberty of a person) under Section 7(1) of the
RTI Act, 2005.`;
}

// ---------------------------------------------------------------------------
// Legal tools templates (ported from the original backend demo generators).
// ---------------------------------------------------------------------------
function generateSecondAppeal(req) {
  const today = todayISO();
  const reasonMap = {
    no_response:
      'the First Appellate Authority failed to respond within the stipulated 30-day period',
    incomplete:
      'the information provided was incomplete and did not address the specific queries raised',
    denied:
      'the information was denied without citing any valid exemption under Section 8 of the RTI Act, 2005',
    wrong_info: 'the information provided was incorrect and misleading',
    partial:
      'only partial information was furnished, and the remaining queries were not addressed',
    delay: 'the response was provided beyond the statutory 30-day deadline without valid justification',
  };
  const reasonText = reasonMap[req.reason || 'no_response'] || reasonMap.no_response;

  return `Date: ${today}

To,
The Registrar,
Central Information Commission,
August Kranti Bhawan, Bhikaji Cama Place,
New Delhi - 110066

Subject: Second Appeal under Section 19(3) of the Right to Information Act, 2005

Respected Sir/Madam,

The Appellant, ${req.name || '[YOUR NAME]'}, hereby files this Second Appeal under Section 19(3) of the Right to Information Act, 2005 against the order/deemed refusal of the First Appellate Authority.

FACTS OF THE CASE:

1. The Appellant filed an RTI Application dated ${req.rtiDate || '[RTI DATE]'} before the Public Information Officer (PIO) of ${req.department || '[DEPARTMENT NAME]'}, seeking the following information:

   "${req.query || '[YOUR RTI QUERY]'}"

2. The PIO responded / failed to respond within the stipulated 30-day period under Section 7(1) of the RTI Act, 2005.

3. The Appellant filed a First Appeal dated ${req.appealDate || '[FIRST APPEAL DATE]'} before the First Appellate Authority of ${req.department || '[DEPARTMENT NAME]'} under Section 19(1) of the RTI Act, 2005.

4. The First Appeal outcome was unsatisfactory because ${reasonText}.

${req.details ? `5. Additional Facts: ${req.details}` : ''}

GROUNDS FOR SECOND APPEAL:

I. The refusal/non-response violates Section 7(1) of the RTI Act, 2005 which mandates a response within 30 days.
II. No valid exemption under Section 8 of the RTI Act, 2005 was cited to justify denial of information.
III. The Right to Information is a fundamental right under Article 19(1)(a) of the Constitution of India.
IV. The information sought is a matter of public interest and does not fall under any exempted category.

RELIEF SOUGHT:

1. Direct the PIO/First Appellate Authority to provide the complete information as sought in the original RTI application.
2. Impose penalty on the PIO under Section 20(1) of the RTI Act, 2005 for non-compliance.
3. Award compensation to the Appellant for the loss and inconvenience caused.

DECLARATION:

I, ${req.name || '[YOUR NAME]'}, hereby declare that the information given above is true and correct to the best of my knowledge and belief.

Yours sincerely,

${req.name || '[YOUR NAME]'}
Date: ${today}

Enclosures:
1. Copy of original RTI Application
2. Copy of PIO's response (if any)
3. Copy of First Appeal
4. Copy of First Appellate Authority's response (if any)
5. Proof of postal dispatch (tracking receipt)

Note: File this within 90 days of receiving First Appeal response. No filing fee required.`;
}

function generateConsumerComplaint(req) {
  const today = todayISO();
  const typeMap = {
    defective_product: 'defective/sub-standard product',
    service_deficiency: 'deficiency in service',
    refund_denied: 'unfair trade practice (refund/return denied)',
    misleading_ad: 'misleading advertisement',
    overcharging: 'overcharging and unfair trade practice',
    builder_delay: 'deficiency in service (builder delay)',
  };
  const reliefMap = {
    refund: 'full refund of the amount paid',
    replacement: 'replacement of the defective product',
    compensation: 'compensation for the loss suffered',
    all: 'full refund, compensation for mental agony and inconvenience, and cost of litigation',
  };
  const typeText = typeMap[req.type || 'service_deficiency'] || typeMap.service_deficiency;
  const reliefText = reliefMap[req.relief || 'all'] || reliefMap.all;
  const amountLine = req.amount
    ? `Amount Involved: ₹${req.amount}`
    : 'Amount Involved: ₹[AMOUNT]';

  return `BEFORE THE DISTRICT CONSUMER DISPUTES REDRESSAL COMMISSION
[DISTRICT], [STATE]

Consumer Complaint No. ___/${new Date().getFullYear()}

IN THE MATTER OF:

${req.name || '[COMPLAINANT NAME]'}
${req.address || '[YOUR ADDRESS]'}
                                        ...COMPLAINANT

VERSUS

${req.company || '[COMPANY NAME]'}
[Registered Office Address]
                                        ...OPPOSITE PARTY

CONSUMER COMPLAINT UNDER SECTION 35 OF THE CONSUMER PROTECTION ACT, 2019

To,
The Honourable President & Members,
District Consumer Disputes Redressal Commission,
[Your District]

MOST RESPECTFULLY SUBMITTED:

1. PARTIES:
   The Complainant, ${req.name || '[YOUR NAME]'}, is a consumer as defined under Section 2(7) of the Consumer Protection Act, 2019.
   The Opposite Party, ${req.company || '[COMPANY NAME]'}, is engaged in business/trade and falls within the ambit of Section 2(47) of the Act.

2. FACTS:
   ${req.description || '[YOUR PROBLEM DESCRIPTION]'}

   ${amountLine}
   Date of Transaction: ${req.date || '[DATE]'}

3. CAUSE OF ACTION:
   This complaint is filed for ${typeText} against the Opposite Party.

4. LEGAL GROUND:
   Under Section 2(11) of the Consumer Protection Act, 2019, the act of the Opposite Party amounts to "deficiency in service" / "unfair trade practice."

5. RELIEF SOUGHT:
   In view of the above facts, it is humbly prayed that this Hon'ble Commission may be pleased to:
   a) Direct the Opposite Party to provide ${reliefText}
   b) Award compensation for mental agony, harassment, and inconvenience
   c) Award litigation costs
   d) Any other relief deemed fit and proper

VERIFICATION:
I, ${req.name || '[YOUR NAME]'}, the Complainant above named, do hereby verify that the contents of the above complaint are true and correct to the best of my knowledge and belief.

Date: ${today}
Place: [YOUR CITY]

${req.name || '[YOUR NAME]'}
(Complainant)

Enclosures:
1. Invoice/Receipt
2. Correspondence with Opposite Party
3. Any warranty card / service agreement
4. Screenshots / evidence of the defect

File online at: https://edaakhil.nic.in`;
}

function generateLegalNotice(req) {
  const today = todayISO();
  const sectionMap = {
    rent_deposit:
      'Section 106 of Transfer of Property Act, 1882 and Section 23 of Indian Contract Act, 1872',
    property_dispute: 'Section 5 of Specific Relief Act, 1963',
    builder_delay: 'RERA Act 2016 Section 18, Consumer Protection Act 2019',
    money_recovery: 'Order 37 CPC, Section 138 Negotiable Instruments Act',
    cheque_bounce: 'Section 138/139/141 of Negotiable Instruments Act, 1881',
    employment: 'Payment of Wages Act 1936, Industrial Disputes Act 1947',
    contract_breach: 'Section 73 and 74 of Indian Contract Act, 1872',
  };
  const section = sectionMap[req.type || 'contract_breach'] || 'Indian Contract Act, 1872';

  return `LEGAL NOTICE

Date: ${today}

To,
${req.recipient || '[RECIPIENT NAME]'}
[Recipient's Address]

Subject: Legal Notice under ${section}

Sir/Madam,

Under instructions from and on behalf of my client, ${req.sender || '[SENDER NAME]'}, I hereby give you the following LEGAL NOTICE:

1. BACKGROUND:
${req.description || '[ISSUE DESCRIPTION]'}

${req.amount ? `2. AMOUNT IN DISPUTE: ₹${req.amount}/-` : ''}

3. LEGAL POSITION:
Your acts/omissions as described above are illegal, unjust, and in violation of ${section}. My client has suffered significant loss, inconvenience, and mental agony on account of your unlawful conduct.

4. DEMAND:
You are hereby called upon to:
a) Immediately comply with your legal obligations and remedy the grievance caused to my client
${req.amount ? `b) Pay the sum of ₹${req.amount}/- due to my client within 15 days of receipt of this notice` : 'b) Comply with your legal obligations within 15 days of receipt of this notice'}
c) Provide written confirmation of compliance within the said period

5. CONSEQUENCE OF NON-COMPLIANCE:
Please note that if you fail to comply with the above demands within 15 (FIFTEEN) days from the date of receipt of this notice, my client will be constrained to initiate appropriate legal proceedings against you before the competent court/forum, at your risk, cost, and consequences.

This Notice is without prejudice to any other rights and remedies available to my client.

Yours faithfully,

${req.sender || '[SENDER NAME]'}
Address: [YOUR FULL ADDRESS]
Date: ${today}

Note: Send via Registered Post with Acknowledgement Due (RPAD)`;
}

function generateLabourComplaint(req) {
  const today = todayISO();
  const actMap = {
    salary_unpaid: 'Section 15 of Payment of Wages Act, 1936',
    wrongful_termination: 'Section 25F of Industrial Disputes Act, 1947',
    pf_not_deposited:
      "Section 14A/14B of Employees' Provident Funds and Miscellaneous Provisions Act, 1952",
    esi_not_provided: 'Section 85 of Employees State Insurance Act, 1948',
    overtime_unpaid: 'Section 59 of Factories Act, 1948',
    forced_resignation: 'Section 2(oo) of Industrial Disputes Act',
    gratuity_denied: 'Section 4 of Payment of Gratuity Act, 1972',
  };
  const act = actMap[req.type || 'salary_unpaid'] || 'Industrial Disputes Act, 1947';

  return `Date: ${today}

To,
The Labour Commissioner,
Office of the Labour Commissioner,
${req.state || '[YOUR STATE]'} Government,
[District Office Address]

Subject: Formal Complaint against ${req.employer || '[EMPLOYER NAME]'} — Violation of ${act}

Respected Sir/Madam,

I, ${req.employeeName || req.name || '[YOUR NAME]'}, am filing this formal complaint against my employer, ${req.employer || '[EMPLOYER NAME]'}, for the following:

DETAILS OF EMPLOYMENT:
- Employee Name: ${req.employeeName || req.name || '[YOUR NAME]'}
- Employer/Company: ${req.employer || '[EMPLOYER NAME]'}
- Nature of Employment: [Designation/Role]
- Period of Employment: [Joining Date] to [Last Working Date / Present]

NATURE OF COMPLAINT:
${req.description || '[DETAILED DESCRIPTION OF THE PROBLEM]'}

${req.amount ? `Amount Owed: ₹${req.amount}/-` : ''}

LEGAL VIOLATIONS:
The conduct of the employer is in violation of:
1. ${act}
2. [Applicable State Labour Laws]
3. Any relevant provisions of the Minimum Wages Act, 1948

RELIEF SOUGHT:
1. Immediate inquiry into the above complaint
${req.amount ? `2. Direction to the employer to pay ₹${req.amount}/- along with applicable interest` : '2. Direction to the employer to comply with applicable labour laws'}
3. Appropriate penalty action against the employer under relevant laws
4. Any other relief deemed fit by this office

DECLARATION:
I hereby declare that the information provided above is true and correct to the best of my knowledge and belief.

Yours faithfully,

${req.employeeName || req.name || '[YOUR NAME]'}
Address: [YOUR FULL ADDRESS]
Mobile: [YOUR PHONE]
Date: ${today}

Enclosures:
1. Copy of Appointment Letter / Offer Letter
2. Salary Slips (if available)
3. Bank Statements showing salary credits/non-credits
4. Any written communication with employer
5. Employee ID / Joining Letter

For PF complaints, also visit: https://epfindia.gov.in`;
}

/**
 * Generate a legal document draft.
 * `payload.tool` = second_appeal | consumer_complaint | legal_notice | labour_complaint
 */
export function generateLegalDraft(payload = {}) {
  const tool = payload.tool;
  let draft;

  if (tool === 'second_appeal') {
    if (!payload.query || !payload.department) {
      throw new Error('Department and RTI query are required');
    }
    draft = generateSecondAppeal(payload);
  } else if (tool === 'consumer_complaint') {
    if (!payload.company || !payload.description) {
      throw new Error('Company name and description are required');
    }
    draft = generateConsumerComplaint(payload);
  } else if (tool === 'legal_notice') {
    if (!payload.sender || !payload.recipient || !payload.description) {
      throw new Error('Sender, recipient, and description are required');
    }
    draft = generateLegalNotice(payload);
  } else if (tool === 'labour_complaint') {
    if (!(payload.employer || payload.employerName) || !payload.description) {
      throw new Error('Employer name and description are required');
    }
    draft = generateLabourComplaint(payload);
  } else {
    throw new Error(`Unknown tool: ${tool}`);
  }

  draft +=
    '\n\n*** IMPORTANT NOTE ***\nThis is a demo-generated document and has not been reviewed by a legal professional. It is provided for educational purposes only.';
  return draft;
}
