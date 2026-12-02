import { Hind_Siliguri, Inter, Newsreader } from "next/font/google";

/** Self-hosted by next/font at build time: no runtime request to Google. */
export const inter = Inter({ subsets: ["latin"], variable: "--nf-inter", display: "swap" });
// Newsreader: a newspaper serif with normal letter widths (Instrument Serif was condensed and looked squeezed).
export const serif = Newsreader({ subsets: ["latin"], style: ["normal", "italic"], variable: "--nf-serif", display: "swap" });
export const bangla = Hind_Siliguri({ subsets: ["bengali", "latin"], weight: ["400", "500", "600"], variable: "--nf-bangla", display: "swap" });

export const fontVars = `${inter.variable} ${serif.variable} ${bangla.variable}`;
