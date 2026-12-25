import { PlaygroundPageHeader } from "@/components/playground/page-header";
import { DocumentAiLab } from "@/components/playground/document-ai-lab";

export const metadata = { title: "Document AI · Sarvam Playground" };

export default function DocumentAiPage() {
  return (
    <div className="space-y-6">
      <PlaygroundPageHeader
        eyebrow="Sarvam Vision / Document AI · sarvam-vision-v1"
        title="Document AI"
        description="Parse, Extract, Split and Classify PDFs and images in Indian languages and English. Upload a file, submit an asynchronous job, watch its status and read the result. Parse is the operation the Study Scanner builds on."
      />
      <DocumentAiLab />
    </div>
  );
}
