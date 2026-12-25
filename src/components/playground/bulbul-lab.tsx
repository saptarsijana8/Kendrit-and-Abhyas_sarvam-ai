"use client";

import { useState } from "react";
import { AudioPlayer } from "@/components/audio/audio-player";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ResultCard } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { postJson, usePlaygroundCall } from "@/components/playground/use-playground-call";
import { BULBUL_VOICES, SARVAM_LANGUAGES } from "@/lib/sarvam/catalogue";
import { wavDurationSeconds } from "@/lib/sarvam/audio";

interface TtsResponse {
  mode: "real" | "demo";
  audioBase64: string;
  mimeType: string;
  codec: string;
  characters: number;
  latencyMs: number;
  estimatedCostInr: number;
  notice?: string;
}

const MAX_CHARS = 2500;

export function BulbulLab() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [text, setText] = useState("नमस्ते! आज हम प्रकाश संश्लेषण के बारे में सीखेंगे।");
  const [languageCode, setLanguageCode] = useState("hi-IN");
  const [speaker, setSpeaker] = useState<string>(BULBUL_VOICES[0].id);
  const [pace, setPace] = useState("1.0");
  const [codec, setCodec] = useState("wav");
  const { loading, result, run } = usePlaygroundCall<TtsResponse>();
  const est = useEstimate();

  function askEstimate() {
    void est.request({ operation: "tts", characters: Math.max(1, Math.min(2500, text.length)) });
  }

  async function speak(confirmed = false) {
    await run(
      "/api/sarvam/text-to-speech",
      postJson({
        text,
        languageCode,
        speaker,
        pace: Number(pace),
        outputCodec: codec,
        demo,
        confirmed,
      }),
    );
  }

  const remaining = MAX_CHARS - text.length;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Text to speech</CardTitle>
            <CardHint className="mt-1">
              POST /text-to-speech with model bulbul:v4-flash. Up to {MAX_CHARS} characters per request. Audio comes back as base64 and
              is not stored on the server.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5">
          <Label htmlFor="bulbul-text">Text to speak</Label>
          <Textarea
            id="bulbul-text"
            rows={4}
            value={text}
            maxLength={MAX_CHARS}
            onChange={(event) => setText(event.target.value)}
          />
          <p className="mt-1 text-xs text-slate">
            {text.length} / {MAX_CHARS} characters{remaining < 200 ? ` · ${remaining} left` : ""}
          </p>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="bulbul-lang">Language</Label>
            <Select id="bulbul-lang" value={languageCode} onChange={(event) => setLanguageCode(event.target.value)}>
              {SARVAM_LANGUAGES.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="bulbul-voice">Voice (v4 persona)</Label>
            <Select id="bulbul-voice" value={speaker} onChange={(event) => setSpeaker(event.target.value)}>
              {BULBUL_VOICES.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate">Persona language tag is not a restriction: any language works with any persona.</p>
          </div>
          <div>
            <Label htmlFor="bulbul-pace">Pace (0.5 – 2.0)</Label>
            <Select id="bulbul-pace" value={pace} onChange={(event) => setPace(event.target.value)}>
              <option value="0.75">0.75 — slower</option>
              <option value="1.0">1.0 — normal</option>
              <option value="1.25">1.25 — a little faster</option>
              <option value="1.5">1.5 — faster</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="bulbul-codec">Audio format</Label>
            <Select id="bulbul-codec" value={codec} onChange={(event) => setCodec(event.target.value)}>
              <option value="wav">WAV</option>
              <option value="mp3">MP3</option>
              <option value="opus">Opus</option>
            </Select>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => (demo ? void speak() : askEstimate())}
            disabled={loading || est.loading || text.trim().length === 0}
          >
            {loading ? "Generating…" : est.loading ? "Estimating…" : "Generate speech"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              setText("");
            }}
            disabled={loading}
          >
            Clear
          </Button>
        </div>

        <div className="mt-4">
          <EstimateCard
            estimate={est.estimate}
            error={est.error}
            busy={loading}
            onConfirm={() => {
              est.clear();
              void speak(true);
            }}
            onCancel={est.clear}
          />
        </div>
      </Card>

      {result ? (
        <Card>
          <CardTitle>Generated audio</CardTitle>
          <div className="mt-3">
            <ResultCard result={result} showRaw={!result.ok}>
              {result.ok && result.data?.audioBase64 ? (
                <div className="space-y-3">
                  <AudioPlayer
                    base64={result.data.audioBase64}
                    mimeType={result.data.mimeType}
                    filename={`speech.${result.data.codec}`}
                    label={[
                      `${result.data.characters} characters`,
                      result.data.codec.toUpperCase(),
                      wavDurationSeconds(result.data.audioBase64) !== null
                        ? `${wavDurationSeconds(result.data.audioBase64)} s audio`
                        : "duration not returned for this format",
                    ].join(" · ")}
                  />
                  {result.data.notice ? <p className="text-xs text-[#8a5a3c]">{result.data.notice}</p> : null}
                </div>
              ) : null}
            </ResultCard>
          </div>
          {!result.ok ? <div className="mt-3"><ErrorNotice error={result.error} onConfirm={() => void speak(true)} /></div> : null}
        </Card>
      ) : null}
    </div>
  );
}
