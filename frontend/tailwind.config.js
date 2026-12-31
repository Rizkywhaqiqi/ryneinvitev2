/** @type {import('tailwindcss').Config} */
module.exports = {
  blocklist: ["overline"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#341e26",
        porcelain: "#FAF5F0",
        ember: "#8B1E3F",
        pine: "#682035",
        mist: "#F4E1C6",
        stone: "#725d63",
        blush: "#F8C8DC",
      },
      fontFamily: {
        display: ['"Playfair Display"', "Georgia", "serif"],
        sans: ['"Plus Jakarta Sans"', "system-ui", "sans-serif"],
      },
      boxShadow: {
        glass:
          "0 1px 0 rgba(255,255,255,.7) inset, 0 24px 60px -30px rgba(40,30,20,.35)",
      },
    },
  },
  plugins: [],
};
