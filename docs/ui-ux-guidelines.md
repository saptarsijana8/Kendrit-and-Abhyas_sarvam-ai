# UI / UX Guidelines — Kendrit & Abhyas

**Design direction:** Dribbble-inspired, premium, calm, warm and editorial.  
**Experience goal:** Make learners want to return because the product feels welcoming, not because it pressures them.

## 1. Visual personality

Keywords:
- Calm confidence
- Warm intelligence
- Modern editorial
- Friendly precision
- Premium but approachable
- Light, spacious and tactile

Avoid:
- Generic AI dashboard appearance.
- Excessive gradients and glowing borders.
- Too many cards inside cards.
- Dense charts and percentage tiles.
- Red warning states for normal learning activity.
- Childish gamification.
- Overly corporate admin styling in the student area.

## 2. Suggested visual system

Use a warm light theme as the default. A dark theme can be added later.

### Palette

- Background: warm ivory `#F7F6F2`
- Surface: white `#FFFFFF`
- Primary ink: deep navy `#172B3A`
- Secondary text: muted slate `#667581`
- Primary accent: calm teal `#3E8278`
- Secondary accent: soft lavender `#8D83B8`
- Warm highlight: pale apricot `#F1D9C5`
- Soft success: `#E5F1E9`
- Border: `#E8E7E1`

Use semantic colors sparingly. Never use bright red to shame learners for missed tasks.

## 3. Typography

- Use a highly readable sans-serif such as Inter, Geist or a suitable multilingual font stack.
- Use clear hierarchy: expressive page heading, medium section heading, quiet metadata.
- Avoid all-caps labels everywhere.
- Ensure Hindi, Bengali and Tamil fallback fonts render correctly.
- Keep line lengths comfortable and body text readable on mobile.

## 4. Layout and spacing

- Mobile-first responsive layout.
- Desktop: left navigation rail/sidebar and a centered content canvas.
- Mobile: compact bottom navigation or drawer; preserve primary actions.
- Use generous whitespace.
- Prefer one strong focal card per screen rather than many equal-weight tiles.
- Use consistent spacing tokens (4, 8, 12, 16, 24, 32, 48).
- Keep content width constrained on wide displays.

## 5. Student dashboard composition

Recommended order:

1. Warm greeting: “Good morning. What would you like to understand today?”
2. Small quote or supportive note.
3. Primary “Continue learning” card.
4. “Your next small step” card with one clear action.
5. “Ready when you are” revision reminder.
6. Weekly rhythm shown as a quiet calendar/dot pattern, not a performance graph.
7. Optional focus timer and daily intention.

Do not make the dashboard a report card.

### Dashboard copy examples

Good:
- “A little progress still counts.”
- “Ready for a five-minute review?”
- “Pick up where you left off.”
- “One concept at a time.”
- “You can restart your routine today.”

Avoid:
- “You failed your goal.”
- “Your score is poor.”
- “You are behind everyone.”
- “You lost your streak.”
- “Only 42% mastery.”

## 6. Motivation and discipline patterns

### Daily intention
Allow a learner to choose a small goal:
- 5 minutes
- 10 minutes
- One concept
- Five review cards

### Focus session
- Simple timer.
- Pause and finish actions.
- Optional quiet mode.
- No punitive interruption or guilt message.
- Celebrate completion with a small, tasteful animation.

### Streak alternative
Prefer “days you showed up this week” or a soft weekly rhythm. Missing a day should not reset progress or show a warning.

### Quotes
- Use a curated quote collection or original short encouragement.
- Attribute quotations accurately.
- If generated, label as a daily note rather than attributing it to a famous person.
- Rotate content; do not show a quote that is unrelated or insensitive.

## 7. Ask / tutor UI

- Chat layout should feel like a thoughtful study conversation.
- Show the tutor mode clearly but quietly: Hint, Explain, Full solution.
- Use readable math rendering.
- Separate hint, steps and final answer visually.
- Provide “Try a similar question”, “Save for revision” and “Report answer” actions.
- Voice input should be a clear optional control, not the only way to interact.
- Show language selection and transcription preview.
- Never auto-play audio unexpectedly.

## 8. Recall UI

- One flashcard at a time.
- Large readable prompt.
- Reveal answer interaction.
- Four simple review ratings.
- Show due count as a gentle task, not a red badge.
- Explain that review timing is personalized without exposing technical scheduler details.

## 9. Test UI

- One question per focus area.
- Clear progress such as “Question 3 of 8”; avoid oversized score countdowns.
- Provide accessible answer selection.
- Explain answers after submission.
- Let learners review mistakes privately.
- Celebrate effort and useful corrections.

## 10. Teacher UI

Teacher screens may contain more operational information, but should remain clean and readable.
- Use tables only where they improve scanning.
- Prefer topic summaries and actionable review queues over vanity metrics.
- Do not rank learners publicly.
- Clearly distinguish class-level aggregates from individual learner data.
- Explain what information is visible to the teacher.

## 11. Motion and interaction

- Use subtle 150–250 ms transitions.
- Respect `prefers-reduced-motion`.
- Use skeletons for loading, not flashing spinners everywhere.
- Use small success animations only for meaningful actions.
- Ensure every interactive element has hover, focus, active and disabled states.
- Do not use animation to conceal slow or failed AI requests.

## 12. Accessibility

- WCAG AA contrast target.
- Keyboard navigation for all core flows.
- Visible focus states.
- Proper labels and accessible names.
- Do not rely on color alone.
- Support zoom and small screens.
- Provide captions/transcripts for audio.
- Ensure equations and translated text remain readable.

## 13. Responsive breakpoints

Use the framework's standard responsive breakpoints as a starting point. Test at:
- 360 px mobile
- 390 px mobile
- 768 px tablet
- 1024 px laptop
- 1440 px desktop

## 14. Design quality checklist

- Does the page have one clear primary action?
- Is there enough whitespace?
- Does the UI feel encouraging rather than evaluative?
- Are percentages and charts absent from the student home screen?
- Can a learner understand the next step in three seconds?
- Are empty, loading, error and success states designed?
- Does the layout work with longer translated strings?
- Does the design remain usable without animation?
