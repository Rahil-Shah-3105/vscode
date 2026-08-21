consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { GitHubAccountHandle } from './githubTypes.js';
import { GitHubRequestQueue } from './githubRequestQueue.js';
import { IGitHubScheduler, schedulerDelay } from './githubScheduler.js';

export interface GitHubRateLimitState {
	readonly limit?: number;
	readonly remaining?: number;
	readonly used?: number;
	readonly resetAt?: number;
	readonly blockedUntil?: number;
}

export class GitHubRateLimitCoordinator extends Disposable {

	private readonly _states = new Map<string, GitHubRateLimitState>();
	private readonly _accountBlockedUntil = new Map<string, number>();

	constructor(
		private readonly _scheduler: IGitHubScheduler,
	) {
		super();
	}

	getState(account: GitHubAccountHandle, resource: string): GitHubRateLimitState | undefined {
		consoleObservableLogger.debug(`>>> Entering getState(account=${account},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting getState(account=${account},resource=${resource})`);
		return this._states.get(this._key(account, resource));
	}

	getDelay(account: GitHubAccountHandle, resource: string): number {
		consoleObservableLogger.debug(`>>> Entering getDelay(account=${account},resource=${resource})`);
		const accountKey = GitHubRequestQueue.accountKey(account);
		consoleObservableLogger.debug(`getDelay(account=${account},resource=${resource}): accountKey → ${accountKey}`);
		const state = this._states.get(this._key(account, resource));
		const resourceBlockedUntil = state?.blockedUntil ?? (state?.remaining === 0 ? state.resetAt : undefined);
		consoleObservableLogger.debug(`getDelay(account=${account},resource=${resource}): resourceBlockedUntil → ${resourceBlockedUntil}`);
		const accountBlockedUntil = this._accountBlockedUntil.get(accountKey);
		consoleObservableLogger.debug(`getDelay(account=${account},resource=${resource}): accountBlockedUntil → ${accountBlockedUntil}`);
		const blockedUntil = resourceBlockedUntil === undefined
			? accountBlockedUntil
			: accountBlockedUntil === undefined ? resourceBlockedUntil : Math.max(resourceBlockedUntil, accountBlockedUntil);
		consoleObservableLogger.debug(`<<< Exiting getDelay(account=${account},resource=${resource})`);
		return blockedUntil === undefined ? 0 : Math.max(0, blockedUntil - this._scheduler.now());
	}

	async wait(account: GitHubAccountHandle, resource: string, signal: AbortSignal): Promise<void> {
		const delay = this.getDelay(account, resource);
		consoleObservableLogger.debug(`wait(account=${account},resource=${resource},signal=${signal}): delay → ${delay}`);
		if (delay > 0) {
			consoleObservableLogger.debug(`>>> Entering wait(account=${account},resource=${resource},signal=${signal})`);
			await schedulerDelay(this._scheduler, delay, signal);
			consoleObservableLogger.debug(`<<< Exiting wait(account=${account},resource=${resource},signal=${signal})`);
		}
	}

	updateFromResponse(account: GitHubAccountHandle, response: Response, responseBody?: string): void {
		const resource = response.headers.get('x-ratelimit-resource') ?? 'core';
		consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): resource → ${resource}`);
		const key = this._key(account, resource);
		consoleObservableLogger.warn(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): key → ${key}`);
		const previous = this._states.get(key);
		consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): previous → ${previous}`);
		const retryAfter = parseSeconds(response.headers.get('retry-after'), this._scheduler.now());
		consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): retryAfter → ${retryAfter}`);
		const resetSeconds = parseNumber(response.headers.get('x-ratelimit-reset'));
		consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): resetSeconds → ${resetSeconds}`);
		const secondaryLimited = isSecondaryRateLimit(response.status, responseBody);
		consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): secondaryLimited → ${secondaryLimited}`);
		const blockedUntil = !secondaryLimited && retryAfter !== undefined
			? this._scheduler.now() + retryAfter * 1000
			: !secondaryLimited && response.status === 429
				? resetSeconds !== undefined ? resetSeconds * 1000 : previous?.blockedUntil
				: undefined;
		if (secondaryLimited) {
			consoleObservableLogger.debug(`>>> Entering updateFromResponse(account=${account},response=${response},responseBody=${responseBody})`);
			const accountKey = GitHubRequestQueue.accountKey(account);
			const accountBlockedUntil = retryAfter !== undefined
				? this._scheduler.now() + retryAfter * 1000
				: resetSeconds !== undefined ? resetSeconds * 1000 : this._accountBlockedUntil.get(accountKey);
			if (accountBlockedUntil !== undefined) {
				consoleObservableLogger.debug(`updateFromResponse(account=${account},response=${response},responseBody=${responseBody}): accountKey → ${accountKey}`);
				this._accountBlockedUntil.set(accountKey, accountBlockedUntil);
				consoleObservableLogger.debug(`<<< Exiting updateFromResponse(account=${account},response=${response},responseBody=${responseBody})`);
			}
		}
		this._states.set(key, {
			limit: parseNumber(response.headers.get('x-ratelimit-limit')) ?? previous?.limit,
			remaining: parseNumber(response.headers.get('x-ratelimit-remaining')) ?? previous?.remaining,
			used: parseNumber(response.headers.get('x-ratelimit-used')) ?? previous?.used,
			resetAt: resetSeconds !== undefined ? resetSeconds * 1000 : previous?.resetAt,
			blockedUntil,
		});
	}

	updateFromGraphQL(account: GitHubAccountHandle, rateLimit: { readonly limit?: number; readonly remaining?: number; readonly used?: number; readonly resetAt?: string } | undefined): void {
		if (!rateLimit) {
			consoleObservableLogger.debug(`>>> Entering updateFromGraphQL(account=${account},rateLimit=${rateLimit})`);
			consoleObservableLogger.debug(`<<< Exiting updateFromGraphQL(account=${account},rateLimit=${rateLimit})`);
			return;
		}
		const resetAt = typeof rateLimit.resetAt === 'string' ? Date.parse(rateLimit.resetAt) : undefined;
		this._states.set(this._key(account, 'graphql'), {
			limit: rateLimit.limit,
			remaining: rateLimit.remaining,
			used: rateLimit.used,
			resetAt: resetAt !== undefined && Number.isFinite(resetAt) ? resetAt : undefined,
		});
	}

	markGraphQLRateLimited(account: GitHubAccountHandle): void {
		consoleObservableLogger.debug(`>>> Entering markGraphQLRateLimited(account=${account})`);
		const key = this._key(account, 'graphql');
		consoleObservableLogger.warn(`markGraphQLRateLimited(account=${account}): key → ${key}`);
		const previous = this._states.get(key);
		this._states.set(key, {
			...previous,
			remaining: 0,
			blockedUntil: previous?.resetAt ?? this._scheduler.now() + 60_000,
		});
		consoleObservableLogger.debug(`<<< Exiting markGraphQLRateLimited(account=${account})`);
	}

	clearAccount(account: GitHubAccountHandle): void {
		const accountKey = GitHubRequestQueue.accountKey(account);
		consoleObservableLogger.debug(`clearAccount(account=${account}): accountKey → ${accountKey}`);
		const prefix = `${accountKey}\x00`;
		for (const key of this._states.keys()) {
			consoleObservableLogger.debug(`>>> Entering clearAccount(account=${account})`);
			if (key.startsWith(prefix)) {
				this._states.delete(key);
			consoleObservableLogger.debug(`<<< Exiting clearAccount(account=${account})`);
			}
		}
		this._accountBlockedUntil.delete(accountKey);
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._states.clear();
		this._accountBlockedUntil.clear();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	private _key(account: GitHubAccountHandle, resource: string): string {
		consoleObservableLogger.debug(`>>> Entering _key(account=${account},resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting _key(account=${account},resource=${resource})`);
		return `${GitHubRequestQueue.accountKey(account)}\x00${resource}`;
	}
}

function parseNumber(value: string | null): number | undefined {
	if (value === null) {
		consoleObservableLogger.debug(`>>> Entering parseNumber(value=${value})`);
		return undefined;
	}
	const parsed = Number(value);
	consoleObservableLogger.debug(`parseNumber(value=${value}): parsed → ${parsed}`);
	return Number.isFinite(parsed) ? parsed : undefined;
}

function parseSeconds(value: string | null, now: number): number | undefined {
	const parsed = parseNumber(value);
	consoleObservableLogger.debug(`parseSeconds(value=${value},now=${now}): parsed → ${parsed}`);
	if (parsed !== undefined) {
		consoleObservableLogger.debug(`>>> Entering parseSeconds(value=${value},now=${now})`);
		return Math.max(0, parsed);
	}
	if (value === null) {
		return undefined;
	}
	const date = Date.parse(value);
	consoleObservableLogger.debug(`parseSeconds(value=${value},now=${now}): date → ${date}`);
	return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now) / 1000)) : undefined;
}

function isSecondaryRateLimit(status: number, body: string | undefined): boolean {
	if (status !== 403 && status !== 429) {
		consoleObservableLogger.debug(`>>> Entering isSecondaryRateLimit(status=${status},body=${body})`);
	consoleObservableLogger.debug(`<<< Exiting isSecondaryRateLimit(status=${status},body=${body})`);
		return false;
	}
	return body?.toLowerCase().includes('secondary rate limit') ?? false;
}
