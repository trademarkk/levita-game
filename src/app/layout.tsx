import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LEVITA: книга о Гарри Поттере",
  description: "Новогоднее приключение команды LEVITA в зимнем Хогвартсе",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
