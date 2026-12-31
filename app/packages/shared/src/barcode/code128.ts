/**
 * Pure ISO/IEC 15417 Code128B encoder with zero external/DOM dependencies.
 * Suitable for offline PWA SVG rendering (`<rect>`) under strict CSP and Node/GAS.
 */
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', // 0..7
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', // 8..15
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', // 16..23
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', // 24..31
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', // 32..39
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', // 40..47
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', // 48..55
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', // 56..63
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', // 64..71
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', // 72..79
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', // 80..87
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', // 88..95
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', // 96..103 (103=Start A)
  '211214', // 104: Start B
  '211232', // 105: Start C
  '2331112' // 106: Stop
];

const START_B_CODE = 104;
const STOP_CODE = 106;

export interface Code128Bar {
  x: number;
  w: number;
}

export interface Code128SvgData {
  value: string;
  totalWidth: number;
  height: number;
  bars: Code128Bar[];
}

export interface Code128Options {
  quietZoneModules?: number | undefined;
  moduleWidth?: number | undefined;
  height?: number | undefined;
}

function normalizeCode128BInput(rawText: string): string {
  const cleaned = String(rawText ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();

  let out = '';
  for (let i = 0; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += cleaned.charAt(i);
    }
  }
  return out || '-';
}

/**
 * Encodes printable ASCII strings using Code128B into bar rectangles for `<svg>`.
 */
export function encodeCode128(
  rawText: string,
  options: Code128Options = {}
): Code128SvgData {
  const value = normalizeCode128BInput(rawText);
  const quiet = Math.max(0, options.quietZoneModules ?? 10);
  const moduleWidth = options.moduleWidth && options.moduleWidth > 0 ? options.moduleWidth : 1;
  const height = options.height && options.height > 0 ? options.height : 40;

  const codes: number[] = [START_B_CODE];
  let checksum = START_B_CODE;

  for (let i = 0; i < value.length; i += 1) {
    const symbolCode = value.charCodeAt(i) - 32;
    codes.push(symbolCode);
    checksum += symbolCode * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const bars: Code128Bar[] = [];
  let cursor = quiet;

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (!pattern) continue;
    for (let j = 0; j < pattern.length; j += 1) {
      const widthModules = Number(pattern.charAt(j));
      if (j % 2 === 0) {
        bars.push({
          x: cursor * moduleWidth,
          w: widthModules * moduleWidth
        });
      }
      cursor += widthModules;
    }
  }

  return {
    value,
    totalWidth: (cursor + quiet) * moduleWidth,
    height,
    bars
  };
}
