import { sanitizeCardText } from './cardSanitizer';
import type { ChoiceOption, GamePackage } from '../types';

type JsonObject = Record<string, unknown>;

function parseObject(text: string): JsonObject {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected a JSON object');
  }
  return value as JsonObject;
}

function candidates(text: string): string[] {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  const sources: string[] = [];
  for (const match of cleaned.matchAll(/\x60\x60\x60(?:json)?\s*([\s\S]*?)\x60\x60\x60/gi)) {
    sources.push(match[1].trim());
  }
  sources.push(cleaned.replace(/^\x60\x60\x60(?:json)?\s*/i, '').replace(/\s*\x60\x60\x60\s*$/i, '').trim());
  const result = new Set<string>();
  for (const source of sources) {
    const first = Math.min(...['{', '｛'].map((c) => source.indexOf(c)).filter((i) => i >= 0));
    const last = Math.max(source.lastIndexOf('}'), source.lastIndexOf('｝'));
    if (Number.isFinite(first) && last > first) result.add(source.slice(first, last + 1));
    result.add(source);

    // Also consider individual objects when surrounding prose contains braces.
    for (let i = 0; i < source.length; i++) {
      if (source[i] !== '{') continue;
      let depth = 0;
      let inString = false;
      for (let j = i; j < source.length; j++) {
        const c = source[j];
        if (inString) {
          if (c === '\\') j++;
          else if (c === '"') inString = false;
          continue;
        }
        if (c === '"') inString = true;
        else if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) {
            result.add(source.slice(i, j + 1));
            i = j;
            break;
          }
        }
      }
    }
  }
  return [...result];
}

function repairJson(text: string): string {
  let out = '';
  let quote = '';
  const smart = (c: string) => c === '“' || c === '”' || c === '„';
  const nextNonSpace = (from: number): string => {
    for (let i = from; i < text.length; i++) {
      if (!/\s/.test(text[i])) return text[i];
    }
    return '';
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') {
        const next = text[i + 1];
        if (next === undefined) {
          out += '\\\\';
        } else if (smart(quote) && smart(next)) {
          out += next;
          i++;
        } else if ('"\\/bfnrt'.includes(next)) {
          out += c + next;
          i++;
        } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
          out += text.slice(i, i + 6);
          i += 5;
        } else {
          out += '\\\\';
        }
        continue;
      }
      if (c === '\n') {
        out += '\\n';
        continue;
      }
      if (c === '\r') {
        out += '\\r';
        continue;
      }
      if (c === '\t') {
        out += '\\t';
        continue;
      }
      if (c.charCodeAt(0) < 0x20) {
        out += '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0');
        continue;
      }
      const next = nextNonSpace(i + 1);
      const structuralEnd = !next || ':,}]］｝：，'.includes(next);
      if (quote === '"' && c === '"') {
        if (structuralEnd) {
          out += '"';
          quote = '';
        } else {
          out += '\\"';
        }
        continue;
      }
      if (smart(quote) && smart(c) && structuralEnd) {
        out += '"';
        quote = '';
        continue;
      }
      out += c === '"' ? '\\"' : c;
      continue;
    }

    if (c === '"' || smart(c)) {
      quote = c;
      out += '"';
      continue;
    }
    if (c === ',' || c === '，') {
      const next = nextNonSpace(i + 1);
      if (next === '}' || next === ']' || next === '｝') continue;
      out += ',';
      continue;
    }
    if (c === '：') out += ':';
    else if (c === '｛') out += '{';
    else if (c === '｝') out += '}';
    else out += c;
  }
  return out;
}

export function extractJson(text: string, accept: (value: JsonObject) => boolean = () => true): JsonObject | null {
  const list = candidates(text);
  for (const candidate of list) {
    try {
      const value = parseObject(candidate);
      if (accept(value)) return value;
    } catch {
      // Try the next candidate before repairing.
    }
  }
  for (const candidate of list) {
    if (!/^[{｛]/.test(candidate)) continue;
    try {
      const value = parseObject(repairJson(candidate));
      if (accept(value)) return value;
    } catch {
      // Continue to prose fallback if no candidate can be repaired.
    }
  }
  return null;
}

function looksLikeTurnJson(text: string): boolean {
  return /[{｛]/.test(text) && /["“”]?narration["“”]?\s*[:：]/.test(text);
}

/** Recover readable fields from a response cut off in the middle of a JSON object. */
function salvageTruncatedTurn(text: string): JsonObject | null {
  const result: JsonObject = {};
  const field = /["“](narration|speech|speaker)["”]\s*:\s*["“]/g;
  let match: RegExpExecArray | null;
  while ((match = field.exec(text))) {
    let value = '';
    let i = field.lastIndex;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '\\' && i + 1 < text.length) {
        const n = text[++i];
        value += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '' : n;
      } else if (
        (c === '"' || c === '”') &&
        /^\s*(?:,\s*["“][\w]+["”]\s*:|[}])/.test(text.slice(i + 1))
      ) {
        break;
      } else {
        value += c;
      }
    }
    result[match[1]] = value;
    field.lastIndex = Math.max(field.lastIndex, i);
  }
  return result.narration || result.speech ? result : null;
}

function contextualChoices(game: GamePackage, speech: string): ChoiceOption[] {
  const loc = game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const other = game.locations.find((l) => l.id !== loc?.id);
  const name = game.characterName || '对方';
  const labels = [
    speech ? `回应${name}刚才说的话` : `问问${name}现在怎么想`,
    loc ? `留意一下${loc.name}周围的情况` : '观察一下周围',
    ...(other ? [`前往${other.name}`] : ['先听听对方还想说什么']),
  ];
  return labels.map((label, i) => ({ id: `fallback-${game.turn + 1}-${i + 1}`, label }));
}

export function parseTurnResponse(text: string, game: GamePackage): JsonObject {
  const raw = typeof text === 'string' ? text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() : '';
  let parsed = extractJson(raw, (value) => Boolean(value.narration || value.speech));
  if (parsed && ('narration' in parsed || 'speech' in parsed) && (parsed.narration || parsed.speech)) {
    return parsed;
  }
  if (looksLikeTurnJson(raw)) {
    parsed = salvageTruncatedTurn(raw);
    if (parsed) return parsed;
  }

  const clean = sanitizeCardText(
    raw.replace(/^\x60\x60\x60[a-z]*\s*/i, '').replace(/\s*\x60\x60\x60\s*$/i, ''),
    game.characterName
  );
  if (!clean || /^[\s{}\[\]",:]+$/.test(clean)) {
    throw new Error('AI 返回内容为空');
  }

  const quotes = [...clean.matchAll(/“([^“”]+)”|「([^「」]+)」/g)];
  let speech = '';
  let narration = clean;
  const last = quotes[quotes.length - 1];
  if (last && last.index !== undefined) {
    speech = (last[1] ?? last[2] ?? '').trim();
    const before = clean.slice(0, last.index);
    const after = clean.slice(last.index + last[0].length);
    narration = (before + (before && after && !/\s$/.test(before) && !/^[\s。！？，、,.!?]/u.test(after) ? '\n' : '') + after)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    narration = narration.replace(/[：:]\s*$/, '。').trim();
  }
  return {
    narration,
    speech,
    speaker: game.characterName,
    castId: game.activeCastId,
    locationId: '',
    statChanges: {},
    addItems: [],
    choices: contextualChoices(game, speech),
    proseFallback: true,
  };
}
