// ---------------------------------------------------------------------------
// Backend selector.
// Choose the active backend with VITE_BACKEND in your .env file:
//   mock      -> localStorage (default, zero setup)
//   supabase  -> Supabase Auth + Postgres + Storage
//   firebase  -> Firebase Auth + Firestore + Storage (npm i firebase required)
//   rest      -> the original FastAPI backend (VITE_REST_API_URL)
// ---------------------------------------------------------------------------

import mock from './backends/mock.js';
import supabase from './backends/supabase.js';
import firebase from './backends/firebase.js';
import rest from './backends/rest.js';

const ADAPTERS = { mock, supabase, firebase, rest };

const requested = (import.meta.env.VITE_BACKEND || 'mock').toLowerCase();
const backend = ADAPTERS[requested] ? requested : 'mock';

export const services = ADAPTERS[backend];

if (requested !== backend) {
  // eslint-disable-next-line no-console
  console.warn(
    `[rtiassist] Unknown VITE_BACKEND="${requested}", falling back to "mock".`,
  );
}

export const backendName = backend;

export default services;
