// Non-text, non-standard playable demos shown in the 示范游戏 library.
// They are kept in a separate manifest so the text-RPG showcase catalog stays untouched.

export interface ExternalDemo {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  coverUrl: string;
}

interface RawExternalDemo {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  cover: string;
}

function assetPath(rel: string): string {
  if (!rel) return '';
  if (rel.startsWith('http') || rel.startsWith('data:')) return rel;
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') + '/';
  return base + rel.replace(/^\/+/, '');
}

let cached: ExternalDemo[] | null = null;

export async function loadExternalDemos(): Promise<ExternalDemo[]> {
  if (cached) return cached;
  const resp = await fetch(assetPath('showcase/external/demos.json'), { cache: 'no-cache' });
  if (!resp.ok) throw new Error('无法加载非标玩法示范');
  const raw = (await resp.json()) as RawExternalDemo[];
  cached = raw
    .filter((d) => d && d.id && d.title && /^https:\/\//.test(d.url || ''))
    .map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category || '非标玩法',
      description: d.description || '',
      url: d.url,
      coverUrl: assetPath(d.cover),
    }));
  return cached;
}
