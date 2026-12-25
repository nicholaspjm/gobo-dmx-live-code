/**
 * A text field out of an Art-Net packet. The fields have a fixed width, end at
 * the first NUL, and can hold anything after it.
 */
export function artnetText(field) {
  const end = field.indexOf(0);
  return field.toString('latin1', 0, end === -1 ? field.length : end).trim();
}
