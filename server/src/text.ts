/** Lowercase, strip Vietnamese diacritics (incl. đ→d), collapse whitespace. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Dedupe key: folded and stripped of everything except letters/digits. */
export function slugKey(s: string): string {
  return fold(s).replace(/[^a-z0-9]+/g, '');
}

/** Escape LIKE wildcards. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}
