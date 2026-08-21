consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAction, IActionRunner, ActionRunner } from '../../base/common/actions.js';
import { Component } from '../common/component.js';
import { ITelemetryService } from '../../platform/telemetry/common/telemetry.js';
import { IComposite, ICompositeControl } from '../common/composite.js';
import { Event, Emitter } from '../../base/common/event.js';
import { IThemeService } from '../../platform/theme/common/themeService.js';
import { IConstructorSignature, IInstantiationService } from '../../platform/instantiation/common/instantiation.js';
import { trackFocus, Dimension, IDomPosition } from '../../base/browser/dom.js';
import { IStorageService } from '../../platform/storage/common/storage.js';
import { Disposable } from '../../base/common/lifecycle.js';
import { assertReturnsDefined } from '../../base/common/types.js';
import { IActionViewItem } from '../../base/browser/ui/actionbar/actionbar.js';
import { MenuId } from '../../platform/actions/common/actions.js';
import { IBoundarySashes } from '../../base/browser/ui/sash/sash.js';
import { IBaseActionViewItemOptions } from '../../base/browser/ui/actionbar/actionViewItems.js';

/**
 * Composites are layed out in the sidebar and panel part of the workbench. At a time only one composite
 * can be open in the sidebar, and only one composite can be open in the panel.
 *
 * Each composite has a minimized representation that is good enough to provide some
 * information about the state of the composite data.
 *
 * The workbench will keep a composite alive after it has been created and show/hide it based on
 * user interaction. The lifecycle of a composite goes in the order create(), setVisible(true|false),
 * layout(), focus(), dispose(). During use of the workbench, a composite will often receive a setVisible,
 * layout and focus call, but only one create and dispose call.
 */
export abstract class Composite<MementoType extends object = object> extends Component<MementoType> implements IComposite {

	private readonly _onTitleAreaUpdate = this._register(new Emitter<void>());
	readonly onTitleAreaUpdate = this._onTitleAreaUpdate.event;

	protected _onDidFocus: Emitter<void> | undefined;
	get onDidFocus(): Event<void> {
		if (!this._onDidFocus) {
			this._onDidFocus = this.registerFocusTrackEvents().onDidFocus;
		}

		return this._onDidFocus.event;
	}

	private _onDidBlur: Emitter<void> | undefined;
	get onDidBlur(): Event<void> {
		if (!this._onDidBlur) {
			this._onDidBlur = this.registerFocusTrackEvents().onDidBlur;
		}

		return this._onDidBlur.event;
	}

	private _hasFocus = false;
	hasFocus(): boolean {
		consoleObservableLogger.debug('>>> Entering hasFocus()');
		consoleObservableLogger.debug('<<< Exiting hasFocus()');
		return this._hasFocus;
	}

	private registerFocusTrackEvents(): { onDidFocus: Emitter<void>; onDidBlur: Emitter<void> } {
		const container = assertReturnsDefined(this.getContainer());
		consoleObservableLogger.debug(`registerFocusTrackEvents(): container → ${container}`);
		const focusTracker = this._register(trackFocus(container));
		consoleObservableLogger.debug(`registerFocusTrackEvents(): focusTracker → ${focusTracker}`);

		const onDidFocus = this._onDidFocus = this._register(new Emitter<void>());
		consoleObservableLogger.debug(`registerFocusTrackEvents(): onDidFocus → ${onDidFocus}`);
		consoleObservableLogger.debug('>>> Entering registerFocusTrackEvents()');
		this._register(focusTracker.onDidFocus(() => {
			this._hasFocus = true;

			onDidFocus.fire();
			consoleObservableLogger.debug(`registerFocusTrackEvents(): this._hasFocus → ${this._hasFocus}`);
		}));

		const onDidBlur = this._onDidBlur = this._register(new Emitter<void>());
		this._register(focusTracker.onDidBlur(() => {
			this._hasFocus = false;

			onDidBlur.fire();
		}));

		consoleObservableLogger.debug(`registerFocusTrackEvents(): onDidBlur → ${onDidBlur}`);
		return { onDidFocus, onDidBlur };
	}

	protected actionRunner: IActionRunner | undefined;

	private visible = false;
	private parent: HTMLElement | undefined;

	constructor(
		id: string,
		protected readonly telemetryService: ITelemetryService,
		themeService: IThemeService,
		storageService: IStorageService
	) {
		super(id, themeService, storageService);
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},telemetryService=${telemetryService},themeService=${themeService},storageService=${storageService})`);
	}

	getTitle(): string | undefined {
		consoleObservableLogger.debug('>>> Entering getTitle()');
		consoleObservableLogger.debug('<<< Exiting getTitle()');
		return undefined;
	}

	/**
	 * Note: Clients should not call this method, the workbench calls this
	 * method. Calling it otherwise may result in unexpected behavior.
	 *
	 * Called to create this composite on the provided parent. This method is only
	 * called once during the lifetime of the workbench.
	 * Note that DOM-dependent calculations should be performed from the setVisible()
	 * call. Only then the composite will be part of the DOM.
	 */
	create(parent: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering create(parent=${parent})`);
		this.parent = parent;
	}

	/**
	 * Returns the container this composite is being build in.
	 */
	getContainer(): HTMLElement | undefined {
		consoleObservableLogger.debug('>>> Entering getContainer()');
		consoleObservableLogger.debug('<<< Exiting getContainer()');
		return this.parent;
	}

	/**
	 * Note: Clients should not call this method, the workbench calls this
	 * method. Calling it otherwise may result in unexpected behavior.
	 *
	 * Called to indicate that the composite has become visible or hidden. This method
	 * is called more than once during workbench lifecycle depending on the user interaction.
	 * The composite will be on-DOM if visible is set to true and off-DOM otherwise.
	 *
	 * Typically this operation should be fast though because setVisible might be called many times during a session.
	 * If there is a long running operation it is fine to have it running in the background asyncly and return before.
	 */
	setVisible(visible: boolean): void {
		if (this.visible !== !!visible) {
			consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
			consoleObservableLogger.debug(`setVisible(visible=${visible}): this.visible → ${this.visible}`);
			this.visible = visible;
			consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
		}
	}

	/**
	 * Called when this composite should receive keyboard focus.
	 */
	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		// Subclasses can implement
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	/**
	 * Layout the contents of this composite using the provided dimensions.
	 */
	abstract layout(dimension: Dimension, position?: IDomPosition): void;

	/**
	 * Set boundary sashes for this composite. These are used to create
	 * draggable corner areas with inner sashes.
	 */
	abstract setBoundarySashes(sashes: IBoundarySashes): void;

	/**
	 *
	 * @returns the action runner for this composite
	 */
	getMenuIds(): readonly MenuId[] {
		consoleObservableLogger.debug('>>> Entering getMenuIds()');
		consoleObservableLogger.debug('<<< Exiting getMenuIds()');
		return [];
	}

	/**
	 * Returns an array of actions to show in the action bar of the composite.
	 */
	getActions(): readonly IAction[] {
		consoleObservableLogger.debug('>>> Entering getActions()');
		consoleObservableLogger.debug('<<< Exiting getActions()');
		return [];
	}

	/**
	 * Returns an array of actions to show in the action bar of the composite
	 * in a less prominent way then action from getActions.
	 */
	getSecondaryActions(): readonly IAction[] {
		consoleObservableLogger.debug('>>> Entering getSecondaryActions()');
		consoleObservableLogger.debug('<<< Exiting getSecondaryActions()');
		return [];
	}

	/**
	 * Returns an array of actions to show in the context menu of the composite
	 */
	getContextMenuActions(): readonly IAction[] {
		consoleObservableLogger.debug('>>> Entering getContextMenuActions()');
		consoleObservableLogger.debug('<<< Exiting getContextMenuActions()');
		return [];
	}

	/**
	 * For any of the actions returned by this composite, provide an IActionViewItem in
	 * cases where the implementor of the composite wants to override the presentation
	 * of an action. Returns undefined to indicate that the action is not rendered through
	 * an action item.
	 */
	getActionViewItem(action: IAction, options: IBaseActionViewItemOptions): IActionViewItem | undefined {
		consoleObservableLogger.debug(`>>> Entering getActionViewItem(action=${action},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getActionViewItem(action=${action},options=${options})`);
		return undefined;
	}

	/**
	 * Provide a context to be passed to the toolbar.
	 */
	getActionsContext(): unknown {
		consoleObservableLogger.debug('>>> Entering getActionsContext()');
		consoleObservableLogger.debug('<<< Exiting getActionsContext()');
		return null;
	}

	/**
	 * Returns the instance of IActionRunner to use with this composite for the
	 * composite tool bar.
	 */
	getActionRunner(): IActionRunner {
		if (!this.actionRunner) {
			consoleObservableLogger.debug('>>> Entering getActionRunner()');
			consoleObservableLogger.debug('<<< Exiting getActionRunner()');
			this.actionRunner = this._register(new ActionRunner());
		}

		return this.actionRunner;
	}

	/**
	 * Method for composite implementors to indicate to the composite container that the title or the actions
	 * of the composite have changed. Calling this method will cause the container to ask for title (getTitle())
	 * and actions (getActions(), getSecondaryActions()) if the composite is visible or the next time the composite
	 * gets visible.
	 */
	protected updateTitleArea(): void {
		consoleObservableLogger.debug('>>> Entering updateTitleArea()');
		this._onTitleAreaUpdate.fire();
		consoleObservableLogger.debug('<<< Exiting updateTitleArea()');
	}

	/**
	 * Returns true if this composite is currently visible and false otherwise.
	 */
	isVisible(): boolean {
		consoleObservableLogger.debug('>>> Entering isVisible()');
		consoleObservableLogger.debug('<<< Exiting isVisible()');
		return this.visible;
	}

	/**
	 * Returns the underlying composite control or `undefined` if it is not accessible.
	 */
	getControl(): ICompositeControl | undefined {
		consoleObservableLogger.debug('>>> Entering getControl()');
		consoleObservableLogger.debug('<<< Exiting getControl()');
		return undefined;
	}
}

/**
 * A composite descriptor is a lightweight descriptor of a composite in the workbench.
 */
export abstract class CompositeDescriptor<T extends Composite> {

	constructor(
		private readonly ctor: IConstructorSignature<T>,
		readonly id: string,
		readonly name: string,
		readonly cssClass?: string,
		readonly order?: number,
		readonly requestedIndex?: number,
	) { }

	instantiate(instantiationService: IInstantiationService): T {
		consoleObservableLogger.debug(`>>> Entering instantiate(instantiationService=${instantiationService})`);
		consoleObservableLogger.debug(`<<< Exiting instantiate(instantiationService=${instantiationService})`);
		return instantiationService.createInstance(this.ctor);
	}
}

export abstract class CompositeRegistry<T extends Composite> extends Disposable {

	private readonly _onDidRegister = this._register(new Emitter<CompositeDescriptor<T>>());
	readonly onDidRegister = this._onDidRegister.event;

	private readonly _onDidDeregister = this._register(new Emitter<CompositeDescriptor<T>>());
	readonly onDidDeregister = this._onDidDeregister.event;

	private readonly composites: CompositeDescriptor<T>[] = [];

	protected registerComposite(descriptor: CompositeDescriptor<T>): void {
		if (this.compositeById(descriptor.id)) {
			consoleObservableLogger.debug(`>>> Entering registerComposite(descriptor=${descriptor})`);
			consoleObservableLogger.debug(`<<< Exiting registerComposite(descriptor=${descriptor})`);
			return;
		}

		this.composites.push(descriptor);
		this._onDidRegister.fire(descriptor);
	}

	protected deregisterComposite(id: string): void {
		const descriptor = this.compositeById(id);
		consoleObservableLogger.debug(`deregisterComposite(id=${id}): descriptor → ${descriptor}`);
		if (!descriptor) {
			consoleObservableLogger.debug(`>>> Entering deregisterComposite(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting deregisterComposite(id=${id})`);
			return;
		}

		this.composites.splice(this.composites.indexOf(descriptor), 1);
		this._onDidDeregister.fire(descriptor);
	}

	getComposite(id: string): CompositeDescriptor<T> | undefined {
		consoleObservableLogger.debug(`>>> Entering getComposite(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting getComposite(id=${id})`);
		return this.compositeById(id);
	}

	protected getComposites(): CompositeDescriptor<T>[] {
		consoleObservableLogger.debug('>>> Entering getComposites()');
		consoleObservableLogger.debug('<<< Exiting getComposites()');
		return this.composites.slice(0);
	}

	private compositeById(id: string): CompositeDescriptor<T> | undefined {
		consoleObservableLogger.debug(`>>> Entering compositeById(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting compositeById(id=${id})`);
		return this.composites.find(composite => composite.id === id);
	}
}
