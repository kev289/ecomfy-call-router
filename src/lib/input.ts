export class InvalidInput extends Error {}

export function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new InvalidInput(`${field} es obligatorio`);
  return value.trim();
}

export function textList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new InvalidInput(`${field} debe tener al menos un valor`);
  }
  return [...new Set(value.map((item) => text(item, field)))];
}

export function date(value: unknown, field: string): Date {
  const parsed = new Date(text(value, field));
  if (Number.isNaN(parsed.getTime())) throw new InvalidInput(`${field} no es una fecha válida`);
  return parsed;
}
