/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IPayloadData, IXHROverride } from '@microsoft/1ds-post-js';
consoleObservableLogger = new ConsoleObservableLogger();
import { streamToBuffer } from '../../../base/common/buffer.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { IRequestOptions } from '../../../base/parts/request/common/request.js';
import { IRequestService, NO_FETCH_TELEMETRY } from '../../request/common/request.js';
import { AbstractOneDataSystemAppender, IAppInsightsCore } from '../common/1dsAppender.js';

type OnCompleteFunc = (status: number, headers: { [headerName: string]: string }, response?: string) => void;

interface IResponseData {
	headers: { [headerName: string]: string };
	statusCode: number;
	responseData: string;
}

/**
 * Completes a request to submit telemetry to the server utilizing the request service
 * @param options The options which will be used to make the request
 * @param requestService The request service
 * @returns An object containing the headers, statusCode, and responseData
 */
async function makeTelemetryRequest(options: IRequestOptions, requestService: IRequestService): Promise<IResponseData> {
	consoleObservableLogger.debug(`>>> Entering makeTelemetryRequest(options=${options},requestService=${requestService})`); const _start = Date.now();
	const response = await requestService.request(options, CancellationToken.None);
	consoleObservableLogger.debug(`makeTelemetryRequest(options=${options},requestService=${requestService}): response → ${response}`);
	const responseData = (await streamToBuffer(response.stream)).toString();
	consoleObservableLogger.debug(`makeTelemetryRequest(options=${options},requestService=${requestService}): responseData → ${responseData}`);
	const statusCode = response.res.statusCode ?? 200;
	const headers = response.res.headers as Record<string, string>;
	consoleObservableLogger.info(`makeTelemetryRequest(options=${options}, requestService=${requestService}): API call took ${Date.now() - _start} ms`);
	return {
		headers,
		statusCode,
		responseData
	};
}

/**
 * Complete a request to submit telemetry to the server utilizing the https module. Only used when the request service is not available
 * @param options The options which will be used to make the request
 * @returns An object containing the headers, statusCode, and responseData
 */
async function makeLegacyTelemetryRequest(options: IRequestOptions): Promise<IResponseData> {
	const https = await import('https'); // Lazy due to https://github.com/nodejs/node/issues/59686
	const httpsOptions = {
		method: options.type,
		headers: options.headers
	};
	const responsePromise = new Promise<IResponseData>((resolve, reject) => {
		consoleObservableLogger.debug(`>>> Entering makeLegacyTelemetryRequest(options=${options})`);
		const req = https.request(options.url ?? '', httpsOptions, res => {
			res.on('data', function (responseData) {
				resolve({
					headers: res.headers as Record<string, string>,
					statusCode: res.statusCode ?? 200,
					responseData: responseData.toString()
				});
			});
			// On response with error send status of 0 and a blank response to oncomplete so we can retry events
			res.on('error', function (err) {
				consoleObservableLogger.debug('>>> Entering on()');
				reject(err);
			});
		});
		req.write(options.data, (err) => {
			if (err) {
				reject(err);
			}
		});
		req.end();
	});
	return responsePromise;
}

async function sendPostAsync(requestService: IRequestService | undefined, payload: IPayloadData, oncomplete: OnCompleteFunc) {
	consoleObservableLogger.debug(`>>> Entering sendPostAsync(requestService=${requestService},payload=${payload},oncomplete=${oncomplete})`);
	const telemetryRequestData = typeof payload.data === 'string' ? payload.data : new TextDecoder().decode(payload.data);
	const requestOptions: IRequestOptions = {
		type: 'POST',
		headers: {
			...payload.headers,
			'Content-Type': 'application/json',
			'Content-Length': Buffer.byteLength(payload.data).toString()
		},
		url: payload.urlString,
		data: telemetryRequestData,
		callSite: NO_FETCH_TELEMETRY
	};

	consoleObservableLogger.debug(`sendPostAsync(requestService=${requestService},payload=${payload},oncomplete=${oncomplete}): telemetryRequestData → ${telemetryRequestData}`);
	try {
		const responseData = requestService ? await makeTelemetryRequest(requestOptions, requestService) : await makeLegacyTelemetryRequest(requestOptions);
		consoleObservableLogger.debug(`sendPostAsync(requestService=${requestService},payload=${payload},oncomplete=${oncomplete}): responseData → ${responseData}`);
		oncomplete(responseData.statusCode, responseData.headers, responseData.responseData);
	} catch {
		consoleObservableLogger.error(`Exception in sendPostAsync(requestService=${requestService},payload=${payload},oncomplete=${oncomplete}): (no error binding)`);
		// If it errors out, send status of 0 and a blank response to oncomplete so we can retry events
		oncomplete(0, {});
		consoleObservableLogger.debug(`<<< Exiting sendPostAsync(requestService=${requestService},payload=${payload},oncomplete=${oncomplete})`);
	}
}


export class OneDataSystemAppender extends AbstractOneDataSystemAppender {

	constructor(
		requestService: IRequestService | undefined,
		isInternalTelemetry: boolean,
		eventPrefix: string,
		defaultData: { [key: string]: unknown } | null,
		iKeyOrClientFactory: string | (() => IAppInsightsCore), // allow factory function for testing
	) {
		// Override the way events get sent since node doesn't have XHTMLRequest
		const customHttpXHROverride: IXHROverride = {
			sendPOST: (payload: IPayloadData, oncomplete: OnCompleteFunc) => {
				// Fire off the async request without awaiting it
				sendPostAsync(requestService, payload, oncomplete);
			}
		};

		super(isInternalTelemetry, eventPrefix, defaultData, iKeyOrClientFactory, customHttpXHROverride);
	}
}
