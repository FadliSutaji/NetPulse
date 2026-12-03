import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        np: {
          ink: "#1f1f1f",
          cream: "#f6f7ed",
          surface: "#f4f4f4",
          paper: "#ffffff",
          line: "#e5e6df",
          muted: "#63635e",
        },
      },
      fontFamily: {
        sans: [
          '"General Sans"',
          '"Plus Jakarta Sans"',
          '"Inter"',
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [],
};
export default config;
