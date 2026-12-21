import type { Metadata } from "next";
import { Inter, Geist_Mono, Source_Serif_4 } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { Disclaimer } from "@/components/disclaimer";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"] });

// Absolute base for link-preview images: the Vercel production domain when deployed.
const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "RegPilot · AI compliance copilot for GIFT IFSC",
  description:
    "Ask questions about IFSCA regulations and circulars and get answers that cite the exact clause.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable} ${serif.variable}`}>
      <body className="min-h-dvh antialiased">
        <TooltipProvider>
          <div className="flex min-h-dvh flex-col">
            <SiteHeader />
            <Disclaimer />
            <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
              {children}
            </main>
            <footer className="border-t bg-card">
              <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p>
                  <span className="font-serif font-semibold text-navy">RegPilot</span> · answers
                  only from official IFSCA regulations and circulars, with every citation checked by
                  code.
                </p>
                <p>Prototype · not legal advice</p>
              </div>
            </footer>
          </div>
        </TooltipProvider>
      </body>
    </html>
  );
}
