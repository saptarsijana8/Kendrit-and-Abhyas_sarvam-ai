import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { EmbeddingsLab } from "@/components/playground/embeddings-lab";

export const metadata = { title: "Embeddings · Sarvam Playground" };

export default function EmbeddingsPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="EmbeddingGemma 2 · embeddinggemma-2"
        title="Embeddings and semantic search"
        description="Turn text into 768-dimension vectors, compare meaning, search a small temporary passage index and spot near-duplicate questions. The index lives in browser memory only."
      />
      <EmbeddingsLab />
    </div>
  );
}
