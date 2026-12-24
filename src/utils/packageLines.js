/**
 * The heading to print above a line, or null when it belongs with the line
 * before it. Lines added outside a package get their own heading, so they
 * don't read as part of the package above them.
 */
export function packageHeading(items, index) {
  const name = items[index].packageName || null;
  if (index > 0 && (items[index - 1].packageName || null) === name) return null;
  if (name) return name;
  return index > 0 ? "Other items" : null;
}

export const hasVat = (items) => items.some((i) => Number(i.vatPercent) > 0);
