import { SectionHeading } from "@/components/ui/card";

export function PlaygroundPageHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <header>
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate/70">{eyebrow}</p>
      <SectionHeading className="mt-1">{title}</SectionHeading>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate">{description}</p>
    </header>
  );
}
