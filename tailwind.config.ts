import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        upshift: {
          green: "#176b50",
          greenDark: "#10523d",
          greenSoft: "#e7f4ed",
          orange: "#ef9e51",
          paper: "#f7f9f6",
          ink: "#15211e",
          line: "#e4e9e5",
          muted: "#68736f",
        },
        navy: {
          900: "#0b132b",
          800: "#1c2541",
          700: "#3a506b",
        }
      },
      fontFamily: {
        sans: ["var(--font-dm-sans)", "DM Sans", "sans-serif"],
        heading: ["var(--font-manrope)", "Manrope", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
