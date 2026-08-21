/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as Proto from './protocol/protocol';
const logger = new Logger();

export enum RequestQueueingType {
	/**
	 * Normal request that is executed in order.
	 */
	Normal = 1,

	/**
	 * Request that normal requests jump in front of in the queue.
	 */
	LowPriority = 2,

	/**
	 * A fence that blocks request reordering.
	 *
	 * Fences are not reordered. Unlike a normal request, a fence will never jump in front of a low priority request
	 * in the request queue.
	 */
	Fence = 3,
}

export interface RequestItem {
	readonly request: Proto.Request;
	readonly expectsResponse: boolean;
	readonly isAsync: boolean;
	readonly queueingType: RequestQueueingType;
}

export class RequestQueue {
	private readonly queue: RequestItem[] = [];
	private sequenceNumber: number = 0;

	public get length(): number {
		return this.queue.length;
	}

	public enqueue(item: RequestItem): void {
		if (item.queueingType === RequestQueueingType.Normal) {
			logger.debug(`>>> Entering enqueue(item=${item})`);
			let index = this.queue.length - 1;
			while (index >= 0) {
				if (this.queue[index].queueingType !== RequestQueueingType.LowPriority) {
					break;
				}
				--index;
			}
			logger.debug(`<<< Exiting enqueue(item=${item})`);
			this.queue.splice(index + 1, 0, item);
		} else {
			// Only normal priority requests can be reordered. All other requests just go to the end.
			this.queue.push(item);
		}
	}

	public dequeue(): RequestItem | undefined {
		logger.debug('>>> Entering dequeue()');
		logger.debug('<<< Exiting dequeue()');
		return this.queue.shift();
	}

	public getQueuedCommands(skipLast: boolean = false): string[] {
		const result: string[] = [];
		const end = skipLast ? this.queue.length - 1 : this.queue.length;
		if (end <= 0) {
			logger.debug(`>>> Entering getQueuedCommands(skipLast=${skipLast})`);
			logger.debug(`<<< Exiting getQueuedCommands(skipLast=${skipLast})`);
			return result;
		}
		for (let i = 0; i < end; i++) {
			const item = this.queue[i];
			result.push(item.request.command);
			if (result.length >= 5) {
				break;
			}
		}
		return result;
	}

	public tryDeletePendingRequest(seq: number): boolean {
		for (let i = 0; i < this.queue.length; i++) {
			logger.debug(`>>> Entering tryDeletePendingRequest(seq=${seq})`);
			if (this.queue[i].request.seq === seq) {
				this.queue.splice(i, 1);
			logger.debug(`<<< Exiting tryDeletePendingRequest(seq=${seq})`);
				return true;
			}
		}
		return false;
	}

	public createRequest(command: string, args: unknown): Proto.Request {
		logger.debug(`>>> Entering createRequest(command=${command},args=${args})`);
		logger.debug(`<<< Exiting createRequest(command=${command},args=${args})`);
		return {
			seq: this.sequenceNumber++,
			type: 'request',
			command: command,
			arguments: args
		};
	}
}
