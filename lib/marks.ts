/** Triangle indices to highlight in the preview, per part (same order as parts). */
export interface PartMarks {
  overhang: Uint32Array;
  bridge: Uint32Array;
  thin: Uint32Array;
}

export const MARK_COLORS = { overhang: '#ff9f43', bridge: '#ffd84d', thin: '#ff4d6d' } as const;
