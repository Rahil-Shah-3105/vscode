/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Registry } from '../../../../platform/registry/common/platform.js';
import { IRemoteAgentService, remoteConnectionLatencyMeasurer } from '../../../services/remote/common/remoteAgentService.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { isMacintosh, isWindows } from '../../../../base/common/platform.js';
import { KeyMod, KeyChord, KeyCode } from '../../../../base/common/keyCodes.js';
import { KeybindingsRegistry, KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IWorkbenchContribution, IWorkbenchContributionsRegistry, WorkbenchPhase, Extensions as WorkbenchContributionsExtensions, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { ILifecycleService, LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { Schemas } from '../../../../base/common/network.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { ipcRenderer } from '../../../../base/parts/sandbox/electron-browser/globals.js';
import { IDiagnosticInfoOptions, IRemoteDiagnosticInfo } from '../../../../platform/diagnostics/common/diagnostics.js';
import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';
import { PersistentConnectionEventType } from '../../../../platform/remote/common/remoteAgentConnection.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IConfigurationRegistry, Extensions as ConfigurationExtensions } from '../../../../platform/configuration/common/configurationRegistry.js';
import { IRemoteAuthorityResolverService } from '../../../../platform/remote/common/remoteAuthorityResolver.js';
import { OpenLocalFileFolderCommand, OpenLocalFileCommand, OpenLocalFolderCommand, SaveLocalFileCommand, RemoteFileDialogContext } from '../../../services/dialogs/browser/simpleFileDialog.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { ITelemetryService, TELEMETRY_CRASH_REPORTER_SETTING_ID, TELEMETRY_OLD_SETTING_ID, TELEMETRY_SETTING_ID } from '../../../../platform/telemetry/common/telemetry.js';
import { getTelemetryLevel } from '../../../../platform/telemetry/common/telemetryUtils.js';
import { IContextKeyService, RawContextKey, ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { INativeHostService } from '../../../../platform/native/common/native.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IRemoteExplorerService, PORT_AUTO_SOURCE_SETTING, PORT_AUTO_SOURCE_SETTING_OUTPUT } from '../../../services/remote/common/remoteExplorerService.js';
import { Tunnel, TunnelCloseReason } from '../../../services/remote/common/tunnelModel.js';
import { localize } from '../../../../nls.js';
import { RemoteNameContext } from '../../../common/contextkeys.js';

class RemoteAgentDiagnosticListener implements IWorkbenchContribution {
	constructor(
		@IRemoteAgentService remoteAgentService: IRemoteAgentService,
		@ILabelService labelService: ILabelService
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(remoteAgentService=${remoteAgentService},labelService=${labelService})`);
		ipcRenderer.on('vscode:getDiagnosticInfo', (event: unknown, ...args: unknown[]): void => {
			consoleObservableLogger.debug(`>>> Entering constructor(remoteAgentService=${remoteAgentService},remoteResolverService=${remoteResolverService},extensionService=${extensionService})`);
			const request = args[0] as { replyChannel: string; args: IDiagnosticInfoOptions };
			const connection = remoteAgentService.getConnection();
			consoleObservableLogger.debug(`constructor(remoteAgentService=${remoteAgentService},labelService=${labelService}): connection → ${connection}`);
			if (connection) {
				const hostName = labelService.getHostLabel(Schemas.vscodeRemote, connection.remoteAuthority);
				consoleObservableLogger.debug(`constructor(remoteAgentService=${remoteAgentService},labelService=${labelService}): hostName → ${hostName}`);
				remoteAgentService.getDiagnosticInfo(request.args)
					.then(info => {
						if (info) {
							(info as IRemoteDiagnosticInfo).hostName = hostName;
							if (remoteConnectionLatencyMeasurer.latency?.high) {
								(info as IRemoteDiagnosticInfo).latency = {
									average: remoteConnectionLatencyMeasurer.latency.average,
									current: remoteConnectionLatencyMeasurer.latency.current
								};
							}
						}

						ipcRenderer.send(request.replyChannel, info);
					})
					.catch(e => {
						const errorMessage = e && e.message ? `Connection to '${hostName}' could not be established  ${e.message}` : `Connection to '${hostName}' could not be established `;
						consoleObservableLogger.error(`Exception in constructor(remoteAgentService=${remoteAgentService},labelService=${labelService}): (no error binding)`);
						ipcRenderer.send(request.replyChannel, { hostName, errorMessage });
					});
			} else {
				ipcRenderer.send(request.replyChannel);
				consoleObservableLogger.debug(`<<< Exiting constructor(remoteAgentService=${remoteAgentService},labelService=${labelService})`);
			}
		});
	}
}

class RemoteExtensionHostEnvironmentUpdater extends Disposable implements IWorkbenchContribution {
	constructor(
		@IRemoteAgentService remoteAgentService: IRemoteAgentService,
		@IRemoteAuthorityResolverService remoteResolverService: IRemoteAuthorityResolverService,
		@IExtensionService extensionService: IExtensionService
	) {
		super();

		const connection = remoteAgentService.getConnection();
		consoleObservableLogger.debug(`constructor(remoteAgentService=${remoteAgentService},remoteResolverService=${remoteResolverService},extensionService=${extensionService}): connection → ${connection}`);
		if (connection) {
			this._register(connection.onDidStateChange(async e => {
				if (e.type === PersistentConnectionEventType.ConnectionGain) {
					const resolveResult = await remoteResolverService.resolveAuthority(connection.remoteAuthority);
					consoleObservableLogger.debug(`constructor(remoteAgentService=${remoteAgentService},remoteResolverService=${remoteResolverService},extensionService=${extensionService}): resolveResult → ${resolveResult}`);
					if (resolveResult.options && resolveResult.options.extensionHostEnv) {
						await extensionService.setRemoteEnvironment(resolveResult.options.extensionHostEnv);
						consoleObservableLogger.debug(`<<< Exiting constructor(remoteAgentService=${remoteAgentService},remoteResolverService=${remoteResolverService},extensionService=${extensionService})`);
					}
				}
			}));
		}
	}
}

class RemoteTelemetryEnablementUpdater extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.remoteTelemetryEnablementUpdater';

	constructor(
		@IRemoteAgentService private readonly remoteAgentService: IRemoteAgentService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(remoteAgentService=${remoteAgentService},configurationService=${configurationService},telemetryService=${telemetryService})`);

		this.updateRemoteTelemetryEnablement();

		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(TELEMETRY_SETTING_ID) || e.affectsConfiguration(TELEMETRY_OLD_SETTING_ID) || e.affectsConfiguration(TELEMETRY_CRASH_REPORTER_SETTING_ID)) {
				this.updateRemoteTelemetryEnablement();
				consoleObservableLogger.debug(`<<< Exiting constructor(remoteAgentService=${remoteAgentService},configurationService=${configurationService},telemetryService=${telemetryService})`);
			}
		}));
	}

	private updateRemoteTelemetryEnablement(): Promise<void> {
		consoleObservableLogger.debug('>>> Entering updateRemoteTelemetryEnablement()');
		consoleObservableLogger.debug('<<< Exiting updateRemoteTelemetryEnablement()');
		return this.remoteAgentService.updateTelemetryLevel(Math.min(getTelemetryLevel(this.configurationService), this.telemetryService.telemetryLevel));
	}
}


class RemoteEmptyWorkbenchPresentation extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.remoteEmptyWorkbenchPresentation';

	constructor(
		@INativeWorkbenchEnvironmentService environmentService: INativeWorkbenchEnvironmentService,
		@IRemoteAuthorityResolverService remoteAuthorityResolverService: IRemoteAuthorityResolverService,
		@IConfigurationService configurationService: IConfigurationService,
		@ICommandService commandService: ICommandService,
		@IWorkspaceContextService contextService: IWorkspaceContextService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(environmentService=${environmentService},remoteAuthorityResolverService=${remoteAuthorityResolverService},configurationService=${configurationService},commandService=${commandService},contextService=${contextService})`);

		function shouldShowExplorer(): boolean {
			consoleObservableLogger.debug('>>> Entering shouldShowExplorer()');
			const startupEditor = configurationService.getValue<string>('workbench.startupEditor');
			consoleObservableLogger.debug(`shouldShowExplorer(): startupEditor → ${startupEditor}`);
			return startupEditor !== 'welcomePage' && startupEditor !== 'welcomePageInEmptyWorkbench';
		}

		function shouldShowTerminal(): boolean {
			consoleObservableLogger.debug('>>> Entering shouldShowTerminal()');
			consoleObservableLogger.debug('<<< Exiting shouldShowTerminal()');
			return shouldShowExplorer();
		}

		const { remoteAuthority, filesToDiff, filesToMerge, filesToOpenOrCreate, filesToWait } = environmentService;
		if (remoteAuthority && contextService.getWorkbenchState() === WorkbenchState.EMPTY && !filesToDiff?.length && !filesToMerge?.length && !filesToOpenOrCreate?.length && !filesToWait) {
			remoteAuthorityResolverService.resolveAuthority(remoteAuthority).then(() => {
				if (shouldShowExplorer()) {
					commandService.executeCommand('workbench.view.explorer');
				}
				if (shouldShowTerminal()) {
					commandService.executeCommand('workbench.action.terminal.toggleTerminal');
					consoleObservableLogger.debug(`<<< Exiting constructor(environmentService=${environmentService},remoteAuthorityResolverService=${remoteAuthorityResolverService},configurationService=${configurationService},commandService=${commandService},contextService=${contextService})`);
				}
			});
		}
	}
}

/**
 * Sets the 'wslFeatureInstalled' context key if the WSL feature is or was installed on this machine.
 */
class WSLContextKeyInitializer extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.wslContextKeyInitializer';

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@INativeHostService nativeHostService: INativeHostService,
		@IStorageService storageService: IStorageService,
		@ILifecycleService lifecycleService: ILifecycleService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService})`);

		const contextKeyId = 'wslFeatureInstalled';
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService}): contextKeyId → ${contextKeyId}`);
		const storageKey = 'remote.wslFeatureInstalled';
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService}): storageKey → ${storageKey}`);

		const defaultValue = storageService.getBoolean(storageKey, StorageScope.APPLICATION, undefined);
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService}): defaultValue → ${defaultValue}`);

		const hasWSLFeatureContext = new RawContextKey<boolean>(contextKeyId, !!defaultValue, nls.localize('wslFeatureInstalled', "Whether the platform has the WSL feature installed"));
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService}): hasWSLFeatureContext → ${hasWSLFeatureContext}`);
		const contextKey = hasWSLFeatureContext.bindTo(contextKeyService);
		consoleObservableLogger.debug(`constructor(contextKeyService=${contextKeyService},nativeHostService=${nativeHostService},storageService=${storageService},lifecycleService=${lifecycleService}): contextKey → ${contextKey}`);

		if (defaultValue === undefined) {
			lifecycleService.when(LifecyclePhase.Eventually).then(async () => {
				nativeHostService.hasWSLFeatureInstalled().then(res => {
					if (res) {
						contextKey.set(true);
						// once detected, set to true
						storageService.store(storageKey, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
					}
				});
			});
		}
	}
}

const workbenchContributionsRegistry = Registry.as<IWorkbenchContributionsRegistry>(WorkbenchContributionsExtensions.Workbench);
workbenchContributionsRegistry.registerWorkbenchContribution(RemoteAgentDiagnosticListener, LifecyclePhase.Eventually);
workbenchContributionsRegistry.registerWorkbenchContribution(RemoteExtensionHostEnvironmentUpdater, LifecyclePhase.Eventually);
registerWorkbenchContribution2(RemoteTelemetryEnablementUpdater.ID, RemoteTelemetryEnablementUpdater, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(RemoteEmptyWorkbenchPresentation.ID, RemoteEmptyWorkbenchPresentation, WorkbenchPhase.BlockRestore);
if (isWindows) {
	registerWorkbenchContribution2(WSLContextKeyInitializer.ID, WSLContextKeyInitializer, WorkbenchPhase.BlockRestore);
}

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration)
	.registerConfiguration({
		id: 'remote',
		title: nls.localize('remote', "Remote"),
		type: 'object',
		properties: {
			'remote.downloadExtensionsLocally': {
				type: 'boolean',
				markdownDescription: nls.localize('remote.downloadExtensionsLocally', "When enabled extensions are downloaded locally and installed on remote."),
				default: false
			},
		}
	});

if (isMacintosh) {
	KeybindingsRegistry.registerCommandAndKeybindingRule({
		id: OpenLocalFileFolderCommand.ID,
		weight: KeybindingWeight.WorkbenchContrib,
		primary: KeyMod.CtrlCmd | KeyCode.KeyO,
		when: RemoteFileDialogContext,
		metadata: { description: OpenLocalFileFolderCommand.LABEL, args: [] },
		handler: OpenLocalFileFolderCommand.handler()
	});
} else {
	KeybindingsRegistry.registerCommandAndKeybindingRule({
		id: OpenLocalFileCommand.ID,
		weight: KeybindingWeight.WorkbenchContrib,
		primary: KeyMod.CtrlCmd | KeyCode.KeyO,
		when: RemoteFileDialogContext,
		metadata: { description: OpenLocalFileCommand.LABEL, args: [] },
		handler: OpenLocalFileCommand.handler()
	});
	KeybindingsRegistry.registerCommandAndKeybindingRule({
		id: OpenLocalFolderCommand.ID,
		weight: KeybindingWeight.WorkbenchContrib,
		primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyO),
		when: RemoteFileDialogContext,
		metadata: { description: OpenLocalFolderCommand.LABEL, args: [] },
		handler: OpenLocalFolderCommand.handler()
	});
}

KeybindingsRegistry.registerCommandAndKeybindingRule({
	id: SaveLocalFileCommand.ID,
	weight: KeybindingWeight.WorkbenchContrib,
	primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyS,
	when: RemoteFileDialogContext,
	metadata: { description: SaveLocalFileCommand.LABEL, args: [] },
	handler: SaveLocalFileCommand.handler()
});

registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'workbench.remote.action.closeUnusedPorts',
			title: localize('remote.actions.closeUnusedPorts', 'Close Unused Forwarded Ports'),
			category: localize('remote.category', 'Remote'),
			menu: [{
				id: MenuId.CommandPalette
			}],
			precondition: ContextKeyExpr.and(ContextKeyExpr.notEquals(`config.${PORT_AUTO_SOURCE_SETTING}`, PORT_AUTO_SOURCE_SETTING_OUTPUT), RemoteNameContext)
		});
	}

	async run(accessor: ServicesAccessor) {
		consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
		const remoteExplorerService = accessor.get(IRemoteExplorerService);
		const ports: Tunnel[] = [];
		consoleObservableLogger.debug(`run(accessor=${accessor}): remoteExplorerService → ${remoteExplorerService}`);
		// collect all forwarded ports and filter out those who do not have a process running
		const forwarded = remoteExplorerService.tunnelModel.forwarded;
		consoleObservableLogger.debug(`run(accessor=${accessor}): forwarded → ${forwarded}`);
		for (const [_, tunnel] of forwarded) {
			if (tunnel.hasRunningProcess === false) {
				ports.push(tunnel);
			}
		}

		// Close the collected unused ports
		if (ports.length) {
			for (const port of ports) {
				consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
				await remoteExplorerService.close({
					host: port.remoteHost,
					port: port.remotePort
				}, TunnelCloseReason.User);
			}
		}
	}
});
