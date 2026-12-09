import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { getWardenVersion } from '../src/version.js';

const tsxBin = resolve(__dirname, '../node_modules/.bin/tsx');
const cliEntry = resolve(__dirname, '../src/cli.ts');

function runCli(args: string[]): string {
  return execFileSync(tsxBin, [cliEntry, ...args], {
    encoding: 'utf8',
    cwd: resolve(__dirname, '..'),
  });
}

describe('CLI version and help commands', () => {
  const expectedVersion = `adr-warden v${getWardenVersion()}`;

  it('prints version for `version` subcommand', () => {
    expect(runCli(['version']).trim()).toBe(expectedVersion);
  });

  it('prints version for `--version` flag', () => {
    expect(runCli(['--version']).trim()).toBe(expectedVersion);
  });

  it('prints version for `-v` flag', () => {
    expect(runCli(['-v']).trim()).toBe(expectedVersion);
  });

  it('prints usage banner including warden version for `--help`', () => {
    const output = runCli(['--help']);
    expect(output).toContain('ADR Warden (warden / adr-warden)');
    expect(output).toContain('warden version');
  });
});
