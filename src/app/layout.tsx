import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Через тернии к звёздам: Путь великих",
  description: "Волшебное приключение команды LEVITA — путь к замку",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
