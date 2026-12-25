import { signOutAction } from "@/app/auth/actions";
import { BottomNav, MobileHeader, SidebarNav, type NavItem } from "@/components/navigation/app-nav";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireTeacher } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const session = await requireTeacher();
  const t = translatorFor(session.profile.preferred_language);

  const items: NavItem[] = [
    { href: "/teacher", label: t("teacher_classes"), icon: "teacher" },
    { href: "/teacher/content", label: t("nav_content"), icon: "content" },
    { href: "/teacher/review", label: t("nav_review"), icon: "review" },
    { href: "/home", label: t("nav_home"), icon: "home" },
  ];

  const footer = (
    <div className="space-y-3 px-2">
      <p className="truncate text-sm font-medium text-ink">{session.profile.display_name}</p>
      <p className="text-xs text-slate">Teacher workspace</p>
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
      <BottomNav items={items} />
    </div>
  );
}
