# Firebase setup (optional backend)

The app ships with an optional Firebase adapter (`src/lib/backends/firebase.js`). It is **not installed by default** so the project stays lightweight. Enable it like this:

```bash
npm install firebase
```

Then create `.env` from `.env.example` and set:

```env
VITE_BACKEND=firebase
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

The Firebase SDK is imported lazily, so **the project still builds and runs** if the package is missing while `VITE_BACKEND=mock` or `supabase`.

---

## 1. Firebase console checklist

1. **Authentication → Sign-in method** → enable **Email/Password**.
2. **Firestore Database** → create in production mode (rules below).
3. **Storage** → create the default bucket.
4. **Project settings → Your apps** → add a Web app → copy the config into `.env`.
5. Add your dev/prod domains under **Authentication → Settings → Authorized domains** (`localhost` is there by default).

---

## 2. Firestore data model

The adapter uses one root collection plus per-case subcollections:

```
users/{uid}                             ← optional profile mirror
cases/{caseId}                          ← owner: user_id == request.auth.uid
  events/{eventId}
  documents/{documentId}
  filings/{filingId}
  deadlines/{deadlineId}
  analyses/{analysisId}
  appeals/{appealId}
legal_documents/{docId}                 ← owner: user_id
authorities/{authorityId}               ← public read
```

Case document fields (same names as the Supabase `cases` table):

```jsonc
{
  "user_id": "uid",
  "title": "New RTI Application",
  "problem_description": "…",
  "state": "Maharashtra",
  "status": "UNDERSTANDING",
  "priority": null,
  "recommended_action": null,
  "case_objective": null,
  "extracted_facts": null,          // object, not string
  "facts_confirmed": false,         // boolean, not string
  "authority_id": null,
  "authority_resolution_status": null,
  "authority_resolution_reason": null,
  "department": "…",
  "ministry": "…",
  "filing_date": null,              // "YYYY-MM-DD"
  "next_deadline": null,            // "YYYY-MM-DD"
  "created_at": "ISO string",
  "updated_at": "ISO string"
}
```

Subcollection documents each carry `created_at` as an ISO string (the adapter orders by it).

---

## 3. Firestore security rules

Paste into **Firestore → Rules**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function signedIn() {
      return request.auth != null;
    }

    function ownsCase(caseId) {
      return signedIn() &&
        get(/databases/$(database)/documents/cases/$(caseId)).data.user_id == request.auth.uid;
    }

    // Root case document
    match /cases/{caseId} {
      allow read, delete: if signedIn() && resource.data.user_id == request.auth.uid;
      allow create: if signedIn() && request.resource.data.user_id == request.auth.uid;
      allow update: if signedIn()
        && resource.data.user_id == request.auth.uid
        && request.resource.data.user_id == request.auth.uid;
    }

    // All per-case subcollections
    match /cases/{caseId}/{subcollection}/{docId} {
      allow read, write: if ownsCase(caseId);
    }

    // Legal drafts: owner only
    match /legal_documents/{docId} {
      allow read, update, delete: if signedIn() && resource.data.user_id == request.auth.uid;
      allow create: if signedIn() && request.resource.data.user_id == request.auth.uid;
    }

    // Authority directory: anyone signed in can read, only admin writes
    match /authorities/{authorityId} {
      allow read: if true;
      allow write: if signedIn() && request.auth.token.admin == true;
    }

    // Optional profile mirror
    match /users/{uid} {
      allow read, write: if signedIn() && request.auth.uid == uid;
    }
  }
}
```

> The adapter reads `authorities` only if you build an authority-search screen; the citizen flow never writes there.

---

## 4. Storage rules

Paste into **Storage → Rules** (upload path is `responses/{uid}/{caseId}/{file}`):

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /responses/{uid}/{caseId}/{fileName} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

---

## 5. Required composite indexes

Create these in **Firestore → Indexes** (the adapter's queries need them):

| Collection | Fields |
|---|---|
| `cases` | `user_id` ASC, `created_at` DESC |

Subcollection reads order by `created_at` only, so no composite index is required there.

---

## 6. Behaviour notes

- `auth.register` uses `createUserWithEmailAndPassword` and sets the display name from the email local-part (or the optional `name` argument).
- `cases.*` mirror the Supabase adapter exactly, including the 30-day deadline computation and the placeholder response analysis.
- Legal drafts are generated **client-side** from `src/lib/logic.js`; they are not persisted to Firestore by this adapter. Add a collection write if you want history.
- Use **Firebase Auth** plus these rules for production; never ship an admin service account with the app.

---

## 7. Deploy

```bash
npm run build
firebase login
firebase init hosting      # public dir: dist   (SPA rewrite to /index.html)
firebase deploy
```

For Supabase hosting use any static host (Vercel, Netlify, GitHub Pages, Supabase Storage static hosting). Remember to rewrite all routes to `index.html` — the app is a single-page tab app.
