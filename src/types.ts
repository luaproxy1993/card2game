export type GameShellMode = 'theater' | 'adventure' | 'raising';

export type HudThemeId =
  | 'obsidian_gold'
  | 'parchment_ink'
  | 'daylight_glass'
  | 'slate_dossier'
  | 'astral_velvet'
  | 'neon_noir'
  | 'crimson_court'
  | 'market_amber';

export interface StatDef {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
}

export interface StatusTag {
  key: string;
  value: string;
}

export interface CastMember {
  id: string;
  name: string;
  role: string;
  personality: string;
  speechStyle?: string;
  bustUrl: string;
  homeScene?: string;
  /** Packed RGB+alpha side-by-side idle loop (hub-v0.9.1 SBS). */
  idleLoopUrl?: string;
  idleKind?: 'sbs' | 'alpha';
}

export interface LocationDef {
  id: string;
  name: string;
  description: string;
  atmosphere: string;
  backdropUrl?: string;
  /** English empty-scene background prompt for this location (no foreground characters). */
  backdropPrompt?: string;
  /** True once a dedicated scene backdrop has been generated or uploaded for this location. */
  backdropGenerated?: boolean;
  /** Scene idle loop video, played over the still backdrop. */
  idleLoopUrl?: string;
  /** Rich scene-specific illustration prompt (kept alongside backdropPrompt). */
  visualPrompt?: string;
  /** Character fused into this location's backdrop (PNG character cards). */
  stageCompositeUrl?: string;
  /** True when idleLoopUrl was generated specifically for this location. */
  idleLoopGenerated?: boolean;
  /** Optional 3D Gaussian Splatting scene URL (.spz / .splat / .ply). */
  splatUrl?: string;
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
  intent?: string;
}

export interface ComicPanel {
  act: number;
  title: string;
  caption: string;
  image?: string;
  framing?: 'wide' | 'mid' | 'close';
  /** Concrete English scene illustration prompt depicting this act's narrative beat. */
  visualPrompt?: string;
  /** True once a dedicated scene illustration has been generated or uploaded for this act. */
  imageGenerated?: boolean;
}

export interface LogEntry {
  id: string;
  role: 'narrator' | 'player';
  speaker?: string;
  paragraphs: string[];
  turn: number;
  locationName?: string;
  timestamp: number;
}


export interface TimeMilestoneDef {
  at: string;
  title: string;
  effect?: string;
}

export interface TimeSystemDef {
  unit: string;
  initialLabel: string;
  stepLabel?: string;
  milestones?: TimeMilestoneDef[];
}

export interface StyleGuideDef {
  tone: string;
  minChars?: number;
  maxChars?: number;
  choiceCount?: number;
  allowCustomChoice?: boolean;
  disableInventory?: boolean;
  bannedElements?: string[];
  specialSystems?: string[];
}

export interface EndingConditionDef {
  id: string;
  title: string;
  trigger: string;
  tone?: 'good' | 'neutral' | 'bad' | 'legendary';
}

export interface GameEndingState {
  id: string;
  title: string;
  epilogue: string;
  rank?: string;
  tone?: 'good' | 'neutral' | 'bad' | 'legendary';
  reachedAtTurn: number;
  timeLabel?: string;
}

export interface PersistentState {
  memorySummary?: string;
  npcs?: Record<string, string>;
  todos?: string[];
  usedEvents?: string[];
  hiddenStats?: Record<string, number>;
  currencies?: Record<string, string>;
  flags?: Record<string, string>;
}

export interface GamePackage {
  id: string;
  title: string;
  subtitle: string;
  sourceLabel: string;
  shellMode: GameShellMode;
  hudTheme: HudThemeId;
  coverUrl: string;
  characterName: string;
  characterRole: string;
  activeCastId: string;
  cast: CastMember[];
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
  statusTags: StatusTag[];
  inventory: InventoryItem[];
  currentNarration: string;
  currentSpeaker: string;
  currentSpeech: string;
  choices: ChoiceOption[];
  log: LogEntry[];
  comicIntro?: ComicPanel[];
  pixverseVideoUrl?: string;
  /** 'full' = opaque full-frame PixVerse loop; 'bust' = foreground character loop. */
  pixverseVideoKind?: 'full' | 'bust';
  /** Location ID that pixverseVideoUrl belongs to (when character was fused into opening scene). */
  pixverseLocationId?: string;
  /** R2 URL of the character-in-scene composite still used as poster/keyframe for the opening stage loop. */
  stageCompositeUrl?: string;
  /** Faithful English visual prompt for generating/regenerating key art. */
  visualPrompt?: string;
  createdAt: number;
  sourceKind?: 'showcase' | 'png' | 'json' | 'prompt';
  /** Original imported card fields, kept verbatim for live play. */
  cardSource?: CardSourceFields;
  /** True when an uploaded image had no character-card metadata. */
  metadataMissing?: boolean;
  /** Structured calendar / time progression system extracted from source rules. */
  timeSystem?: TimeSystemDef;
  /** Source-faithful prose style, length, choice count, inventory & special systems guide. */
  styleGuide?: StyleGuideDef;
  /** Structured multi-ending conditions extracted from source rules. */
  endings?: EndingConditionDef[];
  /** Active resolved ending when an ending condition triggers. */
  activeEnding?: GameEndingState | null;
  /** Long-horizon 50+ turn structured memory & game-system state. */
  persistentState?: PersistentState;
}

export interface CardSourceFields {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMes: string;
  mesExample: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  alternateGreetings: string[];
  loreEntries: string[];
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
  systemPrompt?: string;
  postHistoryInstructions?: string;
  creatorNotes?: string;
  alternateGreetings?: string[];
  /** True when an uploaded image contained no character-card metadata. */
  metadataMissing?: boolean;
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
