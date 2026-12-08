/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'cinema-black': '#08090B',
        graphite: '#15171B',
        'graphite-light': '#22252B',
        carmine: '#DC2626',
        'carmine-container': '#5A0A10',
        'muted-text': '#B6B8BE',
        'outline-subtle': '#6E7278',
        'error-dark': '#FFB4AB',
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};
