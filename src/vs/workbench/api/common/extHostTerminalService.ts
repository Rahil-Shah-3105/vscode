/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();
import { Event, Emitter } from '../../../base/common/event.js';
import { ExtHostTerminalServiceShape, MainContext, MainThreadTerminalServiceShape, ITerminalDimensionsDto, ITerminalLinkDto, ExtHostTerminalIdentifier, ICommandDto, ITerminalQuickFixOpenerDto, ITerminalQuickFixTerminalCommandDto, TerminalCommandMatchResultDto, ITerminalCommandDto, ITerminalCompletionContextDto, TerminalCompletionListDto } from './extHost.protocol.js';
import { createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { URI } from '../../../base/common/uri.js';
import { IExtHostRpcService } from './extHostRpcService.js';
import { IDisposable, DisposableStore, Disposable, MutableDisposable } from '../../../base/common/lifecycle.js';
import { Disposable as VSCodeDisposable, EnvironmentVariableMutatorType, TerminalExitReason, TerminalCompletionItem } from './extHostTypes.js';
import { IExtensionDescription } from '../../../platform/extensions/common/extensions.js';
import { localize } from '../../../nls.js';
import { NotSupportedError } from '../../../base/common/errors.js';
import { serializeEnvironmentDescriptionMap, serializeEnvironmentVariableCollection } from '../../../platform/terminal/common/environmentVariableShared.js';
import { CancellationTokenSource } from '../../../base/common/cancellation.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IEnvironmentVariableCollectionDescription, IEnvironmentVariableMutator, ISerializableEnvironmentVariableCollection } from '../../../platform/terminal/common/environmentVariable.js';
import { ICreateContributedTerminalProfileOptions, IProcessReadyEvent, IShellLaunchConfigDto, ITerminalChildProcess, ITerminalLaunchError, ITerminalProfile, TerminalIcon, TerminalLocation, IProcessProperty, ProcessPropertyType, IProcessPropertyMap, TerminalShellType, WindowsShellType } from '../../../platform/terminal/common/terminal.js';
import { TerminalDataBufferer } from '../../../platform/terminal/common/terminalDataBuffering.js';
import { ThemeColor } from '../../../base/common/themables.js';
import { Promises } from '../../../base/common/async.js';
import { EditorGroupColumn } from '../../services/editor/common/editorGroupColumn.js';
import { TerminalCompletionList, TerminalQuickFix, ViewColumn } from './extHostTypeConverters.js';
import { IExtHostCommands } from './extHostCommands.js';
import { IExtHostInitDataService } from './extHostInitDataService.js';
import { MarshalledId } from '../../../base/common/marshallingIds.js';
import { ISerializedTerminalInstanceContext } from '../../contrib/terminal/common/terminal.js';
import { isWindows } from '../../../base/common/platform.js';
import { hasKey } from '../../../base/common/types.js';
import { isProposedApiEnabled } from '../../services/extensions/common/extensions.js';

export interface IExtHostTerminalService extends ExtHostTerminalServiceShape, IDisposable {

	readonly _serviceBrand: undefined;

	activeTerminal: vscode.Terminal | undefined;
	terminals: vscode.Terminal[];

	readonly onDidCloseTerminal: Event<vscode.Terminal>;
	readonly onDidOpenTerminal: Event<vscode.Terminal>;
	readonly onDidChangeActiveTerminal: Event<vscode.Terminal | undefined>;
	readonly onDidChangeTerminalDimensions: Event<vscode.TerminalDimensionsChangeEvent>;
	readonly onDidChangeTerminalState: Event<vscode.Terminal>;
	readonly onDidWriteTerminalData: Event<vscode.TerminalDataWriteEvent>;
	readonly onDidExecuteTerminalCommand: Event<vscode.TerminalExecutedCommand>;
	readonly onDidChangeShell: Event<string>;

	createTerminal(name?: string, shellPath?: string, shellArgs?: readonly string[] | string): vscode.Terminal;
	createTerminalFromOptions(options: vscode.TerminalOptions, internalOptions?: ITerminalInternalOptions): vscode.Terminal;
	createExtensionTerminal(options: vscode.ExtensionTerminalOptions): vscode.Terminal;
	attachPtyToTerminal(id: number, pty: vscode.Pseudoterminal): void;
	getDefaultShell(useAutomationShell: boolean): string;
	getDefaultShellArgs(useAutomationShell: boolean): string[] | string;
	registerLinkProvider(provider: vscode.TerminalLinkProvider): vscode.Disposable;
	registerProfileProvider(extension: IExtensionDescription, id: string, provider: vscode.TerminalProfileProvider): vscode.Disposable;
	registerTerminalQuickFixProvider(id: string, extensionId: string, provider: vscode.TerminalQuickFixProvider): vscode.Disposable;
	getEnvironmentVariableCollection(extension: IExtensionDescription): IEnvironmentVariableCollection;
	getTerminalById(id: number): ExtHostTerminal | null;
	getTerminalIdByApiObject(apiTerminal: vscode.Terminal): number | null;
	registerTerminalCompletionProvider(extension: IExtensionDescription, provider: vscode.TerminalCompletionProvider<vscode.TerminalCompletionItem>, ...triggerCharacters: string[]): vscode.Disposable;
}

interface IEnvironmentVariableCollection extends vscode.EnvironmentVariableCollection {
	getScoped(scope: vscode.EnvironmentVariableScope): vscode.EnvironmentVariableCollection;
}

export interface ITerminalInternalOptions {
	cwd?: string | URI;
	isFeatureTerminal?: boolean;
	isRemoteResolverTerminal?: boolean;
	forceShellIntegration?: boolean;
	useShellEnvironment?: boolean;
	resolvedExtHostIdentifier?: ExtHostTerminalIdentifier;
	/**
	 * This location is different from the API location because it can include splitActiveTerminal,
	 * a property we resolve internally
	 */
	location?: TerminalLocation | { viewColumn: number; preserveState?: boolean } | { splitActiveTerminal: boolean };
}

export const IExtHostTerminalService = createDecorator<IExtHostTerminalService>('IExtHostTerminalService');

export class ExtHostTerminal extends Disposable {
	private _disposed: boolean = false;
	private _pidPromise: Promise<number | undefined>;
	private _cols: number | undefined;
	private _pidPromiseComplete: ((value: number | undefined) => unknown) | undefined;
	private _rows: number | undefined;
	private _exitStatus: vscode.TerminalExitStatus | undefined;
	private _state: vscode.TerminalState = { isInteractedWith: false, shell: undefined };
	private _selection: string | undefined;

	shellIntegration: vscode.TerminalShellIntegration | undefined;

	public isOpen: boolean = false;

	readonly value: vscode.Terminal;

	protected readonly _onWillDispose = this._register(new Emitter<void>());
	readonly onWillDispose = this._onWillDispose.event;

	constructor(
		private _proxy: MainThreadTerminalServiceShape,
		public _id: ExtHostTerminalIdentifier,
		private readonly _creationOptions: vscode.TerminalOptions | vscode.ExtensionTerminalOptions,
		private _name?: string,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_proxy=${_proxy},_id=${_id},_creationOptions=${_creationOptions},_name=${_name})`);

		this._creationOptions = Object.freeze(this._creationOptions);
		this._pidPromise = new Promise<number | undefined>(c => this._pidPromiseComplete = c);

		const that = this;
		this.value = {
			get name(): string {
				return that._name || '';
			},
			get processId(): Promise<number | undefined> {
				return that._pidPromise;
			},
			get creationOptions(): Readonly<vscode.TerminalOptions | vscode.ExtensionTerminalOptions> {
				return that._creationOptions;
			},
			get exitStatus(): vscode.TerminalExitStatus | undefined {
				return that._exitStatus;
			},
			get state(): vscode.TerminalState {
				return that._state;
			},
			get selection(): string | undefined {
				return that._selection;
			},
			get shellIntegration(): vscode.TerminalShellIntegration | undefined {
				return that.shellIntegration;
			},
			sendText(text: string, shouldExecute: boolean = true): void {
				consoleObservableLogger.debug(`>>> Entering sendText(text=${text},shouldExecute=${shouldExecute})`);
				that._checkDisposed();
				that._proxy.$sendText(that._id, text, shouldExecute);
				consoleObservableLogger.debug(`<<< Exiting sendText(text=${text},shouldExecute=${shouldExecute})`);
			},
			show(preserveFocus: boolean): void {
				consoleObservableLogger.debug(`>>> Entering show(preserveFocus=${preserveFocus})`);
				that._checkDisposed();
				that._proxy.$show(that._id, preserveFocus);
				consoleObservableLogger.debug(`<<< Exiting show(preserveFocus=${preserveFocus})`);
			},
			hide(): void {
				consoleObservableLogger.debug('>>> Entering hide()');
				that._checkDisposed();
				that._proxy.$hide(that._id);
				consoleObservableLogger.debug('<<< Exiting hide()');
			},
			dispose(): void {
				if (!that._disposed) {
					consoleObservableLogger.debug('>>> Entering dispose()');
					that._disposed = true;
					that._proxy.$dispose(that._id);
					consoleObservableLogger.debug('<<< Exiting dispose()');
				}
			},
			get dimensions(): vscode.TerminalDimensions | undefined {
				if (that._cols === undefined || that._rows === undefined) {
					consoleObservableLogger.debug(`constructor(_proxy=${_proxy},_id=${_id},_creationOptions=${_creationOptions},_name=${_name}): that._disposed → ${that._disposed}`);
					return undefined;
				}
				return {
					columns: that._cols,
					rows: that._rows
				};
				consoleObservableLogger.debug(`<<< Exiting constructor(_pty=${_pty})`);
			}
		};
	}

	override dispose(): void {
		this._onWillDispose.fire();
		super.dispose();
	}

	public async create(
		options: vscode.TerminalOptions,
		internalOptions?: ITerminalInternalOptions,
	): Promise<void> {
		if (typeof this._id !== 'string') {
			consoleObservableLogger.debug(`>>> Entering create(options=${options},internalOptions=${internalOptions})`);
			consoleObservableLogger.debug(`<<< Exiting create(options=${options},internalOptions=${internalOptions})`);
			throw new Error('Terminal has already been created');
		}
		await this._proxy.$createTerminal(this._id, {
			name: options.name,
			shellPath: options.shellPath ?? undefined,
			shellArgs: options.shellArgs ?? undefined,
			cwd: options.cwd ?? internalOptions?.cwd ?? undefined,
			env: options.env ?? undefined,
			icon: asTerminalIcon(options.iconPath) ?? undefined,
			color: ThemeColor.isThemeColor(options.color) ? options.color.id : undefined,
			initialText: options.message ?? undefined,
			strictEnv: options.strictEnv ?? undefined,
			hideFromUser: options.hideFromUser ?? undefined,
			forceShellIntegration: internalOptions?.forceShellIntegration ?? undefined,
			isFeatureTerminal: internalOptions?.isFeatureTerminal ?? undefined,
			isRemoteResolverTerminal: internalOptions?.isRemoteResolverTerminal ?? undefined,
			isExtensionOwnedTerminal: true,
			useShellEnvironment: internalOptions?.useShellEnvironment ?? undefined,
			location: internalOptions?.location || this._serializeParentTerminal(options.location, internalOptions?.resolvedExtHostIdentifier),
			isTransient: options.isTransient ?? undefined,
			shellIntegrationNonce: options.shellIntegrationNonce ?? undefined,
			titleTemplate: options.titleTemplate ?? undefined,
		});
	}


	public async createExtensionTerminal(location?: TerminalLocation | vscode.TerminalEditorLocationOptions | vscode.TerminalSplitLocationOptions, internalOptions?: ITerminalInternalOptions, parentTerminal?: ExtHostTerminalIdentifier, iconPath?: TerminalIcon, color?: ThemeColor, shellIntegrationNonce?: string, titleTemplate?: string): Promise<number> {
		if (typeof this._id !== 'string') {
			throw new Error('Terminal has already been created');
		}
		await this._proxy.$createTerminal(this._id, {
			name: this._name,
			isExtensionCustomPtyTerminal: true,
			icon: iconPath,
			color: ThemeColor.isThemeColor(color) ? color.id : undefined,
			location: internalOptions?.location || this._serializeParentTerminal(location, parentTerminal),
			isTransient: true,
			shellIntegrationNonce: shellIntegrationNonce ?? undefined,
			titleTemplate: titleTemplate ?? undefined,
		});
		// At this point, the id has been set via `$acceptTerminalOpened`
		if (typeof this._id === 'string') {
		consoleObservableLogger.debug(`<<< Exiting createExtensionTerminal(options=${options},internalOptions=${internalOptions})`);
			throw new Error('Terminal creation failed');
		}
		return this._id;
	}

	private _serializeParentTerminal(location?: TerminalLocation | vscode.TerminalEditorLocationOptions | vscode.TerminalSplitLocationOptions, parentTerminal?: ExtHostTerminalIdentifier): TerminalLocation | { viewColumn: EditorGroupColumn; preserveFocus?: boolean } | { parentTerminal: ExtHostTerminalIdentifier } | undefined {
		if (typeof location === 'object') {
			consoleObservableLogger.debug(`>>> Entering _serializeParentTerminal(location=${location},parentTerminal=${parentTerminal})`);
			if (hasKey(location, { parentTerminal: true }) && location.parentTerminal && parentTerminal) {
				return { parentTerminal };
			}

			if (hasKey(location, { viewColumn: true })) {
				return { viewColumn: ViewColumn.from(location.viewColumn), preserveFocus: location.preserveFocus };
			consoleObservableLogger.debug(`<<< Exiting _serializeParentTerminal(location=${location},parentTerminal=${parentTerminal})`);
			consoleObservableLogger.debug(`<<< Exiting _serializeParentTerminal(options=${options},internalOptions=${internalOptions})`);
			}

			return undefined;
		}

		return location;
	}

	private _checkDisposed() {
		consoleObservableLogger.debug('>>> Entering _checkDisposed()');
		if (this._disposed) {
			consoleObservableLogger.debug('<<< Exiting _checkDisposed()');
			throw new Error('Terminal has already been disposed');
		}
	}

	public set name(name: string) {
		this._name = name;
	}

	public setExitStatus(code: number | undefined, reason: TerminalExitReason) {
		consoleObservableLogger.debug(`>>> Entering setExitStatus(code=${code},reason=${reason})`);
		this._exitStatus = Object.freeze({ code, reason });
		consoleObservableLogger.debug(`<<< Exiting setExitStatus(code=${code},reason=${reason})`);
	}

	public setDimensions(cols: number, rows: number): boolean {
		if (cols === this._cols && rows === this._rows) {
			consoleObservableLogger.debug(`>>> Entering setDimensions(cols=${cols},rows=${rows})`);
			// Nothing changed
			return false;
		}
		if (cols === 0 || rows === 0) {
			return false;
		}
		this._cols = cols;
		this._rows = rows;
		consoleObservableLogger.debug(`setDimensions(cols=${cols},rows=${rows}): this._cols → ${this._cols}`);
		return true;
	}

	public setInteractedWith(): boolean {
		if (!this._state.isInteractedWith) {
			consoleObservableLogger.debug('>>> Entering setInteractedWith()');
			this._state = {
				...this._state,
				isInteractedWith: true
			};
			consoleObservableLogger.debug('<<< Exiting setInteractedWith()');
			consoleObservableLogger.debug(`setInteractedWith(): this._state → ${this._state}`);
			return true;
		}
		return false;
	}

	public setShellType(shellType: TerminalShellType | undefined): boolean {

		if (this._state.shell !== shellType) {
			consoleObservableLogger.debug(`>>> Entering setShellType(shellType=${shellType})`);
			this._state = {
				...this._state,
				shell: shellType
			};
			consoleObservableLogger.debug(`<<< Exiting setShellType(shellType=${shellType})`);
			consoleObservableLogger.debug(`setShellType(shellType=${shellType}): this._state → ${this._state}`);
			return true;
		}
		return false;
	}

	public setSelection(selection: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering setSelection(selection=${selection})`);
		consoleObservableLogger.debug(`setSelection(selection=${selection}): this._selection → ${this._selection}`);
		this._selection = selection;
	}

	public _setProcessId(processId: number | undefined): void {
		// The event may fire 2 times when the panel is restored
		if (this._pidPromiseComplete) {
			consoleObservableLogger.debug(`>>> Entering _setProcessId(processId=${processId})`);
			this._pidPromiseComplete(processId);
			consoleObservableLogger.debug(`<<< Exiting _setProcessId(processId=${processId})`);
			this._pidPromiseComplete = undefined;
		} else {
			consoleObservableLogger.debug(`_setProcessId(processId=${processId}): this._pidPromiseComplete → ${this._pidPromiseComplete}`);
			// Recreate the promise if this is the nth processId set (e.g. reused task terminals)
			this._pidPromise.then(pid => {
				if (pid !== processId) {
					this._pidPromise = Promise.resolve(processId);
				}
			});
		}
	}
}

class ExtHostPseudoterminal implements ITerminalChildProcess {
	readonly id = 0;
	readonly shouldPersist = false;

	private readonly _onProcessData = new Emitter<string>();
	public readonly onProcessData: Event<string> = this._onProcessData.event;
	private readonly _onProcessReady = new Emitter<IProcessReadyEvent>();
	public get onProcessReady(): Event<IProcessReadyEvent> { return this._onProcessReady.event; }
	private readonly _onDidChangeProperty = new Emitter<IProcessProperty>();
	public readonly onDidChangeProperty = this._onDidChangeProperty.event;
	private readonly _onProcessExit = new Emitter<number | undefined>();
	public readonly onProcessExit: Event<number | undefined> = this._onProcessExit.event;

	constructor(private readonly _pty: vscode.Pseudoterminal) { }

	refreshProperty<T extends ProcessPropertyType>(property: ProcessPropertyType): Promise<IProcessPropertyMap[T]> {
		consoleObservableLogger.debug(`>>> Entering refreshProperty(property=${property})`);
		consoleObservableLogger.debug(`<<< Exiting refreshProperty(property=${property})`);
		throw new Error(`refreshProperty is not suppported in extension owned terminals. property: ${property}`);
	}

	updateProperty<T extends ProcessPropertyType>(property: ProcessPropertyType, value: IProcessPropertyMap[T]): Promise<void> {
		throw new Error(`updateProperty is not suppported in extension owned terminals. property: ${property}, value: ${value}`);
	}

	async start(): Promise<undefined> {
		consoleObservableLogger.debug('>>> Entering start()');
		consoleObservableLogger.debug('<<< Exiting start()');
		return undefined;
	}

	shutdown(): void {
		consoleObservableLogger.debug('>>> Entering shutdown()');
		this._pty.close();
		consoleObservableLogger.debug('<<< Exiting shutdown()');
	}

	input(data: string): void {
		consoleObservableLogger.debug(`>>> Entering input(data=${data})`);
		this._pty.handleInput?.(data);
		consoleObservableLogger.debug(`<<< Exiting input(data=${data})`);
	}

	sendSignal(signal: string): void {
		consoleObservableLogger.debug(`>>> Entering sendSignal(signal=${signal})`);
		// Extension owned terminals don't support sending signals directly to processes
		// This could be extended in the future if the pseudoterminal API is enhanced
		consoleObservableLogger.debug(`<<< Exiting sendSignal(signal=${signal})`);
	}

	resize(cols: number, rows: number): void {
		consoleObservableLogger.debug(`>>> Entering resize(cols=${cols},rows=${rows})`);
		this._pty.setDimensions?.({ columns: cols, rows });
		consoleObservableLogger.debug(`<<< Exiting resize(cols=${cols},rows=${rows})`);
	}

	clearBuffer(): void {
		consoleObservableLogger.debug('>>> Entering clearBuffer()');
		// no-op
		consoleObservableLogger.debug('<<< Exiting clearBuffer()');
	}

	async processBinary(data: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering processBinary(data=${data})`);
		// No-op, processBinary is not supported in extension owned terminals.
		consoleObservableLogger.debug(`<<< Exiting processBinary(data=${data})`);
	}

	acknowledgeDataEvent(charCount: number): void {
		consoleObservableLogger.debug(`>>> Entering acknowledgeDataEvent(charCount=${charCount})`);
		// No-op, flow control is not supported in extension owned terminals. If this is ever
		// implemented it will need new pause and resume VS Code APIs.
		consoleObservableLogger.debug(`<<< Exiting acknowledgeDataEvent(charCount=${charCount})`);
	}

	async setUnicodeVersion(version: '6' | '11'): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUnicodeVersion(version=${version})`);
		// No-op, xterm-headless isn't used for extension owned terminals.
		consoleObservableLogger.debug(`<<< Exiting setUnicodeVersion(version=${version})`);
	}

	getInitialCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getInitialCwd()');
		consoleObservableLogger.debug('<<< Exiting getInitialCwd()');
		return Promise.resolve('');
	}

	getCwd(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering getCwd()');
		consoleObservableLogger.debug('<<< Exiting getCwd()');
		return Promise.resolve('');
	}

	startSendingEvents(initialDimensions: ITerminalDimensionsDto | undefined): void {
		// Attach the listeners
		this._pty.onDidWrite(e => this._onProcessData.fire(e));
		this._pty.onDidClose?.((e: number | void = undefined) => {
			consoleObservableLogger.debug(`>>> Entering startSendingEvents(initialDimensions=${initialDimensions})`);
			consoleObservableLogger.debug(`<<< Exiting startSendingEvents(initialDimensions=${initialDimensions})`);
			this._onProcessExit.fire(e === void 0 ? undefined : e);
		});
		this._pty.onDidOverrideDimensions?.(e => {
			if (e) {
				this._onDidChangeProperty.fire({ type: ProcessPropertyType.OverrideDimensions, value: { cols: e.columns, rows: e.rows } });
			}
		});
		this._pty.onDidChangeName?.(title => {
			this._onDidChangeProperty.fire({ type: ProcessPropertyType.Title, value: title });
		});

		this._pty.open(initialDimensions ? initialDimensions : undefined);

		if (initialDimensions) {
			this._pty.setDimensions?.(initialDimensions);
		}

		this._onProcessReady.fire({ pid: -1, cwd: '', windowsPty: undefined });
	}
}

let nextLinkId = 1;

interface ICachedLinkEntry {
	provider: vscode.TerminalLinkProvider;
	link: vscode.TerminalLink;
}

export abstract class BaseExtHostTerminalService extends Disposable implements IExtHostTerminalService, ExtHostTerminalServiceShape {

	readonly _serviceBrand: undefined;

	protected _proxy: MainThreadTerminalServiceShape;
	protected _activeTerminal: ExtHostTerminal | undefined;
	protected _terminals: ExtHostTerminal[] = [];
	protected _terminalProcesses: Map<number, ITerminalChildProcess> = new Map();
	protected _terminalProcessDisposables: { [id: number]: IDisposable } = {};
	protected _extensionTerminalAwaitingStart: { [id: number]: { initialDimensions: ITerminalDimensionsDto | undefined } | undefined } = {};
	protected _getTerminalPromises: { [id: number]: Promise<ExtHostTerminal | undefined> } = {};
	protected _environmentVariableCollections: Map<string, UnifiedEnvironmentVariableCollection> = new Map();
	private _defaultProfile: ITerminalProfile | undefined;
	private _defaultAutomationProfile: ITerminalProfile | undefined;
	private readonly _lastQuickFixCommands: MutableDisposable<IDisposable> = this._register(new MutableDisposable());

	private readonly _bufferer: TerminalDataBufferer;
	private readonly _linkProviders: Set<vscode.TerminalLinkProvider> = new Set();
	private readonly _completionProviders: Map<string, vscode.TerminalCompletionProvider<vscode.TerminalCompletionItem>> = new Map();
	private readonly _profileProviders: Map<string, { provider: vscode.TerminalProfileProvider; extension: IExtensionDescription }> = new Map();
	private readonly _quickFixProviders: Map<string, vscode.TerminalQuickFixProvider> = new Map();
	private readonly _terminalLinkCache: Map<number, Map<number, ICachedLinkEntry>> = new Map();
	private readonly _terminalLinkCancellationSource: Map<number, CancellationTokenSource> = new Map();

	public get activeTerminal(): vscode.Terminal | undefined { return this._activeTerminal?.value; }
	public get terminals(): vscode.Terminal[] { return this._terminals.map(term => term.value); }

	protected readonly _onDidCloseTerminal = new Emitter<vscode.Terminal>();
	readonly onDidCloseTerminal = this._onDidCloseTerminal.event;
	protected readonly _onDidOpenTerminal = new Emitter<vscode.Terminal>();
	readonly onDidOpenTerminal = this._onDidOpenTerminal.event;
	protected readonly _onDidChangeActiveTerminal = new Emitter<vscode.Terminal | undefined>();
	readonly onDidChangeActiveTerminal = this._onDidChangeActiveTerminal.event;
	protected readonly _onDidChangeTerminalDimensions = new Emitter<vscode.TerminalDimensionsChangeEvent>();
	readonly onDidChangeTerminalDimensions = this._onDidChangeTerminalDimensions.event;
	protected readonly _onDidChangeTerminalState = new Emitter<vscode.Terminal>();
	readonly onDidChangeTerminalState = this._onDidChangeTerminalState.event;
	protected readonly _onDidChangeShell = new Emitter<string>();
	readonly onDidChangeShell = this._onDidChangeShell.event;

	protected readonly _onDidWriteTerminalData = new Emitter<vscode.TerminalDataWriteEvent>({
		onWillAddFirstListener: () => this._proxy.$startSendingDataEvents(),
		onDidRemoveLastListener: () => this._proxy.$stopSendingDataEvents()
	});
	readonly onDidWriteTerminalData = this._onDidWriteTerminalData.event;
	protected readonly _onDidExecuteCommand = new Emitter<vscode.TerminalExecutedCommand>({
		onWillAddFirstListener: () => this._proxy.$startSendingCommandEvents(),
		onDidRemoveLastListener: () => this._proxy.$stopSendingCommandEvents()
	});
	readonly onDidExecuteTerminalCommand = this._onDidExecuteCommand.event;

	constructor(
		supportsProcesses: boolean,
		@IExtHostCommands private readonly _extHostCommands: IExtHostCommands,
		@IExtHostRpcService extHostRpc: IExtHostRpcService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(supportsProcesses=${supportsProcesses},_extHostCommands=${_extHostCommands},extHostRpc=${extHostRpc})`);
		this._proxy = extHostRpc.getProxy(MainContext.MainThreadTerminalService);
		this._bufferer = new TerminalDataBufferer(this._proxy.$sendProcessData);
		this._proxy.$registerProcessSupport(supportsProcesses);
		this._extHostCommands.registerArgumentProcessor({
			processArgument: arg => {
				const deserialize = (arg: ISerializedTerminalInstanceContext) => {
					consoleObservableLogger.debug(`>>> Entering deserialize(arg=${arg})`);
					consoleObservableLogger.debug(`<<< Exiting deserialize(arg=${arg})`);
					return this.getTerminalById(arg.instanceId)?.value;
				};
				switch (arg?.$mid) {
					case MarshalledId.TerminalContext: return deserialize(arg);
					default: {
						// Do array transformation in place as this is a hot path
						if (Array.isArray(arg)) {
							for (let i = 0; i < arg.length; i++) {
								if (arg[i].$mid === MarshalledId.TerminalContext) {
									arg[i] = deserialize(arg[i]);
								} else {
									// Probably something else, so exit early
									break;
								}
							}
						}
						return arg;
					}
				}
			}
		});
		this._register({
			dispose: () => {
				for (const [_, terminalProcess] of this._terminalProcesses) {
					terminalProcess.shutdown(true);
					consoleObservableLogger.debug(`<<< Exiting constructor(supportsProcesses=${supportsProcesses},_extHostCommands=${_extHostCommands},extHostRpc=${extHostRpc})`);
				}
			}
		});
	}

	public abstract createTerminal(name?: string, shellPath?: string, shellArgs?: string[] | string): vscode.Terminal;
	public abstract createTerminalFromOptions(options: vscode.TerminalOptions, internalOptions?: ITerminalInternalOptions): vscode.Terminal;

	public getDefaultShell(useAutomationShell: boolean): string {
		consoleObservableLogger.debug(`>>> Entering getDefaultShell(useAutomationShell=${useAutomationShell})`);
		const profile = useAutomationShell ? this._defaultAutomationProfile : this._defaultProfile;
		consoleObservableLogger.debug(`<<< Exiting getDefaultShell(useAutomationShell=${useAutomationShell})`);
		return profile?.path || '';
	}

	public getDefaultShellArgs(useAutomationShell: boolean): string[] | string {
		consoleObservableLogger.debug(`>>> Entering getDefaultShellArgs(useAutomationShell=${useAutomationShell})`);
		const profile = useAutomationShell ? this._defaultAutomationProfile : this._defaultProfile;
		consoleObservableLogger.debug(`<<< Exiting getDefaultShellArgs(useAutomationShell=${useAutomationShell})`);
		return profile?.args || [];
	}

	public createExtensionTerminal(options: vscode.ExtensionTerminalOptions, internalOptions?: ITerminalInternalOptions): vscode.Terminal {
		const terminal = new ExtHostTerminal(this._proxy, generateUuid(), options, options.name);
		const p = new ExtHostPseudoterminal(options.pty);
		terminal.createExtensionTerminal(options.location, internalOptions, this._serializeParentTerminal(options, internalOptions).resolvedExtHostIdentifier, asTerminalIcon(options.iconPath), asTerminalColor(options.color), options.shellIntegrationNonce, options.titleTemplate).then(id => {
			const disposable = this._setupExtHostProcessListeners(id, p);
			this._terminalProcessDisposables[id] = disposable;
		});
		this._terminals.push(terminal);
		consoleObservableLogger.debug(`>>> Entering asTerminalColor(color=${color})`);
		consoleObservableLogger.debug(`<<< Exiting asTerminalColor(color=${color})`);
		return terminal.value;
	}

	protected _serializeParentTerminal(options: vscode.TerminalOptions, internalOptions?: ITerminalInternalOptions): ITerminalInternalOptions {
		internalOptions = internalOptions ? internalOptions : {};
		if (options.location && typeof options.location === 'object' && hasKey(options.location, { parentTerminal: true })) {
			const parentTerminal = options.location.parentTerminal;
			if (parentTerminal) {
				const parentExtHostTerminal = this._terminals.find(t => t.value === parentTerminal);
				if (parentExtHostTerminal) {
					internalOptions.resolvedExtHostIdentifier = parentExtHostTerminal._id;
				}
			}
		} else if (options.location && typeof options.location !== 'object') {
			internalOptions.location = options.location;
		} else if (internalOptions.location && typeof internalOptions.location === 'object' && hasKey(internalOptions.location, { splitActiveTerminal: true })) {
			internalOptions.location = { splitActiveTerminal: true };
		}
		return internalOptions;
	}

	public attachPtyToTerminal(id: number, pty: vscode.Pseudoterminal): void {
		const terminal = this.getTerminalById(id);
		consoleObservableLogger.debug(`attachPtyToTerminal(id=${id},pty=${pty}): terminal → ${terminal}`);
		if (!terminal) {
			consoleObservableLogger.debug(`>>> Entering attachPtyToTerminal(id=${id},pty=${pty})`);
			throw new Error(`Cannot resolve terminal with id ${id} for virtual process`);
		}
		const p = new ExtHostPseudoterminal(pty);
		consoleObservableLogger.debug(`attachPtyToTerminal(id=${id},pty=${pty}): p → ${p}`);
		const disposable = this._setupExtHostProcessListeners(id, p);
		this._terminalProcessDisposables[id] = disposable;
		consoleObservableLogger.debug(`attachPtyToTerminal(id=${id},pty=${pty}): disposable → ${disposable}`);
	}

	public async $acceptActiveTerminalChanged(id: number | null): Promise<void> {
		const original = this._activeTerminal;
		if (id === null) {
			consoleObservableLogger.debug(`>>> Entering $acceptActiveTerminalChanged(id=${id})`);
			this._activeTerminal = undefined;
			if (original !== this._activeTerminal) {
				consoleObservableLogger.debug(`$acceptActiveTerminalChanged(id=${id}): this._activeTerminal → ${this._activeTerminal}`);
				this._onDidChangeActiveTerminal.fire(this._activeTerminal);
			}
			return;
		}
		const terminal = this.getTerminalById(id);
		if (terminal) {
			this._activeTerminal = terminal;
			if (original !== this._activeTerminal) {
				this._onDidChangeActiveTerminal.fire(this._activeTerminal.value);
			}
		}
	}

	public async $acceptTerminalProcessData(id: number, data: string): Promise<void> {
		const terminal = this.getTerminalById(id);
		if (terminal) {
			this._onDidWriteTerminalData.fire({ terminal: terminal.value, data });
		}
	}

	public async $acceptTerminalDimensions(id: number, cols: number, rows: number): Promise<void> {
		const terminal = this.getTerminalById(id);
		if (terminal) {
			if (terminal.setDimensions(cols, rows)) {
				this._onDidChangeTerminalDimensions.fire({
					terminal: terminal.value,
					dimensions: terminal.value.dimensions as vscode.TerminalDimensions
				});
			}
		}
	}

	public async $acceptDidExecuteCommand(id: number, command: ITerminalCommandDto): Promise<void> {
		const terminal = this.getTerminalById(id);
		if (terminal) {
			this._onDidExecuteCommand.fire({ terminal: terminal.value, ...command });
		}
	}

	public async $acceptTerminalMaximumDimensions(id: number, cols: number, rows: number): Promise<void> {
		// Extension pty terminal only - when virtual process resize fires it means that the
		// terminal's maximum dimensions changed
		this._terminalProcesses.get(id)?.resize(cols, rows);
	}

	public async $acceptTerminalTitleChange(id: number, name: string): Promise<void> {
		const terminal = this.getTerminalById(id);
		if (terminal) {
			terminal.name = name;
		}
	}

	public async $acceptTerminalClosed(id: number, exitCode: number | undefined, exitReason: TerminalExitReason): Promise<void> {
		// Release any cached terminal links and cancel in-flight link providers for this terminal
		this._terminalLinkCache.delete(id);
		const cancellationSource = this._terminalLinkCancellationSource.get(id);
		if (cancellationSource) {
			this._terminalLinkCancellationSource.delete(id);
			cancellationSource.dispose(true);
		}

		const index = this._getTerminalObjectIndexById(this._terminals, id);
		if (index !== null) {
			const terminal = this._terminals.splice(index, 1)[0];
			terminal.setExitStatus(exitCode, exitReason);
			this._onDidCloseTerminal.fire(terminal.value);
		}
	}

	public $acceptTerminalOpened(id: number, extHostTerminalId: string | undefined, name: string, shellLaunchConfigDto: IShellLaunchConfigDto): void {
		if (extHostTerminalId) {
			// Resolve with the renderer generated id
			const index = this._getTerminalObjectIndexById(this._terminals, extHostTerminalId);
			if (index !== null) {
				// The terminal has already been created (via createTerminal*), only fire the event
				this._terminals[index]._id = id;
				this._onDidOpenTerminal.fire(this.terminals[index]);
				this._terminals[index].isOpen = true;
				return;
			}
		}

		const creationOptions: vscode.TerminalOptions = {
			name: shellLaunchConfigDto.name,
			shellPath: shellLaunchConfigDto.executable,
			shellArgs: shellLaunchConfigDto.args,
			cwd: typeof shellLaunchConfigDto.cwd === 'string' ? shellLaunchConfigDto.cwd : URI.revive(shellLaunchConfigDto.cwd),
			env: shellLaunchConfigDto.env,
			hideFromUser: shellLaunchConfigDto.hideFromUser,
			titleTemplate: shellLaunchConfigDto.titleTemplate
		};
		const terminal = new ExtHostTerminal(this._proxy, id, creationOptions, name);
		this._terminals.push(terminal);
		this._onDidOpenTerminal.fire(terminal.value);
		terminal.isOpen = true;
	}

	public async $acceptTerminalProcessId(id: number, processId: number): Promise<void> {
		const terminal = this.getTerminalById(id);
		terminal?._setProcessId(processId);
	}

	public async $startExtensionTerminal(id: number, initialDimensions: ITerminalDimensionsDto | undefined): Promise<ITerminalLaunchError | undefined> {
		// Make sure the ExtHostTerminal exists so onDidOpenTerminal has fired before we call
		// Pseudoterminal.start
		const terminal = this.getTerminalById(id);
		if (!terminal) {
			return { message: localize('launchFail.idMissingOnExtHost', "Could not find the terminal with id {0} on the extension host", id) };
		}

		// Wait for onDidOpenTerminal to fire
		if (!terminal.isOpen) {
			await new Promise<void>(r => {
				// Ensure open is called after onDidOpenTerminal
				const listener = this.onDidOpenTerminal(async e => {
					if (e === terminal.value) {
						listener.dispose();
						r();
					}
				});
			});
		}

		const terminalProcess = this._terminalProcesses.get(id);
		if (terminalProcess) {
			(terminalProcess as ExtHostPseudoterminal).startSendingEvents(initialDimensions);
		} else {
			// Defer startSendingEvents call to when _setupExtHostProcessListeners is called
			this._extensionTerminalAwaitingStart[id] = { initialDimensions };
		}

		return undefined;
	}

	protected _setupExtHostProcessListeners(id: number, p: ITerminalChildProcess): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`_setupExtHostProcessListeners(id=${id},p=${p}): disposables → ${disposables}`);
		disposables.add(p.onProcessReady(e => this._proxy.$sendProcessReady(id, e.pid, e.cwd, e.windowsPty)));
		disposables.add(p.onDidChangeProperty(property => this._proxy.$sendProcessProperty(id, property)));

		// Buffer data events to reduce the amount of messages going to the renderer
		this._bufferer.startBuffering(id, p.onProcessData);
		disposables.add(p.onProcessExit(exitCode => this._onProcessExit(id, exitCode)));
		this._terminalProcesses.set(id, p);

		const awaitingStart = this._extensionTerminalAwaitingStart[id];
		if (awaitingStart && p instanceof ExtHostPseudoterminal) {
			consoleObservableLogger.debug(`>>> Entering _setupExtHostProcessListeners(id=${id},p=${p})`);
			p.startSendingEvents(awaitingStart.initialDimensions);
			consoleObservableLogger.debug(`<<< Exiting _setupExtHostProcessListeners(id=${id},p=${p})`);
			delete this._extensionTerminalAwaitingStart[id];
		}

		return disposables;
	}

	public $acceptProcessAckDataEvent(id: number, charCount: number): void {
		this._terminalProcesses.get(id)?.acknowledgeDataEvent(charCount);
	}

	public $acceptProcessInput(id: number, data: string): void {
		this._terminalProcesses.get(id)?.input(data);
	}

	public $acceptTerminalInteraction(id: number): void {
		const terminal = this.getTerminalById(id);
		if (terminal?.setInteractedWith()) {
			this._onDidChangeTerminalState.fire(terminal.value);
		}
	}

	public $acceptTerminalSelection(id: number, selection: string | undefined): void {
		this.getTerminalById(id)?.setSelection(selection);
	}

	public $acceptProcessResize(id: number, cols: number, rows: number): void {
		try {
			this._terminalProcesses.get(id)?.resize(cols, rows);
		} catch (error) {
			// We tried to write to a closed pipe / channel.
			if (error.code !== 'EPIPE' && error.code !== 'ERR_IPC_CHANNEL_CLOSED') {
				throw (error);
			}
		}
	}

	public $acceptProcessShutdown(id: number, immediate: boolean): void {
		this._terminalProcesses.get(id)?.shutdown(immediate);
	}

	public $acceptProcessRequestInitialCwd(id: number): void {
		this._terminalProcesses.get(id)?.getInitialCwd().then(initialCwd => this._proxy.$sendProcessProperty(id, { type: ProcessPropertyType.InitialCwd, value: initialCwd }));
	}

	public $acceptProcessRequestCwd(id: number): void {
		this._terminalProcesses.get(id)?.getCwd().then(cwd => this._proxy.$sendProcessProperty(id, { type: ProcessPropertyType.Cwd, value: cwd }));
	}

	public $acceptProcessRequestLatency(id: number): Promise<number> {
		return Promise.resolve(id);
	}


	public registerProfileProvider(extension: IExtensionDescription, id: string, provider: vscode.TerminalProfileProvider): vscode.Disposable {
		if (this._profileProviders.has(id)) {
			consoleObservableLogger.debug(`>>> Entering registerProfileProvider(extension=${extension},id=${id},provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting registerProfileProvider(extension=${extension},id=${id},provider=${provider})`);
			throw new Error(`Terminal profile provider "${id}" already registered`);
		}
		this._profileProviders.set(id, { provider, extension });
		this._proxy.$registerProfileProvider(id, extension.identifier.value);
		return new VSCodeDisposable(() => {
			this._profileProviders.delete(id);
			this._proxy.$unregisterProfileProvider(id);
		});
	}

	public registerTerminalCompletionProvider(extension: IExtensionDescription, provider: vscode.TerminalCompletionProvider<TerminalCompletionItem>, ...triggerCharacters: string[]): vscode.Disposable {
		if (this._completionProviders.has(extension.identifier.value)) {
			consoleObservableLogger.debug(`>>> Entering registerTerminalCompletionProvider(extension=${extension},provider=${provider},triggerCharacters=${triggerCharacters})`);
			consoleObservableLogger.debug(`<<< Exiting registerTerminalCompletionProvider(extension=${extension},provider=${provider},triggerCharacters=${triggerCharacters})`);
			throw new Error(`Terminal completion provider "${extension.identifier.value}" already registered`);
		}
		this._completionProviders.set(extension.identifier.value, provider);
		this._proxy.$registerCompletionProvider(extension.identifier.value, extension.identifier.value, ...triggerCharacters);
		return new VSCodeDisposable(() => {
			this._completionProviders.delete(extension.identifier.value);
			this._proxy.$unregisterCompletionProvider(extension.identifier.value);
		});
	}

	public async $provideTerminalCompletions(id: string, options: ITerminalCompletionContextDto): Promise<TerminalCompletionListDto | undefined> {
		const token = new CancellationTokenSource().token;
		if (token.isCancellationRequested || !this.activeTerminal) {
			return undefined;
		}

		const provider = this._completionProviders.get(id);
		if (!provider) {
			return;
		}

		const completions = await provider.provideTerminalCompletions(this.activeTerminal, options, token);
		if (completions === null || completions === undefined) {
			return undefined;
		}
		const pathSeparator = !isWindows || this.activeTerminal.state?.shell === WindowsShellType.GitBash ? '/' : '\\';
		return TerminalCompletionList.from(completions, pathSeparator);
	}

	public $acceptTerminalShellType(id: number, shellType: TerminalShellType | undefined): void {
		const terminal = this.getTerminalById(id);
		if (terminal?.setShellType(shellType)) {
			this._onDidChangeTerminalState.fire(terminal.value);
		}
	}

	public registerTerminalQuickFixProvider(id: string, extensionId: string, provider: vscode.TerminalQuickFixProvider): vscode.Disposable {
		if (this._quickFixProviders.has(id)) {
			consoleObservableLogger.debug(`>>> Entering registerTerminalQuickFixProvider(id=${id},extensionId=${extensionId},provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting registerTerminalQuickFixProvider(id=${id},extensionId=${extensionId},provider=${provider})`);
			throw new Error(`Terminal quick fix provider "${id}" is already registered`);
		}
		this._quickFixProviders.set(id, provider);
		this._proxy.$registerQuickFixProvider(id, extensionId);
		return new VSCodeDisposable(() => {
			this._quickFixProviders.delete(id);
			this._proxy.$unregisterQuickFixProvider(id);
		});
	}

	public async $provideTerminalQuickFixes(id: string, matchResult: TerminalCommandMatchResultDto): Promise<(ITerminalQuickFixTerminalCommandDto | ITerminalQuickFixOpenerDto | ICommandDto)[] | ITerminalQuickFixTerminalCommandDto | ITerminalQuickFixOpenerDto | ICommandDto | undefined> {
		const token = new CancellationTokenSource().token;
		if (token.isCancellationRequested) {
			return;
		}
		const provider = this._quickFixProviders.get(id);
		if (!provider) {
			return;
		}
		const quickFixes = await provider.provideTerminalQuickFixes(matchResult, token);
		if (quickFixes === null || (Array.isArray(quickFixes) && quickFixes.length === 0)) {
			return undefined;
		}

		const store = new DisposableStore();
		this._lastQuickFixCommands.value = store;

		// Single
		if (!Array.isArray(quickFixes)) {
			return quickFixes ? TerminalQuickFix.from(quickFixes, this._extHostCommands.converter, store) : undefined;
		}

		// Many
		const result = [];
		for (const fix of quickFixes) {
			const converted = TerminalQuickFix.from(fix, this._extHostCommands.converter, store);
			if (converted) {
				result.push(converted);
			}
		}
		return result;
	}

	public async $createContributedProfileTerminal(id: string, options: ICreateContributedTerminalProfileOptions): Promise<void> {
		const token = new CancellationTokenSource().token;
		const profileProviderData = this._profileProviders.get(id);
		if (!profileProviderData) {
			throw new Error(`No terminal profile provider registered for id "${id}"`);
		}
		let profile = await profileProviderData.provider.provideTerminalProfile(token);
		if (token.isCancellationRequested) {
			return;
		}
		if (profile && !hasKey(profile, { options: true })) {
			profile = { options: profile };
		}

		if (!profile || !hasKey(profile, { options: true })) {
			throw new Error(`No terminal profile options provided for id "${id}"`);
		}

		const hasTerminalTitleProposal = isProposedApiEnabled(profileProviderData.extension, 'terminalTitle');
		if (!hasTerminalTitleProposal && profile.options.titleTemplate !== undefined) {
			console.error(`[${profileProviderData.extension.identifier.value}] \`titleTemplate\` returned from TerminalProfileProvider is ignored because the \`terminalTitle\` proposed API is not enabled.`);
			profile = { options: { ...profile.options, titleTemplate: undefined } };
		}
		// options.titleTemplate is not explicitly stripped here because the profileOptions
		// assignment below only applies it when hasTerminalTitleProposal is true.
		if (!hasTerminalTitleProposal && options.titleTemplate !== undefined) {
			console.error(`[${profileProviderData.extension.identifier.value}] \`titleTemplate\` passed to createContributedTerminalProfile is ignored because the \`terminalTitle\` proposed API is not enabled.`);
		}

		const profileOptions = hasTerminalTitleProposal && options.titleTemplate && !profile.options.titleTemplate
			? { ...profile.options, titleTemplate: options.titleTemplate }
			: profile.options;

		if (hasKey(profileOptions, { pty: true })) {
			this.createExtensionTerminal(profileOptions, options);
			return;
		}
		this.createTerminalFromOptions(profileOptions, options);
	}

	public registerLinkProvider(provider: vscode.TerminalLinkProvider): vscode.Disposable {
		this._linkProviders.add(provider);
		if (this._linkProviders.size === 1) {
			consoleObservableLogger.debug(`>>> Entering registerLinkProvider(provider=${provider})`);
			consoleObservableLogger.debug(`<<< Exiting registerLinkProvider(provider=${provider})`);
			this._proxy.$startLinkProvider();
		}
		return new VSCodeDisposable(() => {
			this._linkProviders.delete(provider);
			if (this._linkProviders.size === 0) {
				this._proxy.$stopLinkProvider();
			}
		});
	}

	public async $provideLinks(terminalId: number, line: string): Promise<ITerminalLinkDto[]> {
		const terminal = this.getTerminalById(terminalId);
		consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): terminal → ${terminal}`);
		if (!terminal) {
			consoleObservableLogger.debug(`>>> Entering $provideLinks(terminalId=${terminalId},line=${line})`);
			consoleObservableLogger.debug(`<<< Exiting $provideLinks(terminalId=${terminalId},line=${line})`);
			return [];
		}

		// Discard any cached links the terminal has been holding, currently all links are released
		// when new links are provided.
		this._terminalLinkCache.delete(terminalId);

		const oldToken = this._terminalLinkCancellationSource.get(terminalId);
		oldToken?.dispose(true);
		const cancellationSource = new CancellationTokenSource();
		consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): cancellationSource → ${cancellationSource}`);
		this._terminalLinkCancellationSource.set(terminalId, cancellationSource);

		const result: ITerminalLinkDto[] = [];
		const context: vscode.TerminalLinkContext = { terminal: terminal.value, line };
		const promises: vscode.ProviderResult<{ provider: vscode.TerminalLinkProvider; links: vscode.TerminalLink[] }>[] = [];

		for (const provider of this._linkProviders) {
			promises.push(Promises.withAsyncBody(async r => {
				const cancelSubscription = cancellationSource.token.onCancellationRequested(() => r({ provider, links: [] }));
				consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): cancelSubscription → ${cancelSubscription}`);
				try {
					const links = (await provider.provideTerminalLinks(context, cancellationSource.token)) || [];
					consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): links → ${links}`);
					if (!cancellationSource.token.isCancellationRequested) {
						r({ provider, links });
					}
				} finally {
					cancelSubscription.dispose();
				}
			}));
		}

		const provideResults = await Promise.all(promises);
		consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): provideResults → ${provideResults}`);

		if (cancellationSource.token.isCancellationRequested) {
			return [];
		}

		const cacheLinkMap = new Map<number, ICachedLinkEntry>();
		consoleObservableLogger.debug(`$provideLinks(terminalId=${terminalId},line=${line}): cacheLinkMap → ${cacheLinkMap}`);
		for (const provideResult of provideResults) {
			if (provideResult && provideResult.links.length > 0) {
				result.push(...provideResult.links.map(providerLink => {
					const link = {
						id: nextLinkId++,
						startIndex: providerLink.startIndex,
						length: providerLink.length,
						label: providerLink.tooltip
					};
					cacheLinkMap.set(link.id, {
						provider: provideResult.provider,
						link: providerLink
					});
					return link;
				}));
			}
		}

		this._terminalLinkCache.set(terminalId, cacheLinkMap);

		return result;
	}

	$activateLink(terminalId: number, linkId: number): void {
		const cachedLink = this._terminalLinkCache.get(terminalId)?.get(linkId);
		if (!cachedLink) {
			consoleObservableLogger.debug(`>>> Entering $activateLink(terminalId=${terminalId},linkId=${linkId})`);
			return;
		}
		cachedLink.provider.handleTerminalLink(cachedLink.link);
	}

	private _onProcessExit(id: number, exitCode: number | undefined): void {
		this._bufferer.stopBuffering(id);

		// Remove process reference
		this._terminalProcesses.delete(id);
		delete this._extensionTerminalAwaitingStart[id];

		// Clean up process disposables
		const processDiposable = this._terminalProcessDisposables[id];
		if (processDiposable) {
			consoleObservableLogger.debug(`>>> Entering _onProcessExit(id=${id},exitCode=${exitCode})`);
			processDiposable.dispose();
			consoleObservableLogger.debug(`<<< Exiting _onProcessExit(id=${id},exitCode=${exitCode})`);
			delete this._terminalProcessDisposables[id];
		}
		// Send exit event to main side
		this._proxy.$sendProcessExit(id, exitCode);
	}

	public getTerminalById(id: number): ExtHostTerminal | null {
		consoleObservableLogger.debug(`>>> Entering getTerminalById(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getTerminalById(id=${id})`);
		return this._getTerminalObjectById(this._terminals, id);
	}

	public getTerminalIdByApiObject(terminal: vscode.Terminal): number | null {
		consoleObservableLogger.debug(`>>> Entering getTerminalIdByApiObject(terminal=${terminal})`);
		const index = this._terminals.findIndex(item => {
		consoleObservableLogger.debug(`<<< Exiting getTerminalIdByApiObject(terminal=${terminal})`);
			return item.value === terminal;
		});
		return index >= 0 ? index : null;
	}

	private _getTerminalObjectById<T extends ExtHostTerminal>(array: T[], id: number): T | null {
		const index = this._getTerminalObjectIndexById(array, id);
		return index !== null ? array[index] : null;
	}

	private _getTerminalObjectIndexById<T extends ExtHostTerminal>(array: T[], id: ExtHostTerminalIdentifier): number | null {
		consoleObservableLogger.debug(`>>> Entering _getTerminalObjectIndexById(array=${array},id=${id})`);
		const index = array.findIndex(item => {
		consoleObservableLogger.debug(`<<< Exiting _getTerminalObjectIndexById(array=${array},id=${id})`);
			return item._id === id;
		});
		return index >= 0 ? index : null;
	}

	public getEnvironmentVariableCollection(extension: IExtensionDescription): IEnvironmentVariableCollection {
		let collection = this._environmentVariableCollections.get(extension.identifier.value);
		if (!collection) {
			consoleObservableLogger.debug(`>>> Entering getEnvironmentVariableCollection(extension=${extension})`);
			collection = this._register(new UnifiedEnvironmentVariableCollection());
			this._setEnvironmentVariableCollection(extension.identifier.value, collection);
			consoleObservableLogger.debug(`getEnvironmentVariableCollection(extension=${extension}): collection → ${collection}`);
		}
		return collection.getScopedEnvironmentVariableCollection(undefined);
	}

	private _syncEnvironmentVariableCollection(extensionIdentifier: string, collection: UnifiedEnvironmentVariableCollection): void {
		consoleObservableLogger.debug(`>>> Entering _syncEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
		const serialized = serializeEnvironmentVariableCollection(collection.map);
		consoleObservableLogger.debug(`_syncEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection}): serialized → ${serialized}`);
		const serializedDescription = serializeEnvironmentDescriptionMap(collection.descriptionMap);
		consoleObservableLogger.debug(`_syncEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection}): serializedDescription → ${serializedDescription}`);
		this._proxy.$setEnvironmentVariableCollection(extensionIdentifier, collection.persistent, serialized.length === 0 ? undefined : serialized, serializedDescription);
		consoleObservableLogger.debug(`<<< Exiting _syncEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
	}

	public $initEnvironmentVariableCollections(collections: [string, ISerializableEnvironmentVariableCollection][]): void {
		collections.forEach(entry => {
			consoleObservableLogger.debug(`>>> Entering $initEnvironmentVariableCollections(collections=${collections})`);
			const extensionIdentifier = entry[0];
			const collection = this._register(new UnifiedEnvironmentVariableCollection(entry[1]));
			consoleObservableLogger.debug(`$initEnvironmentVariableCollections(collections=${collections}): collection → ${collection}`);
			consoleObservableLogger.debug(`<<< Exiting $initEnvironmentVariableCollections(collections=${collections})`);
			this._setEnvironmentVariableCollection(extensionIdentifier, collection);
		});
	}

	public $acceptDefaultProfile(profile: ITerminalProfile, automationProfile: ITerminalProfile): void {
		const oldProfile = this._defaultProfile;
		this._defaultProfile = profile;
		this._defaultAutomationProfile = automationProfile;
		if (oldProfile?.path !== profile.path) {
			this._onDidChangeShell.fire(profile.path);
		}
	}

	private _setEnvironmentVariableCollection(extensionIdentifier: string, collection: UnifiedEnvironmentVariableCollection): void {
		this._environmentVariableCollections.set(extensionIdentifier, collection);
		this._register(collection.onDidChangeCollection(() => {
			consoleObservableLogger.debug(`>>> Entering _setEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
			// When any collection value changes send this immediately, this is done to ensure
			// following calls to createTerminal will be created with the new environment. It will
			// result in more noise by sending multiple updates when called but collections are
			// expected to be small.
			this._syncEnvironmentVariableCollection(extensionIdentifier, collection);
			consoleObservableLogger.debug(`<<< Exiting _setEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},collection=${collection})`);
		}));
	}
}

/**
 * Unified environment variable collection carrying information for all scopes, for a specific extension.
 */
class UnifiedEnvironmentVariableCollection extends Disposable {
	readonly map: Map<string, IEnvironmentVariableMutator> = new Map();
	private readonly scopedCollections: Map<string, ScopedEnvironmentVariableCollection> = new Map();
	readonly descriptionMap: Map<string, IEnvironmentVariableCollectionDescription> = new Map();
	private _persistent: boolean = true;

	public get persistent(): boolean { return this._persistent; }
	public set persistent(value: boolean) {
		consoleObservableLogger.debug(`>>> Entering persistent(value=${value})`);
		this._persistent = value;
		this._onDidChangeCollection.fire();
		consoleObservableLogger.debug(`persistent(value=${value}): this._persistent → ${this._persistent}`);
	}

	protected readonly _onDidChangeCollection: Emitter<void> = this._register(new Emitter<void>());
	get onDidChangeCollection(): Event<void> { return this._onDidChangeCollection && this._onDidChangeCollection.event; }

	constructor(
		serialized?: ISerializableEnvironmentVariableCollection
	) {
		super();
		this.map = new Map(serialized);
	}

	getScopedEnvironmentVariableCollection(scope: vscode.EnvironmentVariableScope | undefined): IEnvironmentVariableCollection {
		const scopedCollectionKey = this.getScopeKey(scope);
		consoleObservableLogger.debug(`getScopedEnvironmentVariableCollection(scope=${scope}): scopedCollectionKey → ${scopedCollectionKey}`);
		let scopedCollection = this.scopedCollections.get(scopedCollectionKey);
		consoleObservableLogger.debug(`getScopedEnvironmentVariableCollection(scope=${scope}): scopedCollection → ${scopedCollection}`);
		if (!scopedCollection) {
			consoleObservableLogger.debug(`>>> Entering getScopedEnvironmentVariableCollection(scope=${scope})`);
			scopedCollection = new ScopedEnvironmentVariableCollection(this, scope);
			this.scopedCollections.set(scopedCollectionKey, scopedCollection);
			consoleObservableLogger.debug(`<<< Exiting getScopedEnvironmentVariableCollection(scope=${scope})`);
			this._register(scopedCollection.onDidChangeCollection(() => this._onDidChangeCollection.fire()));
		}
		return scopedCollection;
	}

	replace(variable: string, value: string, options: vscode.EnvironmentVariableMutatorOptions | undefined, scope: vscode.EnvironmentVariableScope | undefined): void {
		consoleObservableLogger.debug(`>>> Entering replace(variable=${variable},value=${value},options=${options},scope=${scope})`);
		this._setIfDiffers(variable, { value, type: EnvironmentVariableMutatorType.Replace, options: options ?? { applyAtProcessCreation: true }, scope });
		consoleObservableLogger.debug(`<<< Exiting replace(variable=${variable},value=${value},options=${options},scope=${scope})`);
		consoleObservableLogger.debug(`>>> Entering replace(variable=${variable},value=${value},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting replace(variable=${variable},value=${value},options=${options})`);
	}

	append(variable: string, value: string, options: vscode.EnvironmentVariableMutatorOptions | undefined, scope: vscode.EnvironmentVariableScope | undefined): void {
		consoleObservableLogger.debug(`>>> Entering append(variable=${variable},value=${value},options=${options},scope=${scope})`);
		this._setIfDiffers(variable, { value, type: EnvironmentVariableMutatorType.Append, options: options ?? { applyAtProcessCreation: true }, scope });
		consoleObservableLogger.debug(`<<< Exiting append(variable=${variable},value=${value},options=${options},scope=${scope})`);
		consoleObservableLogger.debug(`>>> Entering append(variable=${variable},value=${value},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting append(variable=${variable},value=${value},options=${options})`);
	}

	prepend(variable: string, value: string, options: vscode.EnvironmentVariableMutatorOptions | undefined, scope: vscode.EnvironmentVariableScope | undefined): void {
		consoleObservableLogger.debug(`>>> Entering prepend(variable=${variable},value=${value},options=${options},scope=${scope})`);
		this._setIfDiffers(variable, { value, type: EnvironmentVariableMutatorType.Prepend, options: options ?? { applyAtProcessCreation: true }, scope });
		consoleObservableLogger.debug(`<<< Exiting prepend(variable=${variable},value=${value},options=${options},scope=${scope})`);
		consoleObservableLogger.debug(`>>> Entering prepend(variable=${variable},value=${value},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting prepend(variable=${variable},value=${value},options=${options})`);
	}

	private _setIfDiffers(variable: string, mutator: vscode.EnvironmentVariableMutator & { scope: vscode.EnvironmentVariableScope | undefined }): void {
		if (mutator.options && mutator.options.applyAtProcessCreation === false && !mutator.options.applyAtShellIntegration) {
			consoleObservableLogger.debug(`>>> Entering _setIfDiffers(variable=${variable},mutator=${mutator})`);
			consoleObservableLogger.debug(`<<< Exiting _setIfDiffers(variable=${variable},mutator=${mutator})`);
			throw new Error('EnvironmentVariableMutatorOptions must apply at either process creation or shell integration');
		}
		const key = this.getKey(variable, mutator.scope);
		const current = this.map.get(key);
		consoleObservableLogger.debug(`_setIfDiffers(variable=${variable},mutator=${mutator}): current → ${current}`);
		const newOptions = mutator.options ? {
			applyAtProcessCreation: mutator.options.applyAtProcessCreation ?? false,
			applyAtShellIntegration: mutator.options.applyAtShellIntegration ?? false,
		} : {
			applyAtProcessCreation: true
		};
		if (
			!current ||
			current.value !== mutator.value ||
			current.type !== mutator.type ||
			current.options?.applyAtProcessCreation !== newOptions.applyAtProcessCreation ||
			current.options?.applyAtShellIntegration !== newOptions.applyAtShellIntegration ||
			current.scope?.workspaceFolder?.index !== mutator.scope?.workspaceFolder?.index
		) {
			const key = this.getKey(variable, mutator.scope);
			consoleObservableLogger.warn(`_setIfDiffers(variable=${variable},mutator=${mutator}): key → ${key}`);
			const value: IEnvironmentVariableMutator = {
				variable,
				...mutator,
				options: newOptions
			};
			this.map.set(key, value);
			this._onDidChangeCollection.fire();
		}
	}

	get(variable: string, scope: vscode.EnvironmentVariableScope | undefined): vscode.EnvironmentVariableMutator | undefined {
		consoleObservableLogger.debug(`>>> Entering get(variable=${variable},scope=${scope})`);
		const key = this.getKey(variable, scope);
		consoleObservableLogger.warn(`get(variable=${variable},scope=${scope}): key → ${key}`);
		const value = this.map.get(key);
		consoleObservableLogger.debug(`get(variable=${variable},scope=${scope}): value → ${value}`);
		// TODO: Set options to defaults if needed
		consoleObservableLogger.debug(`<<< Exiting get(variable=${variable},scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting get(variable=${variable})`);
		return value ? convertMutator(value) : undefined;
	}

	private getKey(variable: string, scope: vscode.EnvironmentVariableScope | undefined) {
		consoleObservableLogger.debug(`>>> Entering getKey(variable=${variable},scope=${scope})`);
		const scopeKey = this.getScopeKey(scope);
		consoleObservableLogger.debug(`getKey(variable=${variable},scope=${scope}): scopeKey → ${scopeKey}`);
		consoleObservableLogger.debug(`>>> Entering convertMutator(mutator=${mutator})`);
		consoleObservableLogger.debug(`<<< Exiting convertMutator(mutator=${mutator})`);
		return scopeKey.length ? `${variable}:::${scopeKey}` : variable;
	}

	private getScopeKey(scope: vscode.EnvironmentVariableScope | undefined): string {
		consoleObservableLogger.debug(`>>> Entering getScopeKey(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting getScopeKey(scope=${scope})`);
		return this.getWorkspaceKey(scope?.workspaceFolder) ?? '';
	}

	private getWorkspaceKey(workspaceFolder: vscode.WorkspaceFolder | undefined): string | undefined {
		consoleObservableLogger.debug(`>>> Entering getWorkspaceKey(workspaceFolder=${workspaceFolder})`);
		consoleObservableLogger.debug(`<<< Exiting getWorkspaceKey(workspaceFolder=${workspaceFolder})`);
		return workspaceFolder ? workspaceFolder.uri.toString() : undefined;
	}

	public getVariableMap(scope: vscode.EnvironmentVariableScope | undefined): Map<string, vscode.EnvironmentVariableMutator> {
		const map = new Map<string, vscode.EnvironmentVariableMutator>();
		for (const [_, value] of this.map) {
			consoleObservableLogger.debug(`>>> Entering getVariableMap(scope=${scope})`);
			if (this.getScopeKey(value.scope) === this.getScopeKey(scope)) {
				map.set(value.variable, convertMutator(value));
			}
		}
		return map;
	}

	delete(variable: string, scope: vscode.EnvironmentVariableScope | undefined): void {
		consoleObservableLogger.debug(`>>> Entering delete(variable=${variable},scope=${scope})`);
		const key = this.getKey(variable, scope);
		consoleObservableLogger.warn(`delete(variable=${variable},scope=${scope}): key → ${key}`);
		this.map.delete(key);
		this._onDidChangeCollection.fire();
		consoleObservableLogger.debug(`<<< Exiting delete(variable=${variable},scope=${scope})`);
		consoleObservableLogger.debug(`>>> Entering delete(variable=${variable})`);
		consoleObservableLogger.debug(`<<< Exiting delete(variable=${variable})`);
	}

	clear(scope: vscode.EnvironmentVariableScope | undefined): void {
		if (scope?.workspaceFolder) {
			consoleObservableLogger.debug(`>>> Entering clear(scope=${scope})`);
			for (const [key, mutator] of this.map) {
				if (mutator.scope?.workspaceFolder?.index === scope.workspaceFolder.index) {
					this.map.delete(key);
				}
			}
			this.clearDescription(scope);
		} else {
			this.map.clear();
			this.descriptionMap.clear();
		}
		this._onDidChangeCollection.fire();
		consoleObservableLogger.debug(`<<< Exiting clear(scope=${scope})`);
		consoleObservableLogger.debug('>>> Entering clear()');
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	setDescription(description: string | vscode.MarkdownString | undefined, scope: vscode.EnvironmentVariableScope | undefined): void {
		const key = this.getScopeKey(scope);
		consoleObservableLogger.warn(`setDescription(description=${description},scope=${scope}): key → ${key}`);
		const current = this.descriptionMap.get(key);
		consoleObservableLogger.debug(`setDescription(description=${description},scope=${scope}): current → ${current}`);
		if (!current || current.description !== description) {
			consoleObservableLogger.debug(`>>> Entering setDescription(description=${description},scope=${scope})`);
			let descriptionStr: string | undefined;
			if (typeof description === 'string') {
				descriptionStr = description;
			} else {
				// Only take the description before the first `\n\n`, so that the description doesn't mess up the UI
				descriptionStr = description?.value.split('\n\n')[0];
			}
			const value: IEnvironmentVariableCollectionDescription = { description: descriptionStr, scope };
			this.descriptionMap.set(key, value);
			this._onDidChangeCollection.fire();
			consoleObservableLogger.debug(`<<< Exiting setDescription(description=${description},scope=${scope})`);
		}
	}

	public getDescription(scope: vscode.EnvironmentVariableScope | undefined): string | vscode.MarkdownString | undefined {
		consoleObservableLogger.debug(`>>> Entering getDescription(scope=${scope})`);
		const key = this.getScopeKey(scope);
		consoleObservableLogger.warn(`getDescription(scope=${scope}): key → ${key}`);
		consoleObservableLogger.debug(`<<< Exiting getDescription(scope=${scope})`);
		return this.descriptionMap.get(key)?.description;
	}

	private clearDescription(scope: vscode.EnvironmentVariableScope | undefined): void {
		consoleObservableLogger.debug(`>>> Entering clearDescription(scope=${scope})`);
		const key = this.getScopeKey(scope);
		consoleObservableLogger.warn(`clearDescription(scope=${scope}): key → ${key}`);
		this.descriptionMap.delete(key);
		consoleObservableLogger.debug(`<<< Exiting clearDescription(scope=${scope})`);
	}
}

class ScopedEnvironmentVariableCollection implements IEnvironmentVariableCollection {
	public get persistent(): boolean { return this.collection.persistent; }
	public set persistent(value: boolean) {
		this.collection.persistent = value;
	}

	protected readonly _onDidChangeCollection = new Emitter<void>();
	get onDidChangeCollection(): Event<void> { return this._onDidChangeCollection && this._onDidChangeCollection.event; }

	constructor(
		private readonly collection: UnifiedEnvironmentVariableCollection,
		private readonly scope: vscode.EnvironmentVariableScope | undefined
	) {
	}

	getScoped(scope: vscode.EnvironmentVariableScope | undefined) {
		consoleObservableLogger.debug(`>>> Entering getScoped(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting getScoped(scope=${scope})`);
		return this.collection.getScopedEnvironmentVariableCollection(scope);
	}

	replace(variable: string, value: string, options?: vscode.EnvironmentVariableMutatorOptions | undefined): void {
		this.collection.replace(variable, value, options, this.scope);
	}

	append(variable: string, value: string, options?: vscode.EnvironmentVariableMutatorOptions | undefined): void {
		this.collection.append(variable, value, options, this.scope);
	}

	prepend(variable: string, value: string, options?: vscode.EnvironmentVariableMutatorOptions | undefined): void {
		this.collection.prepend(variable, value, options, this.scope);
	}

	get(variable: string): vscode.EnvironmentVariableMutator | undefined {
		return this.collection.get(variable, this.scope);
	}

	forEach(callback: (variable: string, mutator: vscode.EnvironmentVariableMutator, collection: vscode.EnvironmentVariableCollection) => unknown, thisArg?: unknown): void {
		this.collection.getVariableMap(this.scope).forEach((value, variable) => callback.call(thisArg, variable, value, this), this.scope);
	}

	[Symbol.iterator](): IterableIterator<[variable: string, mutator: vscode.EnvironmentVariableMutator]> {
		return this.collection.getVariableMap(this.scope).entries();
	}

	delete(variable: string): void {
		this.collection.delete(variable, this.scope);
		this._onDidChangeCollection.fire(undefined);
	}

	clear(): void {
		this.collection.clear(this.scope);
	}

	set description(description: string | vscode.MarkdownString | undefined) {
		consoleObservableLogger.debug(`>>> Entering description(description=${description})`);
		this.collection.setDescription(description, this.scope);
		consoleObservableLogger.debug(`<<< Exiting description(description=${description})`);
	}

	get description(): string | vscode.MarkdownString | undefined {
		return this.collection.getDescription(this.scope);
	}
}

export class WorkerExtHostTerminalService extends BaseExtHostTerminalService {

	private readonly _hasRemoteAuthority: boolean;

	constructor(
		@IExtHostCommands extHostCommands: IExtHostCommands,
		@IExtHostRpcService extHostRpc: IExtHostRpcService,
		@IExtHostInitDataService initData: IExtHostInitDataService
	) {
		super(false, extHostCommands, extHostRpc);
		consoleObservableLogger.debug(`>>> Entering constructor(extHostCommands=${extHostCommands},extHostRpc=${extHostRpc},initData=${initData})`);
		this._hasRemoteAuthority = !!initData.remote.authority;
		consoleObservableLogger.debug(`constructor(extHostCommands=${extHostCommands},extHostRpc=${extHostRpc},initData=${initData}): this._hasRemoteAuthority → ${this._hasRemoteAuthority}`);
	}

	public createTerminal(name?: string, shellPath?: string, shellArgs?: string[] | string): vscode.Terminal {
		if (!this._hasRemoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering createTerminal(name=${name},shellPath=${shellPath},shellArgs=${shellArgs})`);
			consoleObservableLogger.debug(`<<< Exiting createTerminal(name=${name},shellPath=${shellPath},shellArgs=${shellArgs})`);
			throw new NotSupportedError();
		}
		return this.createTerminalFromOptions({ name, shellPath, shellArgs });
	}

	public createTerminalFromOptions(options: vscode.TerminalOptions, internalOptions?: ITerminalInternalOptions): vscode.Terminal {
		if (!this._hasRemoteAuthority) {
			consoleObservableLogger.debug(`>>> Entering createTerminalFromOptions(options=${options},internalOptions=${internalOptions})`);
			consoleObservableLogger.debug(`<<< Exiting createTerminalFromOptions(options=${options},internalOptions=${internalOptions})`);
			throw new NotSupportedError();
		}
		const terminal = new ExtHostTerminal(this._proxy, generateUuid(), options, options.name);
		consoleObservableLogger.debug(`createTerminalFromOptions(options=${options},internalOptions=${internalOptions}): terminal → ${terminal}`);
		this._terminals.push(terminal);
		terminal.create(options, this._serializeParentTerminal(options, internalOptions));
		return terminal.value;
	}
}

function asTerminalIcon(iconPath?: vscode.Uri | { light: vscode.Uri; dark: vscode.Uri } | vscode.ThemeIcon): TerminalIcon | undefined {
	if (!iconPath || typeof iconPath === 'string') {
		consoleObservableLogger.debug(`>>> Entering asTerminalIcon(iconPath=${iconPath})`);
		consoleObservableLogger.debug(`<<< Exiting asTerminalIcon(iconPath=${iconPath})`);
		return undefined;
	}

	if (!hasKey(iconPath, { id: true })) {
		return iconPath;
	}

	return {
		id: iconPath.id,
		color: iconPath.color as ThemeColor
	};
}

function asTerminalColor(color?: vscode.ThemeColor): ThemeColor | undefined {
	return ThemeColor.isThemeColor(color) ? color as ThemeColor : undefined;
}

function convertMutator(mutator: IEnvironmentVariableMutator): vscode.EnvironmentVariableMutator {
	consoleObservableLogger.debug(`>>> Entering convertMutator(mutator=${mutator})`);
	const newMutator = { ...mutator };
	delete newMutator.scope;
	newMutator.options = newMutator.options ?? undefined;
	consoleObservableLogger.debug(`convertMutator(mutator=${mutator}): newMutator.options → ${newMutator.options}`);
	consoleObservableLogger.debug(`<<< Exiting convertMutator(mutator=${mutator})`);
	return newMutator as vscode.EnvironmentVariableMutator;
}
