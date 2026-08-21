consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { ProxyChannel } from '../../../base/parts/ipc/common/ipc.js';
import { IMainProcessService } from '../../ipc/common/mainProcessService.js';
import { IBrowserViewGroup, IBrowserViewGroupFilter, IBrowserViewGroupService, ipcBrowserViewGroupChannelName } from '../common/browserViewGroup.js';
import { IBrowserViewOwner } from '../common/browserView.js';
import { CDPEvent, CDPRequest, CDPResponse } from '../common/cdp/types.js';

/**
 * Remote-process service for managing browser view groups.
 *
 * Connects to the main-process {@link BrowserViewGroupMainService} via
 * IPC and provides {@link IBrowserViewGroup} instances for
 * interacting with groups.
 *
 * Usable from the shared process.
 */
export interface IBrowserViewGroupRemoteService {
	/**
	 * Create a new browser view group.
	 * @param owner The owner of the group's lifecycle.
	 */
	createGroup(owner: IBrowserViewOwner, filter?: IBrowserViewGroupFilter): Promise<IBrowserViewGroup>;
}

/**
 * Remote proxy for a browser view group living in the main process.
 */
class RemoteBrowserViewGroup extends Disposable implements IBrowserViewGroup {
	constructor(
		readonly id: string,
		private readonly groupService: IBrowserViewGroupService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},groupService=${groupService})`);

		this._register(groupService.onDynamicDidDestroy(this.id)(() => {
			// Avoid loops
			this.dispose(true);
			consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},groupService=${groupService})`);
		}));
	}

	get onDidDestroy(): Event<void> {
		return this.groupService.onDynamicDidDestroy(this.id);
	}

	async sendCDPMessage(msg: CDPRequest): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering sendCDPMessage(msg=${msg})`);
		consoleObservableLogger.debug(`<<< Exiting sendCDPMessage(msg=${msg})`);
		return this.groupService.sendCDPMessage(this.id, msg);
	}

	get onCDPMessage(): Event<CDPResponse | CDPEvent> {
		return this.groupService.onDynamicCDPMessage(this.id);
	}

	override dispose(fromService = false): void {
		if (!fromService) {
			consoleObservableLogger.debug(`>>> Entering dispose(fromService=${fromService})`);
			consoleObservableLogger.debug(`<<< Exiting dispose(fromService=${fromService})`);
			this.groupService.destroyGroup(this.id);
		}
		super.dispose();
	}
}

export class BrowserViewGroupRemoteService implements IBrowserViewGroupRemoteService {
	private readonly _groupService: IBrowserViewGroupService;
	private readonly _groups = new Map<string, IBrowserViewGroup>();

	constructor(
		mainProcessService: IMainProcessService,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(mainProcessService=${mainProcessService})`);
		const channel = mainProcessService.getChannel(ipcBrowserViewGroupChannelName);
		this._groupService = ProxyChannel.toService<IBrowserViewGroupService>(channel);
		consoleObservableLogger.debug(`constructor(mainProcessService=${mainProcessService}): channel → ${channel}`);
	}

	async createGroup(owner: IBrowserViewOwner, filter?: IBrowserViewGroupFilter): Promise<IBrowserViewGroup> {
		consoleObservableLogger.debug(`>>> Entering createGroup(owner=${owner},filter=${filter})`);
		const id = await this._groupService.createGroup(owner, filter);
		consoleObservableLogger.debug(`createGroup(owner=${owner},filter=${filter}): id → ${id}`);
		return this._wrap(id);
	}

	private _wrap(id: string): IBrowserViewGroup {
		const group = new RemoteBrowserViewGroup(id, this._groupService);
		consoleObservableLogger.debug(`_wrap(id=${id}): group → ${group}`);
		this._groups.set(id, group);

		Event.once(group.onDidDestroy)(() => {
			consoleObservableLogger.debug(`>>> Entering _wrap(id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting _wrap(id=${id})`);
			this._groups.delete(id);
		});

		return group;
	}
}
