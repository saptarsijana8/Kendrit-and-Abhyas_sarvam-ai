import { PlaygroundDashboard } from "@/components/playground/playground-dashboard";
import { SectionHeading } from "@/components/ui/card";

export const metadata = { title: "Sarvam Playground" };

export default function PlaygroundHomePage() {
  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">Sarvam AI ecosystem</p>
        <SectionHeading className="mt-1">Playground</SectionHeading>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate">
          Every Sarvam API the project uses, with a real request, a real response and its cost estimate. Each page can run in{" "}
          <strong className="font-medium text-ink">Real API mode</strong> (calls Sarvam with the server-side key) or{" "}
          <strong className="font-medium text-ink">Demo mode</strong> (a clearly labelled local sample, no credits used).
        </p>
      </div>
      <PlaygroundDashboard />
    </div>
  );
}
