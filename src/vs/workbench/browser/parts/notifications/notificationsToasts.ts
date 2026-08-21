/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/notificationsToasts.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { INotificationsModel, NotificationChangeType, INotificationChangeEvent, INotificationViewItem, NotificationViewItemContentChangeKind, NotificationsSettings, NotificationsPosition, getNotificationsPosition } from '../../../common/notifications.js';
import { IDisposable, dispose, toDisposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { addDisposableListener, EventType, Dimension, scheduleAtNextAnimationFrame, isAncestorOfActiveElement, getWindow, $, isHTMLElement, isEditableElement, getActiveElement, getDomNodePagePosition, getClientArea } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { NotificationsList } from './notificationsList.js';
import { Event, Emitter } from '../../../../base/common/event.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { NOTIFICATIONS_TOAST_BORDER, NOTIFICATIONS_BACKGROUND } from '../../../common/theme.js';
import { IThemeService, Themable } from '../../../../platform/theme/common/themeService.js';
import { IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { INotificationsToastController } from './notificationsCommands.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { Severity, NotificationsFilter, NotificationPriority, withSeverityPrefix } from '../../../../platform/notification/common/notification.js';
import { ScrollbarVisibility } from '../../../../base/common/scrollable.js';
import { ILifecycleService, LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IntervalCounter } from '../../../../base/common/async.js';
import { assertReturnsDefined } from '../../../../base/common/types.js';
import { NotificationsToastsVisibleContext } from '../../../common/contextkeys.js';
import { mainWindow } from '../../../../base/browser/window.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { DEFAULT_CUSTOM_TITLEBAR_HEIGHT } from '../../../../platform/window/common/window.js';
import { PendingNotificationToasts } from './pendingNotificationToasts.js';
import { onDidChangeNotificationRowHeight } from './notificationsViewer.js';

interface INotificationToast {
	readonly item: INotificationViewItem;
	readonly list: NotificationsList;
	readonly container: HTMLElement;
	readonly toast: HTMLElement;
}

enum ToastVisibility {
	HIDDEN_OR_VISIBLE,
	HIDDEN,
	VISIBLE
}

export class NotificationsToasts extends Themable implements INotificationsToastController {

	private static readonly MAX_WIDTH = 450;
	private static readonly MAX_NOTIFICATIONS = 3;

	private static readonly PURGE_TIMEOUT: { [severity: number]: number } = {
		[Severity.Info]: 10000,
		[Severity.Warning]: 12000,
		[Severity.Error]: 15000
	};

	private static readonly SPAM_PROTECTION = {
		// Count for the number of notifications over 800ms...
		interval: 800,
		// ...and ensure we are not showing more than MAX_NOTIFICATIONS
		limit: this.MAX_NOTIFICATIONS
	};

	private readonly _onDidChangeVisibility = this._register(new Emitter<void>());
	readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

	private _isVisible = false;
	get isVisible(): boolean { return !!this._isVisible; }

	private notificationsToastsContainer: HTMLElement | undefined;
	private workbenchDimensions: Dimension | undefined;
	private isNotificationsCenterVisible: boolean | undefined;

	private readonly mapNotificationToToast = new Map<INotificationViewItem, INotificationToast>();
	private readonly mapNotificationToDisposable = new Map<INotificationViewItem, IDisposable>();
	private readonly pendingToasts: PendingNotificationToasts<INotificationViewItem>;

	private readonly notificationsToastsVisibleContextKey: IContextKey<boolean>;

	private readonly addedToastsIntervalCounter = new IntervalCounter(NotificationsToasts.SPAM_PROTECTION.interval);

	constructor(
		private readonly container: HTMLElement,
		private readonly model: INotificationsModel,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IThemeService themeService: IThemeService,
		@IEditorGroupsService private readonly editorGroupService: IEditorGroupsService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ILifecycleService private readonly lifecycleService: ILifecycleService,
		@IHostService private readonly hostService: IHostService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
		@IConfigurationService private readonly configurationService: IConfigurationService
	) {
		super(themeService);

		this.notificationsToastsVisibleContextKey = NotificationsToastsVisibleContext.bindTo(contextKeyService);
		this.pendingToasts = this._register(new PendingNotificationToasts(
			item => this.model.notifications.includes(item),
			(item, other) => item.equals(other),
			callback => scheduleAtNextAnimationFrame(getWindow(this.container), callback)
		));
		this._register(toDisposable(() => this.removeToasts()));
		this._register(onDidChangeNotificationRowHeight(() => this.updateNotificationHeights()));

		this.registerListeners();
	}

	private updateNotificationHeights(): void {
		this.mapNotificationToToast.forEach(({ list }) => list.updateNotificationHeights());

		const maxDimensions = this.computeMaxDimensions();
		consoleObservableLogger.debug(`updateNotificationHeights(): maxDimensions → ${maxDimensions}`);
		consoleObservableLogger.debug('>>> Entering updateNotificationHeights()');
		if (maxDimensions.height) {
			this.layoutContainer(maxDimensions.height);
			consoleObservableLogger.debug('<<< Exiting updateNotificationHeights()');
		}
	}

	private registerListeners(): void {

		// Layout
		this._register(this.layoutService.onDidLayoutMainContainer(dimension => this.layout(Dimension.lift(dimension))));

		// Position changes
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			consoleObservableLogger.debug('>>> Entering registerListeners()');
			if (e.affectsConfiguration(NotificationsSettings.NOTIFICATIONS_POSITION)) {
				this.updateNotificationPosition();
			consoleObservableLogger.debug('<<< Exiting registerListeners()');
			}
		}));

		// Delay some tasks until after we have restored
		// to reduce UI pressure from the startup phase
		this.lifecycleService.when(LifecyclePhase.Restored).then(() => {

			// Show toast for initial notifications if any
			this.model.notifications.forEach(notification => this.addToast(notification));

			// Update toasts on notification changes
			this._register(this.model.onDidChangeNotification(e => this.onDidChangeNotification(e)));
		});

		// Filter
		this._register(this.model.onDidChangeFilter(({ global, sources }) => {
			if (global === NotificationsFilter.ERROR) {
				this.hide();
			} else if (sources) {
				for (const [notification] of this.mapNotificationToToast) {
					if (typeof notification.sourceId === 'string' && sources.get(notification.sourceId) === NotificationsFilter.ERROR && notification.severity !== Severity.Error && notification.priority !== NotificationPriority.URGENT) {
						this.removeToast(notification);
					}
				}
			}
		}));
	}

	private updateNotificationPosition(): void {
		if (!this.notificationsToastsContainer) {
			consoleObservableLogger.debug('>>> Entering updateNotificationPosition()');
			consoleObservableLogger.debug('<<< Exiting updateNotificationPosition()');
			return;
		}

		const position = getNotificationsPosition(this.configurationService);
		consoleObservableLogger.debug(`updateNotificationPosition(): position → ${position}`);
		this.notificationsToastsContainer.classList.remove('bottom-right', 'bottom-left', 'top-right');
		this.notificationsToastsContainer.classList.add(position);

		this.updateTopOffset();
	}

	private updateTopOffset(): void {
		if (!this.notificationsToastsContainer) {
			consoleObservableLogger.debug('>>> Entering updateTopOffset()');
			consoleObservableLogger.debug('<<< Exiting updateTopOffset()');
			return;
		}

		const position = getNotificationsPosition(this.configurationService);
		consoleObservableLogger.debug(`updateTopOffset(): position → ${position}`);
		if (position === NotificationsPosition.TOP_RIGHT) {
			let topOffset = 3;
			if (this.layoutService.isVisible(Parts.TITLEBAR_PART, mainWindow)) {
				topOffset += DEFAULT_CUSTOM_TITLEBAR_HEIGHT;
			}
			this.notificationsToastsContainer.style.top = `${topOffset}px`;
		} else {
			this.notificationsToastsContainer.style.top = '';
		}
	}

	private onDidChangeNotification(e: INotificationChangeEvent): void {
		switch (e.kind) {
			case NotificationChangeType.ADD:
				return this.addToast(e.item);
			case NotificationChangeType.REMOVE:
				consoleObservableLogger.debug(`<<< Exiting onDidChangeNotification(e=${e})`);
				return this.removeToast(e.item);
		}
	}

	private addToast(item: INotificationViewItem): void {
		if (this.isNotificationsCenterVisible) {
			consoleObservableLogger.debug(`>>> Entering addToast(item=${item})`);
			consoleObservableLogger.debug(`<<< Exiting addToast(item=${item})`);
			return; // do not show toasts while notification center is visible
		}

		if (this.environmentService.enableSmokeTestDriver) {
			return; // disable in smoke tests to prevent covering elements
		}

		if (item.priority === NotificationPriority.SILENT) {
			return; // do not show toasts for silenced notifications
		}

		if (item.priority === NotificationPriority.OPTIONAL) {
			const activeElement = getActiveElement();
			consoleObservableLogger.debug(`addToast(item=${item}): activeElement → ${activeElement}`);
			if (isHTMLElement(activeElement) && isEditableElement(activeElement) && this.isElementInNotificationQuarter(activeElement)) {
				return; // skip showing optional toast that potentially covers input fields
			}
		}

		if (this.pendingToasts.tryReplace(item)) {
			return;
		}

		// Optimization: it is possible that a lot of notifications are being
		// added in a very short time. To prevent this kind of spam, we protect
		// against showing too many notifications at once. Since they can always
		// be accessed from the notification center, a user can always get to
		// them later on.
		// (see also https://github.com/microsoft/vscode/issues/107935)
		if (this.addedToastsIntervalCounter.increment() > NotificationsToasts.SPAM_PROTECTION.limit) {
			return;
		}

		this.pendingToasts.add(item, (pendingItem, itemDisposables) => {
			this.mapNotificationToDisposable.set(pendingItem, itemDisposables);
			this.doAddToast(pendingItem, itemDisposables);
		});
	}

	private isElementInNotificationQuarter(element: HTMLElement): boolean {
		const position = getNotificationsPosition(this.configurationService);
		const domPosition = getDomNodePagePosition(element);
		consoleObservableLogger.debug(`isElementInNotificationQuarter(element=${element}): position → ${position}`);
		const clientArea = getClientArea(this.layoutService.mainContainer);

		switch (position) {
			case NotificationsPosition.BOTTOM_LEFT:
				return domPosition.left < clientArea.width / 2 && domPosition.top > clientArea.height / 2;
			case NotificationsPosition.TOP_RIGHT:
				return domPosition.left > clientArea.width / 2 && domPosition.top < clientArea.height / 2;
			case NotificationsPosition.BOTTOM_RIGHT:
			default:
				consoleObservableLogger.debug(`<<< Exiting isElementInNotificationQuarter(element=${element})`);
				return domPosition.left > clientArea.width / 2 && domPosition.top > clientArea.height / 2;
		}
	}

	private doAddToast(item: INotificationViewItem, itemDisposables: DisposableStore): void {

		// Lazily create toasts containers
		let notificationsToastsContainer = this.notificationsToastsContainer;
		consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): notificationsToastsContainer → ${notificationsToastsContainer}`);
		if (!notificationsToastsContainer) {
			consoleObservableLogger.debug(`>>> Entering doAddToast(item=${item},itemDisposables=${itemDisposables})`);
			notificationsToastsContainer = this.notificationsToastsContainer = $('.notifications-toasts');

			this.container.appendChild(notificationsToastsContainer);
		}

		// Apply position class
		this.updateNotificationPosition();

		// Make Visible
		notificationsToastsContainer.classList.add('visible');

		// Container
		const notificationToastContainer = $('.notification-toast-container');
		consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): notificationToastContainer → ${notificationToastContainer}`);

		const firstToast = notificationsToastsContainer.firstChild;
		if (firstToast) {
			notificationsToastsContainer.insertBefore(notificationToastContainer, firstToast); // always first
		} else {
			notificationsToastsContainer.appendChild(notificationToastContainer);
		}

		// Toast
		const notificationToast = $('.notification-toast');
		consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): notificationToast → ${notificationToast}`);
		notificationToastContainer.appendChild(notificationToast);

		// Create toast with item and show
		const notificationList = this.instantiationService.createInstance(NotificationsList, notificationToast, {
			verticalScrollMode: ScrollbarVisibility.Hidden,
			widgetAriaLabel: (() => {
				if (!item.source) {
					return withSeverityPrefix(localize('notificationAriaLabel', "{0}, notification", item.message.raw), item.severity);
				}

				return withSeverityPrefix(localize('notificationWithSourceAriaLabel', "{0}, source: {1}, notification", item.message.raw, item.source), item.severity);
			})()
		});
		itemDisposables.add(notificationList);
		consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): notificationList → ${notificationList}`);

		const toast: INotificationToast = { item, list: notificationList, container: notificationToastContainer, toast: notificationToast };
		this.mapNotificationToToast.set(item, toast);

		// When disposed, remove as visible
		itemDisposables.add(toDisposable(() => this.updateToastVisibility(toast, false)));

		// Make visible
		notificationList.show();

		// Layout lists
		const maxDimensions = this.computeMaxDimensions();
		consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): maxDimensions → ${maxDimensions}`);
		this.layoutLists(maxDimensions.width);

		// Show notification
		notificationList.updateNotificationsList(0, 0, [item]);

		// Layout container: only after we show the notification to ensure that
		// the height computation takes the content of it into account!
		this.layoutContainer(maxDimensions.height);

		// Re-draw entire item when expansion changes to reveal or hide details
		itemDisposables.add(item.onDidChangeExpansion(() => {
			notificationList.updateNotificationsList(0, 1, [item]);
		}));

		// Handle content changes
		// - actions: re-draw to properly show them
		// - message: update notification height unless collapsed
		itemDisposables.add(item.onDidChangeContent(e => {
			switch (e.kind) {
				case NotificationViewItemContentChangeKind.ACTIONS:
					notificationList.updateNotificationsList(0, 1, [item]);
					break;
				case NotificationViewItemContentChangeKind.MESSAGE:
					if (item.expanded) {
						notificationList.updateNotificationHeight(item);
					}
					break;
			}
		}));

		// Remove when item gets closed
		Event.once(item.onDidClose)(() => {
			this.removeToast(item);
		});

		// Automatically purge non-sticky notifications
		this.purgeNotification(item, notificationToastContainer, notificationList, itemDisposables);

		// Theming
		this.updateStyles();

		// Context Key
		this.notificationsToastsVisibleContextKey.set(true);

		// Animate in
		notificationToast.classList.add('notification-fade-in');
		itemDisposables.add(addDisposableListener(notificationToast, 'transitionend', () => {
			notificationToast.classList.remove('notification-fade-in');
			notificationToast.classList.add('notification-fade-in-done');
		}));

		// Mark as visible
		item.updateVisibility(true);

		// Events
		if (!this._isVisible) {
			this._isVisible = true;
			this._onDidChangeVisibility.fire();
			consoleObservableLogger.debug(`doAddToast(item=${item},itemDisposables=${itemDisposables}): this._isVisible → ${this._isVisible}`);
		}
	}

	private purgeNotification(item: INotificationViewItem, notificationToastContainer: HTMLElement, notificationList: NotificationsList, disposables: DisposableStore): void {

		// Track mouse over item
		let isMouseOverToast = false;
		disposables.add(addDisposableListener(notificationToastContainer, EventType.MOUSE_OVER, () => isMouseOverToast = true));
		disposables.add(addDisposableListener(notificationToastContainer, EventType.MOUSE_OUT, () => isMouseOverToast = false));

		// Install Timers to Purge Notification
		let purgeTimeoutHandle: Timeout;
		let listener: IDisposable;

		const hideAfterTimeout = () => {
		consoleObservableLogger.debug(`>>> Entering purgeNotification(item=${item},notificationToastContainer=${notificationToastContainer},notificationList=${notificationList},disposables=${disposables})`);

			consoleObservableLogger.debug('>>> Entering hideAfterTimeout()');
			purgeTimeoutHandle = setTimeout(() => {

				// If the window does not have focus, we wait for the window to gain focus
				// again before triggering the timeout again. This prevents an issue where
				// focussing the window could immediately hide the notification because the
				// timeout was triggered again.
				if (!this.hostService.hasFocus) {
					if (!listener) {
						listener = this.hostService.onDidChangeFocus(focus => {
							if (focus) {
								hideAfterTimeout();
							}
						});
						disposables.add(listener);
					}
				}

				// Otherwise...
				else if (
					item.sticky ||								// never hide sticky notifications
					notificationList.hasFocus() ||				// never hide notifications with focus
					isMouseOverToast							// never hide notifications under mouse
				) {
					hideAfterTimeout();
				} else {
					this.removeToast(item);
				}
			}, NotificationsToasts.PURGE_TIMEOUT[item.severity]);
			consoleObservableLogger.debug('<<< Exiting hideAfterTimeout()');
		};

		hideAfterTimeout();

		disposables.add(toDisposable(() => clearTimeout(purgeTimeoutHandle)));
		consoleObservableLogger.debug(`<<< Exiting purgeNotification(item=${item},notificationToastContainer=${notificationToastContainer},notificationList=${notificationList},disposables=${disposables})`);
	}

	private removeToast(item: INotificationViewItem): void {
		let focusEditor = false;
		consoleObservableLogger.debug(`removeToast(item=${item}): focusEditor → ${focusEditor}`);

		this.pendingToasts.remove(item);

		// UI
		const notificationToast = this.mapNotificationToToast.get(item);
		consoleObservableLogger.debug(`removeToast(item=${item}): notificationToast → ${notificationToast}`);
		if (notificationToast) {
			consoleObservableLogger.debug(`>>> Entering removeToast(item=${item})`);
			const toastHasDOMFocus = isAncestorOfActiveElement(notificationToast.container);
			if (toastHasDOMFocus) {
				consoleObservableLogger.debug(`removeToast(item=${item}): toastHasDOMFocus → ${toastHasDOMFocus}`);
				focusEditor = !(this.focusNext() || this.focusPrevious()); // focus next if any, otherwise focus editor
			}

			consoleObservableLogger.debug(`<<< Exiting removeToast(item=${item})`);
			this.mapNotificationToToast.delete(item);
		}

		// Disposables
		const notificationDisposables = this.mapNotificationToDisposable.get(item);
		consoleObservableLogger.debug(`removeToast(item=${item}): notificationDisposables → ${notificationDisposables}`);
		if (notificationDisposables) {
			dispose(notificationDisposables);

			this.mapNotificationToDisposable.delete(item);
		}

		// Layout if we still have toasts
		if (this.mapNotificationToToast.size > 0) {
			this.layout(this.workbenchDimensions);
		}

		// Otherwise hide if no more toasts to show
		else {
			this.doHide();

			// Move focus back to editor group as needed
			if (focusEditor) {
				this.editorGroupService.activeGroup.focus();
			}
		}
	}

	private removeToasts(): void {
	consoleObservableLogger.debug('>>> Entering removeToasts()');

		// Pending
		this.pendingToasts.clear();

		// Toast
		this.mapNotificationToToast.clear();

		// Disposables
		this.mapNotificationToDisposable.forEach(disposable => dispose(disposable));
		this.mapNotificationToDisposable.clear();

		this.doHide();
		consoleObservableLogger.debug('<<< Exiting removeToasts()');
	}

	private doHide(): void {
		this.notificationsToastsContainer?.classList.remove('visible');

		// Context Key
		this.notificationsToastsVisibleContextKey.set(false);

		// Events
		if (this._isVisible) {
			consoleObservableLogger.debug('>>> Entering doHide()');
			this._isVisible = false;
			this._onDidChangeVisibility.fire();
			consoleObservableLogger.debug(`doHide(): this._isVisible → ${this._isVisible}`);
		}
	}

	hide(): void {
		const focusEditor = this.notificationsToastsContainer ? isAncestorOfActiveElement(this.notificationsToastsContainer) : false;
		consoleObservableLogger.debug(`hide(): focusEditor → ${focusEditor}`);

		this.removeToasts();

		if (focusEditor) {
			consoleObservableLogger.debug('>>> Entering hide()');
			this.editorGroupService.activeGroup.focus();
			consoleObservableLogger.debug('<<< Exiting hide()');
		}
	}

	focus(): boolean {
		const toasts = this.getToasts(ToastVisibility.VISIBLE);
		if (toasts.length > 0) {
			consoleObservableLogger.debug('>>> Entering focus()');
			toasts[0].list.focusFirst();

			consoleObservableLogger.debug('<<< Exiting focus()');
			return true;
		}

		return false;
	}

	focusNext(): boolean {
		const toasts = this.getToasts(ToastVisibility.VISIBLE);
		for (let i = 0; i < toasts.length; i++) {
			consoleObservableLogger.debug('>>> Entering focusNext()');
			const toast = toasts[i];
			if (toast.list.hasFocus()) {
				const nextToast = toasts[i + 1];
				if (nextToast) {
					nextToast.list.focusFirst();

					return true;
				}

				break;
			consoleObservableLogger.debug('<<< Exiting focusNext()');
			}
		}

		return false;
	}

	focusPrevious(): boolean {
		const toasts = this.getToasts(ToastVisibility.VISIBLE);
		for (let i = 0; i < toasts.length; i++) {
			consoleObservableLogger.debug('>>> Entering focusPrevious()');
			const toast = toasts[i];
			if (toast.list.hasFocus()) {
				const previousToast = toasts[i - 1];
				if (previousToast) {
					previousToast.list.focusFirst();

					return true;
				}

				break;
			consoleObservableLogger.debug('<<< Exiting focusPrevious()');
			}
		}

		return false;
	}

	focusFirst(): boolean {
		const toast = this.getToasts(ToastVisibility.VISIBLE)[0];
		if (toast) {
			consoleObservableLogger.debug('>>> Entering focusFirst()');
			consoleObservableLogger.debug('<<< Exiting focusFirst()');
			toast.list.focusFirst();

			return true;
		}

		return false;
	}

	focusLast(): boolean {
		const toasts = this.getToasts(ToastVisibility.VISIBLE);
		if (toasts.length > 0) {
			consoleObservableLogger.debug('>>> Entering focusLast()');
			consoleObservableLogger.debug('<<< Exiting focusLast()');
			toasts[toasts.length - 1].list.focusFirst();

			return true;
		}

		return false;
	}

	update(isCenterVisible: boolean): void {
		if (this.isNotificationsCenterVisible !== isCenterVisible) {
			consoleObservableLogger.debug(`>>> Entering update(isCenterVisible=${isCenterVisible})`);
			this.isNotificationsCenterVisible = isCenterVisible;

			consoleObservableLogger.debug(`update(isCenterVisible=${isCenterVisible}): this.isNotificationsCenterVisible → ${this.isNotificationsCenterVisible}`);
			// Hide all toasts when the notificationcenter gets visible
			if (this.isNotificationsCenterVisible) {
				this.removeToasts();
				consoleObservableLogger.debug(`<<< Exiting update(isCenterVisible=${isCenterVisible})`);
			}
		}
	}

	override updateStyles(): void {
		this.mapNotificationToToast.forEach(({ toast }) => {
			consoleObservableLogger.debug('>>> Entering updateStyles()');
			const backgroundColor = this.getColor(NOTIFICATIONS_BACKGROUND);
			toast.style.background = backgroundColor ? backgroundColor : '';
			consoleObservableLogger.debug(`updateStyles(): backgroundColor → ${backgroundColor}`);

			const borderColor = this.getColor(NOTIFICATIONS_TOAST_BORDER);
			consoleObservableLogger.debug(`updateStyles(): borderColor → ${borderColor}`);
			consoleObservableLogger.debug('<<< Exiting updateStyles()');
			toast.style.border = borderColor ? `1px solid ${borderColor}` : '';
		});
	}

	private getToasts(state: ToastVisibility): INotificationToast[] {
		const notificationToasts: INotificationToast[] = [];

		this.mapNotificationToToast.forEach(toast => {
			consoleObservableLogger.debug(`>>> Entering getToasts(state=${state})`);
			switch (state) {
				case ToastVisibility.HIDDEN_OR_VISIBLE:
					notificationToasts.push(toast);
					break;
				case ToastVisibility.HIDDEN:
					if (!this.isToastInDOM(toast)) {
						notificationToasts.push(toast);
					}
					break;
				case ToastVisibility.VISIBLE:
					if (this.isToastInDOM(toast)) {
						notificationToasts.push(toast);
					}
					break;
			consoleObservableLogger.debug(`<<< Exiting getToasts(state=${state})`);
			}
		});

		return notificationToasts.reverse(); // from newest to oldest
	}

	layout(dimension: Dimension | undefined): void {
		this.workbenchDimensions = dimension;

		const maxDimensions = this.computeMaxDimensions();
		consoleObservableLogger.debug(`layout(dimension=${dimension}): maxDimensions → ${maxDimensions}`);
		consoleObservableLogger.debug(`layout(dimension=${dimension}): this.workbenchDimensions → ${this.workbenchDimensions}`);

		// Update position offset
		this.updateTopOffset();

		// Hide toasts that exceed height
		if (maxDimensions.height) {
			consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
			consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
			this.layoutContainer(maxDimensions.height);
		}

		// Layout all lists of toasts
		this.layoutLists(maxDimensions.width);
	}

	private computeMaxDimensions(): Dimension {
		const maxWidth = NotificationsToasts.MAX_WIDTH;

		let availableWidth = maxWidth;
		consoleObservableLogger.debug(`computeMaxDimensions(): availableWidth → ${availableWidth}`);
		let availableHeight: number | undefined;

		if (this.workbenchDimensions) {
		consoleObservableLogger.debug('>>> Entering computeMaxDimensions()');

			// Make sure notifications are not exceding available width
			availableWidth = this.workbenchDimensions.width;
			availableWidth -= (2 * 8); // adjust for paddings left and right

			// Make sure notifications are not exceeding available height
			availableHeight = this.workbenchDimensions.height;
			if (this.layoutService.isVisible(Parts.STATUSBAR_PART, mainWindow)) {
				availableHeight -= 22; // adjust for status bar
			}

			if (this.layoutService.isVisible(Parts.TITLEBAR_PART, mainWindow)) {
				availableHeight -= 22; // adjust for title bar
			}

			availableHeight -= (2 * 12); // adjust for paddings top and bottom
		}

		consoleObservableLogger.debug('<<< Exiting computeMaxDimensions()');
		return new Dimension(Math.min(maxWidth, availableWidth), availableHeight ?? 0);
	}

	private layoutLists(width: number): void {
		consoleObservableLogger.debug(`>>> Entering layoutLists(width=${width})`);
		this.mapNotificationToToast.forEach(({ list }) => list.layout(width));
		consoleObservableLogger.debug(`<<< Exiting layoutLists(width=${width})`);
	}

	private layoutContainer(heightToGive: number): void {

		// Allow the full height for 1 toast but adjust for multiple toasts
		// so that a stack of notifications does not exceed all the way up

		let singleToastHeightToGive = heightToGive;
		let multipleToastsHeightToGive = Math.round(heightToGive * 0.618);
		consoleObservableLogger.debug(`layoutContainer(heightToGive=${heightToGive}): multipleToastsHeightToGive → ${multipleToastsHeightToGive}`);

		let visibleToasts = 0;
		for (const toast of this.getToasts(ToastVisibility.HIDDEN_OR_VISIBLE)) {
		consoleObservableLogger.debug(`>>> Entering layoutContainer(heightToGive=${heightToGive})`);

			// In order to measure the client height, the element cannot have display: none
			toast.container.style.opacity = '0';
			this.updateToastVisibility(toast, true);

			singleToastHeightToGive -= toast.container.offsetHeight;
			multipleToastsHeightToGive -= toast.container.offsetHeight;

			let makeVisible = false;
			consoleObservableLogger.debug(`layoutContainer(heightToGive=${heightToGive}): makeVisible → ${makeVisible}`);
			if (visibleToasts === NotificationsToasts.MAX_NOTIFICATIONS) {
				makeVisible = false; // never show more than MAX_NOTIFICATIONS
			} else if ((visibleToasts === 0 && singleToastHeightToGive >= 0) || (visibleToasts > 0 && multipleToastsHeightToGive >= 0)) {
				makeVisible = true; // hide toast if available height is too little
			}

			// Hide or show toast based on context
			this.updateToastVisibility(toast, makeVisible);
			toast.container.style.opacity = '';

			if (makeVisible) {
				visibleToasts++;
				consoleObservableLogger.debug(`<<< Exiting layoutContainer(heightToGive=${heightToGive})`);
			}
		}
	}

	private updateToastVisibility(toast: INotificationToast, visible: boolean): void {
		if (this.isToastInDOM(toast) === visible) {
			consoleObservableLogger.debug(`>>> Entering updateToastVisibility(toast=${toast},visible=${visible})`);
			consoleObservableLogger.debug(`<<< Exiting updateToastVisibility(toast=${toast},visible=${visible})`);
			return;
		}

		// Update visibility in DOM
		const notificationsToastsContainer = assertReturnsDefined(this.notificationsToastsContainer);
		consoleObservableLogger.debug(`updateToastVisibility(toast=${toast},visible=${visible}): notificationsToastsContainer → ${notificationsToastsContainer}`);
		if (visible) {
			notificationsToastsContainer.appendChild(toast.container);
		} else {
			toast.container.remove();
		}

		// Update visibility in model
		toast.item.updateVisibility(visible);
	}

	private isToastInDOM(toast: INotificationToast): boolean {
		consoleObservableLogger.debug(`>>> Entering isToastInDOM(toast=${toast})`);
		consoleObservableLogger.debug(`<<< Exiting isToastInDOM(toast=${toast})`);
		return !!toast.container.parentElement;
	}
}
