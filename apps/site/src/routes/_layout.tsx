import type { Metadata, Viewport } from "@shadow-js/dusk";
import { Outlet } from "@shadow-js/router";
import { T } from "../components/text.tsx";

export const metadata: Metadata = {
  metadataBase: import.meta.env.DUSK_PUBLIC_SITE_URL || "http://localhost:5400",
  title: { default: "Muharrir محرّر", template: "%s | Muharrir" },
  description:
    "An open source text editor for React that writes in both directions, from a comment box to a full document.",
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName: "Muharrir", images: ["/social.png"] },
  twitter: { card: "summary_large_image", images: ["/social.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
};

export default function Layout() {
  return (
    <>
      <a class="skip" href="#content">
        <T en="Skip to the content" ar="انتقل إلى المحتوى" />
      </a>
      <Outlet />
    </>
  );
}

export { Missing as notFound } from "../components/missing.tsx";
