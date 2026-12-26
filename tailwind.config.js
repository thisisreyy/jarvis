/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Saira', 'Inter', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        hull: {
          950: '#06070a',
          900: '#0a0c10',
          800: '#111419',
          700: '#191d24',
          600: '#242932',
        },
        ice: {
          DEFAULT: '#7cc8ec',
          dim: '#4d7891',
          bright: '#c4e8f8',
        },
        /** The user's own voice, wherever it appears. */
        iris: '#a596dc',
        ink: '#e3ebf1',
        signal: {
          ok: '#6fbf8f',
          warn: '#d3a04e',
          alert: '#d1614e',
          idle: '#63707d',
        },
      },
      transitionTimingFunction: {
        instrument: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
};
