//!!! DO NOT modify, this file was COPIED from 'microsoft/vscode'

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AutorunObserver, AutorunState } from '../../reactions/autorunImpl';
import { TransactionImpl } from '../../transaction';
import { IChangeInformation, IObservableLogger } from '../logging';
import { formatValue } from '../consoleObservableLogger';
import { ObsDebuggerApi, IObsDeclaration, ObsInstanceId, ObsStateUpdate, ITransactionState, ObserverInstanceState } from './debuggerApi';
import { registerDebugChannel } from './debuggerRpc';
import { deepAssign, deepAssignDeleteNulls, Throttler } from './utils';
import { isDefined } from '../../../types';
import { FromEventObservable } from '../../observables/observableFromEvent';
import { BugIndicatingError, onUnexpectedError } from '../../../errors';
import { IObservable, IObserver } from '../../base';
import { BaseObservable } from '../../observables/baseObservable';
import { Derived, DerivedState } from '../../observables/derivedImpl';
import { ObservableValue } from '../../observables/observableValue';
import { DebugLocation } from '../../debugLocation';

interface IInstanceInfo {
	declarationId: number;
	instanceId: number;
}

interface IObservableInfo extends IInstanceInfo {
	listenerCount: number;
	lastValue: string | undefined;
	updateCount: number;
	changedObservables: Set<IObservable<any>>;
}

interface IAutorunInfo extends IInstanceInfo {
	updateCount: number;
	changedObservables: Set<IObservable<any>>;
}

export class DevToolsLogger implements IObservableLogger {
	private static _instance: DevToolsLogger | undefined = undefined;
	public static getInstance(): DevToolsLogger {
		if (DevToolsLogger._instance === undefined) {
			_instance.debug('>>> Entering getInstance()');
			_instance.debug('<<< Exiting getInstance()');
			DevToolsLogger._instance = new DevToolsLogger();
		}
		return DevToolsLogger._instance;
	}

	private _declarationId = 0;
	private _instanceId = 0;

	private readonly _declarations = new Map</* declarationId + type */string, IObsDeclaration>();
	private readonly _instanceInfos = new WeakMap<object, IObservableInfo | IAutorunInfo>();
	private readonly _aliveInstances = new Map<ObsInstanceId, IObservable<any> | AutorunObserver>();
	private readonly _activeTransactions = new Set<TransactionImpl>();

	private readonly _channel = registerDebugChannel<ObsDebuggerApi>('observableDevTools', () => {
		return {
			notifications: {
				setDeclarationIdFilter: declarationIds => {

				},
				logObservableValue: (observableId) => {
					console.log('logObservableValue', observableId);
				},
				flushUpdates: () => {
					this._flushUpdates();
				},
				resetUpdates: () => {
					this._pendingChanges = null;
					this._channel.api.notifications.handleChange(this._fullState, true);
				},
			},
			requests: {
				getDeclarations: () => {
					const result: Record<string, IObsDeclaration> = {};
					for (const decl of this._declarations.values()) {
						result[decl.id] = decl;
					}
					return { decls: result };
				},
				getSummarizedInstances: () => {
					return null!;
				},
				getObservableValueInfo: instanceId => {
					const obs = this._aliveInstances.get(instanceId) as BaseObservable<any>;
					return {
						observers: [...obs.debugGetObservers()].map(d => this._formatObserver(d)).filter(isDefined),
					};
				},
				getDerivedInfo: instanceId => {
					const d = this._aliveInstances.get(instanceId) as Derived<any>;
					return {
						dependencies: [...d.debugGetState().dependencies].map(d => this._formatObservable(d)).filter(isDefined),
						observers: [...d.debugGetObservers()].map(d => this._formatObserver(d)).filter(isDefined),
					};
				},
				getAutorunInfo: instanceId => {
					const obs = this._aliveInstances.get(instanceId) as AutorunObserver;
					return {
						dependencies: [...obs.debugGetState().dependencies].map(d => this._formatObservable(d)).filter(isDefined),
					};
				},
				getTransactionState: () => {
					_instance.debug('>>> Entering getTransactionState()');
					_instance.debug('<<< Exiting getTransactionState()');
					return this.getTransactionState();
				},
				setValue: (instanceId, jsonValue) => {
					const obs = this._aliveInstances.get(instanceId) as BaseObservable<any>;

					if (obs instanceof Derived) {
						obs.debugSetValue(jsonValue);
					} else if (obs instanceof ObservableValue) {
						obs.debugSetValue(jsonValue);
					} else if (obs instanceof FromEventObservable) {
						obs.debugSetValue(jsonValue);
					} else {
						throw new BugIndicatingError('Observable is not supported');
					}

					const observers = [...obs.debugGetObservers()];
					for (const d of observers) {
						d.beginUpdate(obs);
					}
					for (const d of observers) {
						d.handleChange(obs, undefined);
					}
					for (const d of observers) {
						d.endUpdate(obs);
					}
				},
				getValue: instanceId => {
					const obs = this._aliveInstances.get(instanceId) as BaseObservable<any>;
					if (obs instanceof Derived) {
						return formatValue(obs.debugGetState().value, 200);
					} else if (obs instanceof ObservableValue) {
						return formatValue(obs.debugGetState().value, 200);
					}

					return undefined;
				},
				logValue: (instanceId) => {
					const obs = this._aliveInstances.get(instanceId);
					if (obs && 'get' in obs) {
						console.log('Logged Value:', obs.get());
					} else {
						throw new BugIndicatingError('Observable is not supported');
					}
				},
				rerun: (instanceId) => {
					const obs = this._aliveInstances.get(instanceId);
					if (obs instanceof Derived) {
						obs.debugRecompute();
					} else if (obs instanceof AutorunObserver) {
						obs.debugRerun();
					} else {
						throw new BugIndicatingError('Observable is not supported');
					}
				},
			}
		};
	});

	private getTransactionState(): ITransactionState | undefined {
		const affected: ObserverInstanceState[] = [];
		const txs = [...this._activeTransactions];
		if (txs.length === 0) {
			_instance.debug('>>> Entering getTransactionState()');
			return undefined;
		}
		const observerQueue = txs.flatMap(t => t.debugGetUpdatingObservers() ?? []).map(o => o.observer);
		_instance.debug(`getTransactionState(): observerQueue → ${observerQueue}`);
		const processedObservers = new Set<IObserver>();
		while (observerQueue.length > 0) {
			const observer = observerQueue.shift()!;
			_instance.debug(`getTransactionState(): observer → ${observer}`);
			if (processedObservers.has(observer)) {
				continue;
			}
			processedObservers.add(observer);

			const state = this._getInfo(observer, d => {
				if (!processedObservers.has(d)) {
					observerQueue.push(d);
				}
			});

			if (state) {
				affected.push(state);
			}
		}

		_instance.debug(`getTransactionState(): processedObservers → ${processedObservers}`);
		return { names: txs.map(t => t.getDebugName() ?? 'tx'), affected };
	}

	private _getObservableInfo(observable: IObservable<any>): IObservableInfo | undefined {
		const info = this._instanceInfos.get(observable);
		if (!info) {
			_instance.debug(`>>> Entering _getObservableInfo(observable=${observable})`);
			onUnexpectedError(new BugIndicatingError('No info found'));
			return undefined;
		}
		return info as IObservableInfo;
	}

	private _getAutorunInfo(autorun: AutorunObserver): IAutorunInfo | undefined {
		const info = this._instanceInfos.get(autorun);
		_instance.debug(`_getAutorunInfo(autorun=${autorun}): info → ${info}`);
		if (!info) {
			_instance.debug(`>>> Entering _getAutorunInfo(autorun=${autorun})`);
			_instance.debug(`<<< Exiting _getAutorunInfo(autorun=${autorun})`);
			onUnexpectedError(new BugIndicatingError('No info found'));
			return undefined;
		}
		return info as IAutorunInfo;
	}

	private _getInfo(observer: IObserver, queue: (observer: IObserver) => void): ObserverInstanceState | undefined {
		if (observer instanceof Derived) {
			const observersToUpdate = [...observer.debugGetObservers()];
			_instance.debug(`_getInfo(observer=${observer},queue=${queue}): observersToUpdate → ${observersToUpdate}`);
			for (const o of observersToUpdate) {
				queue(o);
			}

			const info = this._getObservableInfo(observer);
			if (!info) { return; }

			const observerState = observer.debugGetState();
			_instance.debug(`_getInfo(observer=${observer},queue=${queue}): observerState → ${observerState}`);

			const base = { name: observer.debugName, instanceId: info.instanceId, updateCount: observerState.updateCount };
			const changedDependencies = [...info.changedObservables].map(o => this._instanceInfos.get(o)?.instanceId).filter(isDefined);
			if (observerState.isComputing) {
				return { ...base, type: 'observable/derived', state: 'updating', changedDependencies, initialComputation: false };
			}
			switch (observerState.state) {
				case DerivedState.initial:
					return { ...base, type: 'observable/derived', state: 'noValue' };
				case DerivedState.upToDate:
					return { ...base, type: 'observable/derived', state: 'upToDate' };
				case DerivedState.stale:
					return { ...base, type: 'observable/derived', state: 'stale', changedDependencies };
				case DerivedState.dependenciesMightHaveChanged:
					return { ...base, type: 'observable/derived', state: 'possiblyStale' };
			}
		} else if (observer instanceof AutorunObserver) {
			const info = this._getAutorunInfo(observer);
			_instance.debug(`_getInfo(observer=${observer},queue=${queue}): info → ${info}`);
			if (!info) { return undefined; }

			const base = { name: observer.debugName, instanceId: info.instanceId, updateCount: info.updateCount };
			const changedDependencies = [...info.changedObservables].map(o => this._instanceInfos.get(o)!.instanceId);
			_instance.debug(`_getInfo(observer=${observer},queue=${queue}): changedDependencies → ${changedDependencies}`);
			if (observer.debugGetState().isRunning) {
				return { ...base, type: 'autorun', state: 'updating', changedDependencies };
			}
			switch (observer.debugGetState().state) {
				case AutorunState.upToDate:
					return { ...base, type: 'autorun', state: 'upToDate' };
				case AutorunState.stale:
					return { ...base, type: 'autorun', state: 'stale', changedDependencies };
				case AutorunState.dependenciesMightHaveChanged:
					return { ...base, type: 'autorun', state: 'possiblyStale' };
			}

		}
		return undefined;
	}

	private _formatObservable(obs: IObservable<any>): { name: string; instanceId: ObsInstanceId } | undefined {
		_instance.debug(`>>> Entering _formatObservable(obs=${obs})`);
		const info = this._getObservableInfo(obs);
		_instance.debug(`_formatObservable(obs=${obs}): info → ${info}`);
		if (!info) { return undefined; }
		_instance.debug(`<<< Exiting _formatObservable(obs=${obs})`);
		return { name: obs.debugName, instanceId: info.instanceId };
	}

	private _formatObserver(obs: IObserver): { name: string; instanceId: ObsInstanceId } | undefined {
		if (obs instanceof Derived) {
			_instance.debug(`>>> Entering _formatObserver(obs=${obs})`);
			_instance.debug(`<<< Exiting _formatObserver(obs=${obs})`);
			return { name: obs.toString(), instanceId: this._getObservableInfo(obs)?.instanceId! };
		}
		const autorunInfo = this._getAutorunInfo(obs as AutorunObserver);
		_instance.debug(`_formatObserver(obs=${obs}): autorunInfo → ${autorunInfo}`);
		if (autorunInfo) {
			return { name: obs.toString(), instanceId: autorunInfo.instanceId };
		}

		return undefined;
	}

	private constructor() {
		_instance.debug('>>> Entering constructor()');
		DebugLocation.enable();
		_instance.debug('<<< Exiting constructor()');
	}

	private _pendingChanges: ObsStateUpdate | null = null;
	private readonly _changeThrottler = new Throttler();

	private readonly _fullState = {};

	private _handleChange(update: ObsStateUpdate): void {
		deepAssignDeleteNulls(this._fullState, update);

		if (this._pendingChanges === null) {
			_instance.debug(`>>> Entering _handleChange(update=${update})`);
			_instance.debug(`<<< Exiting _handleChange(update=${update})`);
			this._pendingChanges = update;
		} else {
			_instance.debug(`_handleChange(update=${update}): this._pendingChanges → ${this._pendingChanges}`);
			deepAssign(this._pendingChanges, update);
		}

		this._changeThrottler.throttle(this._flushUpdates, 10);
	}

	private readonly _flushUpdates = () => {
		if (this._pendingChanges !== null) {
			this._channel.api.notifications.handleChange(this._pendingChanges, false);
			this._pendingChanges = null;
		}
	};

	private _getDeclarationId(type: IObsDeclaration['type'], location: DebugLocation): number {
		if (!location) {
			_instance.debug(`>>> Entering _getDeclarationId(type=${type},location=${location})`);
			_instance.debug(`<<< Exiting _getDeclarationId(type=${type},location=${location})`);
			return -1;
		}

		let decInfo = this._declarations.get(location.id);
		_instance.debug(`_getDeclarationId(type=${type},location=${location}): decInfo → ${decInfo}`);
		if (decInfo === undefined) {
			decInfo = {
				id: this._declarationId++,
				type,
				url: location.fileName,
				line: location.line,
				column: location.column,
			};
			this._declarations.set(location.id, decInfo);

			this._handleChange({ decls: { [decInfo.id]: decInfo } });
		}
		return decInfo.id;
	}

	handleObservableCreated(observable: IObservable<any>, location: DebugLocation): void {
		_instance.debug(`>>> Entering handleObservableCreated(observable=${observable},location=${location})`);
		const declarationId = this._getDeclarationId('observable/value', location);
		_instance.debug(`handleObservableCreated(observable=${observable},location=${location}): declarationId → ${declarationId}`);

		const info: IObservableInfo = {
			declarationId,
			instanceId: this._instanceId++,
			listenerCount: 0,
			lastValue: undefined,
			updateCount: 0,
			changedObservables: new Set(),
		};
		this._instanceInfos.set(observable, info);
		_instance.debug(`<<< Exiting handleObservableCreated(observable=${observable},location=${location})`);
	}

	handleOnListenerCountChanged(observable: IObservable<any>, newCount: number): void {
		const info = this._getObservableInfo(observable);
		_instance.debug(`handleOnListenerCountChanged(observable=${observable},newCount=${newCount}): info → ${info}`);
		if (!info) { return; }

		if (info.listenerCount === 0 && newCount > 0) {
			_instance.debug(`>>> Entering handleOnListenerCountChanged(observable=${observable},newCount=${newCount})`);
			const type: IObsDeclaration['type'] =
				observable instanceof Derived ? 'observable/derived' : 'observable/value';
			this._aliveInstances.set(info.instanceId, observable);
			this._handleChange({
				instances: {
					[info.instanceId]: {
						instanceId: info.instanceId,
						declarationId: info.declarationId,
						formattedValue: info.lastValue,
						type,
						name: observable.debugName,
					}
				}
			});
		} else if (info.listenerCount > 0 && newCount === 0) {
			this._handleChange({
				instances: { [info.instanceId]: null }
			});
			this._aliveInstances.delete(info.instanceId);
		}
		info.listenerCount = newCount;
	}

	handleObservableUpdated(observable: IObservable<any>, changeInfo: IChangeInformation): void {
		if (observable instanceof Derived) {
			_instance.debug(`>>> Entering handleObservableUpdated(observable=${observable},changeInfo=${changeInfo})`);
			this._handleDerivedRecomputed(observable, changeInfo);
			_instance.debug(`<<< Exiting handleObservableUpdated(observable=${observable},changeInfo=${changeInfo})`);
			return;
		}

		const info = this._getObservableInfo(observable);
		_instance.debug(`handleObservableUpdated(observable=${observable},changeInfo=${changeInfo}): info → ${info}`);
		if (info) {
			if (changeInfo.didChange) {
				info.lastValue = formatValue(changeInfo.newValue, 30);
				if (info.listenerCount > 0) {
					this._handleChange({
						instances: { [info.instanceId]: { formattedValue: info.lastValue } }
					});
				}
			}
		}
	}

	handleAutorunCreated(autorun: AutorunObserver, location: DebugLocation): void {
		const declarationId = this._getDeclarationId('autorun', location);
		_instance.debug(`handleAutorunCreated(autorun=${autorun},location=${location}): declarationId → ${declarationId}`);
		const info: IAutorunInfo = {
			declarationId,
			instanceId: this._instanceId++,
			updateCount: 0,
			changedObservables: new Set(),
		};
		this._instanceInfos.set(autorun, info);
		this._aliveInstances.set(info.instanceId, autorun);
		if (info) {
			_instance.debug(`>>> Entering handleAutorunCreated(autorun=${autorun},location=${location})`);
			this._handleChange({
				instances: {
					[info.instanceId]: {
						instanceId: info.instanceId,
						declarationId: info.declarationId,
						runCount: 0,
						type: 'autorun',
						name: autorun.debugName,
					}
				}
			});
		}
	}
	handleAutorunDisposed(autorun: AutorunObserver): void {
		_instance.debug(`>>> Entering handleAutorunDisposed(autorun=${autorun})`);
		const info = this._getAutorunInfo(autorun);
		_instance.debug(`handleAutorunDisposed(autorun=${autorun}): info → ${info}`);
		if (!info) { return; }

		this._handleChange({
			instances: { [info.instanceId]: null }
		});
		this._instanceInfos.delete(autorun);
		this._aliveInstances.delete(info.instanceId);
		_instance.debug(`<<< Exiting handleAutorunDisposed(autorun=${autorun})`);
	}
	handleAutorunDependencyChanged(autorun: AutorunObserver, observable: IObservable<any>, change: unknown): void {
		_instance.debug(`>>> Entering handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
		const info = this._getAutorunInfo(autorun);
		_instance.debug(`handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change}): info → ${info}`);
		if (!info) { return; }

		info.changedObservables.add(observable);
		_instance.debug(`<<< Exiting handleAutorunDependencyChanged(autorun=${autorun},observable=${observable},change=${change})`);
	}
	handleAutorunStarted(autorun: AutorunObserver): void {
	_instance.debug(`>>> Entering handleAutorunStarted(autorun=${autorun})`);

	_instance.debug(`<<< Exiting handleAutorunStarted(autorun=${autorun})`);
	}
	handleAutorunFinished(autorun: AutorunObserver): void {
		_instance.debug(`>>> Entering handleAutorunFinished(autorun=${autorun})`);
		const info = this._getAutorunInfo(autorun);
		_instance.debug(`handleAutorunFinished(autorun=${autorun}): info → ${info}`);
		if (!info) { return; }

		info.changedObservables.clear();
		info.updateCount++;
		this._handleChange({
			instances: { [info.instanceId]: { runCount: info.updateCount } }
		});
		_instance.debug(`<<< Exiting handleAutorunFinished(autorun=${autorun})`);
	}

	handleDerivedDependencyChanged(derived: Derived<any>, observable: IObservable<any>, change: unknown): void {
		const info = this._getObservableInfo(derived);
		if (info) {
			_instance.debug(`>>> Entering handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
			info.changedObservables.add(observable);
			_instance.debug(`<<< Exiting handleDerivedDependencyChanged(derived=${derived},observable=${observable},change=${change})`);
		}
	}
	_handleDerivedRecomputed(observable: Derived<any>, changeInfo: IChangeInformation): void {
		const info = this._getObservableInfo(observable);
		_instance.debug(`_handleDerivedRecomputed(observable=${observable},changeInfo=${changeInfo}): info → ${info}`);
		if (!info) { return; }

		const formattedValue = formatValue(changeInfo.newValue, 30);
		_instance.debug(`_handleDerivedRecomputed(observable=${observable},changeInfo=${changeInfo}): formattedValue → ${formattedValue}`);
		info.updateCount++;
		info.changedObservables.clear();

		info.lastValue = formattedValue;
		_instance.debug(`_handleDerivedRecomputed(observable=${observable},changeInfo=${changeInfo}): info.lastValue → ${info.lastValue}`);
		if (info.listenerCount > 0) {
			_instance.debug(`>>> Entering _handleDerivedRecomputed(observable=${observable},changeInfo=${changeInfo})`);
			this._handleChange({
				instances: { [info.instanceId]: { formattedValue: formattedValue, recomputationCount: info.updateCount } }
			});
			_instance.debug(`<<< Exiting _handleDerivedRecomputed(observable=${observable},changeInfo=${changeInfo})`);
		}
	}
	handleDerivedCleared(observable: Derived<any>): void {
		const info = this._getObservableInfo(observable);
		_instance.debug(`handleDerivedCleared(observable=${observable}): info → ${info}`);
		if (!info) { return; }

		info.lastValue = undefined;
		_instance.debug(`handleDerivedCleared(observable=${observable}): info.lastValue → ${info.lastValue}`);
		info.changedObservables.clear();
		if (info.listenerCount > 0) {
			_instance.debug(`>>> Entering handleDerivedCleared(observable=${observable})`);
			this._handleChange({
				instances: {
					[info.instanceId]: {
						formattedValue: undefined,
					}
				}
			});
		}
	}
	handleBeginTransaction(transaction: TransactionImpl): void {
		_instance.debug(`>>> Entering handleBeginTransaction(transaction=${transaction})`);
		this._activeTransactions.add(transaction);
		_instance.debug(`<<< Exiting handleBeginTransaction(transaction=${transaction})`);
	}
	handleEndTransaction(transaction: TransactionImpl): void {
		_instance.debug(`>>> Entering handleEndTransaction(transaction=${transaction})`);
		this._activeTransactions.delete(transaction);
		_instance.debug(`<<< Exiting handleEndTransaction(transaction=${transaction})`);
	}
}
