import type { Config } from "tailwindcss";
const config: Config = {
  darkMode: "class",
  content: [
    "./pages/**/*.{js,ts,jsx,tsx}",
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#f7faf8",
        mint: { 50: "#f2faf6", 100: "#e8f5ef", 200: "#cfeadd", 600: "#14946a", 700: "#0f7a55" },
      },
    },
  },
  plugins: [],
};
export default config;
