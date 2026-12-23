import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '2rem',
      screens: {
        '2xl': '1400px',
      },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        'surface-subtle': 'hsl(var(--surface-subtle))',
        'surface-elevated': 'hsl(var(--surface-elevated))',
        // Cricket-inspired accent colors
        cricket: {
          blue: 'hsl(var(--cricket-blue))',
          gold: 'hsl(var(--cricket-gold))',
          'blue-dark': 'hsl(var(--cricket-blue-dark))',
          'gold-light': 'hsl(var(--cricket-gold-light))',
          'blue-foreground': 'hsl(var(--cricket-blue-foreground))',
        },
        // Behindplay brand palette: the exact colours of the logo artwork. Ink is the principal
        // dark surface; cyan, violet, pink and orange are accents.
        brand: {
          ink: 'var(--brand-ink)',
          cyan: 'var(--brand-cyan)',
          violet: 'var(--brand-violet)',
          pink: 'var(--brand-pink)',
          orange: 'var(--brand-orange)',
          // The accents darkened for text on light surfaces (see globals.css), and ink at a
          // readable reduced strength for secondary text.
          'cyan-text': 'var(--brand-cyan-text)',
          'violet-text': 'var(--brand-violet-text)',
          'pink-text': 'var(--brand-pink-text)',
          'orange-text': 'var(--brand-orange-text)',
          'ink-secondary': 'var(--brand-ink-secondary)',
          'ink-body': 'var(--brand-ink-body)',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-inter)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
        card: '0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.06)',
        'card-hover': '0 4px 12px -2px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.06)',
        overlay: '0 10px 30px -5px rgb(0 0 0 / 0.2), 0 4px 10px -6px rgb(0 0 0 / 0.1)',
        cricket: '0 8px 24px -4px rgb(15 23 42 / 0.12), 0 2px 6px -2px rgb(15 23 42 / 0.06)',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        xl: 'calc(var(--radius) + 4px)',
        '2xl': 'calc(var(--radius) + 8px)',
        '3xl': 'calc(var(--radius) + 12px)',
      },
      backgroundImage: {
        'gradient-cricket': 'linear-gradient(135deg, hsl(var(--cricket-blue)), hsl(var(--cricket-blue-dark)))',
        'gradient-gold': 'linear-gradient(135deg, hsl(var(--cricket-gold)), hsl(var(--cricket-gold-light)))',
        'gradient-surface': 'linear-gradient(180deg, hsl(var(--surface-elevated)), hsl(var(--surface-subtle)))',
        'gradient-hero': 'linear-gradient(135deg, hsl(var(--cricket-blue)) 0%, hsl(var(--cricket-blue-dark)) 60%, hsl(var(--cricket-gold)) 100%)',
        'gradient-mesh': 'radial-gradient(circle at 10% 20%, hsl(var(--cricket-blue) / 0.15), transparent 40%), radial-gradient(circle at 90% 80%, hsl(var(--cricket-gold) / 0.12), transparent 40%)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'fade-in-up': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-in-right': {
          from: { transform: 'translateX(20px)', opacity: '0' },
          to: { transform: 'translateX(0)', opacity: '1' },
        },
        'pulse-glow': {
          '0%, 100%': { boxShadow: '0 0 0 0 hsl(var(--cricket-blue) / 0.4)' },
          '50%': { boxShadow: '0 0 0 8px hsl(var(--cricket-blue) / 0)' },
        },
        'category-flash': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.25' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'fade-in': 'fade-in 0.4s ease-out forwards',
        'fade-in-up': 'fade-in-up 0.5s ease-out forwards',
        'slide-in-right': 'slide-in-right 0.4s ease-out forwards',
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        'category-flash': 'category-flash 1.2s ease-in-out infinite',
      },
    },
  },
  plugins: [animate],
};

export default config;
