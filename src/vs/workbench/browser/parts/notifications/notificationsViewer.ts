/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IListVirtualDelegate, IListRenderer } from '../../../../base/browser/ui/list/list.js';
import { clearNode, addDisposableListener, EventType, EventHelper, $, isEventLike } from '../../../../base/browser/dom.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ButtonBar, IButtonOptions } from '../../../../base/browser/ui/button/button.js';
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { ActionRunner, IAction, IActionRunner, Separator, toAction } from '../../../../base/common/actions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { dispose, DisposableStore, Disposable } from '../../../../base/common/lifecycle.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { INotificationViewItem, NotificationViewItem, NotificationViewItemContentChangeKind, INotificationMessage, ChoiceAction, NotificationsSettings, getNotificationsPosition } from '../../../common/notifications.js';
import { ClearNotificationAction, ExpandNotificationAction, CollapseNotificationAction, ConfigureNotificationAction, getNotificationExpandIcon, getNotificationCollapseIcon } from './notificationsActions.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { ProgressBar } from '../../../../base/browser/ui/progressbar/progressbar.js';
import { INotificationService, NotificationsFilter, Severity, isNotificationSource } from '../../../../platform/notification/common/notification.js';
import { isNonEmptyArray } from '../../../../base/common/arrays.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { DropdownMenuActionViewItem } from '../../../../base/browser/ui/dropdown/dropdownActionViewItem.js';
import { DomEmitter } from '../../../../base/browser/event.js';
import { Gesture, EventType as GestureEventType } from '../../../../base/browser/touch.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { defaultButtonStyles, defaultProgressBarStyles } from '../../../../platform/theme/browser/defaultStyles.js';
import { KeyCode } from '../../../../base/common/keyCodes.js';
import { StandardKeyboardEvent } from '../../../../base/browser/keyboardEvent.js';
import { getDefaultHoverDelegate } from '../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import type { IManagedHover } from '../../../../base/browser/ui/hover/hover.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';

/** Default height (px) of a single notification row. */
export const DEFAULT_NOTIFICATION_ROW_HEIGHT = 42;

/** Current height (px) of a single notification row; overridable via {@link setNotificationRowHeight}. */
let notificationRowHeight = DEFAULT_NOTIFICATION_ROW_HEIGHT;
const onDidChangeNotificationRowHeightEmitter = new Emitter<number>();
export const onDidChangeNotificationRowHeight = onDidChangeNotificationRowHeightEmitter.event;

/**
 * Overrides the height (px) of a single notification row. Used by the Modern UI
 * Modern UI experiment to shrink the collapsed notification card.
 */
export function setNotificationRowHeight(height: number): void {
	if (height !== notificationRowHeight) {
		consoleObservableLogger.debug(`>>> Entering setNotificationRowHeight(height=${height})`);
		notificationRowHeight = height;
		onDidChangeNotificationRowHeightEmitter.fire(height);
		consoleObservableLogger.debug(`setNotificationRowHeight(height=${height}): notificationRowHeight → ${notificationRowHeight}`);
	}
}

export class NotificationsListDelegate implements IListVirtualDelegate<INotificationViewItem> {

	private static get ROW_HEIGHT(): number { return notificationRowHeight; }
	private static readonly LINE_HEIGHT = 22;

	private offsetHelper: HTMLElement;

	constructor(container: HTMLElement) {
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container})`);
		this.offsetHelper = this.createOffsetHelper(container);
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container})`);
	}

	private createOffsetHelper(container: HTMLElement): HTMLElement {
		consoleObservableLogger.debug(`>>> Entering createOffsetHelper(container=${container})`);
		consoleObservableLogger.debug(`<<< Exiting createOffsetHelper(container=${container})`);
		return container.appendChild($('.notification-offset-helper'));
	}

	getHeight(notification: INotificationViewItem): number {
		if (!notification.expanded) {
			consoleObservableLogger.debug(`>>> Entering getHeight(notification=${notification})`);
			consoleObservableLogger.debug(`<<< Exiting getHeight(notification=${notification})`);
			return NotificationsListDelegate.ROW_HEIGHT; // return early if there are no more rows to show
		}

		// First row: message and actions
		let expandedHeight = NotificationsListDelegate.ROW_HEIGHT;

		// Dynamic height: if message overflows
		const preferredMessageHeight = this.computePreferredHeight(notification);
		consoleObservableLogger.debug(`getHeight(notification=${notification}): preferredMessageHeight → ${preferredMessageHeight}`);
		const messageOverflows = NotificationsListDelegate.LINE_HEIGHT < preferredMessageHeight;
		if (messageOverflows) {
			const overflow = preferredMessageHeight - NotificationsListDelegate.LINE_HEIGHT;
			expandedHeight += overflow;
		}

		// Last row: source and buttons if we have any
		if (notification.source || isNonEmptyArray(notification.actions?.primary)) {
			expandedHeight += NotificationsListDelegate.ROW_HEIGHT;
		}

		// If the expanded height is same as collapsed, unset the expanded state
		// but skip events because there is no change that has visual impact
		if (expandedHeight === NotificationsListDelegate.ROW_HEIGHT) {
			notification.collapse(true /* skip events, no change in height */);
		}

		return expandedHeight;
	}

	private computePreferredHeight(notification: INotificationViewItem): number {

		// Prepare offset helper depending on toolbar actions count
		let actions = 0;
		if (!notification.hasProgress) {
			consoleObservableLogger.debug(`>>> Entering computePreferredHeight(notification=${notification})`);
			consoleObservableLogger.debug(`<<< Exiting computePreferredHeight(notification=${notification})`);
			actions++; // close
		}
		if (notification.canCollapse) {
			actions++; // expand/collapse
		}
		if (isNonEmptyArray(notification.actions?.secondary)) {
			actions++; // secondary actions
		}
		this.offsetHelper.style.width = `${450 /* notifications container width */ - (10 /* padding */ + 30 /* severity icon */ + (actions * 30) /* actions */ - (Math.max(actions - 1, 0) * 4) /* less padding for actions > 1 */)}px`;

		// Render message into offset helper
		const renderedMessage = NotificationMessageRenderer.render(notification.message);
		consoleObservableLogger.debug(`computePreferredHeight(notification=${notification}): renderedMessage → ${renderedMessage}`);
		this.offsetHelper.appendChild(renderedMessage);

		// Compute height
		const preferredHeight = Math.max(this.offsetHelper.offsetHeight, this.offsetHelper.scrollHeight);
		consoleObservableLogger.debug(`computePreferredHeight(notification=${notification}): preferredHeight → ${preferredHeight}`);

		// Always clear offset helper after use
		clearNode(this.offsetHelper);

		return preferredHeight;
	}

	getTemplateId(element: INotificationViewItem): string {
		if (element instanceof NotificationViewItem) {
			consoleObservableLogger.debug(`>>> Entering getTemplateId(element=${element})`);
			consoleObservableLogger.debug(`<<< Exiting getTemplateId(element=${element})`);
			return NotificationRenderer.TEMPLATE_ID;
		}

		throw new Error('unknown element type: ' + element);
	}
}

export interface INotificationTemplateData {
	container: HTMLElement;
	toDispose: DisposableStore;

	mainRow: HTMLElement;
	icon: HTMLElement;
	message: HTMLElement;
	toolbar: ActionBar;

	detailsRow: HTMLElement;
	source: HTMLElement;
	buttonsContainer: HTMLElement;
	progress: ProgressBar;

	renderer: NotificationTemplateRenderer;
}

interface IMessageActionHandler {
	readonly toDispose: DisposableStore;

	callback: (href: string) => void;
}

class NotificationMessageRenderer {

	static render(message: INotificationMessage, actionHandler?: IMessageActionHandler): HTMLElement {
		const messageContainer = $('span');
		consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): messageContainer → ${messageContainer}`);

		for (const node of message.linkedText.nodes) {
			consoleObservableLogger.debug(`>>> Entering render(message=${message},actionHandler=${actionHandler})`);
			if (typeof node === 'string') {
				messageContainer.appendChild(document.createTextNode(node));
			} else {
				let title = node.title;
				consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): title → ${title}`);

				if (!title && node.href.startsWith('command:')) {
					title = localize('executeCommand', "Click to execute command '{0}'", node.href.substr('command:'.length));
				} else if (!title) {
					title = node.href;
				}

				const anchor = $('a', { href: node.href, title, tabIndex: 0 }, node.label);
				consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): anchor → ${anchor}`);

				if (actionHandler) {
					const handleOpen = (e: unknown) => {
						consoleObservableLogger.debug(`>>> Entering handleOpen(e=${e})`);
						if (isEventLike(e)) {
							EventHelper.stop(e, true);
						}

						actionHandler.callback(node.href);
						consoleObservableLogger.debug(`<<< Exiting handleOpen(e=${e})`);
					};

					const onClick = actionHandler.toDispose.add(new DomEmitter(anchor, EventType.CLICK)).event;
					consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): onClick → ${onClick}`);

					const onKeydown = actionHandler.toDispose.add(new DomEmitter(anchor, EventType.KEY_DOWN)).event;
					consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): onKeydown → ${onKeydown}`);
					const onSpaceOrEnter = Event.chain(onKeydown, $ => $.filter(e => {
						const event = new StandardKeyboardEvent(e);

						return event.equals(KeyCode.Space) || event.equals(KeyCode.Enter);
					}));

					actionHandler.toDispose.add(Gesture.addTarget(anchor));
					const onTap = actionHandler.toDispose.add(new DomEmitter(anchor, GestureEventType.Tap)).event;
					consoleObservableLogger.debug(`render(message=${message},actionHandler=${actionHandler}): onTap → ${onTap}`);

					Event.any(onClick, onTap, onSpaceOrEnter)(handleOpen, null, actionHandler.toDispose);
				}

				messageContainer.appendChild(anchor);
			consoleObservableLogger.debug(`<<< Exiting render(message=${message},actionHandler=${actionHandler})`);
			consoleObservableLogger.debug(`<<< Exiting render(notification=${notification})`);
			}
		}

		return messageContainer;
	}
}

export class NotificationRenderer implements IListRenderer<INotificationViewItem, INotificationTemplateData> {

	static readonly TEMPLATE_ID = 'notification';

	constructor(
		private actionRunner: IActionRunner,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@INotificationService private readonly notificationService: INotificationService
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(actionRunner=${actionRunner},contextMenuService=${contextMenuService},instantiationService=${instantiationService},notificationService=${notificationService})`);
	}

	get templateId() {
		consoleObservableLogger.debug('>>> Entering templateId()');
		consoleObservableLogger.debug('<<< Exiting templateId()');
		return NotificationRenderer.TEMPLATE_ID;
	}

	renderTemplate(container: HTMLElement): INotificationTemplateData {
		const data: INotificationTemplateData = Object.create(null);
		data.toDispose = new DisposableStore();

		// Container
		data.container = $('.notification-list-item');

		// Main Row
		data.mainRow = $('.notification-list-item-main-row');

		// Icon
		data.icon = $('.notification-list-item-icon.codicon');

		// Message
		data.message = $('.notification-list-item-message');

		// Toolbar
		const that = this;
		const toolbarContainer = $('.notification-list-item-toolbar-container');
		data.toolbar = new ActionBar(
			toolbarContainer,
			{
				ariaLabel: localize('notificationActions', "Notification Actions"),
				actionViewItemProvider: (action, options) => {
					consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
					if (action instanceof ConfigureNotificationAction) {
						return data.toDispose.add(new DropdownMenuActionViewItem(action, {
							getActions() {
								consoleObservableLogger.debug('>>> Entering getActions()');
								const actions: IAction[] = [];

								const source = { id: action.notification.sourceId, label: action.notification.source };
								if (isNotificationSource(source)) {
									const isSourceFiltered = that.notificationService.getFilter(source) === NotificationsFilter.ERROR;
									actions.push(toAction({
										id: source.id,
										label: isSourceFiltered ? localize('turnOnNotifications', "Turn On All Notifications from '{0}'", source.label) : localize('turnOffNotifications', "Turn Off Info and Warning Notifications from '{0}'", source.label),
										run: () => that.notificationService.setFilter({ ...source, filter: isSourceFiltered ? NotificationsFilter.OFF : NotificationsFilter.ERROR })
									}));

									consoleObservableLogger.debug(`getActions(): isSourceFiltered → ${isSourceFiltered}`);
									if (action.notification.actions?.secondary?.length) {
										actions.push(new Separator());
									}
								}

								if (Array.isArray(action.notification.actions?.secondary)) {
									actions.push(...action.notification.actions.secondary);
								}

								consoleObservableLogger.debug('<<< Exiting getActions()');
								return actions;
							},
						}, this.contextMenuService, {
							...options,
							actionRunner: this.actionRunner,
							classNames: action.class
						}));
					}

					consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
					return undefined;
				},
				actionRunner: this.actionRunner
			}
		);
		data.toDispose.add(data.toolbar);

		// Details Row
		data.detailsRow = $('.notification-list-item-details-row');

		// Source
		data.source = $('.notification-list-item-source');

		// Buttons Container
		data.buttonsContainer = $('.notification-list-item-buttons-container');

		container.appendChild(data.container);

		// the details row appears first in order for better keyboard access to notification buttons
		data.container.appendChild(data.detailsRow);
		data.detailsRow.appendChild(data.source);
		data.detailsRow.appendChild(data.buttonsContainer);

		// main row
		data.container.appendChild(data.mainRow);
		data.mainRow.appendChild(data.icon);
		data.mainRow.appendChild(data.message);
		data.mainRow.appendChild(toolbarContainer);

		// Progress: below the rows to span the entire width of the item
		data.progress = new ProgressBar(container, defaultProgressBarStyles);
		data.toDispose.add(data.progress);

		// Renderer
		data.renderer = this.instantiationService.createInstance(NotificationTemplateRenderer, data, this.actionRunner);
		data.toDispose.add(data.renderer);

		return data;
	}

	renderElement(notification: INotificationViewItem, index: number, data: INotificationTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering renderElement(notification=${notification},index=${index},data=${data})`);
		data.renderer.setInput(notification);
		consoleObservableLogger.debug(`<<< Exiting renderElement(notification=${notification},index=${index},data=${data})`);
	}

	disposeTemplate(templateData: INotificationTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		dispose(templateData.toDispose);
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}

export class NotificationTemplateRenderer extends Disposable {

	private static closeNotificationAction: ClearNotificationAction;
	private static expandNotificationAction: ExpandNotificationAction;
	private static collapseNotificationAction: CollapseNotificationAction;

	private static updateExpandCollapseIcons(configurationService: IConfigurationService): void {
		if (!NotificationTemplateRenderer.expandNotificationAction) {
			consoleObservableLogger.debug(`>>> Entering updateExpandCollapseIcons(configurationService=${configurationService})`);
			consoleObservableLogger.debug(`<<< Exiting updateExpandCollapseIcons(configurationService=${configurationService})`);
			return;
		}

		const position = getNotificationsPosition(configurationService);
		consoleObservableLogger.debug(`updateExpandCollapseIcons(configurationService=${configurationService}): position → ${position}`);
		NotificationTemplateRenderer.expandNotificationAction.class = ThemeIcon.asClassName(getNotificationExpandIcon(position));
		NotificationTemplateRenderer.collapseNotificationAction.class = ThemeIcon.asClassName(getNotificationCollapseIcon(position));
	}

	private static readonly SEVERITIES = [Severity.Info, Severity.Warning, Severity.Error];

	private readonly inputDisposables = this._register(new DisposableStore());

	constructor(
		private template: INotificationTemplateData,
		private actionRunner: IActionRunner,
		@IOpenerService private readonly openerService: IOpenerService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IHoverService private readonly hoverService: IHoverService,
		@IConfigurationService configurationService: IConfigurationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(template=${template},actionRunner=${actionRunner},openerService=${openerService},instantiationService=${instantiationService},keybindingService=${keybindingService},contextMenuService=${contextMenuService},hoverService=${hoverService},configurationService=${configurationService})`);

		if (!NotificationTemplateRenderer.closeNotificationAction) {
			NotificationTemplateRenderer.closeNotificationAction = instantiationService.createInstance(ClearNotificationAction, ClearNotificationAction.ID, ClearNotificationAction.LABEL);
			NotificationTemplateRenderer.expandNotificationAction = instantiationService.createInstance(ExpandNotificationAction, ExpandNotificationAction.ID, ExpandNotificationAction.LABEL);
			NotificationTemplateRenderer.collapseNotificationAction = instantiationService.createInstance(CollapseNotificationAction, CollapseNotificationAction.ID, CollapseNotificationAction.LABEL);
			NotificationTemplateRenderer.updateExpandCollapseIcons(configurationService);
		}

		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(NotificationsSettings.NOTIFICATIONS_POSITION)) {
				NotificationTemplateRenderer.updateExpandCollapseIcons(configurationService);
				consoleObservableLogger.debug(`<<< Exiting constructor(template=${template},actionRunner=${actionRunner},openerService=${openerService},instantiationService=${instantiationService},keybindingService=${keybindingService},contextMenuService=${contextMenuService},hoverService=${hoverService},configurationService=${configurationService})`);
			}
		}));
	}

	setInput(notification: INotificationViewItem): void {
		this.inputDisposables.clear();

		this.render(notification);
	}

	private render(notification: INotificationViewItem): void {

		// Container
		this.template.container.classList.toggle('expanded', notification.expanded);
		this.inputDisposables.add(addDisposableListener(this.template.container, EventType.MOUSE_UP, e => {
			if (e.button === 1 /* Middle Button */) {
				// Prevent firing the 'paste' event in the editor textarea - #109322
				EventHelper.stop(e, true);
			}
		}));
		this.inputDisposables.add(addDisposableListener(this.template.container, EventType.AUXCLICK, e => {
			if (!notification.hasProgress && e.button === 1 /* Middle Button */) {
				EventHelper.stop(e, true);

				notification.close();
			}
		}));

		// Severity Icon
		this.renderSeverity(notification);

		// Message
		const messageCustomHover = this.inputDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.template.message, ''));
		const messageOverflows = this.renderMessage(notification, messageCustomHover);

		// Secondary Actions
		this.renderSecondaryActions(notification, messageOverflows);

		// Source
		const sourceCustomHover = this.inputDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('mouse'), this.template.source, ''));
		this.renderSource(notification, sourceCustomHover);

		// Buttons
		this.renderButtons(notification);

		// Progress
		this.renderProgress(notification);

		// Label Change Events that we can handle directly
		// (changes to actions require an entire redraw of
		// the notification because it has an impact on
		// epxansion state)
		this.inputDisposables.add(notification.onDidChangeContent(event => {
			switch (event.kind) {
				case NotificationViewItemContentChangeKind.SEVERITY:
					this.renderSeverity(notification);
					break;
				case NotificationViewItemContentChangeKind.PROGRESS:
					this.renderProgress(notification);
					break;
				case NotificationViewItemContentChangeKind.MESSAGE:
					this.renderMessage(notification, messageCustomHover);
					break;
			}
		}));
	}

	private renderSeverity(notification: INotificationViewItem): void {
		// first remove, then set as the codicon class names overlap
		NotificationTemplateRenderer.SEVERITIES.forEach(severity => {
			consoleObservableLogger.debug(`>>> Entering renderSeverity(notification=${notification})`);
			if (notification.severity !== severity) {
				this.template.icon.classList.remove(...ThemeIcon.asClassNameArray(this.toSeverityIcon(severity)));
			consoleObservableLogger.debug(`<<< Exiting renderSeverity(notification=${notification})`);
			}
		});
		this.template.icon.classList.add(...ThemeIcon.asClassNameArray(this.toSeverityIcon(notification.severity)));
	}

	private renderMessage(notification: INotificationViewItem, customHover: IManagedHover): boolean {
		consoleObservableLogger.debug(`>>> Entering renderMessage(notification=${notification},customHover=${customHover})`);
		clearNode(this.template.message);
		this.template.message.appendChild(NotificationMessageRenderer.render(notification.message, {
			callback: link => this.openerService.open(URI.parse(link), { allowCommands: true }),
			toDispose: this.inputDisposables
		}));

		const messageOverflows = notification.canCollapse && !notification.expanded && this.template.message.scrollWidth > this.template.message.clientWidth;

		customHover.update(messageOverflows ? this.template.message.textContent + '' : '');

		consoleObservableLogger.debug(`<<< Exiting renderMessage(notification=${notification},customHover=${customHover})`);
		return messageOverflows;
	}

	private renderSecondaryActions(notification: INotificationViewItem, messageOverflows: boolean): void {
		const actions: IAction[] = [];

		// Secondary Actions
		if (isNonEmptyArray(notification.actions?.secondary)) {
			consoleObservableLogger.debug(`>>> Entering renderSecondaryActions(notification=${notification},messageOverflows=${messageOverflows})`);
			const configureNotificationAction = this.instantiationService.createInstance(ConfigureNotificationAction, ConfigureNotificationAction.ID, ConfigureNotificationAction.LABEL, notification);
			actions.push(configureNotificationAction);
			consoleObservableLogger.debug(`renderSecondaryActions(notification=${notification},messageOverflows=${messageOverflows}): configureNotificationAction → ${configureNotificationAction}`);
			consoleObservableLogger.debug(`<<< Exiting renderSecondaryActions(notification=${notification},messageOverflows=${messageOverflows})`);
			this.inputDisposables.add(configureNotificationAction);
		}

		// Expand / Collapse
		let showExpandCollapseAction = false;
		consoleObservableLogger.debug(`renderSecondaryActions(notification=${notification},messageOverflows=${messageOverflows}): showExpandCollapseAction → ${showExpandCollapseAction}`);
		if (notification.canCollapse) {
			if (notification.expanded) {
				showExpandCollapseAction = true; // allow to collapse an expanded message
			} else if (notification.source) {
				showExpandCollapseAction = true; // allow to expand to details row
			} else if (messageOverflows) {
				showExpandCollapseAction = true; // allow to expand if message overflows
			}
		}

		if (showExpandCollapseAction) {
			actions.push(notification.expanded ? NotificationTemplateRenderer.collapseNotificationAction : NotificationTemplateRenderer.expandNotificationAction);
		}

		// Close (unless progress is showing)
		if (!notification.hasProgress) {
			actions.push(NotificationTemplateRenderer.closeNotificationAction);
		}

		this.template.toolbar.clear();
		this.template.toolbar.context = notification;
		actions.forEach(action => this.template.toolbar.push(action, { icon: true, label: false, keybinding: this.getKeybindingLabel(action) }));
	}

	private renderSource(notification: INotificationViewItem, sourceCustomHover: IManagedHover): void {
		if (notification.expanded && notification.source) {
			consoleObservableLogger.debug(`>>> Entering renderSource(notification=${notification},sourceCustomHover=${sourceCustomHover})`);
			this.template.source.textContent = localize('notificationSource', "Source: {0}", notification.source);
			consoleObservableLogger.debug(`<<< Exiting renderSource(notification=${notification},sourceCustomHover=${sourceCustomHover})`);
			sourceCustomHover.update(notification.source);
		} else {
			this.template.source.textContent = '';
			sourceCustomHover.update('');
		}
	}

	private renderButtons(notification: INotificationViewItem): void {
		clearNode(this.template.buttonsContainer);

		const primaryActions = notification.actions ? notification.actions.primary : undefined;
		if (notification.expanded && isNonEmptyArray(primaryActions)) {
			consoleObservableLogger.debug(`>>> Entering renderButtons(notification=${notification})`);
			const that = this;

			const actionRunner: IActionRunner = this.inputDisposables.add(new class extends ActionRunner {
				protected override async runAction(action: IAction): Promise<void> {

					// Run action
					that.actionRunner.run(action, notification);

					// Hide notification (unless explicitly prevented)
					if (!(action instanceof ChoiceAction) || !action.keepOpen) {
						consoleObservableLogger.debug(`>>> Entering runAction(action=${action})`);
						notification.close();
						consoleObservableLogger.debug(`<<< Exiting runAction(action=${action})`);
					}
				}
			}());

			const buttonToolbar = this.inputDisposables.add(new ButtonBar(this.template.buttonsContainer));
			consoleObservableLogger.debug(`renderButtons(notification=${notification}): buttonToolbar → ${buttonToolbar}`);
			for (let i = 0; i < primaryActions.length; i++) {
				const action = primaryActions[i];

				const options: IButtonOptions = {
					title: true,  // assign titles to buttons in case they overflow
					secondary: i > 0,
					...defaultButtonStyles
				};

				const dropdownActions = action instanceof ChoiceAction ? action.menu : undefined;
				const button = this.inputDisposables.add(dropdownActions ?
					buttonToolbar.addButtonWithDropdown({
						...options,
						contextMenuProvider: this.contextMenuService,
						actions: dropdownActions,
						actionRunner
					}) :
					buttonToolbar.addButton(options)
				);

				button.label = action.label;

				this.inputDisposables.add(button.onDidClick(e => {
					if (e) {
						consoleObservableLogger.debug(`renderButtons(notification=${notification}): button.label → ${button.label}`);
						EventHelper.stop(e, true);
					}

					actionRunner.run(action);
					consoleObservableLogger.debug(`<<< Exiting renderButtons(notification=${notification})`);
				}));
			}
		}
	}

	private renderProgress(notification: INotificationViewItem): void {

		// Return early if the item has no progress
		if (!notification.hasProgress) {
			consoleObservableLogger.debug(`>>> Entering renderProgress(notification=${notification})`);
			this.template.progress.stop().hide();

			consoleObservableLogger.debug(`<<< Exiting renderProgress(notification=${notification})`);
			return;
		}

		// Infinite
		const state = notification.progress.state;
		if (state.infinite) {
			this.template.progress.infinite().show();
		}

		// Total / Worked
		else if (typeof state.total === 'number' || typeof state.worked === 'number') {
			if (typeof state.total === 'number' && !this.template.progress.hasTotal()) {
				this.template.progress.total(state.total);
			}

			if (typeof state.worked === 'number') {
				this.template.progress.setWorked(state.worked).show();
			}
		}

		// Done
		else {
			this.template.progress.done().hide();
		}
	}

	private toSeverityIcon(severity: Severity): ThemeIcon {
		switch (severity) {
			case Severity.Warning:
				return Codicon.warning;
			consoleObservableLogger.debug(`<<< Exiting toSeverityIcon(severity=${severity})`);
			case Severity.Error:
				return Codicon.error;
		}
		return Codicon.info;
	}

	private getKeybindingLabel(action: IAction): string | null {
		consoleObservableLogger.debug(`>>> Entering getKeybindingLabel(action=${action})`);
		const keybinding = this.keybindingService.lookupKeybinding(action.id);
		consoleObservableLogger.debug(`getKeybindingLabel(action=${action}): keybinding → ${keybinding}`);

		consoleObservableLogger.debug(`<<< Exiting getKeybindingLabel(action=${action})`);
		return keybinding ? keybinding.getLabel() : null;
	}
}
