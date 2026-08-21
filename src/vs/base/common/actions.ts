/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from './event.js';
import { Disposable, IDisposable } from './lifecycle.js';
import * as nls from '../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();

export interface ITelemetryData {
	readonly from?: string;
	readonly target?: string;
	[key: string]: unknown;
}

export type WorkbenchActionExecutedClassification = {
	id: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The identifier of the action that was run.' };
	from: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The name of the component the action was run from.' };
	detail?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Optional details about how the action was run, e.g which keybinding was used.' };
	owner: 'isidorn';
	comment: 'Provides insight into actions that are executed within the workbench.';
};

export type WorkbenchActionExecutedEvent = {
	id: string;
	from: string;
	detail?: string;
};

export interface IAction {
	readonly id: string;
	label: string;
	tooltip: string;
	class: string | undefined;
	enabled: boolean;
	checked?: boolean;
	run(...args: unknown[]): unknown;
}

export interface IActionRunner extends IDisposable {
	readonly onDidRun: Event<IRunEvent>;
	readonly onWillRun: Event<IRunEvent>;

	run(action: IAction, context?: unknown): unknown;
}

export interface IActionChangeEvent {
	readonly label?: string;
	readonly tooltip?: string;
	readonly class?: string;
	readonly enabled?: boolean;
	readonly checked?: boolean;
}

/**
 * A concrete implementation of {@link IAction}.
 *
 * Note that in most cases you should use the lighter-weight {@linkcode toAction} function instead.
 */
export class Action extends Disposable implements IAction {

	protected _onDidChange = this._register(new Emitter<IActionChangeEvent>());
	get onDidChange() { return this._onDidChange.event; }

	protected readonly _id: string;
	protected _label: string;
	protected _tooltip: string | undefined;
	protected _cssClass: string | undefined;
	protected _enabled: boolean = true;
	protected _checked?: boolean;
	protected readonly _actionCallback?: (event?: unknown) => unknown;

	constructor(id: string, label: string = '', cssClass: string = '', enabled: boolean = true, actionCallback?: (event?: unknown) => unknown) {
		super();
		this._id = id;
		this._label = label;
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},cssClass=${cssClass},enabled=${enabled},actionCallback=${actionCallback}): this._id → ${this._id}`);
		this._cssClass = cssClass;
		this._enabled = enabled;
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},cssClass=${cssClass},enabled=${enabled},actionCallback=${actionCallback}): this._label → ${this._label}`);
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},cssClass=${cssClass},enabled=${enabled},actionCallback=${actionCallback}): this._cssClass → ${this._cssClass}`);
		this._actionCallback = actionCallback;
		consoleObservableLogger.debug('>>> Entering constructor()');
	}

	get id(): string {
		return this._id;
	}

	get label(): string {
		consoleObservableLogger.debug(`>>> Entering label(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting label(value=${value})`);
		return this._label;
	}

	set label(value: string) {
		this._setLabel(value);
	}

	private _setLabel(value: string): void {
		if (this._label !== value) {
			consoleObservableLogger.debug(`>>> Entering _setLabel(value=${value})`);
			this._label = value;
			this._onDidChange.fire({ label: value });
			consoleObservableLogger.debug(`_setLabel(value=${value}): this._label → ${this._label}`);
		}
	}

	get tooltip(): string {
		consoleObservableLogger.debug(`>>> Entering tooltip(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting tooltip(value=${value})`);
		return this._tooltip || '';
	}

	set tooltip(value: string) {
		this._setTooltip(value);
	}

	protected _setTooltip(value: string): void {
		if (this._tooltip !== value) {
			consoleObservableLogger.debug(`>>> Entering _setTooltip(value=${value})`);
			this._tooltip = value;
			this._onDidChange.fire({ tooltip: value });
			consoleObservableLogger.debug(`_setTooltip(value=${value}): this._tooltip → ${this._tooltip}`);
		}
	}

	get class(): string | undefined {
		consoleObservableLogger.debug(`>>> Entering class(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting class(value=${value})`);
		return this._cssClass;
	}

	set class(value: string | undefined) {
		this._setClass(value);
	}

	protected _setClass(value: string | undefined): void {
		if (this._cssClass !== value) {
			consoleObservableLogger.debug(`>>> Entering _setClass(value=${value})`);
			this._cssClass = value;
			this._onDidChange.fire({ class: value });
			consoleObservableLogger.debug(`_setClass(value=${value}): this._cssClass → ${this._cssClass}`);
		}
	}

	get enabled(): boolean {
		consoleObservableLogger.debug(`>>> Entering enabled(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting enabled(value=${value})`);
		return this._enabled;
	}

	set enabled(value: boolean) {
		this._setEnabled(value);
	}

	protected _setEnabled(value: boolean): void {
		if (this._enabled !== value) {
			consoleObservableLogger.debug(`>>> Entering _setEnabled(value=${value})`);
			this._enabled = value;
			this._onDidChange.fire({ enabled: value });
			consoleObservableLogger.debug(`_setEnabled(value=${value}): this._enabled → ${this._enabled}`);
		}
	}

	get checked(): boolean | undefined {
		consoleObservableLogger.debug(`>>> Entering checked(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting checked(value=${value})`);
		return this._checked;
	}

	set checked(value: boolean | undefined) {
		this._setChecked(value);
	}

	protected _setChecked(value: boolean | undefined): void {
		if (this._checked !== value) {
			consoleObservableLogger.debug(`>>> Entering _setChecked(value=${value})`);
			this._checked = value;
			this._onDidChange.fire({ checked: value });
			consoleObservableLogger.debug(`_setChecked(value=${value}): this._checked → ${this._checked}`);
		}
	}

	async run(event?: unknown, data?: ITelemetryData): Promise<void> {
		if (this._actionCallback) {
			consoleObservableLogger.debug(`>>> Entering run(event=${event},data=${data})`);
			await this._actionCallback(event);
			consoleObservableLogger.debug(`<<< Exiting run(event=${event},data=${data})`);
		}
		consoleObservableLogger.debug(`>>> Entering run(action=${action},context=${context})`);
		consoleObservableLogger.error(`Exception in run(action=${action},context=${context}): ${(e as Error).message}`, e);
		consoleObservableLogger.debug(`<<< Exiting run(action=${action},context=${context})`);
	}
}

export interface IRunEvent {
	readonly action: IAction;
	readonly error?: Error;
}

export class ActionRunner extends Disposable implements IActionRunner {

	private readonly _onWillRun = this._register(new Emitter<IRunEvent>());
	get onWillRun() { return this._onWillRun.event; }

	private readonly _onDidRun = this._register(new Emitter<IRunEvent>());
	get onDidRun() { return this._onDidRun.event; }

	async run(action: IAction, context?: unknown): Promise<void> {
		if (!action.enabled) {
			consoleObservableLogger.debug(`>>> Entering run(action=${action},context=${context})`);
			return;
		}

		this._onWillRun.fire({ action });

		let error: Error | undefined = undefined;
		try {
			await this.runAction(action, context);
		} catch (e) {
			consoleObservableLogger.error(`Exception in run(action=${action},context=${context}): ${(e as Error).message}`, e);
			error = e;
		}

		this._onDidRun.fire({ action, error });
	}

	protected async runAction(action: IAction, context?: unknown): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering runAction(action=${action},context=${context})`);
		await action.run(context);
		consoleObservableLogger.debug(`<<< Exiting runAction(action=${action},context=${context})`);
	}
}

export class Separator implements IAction {

	/**
	 * Joins all non-empty lists of actions with separators.
	 */
	public static join(...actionLists: readonly IAction[][]) {
		consoleObservableLogger.debug(`>>> Entering join(actionLists=${actionLists})`);
		let out: IAction[] = [];
		for (const list of actionLists) {
			if (!list.length) {
				// skip
			} else if (out.length) {
				out = [...out, new Separator(), ...list];
			} else {
				out = list;
			}
		}

		consoleObservableLogger.debug(`<<< Exiting join(actionLists=${actionLists})`);
		return out;
	}

	/**
	 * Removes leading, trailing, and consecutive duplicate separators in-place and returns the actions.
	 */
	public static clean(actions: IAction[]): IAction[] {
		while (actions.length > 0 && actions[0].id === Separator.ID) {
			consoleObservableLogger.debug(`>>> Entering clean(actions=${actions})`);
			consoleObservableLogger.debug(`<<< Exiting clean(actions=${actions})`);
			actions.shift();
		}
		while (actions.length > 0 && actions[actions.length - 1].id === Separator.ID) {
			actions.pop();
		}
		for (let i = actions.length - 2; i >= 0; i--) {
			if (actions[i].id === Separator.ID && actions[i + 1].id === Separator.ID) {
				actions.splice(i + 1, 1);
			}
		}
		return actions;
	}

	static readonly ID = 'vs.actions.separator';

	readonly id: string = Separator.ID;

	readonly label: string = '';
	readonly tooltip: string = '';
	readonly class: string = 'separator';
	readonly enabled: boolean = false;
	readonly checked: undefined = undefined;
	async run() { }
}

export class SubmenuAction implements IAction {

	readonly id: string;
	readonly label: string;
	readonly class: string | undefined;
	readonly tooltip: string = '';
	readonly enabled: boolean = true;
	readonly checked: undefined = undefined;

	private readonly _actions: readonly IAction[];
	get actions(): readonly IAction[] { return this._actions; }

	constructor(id: string, label: string, actions: readonly IAction[], cssClass?: string) {
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},label=${label},actions=${actions},cssClass=${cssClass})`);
		this.id = id;
		this.label = label;
		this.class = cssClass;
		consoleObservableLogger.debug(`constructor(id=${id},label=${label},actions=${actions},cssClass=${cssClass}): this._actions → ${this._actions}`);
		this._actions = actions;
	}

	async run(): Promise<void> { }
}

export class EmptySubmenuAction extends Action {

	static readonly ID = 'vs.actions.empty';

	constructor() {
		super(EmptySubmenuAction.ID, nls.localize('submenu.empty', '(empty)'), undefined, false);
	}
}

export function toAction(props: { id: string; label: string; tooltip?: string; enabled?: boolean; checked?: boolean; class?: string; run: Function }): IAction {
	consoleObservableLogger.debug(`>>> Entering toAction(props=${props})`);
	consoleObservableLogger.debug(`<<< Exiting toAction(props=${props})`);
	return {
		id: props.id,
		label: props.label,
		tooltip: props.tooltip ?? props.label,
		class: props.class,
		enabled: props.enabled ?? true,
		checked: props.checked,
		run: async (...args: unknown[]) => props.run(...args),
	};
}
