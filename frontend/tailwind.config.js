/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        clash: {
          dark: "#0B0E14",
          card: "#151A24",
          border: "#222A38",
          subtle: "#1B2230",
          green: "#00E701",
          greenHover: "#00C801",
          saffron: "#FF5722",
          saffronHover: "#E64A19",
          gold: "#FFD700",
          text: "#FFFFFF",
          muted: "#8E9BAE",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
      animation: {
        "pulse-fast": "pulse 1s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "bounce-short": "bounce 0.5s ease-in-out 2",
      },
    },
  },
  plugins: [],
};
