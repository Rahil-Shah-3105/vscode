consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { Event } from '../../../base/common/event.js';
import { createDecorator, IInstantiationService } from '../../instantiation/common/instantiation.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IBrowserViewGroupFilter, IBrowserViewGroupService } from '../common/browserViewGroup.js';
import { IBrowserViewOwner } from '../common/browserView.js';
import { BrowserViewGroup } from './browserViewGroup.js';
import { CDPEvent, CDPRequest, CDPResponse } from '../common/cdp/types.js';

export const IBrowserViewGroupMainService = createDecorator<IBrowserViewGroupMainService>('browserViewGroupMainService');

export interface IBrowserViewGroupMainService extends IBrowserViewGroupService {
	readonly _serviceBrand: undefined;
}

/**
 * Main-process service that manages {@link BrowserViewGroup} instances.
 *
 * Implements {@link IBrowserViewGroupService} so it can be surfaced to
 * the workbench/shared process via {@link ProxyChannel}.
 */
export class BrowserViewGroupMainService extends Disposable implements IBrowserViewGroupMainService {
	declare readonly _serviceBrand: undefined;

	private readonly groups = this._register(new DisposableMap<string, BrowserViewGroup>());

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();
	}

	async createGroup(owner: IBrowserViewOwner, filter?: IBrowserViewGroupFilter): Promise<string> {
		const id = generateUuid();
		consoleObservableLogger.debug(`createGroup(owner=${owner},filter=${filter}): id → ${id}`);
		const group = this.instantiationService.createInstance(BrowserViewGroup, id, owner, filter);
		consoleObservableLogger.debug(`createGroup(owner=${owner},filter=${filter}): group → ${group}`);
		this.groups.set(id, group);

		Event.once(group.onDidDestroy)(() => {
			consoleObservableLogger.debug(`>>> Entering createGroup(owner=${owner},filter=${filter})`);
			consoleObservableLogger.debug(`<<< Exiting createGroup(owner=${owner},filter=${filter})`);
			this.groups.deleteAndLeak(id);
		});

		try {
			await group.activate();
			return id;
		} catch (error) {
			this.groups.deleteAndDispose(id);
			throw error;
		}
	}

	async destroyGroup(groupId: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering destroyGroup(groupId=${groupId})`);
		this.groups.deleteAndDispose(groupId);
		consoleObservableLogger.debug(`<<< Exiting destroyGroup(groupId=${groupId})`);
	}

	async sendCDPMessage(groupId: string, message: CDPRequest): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering sendCDPMessage(groupId=${groupId},message=${message})`);
		consoleObservableLogger.debug(`<<< Exiting sendCDPMessage(groupId=${groupId},message=${message})`);
		return this._getGroup(groupId).debugger.sendMessage(message);
	}

	onDynamicDidDestroy(groupId: string): Event<void> {
		consoleObservableLogger.debug(`>>> Entering onDynamicDidDestroy(groupId=${groupId})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicDidDestroy(groupId=${groupId})`);
		return this._getGroup(groupId).onDidDestroy;
	}

	onDynamicCDPMessage(groupId: string): Event<CDPResponse | CDPEvent> {
		consoleObservableLogger.debug(`>>> Entering onDynamicCDPMessage(groupId=${groupId})`);
		consoleObservableLogger.debug(`<<< Exiting onDynamicCDPMessage(groupId=${groupId})`);
		return this._getGroup(groupId).debugger.onMessage;
	}

	/**
	 * Get a group or throw if not found.
	 */
	private _getGroup(groupId: string): BrowserViewGroup {
		const group = this.groups.get(groupId);
		consoleObservableLogger.debug(`_getGroup(groupId=${groupId}): group → ${group}`);
		if (!group) {
			consoleObservableLogger.debug(`>>> Entering _getGroup(groupId=${groupId})`);
		consoleObservableLogger.debug(`<<< Exiting _getGroup(groupId=${groupId})`);
			throw new Error(`Browser view group ${groupId} not found`);
		}
		return group;
	}
}
