import type { Metadata, Viewport } from "next"
import { Inter, Source_Serif_4 } from "next/font/google"
import "./globals.css"
import { Providers } from "./providers"

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" })
// Editorial face for headings. Variable: one file covers every weight.
const sourceSerif = Source_Serif_4({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-display" })

const siteName = "Behindplay"
const description =
  "The operating system for state sport: cricket operations, selection review, registrations, officials, ticketing, gate scanning and monitoring — one accountable platform for associations, federations and stadiums."

export const metadata: Metadata = {
  metadataBase: new URL("https://behindplay.com"),
  applicationName: siteName,
  title: {
    default: `${siteName} — Sports administration and operations`,
    template: `%s | ${siteName}`,
  },
  description,
  keywords: ["sports administration", "ticketing operations", "approvals", "quotas", "inventory", "gate scanning"],
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/favicon.ico", sizes: "any" }],
    apple: "/icon-192.png",
  },
  manifest: "/manifest.json",
}

export const viewport: Viewport = {
  themeColor: "#101021",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${sourceSerif.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
