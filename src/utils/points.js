/**
 * Instructions and policies are typed one point per line. This turns that
 * text into the list of points, dropping blank lines and any bullet the
 * person typed themselves ("- ", "• ", "* ", "1. ").
 */
export function toPoints(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^([-•*]|\d+[.)])\s+/, ""))
    .filter(Boolean);
}
