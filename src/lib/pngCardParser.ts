import type { GamePackage, ImportedCardRaw } from '../types';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeBase64ToUtf8(b64: string): string {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持压缩的 iTXt PNG 块解压');
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream('deflate'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Parses a PNG ArrayBuffer and extracts SillyTavern character card JSON
 * from tEXt or iTXt chunks with keyword "chara" or "ccv3".
 */
export async function extractCharaJsonFromPngBuffer(
  buffer: ArrayBuffer
): Promise<Record<string, unknown> | null> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8) return null;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }

  let offset = 8;
  let ccv3Payload: string | null = null;
  let charaPayload: string | null = null;

  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = decodeLatin1(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;

    if (type === 'tEXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nulIdx = chunk.indexOf(0);
      if (nulIdx > 0) {
        const keyword = decodeLatin1(chunk.subarray(0, nulIdx)).toLowerCase();
        if (keyword === 'chara' || keyword === 'ccv3') {
          const textVal = decodeLatin1(chunk.subarray(nulIdx + 1));
          if (keyword === 'ccv3') ccv3Payload = textVal;
          else charaPayload = textVal;
        }
      }
    } else if (type === 'iTXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nul1 = chunk.indexOf(0);
      if (nul1 > 0 && nul1 + 3 < chunk.length) {
        const keyword = decodeLatin1(chunk.subarray(0, nul1)).toLowerCase();
        if (keyword === 'chara' || keyword === 'ccv3') {
          const compressionFlag = chunk[nul1 + 1];
          // skip compressionMethod at nul1 + 2
          const nul2 = chunk.indexOf(0, nul1 + 3);
          const nul3 = nul2 >= 0 ? chunk.indexOf(0, nul2 + 1) : -1;
          if (nul3 >= 0) {
            const textBytes = chunk.subarray(nul3 + 1);
            let textVal = '';
            if (compressionFlag === 1) {
              const inflated = await inflateZlib(textBytes);
              textVal = new TextDecoder('utf-8').decode(inflated);
            } else {
              textVal = new TextDecoder('utf-8').decode(textBytes);
            }
            if (keyword === 'ccv3') ccv3Payload = textVal;
            else charaPayload = textVal;
          }
        }
      }
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  const chosen = ccv3Payload || charaPayload;
  if (!chosen) return null;

  const trimmed = chosen.trim();
  // Some tools store raw JSON directly, standard SillyTavern stores base64-encoded UTF-8 JSON
  if (trimmed.startsWith('{')) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const decoded = decodeBase64ToUtf8(trimmed);
  return JSON.parse(decoded) as Record<string, unknown>;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function extractLoreEntries(cardData: Record<string, unknown>): string[] {
  const book = cardData.character_book as
    | { entries?: Array<Record<string, unknown>> | Record<string, Record<string, unknown>> }
    | undefined;
  if (!book || !book.entries) return [];
  const list = Array.isArray(book.entries)
    ? book.entries
    : Object.values(book.entries);
  const out: string[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const content = asString(entry.content || entry.comment || entry.name);
    if (content) out.push(content.slice(0, 260));
    if (out.length >= 8) break;
  }
  return out;
}

export function normalizeCardObject(
  obj: Record<string, unknown>,
  sourceKind: 'png' | 'json',
  portraitDataUrl?: string
): ImportedCardRaw {
  // Check if this is already a Card2Game exported GamePackage or SaveSlot
  if (
    obj &&
    typeof obj === 'object' &&
    'snapshot' in obj &&
    obj.snapshot &&
    typeof obj.snapshot === 'object' &&
    'locations' in (obj.snapshot as Record<string, unknown>)
  ) {
    const pkg = obj.snapshot as GamePackage;
    return {
      name: pkg.characterName || pkg.title,
      description: pkg.worldSummary || '',
      personality: pkg.speechStyle || '',
      scenario: pkg.currentNarration || '',
      firstMes: pkg.currentSpeech || '',
      mesExample: '',
      loreEntries: [],
      tags: [],
      portraitDataUrl: pkg.portraitUrl || portraitDataUrl,
      sourceKind,
      rawGamePackage: pkg,
    };
  }

  if (
    obj &&
    typeof obj === 'object' &&
    'locations' in obj &&
    'stats' in obj &&
    'currentSpeech' in obj
  ) {
    const pkg = obj as unknown as GamePackage;
    return {
      name: pkg.characterName || pkg.title,
      description: pkg.worldSummary || '',
      personality: pkg.speechStyle || '',
      scenario: pkg.currentNarration || '',
      firstMes: pkg.currentSpeech || '',
      mesExample: '',
      loreEntries: [],
      tags: [],
      portraitDataUrl: pkg.portraitUrl || portraitDataUrl,
      sourceKind,
      rawGamePackage: pkg,
    };
  }

  // Standard SillyTavern V2/V3 wrapper { spec, spec_version, data: { ... } } or V1 flat object
  const data =
    obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : obj;

  const rawTags = Array.isArray(data.tags)
    ? data.tags.map((t) => String(t)).filter(Boolean)
    : [];

  return {
    name: asString(data.name || data.char_name || '未命名角色'),
    description: asString(data.description || data.char_persona || ''),
    personality: asString(data.personality || ''),
    scenario: asString(data.scenario || data.world_scenario || ''),
    firstMes: asString(data.first_mes || data.char_greeting || ''),
    mesExample: asString(data.mes_example || data.example_dialogue || ''),
    loreEntries: extractLoreEntries(data),
    tags: rawTags,
    portraitDataUrl,
    sourceKind,
  };
}

export async function resizeImageFileToDataUrl(
  file: Blob,
  maxDim = 720,
  quality = 0.84
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('无法创建 Canvas 缩放图片'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败'));
    };
    img.src = url;
  });
}

export async function parseUploadedCardFile(file: File): Promise<ImportedCardRaw> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json') || file.type === 'application/json') {
    const text = await file.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    return normalizeCardObject(parsed, 'json');
  }

  if (lower.endsWith('.png') || file.type === 'image/png') {
    const [buffer, portraitDataUrl] = await Promise.all([
      file.arrayBuffer(),
      resizeImageFileToDataUrl(file, 720, 0.85),
    ]);
    const charaObj = await extractCharaJsonFromPngBuffer(buffer);
    if (!charaObj) {
      // Still allow plain PNG portrait upload as a character base!
      const baseName = file.name.replace(/\.png$/i, '').slice(0, 24) || '神秘来客';
      return {
        name: baseName,
        description: '从图片立绘导入的角色（未在 PNG 中检测到 SillyTavern chara 元数据，可在下方补充设定或直接开玩）。',
        personality: '克制、有主见、说话直接',
        scenario: '雨后的黄昏，你们在旧街角再次碰面。',
        firstMes: '总算来了，我还以为你今天会放我鸽子。',
        mesExample: '',
        loreEntries: [],
        tags: ['图片导入'],
        portraitDataUrl,
        sourceKind: 'png',
      };
    }
    return normalizeCardObject(charaObj, 'png', portraitDataUrl);
  }

  throw new Error('请上传 SillyTavern .png 角色卡或 .json 文件');
}
