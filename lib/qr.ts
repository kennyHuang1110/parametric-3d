/**
 * QR code as a grid of modules, for the QR plate template. Encoding is done
 * by qrcode-generator (MIT); text is encoded as UTF-8 so Chinese works.
 */
import qrcode from 'qrcode-generator';

export type QrLevel = 'L' | 'M' | 'Q' | 'H';

/** matrix[row][col] is true for a dark module; row 0 is the top. Throws when the text is too long for a QR code. */
export function qrMatrix(text: string, level: QrLevel = 'M'): boolean[][] {
  const q = qrcode as typeof qrcode & { stringToBytes: (s: string) => number[]; stringToBytesFuncs: Record<string, (s: string) => number[]> };
  q.stringToBytes = q.stringToBytesFuncs['UTF-8'];
  let code: ReturnType<typeof qrcode>;
  try {
    code = qrcode(0, level);
    code.addData(text, 'Byte');
    code.make();
  } catch {
    throw new Error('內容太長，放不進一個 QR Code：縮短內容或把容錯等級調低');
  }
  const n = code.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => code.isDark(r, c)));
}

/** Dark modules merged along each row into runs: [row, firstCol, length]. Fewer, larger rectangles than one per module. */
export function qrRuns(matrix: boolean[][]): [number, number, number][] {
  const out: [number, number, number][] = [];
  matrix.forEach((row, r) => {
    let start = -1;
    for (let c = 0; c <= row.length; c++) {
      if (c < row.length && row[c]) {
        if (start < 0) start = c;
      } else if (start >= 0) {
        out.push([r, start, c - start]);
        start = -1;
      }
    }
  });
  return out;
}
