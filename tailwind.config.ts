import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      // 22-inch desktops (1680x1050, 1920x1080). Matches the 17px root step in design-tokens.css.
      screens: {
        '3xl': '1600px',
      },
      colors: {
        brand: {"50":"#fffbeb","100":"#fff4cc","200":"#ffe894","300":"#ffd75a","400":"#ffc72e","500":"#f5b700","600":"#f5b700","700":"#e0a800","800":"#5a4000","900":"#3d2b00","950":"#241900"},
        blue: {"50":"#eef3ff","100":"#dce6ff","200":"#bacbff","300":"#8ca8f7","400":"#5b7fea","500":"#3a5fdb","600":"#2348c8","700":"#1b38a6","800":"#172e84","900":"#142668","950":"#0c1640"},
        indigo: {"50":"#eef3ff","100":"#dce6ff","200":"#bacbff","300":"#8ca8f7","400":"#5b7fea","500":"#3a5fdb","600":"#2348c8","700":"#1b38a6","800":"#172e84","900":"#142668","950":"#0c1640"},
        violet: {"50":"#eef3ff","100":"#dce6ff","200":"#bacbff","300":"#8ca8f7","400":"#5b7fea","500":"#3a5fdb","600":"#2348c8","700":"#1b38a6","800":"#172e84","900":"#142668","950":"#0c1640"},
        sky: {"50":"#f0f6ff","100":"#e0edff","200":"#c2daff","300":"#99c0fb","400":"#6fa0f5","500":"#4a84ee","600":"#2f66d6","700":"#2552b0","800":"#21458c","900":"#1f3b70","950":"#142446"},
        cyan: {"50":"#f0f6ff","100":"#e0edff","200":"#c2daff","300":"#99c0fb","400":"#6fa0f5","500":"#4a84ee","600":"#2f66d6","700":"#2552b0","800":"#21458c","900":"#1f3b70","950":"#142446"},
        slate: {"50":"#f6f8fc","100":"#eef2f8","200":"#e3e8f1","300":"#cbd3e1","400":"#95a1b8","500":"#66728a","600":"#4a5570","700":"#353f5a","800":"#1f2a48","900":"#111a35","950":"#0a1128"},
      },
      // Font sizes read the tokens in src/app/design-tokens.css, so one file controls the whole type scale.
      fontSize: {
        micro: ['var(--fs-micro)', { lineHeight: '1.4' }],
        caption: ['var(--fs-caption)', { lineHeight: '1.45' }],
        xs: ['var(--fs-xs)', { lineHeight: '1.4' }],
        sm: ['var(--fs-sm)', { lineHeight: '1.45' }],
        base: ['var(--fs-base)', { lineHeight: '1.55' }],
        lg: ['var(--fs-lg)', { lineHeight: '1.45' }],
        xl: ['var(--fs-xl)', { lineHeight: '1.35' }],
        '2xl': ['var(--fs-2xl)', { lineHeight: '1.3' }],
        '3xl': ['var(--fs-3xl)', { lineHeight: '1.25' }],
        '4xl': ['var(--fs-4xl)', { lineHeight: '1.2' }],
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
export default config;
