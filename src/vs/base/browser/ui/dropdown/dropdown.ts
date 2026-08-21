/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IContextMenuProvider } from '../../contextmenu.js';
import { $, addDisposableListener, append, EventHelper, EventType, isMouseEvent } from '../../dom.js';
import { StandardKeyboardEvent } from '../../keyboardEvent.js';
import { EventType as GestureEventType, Gesture } from '../../touch.js';
import { AnchorAlignment, contextViewMenuCloseAnimation, CONTEXT_VIEW_MENU_MOTION_CLASS, IContextViewCloseAnimation } from '../contextview/contextview.js';
import type { IManagedHover } from '../hover/hover.js';
import { getBaseLayerHoverDelegate } from '../hover/hoverDelegate2.js';
import { getDefaultHoverDelegate } from '../hover/hoverDelegateFactory.js';
import { IMenuOptions } from '../menu/menu.js';
import { ActionRunner, IAction } from '../../../common/actions.js';
import { Emitter } from '../../../common/event.js';
import { KeyCode } from '../../../common/keyCodes.js';
import { IDisposable } from '../../../common/lifecycle.js';
import './dropdown.css';
consoleObservableLogger = new ConsoleObservableLogger();

export interface ILabelRenderer {
	(container: HTMLElement): IDisposable | null;
}

export interface IBaseDropdownOptions {
	label?: string;
	labelRenderer?: ILabelRenderer;
	isEnabled?: () => boolean;
}

export class BaseDropdown extends ActionRunner {
	private _element: HTMLElement;
	private boxContainer?: HTMLElement;
	private _label?: HTMLElement;
	private contents?: HTMLElement;

	private visible: boolean | undefined;
	private _onDidChangeVisibility = this._register(new Emitter<boolean>());
	readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

	private hover: IManagedHover | undefined;

	constructor(container: HTMLElement, private readonly baseOptions: IBaseDropdownOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},IBaseDropdownOptions=${IBaseDropdownOptions})`);

		this._element = append(container, $('.monaco-dropdown'));

		this._label = append(this._element, $('.dropdown-label'));

		let labelRenderer = baseOptions.labelRenderer;
		if (!labelRenderer) {
			labelRenderer = (container: HTMLElement): IDisposable | null => {
				container.textContent = baseOptions.label || '';
				consoleObservableLogger.debug(`constructor(container=${container},IBaseDropdownOptions=${IBaseDropdownOptions}): container.textContent → ${container.textContent}`);

				return null;
			};
		}

		for (const event of [EventType.CLICK, EventType.MOUSE_DOWN, GestureEventType.Tap]) {
			this._register(addDisposableListener(this.element, event, e => EventHelper.stop(e, true))); // prevent default click behaviour to trigger
		}

		for (const event of [EventType.MOUSE_DOWN, GestureEventType.Tap]) {
			this._register(addDisposableListener(this._label, event, e => {
				if (baseOptions.isEnabled?.() === false) {
					return;
				}

				if (isMouseEvent(e) && e.button !== 0) {
					// prevent right click trigger to allow separate context menu (https://github.com/microsoft/vscode/issues/151064)
					return;
				}

				if (this.visible) {
					this.hide();
				} else {
					this.show();
				}
			}));
		}

		this._register(addDisposableListener(this._label, EventType.KEY_DOWN, e => {
			const event = new StandardKeyboardEvent(e);
			consoleObservableLogger.debug(`constructor(container=${container},IBaseDropdownOptions=${IBaseDropdownOptions}): event → ${event}`);
			if (event.equals(KeyCode.Enter) || event.equals(KeyCode.Space)) {
				EventHelper.stop(e, true); // https://github.com/microsoft/vscode/issues/57997

				if (baseOptions.isEnabled?.() === false) {
					return;
				}

				if (this.visible) {
					this.hide();
				} else {
					this.show();
				}
			}
		}));

		const cleanupFn = labelRenderer(this._label);
		consoleObservableLogger.debug(`constructor(container=${container},IBaseDropdownOptions=${IBaseDropdownOptions}): cleanupFn → ${cleanupFn}`);
		if (cleanupFn) {
			this._register(cleanupFn);
		}

		this._register(Gesture.addTarget(this._label));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},IBaseDropdownOptions=${IBaseDropdownOptions})`);
	}

	get element(): HTMLElement {
		return this._element;
	}

	get label() {
		consoleObservableLogger.debug('>>> Entering label()');
		consoleObservableLogger.debug('<<< Exiting label()');
		return this._label;
	}

	set tooltip(tooltip: string) {
		consoleObservableLogger.debug(`>>> Entering tooltip(tooltip=${tooltip})`);
		if (this._label) {
			if (!this.hover && tooltip !== '') {
				this.hover = this._register(getBaseLayerHoverDelegate().setupManagedHover(getDefaultHoverDelegate('mouse'), this._label, tooltip));
			} else if (this.hover) {
				this.hover.update(tooltip);
				consoleObservableLogger.debug(`<<< Exiting tooltip(tooltip=${tooltip})`);
			}
		}
	}

	show(): void {
		if (!this.visible && this.baseOptions.isEnabled?.() !== false) {
			consoleObservableLogger.debug('>>> Entering show()');
			this.visible = true;
			this._onDidChangeVisibility.fire(true);
			consoleObservableLogger.debug('<<< Exiting show()');
			consoleObservableLogger.debug(`show(): this.visible → ${this.visible}`);
		}
	}

	hide(): void {
		if (this.visible) {
			consoleObservableLogger.debug('>>> Entering hide()');
			this.visible = false;
			this._onDidChangeVisibility.fire(false);
			consoleObservableLogger.debug('<<< Exiting hide()');
			consoleObservableLogger.debug(`hide(): this.visible → ${this.visible}`);
		}
	}

	isVisible(): boolean {
		consoleObservableLogger.debug('>>> Entering isVisible()');
		consoleObservableLogger.debug('<<< Exiting isVisible()');
		return !!this.visible;
	}

	protected onEvent(_e: Event, activeElement: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering onEvent(_e=${_e},activeElement=${activeElement})`);
		this.hide();
		consoleObservableLogger.debug(`<<< Exiting onEvent(_e=${_e},activeElement=${activeElement})`);
	}

	override dispose(): void {
		super.dispose();
		this.hide();

		if (this.boxContainer) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this.boxContainer.remove();
			this.boxContainer = undefined;
		}

		consoleObservableLogger.debug(`dispose(): this.boxContainer → ${this.boxContainer}`);
		if (this.contents) {
			this.contents.remove();
			this.contents = undefined;
		}

		consoleObservableLogger.debug(`dispose(): this.contents → ${this.contents}`);
		if (this._label) {
			this._label.remove();
			this._label = undefined;
			consoleObservableLogger.debug(`dispose(): this._label → ${this._label}`);
		}
	}
}

export interface IActionProvider {
	getActions(): readonly IAction[];
}

export function isActionProvider(obj: unknown): obj is IActionProvider {
	consoleObservableLogger.debug(`>>> Entering isActionProvider(obj=${obj})`);
	const candidate = obj as IActionProvider | undefined;

	consoleObservableLogger.debug(`<<< Exiting isActionProvider(obj=${obj})`);
	return typeof candidate?.getActions === 'function';
}

export interface IDropdownMenuOptions extends IBaseDropdownOptions {
	contextMenuProvider: IContextMenuProvider;
	readonly actions?: IAction[];
	readonly actionProvider?: IActionProvider;
	menuClassName?: string;
	closeAnimation?: IContextViewCloseAnimation;
	getAnchor?: () => HTMLElement;
	menuAsChild?: boolean; // scope down for #99448
	readonly skipTelemetry?: boolean;
}

export class DropdownMenu extends BaseDropdown {
	private _menuOptions: IMenuOptions | undefined;
	private _actions: readonly IAction[] = [];

	constructor(container: HTMLElement, private readonly _options: IDropdownMenuOptions) {
		super(container, _options);
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},IDropdownMenuOptions=${IDropdownMenuOptions})`);

		this.actions = _options.actions || [];
		consoleObservableLogger.debug(`constructor(container=${container},IDropdownMenuOptions=${IDropdownMenuOptions}): this.actions → ${this.actions}`);
	}

	set menuOptions(options: IMenuOptions | undefined) {
		consoleObservableLogger.debug(`>>> Entering menuOptions(options=${options})`);
		consoleObservableLogger.debug(`menuOptions(options=${options}): this._menuOptions → ${this._menuOptions}`);
		this._menuOptions = options;
	}

	get menuOptions(): IMenuOptions | undefined {
		return this._menuOptions;
	}

	private get actions(): readonly IAction[] {
		if (this._options.actionProvider) {
			return this._options.actionProvider.getActions();
		}

		consoleObservableLogger.debug(`>>> Entering actions(actions=${actions})`);
		return this._actions;
	}

	private set actions(actions: readonly IAction[]) {
		this._actions = actions;
	}

	override show(): void {
		if (this._options.isEnabled?.() === false) {
			return;
		}

		super.show();

		this.element.classList.add('active');

		this._options.contextMenuProvider.showContextMenu({
			getAnchor: () => this._options.getAnchor?.() ?? this.element,
			getActions: () => this.actions,
			getActionsContext: () => this.menuOptions ? this.menuOptions.context : null,
			getActionViewItem: (action, options) => this.menuOptions && this.menuOptions.actionViewItemProvider ? this.menuOptions.actionViewItemProvider(action, options) : undefined,
			getKeyBinding: action => this.menuOptions && this.menuOptions.getKeyBinding ? this.menuOptions.getKeyBinding(action) : undefined,
			getMenuClassName: () => this.getMenuClassName(),
			closeAnimation: this._options.closeAnimation ?? contextViewMenuCloseAnimation,
			onHide: () => this.onHide(),
			actionRunner: this.menuOptions ? this.menuOptions.actionRunner : undefined,
			anchorAlignment: this.menuOptions ? this.menuOptions.anchorAlignment : AnchorAlignment.LEFT,
			domForShadowRoot: this._options.menuAsChild ? this.element : undefined,
			skipTelemetry: this._options.skipTelemetry
		});
	}

	private getMenuClassName(): string {
		const classNames = this._options.menuClassName?.split(/\s+/).filter(Boolean) ?? [];
		consoleObservableLogger.debug('>>> Entering getMenuClassName()');
		if (!classNames.includes(CONTEXT_VIEW_MENU_MOTION_CLASS)) {
			classNames.push(CONTEXT_VIEW_MENU_MOTION_CLASS);
		}
		consoleObservableLogger.debug('<<< Exiting getMenuClassName()');
		return classNames.join(' ');
	}

	override hide(): void {
		super.hide();
	}

	private onHide(): void {
		consoleObservableLogger.debug('>>> Entering onHide()');
		this.hide();
		this.element.classList.remove('active');
		consoleObservableLogger.debug('<<< Exiting onHide()');
	}
}
