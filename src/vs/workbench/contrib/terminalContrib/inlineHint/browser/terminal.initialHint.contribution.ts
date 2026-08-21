/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type { IDecoration, ITerminalAddon, Terminal as RawXtermTerminal } from '@xterm/xterm';
import * as dom from '../../../../../base/browser/dom.js';
import { IContentActionHandler, renderFormattedText } from '../../../../../base/browser/formattedTextRenderer.js';
import { StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { status } from '../../../../../base/browser/ui/aria/aria.js';
import { KeybindingLabel } from '../../../../../base/browser/ui/keybindingLabel/keybindingLabel.js';
import { WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '../../../../../base/common/actions.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { OS } from '../../../../../base/common/platform.js';
import { hasKey } from '../../../../../base/common/types.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { ITerminalCapabilityStore, TerminalCapability } from '../../../../../platform/terminal/common/capabilities/capabilities.js';
import { AccessibilityVerbositySettingId } from '../../../accessibility/browser/accessibilityConfiguration.js';
import { IChatAgent, IChatAgentService } from '../../../chat/common/participants/chatAgents.js';
import { ChatAgentLocation } from '../../../chat/common/constants.js';
import { IDetachedTerminalInstance, ITerminalConfigurationService, ITerminalContribution, ITerminalInstance, IXtermTerminal } from '../../../terminal/browser/terminal.js';
import { registerTerminalContribution, type IDetachedCompatibleTerminalContributionContext, type ITerminalContributionContext } from '../../../terminal/browser/terminalExtensions.js';
import { TerminalInstance } from '../../../terminal/browser/terminalInstance.js';
import { TerminalInitialHintSettingId } from '../common/terminalInitialHintConfiguration.js';
import './media/terminalInitialHint.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { TerminalSuggestCommandId } from '../../suggest/common/terminal.suggest.js';
import { TerminalSuggestSettingId } from '../../suggest/common/terminalSuggestConfiguration.js';
import { IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';

const $ = dom.$;

export class InitialHintAddon extends Disposable implements ITerminalAddon {
	private readonly _onDidRequestCreateHint = this._register(new Emitter<void>());
	get onDidRequestCreateHint(): Event<void> { return this._onDidRequestCreateHint.event; }
	private readonly _disposables = this._register(new MutableDisposable<DisposableStore>());

	constructor(private readonly _capabilities: ITerminalCapabilityStore,
		private readonly _onDidChangeAgents: Event<IChatAgent | undefined>) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_capabilities=${_capabilities},_onDidChangeAgents=${_onDidChangeAgents})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(_capabilities=${_capabilities},_onDidChangeAgents=${_onDidChangeAgents})`);
	}
	activate(terminal: RawXtermTerminal): void {
		const store = this._register(new DisposableStore());
		consoleObservableLogger.debug(`activate(terminal=${terminal}): store → ${store}`);
		this._disposables.value = store;
		const capability = this._capabilities.get(TerminalCapability.CommandDetection);
		if (capability) {
			consoleObservableLogger.debug(`>>> Entering activate(terminal=${terminal})`);
			store.add(Event.once(capability.promptInputModel.onDidStartInput)(() => this._onDidRequestCreateHint.fire()));
		} else {
			this._register(this._capabilities.onDidAddCapability(e => {
				if (e.id === TerminalCapability.CommandDetection) {
					const capability = e.capability;
					store.add(Event.once(capability.promptInputModel.onDidStartInput)(() => this._onDidRequestCreateHint.fire()));
					if (!capability.promptInputModel.value) {
						this._onDidRequestCreateHint.fire();
					}
				}
			}));
		}
		const agentListener = this._onDidChangeAgents((e) => {
			if (e?.locations.includes(ChatAgentLocation.Terminal)) {
				this._onDidRequestCreateHint.fire();
				agentListener.dispose();
			}
		});
		this._disposables.value?.add(agentListener);
		consoleObservableLogger.debug(`activate(terminal=${terminal}): agentListener → ${agentListener}`);
	}
}

export class TerminalInitialHintContribution extends Disposable implements ITerminalContribution {
	static readonly ID = 'terminal.initialHint';

	private _addon: InitialHintAddon | undefined;

	private _hintWidget: HTMLElement | undefined;

	static get(instance: ITerminalInstance | IDetachedTerminalInstance): TerminalInitialHintContribution | null {
		consoleObservableLogger.debug(`>>> Entering get(instance=${instance})`);
		consoleObservableLogger.debug(`<<< Exiting get(instance=${instance})`);
		return instance.getContribution<TerminalInitialHintContribution>(TerminalInitialHintContribution.ID);
	}
	private readonly _decoration = this._register(new MutableDisposable<IDecoration>());
	private _xterm: IXtermTerminal & { raw: RawXtermTerminal } | undefined;
	private readonly _cursorMoveListener = this._register(new MutableDisposable());

	constructor(
		private readonly _ctx: ITerminalContributionContext | IDetachedCompatibleTerminalContributionContext,
		@IChatAgentService private readonly _chatAgentService: IChatAgentService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@ITerminalConfigurationService private readonly _terminalConfigurationService: ITerminalConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_ctx=${_ctx},_chatAgentService=${_chatAgentService},_configurationService=${_configurationService},_instantiationService=${_instantiationService},_terminalConfigurationService=${_terminalConfigurationService})`);
	}

	xtermOpen(xterm: IXtermTerminal & { raw: RawXtermTerminal }): void {
		// Don't show if the terminal was launched by an extension or a feature like debug
		if (hasKey(this._ctx.instance, { shellLaunchConfig: true }) && (this._ctx.instance.shellLaunchConfig.isExtensionOwnedTerminal || this._ctx.instance.shellLaunchConfig.isFeatureTerminal || this._ctx.instance.shellLaunchConfig.hideFromUser)) {
			consoleObservableLogger.debug(`>>> Entering xtermOpen(xterm=${xterm})`);
			consoleObservableLogger.debug(`<<< Exiting xtermOpen(xterm=${xterm})`);
			return;
		}
		// Don't show if disabled
		if (!this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
			return;
		}
		// Don't show if keybindings are sent to shell, the hint's keybindings won't work
		if (this._terminalConfigurationService.config.sendKeybindingsToShell) {
			return;
		}
		this._xterm = xterm;
		this._addon = this._register(this._instantiationService.createInstance(InitialHintAddon, this._ctx.instance.capabilities, this._chatAgentService.onDidChangeAgents));
		consoleObservableLogger.debug(`xtermOpen(xterm=${xterm}): this._xterm → ${this._xterm}`);
		this._xterm.raw.loadAddon(this._addon);
		this._register(this._addon.onDidRequestCreateHint(() => this._createHint()));
	}

	private _disposeHint(): void {
		consoleObservableLogger.debug('>>> Entering _disposeHint()');
		this._hintWidget?.remove();
		this._hintWidget = undefined;
		this._decoration.clear();
		consoleObservableLogger.debug(`_disposeHint(): this._hintWidget → ${this._hintWidget}`);
	}

	private _createHint(): void {
		const instance = this._ctx.instance instanceof TerminalInstance ? this._ctx.instance : undefined;
		const commandDetectionCapability = instance?.capabilities.get(TerminalCapability.CommandDetection);
		consoleObservableLogger.debug(`_createHint(): commandDetectionCapability → ${commandDetectionCapability}`);
		consoleObservableLogger.debug('>>> Entering _createHint()');
		if (!instance || !this._xterm || this._hintWidget || !commandDetectionCapability || commandDetectionCapability.promptInputModel.value || !!instance.shellLaunchConfig.attachPersistentProcess || commandDetectionCapability.commands.length > 0) {
			return;
		}

		if (!this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
			return;
		}

		if (!this._decoration.value) {
			const marker = this._xterm.raw.registerMarker();
			consoleObservableLogger.debug(`_createHint(): marker → ${marker}`);
			if (!marker) {
				return;
			}

			if (this._xterm.raw.buffer.active.cursorX === 0) {
				return;
			}
			this._register(marker);
			this._decoration.value = this._xterm.raw.registerDecoration({
				marker,
				x: this._xterm.raw.buffer.active.cursorX + 1,
			});
		}

		this._register(this._xterm.raw.onKey(() => this.dispose()));

		this._register(this._configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(TerminalInitialHintSettingId.Enabled) && !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
				this.dispose();
			}
		}));

		const inputModel = commandDetectionCapability.promptInputModel;
		if (inputModel) {
			this._register(inputModel.onDidChangeInput(() => {
				if (inputModel.value) {
					this.dispose();
				}
			}));
		}

		// Listen to cursor move and recreate the hint (only if no input has been received)
		// Fixes #286080 an issue where the hint would not reposition correctly when the terminal's prompt changed
		this._cursorMoveListener.value = this._xterm.raw.onCursorMove(() => {
			if (!inputModel?.value) {
				this._disposeHint();
				this._createHint();
			}
		});

		if (!this._decoration.value) {
			return;
		}
		this._register(this._decoration.value.onRender((e) => {
			if (!this._hintWidget && this._xterm?.isFocused) {
				const widget = this._register(this._instantiationService.createInstance(TerminalInitialHintWidget, instance));
				consoleObservableLogger.debug(`_createHint(): widget → ${widget}`);
				this._addon?.dispose();
				this._hintWidget = widget.getDomNode();
				if (!this._hintWidget) {
					return;
				}
				e.appendChild(this._hintWidget);
				e.classList.add('terminal-initial-hint');
				const font = this._xterm.getFont();
				consoleObservableLogger.debug(`_createHint(): font → ${font}`);
				if (font) {
					e.style.fontFamily = font.fontFamily;
					e.style.fontSize = font.fontSize + 'px';
				}
			}
			if (this._hintWidget && this._xterm) {
				const decoration = this._hintWidget.parentElement;
				if (decoration) {
					decoration.style.width = (this._xterm.raw.cols - this._xterm.raw.buffer.active.cursorX) / this._xterm!.raw.cols * 100 + '%';
				}
			}
		}));
		consoleObservableLogger.debug('<<< Exiting _createHint()');
	}
}
registerTerminalContribution(TerminalInitialHintContribution.ID, TerminalInitialHintContribution, false);

class TerminalInitialHintWidget extends Disposable {

	private _domNode: HTMLElement | undefined;
	private readonly _toDispose: DisposableStore = this._register(new DisposableStore());
	private _isVisible = false;
	private _ariaLabel: string = '';

	constructor(
		private readonly _instance: ITerminalInstance,
		@IChatEntitlementService private readonly _chatEntitlementService: IChatEntitlementService,
		@ICommandService private readonly _commandService: ICommandService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IContextMenuService private readonly _contextMenuService: IContextMenuService,
		@IKeybindingService private readonly _keybindingService: IKeybindingService,
		@ITelemetryService private readonly _telemetryService: ITelemetryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_instance=${_instance},_chatEntitlementService=${_chatEntitlementService},_commandService=${_commandService},_configurationService=${_configurationService},_contextMenuService=${_contextMenuService},_keybindingService=${_keybindingService},_telemetryService=${_telemetryService})`);
		this._toDispose.add(_instance.onDidFocus(() => {
			if (this._instance.hasFocus && this._isVisible && this._ariaLabel && this._configurationService.getValue(AccessibilityVerbositySettingId.TerminalInlineChat)) {
				status(this._ariaLabel);
			}
		}));
		this._toDispose.add(this._configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(TerminalInitialHintSettingId.Enabled) && !this._configurationService.getValue(TerminalInitialHintSettingId.Enabled)) {
				this.dispose();
				consoleObservableLogger.debug(`<<< Exiting constructor(_instance=${_instance},_chatEntitlementService=${_chatEntitlementService},_commandService=${_commandService},_configurationService=${_configurationService},_contextMenuService=${_contextMenuService},_keybindingService=${_keybindingService},_telemetryService=${_telemetryService})`);
			}
		}));
	}

	/**
	 * Creates wrapped hint elements with click listeners for responsive hint layouts.
	 * Returns a before link and an after prose span containing a link.
	 */
	private _createWrappedHintElements(text: string, keybindingLabel: string, clickHandler: () => void): { before: HTMLAnchorElement; after: HTMLSpanElement } {
		const [beforeText, afterText] = text.split(keybindingLabel);
		const before = $('a', undefined, beforeText) as HTMLAnchorElement;
		consoleObservableLogger.debug(`_createWrappedHintElements(text=${text},keybindingLabel=${keybindingLabel},clickHandler=${clickHandler}): before → ${before}`);
		this._toDispose.add(dom.addDisposableListener(before, dom.EventType.CLICK, clickHandler));
		const after = $('span.terminal-initial-hint-prose', undefined) as HTMLSpanElement;
		consoleObservableLogger.debug(`_createWrappedHintElements(text=${text},keybindingLabel=${keybindingLabel},clickHandler=${clickHandler}): after → ${after}`);
		const afterLink = $('a', undefined, afterText);
		consoleObservableLogger.debug(`_createWrappedHintElements(text=${text},keybindingLabel=${keybindingLabel},clickHandler=${clickHandler}): afterLink → ${afterLink}`);
		this._toDispose.add(dom.addDisposableListener(afterLink, dom.EventType.CLICK, clickHandler));
		after.appendChild(afterLink);
		return { before, after };
	}

	private _getHintContent() {
		consoleObservableLogger.debug('>>> Entering _getHintContent()');
		const ariaLabelParts: string[] = [];

		const handleDontShowClick = () => {
			consoleObservableLogger.debug('>>> Entering handleDontShowClick()');
			this._configurationService.updateValue(TerminalInitialHintSettingId.Enabled, false);
			consoleObservableLogger.debug('<<< Exiting handleDontShowClick()');
		};

		const dontShowHintHandler: IContentActionHandler = {
			disposables: this._toDispose,
			callback: (index, _event) => {
				switch (index) {
					case '0':
						handleDontShowClick();
						break;
				}
			}
		};

		const hintElement = $('div.terminal-initial-hint');
		consoleObservableLogger.debug(`_getHintContent(): hintElement → ${hintElement}`);
		hintElement.style.display = 'block';

		const aiFeaturesHidden = this._chatEntitlementService.sentiment.hidden;
		consoleObservableLogger.debug(`_getHintContent(): aiFeaturesHidden → ${aiFeaturesHidden}`);

		// Copilot CLI hint (only shown when AI features are enabled)
		if (!aiFeaturesHidden) {
			const handleCopilotCliClick = () => {
				consoleObservableLogger.debug('>>> Entering handleCopilotCliClick()');
				this._telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>('workbenchActionExecuted', {
					id: 'terminalCopilotCli.hintAction',
					from: 'hint'
				});
				this._instance.sendText('copilot', false);
				consoleObservableLogger.debug('<<< Exiting handleCopilotCliClick()');
			};
			const copilotCliHint = localize({
				key: 'copilotCliHint',
				comment: [
					'Preserve double-square brackets and their order',
				]
			}, "Type [[copilot]] to use Copilot CLI.");
			const copilotCliHintHandler: IContentActionHandler = {
				callback: () => handleCopilotCliClick(),
				disposables: this._toDispose
			};
			hintElement.appendChild(renderFormattedText(copilotCliHint, { actionHandler: copilotCliHintHandler }));
			ariaLabelParts.push(localize('copilotCliHintAriaLabel', "Type copilot to use Copilot CLI."));
		}

		// Suggest hint - only shown when AI features are hidden (otherwise the Copilot CLI hint takes precedence)
		const suggestEnabled = aiFeaturesHidden && this._configurationService.getValue<boolean>(TerminalSuggestSettingId.Enabled);
		consoleObservableLogger.debug(`_getHintContent(): suggestEnabled → ${suggestEnabled}`);
		const suggestKeybinding = suggestEnabled ? this._keybindingService.lookupKeybinding(TerminalSuggestCommandId.TriggerSuggest) : undefined;
		consoleObservableLogger.debug(`_getHintContent(): suggestKeybinding → ${suggestKeybinding}`);
		const suggestKeybindingLabel = suggestKeybinding?.getLabel();
		consoleObservableLogger.debug(`_getHintContent(): suggestKeybindingLabel → ${suggestKeybindingLabel}`);
		if (suggestKeybinding && suggestKeybindingLabel) {
			const suggestActionPart = localize('showSuggestHint', 'Show suggestions {0}. ', suggestKeybindingLabel);
			consoleObservableLogger.debug(`_getHintContent(): suggestActionPart → ${suggestActionPart}`);

			const handleSuggestClick = () => {
				consoleObservableLogger.debug('>>> Entering handleSuggestClick()');
				this._commandService.executeCommand(TerminalSuggestCommandId.TriggerSuggest);
				consoleObservableLogger.debug('<<< Exiting handleSuggestClick()');
			};

			const { before: suggestBefore, after: suggestAfter } = this._createWrappedHintElements(suggestActionPart, suggestKeybindingLabel, handleSuggestClick);

			hintElement.appendChild(suggestBefore);

			const suggestLabel = this._toDispose.add(new KeybindingLabel(hintElement, OS));
			consoleObservableLogger.debug(`_getHintContent(): suggestLabel → ${suggestLabel}`);
			suggestLabel.set(suggestKeybinding);
			suggestLabel.element.style.width = 'min-content';
			suggestLabel.element.style.display = 'inline';
			suggestLabel.element.style.cursor = 'pointer';
			this._toDispose.add(dom.addDisposableListener(suggestLabel.element, dom.EventType.CLICK, handleSuggestClick));

			hintElement.appendChild(suggestAfter);
			// Layout-only separator; visibility and spacing are controlled via CSS (including responsive breakpoints).
			hintElement.appendChild($('span.terminal-initial-hint-separator'));

			ariaLabelParts.push(suggestActionPart);
		}

		// Don't show the hint if there's nothing to hint about
		if (ariaLabelParts.length === 0) {
			return undefined;
		}

		// Dismiss hint - normal mode version
		const typeToDismiss = localize({
			key: 'hintTextDismiss',
			comment: [
				'Preserve double-square brackets and their order',
			]
		}, '[[don\'t show]] this again.');
		const typeToDismissRendered = renderFormattedText(typeToDismiss, { actionHandler: dontShowHintHandler });
		consoleObservableLogger.debug(`_getHintContent(): typeToDismissRendered → ${typeToDismissRendered}`);
		typeToDismissRendered.classList.add('detail', 'terminal-initial-hint-prose');

		const proseBefore = $('span.terminal-initial-hint-prose', undefined, localize('hintTextDismissProse', " Start typing to dismiss or "));
		consoleObservableLogger.debug(`_getHintContent(): proseBefore → ${proseBefore}`);
		hintElement.appendChild(proseBefore);
		hintElement.appendChild(typeToDismissRendered);

		// Dismiss hint - compact mode version
		const typeToDismissCompact = localize({
			key: 'hintTextDismissCompact',
			comment: [
				'Preserve double-square brackets and their order',
			]
		}, '[[Don\'t show this again]]');
		const typeToDismissCompactRendered = renderFormattedText(typeToDismissCompact, { actionHandler: dontShowHintHandler });
		consoleObservableLogger.debug(`_getHintContent(): typeToDismissCompactRendered → ${typeToDismissCompactRendered}`);
		typeToDismissCompactRendered.classList.add('detail', 'terminal-initial-hint-compact');
		hintElement.appendChild(typeToDismissCompactRendered);
		ariaLabelParts.push(localize('hintTextDismissAriaLabel', 'Start typing to dismiss or don\'t show this again.'));

		consoleObservableLogger.debug('<<< Exiting _getHintContent()');
		return { ariaLabel: ariaLabelParts.join(' '), hintElement };
	}

	getDomNode(): HTMLElement | undefined {
		if (!this._domNode) {
			consoleObservableLogger.debug('>>> Entering getDomNode()');
			const result = this._getHintContent();
			if (!result) {
				consoleObservableLogger.debug(`getDomNode(): result → ${result}`);
				return undefined;
			}
			const { hintElement, ariaLabel } = result;

			this._domNode = $('.terminal-initial-hint');
			this._domNode!.style.paddingLeft = '4px';

			this._domNode.append(hintElement);
			this._ariaLabel = ariaLabel.concat(localize('disableHint', ' Toggle {0} in settings to disable this hint.', AccessibilityVerbositySettingId.TerminalInlineChat));

			this._toDispose.add(dom.addDisposableListener(this._domNode, 'click', () => {
				this._domNode?.remove();
				this._domNode = undefined;
			}));

			consoleObservableLogger.debug(`getDomNode(): this._domNode → ${this._domNode}`);
			this._toDispose.add(dom.addDisposableListener(this._domNode, dom.EventType.CONTEXT_MENU, (e) => {
				this._contextMenuService.showContextMenu({
					getAnchor: () => { return new StandardMouseEvent(dom.getActiveWindow(), e); },
					getActions: () => {
						return [{
							id: 'workench.action.disableTerminalInitialHint',
							label: localize('disableInitialHint', "Disable Initial Hint"),
							tooltip: localize('disableInitialHint', "Disable Initial Hint"),
							enabled: true,
							class: undefined,
							run: () => this._configurationService.updateValue(TerminalInitialHintSettingId.Enabled, false)
						}
						];
					}
				});
			consoleObservableLogger.debug('<<< Exiting getDomNode()');
			}));
		}
		return this._domNode;
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._domNode?.remove();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
