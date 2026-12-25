import type { MasteryBand, MistakeCategory } from "@/lib/types";
import { MISTAKE_CATEGORY_LABELS } from "@/lib/learning/mistakes";

/**
 * Next-step recommendation. Pure function, priority order, every reason is
 * traceable to an observed row and says so. It never claims a feeling, a
 * personality trait or a fact the learner did not demonstrate.
 */

export type RecommendationAction = "review_cards" | "practise_topic" | "continue_topic" | "start_topic" | "ask_tutor";

export interface RecommendationInput {
  dueCardCount: number;
  mistakes: Array<{
    topicId: string | null;
    topicName: string | null;
    category: MistakeCategory;
    confidence: number | null;
    evidenceEventIds: string[];
    lastSeenAt: string;
  }>;
  mastery: Array<{
    topicId: string;
    topicName: string;
    band: MasteryBand;
    evidenceCount: number;
    lastPracticedAt: string | null;
  }>;
  topics: Array<{ id: string; name: string }>;
  recentEventIds: string[];
}

export interface Recommendation {
  actionType: RecommendationAction;
  title: string;
  reason: string;
  topicId: string | null;
  href: string;
  evidenceEventIds: string[];
}

/** A mistake pattern counts as "noticed" once it has some confidence behind it. */
export const MISTAKE_CONFIDENCE_THRESHOLD = 0.6;

export function recommendNextStep(input: RecommendationInput): Recommendation {
  const { dueCardCount, mistakes, mastery, topics, recentEventIds } = input;

  // 1. Due cards are the smallest, most certain next step.
  if (dueCardCount > 0) {
    return {
      actionType: "review_cards",
      title: dueCardCount === 1 ? "One card is ready for review" : `${dueCardCount} cards are ready for review`,
      reason: "These cards are due today based on your earlier answers.",
      topicId: null,
      href: "/recall",
      evidenceEventIds: recentEventIds.slice(0, 3),
    };
  }

  // 2. A repeated mistake in a topic we can practise.
  const pattern = mistakes
    .filter((m) => m.topicId !== null && (m.confidence ?? 0) >= MISTAKE_CONFIDENCE_THRESHOLD)
    .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0];
  if (pattern && pattern.topicId) {
    const topicName = pattern.topicName ?? "this topic";
    return {
      actionType: "practise_topic",
      title: `Practise ${topicName}`,
      reason: `We have noticed a pattern in your recent ${topicName} answers (${MISTAKE_CATEGORY_LABELS[pattern.category].toLowerCase()}). A short practice may help.`,
      topicId: pattern.topicId,
      href: `/practice?topic=${pattern.topicId}`,
      evidenceEventIds: pattern.evidenceEventIds.slice(0, 5),
    };
  }

  // 3. A topic started but not yet comfortable.
  const inProgress = mastery
    .filter((m) => m.evidenceCount > 0 && (m.band === "building" || m.band === "getting_started"))
    .sort((a, b) => b.evidenceCount - a.evidenceCount)[0];
  if (inProgress) {
    return {
      actionType: "continue_topic",
      title: `Continue ${inProgress.topicName}`,
      reason: `You have answered ${inProgress.evidenceCount} question${inProgress.evidenceCount === 1 ? "" : "s"} on ${inProgress.topicName} so far. A little more practice will help it settle.`,
      topicId: inProgress.topicId,
      href: `/practice?topic=${inProgress.topicId}`,
      evidenceEventIds: recentEventIds.slice(0, 3),
    };
  }

  // 4. Something new.
  const started = new Set(mastery.filter((m) => m.evidenceCount > 0).map((m) => m.topicId));
  const fresh = topics.find((t) => !started.has(t.id));
  if (fresh) {
    return {
      actionType: "start_topic",
      title: `Start with ${fresh.name}`,
      reason: "You have not practised this topic yet. It is a good place to begin.",
      topicId: fresh.id,
      href: `/practice?topic=${fresh.id}`,
      evidenceEventIds: [],
    };
  }

  // 5. Fallback: ask anything.
  return {
    actionType: "ask_tutor",
    title: "Ask a question",
    reason: "Nothing is due and no topic is waiting. Ask about anything you are studying.",
    topicId: null,
    href: "/ask",
    evidenceEventIds: [],
  };
}
