consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, append, clearNode } from '../../../base/browser/dom.js';
import { Widget } from '../../../base/browser/ui/widget.js';
import { IAction } from '../../../base/common/actions.js';
import { Emitter } from '../../../base/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { getFlatActionBarActions } from './menuEntryActionViewItem.js';
import { IMenu, IMenuService, MenuId } from '../common/actions.js';
import { IContextKeyService } from '../../contextkey/common/contextkey.js';
import { IInstantiationService } from '../../instantiation/common/instantiation.js';
import { asCssVariable, asCssVariableWithDefault, buttonBackground, buttonForeground, contrastBorder, editorBackground, editorForeground } from '../../theme/common/colorRegistry.js';

export class FloatingClickWidget extends Widget {

	private readonly _onClick = this._register(new Emitter<void>());
	readonly onClick = this._onClick.event;

	private _domNode: HTMLElement;

	constructor(private label: string) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(string=${string})`);

		this._domNode = $('.floating-click-widget');
		this._domNode.style.padding = '6px 11px';
		this._domNode.style.borderRadius = '2px';
		this._domNode.style.cursor = 'pointer';
		this._domNode.style.zIndex = '1';
		consoleObservableLogger.debug(`<<< Exiting constructor(string=${string})`);
	}

	getDomNode(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getDomNode()');
		consoleObservableLogger.debug('<<< Exiting getDomNode()');
		return this._domNode;
	}

	render() {
		consoleObservableLogger.debug('>>> Entering render()');
		clearNode(this._domNode);
		this._domNode.style.backgroundColor = asCssVariableWithDefault(buttonBackground, asCssVariable(editorBackground));
		this._domNode.style.color = asCssVariableWithDefault(buttonForeground, asCssVariable(editorForeground));
		this._domNode.style.border = `1px solid ${asCssVariable(contrastBorder)}`;

		append(this._domNode, $('')).textContent = this.label;

		this.onclick(this._domNode, () => this._onClick.fire());
		consoleObservableLogger.debug('<<< Exiting render()');
	}
}

export abstract class AbstractFloatingClickMenu extends Disposable {
	private readonly renderEmitter = this._register(new Emitter<FloatingClickWidget>());
	protected get onDidRender() { return this.renderEmitter.event; }
	private readonly menu: IMenu;

	constructor(
		menuId: MenuId,
		@IMenuService menuService: IMenuService,
		@IContextKeyService contextKeyService: IContextKeyService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(menuId=${menuId},menuService=${menuService},contextKeyService=${contextKeyService})`);
		this.menu = this._register(menuService.createMenu(menuId, contextKeyService));
		consoleObservableLogger.debug(`<<< Exiting constructor(menuId=${menuId},menuService=${menuService},contextKeyService=${contextKeyService})`);
	}

	/** Should be called in implementation constructors after they initialized */
	protected render() {
		const menuDisposables = this._register(new DisposableStore());
		const renderMenuAsFloatingClickBtn = () => {
			consoleObservableLogger.debug('>>> Entering renderMenuAsFloatingClickBtn()');
			menuDisposables.clear();
			if (!this.isVisible()) {
				return;
			}
			const actions = getFlatActionBarActions(this.menu.getActions({ renderShortTitle: true, shouldForwardArgs: true }));
			consoleObservableLogger.debug(`renderMenuAsFloatingClickBtn(): actions → ${actions}`);
			if (actions.length === 0) {
				return;
			}
			// todo@jrieken find a way to handle N actions, like showing a context menu
			const [first] = actions;
			const widget = this.createWidget(first, menuDisposables);
			consoleObservableLogger.debug(`renderMenuAsFloatingClickBtn(): widget → ${widget}`);
			menuDisposables.add(widget);
			menuDisposables.add(widget.onClick(() => first.run(this.getActionArg())));
			widget.render();
			consoleObservableLogger.debug('<<< Exiting renderMenuAsFloatingClickBtn()');
		};
		this._register(this.menu.onDidChange(renderMenuAsFloatingClickBtn));
		renderMenuAsFloatingClickBtn();
	}

	protected abstract createWidget(action: IAction, disposables: DisposableStore): FloatingClickWidget;

	protected getActionArg(): unknown {
		consoleObservableLogger.debug('>>> Entering getActionArg()');
		consoleObservableLogger.debug('<<< Exiting getActionArg()');
		consoleObservableLogger.debug(`>>> Entering createWidget(action=${action},disposable=${disposable})`);
		consoleObservableLogger.debug(`<<< Exiting createWidget(action=${action},disposable=${disposable})`);
		return undefined;
	}

	protected isVisible() {
		consoleObservableLogger.debug('>>> Entering isVisible()');
		consoleObservableLogger.debug('<<< Exiting isVisible()');
		return true;
	}
}

export class FloatingClickMenu extends AbstractFloatingClickMenu {

	constructor(
		private readonly options: {
			/** Element the menu should be rendered into. */
			container: HTMLElement;
			/** Menu to show. If no actions are present, the button is hidden. */
			menuId: MenuId;
			/** Argument provided to the menu action */
			getActionArg: () => void;
		},
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IMenuService menuService: IMenuService,
		@IContextKeyService contextKeyService: IContextKeyService
	) {
		super(options.menuId, menuService, contextKeyService);
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options},instantiationService=${instantiationService},menuService=${menuService},contextKeyService=${contextKeyService})`);
		this.render();
		consoleObservableLogger.debug(`<<< Exiting constructor(options=${options},instantiationService=${instantiationService},menuService=${menuService},contextKeyService=${contextKeyService})`);
	}

	protected override createWidget(action: IAction, disposable: DisposableStore): FloatingClickWidget {
		const w = this.instantiationService.createInstance(FloatingClickWidget, action.label);
		consoleObservableLogger.debug(`createWidget(action=${action},disposable=${disposable}): w → ${w}`);
		const node = w.getDomNode();
		consoleObservableLogger.debug(`createWidget(action=${action},disposable=${disposable}): node → ${node}`);
		this.options.container.appendChild(node);
		disposable.add(toDisposable(() => node.remove()));
		return w;
	}

	protected override getActionArg(): unknown {
		return this.options.getActionArg();
	}
}
