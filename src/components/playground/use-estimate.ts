"use client";

import { useCallback, useState } from "react";
import { postJson } from "@/components/playground/use-playground-call";

export interface EstimateBody {
  operation: "chat" | "stt" | "tts" | "document_ai" | "translate" | "embeddings" | "prism";
  [key: string]: unknown;
}

export interface EstimateResponse {
  mode: "estimate";
  api: string;
  category: string;
  model: string;
  operation: string;
  inputSummary: string;
  estimatedCostInr: number;
  budget: {
    dailyBudgetInr: number | null;
    spentTodayInr: number;
    remainingTodayInr: number | null;
    afterThisInr: number | null;
    categorySpentInr: number;
    categoryCeilingInr: number | null;
  };
  decision: { allowed: boolean; code?: string; message?: string };
  requiresConfirmation: boolean;
  maxRequestCostInr: number | null;
}

/**
 * Ask the server for a pre-request cost estimate (POST /api/sarvam/estimate).
 * The route only reads the rate table and the server ledger — no Sarvam call.
 */
export function useEstimate() {
  const [estimate, setEstimate] = useState<EstimateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = useCallback(async (body: EstimateBody): Promise<EstimateResponse | null> => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/sarvam/estimate", postJson(body));
      const data = (await response.json().catch(() => null)) as (EstimateResponse & { error?: string; message?: string }) | null;
      if (!response.ok || !data || typeof data.estimatedCostInr !== "number") {
        setEstimate(null);
        setError(data?.message ?? "Could not estimate this request.");
        return null;
      }
      setEstimate(data);
      return data;
    } catch {
      setEstimate(null);
      setError("Could not reach the estimate route.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const clear = useCallback(() => {
    setEstimate(null);
    setError(null);
  }, []);

  return { estimate, loading, error, request, clear };
}
