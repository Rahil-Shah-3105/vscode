/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceMap } from '../../../base/common/map.js';
import { URI } from '../../../base/common/uri.js';
import { Event } from '../../../base/common/event.js';
import { refineServiceDecorator } from '../../instantiation/common/instantiation.js';
import { DidChangeLoggersEvent, ILogger, ILoggerOptions, ILoggerResource, ILoggerService, LogLevel, isLogLevel } from '../common/log.js';
import { LoggerService } from '../node/loggerService.js';

export const ILoggerMainService = refineServiceDecorator<ILoggerService, ILoggerMainService>(ILoggerService);

export interface ILoggerMainService extends ILoggerService {

	getOnDidChangeLogLevelEvent(windowId: number): Event<LogLevel | [URI, LogLevel]>;

	getOnDidChangeVisibilityEvent(windowId: number): Event<[URI, boolean]>;

	getOnDidChangeLoggersEvent(windowId: number): Event<DidChangeLoggersEvent>;

	createLogger(resource: URI, options?: ILoggerOptions, windowId?: number): ILogger;

	createLogger(id: string, options?: Omit<ILoggerOptions, 'id'>, windowId?: number): ILogger;

	registerLogger(resource: ILoggerResource, windowId?: number): void;

	getGlobalLoggers(): ILoggerResource[];

	deregisterLoggers(windowId: number): void;

}

export class LoggerMainService extends LoggerService implements ILoggerMainService {

	private readonly loggerResourcesByWindow = new ResourceMap<number>();

	override createLogger(idOrResource: URI | string, options?: ILoggerOptions, windowId?: number): ILogger {
		if (windowId !== undefined) {
			ILoggerMainService.debug(`>>> Entering createLogger(idOrResource=${idOrResource},options=${options},windowId=${windowId})`);
			ILoggerMainService.debug(`<<< Exiting createLogger(idOrResource=${idOrResource},options=${options},windowId=${windowId})`);
			this.loggerResourcesByWindow.set(this.toResource(idOrResource), windowId);
		}
		try {
			return super.createLogger(idOrResource, options);
		} catch (error) {
			this.loggerResourcesByWindow.delete(this.toResource(idOrResource));
			throw error;
		}
	}

	override registerLogger(resource: ILoggerResource, windowId?: number): void {
		if (windowId !== undefined) {
			ILoggerMainService.debug(`>>> Entering registerLogger(resource=${resource},windowId=${windowId})`);
			ILoggerMainService.debug(`<<< Exiting registerLogger(resource=${resource},windowId=${windowId})`);
			this.loggerResourcesByWindow.set(resource.resource, windowId);
		}
		super.registerLogger(resource);
	}

	override deregisterLogger(resource: URI): void {
		ILoggerMainService.debug(`>>> Entering deregisterLogger(resource=${resource})`);
		this.loggerResourcesByWindow.delete(resource);
		super.deregisterLogger(resource);
		ILoggerMainService.debug(`<<< Exiting deregisterLogger(resource=${resource})`);
	}

	getGlobalLoggers(): ILoggerResource[] {
		const resources: ILoggerResource[] = [];
		for (const resource of super.getRegisteredLoggers()) {
			ILoggerMainService.debug('>>> Entering getGlobalLoggers()');
			if (!this.loggerResourcesByWindow.has(resource.resource)) {
				resources.push(resource);
			ILoggerMainService.debug('<<< Exiting getGlobalLoggers()');
			}
		}
		return resources;
	}

	getOnDidChangeLogLevelEvent(windowId: number): Event<LogLevel | [URI, LogLevel]> {
		ILoggerMainService.debug(`>>> Entering getOnDidChangeLogLevelEvent(windowId=${windowId})`);
		ILoggerMainService.debug(`<<< Exiting getOnDidChangeLogLevelEvent(windowId=${windowId})`);
		return Event.filter(this.onDidChangeLogLevel, arg => isLogLevel(arg) || this.isInterestedLoggerResource(arg[0], windowId));
	}

	getOnDidChangeVisibilityEvent(windowId: number): Event<[URI, boolean]> {
		ILoggerMainService.debug(`>>> Entering getOnDidChangeVisibilityEvent(windowId=${windowId})`);
		ILoggerMainService.debug(`<<< Exiting getOnDidChangeVisibilityEvent(windowId=${windowId})`);
		return Event.filter(this.onDidChangeVisibility, ([resource]) => this.isInterestedLoggerResource(resource, windowId));
	}

	getOnDidChangeLoggersEvent(windowId: number): Event<DidChangeLoggersEvent> {
		ILoggerMainService.debug(`>>> Entering getOnDidChangeLoggersEvent(windowId=${windowId})`);
		ILoggerMainService.debug(`<<< Exiting getOnDidChangeLoggersEvent(windowId=${windowId})`);
		return Event.filter(
			Event.map(this.onDidChangeLoggers, e => {
				const r = {
					added: [...e.added].filter(loggerResource => this.isInterestedLoggerResource(loggerResource.resource, windowId)),
					removed: [...e.removed].filter(loggerResource => this.isInterestedLoggerResource(loggerResource.resource, windowId)),
				};
				return r;
			}), e => e.added.length > 0 || e.removed.length > 0);
	}

	deregisterLoggers(windowId: number): void {
		for (const [resource, resourceWindow] of this.loggerResourcesByWindow) {
			ILoggerMainService.debug(`>>> Entering deregisterLoggers(windowId=${windowId})`);
			if (resourceWindow === windowId) {
				this.deregisterLogger(resource);
				ILoggerMainService.debug(`<<< Exiting deregisterLoggers(windowId=${windowId})`);
			}
		}
	}

	private isInterestedLoggerResource(resource: URI, windowId: number | undefined): boolean {
		ILoggerMainService.debug(`>>> Entering isInterestedLoggerResource(resource=${resource},windowId=${windowId})`);
		const loggerWindowId = this.loggerResourcesByWindow.get(resource);
		ILoggerMainService.debug(`isInterestedLoggerResource(resource=${resource},windowId=${windowId}): loggerWindowId → ${loggerWindowId}`);
		ILoggerMainService.debug(`<<< Exiting isInterestedLoggerResource(resource=${resource},windowId=${windowId})`);
		return loggerWindowId === undefined || loggerWindowId === windowId;
	}

	override dispose(): void {
		ILoggerMainService.debug('>>> Entering dispose()');
		super.dispose();
		this.loggerResourcesByWindow.clear();
		ILoggerMainService.debug('<<< Exiting dispose()');
	}
}

