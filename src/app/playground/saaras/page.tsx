import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { SaarasLab } from "@/components/playground/saaras-lab";

export const metadata = { title: "Saaras v4 · Sarvam Playground" };

export default function SaarasPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Saaras v4 · saaras:v4"
        title="Speech to text"
        description="Speak a question or upload a clip, review the transcript, edit it, then send it to the AI Tutor. Five output modes: transcribe, translate to English, verbatim, transliterate and code-mix."
      />
      <SaarasLab />
    </div>
  );
}
