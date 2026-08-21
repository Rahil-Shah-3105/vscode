consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../base/common/uri.js';
import { IDisposable } from '../../../base/common/lifecycle.js';
import { Registry } from '../../../platform/registry/common/platform.js';
import { IConfigurationRegistry, Extensions as ConfigurationExtensions, ConfigurationScope, getScopes } from '../../../platform/configuration/common/configurationRegistry.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../platform/workspace/common/workspace.js';
import { MainThreadConfigurationShape, MainContext, ExtHostContext, IConfigurationInitData } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { ConfigurationTarget, IConfigurationService, IConfigurationOverrides } from '../../../platform/configuration/common/configuration.js';
import { IEnvironmentService } from '../../../platform/environment/common/environment.js';

@extHostNamedCustomer(MainContext.MainThreadConfiguration)
export class MainThreadConfiguration implements MainThreadConfigurationShape {

	private readonly _configurationListener: IDisposable;

	constructor(
		extHostContext: IExtHostContext,
		@IWorkspaceContextService private readonly _workspaceContextService: IWorkspaceContextService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IEnvironmentService private readonly _environmentService: IEnvironmentService,
	) {
		const proxy = extHostContext.getProxy(ExtHostContext.ExtHostConfiguration);

		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_workspaceContextService=${_workspaceContextService},configurationService=${configurationService},_environmentService=${_environmentService}): proxy → ${proxy}`);
		proxy.$initializeConfiguration(this._getConfigurationData());
		this._configurationListener = configurationService.onDidChangeConfiguration(e => {
			proxy.$acceptConfigurationChanged(this._getConfigurationData(), e.change);
		});
	}

	private _getConfigurationData(): IConfigurationInitData {
		const configurationData: IConfigurationInitData = { ...(this.configurationService.getConfigurationData()!), configurationScopes: [] };
		// Send configurations scopes only in development mode.
		if (!this._environmentService.isBuilt || this._environmentService.isExtensionDevelopment) {
			consoleObservableLogger.debug('>>> Entering _getConfigurationData()');
			consoleObservableLogger.debug('<<< Exiting _getConfigurationData()');
			configurationData.configurationScopes = getScopes();
		}
		return configurationData;
	}

	public dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._configurationListener.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	$updateConfigurationOption(target: ConfigurationTarget | null, key: string, value: unknown, overrides: IConfigurationOverrides | undefined, scopeToLanguage: boolean | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $updateConfigurationOption(target=${target},key=${key},value=${value},overrides=${overrides},scopeToLanguage=${scopeToLanguage})`);
		overrides = { resource: overrides?.resource ? URI.revive(overrides.resource) : undefined, overrideIdentifier: overrides?.overrideIdentifier };
		consoleObservableLogger.debug(`$updateConfigurationOption(target=${target},key=${key},value=${value},overrides=${overrides},scopeToLanguage=${scopeToLanguage}): overrides → ${overrides}`);
		return this.writeConfiguration(target, key, value, overrides, scopeToLanguage);
	}

	$removeConfigurationOption(target: ConfigurationTarget | null, key: string, overrides: IConfigurationOverrides | undefined, scopeToLanguage: boolean | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $removeConfigurationOption(target=${target},key=${key},overrides=${overrides},scopeToLanguage=${scopeToLanguage})`);
		overrides = { resource: overrides?.resource ? URI.revive(overrides.resource) : undefined, overrideIdentifier: overrides?.overrideIdentifier };
		consoleObservableLogger.debug(`$removeConfigurationOption(target=${target},key=${key},overrides=${overrides},scopeToLanguage=${scopeToLanguage}): overrides → ${overrides}`);
		return this.writeConfiguration(target, key, undefined, overrides, scopeToLanguage);
	}

	private writeConfiguration(target: ConfigurationTarget | null, key: string, value: unknown, overrides: IConfigurationOverrides, scopeToLanguage: boolean | undefined): Promise<void> {
		target = target !== null && target !== undefined ? target : this.deriveConfigurationTarget(key, overrides);
		const configurationValue = this.configurationService.inspect(key, overrides);
		switch (target) {
			case ConfigurationTarget.MEMORY:
				return this._updateValue(key, value, target, configurationValue?.memory?.override, overrides, scopeToLanguage);
			case ConfigurationTarget.WORKSPACE_FOLDER:
				consoleObservableLogger.debug(`writeConfiguration(target=${target},key=${key},value=${value},overrides=${overrides},scopeToLanguage=${scopeToLanguage}): target → ${target}`);
				return this._updateValue(key, value, target, configurationValue?.workspaceFolder?.override, overrides, scopeToLanguage);
			case ConfigurationTarget.WORKSPACE:
				return this._updateValue(key, value, target, configurationValue?.workspace?.override, overrides, scopeToLanguage);
			case ConfigurationTarget.USER_REMOTE:
				return this._updateValue(key, value, target, configurationValue?.userRemote?.override, overrides, scopeToLanguage);
			default:
				consoleObservableLogger.debug(`<<< Exiting writeConfiguration(target=${target},key=${key},value=${value},overrides=${overrides},scopeToLanguage=${scopeToLanguage})`);
				return this._updateValue(key, value, target, configurationValue?.userLocal?.override, overrides, scopeToLanguage);
		}
	}

	private _updateValue(key: string, value: unknown, configurationTarget: ConfigurationTarget, overriddenValue: unknown | undefined, overrides: IConfigurationOverrides, scopeToLanguage: boolean | undefined): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering _updateValue(key=${key},value=${value},configurationTarget=${configurationTarget},overriddenValue=${overriddenValue},overrides=${overrides},scopeToLanguage=${scopeToLanguage})`);
		overrides = scopeToLanguage === true ? overrides
			: scopeToLanguage === false ? { resource: overrides.resource }
				: overrides.overrideIdentifier && overriddenValue !== undefined ? overrides
					: { resource: overrides.resource };
		consoleObservableLogger.debug(`<<< Exiting _updateValue(key=${key},value=${value},configurationTarget=${configurationTarget},overriddenValue=${overriddenValue},overrides=${overrides},scopeToLanguage=${scopeToLanguage})`);
		return this.configurationService.updateValue(key, value, overrides, configurationTarget, { donotNotifyError: true });
	}

	private deriveConfigurationTarget(key: string, overrides: IConfigurationOverrides): ConfigurationTarget {
		if (overrides.resource && this._workspaceContextService.getWorkbenchState() === WorkbenchState.WORKSPACE) {
			consoleObservableLogger.debug(`>>> Entering deriveConfigurationTarget(key=${key},overrides=${overrides})`);
			const configurationProperties = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).getConfigurationProperties();
			if (configurationProperties[key] && (configurationProperties[key].scope === ConfigurationScope.RESOURCE || configurationProperties[key].scope === ConfigurationScope.LANGUAGE_OVERRIDABLE)) {
				consoleObservableLogger.debug(`deriveConfigurationTarget(key=${key},overrides=${overrides}): configurationProperties → ${configurationProperties}`);
				return ConfigurationTarget.WORKSPACE_FOLDER;
			consoleObservableLogger.debug(`<<< Exiting deriveConfigurationTarget(key=${key},overrides=${overrides})`);
			}
		}
		return ConfigurationTarget.WORKSPACE;
	}
}
