/**
 * Lightweight, zero-dependency browser .docx text extractor.
 * Unzips word/document.xml using native DecompressionStream('deflate-raw')
 * and extracts paragraphs + table rows in exact reading order.
 */

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

function readUint16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 .docx 压缩流解压，请升级浏览器或改用粘贴文本导入。');
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  // EOCD is at least 22 bytes, max comment length is 65535 bytes.
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (readUint32LE(view, i) === EOCD_SIG) {
      return i;
    }
  }
  return -1;
}

async function extractZipEntryBytes(bytes: Uint8Array, targetPathLower: string): Promise<Uint8Array | null> {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes, view);
  if (eocd < 0) return null;

  const entryCount = readUint16LE(view, eocd + 10);
  const cdOffset = readUint32LE(view, eocd + 16);
  const decoder = new TextDecoder('utf-8');

  let pos = cdOffset;
  for (let idx = 0; idx < entryCount && pos + 46 <= bytes.length; idx++) {
    if (readUint32LE(view, pos) !== CD_SIG) break;
    const method = readUint16LE(view, pos + 10);
    const compSize = readUint32LE(view, pos + 20);
    const nameLen = readUint16LE(view, pos + 28);
    const extraLen = readUint16LE(view, pos + 30);
    const commentLen = readUint16LE(view, pos + 32);
    const lfhOffset = readUint32LE(view, pos + 42);
    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.length) break;

    const entryName = decoder.decode(bytes.subarray(nameStart, nameEnd)).replace(/\\/g, '/');
    pos = nameEnd + extraLen + commentLen;

    if (entryName.toLowerCase() !== targetPathLower) continue;

    if (lfhOffset + 30 > bytes.length || readUint32LE(view, lfhOffset) !== LFH_SIG) {
      throw new Error('.docx 文件头损坏，无法定位正文内容。');
    }
    const lfhNameLen = readUint16LE(view, lfhOffset + 26);
    const lfhExtraLen = readUint16LE(view, lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) {
      throw new Error('.docx 正文数据不完整，文件可能未下载完成。');
    }
    const rawData = bytes.subarray(dataStart, dataEnd);
    if (method === 0) return rawData;
    if (method === 8) return await inflateRaw(rawData);
    throw new Error(`.docx 使用了不支持的 ZIP 压缩方式（method=${method}）。`);
  }

  return null;
}

function localName(node: Element): string {
  return (node.localName || node.nodeName.split(':').pop() || '').toLowerCase();
}

function extractParagraphText(pEl: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = localName(el);
    if (tag === 't' || tag === 'instrtext') {
      if (el.textContent) parts.push(el.textContent);
      return;
    }
    if (tag === 'tab') {
      parts.push('\t');
      return;
    }
    if (tag === 'br' || tag === 'cr') {
      parts.push('\n');
      return;
    }
    // Skip deleted track-changes or non-content metadata
    if (tag === 'del' || tag === 'ppr' || tag === 'rpr') return;
    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };
  walk(pEl);
  return parts.join('').replace(/[ \t]+\n/g, '\n').trimEnd();
}

function extractTableLines(tblEl: Element): string[] {
  const lines: string[] = [];
  for (let i = 0; i < tblEl.childNodes.length; i++) {
    const rowNode = tblEl.childNodes[i];
    if (rowNode.nodeType !== 1 || localName(rowNode as Element) !== 'tr') continue;
    const rowEl = rowNode as Element;
    const cells: string[] = [];
    for (let j = 0; j < rowEl.childNodes.length; j++) {
      const cellNode = rowEl.childNodes[j];
      if (cellNode.nodeType !== 1 || localName(cellNode as Element) !== 'tc') continue;
      const cellEl = cellNode as Element;
      const cellParas: string[] = [];
      for (let k = 0; k < cellEl.childNodes.length; k++) {
        const child = cellEl.childNodes[k];
        if (child.nodeType !== 1) continue;
        const childTag = localName(child as Element);
        if (childTag === 'p') {
          const txt = extractParagraphText(child as Element).trim();
          if (txt) cellParas.push(txt);
        } else if (childTag === 'tbl') {
          cellParas.push(...extractTableLines(child as Element));
        }
      }
      const joined = cellParas.join(' / ').trim();
      if (joined) cells.push(joined);
    }
    if (cells.length > 0) {
      lines.push(cells.join(' | '));
    }
  }
  return lines;
}

export function extractTextFromDocumentXml(xmlText: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('.docx 正文 XML 解析失败，请确认文件是标准 Word (.docx) 文档。');
  }

  let bodyEl: Element | null = null;
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (localName(all[i]) === 'body') {
      bodyEl = all[i];
      break;
    }
  }
  const root = bodyEl || doc.documentElement;
  if (!root) return '';

  const lines: string[] = [];
  for (let i = 0; i < root.childNodes.length; i++) {
    const child = root.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const tag = localName(el);
    if (tag === 'p') {
      lines.push(extractParagraphText(el));
    } else if (tag === 'tbl') {
      lines.push(...extractTableLines(el));
    } else if (tag === 'sdt') {
      // Structured document tags (content controls) may wrap paragraphs
      const nested = el.getElementsByTagName('*');
      for (let j = 0; j < nested.length; j++) {
        if (localName(nested[j]) === 'p') {
          lines.push(extractParagraphText(nested[j]));
        }
      }
    }
  }

  return lines
    .join('\n')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanDocxTitle(fileName: string): string {
  let base = fileName.replace(/\.[^.]+$/, '').trim();
  // Strip WeChat / Xiaohongshu chat download prefix like "chat_file_1040g3c8..._"
  base = base.replace(/^chat_file_[a-z0-9]+_/i, '').trim();
  return base.slice(0, 32) || '未命名文游';
}

export async function extractTextFromDocxFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('这不是有效的 .docx Word 文档（如果是旧版 .doc，请另存为 .docx 或复制文本粘贴）。');
  }
  const xmlBytes = await extractZipEntryBytes(bytes, 'word/document.xml');
  if (!xmlBytes || xmlBytes.length === 0) {
    throw new Error('未在 .docx 中找到正文 word/document.xml，请确认文件完整后重试。');
  }
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  const extracted = extractTextFromDocumentXml(xmlText);
  if (!extracted) {
    throw new Error('.docx 文档正文为空，请确认文档中包含文字游戏设定或指令。');
  }
  return extracted;
}
