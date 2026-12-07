import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Open-MilSim | WebGPU Ballistics & Physiology Proving Ground (UE 5.8 Architecture)',
  description:
    'Modular three-layer military simulation built in Next.js + Three.js r187 WebGPU with 1:1 Unreal Engine 5.8 DataTables, RK4 G1/G7 ballistics, Pandolf/ATLS physiology, and horizontal role progression.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="bg-slate-950 text-slate-100 antialiased selection:bg-amber-500/30 selection:text-amber-200 overflow-hidden">
        {children}
      </body>
    </html>
  );
}
