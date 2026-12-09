// ---------------------------------------------------------------------------
// Shared UI constants and helpers.
// ---------------------------------------------------------------------------

export const STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const CATEGORIES = [
  'Food & Ration',
  'Land & Revenue',
  'Passport & Visa',
  'Pension & Social Security',
  'Education & Scholarship',
  'Municipal Services',
  'Police',
  'Health',
];

export const LANGUAGES = [
  { code: 'english', label: '🇬🇧 English' },
  { code: 'hindi', label: '🇮🇳 हिंदी' },
  { code: 'marathi', label: 'मराठी' },
  { code: 'tamil', label: 'தமிழ்' },
  { code: 'telugu', label: 'తెలుగు' },
  { code: 'kannada', label: 'ಕನ್ನಡ' },
  { code: 'bengali', label: 'বাংলা' },
  { code: 'gujarati', label: 'ગુજરાતી' },
  { code: 'punjabi', label: 'ਪੰਜਾਬੀ' },
  { code: 'malayalam', label: 'മലയാളം' },
  { code: 'odia', label: 'ଓଡ଼ିଆ' },
];

/** Map backend case status -> friendly citizen-facing label. */
export function getCitizenStatus(status) {
  const map = {
    UNDERSTANDING: 'Understanding your problem',
    ACTION_RECOMMENDED: 'Action recommended',
    ACTION_CONFIRMED: 'Next step confirmed',
    AUTHORITY_RESOLVED: 'Receiving authority identified',
    AUTHORITY_REVIEW_REQUIRED: 'Authority needs review',
    READY_TO_FILE: 'Ready to file',
    FILED: 'Filed',
    AWAITING_RESPONSE: 'Waiting for government response',
    RESPONSE_RECEIVED: 'Response received',
    ANALYSIS_READY: 'Response analyzed',
    APPEAL_RECOMMENDED: 'First appeal recommended',
    APPEAL_CONFIRMED: 'First appeal confirmed',
    CLOSED: 'Closed',
  };
  return map[status] || status;
}

/** Map backend case status -> tracker bucket (pending/filed/received/rejected/closed). */
export function getFrontendStatus(backendStatus) {
  switch (backendStatus) {
    case 'READY_TO_FILE':
    case 'AUTHORITY_RESOLVED':
    case 'ACTION_RECOMMENDED':
    case 'ACTION_CONFIRMED':
    case 'UNDERSTANDING':
      return 'pending';
    case 'FILED':
      return 'filed';
    case 'AWAITING_RESPONSE':
      return 'filed';
    case 'RESPONSE_RECEIVED':
    case 'ANALYSIS_READY':
      return 'received';
    case 'APPEAL_RECOMMENDED':
    case 'APPEAL_CONFIRMED':
    case 'APPEAL_FILED':
      return 'pending';
    case 'CLOSED':
      return 'closed';
    default:
      return 'pending';
  }
}

export function getStatusColor(status) {
  switch (status) {
    case 'filed':
      return 'bg-blue-100 text-blue-800';
    case 'pending':
      return 'bg-yellow-100 text-yellow-800';
    case 'received':
      return 'bg-green-100 text-green-800';
    case 'rejected':
      return 'bg-red-100 text-red-800';
    case 'closed':
      return 'bg-gray-100 text-gray-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
}
