import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

/**
 * Tailwind consome exclusivamente os tokens semânticos definidos em
 * src/styles/tokens.css. Nunca usar hex direto nos componentes.
 */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: { center: true, padding: "1rem" },
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        background: token("background"),
        sidebar: token("sidebar"),
        surface: { DEFAULT: token("surface"), elevated: token("surface-elevated") },
        border: token("border"),
        input: token("border"),
        ring: token("ring"),
        foreground: token("text-primary"),
        muted: { DEFAULT: token("surface-elevated"), foreground: token("text-secondary") },
        primary: { DEFAULT: token("primary"), hover: token("primary-hover"), foreground: token("primary-foreground") },
        accent: { DEFAULT: token("accent"), foreground: token("accent-foreground") },
        selected: "var(--selected)",
        success: token("success"),
        warning: token("warning"),
        danger: token("danger"),
        brand: {
          primary: "#360ACF",
          secondary: "#7424E7",
          accent: "#1AAFE2",
          light: "#F2EFF6",
          dark: "#17141C",
        },
      },
      borderRadius: {
        lg: "12px",
        md: "10px",
        sm: "8px",
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #1AAFE2 0%, #360ACF 50%, #7424E7 100%)",
      },
      boxShadow: {
        soft: "0 1px 2px 0 rgb(0 0 0 / 0.08), 0 1px 1px -1px rgb(0 0 0 / 0.06)",
        pop: "0 12px 32px -12px rgb(0 0 0 / 0.35), 0 2px 6px -2px rgb(0 0 0 / 0.12)",
      },
      transitionDuration: { DEFAULT: "180ms" },
      keyframes: {
        shimmer: { "100%": { transform: "translateX(100%)" } },
        "pulse-ring": {
          "0%": { boxShadow: "0 0 0 0 rgb(26 175 226 / 0.45)" },
          "100%": { boxShadow: "0 0 0 6px rgb(26 175 226 / 0)" },
        },
        float: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s infinite",
        "pulse-ring": "pulse-ring 1.8s ease-out infinite",
        float: "float 9s ease-in-out infinite",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
