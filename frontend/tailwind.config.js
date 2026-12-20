/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#060a13',
        panel: 'rgba(12, 19, 33, 0.92)',
        card: 'rgba(18, 28, 48, 0.85)',
      },
    },
  },
  plugins: [],
};
