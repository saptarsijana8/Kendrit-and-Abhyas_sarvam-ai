import { NextResponse } from "next/server";
import {
  BULBUL_VOICES,
  DOC_AI_OPERATIONS,
  PLAYGROUND_CHAT_MODELS,
  SARVAM_LANGUAGES,
  SARVAM_MODEL_IDS,
  isPlaygroundEnabled,
  isSarvamKeyConfigured,
} from "@/lib/sarvam/config";
import { getBudgetSnapshot } from "@/lib/sarvam/playground/budget-guard";
import { getUsageSummary } from "@/lib/sarvam/playground/usage-meter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sarvam/status
 * Connection status, model ids and the local budget/usage snapshot.
 * Never returns the API key or any account balance.
 */
export async function GET() {
  return NextResponse.json(
    {
      configured: isSarvamKeyConfigured(),
      playgroundEnabled: isPlaygroundEnabled(),
      models: {
        chat: SARVAM_MODEL_IDS.chat,
        speechToText: SARVAM_MODEL_IDS.speechToText,
        textToSpeech: SARVAM_MODEL_IDS.textToSpeech,
        embeddings: SARVAM_MODEL_IDS.embeddings,
        prism: SARVAM_MODEL_IDS.prism,
        translation: SARVAM_MODEL_IDS.translation,
        translationAllLanguages: SARVAM_MODEL_IDS.translationAllLanguages,
        documentAi: "sarvam-vision-v1",
      },
      chatModels: PLAYGROUND_CHAT_MODELS,
      voices: BULBUL_VOICES,
      languages: SARVAM_LANGUAGES,
      documentOperations: DOC_AI_OPERATIONS,
      budget: getBudgetSnapshot(),
      usage: getUsageSummary(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
