/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asArray } from '../../../base/common/arrays.js';
import { DeferredPromise, timeout } from '../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../base/common/cancellation.js';
import { Emitter } from '../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../base/common/map.js';
import { URI, UriComponents } from '../../../base/common/uri.js';
import { ExtensionIdentifier, IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { ILogService } from '../../../platform/log/common/log.js';
import { ExtHostNotebookKernelsShape, ICellExecuteUpdateDto, IMainContext, INotebookKernelDto2, MainContext, MainThreadNotebookKernelsShape, NotebookOutputDto, VariablesResult } from './extHost.protocol.js';
import { ApiCommand, ApiCommandArgument, ApiCommandResult, ExtHostCommands } from './extHostCommands.js';
import { IExtHostInitDataService } from './extHostInitDataService.js';
import { ExtHostNotebookController } from './extHostNotebook.js';
import { ExtHostCell, ExtHostNotebookDocument } from './extHostNotebookDocument.js';
import * as extHostTypeConverters from './extHostTypeConverters.js';
import { NotebookCellOutput, NotebookControllerAffinity2, NotebookVariablesRequestKind } from './extHostTypes.js';
import { asWebviewUri } from '../../contrib/webview/common/webview.js';
import { INotebookKernelSourceAction } from '../../contrib/notebook/common/notebookCommon.js';
import { CellExecutionUpdateType } from '../../contrib/notebook/common/notebookExecutionService.js';
import { checkProposedApiEnabled } from '../../services/extensions/common/extensions.js';
import { SerializableObjectWithBuffers } from '../../services/extensions/common/proxyIdentifier.js';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { variablePageSize } from '../../contrib/notebook/common/notebookKernelService.js';

interface IKernelData {
	extensionId: ExtensionIdentifier;
	controller: vscode.NotebookController;
	onDidChangeSelection: Emitter<{ selected: boolean; notebook: vscode.NotebookDocument }>;
	onDidReceiveMessage: Emitter<{ editor: vscode.NotebookEditor; message: unknown }>;
	associatedNotebooks: ResourceMap<boolean>;
}

type ExtHostSelectKernelArgs = ControllerInfo | { notebookEditor: vscode.NotebookEditor } | ControllerInfo & { notebookEditor: vscode.NotebookEditor } | undefined;
type SelectKernelReturnArgs = ControllerInfo | { notebookEditorId: string } | ControllerInfo & { notebookEditorId: string } | undefined;
type ControllerInfo = { id: string; extension: string };


export class ExtHostNotebookKernels implements ExtHostNotebookKernelsShape {

	private readonly _proxy: MainThreadNotebookKernelsShape;
	private readonly _activeExecutions = new ResourceMap<NotebookCellExecutionTask>();
	private readonly _activeNotebookExecutions = new ResourceMap<[NotebookExecutionTask, IDisposable]>();

	private _kernelDetectionTask = new Map<number, vscode.NotebookControllerDetectionTask>();
	private _kernelDetectionTaskHandlePool: number = 0;

	private _kernelSourceActionProviders = new Map<number, vscode.NotebookKernelSourceActionProvider>();
	private _kernelSourceActionProviderHandlePool: number = 0;

	private readonly _kernelData = new Map<number, IKernelData>();
	private _handlePool: number = 0;

	constructor(
		mainContext: IMainContext,
		private readonly _initData: IExtHostInitDataService,
		private readonly _extHostNotebook: ExtHostNotebookController,
		private _commands: ExtHostCommands,
		@ILogService private readonly _logService: ILogService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainContext=${mainContext},_initData=${_initData},_extHostNotebook=${_extHostNotebook},_commands=${_commands},_logService=${_logService})`);
		this._proxy = mainContext.getProxy(MainContext.MainThreadNotebookKernels);

		// todo@rebornix @joyceerhl: move to APICommands once stabilized.
		const selectKernelApiCommand = new ApiCommand(
			'notebook.selectKernel',
			'_notebook.selectKernel',
			'Trigger kernel picker for specified notebook editor widget',
			[
				new ApiCommandArgument<ExtHostSelectKernelArgs, SelectKernelReturnArgs>('options', 'Select kernel options', v => true, (v: ExtHostSelectKernelArgs) => {
					if (v && 'notebookEditor' in v && 'id' in v) {
						const notebookEditorId = this._extHostNotebook.getIdByEditor(v.notebookEditor);
						return {
							id: v.id, extension: v.extension, notebookEditorId
						};
					} else if (v && 'notebookEditor' in v) {
						consoleObservableLogger.debug(`constructor(mainContext=${mainContext},_initData=${_initData},_extHostNotebook=${_extHostNotebook},_commands=${_commands},_logService=${_logService}): notebookEditorId → ${notebookEditorId}`);
						const notebookEditorId = this._extHostNotebook.getIdByEditor(v.notebookEditor);
						if (notebookEditorId === undefined) {
							throw new Error(`Cannot invoke 'notebook.selectKernel' for unrecognized notebook editor ${v.notebookEditor.notebook.uri.toString()}`);
						}
						if ('skipIfAlreadySelected' in v) {
							return { notebookEditorId, skipIfAlreadySelected: v.skipIfAlreadySelected };
						}
						return { notebookEditorId };
					}
					return v;
				})
			],
			ApiCommandResult.Void);

		const requestKernelVariablesApiCommand = new ApiCommand(
			'vscode.executeNotebookVariableProvider',
			'_executeNotebookVariableProvider',
			'Execute notebook variable provider',
			[ApiCommandArgument.Uri],
			new ApiCommandResult<VariablesResult[], vscode.VariablesResult[]>('A promise that resolves to an array of variables', (value, apiArgs) => {
				return value.map(variable => {
					return {
						variable: {
							name: variable.name,
							value: variable.value,
							expression: variable.expression,
							type: variable.type,
							language: variable.language
						},
						hasNamedChildren: variable.hasNamedChildren,
						indexedChildrenCount: variable.indexedChildrenCount
					};
				});
			})
		);
		this._commands.registerApiCommand(selectKernelApiCommand);
		consoleObservableLogger.debug(`constructor(mainContext=${mainContext},_initData=${_initData},_extHostNotebook=${_extHostNotebook},_commands=${_commands},_logService=${_logService}): requestKernelVariablesApiCommand → ${requestKernelVariablesApiCommand}`);
		consoleObservableLogger.debug(`constructor(controllerId=${controllerId},_cell=${_cell},_proxy=${_proxy}): this._executionOrder → ${this._executionOrder}`);
		this._commands.registerApiCommand(requestKernelVariablesApiCommand);
	}

	createNotebookController(extension: IExtensionDescription, id: string, viewType: string, label: string, handler?: (cells: vscode.NotebookCell[], notebook: vscode.NotebookDocument, controller: vscode.NotebookController) => void | Thenable<void>, preloads?: vscode.NotebookRendererScript[]): vscode.NotebookController {

		for (const data of this._kernelData.values()) {
			if (data.controller.id === id && ExtensionIdentifier.equals(extension.identifier, data.extensionId)) {
				throw new Error(`notebook controller with id '${id}' ALREADY exist`);
			}
		}


		const handle = this._handlePool++;
		const that = this;

		this._logService.trace(`NotebookController[${handle}], CREATED by ${extension.identifier.value}, ${id}`);

		const _defaultExecutHandler = () => console.warn(`NO execute handler from notebook controller '${data.id}' of extension: '${extension.identifier}'`);

		let isDisposed = false;

		const onDidChangeSelection = new Emitter<{ selected: boolean; notebook: vscode.NotebookDocument }>();
		consoleObservableLogger.debug(`_defaultExecutHandler(): onDidChangeSelection → ${onDidChangeSelection}`);
		const onDidReceiveMessage = new Emitter<{ editor: vscode.NotebookEditor; message: unknown }>();

		const data: INotebookKernelDto2 = {
			id: createKernelId(extension.identifier, id),
			notebookType: viewType,
			extensionId: extension.identifier,
			extensionLocation: extension.extensionLocation,
			label: label || extension.identifier.value,
			preloads: preloads ? preloads.map(extHostTypeConverters.NotebookRendererScript.from) : []
		};

		//
		let _executeHandler = handler ?? _defaultExecutHandler;
		let _interruptHandler: ((this: vscode.NotebookController, notebook: vscode.NotebookDocument) => void | Thenable<void>) | undefined;
		let _variableProvider: vscode.NotebookVariableProvider | undefined;
		let _variableProviderDisposable: IDisposable | undefined;

		this._proxy.$addKernel(handle, data).catch(err => {
			// this can happen when a kernel with that ID is already registered
			console.log(err);
			isDisposed = true;
		});

		// update: all setters write directly into the dto object
		// and trigger an update. the actual update will only happen
		// once per event loop execution
		let tokenPool = 0;
		const _update = () => {
			consoleObservableLogger.debug('>>> Entering _update()');
			if (isDisposed) {
				return;
			}
			const myToken = ++tokenPool;
			Promise.resolve().then(() => {
				if (myToken === tokenPool) {
					this._proxy.$updateKernel(handle, data);
				}
			});
			consoleObservableLogger.debug('<<< Exiting _update()');
		};

		// notebook documents that are associated to this controller
		const associatedNotebooks = new ResourceMap<boolean>();

		const controller: vscode.NotebookController = {
			get id() { return id; },
			get notebookType() { return data.notebookType; },
			onDidChangeSelectedNotebooks: onDidChangeSelection.event,
			get label() {
				consoleObservableLogger.debug('>>> Entering label()');
				consoleObservableLogger.debug('<<< Exiting label()');
				return data.label;
			},
			set label(value) {
				data.label = value ?? extension.displayName ?? extension.name;
				_update();
			},
			get detail() {
				consoleObservableLogger.debug('>>> Entering detail()');
				consoleObservableLogger.debug('<<< Exiting detail()');
				return data.detail ?? '';
			},
			set detail(value) {
				data.detail = value;
				_update();
			},
			get description() {
				consoleObservableLogger.debug('>>> Entering description()');
				consoleObservableLogger.debug('<<< Exiting description()');
				return data.description ?? '';
			},
			set description(value) {
				data.description = value;
				_update();
			},
			get supportedLanguages() {
				consoleObservableLogger.debug('>>> Entering supportedLanguages()');
				consoleObservableLogger.debug('<<< Exiting supportedLanguages()');
				return data.supportedLanguages;
			},
			set supportedLanguages(value) {
				data.supportedLanguages = value;
				_update();
			},
			get supportsExecutionOrder() {
				consoleObservableLogger.debug('>>> Entering supportsExecutionOrder()');
				consoleObservableLogger.debug('<<< Exiting supportsExecutionOrder()');
				return data.supportsExecutionOrder ?? false;
			},
			set supportsExecutionOrder(value) {
				data.supportsExecutionOrder = value;
				_update();
			},
			get rendererScripts() {
				consoleObservableLogger.debug('>>> Entering rendererScripts()');
				consoleObservableLogger.debug('<<< Exiting rendererScripts()');
				return data.preloads ? data.preloads.map(extHostTypeConverters.NotebookRendererScript.to) : [];
			},
			get executeHandler() {
				consoleObservableLogger.debug('>>> Entering executeHandler()');
				consoleObservableLogger.debug('<<< Exiting executeHandler()');
				return _executeHandler;
			},
			set executeHandler(value) {
				_executeHandler = value ?? _defaultExecutHandler;
			},
			get interruptHandler() {
				consoleObservableLogger.debug('>>> Entering interruptHandler()');
				consoleObservableLogger.debug('<<< Exiting interruptHandler()');
				return _interruptHandler;
			},
			set interruptHandler(value) {
				_interruptHandler = value;
				data.supportsInterrupt = Boolean(value);
				_update();
			},
			set variableProvider(value) {
				consoleObservableLogger.debug(`>>> Entering variableProvider(value=${value})`);
				consoleObservableLogger.debug('>>> Entering variableProvider()');
				checkProposedApiEnabled(extension, 'notebookVariableProvider');
				_variableProviderDisposable?.dispose();
				_variableProvider = value;
				consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.label → ${data.label}`);
				data.hasVariableProvider = !!value;
				_variableProviderDisposable = value?.onDidChangeVariables(e => that._proxy.$variablesUpdated(e.uri));
				consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.detail → ${data.detail}`);
				_update();
				consoleObservableLogger.debug(`variableProvider(value=${value}): data.hasVariableProvider → ${data.hasVariableProvider}`);
				consoleObservableLogger.debug('<<< Exiting variableProvider()');
			},
			get variableProvider() {
				return _variableProvider;
			},
			createNotebookCellExecution(cell) {
				consoleObservableLogger.debug(`>>> Entering createNotebookCellExecution(cell=${cell})`);
				if (isDisposed) {
					consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.description → ${data.description}`);
					throw new Error('notebook controller is DISPOSED');
				}
				if (!associatedNotebooks.has(cell.notebook.uri)) {
					consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.supportedLanguages → ${data.supportedLanguages}`);
					that._logService.trace(`NotebookController[${handle}] NOT associated to notebook, associated to THESE notebooks:`, Array.from(associatedNotebooks.keys()).map(u => u.toString()));
					consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.supportsExecutionOrder → ${data.supportsExecutionOrder}`);
				consoleObservableLogger.debug(`<<< Exiting createNotebookCellExecution(cell=${cell})`);
					throw new Error(`notebook controller is NOT associated to notebook: ${cell.notebook.uri.toString()}`);
				}
				return that._createNotebookCellExecution(cell, createKernelId(extension.identifier, this.id));
			},
			createNotebookExecution(notebook) {
				consoleObservableLogger.debug(`>>> Entering createNotebookExecution(notebook=${notebook})`);
				checkProposedApiEnabled(extension, 'notebookExecution');
				consoleObservableLogger.debug(`createNotebookController(extension=${extension},id=${id},viewType=${viewType},label=${label},handler=${handler},preloads=${preloads}): data.hasVariableProvider → ${data.hasVariableProvider}`);
				if (isDisposed) {
					throw new Error('notebook controller is DISPOSED');
				}
				if (!associatedNotebooks.has(notebook.uri)) {
					that._logService.trace(`NotebookController[${handle}] NOT associated to notebook, associated to THESE notebooks:`, Array.from(associatedNotebooks.keys()).map(u => u.toString()));
				consoleObservableLogger.debug(`<<< Exiting createNotebookExecution(notebook=${notebook})`);
					throw new Error(`notebook controller is NOT associated to notebook: ${notebook.uri.toString()}`);
				}
				return that._createNotebookExecution(notebook, createKernelId(extension.identifier, this.id));
			},
			dispose: () => {
				if (!isDisposed) {
					this._logService.trace(`NotebookController[${handle}], DISPOSED`);
					isDisposed = true;
					this._kernelData.delete(handle);
					onDidChangeSelection.dispose();
					onDidReceiveMessage.dispose();
					_variableProviderDisposable?.dispose();
					this._proxy.$removeKernel(handle);
				}
			},
			// --- priority
			updateNotebookAffinity(notebook, priority) {
				consoleObservableLogger.debug(`>>> Entering updateNotebookAffinity(notebook=${notebook},priority=${priority})`);
				if (priority === NotebookControllerAffinity2.Hidden) {
					// This api only adds an extra enum value, the function is the same, so just gate on the new value being passed
					// for proposedAPI check.
					checkProposedApiEnabled(extension, 'notebookControllerAffinityHidden');
				}
				that._proxy.$updateNotebookPriority(handle, notebook.uri, priority);
				consoleObservableLogger.debug(`<<< Exiting updateNotebookAffinity(notebook=${notebook},priority=${priority})`);
			},
			// --- ipc
			onDidReceiveMessage: onDidReceiveMessage.event,
			postMessage(message, editor) {
				consoleObservableLogger.debug(`>>> Entering postMessage(message=${message},editor=${editor})`);
				checkProposedApiEnabled(extension, 'notebookMessaging');
				consoleObservableLogger.debug(`<<< Exiting postMessage(message=${message},editor=${editor})`);
				return that._proxy.$postMessage(handle, editor && that._extHostNotebook.getIdByEditor(editor), message);
			},
			asWebviewUri(uri: URI) {
				consoleObservableLogger.debug(`>>> Entering asWebviewUri(uri=${uri})`);
				checkProposedApiEnabled(extension, 'notebookMessaging');
				consoleObservableLogger.debug(`<<< Exiting asWebviewUri(uri=${uri})`);
				return asWebviewUri(uri, that._initData.remote);
			},
		};

		this._kernelData.set(handle, {
			extensionId: extension.identifier,
			controller,
			onDidReceiveMessage,
			onDidChangeSelection,
			associatedNotebooks
		});
		return controller;
	}

	getIdByController(controller: vscode.NotebookController) {
		consoleObservableLogger.debug(`>>> Entering getIdByController(controller=${controller})`);
		for (const [_, candidate] of this._kernelData) {
			if (candidate.controller === controller) {
				return createKernelId(candidate.extensionId, controller.id);
			}
		}
		consoleObservableLogger.debug(`<<< Exiting getIdByController(controller=${controller})`);
		return null;
	}

	createNotebookControllerDetectionTask(extension: IExtensionDescription, viewType: string): vscode.NotebookControllerDetectionTask {
		const handle = this._kernelDetectionTaskHandlePool++;
		const that = this;

		this._logService.trace(`NotebookControllerDetectionTask[${handle}], CREATED by ${extension.identifier.value}`);
		this._proxy.$addKernelDetectionTask(handle, viewType);

		const detectionTask: vscode.NotebookControllerDetectionTask = {
			dispose: () => {
				consoleObservableLogger.debug(`>>> Entering createNotebookControllerDetectionTask(extension=${extension},viewType=${viewType})`);
				this._kernelDetectionTask.delete(handle);
				consoleObservableLogger.debug(`<<< Exiting createNotebookControllerDetectionTask(extension=${extension},viewType=${viewType})`);
				that._proxy.$removeKernelDetectionTask(handle);
			}
		};

		this._kernelDetectionTask.set(handle, detectionTask);
		return detectionTask;
	}

	registerKernelSourceActionProvider(extension: IExtensionDescription, viewType: string, provider: vscode.NotebookKernelSourceActionProvider) {
		consoleObservableLogger.debug(`>>> Entering registerKernelSourceActionProvider(extension=${extension},viewType=${viewType},provider=${provider})`);
		const handle = this._kernelSourceActionProviderHandlePool++;
		const eventHandle = typeof provider.onDidChangeNotebookKernelSourceActions === 'function' ? handle : undefined;
		const that = this;

		this._kernelSourceActionProviders.set(handle, provider);
		this._logService.trace(`NotebookKernelSourceActionProvider[${handle}], CREATED by ${extension.identifier.value}`);
		this._proxy.$addKernelSourceActionProvider(handle, handle, viewType);

		let subscription: vscode.Disposable | undefined;
		if (eventHandle !== undefined) {
			subscription = provider.onDidChangeNotebookKernelSourceActions!(_ => this._proxy.$emitNotebookKernelSourceActionsChangeEvent(eventHandle));
		}

		return {
			dispose: () => {
				this._kernelSourceActionProviders.delete(handle);
				that._proxy.$removeKernelSourceActionProvider(handle, handle);
				subscription?.dispose();
			}
		};
		consoleObservableLogger.debug(`<<< Exiting registerKernelSourceActionProvider(extension=${extension},viewType=${viewType},provider=${provider})`);
	}

	async $provideKernelSourceActions(handle: number, token: CancellationToken): Promise<INotebookKernelSourceAction[]> {
		const provider = this._kernelSourceActionProviders.get(handle);
		if (provider) {
			const disposables = new DisposableStore();
			const ret = await provider.provideNotebookKernelSourceActions(token);
			return (ret ?? []).map(item => extHostTypeConverters.NotebookKernelSourceAction.from(item, this._commands.converter, disposables));
		}
		return [];
	}

	$acceptNotebookAssociation(handle: number, uri: UriComponents, value: boolean): void {
		const obj = this._kernelData.get(handle);
		if (obj) {
			// update data structure
			const notebook = this._extHostNotebook.getNotebookDocument(URI.revive(uri))!;
			if (value) {
				obj.associatedNotebooks.set(notebook.uri, true);
			} else {
				obj.associatedNotebooks.delete(notebook.uri);
			}
			this._logService.trace(`NotebookController[${handle}] ASSOCIATE notebook`, notebook.uri.toString(), value);
			// send event
			obj.onDidChangeSelection.fire({
				selected: value,
				notebook: notebook.apiNotebook
			});
		}
		consoleObservableLogger.debug(`<<< Exiting $acceptNotebookAssociation(handle=${handle},uri=${uri},value=${value})`);
	}

	async $executeCells(handle: number, uri: UriComponents, handles: number[]): Promise<void> {
		const obj = this._kernelData.get(handle);
		if (!obj) {
			// extension can dispose kernels in the meantime
			return;
		}
		const document = this._extHostNotebook.getNotebookDocument(URI.revive(uri));
		const cells: vscode.NotebookCell[] = [];
		for (const cellHandle of handles) {
			const cell = document.getCell(cellHandle);
			if (cell) {
				cells.push(cell.apiCell);
			}
		}

		try {
			this._logService.trace(`NotebookController[${handle}] EXECUTE cells`, document.uri.toString(), cells.length);
			await obj.controller.executeHandler.call(obj.controller, cells, document.apiNotebook, obj.controller);
		} catch (err) {
			//
			this._logService.error(`NotebookController[${handle}] execute cells FAILED`, err);
			console.error(err);
		}
	}

	async $cancelCells(handle: number, uri: UriComponents, handles: number[]): Promise<void> {
		const obj = this._kernelData.get(handle);
		if (!obj) {
			// extension can dispose kernels in the meantime
			return;
		}

		// cancel or interrupt depends on the controller. When an interrupt handler is used we
		// don't trigger the cancelation token of executions.
		const document = this._extHostNotebook.getNotebookDocument(URI.revive(uri));
		if (obj.controller.interruptHandler) {
			await obj.controller.interruptHandler.call(obj.controller, document.apiNotebook);

		} else {
			for (const cellHandle of handles) {
				const cell = document.getCell(cellHandle);
				if (cell) {
					this._activeExecutions.get(cell.uri)?.cancel();
				}
			}
		}

		if (obj.controller.interruptHandler) {
			// If we're interrupting all cells, we also need to cancel the notebook level execution.
			const items = this._activeNotebookExecutions.get(document.uri);
			this._activeNotebookExecutions.delete(document.uri);
			if (handles.length && Array.isArray(items) && items.length) {
				items.forEach(d => d.dispose());
			}
		}
	}

	private id = 0;
	private variableStore: Record<string, vscode.Variable> = {};

	async $provideVariables(handle: number, requestId: string, notebookUri: UriComponents, parentId: number | undefined, kind: 'named' | 'indexed', start: number, token: CancellationToken): Promise<void> {
		const obj = this._kernelData.get(handle);
		if (!obj) {
			return;
		}

		const document = this._extHostNotebook.getNotebookDocument(URI.revive(notebookUri));
		const variableProvider = obj.controller.variableProvider;
		if (!variableProvider) {
			return;
		}

		let parent: vscode.Variable | undefined = undefined;
		if (parentId !== undefined) {
			parent = this.variableStore[parentId];
			if (!parent) {
				// request for unknown parent
				return;
			}
		} else {
			// root request, clear store
			this.variableStore = {};
		}


		const requestKind = kind === 'named' ? NotebookVariablesRequestKind.Named : NotebookVariablesRequestKind.Indexed;
		const variableResults = variableProvider.provideVariables(document.apiNotebook, parent, requestKind, start, token);

		let resultCount = 0;
		for await (const result of variableResults) {
			consoleObservableLogger.debug(`>>> Entering await(variableResults=${variableResults})`);
			if (token.isCancellationRequested) {
				return;
			}
			const variable = {
				id: this.id++,
				name: result.variable.name,
				value: result.variable.value,
				type: result.variable.type,
				interfaces: result.variable.interfaces,
				language: result.variable.language,
				expression: result.variable.expression,
				hasNamedChildren: result.hasNamedChildren,
				indexedChildrenCount: result.indexedChildrenCount,
				extensionId: obj.extensionId.value,
			};
			this.variableStore[variable.id] = result.variable;
			this._proxy.$receiveVariable(requestId, variable);

			if (resultCount++ >= variablePageSize) {
				consoleObservableLogger.debug(`<<< Exiting await(variableResults=${variableResults})`);
				return;
			}
		}
	}

	$acceptKernelMessageFromRenderer(handle: number, editorId: string, message: unknown): void {
		const obj = this._kernelData.get(handle);
		if (!obj) {
			// extension can dispose kernels in the meantime
			return;
		}

		const editor = this._extHostNotebook.getEditorById(editorId);
		obj.onDidReceiveMessage.fire(Object.freeze({ editor: editor.apiEditor, message }));
	}


	// ---

	_createNotebookCellExecution(cell: vscode.NotebookCell, controllerId: string): vscode.NotebookCellExecution {
		if (cell.index < 0) {
			consoleObservableLogger.debug(`>>> Entering _createNotebookCellExecution(cell=${cell},controllerId=${controllerId})`);
			consoleObservableLogger.debug(`<<< Exiting _createNotebookCellExecution(cell=${cell},controllerId=${controllerId})`);
			throw new Error('CANNOT execute cell that has been REMOVED from notebook');
		}
		const notebook = this._extHostNotebook.getNotebookDocument(cell.notebook.uri);
		consoleObservableLogger.debug(`_createNotebookCellExecution(cell=${cell},controllerId=${controllerId}): notebook → ${notebook}`);
		const cellObj = notebook.getCellFromApiCell(cell);
		consoleObservableLogger.debug(`_createNotebookCellExecution(cell=${cell},controllerId=${controllerId}): cellObj → ${cellObj}`);
		if (!cellObj) {
			throw new Error('invalid cell');
		}
		if (this._activeExecutions.has(cellObj.uri)) {
			throw new Error(`duplicate execution for ${cellObj.uri}`);
		}
		const execution = new NotebookCellExecutionTask(controllerId, cellObj, this._proxy);
		consoleObservableLogger.debug(`_createNotebookCellExecution(cell=${cell},controllerId=${controllerId}): execution → ${execution}`);
		this._activeExecutions.set(cellObj.uri, execution);
		const listener = execution.onDidChangeState(() => {
			if (execution.state === NotebookCellExecutionTaskState.Resolved) {
				execution.dispose();
				listener.dispose();
				this._activeExecutions.delete(cellObj.uri);
			}
		});
		consoleObservableLogger.debug(`_createNotebookCellExecution(cell=${cell},controllerId=${controllerId}): listener → ${listener}`);
		return execution.asApiObject();
	}

	// ---

	_createNotebookExecution(nb: vscode.NotebookDocument, controllerId: string): vscode.NotebookExecution {
		const notebook = this._extHostNotebook.getNotebookDocument(nb.uri);
		consoleObservableLogger.debug(`_createNotebookExecution(nb=${nb},controllerId=${controllerId}): notebook → ${notebook}`);
		const runningCell = nb.getCells().find(cell => {
			consoleObservableLogger.debug(`>>> Entering _createNotebookExecution(nb=${nb},controllerId=${controllerId})`);
			const apiCell = notebook.getCellFromApiCell(cell);
			return apiCell && this._activeExecutions.has(apiCell.uri);
		});
		if (runningCell) {
			throw new Error(`duplicate cell execution for ${runningCell.document.uri}`);
		}
		if (this._activeNotebookExecutions.has(notebook.uri)) {
			throw new Error(`duplicate notebook execution for ${notebook.uri}`);
		}
		const execution = new NotebookExecutionTask(controllerId, notebook, this._proxy);
		const listener = execution.onDidChangeState(() => {
			if (execution.state === NotebookExecutionTaskState.Resolved) {
				execution.dispose();
				listener.dispose();
				this._activeNotebookExecutions.delete(notebook.uri);
			}
		});
		this._activeNotebookExecutions.set(notebook.uri, [execution, listener]);
		consoleObservableLogger.debug(`_createNotebookExecution(nb=${nb},controllerId=${controllerId}): listener → ${listener}`);
		consoleObservableLogger.debug(`_createNotebookExecution(nb=${nb},controllerId=${controllerId}): execution → ${execution}`);
		return execution.asApiObject();
	}
}


enum NotebookCellExecutionTaskState {
	Init,
	Started,
	Resolved
}

class NotebookCellExecutionTask extends Disposable {
	private static HANDLE = 0;
	private _handle = NotebookCellExecutionTask.HANDLE++;

	private _onDidChangeState = this._register(new Emitter<void>());
	readonly onDidChangeState = this._onDidChangeState.event;

	private _state = NotebookCellExecutionTaskState.Init;
	get state(): NotebookCellExecutionTaskState { return this._state; }

	private readonly _tokenSource = this._register(new CancellationTokenSource());

	private readonly _collector: TimeoutBasedCollector<ICellExecuteUpdateDto>;

	private _executionOrder: number | undefined;

	constructor(
		controllerId: string,
		private readonly _cell: ExtHostCell,
		private readonly _proxy: MainThreadNotebookKernelsShape
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(controllerId=${controllerId},_cell=${_cell},_proxy=${_proxy})`);

		this._collector = new TimeoutBasedCollector(10, updates => this.update(updates));

		this._executionOrder = _cell.internalMetadata.executionOrder;
		this._proxy.$createExecution(this._handle, controllerId, this._cell.notebook.uri, this._cell.handle);
	}

	cancel(): void {
		consoleObservableLogger.debug('>>> Entering cancel()');
		this._tokenSource.cancel();
		consoleObservableLogger.debug('<<< Exiting cancel()');
	}

	private async updateSoon(update: ICellExecuteUpdateDto): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateSoon(update=${update})`);
		await this._collector.addItem(update);
		consoleObservableLogger.debug(`<<< Exiting updateSoon(update=${update})`);
	}

	private async update(update: ICellExecuteUpdateDto | ICellExecuteUpdateDto[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering update(update=${update})`);
		const updates = Array.isArray(update) ? update : [update];
		consoleObservableLogger.debug(`update(update=${update}): updates → ${updates}`);
		return this._proxy.$updateExecution(this._handle, new SerializableObjectWithBuffers(updates));
	}

	private verifyStateForOutput() {
		consoleObservableLogger.debug('>>> Entering verifyStateForOutput()');
		if (this._state === NotebookCellExecutionTaskState.Init) {
			throw new Error('Must call start before modifying cell output');
		}

		if (this._state === NotebookCellExecutionTaskState.Resolved) {
			consoleObservableLogger.debug('<<< Exiting verifyStateForOutput()');
			throw new Error('Cannot modify cell output after calling resolve');
		}
	}

	private cellIndexToHandle(cellOrCellIndex: vscode.NotebookCell | undefined): number {
		let cell: ExtHostCell | undefined = this._cell;
		if (cellOrCellIndex) {
			consoleObservableLogger.debug(`>>> Entering cellIndexToHandle(cellOrCellIndex=${cellOrCellIndex})`);
			consoleObservableLogger.debug(`<<< Exiting cellIndexToHandle(cellOrCellIndex=${cellOrCellIndex})`);
			cell = this._cell.notebook.getCellFromApiCell(cellOrCellIndex);
		}
		if (!cell) {
			throw new Error('INVALID cell');
		}
		return cell.handle;
	}

	private validateAndConvertOutputs(items: vscode.NotebookCellOutput[]): NotebookOutputDto[] {
		consoleObservableLogger.debug(`>>> Entering validateAndConvertOutputs(items=${items})`);
		return items.map(output => {
			const newOutput = NotebookCellOutput.ensureUniqueMimeTypes(output.items, true);
			if (newOutput === output.items) {
				consoleObservableLogger.debug(`<<< Exiting validateAndConvertOutputs(items=${items})`);
				consoleObservableLogger.debug(`validateAndConvertOutputs(items=${items}): newOutput → ${newOutput}`);
				return extHostTypeConverters.NotebookCellOutput.from(output);
			}
			return extHostTypeConverters.NotebookCellOutput.from({
				items: newOutput,
				id: output.id,
				metadata: output.metadata
			});
		});
	}

	private async updateOutputs(outputs: vscode.NotebookCellOutput | vscode.NotebookCellOutput[], cell: vscode.NotebookCell | undefined, append: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateOutputs(outputs=${outputs},cell=${cell},append=${append})`);
		const handle = this.cellIndexToHandle(cell);
		consoleObservableLogger.debug(`updateOutputs(outputs=${outputs},cell=${cell},append=${append}): handle → ${handle}`);
		const outputDtos = this.validateAndConvertOutputs(asArray(outputs));
		consoleObservableLogger.debug(`updateOutputs(outputs=${outputs},cell=${cell},append=${append}): outputDtos → ${outputDtos}`);
		consoleObservableLogger.debug(`<<< Exiting updateOutputs(outputs=${outputs},cell=${cell},append=${append})`);
		return this.updateSoon(
			{
				editType: CellExecutionUpdateType.Output,
				cellHandle: handle,
				append,
				outputs: outputDtos
			});
	}

	private async updateOutputItems(items: vscode.NotebookCellOutputItem | vscode.NotebookCellOutputItem[], output: vscode.NotebookCellOutput, append: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering updateOutputItems(items=${items},output=${output},append=${append})`);
		items = NotebookCellOutput.ensureUniqueMimeTypes(asArray(items), true);
		consoleObservableLogger.debug(`updateOutputItems(items=${items},output=${output},append=${append}): items → ${items}`);
		return this.updateSoon({
			editType: CellExecutionUpdateType.OutputItems,
			items: items.map(extHostTypeConverters.NotebookCellOutputItem.from),
			outputId: output.id,
			append
		});
	}

	asApiObject(): vscode.NotebookCellExecution {
		const that = this;
		const result: vscode.NotebookCellExecution = {
			get token() { return that._tokenSource.token; },
			get cell() { return that._cell.apiCell; },
			get executionOrder() { return that._executionOrder; },
			set executionOrder(v: number | undefined) {
				consoleObservableLogger.debug('>>> Entering asApiObject()');
				that._executionOrder = v;
				that.update([{
					editType: CellExecutionUpdateType.ExecutionState,
					executionOrder: that._executionOrder
				}]);
				consoleObservableLogger.debug('<<< Exiting asApiObject()');
				consoleObservableLogger.debug(`>>> Entering executionOrder(v=${v})`);
			},

			start(startTime?: number): void {
				if (that._state === NotebookCellExecutionTaskState.Resolved || that._state === NotebookCellExecutionTaskState.Started) {
					consoleObservableLogger.debug(`>>> Entering start(startTime=${startTime})`);
					consoleObservableLogger.debug(`<<< Exiting start(startTime=${startTime})`);
					throw new Error('Cannot call start again');
				}

				that._state = NotebookCellExecutionTaskState.Started;
				that._onDidChangeState.fire();

				that.update({
					editType: CellExecutionUpdateType.ExecutionState,
					runStartTime: startTime
				});
			},

			end(success: boolean | undefined, endTime?: number, executionError?: vscode.CellExecutionError): void {
				if (that._state === NotebookCellExecutionTaskState.Resolved) {
					consoleObservableLogger.debug(`>>> Entering end(success=${success},endTime=${endTime},executionError=${executionError})`);
					consoleObservableLogger.debug(`<<< Exiting end(success=${success},endTime=${endTime},executionError=${executionError})`);
					throw new Error('Cannot call resolve twice');
				}

				that._state = NotebookCellExecutionTaskState.Resolved;
				that._onDidChangeState.fire();

				// The last update needs to be ordered correctly and applied immediately,
				// so we use updateSoon and immediately flush.
				that._collector.flush();

				const error = createSerializeableError(executionError);

				that._proxy.$completeExecution(that._handle, new SerializableObjectWithBuffers({
					runEndTime: endTime,
					lastRunSuccess: success,
					error
				}));
			},

			clearOutput(cell?: vscode.NotebookCell): Thenable<void> {
				consoleObservableLogger.debug(`>>> Entering clearOutput(cell=${cell})`);
				that.verifyStateForOutput();
				consoleObservableLogger.debug(`<<< Exiting clearOutput(cell=${cell})`);
				return that.updateOutputs([], cell, false);
			},

			appendOutput(outputs: vscode.NotebookCellOutput | vscode.NotebookCellOutput[], cell?: vscode.NotebookCell): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering appendOutput(outputs=${outputs},cell=${cell})`);
				that.verifyStateForOutput();
				consoleObservableLogger.debug(`<<< Exiting appendOutput(outputs=${outputs},cell=${cell})`);
				return that.updateOutputs(outputs, cell, true);
			},

			replaceOutput(outputs: vscode.NotebookCellOutput | vscode.NotebookCellOutput[], cell?: vscode.NotebookCell): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering replaceOutput(outputs=${outputs},cell=${cell})`);
				that.verifyStateForOutput();
				consoleObservableLogger.debug(`<<< Exiting replaceOutput(outputs=${outputs},cell=${cell})`);
				return that.updateOutputs(outputs, cell, false);
			},

			appendOutputItems(items: vscode.NotebookCellOutputItem | vscode.NotebookCellOutputItem[], output: vscode.NotebookCellOutput): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering appendOutputItems(items=${items},output=${output})`);
				that.verifyStateForOutput();
				consoleObservableLogger.debug(`<<< Exiting appendOutputItems(items=${items},output=${output})`);
				return that.updateOutputItems(items, output, true);
			},

			replaceOutputItems(items: vscode.NotebookCellOutputItem | vscode.NotebookCellOutputItem[], output: vscode.NotebookCellOutput): Promise<void> {
				consoleObservableLogger.debug(`>>> Entering replaceOutputItems(items=${items},output=${output})`);
				that.verifyStateForOutput();
				consoleObservableLogger.debug(`<<< Exiting replaceOutputItems(items=${items},output=${output})`);
				return that.updateOutputItems(items, output, false);
			}
		};
		consoleObservableLogger.info(`asApiObject()=: database operation took ${Date.now() - startTime} ms`);
		return Object.freeze(result);
	}
}

function createSerializeableError(executionError: vscode.CellExecutionError | undefined) {
	consoleObservableLogger.debug(`>>> Entering createSerializeableError(executionError=${executionError})`);
	const convertRange = (range: vscode.Range | undefined) => (range ? {
		startLineNumber: range.start.line,
		startColumn: range.start.character,
		endLineNumber: range.end.line,
		endColumn: range.end.character
	} : undefined);

	const convertStackFrame = (frame: vscode.CellErrorStackFrame) => ({
		uri: frame.uri,
		position: frame.position,
		label: frame.label
	});

	const error = executionError ? {
		name: executionError.name,
		message: executionError.message,
		stack: executionError.stack instanceof Array
			? executionError.stack.map(frame => convertStackFrame(frame))
			: executionError.stack,
		location: convertRange(executionError.location),
		uri: executionError.uri
	} : undefined;
	consoleObservableLogger.debug(`<<< Exiting createSerializeableError(executionError=${executionError})`);
	return error;
}

enum NotebookExecutionTaskState {
	Init,
	Started,
	Resolved
}


class NotebookExecutionTask extends Disposable {
	private static HANDLE = 0;
	private _handle = NotebookExecutionTask.HANDLE++;

	private _onDidChangeState = this._register(new Emitter<void>());
	readonly onDidChangeState = this._onDidChangeState.event;

	private _state = NotebookExecutionTaskState.Init;
	get state(): NotebookExecutionTaskState { return this._state; }

	private readonly _tokenSource = this._register(new CancellationTokenSource());

	constructor(
		controllerId: string,
		private readonly _notebook: ExtHostNotebookDocument,
		private readonly _proxy: MainThreadNotebookKernelsShape
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(controllerId=${controllerId},_notebook=${_notebook},_proxy=${_proxy})`);

		this._proxy.$createNotebookExecution(this._handle, controllerId, this._notebook.uri);
		consoleObservableLogger.debug(`<<< Exiting constructor(controllerId=${controllerId},_notebook=${_notebook},_proxy=${_proxy})`);
	}

	cancel(): void {
		this._tokenSource.cancel();
	}
	asApiObject(): vscode.NotebookExecution {
		const result: vscode.NotebookExecution = {
			start: () => {
				if (this._state === NotebookExecutionTaskState.Resolved || this._state === NotebookExecutionTaskState.Started) {
					throw new Error('Cannot call start again');
				}

				this._state = NotebookExecutionTaskState.Started;
				this._onDidChangeState.fire();

				this._proxy.$beginNotebookExecution(this._handle);
			},

			end: () => {
				if (this._state === NotebookExecutionTaskState.Resolved) {
					throw new Error('Cannot call resolve twice');
				}

				this._state = NotebookExecutionTaskState.Resolved;
				this._onDidChangeState.fire();

				this._proxy.$completeNotebookExecution(this._handle);
			},

		};
		return Object.freeze(result);
	}
}

class TimeoutBasedCollector<T> {
	private batch: T[] = [];
	private startedTimer = Date.now();
	private currentDeferred: DeferredPromise<void> | undefined;

	constructor(
		private readonly delay: number,
		private readonly callback: (items: T[]) => Promise<void>) { }

	addItem(item: T): Promise<void> {
		this.batch.push(item);
		if (!this.currentDeferred) {
			consoleObservableLogger.debug(`>>> Entering addItem(item=${item})`);
			this.currentDeferred = new DeferredPromise<void>();
			this.startedTimer = Date.now();
			timeout(this.delay).then(() => {
				return this.flush();
			consoleObservableLogger.debug(`<<< Exiting addItem(item=${item})`);
			});
		}
		consoleObservableLogger.info(`addItem(item)=${item}: database operation took ${Date.now() - startTime} ms`);
		const startTime: number = Date.now();

		// This can be called by the extension repeatedly for a long time before the timeout is able to run.
		// Force a flush after the delay.
		if (Date.now() - this.startedTimer > this.delay) {
			return this.flush();
		}

		return this.currentDeferred.p;
	}

	flush(): Promise<void> {
		if (this.batch.length === 0 || !this.currentDeferred) {
			consoleObservableLogger.debug('>>> Entering flush()');
			consoleObservableLogger.debug('<<< Exiting flush()');
			return Promise.resolve();
		}

		const deferred = this.currentDeferred;
		this.currentDeferred = undefined;
		const batch = this.batch;
		consoleObservableLogger.debug(`flush(): this.currentDeferred → ${this.currentDeferred}`);
		this.batch = [];
		return this.callback(batch)
			.finally(() => deferred.complete());
	}
}

export function createKernelId(extensionIdentifier: ExtensionIdentifier, id: string): string {
	consoleObservableLogger.debug(`>>> Entering createKernelId(extensionIdentifier=${extensionIdentifier},id=${id})`);
	consoleObservableLogger.debug(`<<< Exiting createKernelId(extensionIdentifier=${extensionIdentifier},id=${id})`);
	return `${extensionIdentifier.value}/${id}`;
}
