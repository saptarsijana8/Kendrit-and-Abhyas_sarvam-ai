import Link from "next/link";
import { signOutAction } from "@/app/auth/actions";
import { BottomNav, MobileHeader, SidebarNav, type NavItem } from "@/components/navigation/app-nav";
import { SubmitButton } from "@/components/ui/submit-button";
import { isTeacher, requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);

  const items: NavItem[] = [
    { href: "/home", label: t("nav_home"), icon: "home" },
    { href: "/ask", label: t("nav_ask"), icon: "ask" },
    { href: "/recall", label: t("nav_recall"), icon: "recall" },
    { href: "/practice", label: t("nav_practice"), icon: "practice" },
    { href: "/journey", label: t("nav_journey"), icon: "journey" },
    { href: "/settings", label: t("nav_settings"), icon: "settings" },
  ];

  if (isTeacher(session.profile.role)) {
    items.push({ href: "/teacher", label: t("nav_teacher"), icon: "teacher" });
  }

  const footer = (
    <div className="space-y-3 px-2">
      <Link
        href="/playground"
        prefetch={false}
        className="block rounded-2xl px-3 py-2 text-sm text-slate transition-colors hover:bg-surface hover:text-ink"
      >
        Sarvam Playground
      </Link>
      <p className="truncate text-sm font-medium text-ink">{session.profile.display_name}</p>
      <form action={signOutAction}>
        <SubmitButton variant="ghost" size="sm" className="w-full justify-start px-3">
          {t("sign_out")}
        </SubmitButton>
      </form>
    </div>
  );

  return (
    <div className="min-h-screen bg-ivory" lang={session.profile.preferred_language}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-teal focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>
      <div className="mx-auto flex w-full max-w-6xl">
        <SidebarNav items={items} footer={footer} />
        <div className="min-w-0 flex-1">
          <MobileHeader />
          <main id="main" className="px-5 pb-28 pt-5 md:px-8 md:pb-16 md:pt-10">
            {children}
          </main>
        </div>
      </div>
      <BottomNav items={items.slice(0, 5)} />
    </div>
  );
}
