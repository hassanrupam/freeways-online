import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        night: "var(--night)",
        plate: "var(--plate)",
        "plate-strong": "var(--plate-strong)",
        text: "var(--text)",
        soft: "var(--soft)",
        muted: "var(--muted)",
        mint: "var(--mint)",
        amber: "var(--amber)",
        "danger-soft": "#ff8fa8",
        line: "var(--line)",
      },
      fontFamily: {
        barlow: ['barlow', 'sans-serif'], // Custom font name
      },
    },
  },
} satisfies Config;
