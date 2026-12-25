import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { TranslationLab } from "@/components/playground/translation-lab";

export const metadata = { title: "Translation · Sarvam Playground" };

export default function TranslationPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Mayura · Sarvam-Translate · transliteration · language ID"
        title="Multilingual translation"
        description="Translate study notes between English, Hindi, Bengali, Tamil, Marathi and more. Compare the original and the translation side by side — the original is never replaced."
      />
      <TranslationLab />
    </div>
  );
}
