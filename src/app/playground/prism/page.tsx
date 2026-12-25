import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { PrismLab } from "@/components/playground/prism-lab";

export const metadata = { title: "Sarvam Prism · Sarvam Playground" };

export default function PrismPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Sarvam Prism · sarvam-prism"
        title="Structured decisions"
        description="Ask yes/no, multiple-choice and ordered-scale questions about one input and read the probability for every option. Useful for routing a question, classifying a mistake or rating difficulty — never for grading."
      />
      <PrismLab />
    </div>
  );
}
