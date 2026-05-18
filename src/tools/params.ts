export function trimString(value: string): string {
  return value.trim();
}

export function trimOptionalString(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function trimStringArray(values: string[] | undefined): string[] | undefined {
  const trimmed = values?.map((value) => value.trim()).filter(Boolean);
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}
