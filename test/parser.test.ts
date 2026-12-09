import { describe, it, expect } from 'vitest';
import { parseAdrMarkdown, createChunks, extractInlineCitations } from '../src/parser.js';
import { resolve } from 'node:path';

describe('ADR Parser', () => {
  it('parses target-state MADR format (0001)', () => {
    const filePath = resolve(
      __dirname,
      '../docs/adr/0001-static-file-runtime-configuration.md'
    );
    const doc = parseAdrMarkdown(filePath);

    expect(doc.id).toBe('0001');
    expect(doc.metadata.title).toContain('Static File Runtime Configuration');
    expect(doc.metadata.status).toContain('superseded');
    expect(doc.metadata.date).toBe('2024-01-15');
    expect(doc.metadata.deciders?.length).toBeGreaterThan(0);
    expect(doc.sections.context).toContain('Initial platform deployments relied on environment-specific JSON');
    expect(doc.sections.decisionDrivers).toContain('Simplicity of local filesystem inspection');
    expect(doc.sections.consideredOptions).toContain('Option 1: Bake static config files per environment into host images');
    expect(doc.contentHash).toBeDefined();

    const chunks = createChunks(doc);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    const summaryChunk = chunks.find((c) => c.sectionType === 'summary');
    expect(summaryChunk).toBeDefined();
    expect(summaryChunk?.text).toContain('ADR 0001');
  });

  it('parses legacy ADR format (ADR-001)', () => {
    const rawLegacy = `# ADR-001: Define deployment configuration systems of record

* Status: proposed
* Date: 2026-08-27
* Category: Foundation

## Context and Problem Statement
Deployment information currently exists across Google Cloud runtime configuration and Helm charts.

## Decision Outcome
Git-hosted configuration and Helm artifacts are authoritative.
`;
    const doc = parseAdrMarkdown('/fake/path/legacy/ADR-001-define-deployment-configuration.md', undefined, rawLegacy);

    expect(doc.id).toBe('001');
    expect(doc.metadata.title).toContain('Define deployment configuration systems of record');
    expect(doc.metadata.status).toBe('proposed');
    expect(doc.metadata.date).toBe('2026-08-27');
    expect(doc.metadata.category).toBe('Foundation');
    expect(doc.sections.context).toContain('Deployment information currently exists across Google Cloud runtime configuration');
    expect(doc.sections.decision).toContain('Git-hosted configuration and Helm artifacts are authoritative');
  });

  it('parses mock raw markdown with overrides', () => {
    const raw = `# ADR-0099: Micro-frontend isolation boundary

* Status: accepted
* Date: 2026-09-04
* Deciders: Web Architecture, Core Platform

## Context and Problem Statement
Frontend applications require sandboxed runtime execution to avoid collision.

## Decision Outcome
Use Web Components and Shadow DOM boundaries.
`;
    const doc = parseAdrMarkdown('/fake/path/0099-micro-frontends.md', undefined, raw);

    expect(doc.id).toBe('0099');
    expect(doc.metadata.title).toBe('Micro-frontend isolation boundary');
    expect(doc.metadata.status).toBe('accepted');
    expect(doc.metadata.date).toBe('2026-09-04');
    expect(doc.sections.context).toContain('Frontend applications require sandboxed runtime execution');
    expect(doc.sections.decision).toContain('Use Web Components and Shadow DOM');
  });

  it('extracts technical entities, acronyms, and citations from ADR content', () => {
    const raw = `# ADR-0050: Distributed Tracing with OpenTelemetry on GKE
* Status: accepted
## Context
We need to monitor \`gRPC\` latency and Postgres database connections according to ADR-0014 and CAF standards.
## Decision
Deploy OpenTelemetry collector DaemonSet to GKE and route to Google Cloud.
`;
    const doc = parseAdrMarkdown('/fake/path/0050-tracing.md', undefined, raw);
    expect(doc.entities).toBeDefined();
    expect(doc.entities).toContain('opentelemetry');
    expect(doc.entities).toContain('gke');
    expect(doc.entities).toContain('grpc');
    expect(doc.entities).toContain('postgres');
    expect(doc.entities).toContain('caf');
    expect(doc.entities).toContain('adr-0014');
  });
});

describe('extractInlineCitations', () => {
  it('returns target-catalog citations as raw IDs', () => {
    const refs = extractInlineCitations('Builds on ADR-0014 and docs/adr/0021-cache.md.', '0050');
    expect(refs).toEqual(['0014', '0021']);
  });

  it.each([
    ['legacy ADR 12', 'legacy:12'],
    ['Legacy ADR-012', 'legacy:12'],
    ['legacy adr:0012', 'legacy:12'],
    ['see legacy_adr/ADR-012-deploy.md', 'legacy:12'],
    ['see docs/legacy/0012-deploy.md', 'legacy:12'],
    ['legacy ADR 7', 'legacy:7'],
  ])('marks %j as a legacy citation', (text, expected) => {
    expect(extractInlineCitations(text, '0050')).toEqual([expected]);
  });

  it('keeps a legacy citation distinct from the target ADR with the same number', () => {
    const refs = extractInlineCitations('Replaces legacy ADR 12; complements ADR-0012.', '0050');
    expect(refs).toEqual(['legacy:12', '0012']);
  });

  it('deduplicates spellings of the same legacy record', () => {
    expect(extractInlineCitations('legacy ADR 12, legacy_adr/0012, Legacy ADR-012', '0050')).toEqual(['legacy:12']);
  });

  it('drops self-citations and short bare numbers', () => {
    expect(extractInlineCitations('This is ADR-0050. See ADR-7 for nothing.', '0050')).toEqual([]);
  });
});
