import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Kendrit & Abhyas",
    template: "%s · Kendrit & Abhyas",
  },
  description: "A calm, multilingual study companion: ask questions, revise gently, practise with purpose.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f6f2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ivory text-ink antialiased">{children}</body>
    </html>
  );
}
