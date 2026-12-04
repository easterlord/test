import type { Metadata, Viewport } from "next";
import { Inter, Roboto } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
  weight: ["300", "400", "500", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "KGF FY 83/84 — Investment Fund Management",
  description:
    "KGF FY 83/84 investor portal and internal fund administration. Shares are managed entirely internally by KGF.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='6' fill='%230A2540'/><text x='16' y='21' font-family='Arial' font-size='11' font-weight='bold' fill='%23F97316' text-anchor='middle'>KGF</text></svg>",
  },
};

export const viewport: Viewport = {
  themeColor: "#0A2540",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.variable} ${roboto.variable} antialiased bg-[#0A2540] text-slate-100 font-sans`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
