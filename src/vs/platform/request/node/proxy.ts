consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse as parseUrl, Url } from 'url';
import { isBoolean } from '../../../base/common/types.js';

export type Agent = any;

function getSystemProxyURI(requestURL: Url, env: typeof process.env): string | null {
	if (requestURL.protocol === 'http:') {
		consoleObservableLogger.debug(`>>> Entering getSystemProxyURI(requestURL=${requestURL},env=${env})`);
		consoleObservableLogger.debug(`<<< Exiting getSystemProxyURI(requestURL=${requestURL},env=${env})`);
		return env.HTTP_PROXY || env.http_proxy || null;
	} else if (requestURL.protocol === 'https:') {
		return env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || null;
	}

	return null;
}

export interface IOptions {
	proxyUrl?: string;
	strictSSL?: boolean;
}

export async function getProxyAgent(rawRequestURL: string, env: typeof process.env, options: IOptions = {}): Promise<Agent> {
	const requestURL = parseUrl(rawRequestURL);
	consoleObservableLogger.debug(`getProxyAgent(rawRequestURL=${rawRequestURL},env=${env},options=${options}): requestURL → ${requestURL}`);
	const proxyURL = options.proxyUrl || getSystemProxyURI(requestURL, env);
	consoleObservableLogger.debug(`getProxyAgent(rawRequestURL=${rawRequestURL},env=${env},options=${options}): proxyURL → ${proxyURL}`);

	if (!proxyURL) {
		consoleObservableLogger.debug(`>>> Entering getProxyAgent(rawRequestURL=${rawRequestURL},env=${env},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getProxyAgent(rawRequestURL=${rawRequestURL},env=${env},options=${options})`);
		return null;
	}

	const proxyEndpoint = parseUrl(proxyURL);
	consoleObservableLogger.debug(`getProxyAgent(rawRequestURL=${rawRequestURL},env=${env},options=${options}): proxyEndpoint → ${proxyEndpoint}`);

	if (!/^https?:$/.test(proxyEndpoint.protocol || '')) {
		return null;
	}

	const opts = {
		host: proxyEndpoint.hostname || '',
		port: (proxyEndpoint.port ? +proxyEndpoint.port : 0) || (proxyEndpoint.protocol === 'https' ? 443 : 80),
		auth: proxyEndpoint.auth,
		rejectUnauthorized: isBoolean(options.strictSSL) ? options.strictSSL : true,
	};

	if (requestURL.protocol === 'http:') {
		const { default: mod } = await import('http-proxy-agent');
		return new mod.HttpProxyAgent(proxyURL, opts);
	} else {
		const { default: mod } = await import('https-proxy-agent');
		return new mod.HttpsProxyAgent(proxyURL, opts);
	}
}
