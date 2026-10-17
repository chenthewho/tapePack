// 字体随站点一起打包上链（审计 #8：不再从 fonts.googleapis.com 加载，访问者信息不外泄、样式不受第三方影响）。
// 只打包拉丁子集与页面实际用到的字重；中文用系统字体（PingFang SC / 微软雅黑 等，见 index.html 的 --disp / --mono）。
// 字体均为 SIL Open Font License 1.1（@fontsource 包内有许可证全文）。
import archivo from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import mono400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url';
import mono600 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2?url';
import serifItalic from '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2?url';

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const face = (family, url, extra) => `@font-face{font-family:'${family}';font-display:swap;src:url(${url}) format('woff2');unicode-range:${LATIN};${extra}}`;

const style = document.createElement('style');
style.textContent = [
  face('Archivo', archivo, 'font-style:normal;font-weight:100 900;font-stretch:62% 125%'), // 可变字体：字重 + 字宽
  face('IBM Plex Mono', mono400, 'font-style:normal;font-weight:400'),
  face('IBM Plex Mono', mono600, 'font-style:normal;font-weight:600'),
  face('Instrument Serif', serifItalic, 'font-style:italic;font-weight:400'),
].join('');
document.head.appendChild(style);
