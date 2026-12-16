import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: { default: "BizMind: record what happened, know how your business is doing", template: "%s | BizMind" },
  description:
    "Simple record-keeping for Nigerian small businesses. Record sales, expenses, stock and debts, and see what they mean.",
  applicationName: "BizMind",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#12284c" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
