/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Action } from '../../../../../../base/common/actions.js';
import { Emitter, Event } from '../../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { localize } from '../../../../../../nls.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../../platform/contextview/browser/contextView.js';
import { ChatContextKeys } from '../../../common/actions/chatContextKeys.js';
import { ChatConfiguration } from '../../../common/constants.js';
import { IChatMode } from '../../../common/chatModes.js';
import { IChatSessionsService } from '../../../common/chatSessionsService.js';
import { IHandOff } from '../../../common/promptSyntax/promptFileParser.js';
import { getAgentCanContinueIn, getAgentSessionProvider, getAgentSessionProviderIcon, getAgentSessionProviderName } from '../../agentSessions/agentSessions.js';

export interface INextPromptSelection {
	readonly handoff: IHandOff;
	readonly agentId?: string;
	readonly withAutopilot?: boolean;
}

export class ChatSuggestNextWidget extends Disposable {
	public readonly domNode: HTMLElement;

	private readonly _onDidChangeHeight = this._register(new Emitter<void>());
	public readonly onDidChangeHeight: Event<void> = this._onDidChangeHeight.event;

	private readonly _onDidSelectPrompt = this._register(new Emitter<INextPromptSelection>());
	public readonly onDidSelectPrompt: Event<INextPromptSelection> = this._onDidSelectPrompt.event;

	private promptsContainer!: HTMLElement;
	private titleElement!: HTMLElement;
	private _currentMode: IChatMode | undefined;
	private buttonDisposables = new Map<HTMLElement, DisposableStore>();

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
	) {
		super();
		this.domNode = this.createSuggestNextWidget();
	}

	public get height(): number {
		return this.domNode.style.display === 'none' ? 0 : this.domNode.offsetHeight;
	}

	public getCurrentMode(): IChatMode | undefined {
		consoleObservableLogger.debug('>>> Entering getCurrentMode()');
		consoleObservableLogger.debug('<<< Exiting getCurrentMode()');
		return this._currentMode;
	}

	private createSuggestNextWidget(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering createSuggestNextWidget()');
		// Reuse welcome view classes for consistent styling
		const container = dom.$('.chat-suggest-next-widget.chat-welcome-view-suggested-prompts');
		consoleObservableLogger.debug(`createSuggestNextWidget(): container → ${container}`);
		container.style.display = 'none';

		// Title element using welcome view class
		this.titleElement = dom.append(container, dom.$('.chat-welcome-view-suggested-prompts-title'));

		// Container for prompt buttons
		this.promptsContainer = container;

		consoleObservableLogger.debug(`createSuggestNextWidget(): this.promptsContainer → ${this.promptsContainer}`);
		consoleObservableLogger.debug('<<< Exiting createSuggestNextWidget()');
		return container;
	}

	public render(mode: IChatMode): void {
		const handoffs = mode.handOffs?.get();
		consoleObservableLogger.debug(`render(mode=${mode}): handoffs → ${handoffs}`);

		if (!handoffs || handoffs.length === 0) {
			consoleObservableLogger.debug(`>>> Entering render(mode=${mode})`);
			this.hide();
			consoleObservableLogger.debug(`<<< Exiting render(mode=${mode})`);
			return;
		}

		this._currentMode = mode;

		consoleObservableLogger.debug(`render(mode=${mode}): this._currentMode → ${this._currentMode}`);
		// Update title with mode name: "Proceed from {Mode}"
		const modeName = mode.name.get() || mode.label.get() || localize('chat.currentMode', 'current mode');
		consoleObservableLogger.debug(`render(mode=${mode}): modeName → ${modeName}`);
		this.titleElement.textContent = localize('chat.proceedFrom', 'Proceed from {0}', modeName);

		// Clear existing prompt buttons (keep title which is first child)
		const childrenToRemove: HTMLElement[] = [];
		for (let i = 1; i < this.promptsContainer.children.length; i++) {
			childrenToRemove.push(this.promptsContainer.children[i] as HTMLElement);
		}
		for (const child of childrenToRemove) {
			const disposables = this.buttonDisposables.get(child);
			consoleObservableLogger.debug(`render(mode=${mode}): disposables → ${disposables}`);
			if (disposables) {
				disposables.dispose();
				this.buttonDisposables.delete(child);
			}
			this.promptsContainer.removeChild(child);
		}

		const isAutopilotPolicyRestricted = this.configurationService.inspect<boolean>(ChatConfiguration.GlobalAutoApprove).policyValue === false;
		const firstAutoSendHandoff = !isAutopilotPolicyRestricted ? handoffs.find(h => h.send) : undefined;
		consoleObservableLogger.debug(`render(mode=${mode}): firstAutoSendHandoff → ${firstAutoSendHandoff}`);

		for (const handoff of handoffs) {
			const promptButton = this.createPromptButton(handoff);
			consoleObservableLogger.debug(`render(mode=${mode}): promptButton → ${promptButton}`);
			this.promptsContainer.appendChild(promptButton);

			if (handoff === firstAutoSendHandoff) {
				const autopilotButton = this.createAutopilotButton(handoff);
				consoleObservableLogger.debug(`render(mode=${mode}): autopilotButton → ${autopilotButton}`);
				this.promptsContainer.appendChild(autopilotButton);
			}
		}

		this.domNode.style.display = 'flex';
		this._onDidChangeHeight.fire();
	}

	private createPromptButton(handoff: IHandOff): HTMLElement {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): disposables → ${disposables}`);

		// Capture the label to look up the current handoff at click time
		// This ensures we get the latest handoff data (e.g., updated model from settings)
		const handoffLabel = handoff.label;
		const getCurrentHandoff = (): IHandOff | undefined => {
			consoleObservableLogger.debug(`>>> Entering createPromptButton(handoff=${handoff})`);
			const currentHandoffs = this._currentMode?.handOffs?.get();
			consoleObservableLogger.debug('>>> Entering getCurrentHandoff()');
			consoleObservableLogger.debug('<<< Exiting getCurrentHandoff()');
			consoleObservableLogger.debug(`<<< Exiting createPromptButton(handoff=${handoff})`);
			return currentHandoffs?.find(h => h.label === handoffLabel) ?? handoff;
		};

		const button = dom.$('.chat-welcome-view-suggested-prompt');
		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): button → ${button}`);
		button.setAttribute('tabindex', '0');
		button.setAttribute('role', 'button');
		button.setAttribute('aria-label', localize('chat.suggestNext.item', '{0}', handoff.label));

		const titleElement = dom.append(button, dom.$('.chat-welcome-view-suggested-prompt-title'));
		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): titleElement → ${titleElement}`);
		titleElement.textContent = handoff.label;

		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): titleElement.textContent → ${titleElement.textContent}`);
		// Optional showContinueOn behaves like send: only present if specified
		const showContinueOn = handoff.showContinueOn ?? true;

		// Get chat session contributions to show in chevron dropdown
		// Filter to only first-party providers that support "continue in".
		// TODO: Expand later to any agent with `canDelegate` === true.
		const currentSessionType = this.contextKeyService.getContextKeyValue<string>(ChatContextKeys.chatSessionType.key);
		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): currentSessionType → ${currentSessionType}`);
		const contributions = this.chatSessionsService.getAllChatSessionContributions();
		consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): contributions → ${contributions}`);
		const availableContributions = contributions.filter(c => {
			if (!c.canDelegate) {
				return false;
			}
			if (c.type === currentSessionType) {
				return false;
			}
			const provider = getAgentSessionProvider(c.type);
			return provider !== undefined && getAgentCanContinueIn(provider);
		});

		if (showContinueOn && availableContributions.length > 0) {
			button.classList.add('chat-suggest-next-has-dropdown');
			// Create a dropdown container that wraps separator and chevron for a larger hit area
			const dropdownContainer = dom.append(button, dom.$('.chat-suggest-next-dropdown'));
			consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): dropdownContainer → ${dropdownContainer}`);
			dropdownContainer.setAttribute('tabindex', '0');
			dropdownContainer.setAttribute('role', 'button');
			dropdownContainer.setAttribute('aria-label', localize('chat.suggestNext.moreOptions', 'More options for {0}', handoff.label));
			dropdownContainer.setAttribute('aria-haspopup', 'true');

			const separator = dom.append(dropdownContainer, dom.$('.chat-suggest-next-separator'));
			consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): separator → ${separator}`);
			separator.setAttribute('aria-hidden', 'true');
			const chevron = dom.append(dropdownContainer, dom.$('.codicon.codicon-chevron-down.dropdown-chevron'));
			consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): chevron → ${chevron}`);
			chevron.setAttribute('aria-hidden', 'true');

			const showContextMenu = (e: MouseEvent | KeyboardEvent, anchor?: HTMLElement) => {
				consoleObservableLogger.debug(`>>> Entering showContextMenu(e=${e},anchor=${anchor})`);
				e.preventDefault();
				e.stopPropagation();

				const actions = availableContributions.map(contrib => {
					const provider = getAgentSessionProvider(contrib.type)!;
					const icon = getAgentSessionProviderIcon(provider);
					const name = getAgentSessionProviderName(provider);
					return new Action(
						contrib.type,
						localize('continueIn', "Continue in {0}", name),
						ThemeIcon.isThemeIcon(icon) ? ThemeIcon.asClassName(icon) : undefined,
						true,
						() => {
							const currentHandoff = getCurrentHandoff();
							if (currentHandoff) {
								this._onDidSelectPrompt.fire({ handoff: currentHandoff, agentId: contrib.name });
								consoleObservableLogger.debug(`<<< Exiting showContextMenu(e=${e},anchor=${anchor})`);
							}
						}
					);
				});

				this.contextMenuService.showContextMenu({
					getAnchor: () => anchor || dropdownContainer,
					getActions: () => actions,
					autoSelectFirstItem: true,
				});
			};

			disposables.add(dom.addDisposableListener(dropdownContainer, 'click', (e: MouseEvent) => {
				showContextMenu(e, dropdownContainer);
			}));

			disposables.add(dom.addDisposableListener(dropdownContainer, 'keydown', (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					showContextMenu(e, dropdownContainer);
				}
			}));
			disposables.add(dom.addDisposableListener(button, 'click', (e: MouseEvent) => {
				if (dom.isHTMLElement(e.target) && e.target.closest('.chat-suggest-next-dropdown')) {
					return;
				}
				const currentHandoff = getCurrentHandoff();
				if (currentHandoff) {
					this._onDidSelectPrompt.fire({ handoff: currentHandoff });
				}
			}));
		} else {
			disposables.add(dom.addDisposableListener(button, 'click', () => {
				const currentHandoff = getCurrentHandoff();
				if (currentHandoff) {
					this._onDidSelectPrompt.fire({ handoff: currentHandoff });
				}
			}));
		}

		disposables.add(dom.addDisposableListener(button, 'keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				const currentHandoff = getCurrentHandoff();
				consoleObservableLogger.debug(`createPromptButton(handoff=${handoff}): currentHandoff → ${currentHandoff}`);
				if (currentHandoff) {
					this._onDidSelectPrompt.fire({ handoff: currentHandoff });
				}
			}
		}));

		// Store disposables for this button so they can be disposed when the button is removed
		this.buttonDisposables.set(button, disposables);

		return button;
	}

	private createAutopilotButton(handoff: IHandOff): HTMLElement {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): disposables → ${disposables}`);

		const handoffLabel = handoff.label;
		const getCurrentHandoff = (): IHandOff | undefined => {
			consoleObservableLogger.debug(`>>> Entering createAutopilotButton(handoff=${handoff})`);
			const currentHandoffs = this._currentMode?.handOffs?.get();
			consoleObservableLogger.debug(`getCurrentHandoff(): currentHandoffs → ${currentHandoffs}`);
			consoleObservableLogger.debug(`<<< Exiting createAutopilotButton(handoff=${handoff})`);
			return currentHandoffs?.find(h => h.label === handoffLabel) ?? handoff;
		};

		const label = localize('chat.suggestNext.startWithAutopilot', "Start with Autopilot");
		consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): label → ${label}`);
		const button = dom.$('.chat-welcome-view-suggested-prompt');
		consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): button → ${button}`);
		button.setAttribute('tabindex', '0');
		button.setAttribute('role', 'button');
		button.setAttribute('aria-label', label);

		const titleElement = dom.append(button, dom.$('.chat-welcome-view-suggested-prompt-title'));
		consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): titleElement → ${titleElement}`);
		titleElement.textContent = label;

		consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): titleElement.textContent → ${titleElement.textContent}`);
		disposables.add(dom.addDisposableListener(button, 'click', () => {
			const currentHandoff = getCurrentHandoff();
			if (currentHandoff) {
				this._onDidSelectPrompt.fire({ handoff: currentHandoff, withAutopilot: true });
			}
		}));

		disposables.add(dom.addDisposableListener(button, 'keydown', e => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				const currentHandoff = getCurrentHandoff();
				consoleObservableLogger.debug(`createAutopilotButton(handoff=${handoff}): currentHandoff → ${currentHandoff}`);
				if (currentHandoff) {
					this._onDidSelectPrompt.fire({ handoff: currentHandoff, withAutopilot: true });
				}
			}
		}));

		this.buttonDisposables.set(button, disposables);

		return button;
	}

	public hide(): void {
		if (this.domNode.style.display !== 'none') {
			consoleObservableLogger.debug('>>> Entering hide()');
			this._currentMode = undefined;
			this.domNode.style.display = 'none';
			consoleObservableLogger.debug(`hide(): this._currentMode → ${this._currentMode}`);
			this._onDidChangeHeight.fire();
			consoleObservableLogger.debug('<<< Exiting hide()');
		}
	}

	public override dispose(): void {
		// Dispose all button disposables
		for (const disposables of this.buttonDisposables.values()) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug('<<< Exiting dispose()');
			disposables.dispose();
		}
		this.buttonDisposables.clear();
		super.dispose();
	}
}
