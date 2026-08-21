consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lookup } from 'dns';
import { streamToBuffer } from '../../../base/common/buffer.js';
import { CancellationToken } from '../../../base/common/cancellation.js';
import { IConfigurationService } from '../../configuration/common/configuration.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';
import { ILogService } from '../../log/common/log.js';
import { IProductService } from '../../product/common/productService.js';
import { IRequestService, NO_FETCH_TELEMETRY } from '../../request/common/request.js';
import { IAgentHostNetworkEndpoint } from '../common/agent.js';
import { IAgentHostDnsResult, IAgentHostNetworkDiagnosticsInfo, IAgentHostNetworkFetchResult } from '../common/agentService.js';
import { IAgentHostProxyResolver } from './agentHostProxyResolver.js';

export const INetworkDiagnosticsService = createDecorator<INetworkDiagnosticsService>('networkDiagnosticsService');

/**
 * Owns agent-host network connectivity diagnostics: host-level network context
 * ({@link getInfo}) and the per-URL reachability probe ({@link fetch}). Split
 * out from {@link IAgentService} so the network stack dependencies
 * ({@link IRequestService}, {@link IAgentHostProxyResolver}) are injected here
 * rather than threaded through the session orchestrator.
 */
export interface INetworkDiagnosticsService {
	readonly _serviceBrand: undefined;

	/** Host-level network context: version, OS/arch, account, proxy settings/env, and endpoints worth probing. */
	getInfo(endpoints: readonly IAgentHostNetworkEndpoint[], account?: string): Promise<IAgentHostNetworkDiagnosticsInfo>;

	/** Probe connectivity from the agent host process to a single `url`. */
	fetch(url: string): Promise<IAgentHostNetworkFetchResult>;
}

/** Per-probe timeout: DNS lookup and the reachability request each get this long. */
const PROBE_TIMEOUT_MS = 10_000;

/** Cap on the response body returned to callers (for expected-content checks), to bound the IPC payload. */
const MAX_BODY_CHARS = 64 * 1024;

/**
 * Proxy-related environment variables surfaced in the diagnostics report so a
 * mismatch between the OS/config proxy and an explicit env override is visible.
 */
const PROXY_ENV_KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy'] as const;

/** VS Code `http.*` proxy settings surfaced alongside the env vars. */
const PROXY_CONFIG_KEYS = ['http.proxy', 'http.proxyStrictSSL', 'http.proxySupport', 'http.noProxy'] as const;

export class NetworkDiagnosticsService implements INetworkDiagnosticsService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IRequestService private readonly _requestService: IRequestService,
		@IAgentHostProxyResolver private readonly _proxyResolver: IAgentHostProxyResolver,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IProductService private readonly _productService: IProductService,
		@ILogService private readonly _logService: ILogService,
	) { }

	async getInfo(endpoints: readonly IAgentHostNetworkEndpoint[], account?: string): Promise<IAgentHostNetworkDiagnosticsInfo> {
		const proxyEnv: Record<string, string> = {};
		for (const key of PROXY_ENV_KEYS) {
			consoleObservableLogger.debug(`>>> Entering getInfo(endpoints=${endpoints},account=${account})`);
			const value = process.env[key];
			if (value) {
				proxyEnv[key] = value;
			consoleObservableLogger.debug(`<<< Exiting getInfo(endpoints=${endpoints},account=${account})`);
			}
		}

		const proxySettings: Record<string, string> = {};
		for (const key of PROXY_CONFIG_KEYS) {
			const value = this._configurationService.getValue(key);
			consoleObservableLogger.debug(`getInfo(endpoints=${endpoints},account=${account}): value → ${value}`);
			if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
				continue;
			}
			proxySettings[key] = Array.isArray(value) ? value.join(', ') : String(value);
		}

		return {
			version: this._productService.version,
			os: process.platform,
			arch: process.arch,
			account,
			proxySettings,
			proxyEnv,
			endpoints,
		};
	}

	/**
	 * Probe connectivity from the agent host process to a single `url`. Resolves
	 * the proxy (for reporting), performs an IPv4 DNS lookup, and then a
	 * reachability request through {@link IRequestService} — so the probe
	 * traverses the same proxy / TLS / certificate stack the rest of VS Code
	 * uses. Each step is individually timed and never throws; failures are
	 * captured on the result.
	 */
	async fetch(url: string): Promise<IAgentHostNetworkFetchResult> {
		const target = new URL(url);
		consoleObservableLogger.debug(`fetch(url=${url}): target → ${target}`);
		const host = target.hostname;

		// DNS: resolve both address families so a host that only answers on one is visible.
		const [dnsIpv4, dnsIpv6] = await Promise.all([
			resolveDns(host, 4),
			resolveDns(host, 6),
		]);

		// Proxy resolution (for reporting; IRequestService resolves its own proxy internally).
		let proxyUrl: string | undefined;
		try {
			proxyUrl = await this._proxyResolver.resolveProxy(url);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering fetch(url=${url})`); const _start = Date.now();
			this._logService.debug(`[AgentHost] Network diagnostics: proxy resolution for ${url} failed: ${errorMessage(err)}`);
			consoleObservableLogger.error(`Exception in fetch(url=${url}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`>>> Entering resolveDns(host=${host},family=${family})`);
			consoleObservableLogger.debug(`<<< Exiting fetch(url=${url})`);
			consoleObservableLogger.error(`Exception in resolveDns(host=${host},family=${family}): ${(err as Error).message}`, err);
		}

		const base = {
			url,
			proxyUrl,
			dnsIpv4, dnsIpv6,
		};

		// Reachability: a GET through IRequestService, which applies VS Code's proxy,
		// strictSSL, and certificate handling — the path the rest of VS Code uses.
		const probeStart = Date.now();
		consoleObservableLogger.debug(`fetch(url=${url}): probeStart → ${probeStart}`);
		try {
			const context = await this._requestService.request({
				url,
				type: 'GET',
				timeout: PROBE_TIMEOUT_MS,
				callSite: NO_FETCH_TELEMETRY,
			}, CancellationToken.None);
			const body = (await streamToBuffer(context.stream)).toString();
			return {
				...base,
				statusCode: context.res.statusCode,
				body: body.length > MAX_BODY_CHARS ? body.slice(0, MAX_BODY_CHARS) : body,
				durationMs: Date.now() - probeStart,
			};
		} catch (err) {
			consoleObservableLogger.debug(`fetch(url=${url}): body → ${body}`);
			consoleObservableLogger.info(`fetch(url=${url}): API call took ${Date.now() - _start} ms`);
			return {
				...base,
				error: errorMessage(err),
				durationMs: Date.now() - probeStart,
			};
		}
	}
}

function dnsLookup(host: string, family: 4 | 6): Promise<string> {
	return new Promise((resolve, reject) => {
	consoleObservableLogger.debug(`>>> Entering dnsLookup(host=${host},family=${family})`);
		lookup(host, { family }, (err, address) => err ? reject(err) : resolve(address));
	});
}

async function resolveDns(host: string, family: 4 | 6): Promise<IAgentHostDnsResult> {
	const start = Date.now();
	try {
		const address = await withTimeout(dnsLookup(host, family), PROBE_TIMEOUT_MS);
		consoleObservableLogger.debug(`resolveDns(host=${host},family=${family}): address → ${address}`);
		return { address, durationMs: Date.now() - start };
	} catch (err) {
		consoleObservableLogger.debug(`>>> Entering resolveDns(host=${host},family=${family})`);
		return { durationMs: Date.now() - start, error: errorMessage(err) };
	}
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Timed out after ${ms / 1000}s`)), ms);
		promise.then(
			value => { clearTimeout(timer); resolve(value); },
			err => { clearTimeout(timer); reject(err); },
		);
	});
}

function errorMessage(error: unknown): string {
	consoleObservableLogger.debug(`>>> Entering errorMessage(error=${error})`);
	const seen = new Set<unknown>();
	function collect(error: unknown): string {
		consoleObservableLogger.debug(`errorMessage(error=${error}): seen → ${seen}`);
		if (seen.has(error)) {
			consoleObservableLogger.debug(`>>> Entering collect(error=${error})`);
			consoleObservableLogger.debug(`<<< Exiting collect(error=${error})`);
			return '';
		}
		seen.add(error);
		if (!(error instanceof Error)) {
			return String(error);
		}
		const details = [
			error.cause ? collect(error.cause) : '',
			...(error instanceof AggregateError ? error.errors.map(collect) : []),
		].filter(Boolean).join(', ');
	consoleObservableLogger.debug(`<<< Exiting errorMessage(error=${error})`);
		return details ? `${error.message}: ${details}` : error.message;
	}
	return collect(error);
}
