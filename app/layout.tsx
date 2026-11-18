import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '參數化 3D 建模',
  description: '個人用參數化 3D 列印建模工具',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  );
}
