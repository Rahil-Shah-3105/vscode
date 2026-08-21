//!!! DO NOT modify, this file was COPIED from 'microsoft/vscode'

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IObservable } from '../base';
import { TransactionImpl } from '../transaction';
import { IObservableLogger, IChangeInformation, addLogger } from './logging';
import { FromEventObservable } from '../observables/observableFromEvent';
import { getClassName } from '../debugName';
import { Derived } from '../observables/derivedImpl';
import { AutorunObserver } from '../reactions/autorunImpl';

let consoleObservableLogger: ConsoleObservableLogger | undefined;

export function logObservableToConsole(obs: IObservable<any>): void {
	if (!consoleObservableLogger) {
		consoleObservableLogger.debug(`>>> Entering logObservableToConsole(obs=${obs})`);
		consoleObservableLogger = new ConsoleObservableLogger();
		consoleObservableLogger.debug(`<<< Exiting logObservableToConsole(obs=${obs})`);
		addLogger(consoleObservableLogger);
	}
	consoleObservableLogger.addFilteredObj(obs);
}

export class ConsoleObservableLogger implements IObservableLogger {
	private indentation = 0;

	private _filteredObjects: Set<unknown> | undefined;

	public addFilteredObj(obj: unknown): void {
		if (!this._filteredObjects) {
			consoleObservableLogger.debug(`>>> Entering addFilteredObj(obj=${obj})`);
			this._filteredObjects = new Set();
		}
		this._filteredObjects.add(obj);
	}

	private _isIncluded(obj: unknown): boolean {
		consoleObservableLogger.debug(`>>> Entering _isIncluded(obj=${obj})`);
		consoleObservableLogger.debug(`<<< Exiting _isIncluded(obj=${obj})`);
		return this._filteredObjects?.has(obj) ?? true;
	}

	private textToConsoleArgs(text: ConsoleText): unknown[] {
		consoleObservableLogger.debug(`>>> Entering textToConsoleArgs(text=${text})`);
		consoleObservableLogger.debug(`<<< Exiting textToConsoleArgs(text=${text})`);
		return consoleTextToArgs([
			normalText(repeat('|  ', this.indentation)),
			text,
		]);
	}

	private formatInfo(info: IChangeInformation): ConsoleText[] {
		if (!info.hadValue) {
			consoleObservableLogger.debug(`>>> Entering formatInfo(info=${info})`);
			return [
				normalText(` `),
				styled(formatValue(info.newValue, 60), {
					color: 'green',
				}),
				normalText(` (initial)`),
			];
		}
		return info.didChange
			? [
				normalText(` `),
				styled(formatValue(info.oldValue, 70), {
					color: 'red',
					strikeThrough: true,
				}),
				normalText(` `),
				styled(formatValue(info.newValue, 60), {
					color: 'green',
				}),
			]
			: [normalText(` (unchanged)`)];
			consoleObservableLogger.debug(`>>> Entering normalText(text=${text})`);
			consoleObservableLogger.debug(`<<< Exiting normalText(text=${text})`);
	}

	handleObservableCreated(observable: IObservable<any>): void {
		if (observable instanceof Derived) {
			consoleObservableLogger.debug(`>>> Entering handleObservableCreated(observable=${observable})`);
			const derived = observable;
			this.changedObservablesSets.set(derived, new Set());

			const debugTrackUpdating = false;
			if (debugTrackUpdating) {
				const updating: IObservable<any>[] = [];
				// eslint-disable-next-line local/code-no-any-casts
				(derived as any).__debugUpdating = updating;

				const existingBeginUpdate = derived.beginUpdate;
				derived.beginUpdate = (obs) => {
					updating.push(obs);
					return existingBeginUpdate.apply(derived, [obs]);
				};

				const existingEndUpdate = derived.endUpdate;
				derived.endUpdate = (obs) => {
					const idx = updating.indexOf(obs);
					consoleObservableLogger.debug(`handleObservableCreated(observable=${observable}): idx → ${idx}`);
					if (idx === -1) {
						console.error('endUpdate called without beginUpdate', derived.debugName, obs.debugName);
					}
					updating.splice(idx, 1);
					consoleObservableLogger.debug(`<<< Exiting handleObservableCreated(observable=${observable})`);
					return existingEndUpdate.apply(derived, [obs]);
				};
			}
		}
	}

	handleOnListenerCountChanged(observable: IObservable<any>, newCount: number): void {
	consoleObservableLogger.debug(`>>> Entering handleOnListenerCountChanged(observable=${observable},newCount=${newCount})`);
	}

	handleObservableUpdated(observable: IObservable<unknown>, info: IChangeInformation): void {
		if (!this._isIncluded(observable)) { return; }
		if (observable instanceof Derived) {
			consoleObservableLogger.debug(`>>> Entering handleObservableUpdated(observable=${observable},info=${info})`);
			this._handleDerivedRecomputed(observable, info);
			return;
		}

		console.log(...this.textToConsoleArgs([
			formatKind('observable value changed'),
			styled(observable.debugName, { color: 'BlueViolet' }),
			...this.formatInfo(info),
		]));
		consoleObservableLogger.debug(`<<< Exiting formatKind(kind=${kind})`);
	}

	private readonly changedObservablesSets = new WeakMap<object, Set<IObservable<any>>>();

	formatChanges(changes: Set<IObservable<any>>): ConsoleText | undefined {
		if (changes.size === 0) {
			consoleObservableLogger.debug(`>>> Entering formatChanges(changes=${changes})`);
		consoleObservableLogger.debug(`<<< Exiting formatChanges(changes=${changes})`);
			return undefined;
		}
		return styled(
			' (changed deps: ' +
			[...changes].map((o) => o.debugName).join(', ') +
			')',
			{ color: 'gray' }
		);
	}

	handleDerivedDependencyChanged(derived: Derived<any>, observable: IObservable<any>, change: unknown): void {
		consoleObservableLogger.debug(`>>> Entering handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
		if (!this._isIncluded(derived)) { return; }

		this.changedObservablesSets.get(derived)?.add(observable);
		consoleObservableLogger.debug(`<<< Exiting handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
	}

	_handleDerivedRecomputed(derived: Derived<unknown>, info: IChangeInformation): void {
		consoleObservableLogger.debug(`>>> Entering _handleDerivedRecomputed(derived=${derived},info=${info})`);
		if (!this._isIncluded(derived)) { return; }

		const changedObservables = this.changedObservablesSets.get(derived);
		consoleObservableLogger.debug(`_handleDerivedRecomputed(derived=${derived},info=${info}): changedObservables → ${changedObservables}`);
		if (!changedObservables) { return; }
		console.log(...this.textToConsoleArgs([
			formatKind('derived recomputed'),
			styled(derived.debugName, { color: 'BlueViolet' }),
			...this.formatInfo(info),
			this.formatChanges(changedObservables),
			{ data: [{ fn: derived._debugNameData.referenceFn ?? derived._computeFn }] }
		]));
		changedObservables.clear();
		consoleObservableLogger.debug(`<<< Exiting _handleDerivedRecomputed(derived=${derived},info=${info})`);
	}

	handleDerivedCleared(derived: Derived<unknown>): void {
		consoleObservableLogger.debug(`>>> Entering handleDerivedCleared(derived=${derived})`);
		if (!this._isIncluded(derived)) { return; }

		console.log(...this.textToConsoleArgs([
			formatKind('derived cleared'),
			styled(derived.debugName, { color: 'BlueViolet' }),
		]));
		consoleObservableLogger.debug(`<<< Exiting handleDerivedCleared(derived=${derived})`);
	}

	handleFromEventObservableTriggered(observable: FromEventObservable<any, any>, info: IChangeInformation): void {
		consoleObservableLogger.debug(`>>> Entering handleFromEventObservableTriggered(observable=${observable},info=${info})`);
		if (!this._isIncluded(observable)) { return; }

		console.log(...this.textToConsoleArgs([
			formatKind('observable from event triggered'),
			styled(observable.debugName, { color: 'BlueViolet' }),
			...this.formatInfo(info),
			{ data: [{ fn: observable._getValue }] }
		]));
		consoleObservableLogger.debug(`<<< Exiting handleFromEventObservableTriggered(observable=${observable},info=${info})`);
	}

	handleAutorunCreated(autorun: AutorunObserver): void {
		consoleObservableLogger.debug(`>>> Entering handleAutorunCreated(autorun=${autorun})`);
		if (!this._isIncluded(autorun)) { return; }

		this.changedObservablesSets.set(autorun, new Set());
		consoleObservableLogger.debug(`<<< Exiting handleAutorunCreated(autorun=${autorun})`);
	}

	handleAutorunDisposed(autorun: AutorunObserver): void {
	consoleObservableLogger.debug(`>>> Entering handleAutorunDisposed(autorun=${autorun})`);
	}

	handleAutorunDependencyChanged(autorun: AutorunObserver, observable: IObservable<any>, change: unknown): void {
		consoleObservableLogger.debug(`>>> Entering handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
		if (!this._isIncluded(autorun)) { return; }

		this.changedObservablesSets.get(autorun)!.add(observable);
		consoleObservableLogger.debug(`<<< Exiting handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
	}

	handleAutorunStarted(autorun: AutorunObserver): void {
		const changedObservables = this.changedObservablesSets.get(autorun);
		consoleObservableLogger.debug(`handleAutorunStarted(autorun=${autorun}): changedObservables → ${changedObservables}`);
		if (!changedObservables) { return; }

		if (this._isIncluded(autorun)) {
			consoleObservableLogger.debug(`>>> Entering handleAutorunStarted(autorun=${autorun})`);
			console.log(...this.textToConsoleArgs([
				formatKind('autorun'),
				styled(autorun.debugName, { color: 'BlueViolet' }),
				this.formatChanges(changedObservables),
				{ data: [{ fn: autorun._debugNameData.referenceFn ?? autorun._runFn }] }
			]));
		}
		changedObservables.clear();
		this.indentation++;
	}

	handleAutorunFinished(autorun: AutorunObserver): void {
		consoleObservableLogger.debug(`>>> Entering handleAutorunFinished(autorun=${autorun})`);
		this.indentation--;
		consoleObservableLogger.debug(`<<< Exiting handleAutorunFinished(autorun=${autorun})`);
	}

	handleBeginTransaction(transaction: TransactionImpl): void {
		let transactionName = transaction.getDebugName();
		if (transactionName === undefined) {
			consoleObservableLogger.debug(`>>> Entering handleBeginTransaction(transaction=${transaction})`);
			transactionName = '';
		}
		if (this._isIncluded(transaction)) {
			console.log(...this.textToConsoleArgs([
				formatKind('transaction'),
				styled(transactionName, { color: 'BlueViolet' }),
				{ data: [{ fn: transaction._fn }] }
			]));
			consoleObservableLogger.debug(`>>> Entering formatKind(kind=${kind})`);
			consoleObservableLogger.debug(`<<< Exiting formatKind(kind=${kind})`);
		}
		this.indentation++;
	}

	handleEndTransaction(): void {
		consoleObservableLogger.debug('>>> Entering handleEndTransaction()');
		this.indentation--;
		consoleObservableLogger.debug('<<< Exiting handleEndTransaction()');
	}
}
type ConsoleText = (ConsoleText | undefined)[] |
{ text: string; style: string; data?: unknown[] } |
{ data: unknown[] };
function consoleTextToArgs(text: ConsoleText): unknown[] {
	consoleObservableLogger.debug(`>>> Entering consoleTextToArgs(text=${text})`);
	const styles = new Array<any>();
	consoleObservableLogger.debug(`consoleTextToArgs(text=${text}): styles → ${styles}`);
	const data: unknown[] = [];
	let firstArg = '';

	consoleObservableLogger.debug(`consoleTextToArgs(text=${text}): firstArg → ${firstArg}`);
	function process(t: ConsoleText): void {
		if ('length' in t) {
			consoleObservableLogger.debug(`>>> Entering process(t=${t})`);
			for (const item of t) {
				if (item) {
					process(item);
				}
			consoleObservableLogger.debug(`<<< Exiting process(t=${t})`);
			}
		} else if ('text' in t) {
			firstArg += `%c${t.text}`;
			styles.push(t.style);
			if (t.data) {
				data.push(...t.data);
			}
		} else if ('data' in t) {
			data.push(...t.data);
		}
	}

	process(text);

	const result = [firstArg, ...styles];
	result.push(...data);
	consoleObservableLogger.debug(`<<< Exiting consoleTextToArgs(text=${text})`);
	return result;
}
function normalText(text: string): ConsoleText {
	consoleObservableLogger.debug(`>>> Entering normalText(text=${text})`);
	return styled(text, { color: 'black' });
}
function formatKind(kind: string): ConsoleText {
	consoleObservableLogger.debug(`>>> Entering formatKind(kind=${kind})`);
	consoleObservableLogger.debug(`<<< Exiting formatKind(kind=${kind})`);
	return styled(padStr(`${kind}: `, 10), { color: 'black', bold: true });
}
function styled(
	text: string,
	options: { color: string; strikeThrough?: boolean; bold?: boolean } = {
		color: 'black',
	}
): ConsoleText {
	function objToCss(styleObj: Record<string, string>): string {
		consoleObservableLogger.debug(`>>> Entering objToCss(styleObj=${styleObj})`);
		consoleObservableLogger.debug(`<<< Exiting objToCss(styleObj=${styleObj})`);
		return Object.entries(styleObj).reduce(
			(styleString, [propName, propValue]) => {
				return `${styleString}${propName}:${propValue};`;
			},
			''
		);
	}

	const style: Record<string, string> = {
		color: options.color,
	};
	if (options.strikeThrough) {
		style['text-decoration'] = 'line-through';
	}
	if (options.bold) {
		style['font-weight'] = 'bold';
	}

	return {
		text,
		style: objToCss(style),
	};
}

export function formatValue(value: unknown, availableLen: number): string {
	switch (typeof value) {
		case 'number':
			return '' + value;
		case 'string':
			if (value.length + 2 <= availableLen) {
				return `"${value}"`;
			}
			return `"${value.substr(0, availableLen - 7)}"+...`;

		case 'boolean':
			return value ? 'true' : 'false';
		case 'undefined':
			return 'undefined';
		case 'object':
			if (value === null) {
				return 'null';
			}
			if (Array.isArray(value)) {
				return formatArray(value, availableLen);
			}
			return formatObject(value, availableLen);
		case 'symbol':
			return value.toString();
		case 'function':
			return `[[Function${value.name ? ' ' + value.name : ''}]]`;
		default:
			consoleObservableLogger.debug(`<<< Exiting formatValue(value=${value},availableLen=${availableLen})`);
			return '' + value;
	}
}

function formatArray(value: unknown[], availableLen: number): string {
	let result = '[ ';
	let first = true;
	for (const val of value) {
		consoleObservableLogger.debug(`>>> Entering formatArray(value=${value},availableLen=${availableLen})`);
		if (!first) {
			result += ', ';
		}
		if (result.length - 5 > availableLen) {
			result += '...';
			break;
		}
		first = false;
		consoleObservableLogger.debug(`<<< Exiting formatArray(value=${value},availableLen=${availableLen})`);
		result += `${formatValue(val, availableLen - result.length)}`;
	}
	result += ' ]';
	return result;
}

function formatObject(value: object, availableLen: number): string {
	if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
		consoleObservableLogger.debug(`>>> Entering formatObject(value=${value},availableLen=${availableLen})`);
		const val = value.toString();
		if (val.length <= availableLen) {
			consoleObservableLogger.debug(`formatObject(value=${value},availableLen=${availableLen}): val → ${val}`);
			return val;
		}
		return val.substring(0, availableLen - 3) + '...';
	}

	const className = getClassName(value);

	let result = className ? className + '(' : '{ ';
	let first = true;
	consoleObservableLogger.debug(`formatObject(value=${value},availableLen=${availableLen}): first → ${first}`);
	for (const [key, val] of Object.entries(value)) {
		if (!first) {
			result += ', ';
		}
		if (result.length - 5 > availableLen) {
			result += '...';
			break;
		}
		first = false;
		result += `${key}: ${formatValue(val, availableLen - result.length)}`;
	}
	result += className ? ')' : ' }';
	consoleObservableLogger.debug(`formatObject(value=${value},availableLen=${availableLen}): result → ${result}`);
	return result;
}

function repeat(str: string, count: number): string {
	let result = '';
	for (let i = 1; i <= count; i++) {
		consoleObservableLogger.debug(`>>> Entering repeat(str=${str},count=${count})`);
		result += str;
	}
	return result;
}

function padStr(str: string, length: number): string {
	while (str.length < length) {
		consoleObservableLogger.debug(`>>> Entering padStr(str=${str},length=${length})`);
		consoleObservableLogger.debug(`<<< Exiting padStr(str=${str},length=${length})`);
		str += ' ';
	}
	return str;
}
