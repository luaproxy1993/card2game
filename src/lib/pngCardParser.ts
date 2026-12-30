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

const latin1Decoder = new TextDecoder('latin1');

function decodeLatin1(bytes: Uint8Array): string {
  return latin1Decoder.decode(bytes);
}

function decodeBase64ToUtf8(b64: string): string {
  let cleaned = /\s/.test(b64) ? b64.replace(/\s+/g, '') : b64;
  if (cleaned.includes('-') || cleaned.includes('_')) {
    cleaned = cleaned.replace(/[-_]/g, (ch) => (ch === '-' ? '+' : '/'));
  }
  let end = cleaned.length;
  while (end > 0 && cleaned.charCodeAt(end - 1) === 61) end--;
  if (end !== cleaned.length) cleaned = cleaned.slice(0, end);
  const remainder = cleaned.length % 4;
  if (remainder === 1) throw new Error('角色卡 Base64 数据无效，请重新导出后上传');
  if (remainder === 2) cleaned += '==';
  else if (remainder === 3) cleaned += '=';

  const native = Uint8Array as typeof Uint8Array & {
    fromBase64?: (value: string) => Uint8Array;
  };
  if (typeof native.fromBase64 === 'function') {
    return new TextDecoder('utf-8').decode(native.fromBase64(cleaned));
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

async function withParserTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持压缩的 iTXt PNG 块解压');
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const deadline = Date.now() + 5000;
  let lastError: unknown;

  for (const format of ['deflate', 'deflate-raw'] as const) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    // Leave time for the raw-deflate fallback if the first attempt stalls.
    const limit = format === 'deflate' ? Math.min(remaining, 3000) : remaining;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream(format));
      reader = stream.getReader();
      const current = reader;
      const readAll = async () => {
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await current.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > 64 * 1024 * 1024) throw new Error('PNG 角色卡解压后的内容过大');
            chunks.push(value);
          }
        }
        const out = new Uint8Array(total);
        let pos = 0;
        for (const chunk of chunks) {
          out.set(chunk, pos);
          pos += chunk.byteLength;
        }
        return out;
      };
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('PNG 角色卡解压超时，请重新导出后上传')), limit);
      });
      return await Promise.race([readAll(), timeout]);
    } catch (err) {
      lastError = err;
      if (reader) void reader.cancel().catch(() => {});
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('PNG 角色卡解压失败');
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
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('角色卡内容不是有效的 JSON 对象');
  }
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
    const img = new Image();
    let url: string | null = null;
    let settled = false;
    let bitmapStarted = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (url) {
        URL.revokeObjectURL(url);
        url = null;
      }
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error('图片读取失败'));
    };
    const render = (source: HTMLImageElement | ImageBitmap, width: number, height: number) => {
      if (settled) return;
      try {
        if (!width || !height) throw new Error('图片尺寸无效');
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 Canvas 缩放图片');
        ctx.drawImage(source, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        settled = true;
        cleanup();
        resolve(dataUrl);
      } catch (err) {
        fail(err);
      }
    };
    const renderImage = () => render(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
    const bitmapFallback = () => {
      if (settled || bitmapStarted) return;
      bitmapStarted = true;
      if (typeof createImageBitmap !== 'function') {
        fail(new Error('图片读取失败'));
        return;
      }
      try {
        createImageBitmap(file).then(
          (bitmap) => {
            try {
              render(bitmap, bitmap.width, bitmap.height);
            } finally {
              bitmap.close();
            }
          },
          () => fail(new Error('图片读取失败'))
        );
      } catch {
        fail(new Error('图片读取失败'));
      }
    };

    timer = setTimeout(() => {
      fail(new Error('立绘读取超时，请换一张图片或重新上传'));
      img.removeAttribute('src');
    }, 8000);

    try {
      url = URL.createObjectURL(file);
      img.onload = renderImage;
      img.onerror = bitmapFallback;
      img.src = url;
      if (typeof img.decode === 'function') {
        img.decode().then(renderImage, () => {
          if (settled) return;
          if (img.complete && img.naturalWidth > 0) {
            renderImage();
          } else if (img.complete) {
            bitmapFallback();
          }
          // Otherwise wait for onload/onerror; the timeout bounds both.
        });
      }
    } catch {
      bitmapFallback();
    }
  });
}

export async function parseUploadedCardFile(file: File): Promise<ImportedCardRaw> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json') || file.type === 'application/json') {
    const text = await withParserTimeout(file.text(), 10000, '读取 JSON 角色卡超时，请重新上传');
    const parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as Record<string, unknown>;
    return normalizeCardObject(parsed, 'json');
  }

  if (lower.endsWith('.png') || file.type === 'image/png') {
    const [buffer, portrait] = await Promise.all([
      withParserTimeout(file.arrayBuffer(), 10000, '读取 PNG 角色卡超时，请重新上传'),
      resizeImageFileToDataUrl(file, 720, 0.85).then(
        (value) => ({ value, error: null as unknown }),
        (error: unknown) => ({ value: undefined, error: error ?? new Error('图片读取失败') })
      ),
    ]);
    const charaObj = await extractCharaJsonFromPngBuffer(buffer);
    const portraitDataUrl = portrait.value;
    if (portrait.error && !charaObj) throw portrait.error;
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
