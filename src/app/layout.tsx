import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Integrated Rehabilitation Monitoring System",
  description:
    "Clinic-based mouse and keyboard fine-motor rehabilitation monitoring platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <div className="disclaimer-bar">
          Integrated Rehabilitation Monitoring System · Clinical Research
          Prototype — Not a standalone medical diagnostic device.
        </div>
        {children}
      </body>
    </html>
  );
}
