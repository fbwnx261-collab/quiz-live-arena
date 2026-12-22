/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans JP"', '"Inter"', 'system-ui', 'sans-serif'],
        display: ['"Outfit"', '"Noto Sans JP"', 'system-ui', 'sans-serif'],
      },
      colors: {
        stage: {
          950: '#060a14',
          900: '#0b1224',
          800: '#131d36',
          700: '#1c2a4d',
        },
      },
      boxShadow: {
        glow: '0 0 30px -5px rgba(56, 189, 248, 0.35)',
        'glow-amber': '0 0 30px -5px rgba(251, 191, 36, 0.4)',
      },
    },
  },
  plugins: [],
};
