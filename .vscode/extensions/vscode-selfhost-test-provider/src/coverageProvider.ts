/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IstanbulCoverageContext } from 'istanbul-to-vscode';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { SearchStrategy, SourceLocationMapper, SourceMapStore } from './testOutputScanner';
import { IScriptCoverage, OffsetToPosition, RangeCoverageTracker } from './v8CoverageWrangling';

export const istanbulCoverageContext = new IstanbulCoverageContext();

/**
 * Tracks coverage in per-script coverage mode. There are two modes of coverage
 * in this extension: generic istanbul reports, and reports from the runtime
 * sent before and after each test case executes. This handles the latter.
 */
export class PerTestCoverageTracker {
	private readonly scripts = new Map</* script ID */ string, Script>();

	constructor(private readonly maps: SourceMapStore) { }

	public add(coverage: IScriptCoverage, test?: vscode.TestItem) {
		consoleObservableLogger.debug(`>>> Entering add(coverage=${coverage},test=${test})`);
		const script = this.scripts.get(coverage.scriptId);
		if (script) {
			consoleObservableLogger.debug(`add(coverage=${coverage},test=${test}): script → ${script}`);
			return script.add(coverage, test);
		}
		// ignore internals and node_modules
		if (!coverage.url.startsWith('file://') || coverage.url.includes('node_modules')) {
			return;
		}
		if (!coverage.source) {
			throw new Error('expected to have source the first time a script is seen');
		}

		const src = new Script(vscode.Uri.parse(coverage.url), coverage.source, this.maps);
		consoleObservableLogger.debug(`add(coverage=${coverage},test=${test}): src → ${src}`);
		this.scripts.set(coverage.scriptId, src);
		src.add(coverage, test);
		consoleObservableLogger.debug(`<<< Exiting add(coverage=${coverage},test=${test})`);
	}

	public async report(run: vscode.TestRun) {
		consoleObservableLogger.debug(`>>> Entering report(run=${run})`);
		await Promise.all(Array.from(this.scripts.values()).map(s => s.report(run)));
		consoleObservableLogger.debug(`<<< Exiting report(run=${run})`);
	}
}

class Script {
	private converter: OffsetToPosition;

	/** Tracking the overall coverage for the file */
	private overall = new ScriptCoverageTracker();
	/** Range tracking per-test item */
	private readonly perItem = new Map<vscode.TestItem, ScriptCoverageTracker>();

	constructor(
		public readonly uri: vscode.Uri,
		source: string,
		private readonly maps: SourceMapStore
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(uri=${uri},source=${source},maps=${maps})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(uri=${uri},source=${source},maps=${maps})`);
		this.converter = new OffsetToPosition(source);
	}

	public add(coverage: IScriptCoverage, test?: vscode.TestItem) {
		this.overall.add(coverage);
		if (test) {
			const p = new ScriptCoverageTracker();
			consoleObservableLogger.debug(`add(coverage=${coverage},test=${test}): p → ${p}`);
			p.add(coverage);
			this.perItem.set(test, p);
		}
	}

	public async report(run: vscode.TestRun) {
		const mapper = await this.maps.getSourceLocationMapper(this.uri.toString());
		const originalUri = (await this.maps.getSourceFile(this.uri.toString())) || this.uri;
		consoleObservableLogger.debug(`report(run=${run}): mapper → ${mapper}`);
		run.addCoverage(this.overall.report(originalUri, this.converter, mapper, this.perItem));
	}
}

class ScriptCoverageTracker {
	private coverage = new RangeCoverageTracker();

	public add(coverage: IScriptCoverage) {
		consoleObservableLogger.debug(`>>> Entering add(coverage=${coverage})`);
		for (const range of RangeCoverageTracker.initializeBlocks(coverage.functions)) {
			this.coverage.setCovered(range.start, range.end, range.covered);
		}
	}

	public *toDetails(
		uri: vscode.Uri,
		convert: OffsetToPosition,
		mapper: SourceLocationMapper | undefined,
	) {
		consoleObservableLogger.debug(`>>> Entering toDetails(uri=${uri},convert=${convert},mapper=${mapper})`);
		for (const range of this.coverage) {
			if (range.start === range.end) {
				continue;
			}

			const startCov = convert.toLineColumn(range.start);
			consoleObservableLogger.debug(`toDetails(uri=${uri},convert=${convert},mapper=${mapper}): startCov → ${startCov}`);
			let start = new vscode.Position(startCov.line, startCov.column);

			const endCov = convert.toLineColumn(range.end);
			consoleObservableLogger.debug(`toDetails(uri=${uri},convert=${convert},mapper=${mapper}): endCov → ${endCov}`);
			let end = new vscode.Position(endCov.line, endCov.column);
			consoleObservableLogger.debug(`toDetails(uri=${uri},convert=${convert},mapper=${mapper}): end → ${end}`);
			if (mapper) {
				const startMap = mapper(start.line, start.character, SearchStrategy.FirstAfter);
				consoleObservableLogger.debug(`toDetails(uri=${uri},convert=${convert},mapper=${mapper}): startMap → ${startMap}`);
				const endMap = startMap && mapper(end.line, end.character, SearchStrategy.FirstBefore);
				consoleObservableLogger.debug(`toDetails(uri=${uri},convert=${convert},mapper=${mapper}): endMap → ${endMap}`);
				if (!endMap || uri.toString().toLowerCase() !== endMap.uri.toString().toLowerCase()) {
					continue;
				}
				start = startMap.range.start;
				end = endMap.range.end;
			}

			for (let i = start.line; i <= end.line; i++) {
				consoleObservableLogger.debug(`<<< Exiting toDetails(uri=${uri},convert=${convert},mapper=${mapper})`);
				yield new vscode.StatementCoverage(
					range.covered,
					new vscode.Range(
						new vscode.Position(i, i === start.line ? start.character : 0),
						new vscode.Position(i, i === end.line ? end.character : Number.MAX_SAFE_INTEGER)
					)
				);
			}
		}
	}

	/**
	 * Generates the script's coverage for the test run.
	 *
	 * If a source location mapper is given, it assumes the `uri` is the mapped
	 * URI, and that any unmapped locations/outside the URI should be ignored.
	 */
	public report(
		uri: vscode.Uri,
		convert: OffsetToPosition,
		mapper: SourceLocationMapper | undefined,
		items: Map<vscode.TestItem, ScriptCoverageTracker>,
	): V8CoverageFile {
		const file = new V8CoverageFile(uri, items, convert, mapper);
		for (const detail of this.toDetails(uri, convert, mapper)) {
			consoleObservableLogger.debug(`>>> Entering report(uri=${uri},convert=${convert},mapper=${mapper},items=${items})`);
			file.add(detail);
		}

		consoleObservableLogger.debug(`<<< Exiting report(uri=${uri},convert=${convert},mapper=${mapper},items=${items})`);
		return file;
	}
}

export class V8CoverageFile extends vscode.FileCoverage {
	public details: vscode.StatementCoverage[] = [];

	constructor(
		uri: vscode.Uri,
		private readonly perTest: Map<vscode.TestItem, ScriptCoverageTracker>,
		private readonly convert: OffsetToPosition,
		private readonly mapper: SourceLocationMapper | undefined,
	) {
		super(uri, { covered: 0, total: 0 }, undefined, undefined, [...perTest.keys()]);
	}

	public add(detail: vscode.StatementCoverage) {
		consoleObservableLogger.debug(`>>> Entering add(detail=${detail})`);
		this.details.push(detail);
		this.statementCoverage.total++;
		if (detail.executed) {
			this.statementCoverage.covered++;
		}
	}

	public testDetails(test: vscode.TestItem): vscode.FileCoverageDetail[] {
		consoleObservableLogger.debug(`>>> Entering testDetails(test=${test})`);
		const t = this.perTest.get(test);
		consoleObservableLogger.debug(`testDetails(test=${test}): t → ${t}`);
		consoleObservableLogger.debug(`<<< Exiting testDetails(test=${test})`);
		return t ? [...t.toDetails(this.uri, this.convert, this.mapper)] : [];
	}
}
