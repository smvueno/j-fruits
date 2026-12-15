/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Fredoka', 'Fredoka Fallback', 'sans-serif'],
        fredoka: ['Fredoka', 'Fredoka Fallback', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
