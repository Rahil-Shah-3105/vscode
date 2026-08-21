/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Gesture, EventType as TouchEventType } from '../../../../../base/browser/touch.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IObservable } from '../../../../../base/common/observable.js';
import { localize } from '../../../../../nls.js';
import { IActionWidgetService } from '../../../../../platform/actionWidget/browser/actionWidget.js';
import { ActionListItemKind, IActionListDelegate, IActionListItem } from '../../../../../platform/actionWidget/browser/actionList.js';
import { renderIcon } from '../../../../../base/browser/ui/iconLabel/iconLabels.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { ChatMode, IChatMode, IChatModes, IChatModeService } from '../../../../../workbench/contrib/chat/common/chatModes.js';
import { reportChatModeChange } from '../../../../../workbench/contrib/chat/common/chatModeTelemetry.js';
import { IChatService } from '../../../../../workbench/contrib/chat/common/chatService/chatService.js';
import { IChatSessionsService } from '../../../../../workbench/contrib/chat/common/chatSessionsService.js';
import { getChatSessionType } from '../../../../../workbench/contrib/chat/common/model/chatUri.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { Target } from '../../../../../workbench/contrib/chat/common/promptSyntax/promptTypes.js';
import { AICustomizationManagementCommands } from '../../../../../workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagement.js';
import { AICustomizationManagementSection } from '../../../../../workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import type { ISession } from '../../../../services/sessions/common/session.js';
import type { IActiveSession } from '../../../../services/sessions/common/sessionsManagement.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { reportNewChatPickerClosed } from '../../../chat/browser/newChatPickerTelemetry.js';
import { CopilotCLISessionType } from '../../agentHost/browser/baseAgentHostSessionsProvider.js';
import { URI } from '../../../../../base/common/uri.js';

interface IModePickerItem {
	readonly kind: 'mode';
	readonly mode: IChatMode;
}

interface IConfigurePickerItem {
	readonly kind: 'configure';
}

type ModePickerItem = IModePickerItem | IConfigurePickerItem;

export class ModePickerModel extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly _modeChangeListener = this._register(new MutableDisposable());
	private readonly _chatModesDisposable = this._register(new MutableDisposable<IChatModes & IDisposable>());

	private _selectedModeId: string | undefined = undefined;
	private _sessionResource: URI | undefined;
	private _chatModes: IChatModes | undefined;

	get selectedMode(): IChatMode {
		if (!this._selectedModeId) {
			return ChatMode.Agent;
		}
		return this._findModeById(this._selectedModeId) ?? ChatMode.Agent;
	}

	get selectedModeId(): string | undefined {
		return this._selectedModeId;
	}

	constructor(
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IChatModeService private readonly chatModeService: IChatModeService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(chatSessionsService=${chatSessionsService},chatModeService=${chatModeService})`);
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._selectedModeId = undefined;
		this._onDidChange.fire();
		consoleObservableLogger.debug(`reset(): this._selectedModeId → ${this._selectedModeId}`);
	}

	setSelectedMode(mode: IChatMode): void {
		consoleObservableLogger.debug(`>>> Entering setSelectedMode(mode=${mode})`);
		this._selectedModeId = mode.id;
		this._onDidChange.fire();
		consoleObservableLogger.debug(`setSelectedMode(mode=${mode}): this._selectedModeId → ${this._selectedModeId}`);
	}

	setSession(session: ISession | undefined, selectedModeId: string | undefined): void {
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering setSession(session=${session},selectedModeId=${selectedModeId})`);
			if (!this._sessionResource) {
				return;
			}
			this._sessionResource = undefined;
			this._chatModesDisposable.value = undefined;
			consoleObservableLogger.debug(`setSession(session=${session},selectedModeId=${selectedModeId}): this._sessionResource → ${this._sessionResource}`);
			this._chatModes = undefined;
			this._selectedModeId = undefined;
			consoleObservableLogger.debug(`setSession(session=${session},selectedModeId=${selectedModeId}): this._chatModes → ${this._chatModes}`);
			consoleObservableLogger.debug(`<<< Exiting setSession(session=${session},selectedModeId=${selectedModeId})`);
			this._onDidChange.fire();
		consoleObservableLogger.debug(`setSession(session=${session},selectedModeId=${selectedModeId}): this._selectedModeId → ${this._selectedModeId}`);
			return;
		}

		this._setSession(session, selectedModeId);
	}

	getAvailableModes(): IChatMode[] {
		const sessionType = this._sessionResource ? getChatSessionType(this._sessionResource) : CopilotCLISessionType.id;
		consoleObservableLogger.debug(`getAvailableModes(): sessionType → ${sessionType}`);
		const customAgentTarget = this.chatSessionsService.getCustomAgentTargetForSessionType(sessionType);
		consoleObservableLogger.debug(`getAvailableModes(): customAgentTarget → ${customAgentTarget}`);
		const effectiveTarget = customAgentTarget && customAgentTarget !== Target.Undefined ? customAgentTarget : Target.GitHubCopilot;

		// Always include the default Agent mode.
		const result: IChatMode[] = [ChatMode.Agent];

		// Add custom modes matching the target and visible to users.
		for (const mode of (this._chatModes?.custom ?? [])) {
			consoleObservableLogger.debug('>>> Entering getAvailableModes()');
			const target = mode.target.get();
			if (target === effectiveTarget || target === Target.Undefined) {
				consoleObservableLogger.debug(`getAvailableModes(): target → ${target}`);
				const visibility = mode.visibility?.get();
				consoleObservableLogger.debug(`getAvailableModes(): visibility → ${visibility}`);
				if (visibility && !visibility.userInvocable) {
					continue;
				}
				result.push(mode);
			consoleObservableLogger.debug('<<< Exiting getAvailableModes()');
			}
		}

		return result;
	}

	private _setSession(session: ISession, selectedModeId: string | undefined): void {
		const sessionResource = session.resource;
		if (this._sessionResource?.toString() === sessionResource.toString()) {
			consoleObservableLogger.debug(`>>> Entering _setSession(session=${session},selectedModeId=${selectedModeId})`);
			if (this._selectedModeId !== selectedModeId) {
				this._selectedModeId = selectedModeId;
				this._onDidChange.fire();
				consoleObservableLogger.debug(`_setSession(session=${session},selectedModeId=${selectedModeId}): this._selectedModeId → ${this._selectedModeId}`);
			}
			return;
		}
		this._sessionResource = sessionResource;
		const modes = this.chatModeService.createModes(sessionResource);
		consoleObservableLogger.debug(`_setSession(session=${session},selectedModeId=${selectedModeId}): this._sessionResource → ${this._sessionResource}`);
		consoleObservableLogger.debug(`_setSession(session=${session},selectedModeId=${selectedModeId}): modes → ${modes}`);
		this._chatModesDisposable.value = modes;
		this._chatModes = modes;
		this._modeChangeListener.value = modes.onDidChange(() => {
			consoleObservableLogger.debug(`_setSession(session=${session},selectedModeId=${selectedModeId}): this._chatModes → ${this._chatModes}`);
			this._onDidChange.fire();
		});
		this._selectedModeId = selectedModeId;
		this._onDidChange.fire();
	}

	private _findModeById(id: string): IChatMode | undefined {
		const mode = this._chatModes?.findModeById(id);
		consoleObservableLogger.debug(`_findModeById(id=${id}): mode → ${mode}`);
		if (mode) {
			consoleObservableLogger.debug(`>>> Entering _findModeById(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _findModeById(id=${id})`);
			return mode;
		}
		return undefined;
	}
}

/**
 * A self-contained widget for selecting a chat mode (Agent, custom agents)
 * for local/Background sessions. Shows only modes whose target matches
 * the Background session type's customAgentTarget.
 */
export class ModePicker extends Disposable {

	private readonly _onDidSelect = this._register(new Emitter<IChatMode>());
	readonly onDidSelect: Event<IChatMode> = this._onDidSelect.event;

	private _triggerElement: HTMLElement | undefined;
	private readonly _renderDisposables = this._register(new DisposableStore());
	private readonly _modePickerModel: ModePickerModel;

	constructor(
		modePickerModel: ModePickerModel,
		private readonly session: IObservable<IActiveSession | undefined>,
		@IActionWidgetService private readonly actionWidgetService: IActionWidgetService,
		@ICommandService private readonly commandService: ICommandService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IChatService private readonly chatService: IChatService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(modePickerModel=${modePickerModel},session=${session},actionWidgetService=${actionWidgetService},commandService=${commandService},telemetryService=${telemetryService},chatService=${chatService})`);

		this._modePickerModel = modePickerModel;
		this._register(this._modePickerModel.onDidChange(() => {
			consoleObservableLogger.debug(`constructor(modePickerModel=${modePickerModel},session=${session},actionWidgetService=${actionWidgetService},commandService=${commandService},telemetryService=${telemetryService},chatService=${chatService}): this._modePickerModel → ${this._modePickerModel}`);
			if (this._triggerElement) {
				this._updateTriggerLabel();
				consoleObservableLogger.debug(`<<< Exiting constructor(modePickerModel=${modePickerModel},session=${session},actionWidgetService=${actionWidgetService},commandService=${commandService},telemetryService=${telemetryService},chatService=${chatService})`);
			}
		}));
	}

	/**
	 * Resets the selected mode back to the default Agent mode.
	 */
	reset(): void {
		this._modePickerModel.reset();
		this._updateTriggerLabel();
	}

	/**
	 * Renders the mode picker trigger button into the given container.
	 */
	render(container: HTMLElement): HTMLElement {
		this._renderDisposables.clear();

		const slot = dom.append(container, dom.$('.sessions-chat-picker-slot'));
		consoleObservableLogger.debug(`render(container=${container}): slot → ${slot}`);
		this._renderDisposables.add({ dispose: () => slot.remove() });

		const trigger = dom.append(slot, dom.$('a.action-label'));
		consoleObservableLogger.debug(`render(container=${container}): trigger → ${trigger}`);
		trigger.tabIndex = 0;
		trigger.role = 'button';
		consoleObservableLogger.debug(`render(container=${container}): trigger.tabIndex → ${trigger.tabIndex}`);
		consoleObservableLogger.debug(`render(container=${container}): trigger.role → ${trigger.role}`);
		this._triggerElement = trigger;

		this._updateTriggerLabel();
		consoleObservableLogger.debug(`render(container=${container}): this._triggerElement → ${this._triggerElement}`);

		this._renderDisposables.add(Gesture.addTarget(trigger));
		for (const eventType of [dom.EventType.CLICK, TouchEventType.Tap]) {
			consoleObservableLogger.debug(`>>> Entering render(container=${container})`);
			this._renderDisposables.add(dom.addDisposableListener(trigger, eventType, (e) => {
				dom.EventHelper.stop(e, true);
				this._showPicker();
			consoleObservableLogger.debug(`<<< Exiting render(container=${container})`);
			}));
		}

		this._renderDisposables.add(dom.addDisposableListener(trigger, dom.EventType.KEY_DOWN, (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				dom.EventHelper.stop(e, true);
				this._showPicker();
			}
		}));

		return slot;
	}

	private _showPicker(): void {
		if (!this._triggerElement || this.actionWidgetService.isVisible) {
			consoleObservableLogger.debug('>>> Entering _showPicker()');
			consoleObservableLogger.debug('<<< Exiting _showPicker()');
			return;
		}

		const modes = this._modePickerModel.getAvailableModes();
		consoleObservableLogger.debug(`_showPicker(): modes → ${modes}`);

		const items = this._buildItems(modes);
		consoleObservableLogger.debug(`_showPicker(): items → ${items}`);

		const triggerElement = this._triggerElement;
		const delegate: IActionListDelegate<ModePickerItem> = {
			onSelect: (item) => {
				this.actionWidgetService.hide();
				if (item.kind === 'mode') {
					const activeChat = this.session.get()?.activeChat.get();
					consoleObservableLogger.debug(`_showPicker(): activeChat → ${activeChat}`);
					const previousModeId = activeChat?.mode.get()?.id;
					consoleObservableLogger.debug(`_showPicker(): previousModeId → ${previousModeId}`);
					const previousMode = modes.find(mode => mode.id === previousModeId) ?? ChatMode.Agent;
					reportNewChatPickerClosed(this.telemetryService, {
						id: 'NewChatModePicker',
						optionIdBefore: previousMode.id,
						optionIdAfter: item.mode.id,
						optionLabelBefore: previousMode.label.get(),
						optionLabelAfter: item.mode.label.get(),
						isPII: true,
					});
					const requestCount = activeChat ? this.chatService.getSession(activeChat.resource)?.getRequests().length ?? 0 : 0;
					consoleObservableLogger.debug(`_showPicker(): previousMode → ${previousMode}`);
					consoleObservableLogger.debug(`_showPicker(): requestCount → ${requestCount}`);
					reportChatModeChange(this.telemetryService, previousMode, item.mode, requestCount);
					this._selectMode(item.mode);
				} else {
					this.commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Agents);
				}
			},
			onHide: () => { triggerElement.focus(); },
		};

		this.actionWidgetService.show<ModePickerItem>(
			'localModePicker',
			false,
			items,
			delegate,
			this._triggerElement,
			undefined,
			[],
			{
				getAriaLabel: (item) => item.label ?? '',
				getWidgetAriaLabel: () => localize('modePicker.ariaLabel', "Mode Picker"),
			},
		);
	}

	private _buildItems(modes: IChatMode[]): IActionListItem<ModePickerItem>[] {
		const items: IActionListItem<ModePickerItem>[] = [];

		const selectedModeId = this._modePickerModel.selectedMode.id;

		// Default Agent mode
		const agentMode = modes[0];
		items.push({
			kind: ActionListItemKind.Action,
			label: agentMode.label.get(),
			group: { title: '', icon: selectedModeId === agentMode.id ? Codicon.check : Codicon.blank },
			item: { kind: 'mode', mode: agentMode },
		});

		// Custom modes (with separator if any exist)
		const customModes = modes.slice(1);
		consoleObservableLogger.debug(`_buildItems(modes=${modes}): customModes → ${customModes}`);
		if (customModes.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _buildItems(modes=${modes})`);
			items.push({ kind: ActionListItemKind.Separator, label: '' });
			for (const mode of customModes) {
				items.push({
					kind: ActionListItemKind.Action,
					label: mode.label.get(),
					group: { title: '', icon: selectedModeId === mode.id ? Codicon.check : Codicon.blank },
					item: { kind: 'mode', mode },
				});
			consoleObservableLogger.debug(`<<< Exiting _buildItems(modes=${modes})`);
			}
		}

		// Configure Custom Agents action
		items.push({ kind: ActionListItemKind.Separator, label: '' });
		items.push({
			kind: ActionListItemKind.Action,
			label: localize('configureCustomAgents', "Configure Custom Agents..."),
			group: { title: '', icon: Codicon.blank },
			item: { kind: 'configure' },
		});

		return items;
	}

	private _selectMode(mode: IChatMode): void {
		consoleObservableLogger.debug(`>>> Entering _selectMode(mode=${mode})`);
		this._modePickerModel.setSelectedMode(mode);
		this._updateTriggerLabel();
		this._onDidSelect.fire(mode);
		consoleObservableLogger.debug(`<<< Exiting _selectMode(mode=${mode})`);
	}

	private _updateTriggerLabel(): void {
		if (!this._triggerElement) {
			consoleObservableLogger.debug('>>> Entering _updateTriggerLabel()');
			consoleObservableLogger.debug('<<< Exiting _updateTriggerLabel()');
			return;
		}

		dom.clearNode(this._triggerElement);

		const selectedMode = this._modePickerModel.selectedMode;
		const icon = selectedMode.icon.get();
		consoleObservableLogger.debug(`_updateTriggerLabel(): icon → ${icon}`);
		if (icon) {
			dom.append(this._triggerElement, renderIcon(icon));
		}

		const labelSpan = dom.append(this._triggerElement, dom.$('span.sessions-chat-dropdown-label'));
		consoleObservableLogger.debug(`_updateTriggerLabel(): labelSpan → ${labelSpan}`);
		labelSpan.textContent = selectedMode.label.get();

		this._triggerElement.ariaLabel = localize('modePicker.triggerAriaLabel', "Pick Mode, {0}", selectedMode.label.get());
	}
}
