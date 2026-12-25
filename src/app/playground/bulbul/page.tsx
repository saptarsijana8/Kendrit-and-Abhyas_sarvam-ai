import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { BulbulLab } from "@/components/playground/bulbul-lab";

export const metadata = { title: "Bulbul v4 Flash · Sarvam Playground" };

export default function BulbulPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Bulbul v4 Flash · bulbul:v4-flash"
        title="Text to speech"
        description="Type or paste text, pick a language and a v4 persona voice, then generate audio you can play and download. The same endpoint powers the Listen button on tutor answers."
      />
      <BulbulLab />
    </div>
  );
}
