import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "Inter", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "JetBrains Mono", "ui-monospace", "monospace"],
      },
      colors: {
        rf: {
          bg: "var(--rf-bg)",
          surface: "var(--rf-surface)",
          elevated: "var(--rf-surface-elevated)",
          border: "var(--rf-border)",
          accent: "var(--rf-accent)",
          "accent-fg": "var(--rf-accent-fg)",
          "accent-soft": "var(--rf-accent-soft)",
          text: "var(--rf-text)",
          muted: "var(--rf-text-muted)",
          success: "var(--rf-success)",
          warning: "var(--rf-warning)",
          danger: "var(--rf-danger)",
          info: "var(--rf-info)",
        },
        border: "var(--rf-border)",
        input: "var(--rf-border)",
        ring: "var(--rf-accent)",
        background: "var(--rf-bg)",
        foreground: "var(--rf-text)",
        primary: {
          DEFAULT: "var(--rf-accent)",
          foreground: "var(--rf-accent-fg)",
        },
        secondary: {
          DEFAULT: "var(--rf-surface-elevated)",
          foreground: "var(--rf-text)",
        },
        muted: {
          DEFAULT: "var(--rf-surface-elevated)",
          foreground: "var(--rf-text-muted)",
        },
        card: {
          DEFAULT: "var(--rf-surface)",
          foreground: "var(--rf-text)",
        },
      },
      borderRadius: {
        xl: "14px",
        lg: "10px",
        md: "8px",
        sm: "6px",
      },
      keyframes: {
        "dash-flow": {
          "0%": { strokeDashoffset: "24" },
          "100%": { strokeDashoffset: "0" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.45" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        "dash-flow": "dash-flow 1.8s linear infinite",
        "pulse-soft": "pulse-soft 2.2s ease-in-out infinite",
        shimmer: "shimmer 1.8s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
