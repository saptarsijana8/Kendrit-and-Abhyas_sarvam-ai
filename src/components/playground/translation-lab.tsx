"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHint, CardTitle } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Label, Select, Textarea } from "@/components/ui/field";
import { EstimateCard } from "@/components/playground/estimate-card";
import { ErrorNotice, ResultCard, SectionLabel } from "@/components/playground/result-panel";
import { useEstimate } from "@/components/playground/use-estimate";
import { DemoModeToggle, useSarvamStatus } from "@/components/playground/use-sarvam-status";
import { postJson, usePlaygroundCall } from "@/components/playground/use-playground-call";
import { OUTPUT_SCRIPTS, SARVAM_LANGUAGES, TRANSLATION_MODES } from "@/lib/sarvam/catalogue";

interface TranslateResponse {
  mode: "real" | "demo";
  action: string;
  translatedText?: string;
  transliteratedText?: string;
  languageCode?: string | null;
  scriptCode?: string | null;
  sourceLanguageCode?: string | null;
  characters?: number;
  latencyMs: number;
  estimatedCostInr: number;
  notice?: string;
}

export function TranslationLab() {
  const status = useSarvamStatus();
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const demo = demoChoice ?? status?.configured === false;
  const [action, setAction] = useState<"translate" | "transliterate" | "lid">("translate");
  const [input, setInput] = useState("Photosynthesis is the process by which green plants make their own food using sunlight.");
  const [sourceLanguageCode, setSourceLanguageCode] = useState("auto");
  const [targetLanguageCode, setTargetLanguageCode] = useState("hi-IN");
  const [model, setModel] = useState<"mayura:v1" | "sarvam-translate:v1">("mayura:v1");
  const [mode, setMode] = useState("formal");
  const [outputScript, setOutputScript] = useState("native");
  const [numeralsFormat, setNumeralsFormat] = useState("international");
  const [speakerGender, setSpeakerGender] = useState("Female");
  const { loading, result, run } = usePlaygroundCall<TranslateResponse>();
  const est = useEstimate();

  const maxChars = action === "translate" ? (model === "mayura:v1" ? 1000 : 2000) : 1000;

  function askEstimate() {
    void est.request({ operation: "translate", action, input, model });
  }

  async function send(confirmed = false) {
    await run(
      "/api/sarvam/translate",
      postJson({
        action,
        input,
        sourceLanguageCode,
        targetLanguageCode,
        model,
        mode: action === "translate" && model === "mayura:v1" ? mode : undefined,
        outputScript: action === "translate" && model === "mayura:v1" && outputScript !== "native" ? outputScript : undefined,
        numeralsFormat,
        speakerGender: action === "translate" ? speakerGender : undefined,
        demo,
        confirmed,
      }),
    );
  }

  const output = result?.ok ? (result.data?.translatedText ?? result.data?.transliteratedText ?? null) : null;

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>Translate, transliterate, identify</CardTitle>
            <CardHint className="mt-1">
              Mayura (mayura:v1) gives formal, colloquial and code-mixed styles with script control across 11 languages. Sarvam-Translate
              (sarvam-translate:v1) covers all 22 scheduled languages in formal style.
            </CardHint>
          </div>
          <DemoModeToggle demo={demo} onChange={setDemoChoice} />
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="tr-action">Action</Label>
            <Select id="tr-action" value={action} onChange={(event) => setAction(event.target.value as "translate" | "transliterate" | "lid")}>
              <option value="translate">Translate</option>
              <option value="transliterate">Transliterate (script change)</option>
              <option value="lid">Identify language</option>
            </Select>
          </div>
          {action !== "lid" ? (
            <>
              <div>
                <Label htmlFor="tr-source">Source language</Label>
                <Select id="tr-source" value={sourceLanguageCode} onChange={(event) => setSourceLanguageCode(event.target.value)}>
                  <option value="auto">Auto-detect</option>
                  {SARVAM_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="tr-target">Target language</Label>
                <Select id="tr-target" value={targetLanguageCode} onChange={(event) => setTargetLanguageCode(event.target.value)}>
                  {SARVAM_LANGUAGES.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label}
                    </option>
                  ))}
                </Select>
              </div>
            </>
          ) : null}
        </div>

        {action === "translate" ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="tr-model">Model</Label>
              <Select id="tr-model" value={model} onChange={(event) => setModel(event.target.value as "mayura:v1" | "sarvam-translate:v1")}>
                <option value="mayura:v1">Mayura (mayura:v1)</option>
                <option value="sarvam-translate:v1">Sarvam-Translate (sarvam-translate:v1)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="tr-mode">Style</Label>
              <Select id="tr-mode" value={mode} onChange={(event) => setMode(event.target.value)} disabled={model === "sarvam-translate:v1"}>
                {TRANSLATION_MODES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
              {model === "sarvam-translate:v1" ? <p className="mt-1 text-xs text-slate">Formal only on this model.</p> : null}
            </div>
            <div>
              <Label htmlFor="tr-script">Output script</Label>
              <Select id="tr-script" value={outputScript} onChange={(event) => setOutputScript(event.target.value)} disabled={model === "sarvam-translate:v1"}>
                <option value="native">Native script (default)</option>
                {OUTPUT_SCRIPTS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="tr-numerals">Numerals</Label>
              <Select id="tr-numerals" value={numeralsFormat} onChange={(event) => setNumeralsFormat(event.target.value)}>
                <option value="international">International (0-9)</option>
                <option value="native">Native (९८४…)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="tr-gender">Speaker gender</Label>
              <Select id="tr-gender" value={speakerGender} onChange={(event) => setSpeakerGender(event.target.value)}>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </Select>
            </div>
          </div>
        ) : null}

        <div className="mt-4">
          <Label htmlFor="tr-input">Input text</Label>
          <Textarea id="tr-input" rows={4} value={input} onChange={(event) => setInput(event.target.value)} />
          <p className="mt-1 text-xs text-slate">
            {input.length} / {maxChars} characters
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button
            onClick={() => (demo ? void send() : askEstimate())}
            disabled={loading || est.loading || input.trim().length === 0}
          >
            {loading
              ? "Working…"
              : est.loading
                ? "Estimating…"
                : action === "lid"
                  ? "Identify language"
                  : action === "transliterate"
                    ? "Transliterate"
                    : "Translate"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              est.clear();
              setInput("");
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
              void send(true);
            }}
            onCancel={est.clear}
          />
        </div>
      </Card>

      {result ? (
        <Card>
          <CardTitle>Result</CardTitle>
          <div className="mt-3">
            <ResultCard result={result} showRaw={false}>
              {result.ok ? (
                <div className="space-y-4">
                  {result.data?.action === "lid" ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-2xl bg-ivory/60 p-4">
                        <SectionLabel>Language</SectionLabel>
                        <p className="mt-1 text-lg font-semibold text-ink">{result.data?.languageCode ?? "—"}</p>
                      </div>
                      <div className="rounded-2xl bg-ivory/60 p-4">
                        <SectionLabel>Script</SectionLabel>
                        <p className="mt-1 text-lg font-semibold text-ink">{result.data?.scriptCode ?? "—"}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <SectionLabel>Original</SectionLabel>
                        <p className="mt-1 whitespace-pre-wrap rounded-2xl bg-ivory/60 p-4 text-sm leading-relaxed text-ink">{input}</p>
                      </div>
                      <div>
                        <div className="flex items-center justify-between">
                          <SectionLabel>{result.data?.action === "transliterate" ? "Transliterated" : "Translated"}</SectionLabel>
                          {output ? <CopyButton value={output} label="Copy output" /> : null}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap rounded-2xl bg-teal-soft/60 p-4 text-sm leading-relaxed text-ink">{output}</p>
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-slate">
                    Detected source: {result.data?.sourceLanguageCode ?? "—"} · characters sent: {result.data?.characters ?? input.length}
                  </p>
                </div>
              ) : null}
            </ResultCard>
          </div>
          {!result.ok ? <div className="mt-3"><ErrorNotice error={result.error} onConfirm={() => void send(true)} /></div> : null}
        </Card>
      ) : null}
    </div>
  );
}
