import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NetPulse — Cloud Server Monitoring Dashboard",
  description:
    "Platform pemantauan kondisi server real-time (CPU, RAM, Uptime) dengan sistem peringatan otomatis Telegram & Discord.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body className="min-h-dvh bg-np-paper text-np-ink font-sans antialiased">
        {children}
      </body>
    </html>
  );
}
