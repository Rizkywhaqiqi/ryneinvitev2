/** @type {import('tailwindcss').Config} */
module.exports = {
  blocklist: ["overline"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { ink: "#16140f", porcelain: "#f3f0ea", ember: "#b4532a", pine: "#2f4a43", mist: "#e7e2d9", stone: "#6d665c" },
      fontFamily: { display: ['"Instrument Serif"', "Georgia", "serif"], sans: ['"Schibsted Grotesk"', "system-ui", "sans-serif"] },
      boxShadow: { glass: "0 1px 0 rgba(255,255,255,.7) inset, 0 24px 60px -30px rgba(40,30,20,.35)" },
    },
  },
  plugins: [],
};
