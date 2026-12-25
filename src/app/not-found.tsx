import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-5 text-center">
      <p className="text-sm font-medium uppercase tracking-[0.18em] text-teal-ink">Not found</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">We could not find that page</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate">It may have been moved, or the link may be incomplete.</p>
      <Link href="/home" className="mt-6 rounded-full bg-teal px-5 py-2.5 text-sm font-medium text-white">
        Back to home
      </Link>
    </main>
  );
}
