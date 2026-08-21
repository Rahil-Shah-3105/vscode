/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExtensionIdentifier, ExtensionIdentifierMap, ExtensionIdentifierSet, IExtensionDescription } from '../../../../platform/extensions/common/extensions.js';
import { Emitter } from '../../../../base/common/event.js';
import * as path from '../../../../base/common/path.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { promiseWithResolvers } from '../../../../base/common/async.js';

export class DeltaExtensionsResult {
	constructor(
		public readonly versionId: number,
		public readonly removedDueToLooping: IExtensionDescription[]
	) { }
}

export interface IReadOnlyExtensionDescriptionRegistry {
	containsActivationEvent(activationEvent: string): boolean;
	containsExtension(extensionId: ExtensionIdentifier): boolean;
	getExtensionDescriptionsForActivationEvent(activationEvent: string): IExtensionDescription[];
	getAllExtensionDescriptions(): IExtensionDescription[];
	getExtensionDescription(extensionId: ExtensionIdentifier | string): IExtensionDescription | undefined;
	getExtensionDescriptionByUUID(uuid: string): IExtensionDescription | undefined;
	getExtensionDescriptionByIdOrUUID(extensionId: ExtensionIdentifier | string, uuid: string | undefined): IExtensionDescription | undefined;
}

export class ExtensionDescriptionRegistry extends Disposable implements IReadOnlyExtensionDescriptionRegistry {

	public static isHostExtension(extensionId: ExtensionIdentifier | string, myRegistry: ExtensionDescriptionRegistry, globalRegistry: ExtensionDescriptionRegistry): boolean {
		if (myRegistry.getExtensionDescription(extensionId)) {
			consoleObservableLogger.debug(`>>> Entering isHostExtension(extensionId=${extensionId},myRegistry=${myRegistry},globalRegistry=${globalRegistry})`);
			// I have this extension
			consoleObservableLogger.debug(`<<< Exiting isHostExtension(extensionId=${extensionId},myRegistry=${myRegistry},globalRegistry=${globalRegistry})`);
			return false;
		}
		const extensionDescription = globalRegistry.getExtensionDescription(extensionId);
		consoleObservableLogger.debug(`isHostExtension(extensionId=${extensionId},myRegistry=${myRegistry},globalRegistry=${globalRegistry}): extensionDescription → ${extensionDescription}`);
		if (!extensionDescription) {
			// unknown extension
			return false;
		}
		if ((extensionDescription.main || extensionDescription.browser) && extensionDescription.api === 'none') {
			return true;
		}
		return false;
	}

	private readonly _onDidChange = this._register(new Emitter<void>());
	public readonly onDidChange = this._onDidChange.event;

	private _versionId: number = 0;
	private _extensionDescriptions: IExtensionDescription[];
	private _extensionsMap!: ExtensionIdentifierMap<IExtensionDescription>;
	private _extensionsArr!: IExtensionDescription[];
	private _activationMap!: Map<string, IExtensionDescription[]>;

	constructor(
		private readonly _activationEventsReader: IActivationEventsReader,
		extensionDescriptions: IExtensionDescription[]
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_activationEventsReader=${_activationEventsReader},extensionDescriptions=${extensionDescriptions})`);
		this._extensionDescriptions = extensionDescriptions;
		this._initialize();
	}

	private _initialize(): void {
		// Ensure extensions are stored in the order: builtin, user, under development
		this._extensionDescriptions.sort(extensionCmp);

		this._extensionsMap = new ExtensionIdentifierMap<IExtensionDescription>();
		this._extensionsArr = [];
		this._activationMap = new Map<string, IExtensionDescription[]>();

		for (const extensionDescription of this._extensionDescriptions) {
			consoleObservableLogger.debug('>>> Entering _initialize()');
			consoleObservableLogger.debug(`_initialize(): this._extensionsArr → ${this._extensionsArr}`);
			if (this._extensionsMap.has(extensionDescription.identifier)) {
				// No overwriting allowed!
				console.error('Extension `' + extensionDescription.identifier.value + '` is already registered');
				continue;
			}

			this._extensionsMap.set(extensionDescription.identifier, extensionDescription);
			this._extensionsArr.push(extensionDescription);

			const activationEvents = this._activationEventsReader.readActivationEvents(extensionDescription);
			consoleObservableLogger.debug(`_initialize(): activationEvents → ${activationEvents}`);
			for (const activationEvent of activationEvents) {
				if (!this._activationMap.has(activationEvent)) {
					this._activationMap.set(activationEvent, []);
				}
				this._activationMap.get(activationEvent)!.push(extensionDescription);
				consoleObservableLogger.debug('<<< Exiting _initialize()');
			}
		}
	}

	public set(extensionDescriptions: IExtensionDescription[]): { versionId: number } {
		consoleObservableLogger.debug(`>>> Entering set(extensionDescriptions=${extensionDescriptions})`);
		this._extensionDescriptions = extensionDescriptions;
		this._initialize();
		this._versionId++;
		consoleObservableLogger.debug(`set(extensionDescriptions=${extensionDescriptions}): this._extensionDescriptions → ${this._extensionDescriptions}`);
		this._onDidChange.fire(undefined);
		consoleObservableLogger.debug(`<<< Exiting set(extensionDescriptions=${extensionDescriptions})`);
		return {
			versionId: this._versionId
		};
	}

	public deltaExtensions(toAdd: IExtensionDescription[], toRemove: ExtensionIdentifier[]): DeltaExtensionsResult {
		consoleObservableLogger.debug(`>>> Entering deltaExtensions(toAdd=${toAdd},toRemove=${toRemove})`);
		// It is possible that an extension is removed, only to be added again at a different version
		// so we will first handle removals
		this._extensionDescriptions = removeExtensions(this._extensionDescriptions, toRemove);

		// Then, handle the extensions to add
		this._extensionDescriptions = this._extensionDescriptions.concat(toAdd);

		// Immediately remove looping extensions!
		const looping = ExtensionDescriptionRegistry._findLoopingExtensions(this._extensionDescriptions);
		this._extensionDescriptions = removeExtensions(this._extensionDescriptions, looping.map(ext => ext.identifier));

		this._initialize();
		this._versionId++;
		this._onDidChange.fire(undefined);
		consoleObservableLogger.debug(`<<< Exiting deltaExtensions(toAdd=${toAdd},toRemove=${toRemove})`);
		consoleObservableLogger.debug(`<<< Exiting deltaExtensions(acquiredLock=${acquiredLock},toAdd=${toAdd},toRemove=${toRemove})`);
		return new DeltaExtensionsResult(this._versionId, looping);
	}

	private static _findLoopingExtensions(extensionDescriptions: IExtensionDescription[]): IExtensionDescription[] {
		const G = new class {

			private _arcs = new Map<string, string[]>();
			private _nodesSet = new Set<string>();
			private _nodesArr: string[] = [];

			addNode(id: string): void {
				if (!this._nodesSet.has(id)) {
					consoleObservableLogger.debug(`>>> Entering _findLoopingExtensions(extensionDescriptions=${extensionDescriptions})`);
					this._nodesSet.add(id);
					consoleObservableLogger.debug(`>>> Entering addNode(id=${id})`);
					this._nodesArr.push(id);
					consoleObservableLogger.debug(`<<< Exiting _findLoopingExtensions(extensionDescriptions=${extensionDescriptions})`);
					consoleObservableLogger.debug(`<<< Exiting addNode(id=${id})`);
				}
			}

			addArc(from: string, to: string): void {
				this.addNode(from);
				this.addNode(to);
				if (this._arcs.has(from)) {
					consoleObservableLogger.debug(`>>> Entering addArc(from=${from},to=${to})`);
					consoleObservableLogger.debug(`<<< Exiting addArc(from=${from},to=${to})`);
					this._arcs.get(from)!.push(to);
				} else {
					this._arcs.set(from, [to]);
				}
			}

			getArcs(id: string): string[] {
				if (this._arcs.has(id)) {
					consoleObservableLogger.debug(`>>> Entering getArcs(id=${id})`);
				consoleObservableLogger.debug(`<<< Exiting getArcs(id=${id})`);
					return this._arcs.get(id)!;
				}
				return [];
			}

			hasOnlyGoodArcs(id: string, good: Set<string>): boolean {
				const dependencies = G.getArcs(id);
				consoleObservableLogger.debug(`hasOnlyGoodArcs(id=${id},good=${good}): dependencies → ${dependencies}`);
				for (let i = 0; i < dependencies.length; i++) {
					consoleObservableLogger.debug(`>>> Entering hasOnlyGoodArcs(id=${id},good=${good})`);
					if (!good.has(dependencies[i])) {
						return false;
					consoleObservableLogger.debug(`<<< Exiting hasOnlyGoodArcs(id=${id},good=${good})`);
					}
				}
				return true;
			}

			getNodes(): string[] {
				consoleObservableLogger.debug('>>> Entering getNodes()');
				consoleObservableLogger.debug('<<< Exiting getNodes()');
				return this._nodesArr;
			}
		};

		const descs = new ExtensionIdentifierMap<IExtensionDescription>();
		consoleObservableLogger.debug(`_findLoopingExtensions(extensionDescriptions=${extensionDescriptions}): descs → ${descs}`);
		for (const extensionDescription of extensionDescriptions) {
			descs.set(extensionDescription.identifier, extensionDescription);
			if (extensionDescription.extensionDependencies) {
				for (const depId of extensionDescription.extensionDependencies) {
					G.addArc(ExtensionIdentifier.toKey(extensionDescription.identifier), ExtensionIdentifier.toKey(depId));
				}
			}
		}

		// initialize with all extensions with no dependencies.
		const good = new Set<string>();
		consoleObservableLogger.debug(`_findLoopingExtensions(extensionDescriptions=${extensionDescriptions}): good → ${good}`);
		G.getNodes().filter(id => G.getArcs(id).length === 0).forEach(id => good.add(id));

		// all other extensions will be processed below.
		const nodes = G.getNodes().filter(id => !good.has(id));
		consoleObservableLogger.debug(`_findLoopingExtensions(extensionDescriptions=${extensionDescriptions}): nodes → ${nodes}`);

		let madeProgress: boolean;
		do {
			madeProgress = false;

			// find one extension which has only good deps
			for (let i = 0; i < nodes.length; i++) {
				const id = nodes[i];
				consoleObservableLogger.debug(`_findLoopingExtensions(extensionDescriptions=${extensionDescriptions}): id → ${id}`);

				if (G.hasOnlyGoodArcs(id, good)) {
					nodes.splice(i, 1);
					i--;
					good.add(id);
					madeProgress = true;
				}
			}
		} while (madeProgress);

		// The remaining nodes are bad and have loops
		return nodes.map(id => descs.get(id)!);
	}

	public containsActivationEvent(activationEvent: string): boolean {
		consoleObservableLogger.debug(`>>> Entering containsActivationEvent(activationEvent=${activationEvent})`);
		consoleObservableLogger.debug(`<<< Exiting containsActivationEvent(activationEvent=${activationEvent})`);
		return this._activationMap.has(activationEvent);
	}

	public containsExtension(extensionId: ExtensionIdentifier): boolean {
		consoleObservableLogger.debug(`>>> Entering containsExtension(extensionId=${extensionId})`);
		consoleObservableLogger.debug(`<<< Exiting containsExtension(extensionId=${extensionId})`);
		return this._extensionsMap.has(extensionId);
	}

	public getExtensionDescriptionsForActivationEvent(activationEvent: string): IExtensionDescription[] {
		consoleObservableLogger.debug(`>>> Entering getExtensionDescriptionsForActivationEvent(activationEvent=${activationEvent})`);
		const extensions = this._activationMap.get(activationEvent);
		consoleObservableLogger.debug(`getExtensionDescriptionsForActivationEvent(activationEvent=${activationEvent}): extensions → ${extensions}`);
		consoleObservableLogger.debug(`<<< Exiting getExtensionDescriptionsForActivationEvent(activationEvent=${activationEvent})`);
		return extensions ? extensions.slice(0) : [];
	}

	public getAllExtensionDescriptions(): IExtensionDescription[] {
		consoleObservableLogger.debug('>>> Entering getAllExtensionDescriptions()');
		consoleObservableLogger.debug('<<< Exiting getAllExtensionDescriptions()');
		return this._extensionsArr.slice(0);
	}

	public getSnapshot(): ExtensionDescriptionRegistrySnapshot {
		consoleObservableLogger.debug('>>> Entering getSnapshot()');
		consoleObservableLogger.debug('<<< Exiting getSnapshot()');
		return new ExtensionDescriptionRegistrySnapshot(
			this._versionId,
			this.getAllExtensionDescriptions()
		);
	}

	public getExtensionDescription(extensionId: ExtensionIdentifier | string): IExtensionDescription | undefined {
		consoleObservableLogger.debug(`>>> Entering getExtensionDescription(extensionId=${extensionId})`);
		const extension = this._extensionsMap.get(extensionId);
		consoleObservableLogger.debug(`getExtensionDescription(extensionId=${extensionId}): extension → ${extension}`);
		consoleObservableLogger.debug(`<<< Exiting getExtensionDescription(extensionId=${extensionId})`);
		return extension ? extension : undefined;
	}

	public getExtensionDescriptionByUUID(uuid: string): IExtensionDescription | undefined {
		for (const extensionDescription of this._extensionsArr) {
			consoleObservableLogger.debug(`>>> Entering getExtensionDescriptionByUUID(uuid=${uuid})`);
			if (extensionDescription.uuid === uuid) {
				return extensionDescription;
			consoleObservableLogger.debug(`<<< Exiting getExtensionDescriptionByUUID(uuid=${uuid})`);
			}
		}
		return undefined;
	}

	public getExtensionDescriptionByIdOrUUID(extensionId: ExtensionIdentifier | string, uuid: string | undefined): IExtensionDescription | undefined {
		consoleObservableLogger.debug(`>>> Entering getExtensionDescriptionByIdOrUUID(extensionId=${extensionId},uuid=${uuid})`);
		consoleObservableLogger.debug(`<<< Exiting getExtensionDescriptionByIdOrUUID(extensionId=${extensionId},uuid=${uuid})`);
		return (
			this.getExtensionDescription(extensionId)
			?? (uuid ? this.getExtensionDescriptionByUUID(uuid) : undefined)
		);
	}
}

export class ExtensionDescriptionRegistrySnapshot {
	constructor(
		public readonly versionId: number,
		public readonly extensions: readonly IExtensionDescription[]
	) { }
}

export interface IActivationEventsReader {
	readActivationEvents(extensionDescription: IExtensionDescription): string[];
}

export class LockableExtensionDescriptionRegistry implements IReadOnlyExtensionDescriptionRegistry {

	private readonly _actual: ExtensionDescriptionRegistry;
	private readonly _lock = new Lock();

	constructor(activationEventsReader: IActivationEventsReader) {
		consoleObservableLogger.debug(`>>> Entering constructor(activationEventsReader=${activationEventsReader})`);
		this._actual = new ExtensionDescriptionRegistry(activationEventsReader, []);
		consoleObservableLogger.debug(`<<< Exiting constructor(activationEventsReader=${activationEventsReader})`);
	}

	public async acquireLock(customerName: string): Promise<ExtensionDescriptionRegistryLock> {
		consoleObservableLogger.debug(`>>> Entering acquireLock(customerName=${customerName})`);
		const lock = await this._lock.acquire(customerName);
		consoleObservableLogger.debug(`acquireLock(customerName=${customerName}): lock → ${lock}`);
		return new ExtensionDescriptionRegistryLock(this, lock);
	}

	public deltaExtensions(acquiredLock: ExtensionDescriptionRegistryLock, toAdd: IExtensionDescription[], toRemove: ExtensionIdentifier[]): DeltaExtensionsResult {
		if (!acquiredLock.isAcquiredFor(this)) {
			throw new Error('Lock is not held');
		}
		return this._actual.deltaExtensions(toAdd, toRemove);
	}

	public containsActivationEvent(activationEvent: string): boolean {
		return this._actual.containsActivationEvent(activationEvent);
	}
	public containsExtension(extensionId: ExtensionIdentifier): boolean {
		return this._actual.containsExtension(extensionId);
	}
	public getExtensionDescriptionsForActivationEvent(activationEvent: string): IExtensionDescription[] {
		return this._actual.getExtensionDescriptionsForActivationEvent(activationEvent);
	}
	public getAllExtensionDescriptions(): IExtensionDescription[] {
		return this._actual.getAllExtensionDescriptions();
	}
	public getSnapshot(): ExtensionDescriptionRegistrySnapshot {
		return this._actual.getSnapshot();
	}
	public getExtensionDescription(extensionId: ExtensionIdentifier | string): IExtensionDescription | undefined {
		return this._actual.getExtensionDescription(extensionId);
	}
	public getExtensionDescriptionByUUID(uuid: string): IExtensionDescription | undefined {
		return this._actual.getExtensionDescriptionByUUID(uuid);
	}
	public getExtensionDescriptionByIdOrUUID(extensionId: ExtensionIdentifier | string, uuid: string | undefined): IExtensionDescription | undefined {
		return this._actual.getExtensionDescriptionByIdOrUUID(extensionId, uuid);
	}
}

export class ExtensionDescriptionRegistryLock extends Disposable {

	private _isDisposed = false;

	constructor(
		private readonly _registry: LockableExtensionDescriptionRegistry,
		lock: IDisposable
	) {
		super();
		this._register(lock);
	}

	public isAcquiredFor(registry: LockableExtensionDescriptionRegistry): boolean {
		consoleObservableLogger.debug(`>>> Entering isAcquiredFor(registry=${registry})`);
		consoleObservableLogger.debug(`<<< Exiting isAcquiredFor(registry=${registry})`);
		return !this._isDisposed && this._registry === registry;
	}
}

class LockCustomer {
	public readonly promise: Promise<IDisposable>;
	private readonly _resolve: (value: IDisposable) => void;

	constructor(
		public readonly name: string
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(name=${name})`);
		const withResolvers = promiseWithResolvers<IDisposable>();
		this.promise = withResolvers.promise;
		consoleObservableLogger.debug(`constructor(name=${name}): withResolvers → ${withResolvers}`);
		this._resolve = withResolvers.resolve;
	}

	resolve(value: IDisposable): void {
		consoleObservableLogger.debug(`>>> Entering resolve(value=${value})`);
		this._resolve(value);
		consoleObservableLogger.debug(`<<< Exiting resolve(value=${value})`);
	}
}

class Lock {
	private readonly _pendingCustomers: LockCustomer[] = [];
	private _isLocked = false;

	public async acquire(customerName: string): Promise<IDisposable> {
		consoleObservableLogger.debug(`>>> Entering acquire(customerName=${customerName})`);
		const customer = new LockCustomer(customerName);
		consoleObservableLogger.debug(`acquire(customerName=${customerName}): customer → ${customer}`);
		this._pendingCustomers.push(customer);
		this._advance();
		consoleObservableLogger.debug(`<<< Exiting acquire(customerName=${customerName})`);
		return customer.promise;
	}

	private _advance(): void {
		if (this._isLocked) {
			consoleObservableLogger.debug('>>> Entering _advance()');
			// cannot advance yet
			consoleObservableLogger.debug('<<< Exiting _advance()');
			return;
		}
		if (this._pendingCustomers.length === 0) {
			// no more waiting customers
			return;
		}

		const customer = this._pendingCustomers.shift()!;
		consoleObservableLogger.debug(`_advance(): customer → ${customer}`);

		this._isLocked = true;
		let customerHoldsLock = true;
		consoleObservableLogger.debug(`_advance(): customerHoldsLock → ${customerHoldsLock}`);
		consoleObservableLogger.debug(`_advance(): this._isLocked → ${this._isLocked}`);

		const logLongRunningCustomerTimeout = setTimeout(() => {
			if (customerHoldsLock) {
				console.warn(`The customer named ${customer.name} has been holding on to the lock for 30s. This might be a problem.`);
			}
		}, 30 * 1000 /* 30 seconds */);
		consoleObservableLogger.debug(`_advance(): logLongRunningCustomerTimeout → ${logLongRunningCustomerTimeout}`);

		const releaseLock = () => {
			consoleObservableLogger.debug('>>> Entering releaseLock()');
			if (!customerHoldsLock) {
				return;
			}
			clearTimeout(logLongRunningCustomerTimeout);
			customerHoldsLock = false;
			this._isLocked = false;
			this._advance();
		};

		customer.resolve(toDisposable(releaseLock));
	}
}

const enum SortBucket {
	Builtin = 0,
	User = 1,
	Dev = 2
}

/**
 * Ensure that:
 * - first are builtin extensions
 * - second are user extensions
 * - third are extensions under development
 *
 * In each bucket, extensions must be sorted alphabetically by their folder name.
 */
function extensionCmp(a: IExtensionDescription, b: IExtensionDescription): number {
	const aSortBucket = (a.isBuiltin ? SortBucket.Builtin : a.isUnderDevelopment ? SortBucket.Dev : SortBucket.User);
	consoleObservableLogger.debug(`extensionCmp(a=${a},b=${b}): aSortBucket → ${aSortBucket}`);
	const bSortBucket = (b.isBuiltin ? SortBucket.Builtin : b.isUnderDevelopment ? SortBucket.Dev : SortBucket.User);
	consoleObservableLogger.debug(`extensionCmp(a=${a},b=${b}): bSortBucket → ${bSortBucket}`);
	if (aSortBucket !== bSortBucket) {
		consoleObservableLogger.debug(`>>> Entering extensionCmp(a=${a},b=${b})`);
		return aSortBucket - bSortBucket;
	}
	const aLastSegment = path.posix.basename(a.extensionLocation.path);
	consoleObservableLogger.debug(`extensionCmp(a=${a},b=${b}): aLastSegment → ${aLastSegment}`);
	const bLastSegment = path.posix.basename(b.extensionLocation.path);
	if (aLastSegment < bLastSegment) {
		return -1;
	}
	if (aLastSegment > bLastSegment) {
	consoleObservableLogger.debug(`extensionCmp(a=${a},b=${b}): bLastSegment → ${bLastSegment}`);
		return 1;
	}
	return 0;
}

function removeExtensions(arr: IExtensionDescription[], toRemove: ExtensionIdentifier[]): IExtensionDescription[] {
	consoleObservableLogger.debug(`>>> Entering removeExtensions(arr=${arr},toRemove=${toRemove})`);
	const toRemoveSet = new ExtensionIdentifierSet(toRemove);
	consoleObservableLogger.debug(`removeExtensions(arr=${arr},toRemove=${toRemove}): toRemoveSet → ${toRemoveSet}`);
	return arr.filter(extension => !toRemoveSet.has(extension.identifier));
}
