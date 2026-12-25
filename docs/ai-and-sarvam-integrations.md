# AI and Sarvam Integrations

**Purpose:** Define how Kendrit & Abhyas uses Sarvam Token Factory and selected Indus/Sarvam capabilities without assuming undocumented access.

## 1. Integration principles

- Token Factory is the primary LLM inference layer.
- Keep the model ID configurable through server environment/config.
- Use official Sarvam documentation as the source of truth for endpoint, model ID, payload and response shape.
- Never hard-code guessed endpoints.
- Keep provider-specific code inside adapters.
- Store only the minimum context required for a task.
- Treat generated output as untrusted until validated.
- Add timeouts, rate limits, cost controls and request logging.

## 2. Token Factory

Token Factory provides model inference through Sarvam's API platform. The official docs describe OpenAI-compatible chat completions and related endpoints. Use the current model catalogue and docs to select the model.

Suggested use:
- Main tutor response and reasoning.
- Structured mistake explanation.
- Short personalized recommendation.
- Question/flashcard drafting for review.
- Embeddings only if semantic retrieval is actually needed.

Model ID must be configurable. Do not assume a model ID remains current. Verify via the current Sarvam model catalogue or `GET https://api.sarvam.ai/v2/models` before implementation.

Suggested server configuration:
- `SARVAM_API_KEY`
- `SARVAM_BASE_URL`
- `SARVAM_CHAT_MODEL`

The API key is secret. Use server-side environment variables only.

## 3. Sarvam API authentication

Sarvam documentation describes `api-subscription-key` as the standard API key header. Some text/chat APIs also accept Bearer authentication for compatible tooling. Document AI and certain media endpoints require the subscription-key header. Follow the specific endpoint documentation and prefer the documented official SDK where it fits the framework.

Do not assume one authentication header works for every product.

## 4. Indus and related product capability map

### Token Factory — core runtime
Use for text generation and reasoning in the student application.

### Document AI — optional learner/teacher document workflow
Potential uses:
- Extract text and structure from notes, worksheets and question papers.
- Digitize multilingual documents.
- Extract structured fields from approved learning material.

Implementation:
1. Upload document to private storage.
2. Check type, size, ownership and consent.
3. Submit through the documented Document AI API.
4. Store job status and extraction result.
5. Display a review screen.
6. Only approved material can enter the searchable learning library.

Do not treat OCR extraction as verified educational truth. Preserve page references and confidence where provided.

### Voice Agents — optional conversational voice experience
Potential uses:
- A guided spoken study companion.
- A teacher-created voice practice flow.
- A voice-based learning workflow.

Important distinction:
Sarvam Voice Agents is an agent platform with channel and access constraints. Do not assume a voice agent can be embedded in every web app or used on WhatsApp without the required access. Confirm current Web/API/SDK availability, language list, pricing and channel restrictions before committing.

For the MVP, direct speech-to-text and text-to-speech APIs may be simpler than a full telephony agent.

### Content Studio — content production workflow
Potential uses:
- Create narrated explanations.
- Generate voiceovers for teacher-approved lessons.
- Localize audio/video learning content.
- Transcribe or dub approved material.

Content Studio is a production workflow, not necessarily a real-time tutor dependency. Use it for prepared learning assets. Confirm which matching APIs are available for the intended automated workflow.

### Cowork — internal productivity / operations
Potential uses:
- Drafting lesson outlines from approved source material.
- Preparing teacher content packs.
- Summarizing internal feedback.
- Creating documentation and release notes.
- Assisting the developer with repeatable project operations.

Do not make Cowork a required runtime dependency for student-facing pages unless a documented, authorized API or connector supports the exact workflow. Cowork workspace functionality is not automatically equivalent to an embeddable application API.

## 5. Recommended integration order

1. Token Factory chat completion — required.
2. Basic structured output validation — required.
3. Speech-to-text and text-to-speech APIs — optional after core tutor works.
4. Document AI — optional after upload security and review flow work.
5. Voice Agents — later, if web/API channel and access fit the experience.
6. Content Studio — content production, not core runtime.
7. Cowork — internal workflows, not core runtime.

## 6. Tutor prompt contract

Input:
- learner question
- selected response language
- topic and approved context
- tutor mode
- small set of relevant observed learning events
- age-appropriate safety constraints

Output should be validated against a schema such as:
- `restatement`
- `concept`
- `hint`
- `steps`
- `answer` (nullable in hint mode)
- `language`
- `topic_tags`
- `uncertainty_note`
- `suggested_next_action`

Hint mode must not reveal the final answer. Explain mode should show steps after an attempt. Full solution mode is for revision/self-study where permitted.

## 7. Cost and usage controls

- Set a per-user request limit.
- Limit prompt context size.
- Avoid sending entire conversation history.
- Cache stable non-personal content where safe.
- Track model, input/output token usage, latency and errors.
- Add a class-level usage cap if teacher-managed classes are enabled.
- Do not log API keys or unnecessary personal data.

## 8. Failure handling

- Provider timeout: show a calm retry message.
- Unsupported language: offer a supported fallback and disclose it.
- Document extraction uncertainty: ask user to correct extracted text.
- Voice failure: allow typed input.
- Model malformed output: validate, retry once if safe, then show a safe fallback.
- Provider outage: keep saved cards and previously downloaded learning material available.
