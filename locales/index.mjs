import zh from './zh.mjs';
import en from './en.mjs';

export const locales = { zh, en };

export function getLocale() {
  if (process.argv.includes('--zh')) {
    return 'zh';
  }
  if (process.argv.includes('--en')) {
    return 'en';
  }
  return 'en'; // Default to English
}
