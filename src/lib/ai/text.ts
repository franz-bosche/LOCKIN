/**
 * Rimette a posto le formule scritte dall'AI prima di mostrarle.
 * Alcuni modelli dimenticano di raddoppiare la barra nel JSON: "\frac" arriva come un salto pagina seguito da "rac".
 * Altri usano \( \) e \[ \] al posto dei dollari.
 */
export function fixMath(text: string) {
  return text
    .replace(/\f/g, "\\f")
    .replace(/[\b]/g, "\\b")
    .replace(/\v/g, "\\v")
    .replace(/\t(?=(?:imes|heta|ext|frac|au|an|ilde|riangle|op)\b)/g, "\\t")
    .replace(/\r(?=(?:ight|ho|angle)\b)/g, "\\r")
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `\n\n$$\n${m.trim()}\n$$\n\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$${m.trim()}$`);
}
