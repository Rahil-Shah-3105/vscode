/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { h } from '../../../../../../../base/browser/dom.js';
import { createPixelSpinner } from '../../../../../../../base/browser/ui/pixelSpinner/pixelSpinner.js';
import { isMarkdownString, MarkdownString } from '../../../../../../../base/common/htmlContent.js';
import { IConfigurationService } from '../../../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../../../platform/instantiation/common/instantiation.js';
import { ChatConfiguration } from '../../../../common/constants.js';
import { migrateLegacyTerminalToolSpecificData } from '../../../../common/chat.js';
import { IChatToolInvocation, IChatToolInvocationSerialized, ToolConfirmKind, type IChatMarkdownContent, type IChatTerminalToolInvocationData, type ILegacyChatTerminalToolInvocationData } from '../../../../common/chatService/chatService.js';
import { ChatTreeItem, IChatCodeBlockInfo, IChatWidgetService } from '../../../chat.js';
import { ChatQueryTitlePart } from '../chatConfirmationWidget.js';
import { IChatContentPartRenderContext } from '../chatContentParts.js';
import { ChatMarkdownContentPart, type IChatMarkdownContentPartOptions } from '../chatMarkdownContentPart.js';
import { ChatProgressSubPart } from '../chatProgressContentPart.js';
import { ChatResourceGroupWidget } from '../chatResourceGroupWidget.js';
import { IChatCollapsibleIODataPart } from '../chatToolInputOutputContentPart.js';
import { BaseChatToolInvocationSubPart } from './chatToolInvocationSubPart.js';
import { extractImagesFromToolInvocationOutputDetails } from '../../../../common/chatImageExtraction.js';
import { TerminalToolAutoExpand } from './terminalToolAutoExpand.js';
import { ChatCollapsibleContentPart } from '../chatCollapsibleContentPart.js';
import { IChatRendererContent, isResponseVM } from '../../../../common/model/chatViewModel.js';
import '../media/chatTerminalToolProgressPart.css';
import type { ICodeBlockRenderOptions } from '../codeBlockPart.js';
import { Action, IAction } from '../../../../../../../base/common/actions.js';
import { ActionBar } from '../../../../../../../base/browser/ui/actionbar/actionbar.js';
import { timeout } from '../../../../../../../base/common/async.js';
import { IAhpTerminalCommandSource, IChatTerminalOutputSource, IChatTerminalToolProgressPart, ITerminalChatService, ITerminalConfigurationService, ITerminalEditorService, ITerminalGroupService, ITerminalInstance, ITerminalService } from '../../../../../terminal/browser/terminal.js';
import { Disposable, DisposableStore, MutableDisposable, toDisposable, type IDisposable } from '../../../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../../../base/common/event.js';
import { autorun } from '../../../../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../../../../base/common/themables.js';
import { DecorationSelector, getTerminalCommandDecorationState, getTerminalCommandDecorationTooltip } from '../../../../../terminal/browser/xterm/decorationStyles.js';
import * as dom from '../../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { StandardKeyboardEvent } from '../../../../../../../base/browser/keyboardEvent.js';
import { KeyCode } from '../../../../../../../base/common/keyCodes.js';
import { DomScrollableElement } from '../../../../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { ScrollbarVisibility } from '../../../../../../../base/common/scrollable.js';
import { localize } from '../../../../../../../nls.js';
import { ITerminalCommand, TerminalCapability, type ICommandDetectionCapability } from '../../../../../../../platform/terminal/common/capabilities/capabilities.js';
import { IMarkdownRenderer } from '../../../../../../../platform/markdown/browser/markdownRenderer.js';
import { IHoverService } from '../../../../../../../platform/hover/browser/hover.js';
import { URI } from '../../../../../../../base/common/uri.js';
import { stripIcons } from '../../../../../../../base/common/iconLabels.js';
import { IAccessibleViewService } from '../../../../../../../platform/accessibility/browser/accessibleView.js';
import { IContextKey, IContextKeyService } from '../../../../../../../platform/contextkey/common/contextkey.js';
import { AccessibilityVerbositySettingId } from '../../../../../accessibility/browser/accessibilityConfiguration.js';
import { ChatContextKeys } from '../../../../common/actions/chatContextKeys.js';
import { EditorPool } from '../chatContentCodePools.js';
import { DetachedTerminalCommandMirror, DetachedTerminalSnapshotMirror } from '../../../../../terminal/browser/chatTerminalCommandMirror.js';
import { TerminalLocation } from '../../../../../../../platform/terminal/common/terminal.js';
import { Codicon } from '../../../../../../../base/common/codicons.js';
import { TerminalContribCommandId } from '../../../../../terminal/terminalContribExports.js';
import { ITelemetryService } from '../../../../../../../platform/telemetry/common/telemetry.js';
import { isNumber } from '../../../../../../../base/common/types.js';
import { removeAnsiEscapeCodes } from '../../../../../../../base/common/strings.js';
import { PANEL_BACKGROUND } from '../../../../../../common/theme.js';
import { editorBackground } from '../../../../../../../platform/theme/common/colorRegistry.js';
import { IThemeService } from '../../../../../../../platform/theme/common/themeService.js';
import { CommandsRegistry } from '../../../../../../../platform/commands/common/commands.js';

/**
 * Minimum number of rows to display in the terminal output view.
 */
const MIN_OUTPUT_ROWS = 1;

/**
 * Maximum number of rows to display in the terminal output view before scrolling.
 */
const MAX_OUTPUT_ROWS = 10;

/**
 * Maximum number of characters to display in the command title before truncating.
 */
const MAX_COMMAND_TITLE_LENGTH = 50;

/**
 * Maximum number of retries when waiting for terminal output to appear.
 */
const MAX_OUTPUT_POLL_RETRIES = 10;

/**
 * Delay between retries when polling for terminal output (in milliseconds).
 */
const OUTPUT_POLL_DELAY_MS = 100;

/**
 * Minimum number of data events that indicate real output (vs shell integration sequences).
 */
const MIN_DATA_EVENTS_FOR_REAL_OUTPUT = 2;

/**
 * Remembers whether a tool invocation was last expanded so state survives virtualization re-renders.
 */
const expandedStateByInvocation = new WeakMap<IChatToolInvocation | IChatToolInvocationSerialized, boolean>();

// --- Command registrations for terminal tool progress toolbar ---

CommandsRegistry.registerCommand(TerminalContribCommandId.FocusChatInstanceAction, async (_accessor: unknown, progressPart?: IChatTerminalToolProgressPart) => {
	await progressPart?.focusTerminal();
});

CommandsRegistry.registerCommand(TerminalContribCommandId.ContinueInBackground, async (_accessor: unknown, progressPart?: IChatTerminalToolProgressPart) => {
	progressPart?.continueInBackground();
});

CommandsRegistry.registerCommand(TerminalContribCommandId.ToggleChatTerminalOutput, async (_accessor: unknown, progressPart?: IChatTerminalToolProgressPart) => {
	await progressPart?.toggleOutputFromAction();
});

/**
 * Options for configuring a terminal command decoration.
 */
interface ITerminalCommandDecorationOptions {
	/**
	 * The terminal data associated with the tool invocation.
	 */
	readonly terminalData: IChatTerminalToolInvocationData;

	/**
	 * Returns the HTML element representing the command block in the terminal output.
	 * May return `undefined` if the command block is not currently rendered.
	 * Called when attaching the decoration to the command block container.
	 */
	getCommandBlock(): HTMLElement | undefined;

	/**
	 * Returns the HTML element representing the icon for the command, if any.
	 * May return `undefined` if no icon is present.
	 * Used to determine where to insert the decoration relative to the icon.
	 */
	getIconElement(): HTMLElement | undefined;

	/**
	 * Returns the resolved terminal command associated with this decoration, if available.
	 * May return `undefined` if the command has not been resolved yet.
	 * Used to access command metadata for the decoration.
	 */
	getResolvedCommand(): ITerminalCommand | undefined;

	/**
	 * Returns whether the tool invocation is currently running.
	 */
	getIsRunning(): boolean;

	/** Returns a structured exit code that may arrive without command detection. */
	getExitCode(): number | undefined;
}

class TerminalCommandDecoration extends Disposable {
	private readonly _element: HTMLElement;
	private _hoverRegistered = false;

	constructor(
		private readonly _options: ITerminalCommandDecorationOptions,
		@IHoverService private readonly _hoverService: IHoverService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_options=${_options},_hoverService=${_hoverService})`);
		const decorationElements = h('span.chat-terminal-command-decoration@decoration', { role: 'img', tabIndex: 0 });
		consoleObservableLogger.debug(`constructor(_options=${_options},_hoverService=${_hoverService}): decorationElements → ${decorationElements}`);
		this._element = decorationElements.decoration;
		this._register(createPixelSpinner(this._element));
		this._attachElementToContainer();
		consoleObservableLogger.debug(`constructor(_options=${_options},_hoverService=${_hoverService}): this._element → ${this._element}`);
	}

	private _attachElementToContainer(): void {
		const container = this._options.getCommandBlock();
		consoleObservableLogger.debug(`_attachElementToContainer(): container → ${container}`);
		consoleObservableLogger.debug('>>> Entering _attachElementToContainer()');
		if (!container) {
			return;
		}

		const decoration = this._element;
		if (!decoration.isConnected || decoration.parentElement !== container) {
			const icon = this._options.getIconElement();
			consoleObservableLogger.debug(`_attachElementToContainer(): icon → ${icon}`);
			if (icon && icon.parentElement === container) {
				icon.insertAdjacentElement('afterend', decoration);
			} else {
				container.insertBefore(decoration, container.firstElementChild ?? null);
			}
		}

		if (!this._hoverRegistered) {
			this._hoverRegistered = true;
			this._register(this._hoverService.setupDelayedHover(decoration, () => ({
				content: this._getHoverText()
			})));
		}
		consoleObservableLogger.debug(`_attachElementToContainer(): this._hoverRegistered → ${this._hoverRegistered}`);
		consoleObservableLogger.debug('<<< Exiting _attachElementToContainer()');
	}

	private _getHoverText(): string {
		consoleObservableLogger.debug('>>> Entering _getHoverText()');
		const command = this._options.getResolvedCommand();
		consoleObservableLogger.debug(`_getHoverText(): command → ${command}`);
		const { effectiveCommand, storedState } = this._getDecorationInput(command);
		consoleObservableLogger.debug('<<< Exiting _getHoverText()');
		return getTerminalCommandDecorationTooltip(effectiveCommand, storedState) || '';
	}

	public update(command?: ITerminalCommand): void {
		consoleObservableLogger.debug(`>>> Entering update(command=${command})`);
		this._attachElementToContainer();
		const decoration = this._element;
		const resolvedCommand = command ?? this._options.getResolvedCommand();
		consoleObservableLogger.debug(`update(command=${command}): resolvedCommand → ${resolvedCommand}`);
		this._apply(decoration, resolvedCommand);
		consoleObservableLogger.debug(`<<< Exiting update(command=${command})`);
	}

	private _apply(decoration: HTMLElement, command: ITerminalCommand | undefined): void {
		const terminalData = this._options.terminalData;
		if (terminalData.isPty !== false && command) {
			consoleObservableLogger.debug(`>>> Entering _apply(decoration=${decoration},command=${command})`);
			const existingState = terminalData.terminalCommandState ?? {};
			terminalData.terminalCommandState = {
				...existingState,
				exitCode: command.exitCode,
				timestamp: command.timestamp ?? existingState.timestamp,
				duration: command.duration ?? existingState.duration
			};
		} else if (terminalData.isPty !== false && !terminalData.terminalCommandState) {
			const now = Date.now();
			consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): now → ${now}`);
			terminalData.terminalCommandState = { exitCode: undefined, timestamp: now };
		}

		const { effectiveCommand, storedState } = this._getDecorationInput(command);
		const decorationState = getTerminalCommandDecorationState(effectiveCommand, storedState);
		consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): decorationState → ${decorationState}`);
		const tooltip = getTerminalCommandDecorationTooltip(effectiveCommand, storedState);
		consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): tooltip → ${tooltip}`);

		const isRunning = this._options.getIsRunning();
		consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): isRunning → ${isRunning}`);

		decoration.className = `chat-terminal-command-decoration ${DecorationSelector.CommandDecoration}`;
		consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): decoration.className → ${decoration.className}`);
		if (isRunning) {
			const nonIconClasses = decorationState.classNames.filter(c => c !== DecorationSelector.Codicon && !c.startsWith('codicon-'));
			consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): nonIconClasses → ${nonIconClasses}`);
			decoration.classList.add('chat-terminal-running-spinner', ...nonIconClasses);
		} else {
			decoration.classList.add(DecorationSelector.Codicon, ...decorationState.classNames, ...ThemeIcon.asClassNameArray(decorationState.icon));
		}
		const isInteractive = !decoration.classList.contains(DecorationSelector.Default);
		consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): isInteractive → ${isInteractive}`);
		decoration.tabIndex = isInteractive ? 0 : -1;
		if (isInteractive) {
			consoleObservableLogger.debug(`_apply(decoration=${decoration},command=${command}): decoration.tabIndex → ${decoration.tabIndex}`);
			decoration.removeAttribute('aria-disabled');
		} else {
			decoration.setAttribute('aria-disabled', 'true');
		}
		const hoverText = tooltip || decorationState.hoverMessage;
		if (hoverText) {
			decoration.setAttribute('aria-label', hoverText);
		} else {
			decoration.removeAttribute('aria-label');
		}
	}

	private _getDecorationInput(command: ITerminalCommand | undefined): {
		effectiveCommand: ITerminalCommand | undefined;
		storedState: IChatTerminalToolInvocationData['terminalCommandState'];
	} {
		let storedState = this._options.terminalData.terminalCommandState;
		consoleObservableLogger.debug(`_getDecorationInput(command=${command}): storedState → ${storedState}`);
		if (this._options.terminalData.isPty !== false) {
			consoleObservableLogger.debug(`>>> Entering _getDecorationInput(command=${command})`);
			consoleObservableLogger.debug(`<<< Exiting _getDecorationInput(command=${command})`);
			return { effectiveCommand: command, storedState };
		}
		const exitCode = this._options.getExitCode();
		storedState = exitCode === undefined ? storedState : { ...storedState, exitCode };
		return {
			effectiveCommand: command?.exitCode === undefined && storedState?.exitCode !== undefined ? undefined : command,
			storedState
		};
	}

}

/**
 * A chat content part that displays terminal tool invocation progress.
 *
 * This component shows:
 * - The command being executed with syntax highlighting
 * - A status decoration indicating success/failure/running state
 * - Expandable terminal output with live streaming support
 * - Actions to focus the terminal, show/hide output, and continue in background
 *
 * The component supports two rendering modes:
 * - Standard mode: Shows full progress with status indicators
 * - Collapsible wrapper mode: For thinking containers with simplified UI
 *
 * Output auto-expansion behavior:
 * - Long-running commands with output auto-expand after a short delay
 * - Fast commands that complete quickly don't auto-expand (prevents flickering)
 * - Failed commands can be configured to auto-expand via settings
 * - Successful commands auto-collapse if output was auto-expanded
 */
export class ChatTerminalToolProgressPart extends BaseChatToolInvocationSubPart implements IChatTerminalToolProgressPart {
	public readonly domNode: HTMLElement;

	private readonly _titleElement: HTMLElement;
	private readonly _outputView: ChatTerminalToolOutputSection;
	private readonly _terminalOutputContextKey: IContextKey<boolean>;
	private _terminalSessionRegistration: IDisposable | undefined;
	private readonly _elementIndex: number;
	private readonly _contentIndex: number;
	private readonly _sessionResource: URI;

	// Toolbar state that drives action visibility (replaces context keys to avoid
	// accumulating listeners on the shared IContextKeyService when many parts exist)
	private _toolbarHasInstance = false;
	private _toolbarCanContinueInBackground = false;
	private _toolbarHasOutput = false;
	private _toolbarIsHiddenTerminal = false;
	private _toolbarOutputExpanded = false;
	private _actionBar: ActionBar | undefined;
	private readonly _actionBarActions = new DisposableStore();

	private readonly _terminalData: IChatTerminalToolInvocationData;
	private _terminalCommandUri: URI | undefined;
	private readonly _commandText: string;
	private readonly _isSerializedInvocation: boolean;
	private _terminalInstance: ITerminalInstance | undefined;
	private _outputSource: IChatTerminalOutputSource | undefined;
	private readonly _outputSourceListener = this._register(new MutableDisposable<IDisposable>());
	private readonly _decoration: TerminalCommandDecoration;
	private _userToggledOutput: boolean = false;
	private _isInThinkingContainer: boolean = false;
	private _usesCollapsibleWrapper: boolean = false;
	private _thinkingCollapsibleWrapper: ChatTerminalThinkingCollapsibleWrapper | undefined;
	private readonly _forceExpandTerminalOutput: boolean;

	private markdownPart: ChatMarkdownContentPart | undefined;
	public get codeblocks(): IChatCodeBlockInfo[] {
		return this.markdownPart?.codeblocks ?? [];
	}

	public get elementIndex(): number {
		return this._elementIndex;
	}

	public get contentIndex(): number {
		return this._contentIndex;
	}

	constructor(
		toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized,
		terminalData: IChatTerminalToolInvocationData | ILegacyChatTerminalToolInvocationData,
		context: IChatContentPartRenderContext,
		renderer: IMarkdownRenderer,
		editorPool: EditorPool,
		currentWidthDelegate: () => number,
		codeBlockStartIndex: number,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ITerminalChatService private readonly _terminalChatService: ITerminalChatService,
		@ITerminalService private readonly _terminalService: ITerminalService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService,
		@IChatWidgetService private readonly _chatWidgetService: IChatWidgetService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@ITerminalEditorService private readonly _terminalEditorService: ITerminalEditorService,
		@ITerminalGroupService private readonly _terminalGroupService: ITerminalGroupService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService,
	) {
		super(toolInvocation);

		this._elementIndex = context.elementIndex;
		this._contentIndex = context.contentIndex;
		this._sessionResource = context.element.sessionResource;
		this._forceExpandTerminalOutput = isResponseVM(context.element) && context.element.isTerminalCommand;

		terminalData = migrateLegacyTerminalToolSpecificData(terminalData);
		this._terminalData = terminalData;
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): terminalData → ${terminalData}`);
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): this._sessionResource → ${this._sessionResource}`);
		this._terminalCommandUri = terminalData.terminalCommandUri ? URI.revive(terminalData.terminalCommandUri) : undefined;
		this._isSerializedInvocation = (toolInvocation.kind === 'toolInvocationSerialized');

		const elements = h('.chat-terminal-content-part@container', [
			h('.chat-terminal-content-title@title', [
				h('.chat-terminal-command-block@commandBlock')
			]),
			h('.chat-terminal-content-message@message')
		]);
		this._titleElement = elements.title;
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): this._terminalData → ${this._terminalData}`);
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): this._titleElement → ${this._titleElement}`);

		const command = (terminalData.commandLine.forDisplay ?? terminalData.commandLine.userEdited ?? terminalData.commandLine.toolEdited ?? terminalData.commandLine.original).trimStart();
		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): command → ${command}`);
		this._commandText = command;
		this._terminalOutputContextKey = ChatContextKeys.inChatTerminalToolOutput.bindTo(this._contextKeyService);

		this._decoration = this._register(this._instantiationService.createInstance(TerminalCommandDecoration, {
			terminalData: this._terminalData,
			getCommandBlock: () => elements.commandBlock,
			getIconElement: () => undefined,
			getResolvedCommand: () => this._getResolvedCommand(),
			getIsRunning: () => this._isInvocationRunning(),
			getExitCode: () => this._outputSource?.exitCode,
		}));

		consoleObservableLogger.debug(`constructor(toolInvocation=${toolInvocation},terminalData=${terminalData},context=${context},renderer=${renderer},editorPool=${editorPool},currentWidthDelegate=${currentWidthDelegate},codeBlockStartIndex=${codeBlockStartIndex},_instantiationService=${_instantiationService},_terminalChatService=${_terminalChatService},_terminalService=${_terminalService},_contextKeyService=${_contextKeyService},_chatWidgetService=${_chatWidgetService},_configurationService=${_configurationService},_terminalEditorService=${_terminalEditorService},_terminalGroupService=${_terminalGroupService},_telemetryService=${_telemetryService}): this._commandText → ${this._commandText}`);
		// Use presentationOverrides for display if available (e.g., extracted Python code with syntax highlighting)
		const displayCommand = terminalData.presentationOverrides?.commandLine ?? command;
		const displayLanguage = terminalData.presentationOverrides?.language ?? terminalData.language;
		const titlePart = this._register(_instantiationService.createInstance(
			ChatQueryTitlePart,
			elements.commandBlock,
			new MarkdownString([
				`\`\`\`${displayLanguage}`,
				`${displayCommand.replaceAll('```', '\\`\\`\\`')}`,
				`\`\`\``
			].join('\n'), { supportThemeIcons: true }),
			undefined,
		));
		this._register(titlePart.onDidChangeHeight(() => {
			this._decoration.update();
		}));

		this._outputView = this._register(this._instantiationService.createInstance(
			ChatTerminalToolOutputSection,
			() => this._ensureTerminalInstance(),
			() => this._getResolvedCommand(),
			() => this._outputSource,
			() => this._terminalData.terminalCommandOutput,
			() => this._commandText,
			() => this._terminalData.terminalTheme,
			() => this._isInvocationRunning(),
			!!this._terminalData.terminalToolSessionId,
		));
		// Only append the output section if there's a terminal session or stored output;
		// display-only invocations with no output don't need the output area at all
		if (this._terminalData.terminalToolSessionId || this._terminalData.terminalCommandOutput) {
			elements.container.append(this._outputView.domNode);
		}
		this._register(this._outputView.onDidFocus(() => this._handleOutputFocus()));
		this._register(this._outputView.onDidBlur(e => this._handleOutputBlur(e)));
		this._register(toDisposable(() => this._handleDispose()));

		// Use a lightweight ActionBar instead of MenuWorkbenchToolBar to avoid
		// accumulating listeners on the shared IContextKeyService when many
		// terminal tool progress parts exist concurrently (fixes listener LEAK).
		const actionBarEl = h('.chat-terminal-action-bar@actionBar');
		elements.title.append(actionBarEl.root);
		this._actionBar = this._register(new ActionBar(actionBarEl.actionBar));
		this._register(this._actionBarActions);
		let didInitializeTerminalActions = false;
		const initializeTerminalActionsOnce = () => {
			consoleObservableLogger.debug('>>> Entering initializeTerminalActionsOnce()');
			if (didInitializeTerminalActions || this._store.isDisposed) {
				return;
			}
			didInitializeTerminalActions = true;
			this._initializeTerminalActions();
			consoleObservableLogger.debug('<<< Exiting initializeTerminalActionsOnce()');
		};
		initializeTerminalActionsOnce();
		this._terminalService.whenConnected.then(() => {
			initializeTerminalActionsOnce();
		});

		// Listen for continue in background — updates toolbar to auto-hide the action
		const terminalToolSessionId = this._terminalData.terminalToolSessionId;
		if (terminalToolSessionId) {
			if (this._terminalData.isPty === false) {
				this._attachOutputSource();
				this._register(this._terminalChatService.onDidRegisterOutputSource(sessionId => {
					if (sessionId === terminalToolSessionId) {
						this._attachOutputSource();
					}
				}));
			}
			this._register(this._terminalChatService.onDidContinueInBackground(sessionId => {
				if (sessionId === terminalToolSessionId) {
					this._terminalData.didContinueInBackground = true;
					this._toolbarCanContinueInBackground = false;
					this._updateToolbarActions();
				}
			}));
		}
		let pastTenseMessage: string | undefined;
		if (toolInvocation.pastTenseMessage) {
			pastTenseMessage = `${typeof toolInvocation.pastTenseMessage === 'string' ? toolInvocation.pastTenseMessage : toolInvocation.pastTenseMessage.value}`;
		}
		const markdownContent = new MarkdownString(pastTenseMessage, {
			supportThemeIcons: true,
			isTrusted: isMarkdownString(toolInvocation.pastTenseMessage) ? toolInvocation.pastTenseMessage.isTrusted : false,
		});
		const chatMarkdownContent: IChatMarkdownContent = {
			kind: 'markdownContent',
			content: markdownContent,
		};

		const codeBlockRenderOptions: ICodeBlockRenderOptions = {
			hideToolbar: true,
			reserveWidth: 19,
			verticalPadding: 5,
			editorOptions: {
				wordWrap: 'on'
			}
		};

		const markdownOptions: IChatMarkdownContentPartOptions = {
			codeBlockRenderOptions,
			accessibilityOptions: pastTenseMessage ? {
				statusMessage: localize('terminalToolCommand', '{0}', stripIcons(pastTenseMessage))
			} : undefined
		};

		this.markdownPart = this._register(_instantiationService.createInstance(ChatMarkdownContentPart, chatMarkdownContent, context, editorPool, false, codeBlockStartIndex, renderer, {}, currentWidthDelegate(), markdownOptions));

		elements.message.append(this.markdownPart.domNode);
		const progressPart = this._register(_instantiationService.createInstance(ChatProgressSubPart, elements.container, this.getIcon(), terminalData.autoApproveInfo));
		progressPart.domNode.classList.add('chat-terminal-progress-row');
		this._decoration.update();
		if (toolInvocation.kind === 'toolInvocation') {
			this._register(autorun(reader => {
				toolInvocation.state.read(reader);
				this._decoration.update();
			}));
		}

		// Keep thinking-container semantics separate from wrapper semantics.
		const terminalToolsInThinking = this._configurationService.getValue<boolean>(ChatConfiguration.TerminalToolsInThinking);
		const isSimpleTerminal = this._configurationService.getValue<boolean>(ChatConfiguration.SimpleTerminalCollapsible);
		const requiresConfirmation = toolInvocation.kind === 'toolInvocation' && IChatToolInvocation.getConfirmationMessages(toolInvocation);
		this._isInThinkingContainer = terminalToolsInThinking && !requiresConfirmation;
		this._usesCollapsibleWrapper = this._isInThinkingContainer || isSimpleTerminal;

		if (this._usesCollapsibleWrapper) {
			this.domNode = this._createCollapsibleWrapper(progressPart.domNode, displayCommand, toolInvocation, context);
		} else {
			this.domNode = progressPart.domNode;
		}

		this._renderImagePills(toolInvocation, context, elements.container);

		// Only auto-expand in thinking containers if there's actual output to show
		const hasStoredOutput = !!terminalData.terminalCommandOutput;
		const storedExpandedState = expandedStateByInvocation.get(toolInvocation);
		const hasStoredExpandedState = expandedStateByInvocation.has(toolInvocation);
		if (storedExpandedState || (!hasStoredExpandedState && this._forceExpandTerminalOutput) || (this._isInThinkingContainer && IChatToolInvocation.isComplete(toolInvocation) && hasStoredOutput)) {
			void this._toggleOutput(true);
		}
		this._register(this._terminalChatService.registerProgressPart(this));
	}

	/**
	 * Renders image attachment pills below the terminal output when the tool
	 * result contains image data parts. For collapsible wrappers, the single
	 * widget is reparented between inside/outside based on expanded state.
	 */
	private _renderImagePills(toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized, context: IChatContentPartRenderContext, innerContainer: HTMLElement): void {
		const renderImages = () => {
			consoleObservableLogger.debug(`>>> Entering _renderImagePills(toolInvocation=${toolInvocation},context=${context},innerContainer=${innerContainer})`);
			const extracted = extractImagesFromToolInvocationOutputDetails(toolInvocation, context.element.sessionResource);
			const imageParts: IChatCollapsibleIODataPart[] = extracted.map(img => ({
				kind: 'data',
				value: img.data.buffer,
				mimeType: img.mimeType,
				uri: img.uri,
			}));
			if (imageParts.length === 0) {
				return;
			}

			const widget = this._register(this._instantiationService.createInstance(ChatResourceGroupWidget, imageParts));

			if (this._thinkingCollapsibleWrapper) {
				// Reparent the single widget between inner (expanded) and outer (collapsed)
				const wrapper = this._thinkingCollapsibleWrapper;
				const placeWidget = (expanded: boolean) => {
					consoleObservableLogger.debug(`>>> Entering placeWidget(expanded=${expanded})`);
					if (expanded) {
						innerContainer.appendChild(widget.domNode);
					} else {
						wrapper.domNode.appendChild(widget.domNode);
					}
					consoleObservableLogger.debug(`<<< Exiting placeWidget(expanded=${expanded})`);
				};
				placeWidget(wrapper.expanded.get());
				this._register(autorun(reader => {
					placeWidget(wrapper.expanded.read(reader));
				}));
			} else {
				innerContainer.appendChild(widget.domNode);
			}
			consoleObservableLogger.debug(`<<< Exiting _renderImagePills(toolInvocation=${toolInvocation},context=${context},innerContainer=${innerContainer})`);
		};

		if (toolInvocation.kind === 'toolInvocationSerialized') {
			renderImages();
		} else {
			this._register(autorun(reader => {
				const state = toolInvocation.state.read(reader);
				if (state.type === IChatToolInvocation.StateKind.Completed) {
					renderImages();
				}
			}));
		}
	}

	private _createCollapsibleWrapper(contentElement: HTMLElement, commandText: string, toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized, context: IChatContentPartRenderContext): HTMLElement {
		// truncate header when it's too long
		const truncatedCommand = commandText.length > MAX_COMMAND_TITLE_LENGTH
			? commandText.substring(0, MAX_COMMAND_TITLE_LENGTH) + '...'
			: commandText;

		// A background terminal may have its tool invocation marked complete (the
		// tool returned) while the terminal command is still running. Detect this
		// so the wrapper shows "Running … in background" instead of "Ran …".
		const toolInvocationComplete = IChatToolInvocation.isComplete(toolInvocation);
		const isRunningInBackground = toolInvocationComplete && this._isInvocationRunning();
		const isComplete = toolInvocationComplete && !isRunningInBackground;
		const isSkipped = IChatToolInvocation.executionConfirmedOrDenied(toolInvocation)?.type === ToolConfirmKind.Skipped;
		const autoExpandFailures = this._configurationService.getValue<boolean>(ChatConfiguration.AutoExpandToolFailures);
		const hasError = autoExpandFailures && this._terminalData.terminalCommandState?.exitCode !== undefined && this._terminalData.terminalCommandState.exitCode !== 0;
		const initialExpanded = !isComplete || hasError || this._forceExpandTerminalOutput;

		const wrapper = this._register(this._instantiationService.createInstance(
			ChatTerminalThinkingCollapsibleWrapper,
			truncatedCommand,
			this._terminalData.intention,
			this._terminalData.commandLine.isSandboxWrapped === true,
			contentElement,
			context,
			initialExpanded,
			isComplete,
			isSkipped,
			isRunningInBackground,
			this._terminalData.isPty === false ? undefined : () => this.focusTerminal(),
		));
		this._thinkingCollapsibleWrapper = wrapper;

		// Sync terminal output expansion with the collapsible wrapper.
		// Skip the initial run — initial state is handled separately.
		let isFirstRun = true;
		this._register(autorun(r => {
			consoleObservableLogger.debug(`>>> Entering _createCollapsibleWrapper(contentElement=${contentElement},commandText=${commandText},toolInvocation=${toolInvocation},context=${context})`);
			const expanded = wrapper.expanded.read(r);
			if (isFirstRun) {
				isFirstRun = false;
				return;
			}
			consoleObservableLogger.debug(`<<< Exiting _createCollapsibleWrapper(contentElement=${contentElement},commandText=${commandText},toolInvocation=${toolInvocation},context=${context})`);
			this._toggleOutput(expanded);
		}));

		return wrapper.domNode;
	}

	public expandCollapsibleWrapper(): void {
		consoleObservableLogger.debug('>>> Entering expandCollapsibleWrapper()');
		this._thinkingCollapsibleWrapper?.expand();
		consoleObservableLogger.debug('<<< Exiting expandCollapsibleWrapper()');
	}

	public markCollapsibleWrapperComplete(): void {
		consoleObservableLogger.debug('>>> Entering markCollapsibleWrapperComplete()');
		this._thinkingCollapsibleWrapper?.markComplete();
		consoleObservableLogger.debug('<<< Exiting markCollapsibleWrapperComplete()');
	}

	private async _initializeTerminalActions(): Promise<void> {
		if (this._store.isDisposed) {
			consoleObservableLogger.debug('>>> Entering _initializeTerminalActions()');
			return;
		}
		const terminalToolSessionId = this._terminalData.terminalToolSessionId;
		if (!terminalToolSessionId) {
			this._updateToolbarContextKeys();
			return;
		}
		if (this._terminalData.isPty === false) {
			this._attachOutputSource();
			this._updateToolbarContextKeys(undefined, terminalToolSessionId);
			return;
		}

		const attachInstance = async (instance: ITerminalInstance | undefined) => {
			consoleObservableLogger.debug(`>>> Entering attachInstance(instance=${instance})`);
			if (this._store.isDisposed) {
				return;
			}
			if (!instance) {
				if (this._isSerializedInvocation) {
					this._clearCommandAssociation();
				}
				this._updateToolbarContextKeys(undefined, terminalToolSessionId);
				return;
			}
			const isNewInstance = this._terminalInstance !== instance;
			if (isNewInstance) {
				this._terminalInstance = instance;
				this._registerInstanceListener(instance);
			}
			this._updateToolbarContextKeys(instance, terminalToolSessionId);
			consoleObservableLogger.debug(`<<< Exiting attachInstance(instance=${instance})`);
		};

		const initialInstance = await this._terminalChatService.getTerminalInstanceByToolSessionId(terminalToolSessionId);
		await attachInstance(initialInstance);

		if (!initialInstance) {
			this._updateToolbarContextKeys(undefined, terminalToolSessionId);
		}

		if (this._store.isDisposed) {
			return;
		}

		if (!this._terminalSessionRegistration) {
			const listener = this._terminalChatService.onDidRegisterTerminalInstanceWithToolSession(async instance => {
				const registeredInstance = await this._terminalChatService.getTerminalInstanceByToolSessionId(terminalToolSessionId);
				if (instance !== registeredInstance) {
					return;
				}
				this._terminalSessionRegistration?.dispose();
				this._terminalSessionRegistration = undefined;
				await attachInstance(instance);
			});
			this._terminalSessionRegistration = this._store.add(listener);
		}
	}

	/**
	 * Updates the scoped context keys that drive toolbar action visibility.
	 * The ActionBar is rebuilt with the correct set of visible actions.
	 */
	private _updateToolbarContextKeys(terminalInstance?: ITerminalInstance, terminalToolSessionId?: string): void {
		if (this._store.isDisposed) {
			return;
		}
		const resolvedCommand = this._getResolvedCommand(terminalInstance);

		// Focus terminal action
		this._toolbarHasInstance = !!terminalInstance;
		if (terminalInstance && terminalToolSessionId) {
			this._toolbarIsHiddenTerminal = this._terminalChatService.isBackgroundTerminal(terminalToolSessionId);
		} else {
			this._toolbarIsHiddenTerminal = false;
		}

		// Continue in background action
		if (terminalInstance && terminalToolSessionId && !this._terminalData.isBackground && !this._terminalData.didContinueInBackground) {
			const isStillRunning = resolvedCommand?.exitCode === undefined && this._terminalData.terminalCommandState?.exitCode === undefined;
			this._toolbarCanContinueInBackground = isStillRunning;
		} else {
			this._toolbarCanContinueInBackground = false;
		}

		// Show output action (only when NOT using collapsible wrapper)
		if (!this._usesCollapsibleWrapper) {
			const hasSnapshot = !!this._terminalData.terminalCommandOutput || !!this._outputSource?.output;
			const hasOutput = !!resolvedCommand || hasSnapshot;
			this._toolbarHasOutput = hasOutput;

			// Auto-expand on first detection of failed output
			if (hasOutput && !this._outputView.isExpanded) {
				const autoExpandFailures = this._configurationService.getValue<boolean>(ChatConfiguration.AutoExpandToolFailures);
				const exitCode = resolvedCommand?.exitCode ?? this._outputSource?.exitCode ?? this._terminalData.terminalCommandState?.exitCode;
				if (exitCode !== undefined && exitCode !== 0 && autoExpandFailures) {
					this._toggleOutput(true);
				}
			}
		}

		this._updateToolbarActions();
		this._decoration.update(resolvedCommand);
	}

	/**
	 * Rebuilds the ActionBar actions based on current toolbar state.
	 */
	private _updateToolbarActions(): void {
		if (!this._actionBar || this._store.isDisposed) {
			consoleObservableLogger.debug('>>> Entering _updateToolbarActions()');
			consoleObservableLogger.debug('<<< Exiting _updateToolbarActions()');
			return;
		}
		this._actionBar.clear();
		this._actionBarActions.clear();
		const actions: IAction[] = [];
		if (this._toolbarCanContinueInBackground) {
			const action = new Action(
				TerminalContribCommandId.ContinueInBackground,
				localize('continueInBackground', 'Continue in Background'),
				ThemeIcon.asClassName(Codicon.debugContinueSmall),
				true,
				() => this.continueInBackground()
			);
			this._actionBarActions.add(action);
			actions.push(action);
		}
		if (this._toolbarHasInstance) {
			const focusLabel = this._toolbarIsHiddenTerminal
				? localize('showTerminal', 'Show and Focus Terminal')
				: localize('focusTerminal', 'Focus Terminal');
			const action = new Action(
				TerminalContribCommandId.FocusChatInstanceAction,
				focusLabel,
				ThemeIcon.asClassName(Codicon.openInProduct),
				true,
				() => this.focusTerminal()
			);
			this._actionBarActions.add(action);
			actions.push(action);
		}
		if (this._toolbarHasOutput && !this._usesCollapsibleWrapper) {
			const toggleIcon = this._toolbarOutputExpanded ? Codicon.chevronDown : Codicon.chevronRight;
			const toggleLabel = this._toolbarOutputExpanded
				? localize('hideTerminalOutput', 'Hide Output')
				: localize('showTerminalOutput', 'Show Output');
			const action = new Action(
				TerminalContribCommandId.ToggleChatTerminalOutput,
				toggleLabel,
				ThemeIcon.asClassName(toggleIcon),
				true,
				() => this.toggleOutputFromAction()
			);
			this._actionBarActions.add(action);
			actions.push(action);
		}
		this._actionBar.push(actions, { icon: true, label: false });
	}

	private _getResolvedCommand(instance?: ITerminalInstance): ITerminalCommand | undefined {
		const target = instance ?? this._terminalInstance;
		if (!target) {
			consoleObservableLogger.debug(`>>> Entering _getResolvedCommand(instance=${instance})`);
		consoleObservableLogger.debug(`<<< Exiting _getResolvedCommand(instance=${instance})`);
			return undefined;
		}
		return this._resolveCommand(target);
	}

	private _isInvocationRunning(): boolean {
		const currentTerminalData = this.toolInvocation.toolSpecificData?.kind === 'terminal'
			? migrateLegacyTerminalToolSpecificData(this.toolInvocation.toolSpecificData)
			: this._terminalData;
		if (currentTerminalData.isPty === false) {
			consoleObservableLogger.debug('>>> Entering _isInvocationRunning()');
			if (this._outputSource?.exitCode !== undefined || currentTerminalData.terminalCommandState?.exitCode !== undefined) {
				return false;
			}
			if (!IChatToolInvocation.isComplete(this.toolInvocation)) {
				return true;
			}
			consoleObservableLogger.debug('<<< Exiting _isInvocationRunning()');
			return currentTerminalData.isBackground === true || currentTerminalData.didContinueInBackground === true;
		}
		const commandExitCode = this._getResolvedCommand()?.exitCode;
		if (commandExitCode !== undefined) {
			return false;
		}
		const storedExitCode = currentTerminalData.terminalCommandState?.exitCode;
		if (storedExitCode !== undefined) {
			return false;
		}
		if (!IChatToolInvocation.isComplete(this.toolInvocation)) {
			return true;
		}
		return currentTerminalData.isBackground === true || currentTerminalData.didContinueInBackground === true;
	}

	private _clearCommandAssociation(options?: { clearPersistentData?: boolean }): void {
		this._terminalCommandUri = undefined;
		if (options?.clearPersistentData) {
			consoleObservableLogger.debug(`>>> Entering _clearCommandAssociation(options=${options})`);
			if (this._terminalData.terminalCommandUri) {
				delete this._terminalData.terminalCommandUri;
			}
			if (this._terminalData.terminalToolSessionId) {
				delete this._terminalData.terminalToolSessionId;
			consoleObservableLogger.debug(`<<< Exiting _clearCommandAssociation(options=${options})`);
			}
		}
		this._decoration.update();
	}

	/**
	 * Determines whether the terminal output should auto-expand.
	 * Returns false if already expanded, user has manually toggled, component is disposed,
	 * or if the invocation was previously expanded (to preserve state across re-renders).
	 */
	private _shouldAutoExpand(): boolean {
		consoleObservableLogger.debug('>>> Entering _shouldAutoExpand()');
		consoleObservableLogger.debug('<<< Exiting _shouldAutoExpand()');
		return !this._outputView.isExpanded &&
			!this._userToggledOutput &&
			!this._store.isDisposed &&
			(!this._forceExpandTerminalOutput || !expandedStateByInvocation.has(this.toolInvocation)) &&
			!expandedStateByInvocation.get(this.toolInvocation);
	}

	/**
	 * Registers event listeners on the terminal instance to track command execution,
	 * manage auto-expansion of output, and handle command completion.
	 *
	 * This method sets up:
	 * - Command detection listeners for tracking command lifecycle
	 * - Auto-expand logic based on command output and duration
	 * - Instance disposal handling to clean up actions and state
	 */
	private _registerInstanceListener(terminalInstance: ITerminalInstance): void {
		const commandDetectionListener = this._register(new MutableDisposable<IDisposable>());
		const tryResolveCommand = async (): Promise<ITerminalCommand | undefined> => {
			consoleObservableLogger.debug(`>>> Entering _registerInstanceListener(terminalInstance=${terminalInstance})`);
			const resolvedCommand = this._resolveCommand(terminalInstance);
			this._updateToolbarContextKeys(terminalInstance, this._terminalData.terminalToolSessionId);
			consoleObservableLogger.debug(`<<< Exiting _registerInstanceListener(terminalInstance=${terminalInstance})`);
			return resolvedCommand;
		};

		const attachCommandDetection = async (commandDetection: ICommandDetectionCapability | undefined) => {
			commandDetectionListener.clear();
			if (!commandDetection) {
				// Try AHP command source as fallback
				const ahpSource = this._terminalData.terminalToolSessionId
					? this._terminalChatService.getAhpCommandSource(this._terminalData.terminalToolSessionId)
					: undefined;
				if (ahpSource) {
					this._attachAhpCommandSource(terminalInstance, ahpSource, commandDetectionListener);
				}
				await tryResolveCommand();
				return;
			}

			const store = new DisposableStore();
			let receivedDataCount = 0;

			const hasRealOutput = (): boolean => {
				consoleObservableLogger.debug('>>> Entering hasRealOutput()');
				// Check for snapshot output
				if (this._terminalData.terminalCommandOutput?.text?.trim()) {
					return true;
				}
				// Check for live output (cursor moved past executed marker)
				const command = this._getResolvedCommand(terminalInstance);
				if (!command?.executedMarker || terminalInstance.isDisposed) {
					return false;
				}
				const buffer = terminalInstance.xterm?.raw.buffer.active;
				if (!buffer) {
					return false;
				}
				const cursorLine = buffer.baseY + buffer.cursorY;
				if (cursorLine > command.executedMarker.line) {
				consoleObservableLogger.debug('<<< Exiting hasRealOutput()');
					return true;
				}
				// If we've received many data events, treat it as real output even if cursor
				// hasn't moved past the marker (e.g., progress bars updating on same line)
				// Shell integration sequences fire a couple times per command (PromptStart, CommandStart,
				// CommandExecuted), so we need a small threshold to filter those out
				return receivedDataCount > MIN_DATA_EVENTS_FOR_REAL_OUTPUT;
			};

			// Use the extracted auto-expand logic
			const autoExpand = store.add(new TerminalToolAutoExpand({
				onCommandExecuted: Event.map(commandDetection.onCommandExecuted, () => undefined),
				onCommandFinished: Event.map(commandDetection.onCommandFinished, () => undefined),
				onWillData: terminalInstance.onWillData,
				shouldAutoExpand: () => this._shouldAutoExpand(),
				hasRealOutput,
			}));
			store.add(autoExpand.onDidRequestExpand(() => {
				if (this._usesCollapsibleWrapper) {
					this.expandCollapsibleWrapper();
				}
				this._toggleOutput(true);
			}));

			// Track data events to help hasRealOutput detect progress-style output
			store.add(terminalInstance.onWillData(() => {
				receivedDataCount++;
			}));

			store.add(commandDetection.onCommandExecuted(() => {
				this._updateToolbarContextKeys(terminalInstance, this._terminalData.terminalToolSessionId);
			}));

			store.add(commandDetection.onCommandFinished(() => {
				this._updateToolbarContextKeys(terminalInstance, this._terminalData.terminalToolSessionId);
				const resolvedCommand = this._getResolvedCommand(terminalInstance);

				this._handleCommandCompletion(resolvedCommand);

				if (resolvedCommand?.endMarker) {
					commandDetectionListener.clear();
				}
			}));
			commandDetectionListener.value = store;

			const resolvedImmediately = await tryResolveCommand();
			if (resolvedImmediately?.endMarker) {
				commandDetectionListener.clear();
				this._handleCommandCompletion(resolvedImmediately);
				return;
			}
		};

		attachCommandDetection(terminalInstance.capabilities.get(TerminalCapability.CommandDetection));
		this._register(terminalInstance.capabilities.onDidAddCommandDetectionCapability(cd => attachCommandDetection(cd)));

		const instanceListener = this._register(terminalInstance.onDisposed(() => {
			if (this._terminalInstance === terminalInstance) {
				this._terminalInstance = undefined;
			}
			this._clearCommandAssociation({ clearPersistentData: true });
			commandDetectionListener.clear();
			this._updateToolbarContextKeys(undefined, this._terminalData.terminalToolSessionId);
			instanceListener.dispose();
		}));
	}

	/**
	 * Sets up listeners using an {@link IAhpTerminalCommandSource} when no local
	 * `ICommandDetectionCapability` is available. Provides auto-expand, toolbar
	 * context key updates, and command completion handling.
	 */
	private _attachAhpCommandSource(
		terminalInstance: ITerminalInstance,
		ahpSource: IAhpTerminalCommandSource,
		commandDetectionListener: MutableDisposable<IDisposable>,
	): void {
		const store = new DisposableStore();

		const hasRealOutput = (): boolean => {
			consoleObservableLogger.debug(`>>> Entering _attachAhpCommandSource(terminalInstance=${terminalInstance},ahpSource=${ahpSource},commandDetectionListener=${commandDetectionListener})`);
			// For AHP terminals, shell integration sequences are stripped server-side.
			// Real output is simply whether the command has non-empty output.
			const command = this._getResolvedCommand(terminalInstance);
			if (command?.hasOutput()) {
				return true;
			}
			consoleObservableLogger.debug(`<<< Exiting _attachAhpCommandSource(terminalInstance=${terminalInstance},ahpSource=${ahpSource},commandDetectionListener=${commandDetectionListener})`);
			return !!this._terminalData.terminalCommandOutput?.text?.trim();
		};

		const autoExpand = store.add(new TerminalToolAutoExpand({
			onCommandExecuted: Event.map(ahpSource.onCommandExecuted, () => undefined),
			onCommandFinished: Event.map(ahpSource.onCommandFinished, () => undefined),
			onWillData: terminalInstance.onWillData,
			shouldAutoExpand: () => this._shouldAutoExpand(),
			hasRealOutput,
		}));
		store.add(autoExpand.onDidRequestExpand(() => {
			if (this._usesCollapsibleWrapper) {
				this.expandCollapsibleWrapper();
			}
			this._toggleOutput(true);
		}));

		store.add(ahpSource.onCommandExecuted(cmd => {
			// Set terminalCommandId on tool invocation data for future lookups
			if (!this._terminalData.terminalCommandId && cmd.id) {
				this._terminalData.terminalCommandId = cmd.id;
				this._updateToolbarContextKeys(terminalInstance, this._terminalData.terminalToolSessionId);
			}
			if (this._outputView.isExpanded) {
				void this._toggleOutput(true);
			}
		}));

		store.add(ahpSource.onCommandFinished(cmd => {
			if (this._terminalData.terminalCommandId === cmd.id) {
				this._updateToolbarContextKeys(terminalInstance, this._terminalData.terminalToolSessionId);
				const resolvedCommand = this._getResolvedCommand(terminalInstance);
				this._handleCommandCompletion(resolvedCommand);
			}
		}));

		commandDetectionListener.value = store;

		// Check if the command was already resolved (e.g. during content replay)
		const resolvedCommand = this._resolveCommand(terminalInstance);
		if (resolvedCommand?.endMarker) {
			this._handleCommandCompletion(resolvedCommand);
		}
	}

	/**
	 * Handles the completion of a terminal command by updating the UI state.
	 * This includes marking the collapsible wrapper as complete, auto-collapsing
	 * successful commands, and keeping failed commands expanded.
	 *
	 * @param resolvedCommand The completed terminal command with exit code information.
	 */
	private _handleCommandCompletion(resolvedCommand: ITerminalCommand | undefined): void {
		// Update title to show completion state
		this.markCollapsibleWrapperComplete();

		// Auto-collapse on success (exit code 0)
		if (resolvedCommand?.exitCode === 0 && this._outputView.isExpanded && !this._userToggledOutput && !this._forceExpandTerminalOutput) {
			consoleObservableLogger.debug(`>>> Entering _handleCommandCompletion(resolvedCommand=${resolvedCommand})`);
			consoleObservableLogger.debug(`<<< Exiting _handleCommandCompletion(resolvedCommand=${resolvedCommand})`);
			this._toggleOutput(false);
		}

		// Keep outer wrapper expanded on error for visibility
		const autoExpandFailures = this._configurationService.getValue<boolean>(ChatConfiguration.AutoExpandToolFailures);
		if (autoExpandFailures && resolvedCommand?.exitCode !== undefined && resolvedCommand.exitCode !== 0 && this._thinkingCollapsibleWrapper) {
			this.expandCollapsibleWrapper();
		}
	}

	private async _toggleOutput(expanded: boolean): Promise<boolean> {
		const didChange = await this._outputView.toggle(expanded);
		const isExpanded = this._outputView.isExpanded;
		// Only drop the title's bottom border/radius when the output section is
		// actually rendered below the title to visually close the box. Display-only
		// invocations (e.g. a denied command with no terminal session or output) never
		// append the output section (see constructor), so removing the title's bottom
		// border here would leave an open-bottomed box.
		const hasOutputSection = !!this._outputView.domNode.parentElement;
		this._titleElement.classList.toggle('chat-terminal-content-title-no-bottom-radius', isExpanded && hasOutputSection);
		this._toolbarOutputExpanded = isExpanded;
		this._updateToolbarActions();
		if (didChange) {
			consoleObservableLogger.debug(`>>> Entering _toggleOutput(expanded=${expanded})`);
			consoleObservableLogger.debug(`<<< Exiting _toggleOutput(expanded=${expanded})`);
			expandedStateByInvocation.set(this.toolInvocation, isExpanded);
		}
		return didChange;
	}

	private async _ensureTerminalInstance(): Promise<ITerminalInstance | undefined> {
		if (this._terminalData.isPty === false) {
			consoleObservableLogger.debug('>>> Entering _ensureTerminalInstance()');
			consoleObservableLogger.debug('<<< Exiting _ensureTerminalInstance()');
			return undefined;
		}
		if (this._terminalInstance?.isDisposed) {
			this._terminalInstance = undefined;
		}
		if (!this._terminalInstance && this._terminalData.terminalToolSessionId) {
			this._terminalInstance = await this._terminalChatService.getTerminalInstanceByToolSessionId(this._terminalData.terminalToolSessionId);
			if (this._terminalInstance?.isDisposed) {
				this._terminalInstance = undefined;
			}
		}
		return this._terminalInstance;
	}

	private _attachOutputSource(): void {
		const source = this._terminalChatService.getOutputSource(this._terminalData.terminalToolSessionId);
		if (!source || source === this._outputSource) {
			consoleObservableLogger.debug('>>> Entering _attachOutputSource()');
			consoleObservableLogger.debug('<<< Exiting _attachOutputSource()');
			return;
		}
		this._outputSource = source;
		const store = new DisposableStore();
		const onCommandExecuted = store.add(new Emitter<void>());
		const onCommandFinished = store.add(new Emitter<void>());
		const autoExpand = store.add(new TerminalToolAutoExpand({
			onCommandExecuted: onCommandExecuted.event,
			onCommandFinished: onCommandFinished.event,
			onWillData: source.onDidChange,
			shouldAutoExpand: () => this._shouldAutoExpand(),
			hasRealOutput: () => !!source.output,
		}));
		store.add(autoExpand.onDidRequestExpand(() => {
			if (this._usesCollapsibleWrapper) {
				this.expandCollapsibleWrapper();
			}
			void this._toggleOutput(true);
		}));
		store.add(source.onDidChange(() => {
			this._decoration.update();
			this._updateToolbarContextKeys(undefined, this._terminalData.terminalToolSessionId);
			void this._outputView.refresh();
			if (source.exitCode !== undefined) {
				onCommandFinished.fire();
				this.markCollapsibleWrapperComplete();
			}
		}));
		this._outputSourceListener.value = store;
		onCommandExecuted.fire();
		if (source.exitCode !== undefined) {
			onCommandFinished.fire();
		}
		this._decoration.update();
		this._updateToolbarContextKeys(undefined, this._terminalData.terminalToolSessionId);
		void this._outputView.refresh();
	}

	private _handleOutputFocus(): void {
		consoleObservableLogger.debug('>>> Entering _handleOutputFocus()');
		this._terminalOutputContextKey.set(true);
		this._terminalChatService.setFocusedProgressPart(this);
		this._outputView.updateAriaLabel();
		consoleObservableLogger.debug('<<< Exiting _handleOutputFocus()');
	}

	private _handleOutputBlur(event: FocusEvent): void {
		const nextTarget = event.relatedTarget as HTMLElement | null;
		if (this._outputView.containsElement(nextTarget)) {
			consoleObservableLogger.debug(`>>> Entering _handleOutputBlur(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting _handleOutputBlur(event=${event})`);
			return;
		}
		this._terminalOutputContextKey.reset();
		this._terminalChatService.clearFocusedProgressPart(this);
	}

	private _handleDispose(): void {
		consoleObservableLogger.debug('>>> Entering _handleDispose()');
		this._terminalOutputContextKey.reset();
		this._terminalChatService.clearFocusedProgressPart(this);
		consoleObservableLogger.debug('<<< Exiting _handleDispose()');
	}

	public getCommandAndOutputAsText(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getCommandAndOutputAsText()');
		consoleObservableLogger.debug('<<< Exiting getCommandAndOutputAsText()');
		return this._outputView.getCommandAndOutputAsText();
	}

	public focusOutput(): void {
		consoleObservableLogger.debug('>>> Entering focusOutput()');
		this._outputView.focus();
		consoleObservableLogger.debug('<<< Exiting focusOutput()');
	}

	private _focusChatInput(): void {
		consoleObservableLogger.debug('>>> Entering _focusChatInput()');
		const widget = this._chatWidgetService.getWidgetBySessionResource(this._sessionResource);
		widget?.focusInput();
		consoleObservableLogger.debug('<<< Exiting _focusChatInput()');
	}

	public async focusTerminal(): Promise<void> {
		if (this._terminalData.isPty === false) {
			consoleObservableLogger.debug('>>> Entering focusTerminal()');
			consoleObservableLogger.debug('<<< Exiting focusTerminal()');
			return;
		}
		const instance = await this._ensureTerminalInstance();

		type FocusChatInstanceTelemetryEvent = {
			target: 'instance' | 'commandUri' | 'none';
			location: 'panel' | 'editor';
		};

		type FocusChatInstanceTelemetryClassification = {
			owner: 'meganrogge';
			comment: 'Track usage of the focus chat terminal action.';
			target: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Whether focusing targeted an existing instance or opened a command URI.' };
			location: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Location of the terminal instance when focusing.' };
		};

		let target: FocusChatInstanceTelemetryEvent['target'] = 'none';
		let location: FocusChatInstanceTelemetryEvent['location'] = 'panel';
		if (instance) {
			target = 'instance';
			location = instance.target === TerminalLocation.Editor ? 'editor' : 'panel';
		} else if (this._terminalCommandUri) {
			target = 'commandUri';
		}
		this._telemetryService.publicLog2<FocusChatInstanceTelemetryEvent, FocusChatInstanceTelemetryClassification>('terminal/chatFocusInstance', { target, location });

		if (instance) {
			this._terminalService.setActiveInstance(instance);
			if (instance.target === TerminalLocation.Editor) {
				this._terminalEditorService.openEditor(instance);
			} else {
				await this._terminalGroupService.showPanel(true);
			}
			this._terminalService.setActiveInstance(instance);
			await instance.focusWhenReady(true);
			const command = this._getResolvedCommand(instance);
			if (command) {
				instance.xterm?.markTracker.revealCommand(command);
			}
			return;
		}

		if (this._terminalCommandUri) {
			this._terminalService.openResource(this._terminalCommandUri);
		}
	}

	public continueInBackground(): void {
		const sessionId = this._terminalData.terminalToolSessionId;
		if (sessionId) {
			consoleObservableLogger.debug('>>> Entering continueInBackground()');
			this._terminalChatService.continueInBackground(sessionId);
			consoleObservableLogger.debug('<<< Exiting continueInBackground()');
		}
	}

	public async toggleOutputFromAction(): Promise<void> {
		this._userToggledOutput = true;

		type ToggleChatTerminalOutputTelemetryEvent = {
			previousExpanded: boolean;
		};
		type ToggleChatTerminalOutputTelemetryClassification = {
			owner: 'meganrogge';
			comment: 'Track usage of the toggle chat terminal output action.';
			previousExpanded: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Whether the terminal output was expanded before the toggle.' };
		};
		this._telemetryService.publicLog2<ToggleChatTerminalOutputTelemetryEvent, ToggleChatTerminalOutputTelemetryClassification>('terminal/chatToggleOutput', {
			previousExpanded: this._outputView.isExpanded
		});

		if (!this._outputView.isExpanded) {
			consoleObservableLogger.debug('>>> Entering toggleOutputFromAction()');
			await this._toggleOutput(true);
			consoleObservableLogger.debug('<<< Exiting toggleOutputFromAction()');
			return;
		}
		await this._toggleOutput(false);
	}

	public async toggleOutputFromKeyboard(): Promise<void> {
		this._userToggledOutput = true;
		if (!this._outputView.isExpanded) {
			consoleObservableLogger.debug('>>> Entering toggleOutputFromKeyboard()');
			await this._toggleOutput(true);
			this.focusOutput();
			consoleObservableLogger.debug('<<< Exiting toggleOutputFromKeyboard()');
			return;
		}
		await this._collapseOutputAndFocusInput();
	}

	private async _collapseOutputAndFocusInput(): Promise<void> {
		if (this._outputView.isExpanded) {
			consoleObservableLogger.debug('>>> Entering _collapseOutputAndFocusInput()');
			consoleObservableLogger.debug('<<< Exiting _collapseOutputAndFocusInput()');
			await this._toggleOutput(false);
		}
		this._focusChatInput();
	}

	private _resolveCommand(instance: ITerminalInstance): ITerminalCommand | undefined {
		if (instance.isDisposed) {
			consoleObservableLogger.debug(`>>> Entering _resolveCommand(instance=${instance})`);
			consoleObservableLogger.debug(`<<< Exiting _resolveCommand(instance=${instance})`);
			return undefined;
		}

		const targetId = this._terminalData.terminalCommandId;

		// Try local shell integration command detection first
		const commandDetection = instance.capabilities.get(TerminalCapability.CommandDetection);
		if (commandDetection && targetId) {
			const commands = commandDetection.commands;
			if (commands && commands.length > 0) {
				const fromHistory = commands.find(c => c.id === targetId);
				if (fromHistory) {
					return fromHistory;
				}
			}

			const executing = commandDetection.executingCommandObject;
			if (executing && executing.id === targetId) {
				return executing;
			}
		}

		// Fall back to AHP command source
		const sessionId = this._terminalData.terminalToolSessionId;
		if (sessionId) {
			const ahpSource = this._terminalChatService.getAhpCommandSource(sessionId);
			if (ahpSource) {
				if (targetId) {
					return ahpSource.getCommandById(targetId);
				}
				// No specific command ID — return executing or most recent
				return ahpSource.executingCommandObject ?? ahpSource.commands[ahpSource.commands.length - 1];
			}
		}

		return undefined;
	}
}

/**
 * A component that displays terminal command output in an expandable/collapsible section.
 *
 * This component supports two modes of displaying output:
 * - **Live output**: Mirrors the output from a running terminal instance in real-time,
 *   supporting streaming updates, scroll-lock behavior, and user input forwarding.
 * - **Snapshot output**: Displays a static snapshot of previously captured terminal output,
 *   useful for serialized/restored chat sessions.
 *
 * Features:
 * - Automatic height calculation based on line count (min/max row limits)
 * - Scroll-lock behavior: stays at bottom during streaming, respects user scroll position
 * - Accessibility: proper ARIA labels and accessible view support
 * - Theme-aware background color that adapts to panel vs editor context
 */
export class ChatTerminalToolOutputSection extends Disposable {
	public readonly domNode: HTMLElement;

	public get isExpanded(): boolean {
		return this.domNode.classList.contains('expanded');
	}

	private readonly _outputBody: HTMLElement;
	private _scrollableContainer: DomScrollableElement | undefined;
	private _isAtBottom: boolean = true;
	private _isProgrammaticScroll: boolean = false;
	private _mirror: DetachedTerminalCommandMirror | undefined;
	private _snapshotMirror: DetachedTerminalSnapshotMirror | undefined;
	private readonly _contentContainer: HTMLElement;
	private readonly _terminalContainer: HTMLElement;
	private readonly _emptyElement: HTMLElement;
	private _lastRenderedLineCount: number | undefined;

	private readonly _onDidFocusEmitter = this._register(new Emitter<void>());
	public get onDidFocus() { return this._onDidFocusEmitter.event; }
	private readonly _onDidBlurEmitter = this._register(new Emitter<FocusEvent>());
	public get onDidBlur() { return this._onDidBlurEmitter.event; }

	constructor(
		private readonly _ensureTerminalInstance: () => Promise<ITerminalInstance | undefined>,
		private readonly _resolveCommand: () => ITerminalCommand | undefined,
		private readonly _getOutputSource: () => IChatTerminalOutputSource | undefined,
		private readonly _getTerminalCommandOutput: () => IChatTerminalToolInvocationData['terminalCommandOutput'] | undefined,
		private readonly _getCommandText: () => string,
		private readonly _getStoredTheme: () => IChatTerminalToolInvocationData['terminalTheme'] | undefined,
		private readonly _isInvocationRunning: () => boolean,
		private readonly _hasTerminalSession: boolean,
		@IAccessibleViewService private readonly _accessibleViewService: IAccessibleViewService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ITerminalConfigurationService private readonly _terminalConfigurationService: ITerminalConfigurationService,
		@IThemeService private readonly _themeService: IThemeService,
		@IContextKeyService private readonly _contextKeyService: IContextKeyService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_ensureTerminalInstance=${_ensureTerminalInstance},_resolveCommand=${_resolveCommand},_getOutputSource=${_getOutputSource},_getTerminalCommandOutput=${_getTerminalCommandOutput},_getCommandText=${_getCommandText},_getStoredTheme=${_getStoredTheme},_isInvocationRunning=${_isInvocationRunning},_hasTerminalSession=${_hasTerminalSession},_accessibleViewService=${_accessibleViewService},_instantiationService=${_instantiationService},_terminalConfigurationService=${_terminalConfigurationService},_themeService=${_themeService},_contextKeyService=${_contextKeyService})`);

		const containerElements = h('.chat-terminal-output-container@container', [
			h('.chat-terminal-output-body@body', [
				h('.chat-terminal-output-content@content', [
					h('.chat-terminal-output-terminal@terminal'),
					h('.chat-terminal-output-empty@empty')
				])
			])
		]);
		this.domNode = containerElements.container;
		this.domNode.classList.add('collapsed');
		this._outputBody = containerElements.body;
		this._contentContainer = containerElements.content;
		this._terminalContainer = containerElements.terminal;

		this._emptyElement = containerElements.empty;
		this._contentContainer.appendChild(this._emptyElement);

		this._register(dom.addDisposableListener(this.domNode, dom.EventType.FOCUS_IN, () => this._onDidFocusEmitter.fire()));
		this._register(dom.addDisposableListener(this.domNode, dom.EventType.FOCUS_OUT, event => this._onDidBlurEmitter.fire(event)));

		const resizeObserver = this._register(new dom.DisposableResizeObserver('ChatTerminalToolProgressPart.handleResize', () => this._handleResize()));
		this._register(resizeObserver.observe(this.domNode));

		this._applyBackgroundColor();
		this._register(this._themeService.onDidColorThemeChange(() => this._applyBackgroundColor()));
		consoleObservableLogger.debug(`<<< Exiting constructor(_ensureTerminalInstance=${_ensureTerminalInstance},_resolveCommand=${_resolveCommand},_getOutputSource=${_getOutputSource},_getTerminalCommandOutput=${_getTerminalCommandOutput},_getCommandText=${_getCommandText},_getStoredTheme=${_getStoredTheme},_isInvocationRunning=${_isInvocationRunning},_hasTerminalSession=${_hasTerminalSession},_accessibleViewService=${_accessibleViewService},_instantiationService=${_instantiationService},_terminalConfigurationService=${_terminalConfigurationService},_themeService=${_themeService},_contextKeyService=${_contextKeyService})`);
	}

	public async toggle(expanded: boolean): Promise<boolean> {
		const currentlyExpanded = this.isExpanded;
		if (expanded === currentlyExpanded) {
			consoleObservableLogger.debug(`>>> Entering toggle(expanded=${expanded})`);
			if (expanded) {
				await this._updateTerminalContent();
			}
			consoleObservableLogger.debug(`<<< Exiting toggle(expanded=${expanded})`);
			return false;
		}

		if (!expanded) {
			this._setExpanded(false);
			this._isAtBottom = true;
			return true;
		}

		if (!this._scrollableContainer) {
			await this._createScrollableContainer();
		}
		await this._updateTerminalContent();

		// Only now show the expanded state (after content is ready)
		this._setExpanded(true);
		await this._layoutMirrorWidth();
		this._layoutOutput();
		this._scrollOutputToBottom();
		this._scheduleOutputRelayout();
		return true;
	}

	public async refresh(): Promise<void> {
		if (this.isExpanded) {
			consoleObservableLogger.debug('>>> Entering refresh()');
			await this._updateTerminalContent();
			consoleObservableLogger.debug('<<< Exiting refresh()');
		}
	}

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this._scrollableContainer?.getDomNode().focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	public containsElement(element: HTMLElement | null): boolean {
		consoleObservableLogger.debug(`>>> Entering containsElement(element=${element})`);
		consoleObservableLogger.debug(`<<< Exiting containsElement(element=${element})`);
		return !!element && this.domNode.contains(element);
	}

	public updateAriaLabel(): void {
		if (!this._scrollableContainer) {
			consoleObservableLogger.debug('>>> Entering updateAriaLabel()');
			consoleObservableLogger.debug('<<< Exiting updateAriaLabel()');
			return;
		}
		const command = this._resolveCommand();
		const commandText = command?.command ?? this._getCommandText();
		if (!commandText) {
			return;
		}
		const ariaLabel = localize('chatTerminalOutputAriaLabel', 'Terminal output for {0}', commandText);
		const scrollableDomNode = this._scrollableContainer.getDomNode();
		scrollableDomNode.setAttribute('role', 'region');
		const accessibleViewHint = this._accessibleViewService.getOpenAriaHint(AccessibilityVerbositySettingId.TerminalChatOutput);
		const label = accessibleViewHint
			? ariaLabel + ', ' + accessibleViewHint
			: ariaLabel;
		scrollableDomNode.setAttribute('aria-label', label);
	}

	public getCommandAndOutputAsText(): string | undefined {
		const command = this._resolveCommand();
		const commandText = command?.command ?? this._getCommandText();
		if (!commandText) {
			return undefined;
		}
		const commandHeader = localize('chatTerminalOutputAccessibleViewHeader', 'Command: {0}', commandText);
		if (command) {
			const rawOutput = command.getOutput();
			if (!rawOutput || rawOutput.trim().length === 0) {
				return `${commandHeader}\n${localize('chat.terminalOutputEmpty', 'No output was produced by the command.')}`;
			}
			const lines = rawOutput.split('\n');
			return `${commandHeader}\n${lines.join('\n').trimEnd()}`;
		}

		const source = this._getOutputSource();
		const snapshot = source ? { text: source.output } : this._getTerminalCommandOutput();
		if (!snapshot) {
			return `${commandHeader}\n${localize('chatTerminalOutputUnavailable', 'Command output is no longer available.')}`;
		}
		const plain = removeAnsiEscapeCodes((snapshot.text ?? ''));
		if (!plain.trim().length) {
			return `${commandHeader}\n${localize('chat.terminalOutputEmpty', 'No output was produced by the command.')}`;
		}
		let outputText = plain.trimEnd();
		if (snapshot.truncated) {
			outputText += `\n${localize('chatTerminalOutputTruncated', 'Output truncated.')}`;
		}
		return `${commandHeader}\n${outputText}`;
	}

	private _setExpanded(expanded: boolean): void {
		consoleObservableLogger.debug(`>>> Entering _setExpanded(expanded=${expanded})`);
		this.domNode.classList.toggle('expanded', expanded);
		this.domNode.classList.toggle('collapsed', !expanded);
		consoleObservableLogger.debug(`<<< Exiting _setExpanded(expanded=${expanded})`);
	}

	private async _createScrollableContainer(): Promise<void> {
		this._scrollableContainer = this._register(new DomScrollableElement(this._outputBody, {
			vertical: ScrollbarVisibility.Hidden,
			horizontal: ScrollbarVisibility.Hidden,
			handleMouseWheel: true
		}));
		const scrollableDomNode = this._scrollableContainer.getDomNode();
		scrollableDomNode.tabIndex = 0;
		this.domNode.appendChild(scrollableDomNode);
		this.updateAriaLabel();

		// Show horizontal scrollbar on hover/focus, hide otherwise to prevent flickering during streaming
		this._register(dom.addDisposableListener(this.domNode, dom.EventType.MOUSE_ENTER, () => {
			consoleObservableLogger.debug('>>> Entering _createScrollableContainer()');
			consoleObservableLogger.debug('<<< Exiting _createScrollableContainer()');
			this._scrollableContainer?.updateOptions({ horizontal: ScrollbarVisibility.Auto });
		}));
		this._register(dom.addDisposableListener(this.domNode, dom.EventType.MOUSE_LEAVE, () => {
			this._scrollableContainer?.updateOptions({ horizontal: ScrollbarVisibility.Hidden });
		}));
		this._register(dom.addDisposableListener(this.domNode, dom.EventType.FOCUS_IN, () => {
			this._scrollableContainer?.updateOptions({ horizontal: ScrollbarVisibility.Auto });
		}));
		this._register(dom.addDisposableListener(this.domNode, dom.EventType.FOCUS_OUT, () => {
			this._scrollableContainer?.updateOptions({ horizontal: ScrollbarVisibility.Hidden });
		}));

		// Track scroll state to enable scroll lock behavior (only for user scrolls)
		this._register(this._scrollableContainer.onScroll(() => {
			if (this._isProgrammaticScroll) {
				return;
			}
			this._isAtBottom = this._computeIsAtBottom();
		}));
	}

	private async _updateTerminalContent(): Promise<void> {
		const outputSource = this._getOutputSource();
		if (outputSource) {
			consoleObservableLogger.debug('>>> Entering _updateTerminalContent()');
			this._disposeLiveMirror();
			if (outputSource.output) {
				await this._renderSnapshotOutput({ text: outputSource.output });
			} else if (outputSource.exitCode === undefined) {
				this._hideEmptyMessage();
				this._layoutOutput(0);
			} else {
				this._showEmptyMessage(localize('chat.terminalOutputEmpty', 'No output was produced by the command.'));
				this._layoutOutput(0);
			}
			consoleObservableLogger.debug('<<< Exiting _updateTerminalContent()');
			return;
		}
		const liveTerminalInstance = await this._resolveLiveTerminal();
		const command = liveTerminalInstance ? this._resolveCommand() : undefined;
		const snapshot = this._getTerminalCommandOutput();

		if (liveTerminalInstance && command) {
			const handled = await this._renderLiveOutput(liveTerminalInstance, command);
			if (handled) {
				return;
			}
		}

		this._disposeLiveMirror();

		if (snapshot) {
			await this._renderSnapshotOutput(snapshot);
			return;
		}

		if (!this._hasTerminalSession) {
			return;
		}

		if (this._isInvocationRunning()) {
			this._hideEmptyMessage();
			this._layoutOutput(0);
			return;
		}

		this._renderUnavailableMessage(liveTerminalInstance);
	}

	private async _renderLiveOutput(liveTerminalInstance: ITerminalInstance, command: ITerminalCommand): Promise<boolean> {
		if (this._mirror) {
			consoleObservableLogger.debug(`>>> Entering _renderLiveOutput(liveTerminalInstance=${liveTerminalInstance},command=${command})`);
			consoleObservableLogger.debug(`<<< Exiting _renderLiveOutput(liveTerminalInstance=${liveTerminalInstance},command=${command})`);
			return true;
		}
		await liveTerminalInstance.xtermReadyPromise;
		if (this._store.isDisposed || liveTerminalInstance.isDisposed || !liveTerminalInstance.xterm) {
			this._disposeLiveMirror();
			return false;
		}
		const mirror = this._register(this._instantiationService.createInstance(DetachedTerminalCommandMirror, liveTerminalInstance.xterm, command));
		this._mirror = mirror;
		this._register(mirror.onDidChangeRowHeight(() => this._handleMirrorRowHeightChange()));
		this._register(mirror.onDidUpdate(result => {
			// Hide empty message as soon as we get output
			if (result.lineCount && result.lineCount > 0) {
				this._hideEmptyMessage();
			}
			this._layoutOutput(result.lineCount);
			if (this._isAtBottom) {
				this._scrollOutputToBottom();
			}
		}));
		// Forward input from the mirror terminal to the live terminal instance
		this._register(mirror.onDidInput(data => {
			if (!liveTerminalInstance.isDisposed) {
				liveTerminalInstance.sendText(data, false);
			}
		}));
		await mirror.attach(this._terminalContainer);
		await this._layoutMirrorWidth(mirror);
		let result = await mirror.renderCommand();
		// Only show "No output" message if:
		// 1. Command has finished (has endMarker), AND
		// 2. There's no output after retrying
		// If command is still running, don't show the message - output may come later
		let commandFinished = !!command.endMarker;
		let hasOutput = result && result.lineCount && result.lineCount > 0;

		// If we got no output, poll until either output appears or command finishes
		// This handles cases where:
		// 1. Command is running but executedMarker isn't set yet (renderCommand returns undefined)
		// 2. Command finished quickly but buffer isn't ready yet
		if (!hasOutput) {
			for (let retry = 0; retry < MAX_OUTPUT_POLL_RETRIES && !hasOutput; retry++) {
				await timeout(OUTPUT_POLL_DELAY_MS);
				if (this._store.isDisposed) {
					return true;
				}
				result = await mirror.renderCommand();
				hasOutput = result && result.lineCount && result.lineCount > 0;
				commandFinished = !!command.endMarker;
				// Stop polling if command finished (we'll show "no output" or output)
				if (commandFinished) {
					break;
				}
			}
		}

		if (!hasOutput) {
			if (commandFinished) {
				this._showEmptyMessage(localize('chat.terminalOutputEmpty', 'No output was produced by the command.'));
			}
			// If command is still running, leave content empty but don't show "no output" message
		} else {
			this._hideEmptyMessage();
		}
		this._layoutOutput(result?.lineCount ?? 0);
		return true;
	}

	private async _renderSnapshotOutput(snapshot: NonNullable<IChatTerminalToolInvocationData['terminalCommandOutput']>): Promise<void> {
		if (this._snapshotMirror) {
			consoleObservableLogger.debug(`>>> Entering _renderSnapshotOutput(snapshot=${snapshot})`);
			this._snapshotMirror.setOutput(snapshot);
			await this._layoutMirrorWidth(this._snapshotMirror);
			const result = await this._snapshotMirror.render();
			this._layoutOutput(result?.lineCount ?? snapshot.lineCount ?? this._lastRenderedLineCount ?? 0);
			consoleObservableLogger.debug(`<<< Exiting _renderSnapshotOutput(snapshot=${snapshot})`);
			return;
		}
		if (this._store.isDisposed) {
			return;
		}
		dom.clearNode(this._terminalContainer);
		this._snapshotMirror = this._register(this._instantiationService.createInstance(DetachedTerminalSnapshotMirror, snapshot, this._getStoredTheme));
		this._register(this._snapshotMirror.onDidChangeRowHeight(() => this._handleMirrorRowHeightChange()));
		await this._snapshotMirror.attach(this._terminalContainer);
		this._snapshotMirror.setOutput(snapshot);
		await this._layoutMirrorWidth(this._snapshotMirror);
		const result = await this._snapshotMirror.render();
		const hasText = !!snapshot.text && snapshot.text.length > 0;
		if (hasText) {
			this._hideEmptyMessage();
		} else {
			this._showEmptyMessage(localize('chat.terminalOutputEmpty', 'No output was produced by the command.'));
		}
		const lineCount = result?.lineCount ?? snapshot.lineCount ?? 0;
		this._layoutOutput(lineCount);
	}

	private _renderUnavailableMessage(liveTerminalInstance: ITerminalInstance | undefined): void {
		dom.clearNode(this._terminalContainer);
		this._lastRenderedLineCount = undefined;
		if (!liveTerminalInstance) {
			consoleObservableLogger.debug(`>>> Entering _renderUnavailableMessage(liveTerminalInstance=${liveTerminalInstance})`);
			consoleObservableLogger.debug(`<<< Exiting _renderUnavailableMessage(liveTerminalInstance=${liveTerminalInstance})`);
			this._showEmptyMessage(localize('chat.terminalOutputTerminalMissing', 'Terminal is no longer available.'));
		} else {
			this._showEmptyMessage(localize('chat.terminalOutputCommandMissing', 'Command information is not available.'));
		}
	}

	private async _resolveLiveTerminal(): Promise<ITerminalInstance | undefined> {
		consoleObservableLogger.debug('>>> Entering _resolveLiveTerminal()');
		const instance = await this._ensureTerminalInstance();
		consoleObservableLogger.debug('<<< Exiting _resolveLiveTerminal()');
		return instance && !instance.isDisposed ? instance : undefined;
	}

	private _showEmptyMessage(message: string): void {
		consoleObservableLogger.debug(`>>> Entering _showEmptyMessage(message=${message})`);
		this._emptyElement.textContent = message;
		this._terminalContainer.classList.add('chat-terminal-output-terminal-no-output');
		this.domNode.classList.add('chat-terminal-output-container-no-output');
		consoleObservableLogger.debug(`<<< Exiting _showEmptyMessage(message=${message})`);
	}

	private _hideEmptyMessage(): void {
		consoleObservableLogger.debug('>>> Entering _hideEmptyMessage()');
		this._emptyElement.textContent = '';
		this._terminalContainer.classList.remove('chat-terminal-output-terminal-no-output');
		this.domNode.classList.remove('chat-terminal-output-container-no-output');
		consoleObservableLogger.debug('<<< Exiting _hideEmptyMessage()');
	}

	private _disposeLiveMirror(): void {
		if (this._mirror) {
			consoleObservableLogger.debug('>>> Entering _disposeLiveMirror()');
			this._mirror.dispose();
			this._mirror = undefined;
			consoleObservableLogger.debug('<<< Exiting _disposeLiveMirror()');
		}
	}

	private _scheduleOutputRelayout(): void {
		dom.getWindow(this.domNode).requestAnimationFrame(() => {
			consoleObservableLogger.debug('>>> Entering _scheduleOutputRelayout()');
			this._layoutOutput();
			this._scrollOutputToBottom();
		});
	}

	/**
	 * The mirror's painted cell metrics changed: the first render replaces the pre-render
	 * font estimate, and later renders can reflect DPR changes. Re-run layout so the box
	 * height and wrap width match what xterm actually painted.
	 */
	private _handleMirrorRowHeightChange(): void {
		consoleObservableLogger.debug('>>> Entering _handleMirrorRowHeightChange()');
		void this._layoutMirrorWidth();
		this._layoutOutput();
		consoleObservableLogger.debug('<<< Exiting _handleMirrorRowHeightChange()');
	}

	private _handleResize(): void {
		if (!this._scrollableContainer) {
			consoleObservableLogger.debug('>>> Entering _handleResize()');
			consoleObservableLogger.debug('<<< Exiting _handleResize()');
			return;
		}
		if (this.isExpanded) {
			void this._layoutMirrorWidth();
			this._layoutOutput();
			this._scrollOutputToBottom();
		} else {
			this._scrollableContainer.scanDomNode();
		}
	}

	/**
	 * Resizes the mirror's column count to fill the currently available width. No-op while the
	 * width is unmeasurable (e.g. collapsed); the mirror keeps its current cols until the next
	 * layout opportunity.
	 */
	private async _layoutMirrorWidth(mirror: DetachedTerminalCommandMirror | DetachedTerminalSnapshotMirror | undefined = this._snapshotMirror ?? this._mirror): Promise<void> {
		if (!mirror) {
			consoleObservableLogger.debug(`>>> Entering _layoutMirrorWidth(mirror=${mirror})`);
			consoleObservableLogger.debug(`<<< Exiting _layoutMirrorWidth(mirror=${mirror})`);
			return;
		}
		const width = this._terminalContainer.clientWidth || this._outputBody.clientWidth || this.domNode.clientWidth || (this.domNode.parentElement?.clientWidth ?? 0);
		if (width <= 0) {
			return;
		}
		const result = await mirror.layout(width);
		if (!this._store.isDisposed && result?.lineCount !== undefined) {
			// Re-wrapping can change the number of rendered rows, so refresh the box height
			this._layoutOutput(result.lineCount);
		}
	}

	private _layoutOutput(lineCount?: number): void {
		if (!this._scrollableContainer) {
			consoleObservableLogger.debug(`>>> Entering _layoutOutput(lineCount=${lineCount})`);
			consoleObservableLogger.debug(`<<< Exiting _layoutOutput(lineCount=${lineCount})`);
			return;
		}

		if (lineCount !== undefined) {
			this._lastRenderedLineCount = lineCount;
		} else {
			lineCount = this._lastRenderedLineCount;
		}

		this._scrollableContainer.scanDomNode();
		if (!this.isExpanded || lineCount === undefined) {
			return;
		}

		const scrollableDomNode = this._scrollableContainer.getDomNode();
		const rowHeight = this._computeRowHeightPx();
		const padding = this._getOutputPadding();
		// The container carries a CSS max-height with overflow: hidden; keep the row cap
		// under it so the CSS limit can never slice a row that the height math allowed.
		let maxRows = MAX_OUTPUT_ROWS;
		const containerMaxHeight = Number.parseFloat(dom.getComputedStyle(this.domNode).maxHeight);
		if (!Number.isNaN(containerMaxHeight)) {
			maxRows = Math.max(Math.min(maxRows, Math.floor((containerMaxHeight - padding) / rowHeight)), MIN_OUTPUT_ROWS);
		}
		const contentRows = Math.min(Math.max(lineCount, MIN_OUTPUT_ROWS), maxRows);
		// Use the line-count-based calculation directly rather than constraining by
		// _outputBody.clientHeight. The DOM measurement races with xterm's async
		// rendering — when new lines arrive, clientHeight reflects the stale
		// (pre-render) size, causing the viewport to be too short and clipping the
		// last line. The height is an exact multiple of the mirror's painted row
		// height (plus the output padding) with no rounding slack, so the box always
		// ends on a whole row.
		scrollableDomNode.style.height = `${contentRows * rowHeight + padding}px`;
		this._scrollableContainer.scanDomNode();
	}

	private _computeIsAtBottom(): boolean {
		if (!this._scrollableContainer) {
			consoleObservableLogger.debug('>>> Entering _computeIsAtBottom()');
			consoleObservableLogger.debug('<<< Exiting _computeIsAtBottom()');
			return true;
		}
		const dimensions = this._scrollableContainer.getScrollDimensions();
		const scrollPosition = this._scrollableContainer.getScrollPosition();
		// Consider "at bottom" if within a small threshold to account for rounding
		const threshold = 5;
		return scrollPosition.scrollTop >= dimensions.scrollHeight - dimensions.height - threshold;
	}

	private _scrollOutputToBottom(): void {
		if (!this._scrollableContainer) {
			consoleObservableLogger.debug('>>> Entering _scrollOutputToBottom()');
			consoleObservableLogger.debug('<<< Exiting _scrollOutputToBottom()');
			return;
		}
		this._isProgrammaticScroll = true;
		const dimensions = this._scrollableContainer.getScrollDimensions();
		this._scrollableContainer.setScrollPosition({ scrollTop: dimensions.scrollHeight });
		this._isProgrammaticScroll = false;
	}

	private _getOutputPadding(): number {
		consoleObservableLogger.debug('>>> Entering _getOutputPadding()');
		const style = dom.getComputedStyle(this._outputBody);
		const paddingTop = Number.parseFloat(style.paddingTop || '0');
		const paddingBottom = Number.parseFloat(style.paddingBottom || '0');
		consoleObservableLogger.debug('<<< Exiting _getOutputPadding()');
		return paddingTop + paddingBottom;
	}

	private _computeRowHeightPx(): number {
		// Prefer the mirror's own row height: once its renderer has initialized this is the
		// exact cell height xterm paints, so the box ends on a whole row instead of slicing
		// the last one via the config-based estimate below.
		const mirrorRowHeight = (this._snapshotMirror ?? this._mirror)?.getRowHeightPx();
		if (mirrorRowHeight !== undefined) {
			consoleObservableLogger.debug('>>> Entering _computeRowHeightPx()');
			consoleObservableLogger.debug('<<< Exiting _computeRowHeightPx()');
			return mirrorRowHeight;
		}
		const window = dom.getWindow(this.domNode);
		const font = this._terminalConfigurationService.getFont(window);
		const hasCharHeight = isNumber(font.charHeight) && font.charHeight > 0;
		const hasFontSize = isNumber(font.fontSize) && font.fontSize > 0;
		const hasLineHeight = isNumber(font.lineHeight) && font.lineHeight > 0;
		const charHeight = (hasCharHeight ? font.charHeight : (hasFontSize ? font.fontSize : 1)) ?? 1;
		const lineHeight = hasLineHeight ? font.lineHeight : 1;
		const rowHeight = Math.ceil(charHeight * lineHeight);
		return Math.max(rowHeight, 1);
	}

	private _applyBackgroundColor(): void {
		const theme = this._themeService.getColorTheme();
		const isInEditor = ChatContextKeys.inChatEditor.getValue(this._contextKeyService);
		const backgroundColor = theme.getColor(isInEditor ? editorBackground : PANEL_BACKGROUND);
		if (backgroundColor) {
			consoleObservableLogger.debug('>>> Entering _applyBackgroundColor()');
			this.domNode.style.backgroundColor = backgroundColor.toString();
			consoleObservableLogger.debug('<<< Exiting _applyBackgroundColor()');
		}
	}
}

export class ChatTerminalThinkingCollapsibleWrapper extends ChatCollapsibleContentPart {
	private readonly _terminalContentElement: HTMLElement;
	private readonly _commandText: string;
	private readonly _intention: string | undefined;
	private readonly _isSandboxWrapped: boolean;
	private _isComplete: boolean;
	private readonly _isSkipped: boolean;
	private _isRunningInBackground: boolean;
	private readonly _onFocusTerminal: (() => void) | undefined;
	private readonly _showLinkDisposables = this._register(new MutableDisposable<DisposableStore>());
	private _showLinkElement: HTMLElement | undefined;

	constructor(
		commandText: string,
		intention: string | undefined,
		isSandboxWrapped: boolean,
		contentElement: HTMLElement,
		context: IChatContentPartRenderContext,
		initialExpanded: boolean,
		isComplete: boolean,
		isSkipped: boolean,
		isRunningInBackground: boolean,
		onFocusTerminal: (() => void) | undefined,
		@IHoverService hoverService: IHoverService,
		@IConfigurationService configurationService: IConfigurationService,
	) {
		// When the model supplied an intention (why it's running the command),
		// use it as the descriptive text instead of the generic verb. Skipped
		// commands keep the explicit "Skipped" wording since they never ran.
		// The intention and command are not localizable, so they are combined
		// directly; only the state suffix is externalized.
		const intentionText = intention && !isSkipped ? intention : undefined;
		const stateTitle = isSkipped
			? localize('chat.terminal.skipped.plain', "Skipped {0}", commandText)
			: isRunningInBackground
				? localize('chat.terminal.runningInBackground.plain', "Running {0} in background", commandText)
				: isComplete
					? localize('chat.terminal.ran.plain', "Ran {0}", commandText)
					: localize('chat.terminal.running.plain', "Running {0}", commandText);
		const title = intentionText
			? isRunningInBackground
				? `${intentionText} ${commandText}${localize('chat.terminal.backgroundSuffix', " in background")}`
				: `${intentionText} ${commandText}`
			: stateTitle;
		super(title, context, undefined, hoverService, configurationService);

		this._terminalContentElement = contentElement;
		this._commandText = commandText;
		this._intention = intentionText;
		this._isSandboxWrapped = isSandboxWrapped;
		this._isComplete = isComplete;
		this._isSkipped = isSkipped;
		this._isRunningInBackground = isRunningInBackground;
		this._onFocusTerminal = onFocusTerminal;

		this.domNode.classList.add('chat-terminal-thinking-collapsible');

		if (isComplete) {
			this.icon = Codicon.check;
		}

		this._setCodeFormattedTitle();
		this._updateShowLink();
		this.setExpanded(initialExpanded);
	}

	protected override shouldAnimateContent(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldAnimateContent()');
		consoleObservableLogger.debug('<<< Exiting shouldAnimateContent()');
		return true;
	}

	private _setCodeFormattedTitle(): void {
		if (!this._collapseButton) {
			consoleObservableLogger.debug('>>> Entering _setCodeFormattedTitle()');
			consoleObservableLogger.debug('<<< Exiting _setCodeFormattedTitle()');
			return;
		}

		const labelElement = this._collapseButton.labelElement;
		labelElement.textContent = '';

		const suffixText = this._isSandboxWrapped
			? this._isRunningInBackground
				? localize('chat.terminal.sandbox.backgroundSuffix', " in sandbox (background)")
				: localize('chat.terminal.sandbox.suffix', " in sandbox")
			: this._isRunningInBackground
				? localize('chat.terminal.backgroundSuffix', " in background")
				: undefined;

		// Intention layout: the intention and the command share the row as two
		// flex cells that stay on one line and each ellipsis-truncate, splitting
		// the available width equally when the content overflows.
		this.domNode.classList.toggle('chat-terminal-has-intention', !!this._intention);
		if (this._intention) {
			const row = dom.$('span.chat-terminal-label-flex');
			const intentionElement = dom.$('span.chat-terminal-intention');
			intentionElement.textContent = this._intention;
			const commandElement = dom.$('span.chat-terminal-command');
			const codeElement = document.createElement('code');
			codeElement.textContent = this._commandText;
			commandElement.appendChild(codeElement);
			row.appendChild(intentionElement);
			row.appendChild(commandElement);
			if (suffixText) {
				const suffixElement = dom.$('span.chat-terminal-label-suffix');
				suffixElement.textContent = suffixText;
				row.appendChild(suffixElement);
			}
			labelElement.appendChild(row);
			return;
		}

		const prefixText = this._isSandboxWrapped
			? this._isSkipped
				? localize('chat.terminal.skippedInSandbox.prefix', "Skipped ")
				: this._isComplete
					? localize('chat.terminal.ranInSandbox.prefix', "Ran ")
					: localize('chat.terminal.runningInSandbox.prefix', "Running ")
			: this._isSkipped
				? localize('chat.terminal.skipped.prefix', "Skipped ")
				: this._isComplete
					? localize('chat.terminal.ran.prefix', "Ran ")
					: localize('chat.terminal.running.prefix', "Running ");
		labelElement.appendChild(document.createTextNode(prefixText));
		const codeElement = document.createElement('code');
		codeElement.textContent = this._commandText;
		labelElement.appendChild(codeElement);
		if (suffixText) {
			labelElement.appendChild(document.createTextNode(suffixText));
		}
	}

	private _updateShowLink(): void {
		this._showLinkElement?.remove();
		this._showLinkElement = undefined;
		this._showLinkDisposables.value = undefined;
		if (!this._isRunningInBackground || !this._onFocusTerminal || !this._collapseButton) {
			consoleObservableLogger.debug('>>> Entering _updateShowLink()');
			consoleObservableLogger.debug('<<< Exiting _updateShowLink()');
			return;
		}
		const labelElement = this._collapseButton.labelElement;
		const store = new DisposableStore();
		this._showLinkDisposables.value = store;
		const container = dom.$('span.chat-terminal-show-link-container');
		container.appendChild(document.createTextNode(' \u2014 '));
		const showLink = dom.$('span.chat-terminal-show-link');
		showLink.textContent = localize('chat.terminal.showTerminal', "Show");
		showLink.role = 'button';
		showLink.tabIndex = 0;
		store.add(dom.addDisposableListener(showLink, dom.EventType.CLICK, (e) => {
			dom.EventHelper.stop(e, true);
			this._onFocusTerminal?.();
		}));
		store.add(dom.addDisposableListener(showLink, dom.EventType.KEY_DOWN, (e) => {
			const keyboardEvent = new StandardKeyboardEvent(e);
			if (keyboardEvent.equals(KeyCode.Enter) || keyboardEvent.equals(KeyCode.Space)) {
				dom.EventHelper.stop(e, true);
				this._onFocusTerminal?.();
			}
		}));
		container.appendChild(showLink);
		labelElement.appendChild(container);
		this._showLinkElement = container;
	}

	public markComplete(): void {
		if (this._isComplete) {
			consoleObservableLogger.debug('>>> Entering markComplete()');
			consoleObservableLogger.debug('<<< Exiting markComplete()');
			return;
		}
		this._isComplete = true;
		this._isRunningInBackground = false;
		this.icon = Codicon.check;
		this._setCodeFormattedTitle();
		this._updateShowLink();
	}

	protected override initContent(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering initContent()');
		const listWrapper = dom.$('.chat-used-context-list.chat-terminal-thinking-content');
		listWrapper.appendChild(this._terminalContentElement);
		consoleObservableLogger.debug('<<< Exiting initContent()');
		return listWrapper;
	}

	public expand(): void {
		consoleObservableLogger.debug('>>> Entering expand()');
		this.setExpanded(true);
		consoleObservableLogger.debug('<<< Exiting expand()');
	}

	override hasSameContent(_other: IChatRendererContent, _followingContent: IChatRendererContent[], _element: ChatTreeItem): boolean {
		consoleObservableLogger.debug(`>>> Entering hasSameContent(_other=${_other},_followingContent=${_followingContent},_element=${_element})`);
		consoleObservableLogger.debug(`<<< Exiting hasSameContent(_other=${_other},_followingContent=${_followingContent},_element=${_element})`);
		consoleObservableLogger.debug('>>> Entering renderImages()');
		consoleObservableLogger.debug('>>> Entering tryResolveCommand()');
		consoleObservableLogger.debug('<<< Exiting renderImages()');
		consoleObservableLogger.debug('<<< Exiting tryResolveCommand()');
		return false;
	}
}
