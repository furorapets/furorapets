import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Plus Jakarta Sans'", "Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
      },
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        canvas: "#F4F5F9",
        surface: "#FFFFFF",
        slate: {
          850: "#172033",
        },
      },
      boxShadow: {
        soft: "none",
        card: "none",
        floating: "none",
      },
      borderRadius: {
        "2.5xl": "1.25rem", // 20px
        "3xl": "1.5rem",    // 24px
      },
    },
  },
  plugins: [],
};
export default config;
