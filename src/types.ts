export type GameShellMode = 'theater' | 'adventure' | 'raising';

export type ThemeId =
  | 'midnight-theater'
  | 'british-study'
  | 'neon-rain'
  | 'ink-parchment';

export interface StatDef {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
}

export interface LocationDef {
  id: string;
  name: string;
  description: string;
  atmosphere: string;
  backdropUrl?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  description: string;
  qty: number;
}

export interface ChoiceOption {
  id: string;
  label: string;
  hint?: string;
}

export interface HistoryEntry {
  turn: number;
  playerAction?: string;
  narration: string;
  speaker: string;
  speech: string;
  locationName: string;
  statDeltas?: Record<string, number>;
  timestamp: number;
}

export interface ScriptedBranch {
  keywords: string[];
  narration: string;
  speech: string;
  locationId?: string;
  statChanges?: Record<string, number>;
  addItems?: InventoryItem[];
  objective?: string;
  choices: ChoiceOption[];
}

export interface GamePackage {
  id: string;
  title: string;
  subtitle: string;
  shellMode: GameShellMode;
  theme: ThemeId;
  characterName: string;
  characterRole: string;
  portraitUrl: string;
  backdropUrl: string;
  worldSummary: string;
  speechStyle: string;
  systemPrompt: string;
  turn: number;
  timeLabel: string;
  objective: string;
  currentLocationId: string;
  locations: LocationDef[];
  stats: StatDef[];
  inventory: InventoryItem[];
  currentNarration: string;
  currentSpeaker: string;
  currentSpeech: string;
  choices: ChoiceOption[];
  history: HistoryEntry[];
  scriptedBranches?: ScriptedBranch[];
  pixverseVideoUrl?: string;
  createdAt: number;
  sourceKind?: 'demo' | 'png' | 'json' | 'prompt';
}

export interface ImportedCardRaw {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMes: string;
  mesExample: string;
  loreEntries: string[];
  tags: string[];
  portraitDataUrl?: string;
  sourceKind: 'png' | 'json' | 'prompt';
  rawGamePackage?: GamePackage;
}

export interface SaveSlot {
  id: string;
  name: string;
  savedAt: number;
  gameId: string;
  title: string;
  characterName: string;
  turn: number;
  locationName: string;
  statSummary: string;
  snapshot: GamePackage;
}

export type ApiMode = 'offline' | 'sponsor' | 'byok';

export interface ApiConfig {
  mode: ApiMode;
  sponsorProxyUrl: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface StatDeltaToast {
  id: string;
  label: string;
  delta: number;
}
