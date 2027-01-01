export const MATERIAL_COLORS: Record<number, readonly [number, number, number]> = {
  1: [0.56, 0.5, 0.42],
  2: [0.38, 0.34, 0.3],
  3: [0.26, 0.24, 0.22],
};

export function materialColor(id: number): readonly [number, number, number] {
  return MATERIAL_COLORS[id] ?? MATERIAL_COLORS[1];
}
