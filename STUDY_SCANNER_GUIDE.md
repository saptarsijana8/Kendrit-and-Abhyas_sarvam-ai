# AI Study Scanner — Guide

`/study-scanner` is the end-to-end learning workflow:

```
VOICE / DOCUMENT → DOCUMENT UNDERSTANDING → SEMANTIC RETRIEVAL → AI REASONING
                 → MULTILINGUAL TRANSLATION → SPOKEN EXPLANATION
```

## After the revision pack

- **Save to RECALL** — writes the pack's flashcards to your own RECALL deck
  (`source_type = 'study_scanner'`, migration 0007). Needs a signed-in session; cards are due
  immediately and follow the normal FSRS schedule. Rate-limited like manual card creation.
- **Generate practice test** — asks Token Factory for N multiple-choice questions (difficulty 1–5)
  about the extracted text, validates them, stores them as your own draft questions with answer
  keys, and opens a normal `/practice/{attemptId}` attempt. Grading is the existing server-side
  `submit_quiz_attempt`; the model never decides the score. A cost estimate is shown first.
- **Listen** on a RECALL card reads the card aloud with Bulbul; the audio is cached in memory by
  text + voice, so pressing it twice costs nothing.

## The steps on the page

| Step | What you do | What happens | API |
| --- | --- | --- | --- |
| 1 | Pick a PDF or image, set language and page count, press **Scan document** | File is validated (type, 15 MB, ≤ 10 pages), submitted as a Parse job, then polled until a terminal status | `POST /doc-ai/v1/job/parse` |
| 2 | — | Parse blocks are rebuilt into Markdown with `--- page N ---` markers (`blocksToMarkdown`) | — |
| 3 | Read and edit the extracted text | OCR extracts text; it does not understand the answer. Fix anything read wrongly — the next step uses exactly your edited text | — |
| 4 | Press **Generate revision pack** | The first ~4 chunks (about 2,800 chars) go to Token Factory with a JSON schema; you get summary, key concepts, definitions, revision notes, FAQs, practice questions, quiz and flashcards | `POST /v2/chat/completions` (`response_format: json_schema`) |
| 5 | Press **Index for search** | The edited text is chunked (~700 chars, 100 overlap) and each chunk is embedded once | `POST /v2/embeddings` |
| 6 | Type a question → **Search passages** → **Answer with sources** | The question is embedded, the top 4 passages are retrieved, and only those passages go to Token Factory. Citations are `[c1]` style with page numbers. If the passages do not cover the question the answer says so | `POST /v2/embeddings`, `POST /v2/chat/completions` |
| 7 | Pick a language → **Translate summary** | Mayura translates the summary in ≤ 900-char pieces; original and translation are shown side by side | `POST /translate` |
| 8 | Press **Listen to summary** | Bulbul v4 Flash reads the (translated) summary | `POST /text-to-speech` |

## Separation of responsibilities

- **Document AI** extracts text with layout. It does not reason about the content.
- **Token Factory** does the educational reasoning (summary, questions, answers).
- **EmbeddingGemma 2** finds the relevant passages.
- **Mayura** translates; **Bulbul** speaks.
- The quiz answer is the model's `answer_index` from the pack — the scanner is a study aid. The
  graded TEST module in the app keeps server-side deterministic grading and is unchanged.

## Cost of one full run (estimate, 2-page PDF)

| Step | Estimate |
| --- | --- |
| Parse, 2 pages | ₹1.00 |
| Revision pack, ~2,800 chars in + ~1,500 out | ≈ ₹0.07 |
| Embed 6 chunks | < ₹0.01 |
| Question + grounded answer | ≈ ₹0.01 |
| Translate summary (≈ 300 chars) | ₹0.60 |
| Bulbul summary (≈ 300 chars) | ₹0.60 |
| **Total** | **≈ ₹2.30** |

Every step is a separate button, so you can stop after the scan or the pack.

## Demo mode

With the switch on, every step returns a labelled local sample: a two-page Photosynthesis document
for Parse, a fixed revision pack, hashing-toy vectors for embeddings, a placeholder translation and
one second of silence for audio. Nothing is sent to Sarvam and nothing is charged.

## Limits and known gaps

- 10 pages / 15 MB per document; 32 chunks embedded (the rest is left out of the index and the page
  says so).
- The revision pack is built from the first four chunks only, to keep the prompt small.
- Parse was verified against the live API on a 2-page PDF: the result has
  `documents[].pages[].blocks[]` with `text`, `layout_tag` and `reading_order`, which is exactly what
  the page reads.
- Nothing is saved: reload the page and the index and pack are gone. Persisting study packs to
  RECALL (flashcards) needs the Supabase tables and is **planned**, not built.
- The grounded-answer prompt asks for `[c1]` citations; the model could still cite wrongly, which is
  why the passage list with similarity scores is shown above the answer.
