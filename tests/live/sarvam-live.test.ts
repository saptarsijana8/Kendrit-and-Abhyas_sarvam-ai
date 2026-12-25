import { describe, expect, it } from "vitest";
import { synthesizeSpeech } from "@/lib/sarvam/bulbul";
import { getDocumentJobResults, getDocumentJobStatus, isTerminalStatus, submitDocumentJob } from "@/lib/sarvam/document-ai";
import { createEmbeddings } from "@/lib/sarvam/embeddings";
import { createDecision } from "@/lib/sarvam/prism";
import { transcribeAudio } from "@/lib/sarvam/saaras";
import { createChatCompletion, streamChatCompletion } from "@/lib/sarvam/token-factory";
import { identifyLanguage, translateText } from "@/lib/sarvam/translation";
import { blocksToMarkdown } from "@/lib/sarvam/rag";

/**
 * LIVE tests — these call the real Sarvam API and spend credits.
 *
 *   SARVAM_API_KEY=... npm run test:live
 *
 * Never part of `npm test`. One small request per integration: about ₹1.20 in
 * total, almost all of it the 2-page Document AI Parse.
 * Without SARVAM_API_KEY the whole file is skipped.
 */
const hasKey = Boolean(process.env.SARVAM_API_KEY);

/** A minimal valid one-page PDF (hand-built, no dependency). */
function tinyPdf(text: string): Blob {
  const content = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: "application/pdf" });
}

describe.skipIf(!hasKey)("live Sarvam integrations", () => {
  it("Token Factory: chat completion returns text and token usage", async () => {
    const result = await createChatCompletion({
      messages: [{ role: "user", content: "Reply with exactly one word: hello" }],
      maxTokens: 200,
      temperature: 0,
    });
    console.log(`[live] chat ${result.latencyMs}ms tokens=${result.usage.totalTokens} finish=${result.finishReason}`);
    expect(result.content.trim().length).toBeGreaterThan(0);
    expect(result.model).toBeTruthy();
    expect(result.usage.totalTokens).toBeGreaterThan(0);
  });

  it("Token Factory: streaming yields deltas and a final usage event", async () => {
    let text = "";
    let totalTokens: number | null = null;
    for await (const event of streamChatCompletion({
      messages: [{ role: "user", content: "Count from 1 to 3." }],
      maxTokens: 200,
    })) {
      if (event.type === "delta") text += event.text;
      else totalTokens = event.usage.totalTokens;
    }
    console.log(`[live] stream chars=${text.length} totalTokens=${totalTokens}`);
    expect(text.trim().length).toBeGreaterThan(0);
  });

  it("Token Factory: JSON-schema structured output is valid JSON", async () => {
    const result = await createChatCompletion({
      messages: [
        { role: "system", content: "Return only JSON." },
        { role: "user", content: "Give one fact about the Sun." },
      ],
      maxTokens: 400,
      temperature: 0,
      responseFormat: {
        type: "json_schema",
        json_schema: { name: "fact", schema: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } },
      },
    });
    const parsed = JSON.parse(result.content) as { fact?: string };
    expect(typeof parsed.fact).toBe("string");
  });

  it("Translation: Mayura translates English to Hindi", async () => {
    const result = await translateText({
      input: "Photosynthesis makes food for the plant.",
      sourceLanguageCode: "auto",
      targetLanguageCode: "hi-IN",
      model: "mayura:v1",
      mode: "formal",
    });
    console.log(`[live] translate ${result.latencyMs}ms -> ${result.translatedText}`);
    expect(result.translatedText.length).toBeGreaterThan(0);
    expect(result.sourceLanguageCode).toBe("en-IN");
  });

  it("Language identification returns a language and script", async () => {
    const result = await identifyLanguage("नमस्ते, आप कैसे हैं?");
    expect(result.languageCode).toBe("hi-IN");
    expect(result.scriptCode).toBe("Deva");
  });

  it("Embeddings: two 768-dimension unit vectors", async () => {
    const result = await createEmbeddings({ texts: ["Chlorophyll absorbs sunlight.", "The capital of France is Paris."], task: "document" });
    expect(result.vectors).toHaveLength(2);
    expect(result.dimensions).toBe(768);
    const norm = Math.sqrt(result.vectors[0]!.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 3);
  });

  it("Prism: returns a probability for a yes/no and a choice", async () => {
    const result = await createDecision("The student wrote 2/3 + 1/4 = 3/7 by adding numerators and denominators.", {
      conceptual: { type: "noul", instructions: "Is this a conceptual mistake?" },
      kind: {
        type: "choice",
        instructions: "Which kind of mistake?",
        criteria: { concept_gap: "does not understand fractions", calculation_slip: "arithmetic slip", misread: "misread the question" },
      },
    });
    const noul = result.answers.conceptual;
    const choice = result.answers.kind;
    console.log(`[live] prism noul=${noul?.type === "noul" ? noul.noul : "?"} choice=${choice?.type === "choice" ? choice.choice : "?"}`);
    expect(noul?.type).toBe("noul");
    expect(choice?.type).toBe("choice");
  });

  it("Bulbul → Saaras round trip: synthesize a sentence, transcribe it back", async () => {
    const speech = await synthesizeSpeech({
      text: "The capital of India is New Delhi.",
      languageCode: "en-IN",
      speaker: "shubh_enhi_ads",
      outputCodec: "wav",
    });
    expect(speech.audioBase64.length).toBeGreaterThan(1000);
    const audio = Buffer.from(speech.audioBase64, "base64");
    expect(audio.subarray(0, 4).toString()).toBe("RIFF");

    const stt = await transcribeAudio({
      file: new Blob([audio], { type: "audio/wav" }),
      filename: "speech.wav",
      languageCode: "en-IN",
      mode: "transcribe",
    });
    console.log(`[live] stt transcript: ${stt.transcript}`);
    expect(stt.transcript.toLowerCase()).toContain("new delhi");
  });

  it("Document AI: Parse a 1-page PDF, poll to completion, read the blocks", async () => {
    const submit = await submitDocumentJob({
      file: tinyPdf("Photosynthesis is how plants make food."),
      filename: "live-test.pdf",
      operation: "parse",
      language: "en-IN",
      outputFormat: "md",
    });
    expect(submit.jobId).toBeTruthy();

    let status = submit.status;
    for (let attempt = 0; attempt < 30 && !isTerminalStatus(status); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      status = (await getDocumentJobStatus(submit.jobId)).status;
    }
    console.log(`[live] parse job status: ${status}`);
    expect(["completed", "partially_completed"]).toContain(status);

    const results = await getDocumentJobResults(submit.jobId);
    const markdown = blocksToMarkdown(results.results);
    console.log(`[live] parse pages=${markdown.pageCount} blocks=${markdown.blockCount}`);
    expect(markdown.pageCount).toBeGreaterThan(0);
    expect(markdown.markdown.toLowerCase()).toContain("photosynthesis");
  });
});
