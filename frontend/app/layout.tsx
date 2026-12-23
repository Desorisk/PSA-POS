import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PSA Market | Stall Rental Management",
  description: "Manage market stalls, vendors, rental agreements, rent charges, and rent payments.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
