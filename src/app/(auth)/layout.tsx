import Link from "next/link";
import { Icon } from "@/components/ui/icon";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-ivory">
      <div className="dot-grid flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center justify-center gap-2.5 text-ink">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-teal text-white" aria-hidden="true">
              <Icon name="spark" width={20} height={20} />
            </span>
            <span className="text-lg font-semibold tracking-tight">Kendrit &amp; Abhyas</span>
          </Link>
          {children}
        </div>
      </div>
    </div>
  );
}
