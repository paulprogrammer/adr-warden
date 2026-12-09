import { describe, it, expect, beforeEach } from 'vitest';
import { AdrKnowledgeGraph } from '../src/graph.js';
import type { AdrNode } from '../src/types.js';

describe('AdrKnowledgeGraph Core and Decision Lineage Traversals', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('maintains symmetric inverse edges automatically', () => {
    const nodeA: AdrNode = {
      id: '0001',
      title: 'Base Architecture',
      status: 'accepted',
      filePath: '/docs/adr/0001.md',
      catalog: 'target',
    };
    const nodeB: AdrNode = {
      id: '0002',
      title: 'Specialized Extension',
      status: 'accepted',
      filePath: '/docs/adr/0002.md',
      catalog: 'target',
    };

    graph.addNode(nodeA);
    graph.addNode(nodeB);

    // 0002 EXTENDS 0001
    graph.addEdge('0002', '0001', 'EXTENDS');

    const outB = graph.getOutgoingEdges('0002');
    expect(outB.length).toBe(1);
    expect(outB[0].target).toBe('0001');
    expect(outB[0].type).toBe('EXTENDS');

    // Inverse should be automatically populated on 0001
    const inA = graph.getIncomingEdges('0001');
    expect(inA.length).toBe(1);
    expect(inA[0].target).toBe('0002');
    expect(inA[0].type).toBe('EXTENDED_BY');
  });

  it('traces multi-step obsoletion lineage to active replacement', () => {
    // ADR-0001 -> ADR-0002 -> ADR-0003
    graph.addNode({
      id: '0001',
      title: 'Initial Runtime Config',
      status: 'superseded',
      filePath: '/docs/adr/0001.md',
      catalog: 'target',
    });
    graph.addNode({
      id: '0002',
      title: 'Intermediate Config Standard',
      status: 'superseded',
      filePath: '/docs/adr/0002.md',
      catalog: 'target',
    });
    graph.addNode({
      id: '0003',
      title: 'Target Config Strategy',
      status: 'accepted',
      filePath: '/docs/adr/0003.md',
      catalog: 'target',
    });

    graph.addEdge('0002', '0001', 'OBSOLETES');
    graph.addEdge('0003', '0002', 'OBSOLETES');

    // Query lineage for initial record
    const lineage0001 = graph.getLineage('0001');
    expect(lineage0001.isActive).toBe(false);
    expect(lineage0001.activeStandardId).toBe('0003');
    expect(lineage0001.successors).toEqual(['0002', '0003']);
    expect(lineage0001.timeline.length).toBe(2);

    // Query lineage for latest active record
    const lineage0003 = graph.getLineage('0003');
    expect(lineage0003.isActive).toBe(true);
    expect(lineage0003.activeStandardId).toBe('0003');
    expect(lineage0003.ancestors).toContain('0002');
    expect(lineage0003.ancestors).toContain('0001');
  });

  it('calculates downstream impact and transitive blast radius', () => {
    graph.addNode({ id: '0001', title: 'Platform Core', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Auth Subsystem', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'API Gateway', status: 'accepted', filePath: '/c.md', catalog: 'target' });
    graph.addNode({ id: '0004', title: 'Billing Integration', status: 'accepted', filePath: '/d.md', catalog: 'target' });

    // 0002 depends on 0001
    graph.addEdge('0002', '0001', 'DEPENDS_ON');
    // 0003 extends 0002
    graph.addEdge('0003', '0002', 'EXTENDS');
    // 0004 depends on 0003
    graph.addEdge('0004', '0003', 'DEPENDS_ON');

    const impact0001 = graph.getImpact('0001');
    expect(impact0001.directDependents.some((d) => d.id === '0002')).toBe(true);
    expect(impact0001.transitiveDependents.some((t) => t.id === '0003' && t.depth === 2)).toBe(true);
    expect(impact0001.transitiveDependents.some((t) => t.id === '0004' && t.depth === 3)).toBe(true);
    expect(impact0001.blastRadiusScore).toBeGreaterThan(0);
  });

  it('detects dangling references in validation', () => {
    graph.addNode({ id: '0001', title: 'Container Base', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    // Refers to non-existent node 9999
    graph.addEdge('0001', '9999', 'EXTENDS');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.code === 'DANGLING_REFERENCE')).toBe(true);
    expect(report.errors[0].message).toContain('9999');
  });

  it('detects cyclic dependencies in validation', () => {
    graph.addNode({ id: '0001', title: 'Component A', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Component B', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'Component C', status: 'accepted', filePath: '/c.md', catalog: 'target' });

    // Cyclic DEPENDS_ON: A -> B -> C -> A
    graph.addEdge('0001', '0002', 'DEPENDS_ON');
    graph.addEdge('0002', '0003', 'DEPENDS_ON');
    graph.addEdge('0003', '0001', 'DEPENDS_ON');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const cycleErr = report.errors.find((e) => e.code === 'CYCLE_DETECTED');
    expect(cycleErr).toBeDefined();
    expect(cycleErr?.message).toBe(
      'Illegal cyclic DEPENDS_ON dependency detected: 0001 -> 0002 -> 0003 -> 0001.'
    );
    expect(cycleErr?.nodeIds).toEqual(['0001', '0002', '0003']);
  });

  it('detects direct circular dependency in EXTENDS clauses', () => {
    graph.addNode({ id: '0001', title: 'Base Service', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Specialized Service', status: 'accepted', filePath: '/b.md', catalog: 'target' });

    // Circular EXTENDS: 0001 -> 0002 -> 0001
    graph.addEdge('0001', '0002', 'EXTENDS');
    graph.addEdge('0002', '0001', 'EXTENDS');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const cycleErr = report.errors.find(
      (e) => e.code === 'CYCLE_DETECTED' && e.message.includes('EXTENDS')
    );
    expect(cycleErr).toBeDefined();
    expect(cycleErr?.message).toBe(
      'Illegal cyclic EXTENDS dependency detected: 0001 -> 0002 -> 0001.'
    );
    expect(cycleErr?.nodeIds).toEqual(['0001', '0002']);
    expect(cycleErr?.remediation).toContain('Break cyclical EXTENDS chain between records [0001, 0002].');
  });

  it('detects multi-hop circular dependency in EXTENDS clauses', () => {
    graph.addNode({ id: '0001', title: 'Base Contract', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Service Extension', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'Specialized Extension', status: 'accepted', filePath: '/c.md', catalog: 'target' });

    // Circular EXTENDS: 0001 -> 0002 -> 0003 -> 0001
    graph.addEdge('0001', '0002', 'EXTENDS');
    graph.addEdge('0002', '0003', 'EXTENDS');
    graph.addEdge('0003', '0001', 'EXTENDS');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const cycleErr = report.errors.find(
      (e) => e.code === 'CYCLE_DETECTED' && e.message.includes('EXTENDS')
    );
    expect(cycleErr).toBeDefined();
    expect(cycleErr?.message).toBe(
      'Illegal cyclic EXTENDS dependency detected: 0001 -> 0002 -> 0003 -> 0001.'
    );
    expect(cycleErr?.nodeIds).toEqual(['0001', '0002', '0003']);
  });

  it('detects self-referential cycle in EXTENDS clauses', () => {
    graph.addNode({ id: '0001', title: 'Self Extending Service', status: 'accepted', filePath: '/a.md', catalog: 'target' });

    // Self EXTENDS: 0001 -> 0001
    graph.addEdge('0001', '0001', 'EXTENDS');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const cycleErr = report.errors.find(
      (e) => e.code === 'CYCLE_DETECTED' && e.message.includes('EXTENDS')
    );
    expect(cycleErr).toBeDefined();
    expect(cycleErr?.message).toBe(
      'Illegal cyclic EXTENDS dependency detected: 0001 -> 0001.'
    );
    expect(cycleErr?.nodeIds).toEqual(['0001']);
    expect(cycleErr?.remediation).toContain('Break cyclical EXTENDS chain on record [0001].');
  });

  it('detects EXTENDS cycle when building from ADR documents', () => {
    const docs = [
      {
        id: '0001',
        filePath: '/docs/adr/0001.md',
        relativePath: '0001.md',
        contentHash: 'hash1',
        mtime: 1000,
        metadata: {
          id: '0001',
          title: 'Core Architecture',
          status: 'accepted',
          extends: ['0002'],
        },
        sections: { context: '', decision: '' },
        rawContent: '',
        summaryText: '',
      },
      {
        id: '0002',
        filePath: '/docs/adr/0002.md',
        relativePath: '0002.md',
        contentHash: 'hash2',
        mtime: 1001,
        metadata: {
          id: '0002',
          title: 'Edge Extension',
          status: 'accepted',
          extends: ['0001'],
        },
        sections: { context: '', decision: '' },
        rawContent: '',
        summaryText: '',
      },
    ];

    graph.buildFromDocuments(docs as any);
    const report = graph.validate();
    expect(report.valid).toBe(false);
    expect(
      report.errors.some(
        (e) => e.code === 'CYCLE_DETECTED' && e.message.includes('EXTENDS')
      )
    ).toBe(true);
  });

  it('allows valid acyclic hierarchical EXTENDS relationships', () => {
    graph.addNode({ id: '0001', title: 'Base', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Layer 1', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'Layer 2', status: 'accepted', filePath: '/c.md', catalog: 'target' });

    // 0003 extends 0002, 0002 extends 0001
    graph.addEdge('0003', '0002', 'EXTENDS');
    graph.addEdge('0002', '0001', 'EXTENDS');

    const report = graph.validate();
    expect(report.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(false);
  });

  it('does not report phantom cycles from DFS state left over by an earlier tree', () => {
    // Insertion order matters: Map iteration makes 0001 the first DFS root,
    // so the real cycle is found and the walk unwinds before 0003 is visited.
    graph.addNode({ id: '0001', title: 'Cycle Head', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Cycle Tail', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'Late Dependent', status: 'accepted', filePath: '/c.md', catalog: 'target' });

    // Real cycle: 0001 -> 0002 -> 0001
    graph.addEdge('0001', '0002', 'DEPENDS_ON');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');
    // Acyclic edge into the cycle from a later root. If 0001 is still in the
    // recursion stack from the first tree, this gets misreported as 0003 -> 0001.
    graph.addEdge('0003', '0001', 'DEPENDS_ON');

    const report = graph.validate();
    const cycleErrs = report.errors.filter(
      (e) => e.code === 'CYCLE_DETECTED' && e.message.includes('DEPENDS_ON')
    );
    expect(cycleErrs).toHaveLength(1);
    expect(cycleErrs[0].message).toBe(
      'Illegal cyclic DEPENDS_ON dependency detected: 0001 -> 0002 -> 0001.'
    );
    expect(cycleErrs[0].nodeIds).toEqual(['0001', '0002']);
  });

  it('detects split-brain status contradictions', () => {
    // Both 0001 and 0002 are accepted, but 0002 obsoletes 0001 without 0001 status updated
    graph.addNode({ id: '0001', title: 'Old Contract', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'New Contract', status: 'accepted', filePath: '/b.md', catalog: 'target' });

    graph.addEdge('0002', '0001', 'OBSOLETES');

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const splitBrain = report.errors.find((e) => e.code === 'STATUS_CONTRADICTION');
    expect(splitBrain).toBeDefined();
    expect(splitBrain?.message).toContain('Split-brain status');
  });

  it('generates valid Mermaid diagram adhering to ADO renderer constraints', () => {
    graph.addNode({ id: '0001', title: 'Runtime Config', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Digest Promotion', status: 'accepted', filePath: '/b.md', catalog: 'target' });
    graph.addEdge('0002', '0001', 'DEPENDS_ON');

    const mermaid = graph.toMermaid();
    expect(mermaid).toContain('flowchart TD');
    expect(mermaid).toContain('N_0001');
    expect(mermaid).toContain('N_0002');
    expect(mermaid).toContain('==>|requires|');
    // Verify no forbidden list syntax inside labels
    expect(mermaid).not.toContain('<br/>- ');
    expect(mermaid).not.toContain('<br/>* ');
  });
});

// Minimal AdrDocument builder for buildFromDocuments-driven tests.
function makeDoc(
  id: string,
  metadata: Record<string, unknown> = {},
  opts: { filePath?: string; inlineReferences?: string[] } = {}
) {
  return {
    id,
    filePath: opts.filePath ?? `/docs/adr/${id}.md`,
    relativePath: `${id}.md`,
    contentHash: `hash-${id}`,
    mtime: 1000,
    metadata: { id, title: `Record ${id}`, status: 'accepted', ...metadata },
    sections: { context: '', decision: '' },
    rawContent: '',
    summaryText: '',
    inlineReferences: opts.inlineReferences,
  } as any;
}

describe('AdrKnowledgeGraph ID resolution', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
    graph.addNode({ id: '0001', title: 'One', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0007', title: 'Seven', status: 'accepted', filePath: '/b.md', catalog: 'target' });
  });

  it.each(['0007', '7', 'ADR-7', 'adr-0007', 'ADR-0007', 'ADR 007', 'adr_7', 'ADR:0007', '  ADR-0007  '])(
    'resolves canonical spelling %j to 0007',
    (input) => {
      expect(graph.resolveId(input)).toBe('0007');
    }
  );

  it.each(['0031', '0011', '9991', '17', 'ADR-21', 'foo', '', '   '])(
    'does not fuzzy-match unknown ID %j onto an existing record',
    (input) => {
      expect(graph.resolveId(input)).toBeUndefined();
    }
  );

  it('reports a typo in dependsOn as dangling instead of linking the wrong ADR', () => {
    graph.buildFromDocuments([makeDoc('0001'), makeDoc('0002', { dependsOn: ['0031'] })]);

    expect(graph.getOutgoingEdges('0002', 'DEPENDS_ON').map((e) => e.target)).toEqual(['0031']);
    const report = graph.validate();
    const dangling = report.errors.filter((e) => e.code === 'DANGLING_REFERENCE');
    expect(dangling).toHaveLength(1);
    expect(dangling[0].nodeIds).toEqual(['0002', '0031']);
  });

  it('links an alias spelling in dependsOn to the canonical record', () => {
    graph.buildFromDocuments([makeDoc('0001'), makeDoc('0002', { dependsOn: ['ADR-1'] })]);

    expect(graph.getOutgoingEdges('0002', 'DEPENDS_ON').map((e) => e.target)).toEqual(['0001']);
    expect(graph.validate().valid).toBe(true);
  });
});

describe('AdrKnowledgeGraph dangling reverse declarations', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('flags supersededBy pointing at a non-existent ADR', () => {
    graph.buildFromDocuments([makeDoc('0001', { supersededBy: ['ADR-XYZ'] })]);

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const dangling = report.errors.find((e) => e.code === 'DANGLING_REFERENCE');
    expect(dangling?.message).toBe('ADR-0001 declares OBSOLETED_BY reference to non-existent ADR "ADR-XYZ".');
    expect(dangling?.nodeIds).toEqual(['0001', 'ADR-XYZ']);
    expect(dangling?.remediation).toContain('update the reference in ADR-0001');
  });

  it('flags requiredBy pointing at a non-existent ADR', () => {
    graph.buildFromDocuments([makeDoc('0001', { requiredBy: ['0099'] })]);

    const report = graph.validate();
    expect(report.valid).toBe(false);
    const dangling = report.errors.find((e) => e.code === 'DANGLING_REFERENCE');
    expect(dangling?.message).toBe('ADR-0001 declares REQUIRED_BY reference to non-existent ADR "0099".');
    expect(dangling?.nodeIds).toEqual(['0001', '0099']);
  });

  it('accepts supersededBy and requiredBy that point at existing ADRs', () => {
    graph.buildFromDocuments([
      makeDoc('0001', { status: 'superseded', supersededBy: ['0002'] }),
      makeDoc('0002', { requiredBy: ['0003'] }),
      makeDoc('0003'),
    ]);

    const report = graph.validate();
    expect(report.errors.filter((e) => e.code === 'DANGLING_REFERENCE')).toEqual([]);
    expect(report.valid).toBe(true);
  });

  it('reports exactly one error per dangling forward reference', () => {
    graph.buildFromDocuments([makeDoc('0001', { extends: ['0404'] })]);

    const dangling = graph.validate().errors.filter((e) => e.code === 'DANGLING_REFERENCE');
    expect(dangling).toHaveLength(1);
    expect(dangling[0].message).toBe('ADR-0001 declares EXTENDS reference to non-existent ADR "0404".');
  });
});

describe('AdrKnowledgeGraph legacy catalog filtering', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('keeps target ADRs whose filename merely contains "legacy"', () => {
    graph.buildFromDocuments([
      makeDoc('0007', {}, { filePath: '/docs/adr/0007-legacy-api-retirement.md' }),
      makeDoc('0008', { extends: ['0007'] }, { filePath: '/docs/adr/legacy-notes/0008.md' }),
    ]);

    expect(graph.getNode('0007')).toBeDefined();
    expect(graph.getNode('0008')).toBeDefined();
    expect(graph.validate().valid).toBe(true);
  });

  it.each(['/repo/docs/legacy/0001.md', '/repo/legacy_adr/0001.md', 'C:\\repo\\legacy\\0001.md'])(
    'excludes documents under a legacy catalog directory: %s',
    (filePath) => {
      graph.buildFromDocuments([makeDoc('0001', {}, { filePath }), makeDoc('0002')]);

      expect(graph.getNode('0001')).toBeUndefined();
      expect(graph.getNodeCount()).toBe(1);
    }
  );
});

describe('AdrKnowledgeGraph inline citation ordering', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  const citingDoc = () => makeDoc('0001', {}, { inlineReferences: ['ADR-0002'] });
  const requiringDoc = () => makeDoc('0002', { requiredBy: ['0001'] });

  it.each([
    ['citing document first', () => [citingDoc(), requiringDoc()]],
    ['requiring document first', () => [requiringDoc(), citingDoc()]],
  ])('suppresses a citation when an explicit relation exists (%s)', (_label, docs) => {
    graph.buildFromDocuments(docs());

    expect(graph.getOutgoingEdges('0001', 'DEPENDS_ON').map((e) => e.target)).toEqual(['0002']);
    expect(graph.getOutgoingEdges('0001', 'REFERENCES')).toEqual([]);
  });

  it('adds a citation when no explicit relation exists', () => {
    graph.buildFromDocuments([citingDoc(), makeDoc('0002')]);

    const refs = graph.getOutgoingEdges('0001', 'REFERENCES');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ target: '0002', explicit: false });
  });

  it('ignores self-citations and citations to unknown ADRs', () => {
    graph.buildFromDocuments([makeDoc('0001', {}, { inlineReferences: ['ADR-0001', 'ADR-0042'] })]);

    expect(graph.getOutgoingEdges('0001')).toEqual([]);
    expect(graph.validate().errors).toEqual([]);
  });
});

describe('AdrKnowledgeGraph stale prerequisite warnings', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
    graph.addNode({ id: '0001', title: 'Active', status: 'accepted', filePath: '/a.md', catalog: 'target' });
    graph.addNode({ id: '0002', title: 'Retired', status: 'deprecated', filePath: '/b.md', catalog: 'target' });
    graph.addNode({ id: '0003', title: 'Replaced', status: 'superseded', filePath: '/c.md', catalog: 'target' });
    graph.addNode({ id: '0004', title: 'Current', status: 'accepted', filePath: '/d.md', catalog: 'target' });
  });

  it('names DEPENDS_ON relations as "depends on"', () => {
    graph.addEdge('0001', '0002', 'DEPENDS_ON');

    const warn = graph.validate().warnings.find((w) => w.code === 'STATUS_CONTRADICTION');
    expect(warn?.message).toBe('Active ADR-0001 (accepted) depends on deprecated ADR-0002.');
    expect(warn?.remediation).toBe('Re-target ADR-0001 to depend on the active successor of ADR-0002.');
  });

  it('names EXTENDS relations as "extends"', () => {
    graph.addEdge('0001', '0003', 'EXTENDS');

    const warn = graph.validate().warnings.find((w) => w.code === 'STATUS_CONTRADICTION');
    expect(warn?.message).toBe('Active ADR-0001 (accepted) extends superseded ADR-0003.');
    expect(warn?.remediation).toBe('Re-target ADR-0001 to extend the active successor of ADR-0003.');
  });

  it('does not warn when the prerequisite is still accepted', () => {
    graph.addEdge('0001', '0004', 'DEPENDS_ON');
    graph.addEdge('0001', '0004', 'EXTENDS');

    expect(graph.validate().warnings.filter((w) => w.code === 'STATUS_CONTRADICTION')).toEqual([]);
  });
});

describe('AdrKnowledgeGraph reference audit: mixed cycles', () => {
  let graph: AdrKnowledgeGraph;
  const add = (...ids: string[]) =>
    ids.forEach((id) => graph.addNode({ id, title: `R${id}`, status: 'accepted', filePath: `/${id}.md`, catalog: 'target' }));

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('reports a two-node EXTENDS/DEPENDS_ON cycle without failing validation', () => {
    add('0001', '0002');
    graph.addEdge('0001', '0002', 'EXTENDS');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');

    expect(graph.validate().valid).toBe(true);
    expect(graph.validate().errors.filter((e) => e.code === 'CYCLE_DETECTED')).toEqual([]);

    const audit = graph.auditReferences();
    expect(audit.mixedCycles).toEqual([
      {
        nodeIds: ['0001', '0002'],
        relations: ['EXTENDS', 'DEPENDS_ON'],
        path: '0001 -[EXTENDS]-> 0002 -[DEPENDS_ON]-> 0001',
      },
    ]);
    expect(audit.mixedCyclesTruncated).toBe(false);
  });

  it('roots each cycle at its lowest ID regardless of insertion order', () => {
    add('0003', '0002', '0001');
    graph.addEdge('0003', '0001', 'AMENDS');
    graph.addEdge('0001', '0002', 'DEPENDS_ON');
    graph.addEdge('0002', '0003', 'DEPENDS_ON');

    const [cycle] = graph.auditReferences().mixedCycles;
    expect(cycle.path).toBe('0001 -[DEPENDS_ON]-> 0002 -[DEPENDS_ON]-> 0003 -[AMENDS]-> 0001');
  });

  it('reports each distinct mixed cycle once, including parallel edges of different types', () => {
    add('0001', '0002', '0003');
    graph.addEdge('0001', '0002', 'EXTENDS');
    graph.addEdge('0001', '0002', 'AMENDS');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');
    graph.addEdge('0002', '0003', 'DEPENDS_ON');
    graph.addEdge('0003', '0001', 'EXTENDS');

    const paths = graph.auditReferences().mixedCycles.map((c) => c.path).sort();
    expect(paths).toEqual([
      '0001 -[AMENDS]-> 0002 -[DEPENDS_ON]-> 0001',
      '0001 -[AMENDS]-> 0002 -[DEPENDS_ON]-> 0003 -[EXTENDS]-> 0001',
      '0001 -[EXTENDS]-> 0002 -[DEPENDS_ON]-> 0001',
      '0001 -[EXTENDS]-> 0002 -[DEPENDS_ON]-> 0003 -[EXTENDS]-> 0001',
    ]);
  });

  it('does not report single-type cycles (validate owns those)', () => {
    add('0001', '0002');
    graph.addEdge('0001', '0002', 'DEPENDS_ON');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');

    expect(graph.auditReferences().mixedCycles).toEqual([]);
    expect(graph.validate().valid).toBe(false);
  });

  it('ignores self-loops, REFERENCES, and OBSOLETES when looking for mixed cycles', () => {
    add('0001', '0002', '0003', '0004');
    graph.addEdge('0001', '0001', 'EXTENDS');
    graph.addEdge('0002', '0003', 'EXTENDS');
    graph.addEdge('0003', '0002', 'REFERENCES');
    graph.addEdge('0003', '0004', 'DEPENDS_ON');
    graph.addEdge('0004', '0003', 'OBSOLETES');

    expect(graph.auditReferences().mixedCycles).toEqual([]);
  });

  it('reports nothing for an acyclic mixed hierarchy', () => {
    add('0001', '0002', '0003');
    graph.addEdge('0003', '0002', 'EXTENDS');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');
    graph.addEdge('0003', '0001', 'AMENDS');

    expect(graph.auditReferences().mixedCycles).toEqual([]);
  });

  it('ignores edges to non-existent ADRs', () => {
    add('0001');
    graph.addEdge('0001', '0404', 'EXTENDS');
    graph.addEdge('0404', '0001', 'DEPENDS_ON');

    expect(graph.auditReferences().mixedCycles).toEqual([]);
  });

  it('caps reported cycles and flags truncation', () => {
    add('0001', '0002', '0003');
    graph.addEdge('0001', '0002', 'EXTENDS');
    graph.addEdge('0001', '0002', 'AMENDS');
    graph.addEdge('0002', '0001', 'DEPENDS_ON');
    graph.addEdge('0002', '0003', 'DEPENDS_ON');
    graph.addEdge('0003', '0001', 'EXTENDS');

    const audit = graph.auditReferences({ maxCycles: 2 });
    expect(audit.mixedCycles).toHaveLength(2);
    expect(audit.mixedCyclesTruncated).toBe(true);
    expect(audit.summary).toMatch(/^2\+ mixed-relation cycle/);
  });
});

describe('AdrKnowledgeGraph reference audit: inactive references', () => {
  let graph: AdrKnowledgeGraph;

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('reports explicit and inline references to deprecated and superseded ADRs with the active successor', () => {
    graph.buildFromDocuments([
      makeDoc('0001', { status: 'superseded' }),
      makeDoc('0002', { status: 'superseded', supersedes: ['0001'] }),
      makeDoc('0003', { supersedes: ['0002'] }),
      makeDoc('0004', { status: 'deprecated' }),
      makeDoc('0005', { extends: ['0001'], dependsOn: ['0004'] }, { inlineReferences: ['ADR-0002'] }),
    ]);

    expect(graph.auditReferences().inactiveReferences).toEqual([
      {
        sourceId: '0005',
        sourceStatus: 'accepted',
        targetId: '0001',
        targetTitle: 'Record 0001',
        targetKind: 'superseded',
        relation: 'EXTENDS',
        explicit: true,
        activeSuccessorId: '0003',
      },
      {
        sourceId: '0005',
        sourceStatus: 'accepted',
        targetId: '0002',
        targetTitle: 'Record 0002',
        targetKind: 'superseded',
        relation: 'REFERENCES',
        explicit: false,
        activeSuccessorId: '0003',
      },
      {
        sourceId: '0005',
        sourceStatus: 'accepted',
        targetId: '0004',
        targetTitle: 'Record 0004',
        targetKind: 'deprecated',
        relation: 'DEPENDS_ON',
        explicit: true,
        activeSuccessorId: undefined,
      },
    ]);
  });

  it('reports inline citations into the legacy catalog and does not link them to same-numbered target ADRs', () => {
    graph.buildFromDocuments([
      makeDoc('0012'),
      makeDoc('0020', {}, { inlineReferences: ['legacy:12', 'ADR-0012'] }),
    ]);

    const refs = graph.auditReferences().inactiveReferences;
    expect(refs).toEqual([
      { sourceId: '0020', sourceStatus: 'accepted', targetId: 'legacy:12', targetKind: 'legacy', relation: 'REFERENCES', explicit: false },
    ]);
    expect(graph.getOutgoingEdges('0020', 'REFERENCES').map((e) => e.target)).toEqual(['0012']);
    expect(graph.resolveId('legacy:12')).toBeUndefined();
  });

  it('skips the OBSOLETES edge from a successor to the record it replaced', () => {
    graph.buildFromDocuments([makeDoc('0001', { status: 'superseded' }), makeDoc('0002', { supersedes: ['0001'] })]);

    expect(graph.auditReferences().inactiveReferences).toEqual([]);
  });

  it('skips references made by inactive ADRs unless includeInactiveSources is set', () => {
    graph.buildFromDocuments([
      makeDoc('0001', { status: 'deprecated' }),
      makeDoc('0002', { status: 'superseded', dependsOn: ['0001'] }, { inlineReferences: ['legacy:3'] }),
      makeDoc('0003', { status: 'rejected', extends: ['0001'] }),
    ]);

    expect(graph.auditReferences().inactiveReferences).toEqual([]);
    const all = graph.auditReferences({ includeInactiveSources: true }).inactiveReferences;
    expect(all.map((r) => `${r.sourceId}->${r.targetId}`)).toEqual(['0002->0001', '0002->legacy:3', '0003->0001']);
  });

  it('reports nothing when active ADRs only reference active ADRs', () => {
    graph.buildFromDocuments([
      makeDoc('0001'),
      makeDoc('0002', { status: 'proposed', extends: ['0001'] }, { inlineReferences: ['ADR-0001'] }),
    ]);

    const audit = graph.auditReferences();
    expect(audit.inactiveReferences).toEqual([]);
    expect(audit.summary).toBe('0 mixed-relation cycle(s); 0 reference(s) to inactive ADRs (0 legacy, 0 deprecated, 0 superseded).');
  });

  it('treats status case-insensitively and ignores dangling targets', () => {
    graph.buildFromDocuments([
      makeDoc('0001', { status: 'Deprecated' }),
      makeDoc('0002', { dependsOn: ['0001', '0404'] }),
    ]);

    const refs = graph.auditReferences().inactiveReferences;
    expect(refs.map((r) => [r.targetId, r.targetKind])).toEqual([['0001', 'deprecated']]);
  });

  it('clears legacy citations on rebuild', () => {
    graph.buildFromDocuments([makeDoc('0001', {}, { inlineReferences: ['legacy:9'] })]);
    graph.buildFromDocuments([makeDoc('0001')]);

    expect(graph.auditReferences().inactiveReferences).toEqual([]);
  });
});

describe('AdrKnowledgeGraph lineage with amendments', () => {
  let graph: AdrKnowledgeGraph;
  const add = (id: string, status = 'accepted', date?: string) =>
    graph.addNode({ id, title: `R${id}`, status, date, filePath: `/${id}.md`, catalog: 'target' });

  beforeEach(() => {
    graph = new AdrKnowledgeGraph();
  });

  it('keeps an amended record active and lists the amendment in the timeline', () => {
    add('0001', 'accepted', '2024-01-01');
    add('0002', 'accepted', '2024-06-01');
    graph.addEdge('0002', '0001', 'AMENDS');

    const lineage = graph.getLineage('0001');
    expect(lineage.isActive).toBe(true);
    expect(lineage.activeStandardId).toBe('0001');
    expect(lineage.successors).toEqual([]);
    expect(lineage.timeline).toEqual([{ fromId: '0001', toId: '0002', relation: 'AMENDED_BY', date: '2024-06-01' }]);
    expect(lineage.summary).toBe('ADR-0001 is the current active standard. Amended by: ADR-0002.');
  });

  it('still resolves the successor when a superseded record was also amended', () => {
    add('0001', 'superseded');
    add('0002');
    add('0003');
    graph.addEdge('0002', '0001', 'AMENDS');
    graph.addEdge('0003', '0001', 'OBSOLETES');

    const lineage = graph.getLineage('0001');
    expect(lineage.isActive).toBe(false);
    expect(lineage.activeStandardId).toBe('0003');
    expect(lineage.successors).toEqual(['0003']);
    expect(lineage.timeline.map((t) => `${t.fromId}-${t.relation}->${t.toId}`)).toEqual([
      '0001-AMENDED_BY->0002',
      '0001-OBSOLETED_BY->0003',
    ]);
  });

  it('records amendments to successors along the chain without following them', () => {
    add('0001', 'superseded');
    add('0002');
    add('0003');
    graph.addEdge('0002', '0001', 'OBSOLETES');
    graph.addEdge('0003', '0002', 'AMENDS');

    const lineage = graph.getLineage('0001');
    expect(lineage.activeStandardId).toBe('0002');
    expect(lineage.successors).toEqual(['0002']);
    expect(lineage.timeline.map((t) => `${t.fromId}-${t.relation}->${t.toId}`)).toEqual([
      '0001-OBSOLETED_BY->0002',
      '0002-AMENDED_BY->0003',
    ]);
  });

  it('reports no amendments for an unamended active record', () => {
    add('0001');
    expect(graph.getLineage('0001').summary).toBe('ADR-0001 is the current active standard.');
  });
});

