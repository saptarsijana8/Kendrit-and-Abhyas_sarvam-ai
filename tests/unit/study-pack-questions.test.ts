import { describe, expect, it } from "vitest";
import { generatedQuestionSchema, generatedQuizSchema, parseGeneratedQuestions } from "@/lib/study-pack/questions";

const good = { prompt: "Which pigment absorbs sunlight in plants?", options: ["Chlorophyll", "Haemoglobin", "Melanin", "Keratin"], correctIndex: 0, explanation: "Chlorophyll is the green pigment in chloroplasts." };

describe("generated practice questions — validation", () => {
  it("accepts a valid question", () => {
    expect(generatedQuestionSchema.safeParse(good).success).toBe(true);
  });

  it("rejects a short prompt, too few options and a missing explanation", () => {
    expect(generatedQuestionSchema.safeParse({ ...good, prompt: "Q?" }).success).toBe(false);
    expect(generatedQuestionSchema.safeParse({ ...good, options: ["only one"] }).success).toBe(false);
    expect(generatedQuestionSchema.safeParse({ ...good, explanation: "   " }).success).toBe(false);
  });

  it("rejects a correct answer that is not one of the options", () => {
    expect(generatedQuestionSchema.safeParse({ ...good, correctIndex: 4 }).success).toBe(false);
    expect(generatedQuestionSchema.safeParse({ ...good, correctIndex: -1 }).success).toBe(false);
  });

  it("validates the whole quiz: at least one question, at most 20, difficulty 1-5", () => {
    expect(generatedQuizSchema.safeParse({ questions: [good] }).success).toBe(true);
    expect(generatedQuizSchema.safeParse({ questions: [] }).success).toBe(false);
    expect(generatedQuizSchema.safeParse({ questions: Array.from({ length: 21 }, () => good) }).success).toBe(false);
    expect(generatedQuizSchema.safeParse({ questions: [good], difficulty: 6 }).success).toBe(false);
    expect(generatedQuizSchema.safeParse({ questions: [good], difficulty: 3, language: "en" }).success).toBe(true);
  });
});

describe("parseGeneratedQuestions — the model reply", () => {
  it("reads a plain JSON reply and maps correct_index to correctIndex", () => {
    const reply = JSON.stringify({ questions: [{ prompt: good.prompt, options: good.options, correct_index: 0, explanation: good.explanation }] });
    const questions = parseGeneratedQuestions(reply);
    expect(questions).toEqual([good]);
  });

  it("reads a fenced reply and accepts correctIndex as an alias", () => {
    const reply = "```json\n" + JSON.stringify({ questions: [{ ...good, correct_index: undefined }] }) + "\n```";
    const questions = parseGeneratedQuestions(reply);
    expect(questions).toHaveLength(1);
    expect(questions?.[0]?.correctIndex).toBe(0);
  });

  it("drops invalid questions and keeps the valid ones", () => {
    const reply = JSON.stringify({
      questions: [
        { prompt: good.prompt, options: good.options, correct_index: 0, explanation: good.explanation },
        { prompt: "Q?", options: good.options, correct_index: 0, explanation: good.explanation },
        { prompt: "Out of range answer", options: ["a", "b"], correct_index: 5, explanation: "x" },
      ],
    });
    const questions = parseGeneratedQuestions(reply);
    expect(questions).toHaveLength(1);
    expect(questions?.[0]?.prompt).toBe(good.prompt);
  });

  it("returns null for a reply with no usable question or no JSON", () => {
    expect(parseGeneratedQuestions("I cannot write questions.")).toBeNull();
    expect(parseGeneratedQuestions(JSON.stringify({ questions: [] }))).toBeNull();
    expect(parseGeneratedQuestions(JSON.stringify({ questions: [{ prompt: "x" }] }))).toBeNull();
  });
});
