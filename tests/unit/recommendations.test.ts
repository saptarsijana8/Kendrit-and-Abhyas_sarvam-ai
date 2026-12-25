import { describe, expect, it } from "vitest";
import { recommendNextStep, type RecommendationInput } from "@/lib/learning/recommendations";

const base: RecommendationInput = {
  dueCardCount: 0,
  mistakes: [],
  mastery: [],
  topics: [
    { id: "t1", name: "Linear equations" },
    { id: "t2", name: "Fractions" },
  ],
  recentEventIds: ["e1", "e2"],
};

describe("next-step recommendation", () => {
  it("puts due cards first", () => {
    const rec = recommendNextStep({
      ...base,
      dueCardCount: 3,
      mistakes: [
        { topicId: "t1", topicName: "Linear equations", category: "concept_gap", confidence: 0.8, evidenceEventIds: ["e1"], lastSeenAt: "" },
      ],
    });
    expect(rec.actionType).toBe("review_cards");
    expect(rec.href).toBe("/recall");
    expect(rec.title).toContain("3 cards");
  });

  it("uses the singular for one card", () => {
    expect(recommendNextStep({ ...base, dueCardCount: 1 }).title).toBe("One card is ready for review");
  });

  it("recommends practice for a confident mistake pattern and cites the evidence", () => {
    const rec = recommendNextStep({
      ...base,
      mistakes: [
        { topicId: "t1", topicName: "Linear equations", category: "concept_gap", confidence: 0.8, evidenceEventIds: ["e9", "e8"], lastSeenAt: "" },
      ],
    });
    expect(rec.actionType).toBe("practise_topic");
    expect(rec.topicId).toBe("t1");
    expect(rec.evidenceEventIds).toEqual(["e9", "e8"]);
    expect(rec.reason).toContain("Linear equations");
  });

  it("ignores a weak mistake signal", () => {
    const rec = recommendNextStep({
      ...base,
      mistakes: [
        { topicId: "t1", topicName: "Linear equations", category: "concept_gap", confidence: 0.4, evidenceEventIds: [], lastSeenAt: "" },
      ],
    });
    expect(rec.actionType).toBe("start_topic");
  });

  it("continues a topic that is started but not comfortable", () => {
    const rec = recommendNextStep({
      ...base,
      mastery: [{ topicId: "t2", topicName: "Fractions", band: "building", evidenceCount: 2, lastPracticedAt: null }],
    });
    expect(rec.actionType).toBe("continue_topic");
    expect(rec.topicId).toBe("t2");
  });

  it("suggests an untouched topic when nothing is in progress", () => {
    const rec = recommendNextStep({
      ...base,
      mastery: [{ topicId: "t1", topicName: "Linear equations", band: "strong", evidenceCount: 8, lastPracticedAt: null }],
    });
    expect(rec.actionType).toBe("start_topic");
    expect(rec.topicId).toBe("t2");
  });

  it("falls back to asking a question when everything is done", () => {
    const rec = recommendNextStep({
      ...base,
      mastery: [
        { topicId: "t1", topicName: "Linear equations", band: "strong", evidenceCount: 8, lastPracticedAt: null },
        { topicId: "t2", topicName: "Fractions", band: "strong", evidenceCount: 8, lastPracticedAt: null },
      ],
    });
    expect(rec.actionType).toBe("ask_tutor");
    expect(rec.href).toBe("/ask");
  });

  it("never invents a feeling or a trait in its reason", () => {
    const rec = recommendNextStep({ ...base, dueCardCount: 2 });
    expect(rec.reason.toLowerCase()).not.toMatch(/lazy|weak|behind|fail|struggl/);
  });
});
