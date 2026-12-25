import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { TokenFactoryLab } from "@/components/playground/token-factory-lab";

export const metadata = { title: "Token Factory · Sarvam Playground" };

export default function TokenFactoryPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Sarvam Token Factory · sarvam-105b"
        title="Chat playground"
        description="Send a system prompt and a user prompt to the chat completions endpoint. Try streaming, JSON mode and structured outputs, and see the token usage and processing time the API returns."
      />
      <TokenFactoryLab />
    </div>
  );
}
