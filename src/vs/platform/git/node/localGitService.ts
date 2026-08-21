/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
consoleObservableLogger = new ConsoleObservableLogger();
import { CancellationError } from '../../../base/common/errors.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IGitPullOptions, ILocalGitService } from '../common/localGitService.js';
import { ILogService } from '../../log/common/log.js';

export class LocalGitService implements ILocalGitService {
	declare readonly _serviceBrand: undefined;

	private _runningProcesses = new Map<string, cp.ChildProcess>();

	constructor(
		@ILogService private readonly _logService: ILogService,
		private readonly _execFile: typeof cp.execFile = cp.execFile,
	) { }

	private _exec(operationId: string, args: string[], cwd?: string): Promise<string> {
		return new Promise((resolve, reject) => {
		consoleObservableLogger.debug(`>>> Entering _exec(operationId=${operationId},args=${args},cwd=${cwd})`);
			this._logService.trace(`[LocalGitService] git ${args.join(' ')}${cwd ? ` (cwd: ${cwd})` : ''}`);
			const proc = this._execFile('git', args, { cwd, encoding: 'utf8' }, (err, stdout, stderr) => {
				if (!this._runningProcesses.delete(operationId)) {
					reject(new CancellationError());
					return;
				}
				if (err) {
					this._logService.error(`[LocalGitService] git ${args[0]} failed:`, err.message, stderr);
					reject(err);
					return;
				}
				resolve(stdout);
			});

			consoleObservableLogger.debug(`_exec(operationId=${operationId},args=${args},cwd=${cwd}): proc → ${proc}`);
			this._runningProcesses.set(operationId, proc);
		});
		consoleObservableLogger.debug(`<<< Exiting _exec(operationId=${operationId},args=${args},cwd=${cwd})`);
	}

	async clone(operationId: string, cloneUrl: string, targetPath: string, ref?: string): Promise<void> {
		const args = ['clone'];
		consoleObservableLogger.debug(`clone(operationId=${operationId},cloneUrl=${cloneUrl},targetPath=${targetPath},ref=${ref}): args → ${args}`);
		if (ref) {
			consoleObservableLogger.debug(`>>> Entering clone(operationId=${operationId},cloneUrl=${cloneUrl},targetPath=${targetPath},ref=${ref})`);
			consoleObservableLogger.debug(`<<< Exiting clone(operationId=${operationId},cloneUrl=${cloneUrl},targetPath=${targetPath},ref=${ref})`);
			args.push('--branch', ref);
		}
		args.push('--', cloneUrl, targetPath);
		await this._exec(operationId, args);
	}

	async pull(operationId: string, repoPath: string, options?: IGitPullOptions): Promise<boolean> {
		const before = (await this._exec(operationId, ['rev-parse', 'HEAD'], repoPath)).trim();
		consoleObservableLogger.debug(`pull(operationId=${operationId},repoPath=${repoPath},options=${options}): before → ${before}`);

		try {
			await this._exec(operationId, ['pull', '--ff-only'], repoPath);
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering pull(operationId=${operationId},repoPath=${repoPath},options=${options})`);
			if (!this._isFastForwardPullFailure(err)) {
				consoleObservableLogger.error(`Exception in pull(operationId=${operationId},repoPath=${repoPath},options=${options}): ${(err as Error).message}`, err);
				throw err;
			}

			const error = err as { message?: string };
			this._logService.warn(`[LocalGitService] Fast-forward pull failed for ${repoPath}: ${error?.message ?? String(err)}. Retrying after fetch.`);
			await this._exec(operationId, ['fetch', '--prune'], repoPath);

			try {
				await this._exec(operationId, ['pull', '--ff-only'], repoPath);
			} catch (retryErr) {
				if (!this._isFastForwardPullFailure(retryErr)) {
					throw retryErr;
				}

				if (!options?.allowHardResetOnDivergence) {
					throw retryErr;
				}

				const upstream = await this._getSafeHardResetTarget(operationId, repoPath);
				consoleObservableLogger.debug(`pull(operationId=${operationId},repoPath=${repoPath},options=${options}): upstream → ${upstream}`);
				if (!upstream) {
					throw retryErr;
				}

				this._logService.warn(`[LocalGitService] Pull retries exhausted for ${repoPath}. Performing hard reset to ${upstream}.`);
				await this._exec(operationId, ['reset', '--hard', upstream], repoPath);
			consoleObservableLogger.debug(`<<< Exiting pull(operationId=${operationId},repoPath=${repoPath},options=${options})`);
			}
		}

		const after = (await this._exec(operationId, ['rev-parse', 'HEAD'], repoPath)).trim();
		consoleObservableLogger.debug(`pull(operationId=${operationId},repoPath=${repoPath},options=${options}): after → ${after}`);
		return before !== after;
	}

	private _isFastForwardPullFailure(err: unknown): err is cp.ExecFileException & { stderr?: string } {
		const error = err as (cp.ExecFileException & { stderr?: string; message?: string }) | undefined;
		consoleObservableLogger.debug(`_isFastForwardPullFailure(err=${err}): error → ${error}`);
		if (error?.code !== 128) {
			consoleObservableLogger.debug(`>>> Entering _isFastForwardPullFailure(err=${err})`);
			return false;
		}

		const details = `${error.stderr ?? ''}\n${error.message ?? ''}`;
		consoleObservableLogger.debug(`_isFastForwardPullFailure(err=${err}): details → ${details}`);
		return /not possible to fast-forward|non-fast-forward/i.test(details);
	}

	private async _getSafeHardResetTarget(operationId: string, repoPath: string): Promise<string | undefined> {
		const status = (await this._exec(operationId, ['status', '--porcelain'], repoPath)).trim();
		consoleObservableLogger.debug(`_getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath}): status → ${status}`);
		if (status.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath})`);
			consoleObservableLogger.error(`Exception in _getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath})`);
			return undefined;
		}

		let upstream: string;
		try {
			upstream = (await this._exec(operationId, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], repoPath)).trim();
		} catch {
			return undefined;
		}

		const behind = await this._revListCount(operationId, repoPath, 'HEAD', '@{u}');
		consoleObservableLogger.debug(`_getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath}): behind → ${behind}`);
		const ahead = await this._revListCount(operationId, repoPath, '@{u}', 'HEAD');
		consoleObservableLogger.debug(`_getSafeHardResetTarget(operationId=${operationId},repoPath=${repoPath}): ahead → ${ahead}`);
		if (ahead === undefined || behind === undefined || ahead <= 0 || behind <= 0) {
			return undefined;
		}

		return upstream;
	}

	private async _revListCount(operationId: string, repoPath: string, fromRef: string, toRef: string): Promise<number | undefined> {
		const result = await this._exec(operationId, ['rev-list', '--count', `${fromRef}..${toRef}`], repoPath);
		consoleObservableLogger.debug(`_revListCount(operationId=${operationId},repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef}): result → ${result}`);
		const parsed = Number(result.trim());
		consoleObservableLogger.debug(`_revListCount(operationId=${operationId},repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef}): parsed → ${parsed}`);
		if (!Number.isFinite(parsed)) {
			consoleObservableLogger.debug(`>>> Entering _revListCount(operationId=${operationId},repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef})`);
			this._logService.warn(`[LocalGitService] Failed to parse rev-list count for ${fromRef}..${toRef} in ${repoPath}: ${result}`);
			consoleObservableLogger.debug(`<<< Exiting _revListCount(operationId=${operationId},repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef})`);
			return undefined;
		}

		consoleObservableLogger.debug(`>>> Entering revListCount(repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef})`);
		consoleObservableLogger.debug(`<<< Exiting revListCount(repoPath=${repoPath},fromRef=${fromRef},toRef=${toRef})`);
		return parsed;
	}

	async checkout(operationId: string, repoPath: string, treeish: string, detached?: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering checkout(operationId=${operationId},repoPath=${repoPath},treeish=${treeish},detached=${detached})`);
		const args = detached
			? ['checkout', '--detach', treeish]
			: ['checkout', treeish];
		await this._exec(operationId, args, repoPath);
		consoleObservableLogger.debug(`<<< Exiting checkout(operationId=${operationId},repoPath=${repoPath},treeish=${treeish},detached=${detached})`);
	}

	async revParse(repoPath: string, ref: string): Promise<string> {
		consoleObservableLogger.debug(`>>> Entering revParse(repoPath=${repoPath},ref=${ref})`);
		consoleObservableLogger.debug(`<<< Exiting revParse(repoPath=${repoPath},ref=${ref})`);
		return (await this._exec(generateUuid(), ['rev-parse', ref], repoPath)).trim();
	}

	async fetch(operationId: string, repoPath: string): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering fetch(operationId=${operationId},repoPath=${repoPath})`);
		consoleObservableLogger.info(`fetch(operationId=${operationId}, repoPath=${repoPath}): API call took ${Date.now() - _start} ms`);
		await this._exec(operationId, ['fetch'], repoPath);
	}

	async revListCount(repoPath: string, fromRef: string, toRef: string): Promise<number> {
		const result = await this._exec(generateUuid(), ['rev-list', '--count', `${fromRef}..${toRef}`], repoPath);
		return Number(result.trim()) || 0;
	}

	async cancel(operationId: string): Promise<void> {
		const proc = this._runningProcesses.get(operationId);
		consoleObservableLogger.debug(`cancel(operationId=${operationId}): proc → ${proc}`);
		if (proc) {
			consoleObservableLogger.debug(`>>> Entering cancel(operationId=${operationId})`);
			this._runningProcesses.delete(operationId);
			proc.kill();
			consoleObservableLogger.debug(`<<< Exiting cancel(operationId=${operationId})`);
		}
	}
}
