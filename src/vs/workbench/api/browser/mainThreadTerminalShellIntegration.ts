consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { Disposable, toDisposable, type IDisposable } from '../../../base/common/lifecycle.js';
import { TerminalCapability, type ITerminalCommand } from '../../../platform/terminal/common/capabilities/capabilities.js';
import { ExtHostContext, MainContext, type ExtHostTerminalShellIntegrationShape, type MainThreadTerminalShellIntegrationShape } from '../common/extHost.protocol.js';
import { ITerminalService, type ITerminalInstance } from '../../contrib/terminal/browser/terminal.js';
import { IWorkbenchEnvironmentService } from '../../services/environment/common/environmentService.js';
import { extHostNamedCustomer, type IExtHostContext } from '../../services/extensions/common/extHostCustomers.js';
import { TerminalShellExecutionCommandLineConfidence } from '../common/extHostTypes.js';
import { IExtensionService } from '../../services/extensions/common/extensions.js';

@extHostNamedCustomer(MainContext.MainThreadTerminalShellIntegration)
export class MainThreadTerminalShellIntegration extends Disposable implements MainThreadTerminalShellIntegrationShape {
	private readonly _proxy: ExtHostTerminalShellIntegrationShape;

	constructor(
		extHostContext: IExtHostContext,
		@ITerminalService private readonly _terminalService: ITerminalService,
		@IWorkbenchEnvironmentService workbenchEnvironmentService: IWorkbenchEnvironmentService,
		@IExtensionService private readonly _extensionService: IExtensionService
	) {
		super();

		this._proxy = extHostContext.getProxy(ExtHostContext.ExtHostTerminalShellIntegration);

		const instanceDataListeners: Map<number, IDisposable> = new Map();
		this._register(toDisposable(() => {
			for (const listener of instanceDataListeners.values()) {
				listener.dispose();
			}
		}));

		// onDidChangeTerminalShellIntegration initial state
		for (const terminal of this._terminalService.instances) {
			const cmdDetection = terminal.capabilities.get(TerminalCapability.CommandDetection);
			consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): cmdDetection → ${cmdDetection}`);
			if (cmdDetection) {
				this._enableShellIntegration(terminal);
			}
		}

		// onDidChangeTerminalShellIntegration via command detection
		const onDidAddCommandDetection = this._store.add(this._terminalService.createOnInstanceEvent(instance => {
			return Event.map(
				instance.capabilities.onDidAddCommandDetectionCapability,
				() => instance
			);
		})).event;
		this._store.add(onDidAddCommandDetection(e => this._enableShellIntegration(e)));
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): onDidAddCommandDetection → ${onDidAddCommandDetection}`);

		// onDidChangeTerminalShellIntegration via cwd
		const cwdChangeEvent = this._store.add(this._terminalService.createOnInstanceCapabilityEvent(TerminalCapability.CwdDetection, e => e.onDidChangeCwd));
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): cwdChangeEvent → ${cwdChangeEvent}`);
		this._store.add(cwdChangeEvent.event(e => {
			this._proxy.$cwdChange(e.instance.instanceId, e.data);
		}));

		// onDidChangeTerminalShellIntegration via env
		const envChangeEvent = this._store.add(this._terminalService.createOnInstanceCapabilityEvent(TerminalCapability.ShellEnvDetection, e => e.onDidChangeEnv));
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): envChangeEvent → ${envChangeEvent}`);
		this._store.add(envChangeEvent.event(e => {
			if (e.data.value && typeof e.data.value === 'object') {
				const envValue = e.data.value as { [key: string]: string | undefined };

				// Extract keys and values
				const keysArr = Object.keys(envValue);
				consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): keysArr → ${keysArr}`);
				const valuesArr = Object.values(envValue);
				consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): valuesArr → ${valuesArr}`);
				this._proxy.$shellEnvChange(e.instance.instanceId, keysArr, valuesArr as string[], e.data.isTrusted);
			}
		}));

		// onDidStartTerminalShellExecution
		const commandDetectionStartEvent = this._store.add(this._terminalService.createOnInstanceCapabilityEvent(TerminalCapability.CommandDetection, e => e.onCommandExecuted));
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): commandDetectionStartEvent → ${commandDetectionStartEvent}`);
		let currentCommand: ITerminalCommand | undefined;
		this._store.add(commandDetectionStartEvent.event(e => {
			// Prevent duplicate events from being sent in case command detection double fires the
			// event
			if (e.data === currentCommand) {
				return;
			}
			// String paths are not exposed in the extension API
			currentCommand = e.data;
			const instanceId = e.instance.instanceId;
			this._proxy.$shellExecutionStart(instanceId, instanceSupportsExecuteCommandApi(e.instance), e.data.command, convertToExtHostCommandLineConfidence(e.data), e.data.isTrusted, e.data.cwd);

			// TerminalShellExecution.createDataStream
			// Debounce events to reduce the message count - when this listener is disposed the events will be flushed
			instanceDataListeners.get(instanceId)?.dispose();
			instanceDataListeners.set(instanceId, Event.accumulate(e.instance.onData, 50, true, this._store)(events => {
				this._proxy.$shellExecutionData(instanceId, events.join(''));
			}));
		}));

		// onDidEndTerminalShellExecution
		const commandDetectionEndEvent = this._store.add(this._terminalService.createOnInstanceCapabilityEvent(TerminalCapability.CommandDetection, e => e.onCommandFinished));
		consoleObservableLogger.debug(`constructor(extHostContext=${extHostContext},_terminalService=${_terminalService},workbenchEnvironmentService=${workbenchEnvironmentService},_extensionService=${_extensionService}): commandDetectionEndEvent → ${commandDetectionEndEvent}`);
		this._store.add(commandDetectionEndEvent.event(e => {
			currentCommand = undefined;
			const instanceId = e.instance.instanceId;
			instanceDataListeners.get(instanceId)?.dispose();
			// Shell integration C (executed) and D (command finished) sequences should always be in
			// their own events, so send this immediately. This means that the D sequence will not
			// be included as it's currently being parsed when the command finished event fires.
			this._proxy.$shellExecutionEnd(instanceId, e.data.command, convertToExtHostCommandLineConfidence(e.data), e.data.isTrusted, e.data.exitCode);
		}));

		// Clean up after dispose
		this._store.add(this._terminalService.onDidDisposeInstance(e => this._proxy.$closeTerminal(e.instanceId)));
	}

	$executeCommand(terminalId: number, commandLine: string): void {
		consoleObservableLogger.debug(`>>> Entering $executeCommand(terminalId=${terminalId},commandLine=${commandLine})`);
		this._terminalService.getInstanceFromId(terminalId)?.runCommand(commandLine, true);
		consoleObservableLogger.debug(`<<< Exiting $executeCommand(terminalId=${terminalId},commandLine=${commandLine})`);
	}

	private _enableShellIntegration(instance: ITerminalInstance): void {
		this._extensionService.activateByEvent('onTerminalShellIntegration:*');
		if (instance.shellType) {
			consoleObservableLogger.debug(`>>> Entering _enableShellIntegration(instance=${instance})`);
			consoleObservableLogger.debug(`<<< Exiting _enableShellIntegration(instance=${instance})`);
			this._extensionService.activateByEvent(`onTerminalShellIntegration:${instance.shellType}`);
		}
		this._proxy.$shellIntegrationChange(instance.instanceId, instanceSupportsExecuteCommandApi(instance));
		const cwdDetection = instance.capabilities.get(TerminalCapability.CwdDetection);
		consoleObservableLogger.debug(`_enableShellIntegration(instance=${instance}): cwdDetection → ${cwdDetection}`);
		if (cwdDetection) {
			this._proxy.$cwdChange(instance.instanceId, cwdDetection.getCwd());
		}
	}
}

function convertToExtHostCommandLineConfidence(command: ITerminalCommand): TerminalShellExecutionCommandLineConfidence {
	switch (command.commandLineConfidence) {
		case 'high':
			return TerminalShellExecutionCommandLineConfidence.High;
		case 'medium':
			return TerminalShellExecutionCommandLineConfidence.Medium;
		case 'low':
		default:
			consoleObservableLogger.debug(`<<< Exiting convertToExtHostCommandLineConfidence(command=${command})`);
			return TerminalShellExecutionCommandLineConfidence.Low;
	}
}

function instanceSupportsExecuteCommandApi(instance: ITerminalInstance): boolean {
	consoleObservableLogger.debug(`>>> Entering instanceSupportsExecuteCommandApi(instance=${instance})`);
	consoleObservableLogger.debug(`<<< Exiting instanceSupportsExecuteCommandApi(instance=${instance})`);
	return instance.shellLaunchConfig.type !== 'Task';
}
