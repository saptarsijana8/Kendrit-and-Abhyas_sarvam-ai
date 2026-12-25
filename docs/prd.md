# Product Requirements Document — Kendrit & Abhyas

**Version:** 1.0  
**Status:** Hackathon-ready product specification  
**Product type:** Multilingual AI learning companion  
**Primary users:** Independent learners and students  
**Secondary users:** Teachers  
**Initial platform:** Responsive web application / PWA

## 1. Product vision

Kendrit & Abhyas helps people learn consistently without turning learning into a stressful scoreboard. It combines an adaptive AI tutor, practice, spaced revision and gentle routines. Its defining capability is a persistent learning companion that uses verified learning history to make the next session more relevant.

**Product promise:** Learn at your pace. Build a habit. Remember what matters.

## 2. Problem

Learners often:
- Get stuck without timely explanations.
- Receive generic answers that ignore what they already understand.
- Forget concepts after a short period.
- Repeat the same mistakes without recognizing patterns.
- Feel discouraged by dashboards dominated by marks, ranks and percentages.
- Need explanations in familiar Indian languages or mixed-language speech.

Teachers need a lightweight view of class participation, difficult concepts and questions that need human review, without turning students into rankings.

## 3. Target users

### Learner
Wants to understand a topic, ask questions, practise, remember key ideas and build a manageable routine.

### Teacher
Wants to share approved content, create simple assignments, see class-level learning needs and review flagged AI responses.

### Admin / owner
Manages access, classes, content publishing and platform configuration.

## 4. Product principles

1. **Student-first:** the learner experience is the primary product.
2. **Encouraging, not judgmental:** no public ranking, shame language or punitive streak resets.
3. **Discipline without pressure:** small daily goals, reminders chosen by the learner and visible next steps.
4. **Memory with evidence:** store observed events separately from AI inferences.
5. **Teacher oversight:** AI-generated content is draft content until checked where accuracy matters.
6. **Multilingual by design:** store source text and locale separately; never claim a language is supported by every modality unless verified.
7. **Privacy by default:** collect only necessary data and protect every learner record.

## 5. Core product experience

The product has four visible learning areas and one internal intelligence layer.

### ASK — AI tutor
- Text-based question and answer.
- Hint-first mode by default.
- Explain mode after a learner attempts the problem.
- Full solution mode only when appropriate for self-study or revision.
- Replies in the selected language when the chosen model supports it.
- Clear uncertainty and source/context indicators when grounded material is used.
- Save a useful explanation as a revision item.
- Report an incorrect or unsafe response.

### RECALL — spaced revision
- Daily queue of due flashcards.
- Cards can be created from approved material, learner notes or mistakes.
- Learner rates recall using simple labels such as Again, Hard, Good and Easy.
- FSRS calculates the next review date.
- Show a small, reassuring “Today’s review” task, not a large score panel.

### TEST — practice
- Topic-based quizzes.
- Immediate explanation after submission.
- Error categorization: concept gap, calculation slip, misread, uncertain guess or other.
- Convert a missed question into a revision card.
- Difficulty adapts conservatively based on evidence.
- No high-pressure leaderboard in the MVP.

### CLASS — teacher workspace
- Create a class and invite learners with a controlled join code.
- Share approved topics, materials and assignments.
- View class-level topic needs and participation.
- Review learner-submitted questions and AI reports.
- Avoid public student ranking; show supportive class insights.

### AI Learning Companion — internal intelligence
- Retrieves relevant, recent learning events.
- Tracks topic familiarity and revision needs.
- Recognizes repeated, evidence-backed mistakes.
- Recommends one useful next action.
- Explains why a recommendation was made.
- Never invents personal history or silently turns uncertain guesses into facts.

## 6. Student dashboard requirements

The dashboard should feel like a calm learning home, not an exam result portal.

### Must show
- Warm greeting and learner-selected display name.
- One short motivational quote or supportive message.
- “Your next small step” card.
- Continue learning / resume last topic.
- Due revision count expressed gently, e.g. “A few cards are ready”.
- Daily intention or focus goal.
- Optional study timer / focus session.
- A simple weekly rhythm or activity calendar without grades.
- A reassuring empty state for new learners.

### Must not show by default
- Large percentage tiles.
- Rank, percentile or class position.
- Red warning charts.
- Dense analytics graphs.
- Streak-loss threats.
- “You are behind” or shame-based copy.

Progress can be available in a separate “My journey” page, using narrative milestones, completed topics, learning notes and gentle trends. Numerical performance detail should be optional and secondary.

## 7. Motivation and discipline

- Let learners choose a realistic daily intention (e.g. 10 minutes, one topic or five cards).
- Provide a focus timer with pause and finish controls.
- Offer reminders only after explicit opt-in.
- Celebrate consistency and effort, not only correctness.
- A missed day should produce a neutral reset message, never guilt.
- Avoid manipulative streak mechanics.
- Allow learners to pause goals during exams, illness or holidays.
- Motivational quotes must be curated or generated safely; attribute known quotes accurately or label original messages as “A note for today”.

## 8. Multilingual requirements

- Initial interface locales: English, Hindi, Bengali and Tamil.
- Keep UI translation files separate from learning content.
- Allow language selection per learner.
- Preserve the original language of a question and the response language separately.
- Support code-mixed input only where the selected Sarvam model/API supports it.
- Add a visible fallback when a requested language or modality is unavailable.
- Do not silently mistranslate equations, units, names or technical terms.
- Let users switch response language without losing the conversation.

## 9. Teacher experience

MVP:
- Teacher sign-in and role-based access.
- Class creation and join code.
- Roster and membership management.
- Assign a topic or approved quiz.
- A calm class overview: topics learners are asking about, common misconceptions and pending review items.
- Individual learner detail only for teachers authorized for that class.
- Flagged tutor responses queue.

Do not expose private student conversations to teachers by default. Define clear access rules and tell learners what teachers can see.

## 10. MVP scope

### P0 — required
- Authentication and learner profile.
- Language preference.
- Student-first dashboard.
- AI tutor through Token Factory.
- Persisted conversations.
- Learning event log.
- Topic-based practice with a small curated question set.
- Mistake capture.
- Flashcards and FSRS scheduling.
- Basic next-step recommendation.
- Basic teacher class and assignment view.
- Responsive, accessible UI.
- Server-side API keys and Supabase RLS.
- Deployed application with error handling.

### P1 — if stable
- Speech input and output.
- Document upload and extraction through Document AI.
- Teacher content import.
- Simple focus timer.
- Installable PWA.

### P2 — later
- Voice Agents for scheduled spoken tutoring or phone workflows.
- Content Studio pipelines for narrated lessons and localized media.
- Cowork agents for internal content operations and teacher/admin workflows, subject to supported integration options.
- Advanced knowledge graph.
- Parent experience.
- Full mock exams, public rankings and social features.

## 11. Success criteria

Measure product usefulness without putting pressure on learners.

- A new learner can complete onboarding and start a lesson without help.
- A learner can ask a question, receive a useful response and save a takeaway.
- A quiz mistake can create a revision item.
- A revision session updates the scheduler correctly.
- A later tutor session can retrieve relevant, verified learning history.
- A teacher can create a class and assign approved practice.
- Unauthorized users cannot read another learner’s private records.
- The app works on common mobile and desktop viewport sizes.
- Core screens meet keyboard and screen-reader accessibility basics.

## 12. Out of scope

- Public social feed.
- Student direct messaging.
- Payments.
- Native mobile apps.
- Unreviewed AI-generated question bank publishing.
- Guaranteed exam-score prediction.
- Public student ranking.
- Unverified claims about language coverage or provider features.

## 13. Product risks

- LLM hallucination: use structured outputs, grounding, validation and reporting.
- Provider changes: isolate Sarvam integrations behind adapters.
- Language mismatch: test each language and modality independently.
- Privacy: RLS, data minimization, consent and clear teacher access rules.
- Scope creep: finish P0 flows before adding Indus capabilities.
