"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ListenButton } from "@/components/audio/audio-player";
import { VoiceInputButton } from "@/components/audio/voice-input-button";
import { MessageActions } from "@/components/tutor/message-actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import type { TutorOutput } from "@/lib/sarvam/tutor-contract";
import type { TutorMode } from "@/lib/types";
import { cn } from "@/lib/utils/cn";

export interface ChatMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  tutor: TutorOutput | null;
  createdAt: string;
}

export interface ChatStrings {
  placeholder: string;
  send: string;
  thinking: string;
  modeHint: string;
  modeExplain: string;
  modeSolution: string;
  hintReminder: string;
  unavailable: string;
  rateLimited: string;
  genericError: string;
  saveForRevision: string;
  saved: string;
  report: string;
  reportSent: string;
}

interface Props {
  conversationId: string;
  initialMessages: ChatMessageView[];
  initialMode: TutorMode;
  /** When the first question is already stored, ask for the reply on mount. */
  autoReplyMessageId?: string | null;
  /** BCP-47 code of the conversation language, used for voice input and Listen. */
  speechLanguage?: string;
  /** False when SARVAM_ENABLE_PLAYGROUND=false: the speech routes are closed, so hide the voice buttons. */
  voiceEnabled?: boolean;
  strings: ChatStrings;
}

const MODES: Array<{ value: TutorMode; key: "modeHint" | "modeExplain" | "modeSolution" }> = [
  { value: "hint", key: "modeHint" },
  { value: "explain", key: "modeExplain" },
  { value: "solution", key: "modeSolution" },
];

function errorCopy(code: string, strings: ChatStrings): string {
  if (code === "RATE_LIMITED") return strings.rateLimited;
  if (code === "AI_NOT_CONFIGURED") return strings.unavailable;
  if (code === "NOT_CONFIGURED" || code === "RATE_LIMIT_UNAVAILABLE") return strings.genericError;
  if (code.startsWith("AI_")) return strings.unavailable;
  return strings.genericError;
}

export function TutorChat({ conversationId, initialMessages, initialMode, autoReplyMessageId, speechLanguage = "en-IN", voiceEnabled = true, strings }: Props) {
  const [messages, setMessages] = useState<ChatMessageView[]>(initialMessages);
  const [mode, setMode] = useState<TutorMode>(initialMode);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const autoSent = useRef(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending]);

  const send = useCallback(
    async (text: string, existingMessageId?: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      setSending(true);
      setError(null);

      try {
        const response = await fetch("/api/tutor", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            conversationId,
            message: trimmed,
            mode,
            ...(existingMessageId ? { existingMessageId } : {}),
          }),
        });
        const data = (await response.json().catch(() => null)) as
          | {
              error?: string;
              userMessage?: { id: string; createdAt: string };
              assistant?: { id: string | null; createdAt: string; tutor: TutorOutput };
            }
          | null;

        const assistant = data?.assistant;
        const userMessage = data?.userMessage;

        if (!response.ok || !assistant) {
          setError(errorCopy(data?.error ?? "AI_UNAVAILABLE", strings));
          return;
        }

        setMessages((prev) => [
          ...prev,
          ...(existingMessageId || !userMessage
            ? []
            : [
                {
                  id: userMessage.id,
                  role: "user" as const,
                  content: trimmed,
                  tutor: null,
                  createdAt: userMessage.createdAt,
                },
              ]),
          {
            id: assistant.id ?? `local-${Date.now()}`,
            role: "assistant" as const,
            content: JSON.stringify(assistant.tutor),
            tutor: assistant.tutor,
            createdAt: assistant.createdAt,
          },
        ]);
        setInput("");
      } catch {
        setError(strings.genericError);
      } finally {
        setSending(false);
      }
    },
    [conversationId, mode, sending, strings],
  );

  // First question already stored by the server action: fetch its reply once.
  useEffect(() => {
    if (!autoReplyMessageId || autoSent.current) return;
    autoSent.current = true;
    const message = initialMessages.find((m) => m.id === autoReplyMessageId);
    // This effect talks to an external system (the tutor API) exactly once on
    // mount; the state updates happen inside the async call, not in the body.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (message) void send(message.content, message.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  return (
    <div className="flex flex-col">
      <div className="space-y-5">
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-ink px-4 py-3 text-sm leading-relaxed text-white">
                {message.content}
              </p>
            </div>
          ) : (
            <article key={message.id} className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
              {message.tutor ? (
                <TutorReply tutor={message.tutor} speechLanguage={speechLanguage} voiceEnabled={voiceEnabled} />
              ) : (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{message.content}</p>
              )}
              <MessageActions
                messageId={message.id}
                strings={{
                  saveForRevision: strings.saveForRevision,
                  saved: strings.saved,
                  report: strings.report,
                  reportSent: strings.reportSent,
                }}
              />
            </article>
          ),
        )}

        {sending ? (
          <p role="status" className="text-sm text-slate">
            {strings.thinking}
          </p>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-2xl bg-apricot-soft px-4 py-3 text-sm text-[#8a5a3c]">
          {error}
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-6 rounded-3xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2" role="group" aria-label="Tutor mode">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
              disabled={sending}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                mode === m.value ? "bg-teal-soft text-teal-ink" : "text-slate hover:bg-ivory hover:text-ink",
              )}
            >
              {strings[m.key]}
            </button>
          ))}
          {mode === "hint" ? <span className="ml-1 text-xs text-slate/70">{strings.hintReminder}</span> : null}
        </div>

        <label htmlFor="tutor-input" className="sr-only">
          Your question
        </label>
        <Textarea
          id="tutor-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={strings.placeholder}
          maxLength={2000}
          rows={2}
          disabled={sending}
          className="border-transparent bg-ivory/60 focus:bg-surface"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(input);
            }
          }}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {voiceEnabled ? (
            <VoiceInputButton
              languageCode={speechLanguage}
              disabled={sending}
              onTranscript={(text) => setInput((previous) => (previous.trim() ? `${previous.trim()} ${text}` : text))}
            />
          ) : (
            <span />
          )}
          <Button type="submit" disabled={sending || input.trim().length === 0}>
            {strings.send}
          </Button>
        </div>
      </form>
    </div>
  );
}

function TutorReply({ tutor, speechLanguage, voiceEnabled }: { tutor: TutorOutput; speechLanguage: string; voiceEnabled: boolean }) {
  const spokenText = [
    tutor.restatement,
    tutor.concept,
    tutor.hint ? `Hint: ${tutor.hint}` : "",
    ...tutor.steps,
    tutor.answer ? `Answer: ${tutor.answer}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className="space-y-4 text-sm leading-relaxed text-ink">
      <p className="text-slate">{tutor.restatement}</p>

      <div>
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">The idea</p>
        <p className="mt-1.5">{tutor.concept}</p>
      </div>

      {tutor.hint ? (
        <div className="rounded-2xl bg-apricot-soft px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[#8a5a3c]/70">A hint</p>
          <p className="mt-1 text-[#6d4630]">{tutor.hint}</p>
        </div>
      ) : null}

      {tutor.steps.length > 0 ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">Steps</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            {tutor.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}

      {tutor.answer ? (
        <div className="rounded-2xl bg-teal-soft px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-teal-ink/80">Answer</p>
          <p className="mt-1 font-medium text-ink">{tutor.answer}</p>
        </div>
      ) : null}

      {tutor.uncertainty_note ? <p className="text-xs text-slate">Note: {tutor.uncertainty_note}</p> : null}

      {tutor.suggested_next_action ? (
        <p className="text-xs text-slate">Next: {tutor.suggested_next_action}</p>
      ) : null}

      {voiceEnabled ? (
        <div className="pt-1">
          <ListenButton text={spokenText} languageCode={speechLanguage} label="Listen to this answer" />
        </div>
      ) : null}
    </div>
  );
}
