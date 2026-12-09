import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as nodeModule from 'node:module';
import {
  resolveOnnxruntimeCommonFallback,
  installOnnxruntimeCommonResolveHook,
} from '../src/embedding.js';

describe('EmbeddingEngine onnxruntime-common resolution fallback', () => {
  let tempRoot: string;
  let transformersEntryUrl: string;
  let ortNodeEntryUrl: string;
  let ortCommonEntryUrl: string;

  beforeAll(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'adr-warden-ort-test-'));
    const nodeModulesDir = join(tempRoot, 'pkg', 'node_modules');

    const transformersDistDir = join(nodeModulesDir, '@huggingface', 'transformers', 'dist');
    mkdirSync(transformersDistDir, { recursive: true });
    const transformersEntryPath = join(transformersDistDir, 'transformers.node.mjs');
    writeFileSync(transformersEntryPath, 'export {};\n', 'utf8');
    transformersEntryUrl = pathToFileURL(transformersEntryPath).href;

    const ortNodeDir = join(nodeModulesDir, 'onnxruntime-node');
    const ortNodeDistDir = join(ortNodeDir, 'dist');
    mkdirSync(ortNodeDistDir, { recursive: true });
    writeFileSync(
      join(ortNodeDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', main: 'dist/index.js' }),
      'utf8'
    );
    const ortNodeEntryPath = join(ortNodeDistDir, 'index.js');
    writeFileSync(ortNodeEntryPath, 'module.exports = {};\n', 'utf8');
    ortNodeEntryUrl = pathToFileURL(ortNodeEntryPath).href;

    const ortCommonDir = join(ortNodeDir, 'node_modules', 'onnxruntime-common');
    const ortCommonEsmDir = join(ortCommonDir, 'dist', 'esm');
    mkdirSync(ortCommonEsmDir, { recursive: true });
    writeFileSync(
      join(ortCommonDir, 'package.json'),
      JSON.stringify({
        name: 'onnxruntime-common',
        type: 'module',
        exports: { import: './dist/esm/index.js' },
      }),
      'utf8'
    );
    const ortCommonEntryPath = join(ortCommonEsmDir, 'index.js');
    writeFileSync(ortCommonEntryPath, 'export class Tensor {}\n', 'utf8');
    ortCommonEntryUrl = pathToFileURL(ortCommonEntryPath).href;
  });

  afterAll(() => {
    if (tempRoot) {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  function createNotFoundError(message: string): NodeJS.ErrnoException {
    const err = new Error(message) as NodeJS.ErrnoException;
    err.code = 'ERR_MODULE_NOT_FOUND';
    return err;
  }

  it('retries onnxruntime-common resolution from onnxruntime-node when missing from @huggingface/transformers', () => {
    const seenParentUrls: Array<string | undefined> = [];
    const nextResolve: Parameters<nodeModule.ResolveHookSync>[2] = (specifier, context) => {
      seenParentUrls.push(context.parentURL);
      if (specifier === 'onnxruntime-common' && context.parentURL === ortNodeEntryUrl) {
        return { url: ortCommonEntryUrl, shortCircuit: true };
      }
      throw createNotFoundError(`Cannot find package '${specifier}'`);
    };

    const result = resolveOnnxruntimeCommonFallback(
      'onnxruntime-common',
      { parentURL: transformersEntryUrl, conditions: ['node', 'import'], importAttributes: {} },
      nextResolve
    );

    expect(result.url).toBe(ortCommonEntryUrl);
    expect(seenParentUrls).toEqual([transformersEntryUrl, ortNodeEntryUrl]);
  });

  it('handles percent-encoded @huggingface/transformers parentURLs', () => {
    const encodedParentUrl = transformersEntryUrl.replace('@huggingface', '%40huggingface');
    const seenParentUrls: Array<string | undefined> = [];
    const nextResolve: Parameters<nodeModule.ResolveHookSync>[2] = (specifier, context) => {
      seenParentUrls.push(context.parentURL);
      if (specifier === 'onnxruntime-common' && context.parentURL === ortNodeEntryUrl) {
        return { url: ortCommonEntryUrl, shortCircuit: true };
      }
      throw createNotFoundError(`Cannot find package '${specifier}'`);
    };

    const result = resolveOnnxruntimeCommonFallback(
      'onnxruntime-common',
      { parentURL: encodedParentUrl, conditions: ['node', 'import'], importAttributes: {} },
      nextResolve
    );

    expect(result.url).toBe(ortCommonEntryUrl);
    expect(seenParentUrls).toEqual([encodedParentUrl, ortNodeEntryUrl]);
  });

  it('rethrows ERR_MODULE_NOT_FOUND for other specifiers or non-transformers parentURLs', () => {
    const nextResolve: Parameters<nodeModule.ResolveHookSync>[2] = (specifier) => {
      throw createNotFoundError(`Cannot find package '${specifier}'`);
    };

    expect(() =>
      resolveOnnxruntimeCommonFallback(
        'some-other-pkg',
        { parentURL: transformersEntryUrl, conditions: ['node', 'import'], importAttributes: {} },
        nextResolve
      )
    ).toThrow(/some-other-pkg/);

    expect(() =>
      resolveOnnxruntimeCommonFallback(
        'onnxruntime-common',
        { parentURL: pathToFileURL(join(tempRoot, 'other.mjs')).href, conditions: ['node', 'import'], importAttributes: {} },
        nextResolve
      )
    ).toThrow(/onnxruntime-common/);
  });

  it('rethrows non-ERR_MODULE_NOT_FOUND errors unchanged', () => {
    const nextResolve: Parameters<nodeModule.ResolveHookSync>[2] = () => {
      const err = new Error('Unexpected syntax error') as NodeJS.ErrnoException;
      err.code = 'ERR_INVALID_MODULE_SPECIFIER';
      throw err;
    };

    expect(() =>
      resolveOnnxruntimeCommonFallback(
        'onnxruntime-common',
        { parentURL: transformersEntryUrl, conditions: ['node', 'import'], importAttributes: {} },
        nextResolve
      )
    ).toThrow('Unexpected syntax error');
  });

  it('installs the resolve hook idempotently without throwing', () => {
    expect(() => {
      installOnnxruntimeCommonResolveHook();
      installOnnxruntimeCommonResolveHook();
    }).not.toThrow();
  });
});
