// 200 stalls divided into 4 entrances of 50 stalls; each entrance has 5 rows of 10 stalls.
export const ENTRANCES = ["North Entrance", "South Entrance", "East Entrance", "West Entrance"] as const;
export const ROW_LETTERS = ["A", "B", "C", "D", "E"] as const;
export const STALLS_PER_ENTRANCE = 50;
export const STALLS_PER_ROW = 10;

export type Entrance = (typeof ENTRANCES)[number];

export function directionOf(entrance: string): string {
  return entrance.replace(" Entrance", "");
}

export function rowLabel(entrance: string, letter: string): string {
  return `${directionOf(entrance)} Row ${letter}`;
}

export function rowsForEntrance(entrance: string): string[] {
  return ROW_LETTERS.map((letter) => rowLabel(entrance, letter));
}

export function locationNoteFor(code: string): string | null {
  const loc = stallLocation(code);
  return loc ? `${loc.entrance} · ${loc.row}` : null;
}

export function stallLocation(code: string): { entrance: string; row: string } | null {
  const match = /^([A-Z]+)(\d+)$/.exec(code.trim().toUpperCase());
  if (!match) return null;
  const number = Number(match[2]);
  if (number < 1 || number > ENTRANCES.length * STALLS_PER_ENTRANCE) return null;
  const entrance = ENTRANCES[Math.floor((number - 1) / STALLS_PER_ENTRANCE)];
  const row = rowLabel(entrance, ROW_LETTERS[Math.floor(((number - 1) % STALLS_PER_ENTRANCE) / STALLS_PER_ROW)]);
  return { entrance, row };
}

export const ENTRANCE_KEYS = ["north", "south", "east", "west"] as const;
export type EntranceKey = (typeof ENTRANCE_KEYS)[number];

export function entranceFromKey(key: string): Entrance | null {
  const index = ENTRANCE_KEYS.indexOf(key.toLowerCase() as EntranceKey);
  return index >= 0 ? ENTRANCES[index] : null;
}

export function entranceKey(entrance: string): EntranceKey | null {
  const index = ENTRANCES.indexOf(entrance as Entrance);
  return index >= 0 ? ENTRANCE_KEYS[index] : null;
}

function code(number: number): string {
  return `A${String(number).padStart(3, "0")}`;
}

/** Stall codes in one row, e.g. North Row A -> A001..A010. */
export function stallCodesForRow(entrance: string, letter: string): string[] {
  const e = ENTRANCES.indexOf(entrance as Entrance);
  const r = ROW_LETTERS.indexOf(letter as (typeof ROW_LETTERS)[number]);
  if (e < 0 || r < 0) return [];
  const first = e * STALLS_PER_ENTRANCE + r * STALLS_PER_ROW + 1;
  return Array.from({ length: STALLS_PER_ROW }, (_, i) => code(first + i));
}

/** Display range for a row or entrance, e.g. "A001–A010". */
export function rowRange(entrance: string, letter: string): string {
  const codes = stallCodesForRow(entrance, letter);
  return codes.length ? `${codes[0]}–${codes[codes.length - 1]}` : "";
}

export function entranceRange(entrance: string): string {
  const e = ENTRANCES.indexOf(entrance as Entrance);
  if (e < 0) return "";
  return `${code(e * STALLS_PER_ENTRANCE + 1)}–${code((e + 1) * STALLS_PER_ENTRANCE)}`;
}
