import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import { SARVAM_MODEL_IDS, type SttMode } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * Saaras v4 speech-to-text adapter.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/speech-to-text   (multipart/form-data)
 *   fields: file, model="saaras:v4", mode (transcribe|translate|verbatim|translit|codemix),
 *           language_code (BCP-47 or "unknown")
 *   response: { transcript, language_code, language_probability? }
 * REST accepts up to 30 seconds of audio per request.
 */

export const STT_MAX_SECONDS = 30;
export const STT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB local guard (docs limit is duration-based)
export const STT_ALLOWED_TYPES = [
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
  "audio/ogg",
  "audio/opus",
  "audio/webm",
  "audio/aiff",
  "audio/amr",
  "audio/wma",
  "video/webm",
  "video/mp4",
  // Some browsers and clients send a generic type; the API detects the codec itself.
  "application/octet-stream",
];

export interface TranscribeOptions {
  file: Blob;
  filename?: string;
  languageCode?: string;
  mode?: SttMode;
}

export interface TranscribeResult {
  transcript: string;
  languageCode: string | null;
  languageProbability: number | null;
  requestId: string | null;
  latencyMs: number;
}

interface RawSttResponse {
  request_id?: string | null;
  transcript?: string;
  language_code?: string | null;
  language_probability?: number | null;
}

export async function transcribeAudio(options: TranscribeOptions): Promise<TranscribeResult> {
  if (!options.file || options.file.size === 0) {
    throw new SarvamError("invalid_response", "The audio file is empty.");
  }
  if (options.file.size > STT_MAX_BYTES) {
    throw new SarvamError("invalid_response", "The audio file is larger than the 10 MB limit.");
  }

  const form = new FormData();
  form.append("file", options.file, options.filename ?? "recording.webm");
  form.append("model", SARVAM_MODEL_IDS.speechToText);
  form.append("mode", options.mode ?? "transcribe");
  form.append("language_code", options.languageCode && options.languageCode !== "unknown" ? options.languageCode : "unknown");

  const { data, latencyMs } = await sarvamCall<RawSttResponse>({
    path: "/speech-to-text",
    formData: form,
    timeoutMs: 90_000,
  });

  if (typeof data?.transcript !== "string") {
    throw new SarvamError("invalid_response", "Sarvam returned no transcript.");
  }

  return {
    transcript: data.transcript,
    languageCode: data.language_code ?? null,
    languageProbability: typeof data.language_probability === "number" ? data.language_probability : null,
    requestId: data.request_id ?? null,
    latencyMs,
  };
}
