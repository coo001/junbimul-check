import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "내일 가방",
  description: "학교·돌봄·학원 공지를 모아 내일 아침 가방 한 장을 만드세요.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
