consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IJSONSchema } from '../../../../../base/common/jsonSchema.js';
import { IDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { RootConfigState } from '../../../../../platform/agentHost/common/state/protocol/state.js';
import { IAgentHostSessionsProvider } from '../../../../common/agentHostSessionsProvider.js';
import { ISessionsProvidersService } from '../../../../services/sessions/browser/sessionsProvidersService.js';
import {
	AbstractMultiProviderAgentHostConfigSchemaRegistrar,
	AbstractSessionsAgentHostConfigFileSystemProvider,
	AgentHostConfigPropertyFilter,
	buildAgentHostConfigJsonSchema,
	IAgentHostConfigLike,
	IAgentHostSettingsContext,
	IAgentHostSettingsLocale,
	serializeAgentHostConfigDocument,
} from './agentHostSettingsShared.js';

/** Scheme for the synthetic agent-host settings files. */
export const AGENT_HOST_SETTINGS_SCHEME = 'agent-host-settings';

/**
 * Build the URI used to open the settings file for an agent host provider.
 *
 * URI shape: `agent-host-settings://{providerId}/settings.jsonc`
 */
export function agentHostSettingsUri(providerId: string): URI {
	consoleObservableLogger.debug(`>>> Entering agentHostSettingsUri(providerId=${providerId})`);
	consoleObservableLogger.debug(`<<< Exiting agentHostSettingsUri(providerId=${providerId})`);
	return URI.from({
		scheme: AGENT_HOST_SETTINGS_SCHEME,
		authority: providerId,
		path: `/settings.jsonc`,
	});
}

function parseHostSettingsUri(uri: URI): IAgentHostSettingsContext | undefined {
	if (uri.scheme !== AGENT_HOST_SETTINGS_SCHEME) {
		consoleObservableLogger.debug(`>>> Entering parseHostSettingsUri(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting parseHostSettingsUri(uri=${uri})`);
		return undefined;
	}
	const providerId = uri.authority;
	if (!providerId) {
		return undefined;
	}
	return { providerId };
}

/** Root (agent host) config exposes no per-property mutability flags — all props are editable. */
const hostSettingsPropertyFilter: AgentHostConfigPropertyFilter = () => true;

const hostSettingsLocale: IAgentHostSettingsLocale = {
	get header() { return localize('agentHostSettings.header', "Agent host settings."); },
	get saveHint() { return localize('agentHostSettings.saveHint', "Edit values below and save to apply. Unknown properties are ignored."); },
	get parseError() { return localize('agentHostSettings.parseError', "Failed to parse agent host settings as JSON."); },
	get notObject() { return localize('agentHostSettings.notObject', "Agent host settings must be a JSON object."); },
};

/**
 * Serialize the root config values for an agent host provider into a
 * commented, pretty-printed JSON document.
 */
export function serializeHostSettings(provider: IAgentHostSessionsProvider): string {
	consoleObservableLogger.debug(`>>> Entering serializeHostSettings(provider=${provider})`);
	consoleObservableLogger.debug(`<<< Exiting serializeHostSettings(provider=${provider})`);
	return serializeAgentHostConfigDocument(provider.getRootConfig(), hostSettingsPropertyFilter, hostSettingsLocale);
}

/**
 * Build a JSON schema describing the root config of an agent host provider.
 */
export function buildHostSettingsJsonSchema(config: RootConfigState): IJSONSchema {
	consoleObservableLogger.debug(`>>> Entering buildHostSettingsJsonSchema(config=${config})`);
	consoleObservableLogger.debug(`<<< Exiting buildHostSettingsJsonSchema(config=${config})`);
	return buildAgentHostConfigJsonSchema(config, hostSettingsPropertyFilter);
}

/**
 * Filesystem provider serving synthetic JSONC documents representing the
 * root (agent host) configuration values of agent-host providers.
 */
export class AgentHostSettingsFileSystemProvider extends AbstractSessionsAgentHostConfigFileSystemProvider<IAgentHostSettingsContext> {

	protected readonly _schemeLabel = AGENT_HOST_SETTINGS_SCHEME;
	protected readonly _traceTag = 'AgentHostSettings';
	protected readonly _locale = hostSettingsLocale;

	constructor(
		private readonly _schemaRegistrar: AgentHostSettingsSchemaRegistrar,
		@ISessionsProvidersService sessionsProvidersService: ISessionsProvidersService,
		@ILogService logService: ILogService,
	) {
		super(sessionsProvidersService, logService);
	}

	protected _parseUri(resource: URI): IAgentHostSettingsContext | undefined {
		consoleObservableLogger.debug(`>>> Entering _parseUri(resource=${resource})`);
		consoleObservableLogger.debug(`<<< Exiting _parseUri(resource=${resource})`);
		return parseHostSettingsUri(resource);
	}

	protected _serialize(provider: IAgentHostSessionsProvider): string {
		consoleObservableLogger.debug(`>>> Entering _serialize(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting _serialize(provider=${provider})`);
		return serializeHostSettings(provider);
	}

	protected _watchChanges(provider: IAgentHostSessionsProvider, _ctx: IAgentHostSettingsContext, fire: () => void): IDisposable {
		return provider.onDidChangeRootConfig(() => fire());
	}

	protected _ensureSchemaRegistered(provider: IAgentHostSessionsProvider): void {
		consoleObservableLogger.debug(`>>> Entering _ensureSchemaRegistered(provider=${provider})`);
		this._schemaRegistrar.ensureRegistered(provider);
		consoleObservableLogger.debug(`<<< Exiting _ensureSchemaRegistered(provider=${provider})`);
	}

	protected _hasConfig(provider: IAgentHostSessionsProvider): boolean {
		consoleObservableLogger.debug(`>>> Entering _hasConfig(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting _hasConfig(provider=${provider})`);
		return provider.getRootConfig() !== undefined;
	}

	protected _replaceConfig(provider: IAgentHostSessionsProvider, _ctx: IAgentHostSettingsContext, values: Record<string, unknown>): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _replaceConfig(provider=${provider},_ctx=${_ctx},values=${values})`);
		consoleObservableLogger.debug(`<<< Exiting _replaceConfig(provider=${provider},_ctx=${_ctx},values=${values})`);
		return provider.replaceRootConfig(values);
	}

	protected _describeForTrace(ctx: IAgentHostSettingsContext): string {
		consoleObservableLogger.debug(`>>> Entering _describeForTrace(ctx=${ctx})`);
		consoleObservableLogger.debug(`<<< Exiting _describeForTrace(ctx=${ctx})`);
		return `provider ${ctx.providerId}`;
	}
}

/**
 * Keeps per-provider JSON schemas registered so editors of the synthetic
 * `agent-host-settings://…` files get completions, hover, and validation.
 */
export class AgentHostSettingsSchemaRegistrar extends AbstractMultiProviderAgentHostConfigSchemaRegistrar<IAgentHostSessionsProvider> {

	protected _propertyFilter(): AgentHostConfigPropertyFilter {
		consoleObservableLogger.debug('>>> Entering _propertyFilter()');
		consoleObservableLogger.debug('<<< Exiting _propertyFilter()');
		return hostSettingsPropertyFilter;
	}

	protected _settingsUri(provider: IAgentHostSessionsProvider): string {
		consoleObservableLogger.debug(`>>> Entering _settingsUri(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting _settingsUri(provider=${provider})`);
		return agentHostSettingsUri(provider.id).toString();
	}

	protected _schemaId(provider: IAgentHostSessionsProvider): string {
		consoleObservableLogger.debug(`>>> Entering _schemaId(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting _schemaId(provider=${provider})`);
		return `vscode://schemas/agent-host-settings/${provider.id}.jsonc`;
	}

	protected _getConfig(target: IAgentHostSessionsProvider): IAgentHostConfigLike | undefined {
		consoleObservableLogger.debug(`>>> Entering _getConfig(target=${target})`);
		consoleObservableLogger.debug(`<<< Exiting _getConfig(target=${target})`);
		return target.getRootConfig();
	}

	protected _targetsForProvider(provider: IAgentHostSessionsProvider): readonly IAgentHostSessionsProvider[] {
		consoleObservableLogger.debug(`>>> Entering _targetsForProvider(provider=${provider})`);
		consoleObservableLogger.debug(`<<< Exiting _targetsForProvider(provider=${provider})`);
		return [provider];
	}

	protected _observeProvider(
		provider: IAgentHostSessionsProvider,
		onChanged: (target: IAgentHostSessionsProvider) => void,
		_onRemoved: (target: IAgentHostSessionsProvider) => void,
	): IDisposable {
		consoleObservableLogger.debug(`>>> Entering _observeProvider(provider=${provider},onChanged=${onChanged},_onRemoved=${_onRemoved})`);
		consoleObservableLogger.debug(`<<< Exiting _observeProvider(provider=${provider},onChanged=${onChanged},_onRemoved=${_onRemoved})`);
		return provider.onDidChangeRootConfig(() => onChanged(provider));
	}
}
