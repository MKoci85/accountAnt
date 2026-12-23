import { Manrope, Geist_Mono } from "next/font/google";

const manrope = Manrope({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Las clases de `<html>`: las usan el layout raíz y `global-error`, que lo reemplaza. */
export const CLASES_HTML = `${manrope.variable} ${geistMono.variable} h-full antialiased`;
