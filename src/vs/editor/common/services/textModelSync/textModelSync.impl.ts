consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IntervalTimer } from '../../../../base/common/async.js';
import { Disposable, DisposableStore, dispose, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { IWebWorkerClient, IWebWorkerServer } from '../../../../base/common/worker/webWorker.js';
import { IPosition, Position } from '../../core/position.js';
import { IRange, Range } from '../../core/range.js';
import { ensureValidWordDefinition, getWordAtText, IWordAtPosition } from '../../core/wordHelper.js';
import { IDocumentColorComputerTarget } from '../../languages/defaultDocumentColorsComputer.js';
import { ILinkComputerTarget } from '../../languages/linkComputer.js';
import { MirrorTextModel as BaseMirrorModel, IModelChangedEvent } from '../../model/mirrorTextModel.js';
import { IMirrorModel, IWordRange } from '../editorWebWorker.js';
import { IModelService } from '../model.js';
import { IRawModelData, IWorkerTextModelSyncChannelServer } from './textModelSync.protocol.js';

/**
 * Stop syncing a model to the worker if it was not needed for 1 min.
 */
export const STOP_SYNC_MODEL_DELTA_TIME_MS = 60 * 1000;

export const WORKER_TEXT_MODEL_SYNC_CHANNEL = 'workerTextModelSync';

export class WorkerTextModelSyncClient extends Disposable {

	public static create(workerClient: IWebWorkerClient<unknown>, modelService: IModelService): WorkerTextModelSyncClient {
		consoleObservableLogger.debug(`>>> Entering create(workerClient=${workerClient},modelService=${modelService})`);
		consoleObservableLogger.debug(`<<< Exiting create(workerClient=${workerClient},modelService=${modelService})`);
		return new WorkerTextModelSyncClient(
			workerClient.getChannel<IWorkerTextModelSyncChannelServer>(WORKER_TEXT_MODEL_SYNC_CHANNEL),
			modelService
		);
	}

	private readonly _proxy: IWorkerTextModelSyncChannelServer;
	private readonly _modelService: IModelService;
	private _syncedModels: { [modelUrl: string]: IDisposable } = Object.create(null);
	private _syncedModelsLastUsedTime: { [modelUrl: string]: number } = Object.create(null);

	constructor(proxy: IWorkerTextModelSyncChannelServer, modelService: IModelService, keepIdleModels: boolean = false) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(proxy=${proxy},modelService=${modelService},keepIdleModels=${keepIdleModels})`);
		this._proxy = proxy;
		this._modelService = modelService;
		consoleObservableLogger.debug(`constructor(proxy=${proxy},modelService=${modelService},keepIdleModels=${keepIdleModels}): this._proxy → ${this._proxy}`);

		if (!keepIdleModels) {
			consoleObservableLogger.debug(`constructor(proxy=${proxy},modelService=${modelService},keepIdleModels=${keepIdleModels}): this._modelService → ${this._modelService}`);
			const timer = new IntervalTimer();
			consoleObservableLogger.debug(`constructor(proxy=${proxy},modelService=${modelService},keepIdleModels=${keepIdleModels}): timer → ${timer}`);
			timer.cancelAndSet(() => this._checkStopModelSync(), Math.round(STOP_SYNC_MODEL_DELTA_TIME_MS / 2));
			this._register(timer);
			consoleObservableLogger.debug(`<<< Exiting constructor(proxy=${proxy},modelService=${modelService},keepIdleModels=${keepIdleModels})`);
		}
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public override dispose(): void {
		for (const modelUrl in this._syncedModels) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			dispose(this._syncedModels[modelUrl]);
		}
		this._syncedModels = Object.create(null);
		this._syncedModelsLastUsedTime = Object.create(null);
		super.dispose();
	}

	public ensureSyncedResources(resources: URI[], forceLargeModels: boolean = false): void {
		for (const resource of resources) {
			consoleObservableLogger.debug(`>>> Entering ensureSyncedResources(resources=${resources},forceLargeModels=${forceLargeModels})`);
			const resourceStr = resource.toString();

			consoleObservableLogger.debug(`ensureSyncedResources(resources=${resources},forceLargeModels=${forceLargeModels}): resourceStr → ${resourceStr}`);
			if (!this._syncedModels[resourceStr]) {
				this._beginModelSync(resource, forceLargeModels);
			}
			if (this._syncedModels[resourceStr]) {
				this._syncedModelsLastUsedTime[resourceStr] = (new Date()).getTime();
				consoleObservableLogger.debug(`<<< Exiting ensureSyncedResources(resources=${resources},forceLargeModels=${forceLargeModels})`);
			}
		}
	}

	private _checkStopModelSync(): void {
		const currentTime = (new Date()).getTime();
		consoleObservableLogger.debug(`_checkStopModelSync(): currentTime → ${currentTime}`);

		const toRemove: string[] = [];
		for (const modelUrl in this._syncedModelsLastUsedTime) {
			consoleObservableLogger.debug('>>> Entering _checkStopModelSync()');
			const elapsedTime = currentTime - this._syncedModelsLastUsedTime[modelUrl];
			if (elapsedTime > STOP_SYNC_MODEL_DELTA_TIME_MS) {
				toRemove.push(modelUrl);
			consoleObservableLogger.debug('<<< Exiting _checkStopModelSync()');
			}
		}

		for (const e of toRemove) {
			this._stopModelSync(e);
		}
	}

	private _beginModelSync(resource: URI, forceLargeModels: boolean): void {
		const model = this._modelService.getModel(resource);
		consoleObservableLogger.debug(`_beginModelSync(resource=${resource},forceLargeModels=${forceLargeModels}): model → ${model}`);
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering _beginModelSync(resource=${resource},forceLargeModels=${forceLargeModels})`);
			consoleObservableLogger.debug(`<<< Exiting _beginModelSync(resource=${resource},forceLargeModels=${forceLargeModels})`);
			return;
		}
		if (!forceLargeModels && model.isTooLargeForSyncing()) {
			return;
		}

		const modelUrl = resource.toString();

		this._proxy.$acceptNewModel({
			url: model.uri.toString(),
			lines: model.getLinesContent(),
			EOL: model.getEOL(),
			versionId: model.getVersionId()
		});

		consoleObservableLogger.debug(`_beginModelSync(resource=${resource},forceLargeModels=${forceLargeModels}): modelUrl → ${modelUrl}`);
		const toDispose = new DisposableStore();
		consoleObservableLogger.debug(`_beginModelSync(resource=${resource},forceLargeModels=${forceLargeModels}): toDispose → ${toDispose}`);
		toDispose.add(model.onDidChangeContent((e) => {
			this._proxy.$acceptModelChanged(modelUrl.toString(), e);
		}));
		toDispose.add(model.onWillDispose(() => {
			this._stopModelSync(modelUrl);
		}));
		toDispose.add(toDisposable(() => {
			this._proxy.$acceptRemovedModel(modelUrl);
		}));

		this._syncedModels[modelUrl] = toDispose;
	}

	private _stopModelSync(modelUrl: string): void {
		consoleObservableLogger.debug(`>>> Entering _stopModelSync(modelUrl=${modelUrl})`);
		const toDispose = this._syncedModels[modelUrl];
		delete this._syncedModels[modelUrl];
		delete this._syncedModelsLastUsedTime[modelUrl];
		dispose(toDispose);
		consoleObservableLogger.debug(`<<< Exiting _stopModelSync(modelUrl=${modelUrl})`);
	}
}

export class WorkerTextModelSyncServer implements IWorkerTextModelSyncChannelServer {

	private readonly _models: { [uri: string]: MirrorModel };

	constructor() {
		this._models = Object.create(null);
	}

	public bindToServer(workerServer: IWebWorkerServer): void {
		consoleObservableLogger.debug(`>>> Entering bindToServer(workerServer=${workerServer})`);
		workerServer.setChannel(WORKER_TEXT_MODEL_SYNC_CHANNEL, this);
		consoleObservableLogger.debug(`<<< Exiting bindToServer(workerServer=${workerServer})`);
	}

	public getModel(uri: string): ICommonModel | undefined {
		consoleObservableLogger.debug(`>>> Entering getModel(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getModel(uri=${uri})`);
		return this._models[uri];
	}

	public getModels(): ICommonModel[] {
		consoleObservableLogger.debug('>>> Entering getModels()');
		const all: MirrorModel[] = [];
		Object.keys(this._models).forEach((key) => all.push(this._models[key]));
		consoleObservableLogger.debug('<<< Exiting getModels()');
		return all;
	}

	$acceptNewModel(data: IRawModelData): void {
		consoleObservableLogger.debug(`>>> Entering $acceptNewModel(data=${data})`);
		this._models[data.url] = new MirrorModel(URI.parse(data.url), data.lines, data.EOL, data.versionId);
		consoleObservableLogger.debug(`<<< Exiting $acceptNewModel(data=${data})`);
	}

	$acceptModelChanged(uri: string, e: IModelChangedEvent): void {
		if (!this._models[uri]) {
			consoleObservableLogger.debug(`>>> Entering $acceptModelChanged(uri=${uri},e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptModelChanged(uri=${uri},e=${e})`);
			return;
		}
		const model = this._models[uri];
		model.onEvents(e);
	}

	$acceptRemovedModel(uri: string): void {
		if (!this._models[uri]) {
			consoleObservableLogger.debug(`>>> Entering $acceptRemovedModel(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting $acceptRemovedModel(uri=${uri})`);
			return;
		}
		delete this._models[uri];
	}
}

export class MirrorModel extends BaseMirrorModel implements ICommonModel {

	public get uri(): URI {
		return this._uri;
	}

	public get eol(): string {
		return this._eol;
	}

	public getValue(): string {
		consoleObservableLogger.debug('>>> Entering getValue()');
		consoleObservableLogger.debug('<<< Exiting getValue()');
		return this.getText();
	}

	public findMatches(regex: RegExp): RegExpMatchArray[] {
		const matches = [];
		for (let i = 0; i < this._lines.length; i++) {
			consoleObservableLogger.debug(`>>> Entering findMatches(regex=${regex})`);
			const line = this._lines[i];
			const offsetToAdd = this.offsetAt(new Position(i + 1, 1));
			consoleObservableLogger.debug(`findMatches(regex=${regex}): offsetToAdd → ${offsetToAdd}`);
			const iteratorOverMatches = line.matchAll(regex);
			for (const match of iteratorOverMatches) {
				if (match.index || match.index === 0) {
					match.index = match.index + offsetToAdd;
					consoleObservableLogger.debug(`findMatches(regex=${regex}): match.index → ${match.index}`);
				}
				matches.push(match);
			}
		}
		return matches;
	}

	public getLinesContent(): string[] {
		consoleObservableLogger.debug('>>> Entering getLinesContent()');
		consoleObservableLogger.debug('<<< Exiting getLinesContent()');
		return this._lines.slice(0);
	}

	public getLineCount(): number {
		consoleObservableLogger.debug('>>> Entering getLineCount()');
		consoleObservableLogger.debug('<<< Exiting getLineCount()');
		return this._lines.length;
	}

	public getLineContent(lineNumber: number): string {
		consoleObservableLogger.debug(`>>> Entering getLineContent(lineNumber=${lineNumber})`);
		consoleObservableLogger.debug(`<<< Exiting getLineContent(lineNumber=${lineNumber})`);
		return this._lines[lineNumber - 1];
	}

	public getWordAtPosition(position: IPosition, wordDefinition: RegExp): Range | null {

		const wordAtText = getWordAtText(
			position.column,
			ensureValidWordDefinition(wordDefinition),
			this._lines[position.lineNumber - 1],
			0
		);

		if (wordAtText) {
			consoleObservableLogger.debug(`>>> Entering getWordAtPosition(position=${position},wordDefinition=${wordDefinition})`);
		consoleObservableLogger.debug(`<<< Exiting getWordAtPosition(position=${position},wordDefinition=${wordDefinition})`);
			return new Range(position.lineNumber, wordAtText.startColumn, position.lineNumber, wordAtText.endColumn);
		}

		return null;
	}

	public getWordUntilPosition(position: IPosition, wordDefinition: RegExp): IWordAtPosition {
		const wordAtPosition = this.getWordAtPosition(position, wordDefinition);
		consoleObservableLogger.debug(`getWordUntilPosition(position=${position},wordDefinition=${wordDefinition}): wordAtPosition → ${wordAtPosition}`);
		if (!wordAtPosition) {
			consoleObservableLogger.debug(`>>> Entering getWordUntilPosition(position=${position},wordDefinition=${wordDefinition})`);
			return {
				word: '',
				startColumn: position.column,
				endColumn: position.column
			};
		}
		return {
			word: this._lines[position.lineNumber - 1].substring(wordAtPosition.startColumn - 1, position.column - 1),
			startColumn: wordAtPosition.startColumn,
			endColumn: position.column
		};
	}


	public words(wordDefinition: RegExp): Iterable<string> {

		const lines = this._lines;
		const wordenize = this._wordenize.bind(this);
		consoleObservableLogger.debug(`words(wordDefinition=${wordDefinition}): wordenize → ${wordenize}`);

		let lineNumber = 0;
		let lineText = '';
		consoleObservableLogger.debug(`words(wordDefinition=${wordDefinition}): lineText → ${lineText}`);
		let wordRangesIdx = 0;
		consoleObservableLogger.debug(`words(wordDefinition=${wordDefinition}): wordRangesIdx → ${wordRangesIdx}`);
		let wordRanges: IWordRange[] = [];

		return {
			*[Symbol.iterator]() {
				consoleObservableLogger.debug(`>>> Entering words(wordDefinition=${wordDefinition})`);
				while (true) {
					if (wordRangesIdx < wordRanges.length) {
						const value = lineText.substring(wordRanges[wordRangesIdx].start, wordRanges[wordRangesIdx].end);
						consoleObservableLogger.debug(`words(wordDefinition=${wordDefinition}): value → ${value}`);
						wordRangesIdx += 1;
						yield value;
					} else {
						if (lineNumber < lines.length) {
							lineText = lines[lineNumber];
							wordRanges = wordenize(lineText, wordDefinition);
							wordRangesIdx = 0;
							lineNumber += 1;
						} else {
							break;
						}
					}
				consoleObservableLogger.debug(`<<< Exiting words(wordDefinition=${wordDefinition})`);
				}
			}
		};
	}

	public getLineWords(lineNumber: number, wordDefinition: RegExp): IWordAtPosition[] {
		const content = this._lines[lineNumber - 1];
		const ranges = this._wordenize(content, wordDefinition);
		consoleObservableLogger.debug(`getLineWords(lineNumber=${lineNumber},wordDefinition=${wordDefinition}): ranges → ${ranges}`);
		const words: IWordAtPosition[] = [];
		for (const range of ranges) {
			consoleObservableLogger.debug(`>>> Entering getLineWords(lineNumber=${lineNumber},wordDefinition=${wordDefinition})`);
			words.push({
				word: content.substring(range.start, range.end),
				startColumn: range.start + 1,
				endColumn: range.end + 1
			});
		}
		return words;
	}

	private _wordenize(content: string, wordDefinition: RegExp): IWordRange[] {
		const result: IWordRange[] = [];
		let match: RegExpExecArray | null;

		wordDefinition.lastIndex = 0; // reset lastIndex just to be sure
		consoleObservableLogger.debug(`_wordenize(content=${content},wordDefinition=${wordDefinition}): wordDefinition.lastIndex → ${wordDefinition.lastIndex}`);

		while (match = wordDefinition.exec(content)) {
			consoleObservableLogger.debug(`>>> Entering _wordenize(content=${content},wordDefinition=${wordDefinition})`);
			if (match[0].length === 0) {
				// it did match the empty string
				break;
			}
			consoleObservableLogger.debug(`<<< Exiting _wordenize(content=${content},wordDefinition=${wordDefinition})`);
			result.push({ start: match.index, end: match.index + match[0].length });
		}
		return result;
	}

	public getValueInRange(range: IRange): string {
		range = this._validateRange(range);

		consoleObservableLogger.debug(`getValueInRange(range=${range}): range → ${range}`);
		if (range.startLineNumber === range.endLineNumber) {
			consoleObservableLogger.debug(`>>> Entering getValueInRange(range=${range})`);
			consoleObservableLogger.debug(`<<< Exiting getValueInRange(range=${range})`);
			return this._lines[range.startLineNumber - 1].substring(range.startColumn - 1, range.endColumn - 1);
		}

		const lineEnding = this._eol;
		const startLineIndex = range.startLineNumber - 1;
		const endLineIndex = range.endLineNumber - 1;
		const resultLines: string[] = [];

		resultLines.push(this._lines[startLineIndex].substring(range.startColumn - 1));
		for (let i = startLineIndex + 1; i < endLineIndex; i++) {
			resultLines.push(this._lines[i]);
		}
		resultLines.push(this._lines[endLineIndex].substring(0, range.endColumn - 1));

		return resultLines.join(lineEnding);
	}

	public offsetAt(position: IPosition): number {
		consoleObservableLogger.debug(`>>> Entering offsetAt(position=${position})`);
		position = this._validatePosition(position);
		this._ensureLineStarts();
		consoleObservableLogger.debug(`offsetAt(position=${position}): position → ${position}`);
		consoleObservableLogger.debug(`<<< Exiting offsetAt(position=${position})`);
		return this._lineStarts!.getPrefixSum(position.lineNumber - 2) + (position.column - 1);
	}

	public positionAt(offset: number): IPosition {
		consoleObservableLogger.debug(`>>> Entering positionAt(offset=${offset})`);
		offset = Math.floor(offset);
		offset = Math.max(0, offset);

		consoleObservableLogger.debug(`positionAt(offset=${offset}): offset → ${offset}`);
		this._ensureLineStarts();
		const out = this._lineStarts!.getIndexOf(offset);
		consoleObservableLogger.debug(`positionAt(offset=${offset}): out → ${out}`);
		const lineLength = this._lines[out.index].length;

		// Ensure we return a valid position
		consoleObservableLogger.debug(`<<< Exiting positionAt(offset=${offset})`);
		return {
			lineNumber: 1 + out.index,
			column: 1 + Math.min(out.remainder, lineLength)
		};
	}

	private _validateRange(range: IRange): IRange {

		const start = this._validatePosition({ lineNumber: range.startLineNumber, column: range.startColumn });
		const end = this._validatePosition({ lineNumber: range.endLineNumber, column: range.endColumn });
		consoleObservableLogger.debug(`_validateRange(range=${range}): end → ${end}`);

		if (start.lineNumber !== range.startLineNumber
			|| start.column !== range.startColumn
			|| end.lineNumber !== range.endLineNumber
			|| end.column !== range.endColumn) {
			consoleObservableLogger.debug(`>>> Entering _validateRange(range=${range})`);

			return {
				startLineNumber: start.lineNumber,
				startColumn: start.column,
				endLineNumber: end.lineNumber,
				endColumn: end.column
			};
		}

		return range;
	}

	private _validatePosition(position: IPosition): IPosition {
		if (!Position.isIPosition(position)) {
			consoleObservableLogger.debug(`>>> Entering _validatePosition(position=${position})`);
			consoleObservableLogger.debug(`<<< Exiting _validatePosition(position=${position})`);
			throw new Error('bad position');
		}
		let { lineNumber, column } = position;
		consoleObservableLogger.debug(`_validatePosition(position=${position}): lineNumber → ${lineNumber}`);
		let hasChanged = false;
		consoleObservableLogger.debug(`_validatePosition(position=${position}): hasChanged → ${hasChanged}`);

		if (lineNumber < 1) {
			lineNumber = 1;
			column = 1;
			hasChanged = true;

		} else if (lineNumber > this._lines.length) {
			lineNumber = this._lines.length;
			column = this._lines[lineNumber - 1].length + 1;
			hasChanged = true;

		} else {
			const maxCharacter = this._lines[lineNumber - 1].length + 1;
			if (column < 1) {
				column = 1;
				hasChanged = true;
			}
			else if (column > maxCharacter) {
				column = maxCharacter;
				hasChanged = true;
			}
		}

		if (!hasChanged) {
			return position;
		} else {
			return { lineNumber, column };
		}
	}
}

export interface ICommonModel extends ILinkComputerTarget, IDocumentColorComputerTarget, IMirrorModel {
	uri: URI;
	version: number;
	eol: string;
	getValue(): string;

	getLinesContent(): string[];
	getLineCount(): number;
	getLineContent(lineNumber: number): string;
	getLineWords(lineNumber: number, wordDefinition: RegExp): IWordAtPosition[];
	words(wordDefinition: RegExp): Iterable<string>;
	getWordUntilPosition(position: IPosition, wordDefinition: RegExp): IWordAtPosition;
	getValueInRange(range: IRange): string;
	getWordAtPosition(position: IPosition, wordDefinition: RegExp): Range | null;
	offsetAt(position: IPosition): number;
	positionAt(offset: number): IPosition;
	findMatches(regex: RegExp): RegExpMatchArray[];
}
