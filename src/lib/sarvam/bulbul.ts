import "server-only";
import { sarvamCall } from "@/lib/sarvam/client";
import { SARVAM_MODEL_IDS } from "@/lib/sarvam/config";
import { SarvamError } from "@/lib/sarvam/errors";

/**
 * Bulbul v4 Flash text-to-speech adapter.
 *
 * Verified against docs.sarvam.ai on 2026-12-25:
 *   POST https://api.sarvam.ai/text-to-speech   (application/json)
 *   body: { text (1..2500 chars), language_code, model="bulbul:v4-flash", speaker,
 *           pace?, pitch?, loudness?, temperature?, output_audio_codec?, speech_sample_rate? }
 *   response: { request_id, audios: [base64 wav by default] }
 * A speaker must belong to the model: v3 names such as "shubh" are rejected on v4.
 */

export const TTS_MAX_CHARS = 2500;

export const AUDIO_MIME: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  flac: "audio/flac",
  opus: "audio/ogg",
  linear16: "audio/wav",
  mulaw: "audio/basic",
  alaw: "audio/basic",
};

export interface SynthesizeOptions {
  text: string;
  languageCode: string;
  speaker?: string;
  pace?: number;
  pitch?: number;
  temperature?: number;
  outputCodec?: string;
  sampleRate?: number;
}

export interface SynthesizeResult {
  audioBase64: string;
  mimeType: string;
  codec: string;
  requestId: string | null;
  characters: number;
  latencyMs: number;
}

interface RawTtsResponse {
  request_id?: string | null;
  audios?: string[];
}

export async function synthesizeSpeech(options: SynthesizeOptions): Promise<SynthesizeResult> {
  const text = options.text;
  if (!text || text.trim().length === 0) {
    throw new SarvamError("invalid_response", "Add some text to speak.");
  }
  if (text.length > TTS_MAX_CHARS) {
    throw new SarvamError("invalid_response", `Bulbul accepts at most ${TTS_MAX_CHARS} characters per request.`);
  }

  const codec = (options.outputCodec ?? "wav").toLowerCase();
  const body: Record<string, unknown> = {
    text,
    language_code: options.languageCode,
    model: SARVAM_MODEL_IDS.textToSpeech,
    speaker: options.speaker ?? "shubh_enhi_ads",
    output_audio_codec: codec,
  };
  if (options.pace !== undefined) body.pace = options.pace;
  if (options.pitch !== undefined) body.pitch = options.pitch;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.sampleRate !== undefined) body.speech_sample_rate = options.sampleRate;
  // "opus" fails at the default 22,050 Hz (docs) — pick a supported rate.
  if (codec === "opus" && options.sampleRate === undefined) body.speech_sample_rate = 24000;

  const { data, latencyMs } = await sarvamCall<RawTtsResponse>({
    path: "/text-to-speech",
    json: body,
    timeoutMs: 90_000,
  });

  const audioBase64 = data?.audios?.[0];
  if (typeof audioBase64 !== "string" || audioBase64.length === 0) {
    throw new SarvamError("invalid_response", "Sarvam returned no audio.");
  }

  return {
    audioBase64,
    mimeType: AUDIO_MIME[codec] ?? "audio/wav",
    codec,
    requestId: data.request_id ?? null,
    characters: text.length,
    latencyMs,
  };
}
