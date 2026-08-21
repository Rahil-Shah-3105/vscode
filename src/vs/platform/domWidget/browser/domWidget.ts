consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isHotReloadEnabled } from '../../../base/common/hotReload.js';
import { Disposable, DisposableStore, toDisposable } from '../../../base/common/lifecycle.js';
import { ISettableObservable, IObservable, autorun, constObservable, derived, observableValue } from '../../../base/common/observable.js';
import { IInstantiationService, GetLeadingNonServiceArgs } from '../../instantiation/common/instantiation.js';

/**
 * The DomWidget class provides a standard to define reusable UI components.
 * It is disposable and defines a single root element of type HTMLElement.
 * It also provides static helper methods to create and append widgets to the DOM,
 * with support for hot module replacement during development.
*/
export abstract class DomWidget extends Disposable {
	/**
	 * Appends the widget to the provided DOM element.
	*/
	public static createAppend<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, dom: HTMLElement, store: DisposableStore, ...params: TArgs): void {
		if (!isHotReloadEnabled()) {
			consoleObservableLogger.debug(`>>> Entering createAppend(this=${this},dom=${dom},store=${store},params=${params})`);
			const widget = new this(...params);
			dom.appendChild(widget.element);
			store.add(widget);
			consoleObservableLogger.debug(`<<< Exiting createAppend(this=${this},dom=${dom},store=${store},params=${params})`);
			return;
		}

		const observable = this.createObservable(store, ...params);
		consoleObservableLogger.debug(`createAppend(this=${this},dom=${dom},store=${store},params=${params}): observable → ${observable}`);
		store.add(autorun((reader) => {
			const widget = observable.read(reader);
			consoleObservableLogger.debug(`createAppend(this=${this},dom=${dom},store=${store},params=${params}): widget → ${widget}`);
			dom.appendChild(widget.element);
			reader.store.add(toDisposable(() => widget.element.remove()));
			reader.store.add(widget);
		}));
	}

	/**
	 * Creates the widget in a new div element with "display: contents".
	*/
	public static createInContents<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, store: DisposableStore, ...params: TArgs): HTMLDivElement {
		consoleObservableLogger.debug(`>>> Entering createInContents(this=${this},store=${store},params=${params})`);
		const div = document.createElement('div');
		consoleObservableLogger.debug(`createInContents(this=${this},store=${store},params=${params}): div → ${div}`);
		div.style.display = 'contents';
		this.createAppend(div, store, ...params);
		consoleObservableLogger.debug(`<<< Exiting createInContents(this=${this},store=${store},params=${params})`);
		return div;
	}

	/**
	 * Creates an observable instance of the widget.
	 * The observable will change when hot module replacement occurs.
	*/
	public static createObservable<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, store: DisposableStore, ...params: TArgs): IObservable<T> {
		if (!isHotReloadEnabled()) {
			consoleObservableLogger.debug(`>>> Entering createObservable(this=${this},store=${store},params=${params})`);
			return constObservable(new this(...params));
		}

		const id = (this as unknown as HotReloadable)[_hotReloadId];
		consoleObservableLogger.debug(`createObservable(this=${this},store=${store},params=${params}): id → ${id}`);
		const observable = id ? hotReloadedWidgets.get(id) : undefined;
		consoleObservableLogger.debug(`createObservable(this=${this},store=${store},params=${params}): observable → ${observable}`);

		if (!observable) {
			return constObservable(new this(...params));
		}

		return derived(reader => {
			const Ctor = observable.read(reader);
			return new Ctor(...params) as T;
		});
	}

	/**
	 * Appends the widget to the provided DOM element.
	*/
	public static instantiateAppend<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, instantiationService: IInstantiationService, dom: HTMLElement, store: DisposableStore, ...params: GetLeadingNonServiceArgs<TArgs>): void {
		if (!isHotReloadEnabled()) {
			consoleObservableLogger.debug(`>>> Entering instantiateAppend(this=${this},instantiationService=${instantiationService},dom=${dom},store=${store},params=${params})`);
			const widget = instantiationService.createInstance(this as unknown as new (...args: unknown[]) => T, ...params);
			dom.appendChild(widget.element);
			store.add(widget);
			consoleObservableLogger.debug(`<<< Exiting instantiateAppend(this=${this},instantiationService=${instantiationService},dom=${dom},store=${store},params=${params})`);
			return;
		}

		const observable = this.instantiateObservable(instantiationService, store, ...params);
		consoleObservableLogger.debug(`instantiateAppend(this=${this},instantiationService=${instantiationService},dom=${dom},store=${store},params=${params}): observable → ${observable}`);
		let lastWidget: DomWidget | undefined = undefined;
		store.add(autorun((reader) => {
			const widget = observable.read(reader);
			consoleObservableLogger.debug(`instantiateAppend(this=${this},instantiationService=${instantiationService},dom=${dom},store=${store},params=${params}): widget → ${widget}`);
			if (lastWidget) {
				lastWidget.element.replaceWith(widget.element);
			} else {
				dom.appendChild(widget.element);
			}
			lastWidget = widget;

			reader.delayedStore.add(widget);
		}));
	}

	/**
	 * Creates the widget in a new div element with "display: contents".
	 * If possible, prefer `instantiateAppend`, as it avoids an extra div in the DOM.
	*/
	public static instantiateInContents<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, instantiationService: IInstantiationService, store: DisposableStore, ...params: GetLeadingNonServiceArgs<TArgs>): HTMLDivElement {
		consoleObservableLogger.debug(`>>> Entering instantiateInContents(this=${this},instantiationService=${instantiationService},store=${store},params=${params})`);
		const div = document.createElement('div');
		consoleObservableLogger.debug(`instantiateInContents(this=${this},instantiationService=${instantiationService},store=${store},params=${params}): div → ${div}`);
		div.style.display = 'contents';
		this.instantiateAppend(instantiationService, div, store, ...params);
		consoleObservableLogger.debug(`<<< Exiting instantiateInContents(this=${this},instantiationService=${instantiationService},store=${store},params=${params})`);
		return div;
	}

	/**
	 * Creates an observable instance of the widget.
	 * The observable will change when hot module replacement occurs.
	*/
	public static instantiateObservable<TArgs extends unknown[], T extends DomWidget>(this: DomWidgetCtor<TArgs, T>, instantiationService: IInstantiationService, store: DisposableStore, ...params: GetLeadingNonServiceArgs<TArgs>): IObservable<T> {
		if (!isHotReloadEnabled()) {
			consoleObservableLogger.debug(`>>> Entering instantiateObservable(this=${this},instantiationService=${instantiationService},store=${store},params=${params})`);
			return constObservable(instantiationService.createInstance(this as unknown as new (...args: unknown[]) => T, ...params));
		}

		const id = (this as unknown as HotReloadable)[_hotReloadId];
		consoleObservableLogger.debug(`instantiateObservable(this=${this},instantiationService=${instantiationService},store=${store},params=${params}): id → ${id}`);
		const observable = id ? hotReloadedWidgets.get(id) : undefined;
		consoleObservableLogger.debug(`instantiateObservable(this=${this},instantiationService=${instantiationService},store=${store},params=${params}): observable → ${observable}`);

		if (!observable) {
			return constObservable(instantiationService.createInstance(this as unknown as new (...args: unknown[]) => T, ...params));
		}

		return derived(reader => {
			const Ctor = observable.read(reader);
			return instantiationService.createInstance(Ctor, ...params) as T;
		});
	}

	/**
	 * @deprecated Do not call manually! Only for use by the hot reload system (a vite plugin will inject calls to this method in dev mode).
	*/
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	public static registerWidgetHotReplacement(this: new (...args: any[]) => DomWidget, id: string): void {
		if (!isHotReloadEnabled()) {
			return;
		}
		let observable = hotReloadedWidgets.get(id);
		if (!observable) {
			observable = observableValue(id, this);
			hotReloadedWidgets.set(id, observable);
		} else {
			observable.set(this, undefined);
		}
		(this as unknown as HotReloadable)[_hotReloadId] = id;
	}

	/** Always returns the same element. */
	abstract get element(): HTMLElement;
}

const _hotReloadId = Symbol('DomWidgetHotReloadId');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hotReloadedWidgets = new Map<string, ISettableObservable<new (...args: any[]) => DomWidget>>();

interface HotReloadable {
	[_hotReloadId]?: string;
}

type DomWidgetCtor<TArgs extends unknown[], T extends DomWidget> = {
	new(...args: TArgs): T;

	createObservable(store: DisposableStore, ...params: TArgs): IObservable<T>;
	instantiateObservable(instantiationService: IInstantiationService, store: DisposableStore, ...params: GetLeadingNonServiceArgs<TArgs>): IObservable<T>;
	createAppend(dom: HTMLElement, store: DisposableStore, ...params: TArgs): void;
	instantiateAppend(instantiationService: IInstantiationService, dom: HTMLElement, store: DisposableStore, ...params: GetLeadingNonServiceArgs<TArgs>): void;
};
