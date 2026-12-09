export type AdrStatus =
  | 'proposed'
  | 'accepted'
  | 'rejected'
  | 'deprecated'
  | 'superseded'
  | string;

export interface AdrMetadata {
  id: string;
  title: string;
  status: AdrStatus;
  date?: string;
  deciders?: string[];
  technicalStory?: string;
  supersedes?: string[];
  supersededBy?: string[];
  extends?: string[];
  amends?: string[];
  dependsOn?: string[];
  requiredBy?: string[];
  category?: string;
  tags?: string[];
}

export type RelationType =
  | 'OBSOLETES'
  | 'OBSOLETED_BY'
  | 'EXTENDS'
  | 'EXTENDED_BY'
  | 'AMENDS'
  | 'AMENDED_BY'
  | 'DEPENDS_ON'
  | 'REQUIRED_BY'
  | 'REFERENCES'
  | 'REFERENCED_BY';

export interface AdrNode {
  id: string;
  title: string;
  status: AdrStatus;
  date?: string;
  category?: string;
  filePath: string;
  catalog: 'target' | 'legacy' | 'default';
}

export interface AdrEdge {
  source: string;
  target: string;
  type: RelationType;
  explicit: boolean;
  description?: string;
}

export interface LineageStep {
  fromId: string;
  toId: string;
  relation: RelationType;
  date?: string;
}

export interface LineageReport {
  targetId: string;
  activeStandardId: string;
  isActive: boolean;
  ancestors: string[];
  successors: string[];
  timeline: LineageStep[];
  summary: string;
}

export interface ImpactReport {
  targetId: string;
  targetTitle: string;
  directDependents: Array<{ id: string; title: string; relation: RelationType }>;
  transitiveDependents: Array<{ id: string; title: string; depth: number }>;
  extensions: Array<{ id: string; title: string; relation: RelationType }>;
  citations: Array<{ id: string; title: string }>;
  blastRadiusScore: number;
  advisory: string[];
}

export type ValidationSeverity = 'error' | 'warning';

export type ValidationCode =
  | 'DANGLING_REFERENCE'
  | 'CYCLE_DETECTED'
  | 'STATUS_CONTRADICTION'
  | 'ORPHAN_RECORD';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: ValidationCode;
  message: string;
  nodeIds: string[];
  remediation: string;
}

export interface GraphValidationReport {
  valid: boolean;
  totalNodes: number;
  totalEdges: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  summary: string;
}

// Reference audit (report-only; never affects validate()).
export interface MixedCycle {
  // Traversal order starting at the lowest ID; the closing node is not repeated.
  nodeIds: string[];
  // relations[i] labels the edge nodeIds[i] -> nodeIds[(i + 1) % nodeIds.length].
  relations: RelationType[];
  // Human-readable form, e.g. "0001 -[EXTENDS]-> 0002 -[DEPENDS_ON]-> 0001".
  path: string;
}

export type InactiveTargetKind = 'legacy' | 'deprecated' | 'superseded';

export interface InactiveReference {
  sourceId: string;
  sourceStatus: AdrStatus;
  // Canonical target ID, or "legacy:<n>" for citations into the legacy catalog.
  targetId: string;
  targetTitle?: string;
  targetKind: InactiveTargetKind;
  relation: RelationType;
  explicit: boolean;
  // For superseded targets: end of the OBSOLETED_BY chain, when one exists.
  activeSuccessorId?: string;
}

export interface ReferenceAuditOptions {
  // Include references made by deprecated/superseded/rejected ADRs (default false).
  includeInactiveSources?: boolean;
  // Cap on reported mixed cycles (default 200).
  maxCycles?: number;
}

export interface ReferenceAuditReport {
  mixedCycles: MixedCycle[];
  // True when maxCycles or the traversal budget cut enumeration short.
  mixedCyclesTruncated: boolean;
  inactiveReferences: InactiveReference[];
  summary: string;
}

export interface AdrSections {
  context: string;
  decisionDrivers?: string;
  consideredOptions?: string;
  decision: string;
  consequences?: string;
  diagrams?: string[];
}

export interface AdrDocument {
  id: string;
  filePath: string;
  relativePath: string;
  contentHash: string;
  mtime: number;
  metadata: AdrMetadata;
  sections: AdrSections;
  rawContent: string;
  summaryText: string;
  inlineReferences?: string[];
  entities?: string[];
}

export type SectionType = 'summary' | 'context' | 'decision' | 'options';
export type SearchMode = 'hybrid' | 'dense' | 'sparse';

export interface VectorChunk {
  chunkId: string;
  docId: string;
  sectionType: SectionType;
  text: string;
  embedding?: number[];
}

export interface SearchResult {
  id: string;
  title: string;
  status: AdrStatus;
  filePath: string;
  score: number;
  matchedSection: SectionType;
  excerpt: string;
  metadata: AdrMetadata;
  denseScore?: number;
  sparseScore?: number;
  matchedTerms?: string[];
}

export type OverlapVerdict =
  | 'DUPLICATE_RISK'
  | 'CONFLICT_RISK'
  | 'EXTENSION_CANDIDATE'
  | 'NOVEL';

export interface OverlapMatch {
  adrId: string;
  title: string;
  status: AdrStatus;
  filePath: string;
  overallSimilarity: number;
  contextSimilarity: number;
  decisionSimilarity: number;
  titleSimilarity?: number;
  verdict: OverlapVerdict;
  matchedExcerpt: string;
  recommendation: string;
  sharedEntities?: string[];
  matchedTerms?: string[];
}

export interface OverlapAnalysis {
  verdict: OverlapVerdict;
  confidence: number;
  summary: string;
  topMatches: OverlapMatch[];
  actionableGuidance: string[];
}

export interface DraftAdrInput {
  title: string;
  context: string;
  decision: string;
  options?: string;
  drivers?: string;
}

export interface IndexStats {
  totalFiles: number;
  indexedFiles: number;
  cachedFiles: number;
  removedFiles: number;
  totalChunks: number;
  durationMs: number;
}
