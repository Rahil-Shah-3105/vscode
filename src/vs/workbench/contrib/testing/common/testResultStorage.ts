consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { bufferToStream, newWriteableBufferStream, VSBuffer, VSBufferReadableStream, VSBufferWriteableStream } from '../../../../base/common/buffer.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { isDefined } from '../../../../base/common/types.js';
import { URI } from '../../../../base/common/uri.js';
import { IEnvironmentService } from '../../../../platform/environment/common/environment.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { StoredValue } from './storedValue.js';
import { HydratedTestResult, ITestResult } from './testResult.js';
import { ISerializedTestResults } from './testTypes.js';

export const RETAIN_MAX_RESULTS = 128;
const RETAIN_MIN_RESULTS = 16;
const RETAIN_MAX_BYTES = 1024 * 128;
const CLEANUP_PROBABILITY = 0.2;

export interface ITestResultStorage {
	_serviceBrand: undefined;

	/**
	 * Retrieves the list of stored test results.
	 */
	read(): Promise<HydratedTestResult[]>;

	/**
	 * Persists the list of test results.
	 */
	persist(results: ReadonlyArray<ITestResult>): Promise<void>;
}

export const ITestResultStorage = createDecorator('ITestResultStorage');

/**
 * Data revision this version of VS Code deals with. Should be bumped whenever
 * a breaking change is made to the stored results, which will cause previous
 * revisions to be discarded.
 */
const currentRevision = 1;

export abstract class BaseTestResultStorage extends Disposable implements ITestResultStorage {
	declare readonly _serviceBrand: undefined;

	protected readonly stored: StoredValue<ReadonlyArray<{ rev: number; id: string; bytes: number }>>;

	constructor(
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IStorageService storageService: IStorageService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(uriIdentityService=${uriIdentityService},storageService=${storageService},logService=${logService})`);
		this.stored = this._register(new StoredValue<ReadonlyArray<{ rev: number; id: string; bytes: number }>>({
			key: 'storedTestResults',
			scope: StorageScope.WORKSPACE,
			target: StorageTarget.MACHINE
		}, storageService));
	}

	/**
	 * @override
	 */
	public async read(): Promise<HydratedTestResult[]> {
		const results = await Promise.all(this.stored.get([]).map(async (rec) => {
			consoleObservableLogger.debug('>>> Entering read()');
			if (rec.rev !== currentRevision) {
				return undefined;
			}

			try {
				const contents = await this.readForResultId(rec.id);
				consoleObservableLogger.debug(`read(): contents → ${contents}`);
				if (!contents) {
					return undefined;
				}

				return { rec, result: new HydratedTestResult(this.uriIdentityService, contents) };
			} catch (e) {
				consoleObservableLogger.error('Exception in read():', (e as Error).message, e);
				this.logService.warn(`Error deserializing stored test result ${rec.id}`, e);
				return undefined;
			consoleObservableLogger.debug('<<< Exiting read()');
			}
		}));

		const defined = results.filter(isDefined);
		if (defined.length !== results.length) {
			this.stored.store(defined.map(({ rec }) => rec));
		}

		consoleObservableLogger.debug(`read(): defined → ${defined}`);
		return defined.map(({ result }) => result);
	}

	/**
	 * @override
	 */
	public getResultOutputWriter(resultId: string) {
		consoleObservableLogger.debug(`>>> Entering getResultOutputWriter(resultId=${resultId})`);
		const stream = newWriteableBufferStream();
		this.storeOutputForResultId(resultId, stream);
		consoleObservableLogger.debug(`getResultOutputWriter(resultId=${resultId}): stream → ${stream}`);
		consoleObservableLogger.debug(`<<< Exiting getResultOutputWriter(resultId=${resultId})`);
		return stream;
	}

	/**
	 * @override
	 */
	public async persist(results: ReadonlyArray<ITestResult>): Promise<void> {
		const toDelete = new Map(this.stored.get([]).map(({ id, bytes }) => [id, bytes]));
		consoleObservableLogger.debug(`persist(results=${results}): toDelete → ${toDelete}`);
		const toStore: { rev: number; id: string; bytes: number }[] = [];
		const todo: Promise<unknown>[] = [];
		let budget = RETAIN_MAX_BYTES;

		// Run until either:
		// 1. We store all results
		// 2. We store the max results
		// 3. We store the min results, and have no more byte budget
		for (
			let i = 0;
			i < results.length && i < RETAIN_MAX_RESULTS && (budget > 0 || toStore.length < RETAIN_MIN_RESULTS);
			i++
		) {
			consoleObservableLogger.debug(`>>> Entering persist(results=${results})`);
			const result = results[i];
			const existingBytes = toDelete.get(result.id);
			consoleObservableLogger.debug(`persist(results=${results}): result → ${result}`);
			consoleObservableLogger.debug(`persist(results=${results}): existingBytes → ${existingBytes}`);
			if (existingBytes !== undefined) {
				toDelete.delete(result.id);
				toStore.push({ id: result.id, rev: currentRevision, bytes: existingBytes });
				budget -= existingBytes;
				continue;
			}

			const obj = result.toJSON();
			consoleObservableLogger.debug(`persist(results=${results}): obj → ${obj}`);
			if (!obj) {
				continue;
			}

			const contents = VSBuffer.fromString(JSON.stringify(obj));
			consoleObservableLogger.debug(`persist(results=${results}): contents → ${contents}`);
			todo.push(this.storeForResultId(result.id, obj));
			toStore.push({ id: result.id, rev: currentRevision, bytes: contents.byteLength });
			consoleObservableLogger.error(`Exception in persist(results=${results}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting persist(results=${results})`);
			budget -= contents.byteLength;
		}

		for (const id of toDelete.keys()) {
			todo.push(this.deleteForResultId(id).catch(() => undefined));
		}

		this.stored.store(toStore);
		await Promise.all(todo);
	}

	/**
	 * Reads serialized results for the test. Is allowed to throw.
	 */
	protected abstract readForResultId(id: string): Promise<ISerializedTestResults | undefined>;

	/**
	 * Reads output as a stream for the test.
	 */
	protected abstract readOutputForResultId(id: string): Promise<VSBufferReadableStream>;

	/**
	 * Reads an output range for the test.
	 */
	protected abstract readOutputRangeForResultId(id: string, offset: number, length: number): Promise<VSBuffer>;

	/**
	 * Deletes serialized results for the test.
	 */
	protected abstract deleteForResultId(id: string): Promise<unknown>;

	/**
	 * Stores test results by ID.
	 */
	protected abstract storeForResultId(id: string, data: ISerializedTestResults): Promise<unknown>;

	/**
	 * Reads serialized results for the test. Is allowed to throw.
	 */
	protected abstract storeOutputForResultId(id: string, input: VSBufferWriteableStream): Promise<void>;
}

export class InMemoryResultStorage extends BaseTestResultStorage {
	public readonly cache = new Map<string, ISerializedTestResults>();

	protected async readForResultId(id: string) {
		consoleObservableLogger.debug(`>>> Entering readForResultId(id=${id})`);
		return Promise.resolve(this.cache.get(id));
	}

	protected storeForResultId(id: string, contents: ISerializedTestResults) {
		consoleObservableLogger.debug(`>>> Entering storeForResultId(id=${id},contents=${contents})`);
		this.cache.set(id, contents);
		return Promise.resolve();
	}

	protected deleteForResultId(id: string) {
		consoleObservableLogger.debug(`>>> Entering deleteForResultId(id=${id})`);
		this.cache.delete(id);
		return Promise.resolve();
	}

	protected readOutputForResultId(id: string): Promise<VSBufferReadableStream> {
		consoleObservableLogger.debug(`>>> Entering readOutputForResultId(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting readOutputForResultId(id=${id})`);
		consoleObservableLogger.error(`Exception in readOutputForResultId(id=${id}): (no error binding)`);
		throw new Error('Method not implemented.');
	}

	protected storeOutputForResultId(id: string, input: VSBufferWriteableStream): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering storeOutputForResultId(id=${id},input=${input})`);
		consoleObservableLogger.debug(`<<< Exiting storeOutputForResultId(id=${id},input=${input})`);
		throw new Error('Method not implemented.');
	}

	protected readOutputRangeForResultId(id: string, offset: number, length: number): Promise<VSBuffer> {
		consoleObservableLogger.debug(`>>> Entering readOutputRangeForResultId(id=${id},offset=${offset},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting readOutputRangeForResultId(id=${id},offset=${offset},length=${length})`);
		consoleObservableLogger.error(`Exception in readOutputRangeForResultId(id=${id},offset=${offset},length=${length}): (no error binding)`);
		throw new Error('Method not implemented.');
	}
}

export class TestResultStorage extends BaseTestResultStorage {
	private readonly directory: URI;

	constructor(
		@IUriIdentityService uriIdentityService: IUriIdentityService,
		@IStorageService storageService: IStorageService,
		@ILogService logService: ILogService,
		@IWorkspaceContextService workspaceContext: IWorkspaceContextService,
		@IFileService private readonly fileService: IFileService,
		@IEnvironmentService environmentService: IEnvironmentService,
	) {
		super(uriIdentityService, storageService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(uriIdentityService=${uriIdentityService},storageService=${storageService},logService=${logService},workspaceContext=${workspaceContext},fileService=${fileService},environmentService=${environmentService})`);
		this.directory = URI.joinPath(environmentService.workspaceStorageHome, workspaceContext.getWorkspace().id, 'testResults');
		consoleObservableLogger.debug(`<<< Exiting constructor(uriIdentityService=${uriIdentityService},storageService=${storageService},logService=${logService},workspaceContext=${workspaceContext},fileService=${fileService},environmentService=${environmentService})`);
	}

	protected async readForResultId(id: string) {
		const contents = await this.fileService.readFile(this.getResultJsonPath(id));
		return JSON.parse(contents.value.toString());
	}

	protected storeForResultId(id: string, contents: ISerializedTestResults) {
		return this.fileService.writeFile(this.getResultJsonPath(id), VSBuffer.fromString(JSON.stringify(contents)));
	}

	protected deleteForResultId(id: string) {
		return this.fileService.del(this.getResultJsonPath(id)).catch(() => undefined);
	}

	protected async readOutputRangeForResultId(id: string, offset: number, length: number): Promise<VSBuffer> {
		try {
			const { value } = await this.fileService.readFile(this.getResultOutputPath(id), { position: offset, length });
			return value;
		} catch {
			return VSBuffer.alloc(0);
		}
	}


	protected async readOutputForResultId(id: string): Promise<VSBufferReadableStream> {
		try {
			const { value } = await this.fileService.readFileStream(this.getResultOutputPath(id));
			return value;
		} catch {
			return bufferToStream(VSBuffer.alloc(0));
		}
	}

	protected async storeOutputForResultId(id: string, input: VSBufferWriteableStream) {
		await this.fileService.createFile(this.getResultOutputPath(id), input);
	}

	/**
	 * @inheritdoc
	 */
	public override async persist(results: ReadonlyArray<ITestResult>) {
		await super.persist(results);
		if (Math.random() < CLEANUP_PROBABILITY) {
			await this.cleanupDereferenced();
		}
	}

	/**
	 * Cleans up orphaned files. For instance, output can get orphaned if it's
	 * written but the editor is closed before the test run is complete.
	 */
	private async cleanupDereferenced() {
		consoleObservableLogger.debug('>>> Entering cleanupDereferenced()');
		const { children } = await this.fileService.resolve(this.directory);
		if (!children) {
			return;
		}

		const stored = new Set(this.stored.get([]).filter(s => s.rev === currentRevision).map(s => s.id));

		await Promise.all(
			children
				.filter(child => !stored.has(child.name.replace(/\.[a-z]+$/, '')))
				.map(child => this.fileService.del(child.resource).catch(() => undefined))
		);
		consoleObservableLogger.error('Exception in cleanupDereferenced()');
		consoleObservableLogger.debug('<<< Exiting cleanupDereferenced()');
	}

	private getResultJsonPath(id: string) {
		consoleObservableLogger.debug(`>>> Entering getResultJsonPath(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getResultJsonPath(id=${id})`);
		return URI.joinPath(this.directory, `${id}.json`);
	}

	private getResultOutputPath(id: string) {
		consoleObservableLogger.debug(`>>> Entering getResultOutputPath(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getResultOutputPath(id=${id})`);
		return URI.joinPath(this.directory, `${id}.output`);
	}
}
