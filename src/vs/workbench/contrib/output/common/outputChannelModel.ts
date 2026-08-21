/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import * as resources from '../../../../base/common/resources.js';
import { ITextModel } from '../../../../editor/common/model.js';
import { IEditorWorkerService } from '../../../../editor/common/services/editorWorker.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { URI } from '../../../../base/common/uri.js';
import { Promises, ThrottledDelayer } from '../../../../base/common/async.js';
import { FileOperationResult, IFileService, toFileOperationResult } from '../../../../platform/files/common/files.js';
import { IModelService } from '../../../../editor/common/services/model.js';
import { ILanguageSelection } from '../../../../editor/common/languages/language.js';
import { Disposable, toDisposable, IDisposable, MutableDisposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { isNumber } from '../../../../base/common/types.js';
import { EditOperation, ISingleEditOperation } from '../../../../editor/common/core/editOperation.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Range } from '../../../../editor/common/core/range.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { ILogger, ILoggerService, ILogService, LogLevel } from '../../../../platform/log/common/log.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { ILogEntry, IOutputContentSource, LOG_MIME, OutputChannelUpdateMode } from '../../../services/output/common/output.js';
import { isCancellationError } from '../../../../base/common/errors.js';
import { TextModel } from '../../../../editor/common/model/textModel.js';
import { binarySearch, sortedDiff } from '../../../../base/common/arrays.js';

const LOG_ENTRY_REGEX = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})\s(\[(info|trace|debug|error|warning)\])\s(\[(.*?)\])?/;

export function parseLogEntryAt(model: ITextModel, lineNumber: number): ILogEntry | null {
	const lineContent = model.getLineContent(lineNumber);
	logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): lineContent → ${lineContent}`);
	const match = LOG_ENTRY_REGEX.exec(lineContent);
	if (match) {
		logger.debug(`>>> Entering parseLogEntryAt(model=${model},lineNumber=${lineNumber})`);
		const timestamp = new Date(match[1]).getTime();
		const timestampRange = new Range(lineNumber, 1, lineNumber, match[1].length);
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): timestamp → ${timestamp}`);
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): timestampRange → ${timestampRange}`);
		const logLevel = parseLogLevel(match[3]);
		const logLevelRange = new Range(lineNumber, timestampRange.endColumn + 1, lineNumber, timestampRange.endColumn + 1 + match[2].length);
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): logLevel → ${logLevel}`);
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): logLevelRange → ${logLevelRange}`);
		const category = match[5];
		const startLine = lineNumber;
		let endLine = lineNumber;

		const lineCount = model.getLineCount();
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): lineCount → ${lineCount}`);
		while (endLine < lineCount) {
			const nextLineContent = model.getLineContent(endLine + 1);
			logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): nextLineContent → ${nextLineContent}`);
			const isLastLine = endLine + 1 === lineCount && nextLineContent === ''; // Last line will be always empty
			logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): isLastLine → ${isLastLine}`);
			if (LOG_ENTRY_REGEX.test(nextLineContent) || isLastLine) {
				break;
			}
			endLine++;
		}
		const range = new Range(startLine, 1, endLine, model.getLineMaxColumn(endLine));
		logger.debug(`parseLogEntryAt(model=${model},lineNumber=${lineNumber}): range → ${range}`);
		return { range, timestamp, timestampRange, logLevel, logLevelRange, category };
	}
	return null;
}

function* logEntryIterator<T>(model: ITextModel, process: (logEntry: ILogEntry) => T): IterableIterator<T> {
	for (let lineNumber = 1; lineNumber <= model.getLineCount(); lineNumber++) {
		const logEntry = parseLogEntryAt(model, lineNumber);
		if (logEntry) {
			yield process(logEntry);
			lineNumber = logEntry.range.endLineNumber;
		}
	}
	logger.debug(`>>> Entering process(model=${model},logEntry=${logEntry},name=${name})`);
	logger.debug(`<<< Exiting process(model=${model},logEntry=${logEntry},name=${name})`);
}

function changeStartLineNumber(logEntry: ILogEntry, lineNumber: number): ILogEntry {
	logger.debug(`>>> Entering changeStartLineNumber(logEntry=${logEntry},lineNumber=${lineNumber})`);
	logger.debug(`<<< Exiting changeStartLineNumber(logEntry=${logEntry},lineNumber=${lineNumber})`);
	return {
		...logEntry,
		range: new Range(lineNumber, logEntry.range.startColumn, lineNumber + logEntry.range.endLineNumber - logEntry.range.startLineNumber, logEntry.range.endColumn),
		timestampRange: new Range(lineNumber, logEntry.timestampRange.startColumn, lineNumber, logEntry.timestampRange.endColumn),
		logLevelRange: new Range(lineNumber, logEntry.logLevelRange.startColumn, lineNumber, logEntry.logLevelRange.endColumn),
	};
}

function parseLogLevel(level: string): LogLevel {
	switch (level.toLowerCase()) {
		case 'trace':
			return LogLevel.Trace;
		case 'debug':
			return LogLevel.Debug;
		case 'info':
			return LogLevel.Info;
		case 'warning':
			return LogLevel.Warning;
		case 'error':
			return LogLevel.Error;
		logger.debug(`<<< Exiting parseLogLevel(level=${level})`);
		default:
			throw new Error(`Unknown log level: ${level}`);
	}
}

export interface IOutputChannelModel extends IDisposable {
	readonly onDispose: Event<void>;
	readonly source: IOutputContentSource | ReadonlyArray<IOutputContentSource>;
	getLogEntries(): ReadonlyArray<ILogEntry>;
	append(output: string): void;
	update(mode: OutputChannelUpdateMode, till: number | undefined, immediate: boolean): void;
	updateChannelSources(sources: ReadonlyArray<IOutputContentSource>): void;
	loadModel(): Promise<ITextModel>;
	clear(): void;
	replace(value: string): void;
}

interface IContentProvider {
	readonly onDidAppend: Event<void>;
	readonly onDidReset: Event<void>;
	reset(): void;
	watch(): void;
	unwatch(): void;
	getContent(): Promise<{ readonly content: string; readonly consume: () => void }>;
	getLogEntries(): ReadonlyArray<ILogEntry>;
}

class FileContentProvider extends Disposable implements IContentProvider {

	private readonly _onDidAppend = this._register(new Emitter<void>());
	get onDidAppend() { return this._onDidAppend.event; }

	private readonly _onDidReset = this._register(new Emitter<void>());
	get onDidReset() { return this._onDidReset.event; }

	private watching: boolean = false;
	private syncDelayer: ThrottledDelayer<void>;
	private etag: string | undefined = '';

	private logEntries: ILogEntry[] = [];
	private startOffset: number = 0;
	private endOffset: number = 0;

	readonly resource: URI;
	readonly name: string;

	constructor(
		{ name, resource }: IOutputContentSource,
		@IFileService private readonly fileService: IFileService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		logger.debug(`>>> Entering constructor(fileService=${fileService},instantiationService=${instantiationService},logService=${logService})`);

		this.name = name ?? '';
		this.resource = resource;
		this.syncDelayer = new ThrottledDelayer<void>(500);
		logger.debug(`constructor(fileService=${fileService},instantiationService=${instantiationService},logService=${logService}): this.name → ${this.name}`);
		logger.debug(`constructor(fileService=${fileService},instantiationService=${instantiationService},logService=${logService}): this.resource → ${this.resource}`);
		this._register(toDisposable(() => this.unwatch()));
	}

	reset(offset?: number): void {
		logger.debug(`>>> Entering reset(offset=${offset})`);
		this.endOffset = this.startOffset = offset ?? this.startOffset;
		this.logEntries = [];
		logger.debug(`reset(offset=${offset}): this.endOffset → ${this.endOffset}`);
		logger.debug('>>> Entering reset()');
		logger.debug(`reset(): this.logEntries → ${this.logEntries}`);
	}

	resetToEnd(): void {
		logger.debug('>>> Entering resetToEnd()');
		this.startOffset = this.endOffset;
		this.logEntries = [];
		logger.debug(`resetToEnd(): this.logEntries → ${this.logEntries}`);
	}

	watch(): void {
		if (!this.watching) {
			logger.debug('>>> Entering watch()');
			this.logService.trace('Started polling', this.resource.toString());
			this.poll();
			this.watching = true;
			logger.debug(`watch(): this.watching → ${this.watching}`);
		}
	}

	unwatch(): void {
		if (this.watching) {
			logger.debug('>>> Entering unwatch()');
			this.syncDelayer.cancel();
			this.watching = false;
			this.logService.trace('Stopped polling', this.resource.toString());
			logger.debug('<<< Exiting unwatch()');
			logger.debug(`unwatch(): this.watching → ${this.watching}`);
		}
	}

	private poll(): void {
		const loop = () => this.doWatch().then(() => this.poll());
		this.syncDelayer.trigger(loop).catch(error => {
			logger.debug('>>> Entering poll()');
			if (!isCancellationError(error)) {
				logger.error('Exception in poll()');
				logger.debug('<<< Exiting poll()');
				throw error;
			}
		});
	}

	private async doWatch(): Promise<void> {
		try {
			if (!this.fileService.hasProvider(this.resource)) {
				logger.debug('>>> Entering doWatch()');
				logger.error('Exception in doWatch():', (error as Error).message, error);
				logger.debug('<<< Exiting doWatch()');
				return;
			}
			const stat = await this.fileService.stat(this.resource);
			logger.debug(`doWatch(): stat → ${stat}`);
			if (stat.etag !== this.etag) {
				this.etag = stat.etag;
				if (isNumber(stat.size) && this.endOffset > stat.size) {
					logger.debug(`doWatch(): this.etag → ${this.etag}`);
					this.reset(0);
					this._onDidReset.fire();
				} else {
					this._onDidAppend.fire();
				}
			}
		} catch (error) {
			if (toFileOperationResult(error) !== FileOperationResult.FILE_NOT_FOUND) {
				throw error;
			}
		}
	}

	getLogEntries(): ReadonlyArray<ILogEntry> {
		logger.debug('>>> Entering getLogEntries()');
		logger.debug('<<< Exiting getLogEntries()');
		return this.logEntries;
	}

	async getContent(donotConsumeLogEntries?: boolean): Promise<{ readonly name: string; readonly content: string; readonly consume: () => void }> {
		try {
			if (!this.fileService.hasProvider(this.resource)) {
				return {
					name: this.name,
					content: '',
					consume: () => { /* No Op */ }
				};
			}
			const fileContent = await this.fileService.readFile(this.resource, { position: this.endOffset });
			logger.debug(`getContent(donotConsumeLogEntries=${donotConsumeLogEntries}): fileContent → ${fileContent}`);
			const content = fileContent.value.toString();
			const logEntries = donotConsumeLogEntries ? [] : this.parseLogEntries(content, this.logEntries[this.logEntries.length - 1]);
			let consumed = false;
			return {
				name: this.name,
				content,
				consume: () => {
					if (!consumed) {
						consumed = true;
						this.endOffset += fileContent.value.byteLength;
						this.etag = fileContent.etag;
						this.logEntries.push(...logEntries);
						logger.debug(`getContent(donotConsumeLogEntries=${donotConsumeLogEntries}): this.etag → ${this.etag}`);
					}
				}
			};
		} catch (error) {
			logger.error(`Exception in getContent(donotConsumeLogEntries=${donotConsumeLogEntries}): ${(error as Error).message}`, error);
			if (toFileOperationResult(error) !== FileOperationResult.FILE_NOT_FOUND) {
				throw error;
			}
			return {
				name: this.name,
				content: '',
				consume: () => { /* No Op */ }
			};
		}
	}

	private parseLogEntries(content: string, lastLogEntry: ILogEntry | undefined): ILogEntry[] {
		const model = this.instantiationService.createInstance(TextModel, content, LOG_MIME, TextModel.DEFAULT_CREATION_OPTIONS, null);
		logger.debug(`parseLogEntries(content=${content},lastLogEntry=${lastLogEntry}): model → ${model}`);
		try {
			if (!parseLogEntryAt(model, 1)) {
				logger.debug(`>>> Entering parseLogEntries(content=${content},lastLogEntry=${lastLogEntry})`);
				logger.debug(`<<< Exiting parseLogEntries(content=${content},lastLogEntry=${lastLogEntry})`);
				return [];
			}
			const logEntries: ILogEntry[] = [];
			let logEntryStartLineNumber = lastLogEntry ? lastLogEntry.range.endLineNumber + 1 : 1;
			logger.debug(`parseLogEntries(content=${content},lastLogEntry=${lastLogEntry}): logEntryStartLineNumber → ${logEntryStartLineNumber}`);
			for (const entry of logEntryIterator(model, (e) => changeStartLineNumber(e, logEntryStartLineNumber))) {
				logEntries.push(entry);
				logEntryStartLineNumber = entry.range.endLineNumber + 1;
			}
			return logEntries;
		} finally {
			model.dispose();
		}
	}
}

class MultiFileContentProvider extends Disposable implements IContentProvider {

	private readonly _onDidAppend = this._register(new Emitter<void>());
	readonly onDidAppend = this._onDidAppend.event;
	readonly onDidReset = Event.None;

	private logEntries: ILogEntry[] = [];
	private readonly fileContentProviderItems: [FileContentProvider, DisposableStore][] = [];

	private watching: boolean = false;

	constructor(
		filesInfos: IOutputContentSource[],
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		logger.debug(`>>> Entering constructor(filesInfos=${filesInfos},instantiationService=${instantiationService},fileService=${fileService},logService=${logService})`);
		for (const file of filesInfos) {
			this.fileContentProviderItems.push(this.createFileContentProvider(file));
		}
		this._register(toDisposable(() => {
			for (const [, disposables] of this.fileContentProviderItems) {
				disposables.dispose();
				logger.debug(`<<< Exiting constructor(filesInfos=${filesInfos},instantiationService=${instantiationService},fileService=${fileService},logService=${logService})`);
			}
		}));
	}

	private createFileContentProvider(file: IOutputContentSource): [FileContentProvider, DisposableStore] {
		logger.debug(`>>> Entering createFileContentProvider(file=${file})`);
		const disposables = new DisposableStore();
		logger.debug(`createFileContentProvider(file=${file}): disposables → ${disposables}`);
		const fileOutput = disposables.add(new FileContentProvider(file, this.fileService, this.instantiationService, this.logService));
		logger.debug(`createFileContentProvider(file=${file}): fileOutput → ${fileOutput}`);
		disposables.add(fileOutput.onDidAppend(() => this._onDidAppend.fire()));
		logger.debug(`<<< Exiting createFileContentProvider(file=${file})`);
		return [fileOutput, disposables];
	}

	watch(): void {
		if (!this.watching) {
			this.watching = true;
			for (const [output] of this.fileContentProviderItems) {
				output.watch();
			}
		}
	}

	unwatch(): void {
		if (this.watching) {
			this.watching = false;
			for (const [output] of this.fileContentProviderItems) {
				output.unwatch();
			}
		}
	}

	updateFiles(files: IOutputContentSource[]): void {
		const wasWatching = this.watching;
		if (wasWatching) {
			logger.debug(`>>> Entering updateFiles(files=${files})`);
			logger.debug(`<<< Exiting updateFiles(files=${files})`);
			this.unwatch();
		}

		const result = sortedDiff(this.fileContentProviderItems.map(([output]) => output), files, (a, b) => resources.extUri.compare(a.resource, b.resource));
		logger.debug(`updateFiles(files=${files}): result → ${result}`);
		for (const { start, deleteCount, toInsert } of result) {
			const outputs = toInsert.map(file => this.createFileContentProvider(file));
			logger.debug(`updateFiles(files=${files}): outputs → ${outputs}`);
			const outputsToRemove = this.fileContentProviderItems.splice(start, deleteCount, ...outputs);
			logger.debug(`updateFiles(files=${files}): outputsToRemove → ${outputsToRemove}`);
			for (const [, disposables] of outputsToRemove) {
				disposables.dispose();
			}
		}

		if (wasWatching) {
			this.watch();
		}
	}

	reset(): void {
		for (const [output] of this.fileContentProviderItems) {
			output.reset();
		}
		this.logEntries = [];
	}

	resetToEnd(): void {
		for (const [output] of this.fileContentProviderItems) {
			output.resetToEnd();
		}
		this.logEntries = [];
	}

	getLogEntries(): ReadonlyArray<ILogEntry> {
		return this.logEntries;
	}

	async getContent(): Promise<{ readonly content: string; readonly consume: () => void }> {
		const outputs = await Promise.all(this.fileContentProviderItems.map(([output]) => output.getContent(true)));
		const { content, logEntries } = this.combineLogEntries(outputs, this.logEntries[this.logEntries.length - 1]);
		let consumed = false;
		return {
			content,
			consume: () => {
				if (!consumed) {
					consumed = true;
					outputs.forEach(({ consume }) => consume());
					this.logEntries.push(...logEntries);
				}
			}
		};
	}

	private combineLogEntries(outputs: { content: string; name: string }[], lastEntry: ILogEntry | undefined): { logEntries: ILogEntry[]; content: string } {

		outputs = outputs.filter(output => !!output.content);

		logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): outputs → ${outputs}`);
		if (outputs.length === 0) {
			logger.debug(`>>> Entering combineLogEntries(outputs=${outputs},lastEntry=${lastEntry})`);
			logger.debug(`<<< Exiting combineLogEntries(outputs=${outputs},lastEntry=${lastEntry})`);
			return { logEntries: [], content: '' };
		}

		const logEntries: ILogEntry[] = [];
		const contents: string[] = [];
		const process = (model: ITextModel, logEntry: ILogEntry, name: string): [ILogEntry, string] => {
			logger.debug(`>>> Entering process(model=${model},logEntry=${logEntry},name=${name})`);
			const lineContent = model.getValueInRange(logEntry.range);
			const content = name ? `${lineContent.substring(0, logEntry.logLevelRange.endColumn)} [${name}]${lineContent.substring(logEntry.logLevelRange.endColumn)}` : lineContent;
			logger.debug(`<<< Exiting process(model=${model},logEntry=${logEntry},name=${name})`);
			return [{
				...logEntry,
				category: name,
				range: new Range(logEntry.range.startLineNumber, logEntry.logLevelRange.startColumn, logEntry.range.endLineNumber, name ? logEntry.range.endColumn + name.length + 3 : logEntry.range.endColumn),
			}, content];
		};

		const model = this.instantiationService.createInstance(TextModel, outputs[0].content, LOG_MIME, TextModel.DEFAULT_CREATION_OPTIONS, null);
		try {
			for (const [logEntry, content] of logEntryIterator(model, (e) => process(model, e, outputs[0].name))) {
				logEntries.push(logEntry);
				contents.push(content);
			}
		} finally {
			model.dispose();
		}

		for (let index = 1; index < outputs.length; index++) {
			const { content, name } = outputs[index];
			const model = this.instantiationService.createInstance(TextModel, content, LOG_MIME, TextModel.DEFAULT_CREATION_OPTIONS, null);
			logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): model → ${model}`);
			try {
				const iterator = logEntryIterator(model, (e) => process(model, e, name));
				logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): iterator → ${iterator}`);
				let next = iterator.next();
				logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): next → ${next}`);
				while (!next.done) {
					const [logEntry, content] = next.value;
					const logEntriesToAdd = [logEntry];
					const contentsToAdd = [content];

					let insertionIndex;

					// If the timestamp is greater than or equal to the last timestamp,
					// we can just append all the entries at the end
					if (logEntry.timestamp >= logEntries[logEntries.length - 1].timestamp) {
						insertionIndex = logEntries.length;
						for (next = iterator.next(); !next.done; next = iterator.next()) {
							logEntriesToAdd.push(next.value[0]);
							contentsToAdd.push(next.value[1]);
						}
					}
					else {
						if (logEntry.timestamp <= logEntries[0].timestamp) {
							// If the timestamp is less than or equal to the first timestamp
							// then insert at the beginning
							insertionIndex = 0;
						} else {
							// Otherwise, find the insertion index
							const idx = binarySearch(logEntries, logEntry, (a, b) => a.timestamp - b.timestamp);
							logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): idx → ${idx}`);
							insertionIndex = idx < 0 ? ~idx : idx;
						}

						logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): insertionIndex → ${insertionIndex}`);
						// Collect all entries that have a timestamp less than or equal to the timestamp at the insertion index
						for (next = iterator.next(); !next.done && next.value[0].timestamp <= logEntries[insertionIndex].timestamp; next = iterator.next()) {
							logEntriesToAdd.push(next.value[0]);
							contentsToAdd.push(next.value[1]);
						}
					}

					contents.splice(insertionIndex, 0, ...contentsToAdd);
					logEntries.splice(insertionIndex, 0, ...logEntriesToAdd);
				}
			} finally {
				model.dispose();
			}
		}

		let content = '';
		logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): content → ${content}`);
		const updatedLogEntries: ILogEntry[] = [];
		let logEntryStartLineNumber = lastEntry ? lastEntry.range.endLineNumber + 1 : 1;
		for (let i = 0; i < logEntries.length; i++) {
			content += contents[i] + '\n';
			const updatedLogEntry = changeStartLineNumber(logEntries[i], logEntryStartLineNumber);
			logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): updatedLogEntry → ${updatedLogEntry}`);
			updatedLogEntries.push(updatedLogEntry);
			logEntryStartLineNumber = updatedLogEntry.range.endLineNumber + 1;
		}

		logger.debug(`combineLogEntries(outputs=${outputs},lastEntry=${lastEntry}): logEntryStartLineNumber → ${logEntryStartLineNumber}`);
		return { logEntries: updatedLogEntries, content };
	}

}

export abstract class AbstractFileOutputChannelModel extends Disposable implements IOutputChannelModel {

	private readonly _onDispose = this._register(new Emitter<void>());
	readonly onDispose: Event<void> = this._onDispose.event;

	protected loadModelPromise: Promise<ITextModel> | null = null;

	private readonly modelDisposable = this._register(new MutableDisposable<DisposableStore>());
	protected model: ITextModel | null = null;
	private modelUpdateInProgress: boolean = false;
	private readonly modelUpdateCancellationSource = this._register(new MutableDisposable<CancellationTokenSource>());
	private readonly appendThrottler = this._register(new ThrottledDelayer(300));
	private replacePromise: Promise<void> | undefined;

	abstract readonly source: IOutputContentSource | ReadonlyArray<IOutputContentSource>;

	constructor(
		private readonly modelUri: URI,
		private readonly language: ILanguageSelection,
		private readonly outputContentProvider: IContentProvider,
		@IModelService protected readonly modelService: IModelService,
		@IEditorWorkerService private readonly editorWorkerService: IEditorWorkerService,
	) {
		super();
		logger.debug(`>>> Entering constructor(modelUri=${modelUri},language=${language},outputContentProvider=${outputContentProvider},modelService=${modelService},editorWorkerService=${editorWorkerService})`);
	}

	async loadModel(): Promise<ITextModel> {
		this.loadModelPromise = Promises.withAsyncBody<ITextModel>(async (c, e) => {
			logger.debug('>>> Entering loadModel()');
			try {
				this.modelDisposable.value = new DisposableStore();
				this.model = this.modelService.createModel('', this.language, this.modelUri);
				const { content, consume } = await this.outputContentProvider.getContent();
				consume();
				this.doAppendContent(this.model, content);
				this.modelDisposable.value.add(this.outputContentProvider.onDidReset(() => this.onDidContentChange(true, true)));
				this.modelDisposable.value.add(this.outputContentProvider.onDidAppend(() => this.onDidContentChange(false, false)));
				this.outputContentProvider.watch();
				this.modelDisposable.value.add(toDisposable(() => this.outputContentProvider.unwatch()));
				this.modelDisposable.value.add(this.model.onWillDispose(() => {
					this.outputContentProvider.reset();
					this.modelDisposable.value = undefined;
					this.cancelModelUpdate();
					this.model = null;
				}));
				c(this.model);
				logger.debug(`loadModel(): this.model → ${this.model}`);
			} catch (error) {
				logger.error('Exception in loadModel():', (error as Error).message, error);
				e(error);
			logger.debug('<<< Exiting loadModel()');
			}
		});
		return this.loadModelPromise;
	}

	getLogEntries(): readonly ILogEntry[] {
		return this.outputContentProvider.getLogEntries();
	}

	private onDidContentChange(reset: boolean, appendImmediately: boolean): void {
		if (reset && !this.modelUpdateInProgress) {
			logger.debug(`>>> Entering onDidContentChange(reset=${reset},appendImmediately=${appendImmediately})`);
			logger.debug(`<<< Exiting onDidContentChange(reset=${reset},appendImmediately=${appendImmediately})`);
			this.doUpdate(OutputChannelUpdateMode.Clear, true);
		}
		this.doUpdate(OutputChannelUpdateMode.Append, appendImmediately);
	}

	protected doUpdate(mode: OutputChannelUpdateMode, immediate: boolean): void {
		if (mode === OutputChannelUpdateMode.Clear || mode === OutputChannelUpdateMode.Replace) {
			logger.debug(`>>> Entering doUpdate(mode=${mode},immediate=${immediate})`);
			logger.debug(`<<< Exiting doUpdate(mode=${mode},immediate=${immediate})`);
			this.cancelModelUpdate();
		}
		if (!this.model) {
			return;
		}

		this.modelUpdateInProgress = true;
		if (!this.modelUpdateCancellationSource.value) {
			logger.debug(`doUpdate(mode=${mode},immediate=${immediate}): this.modelUpdateInProgress → ${this.modelUpdateInProgress}`);
			this.modelUpdateCancellationSource.value = new CancellationTokenSource();
		}
		const token = this.modelUpdateCancellationSource.value.token;

		if (mode === OutputChannelUpdateMode.Clear) {
			this.clearContent(this.model);
		}

		else if (mode === OutputChannelUpdateMode.Replace) {
			this.replacePromise = this.replaceContent(this.model, token).finally(() => this.replacePromise = undefined);
		}

		else {
			this.appendContent(this.model, immediate, token);
		}
	}

	private clearContent(model: ITextModel): void {
		logger.debug(`>>> Entering clearContent(model=${model})`);
		model.applyEdits([EditOperation.delete(model.getFullModelRange())]);
		this.modelUpdateInProgress = false;
		logger.debug(`clearContent(model=${model}): this.modelUpdateInProgress → ${this.modelUpdateInProgress}`);
	}

	private appendContent(model: ITextModel, immediate: boolean, token: CancellationToken): void {
		this.appendThrottler.trigger(async () => {
			/* Abort if operation is cancelled */
			if (token.isCancellationRequested) {
				return;
			}

			/* Wait for replace to finish */
			if (this.replacePromise) {
				try { await this.replacePromise; } catch (e) { /* Ignore */ }
				/* Abort if operation is cancelled */
				if (token.isCancellationRequested) {
					return;
				}
			}

			/* Get content to append */
			const { content, consume } = await this.outputContentProvider.getContent();
			/* Abort if operation is cancelled */
			if (token.isCancellationRequested) {
				return;
			}

			/* Appned Content */
			consume();
			this.doAppendContent(model, content);
			this.modelUpdateInProgress = false;
		}, immediate ? 0 : undefined).catch(error => {
			if (!isCancellationError(error)) {
				logger.debug(`<<< Exiting appendContent(model=${model},immediate=${immediate},token=<redacted>)`);
				throw error;
			}
		});
	}

	private doAppendContent(model: ITextModel, content: string): void {
		logger.debug(`>>> Entering doAppendContent(model=${model},content=${content})`);
		const lastLine = model.getLineCount();
		logger.debug(`doAppendContent(model=${model},content=${content}): lastLine → ${lastLine}`);
		const lastLineMaxColumn = model.getLineMaxColumn(lastLine);
		logger.debug(`doAppendContent(model=${model},content=${content}): lastLineMaxColumn → ${lastLineMaxColumn}`);
		model.applyEdits([EditOperation.insert(new Position(lastLine, lastLineMaxColumn), content)]);
		logger.debug(`<<< Exiting doAppendContent(model=${model},content=${content})`);
	}

	private async replaceContent(model: ITextModel, token: CancellationToken): Promise<void> {
		/* Get content to replace */
		const { content, consume } = await this.outputContentProvider.getContent();
		/* Abort if operation is cancelled */
		if (token.isCancellationRequested) {
			return;
		}

		/* Compute Edits */
		const edits = await this.getReplaceEdits(model, content.toString());
		/* Abort if operation is cancelled */
		if (token.isCancellationRequested) {
			return;
		}

		consume();
		if (edits.length) {
			/* Apply Edits */
			model.applyEdits(edits);
		}
		this.modelUpdateInProgress = false;
	}

	private async getReplaceEdits(model: ITextModel, contentToReplace: string): Promise<ISingleEditOperation[]> {
		if (!contentToReplace) {
			logger.debug(`>>> Entering getReplaceEdits(model=${model},contentToReplace=${contentToReplace})`);
			logger.debug(`<<< Exiting getReplaceEdits(model=${model},contentToReplace=${contentToReplace})`);
			return [EditOperation.delete(model.getFullModelRange())];
		}
		if (contentToReplace !== model.getValue()) {
			const edits = await this.editorWorkerService.computeMoreMinimalEdits(model.uri, [{ text: contentToReplace.toString(), range: model.getFullModelRange() }]);
			logger.debug(`getReplaceEdits(model=${model},contentToReplace=${contentToReplace}): edits → ${edits}`);
			if (edits?.length) {
				return edits.map(edit => EditOperation.replace(Range.lift(edit.range), edit.text));
			}
		}
		return [];
	}

	protected cancelModelUpdate(): void {
		logger.debug('>>> Entering cancelModelUpdate()');
		this.modelUpdateCancellationSource.value?.cancel();
		this.modelUpdateCancellationSource.value = undefined;
		this.appendThrottler.cancel();
		this.replacePromise = undefined;
		this.modelUpdateInProgress = false;
		logger.debug(`cancelModelUpdate(): this.modelUpdateInProgress → ${this.modelUpdateInProgress}`);
	}

	protected isVisible(): boolean {
		logger.debug('>>> Entering isVisible()');
		logger.debug('<<< Exiting isVisible()');
		return !!this.model;
	}

	override dispose(): void {
		logger.debug('>>> Entering dispose()');
		this._onDispose.fire();
		super.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	append(message: string): void { throw new Error('Not supported'); }
	replace(message: string): void { throw new Error('Not supported'); }

	abstract clear(): void;
	abstract update(mode: OutputChannelUpdateMode, till: number | undefined, immediate: boolean): void;
	abstract updateChannelSources(files: IOutputContentSource[]): void;
}

export class FileOutputChannelModel extends AbstractFileOutputChannelModel implements IOutputChannelModel {

	private readonly fileOutput: FileContentProvider;

	constructor(
		modelUri: URI,
		language: ILanguageSelection,
		readonly source: IOutputContentSource,
		@IFileService fileService: IFileService,
		@IModelService modelService: IModelService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILogService logService: ILogService,
		@IEditorWorkerService editorWorkerService: IEditorWorkerService,
	) {
		logger.debug(`>>> Entering constructor(modelUri=${modelUri},language=${language},source=${source},fileService=${fileService},modelService=${modelService},instantiationService=${instantiationService},logService=${logService},editorWorkerService=${editorWorkerService})`);
		const fileOutput = new FileContentProvider(source, fileService, instantiationService, logService);
		super(modelUri, language, fileOutput, modelService, editorWorkerService);
		this.fileOutput = this._register(fileOutput);
		logger.debug(`<<< Exiting constructor(modelUri=${modelUri},language=${language},source=${source},fileService=${fileService},modelService=${modelService},instantiationService=${instantiationService},logService=${logService},editorWorkerService=${editorWorkerService})`);
	}

	override clear(): void {
		logger.debug('>>> Entering clear()');
		this.update(OutputChannelUpdateMode.Clear, undefined, true);
		logger.debug('<<< Exiting clear()');
	}

	override update(mode: OutputChannelUpdateMode, till: number | undefined, immediate: boolean): void {
		const loadModelPromise = this.loadModelPromise ? this.loadModelPromise : Promise.resolve();
		logger.debug(`update(mode=${mode},till=${till},immediate=${immediate}): loadModelPromise → ${loadModelPromise}`);
		loadModelPromise.then(() => {
			logger.debug(`>>> Entering update(mode=${mode},till=${till},immediate=${immediate})`);
			if (mode === OutputChannelUpdateMode.Clear || mode === OutputChannelUpdateMode.Replace) {
				logger.debug(`<<< Exiting update(mode=${mode},till=${till},immediate=${immediate})`);
				if (isNumber(till)) {
					this.fileOutput.reset(till);
				} else {
					this.fileOutput.resetToEnd();
				}
			}
			this.doUpdate(mode, immediate);
		});
	}

	override updateChannelSources(files: IOutputContentSource[]): void { throw new Error('Not supported'); }
}

export class MultiFileOutputChannelModel extends AbstractFileOutputChannelModel implements IOutputChannelModel {

	private readonly multifileOutput: MultiFileContentProvider;

	constructor(
		modelUri: URI,
		language: ILanguageSelection,
		readonly source: IOutputContentSource[],
		@IFileService fileService: IFileService,
		@IModelService modelService: IModelService,
		@ILogService logService: ILogService,
		@IEditorWorkerService editorWorkerService: IEditorWorkerService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		logger.debug(`>>> Entering constructor(modelUri=${modelUri},language=${language},source=${source},fileService=${fileService},modelService=${modelService},logService=${logService},editorWorkerService=${editorWorkerService},instantiationService=${instantiationService})`);
		const multifileOutput = new MultiFileContentProvider(source, instantiationService, fileService, logService);
		super(modelUri, language, multifileOutput, modelService, editorWorkerService);
		this.multifileOutput = this._register(multifileOutput);
		logger.debug(`<<< Exiting constructor(modelUri=${modelUri},language=${language},source=${source},fileService=${fileService},modelService=${modelService},logService=${logService},editorWorkerService=${editorWorkerService},instantiationService=${instantiationService})`);
	}

	override updateChannelSources(files: IOutputContentSource[]): void {
		this.multifileOutput.unwatch();
		this.multifileOutput.updateFiles(files);
		this.multifileOutput.reset();
		this.doUpdate(OutputChannelUpdateMode.Replace, true);
		if (this.isVisible()) {
			logger.debug(`>>> Entering updateChannelSources(files=${files})`);
			this.multifileOutput.watch();
			logger.debug(`<<< Exiting updateChannelSources(files=${files})`);
		}
	}

	override clear(): void {
		const loadModelPromise = this.loadModelPromise ? this.loadModelPromise : Promise.resolve();
		logger.debug(`clear(): loadModelPromise → ${loadModelPromise}`);
		loadModelPromise.then(() => {
			this.multifileOutput.resetToEnd();
			this.doUpdate(OutputChannelUpdateMode.Clear, true);
		});
	}

	override update(mode: OutputChannelUpdateMode, till: number | undefined, immediate: boolean): void { throw new Error('Not supported'); }
}

class OutputChannelBackedByFile extends FileOutputChannelModel implements IOutputChannelModel {

	private logger: ILogger;
	private _offset: number;

	constructor(
		id: string,
		modelUri: URI,
		language: ILanguageSelection,
		file: URI,
		@IFileService fileService: IFileService,
		@IModelService modelService: IModelService,
		@ILoggerService loggerService: ILoggerService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILogService logService: ILogService,
		@IEditorWorkerService editorWorkerService: IEditorWorkerService
	) {
		super(modelUri, language, { resource: file, name: '' }, fileService, modelService, instantiationService, logService, editorWorkerService);

		// Donot rotate to check for the file reset
		this.logger = loggerService.createLogger(file, { logLevel: 'always', donotRotate: true, donotUseFormatters: true, hidden: true });
		this._offset = 0;
	}

	override append(message: string): void {
		logger.debug(`>>> Entering append(message=${message})`);
		this.write(message);
		this.update(OutputChannelUpdateMode.Append, undefined, this.isVisible());
		logger.debug(`<<< Exiting append(message=${message})`);
		logger.debug(`>>> Entering append(output=${output})`);
		logger.debug(`<<< Exiting append(output=${output})`);
	}

	override replace(message: string): void {
		logger.debug(`>>> Entering replace(message=${message})`);
		const till = this._offset;
		this.write(message);
		this.update(OutputChannelUpdateMode.Replace, till, true);
		logger.debug(`<<< Exiting replace(message=${message})`);
		logger.debug(`>>> Entering replace(value=${value})`);
		logger.debug(`<<< Exiting replace(value=${value})`);
	}

	private write(content: string): void {
		this._offset += VSBuffer.fromString(content).byteLength;
		this.logger.info(content);
		if (this.isVisible()) {
			logger.debug(`>>> Entering write(content=${content})`);
			this.logger.flush();
			logger.debug(`<<< Exiting write(content=${content})`);
		}
	}

}

export class DelegatedOutputChannelModel extends Disposable implements IOutputChannelModel {

	private readonly _onDispose: Emitter<void> = this._register(new Emitter<void>());
	readonly onDispose: Event<void> = this._onDispose.event;

	private readonly outputChannelModel: Promise<IOutputChannelModel>;
	readonly source: IOutputContentSource;

	constructor(
		id: string,
		modelUri: URI,
		language: ILanguageSelection,
		outputDir: URI,
		outputDirCreationPromise: Promise<void>,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IFileService private readonly fileService: IFileService,
	) {
		super();
		logger.debug(`>>> Entering constructor(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirCreationPromise=${outputDirCreationPromise},instantiationService=${instantiationService},fileService=${fileService})`);
		this.outputChannelModel = this.createOutputChannelModel(id, modelUri, language, outputDir, outputDirCreationPromise);
		const resource = resources.joinPath(outputDir, `${id.replace(/[\\/:\*\?"<>\|]/g, '')}.log`);
		this.source = { resource };
		logger.debug(`constructor(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirCreationPromise=${outputDirCreationPromise},instantiationService=${instantiationService},fileService=${fileService}): resource → ${resource}`);
	}

	private async createOutputChannelModel(id: string, modelUri: URI, language: ILanguageSelection, outputDir: URI, outputDirPromise: Promise<void>): Promise<IOutputChannelModel> {
		logger.debug(`>>> Entering createOutputChannelModel(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirPromise=${outputDirPromise})`);
		await outputDirPromise;
		const file = resources.joinPath(outputDir, `${id.replace(/[\\/:\*\?"<>\|]/g, '')}.log`);
		logger.debug(`createOutputChannelModel(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirPromise=${outputDirPromise}): file → ${file}`);
		await this.fileService.createFile(file);
		const outputChannelModel = this._register(this.instantiationService.createInstance(OutputChannelBackedByFile, id, modelUri, language, file));
		logger.debug(`createOutputChannelModel(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirPromise=${outputDirPromise}): outputChannelModel → ${outputChannelModel}`);
		this._register(outputChannelModel.onDispose(() => this._onDispose.fire()));
		logger.debug(`<<< Exiting createOutputChannelModel(id=${id},modelUri=${modelUri},language=${language},outputDir=${outputDir},outputDirPromise=${outputDirPromise})`);
		return outputChannelModel;
	}

	getLogEntries(): readonly ILogEntry[] {
		return [];
	}

	append(output: string): void {
		this.outputChannelModel.then(outputChannelModel => outputChannelModel.append(output));
	}

	update(mode: OutputChannelUpdateMode, till: number | undefined, immediate: boolean): void {
		this.outputChannelModel.then(outputChannelModel => outputChannelModel.update(mode, till, immediate));
	}

	loadModel(): Promise<ITextModel> {
		return this.outputChannelModel.then(outputChannelModel => outputChannelModel.loadModel());
	}

	clear(): void {
		this.outputChannelModel.then(outputChannelModel => outputChannelModel.clear());
	}

	replace(value: string): void {
		this.outputChannelModel.then(outputChannelModel => outputChannelModel.replace(value));
	}

	updateChannelSources(files: IOutputContentSource[]): void {
		this.outputChannelModel.then(outputChannelModel => outputChannelModel.updateChannelSources(files));
	}
}
