consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { INotebookRendererMessagingService, IScopedRendererMessaging } from '../../common/notebookRendererMessagingService.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';

type MessageToSend = { editorId: string; rendererId: string; message: unknown };

export class NotebookRendererMessagingService extends Disposable implements INotebookRendererMessagingService {
	declare _serviceBrand: undefined;
	/**
	 * Activation promises. Maps renderer IDs to a queue of messages that should
	 * be sent once activation finishes, or undefined if activation is complete.
	 */
	private readonly activations = new Map<string /* rendererId */, undefined | MessageToSend[]>();
	private readonly scopedMessaging = new Map</* editorId */ string, IScopedRendererMessaging>();
	private readonly postMessageEmitter = this._register(new Emitter<MessageToSend>());
	public readonly onShouldPostMessage = this.postMessageEmitter.event;

	constructor(
		@IExtensionService private readonly extensionService: IExtensionService
	) {
		super();
	}

	/** @inheritdoc */
	public receiveMessage(editorId: string | undefined, rendererId: string, message: unknown): Promise<boolean> {
		if (editorId === undefined) {
			consoleObservableLogger.debug(`>>> Entering receiveMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
			const sends = [...this.scopedMessaging.values()].map(e => e.receiveMessageHandler?.(rendererId, message));
			consoleObservableLogger.debug(`<<< Exiting receiveMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
			consoleObservableLogger.debug(`receiveMessage(editorId=${editorId},rendererId=${rendererId},message=${message}): sends → ${sends}`);
			return Promise.all(sends).then(s => s.some(s => !!s));
		}

		return this.scopedMessaging.get(editorId)?.receiveMessageHandler?.(rendererId, message) ?? Promise.resolve(false);
	}

	/** @inheritdoc */
	public prepare(rendererId: string) {
		consoleObservableLogger.debug(`>>> Entering prepare(rendererId=${rendererId})`);
		if (this.activations.has(rendererId)) {
			return;
		}

		const queue: MessageToSend[] = [];
		this.activations.set(rendererId, queue);

		this.extensionService.activateByEvent(`onRenderer:${rendererId}`).then(() => {
			for (const message of queue) {
				this.postMessageEmitter.fire(message);
			}

			this.activations.set(rendererId, undefined);
		});
		consoleObservableLogger.debug(`<<< Exiting prepare(rendererId=${rendererId})`);
	}

	/** @inheritdoc */
	public getScoped(editorId: string): IScopedRendererMessaging {
		const existing = this.scopedMessaging.get(editorId);
		consoleObservableLogger.debug(`getScoped(editorId=${editorId}): existing → ${existing}`);
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering getScoped(editorId=${editorId})`);
			consoleObservableLogger.debug(`<<< Exiting getScoped(editorId=${editorId})`);
			return existing;
		}

		const messaging: IScopedRendererMessaging = {
			postMessage: (rendererId, message) => this.postMessage(editorId, rendererId, message),
			dispose: () => this.scopedMessaging.delete(editorId),
		};

		this.scopedMessaging.set(editorId, messaging);
		return messaging;
	}

	private postMessage(editorId: string, rendererId: string, message: unknown): void {
		if (!this.activations.has(rendererId)) {
			consoleObservableLogger.debug(`>>> Entering postMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
			consoleObservableLogger.debug(`<<< Exiting postMessage(editorId=${editorId},rendererId=${rendererId},message=${message})`);
			this.prepare(rendererId);
		}

		const activation = this.activations.get(rendererId);
		consoleObservableLogger.debug(`postMessage(editorId=${editorId},rendererId=${rendererId},message=${message}): activation → ${activation}`);
		const toSend = { rendererId, editorId, message };
		if (activation === undefined) {
			this.postMessageEmitter.fire(toSend);
		} else {
			activation.push(toSend);
		}
	}
}
