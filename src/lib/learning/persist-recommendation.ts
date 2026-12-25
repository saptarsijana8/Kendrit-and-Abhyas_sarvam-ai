import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadLearnerSnapshot } from "@/lib/learning/learner-context";

/**
 * Keep one "pending" recommendation in study_recommendations, in step with
 * the evidence. Older pending suggestions that no longer match are marked
 * expired rather than deleted, so the learner's journey stays readable.
 */
export async function refreshRecommendation(admin: SupabaseClient, userId: string): Promise<void> {
  try {
    const snapshot = await loadLearnerSnapshot(admin, userId);
    const rec = snapshot.recommendation;

    const { data: pendingRows } = await admin
      .from("study_recommendations")
      .select("id, action_type, topic_id")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(5);

    const pending = pendingRows ?? [];
    const alreadyThere = pending.some(
      (row) => row.action_type === rec.actionType && (row.topic_id ?? null) === rec.topicId,
    );
    if (alreadyThere) return;

    if (pending.length > 0) {
      await admin
        .from("study_recommendations")
        .update({ status: "expired" })
        .eq("user_id", userId)
        .eq("status", "pending");
    }

    await admin.from("study_recommendations").insert({
      user_id: userId,
      topic_id: rec.topicId,
      action_type: rec.actionType,
      title: rec.title,
      reason: rec.reason,
      evidence_event_ids: rec.evidenceEventIds,
      status: "pending",
      expires_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    });
  } catch {
    // A recommendation is helpful, not critical: never fail the caller for it.
  }
}
