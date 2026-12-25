# Content and evaluation — Kendrit & Abhyas

**Status:** created during Phase 0 follow-up (the original document was not supplied).
**Basis:** `prd.md` §5 and §7, `architecture.md` §8, the demo seed, and the code in
`src/lib/learning/`.
**Labels:** `VERIFIED` (implemented and covered by a unit test), `RECOMMENDATION`
(a new decision made while building), `UNRESOLVED` (still needs a product decision).

This file records the **actual rules the application applies** to scoring, mastery,
mistakes, spaced repetition and recommendations. They are deliberately simple and
transparent; every rule is a pure function with a unit test.

---

## 1. Content model

- **Subjects → topics** (`subjects`, `topics`). A topic may have a parent and
  prerequisites (`topic_dependencies`).
- **Questions** (`questions`): prompt, options (JSON array of strings), language,
  difficulty 1–5, status `draft | reviewed | published | archived`, author.
- **Answer key** (`question_answer_keys`): `{ "correct_index": n }` plus the
  explanation. Separate table, never readable by learners.
- **Learning materials** (`learning_materials`): title, body, language, source,
  licence, status. Only `published` material is visible to learners.
- **Status lifecycle:** `draft → reviewed → published → archived`. Only `published`
  questions are served in practice.
- The seed file `supabase/seed.sql` is **demo content**, clearly labelled, and is not
  reviewed curriculum.

`RECOMMENDATION` — a teacher may author a question or material; it starts as `draft`.
Nothing is auto-published from model output.

`UNRESOLVED` — who marks a question `reviewed` (a second teacher?) is not defined.
Today the authoring teacher can change the status themselves.

---

## 2. Quiz scoring (`TEST`)

`VERIFIED` — `src/app/(app)/practice/actions.ts`, `submitAttemptAction`.

1. The learner answers a set of questions (one per screen, "Question 3 of 8").
2. On submit the server loads the attempt, checks it belongs to the caller and is not
   already submitted, and reads the answer keys with the service-role client.
3. A response is correct when `answer_index === answer_key.correct_index`.
   Anything else is wrong. There is no partial credit.
4. Each response is stored in `question_responses` with `is_correct`, `confidence`
   (1–5, optional) and `hints_used`.
5. The attempt summary is `{ total, correct, graded_at }` in
   `quiz_attempts.result_summary`.
6. Submitting again is idempotent: an already graded attempt returns success and is
   not regraded. Concurrent submits are protected by `unique(attempt_id, question_id)`.
7. The result screen shows "4 of 8 correct" — a count, not a percentage or a grade.

`UNRESOLVED` — a pass mark, retake policy and whether an assignment can be attempted
twice are not defined in the PRD; the app allows retakes.

---

## 3. Mistake analysis

`VERIFIED` — `src/lib/learning/mistakes.ts`, `tests/unit/mistakes.test.ts`.

Fixed vocabulary (`prd.md` §5, TEST): `concept_gap`, `calculation_slip`, `misread`,
`uncertain_guess`, `other`. The database enforces the same list with a check
constraint.

### Suggested category (a first guess the learner can change)

| Signal | Suggested category |
|---|---|
| confidence ≤ 2 | `uncertain_guess` |
| else hints used ≥ 2 | `concept_gap` |
| else duration ≥ 240 s | `misread` |
| else | `concept_gap` |

`calculation_slip` and `other` can only come from the learner choosing them on the
result screen. `RECOMMENDATION` — the app never claims to detect a calculation slip.

### Repeated-mistake inference

Each wrong answer updates one `mistake_patterns` row for (learner, topic, category):

- first observation → `confidence = 0.4`, status `tentative`
- second → `0.6`, `tentative`
- third → `0.8`, `confirmed`
- capped at `0.9`

`evidence_event_ids` holds the ids of the learning events behind the pattern, and the
UI shows "Guess · based on 3 answers · confidence 80%". An inference is never shown as
a fact.

The rule now also exists in SQL (`public.mistake_confidence(n)` and
`public.mistake_status(n)`, migration 0004) because `submit_quiz_attempt` updates the
pattern inside the transaction. A database test asserts the two implementations agree
for 1–8 observations, so the rule cannot drift silently.

`RECOMMENDATION` — a pattern is only considered "noticed" for the next-step engine at
confidence ≥ 0.6 (two observations or more).

`UNRESOLVED` — when a pattern should be marked `resolved` or `dismissed` is not
specified; the app currently only ever creates `tentative`/`confirmed` rows.

---

## 4. Topic mastery

`VERIFIED` — `src/lib/learning/mastery.ts`, `tests/unit/mastery.test.ts`.

Mastery is a transparent, rule-based estimate from repeated evidence. It is
deliberately separate from FSRS (`architecture.md` §8).

Each graded quiz answer contributes:

| Outcome | Weight |
|---|---|
| correct, no hints | +1.0 |
| correct, hints used | +0.5 |
| incorrect | −1.0 |

The running score is clamped to [−10, 10]. Band from the score:

| Score | Band |
|---|---|
| evidence 0, or score < 1 | `getting_started` |
| 1 ≤ score < 3 | `building` |
| 3 ≤ score < 6 | `comfortable` |
| score ≥ 6 | `strong` |

The stored row is `topic_mastery(evidence_count, mastery_band, evidence_summary = {score, correct, incorrect}, last_practiced_at)`.

The UI shows the band name only. Percentages and mastery scores are never shown to
the learner (`ui-ux-guidelines.md` §5: avoid "Only 42% mastery").

`RECOMMENDATION` — question `difficulty` is stored and used only for ordering
practice questions; it does not currently change the mastery weight.
`UNRESOLVED` — whether difficulty should scale the weight is a product decision.

---

## 5. Spaced repetition (`RECALL`)

`VERIFIED` — `src/lib/learning/fsrs.ts`, `tests/unit/fsrs.test.ts`, using `ts-fsrs`
6.0.1 with fuzzing disabled so a rating always produces the same schedule.

- A new card starts from `createEmptyCard(now)` and is due immediately.
- The learner rates recall: Again (1), Hard (2), Good (3), Easy (4).
- `scheduler.next(card, now, rating)` produces the next card and a log entry.
- The full card state is stored as jsonb in `flashcards.fsrs_state`; `due_at` mirrors
  `card.due` for the due queue.
- Every review is appended to `review_logs` (rating, timestamp, full scheduler result)
  and to `learning_events` as `flashcard_review`.
- A card with `due_at IS NULL` counts as new and due now.
- Cards are written by the server: the client may set `front`, `back` and `suspended`,
  never `fsrs_state` or `due_at`.

`UNRESOLVED` — FSRS optimiser / personal parameters are not used (defaults only).

---

## 6. Next-step recommendation (the AI Learning Companion)

`VERIFIED` — `src/lib/learning/recommendations.ts`, `tests/unit/recommendations.test.ts`.

A pure function picks the **first** matching rule. Every reason cites observed evidence.

| Priority | Condition | Action | Link |
|---|---|---|---|
| 1 | at least one card is due | `review_cards` | `/recall` |
| 2 | a mistake pattern on a topic has confidence ≥ 0.6 | `practise_topic` | `/practice?topic=…` |
| 3 | a topic is started (`evidence > 0`) but the band is `building` or `getting_started` | `continue_topic` | `/practice?topic=…` |
| 4 | a topic has never been practised | `start_topic` | `/practice?topic=…` |
| 5 | otherwise | `ask_tutor` | `/ask` |

- The reason text is generated from counts ("You have answered 2 questions on …"),
  never from a personality claim or a feeling.
- The chosen recommendation is persisted in `study_recommendations` with its
  `evidence_event_ids`; an older pending suggestion is marked `expired` when it no
  longer matches.
- Retrieval for the tutor prompt uses the most recent learning events and mastery rows
  (decision 8: no embeddings in the MVP). `src/lib/learning/learner-context.ts` is the
  single place to extend if embeddings are added later.

---

## 7. What the learner can see and correct

- **Observed:** recent activity, topics practised, due count, weekly rhythm.
- **Confirmed:** language, daily intention, display name (Settings).
- **Inferred:** mistake patterns, clearly labelled "Guess" with confidence and the
  number of answers behind it (`/journey`).
- **Recommendations:** the current one on the home page; history on `/journey`.

`UNRESOLVED` — a "this is wrong / dismiss" control for an inferred pattern is not
built; `mistake_patterns.status` already has `dismissed` for it.
