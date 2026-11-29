/* Arabic count words (grammatical number agreement). Pure. */

/** "ملف واحد" / "ملفان" / "3 ملفات" ... "10 ملفات" / "11 ملفًا" ... */
export function filesWord(n) {
  n = Math.max(0, Math.floor(n));
  if (n === 1) return 'ملف واحد';
  if (n === 2) return 'ملفان';
  if (n >= 3 && n <= 10) return `${n} ملفات`;
  return `${n} ملفًا`;
}
