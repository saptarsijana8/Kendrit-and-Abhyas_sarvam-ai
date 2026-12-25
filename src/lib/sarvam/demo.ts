/**
 * Demo-mode responses for the Sarvam Playground.
 *
 * These exist so the UI can be explored with no API key and no credits.
 * They are generated locally and NEVER presented as a real API result:
 * every route labels them `mode: "demo"` and the UI shows a DEMO MODE badge.
 * A failed real call returns an error — it is never replaced by demo data.
 */

export const DEMO_NOTICE = "Demo response generated locally. No Sarvam API was called.";

function simpleHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic bag-of-words hashing vector, unit length. Not a real embedding model. */
export function demoEmbedding(text: string, dimensions = 768): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const token of tokens) {
    const index = simpleHash(token) % dimensions;
    vector[index] = (vector[index] ?? 0) + 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm === 0 ? vector : vector.map((value) => value / norm);
}

export function demoChat(prompt: string, model: string) {
  const preview = prompt.trim().slice(0, 140).replace(/\s+/g, " ");
  const content =
    `[DEMO] This is a locally generated sample reply, not a Sarvam model output.\n\n` +
    `You asked: "${preview}${prompt.length > 140 ? "…" : ""}"\n\n` +
    `In real API mode this box shows the answer from ${model}, with its token usage and processing time. ` +
    `Switch to REAL API MODE after SARVAM_API_KEY is set on the server.`;
  return {
    content,
    model: `${model} (demo)`,
    finishReason: "stop",
    usage: { promptTokens: null, completionTokens: null, totalTokens: null },
    latencyMs: 0,
  };
}

export function demoTranscript(mode: string) {
  const transcripts: Record<string, string> = {
    translate: "[DEMO] Photosynthesis is the process by which green plants make their own food using sunlight.",
    verbatim: "[DEMO] um, so, photosynthesis is like, the process where plants, uh, make food from sunlight.",
    translit: "[DEMO] prakash sanshleshan woh prakriya hai jisme podhe suraj ki roshni se khana banate hain.",
    codemix: "[DEMO] Photosynthesis वो process है जिसमें plants sunlight से अपना food बनाते हैं.",
    transcribe: "[DEMO] प्रकाश संश्लेषण वह प्रक्रिया है जिसमें हरे पौधे सूर्य के प्रकाश से अपना भोजन बनाते हैं।",
  };
  return {
    transcript: transcripts[mode] ?? transcripts.transcribe,
    languageCode: mode === "translate" ? "en-IN" : "hi-IN",
    languageProbability: null,
    requestId: "demo-stt",
    latencyMs: 0,
  };
}

/** A tiny valid WAV (silence) so the audio player and download button work in demo mode. */
export function demoSilenceWavBase64(seconds = 1): string {
  const sampleRate = 8000;
  const samples = sampleRate * seconds;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer.toString("base64");
}

export function demoSynthesis(text: string, languageCode: string) {
  return {
    audioBase64: demoSilenceWavBase64(1),
    mimeType: "audio/wav",
    codec: "wav",
    requestId: "demo-tts",
    characters: text.length,
    languageCode,
    latencyMs: 0,
    note: "Demo audio is one second of silence, not speech.",
  };
}

export function demoTranslation(input: string, target: string) {
  return {
    translatedText: `[DEMO] (${target}) ${input}`,
    sourceLanguageCode: null,
    requestId: "demo-translate",
    characters: input.length,
    latencyMs: 0,
  };
}

export function demoTransliteration(input: string, target: string) {
  return {
    transliteratedText: `[DEMO] (${target}) ${input}`,
    sourceLanguageCode: null,
    requestId: "demo-transliterate",
    characters: input.length,
    latencyMs: 0,
  };
}

export function demoLanguageId(input: string) {
  const hasDevanagari = /[\u0900-\u097F]/.test(input);
  const hasBengali = /[\u0980-\u09FF]/.test(input);
  const hasTamil = /[\u0B80-\u0BFF]/.test(input);
  return {
    languageCode: hasDevanagari ? "hi-IN" : hasBengali ? "bn-IN" : hasTamil ? "ta-IN" : "en-IN",
    scriptCode: hasDevanagari ? "Deva" : hasBengali ? "Beng" : hasTamil ? "Taml" : "Latn",
    requestId: "demo-lid",
    latencyMs: 0,
  };
}

export function demoEmbeddings(texts: string[]) {
  return {
    vectors: texts.map((text) => demoEmbedding(text)),
    dimensions: 768,
    usage: { promptTokens: null, totalTokens: null },
    latencyMs: 0,
  };
}

export function demoDecision(questions: Record<string, { type: string; criteria?: unknown }>) {
  const answers: Record<string, unknown> = {};
  for (const [id, question] of Object.entries(questions)) {
    if (question.type === "noul") {
      answers[id] = { type: "noul", noul: 0.5 };
    } else if (question.type === "choice" && question.criteria && typeof question.criteria === "object") {
      const ids = Object.keys(question.criteria as Record<string, string>);
      const probabilities: Record<string, number> = {};
      ids.forEach((option, index) => {
        probabilities[option] = index === 0 ? 0.5 : 0.5 / Math.max(1, ids.length - 1);
      });
      answers[id] = { type: "choice", choice: ids[0] ?? "none", confidence: 0, probabilities };
    } else if (question.type === "score" && Array.isArray(question.criteria)) {
      const levels = question.criteria as string[];
      const probabilities: Record<string, number> = {};
      const legend: Record<string, string> = {};
      levels.forEach((level, index) => {
        probabilities[String(index)] = 1 / levels.length;
        legend[String(index)] = level;
      });
      answers[id] = { type: "score", score: (levels.length - 1) / 2, confidence: 0, legend, probabilities };
    }
  }
  return { answers, latencyMs: 0 };
}

export const DEMO_PARSE_MARKDOWN = `--- page 1 ---

## Photosynthesis

Photosynthesis is the process by which green plants make their own food using sunlight, water and carbon dioxide.

### Key points

- It happens in the leaves, inside chloroplasts.
- Chlorophyll absorbs sunlight.
- Water comes from the roots; carbon dioxide enters through the stomata.
- Oxygen is released as a by-product.
- Glucose is stored as starch.

### Word equation

carbon dioxide + water → glucose + oxygen (in the presence of sunlight and chlorophyll)

--- page 2 ---

## Factors affecting photosynthesis

- Light intensity
- Carbon dioxide concentration
- Temperature
- Availability of water

## Quick check

1. Name the pigment that absorbs sunlight.
2. Which gas is released during photosynthesis?`;

export function demoParseResults() {
  const pages = DEMO_PARSE_MARKDOWN.split(/\n?---\s*page\s+(\d+)\s*---\n?/).filter(Boolean);
  const pagesOut: Array<{ page_num: number; blocks: Array<{ text: string; layout_tag: string; reading_order: number }> }> = [];
  for (let i = 0; i < pages.length; i += 2) {
    const pageNum = Number(pages[i] ?? 0);
    const body = pages[i + 1] ?? "";
    const blocks = body
      .split(/\n{2,}/)
      .map((text, index) => ({ text: text.trim(), layout_tag: text.trim().startsWith("#") ? "title" : "text", reading_order: index }))
      .filter((block) => block.text.length > 0);
    pagesOut.push({ page_num: pageNum, blocks });
  }
  const documents = [{ pages: pagesOut }];
  return {
    job_id: "demo-parse-job",
    type: "digitise",
    status: "completed",
    usage: { pages_total: 2, pages_processed: 2, pages_succeeded: 2, pages_failed: 0 },
    documents,
  };
}

export function demoExtractResults() {
  return {
    job_id: "demo-extract-job",
    type: "extract",
    status: "completed",
    result: { title: "Photosynthesis", key_points: ["Chlorophyll absorbs sunlight", "Oxygen is released"], page_count: 2 },
    annotations: {},
    usage: { pages_total: 2 },
  };
}

export function demoClassifyResults() {
  return {
    job_id: "demo-classify-job",
    type: "classify",
    status: "completed",
    result: { type: "study_notes", confidence: 0.86, review_required: false },
    usage: { pages_source: 2 },
  };
}

export function demoSplitResults() {
  return {
    job_id: "demo-split-job",
    type: "split",
    status: "completed",
    result: {
      segments: [
        { identifier: "notes-1", pages: "1-2", document_ref: "demo-seg-1", review_required: false },
      ],
    },
    usage: { pages_source: 2 },
  };
}
