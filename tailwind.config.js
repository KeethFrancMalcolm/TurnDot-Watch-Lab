/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lab: {
          bg: '#0D0E10',
          surface: '#17181B',
          raised: '#232528',
          border: '#2C2E33',
          accent: '#FF542E',
          text: '#F5F5F2',
          muted: '#A0A0A5',
          success: '#73D49B',
          warning: '#FFB84D',
          danger: '#FF5D5D',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"Cascadia Mono"', '"JetBrains Mono"', '"Consolas"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
