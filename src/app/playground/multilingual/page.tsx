import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { MultilingualDemo } from "@/components/playground/multilingual";

export const metadata = { title: "Multilingual · Sarvam Playground" };

export default function MultilingualPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Token Factory → Mayura → Bulbul v4 Flash"
        title="Multilingual learning"
        description="Ask a question in Hindi, get the answer from Sarvam 105B, translate it into Bengali with Mayura and listen to both versions from Bulbul v4 Flash. Original and translation are shown side by side."
      />
      <MultilingualDemo />
    </div>
  );
}
