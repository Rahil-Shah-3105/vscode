/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CopilotClient } from '@github/copilot-sdk';
consoleObservableLogger = new ConsoleObservableLogger();
import { ILogService } from '../../../log/common/log.js';
import { raceTimeout } from '../../../../base/common/async.js';

type RuntimeSlashCommandCatalog = {
	readonly commands: readonly RuntimeSlashCommandInfo[];
	readonly byName: ReadonlyMap<string, RuntimeSlashCommandInfo>;
	readonly byAlias: ReadonlyMap<string, RuntimeSlashCommandInfo>;
};

type RuntimeSlashCommandCache = {
	value?: RuntimeSlashCommandCatalog;
	inFlight?: Promise<RuntimeSlashCommandCatalog>;
};

type RuntimeSlashCommandInfo = Awaited<ReturnType<CopilotClient['rpc']['commands']['list']>>['commands'][number];

export class CopilotSlashCommandProvider {
	private _runtimeSlashCommandCache: RuntimeSlashCommandCache | undefined;
	constructor(
		private readonly listCommands: () => Promise<RuntimeSlashCommandInfo[]>,
		@ILogService private readonly _logService: ILogService,
	) { }

	async getSlashCommands(options?: { readonly maxWaitMs?: number }): Promise<readonly RuntimeSlashCommandInfo[]> {
		try {
			const maxWaitMs = options?.maxWaitMs;
			const catalog = await this._getRuntimeSlashCommandCatalog(maxWaitMs === undefined ? undefined : Math.max(0, maxWaitMs));
			consoleObservableLogger.debug(`getSlashCommands(options=${options}): catalog → ${catalog}`);
			return catalog.commands;
		} catch (err) {
			consoleObservableLogger.debug(`>>> Entering getSlashCommands(options=${options})`);
			this._logService.warn(`[Copilot] rpc.commands.list failed`, err);
			consoleObservableLogger.debug(`<<< Exiting getSlashCommands(options=${options})`);
			return [];
		}
	}

	public async resolveSlashCommand(command: string, maxWaitMs: number | undefined = undefined): Promise<RuntimeSlashCommandInfo | undefined> {
		const key = this._normalizeSlashCommandKey(command);
		consoleObservableLogger.warn(`resolveSlashCommand(command=${command},maxWaitMs=${maxWaitMs}): key → ${key}`);
		if (!key) {
			consoleObservableLogger.debug(`>>> Entering resolveSlashCommand(command=${command},maxWaitMs=${maxWaitMs})`);
			return undefined;
		}
		const catalog = await this._getRuntimeSlashCommandCatalog(maxWaitMs);
		consoleObservableLogger.debug(`resolveSlashCommand(command=${command},maxWaitMs=${maxWaitMs}): catalog → ${catalog}`);
		return catalog.byName.get(key) ?? catalog.byAlias.get(key);
	}

	public clearCache(): void {
		if (this._runtimeSlashCommandCache) {
			consoleObservableLogger.debug('>>> Entering clearCache()');
			// Keep in-flight promises isolated from fresh lookups after invalidation.
			this._runtimeSlashCommandCache = undefined;
			consoleObservableLogger.debug(`clearCache(): this._runtimeSlashCommandCache → ${this._runtimeSlashCommandCache}`);
		}
	}

	private async _getRuntimeSlashCommandCatalog(maxWaitMs: number | undefined = undefined): Promise<RuntimeSlashCommandCatalog> {
		const cache = this._runtimeSlashCommandCache ??= {};
		if (cache.value) {
			consoleObservableLogger.debug(`>>> Entering _getRuntimeSlashCommandCatalog(maxWaitMs=${maxWaitMs})`);
			consoleObservableLogger.debug(`<<< Exiting _getRuntimeSlashCommandCatalog(maxWaitMs=${maxWaitMs})`);
			return cache.value;
		}

		const inFlight = this._refreshRuntimeSlashCommandCatalog(cache);
		consoleObservableLogger.debug(`_getRuntimeSlashCommandCatalog(maxWaitMs=${maxWaitMs}): inFlight → ${inFlight}`);
		if (maxWaitMs === undefined) {
			return inFlight;
		}
		const settled = await raceTimeout(inFlight, maxWaitMs);
		consoleObservableLogger.debug(`_getRuntimeSlashCommandCatalog(maxWaitMs=${maxWaitMs}): settled → ${settled}`);
		if (settled) {
			return settled;
		}
		if (cache.value) {
			return cache.value;
		}
		return {
			commands: [],
			byName: new Map(),
			byAlias: new Map(),
		};
	}

	private async _refreshRuntimeSlashCommandCatalog(cache: RuntimeSlashCommandCache): Promise<RuntimeSlashCommandCatalog> {
		if (cache.inFlight) {
			consoleObservableLogger.debug(`>>> Entering _refreshRuntimeSlashCommandCatalog(cache=${cache})`);
			consoleObservableLogger.debug(`<<< Exiting _refreshRuntimeSlashCommandCatalog(cache=${cache})`);
			return cache.inFlight;
		}
		const inFlight = this.listCommands()
			.then(result => this._toRuntimeSlashCommandCatalog(result));
		cache.inFlight = inFlight;
		consoleObservableLogger.debug(`_refreshRuntimeSlashCommandCatalog(cache=${cache}): inFlight → ${inFlight}`);
		consoleObservableLogger.debug(`_refreshRuntimeSlashCommandCatalog(cache=${cache}): cache.inFlight → ${cache.inFlight}`);
		inFlight.then(catalog => {
			if (this._runtimeSlashCommandCache === cache) {
				cache.value = catalog;
				consoleObservableLogger.debug(`_refreshRuntimeSlashCommandCatalog(cache=${cache}): cache.value → ${cache.value}`);
				cache.inFlight = undefined;
			}
		}, () => {
			if (this._runtimeSlashCommandCache === cache) {
				cache.inFlight = undefined;
				if (!cache.value) {
					this._runtimeSlashCommandCache = undefined;
				}
			}
		});
		consoleObservableLogger.debug(`_refreshRuntimeSlashCommandCatalog(cache=${cache}): this._runtimeSlashCommandCache → ${this._runtimeSlashCommandCache}`);
		return inFlight;
	}

	private _toRuntimeSlashCommandCatalog(commands: readonly RuntimeSlashCommandInfo[]): RuntimeSlashCommandCatalog {
		const byName = new Map<string, RuntimeSlashCommandInfo>();
		consoleObservableLogger.debug(`_toRuntimeSlashCommandCatalog(commands=${commands}): byName → ${byName}`);
		const byAlias = new Map<string, RuntimeSlashCommandInfo>();
		consoleObservableLogger.debug(`_toRuntimeSlashCommandCatalog(commands=${commands}): byAlias → ${byAlias}`);
		const deduped: RuntimeSlashCommandInfo[] = [];
		for (const command of commands) {
			consoleObservableLogger.debug(`>>> Entering _toRuntimeSlashCommandCatalog(commands=${commands})`);
			const nameKey = this._normalizeSlashCommandKey(command.name);
			if (!nameKey) {
				consoleObservableLogger.debug(`_toRuntimeSlashCommandCatalog(commands=${commands}): nameKey → ${nameKey}`);
				continue;
			}
			let canonical = byName.get(nameKey);
			consoleObservableLogger.debug(`_toRuntimeSlashCommandCatalog(commands=${commands}): canonical → ${canonical}`);
			if (!canonical) {
				canonical = command;
				byName.set(nameKey, canonical);
				deduped.push(canonical);
			}
			for (const alias of command.aliases ?? []) {
				const aliasKey = this._normalizeSlashCommandKey(alias);
				if (!aliasKey || byAlias.has(aliasKey)) {
					continue;
				}
				byAlias.set(aliasKey, canonical);
				consoleObservableLogger.debug(`_toRuntimeSlashCommandCatalog(commands=${commands}): aliasKey → ${aliasKey}`);
			}
		}
		return { commands: deduped, byName, byAlias };
	}

	private _normalizeSlashCommandKey(command: string): string | undefined {
		const trimmed = command.trim();
		if (!trimmed) {
			consoleObservableLogger.debug(`>>> Entering _normalizeSlashCommandKey(command=${command})`);
			consoleObservableLogger.debug(`<<< Exiting _normalizeSlashCommandKey(command=${command})`);
			return undefined;
		}
		const slashStripped = trimmed.charCodeAt(0) === 0x2f /* / */ ? trimmed.slice(1) : trimmed;
		return slashStripped.toLowerCase();
	}
}
