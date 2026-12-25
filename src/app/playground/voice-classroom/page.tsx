import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { VoiceClassroom } from "@/components/playground/voice-classroom";

export const metadata = { title: "Voice Classroom · Sarvam Playground" };

export default function VoiceClassroomPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Saaras v4 → Token Factory → Bulbul v4 Flash"
        title="Voice Classroom"
        description="Speak a question, read the transcript, get an answer from Sarvam 105B and hear it spoken. Each step shows the API, its status, its latency and its estimated cost — and asks for a cost estimate before it runs."
      />
      <VoiceClassroom />
    </div>
  );
}
