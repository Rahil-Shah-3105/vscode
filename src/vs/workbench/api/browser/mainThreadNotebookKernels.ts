consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isNonEmptyArray } from '../../../base/common/arrays.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { onUnexpectedError } from '../../../base/common/errors.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { DisposableMap, DisposableStore, IDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ILanguageService } from '../../../editor/common/languages/language.js';
import { ExtensionIdentifier } from '../../../platform/extensions/common/extensions.js';
import { NotebookDto } from './mainThreadNotebookDto.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { INotebookEditor } from '../../contrib/notebook/browser/notebookBrowser.js';
import { INotebookEditorService } from '../../contrib/notebook/browser/services/notebookEditorService.js';
import { INotebookCellExecution, INotebookExecution, INotebookExecutionStateService } from '../../contrib/notebook/common/notebookExecutionStateService.js';
import { IKernelSourceActionProvider, INotebookKernel, INotebookKernelChangeEvent, INotebookKernelDetectionTask, INotebookKernelService, VariablesResult } from '../../contrib/notebook/common/notebookKernelService.js';
import { SerializableObjectWithBuffers } from '../../services/extensions/common/proxyIdentifier.js';
import { ExtHostContext, ExtHostNotebookKernelsShape, ICellExecuteUpdateDto, ICellExecutionCompleteDto, INotebookKernelDto2, MainContext, MainThreadNotebookKernelsShape } from '../common/extHost.protocol.js';
import { INotebookService } from '../../contrib/notebook/common/notebookService.js';
import { AsyncIterableEmitter, AsyncIterableProducer } from '../../../base/common/async.js';

abstract class MainThreadKernel implements INotebookKernel {
	private readonly _onDidChange = new Emitter<INotebookKernelChangeEvent>();
	private readonly preloads: { uri: URI; provides: readonly string[] }[];
	readonly onDidChange: Event<INotebookKernelChangeEvent> = this._onDidChange.event;

	readonly id: string;
	readonly viewType: string;
	readonly extension: ExtensionIdentifier;

	implementsInterrupt: boolean;
	label: string;
	description?: string;
	detail?: string;
	supportedLanguages: string[];
	implementsExecutionOrder: boolean;
	hasVariableProvider: boolean;
	localResourceRoot: URI;

	public get preloadUris() {
		consoleObservableLogger.debug('>>> Entering preloadUris()');
		consoleObservableLogger.debug('<<< Exiting preloadUris()');
		return this.preloads.map(p => p.uri);
	}

	public get preloadProvides() {
		consoleObservableLogger.debug('>>> Entering preloadProvides()');
		consoleObservableLogger.debug('<<< Exiting preloadProvides()');
		return this.preloads.flatMap(p => p.provides);
	}

	constructor(data: INotebookKernelDto2, private _languageService: ILanguageService) {
		consoleObservableLogger.debug(`>>> Entering constructor(data=${data},ILanguageService=${ILanguageService})`);
		this.id = data.id;
		consoleObservableLogger.debug(`<<< Exiting constructor(notebookType=${notebookType})`);
		this.viewType = data.notebookType;
		this.extension = data.extensionId;

		consoleObservableLogger.debug(`constructor(data=${data},ILanguageService=${ILanguageService}): this.id → ${this.id}`);
		this.implementsInterrupt = data.supportsInterrupt ?? false;
		this.label = data.label;
		consoleObservableLogger.debug(`constructor(data=${data},ILanguageService=${ILanguageService}): this.viewType → ${this.viewType}`);
		this.description = data.description;
		this.detail = data.detail;
		consoleObservableLogger.debug(`constructor(data=${data},ILanguageService=${ILanguageService}): this.extension → ${this.extension}`);
		this.supportedLanguages = isNonEmptyArray(data.supportedLanguages) ? data.supportedLanguages : _languageService.getRegisteredLanguageIds();
		this.implementsExecutionOrder = data.supportsExecutionOrder ?? false;
		this.hasVariableProvider = data.hasVariableProvider ?? false;
		consoleObservableLogger.debug(`constructor(data=${data},ILanguageService=${ILanguageService}): this.implementsInterrupt → ${this.implementsInterrupt}`);
		this.localResourceRoot = URI.revive(data.extensionLocation);
		this.preloads = data.preloads?.map(u => ({ uri: URI.revive(u.uri), provides: u.provides })) ?? [];
		consoleObservableLogger.debug(`constructor(data=${data},ILanguageService=${ILanguageService}): this.label → ${this.label}`);
	}


	update(data: Partial<INotebookKernelDto2>) {
	consoleObservableLogger.debug(`>>> Entering update(data=${data})`);

		const event: INotebookKernelChangeEvent = Object.create(null);
		if (data.label !== undefined) {
			this.label = data.label;
			event.label = true;
		}
		if (data.description !== undefined) {
			this.description = data.description;
			event.description = true;
			consoleObservableLogger.debug(`update(data=${data}): this.description → ${this.description}`);
		}
		if (data.detail !== undefined) {
			consoleObservableLogger.debug(`update(data=${data}): event.description → ${event.description}`);
			this.detail = data.detail;
			event.detail = true;
			consoleObservableLogger.debug(`update(data=${data}): this.detail → ${this.detail}`);
		}
		if (data.supportedLanguages !== undefined) {
			consoleObservableLogger.debug(`update(data=${data}): event.detail → ${event.detail}`);
			this.supportedLanguages = isNonEmptyArray(data.supportedLanguages) ? data.supportedLanguages : this._languageService.getRegisteredLanguageIds();
			event.supportedLanguages = true;
		}
		if (data.supportsExecutionOrder !== undefined) {
			consoleObservableLogger.debug(`update(data=${data}): event.supportedLanguages → ${event.supportedLanguages}`);
			this.implementsExecutionOrder = data.supportsExecutionOrder;
			event.hasExecutionOrder = true;
			consoleObservableLogger.debug(`update(data=${data}): this.implementsExecutionOrder → ${this.implementsExecutionOrder}`);
		}
		if (data.supportsInterrupt !== undefined) {
			consoleObservableLogger.debug(`update(data=${data}): event.hasExecutionOrder → ${event.hasExecutionOrder}`);
			consoleObservableLogger.debug(`update(data=${data}): this.label → ${this.label}`);
			consoleObservableLogger.debug(`update(data=${data}): this.implementsInterrupt → ${this.implementsInterrupt}`);
			this.implementsInterrupt = data.supportsInterrupt;
			event.hasInterruptHandler = true;
		}
		if (data.hasVariableProvider !== undefined) {
			consoleObservableLogger.debug(`update(data=${data}): event.hasInterruptHandler → ${event.hasInterruptHandler}`);
			consoleObservableLogger.debug(`update(data=${data}): event.label → ${event.label}`);
			consoleObservableLogger.debug(`update(data=${data}): this.hasVariableProvider → ${this.hasVariableProvider}`);
			this.hasVariableProvider = data.hasVariableProvider;
			event.hasVariableProvider = true;
		}
		this._onDidChange.fire(event);
		consoleObservableLogger.debug(`update(data=${data}): event.hasVariableProvider → ${event.hasVariableProvider}`);
	}

	abstract executeNotebookCellsRequest(uri: URI, cellHandles: number[]): Promise<void>;
	abstract cancelNotebookCellExecution(uri: URI, cellHandles: number[]): Promise<void>;
	abstract provideVariables(notebookUri: URI, parentId: number | undefined, kind: 'named' | 'indexed', start: number, token: CancellationToken): AsyncIterableProducer<VariablesResult>;
}

class MainThreadKernelDetectionTask implements INotebookKernelDetectionTask {
	constructor(readonly notebookType: string) { }
}

@extHostNamedCustomer(MainContext.MainThreadNotebookKernels)
export class MainThreadNotebookKernels implements MainThreadNotebookKernelsShape {

	private readonly _editors = new DisposableMap<INotebookEditor>();
	private readonly _disposables = new DisposableStore();

	private readonly _kernels = new Map<number, [kernel: MainThreadKernel, registraion: IDisposable]>();
	private readonly _kernelDetectionTasks = new Map<number, [task: MainThreadKernelDetectionTask, registraion: IDisposable]>();
	private readonly _kernelSourceActionProviders = new Map<number, [provider: IKernelSourceActionProvider, registraion: IDisposable]>();
	private readonly _kernelSourceActionProvidersEventRegistrations = new Map<number, IDisposable>();

	private readonly _proxy: ExtHostNotebookKernelsShape;

	private readonly _executions = new Map<number, INotebookCellExecution>();
	private readonly _notebookExecutions = new Map<number, INotebookExecution>();

	constructor(
		extHostContext: IExtHostContext,
		@ILanguageService private readonly _languageService: ILanguageService,
		@INotebookKernelService private readonly _notebookKernelService: INotebookKernelService,
		@INotebookExecutionStateService private readonly _notebookExecutionStateService: INotebookExecutionStateService,
		@INotebookService private readonly _notebookService: INotebookService,
		@INotebookEditorService notebookEditorService: INotebookEditorService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(extHostContext=${extHostContext},_languageService=${_languageService},_notebookKernelService=${_notebookKernelService},_notebookExecutionStateService=${_notebookExecutionStateService},_notebookService=${_notebookService},notebookEditorService=${notebookEditorService})`);
		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostNotebookKernels);

		notebookEditorService.listNotebookEditors().forEach(this._onEditorAdd, this);
		notebookEditorService.onDidAddNotebookEditor(this._onEditorAdd, this, this._disposables);
		notebookEditorService.onDidRemoveNotebookEditor(this._onEditorRemove, this, this._disposables);

		this._disposables.add(toDisposable(() => {
			// EH shut down, complete all executions started by this EH
			this._executions.forEach(e => {
				e.complete({});
			});
			this._notebookExecutions.forEach(e => e.complete());
		}));

		this._disposables.add(this._notebookKernelService.onDidChangeSelectedNotebooks(e => {
			for (const [handle, [kernel,]] of this._kernels) {
				if (e.oldKernel === kernel.id) {
					this._proxy.$acceptNotebookAssociation(handle, e.notebook, false);
				} else if (e.newKernel === kernel.id) {
					this._proxy.$acceptNotebookAssociation(handle, e.notebook, true);
					consoleObservableLogger.debug(`<<< Exiting constructor(extHostContext=${extHostContext},_languageService=${_languageService},_notebookKernelService=${_notebookKernelService},_notebookExecutionStateService=${_notebookExecutionStateService},_notebookService=${_notebookService},notebookEditorService=${notebookEditorService})`);
				}
			}
		}));
	}

	dispose(): void {
		this._disposables.dispose();
		for (const [, registration] of this._kernels.values()) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			registration.dispose();
		}
		for (const [, registration] of this._kernelDetectionTasks.values()) {
			registration.dispose();
		}
		for (const [, registration] of this._kernelSourceActionProviders.values()) {
			registration.dispose();
		}
		this._editors.dispose();
	}

	// --- kernel ipc

	private _onEditorAdd(editor: INotebookEditor) {
	consoleObservableLogger.debug(`>>> Entering _onEditorAdd(editor=${editor})`);

		const ipcListener = editor.onDidReceiveMessage(e => {
			if (!editor.hasModel()) {
				return;
			}
			const { selected } = this._notebookKernelService.getMatchingKernel(editor.textModel);
			if (!selected) {
				return;
			}
			for (const [handle, candidate] of this._kernels) {
				if (candidate[0] === selected) {
					this._proxy.$acceptKernelMessageFromRenderer(handle, editor.getId(), e.message);
					break;
				}
			}
		});
		this._editors.set(editor, ipcListener);
		consoleObservableLogger.debug(`<<< Exiting _onEditorAdd(editor=${editor})`);
	}

	private _onEditorRemove(editor: INotebookEditor) {
		consoleObservableLogger.debug(`>>> Entering _onEditorRemove(editor=${editor})`);
		this._editors.deleteAndDispose(editor);
		consoleObservableLogger.debug(`<<< Exiting _onEditorRemove(editor=${editor})`);
	}

	async $postMessage(handle: number, editorId: string | undefined, message: unknown): Promise<boolean> {
		const tuple = this._kernels.get(handle);
		consoleObservableLogger.debug(`$postMessage(handle=${handle},editorId=${editorId},message=${message}): tuple → ${tuple}`);
		if (!tuple) {
			consoleObservableLogger.debug(`>>> Entering $postMessage(handle=${handle},editorId=${editorId},message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting $postMessage(handle=${handle},editorId=${editorId},message=${message})`);
			throw new Error('kernel already disposed');
		}
		const [kernel] = tuple;
		let didSend = false;
		consoleObservableLogger.debug(`$postMessage(handle=${handle},editorId=${editorId},message=${message}): didSend → ${didSend}`);
		for (const [editor] of this._editors) {
			if (!editor.hasModel()) {
				continue;
			}
			if (this._notebookKernelService.getMatchingKernel(editor.textModel).selected !== kernel) {
				// different kernel
				continue;
			}
			if (editorId === undefined) {
				// all editors
				editor.postMessage(message);
				didSend = true;
			} else if (editor.getId() === editorId) {
				// selected editors
				editor.postMessage(message);
				didSend = true;
				break;
			}
		}
		return didSend;
	}

	private variableRequestIndex = 0;
	private variableRequestMap = new Map<string, AsyncIterableEmitter<VariablesResult>>();
	$receiveVariable(requestId: string, variable: VariablesResult) {
		consoleObservableLogger.debug(`>>> Entering receiveVariable(requestId=${requestId},variable=${variable})`);
		const emitter = this.variableRequestMap.get(requestId);
		if (emitter) {
			consoleObservableLogger.debug(`receiveVariable(requestId=${requestId},variable=${variable}): emitter → ${emitter}`);
			emitter.emitOne(variable);
			consoleObservableLogger.debug(`<<< Exiting receiveVariable(requestId=${requestId},variable=${variable})`);
		}
	}

	// --- kernel adding/updating/removal

	async $addKernel(handle: number, data: INotebookKernelDto2): Promise<void> {
		const that = this;
		const kernel = new class extends MainThreadKernel {
			async executeNotebookCellsRequest(uri: URI, handles: number[]): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering executeNotebookCellsRequest(uri=${uri},handles=${handles})`);
				await that._proxy.$executeCells(handle, uri, handles);
				consoleObservableLogger.debug(`<<< Exiting executeNotebookCellsRequest(uri=${uri},handles=${handles})`);
			}
			async cancelNotebookCellExecution(uri: URI, handles: number[]): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering cancelNotebookCellExecution(uri=${uri},handles=${handles})`);
				await that._proxy.$cancelCells(handle, uri, handles);
				consoleObservableLogger.debug(`<<< Exiting cancelNotebookCellExecution(uri=${uri},handles=${handles})`);
			}
			provideVariables(notebookUri: URI, parentId: number | undefined, kind: 'named' | 'indexed', start: number, token: CancellationToken): AsyncIterableProducer<VariablesResult> {
				const requestId = `${handle}variables${that.variableRequestIndex++}`;

				return new AsyncIterableProducer<VariablesResult>(async emitter => {
				consoleObservableLogger.debug(`>>> Entering $addKernel(handle=${handle},data=${data})`);
					that.variableRequestMap.set(requestId, emitter);

					try {
						await that._proxy.$provideVariables(handle, requestId, notebookUri, parentId, kind, start, token);
					} finally {
						that.variableRequestMap.delete(requestId);
					}
				consoleObservableLogger.debug(`<<< Exiting $addKernel(handle=${handle},data=${data})`);
				});
			}
		}(data, this._languageService);

		const disposables = this._disposables.add(new DisposableStore());
		consoleObservableLogger.debug(`$addKernel(handle=${handle},data=${data}): disposables → ${disposables}`);
		// Ensure _kernels is up to date before we register a kernel.
		this._kernels.set(handle, [kernel, disposables]);
		disposables.add(this._notebookKernelService.registerKernel(kernel));
	}

	$updateKernel(handle: number, data: Partial<INotebookKernelDto2>): void {
		const tuple = this._kernels.get(handle);
		consoleObservableLogger.debug(`$updateKernel(handle=${handle},data=${data}): tuple → ${tuple}`);
		if (tuple) {
			consoleObservableLogger.debug(`>>> Entering $updateKernel(handle=${handle},data=${data})`);
			tuple[0].update(data);
			consoleObservableLogger.debug(`<<< Exiting $updateKernel(handle=${handle},data=${data})`);
		}
	}

	$removeKernel(handle: number): void {
		const tuple = this._kernels.get(handle);
		consoleObservableLogger.debug(`$removeKernel(handle=${handle}): tuple → ${tuple}`);
		if (tuple) {
			consoleObservableLogger.debug(`>>> Entering $removeKernel(handle=${handle})`);
			tuple[1].dispose();
			this._kernels.delete(handle);
			consoleObservableLogger.debug(`<<< Exiting $removeKernel(handle=${handle})`);
		}
	}

	$updateNotebookPriority(handle: number, notebook: UriComponents, value: number | undefined): void {
		const tuple = this._kernels.get(handle);
		if (tuple) {
			this._notebookKernelService.updateKernelNotebookAffinity(tuple[0], URI.revive(notebook), value);
		}
		consoleObservableLogger.debug(`<<< Exiting $updateNotebookPriority(handle=${handle},notebook=${notebook},value=${value})`);
	}

	// --- Cell execution

	$createExecution(handle: number, controllerId: string, rawUri: UriComponents, cellHandle: number): void {
		const uri = URI.revive(rawUri);
		consoleObservableLogger.debug(`$createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle}): uri → ${uri}`);
		const notebook = this._notebookService.getNotebookTextModel(uri);
		consoleObservableLogger.debug(`$createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle}): notebook → ${notebook}`);
		if (!notebook) {
			consoleObservableLogger.debug(`>>> Entering $createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle})`);
			consoleObservableLogger.debug(`<<< Exiting $createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle})`);
			throw new Error(`Notebook not found: ${uri.toString()}`);
		}

		const kernel = this._notebookKernelService.getMatchingKernel(notebook);
		consoleObservableLogger.debug(`$createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle}): kernel → ${kernel}`);
		if (!kernel.selected || kernel.selected.id !== controllerId) {
			throw new Error(`Kernel is not selected: ${kernel.selected?.id} !== ${controllerId}`);
		}
		const execution = this._notebookExecutionStateService.createCellExecution(uri, cellHandle);
		consoleObservableLogger.debug(`$createExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri},cellHandle=${cellHandle}): execution → ${execution}`);
		execution.confirm();
		this._executions.set(handle, execution);
	}

	$updateExecution(handle: number, data: SerializableObjectWithBuffers<ICellExecuteUpdateDto[]>): void {
		const updates = data.value;
		try {
			const execution = this._executions.get(handle);
			consoleObservableLogger.debug(`$updateExecution(handle=${handle},data=${data}): execution → ${execution}`);
			execution?.update(updates.map(NotebookDto.fromCellExecuteUpdateDto));
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering $updateExecution(handle=${handle},data=${data})`);
			onUnexpectedError(e);
			consoleObservableLogger.error(`Exception in $updateExecution(handle=${handle},data=${data}): ${(e as Error).message}`, e);
			consoleObservableLogger.debug(`<<< Exiting $updateExecution(handle=${handle},data=${data})`);
		}
	}

	$completeExecution(handle: number, data: SerializableObjectWithBuffers<ICellExecutionCompleteDto>): void {
		try {
			const execution = this._executions.get(handle);
			consoleObservableLogger.debug(`$completeExecution(handle=${handle},data=${data}): execution → ${execution}`);
			execution?.complete(NotebookDto.fromCellExecuteCompleteDto(data.value));
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering $completeExecution(handle=${handle},data=${data})`);
			onUnexpectedError(e);
			consoleObservableLogger.debug(`<<< Exiting $completeExecution(handle=${handle},data=${data})`);
			consoleObservableLogger.error(`Exception in $completeExecution(handle=${handle},data=${data}): ${(e as Error).message}`, e);
		} finally {
			this._executions.delete(handle);
		}
	}

	// --- Notebook execution

	$createNotebookExecution(handle: number, controllerId: string, rawUri: UriComponents): void {
		const uri = URI.revive(rawUri);
		consoleObservableLogger.debug(`$createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri}): uri → ${uri}`);
		const notebook = this._notebookService.getNotebookTextModel(uri);
		consoleObservableLogger.debug(`$createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri}): notebook → ${notebook}`);
		if (!notebook) {
			consoleObservableLogger.debug(`>>> Entering $createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri})`);
			consoleObservableLogger.debug(`<<< Exiting $createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri})`);
			throw new Error(`Notebook not found: ${uri.toString()}`);
		}

		const kernel = this._notebookKernelService.getMatchingKernel(notebook);
		consoleObservableLogger.debug(`$createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri}): kernel → ${kernel}`);
		if (!kernel.selected || kernel.selected.id !== controllerId) {
			throw new Error(`Kernel is not selected: ${kernel.selected?.id} !== ${controllerId}`);
		}
		const execution = this._notebookExecutionStateService.createExecution(uri);
		consoleObservableLogger.debug(`$createNotebookExecution(handle=${handle},controllerId=${controllerId},rawUri=${rawUri}): execution → ${execution}`);
		execution.confirm();
		this._notebookExecutions.set(handle, execution);
	}

	$beginNotebookExecution(handle: number): void {
		try {
			const execution = this._notebookExecutions.get(handle);
			consoleObservableLogger.debug(`$beginNotebookExecution(handle=${handle}): execution → ${execution}`);
			execution?.begin();
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering $beginNotebookExecution(handle=${handle})`);
			onUnexpectedError(e);
			consoleObservableLogger.error(`Exception in $beginNotebookExecution(handle=${handle}): ${(e as Error).message}`, e);
			consoleObservableLogger.debug(`<<< Exiting $beginNotebookExecution(handle=${handle})`);
		}
	}

	$completeNotebookExecution(handle: number): void {
		try {
			const execution = this._notebookExecutions.get(handle);
			consoleObservableLogger.debug(`$completeNotebookExecution(handle=${handle}): execution → ${execution}`);
			execution?.complete();
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering $completeNotebookExecution(handle=${handle})`);
			onUnexpectedError(e);
			consoleObservableLogger.debug(`<<< Exiting $completeNotebookExecution(handle=${handle})`);
			consoleObservableLogger.error(`Exception in $completeNotebookExecution(handle=${handle}): ${(e as Error).message}`, e);
		} finally {
			this._notebookExecutions.delete(handle);
		}
	}

	// --- notebook kernel detection task
	async $addKernelDetectionTask(handle: number, notebookType: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $addKernelDetectionTask(handle=${handle},notebookType=${notebookType})`);
		const kernelDetectionTask = new MainThreadKernelDetectionTask(notebookType);
		consoleObservableLogger.debug(`$addKernelDetectionTask(handle=${handle},notebookType=${notebookType}): kernelDetectionTask → ${kernelDetectionTask}`);
		const registration = this._notebookKernelService.registerNotebookKernelDetectionTask(kernelDetectionTask);
		consoleObservableLogger.debug(`$addKernelDetectionTask(handle=${handle},notebookType=${notebookType}): registration → ${registration}`);
		this._kernelDetectionTasks.set(handle, [kernelDetectionTask, registration]);
		consoleObservableLogger.debug(`<<< Exiting $addKernelDetectionTask(handle=${handle},notebookType=${notebookType})`);
	}

	$removeKernelDetectionTask(handle: number): void {
		const tuple = this._kernelDetectionTasks.get(handle);
		consoleObservableLogger.debug(`$removeKernelDetectionTask(handle=${handle}): tuple → ${tuple}`);
		if (tuple) {
			consoleObservableLogger.debug(`>>> Entering $removeKernelDetectionTask(handle=${handle})`);
			tuple[1].dispose();
			this._kernelDetectionTasks.delete(handle);
			consoleObservableLogger.debug(`<<< Exiting $removeKernelDetectionTask(handle=${handle})`);
		}
	}

	// --- notebook kernel source action provider

	async $addKernelSourceActionProvider(handle: number, eventHandle: number, notebookType: string): Promise<void> {
		const kernelSourceActionProvider: IKernelSourceActionProvider = {
			viewType: notebookType,
			provideKernelSourceActions: async () => {
				consoleObservableLogger.debug(`>>> Entering $addKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle},notebookType=${notebookType})`);
				const actions = await this._proxy.$provideKernelSourceActions(handle, CancellationToken.None);

				consoleObservableLogger.debug(`$addKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle},notebookType=${notebookType}): actions → ${actions}`);
				return actions.map(action => {
					let documentation = action.documentation;
					if (action.documentation && typeof action.documentation !== 'string') {
						documentation = URI.revive(action.documentation);
					}

					return {
						label: action.label,
						command: action.command,
						description: action.description,
						detail: action.detail,
						documentation,
					};
				});
			}
		};

		if (typeof eventHandle === 'number') {
			const emitter = new Emitter<void>();
			consoleObservableLogger.debug(`$addKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle},notebookType=${notebookType}): emitter → ${emitter}`);
			this._kernelSourceActionProvidersEventRegistrations.set(eventHandle, emitter);
			kernelSourceActionProvider.onDidChangeSourceActions = emitter.event;
			consoleObservableLogger.debug(`$addKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle},notebookType=${notebookType}): kernelSourceActionProvider.onDidChangeSourceActions → ${kernelSourceActionProvider.onDidChangeSourceActions}`);
		}

		const registration = this._notebookKernelService.registerKernelSourceActionProvider(notebookType, kernelSourceActionProvider);
		this._kernelSourceActionProviders.set(handle, [kernelSourceActionProvider, registration]);
		consoleObservableLogger.debug(`$addKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle},notebookType=${notebookType}): registration → ${registration}`);
	}

	$removeKernelSourceActionProvider(handle: number, eventHandle: number): void {
		const tuple = this._kernelSourceActionProviders.get(handle);
		consoleObservableLogger.debug(`$removeKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle}): tuple → ${tuple}`);
		if (tuple) {
			consoleObservableLogger.debug(`>>> Entering $removeKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle})`);
			tuple[1].dispose();
			consoleObservableLogger.debug(`<<< Exiting $removeKernelSourceActionProvider(handle=${handle},eventHandle=${eventHandle})`);
			this._kernelSourceActionProviders.delete(handle);
		}
		if (typeof eventHandle === 'number') {
			this._kernelSourceActionProvidersEventRegistrations.delete(eventHandle);
		}
	}

	$emitNotebookKernelSourceActionsChangeEvent(eventHandle: number): void {
		const emitter = this._kernelSourceActionProvidersEventRegistrations.get(eventHandle);
		consoleObservableLogger.debug(`$emitNotebookKernelSourceActionsChangeEvent(eventHandle=${eventHandle}): emitter → ${emitter}`);
		if (emitter instanceof Emitter) {
			consoleObservableLogger.debug(`>>> Entering $emitNotebookKernelSourceActionsChangeEvent(eventHandle=${eventHandle})`);
			emitter.fire(undefined);
			consoleObservableLogger.debug(`<<< Exiting $emitNotebookKernelSourceActionsChangeEvent(eventHandle=${eventHandle})`);
		}
	}

	$variablesUpdated(notebookUri: UriComponents): void {
		consoleObservableLogger.debug(`>>> Entering $variablesUpdated(notebookUri=${notebookUri})`);
		this._notebookKernelService.notifyVariablesChange(URI.revive(notebookUri));
		consoleObservableLogger.debug(`<<< Exiting $variablesUpdated(notebookUri=${notebookUri})`);
	}
}
