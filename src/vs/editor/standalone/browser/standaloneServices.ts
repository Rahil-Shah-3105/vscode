/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../../../platform/hover/browser/hoverService.js';
import '../../../platform/undoRedo/common/undoRedoService.js';
import '../../browser/services/inlineCompletionsService.js';
import '../../common/services/languageFeatureDebounce.js';
import '../../common/services/languageFeaturesService.js';
import '../../common/services/semanticTokensStylingService.js';
import './standaloneCodeEditorService.js';
import './standaloneLayoutService.js';

import * as dom from '../../../base/browser/dom.js';
import { StandardKeyboardEvent } from '../../../base/browser/keyboardEvent.js';
import { renderAsPlaintext } from '../../../base/browser/markdownRenderer.js';
import { mainWindow } from '../../../base/browser/window.js';
import { IDefaultAccount, IDefaultAccountAuthenticationProvider, IPolicyData } from '../../../base/common/defaultAccount.js';
import { onUnexpectedError } from '../../../base/common/errors.js';
import { Emitter, Event, IValueWithChangeEvent, ValueWithChangeEvent } from '../../../base/common/event.js';
import { IMarkdownString } from '../../../base/common/htmlContent.js';
import { KeyCodeChord, Keybinding, ResolvedKeybinding, decodeKeybinding } from '../../../base/common/keybindings.js';
import { Disposable, DisposableStore, IDisposable, IReference, ImmortalReference, combinedDisposable, toDisposable } from '../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../base/common/map.js';
import { OS, isLinux, isMacintosh } from '../../../base/common/platform.js';
import { basename } from '../../../base/common/resources.js';
import Severity from '../../../base/common/severity.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../base/common/uri.js';
import { AccessibilityService } from '../../../platform/accessibility/browser/accessibilityService.js';
import { IAccessibilityService } from '../../../platform/accessibility/common/accessibility.js';
import { AccessibilityModality, AccessibilitySignal, IAccessibilitySignalService, Sound } from '../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IMenuService } from '../../../platform/actions/common/actions.js';
import { MenuService } from '../../../platform/actions/common/menuService.js';
import { BrowserClipboardService } from '../../../platform/clipboard/browser/clipboardService.js';
import { IClipboardService } from '../../../platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandEvent, ICommandHandler, ICommandService } from '../../../platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationChangeEvent, IConfigurationData, IConfigurationModel, IConfigurationOverrides, IConfigurationService, IConfigurationValue } from '../../../platform/configuration/common/configuration.js';
import { Configuration, ConfigurationChangeEvent, ConfigurationModel } from '../../../platform/configuration/common/configurationModels.js';
import { DefaultConfiguration } from '../../../platform/configuration/common/configurations.js';
import { ContextKeyService } from '../../../platform/contextkey/browser/contextKeyService.js';
import { ContextKeyExpression, IContextKeyService } from '../../../platform/contextkey/common/contextkey.js';
import { ContextMenuService } from '../../../platform/contextview/browser/contextMenuService.js';
import { IContextMenuService, IContextViewDelegate, IContextViewService, IOpenContextView } from '../../../platform/contextview/browser/contextView.js';
import { ContextViewService } from '../../../platform/contextview/browser/contextViewService.js';
import { IDataChannelService, NullDataChannelService } from '../../../platform/dataChannel/common/dataChannel.js';
import { IDefaultAccountService } from '../../../platform/defaultAccount/common/defaultAccount.js';
import { IConfirmation, IConfirmationResult, IDialogService, IInputResult, IPrompt, IPromptBaseButton, IPromptResult, IPromptResultWithCancel, IPromptWithCustomCancel, IPromptWithDefaultCancel } from '../../../platform/dialogs/common/dialogs.js';
import { ExtensionKind, IEnvironmentService, IExtensionHostDebugParams } from '../../../platform/environment/common/environment.js';
import { SyncDescriptor } from '../../../platform/instantiation/common/descriptors.js';
import { InstantiationType, getSingletonServiceDescriptors, registerSingleton } from '../../../platform/instantiation/common/extensions.js';
import { IInstantiationService, ServiceIdentifier, createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { InstantiationService } from '../../../platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '../../../platform/instantiation/common/serviceCollection.js';
import { AbstractKeybindingService } from '../../../platform/keybinding/common/abstractKeybindingService.js';
import { IKeybindingService, IKeyboardEvent, KeybindingsSchemaContribution } from '../../../platform/keybinding/common/keybinding.js';
import { KeybindingResolver } from '../../../platform/keybinding/common/keybindingResolver.js';
import { IKeybindingItem, KeybindingsRegistry } from '../../../platform/keybinding/common/keybindingsRegistry.js';
import { ResolvedKeybindingItem } from '../../../platform/keybinding/common/resolvedKeybindingItem.js';
import { USLayoutResolvedKeybinding } from '../../../platform/keybinding/common/usLayoutResolvedKeybinding.js';
import { IFormatterChangeEvent, ILabelService, ResourceLabelFormatter, Verbosity } from '../../../platform/label/common/label.js';
import { ILayoutService } from '../../../platform/layout/browser/layoutService.js';
import { IListService, ListService } from '../../../platform/list/browser/listService.js';
import { ConsoleLogger, ILogService, ILoggerService, NullLoggerService } from '../../../platform/log/common/log.js';
import { LogService } from '../../../platform/log/common/logService.js';
import { IMarkerService } from '../../../platform/markers/common/markers.js';
import { MarkerService } from '../../../platform/markers/common/markerService.js';
import { INotification, INotificationHandle, INotificationService, INotificationSource, INotificationSourceFilter, IPromptChoice, IPromptOptions, IStatusHandle, IStatusMessageOptions, NoOpNotification, NotificationsFilter } from '../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../platform/opener/common/opener.js';
import { IEditorProgressService, IProgress, IProgressCompositeOptions, IProgressDialogOptions, IProgressNotificationOptions, IProgressOptions, IProgressRunner, IProgressService, IProgressStep, IProgressWindowOptions } from '../../../platform/progress/common/progress.js';
import { IQuickInputService } from '../../../platform/quickinput/common/quickInput.js';
import { IStorageService, InMemoryStorageService } from '../../../platform/storage/common/storage.js';
import { ITelemetryService, TelemetryLevel } from '../../../platform/telemetry/common/telemetry.js';
import { IUserInteractionService } from '../../../platform/userInteraction/browser/userInteractionService.js';
import { UserInteractionService } from '../../../platform/userInteraction/browser/userInteractionServiceImpl.js';
import { IWebWorkerService } from '../../../platform/webWorker/browser/webWorkerService.js';
import { ISingleFolderWorkspaceIdentifier, IWorkspace, IWorkspaceContextService, IWorkspaceFolder, IWorkspaceFoldersChangeEvent, IWorkspaceFoldersWillChangeEvent, IWorkspaceIdentifier, STANDALONE_EDITOR_WORKSPACE_ID, WorkbenchState, WorkspaceFolder } from '../../../platform/workspace/common/workspace.js';
import { IWorkspaceTrustManagementService, IWorkspaceTrustTransitionParticipant, IWorkspaceTrustUriInfo } from '../../../platform/workspace/common/workspaceTrust.js';
import { ICodeEditor, IDiffEditor } from '../../browser/editorBrowser.js';
import { IBulkEditOptions, IBulkEditResult, IBulkEditService, ResourceEdit, ResourceTextEdit } from '../../browser/services/bulkEditService.js';
import { ICodeEditorService } from '../../browser/services/codeEditorService.js';
import { OpenerService } from '../../browser/services/openerService.js';
import { IRenameSymbolTrackerService, NullRenameSymbolTrackerService } from '../../browser/services/renameSymbolTrackerService.js';
import { isDiffEditorConfigurationKey, isEditorConfigurationKey } from '../../common/config/editorConfigurationSchema.js';
import { EditorOption } from '../../common/config/editorOptions.js';
import { EditOperation, ISingleEditOperation } from '../../common/core/editOperation.js';
import { IPosition, Position as Pos } from '../../common/core/position.js';
import { Range } from '../../common/core/range.js';
import { getEditorFeatures } from '../../common/editorFeatures.js';
import { WorkspaceEdit } from '../../common/languages.js';
import { ILanguageService } from '../../common/languages/language.js';
import { ITextModel, ITextSnapshot } from '../../common/model.js';
import { LanguageService } from '../../common/services/languageService.js';
import { IMarkerDecorationsService } from '../../common/services/markerDecorations.js';
import { MarkerDecorationsService } from '../../common/services/markerDecorationsService.js';
import { IModelService } from '../../common/services/model.js';
import { ModelService } from '../../common/services/modelService.js';
import { IResolvedTextEditorModel, ITextModelContentProvider, ITextModelService } from '../../common/services/resolverService.js';
import { ITextResourceConfigurationChangeEvent, ITextResourceConfigurationService, ITextResourcePropertiesService } from '../../common/services/textResourceConfiguration.js';
import { ITreeSitterLibraryService } from '../../common/services/treeSitter/treeSitterLibraryService.js';
import { StandaloneServicesNLS } from '../../common/standaloneStrings.js';
import { IStandaloneThemeService } from '../common/standaloneTheme.js';
import { StandaloneQuickInputService } from './quickInput/standaloneQuickInputService.js';
import { StandaloneWebWorkerService } from './services/standaloneWebWorkerService.js';
import { StandaloneThemeService } from './standaloneThemeService.js';
import { StandaloneTreeSitterLibraryService } from './standaloneTreeSitterLibraryService.js';

class SimpleModel implements IResolvedTextEditorModel {

	private readonly model: ITextModel;
	private readonly _onWillDispose: Emitter<void>;

	constructor(model: ITextModel) {
		consoleObservableLogger.debug(`>>> Entering constructor(model=${model})`);
		this.model = model;
		this._onWillDispose = new Emitter<void>();
		consoleObservableLogger.debug(`<<< Exiting constructor(instantiationService=${instantiationService})`);
	}

	public get onWillDispose(): Event<void> {
		return this._onWillDispose.event;
	}

	public resolve(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering resolve()');
		consoleObservableLogger.debug('<<< Exiting resolve()');
		return Promise.resolve();
	}

	public get textEditorModel(): ITextModel {
		return this.model;
	}

	public createSnapshot(): ITextSnapshot {
		consoleObservableLogger.debug('>>> Entering createSnapshot()');
		consoleObservableLogger.debug('<<< Exiting createSnapshot()');
		return this.model.createSnapshot();
	}

	public isReadonly(): boolean {
		consoleObservableLogger.debug('>>> Entering isReadonly()');
		consoleObservableLogger.debug('<<< Exiting isReadonly()');
		return false;
	}

	private disposed = false;
	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposed = true;

		this._onWillDispose.fire();
		consoleObservableLogger.debug(`dispose(): this.disposed → ${this.disposed}`);
	}

	public isDisposed(): boolean {
		consoleObservableLogger.debug('>>> Entering isDisposed()');
		consoleObservableLogger.debug('<<< Exiting isDisposed()');
		return this.disposed;
	}

	public isResolved(): boolean {
		consoleObservableLogger.debug('>>> Entering isResolved()');
		consoleObservableLogger.debug('<<< Exiting isResolved()');
		return true;
	}

	public getLanguageId(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getLanguageId()');
		consoleObservableLogger.debug('<<< Exiting getLanguageId()');
		return this.model.getLanguageId();
	}
}

class StandaloneTextModelService implements ITextModelService {
	public _serviceBrand: undefined;

	constructor(
		@IModelService private readonly modelService: IModelService
	) { }

	public createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
		const model = this.modelService.getModel(resource);
		consoleObservableLogger.debug(`createModelReference(resource=${resource}): model → ${model}`);

		if (!model) {
			consoleObservableLogger.debug(`>>> Entering createModelReference(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting createModelReference(resource=${resource})`);
			return Promise.reject(new Error(`Model not found`));
		}

		return Promise.resolve(new ImmortalReference(new SimpleModel(model)));
	}

	public registerTextModelContentProvider(scheme: string, provider: ITextModelContentProvider): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerTextModelContentProvider(scheme=${scheme},provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting registerTextModelContentProvider(scheme=${scheme},provider=${provider})`);
		return {
			dispose: function () { /* no op */ }
		};
	}

	public canHandleResource(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering canHandleResource(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting canHandleResource(resource=${resource})`);
		return false;
	}
}

class StandaloneEditorProgressService implements IEditorProgressService {
	declare readonly _serviceBrand: undefined;

	private static NULL_PROGRESS_RUNNER: IProgressRunner = {
		done: () => { },
		total: () => { },
		worked: () => { }
	};

	show(infinite: true, delay?: number): IProgressRunner;
	show(total: number, delay?: number): IProgressRunner;
	show(): IProgressRunner {
		consoleObservableLogger.debug('>>> Entering show()');
		consoleObservableLogger.debug('<<< Exiting show()');
		return StandaloneEditorProgressService.NULL_PROGRESS_RUNNER;
	}

	async showWhile(promise: Promise<unknown>, delay?: number): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering showWhile(promise=${promise},delay=${delay})`);
		await promise;
		consoleObservableLogger.debug(`<<< Exiting showWhile(promise=${promise},delay=${delay})`);
	}
}

class StandaloneProgressService implements IProgressService {

	declare readonly _serviceBrand: undefined;

	withProgress<R>(_options: IProgressOptions | IProgressDialogOptions | IProgressNotificationOptions | IProgressWindowOptions | IProgressCompositeOptions, task: (progress: IProgress<IProgressStep>) => Promise<R>, onDidCancel?: ((choice?: number | undefined) => void) | undefined): Promise<R> {
		return task({
			report: () => { },
		});
	}
}

class StandaloneEnvironmentService implements IEnvironmentService {

	declare readonly _serviceBrand: undefined;

	readonly stateResource: URI = URI.from({ scheme: 'monaco', authority: 'stateResource' });
	readonly userRoamingDataHome: URI = URI.from({ scheme: 'monaco', authority: 'userRoamingDataHome' });
	readonly keyboardLayoutResource: URI = URI.from({ scheme: 'monaco', authority: 'keyboardLayoutResource' });
	readonly argvResource: URI = URI.from({ scheme: 'monaco', authority: 'argvResource' });
	readonly untitledWorkspacesHome: URI = URI.from({ scheme: 'monaco', authority: 'untitledWorkspacesHome' });
	readonly workspaceStorageHome: URI = URI.from({ scheme: 'monaco', authority: 'workspaceStorageHome' });
	readonly appSharedDataHome: URI = URI.from({ scheme: 'monaco', authority: 'appSharedDataHome' });
	readonly localHistoryHome: URI = URI.from({ scheme: 'monaco', authority: 'localHistoryHome' });
	readonly cacheHome: URI = URI.from({ scheme: 'monaco', authority: 'cacheHome' });
	readonly userDataSyncHome: URI = URI.from({ scheme: 'monaco', authority: 'userDataSyncHome' });
	readonly sync: 'on' | 'off' | undefined = undefined;
	readonly continueOn?: string | undefined = undefined;
	readonly editSessionId?: string | undefined = undefined;
	readonly debugExtensionHost: IExtensionHostDebugParams = { port: null, break: false };
	readonly isExtensionDevelopment: boolean = false;
	readonly disableExtensions: boolean | string[] = false;
	readonly disableExperiments: boolean = false;
	readonly enableExtensions?: readonly string[] | undefined = undefined;
	readonly extensionDevelopmentLocationURI?: URI[] | undefined = undefined;
	readonly extensionDevelopmentKind?: ExtensionKind[] | undefined = undefined;
	readonly extensionTestsLocationURI?: URI | undefined = undefined;
	readonly logsHome: URI = URI.from({ scheme: 'monaco', authority: 'logsHome' });
	readonly logLevel?: string | undefined = undefined;
	readonly extensionLogLevel?: [string, string][] | undefined = undefined;
	readonly verbose: boolean = false;
	readonly isBuilt: boolean = false;
	readonly disableTelemetry: boolean = false;
	readonly serviceMachineIdResource: URI = URI.from({ scheme: 'monaco', authority: 'serviceMachineIdResource' });
	readonly agentSessionsWorkspace: URI = URI.from({ scheme: 'monaco', authority: 'agentSessionsWorkspace' });
	readonly policyFile?: URI | undefined = undefined;
}

class StandaloneDialogService implements IDialogService {

	_serviceBrand: undefined;

	readonly onWillShowDialog = Event.None;
	readonly onDidShowDialog = Event.None;

	async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
		consoleObservableLogger.debug(`>>> Entering confirm(confirmation=${confirmation})`);
		const confirmed = this.doConfirm(confirmation.message, confirmation.detail);

		consoleObservableLogger.debug(`<<< Exiting confirm(confirmation=${confirmation})`);
		return {
			confirmed,
			checkboxChecked: false // unsupported
		};
	}

	private doConfirm(message: string, detail?: string | IMarkdownString): boolean {
		let messageText = message;
		if (detail) {
			consoleObservableLogger.debug(`>>> Entering doConfirm(message=${message},detail=${detail})`);
			consoleObservableLogger.debug(`<<< Exiting doConfirm(message=${message},detail=${detail})`);
			messageText = messageText + '\n\n' + (typeof detail === 'object' ? renderAsPlaintext(detail) : detail);
		}

		return mainWindow.confirm(messageText);
	}

	prompt<T>(prompt: IPromptWithCustomCancel<T>): Promise<IPromptResultWithCancel<T>>;
	prompt<T>(prompt: IPrompt<T>): Promise<IPromptResult<T>>;
	prompt<T>(prompt: IPromptWithDefaultCancel<T>): Promise<IPromptResult<T>>;
	async prompt<T>(prompt: IPrompt<T> | IPromptWithCustomCancel<T>): Promise<IPromptResult<T> | IPromptResultWithCancel<T>> {
		let result: T | undefined = undefined;
		const confirmed = this.doConfirm(prompt.message, prompt.detail);
		consoleObservableLogger.debug(`prompt(prompt=${prompt}): confirmed → ${confirmed}`);
		if (confirmed) {
			consoleObservableLogger.debug(`>>> Entering prompt(prompt=${prompt})`);
			const promptButtons: IPromptBaseButton<T>[] = [...(prompt.buttons ?? [])];
			if (prompt.cancelButton && typeof prompt.cancelButton !== 'string' && typeof prompt.cancelButton !== 'boolean') {
				promptButtons.push(prompt.cancelButton);
			}

			consoleObservableLogger.debug(`<<< Exiting prompt(prompt=${prompt})`);
			result = await promptButtons[0]?.run({ checkboxChecked: false });
		}

		return { result };
	}

	async info(message: string, detail?: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering info(message=${message},detail=${detail})`);
		await this.prompt({ type: Severity.Info, message, detail });
		consoleObservableLogger.debug(`<<< Exiting info(message=${message},detail=${detail})`);
		consoleObservableLogger.debug(`>>> Entering info(message=${message})`);
		consoleObservableLogger.debug(`<<< Exiting info(message=${message})`);
	}

	async warn(message: string, detail?: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering warn(message=${message},detail=${detail})`);
		await this.prompt({ type: Severity.Warning, message, detail });
		consoleObservableLogger.debug(`<<< Exiting warn(message=${message},detail=${detail})`);
		consoleObservableLogger.debug(`>>> Entering warn(message=${message})`);
		consoleObservableLogger.debug(`<<< Exiting warn(message=${message})`);
	}

	async error(message: string, detail?: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering error(message=${message},detail=${detail})`);
		await this.prompt({ type: Severity.Error, message, detail });
		consoleObservableLogger.debug(`<<< Exiting error(message=${message},detail=${detail})`);
		consoleObservableLogger.debug(`>>> Entering error(error=${error})`);
		consoleObservableLogger.debug(`<<< Exiting error(error=${error})`);
	}

	input(): Promise<IInputResult> {
		consoleObservableLogger.debug('>>> Entering input()');
		consoleObservableLogger.debug('<<< Exiting input()');
		return Promise.resolve({ confirmed: false }); // unsupported
	}

	about(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering about()');
		consoleObservableLogger.debug('<<< Exiting about()');
		return Promise.resolve(undefined);
	}
}

export class StandaloneNotificationService implements INotificationService {

	readonly onDidChangeFilter: Event<void> = Event.None;

	public _serviceBrand: undefined;

	private static readonly NO_OP: INotificationHandle = new NoOpNotification();

	public info(message: string): INotificationHandle {
		return this.notify({ severity: Severity.Info, message });
	}

	public warn(message: string): INotificationHandle {
		return this.notify({ severity: Severity.Warning, message });
	}

	public error(error: string | Error): INotificationHandle {
		return this.notify({ severity: Severity.Error, message: error });
	}

	public notify(notification: INotification): INotificationHandle {
		switch (notification.severity) {
			case Severity.Error:
				console.error(notification.message);
				break;
			case Severity.Warning:
				console.warn(notification.message);
				break;
			default:
				console.log(notification.message);
			consoleObservableLogger.debug(`<<< Exiting notify(notification=${notification})`);
				break;
		}

		return StandaloneNotificationService.NO_OP;
	}

	public prompt(severity: Severity, message: string, choices: IPromptChoice[], options?: IPromptOptions): INotificationHandle {
		return StandaloneNotificationService.NO_OP;
	}

	public status(message: string | Error, options?: IStatusMessageOptions): IStatusHandle {
		consoleObservableLogger.debug(`>>> Entering status(message=${message},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting status(message=${message},options=${options})`);
		return { close: () => { } };
	}

	public setFilter(filter: NotificationsFilter | INotificationSourceFilter): void { }

	public getFilter(source?: INotificationSource): NotificationsFilter {
		consoleObservableLogger.debug(`>>> Entering getFilter(source=${source})`);
		consoleObservableLogger.debug(`<<< Exiting getFilter(source=${source})`);
		return NotificationsFilter.OFF;
	}

	public getFilters(): INotificationSourceFilter[] {
		consoleObservableLogger.debug('>>> Entering getFilters()');
		consoleObservableLogger.debug('<<< Exiting getFilters()');
		return [];
	}

	public removeFilter(sourceId: string): void { }
}

export class StandaloneCommandService implements ICommandService {
	declare readonly _serviceBrand: undefined;

	private readonly _instantiationService: IInstantiationService;

	private readonly _onWillExecuteCommand = new Emitter<ICommandEvent>();
	private readonly _onDidExecuteCommand = new Emitter<ICommandEvent>();
	public readonly onWillExecuteCommand: Event<ICommandEvent> = this._onWillExecuteCommand.event;
	public readonly onDidExecuteCommand: Event<ICommandEvent> = this._onDidExecuteCommand.event;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService
	) {
		this._instantiationService = instantiationService;
	}

	public executeCommand<T>(id: string, ...args: unknown[]): Promise<T> {
		const command = CommandsRegistry.getCommand(id);
		consoleObservableLogger.debug(`executeCommand(id=${id},args=${args}): command → ${command}`);
		if (!command) {
			consoleObservableLogger.debug(`>>> Entering executeCommand(id=${id},args=${args})`);
			consoleObservableLogger.debug(`<<< Exiting executeCommand(id=${id},args=${args})`);
			consoleObservableLogger.error(`Exception in executeCommand(id=${id},args=${args}): ${(err as Error).message}`, err);
			return Promise.reject(new Error(`command '${id}' not found`));
		}

		try {
			this._onWillExecuteCommand.fire({ commandId: id, args });
			const result = this._instantiationService.invokeFunction.apply(this._instantiationService, [command.handler, ...args]) as T;
			consoleObservableLogger.debug(`executeCommand(id=${id},args=${args}): result → ${result}`);

			this._onDidExecuteCommand.fire({ commandId: id, args });
			return Promise.resolve(result);
		} catch (err) {
			return Promise.reject(err);
		}
	}
}

export interface IKeybindingRule {
	keybinding: number;
	command?: string | null;
	commandArgs?: unknown;
	when?: ContextKeyExpression | null;
}

export class StandaloneKeybindingService extends AbstractKeybindingService {
	private _cachedResolver: KeybindingResolver | null;
	private _dynamicKeybindings: IKeybindingItem[];
	private readonly _domNodeListeners: DomNodeListeners[];

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@ICommandService commandService: ICommandService,
		@ITelemetryService telemetryService: ITelemetryService,
		@INotificationService notificationService: INotificationService,
		@ILogService logService: ILogService,
		@ICodeEditorService codeEditorService: ICodeEditorService
	) {
		super(contextKeyService, commandService, telemetryService, notificationService, logService);
		consoleObservableLogger.debug(`>>> Entering constructor(contextKeyService=${contextKeyService},commandService=${commandService},telemetryService=${telemetryService},notificationService=${notificationService},logService=${logService},codeEditorService=${codeEditorService})`);

		this._cachedResolver = null;
		this._dynamicKeybindings = [];
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},commandService=${commandService},telemetryService=${telemetryService},notificationService=${notificationService},logService=${logService},codeEditorService=${codeEditorService}): this._cachedResolver → ${this._cachedResolver}`);
		this._domNodeListeners = [];

		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},commandService=${commandService},telemetryService=${telemetryService},notificationService=${notificationService},logService=${logService},codeEditorService=${codeEditorService}): this._dynamicKeybindings → ${this._dynamicKeybindings}`);
		const addContainer = (domNode: HTMLElement) => {
			consoleObservableLogger.debug(`>>> Entering addContainer(domNode=${domNode})`);
			const disposables = new DisposableStore();

			consoleObservableLogger.debug(`addContainer(domNode=${domNode}): disposables → ${disposables}`);
			// for standard keybindings
			disposables.add(dom.addDisposableListener(domNode, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
				consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},commandService=${commandService},telemetryService=${telemetryService},notificationService=${notificationService},logService=${logService},codeEditorService=${codeEditorService}): this._domNodeListeners → ${this._domNodeListeners}`);
				const keyEvent = new StandardKeyboardEvent(e);
				const shouldPreventDefault = this._dispatch(keyEvent, keyEvent.target);
				if (shouldPreventDefault) {
					keyEvent.preventDefault();
					keyEvent.stopPropagation();
				}
			}));

			// for single modifier chord keybindings (e.g. shift shift)
			disposables.add(dom.addDisposableListener(domNode, dom.EventType.KEY_UP, (e: KeyboardEvent) => {
				const keyEvent = new StandardKeyboardEvent(e);
				const shouldPreventDefault = this._singleModifierDispatch(keyEvent, keyEvent.target);
				if (shouldPreventDefault) {
					keyEvent.preventDefault();
				}
			}));

			this._domNodeListeners.push(new DomNodeListeners(domNode, disposables));
			consoleObservableLogger.debug(`<<< Exiting addContainer(domNode=${domNode})`);
		};
		const removeContainer = (domNode: HTMLElement) => {
			consoleObservableLogger.debug(`>>> Entering removeContainer(domNode=${domNode})`);
			for (let i = 0; i < this._domNodeListeners.length; i++) {
				const domNodeListeners = this._domNodeListeners[i];
				if (domNodeListeners.domNode === domNode) {
					this._domNodeListeners.splice(i, 1);
					domNodeListeners.dispose();
					consoleObservableLogger.debug(`<<< Exiting removeContainer(domNode=${domNode})`);
				}
			}
		};

		const addCodeEditor = (codeEditor: ICodeEditor) => {
			if (codeEditor.getOption(EditorOption.inDiffEditor)) {
				return;
			}
			addContainer(codeEditor.getContainerDomNode());
			consoleObservableLogger.debug(`<<< Exiting addCodeEditor(codeEditor=${codeEditor})`);
		};
		const removeCodeEditor = (codeEditor: ICodeEditor) => {
			if (codeEditor.getOption(EditorOption.inDiffEditor)) {
				return;
			}
			removeContainer(codeEditor.getContainerDomNode());
			consoleObservableLogger.debug(`<<< Exiting removeCodeEditor(codeEditor=${codeEditor})`);
		};
		this._register(codeEditorService.onCodeEditorAdd(addCodeEditor));
		this._register(codeEditorService.onCodeEditorRemove(removeCodeEditor));
		codeEditorService.listCodeEditors().forEach(addCodeEditor);

		const addDiffEditor = (diffEditor: IDiffEditor) => {
			consoleObservableLogger.debug(`>>> Entering addDiffEditor(diffEditor=${diffEditor})`);
			addContainer(diffEditor.getContainerDomNode());
			consoleObservableLogger.debug(`<<< Exiting addDiffEditor(diffEditor=${diffEditor})`);
		};
		const removeDiffEditor = (diffEditor: IDiffEditor) => {
			consoleObservableLogger.debug(`>>> Entering removeDiffEditor(diffEditor=${diffEditor})`);
			removeContainer(diffEditor.getContainerDomNode());
			consoleObservableLogger.debug(`<<< Exiting removeDiffEditor(diffEditor=${diffEditor})`);
		};
		this._register(codeEditorService.onDiffEditorAdd(addDiffEditor));
		this._register(codeEditorService.onDiffEditorRemove(removeDiffEditor));
		codeEditorService.listDiffEditors().forEach(addDiffEditor);
		consoleObservableLogger.debug(`<<< Exiting constructor(contextKeyService=${contextKeyService},commandService=${commandService},telemetryService=${telemetryService},notificationService=${notificationService},logService=${logService},codeEditorService=${codeEditorService})`);
	}

	public addDynamicKeybinding(command: string, keybinding: number, handler: ICommandHandler, when: ContextKeyExpression | undefined): IDisposable {
		consoleObservableLogger.debug(`>>> Entering addDynamicKeybinding(command=${command},keybinding=${keybinding},handler=${handler},when=${when})`);
		consoleObservableLogger.debug(`<<< Exiting addDynamicKeybinding(command=${command},keybinding=${keybinding},handler=${handler},when=${when})`);
		return combinedDisposable(
			CommandsRegistry.registerCommand(command, handler),
			this.addDynamicKeybindings([{
				keybinding,
				command,
				when
			}])
		);
	}

	public addDynamicKeybindings(rules: IKeybindingRule[]): IDisposable {
		const entries: IKeybindingItem[] = rules.map((rule) => {
			consoleObservableLogger.debug(`>>> Entering addDynamicKeybindings(rules=${rules})`);
			const keybinding = decodeKeybinding(rule.keybinding, OS);
			return {
				keybinding,
				command: rule.command ?? null,
				commandArgs: rule.commandArgs,
				when: rule.when,
				weight1: 1000,
				weight2: 0,
				extensionId: null,
				isBuiltinExtension: false
			};
		});
		this._dynamicKeybindings = this._dynamicKeybindings.concat(entries);

		this.updateResolver();

		return toDisposable(() => {
			// Search the first entry and remove them all since they will be contiguous
			for (let i = 0; i < this._dynamicKeybindings.length; i++) {
				if (this._dynamicKeybindings[i] === entries[0]) {
					this._dynamicKeybindings.splice(i, entries.length);
					this.updateResolver();
					return;
				}
			}
		});
	}

	private updateResolver(): void {
		consoleObservableLogger.debug('>>> Entering updateResolver()');
		this._cachedResolver = null;
		this._onDidUpdateKeybindings.fire();
		consoleObservableLogger.debug(`updateResolver(): this._cachedResolver → ${this._cachedResolver}`);
	}

	protected _getResolver(): KeybindingResolver {
		if (!this._cachedResolver) {
			consoleObservableLogger.debug('>>> Entering _getResolver()');
			const defaults = this._toNormalizedKeybindingItems(KeybindingsRegistry.getDefaultKeybindings(), true);
			const overrides = this._toNormalizedKeybindingItems(this._dynamicKeybindings, false);
			consoleObservableLogger.debug(`_getResolver(): defaults → ${defaults}`);
			consoleObservableLogger.debug(`_getResolver(): overrides → ${overrides}`);
			this._cachedResolver = new KeybindingResolver(defaults, overrides, (str) => this._log(str));
		}
		return this._cachedResolver;
	}

	protected _documentHasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering _documentHasFocus()');
		consoleObservableLogger.debug('<<< Exiting _documentHasFocus()');
		return mainWindow.document.hasFocus();
	}

	private _toNormalizedKeybindingItems(items: IKeybindingItem[], isDefault: boolean): ResolvedKeybindingItem[] {
		const result: ResolvedKeybindingItem[] = [];
		let resultLen = 0;
		consoleObservableLogger.debug(`_toNormalizedKeybindingItems(items=${items},isDefault=${isDefault}): resultLen → ${resultLen}`);
		for (const item of items) {
			consoleObservableLogger.debug(`>>> Entering _toNormalizedKeybindingItems(items=${items},isDefault=${isDefault})`);
			const when = item.when || undefined;
			const keybinding = item.keybinding;

			if (!keybinding) {
				// This might be a removal keybinding item in user settings => accept it
				result[resultLen++] = new ResolvedKeybindingItem(undefined, item.command, item.commandArgs, when, isDefault, null, false);
			} else {
				const resolvedKeybindings = USLayoutResolvedKeybinding.resolveKeybinding(keybinding, OS);
				consoleObservableLogger.debug(`_toNormalizedKeybindingItems(items=${items},isDefault=${isDefault}): resolvedKeybindings → ${resolvedKeybindings}`);
				for (const resolvedKeybinding of resolvedKeybindings) {
					result[resultLen++] = new ResolvedKeybindingItem(resolvedKeybinding, item.command, item.commandArgs, when, isDefault, null, false);
				}
			consoleObservableLogger.debug(`<<< Exiting _toNormalizedKeybindingItems(items=${items},isDefault=${isDefault})`);
			}
		}

		return result;
	}

	public resolveKeybinding(keybinding: Keybinding): ResolvedKeybinding[] {
		consoleObservableLogger.debug(`>>> Entering resolveKeybinding(keybinding=${keybinding})`);
		consoleObservableLogger.debug(`<<< Exiting resolveKeybinding(keybinding=${keybinding})`);
		return USLayoutResolvedKeybinding.resolveKeybinding(keybinding, OS);
	}

	public resolveKeyboardEvent(keyboardEvent: IKeyboardEvent): ResolvedKeybinding {
		consoleObservableLogger.debug(`>>> Entering resolveKeyboardEvent(keyboardEvent=${keyboardEvent})`);
		const chord = new KeyCodeChord(
			keyboardEvent.ctrlKey,
			keyboardEvent.shiftKey,
			keyboardEvent.altKey,
			keyboardEvent.metaKey,
			keyboardEvent.keyCode
		);
		consoleObservableLogger.debug(`resolveKeyboardEvent(keyboardEvent=${keyboardEvent}): chord → ${chord}`);
		return new USLayoutResolvedKeybinding([chord], OS);
	}

	public resolveUserBinding(userBinding: string): ResolvedKeybinding[] {
		consoleObservableLogger.debug(`>>> Entering resolveUserBinding(userBinding=${userBinding})`);
		consoleObservableLogger.debug(`<<< Exiting resolveUserBinding(userBinding=${userBinding})`);
		return [];
	}

	public _dumpDebugInfo(): string {
		consoleObservableLogger.debug('>>> Entering _dumpDebugInfo()');
		consoleObservableLogger.debug('<<< Exiting _dumpDebugInfo()');
		return '';
	}

	public _dumpDebugInfoJSON(): string {
		consoleObservableLogger.debug('>>> Entering _dumpDebugInfoJSON()');
		consoleObservableLogger.debug('<<< Exiting _dumpDebugInfoJSON()');
		return '';
	}

	public registerSchemaContribution(contribution: KeybindingsSchemaContribution): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerSchemaContribution(contribution=${contribution})`);
		consoleObservableLogger.debug(`<<< Exiting registerSchemaContribution(contribution=${contribution})`);
		return Disposable.None;
	}

	/**
	 * not yet supported
	 */
	public override enableKeybindingHoldMode(commandId: string): Promise<void> | undefined {
		consoleObservableLogger.debug(`>>> Entering enableKeybindingHoldMode(commandId=${commandId})`);
		consoleObservableLogger.debug(`<<< Exiting enableKeybindingHoldMode(commandId=${commandId})`);
		return undefined;
	}
}

class DomNodeListeners extends Disposable {
	constructor(
		public readonly domNode: HTMLElement,
		disposables: DisposableStore
	) {
		super();
		this._register(disposables);
	}
}

function isConfigurationOverrides(thing: unknown): thing is IConfigurationOverrides {
	consoleObservableLogger.debug(`>>> Entering isConfigurationOverrides(thing=${thing})`);
	consoleObservableLogger.debug(`<<< Exiting isConfigurationOverrides(thing=${thing})`);
	return !!thing
		&& typeof thing === 'object'
		&& (!(thing as IConfigurationOverrides).overrideIdentifier || typeof (thing as IConfigurationOverrides).overrideIdentifier === 'string')
		&& (!(thing as IConfigurationOverrides).resource || (thing as IConfigurationOverrides).resource instanceof URI);
}

export class StandaloneConfigurationService implements IConfigurationService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeConfiguration = new Emitter<IConfigurationChangeEvent>();
	public readonly onDidChangeConfiguration: Event<IConfigurationChangeEvent> = this._onDidChangeConfiguration.event;

	private readonly _configuration: Configuration;

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(logService=${logService})`);
		const defaultConfiguration = new DefaultConfiguration(logService);
		this._configuration = new Configuration(
			defaultConfiguration.reload(),
			ConfigurationModel.createEmptyModel(logService),
			ConfigurationModel.createEmptyModel(logService),
			ConfigurationModel.createEmptyModel(logService),
			ConfigurationModel.createEmptyModel(logService),
			ConfigurationModel.createEmptyModel(logService),
			new ResourceMap<ConfigurationModel>(),
			ConfigurationModel.createEmptyModel(logService),
			new ResourceMap<ConfigurationModel>(),
			logService
		);
		defaultConfiguration.dispose();
		consoleObservableLogger.debug(`<<< Exiting constructor(logService=${logService})`);
	}

	getValue<T>(): T;
	getValue<T>(section: string): T;
	getValue<T>(overrides: IConfigurationOverrides): T;
	getValue<T>(section: string, overrides: IConfigurationOverrides): T;
	getValue(arg1?: unknown, arg2?: unknown): unknown {
		consoleObservableLogger.debug(`>>> Entering getValue(arg1=${arg1},arg2=${arg2})`);
		const section = typeof arg1 === 'string' ? arg1 : undefined;
		const overrides = isConfigurationOverrides(arg1) ? arg1 : isConfigurationOverrides(arg2) ? arg2 : {};
		consoleObservableLogger.debug(`getValue(arg1=${arg1},arg2=${arg2}): overrides → ${overrides}`);
		consoleObservableLogger.debug(`<<< Exiting getValue(arg1=${arg1},arg2=${arg2})`);
		return this._configuration.getValue(section, overrides, undefined);
	}

	public updateValues(values: [string, unknown][]): Promise<void> {
		const previous = { data: this._configuration.toData() };
		consoleObservableLogger.debug(`updateValues(values=${values}): previous → ${previous}`);

		const changedKeys: string[] = [];

		for (const entry of values) {
			consoleObservableLogger.debug(`>>> Entering updateValues(values=${values})`);
			const [key, value] = entry;
			if (this.getValue(key) === value) {
				continue;
			}
			this._configuration.updateValue(key, value);
			consoleObservableLogger.debug(`<<< Exiting updateValues(values=${values})`);
			changedKeys.push(key);
		}

		if (changedKeys.length > 0) {
			const configurationChangeEvent = new ConfigurationChangeEvent({ keys: changedKeys, overrides: [] }, previous, this._configuration, undefined, this.logService);
			consoleObservableLogger.debug(`updateValues(values=${values}): configurationChangeEvent → ${configurationChangeEvent}`);
			configurationChangeEvent.source = ConfigurationTarget.MEMORY;
			this._onDidChangeConfiguration.fire(configurationChangeEvent);
			consoleObservableLogger.debug(`updateValues(values=${values}): configurationChangeEvent.source → ${configurationChangeEvent.source}`);
		}

		return Promise.resolve();
	}

	public updateValue(key: string, value: unknown, arg3?: unknown, arg4?: unknown): Promise<void> {
		return this.updateValues([[key, value]]);
	}

	public inspect<C>(key: string, options: IConfigurationOverrides = {}): IConfigurationValue<C> {
		consoleObservableLogger.debug(`>>> Entering inspect(key=${key},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting inspect(key=${key},options=${options})`);
		return this._configuration.inspect<C>(key, options, undefined);
	}

	public keys() {
		consoleObservableLogger.debug('>>> Entering keys()');
		consoleObservableLogger.debug('<<< Exiting keys()');
		return this._configuration.keys(undefined);
	}

	public reloadConfiguration(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering reloadConfiguration()');
		consoleObservableLogger.debug('<<< Exiting reloadConfiguration()');
		return Promise.resolve(undefined);
	}

	public getConfigurationData(): IConfigurationData | null {
		consoleObservableLogger.debug('>>> Entering getConfigurationData()');
		const emptyModel: IConfigurationModel = {
			contents: {},
			keys: [],
			overrides: []
		};
		consoleObservableLogger.debug('<<< Exiting getConfigurationData()');
		return {
			defaults: emptyModel,
			policy: emptyModel,
			application: emptyModel,
			userLocal: emptyModel,
			userRemote: emptyModel,
			workspace: emptyModel,
			folders: []
		};
	}
}

class StandaloneResourceConfigurationService extends Disposable implements ITextResourceConfigurationService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeConfiguration = this._register(new Emitter<ITextResourceConfigurationChangeEvent>());
	public readonly onDidChangeConfiguration = this._onDidChangeConfiguration.event;

	constructor(
		@IConfigurationService private readonly configurationService: StandaloneConfigurationService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService},modelService=${modelService},languageService=${languageService})`);
		this._register(this.configurationService.onDidChangeConfiguration((e) => {
			this._onDidChangeConfiguration.fire({ affectedKeys: e.affectedKeys, affectsConfiguration: (resource: URI, configuration: string) => e.affectsConfiguration(configuration) });
			consoleObservableLogger.debug(`<<< Exiting constructor(configurationService=${configurationService},modelService=${modelService},languageService=${languageService})`);
		}));
	}

	getValue<T>(resource: URI, section?: string): T;
	getValue<T>(resource: URI, position?: IPosition, section?: string): T;
	getValue<T>(resource: URI | undefined, arg2?: unknown, arg3?: unknown) {
		const position: IPosition | null = Pos.isIPosition(arg2) ? arg2 : null;
		const section: string | undefined = position ? (typeof arg3 === 'string' ? arg3 : undefined) : (typeof arg2 === 'string' ? arg2 : undefined);
		const language = resource ? this.getLanguage(resource, position) : undefined;
		if (typeof section === 'undefined') {
			return this.configurationService.getValue<T>({
				resource,
				overrideIdentifier: language
			});
		}
		return this.configurationService.getValue<T>(section, {
			resource,
			overrideIdentifier: language
		});
	}

	inspect<T>(resource: URI | undefined, position: IPosition | null, section: string): IConfigurationValue<Readonly<T>> {
		const language = resource ? this.getLanguage(resource, position) : undefined;
		return this.configurationService.inspect<T>(section, { resource, overrideIdentifier: language });
	}

	private getLanguage(resource: URI, position: IPosition | null): string | null {
		const model = this.modelService.getModel(resource);
		consoleObservableLogger.debug(`getLanguage(resource=${resource},position=${position}): model → ${model}`);
		if (model) {
			consoleObservableLogger.debug(`>>> Entering getLanguage(resource=${resource},position=${position})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguage(resource=${resource},position=${position})`);
			return position ? model.getLanguageIdAtPosition(position.lineNumber, position.column) : model.getLanguageId();
		}
		return this.languageService.guessLanguageIdByFilepathOrFirstLine(resource);
	}

	updateValue(resource: URI, key: string, value: unknown, configurationTarget?: ConfigurationTarget): Promise<void> {
		return this.configurationService.updateValue(key, value, { resource }, configurationTarget);
	}
}

class StandaloneResourcePropertiesService implements ITextResourcePropertiesService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(configurationService=${configurationService})`);
	}

	getEOL(resource: URI, language?: string): string {
		const eol = this.configurationService.getValue('files.eol', { overrideIdentifier: language, resource });
		consoleObservableLogger.debug(`getEOL(resource=${resource},language=${language}): eol → ${eol}`);
		if (eol && typeof eol === 'string' && eol !== 'auto') {
			consoleObservableLogger.debug(`>>> Entering getEOL(resource=${resource},language=${language})`);
		consoleObservableLogger.debug(`<<< Exiting getEOL(resource=${resource},language=${language})`);
			return eol;
		}
		return (isLinux || isMacintosh) ? '\n' : '\r\n';
	}
}

class StandaloneTelemetryService implements ITelemetryService {
	declare readonly _serviceBrand: undefined;
	readonly telemetryLevel = TelemetryLevel.NONE;
	readonly sessionId = 'someValue.sessionId';
	readonly machineId = 'someValue.machineId';
	readonly sqmId = 'someValue.sqmId';
	readonly devDeviceId = 'someValue.devDeviceId';
	readonly firstSessionDate = 'someValue.firstSessionDate';
	readonly sendErrorTelemetry = false;
	setEnabled(): void { }
	setExperimentProperty(): void { }
	setCommonProperty(): void { }
	publicLog() { }
	publicLog2() { }
	publicLogError() { }
	publicLogError2() { }
}

class StandaloneWorkspaceContextService implements IWorkspaceContextService {

	public _serviceBrand: undefined;

	private static readonly SCHEME = 'inmemory';

	private readonly _onDidChangeWorkspaceName = new Emitter<void>();
	public readonly onDidChangeWorkspaceName: Event<void> = this._onDidChangeWorkspaceName.event;

	private readonly _onWillChangeWorkspaceFolders = new Emitter<IWorkspaceFoldersWillChangeEvent>();
	public readonly onWillChangeWorkspaceFolders: Event<IWorkspaceFoldersWillChangeEvent> = this._onWillChangeWorkspaceFolders.event;

	private readonly _onDidChangeWorkspaceFolders = new Emitter<IWorkspaceFoldersChangeEvent>();
	public readonly onDidChangeWorkspaceFolders: Event<IWorkspaceFoldersChangeEvent> = this._onDidChangeWorkspaceFolders.event;

	private readonly _onDidChangeWorkbenchState = new Emitter<WorkbenchState>();
	public readonly onDidChangeWorkbenchState: Event<WorkbenchState> = this._onDidChangeWorkbenchState.event;

	private readonly workspace: IWorkspace;

	constructor() {
		const resource = URI.from({ scheme: StandaloneWorkspaceContextService.SCHEME, authority: 'model', path: '/' });
		this.workspace = { id: STANDALONE_EDITOR_WORKSPACE_ID, folders: [new WorkspaceFolder({ uri: resource, name: '', index: 0 })] };
	}

	getCompleteWorkspace(): Promise<IWorkspace> {
		consoleObservableLogger.debug('>>> Entering getCompleteWorkspace()');
		consoleObservableLogger.debug('<<< Exiting getCompleteWorkspace()');
		return Promise.resolve(this.getWorkspace());
	}

	public getWorkspace(): IWorkspace {
		consoleObservableLogger.debug('>>> Entering getWorkspace()');
		consoleObservableLogger.debug('<<< Exiting getWorkspace()');
		return this.workspace;
	}

	public getWorkbenchState(): WorkbenchState {
		if (this.workspace) {
			consoleObservableLogger.debug('>>> Entering getWorkbenchState()');
			if (this.workspace.configuration) {
				return WorkbenchState.WORKSPACE;
			consoleObservableLogger.debug('<<< Exiting getWorkbenchState()');
			}
			return WorkbenchState.FOLDER;
		}
		return WorkbenchState.EMPTY;
	}

	public hasWorkspaceData(): boolean {
		consoleObservableLogger.debug('>>> Entering hasWorkspaceData()');
		consoleObservableLogger.debug('<<< Exiting hasWorkspaceData()');
		return this.getWorkbenchState() !== WorkbenchState.EMPTY;
	}

	public getWorkspaceFolder(resource: URI): IWorkspaceFolder | null {
		consoleObservableLogger.debug(`>>> Entering getWorkspaceFolder(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getWorkspaceFolder(resource=${resource})`);
		return resource && resource.scheme === StandaloneWorkspaceContextService.SCHEME ? this.workspace.folders[0] : null;
	}

	public isInsideWorkspace(resource: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isInsideWorkspace(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting isInsideWorkspace(resource=${resource})`);
		return resource && resource.scheme === StandaloneWorkspaceContextService.SCHEME;
	}

	public isCurrentWorkspace(workspaceIdOrFolder: IWorkspaceIdentifier | ISingleFolderWorkspaceIdentifier | URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isCurrentWorkspace(workspaceIdOrFolder=${workspaceIdOrFolder})`);
		consoleObservableLogger.debug(`<<< Exiting isCurrentWorkspace(workspaceIdOrFolder=${workspaceIdOrFolder})`);
		return true;
	}
}

export function updateConfigurationService(configurationService: IConfigurationService, source: any, isDiffEditor: boolean): void {
	if (!source) {
		consoleObservableLogger.debug(`>>> Entering updateConfigurationService(configurationService=${configurationService},source=${source},isDiffEditor=${isDiffEditor})`);
		consoleObservableLogger.debug(`<<< Exiting updateConfigurationService(configurationService=${configurationService},source=${source},isDiffEditor=${isDiffEditor})`);
		return;
	}
	if (!(configurationService instanceof StandaloneConfigurationService)) {
		return;
	}
	const toUpdate: [string, unknown][] = [];
	Object.keys(source).forEach((key) => {
		if (isEditorConfigurationKey(key)) {
			toUpdate.push([`editor.${key}`, source[key]]);
		}
		if (isDiffEditor && isDiffEditorConfigurationKey(key)) {
			toUpdate.push([`diffEditor.${key}`, source[key]]);
		}
	});
	if (toUpdate.length > 0) {
		configurationService.updateValues(toUpdate);
	}
}

class StandaloneBulkEditService implements IBulkEditService {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IModelService private readonly _modelService: IModelService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_modelService=${_modelService})`);
		//
		consoleObservableLogger.debug(`<<< Exiting constructor(_modelService=${_modelService})`);
	}

	hasPreviewHandler(): false {
		consoleObservableLogger.debug('>>> Entering hasPreviewHandler()');
		consoleObservableLogger.debug('<<< Exiting hasPreviewHandler()');
		return false;
	}

	setPreviewHandler(): IDisposable {
		consoleObservableLogger.debug('>>> Entering setPreviewHandler()');
		consoleObservableLogger.debug('<<< Exiting setPreviewHandler()');
		return Disposable.None;
	}

	async apply(editsIn: ResourceEdit[] | WorkspaceEdit, _options?: IBulkEditOptions): Promise<IBulkEditResult> {
		const edits = Array.isArray(editsIn) ? editsIn : ResourceEdit.convert(editsIn);
		consoleObservableLogger.debug(`apply(editsIn=${editsIn},_options=${_options}): edits → ${edits}`);
		const textEdits = new Map<ITextModel, ISingleEditOperation[]>();
		consoleObservableLogger.debug(`apply(editsIn=${editsIn},_options=${_options}): textEdits → ${textEdits}`);

		for (const edit of edits) {
			consoleObservableLogger.debug(`>>> Entering apply(editsIn=${editsIn},_options=${_options})`);
			if (!(edit instanceof ResourceTextEdit)) {
				throw new Error('bad edit - only text edits are supported');
			}
			const model = this._modelService.getModel(edit.resource);
			consoleObservableLogger.debug(`apply(editsIn=${editsIn},_options=${_options}): model → ${model}`);
			if (!model) {
				throw new Error('bad edit - model not found');
			}
			if (typeof edit.versionId === 'number' && model.getVersionId() !== edit.versionId) {
				throw new Error('bad state - model changed in the meantime');
			}
			let array = textEdits.get(model);
			consoleObservableLogger.debug(`apply(editsIn=${editsIn},_options=${_options}): array → ${array}`);
			if (!array) {
				array = [];
				textEdits.set(model, array);
			}
			consoleObservableLogger.debug(`<<< Exiting apply(editsIn=${editsIn},_options=${_options})`);
			array.push(EditOperation.replaceMove(Range.lift(edit.textEdit.range), edit.textEdit.text));
		}


		let totalEdits = 0;
		let totalFiles = 0;
		for (const [model, edits] of textEdits) {
			model.pushStackElement();
			model.pushEditOperations([], edits, () => []);
			model.pushStackElement();
			totalFiles += 1;
			totalEdits += edits.length;
		}

		return {
			ariaSummary: strings.format(StandaloneServicesNLS.bulkEditServiceSummary, totalEdits, totalFiles),
			isApplied: totalEdits > 0
		};
	}
}

class StandaloneUriLabelService implements ILabelService {

	declare readonly _serviceBrand: undefined;

	public readonly onDidChangeFormatters: Event<IFormatterChangeEvent> = Event.None;

	public getUriLabel(resource: URI, options?: { relative?: boolean; forceNoTildify?: boolean }): string {
		if (resource.scheme === 'file') {
			consoleObservableLogger.debug(`>>> Entering getUriLabel(resource=${resource},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getUriLabel(resource=${resource},options=${options})`);
			return resource.fsPath;
		}
		return resource.path;
	}

	getUriBasenameLabel(resource: URI): string {
		consoleObservableLogger.debug(`>>> Entering getUriBasenameLabel(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getUriBasenameLabel(resource=${resource})`);
		return basename(resource);
	}

	public getWorkspaceLabel(workspace: IWorkspaceIdentifier | ISingleFolderWorkspaceIdentifier | URI | IWorkspace, options?: { verbose: Verbosity }): string {
		consoleObservableLogger.debug(`>>> Entering getWorkspaceLabel(workspace=${workspace},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getWorkspaceLabel(workspace=${workspace},options=${options})`);
		return '';
	}

	public getSeparator(scheme: string, authority?: string): '/' | '\\' {
		consoleObservableLogger.debug(`>>> Entering getSeparator(scheme=${scheme},authority=${authority})`);
		consoleObservableLogger.debug(`<<< Exiting getSeparator(scheme=${scheme},authority=${authority})`);
		return '/';
	}

	public registerFormatter(formatter: ResourceLabelFormatter): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerFormatter(formatter=${formatter})`);
		consoleObservableLogger.debug(`<<< Exiting registerFormatter(formatter=${formatter})`);
		throw new Error('Not implemented');
	}

	public registerCachedFormatter(formatter: ResourceLabelFormatter): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerCachedFormatter(formatter=${formatter})`);
		consoleObservableLogger.debug(`<<< Exiting registerCachedFormatter(formatter=${formatter})`);
		return this.registerFormatter(formatter);
	}

	public getHostLabel(): string {
		consoleObservableLogger.debug('>>> Entering getHostLabel()');
		consoleObservableLogger.debug('<<< Exiting getHostLabel()');
		return '';
	}

	public getHostTooltip(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getHostTooltip()');
		consoleObservableLogger.debug('<<< Exiting getHostTooltip()');
		return undefined;
	}
}


class StandaloneContextViewService extends ContextViewService {

	constructor(
		@ILayoutService layoutService: ILayoutService,
		@ICodeEditorService private readonly _codeEditorService: ICodeEditorService,
	) {
		super(layoutService);
		consoleObservableLogger.debug(`>>> Entering constructor(layoutService=${layoutService},_codeEditorService=${_codeEditorService})`);
	}

	override showContextView(delegate: IContextViewDelegate, container?: HTMLElement, shadowRoot?: boolean): IOpenContextView {
		if (!container) {
			consoleObservableLogger.debug(`>>> Entering showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot})`);
			const codeEditor = this._codeEditorService.getFocusedCodeEditor() || this._codeEditorService.getActiveCodeEditor();
			if (codeEditor) {
				consoleObservableLogger.debug(`showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot}): codeEditor → ${codeEditor}`);
				container = codeEditor.getContainerDomNode();
			consoleObservableLogger.debug(`<<< Exiting showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot})`);
			}
		}
		consoleObservableLogger.debug(`showContextView(delegate=${delegate},container=${container},shadowRoot=${shadowRoot}): container → ${container}`);
		return super.showContextView(delegate, container, shadowRoot);
	}
}

class StandaloneWorkspaceTrustManagementService implements IWorkspaceTrustManagementService {
	_serviceBrand: undefined;

	private _neverEmitter = new Emitter<never>();
	public readonly onDidChangeTrust: Event<boolean> = this._neverEmitter.event;
	readonly onDidChangeTrustedFolders: Event<void> = this._neverEmitter.event;
	public readonly workspaceResolved = Promise.resolve();
	public readonly workspaceTrustInitialized = Promise.resolve();
	public readonly acceptsOutOfWorkspaceFiles = true;

	isWorkspaceTrusted(): boolean {
		consoleObservableLogger.debug('>>> Entering isWorkspaceTrusted()');
		consoleObservableLogger.debug('<<< Exiting isWorkspaceTrusted()');
		return true;
	}
	isWorkspaceTrustForced(): boolean {
		consoleObservableLogger.debug('>>> Entering isWorkspaceTrustForced()');
		consoleObservableLogger.debug('<<< Exiting isWorkspaceTrustForced()');
		return false;
	}
	canSetParentFolderTrust(): boolean {
		consoleObservableLogger.debug('>>> Entering canSetParentFolderTrust()');
		consoleObservableLogger.debug('<<< Exiting canSetParentFolderTrust()');
		return false;
	}
	async setParentFolderTrust(trusted: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setParentFolderTrust(trusted=${trusted})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting setParentFolderTrust(trusted=${trusted})`);
	}
	canSetWorkspaceTrust(): boolean {
		consoleObservableLogger.debug('>>> Entering canSetWorkspaceTrust()');
		consoleObservableLogger.debug('<<< Exiting canSetWorkspaceTrust()');
		return false;
	}
	async setWorkspaceTrust(trusted: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setWorkspaceTrust(trusted=${trusted})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting setWorkspaceTrust(trusted=${trusted})`);
	}
	getUriTrustInfo(uri: URI): Promise<IWorkspaceTrustUriInfo> {
		consoleObservableLogger.debug(`>>> Entering getUriTrustInfo(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting getUriTrustInfo(uri=${uri})`);
		throw new Error('Method not supported.');
	}
	async setUrisTrust(uri: URI[], trusted: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setUrisTrust(uri=${uri},trusted=${trusted})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting setUrisTrust(uri=${uri},trusted=${trusted})`);
	}
	getTrustedUris(): URI[] {
		consoleObservableLogger.debug('>>> Entering getTrustedUris()');
		consoleObservableLogger.debug('<<< Exiting getTrustedUris()');
		return [];
	}
	async setTrustedUris(uris: URI[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering setTrustedUris(uris=${uris})`);
		// noop
		consoleObservableLogger.debug(`<<< Exiting setTrustedUris(uris=${uris})`);
	}
	addWorkspaceTrustTransitionParticipant(participant: IWorkspaceTrustTransitionParticipant): IDisposable {
		consoleObservableLogger.debug(`>>> Entering addWorkspaceTrustTransitionParticipant(participant=${participant})`);
		consoleObservableLogger.debug(`<<< Exiting addWorkspaceTrustTransitionParticipant(participant=${participant})`);
		throw new Error('Method not supported.');
	}
}

class StandaloneLanguageService extends LanguageService {
	constructor() {
		super();
	}
}

class StandaloneLogService extends LogService {
	constructor() {
		super(new ConsoleLogger());
	}
}

class StandaloneContextMenuService extends ContextMenuService {
	constructor(
		@ITelemetryService telemetryService: ITelemetryService,
		@INotificationService notificationService: INotificationService,
		@IContextViewService contextViewService: IContextViewService,
		@IKeybindingService keybindingService: IKeybindingService,
		@IMenuService menuService: IMenuService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super(telemetryService, notificationService, contextViewService, keybindingService, menuService, contextKeyService);
		consoleObservableLogger.debug(`>>> Entering constructor(telemetryService=${telemetryService},notificationService=${notificationService},contextViewService=${contextViewService},keybindingService=${keybindingService},menuService=${menuService},contextKeyService=${contextKeyService})`);
		this.configure({ blockMouse: false }); // we do not want that in the standalone editor
		consoleObservableLogger.debug(`<<< Exiting constructor(telemetryService=${telemetryService},notificationService=${notificationService},contextViewService=${contextViewService},keybindingService=${keybindingService},menuService=${menuService},contextKeyService=${contextKeyService})`);
	}
}

class StandaloneAccessbilitySignalService implements IAccessibilitySignalService {
	_serviceBrand: undefined;
	async playSignal(cue: AccessibilitySignal, options: {}): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering playSignal(cue=${cue},options=${options})`);
	}

	async playSignals(cues: AccessibilitySignal[]): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering playSignals(cues=${cues})`);
	}

	getEnabledState(signal: AccessibilitySignal, userGesture: boolean, modality?: AccessibilityModality | undefined): IValueWithChangeEvent<boolean> {
		consoleObservableLogger.debug(`>>> Entering getEnabledState(signal=${signal},userGesture=${userGesture},modality=${modality})`);
		consoleObservableLogger.debug(`<<< Exiting getEnabledState(signal=${signal},userGesture=${userGesture},modality=${modality})`);
		return ValueWithChangeEvent.const(false);
	}

	getDelayMs(signal: AccessibilitySignal, modality: AccessibilityModality): number {
		consoleObservableLogger.debug(`>>> Entering getDelayMs(signal=${signal},modality=${modality})`);
		consoleObservableLogger.debug(`<<< Exiting getDelayMs(signal=${signal},modality=${modality})`);
		return 0;
	}

	isSoundEnabled(cue: AccessibilitySignal): boolean {
		consoleObservableLogger.debug(`>>> Entering isSoundEnabled(cue=${cue})`);
		consoleObservableLogger.debug(`<<< Exiting isSoundEnabled(cue=${cue})`);
		return false;
	}

	isAnnouncementEnabled(cue: AccessibilitySignal): boolean {
		consoleObservableLogger.debug(`>>> Entering isAnnouncementEnabled(cue=${cue})`);
		consoleObservableLogger.debug(`<<< Exiting isAnnouncementEnabled(cue=${cue})`);
		return false;
	}

	onSoundEnabledChanged(cue: AccessibilitySignal): Event<void> {
		consoleObservableLogger.debug(`>>> Entering onSoundEnabledChanged(cue=${cue})`);
		consoleObservableLogger.debug(`<<< Exiting onSoundEnabledChanged(cue=${cue})`);
		return Event.None;
	}

	async playSound(cue: Sound, allowManyInParallel?: boolean | undefined): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering playSound(cue=${cue},allowManyInParallel=${allowManyInParallel})`);
	}
	playSignalLoop(cue: AccessibilitySignal): IDisposable {
		consoleObservableLogger.debug(`>>> Entering playSignalLoop(cue=${cue})`);
		consoleObservableLogger.debug(`<<< Exiting playSignalLoop(cue=${cue})`);
		return toDisposable(() => { });
	}
}

class StandaloneDefaultAccountService implements IDefaultAccountService {
	declare readonly _serviceBrand: undefined;

	readonly onDidChangeDefaultAccount: Event<IDefaultAccount | null> = Event.None;
	readonly onDidChangePolicyData: Event<IPolicyData | null> = Event.None;
	readonly policyData: IPolicyData | null = null;
	readonly currentDefaultAccount: IDefaultAccount | null = null;
	readonly copilotTokenInfo = null;
	readonly onDidChangeCopilotTokenInfo: Event<null> = Event.None;
	readonly managedSettingsFetchStatus: null = null;
	readonly managedSettingsFetchedAt: null = null;
	readonly managedSettingsRawResponse: unknown = null;
	readonly managedSettingsCompatibilityError = null;
	readonly onDidChangeManagedSettingsCompatibilityError = Event.None;

	async getDefaultAccount(): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug('>>> Entering getDefaultAccount()');
		consoleObservableLogger.debug('<<< Exiting getDefaultAccount()');
		return null;
	}

	setDefaultAccountProvider(): void {
		consoleObservableLogger.debug('>>> Entering setDefaultAccountProvider()');
		// no-op
		consoleObservableLogger.debug('<<< Exiting setDefaultAccountProvider()');
	}

	async refresh(): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug('>>> Entering refresh()');
		consoleObservableLogger.debug('<<< Exiting refresh()');
		return null;
	}

	getDefaultAccountAuthenticationProvider(): IDefaultAccountAuthenticationProvider {
		consoleObservableLogger.debug('>>> Entering getDefaultAccountAuthenticationProvider()');
		consoleObservableLogger.debug('<<< Exiting getDefaultAccountAuthenticationProvider()');
		return { id: 'default', name: 'Default', enterprise: false };
	}

	resolveGitHubUrl(path: string): string {
		consoleObservableLogger.debug(`>>> Entering resolveGitHubUrl(path=${path})`);
		consoleObservableLogger.debug(`<<< Exiting resolveGitHubUrl(path=${path})`);
		return `https://github.com/${path}`;
	}

	async signIn(): Promise<IDefaultAccount | null> {
		consoleObservableLogger.debug('>>> Entering signIn()');
		consoleObservableLogger.debug('<<< Exiting signIn()');
		return null;
	}

	async signOut(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering signOut()');
		// no-op
		consoleObservableLogger.debug('<<< Exiting signOut()');
	}
}

export interface IEditorOverrideServices {
	[index: string]: unknown;
}


registerSingleton(IWebWorkerService, StandaloneWebWorkerService, InstantiationType.Eager);
registerSingleton(ILogService, StandaloneLogService, InstantiationType.Eager);
registerSingleton(IConfigurationService, StandaloneConfigurationService, InstantiationType.Eager);
registerSingleton(ITextResourceConfigurationService, StandaloneResourceConfigurationService, InstantiationType.Eager);
registerSingleton(ITextResourcePropertiesService, StandaloneResourcePropertiesService, InstantiationType.Eager);
registerSingleton(IWorkspaceContextService, StandaloneWorkspaceContextService, InstantiationType.Eager);
registerSingleton(ILabelService, StandaloneUriLabelService, InstantiationType.Eager);
registerSingleton(ITelemetryService, StandaloneTelemetryService, InstantiationType.Eager);
registerSingleton(IDialogService, StandaloneDialogService, InstantiationType.Eager);
registerSingleton(IEnvironmentService, StandaloneEnvironmentService, InstantiationType.Eager);
registerSingleton(INotificationService, StandaloneNotificationService, InstantiationType.Eager);
registerSingleton(IMarkerService, MarkerService, InstantiationType.Eager);
registerSingleton(ILanguageService, StandaloneLanguageService, InstantiationType.Eager);
registerSingleton(IStandaloneThemeService, StandaloneThemeService, InstantiationType.Eager);
registerSingleton(IModelService, ModelService, InstantiationType.Eager);
registerSingleton(IMarkerDecorationsService, MarkerDecorationsService, InstantiationType.Eager);
registerSingleton(IContextKeyService, ContextKeyService, InstantiationType.Eager);
registerSingleton(IProgressService, StandaloneProgressService, InstantiationType.Eager);
registerSingleton(IEditorProgressService, StandaloneEditorProgressService, InstantiationType.Eager);
registerSingleton(IStorageService, InMemoryStorageService, InstantiationType.Eager);
registerSingleton(IBulkEditService, StandaloneBulkEditService, InstantiationType.Eager);
registerSingleton(IWorkspaceTrustManagementService, StandaloneWorkspaceTrustManagementService, InstantiationType.Eager);
registerSingleton(ITextModelService, StandaloneTextModelService, InstantiationType.Eager);
registerSingleton(IAccessibilityService, AccessibilityService, InstantiationType.Eager);
registerSingleton(IListService, ListService, InstantiationType.Eager);
registerSingleton(ICommandService, StandaloneCommandService, InstantiationType.Eager);
registerSingleton(IKeybindingService, StandaloneKeybindingService, InstantiationType.Eager);
registerSingleton(IQuickInputService, StandaloneQuickInputService, InstantiationType.Eager);
registerSingleton(IContextViewService, StandaloneContextViewService, InstantiationType.Eager);
registerSingleton(IOpenerService, OpenerService, InstantiationType.Eager);
registerSingleton(IClipboardService, BrowserClipboardService, InstantiationType.Eager);
registerSingleton(IContextMenuService, StandaloneContextMenuService, InstantiationType.Eager);
registerSingleton(IMenuService, MenuService, InstantiationType.Eager);
registerSingleton(IAccessibilitySignalService, StandaloneAccessbilitySignalService, InstantiationType.Eager);
registerSingleton(ITreeSitterLibraryService, StandaloneTreeSitterLibraryService, InstantiationType.Eager);
registerSingleton(ILoggerService, NullLoggerService, InstantiationType.Eager);
registerSingleton(IDataChannelService, NullDataChannelService, InstantiationType.Eager);
registerSingleton(IDefaultAccountService, StandaloneDefaultAccountService, InstantiationType.Eager);
registerSingleton(IRenameSymbolTrackerService, NullRenameSymbolTrackerService, InstantiationType.Eager);
registerSingleton(IUserInteractionService, UserInteractionService, InstantiationType.Eager);

/**
 * We don't want to eagerly instantiate services because embedders get a one time chance
 * to override services when they create the first editor.
 */
export namespace StandaloneServices {

	const serviceCollection = new ServiceCollection();
	for (const [id, descriptor] of getSingletonServiceDescriptors()) {
		serviceCollection.set(id, descriptor);
	}

	const instantiationService = new InstantiationService(serviceCollection, true);
	serviceCollection.set(IInstantiationService, instantiationService);

	export function get<T>(serviceId: ServiceIdentifier<T>): T {
		if (!initialized) {
			initialize({});
		}
		const r = serviceCollection.get(serviceId);
		if (!r) {
			throw new Error('Missing service ' + serviceId);
		}
		if (r instanceof SyncDescriptor) {
			return instantiationService.invokeFunction((accessor) => accessor.get(serviceId));
		} else {
			return r;
		}
	}

	let initialized = false;
	const onDidInitialize = new Emitter<void>();
	export function initialize(overrides: IEditorOverrideServices): IInstantiationService {
		if (initialized) {
			consoleObservableLogger.debug(`>>> Entering initialize(overrides=${overrides})`);
			consoleObservableLogger.error(`Exception in initialize(overrides=${overrides}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting initialize(overrides=${overrides})`);
			return instantiationService;
		}
		initialized = true;

		// Add singletons that were registered after this module loaded
		for (const [id, descriptor] of getSingletonServiceDescriptors()) {
			if (!serviceCollection.get(id)) {
				serviceCollection.set(id, descriptor);
			}
		}

		// Initialize the service collection with the overrides, but only if the
		// service was not instantiated in the meantime.
		for (const serviceId in overrides) {
			if (overrides.hasOwnProperty(serviceId)) {
				const serviceIdentifier = createDecorator(serviceId);
				consoleObservableLogger.debug(`initialize(overrides=${overrides}): serviceIdentifier → ${serviceIdentifier}`);
				const r = serviceCollection.get(serviceIdentifier);
				consoleObservableLogger.debug(`initialize(overrides=${overrides}): r → ${r}`);
				if (r instanceof SyncDescriptor) {
					serviceCollection.set(serviceIdentifier, overrides[serviceId]);
				}
			}
		}

		// Instantiate all editor features
		const editorFeatures = getEditorFeatures();
		consoleObservableLogger.debug(`initialize(overrides=${overrides}): editorFeatures → ${editorFeatures}`);
		for (const feature of editorFeatures) {
			try {
				instantiationService.createInstance(feature);
			} catch (err) {
				onUnexpectedError(err);
			}
		}

		onDidInitialize.fire();

		return instantiationService;
	}

	/**
	 * Executes callback once services are initialized.
	 */
	export function withServices(callback: () => IDisposable): IDisposable {
		if (initialized) {
			return callback();
		}

		const disposable = new DisposableStore();
		consoleObservableLogger.debug(`withServices(callback=${callback}): disposable → ${disposable}`);

		const listener = disposable.add(onDidInitialize.event(() => {
			listener.dispose();
			disposable.add(callback());
		}));

		consoleObservableLogger.debug(`withServices(callback=${callback}): listener → ${listener}`);
		return disposable;
	}

}
