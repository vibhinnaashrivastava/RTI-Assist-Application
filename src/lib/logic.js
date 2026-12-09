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

// Full RTI application templates, one per supported draft language. Keeping the
// legal wording here (instead of only translating a label) is what makes the
// generated document genuinely multilingual.
const RTI_TEMPLATES = {
  english: {
    title: 'BEFORE THE PUBLIC INFORMATION OFFICER',
    act: 'Under Section 6(1) of the Right to Information Act, 2005',
    to: 'To,',
    pio: 'The Public Information Officer (PIO)',
    date: 'Date',
    subject: 'Subject: Request for information under the Right to Information Act, 2005',
    salutation: 'Respected Sir/Madam,',
    name: 'NAME OF APPLICANT',
    address: 'ADDRESS',
    contact: 'CONTACT',
    info: 'INFORMATION REQUIRED',
    period: 'PERIOD TO WHICH THE INFORMATION RELATES',
    periodHint: '[Please specify the relevant period, e.g. "January 2025 to present"]',
    mode: 'MODE OF ACCESS REQUESTED',
    modeValue:
      'Certified copies / photocopies of the relevant documents, file notings and correspondence.',
    fee: 'APPLICATION FEE',
    feeValue: '₹10 (paid by Indian Postal Order / Court Fee Stamp / Online as applicable).',
    declaration: 'DECLARATION',
    declarationValue:
      'I state that I am a citizen of India and the information sought does not fall under any of the exemptions under Section 8 of the RTI Act, 2005.',
    namePlaceholder: '[Your full name]',
    addressPlaceholder: '[Your full address with PIN code]',
    contactPlaceholder: '[Phone number / Email]',
    yours: 'Yours faithfully,',
    signature: 'Signature',
    fullName: 'Name',
    note: 'Note: PIO is required to respond within 30 days (48 hours for matters concerning the life or liberty of a person) under Section 7(1) of the RTI Act, 2005.',
    central: 'Central Government',
  },
  hindi: {
    title: 'लोक सूचना अधिकारी के समक्ष',
    act: 'सूचना का अधिकार अधिनियम, 2005 की धारा 6(1) के अंतर्गत',
    to: 'सेवा में,',
    pio: 'लोक सूचना अधिकारी (PIO)',
    date: 'दिनांक',
    subject: 'विषय: सूचना का अधिकार अधिनियम, 2005 के अंतर्गत सूचना हेतु अनुरोध',
    salutation: 'आदरणीय महोदय/महोदया,',
    name: 'आवेदक का नाम',
    address: 'पता',
    contact: 'संपर्क',
    info: 'अभीष्ट सूचना',
    period: 'सूचना से संबंधित अवधि',
    periodHint: '[कृपया संबंधित अवधि बताएं, जैसे "जनवरी 2025 से आज तक"]',
    mode: 'सूचना प्राप्त करने का माध्यम',
    modeValue: 'संबंधित दस्तावेजों, फाइल नोटिंग्स और पत्राचार की प्रमाणित प्रतियां / फोटोकॉपी।',
    fee: 'आवेदन शुल्क',
    feeValue: '₹10 (भारतीय डाक आदेश / न्यायालय शुल्क टिकट / ऑनलाइन के माध्यम से, यथानुसार)।',
    declaration: 'घोषणा',
    declarationValue:
      'मैं घोषित करता/करती हूं कि मैं भारत का नागरिक हूं और मांगी गई सूचना सूचना का अधिकार अधिनियम, 2005 की धारा 8 के अंतर्गत किसी भी छूट में नहीं आती है।',
    namePlaceholder: '[आपका पूरा नाम]',
    addressPlaceholder: '[पिन कोड सहित आपका पूरा पता]',
    contactPlaceholder: '[फोन नंबर / ईमेल]',
    yours: 'भवदीय,',
    signature: 'हस्ताक्षर',
    fullName: 'नाम',
    note: 'नोट: सूचना का अधिकार अधिनियम, 2005 की धारा 7(1) के अंतर्गत लोक सूचना अधिकारी को 30 दिनों के भीतर (किसी व्यक्ति के जीवन या स्वतंत्रता से संबंधित मामलों में 48 घंटों के भीतर) उत्तर देना आवश्यक है।',
    central: 'केंद्र सरकार',
  },
  marathi: {
    title: 'लोक माहिती अधिकाऱ्यांसमोर',
    act: 'माहितीचा अधिकार अधिनियम, 2005 च्या कलम 6(1) अंतर्गत',
    to: 'सेवेसी,',
    pio: 'लोक माहिती अधिकारी (PIO)',
    date: 'दिनांक',
    subject: 'विषय: माहितीचा अधिकार अधिनियम, 2005 अंतर्गत माहिती मागण्यासाठी विनंती',
    salutation: 'आदरणीय महोदय/महोदया,',
    name: 'अर्जदाराचे नाव',
    address: 'पत्ता',
    contact: 'संपर्क',
    info: 'आवश्यक माहिती',
    period: 'माहितीशी संबंधित कालावधी',
    periodHint: '[कृपया संबंधित कालावधी नमूद करा, उदा. "जानेवारी 2025 ते आजपर्यंत"]',
    mode: 'माहिती मिळवण्याची पद्धत',
    modeValue: 'संबंधित कागदपत्रे, फाइल नोंदी आणि पत्रव्यवहाराच्या प्रमाणित प्रती / छायाप्रती.',
    fee: 'अर्ज शुल्क',
    feeValue: '₹10 (भारतीय पोस्टल ऑर्डर / न्यायालय शुल्क मुद्रांक / ऑनलाइन, यथानुसार).',
    declaration: 'घोषणा',
    declarationValue:
      'मी घोषित करतो/करते की मी भारताचा नागरिक आहे आणि मागितलेली माहिती माहितीचा अधिकार अधिनियम, 2005 च्या कलम 8 अंतर्गत कोणत्याही सूटमध्ये येत नाही.',
    namePlaceholder: '[तुमचे पूर्ण नाव]',
    addressPlaceholder: '[पिन कोडसह तुमचा पूर्ण पत्ता]',
    contactPlaceholder: '[फोन नंबर / ईमेल]',
    yours: 'आपला विश्वासू,',
    signature: 'स्वाक्षरी',
    fullName: 'नाव',
    note: 'सूचना: माहितीचा अधिकार अधिनियम, 2005 च्या कलम 7(1) अंतर्गत लोक माहिती अधिकाऱ्याने 30 दिवसांत (व्यक्तीच्या जीवन किंवा स्वातंत्र्याशी संबंधित बाबींमध्ये 48 तासांत) उत्तर देणे आवश्यक आहे.',
    central: 'केंद्र सरकार',
  },
  tamil: {
    title: 'பொது தகவல் அதிகாரி முன்',
    act: 'தகவல் அறியும் உரிமைச் சட்டம், 2005 பிரிவு 6(1) இன் கீழ்',
    to: 'பணிவுடன்,',
    pio: 'பொது தகவல் அதிகாரி (PIO)',
    date: 'தேதி',
    subject: 'பொருள்: தகவல் அறியும் உரிமைச் சட்டம், 2005 இன் கீழ் தகவல் கோரும் விண்ணப்பம்',
    salutation: 'மதிப்பிற்குரிய ஐயா/அம்மா,',
    name: 'விண்ணப்பதாரர் பெயர்',
    address: 'முகவரி',
    contact: 'தொடர்பு',
    info: 'தேவையான தகவல்',
    period: 'தகவல் தொடர்புடைய காலம்',
    periodHint: '[தயவுசெய்து தொடர்புடைய காலத்தைக் குறிப்பிடவும், எ.கா. "ஜனவரி 2025 முதல் இன்று வரை"]',
    mode: 'தகவல் பெறும் முறை',
    modeValue: 'தொடர்புடைய ஆவணங்கள், கோப்பு குறிப்புகள் மற்றும் கடிதப் பரிமாற்றங்களின் சான்றளிக்கப்பட்ட நகல்கள் / நகலெடுகள்.',
    fee: 'விண்ணப்பக் கட்டணம்',
    feeValue: '₹10 (இந்திய அஞ்சல் ஆணை / நீதிமன்றக் கட்டண முத்திரை / ஆன்லைன், பொருந்தும் வகையில்).',
    declaration: 'உறுதிமொழி',
    declarationValue:
      'நான் இந்தியக் குடிமகன்/குடிமகள் என்றும், கோரப்பட்ட தகவல் தகவல் அறியும் உரிமைச் சட்டம், 2005 பிரிவு 8 இன் கீழ் எந்த விலக்கிற்கும் உட்படாது என்றும் உறுதியளிக்கிறேன்.',
    namePlaceholder: '[உங்கள் முழுப் பெயர்]',
    addressPlaceholder: '[அஞ்சல் குறியீட்டுடன் உங்கள் முழு முகவரி]',
    contactPlaceholder: '[தொலைபேசி எண் / மின்னஞ்சல்]',
    yours: 'இப்படிக்கு,',
    signature: 'கையொப்பம்',
    fullName: 'பெயர்',
    note: 'குறிப்பு: தகவல் அறியும் உரிமைச் சட்டம், 2005 பிரிவு 7(1) இன் கீழ், பொது தகவல் அதிகாரி 30 நாட்களுக்குள் (ஒரு நபரின் உயிர் அல்லது சுதந்திரம் தொடர்பான விஷயங்களில் 48 மணி நேரத்திற்குள்) பதிலளிக்க வேண்டும்.',
    central: 'மத்திய அரசு',
  },
  telugu: {
    title: 'ప్రజా సమాచార అధికారి ఎదుట',
    act: 'సమాచార హక్కు చట్టం, 2005 లోని సెక్షన్ 6(1) కింద',
    to: 'సేవలో,',
    pio: 'ప్రజా సమాచార అధికారి (PIO)',
    date: 'తేదీ',
    subject: 'విషయం: సమాచార హక్కు చట్టం, 2005 కింద సమాచారం కోరుతూ దరఖాస్తు',
    salutation: 'గౌరవనీయులైన సర్/మేడమ్,',
    name: 'దరఖాస్తుదారు పేరు',
    address: 'చిరునామా',
    contact: 'సంప్రదింపు',
    info: 'కోరిన సమాచారం',
    period: 'సమాచారానికి సంబంధించిన కాలం',
    periodHint: '[దయచేసి సంబంధిత కాలాన్ని పేర్కొనండి, ఉదా. "జనవరి 2025 నుండి ఈరోజు వరకు"]',
    mode: 'సమాచారం పొందే విధానం',
    modeValue: 'సంబంధిత పత్రాలు, ఫైల్ నోటింగ్‌లు మరియు ఉత్తరప్రత్యుత్తరాల ధృవీకరించిన ప్రతులు / ఫోటోకాపీలు.',
    fee: 'దరఖాస్తు రుసుము',
    feeValue: '₹10 (ఇండియన్ పోస్టల్ ఆర్డర్ / కోర్టు ఫీజు స్టాంప్ / ఆన్‌లైన్ ద్వారా, వర్తించిన విధంగా).',
    declaration: 'ప్రకటన',
    declarationValue:
      'నేను భారత పౌరుడు/పౌరురాలిని అని మరియు కోరిన సమాచారం సమాచార హక్కు చట్టం, 2005 సెక్షన్ 8 కింద ఏ మినహాయింపులోకీ రాదని ప్రకటిస్తున్నాను.',
    namePlaceholder: '[మీ పూర్తి పేరు]',
    addressPlaceholder: '[పిన్ కోడ్‌తో మీ పూర్తి చిరునామా]',
    contactPlaceholder: '[ఫోన్ నంబర్ / ఈమెయిల్]',
    yours: 'భవదీయుడు/భవదీయురాలు,',
    signature: 'సంతకం',
    fullName: 'పేరు',
    note: 'గమనిక: సమాచార హక్కు చట్టం, 2005 సెక్షన్ 7(1) కింద ప్రజా సమాచార అధికారి 30 రోజుల్లో (వ్యక్తి జీవితం లేదా స్వేచ్ఛకు సంబంధించిన విషయాల్లో 48 గంటల్లో) సమాధానం ఇవ్వాలి.',
    central: 'కేంద్ర ప్రభుత్వం',
  },
  kannada: {
    title: 'ಸಾರ್ವಜನಿಕ ಮಾಹಿತಿ ಅಧಿಕಾರಿಯ ಮುಂದೆ',
    act: 'ಮಾಹಿತಿ ಹಕ್ಕು ಅಧಿನಿಯಮ, 2005 ರ ಕಲಂ 6(1) ಅಡಿಯಲ್ಲಿ',
    to: 'ಸೇವೆಯಲ್ಲಿ,',
    pio: 'ಸಾರ್ವಜನಿಕ ಮಾಹಿತಿ ಅಧಿಕಾರಿ (PIO)',
    date: 'ದಿನಾಂಕ',
    subject: 'ವಿಷಯ: ಮಾಹಿತಿ ಹಕ್ಕು ಅಧಿನಿಯಮ, 2005 ಅಡಿಯಲ್ಲಿ ಮಾಹಿತಿ ಕೋರಿ ಅರ್ಜಿ',
    salutation: 'ಗೌರವಾನ್ವಿತ ಸರ್/ಮ್ಯಾಡಮ್,',
    name: 'ಅರ್ಜಿದಾರರ ಹೆಸರು',
    address: 'ವಿಳಾಸ',
    contact: 'ಸಂಪರ್ಕ',
    info: 'ಅಗತ್ಯವಿರುವ ಮಾಹಿತಿ',
    period: 'ಮಾಹಿತಿಗೆ ಸಂಬಂಧಿಸಿದ ಅವಧಿ',
    periodHint: '[ದಯವಿಟ್ಟು ಸಂಬಂಧಿತ ಅವಧಿಯನ್ನು ನಮೂದಿಸಿ, ಉದಾ. "ಜನವರಿ 2025 ರಿಂದ ಇಂದಿನವರೆಗೆ"]',
    mode: 'ಮಾಹಿತಿ ಪಡೆಯುವ ವಿಧಾನ',
    modeValue: 'ಸಂಬಂಧಿತ ದಾಖಲೆಗಳು, ಕಡತ ಟಿಪ್ಪಣಿಗಳು ಮತ್ತು ಪತ್ರವ್ಯವಹಾರದ ಪ್ರಮಾಣೀಕೃತ ಪ್ರತಿಗಳು / ಛಾಯಾಪ್ರತಿಗಳು.',
    fee: 'ಅರ್ಜಿ ಶುಲ್ಕ',
    feeValue: '₹10 (ಭಾರತೀಯ ಅಂಚೆ ಆದೇಶ / ನ್ಯಾಯಾಲಯ ಶುಲ್ಕ ಸ್ಟ್ಯಾಂಪ್ / ಆನ್‌ಲೈನ್ ಮೂಲಕ, ಅನ್ವಯವಾದಂತೆ).',
    declaration: 'ಘೋಷಣೆ',
    declarationValue:
      'ನಾನು ಭಾರತದ ಪ್ರಜೆ ಎಂದು ಮತ್ತು ಕೋರಿದ ಮಾಹಿತಿಯು ಮಾಹಿತಿ ಹಕ್ಕು ಅಧಿನಿಯಮ, 2005 ರ ಕಲಂ 8 ಅಡಿಯಲ್ಲಿ ಯಾವುದೇ ವಿನಾಯಿತಿಗೆ ಒಳಪಡುವುದಿಲ್ಲ ಎಂದು ಘೋಷಿಸುತ್ತೇನೆ.',
    namePlaceholder: '[ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರು]',
    addressPlaceholder: '[ಪಿನ್ ಕೋಡ್ ಸಹಿತ ನಿಮ್ಮ ಪೂರ್ಣ ವಿಳಾಸ]',
    contactPlaceholder: '[ಫೋನ್ ಸಂಖ್ಯೆ / ಇಮೇಲ್]',
    yours: 'ನಿಮ್ಮ ವಿಶ್ವಾಸಿ,',
    signature: 'ಸಹಿ',
    fullName: 'ಹೆಸರು',
    note: 'ಸೂಚನೆ: ಮಾಹಿತಿ ಹಕ್ಕು ಅಧಿನಿಯಮ, 2005 ರ ಕಲಂ 7(1) ಅಡಿಯಲ್ಲಿ ಸಾರ್ವಜನಿಕ ಮಾಹಿತಿ ಅಧಿಕಾರಿಯು 30 ದಿನಗಳ ಒಳಗೆ (ವ್ಯಕ್ತಿಯ ಜೀವನ ಅಥವಾ ಸ್ವಾತಂತ್ರ್ಯಕ್ಕೆ ಸಂಬಂಧಿಸಿದ ವಿಷಯಗಳಲ್ಲಿ 48 ಗಂಟೆಗಳ ಒಳಗೆ) ಉತ್ತರಿಸಬೇಕು.',
    central: 'ಕೇಂದ್ರ ಸರ್ಕಾರ',
  },
  bengali: {
    title: 'জন তথ্য আধিকারিকের সমীপে',
    act: 'তথ্য অধিকার আইন, ২০০৫ এর ধারা ৬(১) অনুযায়ী',
    to: 'সেবায়,',
    pio: 'জন তথ্য আধিকারিক (PIO)',
    date: 'তারিখ',
    subject: 'বিষয়: তথ্য অধিকার আইন, ২০০৫ অনুযায়ী তথ্য প্রার্থনার আবেদন',
    salutation: 'শ্রদ্ধেয় মহোদয়/মহোদয়া,',
    name: 'আবেদনকারীর নাম',
    address: 'ঠিকানা',
    contact: 'যোগাযোগ',
    info: 'প্রার্থিত তথ্য',
    period: 'তথ্য সম্পর্কিত সময়কাল',
    periodHint: '[অনুগ্রহ করে সংশ্লিষ্ট সময়কাল উল্লেখ করুন, যেমন "জানুয়ারি ২০২৫ থেকে আজ পর্যন্ত"]',
    mode: 'তথ্য পাওয়ার পদ্ধতি',
    modeValue: 'সংশ্লিষ্ট নথি, ফাইল নোটিং এবং পত্রালাপের প্রত্যয়িত কপি / ফটোকপি।',
    fee: 'আবেদন ফি',
    feeValue: '₹১০ (ভারতীয় ডাক আদেশ / আদালত ফি স্ট্যাম্প / অনলাইন, প্রযোজ্য অনুযায়ী)।',
    declaration: 'ঘোষণা',
    declarationValue:
      'আমি ঘোষণা করছি যে আমি ভারতের নাগরিক এবং প্রার্থিত তথ্য তথ্য অধিকার আইন, ২০০৫ এর ধারা ৮ এর অধীন কোনো ছাড়ের মধ্যে পড়ে না।',
    namePlaceholder: '[আপনার পূর্ণ নাম]',
    addressPlaceholder: '[পিন কোড সহ আপনার পূর্ণ ঠিকানা]',
    contactPlaceholder: '[ফোন নম্বর / ইমেল]',
    yours: 'বিনীত,',
    signature: 'স্বাক্ষর',
    fullName: 'নাম',
    note: 'দ্রষ্টব্য: তথ্য অধিকার আইন, ২০০৫ এর ধারা ৭(১) অনুযায়ী জন তথ্য আধিকারিককে ৩০ দিনের মধ্যে (কোনো ব্যক্তির জীবন বা স্বাধীনতা সম্পর্কিত বিষয়ে ৪৮ ঘণ্টার মধ্যে) উত্তর দিতে হবে।',
    central: 'কেন্দ্রীয় সরকার',
  },
  gujarati: {
    title: 'જાહેર માહિતી અધિકારી સમક્ષ',
    act: 'માહિતી અધિકાર અધિનિયમ, 2005 ની કલમ 6(1) હેઠળ',
    to: 'સેવામાં,',
    pio: 'જાહેર માહિતી અધિકારી (PIO)',
    date: 'તારીખ',
    subject: 'વિષય: માહિતી અધિકાર અધિનિયમ, 2005 હેઠળ માહિતી માટે અરજી',
    salutation: 'આદરણીય સર/મેડમ,',
    name: 'અરજદારનું નામ',
    address: 'સરનામું',
    contact: 'સંપર્ક',
    info: 'જરૂરી માહિતી',
    period: 'માહિતી સંબંધિત સમયગાળો',
    periodHint: '[કૃપા કરીને સંબંધિત સમયગાળો જણાવો, જેમ કે "જાન્યુઆરી 2025 થી આજ સુધી"]',
    mode: 'માહિતી મેળવવાની રીત',
    modeValue: 'સંબંધિત દસ્તાવેજો, ફાઇલ નોંધો અને પત્રવ્યવહારની પ્રમાણિત નકલો / ફોટોકોપી.',
    fee: 'અરજી ફી',
    feeValue: '₹10 (ભારતીય ટપાલ આદેશ / અદાલત ફી સ્ટેમ્પ / ઓનલાઇન, લાગુ પ્રમાણે).',
    declaration: 'ઘોષણા',
    declarationValue:
      'હું ઘોષણા કરું છું કે હું ભારતનો નાગરિક છું અને માંગવામાં આવેલી માહિતી માહિતી અધિકાર અધિનિયમ, 2005 ની કલમ 8 હેઠળ કોઈપણ છૂટમાં આવતી નથી.',
    namePlaceholder: '[તમારું પૂરું નામ]',
    addressPlaceholder: '[પિન કોડ સાથે તમારું પૂરું સરનામું]',
    contactPlaceholder: '[ફોન નંબર / ઈમેલ]',
    yours: 'ભવદીય,',
    signature: 'સહી',
    fullName: 'નામ',
    note: 'નોંધ: માહિતી અધિકાર અધિનિયમ, 2005 ની કલમ 7(1) હેઠળ જાહેર માહિતી અધિકારીએ 30 દિવસમાં (વ્યક્તિના જીવન અથવા સ્વતંત્રતા સંબંધિત બાબતોમાં 48 કલાકમાં) જવાબ આપવો આવશ્યક છે.',
    central: 'કેન્દ્ર સરકાર',
  },
  punjabi: {
    title: 'ਜਨ ਸੂਚਨਾ ਅਧਿਕਾਰੀ ਦੇ ਸਾਹਮਣੇ',
    act: 'ਸੂਚਨਾ ਦਾ ਅਧਿਕਾਰ ਐਕਟ, 2005 ਦੀ ਧਾਰਾ 6(1) ਅਧੀਨ',
    to: 'ਸੇਵਾ ਵਿੱਚ,',
    pio: 'ਜਨ ਸੂਚਨਾ ਅਧਿਕਾਰੀ (PIO)',
    date: 'ਤਾਰੀਖ',
    subject: 'ਵਿਸ਼ਾ: ਸੂਚਨਾ ਦਾ ਅਧਿਕਾਰ ਐਕਟ, 2005 ਅਧੀਨ ਸੂਚਨਾ ਲਈ ਬੇਨਤੀ',
    salutation: 'ਸਤਿਕਾਰਯੋਗ ਮਹੋਦਯ/ਮਹੋਦਯਾ,',
    name: 'ਬਿਨੈਕਾਰ ਦਾ ਨਾਮ',
    address: 'ਪਤਾ',
    contact: 'ਸੰਪਰਕ',
    info: 'ਲੋੜੀਂਦੀ ਸੂਚਨਾ',
    period: 'ਸੂਚਨਾ ਨਾਲ ਸੰਬੰਧਿਤ ਸਮਾਂ',
    periodHint: '[ਕਿਰਪਾ ਕਰਕੇ ਸੰਬੰਧਿਤ ਸਮਾਂ ਦੱਸੋ, ਜਿਵੇਂ "ਜਨਵਰੀ 2025 ਤੋਂ ਅੱਜ ਤੱਕ"]',
    mode: 'ਸੂਚਨਾ ਪ੍ਰਾਪਤ ਕਰਨ ਦਾ ਤਰੀਕਾ',
    modeValue: 'ਸੰਬੰਧਿਤ ਦਸਤਾਵੇਜ਼ਾਂ, ਫਾਈਲ ਨੋਟਿੰਗਾਂ ਅਤੇ ਪੱਤਰ ਵਿਹਾਰ ਦੀਆਂ ਪ੍ਰਮਾਣਿਤ ਕਾਪੀਆਂ / ਫੋਟੋਕਾਪੀਆਂ।',
    fee: 'ਅਰਜ਼ੀ ਫੀਸ',
    feeValue: '₹10 (ਭਾਰਤੀ ਡਾਕ ਆਦੇਸ਼ / ਅਦਾਲਤ ਫੀਸ ਸਟੈਂਪ / ਆਨਲਾਈਨ, ਲਾਗੂ ਅਨੁਸਾਰ)।',
    declaration: 'ਘੋਸ਼ਣਾ',
    declarationValue:
      'ਮੈਂ ਘੋਸ਼ਣਾ ਕਰਦਾ/ਕਰਦੀ ਹਾਂ ਕਿ ਮੈਂ ਭਾਰਤ ਦਾ ਨਾਗਰਿਕ ਹਾਂ ਅਤੇ ਮੰਗੀ ਗਈ ਸੂਚਨਾ ਸੂਚਨਾ ਦਾ ਅਧਿਕਾਰ ਐਕਟ, 2005 ਦੀ ਧਾਰਾ 8 ਅਧੀਨ ਕਿਸੇ ਵੀ ਛੋਟ ਵਿੱਚ ਨਹੀਂ ਆਉਂਦੀ।',
    namePlaceholder: '[ਤੁਹਾਡਾ ਪੂਰਾ ਨਾਮ]',
    addressPlaceholder: '[ਪਿੰਨ ਕੋਡ ਸਮੇਤ ਤੁਹਾਡਾ ਪੂਰਾ ਪਤਾ]',
    contactPlaceholder: '[ਫੋਨ ਨੰਬਰ / ਈਮੇਲ]',
    yours: 'ਭਵਦੀਯ,',
    signature: 'ਦਸਤਖਤ',
    fullName: 'ਨਾਮ',
    note: 'ਨੋਟ: ਸੂਚਨਾ ਦਾ ਅਧਿਕਾਰ ਐਕਟ, 2005 ਦੀ ਧਾਰਾ 7(1) ਅਧੀਨ ਜਨ ਸੂਚਨਾ ਅਧਿਕਾਰੀ ਨੂੰ 30 ਦਿਨਾਂ ਅੰਦਰ (ਕਿਸੇ ਵਿਅਕਤੀ ਦੀ ਜ਼ਿੰਦਗੀ ਜਾਂ ਆਜ਼ਾਦੀ ਨਾਲ ਸੰਬੰਧਿਤ ਮਾਮਲਿਆਂ ਵਿੱਚ 48 ਘੰਟਿਆਂ ਅੰਦਰ) ਜਵਾਬ ਦੇਣਾ ਲਾਜ਼ਮੀ ਹੈ।',
    central: 'ਕੇਂਦਰ ਸਰਕਾਰ',
  },
  malayalam: {
    title: 'പൊതു വിവരാവകാശ ഉദ്യോഗസ്ഥന്റെ മുമ്പാകെ',
    act: 'വിവരാവകാശ നിയമം, 2005-ലെ വകുപ്പ് 6(1) പ്രകാരം',
    to: 'ബഹുമാനപ്പെട്ട,',
    pio: 'പൊതു വിവരാവകാശ ഉദ്യോഗസ്ഥൻ (PIO)',
    date: 'തീയതി',
    subject: 'വിഷയം: വിവരാവകാശ നിയമം, 2005 പ്രകാരം വിവരം ആവശ്യപ്പെട്ടുള്ള അപേക്ഷ',
    salutation: 'ബഹുമാനപ്പെട്ട സർ/മാഡം,',
    name: 'അപേക്ഷകന്റെ പേര്',
    address: 'വിലാസം',
    contact: 'ബന്ധപ്പെടാനുള്ള വിവരം',
    info: 'ആവശ്യമായ വിവരം',
    period: 'വിവരവുമായി ബന്ധപ്പെട്ട കാലയളവ്',
    periodHint: '[ബന്ധപ്പെട്ട കാലയളവ് രേഖപ്പെടുത്തുക, ഉദാ. "ജനുവരി 2025 മുതൽ ഇന്നുവരെ"]',
    mode: 'വിവരം ലഭിക്കേണ്ട മാർഗം',
    modeValue: 'ബന്ധപ്പെട്ട രേഖകൾ, ഫയൽ കുറിപ്പുകൾ, കത്തിടപാടുകൾ എന്നിവയുടെ സാക്ഷ്യപ്പെടുത്തിയ പകർപ്പുകൾ / ഫോട്ടോകോപ്പികൾ.',
    fee: 'അപേക്ഷ ഫീസ്',
    feeValue: '₹10 (ഇന്ത്യൻ തപാൽ ഓർഡർ / കോടതി ഫീ സ്റ്റാമ്പ് / ഓൺലൈൻ, ബാധകമായത് പോലെ).',
    declaration: 'പ്രഖ്യാപനം',
    declarationValue:
      'ഞാൻ ഇന്ത്യൻ പൗരനാണ്/പൗരയാണ് എന്നും, ആവശ്യപ്പെട്ട വിവരം വിവരാവകാശ നിയമം, 2005-ലെ വകുപ്പ് 8 പ്രകാരമുള്ള ഒരു ഒഴിവുകഴിവിന്റെയും പരിധിയിൽ വരുന്നില്ല എന്നും പ്രഖ്യാപിക്കുന്നു.',
    namePlaceholder: '[നിങ്ങളുടെ മുഴുവൻ പേര്]',
    addressPlaceholder: '[പിൻ കോഡ് സഹിതം നിങ്ങളുടെ മുഴുവൻ വിലാസം]',
    contactPlaceholder: '[ഫോൺ നമ്പർ / ഇമെയിൽ]',
    yours: 'വിശ്വസ്തതയോടെ,',
    signature: 'ഒപ്പ്',
    fullName: 'പേര്',
    note: 'കുറിപ്പ്: വിവരാവകാശ നിയമം, 2005-ലെ വകുപ്പ് 7(1) പ്രകാരം പൊതു വിവരാവകാശ ഉദ്യോഗസ്ഥൻ 30 ദിവസത്തിനുള്ളിൽ (ഒരു വ്യക്തിയുടെ ജീവനോ സ്വാതന്ത്ര്യമോ സംബന്ധിച്ച കാര്യങ്ങളിൽ 48 മണിക്കൂറിനുള്ളിൽ) മറുപടി നൽകണം.',
    central: 'കേന്ദ്ര സർക്കാർ',
  },
  odia: {
    title: 'ଜନ ସୂଚନା ଅଧିକାରୀଙ୍କ ସମ୍ମୁଖରେ',
    act: 'ସୂଚନା ଅଧିକାର ଅଧିନିୟମ, 2005 ର ଧାରା 6(1) ଅନୁଯାୟୀ',
    to: 'ସେବାରେ,',
    pio: 'ଜନ ସୂଚନା ଅଧିକାରୀ (PIO)',
    date: 'ତାରିଖ',
    subject: 'ବିଷୟ: ସୂଚନା ଅଧିକାର ଅଧିନିୟମ, 2005 ଅନୁଯାୟୀ ସୂଚନା ପାଇଁ ଆବେଦନ',
    salutation: 'ମାନ୍ୟବର ସର/ମ୍ୟାଡାମ,',
    name: 'ଆବେଦନକାରୀଙ୍କ ନାମ',
    address: 'ଠିକଣା',
    contact: 'ଯୋଗାଯୋଗ',
    info: 'ଆବଶ୍ୟକ ସୂଚନା',
    period: 'ସୂଚନା ସମ୍ବନ୍ଧୀୟ ଅବଧି',
    periodHint: '[ଦୟାକରି ସମ୍ବନ୍ଧିତ ଅବଧି ଉଲ୍ଲେଖ କରନ୍ତୁ, ଯେପରି "ଜାନୁଆରୀ 2025 ରୁ ଆଜି ପର୍ଯ୍ୟନ୍ତ"]',
    mode: 'ସୂଚନା ପାଇବାର ଉପାୟ',
    modeValue: 'ସମ୍ବନ୍ଧିତ ଦଲିଲ, ଫାଇଲ ଟିପ୍ପଣୀ ଏବଂ ଚିଠିପତ୍ରର ପ୍ରମାଣିତ ନକଲ / ଫଟୋକପି।',
    fee: 'ଆବେଦନ ଫି',
    feeValue: '₹10 (ଭାରତୀୟ ଡାକ ଆଦେଶ / କୋର୍ଟ ଫି ଷ୍ଟାମ୍ପ / ଅନଲାଇନ, ପ୍ରଯୁଜ୍ୟ ଅନୁଯାୟୀ)।',
    declaration: 'ଘୋଷଣା',
    declarationValue:
      'ମୁଁ ଘୋଷଣା କରୁଛି ଯେ ମୁଁ ଭାରତର ନାଗରିକ ଏବଂ ଅନୁରୋଧିତ ସୂଚନା ସୂଚନା ଅଧିକାର ଅଧିନିୟମ, 2005 ର ଧାରା 8 ଅଧୀନରେ କୌଣସି ରିହାତି ମଧ୍ୟରେ ଆସେ ନାହିଁ।',
    namePlaceholder: '[ଆପଣଙ୍କ ସମ୍ପୂର୍ଣ୍ଣ ନାମ]',
    addressPlaceholder: '[ପିନ କୋଡ ସହିତ ଆପଣଙ୍କ ସମ୍ପୂର୍ଣ୍ଣ ଠିକଣା]',
    contactPlaceholder: '[ଫୋନ ନମ୍ବର / ଇମେଲ]',
    yours: 'ଭବଦୀୟ,',
    signature: 'ଦସ୍ତଖତ',
    fullName: 'ନାମ',
    note: 'ଟିପ୍ପଣୀ: ସୂଚନା ଅଧିକାର ଅଧିନିୟମ, 2005 ର ଧାରା 7(1) ଅଧୀନରେ ଜନ ସୂଚନା ଅଧିକାରୀ 30 ଦିନ ମଧ୍ୟରେ (ଜଣେ ବ୍ୟକ୍ତିର ଜୀବନ କିମ୍ବା ସ୍ୱାଧୀନତା ସମ୍ବନ୍ଧୀୟ ମାମଲାରେ 48 ଘଣ୍ଟା ମଧ୍ୟରେ) ଉତ୍ତର ଦେବା ଆବଶ୍ୟକ।',
    central: 'କେନ୍ଦ୍ର ସରକାର',
  },
};

export function buildRtiDraft({ description = '', department, ministry, state, language = 'english' }) {
  const t = RTI_TEMPLATES[language] || RTI_TEMPLATES.english;
  const { department: dept, ministry: min } = classifyDepartment(description, state);
  const authority = department || dept;
  const ministryName = ministry || min;
  const place = state || t.central;
  const date = todayISO();

  const authorityBlock = [t.pio, authority, ministryName ? `(${ministryName})` : '', place]
    .filter(Boolean)
    .join('\n');

  return `${t.title}
${t.act}

${t.to}
${authorityBlock}

${t.date}: ${date}

${t.subject}

${t.salutation}

1. ${t.name}: ${t.namePlaceholder}
2. ${t.address}: ${t.addressPlaceholder}
3. ${t.contact}: ${t.contactPlaceholder}

4. ${t.info}:
   ${description.trim()}

5. ${t.period}:
   ${t.periodHint}

6. ${t.mode}:
   ${t.modeValue}

7. ${t.fee}:
   ${t.feeValue}

8. ${t.declaration}:
   ${t.declarationValue}

${t.yours}

${t.signature}: ______________________
${t.fullName}: ___________________________
${t.date}: ${date}

--------------------------------------------------------------------
${t.note}`;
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
