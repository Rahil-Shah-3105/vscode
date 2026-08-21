consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '../../../base/common/uri.js';
import { Emitter } from '../../../base/common/event.js';
import { IDisposable, dispose } from '../../../base/common/lifecycle.js';
import { ExtHostContext, MainContext, MainThreadDecorationsShape, ExtHostDecorationsShape, DecorationData, DecorationRequest } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { IDecorationsService, IDecorationData } from '../../services/decorations/common/decorations.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { DeferredPromise } from '../../../base/common/async.js';
import { CancellationError } from '../../../base/common/errors.js';

class DecorationRequestsQueue {

	private _idPool = 0;
	private _requests = new Map<number, DecorationRequest>();
	private _resolver = new Map<number, DeferredPromise<DecorationData>>();

	private _timer: Timeout | undefined;

	constructor(
		private readonly _proxy: ExtHostDecorationsShape,
		private readonly _handle: number
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_proxy=${_proxy},_handle=${_handle})`);
		//
	}

	enqueue(uri: URI, token: CancellationToken): Promise<DecorationData> {
		const id = ++this._idPool;

		const defer = new DeferredPromise<DecorationData>();
		this._requests.set(id, { id, uri });
		this._resolver.set(id, defer);
		this._processQueue();

		const sub = token.onCancellationRequested(() => {
			this._requests.delete(id);
			this._resolver.delete(id);
			defer.error(new CancellationError());
		});
		return defer.p.finally(() => sub.dispose());
	}

	private _processQueue(): void {
		if (this._timer !== undefined) {
			consoleObservableLogger.debug('>>> Entering _processQueue()');
			// already queued
			return;
		}
		this._timer = setTimeout(() => {
			// make request
			const requests = this._requests;
			const resolver = this._resolver;
			this._proxy.$provideDecorations(this._handle, [...requests.values()], CancellationToken.None).then(data => {
				for (const [id, defer] of resolver) {
					defer.complete(data[id]);
				}
			});

			// reset
			this._requests = new Map();
			this._resolver = new Map();
			this._timer = undefined;
		}, 0);
	}
}

@extHostNamedCustomer(MainContext.MainThreadDecorations)
export class MainThreadDecorations implements MainThreadDecorationsShape {

	private readonly _provider = new Map<number, [Emitter<URI[]>, IDisposable]>();
	private readonly _proxy: ExtHostDecorationsShape;

	constructor(
		context: IExtHostContext,
		@IDecorationsService private readonly _decorationsService: IDecorationsService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(context=${context},_decorationsService=${_decorationsService})`);
		this._proxy = context.getProxy(ExtHostContext.ExtHostDecorations);
		consoleObservableLogger.debug(`<<< Exiting constructor(context=${context},_decorationsService=${_decorationsService})`);
	}

	dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._provider.forEach(value => dispose(value));
		this._provider.clear();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	$registerDecorationProvider(handle: number, label: string): void {
		const emitter = new Emitter<URI[]>();
		consoleObservableLogger.debug(`$registerDecorationProvider(handle=${handle},label=${label}): emitter → ${emitter}`);
		const queue = new DecorationRequestsQueue(this._proxy, handle);
		const registration = this._decorationsService.registerDecorationsProvider({
			label,
			onDidChange: emitter.event,
			provideDecorations: async (uri, token): Promise<IDecorationData | undefined> => {
				consoleObservableLogger.debug(`>>> Entering $registerDecorationProvider(handle=${handle},label=${label})`);
				const data = await queue.enqueue(uri, token);
				if (!data) {
					consoleObservableLogger.debug(`$registerDecorationProvider(handle=${handle},label=${label}): data → ${data}`);
					return undefined;
				}
				const [bubble, tooltip, letter, themeColor] = data;
				return {
					weight: 10,
					bubble: bubble ?? false,
					color: themeColor?.id,
					tooltip,
					letter
				};
			}
		});
		this._provider.set(handle, [emitter, registration]);
	}

	$onDidChange(handle: number, resources: UriComponents[]): void {
		const provider = this._provider.get(handle);
		consoleObservableLogger.debug(`$onDidChange(handle=${handle},resources=${resources}): provider → ${provider}`);
		if (provider) {
			consoleObservableLogger.debug(`>>> Entering $onDidChange(handle=${handle},resources=${resources})`);
			const [emitter] = provider;
			emitter.fire(resources && resources.map(r => URI.revive(r)));
			consoleObservableLogger.debug(`<<< Exiting $onDidChange(handle=${handle},resources=${resources})`);
		}
	}

	$unregisterDecorationProvider(handle: number): void {
		const provider = this._provider.get(handle);
		consoleObservableLogger.debug(`$unregisterDecorationProvider(handle=${handle}): provider → ${provider}`);
		if (provider) {
			consoleObservableLogger.debug(`>>> Entering $unregisterDecorationProvider(handle=${handle})`);
			dispose(provider);
			this._provider.delete(handle);
			consoleObservableLogger.debug(`<<< Exiting $unregisterDecorationProvider(handle=${handle})`);
		}
	}
}
