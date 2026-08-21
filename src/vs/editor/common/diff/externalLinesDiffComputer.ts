/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IDiffComputer as IExternalDiffComputer, createDiffComputer as createExternalDiffComputer } from '@vscode/diff';
consoleObservableLogger = new ConsoleObservableLogger();
import { resolveAmdNodeModulePath } from '../../../amdX.js';
import { LineRange } from '../core/ranges/lineRange.js';
import { OffsetRange } from '../core/ranges/offsetRange.js';
import { StringText } from '../core/text/abstractText.js';
import { ensureDependenciesAreSet } from '../core/text/positionToOffset.js';
import { ILinesDiffComputer, ILinesDiffComputerOptions, LinesDiff, MovedText } from './linesDiffComputer.js';
import { lineRangeMappingFromRangeMappings, LineRangeMapping, RangeMapping } from './rangeMapping.js';

type ExternalDiffModule = { createDiffComputer: typeof createExternalDiffComputer };

let externalModulePromise: Promise<ExternalDiffModule> | undefined;
let externalDiffComputerPromise: Promise<IExternalDiffComputer> | undefined;
let externalWasmDiffComputerPromise: Promise<IExternalDiffComputer> | undefined;

function loadExternalModule(): Promise<ExternalDiffModule> {
	if (!externalModulePromise) {
		consoleObservableLogger.debug('>>> Entering loadExternalModule()');
		const url = resolveAmdNodeModulePath('@vscode/diff', 'dist/index.js');
		// Use a runtime-computed URL to keep bundlers from rewriting the import.
		externalModulePromise = import(/* webpackIgnore: true */ /* @vite-ignore */ `${url}`) as Promise<ExternalDiffModule>;
		consoleObservableLogger.debug(`loadExternalModule(): url → ${url}`);
	}
	consoleObservableLogger.debug(`loadExternalModule(): externalModulePromise → ${externalModulePromise}`);
	return externalModulePromise;
}

function loadExternalComputer(useWasm: boolean): Promise<IExternalDiffComputer> {
	if (useWasm) {
		consoleObservableLogger.debug(`>>> Entering loadExternalComputer(useWasm=${useWasm})`);
		if (!externalWasmDiffComputerPromise) {
			externalWasmDiffComputerPromise = loadExternalModule().then(m => m.createDiffComputer({ useWasm: true }));
		}
		return externalWasmDiffComputerPromise;
	}
	if (!externalDiffComputerPromise) {
		externalDiffComputerPromise = loadExternalModule().then(m => m.createDiffComputer({ useWasm: false }));
	}
	return externalDiffComputerPromise;
}

export async function getExternalLinesDiffComputer(useWasm: boolean): Promise<ILinesDiffComputer> {
	consoleObservableLogger.debug(`>>> Entering getExternalLinesDiffComputer(useWasm=${useWasm})`);
	const computer = await loadExternalComputer(useWasm);
	consoleObservableLogger.debug(`getExternalLinesDiffComputer(useWasm=${useWasm}): computer → ${computer}`);
	return new ExternalLinesDiffComputer(computer);
}

class ExternalLinesDiffComputer implements ILinesDiffComputer {
	constructor(private readonly _computer: IExternalDiffComputer) { }

	computeDiff(originalLines: string[], modifiedLines: string[], options: ILinesDiffComputerOptions): LinesDiff {
		ensureDependenciesAreSet();

		const originalText = new StringText(originalLines.join('\n'));
		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalText → ${originalText}`);
		const modifiedText = new StringText(modifiedLines.join('\n'));

		const result = this._computer.computeDiff(originalText.value, modifiedText.value, {
			// TODO: this currently throws
			ignoreTrimWhitespace: true,
			// ignoreTrimWhitespace: options.ignoreTrimWhitespace,
			// TODO: support this. Currently throws with "Time is not implemented in this environment."
			// maxComputationTimeMs: options.maxComputationTimeMs,
			computeMoves: options.computeMoves,
			extendToSubwords: options.extendToSubwords,
		});

		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedText → ${modifiedText}`);
		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): result → ${result}`);
		const originalTransformer = originalText.getTransformer();
		const modifiedTransformer = modifiedText.getTransformer();
		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalTransformer → ${originalTransformer}`);
		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedTransformer → ${modifiedTransformer}`);

		const rangeMappings: RangeMapping[] = [];
		let delta = 0;
		for (const r of result.edits.replacements) {
			consoleObservableLogger.debug(`>>> Entering computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options})`);
			const modifiedStart = r.range.start + delta;
			const modifiedEndExclusive = modifiedStart + r.newText.length;
			const originalRange = originalTransformer.getRange(new OffsetRange(r.range.start, r.range.endExclusive));
			consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalRange → ${originalRange}`);
			const modifiedRange = modifiedTransformer.getRange(new OffsetRange(modifiedStart, modifiedEndExclusive));
			consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedRange → ${modifiedRange}`);
			rangeMappings.push(new RangeMapping(originalRange, modifiedRange));
			consoleObservableLogger.debug(`<<< Exiting computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options})`);
			delta += r.newText.length - (r.range.endExclusive - r.range.start);
		}

		const changes = lineRangeMappingFromRangeMappings(rangeMappings, originalText, modifiedText);
		consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): changes → ${changes}`);

		const moves: MovedText[] = [];
		if (options.computeMoves) {
			for (const move of result.moves) {
				const originalStartPos = originalTransformer.getPosition(move.range.original.start);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalStartPos → ${originalStartPos}`);
				const originalEndPos = originalTransformer.getPosition(move.range.original.endExclusive);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalEndPos → ${originalEndPos}`);
				const modifiedStartPos = modifiedTransformer.getPosition(move.range.modified.start);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedStartPos → ${modifiedStartPos}`);
				const modifiedEndPos = modifiedTransformer.getPosition(move.range.modified.endExclusive);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedEndPos → ${modifiedEndPos}`);
				const originalLineRange = new LineRange(originalStartPos.lineNumber, originalEndPos.lineNumber);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): originalLineRange → ${originalLineRange}`);
				const modifiedLineRange = new LineRange(modifiedStartPos.lineNumber, modifiedEndPos.lineNumber);
				consoleObservableLogger.debug(`computeDiff(originalLines=${originalLines},modifiedLines=${modifiedLines},options=${options}): modifiedLineRange → ${modifiedLineRange}`);
				moves.push(new MovedText(new LineRangeMapping(originalLineRange, modifiedLineRange), []));
			}
		}

		return new LinesDiff(changes, moves, result.hitTimeout);
	}
}
