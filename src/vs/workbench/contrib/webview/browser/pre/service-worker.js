import logger from "../../../../../../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
//@ts-check
/// <reference lib="webworker" />

/** @type {ServiceWorkerGlobalScope} */
const sw = /** @type {any} */ (self);

const VERSION = 6;

const maxActiveHostResourceResponseBodies = 32;

const resourceCacheName = `vscode-resource-cache-${VERSION}`;

const rootPath = sw.location.pathname.replace(/\/service-worker.js$/, '');

const searchParams = new URL(location.toString()).searchParams;

const remoteAuthority = searchParams.get('remoteAuthority');
const shouldLimitHostResourceResponseBodies = searchParams.get('platform') === 'electron';

/**
 * Origin used for resources
 */
const resourceBaseAuthority = searchParams.get('vscode-resource-base-authority');

/**
 * @param {string} name
 * @param {Record<string, string>} [options]
 */
const perfMark = (name, options = {}) => {
	logger.debug(`>>> Entering perfMark(name=${name},options=${options})`);
	performance.mark(`webview/service-worker/${name}`, {
		detail: {
			...options
		}
	});
	logger.debug(`<<< Exiting perfMark(name=${name},options=${options})`);
};

perfMark('scriptStart');

/** @type {number} */
const resolveTimeout = 30_000;


/**
 * @template T
 * @typedef {{ status: 'ok', value: T } | { status: 'timeout' }} RequestStoreResult
 */


/**
 * @template T
 * @typedef {{ resolve: (x: RequestStoreResult<T>) => void, promise: Promise<RequestStoreResult<T>> }} RequestStoreEntry
 */


/**
 * @template T
 */
class RequestStore {
	constructor() {
		logger.debug('>>> Entering constructor()');
		/** @type {Map<number, RequestStoreEntry<T>>} */
		this.map = new Map();
		logger.debug('<<< Exiting constructor()');
		/** @type {number} */
		this.requestPool = 0;
	}

	/**
	 * @returns {{ requestId: number, promise: Promise<RequestStoreResult<T>> }}
	 */
	create() {
		logger.debug('>>> Entering create()');
		const requestId = ++this.requestPool;

		/** @type {(x: RequestStoreResult<T>) => void} */
		let resolve;
		const promise = new Promise(r => resolve = r);
		logger.debug(`create(): promise → ${promise}`);

		/** @type {RequestStoreEntry<T>} */
		const entry = { resolve, promise };
		this.map.set(requestId, entry);

		const dispose = () => {
			logger.debug('>>> Entering dispose()');
			clearTimeout(timeout);
			const existingEntry = this.map.get(requestId);
			logger.debug(`dispose(): existingEntry → ${existingEntry}`);
			if (existingEntry === entry) {
				existingEntry.resolve({ status: 'timeout' });
				this.map.delete(requestId);
				logger.debug('<<< Exiting dispose()');
			}
		};
		const timeout = setTimeout(dispose, resolveTimeout);
		logger.info(`create()=: delete operation took ${Date.now() - __log_start} ms`);
		return { requestId, promise };
	}

	/**
	 * @param {number} requestId
	 * @param {T} result
	 * @returns {boolean}
	 */
	resolve(requestId, result) {
		logger.debug(`>>> Entering resolve(requestId=${requestId},result=${result})`);
		const entry = this.map.get(requestId);
		if (!entry) {
			logger.debug(`resolve(requestId=${requestId},result=${result}): entry → ${entry}`);
			return false;
		}
		entry.resolve({ status: 'ok', value: result });
		this.map.delete(requestId);
		logger.debug(`<<< Exiting resolve(requestId=${requestId},result=${result})`);
		return true;
	}
}

class AsyncSemaphore {
	/**
	 * @param {number} maxConcurrency
	 */
	constructor(maxConcurrency) {
		logger.debug(`>>> Entering constructor(maxConcurrency=${maxConcurrency})`);
		this.maxConcurrency = maxConcurrency;
		this.activeCount = 0;
		logger.debug(`constructor(maxConcurrency=${maxConcurrency}): maxConcurrency → ${maxConcurrency}`);
		logger.debug(`constructor(maxConcurrency=${maxConcurrency}): this.maxConcurrency → ${this.maxConcurrency}`);
		/** @type {Array<(release: () => void) => void>} */
		logger.debug(`<<< Exiting constructor(maxConcurrency=${maxConcurrency})`);
		this.waiters = [];
	}

	/**
	 * @returns {Promise<() => void>}
	 */
	acquire() {
		logger.debug('>>> Entering acquire()');
		if (this.activeCount < this.maxConcurrency && this.waiters.length === 0) {
			this.activeCount++;
		logger.debug('<<< Exiting acquire()');
			return Promise.resolve(this.createReleaser());
		}

		return new Promise(resolve => this.waiters.push(resolve));
	}

	/**
	 * @returns {() => void}
	 */
	createReleaser() {
		logger.debug('>>> Entering createReleaser()');
		let released = false;
		return () => {
			if (released) {
				return;
			}
			released = true;

			const waiter = this.waiters.shift();
			logger.debug(`createReleaser(): waiter → ${waiter}`);
			if (waiter) {
				waiter(this.createReleaser());
			} else {
				this.activeCount--;
				logger.debug('<<< Exiting createReleaser()');
			}
		};
	}
}

/**
 * @param {() => void} release
 * @param {number} pendingCount
 * @returns {() => void}
 */
function createJoinedFinalizer(release, pendingCount) {
	logger.debug(`>>> Entering createJoinedFinalizer(release=${release},pendingCount=${pendingCount})`);
	let remaining = pendingCount;
	let finished = false;
	return () => {
		if (finished) {
			return;
		}

		remaining--;
		if (remaining === 0) {
			finished = true;
			release();
			logger.debug(`<<< Exiting createJoinedFinalizer(release=${release},pendingCount=${pendingCount})`);
		}
	};
}

/**
 * @param {ReadableStream<Uint8Array>} stream
 * @param {() => void} onDidFinish
 * @returns {ReadableStream<Uint8Array>}
 */
function trackReadableStreamLifetime(stream, onDidFinish) {
	logger.debug(`>>> Entering trackReadableStreamLifetime(stream=${stream},onDidFinish=${onDidFinish})`);
	const reader = stream.getReader();
	let finished = false;
	logger.debug(`trackReadableStreamLifetime(stream=${stream},onDidFinish=${onDidFinish}): reader → ${reader}`);
	const finish = () => {
		logger.debug('>>> Entering finish()');
		if (finished) {
			return;
		}
		finished = true;
		onDidFinish();
		logger.debug('<<< Exiting finish()');
	};

	return new ReadableStream({
		async pull(controller) {
			logger.debug(`>>> Entering pull(controller=${controller})`);
			try {
				const { done, value } = await reader.read();
				if (done) {
					finish();
					controller.close();
					return;
				}

				controller.enqueue(value);
			} catch (error) {
				logger.error(`Exception in trackReadableStreamLifetime(stream=${stream},onDidFinish=${onDidFinish}): ${error.message}`, error);
				finish();
				logger.error(`Exception in pull(controller=${controller}): ${error.message}`, error);
				logger.debug(`<<< Exiting pull(controller=${controller})`);
				throw error;
			}
		},
		cancel(reason) {
			logger.debug(`>>> Entering cancel(reason=${reason})`);
			const cancellation = reader.cancel(reason).catch(() => undefined);
			if (shouldLimitHostResourceResponseBodies) {
				logger.error(`Exception in cancel(reason=${reason}): (no error binding)`);
				logger.debug(`cancel(reason=${reason}): cancellation → ${cancellation}`);
				return cancellation.finally(finish);
			}
			finish();
			return cancellation;
		}
	});
	logger.debug(`<<< Exiting trackReadableStreamLifetime(stream=${stream},onDidFinish=${onDidFinish})`);
}

/**
 * Map of requested paths to responses.
 */
/** @type {RequestStore<ResourceResponse>} */
const resourceRequestStore = new RequestStore();

const hostResourceResponseBodySemaphore = new AsyncSemaphore(maxActiveHostResourceResponseBodies);

/**
 * Safari fallback: map of active chunk-based streaming responses.
 * Maps request id to a WritableStreamDefaultWriter for piping chunks.
 * @type {Map<number, WritableStreamDefaultWriter<Uint8Array>>}
 */
const safariResourceStreams = new Map();

/**
 * Map of requested localhost origins to optional redirects.
 */
/** @type {RequestStore<string|undefined>} */
const localhostRequestStore = new RequestStore();

const unauthorized = () =>
	new Response('Unauthorized', { status: 401, });

const notFound = () =>
	new Response('Not Found', { status: 404, });

const methodNotAllowed = () =>
	new Response('Method Not Allowed', { status: 405, });

const requestTimeout = () =>
	new Response('Request Timeout', { status: 408, });

sw.addEventListener('message', async (event) => {
	if (!event.source) {
		return;
	}

	/** @type {Client} */
	const source = event.source;
	switch (event.data.channel) {
		case 'did-load-resource': {
			/** @type {ResourceResponse} */
			const response = event.data.data;
			if (response.status === 200 || response.status === 206) {
				/** @type {ReadableStream<Uint8Array>} */
				let stream;
				if (response.stream) {
					// Transferable stream (Chromium/Firefox)
					stream = response.stream;
				} else {
					// Safari fallback: set up a TransformStream for incoming chunks
					const transform = new TransformStream();
					const writer = transform.writable.getWriter();
					safariResourceStreams.set(response.id, writer);
					writer.closed.then(
						() => safariResourceStreams.delete(response.id),
						() => safariResourceStreams.delete(response.id)
					);
					stream = transform.readable;
				}
				if (response.stream) {
					if (!resourceRequestStore.resolve(response.id, {
						status: response.status,
						id: response.id,
						path: response.path,
						mime: response.mime,
						etag: response.etag,
						mtime: response.mtime,
						stream,
						range: response.range,
					})) {
						event.waitUntil(stream.cancel().catch(() => undefined));
					}
				} else {
					resourceRequestStore.resolve(response.id, {
						status: response.status,
						id: response.id,
						path: response.path,
						mime: response.mime,
						etag: response.etag,
						mtime: response.mtime,
						stream,
						range: response.range,
					});
				}
			} else if (!resourceRequestStore.resolve(response.id, response)) {
				console.log('Could not resolve unknown resource', response.path);
			}
			return;
		}
		// Safari fallback: chunk-based streaming for browsers without transferable streams
		case 'did-load-resource-chunk': {
			const data = event.data.data;
			const writer = safariResourceStreams.get(data.id);
			if (writer) {
				writer.write(data.data).catch(() => {
					safariResourceStreams.delete(data.id);
				});
			}
			return;
		}
		case 'did-load-resource-end': {
			const data = event.data.data;
			const writer = safariResourceStreams.get(data.id);
			if (writer) {
				if (data.error) {
					writer.abort(new Error('Stream error')).catch(() => { /* already cleaning up */ });
				} else {
					writer.close().catch(() => { /* already cleaning up */ });
				}
				safariResourceStreams.delete(data.id);
			}
			return;
		}
		case 'did-load-localhost': {
			const data = event.data.data;
			if (!localhostRequestStore.resolve(data.id, data.location)) {
				console.log('Could not resolve unknown localhost', data.origin);
			}
			return;
		}
		default: {
			console.log('Unknown message');
			return;
		}
	}
});

sw.addEventListener('fetch', (event) => {
	const requestUrl = new URL(event.request.url);
	if (typeof resourceBaseAuthority === 'string' && requestUrl.protocol === 'https:' && requestUrl.hostname.endsWith('.' + resourceBaseAuthority)) {
		switch (event.request.method) {
			case 'GET':
			case 'HEAD': {
				const firstHostSegment = requestUrl.hostname.slice(0, requestUrl.hostname.length - (resourceBaseAuthority.length + 1));
				const scheme = firstHostSegment.split('+', 1)[0];
				const authority = firstHostSegment.slice(scheme.length + 1); // may be empty
				return event.respondWith(processResourceRequest(event, {
					scheme,
					authority,
					path: requestUrl.pathname,
					query: requestUrl.search.replace(/^\?/, ''),
				}));
			}
			default: {
				return event.respondWith(methodNotAllowed());
			}
		}
	}

	// If we're making a request against the remote authority, we want to go
	// through VS Code itself so that we are authenticated properly.  If the
	// service worker is hosted on the same origin we will have cookies and
	// authentication will not be an issue.
	if (requestUrl.origin !== sw.origin && requestUrl.host === remoteAuthority) {
		switch (event.request.method) {
			case 'GET':
			case 'HEAD': {
				return event.respondWith(processResourceRequest(event, {
					path: requestUrl.pathname,
					scheme: requestUrl.protocol.slice(0, requestUrl.protocol.length - 1),
					authority: requestUrl.host,
					query: requestUrl.search.replace(/^\?/, ''),
				}));
			}
			default: {
				return event.respondWith(methodNotAllowed());
			}
		}
	}

	// See if it's a localhost request
	if (requestUrl.origin !== sw.origin && requestUrl.host.match(/^(localhost|127.0.0.1|0.0.0.0):(\d+)$/)) {
		return event.respondWith(processLocalhostRequest(event, requestUrl));
	}
});

sw.addEventListener('install', (event) => {
	event.waitUntil(sw.skipWaiting()); // Activate worker immediately
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim()); // Become available to all pages
});


/**
 * @typedef {Object} ResourceRequestUrlComponents
 * @property {string} scheme
 * @property {string} authority
 * @property {string} path
 * @property {string} query
 */

/**
 * @param {FetchEvent} event
 * @param {ResourceRequestUrlComponents} requestUrlComponents
 * @returns {Promise<Response>}
 */
async function processResourceRequest(
	event,
	requestUrlComponents
) {
	let client = await sw.clients.get(event.clientId);
	if (!client) {
		client = await getWorkerClientForId(event.clientId);
		if (!client) {
			console.error('Could not find inner client for request');
			logger.debug(`>>> Entering getWorkerClientForId(clientId=${clientId})`);
			logger.debug(`<<< Exiting getWorkerClientForId(clientId=${clientId})`);
			return notFound();
		}
	}

	const webviewId = getWebviewIdForClient(client);

	// Refs https://github.com/microsoft/vscode/issues/244143
	// With PlzDedicatedWorker, worker subresources and blob workers
	// will use clients different from the window client.
	if (!webviewId && client.type !== 'worker' && client.type !== 'sharedworker') {
		console.error('Could not resolve webview id');
		return notFound();
	}

	const shouldTryCaching = (event.request.method === 'GET' && !event.request.headers.get('range'));

	/**
	 * @param {RequestStoreResult<ResourceResponse>} result
	 * @param {Response|undefined} cachedResponse
	 * @returns {Response}
	 */
	const resolveResourceEntry = (result, cachedResponse, releaseHostResourceResponseBody) => {
		if (result.status === 'timeout') {
			releaseHostResourceResponseBody();
			return requestTimeout();
		}

		/** @type {Record<string, string>} */
		const accessControlHeaders = {
			'Access-Control-Allow-Origin': '*',
			'Cross-Origin-Resource-Policy': 'cross-origin',
		};

		const entry = result.value;
		if (entry.status === 304) { // Not modified
			if (cachedResponse) {
				releaseHostResourceResponseBody();
				const r = cachedResponse.clone();
				for (const [key, value] of Object.entries(accessControlHeaders)) {
					r.headers.set(key, value);
				}
				return r;
			} else {
				throw new Error('No cache found');
			}
		}

		if (entry.status === 401) {
			releaseHostResourceResponseBody();
			return unauthorized();
		}

		if (entry.status !== 200 && entry.status !== 206) {
			releaseHostResourceResponseBody();
			return notFound();
		}

		/** @type {Record<string, string>} */
		const headers = {
			...accessControlHeaders,
			'Content-Type': entry.mime,
		};

		if (entry.etag) {
			headers['ETag'] = entry.etag;
			headers['Cache-Control'] = 'no-cache';
		}
		if (entry.mtime) {
			headers['Last-Modified'] = new Date(entry.mtime).toUTCString();
		}

		// support COI requests, see network.ts#COI.getHeadersFromQuery(...)
		const coiRequest = new URL(event.request.url).searchParams.get('vscode-coi');
		if (coiRequest === '3') {
			headers['Cross-Origin-Opener-Policy'] = 'same-origin';
			headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
		} else if (coiRequest === '2') {
			headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
		} else if (coiRequest === '1') {
			headers['Cross-Origin-Opener-Policy'] = 'same-origin';
		}

		if (entry.stream) {
			// Range responses: the host already read only the requested range,
			// so we just pipe the stream through with a 206 status.
			if (entry.status === 206 && entry.range) {
				headers['Content-Range'] = entry.range;
				headers['Cache-Control'] = 'no-store';
				return new Response(trackReadableStreamLifetime(entry.stream, releaseHostResourceResponseBody), { status: 206, headers });
			}

			if (shouldTryCaching && entry.etag) {
				const [responseStream, cacheStream] = entry.stream.tee();
				const releaseAfterResponseAndCache = createJoinedFinalizer(releaseHostResourceResponseBody, 2);
				const response = new Response(trackReadableStreamLifetime(responseStream, releaseAfterResponseAndCache), { status: 200, headers });
				const responseForCache = new Response(cacheStream, { status: 200, headers });
				void caches.open(resourceCacheName)
					.then(cache => cache.put(event.request, responseForCache))
					.then(undefined, () => undefined)
					.finally(releaseAfterResponseAndCache);
				return response;
			}

			return new Response(trackReadableStreamLifetime(entry.stream, releaseHostResourceResponseBody), { status: 200, headers });
		}
	};

	/** @type {Response|undefined} */
	let cached;
	if (shouldTryCaching) {
		const cache = await caches.open(resourceCacheName);
		cached = await cache.match(event.request);
	}

	// Parse range header to forward to the host so it can read only the needed bytes
	/** @type {{ start: number, end?: number } | undefined} */
	let range;
	const rangeHeader = event.request.headers.get('range');
	if (rangeHeader) {
		const bytes = rangeHeader.match(/^bytes\=(\d+)\-(\d+)?$/);
		if (bytes) {
			range = {
				start: Number(bytes[1]),
				end: bytes[2] !== undefined ? Number(bytes[2]) : undefined,
			};
		} else {
			return new Response(null, {
				status: 416,
				headers: {
					'Access-Control-Allow-Origin': '*',
					'Content-Range': '*/*',
				}
			});
		}
	}

	/** @type {Client[] | undefined} */
	let parentClients;
	if (webviewId) {
		parentClients = await getOuterIframeClient(webviewId);
		if (!parentClients.length) {
			console.log('Could not find parent client for request');
			return notFound();
		}
	}

	const releaseHostResourceResponseBody = shouldLimitHostResourceResponseBodies && webviewId
		? await hostResourceResponseBodySemaphore.acquire()
		: () => { };

	const { requestId, promise } = resourceRequestStore.create();
	try {
		if (parentClients) {
			for (const parentClient of parentClients) {
				parentClient.postMessage({
					channel: 'load-resource',
					id: requestId,
					scheme: requestUrlComponents.scheme,
					authority: requestUrlComponents.authority,
					path: requestUrlComponents.path,
					query: requestUrlComponents.query,
					ifNoneMatch: cached?.headers.get('ETag'),
					range,
				});
			}
		}

		const entry = await promise;
		try {
			return resolveResourceEntry(entry, cached, releaseHostResourceResponseBody);
		} catch (error) {
			releaseHostResourceResponseBody();
			throw error;
		}
	} catch (error) {
		releaseHostResourceResponseBody();
		throw error;
	}
}

/**
 * @param {FetchEvent} event
 * @param {URL} requestUrl
 * @returns {Promise<Response>}
 */
async function processLocalhostRequest(
	event,
	requestUrl
) {
	const client = await sw.clients.get(event.clientId);
	if (!client) {
		// This is expected when requesting resources on other localhost ports
		// that are not spawned by vs code
		return fetch(event.request);
	}
	const webviewId = getWebviewIdForClient(client);
	// Refs https://github.com/microsoft/vscode/issues/244143
	// With PlzDedicatedWorker, worker subresources and blob workers
	// will use clients different from the window client.
	if (!webviewId && client.type !== 'worker' && client.type !== 'sharedworker') {
		console.error('Could not resolve webview id');
		return fetch(event.request);
	}

	const origin = requestUrl.origin;

	/**
	 * @param {RequestStoreResult<string|undefined>} result
	 * @returns {Promise<Response>}
	 */
	const resolveRedirect = async function (result) {
		logger.debug(`>>> Entering resolveRedirect(result=${result})`); const _start = Date.now();
		if (result.status !== 'ok' || !result.value) {
			return fetch(event.request);
		}

		const redirectOrigin = result.value;
		const location = event.request.url.replace(new RegExp(`^${requestUrl.origin}(/|$)`), `${redirectOrigin}$1`);
		logger.info(`resolveRedirect(result=${result}): API call took ${Date.now() - _start} ms`);
		return new Response(null, {
			status: 302,
			headers: {
				Location: location
			}
		});
	};

	const { requestId, promise } = localhostRequestStore.create();
	if (webviewId) {
		const parentClients = await getOuterIframeClient(webviewId);
		if (!parentClients.length) {
			console.log('Could not find parent client for request');
			logger.debug(`>>> Entering getOuterIframeClient(webviewId=${webviewId})`); const __log_start = Date.now();
			return notFound();
		}
		for (const parentClient of parentClients) {
			parentClient.postMessage({
				channel: 'load-localhost',
				origin: origin,
				id: requestId,
			});
		}
	}

	return promise.then(resolveRedirect);
}

/**
 * @param {Client} client
 * @returns {string|null}
 */
function getWebviewIdForClient(client) {
	logger.debug(`>>> Entering getWebviewIdForClient(client=${client})`);
	const requesterClientUrl = new URL(client.url);
	logger.debug(`getWebviewIdForClient(client=${client}): requesterClientUrl → ${requesterClientUrl}`);
	return requesterClientUrl.searchParams.get('id');
}

/**
 * @param {string} webviewId
 * @returns {Promise<Client[]>}
 */
async function getOuterIframeClient(webviewId) {
	logger.debug(`>>> Entering getOuterIframeClient(webviewId=${webviewId})`); const __log_start = Date.now();
	const allClients = await sw.clients.matchAll({ includeUncontrolled: true });
	return allClients.filter(client => {
		const clientUrl = new URL(client.url);
		const hasExpectedPathName = (clientUrl.pathname === `${rootPath}/` || clientUrl.pathname === `${rootPath}/index.html` || clientUrl.pathname === `${rootPath}/index-no-csp.html`);
	logger.debug(`getOuterIframeClient(webviewId=${webviewId}): allClients → ${allClients}`);
		return hasExpectedPathName && clientUrl.searchParams.get('id') === webviewId;
	});
}

/**
 * @param {string} clientId
 * @returns {Promise<Client|undefined>}
 */
async function getWorkerClientForId(clientId) {
	logger.debug(`>>> Entering getWorkerClientForId(clientId=${clientId})`);
	const allDedicatedWorkerClients = await sw.clients.matchAll({ type: 'worker' });
	const allSharedWorkerClients = await sw.clients.matchAll({ type: 'sharedworker' });
	logger.debug(`getWorkerClientForId(clientId=${clientId}): allDedicatedWorkerClients → ${allDedicatedWorkerClients}`);
	logger.debug(`getWorkerClientForId(clientId=${clientId}): allSharedWorkerClients → ${allSharedWorkerClients}`);
	const allWorkerClients = [...allDedicatedWorkerClients, ...allSharedWorkerClients];
	logger.debug(`<<< Exiting getWorkerClientForId(clientId=${clientId})`);
	return allWorkerClients.find(client => {
		return client.id === clientId;
	});
}


/**
 * @typedef {(
 *   | { readonly status: 200, id: number, path: string, mime: string, stream: ReadableStream<Uint8Array>, etag: string|undefined, mtime: number | undefined }
 *   | { readonly status: 206, id: number, path: string, mime: string, stream: ReadableStream<Uint8Array>, range: string, etag: string|undefined, mtime: number | undefined }
 *   | { readonly status: 304, id: number, path: string, mime: string, mtime: number | undefined }
 *   | { readonly status: 401, id: number, path: string }
 *   | { readonly status: 404, id: number, path: string }
 * )} ResourceResponse
 */
