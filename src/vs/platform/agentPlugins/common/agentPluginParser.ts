consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse as parseJSONC } from '../../../base/common/json.js';
import { joinPath } from '../../../base/common/resources.js';
import { URI } from '../../../base/common/uri.js';
import { IFileService } from '../../files/common/files.js';

export const AGENT_PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
export const AGENT_PLUGIN_MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';

const agentPluginSchemaPrefix = 'https://agent-plugins.org/schemas/';

export interface IAgentPluginManifest {
	readonly $schema: string;
	readonly name?: string;
	readonly version?: string;
	readonly description?: string;
	readonly extensions?: Readonly<Record<string, unknown>>;
}

export async function readAgentPluginManifest(pluginUri: URI, fileService: IFileService): Promise<IAgentPluginManifest | undefined> {
	const manifestUri = joinPath(pluginUri, 'plugin.json');
	consoleObservableLogger.debug(`readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService}): manifestUri → ${manifestUri}`);
	if (!await fileService.exists(manifestUri)) {
		consoleObservableLogger.debug(`>>> Entering readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService})`);
		consoleObservableLogger.error(`Exception in readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService}): (no error binding)`);
		consoleObservableLogger.debug(`<<< Exiting readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService})`);
		return undefined;
	}
	let parsed: unknown;
	try {
		parsed = parseJSONC((await fileService.readFile(manifestUri)).value.toString());
	} catch {
		return undefined;
	}
	if (!isRecord(parsed) || !isAgentPluginSchema(parsed['$schema'])) {
		return undefined;
	}

	const manifest: IAgentPluginManifest = {
		$schema: parsed['$schema'],
	};
	const name = asNonEmptyString(parsed['name']);
	consoleObservableLogger.debug(`readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService}): name → ${name}`);
	const version = asString(parsed['version']);
	consoleObservableLogger.debug(`readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService}): version → ${version}`);
	const description = asString(parsed['description']);
	consoleObservableLogger.debug(`readAgentPluginManifest(pluginUri=${pluginUri},fileService=${fileService}): description → ${description}`);
	const extensions = isRecord(parsed['extensions']) ? parsed['extensions'] : undefined;
	return {
		...manifest,
		...(name ? { name } : {}),
		...(version ? { version } : {}),
		...(description ? { description } : {}),
		...(extensions ? { extensions } : {}),
	};
}

function isAgentPluginSchema(value: unknown): value is string {
	consoleObservableLogger.debug(`>>> Entering isAgentPluginSchema(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isAgentPluginSchema(value=${value})`);
	return typeof value === 'string'
		&& value.startsWith(agentPluginSchemaPrefix)
		&& value.endsWith('/plugin.schema.json');
}

function asString(value: unknown): string | undefined {
	consoleObservableLogger.debug(`>>> Entering asString(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting asString(value=${value})`);
	return typeof value === 'string' ? value : undefined;
}

function asNonEmptyString(value: unknown): string | undefined {
	consoleObservableLogger.debug(`>>> Entering asNonEmptyString(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting asNonEmptyString(value=${value})`);
	return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isRecord(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isRecord(value=${value})`);
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
