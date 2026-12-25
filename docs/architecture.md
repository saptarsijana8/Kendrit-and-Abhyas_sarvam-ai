# Architecture — Kendrit & Abhyas

**Architecture style:** Modular Next.js application with server-side orchestration and Supabase-managed data services.

## 1. Architecture goals

- Deployable by one developer.
- No separate backend server for the first release.
- Keep all provider credentials server-side.
- Keep Sarvam integrations replaceable and testable.
- Persist learning memory in the application database, not in an LLM session.
- Enforce authorization in the database with Supabase RLS.
- Support progressive addition of Indus services without coupling the core learning loop to them.

## 2. High-level architecture

```text
Browser / PWA
  |
  v
Next.js App Router
  |-- UI: student / teacher / admin
  |-- Server Actions and Route Handlers
  |-- Authentication and authorization checks
  |
  +--> Supabase Auth
  +--> Supabase PostgreSQL (RLS)
  +--> Supabase Storage
  |
  +--> Learning Intelligence module
  |      |-- learner context retrieval
  |      |-- topic mastery updater
  |      |-- mistake pattern service
  |      |-- next-step recommender
  |      |-- FSRS scheduler
  |
  +--> Provider adapter layer
         |-- Token Factory chat / embeddings
         |-- Speech adapter (Saaras / Bulbul APIs)
         |-- Document AI adapter
         |-- Voice Agents adapter (if API access fits use case)
         |-- Content Studio adapter (media workflows)
```

## 3. Suggested folder structure

```text
kendrit-abhyas/
├── app/
│   ├── (auth)/
│   │   ├── login/
│   │   └── signup/
│   ├── (student)/
│   │   ├── home/
│   │   ├── ask/
│   │   ├── recall/
│   │   ├── practice/
│   │   ├── journey/
│   │   └── settings/
│   ├── (teacher)/
│   │   ├── dashboard/
│   │   ├── classes/
│   │   ├── assignments/
│   │   └── review-queue/
│   ├── api/
│   │   ├── tutor/route.ts
│   │   ├── practice/route.ts
│   │   ├── reviews/route.ts
│   │   ├── speech/transcribe/route.ts
│   │   ├── speech/speak/route.ts
│   │   └── documents/route.ts
│   ├── layout.tsx
│   └── globals.css
├── components/
│   ├── ui/
│   ├── navigation/
│   ├── student/
│   ├── tutor/
│   ├── recall/
│   └── teacher/
├── lib/
│   ├── supabase/
│   ├── auth/
│   ├── validation/
│   ├── sarvam/
│   │   ├── token-factory.ts
│   │   ├── speech.ts
│   │   ├── document-ai.ts
│   │   ├── voice-agents.ts
│   │   └── content-studio.ts
│   ├── learning/
│   │   ├── learner-context.ts
│   │   ├── mastery.ts
│   │   ├── mistakes.ts
│   │   ├── recommendations.ts
│   │   └── fsrs.ts
│   └── utils/
├── hooks/
├── types/
├── i18n/
│   ├── en/
│   ├── hi/
│   ├── bn/
│   └── ta/
├── public/
├── supabase/
│   └── migrations/
├── tests/
├── docs/
├── prompts/
├── .env.example
├── .gitignore
├── middleware.ts
├── next.config.ts
├── package.json
└── README.md
```

## 4. Main modules

### Presentation module
Renders pages and reusable components. It must not call Sarvam directly from the browser.

### API module
Validates requests, authenticates the user, checks role and ownership, applies rate limits, calls domain services and returns safe responses.

### Learning Intelligence module
Pure or database-backed business logic. It must not depend directly on a particular LLM vendor.

### Provider adapter module
Wraps Sarvam APIs. Each adapter owns its endpoint, authentication header, request schema, response parsing, timeout and error mapping. Confirm current official docs before coding exact requests.

### Data module
Supabase clients:
- Browser client: public anon key only, protected by RLS.
- Server client: user-scoped client for normal user operations.
- Service-role client: only for narrowly scoped trusted server jobs; never expose to browser.

## 5. Core request flows

### Tutor request
1. Browser sends message, conversation ID, selected language and tutor mode.
2. Server authenticates the user.
3. Server checks conversation ownership and rate limit.
4. Server retrieves topic context and a small set of relevant learner events.
5. Server builds a bounded prompt.
6. Token Factory adapter calls the configured model.
7. Server validates the structured response.
8. Server stores the user message, assistant response and learning event.
9. Server returns the response and safe metadata.

### Quiz submission
1. Fetch only learner-safe question fields; never send answer keys before submission.
2. Validate attempt ownership and question IDs.
3. Score on the server.
4. Store response and result.
5. Create mistake event when relevant.
6. Update topic mastery using transparent rules.
7. Optionally create a draft flashcard.
8. Return explanation and next step.

### Recall review
1. Fetch due cards owned by the learner.
2. Learner selects recall rating.
3. FSRS computes next state.
4. Persist full scheduler state and review log in one transaction where practical.
5. Update learning event history.

### Document flow
1. Upload to private Supabase Storage bucket with size/type limits.
2. Server checks ownership and file metadata.
3. Server submits document to Document AI only if enabled and authorized.
4. Store extraction result, status and confidence metadata.
5. Require learner/teacher confirmation before extracted material becomes published learning content.

## 6. Data model overview

Core entities:
- profiles
- subjects
- topics
- topic_dependencies
- learning_materials
- questions
- classes
- class_members
- assignments
- conversations
- messages
- learning_events
- topic_mastery
- mistake_patterns
- flashcards
- review_logs
- study_recommendations
- ai_reports

See `supabase/migrations/0001_initial_schema.sql` for a starter schema. Review and test policies before production use.

## 7. Learner memory design

Store structured facts, not a giant concatenated chat transcript.

Memory record categories:
- observed: answer correctness, review rating, topic practiced.
- confirmed: learner-stated goal or preference.
- inferred: possible misconception, confidence level and supporting evidence.
- recommendation: suggested next action and reason.

Rules:
- Inferences must include confidence and evidence event IDs.
- Never present an inference as a fact.
- Expire or re-evaluate stale inferences.
- Allow the learner to inspect and correct profile preferences.
- Avoid storing sensitive personal details in prompts.

## 8. Mastery and scheduling are separate

Topic mastery estimates conceptual understanding from repeated evidence: correctness, question difficulty, hints, confidence and consistency.

FSRS schedules recall of individual cards. Do not use FSRS stability as a topic mastery score. Store the complete FSRS card state required by the installed `ts-fsrs` version, plus review logs.

## 9. Deployment

Recommended:
- Next.js deployment on Vercel or another supported host.
- Supabase hosted project.
- Sarvam API key in server-side environment variables.
- Private Storage buckets.
- Separate development and production Supabase projects where possible.
- Database migrations committed to Git.
- Error monitoring and provider usage monitoring.

Deployment checklist:
- Configure production environment variables.
- Verify Supabase redirect URLs.
- Verify RLS with student A, student B and teacher test accounts.
- Verify no secret appears in client bundles or logs.
- Test provider failure and timeout states.
- Test mobile layout and keyboard navigation.
- Add rate limits and upload limits.
- Add backup/export process appropriate to the deployment.

## 10. Reliability

- Use timeouts and bounded retries for provider calls.
- Do not retry non-idempotent operations blindly.
- Add idempotency keys to quiz submissions and expensive generation requests.
- Log request IDs, provider, model ID, latency and token usage; avoid logging raw private content unless explicitly needed and protected.
- Provide a graceful “AI is temporarily unavailable” state.
- Keep non-AI features such as reviewing saved cards usable during provider downtime.
