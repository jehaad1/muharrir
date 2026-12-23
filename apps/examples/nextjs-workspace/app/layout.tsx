import "@muharrir/styles/muharrir.css";
import "./globals.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Muharrir · workspace",
  icons: { icon: "data:," },
  description: "A full document workspace built on Muharrir.",
};

export default function RootLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
