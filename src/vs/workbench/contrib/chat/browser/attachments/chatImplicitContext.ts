consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableMap, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { autorun } from '../../../../../base/common/observable.js';
import { basename, isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { getCodeEditor, ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { ICodeEditorService } from '../../../../../editor/browser/services/codeEditorService.js';
import { isLocation, Location } from '../../../../../editor/common/languages.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { EditorsOrder } from '../../../../common/editor.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { getNotebookEditorFromEditorPane, INotebookEditor } from '../../../notebook/browser/notebookBrowser.js';
import { WebviewEditor } from '../../../webviewPanel/browser/webviewEditor.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IChatEditingService } from '../../common/editing/chatEditingService.js';
import { IChatService } from '../../common/chatService/chatService.js';
import { IChatRequestImplicitVariableEntry, IChatRequestVariableEntry, isStringImplicitContextValue, StringChatContextValue, ChatContextIconPath } from '../../common/attachments/chatVariableEntries.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { ILanguageModelIgnoredFilesService } from '../../common/ignoredFiles.js';
import { IChatWidget, IChatWidgetService } from '../chat.js';
import { IChatContextService } from '../contextContrib/chatContextService.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { BrowserEditorInput } from '../../../browserView/common/browserEditorInput.js';

export class ChatImplicitContextContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'chat.implicitContext';

	private readonly _currentCancelTokenSource: MutableDisposable<CancellationTokenSource>;

	private _implicitContextEnablement: { [mode: string]: string };

	constructor(
		@ICodeEditorService private readonly codeEditorService: ICodeEditorService,
		@IEditorService private readonly editorService: IEditorService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IChatService private readonly chatService: IChatService,
		@IChatEditingService private readonly chatEditingService: IChatEditingService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ILanguageModelIgnoredFilesService private readonly ignoredFilesService: ILanguageModelIgnoredFilesService,
		@IChatContextService private readonly chatContextService: IChatContextService
	) {
		super();
		this._currentCancelTokenSource = this._register(new MutableDisposable<CancellationTokenSource>());
		this._implicitContextEnablement = this.configurationService.getValue<{ [mode: string]: string }>('chat.implicitContext.enabled');

		const activeEditorDisposables = this._register(new DisposableStore());

		this._register(Event.runAndSubscribe(
			editorService.onDidActiveEditorChange,
			(() => {
				activeEditorDisposables.clear();
				consoleObservableLogger.debug(`constructor(codeEditorService=${codeEditorService},editorService=${editorService},chatWidgetService=${chatWidgetService},chatService=${chatService},chatEditingService=${chatEditingService},configurationService=${configurationService},ignoredFilesService=${ignoredFilesService},chatContextService=${chatContextService}): activeEditorDisposables → ${activeEditorDisposables}`);
				const codeEditor = this.findActiveCodeEditor();
				if (codeEditor) {
					activeEditorDisposables.add(Event.debounce(
						Event.any(
							codeEditor.onDidChangeModel,
							codeEditor.onDidChangeModelLanguage,
							codeEditor.onDidChangeCursorSelection,
							codeEditor.onDidScrollChange),
						() => undefined,
						500)(() => this.updateImplicitContext()));
				}

				const notebookEditor = this.findActiveNotebookEditor();
				consoleObservableLogger.debug(`constructor(codeEditorService=${codeEditorService},editorService=${editorService},chatWidgetService=${chatWidgetService},chatService=${chatService},chatEditingService=${chatEditingService},configurationService=${configurationService},ignoredFilesService=${ignoredFilesService},chatContextService=${chatContextService}): notebookEditor → ${notebookEditor}`);
				if (notebookEditor) {
					const activeCellDisposables = activeEditorDisposables.add(new DisposableStore());
					consoleObservableLogger.debug(`constructor(codeEditorService=${codeEditorService},editorService=${editorService},chatWidgetService=${chatWidgetService},chatService=${chatService},chatEditingService=${chatEditingService},configurationService=${configurationService},ignoredFilesService=${ignoredFilesService},chatContextService=${chatContextService}): activeCellDisposables → ${activeCellDisposables}`);
					activeEditorDisposables.add(notebookEditor.onDidChangeActiveCell(() => {
						activeCellDisposables.clear();
						const codeEditor = this.codeEditorService.getActiveCodeEditor();
						if (codeEditor && codeEditor.getModel()?.uri.scheme === Schemas.vscodeNotebookCell) {
							activeCellDisposables.add(Event.debounce(
								Event.any(
									codeEditor.onDidChangeModel,
									codeEditor.onDidChangeCursorSelection,
									codeEditor.onDidScrollChange),
								() => undefined,
								500)(() => this.updateImplicitContext()));
						}
					}));

					activeEditorDisposables.add(Event.debounce(
						Event.any(
							notebookEditor.onDidChangeModel,
							notebookEditor.onDidChangeActiveCell
						),
						() => undefined,
						500)(() => this.updateImplicitContext()));
				}
				const webviewEditor = this.findActiveWebviewEditor();
				consoleObservableLogger.debug(`constructor(codeEditorService=${codeEditorService},editorService=${editorService},chatWidgetService=${chatWidgetService},chatService=${chatService},chatEditingService=${chatEditingService},configurationService=${configurationService},ignoredFilesService=${ignoredFilesService},chatContextService=${chatContextService}): webviewEditor → ${webviewEditor}`);
				if (webviewEditor) {
					activeEditorDisposables.add(Event.debounce((webviewEditor.input as WebviewInput).webview.onMessage, () => undefined, 500)(() => {
						this.updateImplicitContext();
					}));
				}

				this.updateImplicitContext();
			})));
		this._register(autorun((reader) => {
			this.chatEditingService.editingSessionsObs.read(reader);
			this.updateImplicitContext();
		}));
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('chat.implicitContext.enabled')) {
				this._implicitContextEnablement = this.configurationService.getValue<{ [mode: string]: string }>('chat.implicitContext.enabled');
				this.updateImplicitContext();
			}
		}));
		this._register(this.chatService.onDidSubmitRequest(({ chatSessionResource }) => {
			const widget = this.chatWidgetService.getWidgetBySessionResource(chatSessionResource);
			consoleObservableLogger.debug(`constructor(codeEditorService=${codeEditorService},editorService=${editorService},chatWidgetService=${chatWidgetService},chatService=${chatService},chatEditingService=${chatEditingService},configurationService=${configurationService},ignoredFilesService=${ignoredFilesService},chatContextService=${chatContextService}): widget → ${widget}`);
			if (!widget?.input.implicitContext) {
				return;
			}
			if (this._implicitContextEnablement[widget.location] === 'first' && widget.viewModel?.getItems().length !== 0) {
				widget.input.implicitContext.setValues([]);
			}
		}));
		this._register(this.chatWidgetService.onDidAddWidget(async (widget) => {
			await this.updateImplicitContext(widget);
		}));
	}

	private findActiveCodeEditor(): ICodeEditor | undefined {
		const codeEditor = this.codeEditorService.getActiveCodeEditor();
		if (codeEditor) {
			consoleObservableLogger.debug('>>> Entering findActiveCodeEditor()');
			const model = codeEditor.getModel();
			if (model?.uri.scheme === Schemas.vscodeNotebookCell) {
				return undefined;
			}

			if (model && model.uri.scheme !== Schemas.vscodeChatResponseResource) {
				return codeEditor;
			consoleObservableLogger.debug('<<< Exiting findActiveCodeEditor()');
			}
		}
		for (const codeOrDiffEditor of this.editorService.getVisibleTextEditorControls(EditorsOrder.MOST_RECENTLY_ACTIVE)) {
			const codeEditor = getCodeEditor(codeOrDiffEditor);
			consoleObservableLogger.debug(`findActiveCodeEditor(): codeEditor → ${codeEditor}`);
			if (!codeEditor) {
				continue;
			}

			// Chat's own resources are already part of the conversation, so an
			// editor such as an opened pasted-text artifact is passed over rather
			// than suggested back as an attachment.
			const model = codeEditor.getModel();
			consoleObservableLogger.debug(`findActiveCodeEditor(): model → ${model}`);
			if (model && model.uri.scheme !== Schemas.vscodeChatResponseResource) {
				return codeEditor;
			}
		}
		return undefined;
	}

	private findActiveWebviewEditor(): WebviewEditor | undefined {
		const activeEditorPane = this.editorService.activeEditorPane;
		consoleObservableLogger.debug(`findActiveWebviewEditor(): activeEditorPane → ${activeEditorPane}`);
		consoleObservableLogger.debug('>>> Entering findActiveWebviewEditor()');
		if (activeEditorPane?.input instanceof WebviewInput) {
		consoleObservableLogger.debug('<<< Exiting findActiveWebviewEditor()');
			return activeEditorPane as WebviewEditor;
		}
		return undefined;
	}

	private findActiveBrowserEditor(): BrowserEditorInput | undefined {
		const activeEditorPane = this.editorService.activeEditorPane;
		consoleObservableLogger.debug(`findActiveBrowserEditor(): activeEditorPane → ${activeEditorPane}`);
		consoleObservableLogger.debug('>>> Entering findActiveBrowserEditor()');
		if (activeEditorPane?.input instanceof BrowserEditorInput) {
		consoleObservableLogger.debug('<<< Exiting findActiveBrowserEditor()');
			return activeEditorPane.input;
		}
		return undefined;
	}

	private findActiveNotebookEditor(): INotebookEditor | undefined {
		consoleObservableLogger.debug('>>> Entering findActiveNotebookEditor()');
		consoleObservableLogger.debug('<<< Exiting findActiveNotebookEditor()');
		return getNotebookEditorFromEditorPane(this.editorService.activeEditorPane);
	}

	private async updateImplicitContext(updateWidget?: IChatWidget): Promise<void> {
		const cancelTokenSource = this._currentCancelTokenSource.value = new CancellationTokenSource();
		const codeEditor = this.findActiveCodeEditor();
		const model = codeEditor?.getModel();
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): model → ${model}`);
		const selection = codeEditor?.getSelection();
		const useSuggestedContext = this.configurationService.getValue<boolean>('chat.implicitContext.suggestedContext');
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): useSuggestedContext → ${useSuggestedContext}`);
		let newValue: Location | URI | StringChatContextValue | undefined;
		let isSelection = false;
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): isSelection → ${isSelection}`);

		let languageId: string | undefined;
		let providerContext: StringChatContextValue | undefined;
		if (model) {
			consoleObservableLogger.debug(`>>> Entering updateImplicitContext(updateWidget=${updateWidget})`);
			languageId = model.getLanguageId();
			if (selection && !selection.isEmpty()) {
				newValue = { uri: model.uri, range: selection } satisfies Location;
				isSelection = true;
			} else {
				if (useSuggestedContext) {
					newValue = model.uri;
				} else {
					const visibleRanges = codeEditor?.getVisibleRanges();
					if (visibleRanges && visibleRanges.length > 0) {
						// Merge visible ranges. Maybe the reference value could actually be an array of Locations?
						// Something like a Location with an array of Ranges?
						let range = visibleRanges[0];
						visibleRanges.slice(1).forEach(r => {
							range = range.plusRange(r);
						});
						newValue = { uri: model.uri, range } satisfies Location;
					} else {
						newValue = model.uri;
					}
				}
			}
			// Also check if a chat context provider can provide additional context for this text editor resource
			consoleObservableLogger.debug(`<<< Exiting updateImplicitContext(updateWidget=${updateWidget})`);
			providerContext = await this.chatContextService.contextForResource(model.uri, languageId);
		}

		const notebookEditor = this.findActiveNotebookEditor();
		if (notebookEditor?.isReplHistory) {
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): notebookEditor → ${notebookEditor}`);
			// The chat APIs don't work well with Interactive Windows
			newValue = undefined;
		} else if (notebookEditor) {
			const activeCell = notebookEditor.getActiveCell();
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): activeCell → ${activeCell}`);
			if (activeCell) {
				const codeEditor = this.codeEditorService.getActiveCodeEditor();
				consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): codeEditor → ${codeEditor}`);
				const selection = codeEditor?.getSelection();
				consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): selection → ${selection}`);
				const visibleRanges = codeEditor?.getVisibleRanges() || [];
				consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): visibleRanges → ${visibleRanges}`);
				newValue = activeCell.uri;
				const cellModel = codeEditor?.getModel();
				consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): cellModel → ${cellModel}`);
				if (cellModel && isEqual(cellModel.uri, activeCell.uri)) {
					if (selection && !selection.isEmpty()) {
						newValue = { uri: activeCell.uri, range: selection } satisfies Location;
						isSelection = true;
					} else if (visibleRanges.length > 0) {
						// If the entire cell is visible, just use the cell URI, no need to specify range.
						if (!isEntireCellVisible(cellModel, visibleRanges)) {
							// Merge visible ranges. Maybe the reference value could actually be an array of Locations?
							// Something like a Location with an array of Ranges?
							let range = visibleRanges[0];
							consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): range → ${range}`);
							visibleRanges.slice(1).forEach(r => {
								range = range.plusRange(r);
							});
							newValue = { uri: activeCell.uri, range } satisfies Location;
						}
					}
				}
			} else {
				newValue = notebookEditor.textModel?.uri;
			}
		}

		const webviewEditor = this.findActiveWebviewEditor();
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): webviewEditor → ${webviewEditor}`);
		if (webviewEditor?.input instanceof WebviewInput && webviewEditor.input.resource) {
			const webviewContext = await this.chatContextService.contextForResource(webviewEditor.input.resource, undefined, webviewEditor.input.viewType);
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): webviewContext → ${webviewContext}`);
			if (webviewContext) {
				newValue = webviewContext;
			}
		}

		const browser = this.findActiveBrowserEditor();
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): browser → ${browser}`);
		if (browser?.isSharingAvailable && useSuggestedContext) {
			newValue = browser.resource;
		}

		const uri = newValue instanceof URI ? newValue : (isStringImplicitContextValue(newValue) ? undefined : newValue?.uri);
		if (uri && (
			await this.ignoredFilesService.fileIsIgnored(uri, cancelTokenSource.token) ||
			uri.path.endsWith('.copilotmd'))
		) {
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): uri → ${uri}`);
			newValue = undefined;
		}

		if (cancelTokenSource.token.isCancellationRequested) {
			return;
		}

		const widgets = updateWidget ? [updateWidget] : [...this.chatWidgetService.getWidgetsByLocations(ChatAgentLocation.Chat), ...this.chatWidgetService.getWidgetsByLocations(ChatAgentLocation.EditorInline)];
		consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): widgets → ${widgets}`);
		for (const widget of widgets) {
			if (!widget.input.implicitContext) {
				continue;
			}
			const setting = this._implicitContextEnablement[widget.location];
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): setting → ${setting}`);
			const isFirstInteraction = widget.viewModel?.getItems().length === 0;
			consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): isFirstInteraction → ${isFirstInteraction}`);
			if ((setting === 'always' || setting === 'first' && isFirstInteraction)) {
				// When there's a non-code active editor (e.g. Settings is open), preserve
				// existing values so the attachment bar stays visible.
				// But when there's no active editor at all, clear the values.
				const hasActiveEditor = !!this.editorService.activeEditor;
				consoleObservableLogger.debug(`updateImplicitContext(updateWidget=${updateWidget}): hasActiveEditor → ${hasActiveEditor}`);
				if (newValue !== undefined || !widget.input.implicitContext.hasValue || !hasActiveEditor) {
					widget.input.implicitContext.setValues([{ value: newValue, isSelection }, { value: providerContext, isSelection: false }]);
				}
			} else {
				widget.input.implicitContext.setValues([]);
			}
		}
	}
}

function isEntireCellVisible(cellModel: ITextModel, visibleRanges: IRange[]): boolean {
	if (visibleRanges.length === 1 && visibleRanges[0].startLineNumber === 1 && visibleRanges[0].startColumn === 1 && visibleRanges[0].endLineNumber === cellModel.getLineCount() && visibleRanges[0].endColumn === cellModel.getLineMaxColumn(visibleRanges[0].endLineNumber)) {
		consoleObservableLogger.debug(`>>> Entering isEntireCellVisible(cellModel=${cellModel},visibleRanges=${visibleRanges})`);
	consoleObservableLogger.debug(`<<< Exiting isEntireCellVisible(cellModel=${cellModel},visibleRanges=${visibleRanges})`);
		return true;
	}
	return false;
}

interface ImplicitContextWithSelection {
	value: Location | URI | StringChatContextValue | undefined;
	isSelection: boolean;
}

export class ChatImplicitContexts extends Disposable {
	private _onDidChangeValue = this._register(new Emitter<void>());
	readonly onDidChangeValue = this._onDidChangeValue.event;

	private _values: DisposableMap<ChatImplicitContext, DisposableStore> = this._register(new DisposableMap());
	private readonly _valuesDisposables: DisposableStore = this._register(new DisposableStore());
	private _enabled = false;

	setValues(values: ImplicitContextWithSelection[]): void {
		this._valuesDisposables.clear();
		this._values.clearAndDisposeAll();

		if (!values || values.length === 0) {
			consoleObservableLogger.debug(`>>> Entering setValues(values=${values})`);
			this._onDidChangeValue.fire();
			return;
		}

		const definedValues = values.filter(value => value.value !== undefined);
		for (const value of definedValues) {
			const implicitContext = new ChatImplicitContext();
			consoleObservableLogger.debug(`setValues(values=${values}): implicitContext → ${implicitContext}`);
			implicitContext.setValue(value.value, value.isSelection);
			implicitContext.enabled = this._enabled;
			consoleObservableLogger.debug(`setValues(values=${values}): implicitContext.enabled → ${implicitContext.enabled}`);
			const disposableStore = new DisposableStore();
			consoleObservableLogger.debug(`setValues(values=${values}): disposableStore → ${disposableStore}`);
			disposableStore.add(implicitContext.onDidChangeValue(() => {
				this._onDidChangeValue.fire();
			}));
			disposableStore.add(implicitContext);
			this._values.set(implicitContext, disposableStore);
		}
		this._onDidChangeValue.fire();
		consoleObservableLogger.debug(`setValues(values=${values}): definedValues → ${definedValues}`);
	}

	get values(): ChatImplicitContext[] {
		return Array.from(this._values.keys());
	}

	get hasEnabled(): boolean {
		return Array.from(this._values.keys()).some(v => v.enabled);
	}

	setEnabled(enabled: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setEnabled(enabled=${enabled})`);
		this._enabled = enabled;
		this.values.forEach((v) => v.enabled = enabled);
		consoleObservableLogger.debug(`setEnabled(enabled=${enabled}): this._enabled → ${this._enabled}`);
	}

	get hasValue(): boolean {
		return this.values.some(v => v.value !== undefined);
	}

	get hasNonUri(): boolean {
		return this.values.some(v => v.value !== undefined && !URI.isUri(v.value));
	}

	getLocations(): Location[] {
		consoleObservableLogger.debug('>>> Entering getLocations()');
		consoleObservableLogger.debug('<<< Exiting getLocations()');
		return this.values.filter(v => isLocation(v.value)).map(v => v.value as Location);
	}

	getUris(): URI[] {
		consoleObservableLogger.debug('>>> Entering getUris()');
		consoleObservableLogger.debug('<<< Exiting getUris()');
		return this.values.filter(v => URI.isUri(v.value)).map(v => v.value as URI);
	}

	get hasNonStringContext(): boolean {
		return this.values.some(v => v.value !== undefined && !isStringImplicitContextValue(v.value));
	}

	enabledBaseEntries(includeAllLocations: boolean): IChatRequestVariableEntry[] {
		consoleObservableLogger.debug(`>>> Entering enabledBaseEntries(includeAllLocations=${includeAllLocations})`);
		return this.values.flatMap(v => {
			if (v.enabled) {
				return v.toBaseEntries();
			} else if (includeAllLocations && isLocation(v.value)) {
				consoleObservableLogger.debug(`<<< Exiting enabledBaseEntries(includeAllLocations=${includeAllLocations})`);
				return v.toBaseEntries();
			}
			return [];
		});
	}
}

export class ChatImplicitContext extends Disposable implements IChatRequestImplicitVariableEntry {
	get id() {
		consoleObservableLogger.debug('>>> Entering id()');
		if (URI.isUri(this.value)) {
			return 'vscode.implicit.file';
		} else if (isStringImplicitContextValue(this.value)) {
			return 'vscode.implicit.string';
		} else if (this.value) {
			if (this._isSelection) {
				return 'vscode.implicit.selection';
			} else {
				return 'vscode.implicit.viewport';
			}
		} else {
			consoleObservableLogger.debug('<<< Exiting id()');
			return 'vscode.implicit';
		}
	}

	get name(): string {
		if (URI.isUri(this.value)) {
			if (this.value.scheme === Schemas.vscodeBrowser) {
				return `browser`;
			}
			return `file:${basename(this.value)}`;
		}
		if (isLocation(this.value)) {
			return `file:${basename(this.value.uri)}`;
		}
		if (isStringImplicitContextValue(this.value)) {
			if (this.value.name === undefined && this.value.resourceUri === undefined) {
				throw new Error('ChatContextItem must have either a label or a resourceUri');
			}
			return this.value.name ?? basename(this.value.resourceUri!);
		}
		return 'implicit';
	}

	readonly kind = 'implicit';

	get modelDescription(): string {
		if (URI.isUri(this.value)) {
			return `User's active file`;
		} else if (isStringImplicitContextValue(this.value)) {
			if (this.value.name === undefined && this.value.resourceUri === undefined) {
				throw new Error('ChatContextItem must have either a label or a resourceUri');
			}
			const contextName = this.value.name ?? basename(this.value.resourceUri!);
			return this.value.modelDescription ?? `User's active context from ${contextName}`;
		} else if (this._isSelection) {
			return `User's active selection`;
		} else {
			return `User's current visible code`;
		}
	}

	readonly isFile = true;

	private _isSelection = false;
	public get isSelection(): boolean {
		return this._isSelection;
	}

	private _onDidChangeValue = this._register(new Emitter<void>());
	readonly onDidChangeValue = this._onDidChangeValue.event;

	private _value: Location | URI | StringChatContextValue | undefined;
	get value() {
		consoleObservableLogger.debug('>>> Entering value()');
		consoleObservableLogger.debug('<<< Exiting value()');
		return this._value;
	}

	private _enabled = false;
	get enabled() {
		consoleObservableLogger.debug('>>> Entering enabled()');
		consoleObservableLogger.debug(`enabled(value=${value}): this._enabled → ${this._enabled}`);
		return this._enabled;
	}

	set enabled(value: boolean) {
		this._enabled = value;
		this._onDidChangeValue.fire();
	}

	private _uri: URI | undefined;
	get uri(): URI | undefined {
		if (isStringImplicitContextValue(this.value)) {
			return this.value.uri;
		}
		return this._uri;
	}

	get iconPath(): ChatContextIconPath | undefined {
		if (isStringImplicitContextValue(this.value)) {
			return this.value.iconPath;
		}
		return undefined;
	}

	setValue(value: Location | URI | StringChatContextValue | undefined, isSelection: boolean): void {
		if (isStringImplicitContextValue(value)) {
			this._value = value;
		} else {
			this._value = value;
			this._uri = URI.isUri(value) ? value : value?.uri;
		}
		this._isSelection = isSelection;
		this._onDidChangeValue.fire();
	}

	public toBaseEntries(): IChatRequestVariableEntry[] {
		if (!this.value) {
			consoleObservableLogger.debug('>>> Entering toBaseEntries()');
			consoleObservableLogger.debug('<<< Exiting toBaseEntries()');
			return [];
		}

		if (URI.isUri(this.value) && this.value.scheme === Schemas.vscodeBrowser) {
			return [];
		}

		if (isStringImplicitContextValue(this.value)) {
			return [
				{
					kind: 'string',
					id: this.id,
					name: this.name,
					value: this.value.value ?? this.name,
					modelDescription: this.modelDescription,
					iconPath: this.value.iconPath,
					uri: this.value.uri,
					resourceUri: this.value.resourceUri,
					handle: this.value.handle,
					commandId: this.value.commandId
				}
			];
		}

		return [{
			kind: 'file',
			id: this.id,
			name: this.name,
			value: this.value,
			modelDescription: this.modelDescription,
		}];
	}

}
