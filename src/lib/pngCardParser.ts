import type { GamePackage, ImportedCardRaw } from '../types';
import { extractRawFromPromptText } from './compiler';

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
    throw new Error('当前浏览器不支持压缩的 iTXt / zTXt PNG 块解压');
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

function stripBom(text: string): string {
  return text.replace(/^[\s\uFEFF]+/, '');
}

function parseCardJson(text: string): Record<string, unknown> {
  return JSON.parse(stripBom(text)) as Record<string, unknown>;
}

function decodeUtf8OrLatin1(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return decodeLatin1(bytes);
  }
}

function decodeCardPayload(payload: string, keyword: string): Record<string, unknown> {
  const trimmed = stripBom(payload).replace(/[\s\u0000]+$/, '').trim();
  if (!trimmed) {
    throw new Error(`PNG 角色卡的 ${keyword} 元数据为空，请从 SillyTavern 重新导出后上传。`);
  }
  let decoded = trimmed;
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    try {
      decoded = decodeBase64ToUtf8(trimmed);
    } catch {
      throw new Error(`PNG 角色卡的 ${keyword} 元数据 Base64 解码失败，文件可能已损坏，请重新导出后上传。`);
    }
  }
  let parsed: unknown;
  try {
    parsed = parseCardJson(decoded);
  } catch {
    throw new Error(`PNG 角色卡的 ${keyword} 元数据不是有效的 JSON，内容可能已损坏，请重新导出后上传。`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`PNG 角色卡的 ${keyword} 元数据不是有效的 JSON 对象，请重新导出后上传。`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Parses a PNG ArrayBuffer and extracts SillyTavern character card JSON
 * from tEXt, zTXt or iTXt chunks with keyword "chara" or "ccv3".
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
  type Candidate = { keyword: 'ccv3' | 'chara'; payload?: string; error?: Error };
  const candidates: Candidate[] = [];

  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = decodeLatin1(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd + 4 > bytes.length) {
      if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
        const partial = bytes.subarray(dataStart, Math.min(bytes.length, dataStart + 80));
        const nul = partial.indexOf(0);
        const keyword = nul > 0 ? decodeLatin1(partial.subarray(0, nul)).toLowerCase() : '';
        if (keyword === 'chara' || keyword === 'ccv3') {
          candidates.push({
            keyword,
            error: new Error(`PNG 角色卡的 ${keyword} 元数据不完整，文件可能未下载完整，请重新下载或导出后上传。`),
          });
        }
      }
      break;
    }

    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const chunk = bytes.subarray(dataStart, dataEnd);
      const nul1 = chunk.indexOf(0);
      const key = nul1 > 0 ? decodeLatin1(chunk.subarray(0, nul1)).toLowerCase() : '';
      if (key === 'chara' || key === 'ccv3') {
        const keyword = key;
        try {
          let payload: string;
          if (type === 'tEXt') {
            payload = decodeUtf8OrLatin1(chunk.subarray(nul1 + 1));
          } else if (type === 'zTXt') {
            // keyword + NUL + compression method (1 byte) + zlib-compressed text
            if (nul1 + 2 >= chunk.length) {
              throw new Error(`PNG 角色卡的 ${keyword} 压缩元数据不完整，请重新导出后上传。`);
            }
            if (chunk[nul1 + 1] !== 0) {
              throw new Error(`PNG 角色卡的 ${keyword} 元数据使用了不支持的压缩方式，请重新导出后上传。`);
            }
            try {
              payload = decodeUtf8OrLatin1(await inflateZlib(chunk.subarray(nul1 + 2)));
            } catch (e) {
              const reason = e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? `（${e.message}）` : '';
              throw new Error(`PNG 角色卡的 ${keyword} 压缩元数据解压失败${reason}，请重新导出后上传。`);
            }
          } else {
            if (nul1 + 3 >= chunk.length) {
              throw new Error(`PNG 角色卡的 ${keyword} 元数据不完整，请重新导出后上传。`);
            }
            const compressionFlag = chunk[nul1 + 1];
            // skip compressionMethod at nul1 + 2
            const nul2 = chunk.indexOf(0, nul1 + 3);
            const nul3 = nul2 >= 0 ? chunk.indexOf(0, nul2 + 1) : -1;
            if (nul3 < 0) {
              throw new Error(`PNG 角色卡的 ${keyword} 元数据不完整，请重新导出后上传。`);
            }
            const textBytes = chunk.subarray(nul3 + 1);
            if (compressionFlag === 1) {
              if (chunk[nul1 + 2] !== 0) {
                throw new Error(`PNG 角色卡的 ${keyword} 元数据使用了不支持的压缩方式，请重新导出后上传。`);
              }
              try {
                payload = new TextDecoder('utf-8').decode(await inflateZlib(textBytes));
              } catch {
                throw new Error(`PNG 角色卡的 ${keyword} 压缩元数据解压失败，请重新导出后上传。`);
              }
            } else if (compressionFlag === 0) {
              payload = new TextDecoder('utf-8').decode(textBytes);
            } else {
              throw new Error(`PNG 角色卡的 ${keyword} 元数据压缩标记无效，请重新导出后上传。`);
            }
          }
          candidates.push({ keyword, payload });
        } catch (e) {
          candidates.push({
            keyword,
            error: e instanceof Error ? e : new Error(`PNG 角色卡的 ${keyword} 元数据读取失败，请重新导出后上传。`),
          });
        }
      }
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (candidates.length === 0) return null;

  // Prefer V3 metadata, but keep a valid V1/V2 card if the V3 copy is damaged.
  const ordered = [
    ...candidates.filter((c) => c.keyword === 'ccv3').reverse(),
    ...candidates.filter((c) => c.keyword === 'chara').reverse(),
  ];
  const errors: string[] = [];
  for (const candidate of ordered) {
    try {
      if (candidate.error) throw candidate.error;
      return decodeCardPayload(candidate.payload ?? '', candidate.keyword);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'PNG 角色卡元数据读取失败，请重新导出后上传。';
      if (!errors.includes(message)) errors.push(message);
    }
  }
  throw new Error(errors.join(' '));
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function extractLoreEntries(cardData: Record<string, unknown>): string[] {
  const book = cardData.character_book as
    | { entries?: Array<Record<string, unknown>> | Record<string, Record<string, unknown>> }
    | undefined;
  if (!book || typeof book !== 'object' || !book.entries || typeof book.entries !== 'object') return [];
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

function imageKind(bytes: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((v, i) => bytes[i] === v)) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 12 &&
    decodeLatin1(bytes.subarray(0, 4)) === 'RIFF' &&
    decodeLatin1(bytes.subarray(8, 12)) === 'WEBP'
  ) return 'webp';
  return null;
}

async function parsePlainPortrait(file: File, format: string): Promise<ImportedCardRaw> {
  let portraitDataUrl: string;
  try {
    portraitDataUrl = await resizeImageFileToDataUrl(file, 720, 0.85);
  } catch {
    throw new Error(`无法读取这张 ${format} 图片，图片可能已损坏或浏览器不支持该格式，请换一张图片后重试。`);
  }
  const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || '神秘来客';
  return {
    name: baseName,
    description: `从 ${format} 图片立绘导入的角色（未包含角色设定，可在下方补充设定或直接开玩）。`,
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

export async function parseUploadedCardFile(file: File): Promise<ImportedCardRaw> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.json') || file.type === 'application/json') {
    const text = await withParserTimeout(file.text(), 10000, '读取 JSON 角色卡超时，请重新上传');
    let parsed: Record<string, unknown>;
    try {
      parsed = parseCardJson(text);
    } catch {
      if (!stripBom(text)) throw new Error('JSON 角色卡是空文件，请换一个文件后重试。');
      throw new Error('JSON 角色卡格式有误，无法解析，请检查文件内容或重新导出后上传。');
    }
    return normalizeCardObject(parsed, 'json');
  }

  if (/\.(txt|md)$/i.test(lower) || (!/\.(png|jpe?g|webp)$/i.test(lower) && (file.type === 'text/plain' || file.type === 'text/markdown'))) {
    const text = stripBom(await withParserTimeout(file.text(), 10000, '读取文本文件超时，请重新上传')).trim();
    if (!text) throw new Error('文本文件是空的，请上传包含角色或故事设定的 TXT / Markdown 文件。');

    // A text file may also contain an exported JSON character card.
    if (text.startsWith('{')) {
      try {
        const parsed = parseCardJson(text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const data = (parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed) as Record<string, unknown>;
          if (
            typeof data.name === 'string' ||
            typeof data.char_name === 'string' ||
            ('locations' in parsed && 'stats' in parsed) ||
            'snapshot' in parsed
          ) {
            return normalizeCardObject(parsed, 'json');
          }
        }
      } catch {
        // Continue as ordinary prompt text.
      }
    }

    const raw = extractRawFromPromptText(text);
    const heading = text.match(/^#{1,6}[ \t]+([^\r\n]+)/m);
    const hasNamedField = /(?:角色名|主角名|名字|姓名)[：:]/.test(text);
    if (!hasNamedField) {
      const fallback = file.name.replace(/\.(txt|md)$/i, '').slice(0, 24) || '未命名主角';
      if (heading) {
        raw.name = heading[1].replace(/[#*]+$/, '').trim().slice(0, 24) || fallback;
      } else if (raw.name === '未命名主角') {
        raw.name = fallback;
      }
    }

    // Keep more of a long upload available to the compiler instead of dropping everything after 1400 chars.
    if (text.length > raw.description.length) {
      raw.description = text.slice(0, 2800);
      const rest = text.slice(2800);
      for (let i = 0; i < rest.length && raw.loreEntries.length < 8; i += 260) {
        raw.loreEntries.push(rest.slice(i, i + 260));
      }
    }
    return raw;
  }

  if (/\.(jpe?g|webp)$/i.test(lower) || file.type === 'image/jpeg' || file.type === 'image/webp') {
    const format = lower.endsWith('.webp') || file.type === 'image/webp' ? 'WebP' : 'JPEG';
    return parsePlainPortrait(file, format);
  }

  if (lower.endsWith('.png') || file.type === 'image/png') {
    const [buffer, portrait] = await Promise.all([
      withParserTimeout(file.arrayBuffer(), 10000, '读取 PNG 角色卡超时，请重新上传'),
      resizeImageFileToDataUrl(file, 720, 0.85).then(
        (value) => ({ value, error: null as unknown }),
        (error: unknown) => ({ value: undefined, error: error ?? new Error('图片读取失败') })
      ),
    ]);
    // Some downloaded images have a .png extension but are actually JPEG or WebP.
    const kind = imageKind(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 12)));
    if (kind === 'jpeg' || kind === 'webp') {
      return parsePlainPortrait(file, kind === 'webp' ? 'WebP' : 'JPEG');
    }
    if (kind !== 'png') {
      throw new Error('这个文件不是有效的 PNG 图片，请检查文件格式或重新下载后上传。');
    }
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

  throw new Error('暂不支持这种文件格式。请上传 PNG / JSON 角色卡、TXT / Markdown 设定，或 JPG / WebP 图片。');
}
