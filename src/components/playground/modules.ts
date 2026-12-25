export interface PlaygroundModule {
  href: string;
  title: string;
  model: string;
  purpose: string;
}

export const PLAYGROUND_MODULES: PlaygroundModule[] = [
  {
    href: "/playground/token-factory",
    title: "Token Factory",
    model: "sarvam-105b",
    purpose: "Chat completions, system + user prompts, streaming, structured output, tool-ready OpenAI-compatible API.",
  },
  {
    href: "/playground/saaras",
    title: "Saaras v4",
    model: "saaras:v4",
    purpose: "Speech to text in five output modes: transcribe, translate, verbatim, translit, codemix.",
  },
  {
    href: "/playground/bulbul",
    title: "Bulbul v4 Flash",
    model: "bulbul:v4-flash",
    purpose: "Text to speech with 200+ persona voices. Generates audio you can play and download.",
  },
  {
    href: "/playground/document-ai",
    title: "Document AI",
    model: "sarvam-vision-v1",
    purpose: "Parse, Extract, Split and Classify PDFs and images. Async jobs with status polling.",
  },
  {
    href: "/playground/translation",
    title: "Mayura & Sarvam-Translate",
    model: "mayura:v1 · sarvam-translate:v1",
    purpose: "Translate, transliterate and identify the language of short text.",
  },
  {
    href: "/playground/embeddings",
    title: "EmbeddingGemma 2",
    model: "embeddinggemma-2",
    purpose: "768-dimension embeddings, semantic similarity, duplicate detection and passage search.",
  },
  {
    href: "/playground/prism",
    title: "Sarvam Prism",
    model: "sarvam-prism",
    purpose: "Structured decisions: yes/no, multiple choice and ordered scores with probabilities.",
  },
  {
    href: "/playground/voice-classroom",
    title: "Voice Classroom",
    model: "saaras:v4 → sarvam-105b → bulbul:v4-flash",
    purpose: "Speak a question → transcript → AI answer → spoken answer, with each API step's status, latency and cost.",
  },
  {
    href: "/playground/multilingual",
    title: "Multilingual learning",
    model: "sarvam-105b → mayura:v1 → bulbul:v4-flash",
    purpose: "Ask in Hindi, translate the answer to Bengali, and listen to both versions side by side.",
  },
  {
    href: "/study-scanner",
    title: "AI Study Scanner",
    model: "Document AI → Token Factory → Embeddings → Bulbul",
    purpose: "Upload notes, get a summary, quiz, flashcards and a searchable, source-grounded index.",
  },
];
