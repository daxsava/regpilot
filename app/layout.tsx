import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { Disclaimer } from "@/components/disclaimer";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "RegPilot · AI compliance copilot for GIFT IFSC",
  description:
    "Ask questions about IFSCA regulations and circulars and get answers that cite the exact clause.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh antialiased">
        <TooltipProvider>
          <div className="flex min-h-dvh flex-col">
            <SiteHeader />
            <Disclaimer />
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">{children}</main>
            <footer className="border-t py-4 text-center text-xs text-muted-foreground">
              RegPilot prototype · Sources: IFSCA regulations and circulars
            </footer>
          </div>
        </TooltipProvider>
      </body>
    </html>
  );
}
