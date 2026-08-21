consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, Disposable, IDisposable, MutableDisposable, combinedDisposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { ExtHostContext, ExtHostTerminalServiceShape, MainThreadTerminalServiceShape, MainContext, TerminalLaunchConfig, ITerminalDimensionsDto, ExtHostTerminalIdentifier, TerminalQuickFix, ITerminalCommandDto } from '../common/extHost.protocol.js';
import { extHostNamedCustomer, IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { URI } from '../../../base/common/uri.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../platform/log/common/log.js';
import { IProcessProperty, IProcessReadyWindowsPty, IShellLaunchConfig, IShellLaunchConfigDto, ITerminalOutputMatch, ITerminalOutputMatcher, ProcessPropertyType, remoteResolverTerminal, TerminalExitReason, TerminalLocation, type IProcessPropertyMap } from '../../../platform/terminal/common/terminal.js';
import { TerminalDataBufferer } from '../../../platform/terminal/common/terminalDataBuffering.js';
import { ITerminalEditorService, ITerminalExternalLinkProvider, ITerminalGroupService, ITerminalInstance, ITerminalLink, ITerminalService } from '../../contrib/terminal/browser/terminal.js';
import { TerminalProcessExtHostProxy } from '../../contrib/terminal/browser/terminalProcessExtHostProxy.js';
import { IEnvironmentVariableService } from '../../contrib/terminal/common/environmentVariable.js';
import { deserializeEnvironmentDescriptionMap, deserializeEnvironmentVariableCollection, serializeEnvironmentVariableCollection } from '../../../platform/terminal/common/environmentVariableShared.js';
import { IStartExtensionTerminalRequest, ITerminalProcessExtHostProxy, ITerminalProfileResolverService, ITerminalProfileService } from '../../contrib/terminal/common/terminal.js';
import { IRemoteAgentService } from '../../services/remote/common/remoteAgentService.js';
import { OperatingSystem, OS } from '../../../base/common/platform.js';
import { TerminalEditorLocationOptions } from 'vscode';
import { Promises } from '../../../base/common/async.js';
import { ISerializableEnvironmentDescriptionMap, ISerializableEnvironmentVariableCollection } from '../../../platform/terminal/common/environmentVariable.js';
import { ITerminalLinkProviderService } from '../../contrib/terminalContrib/links/browser/links.js';
import { ITerminalQuickFixService, ITerminalQuickFix, TerminalQuickFixType } from '../../contrib/terminalContrib/quickFix/browser/quickFix.js';
import { TerminalCapability } from '../../../platform/terminal/common/capabilities/capabilities.js';
import { ITerminalCompletionService } from '../../contrib/terminalContrib/suggest/browser/terminalCompletionService.js';
import { IWorkbenchEnvironmentService } from '../../services/environment/common/environmentService.js';
import { hasKey } from '../../../base/common/types.js';

interface TerminalProcessProxyEntry extends IDisposable {
	readonly proxy: ITerminalProcessExtHostProxy;
}

@extHostNamedCustomer(MainContext.MainThreadTerminalService)
export class MainThreadTerminalService extends Disposable implements MainThreadTerminalServiceShape {

	private readonly _proxy: ExtHostTerminalServiceShape;

	/**
	 * Stores a map from a temporary terminal id (a UUID generated on the extension host side)
	 * to a numeric terminal id (an id generated on the renderer side)
	 * This comes in play only when dealing with terminals created on the extension host side
	 */
	private readonly _extHostTerminals = new Map<string, Promise<ITerminalInstance>>();
	private readonly _terminalProcessProxies = this._register(new DisposableMap<number, TerminalProcessProxyEntry>());
	private readonly _profileProviders = this._register(new DisposableMap<string, IDisposable>());
	private readonly _completionProviders = this._register(new DisposableMap<string, IDisposable>());
	private readonly _quickFixProviders = this._register(new DisposableMap<string, IDisposable>());
	private readonly _dataEventTracker = this._register(new MutableDisposable<TerminalDataEventTracker>());
	private readonly _sendCommandEventListener = this._register(new MutableDisposable());

	/**
	 * A single shared terminal link provider for the exthost. When an ext registers a link
	 * provider, this is registered with the terminal on the renderer side and all links are
	 * provided through this, even from multiple ext link providers. Xterm should remove lower
	 * priority intersecting links itself.
	 */
	private readonly _linkProvider = this._register(new MutableDisposable());

	private _os: OperatingSystem = OS;

	constructor(
		_extHostContext: IExtHostContext,
		@ITerminalService private readonly _terminalService: ITerminalService,
		@ITerminalLinkProviderService private readonly _terminalLinkProviderService: ITerminalLinkProviderService,
		@ITerminalQuickFixService private readonly _terminalQuickFixService: ITerminalQuickFixService,
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
		@IEnvironmentVariableService private readonly _environmentVariableService: IEnvironmentVariableService,
		@ILogService private readonly _logService: ILogService,
		@ITerminalProfileResolverService private readonly _terminalProfileResolverService: ITerminalProfileResolverService,
		@IRemoteAgentService remoteAgentService: IRemoteAgentService,
		@ITerminalGroupService private readonly _terminalGroupService: ITerminalGroupService,
		@ITerminalEditorService private readonly _terminalEditorService: ITerminalEditorService,
		@ITerminalProfileService private readonly _terminalProfileService: ITerminalProfileService,
		@ITerminalCompletionService private readonly _terminalCompletionService: ITerminalCompletionService,
		@IWorkbenchEnvironmentService private readonly _environmentService: IWorkbenchEnvironmentService,
	) {
		super();
		this._proxy = _extHostContext.getProxy(ExtHostContext.ExtHostTerminalService);

		// ITerminalService listeners
		this._register(_terminalService.onDidCreateInstance((instance) => {
			this._onTerminalOpened(instance);
			this._onInstanceDimensionsChanged(instance);
		}));

		this._register(_terminalService.onDidDisposeInstance(instance => this._onTerminalDisposed(instance)));
		this._register(_terminalService.onAnyInstanceProcessIdReady(instance => this._onTerminalProcessIdReady(instance)));
		this._register(_terminalService.onDidChangeInstanceDimensions(instance => this._onInstanceDimensionsChanged(instance)));
		this._register(_terminalService.onAnyInstanceMaximumDimensionsChange(instance => this._onInstanceMaximumDimensionsChanged(instance)));
		this._register(_terminalService.onDidRequestStartExtensionTerminal(e => this._onRequestStartExtensionTerminal(e)));
		this._register(_terminalService.onDidChangeActiveInstance(instance => this._onActiveTerminalChanged(instance ? instance.instanceId : null)));
		this._register(_terminalService.onAnyInstanceTitleChange(instance => instance && this._onTitleChanged(instance.instanceId, instance.title)));
		this._register(_terminalService.onAnyInstanceDataInput(instance => this._proxy.$acceptTerminalInteraction(instance.instanceId)));
		this._register(_terminalService.onAnyInstanceSelectionChange(instance => this._proxy.$acceptTerminalSelection(instance.instanceId, instance.selection)));
		this._register(_terminalService.onAnyInstanceShellTypeChanged(instance => this._onShellTypeChanged(instance.instanceId)));

		// Set initial ext host state
		for (const instance of this._terminalService.instances) {
			this._onTerminalOpened(instance);
			instance.processReady.then(() => this._onTerminalProcessIdReady(instance));
			if (instance.shellType) {
				this._proxy.$acceptTerminalShellType(instance.instanceId, instance.shellType);
			}
		}
		const activeInstance = this._terminalService.activeInstance;
		consoleObservableLogger.debug(`constructor(_extHostContext=${_extHostContext},_terminalService=${_terminalService},_terminalLinkProviderService=${_terminalLinkProviderService},_terminalQuickFixService=${_terminalQuickFixService},_instantiationService=${_instantiationService},_environmentVariableService=${_environmentVariableService},_logService=${_logService},_terminalProfileResolverService=${_terminalProfileResolverService},remoteAgentService=${remoteAgentService},_terminalGroupService=${_terminalGroupService},_terminalEditorService=${_terminalEditorService},_terminalProfileService=${_terminalProfileService},_terminalCompletionService=${_terminalCompletionService},_environmentService=${_environmentService}): activeInstance → ${activeInstance}`);
		if (activeInstance) {
			this._proxy.$acceptActiveTerminalChanged(activeInstance.instanceId);
		}
		if (this._environmentVariableService.collections.size > 0) {
			const collectionAsArray = [...this._environmentVariableService.collections.entries()];
			consoleObservableLogger.debug(`constructor(_extHostContext=${_extHostContext},_terminalService=${_terminalService},_terminalLinkProviderService=${_terminalLinkProviderService},_terminalQuickFixService=${_terminalQuickFixService},_instantiationService=${_instantiationService},_environmentVariableService=${_environmentVariableService},_logService=${_logService},_terminalProfileResolverService=${_terminalProfileResolverService},remoteAgentService=${remoteAgentService},_terminalGroupService=${_terminalGroupService},_terminalEditorService=${_terminalEditorService},_terminalProfileService=${_terminalProfileService},_terminalCompletionService=${_terminalCompletionService},_environmentService=${_environmentService}): collectionAsArray → ${collectionAsArray}`);
			const serializedCollections: [string, ISerializableEnvironmentVariableCollection][] = collectionAsArray.map(e => {
				return [e[0], serializeEnvironmentVariableCollection(e[1].map)];
			});
			this._proxy.$initEnvironmentVariableCollections(serializedCollections);
		}
		remoteAgentService.getEnvironment().then(async env => {
			this._os = env?.os || OS;
			this._updateDefaultProfile();
		});
		this._register(this._terminalProfileService.onDidChangeAvailableProfiles(() => this._updateDefaultProfile()));
	}

	private async _updateDefaultProfile() {
		consoleObservableLogger.debug('>>> Entering _updateDefaultProfile()');
		const remoteAuthority = this._environmentService.remoteAuthority;
		const defaultProfile = this._terminalProfileResolverService.getDefaultProfile({ remoteAuthority, os: this._os });
		consoleObservableLogger.debug(`_updateDefaultProfile(): remoteAuthority → ${remoteAuthority}`);
		consoleObservableLogger.debug(`_updateDefaultProfile(): defaultProfile → ${defaultProfile}`);
		const defaultAutomationProfile = this._terminalProfileResolverService.getDefaultProfile({ remoteAuthority, os: this._os, allowAutomationShell: true });
		this._proxy.$acceptDefaultProfile(...await Promise.all([defaultProfile, defaultAutomationProfile]));
		consoleObservableLogger.debug(`_updateDefaultProfile(): defaultAutomationProfile → ${defaultAutomationProfile}`);
	}

	private async _getTerminalInstance(id: ExtHostTerminalIdentifier): Promise<ITerminalInstance | undefined> {
		if (typeof id === 'string') {
			consoleObservableLogger.debug(`>>> Entering _getTerminalInstance(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _getTerminalInstance(id=${id})`);
			return this._extHostTerminals.get(id);
		}
		return this._terminalService.getInstanceFromId(id);
	}

	public async $createTerminal(extHostTerminalId: string, launchConfig: TerminalLaunchConfig): Promise<void> {
		const shellLaunchConfig: IShellLaunchConfig = {
			name: launchConfig.name,
			executable: launchConfig.shellPath,
			args: launchConfig.shellArgs,
			cwd: typeof launchConfig.cwd === 'string' ? launchConfig.cwd : URI.revive(launchConfig.cwd),
			icon: launchConfig.icon,
			color: launchConfig.color,
			initialText: launchConfig.initialText,
			waitOnExit: launchConfig.waitOnExit,
			ignoreConfigurationCwd: true,
			env: launchConfig.env,
			strictEnv: launchConfig.strictEnv,
			hideFromUser: launchConfig.hideFromUser,
			customPtyImplementation: launchConfig.isExtensionCustomPtyTerminal
				? (id, cols, rows) => new TerminalProcessExtHostProxy(id, cols, rows, this._terminalService)
				: undefined,
			extHostTerminalId,
			forceShellIntegration: launchConfig.forceShellIntegration,
			isFeatureTerminal: launchConfig.isFeatureTerminal,
			[remoteResolverTerminal]: launchConfig.isRemoteResolverTerminal || undefined,
			isExtensionOwnedTerminal: launchConfig.isExtensionOwnedTerminal,
			useShellEnvironment: launchConfig.useShellEnvironment,
			isTransient: launchConfig.isTransient,
			shellIntegrationNonce: launchConfig.shellIntegrationNonce,
			titleTemplate: launchConfig.titleTemplate,
		};
		const terminal = Promises.withAsyncBody<ITerminalInstance>(async r => {
			const terminal = await this._terminalService.createTerminal({
				config: shellLaunchConfig,
				cwd: launchConfig.isRemoteResolverTerminal ? shellLaunchConfig.cwd : undefined,
				location: await this._deserializeParentTerminal(launchConfig.location)
			});
			r(terminal);
		});
		this._extHostTerminals.set(extHostTerminalId, terminal);
		const terminalInstance = await terminal;
		this._register(terminalInstance.onDisposed(() => {
			this._extHostTerminals.delete(extHostTerminalId);
		}));
	}

	private async _deserializeParentTerminal(location?: TerminalLocation | TerminalEditorLocationOptions | { parentTerminal: ExtHostTerminalIdentifier } | { splitActiveTerminal: boolean; location?: TerminalLocation }): Promise<TerminalLocation | TerminalEditorLocationOptions | { parentTerminal: ITerminalInstance } | { splitActiveTerminal: boolean } | undefined> {
		if (typeof location === 'object' && hasKey(location, { parentTerminal: true })) {
			consoleObservableLogger.debug(`>>> Entering _deserializeParentTerminal(location=${location})`);
			const parentTerminal = await this._extHostTerminals.get(location.parentTerminal.toString());
			consoleObservableLogger.debug(`<<< Exiting _deserializeParentTerminal(location=${location})`);
			consoleObservableLogger.debug(`_deserializeParentTerminal(location=${location}): parentTerminal → ${parentTerminal}`);
			return parentTerminal ? { parentTerminal } : undefined;
		}
		return location;
	}

	public async $show(id: ExtHostTerminalIdentifier, preserveFocus: boolean): Promise<void> {
		const terminalInstance = await this._getTerminalInstance(id);
		consoleObservableLogger.debug(`$show(id=${id},preserveFocus=${preserveFocus}): terminalInstance → ${terminalInstance}`);
		if (terminalInstance) {
			consoleObservableLogger.debug(`>>> Entering $show(id=${id},preserveFocus=${preserveFocus})`);
			this._terminalService.setActiveInstance(terminalInstance);
			if (terminalInstance.target === TerminalLocation.Editor) {
				await this._terminalEditorService.revealActiveEditor(preserveFocus);
			} else {
				await this._terminalGroupService.showPanel(!preserveFocus);
				consoleObservableLogger.debug(`<<< Exiting $show(id=${id},preserveFocus=${preserveFocus})`);
			}
		}
	}

	public async $hide(id: ExtHostTerminalIdentifier): Promise<void> {
		const instanceToHide = await this._getTerminalInstance(id);
		consoleObservableLogger.debug(`$hide(id=${id}): instanceToHide → ${instanceToHide}`);
		const activeInstance = this._terminalService.activeInstance;
		consoleObservableLogger.debug(`$hide(id=${id}): activeInstance → ${activeInstance}`);
		if (activeInstance && activeInstance.instanceId === instanceToHide?.instanceId && activeInstance.target !== TerminalLocation.Editor) {
			consoleObservableLogger.debug(`>>> Entering $hide(id=${id})`);
			this._terminalGroupService.hidePanel();
			consoleObservableLogger.debug(`<<< Exiting $hide(id=${id})`);
		}
	}

	public async $dispose(id: ExtHostTerminalIdentifier): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $dispose(id=${id})`);
		(await this._getTerminalInstance(id))?.dispose(TerminalExitReason.Extension);
		consoleObservableLogger.debug(`<<< Exiting $dispose(id=${id})`);
	}

	public async $sendText(id: ExtHostTerminalIdentifier, text: string, shouldExecute: boolean): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $sendText(id=${id},text=${text},shouldExecute=${shouldExecute})`);
		const instance = await this._getTerminalInstance(id);
		consoleObservableLogger.debug(`$sendText(id=${id},text=${text},shouldExecute=${shouldExecute}): instance → ${instance}`);
		await instance?.sendText(text, shouldExecute);
		consoleObservableLogger.debug(`<<< Exiting $sendText(id=${id},text=${text},shouldExecute=${shouldExecute})`);
	}

	public $sendProcessExit(terminalId: number, exitCode: number | undefined): void {
		consoleObservableLogger.debug(`>>> Entering $sendProcessExit(terminalId=${terminalId},exitCode=${exitCode})`);
		this._terminalProcessProxies.get(terminalId)?.proxy.emitExit(exitCode);
		consoleObservableLogger.debug(`<<< Exiting $sendProcessExit(terminalId=${terminalId},exitCode=${exitCode})`);
	}

	public $startSendingDataEvents(): void {
		if (!this._dataEventTracker.value) {
			consoleObservableLogger.debug('>>> Entering $startSendingDataEvents()');
			this._dataEventTracker.value = this._instantiationService.createInstance(TerminalDataEventTracker, (id, data) => {
				this._onTerminalData(id, data);
			});
			// Send initial events if they exist
			for (const instance of this._terminalService.instances) {
				for (const data of instance.initialDataEvents || []) {
					this._onTerminalData(instance.instanceId, data);
					consoleObservableLogger.debug('<<< Exiting $startSendingDataEvents()');
				}
			}
		}
	}

	public $stopSendingDataEvents(): void {
		consoleObservableLogger.debug('>>> Entering $stopSendingDataEvents()');
		this._dataEventTracker.clear();
		consoleObservableLogger.debug('<<< Exiting $stopSendingDataEvents()');
	}

	public $startSendingCommandEvents(): void {
		if (this._sendCommandEventListener.value) {
			consoleObservableLogger.debug('>>> Entering $startSendingCommandEvents()');
			return;
		}

		const multiplexer = this._terminalService.createOnInstanceCapabilityEvent(TerminalCapability.CommandDetection, capability => capability.onCommandFinished);
		const sub = multiplexer.event(e => {
			this._onDidExecuteCommand(e.instance.instanceId, {
				commandLine: e.data.command,
				// TODO: Convert to URI if possible
				cwd: e.data.cwd,
				exitCode: e.data.exitCode,
				output: e.data.getOutput()
			});
		});
		this._sendCommandEventListener.value = combinedDisposable(multiplexer, sub);
		consoleObservableLogger.debug(`$startSendingCommandEvents(): multiplexer → ${multiplexer}`);
	}

	public $stopSendingCommandEvents(): void {
		consoleObservableLogger.debug('>>> Entering $stopSendingCommandEvents()');
		this._sendCommandEventListener.clear();
		consoleObservableLogger.debug('<<< Exiting $stopSendingCommandEvents()');
	}

	public $startLinkProvider(): void {
		consoleObservableLogger.debug('>>> Entering $startLinkProvider()');
		this._linkProvider.value = this._terminalLinkProviderService.registerLinkProvider(new ExtensionTerminalLinkProvider(this._proxy));
		consoleObservableLogger.debug('<<< Exiting $startLinkProvider()');
	}

	public $stopLinkProvider(): void {
		consoleObservableLogger.debug('>>> Entering $stopLinkProvider()');
		this._linkProvider.clear();
		consoleObservableLogger.debug('<<< Exiting $stopLinkProvider()');
	}

	public $registerProcessSupport(isSupported: boolean): void {
		consoleObservableLogger.debug(`>>> Entering $registerProcessSupport(isSupported=${isSupported})`);
		this._terminalService.registerProcessSupport(isSupported);
		consoleObservableLogger.debug(`<<< Exiting $registerProcessSupport(isSupported=${isSupported})`);
	}

	public $registerCompletionProvider(id: string, extensionIdentifier: string, ...triggerCharacters: string[]): void {
		this._completionProviders.set(id, this._terminalCompletionService.registerTerminalCompletionProvider(extensionIdentifier, id, {
			id,
			provideCompletions: async (commandLine, cursorIndex, token) => {
				consoleObservableLogger.debug(`>>> Entering $registerCompletionProvider(id=${id},extensionIdentifier=${extensionIdentifier},triggerCharacters=${triggerCharacters})`);
				const completions = await this._proxy.$provideTerminalCompletions(id, { commandLine, cursorIndex }, token);
				if (!completions) {
					return undefined;
				}
				if (completions.resourceOptions) {
					const { cwd, globPattern, ...rest } = completions.resourceOptions;
					return {
						items: completions.items?.map(c => ({
							provider: `ext:${id}`,
							...c,
						})),
						resourceOptions: {
							...rest,
							cwd,
							globPattern
						}
					};
				}
				return completions.items?.map(c => ({
					provider: `ext:${id}`,
					...c,
				}));
			}
		}, ...triggerCharacters));
	}

	public $unregisterCompletionProvider(id: string): void {
		consoleObservableLogger.debug(`>>> Entering $unregisterCompletionProvider(id=${id})`);
		this._completionProviders.deleteAndDispose(id);
		consoleObservableLogger.debug(`<<< Exiting $unregisterCompletionProvider(id=${id})`);
	}

	public $registerProfileProvider(id: string, extensionIdentifier: string): void {
		// Proxy profile provider requests through the extension host
		this._profileProviders.set(id, this._terminalProfileService.registerTerminalProfileProvider(extensionIdentifier, id, {
			createContributedTerminalProfile: async (options) => {
				consoleObservableLogger.debug(`>>> Entering $registerProfileProvider(id=${id},extensionIdentifier=${extensionIdentifier})`);
				consoleObservableLogger.debug(`<<< Exiting $registerProfileProvider(id=${id},extensionIdentifier=${extensionIdentifier})`);
				return this._proxy.$createContributedProfileTerminal(id, options);
			}
		}));
	}

	public $unregisterProfileProvider(id: string): void {
		consoleObservableLogger.debug(`>>> Entering $unregisterProfileProvider(id=${id})`);
		this._profileProviders.deleteAndDispose(id);
		consoleObservableLogger.debug(`<<< Exiting $unregisterProfileProvider(id=${id})`);
	}

	public async $registerQuickFixProvider(id: string, extensionId: string): Promise<void> {
		this._quickFixProviders.set(id, this._terminalQuickFixService.registerQuickFixProvider(id, {
			provideTerminalQuickFixes: async (terminalCommand, lines, options, token) => {
				consoleObservableLogger.debug(`>>> Entering $registerQuickFixProvider(id=${id},extensionId=${extensionId})`);
				if (token.isCancellationRequested) {
					return;
				}
				if (options.outputMatcher?.length && options.outputMatcher.length > 40) {
					options.outputMatcher.length = 40;
					this._logService.warn('Cannot exceed output matcher length of 40');
				}
				const commandLineMatch = terminalCommand.command.match(options.commandLineMatcher);
				consoleObservableLogger.debug(`$registerQuickFixProvider(id=${id},extensionId=${extensionId}): commandLineMatch → ${commandLineMatch}`);
				if (!commandLineMatch || !lines) {
					return;
				}
				const outputMatcher = options.outputMatcher;
				let outputMatch;
				if (outputMatcher) {
					outputMatch = getOutputMatchForLines(lines, outputMatcher);
				}
				if (!outputMatch) {
					consoleObservableLogger.debug(`$registerQuickFixProvider(id=${id},extensionId=${extensionId}): outputMatch → ${outputMatch}`);
					return;
				}
				const matchResult = { commandLineMatch, outputMatch, commandLine: terminalCommand.command };

				if (matchResult) {
					const result = await this._proxy.$provideTerminalQuickFixes(id, matchResult, token);
					consoleObservableLogger.debug(`$registerQuickFixProvider(id=${id},extensionId=${extensionId}): result → ${result}`);
					if (result && Array.isArray(result)) {
						return result.map(r => parseQuickFix(id, extensionId, r));
					} else if (result) {
						consoleObservableLogger.debug(`<<< Exiting $registerQuickFixProvider(id=${id},extensionId=${extensionId})`);
						consoleObservableLogger.debug(`>>> Entering parseQuickFix(id=${id},source=${source},fix=${fix})`);
						return parseQuickFix(id, extensionId, result);
					}
				}
				return;
			}
		}));
	}

	public $unregisterQuickFixProvider(id: string): void {
		consoleObservableLogger.debug(`>>> Entering $unregisterQuickFixProvider(id=${id})`);
		this._quickFixProviders.deleteAndDispose(id);
		consoleObservableLogger.debug(`<<< Exiting $unregisterQuickFixProvider(id=${id})`);
	}

	private _onActiveTerminalChanged(terminalId: number | null): void {
		consoleObservableLogger.debug(`>>> Entering _onActiveTerminalChanged(terminalId=${terminalId})`);
		this._proxy.$acceptActiveTerminalChanged(terminalId);
		consoleObservableLogger.debug(`<<< Exiting _onActiveTerminalChanged(terminalId=${terminalId})`);
	}

	private _onTerminalData(terminalId: number, data: string): void {
		consoleObservableLogger.debug(`>>> Entering _onTerminalData(terminalId=${terminalId},data=${data})`);
		this._proxy.$acceptTerminalProcessData(terminalId, data);
		consoleObservableLogger.debug(`<<< Exiting _onTerminalData(terminalId=${terminalId},data=${data})`);
	}

	private _onDidExecuteCommand(terminalId: number, command: ITerminalCommandDto): void {
		consoleObservableLogger.debug(`>>> Entering _onDidExecuteCommand(terminalId=${terminalId},command=${command})`);
		this._proxy.$acceptDidExecuteCommand(terminalId, command);
		consoleObservableLogger.debug(`<<< Exiting _onDidExecuteCommand(terminalId=${terminalId},command=${command})`);
	}

	private _onTitleChanged(terminalId: number, name: string): void {
		consoleObservableLogger.debug(`>>> Entering _onTitleChanged(terminalId=${terminalId},name=${name})`);
		this._proxy.$acceptTerminalTitleChange(terminalId, name);
		consoleObservableLogger.debug(`<<< Exiting _onTitleChanged(terminalId=${terminalId},name=${name})`);
	}

	private _onShellTypeChanged(terminalId: number): void {
		const terminalInstance = this._terminalService.getInstanceFromId(terminalId);
		consoleObservableLogger.debug(`_onShellTypeChanged(terminalId=${terminalId}): terminalInstance → ${terminalInstance}`);
		if (terminalInstance) {
			consoleObservableLogger.debug(`>>> Entering _onShellTypeChanged(terminalId=${terminalId})`);
			this._proxy.$acceptTerminalShellType(terminalId, terminalInstance.shellType);
			consoleObservableLogger.debug(`<<< Exiting _onShellTypeChanged(terminalId=${terminalId})`);
		}
	}

	private _onTerminalDisposed(terminalInstance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _onTerminalDisposed(terminalInstance=${terminalInstance})`);
		this._proxy.$acceptTerminalClosed(terminalInstance.instanceId, terminalInstance.exitCode, terminalInstance.exitReason ?? TerminalExitReason.Unknown);
		this._terminalProcessProxies.deleteAndDispose(terminalInstance.instanceId);
		consoleObservableLogger.debug(`<<< Exiting _onTerminalDisposed(terminalInstance=${terminalInstance})`);
	}

	private _onTerminalOpened(terminalInstance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _onTerminalOpened(terminalInstance=${terminalInstance})`);
		const extHostTerminalId = terminalInstance.shellLaunchConfig.extHostTerminalId;
		const shellLaunchConfigDto: IShellLaunchConfigDto = {
			name: terminalInstance.shellLaunchConfig.name,
			executable: terminalInstance.shellLaunchConfig.executable,
			args: terminalInstance.shellLaunchConfig.args,
			cwd: terminalInstance.shellLaunchConfig.cwd,
			env: terminalInstance.shellLaunchConfig.env,
			hideFromUser: terminalInstance.shellLaunchConfig.hideFromUser,
			tabActions: terminalInstance.shellLaunchConfig.tabActions,
			titleTemplate: terminalInstance.shellLaunchConfig.titleTemplate
		};
		this._proxy.$acceptTerminalOpened(terminalInstance.instanceId, extHostTerminalId, terminalInstance.title, shellLaunchConfigDto);
		consoleObservableLogger.debug(`<<< Exiting _onTerminalOpened(terminalInstance=${terminalInstance})`);
	}

	private _onTerminalProcessIdReady(terminalInstance: ITerminalInstance): void {
		if (terminalInstance.processId === undefined) {
			consoleObservableLogger.debug(`>>> Entering _onTerminalProcessIdReady(terminalInstance=${terminalInstance})`);
			consoleObservableLogger.debug(`<<< Exiting _onTerminalProcessIdReady(terminalInstance=${terminalInstance})`);
			return;
		}
		this._proxy.$acceptTerminalProcessId(terminalInstance.instanceId, terminalInstance.processId);
	}

	private _onInstanceDimensionsChanged(instance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _onInstanceDimensionsChanged(instance=${instance})`);
		this._proxy.$acceptTerminalDimensions(instance.instanceId, instance.cols, instance.rows);
		consoleObservableLogger.debug(`<<< Exiting _onInstanceDimensionsChanged(instance=${instance})`);
	}

	private _onInstanceMaximumDimensionsChanged(instance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _onInstanceMaximumDimensionsChanged(instance=${instance})`);
		this._proxy.$acceptTerminalMaximumDimensions(instance.instanceId, instance.maxCols, instance.maxRows);
		consoleObservableLogger.debug(`<<< Exiting _onInstanceMaximumDimensionsChanged(instance=${instance})`);
	}

	private _onRequestStartExtensionTerminal(request: IStartExtensionTerminalRequest): void {
		consoleObservableLogger.debug(`>>> Entering _onRequestStartExtensionTerminal(request=${request})`);
		const proxy = request.proxy;
		const store = new DisposableStore();
		consoleObservableLogger.debug(`_onRequestStartExtensionTerminal(request=${request}): store → ${store}`);
		store.add(proxy);
		this._terminalProcessProxies.set(proxy.instanceId, { proxy, dispose: () => store.dispose() });

		// Note that onResize is not being listened to here as it needs to fire when max dimensions
		// change, excluding the dimension override
		const initialDimensions: ITerminalDimensionsDto | undefined = request.cols && request.rows ? {
			columns: request.cols,
			rows: request.rows
		} : undefined;

		this._proxy.$startExtensionTerminal(
			proxy.instanceId,
			initialDimensions
		).then(request.callback);

		store.add(proxy.onInput(data => this._proxy.$acceptProcessInput(proxy.instanceId, data)));
		store.add(proxy.onShutdown(immediate => this._proxy.$acceptProcessShutdown(proxy.instanceId, immediate)));
		store.add(proxy.onRequestCwd(() => this._proxy.$acceptProcessRequestCwd(proxy.instanceId)));
		store.add(proxy.onRequestInitialCwd(() => this._proxy.$acceptProcessRequestInitialCwd(proxy.instanceId)));
		consoleObservableLogger.debug(`<<< Exiting _onRequestStartExtensionTerminal(request=${request})`);
	}

	public $sendProcessData(terminalId: number, data: string): void {
		consoleObservableLogger.debug(`>>> Entering $sendProcessData(terminalId=${terminalId},data=${data})`);
		this._terminalProcessProxies.get(terminalId)?.proxy.emitData(data);
		consoleObservableLogger.debug(`<<< Exiting $sendProcessData(terminalId=${terminalId},data=${data})`);
	}

	public $sendProcessReady(terminalId: number, pid: number, cwd: string, windowsPty: IProcessReadyWindowsPty | undefined): void {
		consoleObservableLogger.debug(`>>> Entering $sendProcessReady(terminalId=${terminalId},pid=${pid},cwd=${cwd},windowsPty=${windowsPty})`);
		this._terminalProcessProxies.get(terminalId)?.proxy.emitReady(pid, cwd, windowsPty);
		consoleObservableLogger.debug(`<<< Exiting $sendProcessReady(terminalId=${terminalId},pid=${pid},cwd=${cwd},windowsPty=${windowsPty})`);
	}

	public $sendProcessProperty(terminalId: number, property: IProcessProperty): void {
		if (property.type === ProcessPropertyType.Title) {
			consoleObservableLogger.debug(`>>> Entering $sendProcessProperty(terminalId=${terminalId},property=${property})`);
			const instance = this._terminalService.getInstanceFromId(terminalId);
			instance?.rename(property.value as IProcessPropertyMap[ProcessPropertyType.Title]);
			consoleObservableLogger.debug(`<<< Exiting $sendProcessProperty(terminalId=${terminalId},property=${property})`);
			consoleObservableLogger.debug(`$sendProcessProperty(terminalId=${terminalId},property=${property}): instance → ${instance}`);
		}
		this._terminalProcessProxies.get(terminalId)?.proxy.emitProcessProperty(property);
	}

	$setEnvironmentVariableCollection(extensionIdentifier: string, persistent: boolean, collection: ISerializableEnvironmentVariableCollection | undefined, descriptionMap: ISerializableEnvironmentDescriptionMap): void {
		if (collection) {
			consoleObservableLogger.debug(`>>> Entering $setEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},persistent=${persistent},collection=${collection},descriptionMap=${descriptionMap})`); const _start = Date.now();
			const translatedCollection = {
				persistent,
				map: deserializeEnvironmentVariableCollection(collection),
				descriptionMap: deserializeEnvironmentDescriptionMap(descriptionMap)
			};
			consoleObservableLogger.debug(`<<< Exiting $setEnvironmentVariableCollection(extensionIdentifier=${extensionIdentifier},persistent=${persistent},collection=${collection},descriptionMap=${descriptionMap})`);
			this._environmentVariableService.set(extensionIdentifier, translatedCollection);
		} else {
			this._environmentVariableService.delete(extensionIdentifier);
		}
	}
}

/**
 * Encapsulates temporary tracking of data events from terminal instances, once disposed all
 * listeners are removed.
 */
class TerminalDataEventTracker extends Disposable {
	private readonly _bufferer: TerminalDataBufferer;
	private readonly _instanceListeners = this._register(new DisposableMap<number>());

	constructor(
		private readonly _callback: (id: number, data: string) => void,
		@ITerminalService private readonly _terminalService: ITerminalService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_callback=${_callback},_terminalService=${_terminalService})`);

		this._register(this._bufferer = new TerminalDataBufferer(this._callback));

		for (const instance of this._terminalService.instances) {
			this._registerInstance(instance);
		}
		this._register(this._terminalService.onDidCreateInstance(instance => this._registerInstance(instance)));
		this._register(this._terminalService.onDidDisposeInstance(instance => {
			this._bufferer.stopBuffering(instance.instanceId);
			this._instanceListeners.deleteAndDispose(instance.instanceId);
			consoleObservableLogger.debug(`<<< Exiting constructor(_callback=${_callback},_terminalService=${_terminalService})`);
		}));
	}

	private _registerInstance(instance: ITerminalInstance): void {
		consoleObservableLogger.debug(`>>> Entering _registerInstance(instance=${instance})`);
		// Buffer data events to reduce the amount of messages going to the extension host
		this._instanceListeners.set(instance.instanceId, this._bufferer.startBuffering(instance.instanceId, instance.onData));
		consoleObservableLogger.debug(`<<< Exiting _registerInstance(instance=${instance})`);
	}
}

class ExtensionTerminalLinkProvider implements ITerminalExternalLinkProvider {
	constructor(
		private readonly _proxy: ExtHostTerminalServiceShape
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_proxy=${_proxy})`);
	}

	async provideLinks(instance: ITerminalInstance, line: string): Promise<ITerminalLink[] | undefined> {
		consoleObservableLogger.debug(`>>> Entering provideLinks(instance=${instance},line=${line})`);
		const proxy = this._proxy;
		const extHostLinks = await proxy.$provideLinks(instance.instanceId, line);
		consoleObservableLogger.debug(`<<< Exiting provideLinks(instance=${instance},line=${line})`);
		return extHostLinks.map(dto => ({
			id: dto.id,
			startIndex: dto.startIndex,
			length: dto.length,
			label: dto.label,
			activate: () => proxy.$activateLink(instance.instanceId, dto.id)
		}));
	}
}

export function getOutputMatchForLines(lines: string[], outputMatcher: ITerminalOutputMatcher): ITerminalOutputMatch | undefined {
	consoleObservableLogger.debug(`>>> Entering getOutputMatchForLines(lines=${lines},outputMatcher=${outputMatcher})`);
	const match: RegExpMatchArray | null | undefined = lines.join('\n').match(outputMatcher.lineMatcher);
	consoleObservableLogger.debug(`<<< Exiting getOutputMatchForLines(lines=${lines},outputMatcher=${outputMatcher})`);
	return match ? { regexMatch: match, outputLines: lines } : undefined;
}

function parseQuickFix(id: string, source: string, fix: TerminalQuickFix): ITerminalQuickFix {
	let type = TerminalQuickFixType.TerminalCommand;
	if (hasKey(fix, { uri: true })) {
		consoleObservableLogger.debug(`>>> Entering parseQuickFix(id=${id},source=${source},fix=${fix})`);
		fix.uri = URI.revive(fix.uri);
		type = TerminalQuickFixType.Opener;
	} else if (hasKey(fix, { id: true })) {
		type = TerminalQuickFixType.VscodeCommand;
	}
	return { id, type, source, ...fix };
}
