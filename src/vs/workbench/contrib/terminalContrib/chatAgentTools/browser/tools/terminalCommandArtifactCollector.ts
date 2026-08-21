consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../../base/common/uri.js';
import { IChatTerminalToolInvocationData } from '../../../../chat/common/chatService/chatService.js';
import { ITerminalInstance } from '../../../../terminal/browser/terminal.js';
import { getCommandOutputSnapshot } from '../../../../terminal/browser/chatTerminalCommandMirror.js';
import { TerminalCapability, type ITerminalCommand } from '../../../../../../platform/terminal/common/capabilities/capabilities.js';
import { ITerminalLogService } from '../../../../../../platform/terminal/common/terminal.js';

export class TerminalCommandArtifactCollector {
	constructor(
		@ITerminalLogService private readonly _logService: ITerminalLogService,
	) { }

	async capture(
		toolSpecificData: IChatTerminalToolInvocationData,
		instance: ITerminalInstance,
		commandId: string | undefined,
	): Promise<void> {
		if (commandId) {
			consoleObservableLogger.debug(`>>> Entering capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId})`);
			try {
				toolSpecificData.terminalCommandUri = this._createTerminalCommandUri(instance, commandId);
			} catch (error) {
				consoleObservableLogger.error(`Exception in capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): ${(error as Error).message}`, error);
				this._logService.warn(`RunInTerminalTool: Failed to create terminal command URI for ${commandId}`, error);
			}

			const command = await this._tryGetCommand(instance, commandId);
			consoleObservableLogger.debug(`capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): command → ${command}`);
			if (command) {
				toolSpecificData.terminalCommandState = {
					exitCode: command.exitCode,
					timestamp: command.timestamp,
					duration: command.duration
				};
				const snapshot = await this._captureCommandOutput(instance, command);
				consoleObservableLogger.debug(`capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): snapshot → ${snapshot}`);
				consoleObservableLogger.debug(`capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): toolSpecificData.terminalCommandState → ${toolSpecificData.terminalCommandState}`);
				consoleObservableLogger.debug(`capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): toolSpecificData.terminalCommandOutput → ${toolSpecificData.terminalCommandOutput}`);
				if (snapshot) {
					toolSpecificData.terminalCommandOutput = snapshot;
				}
				this._applyTheme(toolSpecificData, instance);
				return;
			}

			// Command not found in finished commands - try to capture current/partial command output
			const partialSnapshot = await this._capturePartialCommandOutput(instance, commandId);
			consoleObservableLogger.debug(`capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId}): partialSnapshot → ${partialSnapshot}`);
			if (partialSnapshot) {
				toolSpecificData.terminalCommandOutput = partialSnapshot;
				this._logService.debug(`RunInTerminalTool: Captured partial command output for ${commandId}`);
			consoleObservableLogger.debug(`<<< Exiting capture(toolSpecificData=${toolSpecificData},instance=${instance},commandId=${commandId})`);
			}
		}

		this._applyTheme(toolSpecificData, instance);
	}

	private async _captureCommandOutput(instance: ITerminalInstance, command: ITerminalCommand): Promise<IChatTerminalToolInvocationData['terminalCommandOutput'] | undefined> {
		try {
			await instance.xtermReadyPromise;
		} catch {
			return undefined;
		}
		const xterm = instance.xterm;
		if (!xterm) {
			consoleObservableLogger.debug(`>>> Entering _captureCommandOutput(instance=${instance},command=${command})`);
			consoleObservableLogger.error(`Exception in _captureCommandOutput(instance=${instance},command=${command}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _captureCommandOutput(instance=${instance},command=${command})`);
			return undefined;
		}

		return getCommandOutputSnapshot(xterm, command, (reason, error) => {
			const suffix = reason === 'fallback' ? ' (fallback)' : '';
			consoleObservableLogger.debug(`_captureCommandOutput(instance=${instance},command=${command}): suffix → ${suffix}`);
			this._logService.debug(`RunInTerminalTool: Failed to snapshot command output${suffix}`, error);
		});
	}

	/**
	 * Captures output from a partial/current command that hasn't finished yet.
	 * This is used when the command is cancelled mid-execution.
	 */
	private async _capturePartialCommandOutput(instance: ITerminalInstance, commandId: string): Promise<IChatTerminalToolInvocationData['terminalCommandOutput'] | undefined> {
		try {
			await instance.xtermReadyPromise;
		} catch {
			return undefined;
		}
		const xterm = instance.xterm;
		if (!xterm) {
			consoleObservableLogger.debug(`>>> Entering _capturePartialCommandOutput(instance=${instance},commandId=${commandId})`);
			consoleObservableLogger.error(`Exception in _capturePartialCommandOutput(instance=${instance},commandId=${commandId}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting _capturePartialCommandOutput(instance=${instance},commandId=${commandId})`);
			return undefined;
		}

		// Try to find the current/partial command
		const commandDetection = instance.capabilities.get(TerminalCapability.CommandDetection);
		consoleObservableLogger.debug(`_capturePartialCommandOutput(instance=${instance},commandId=${commandId}): commandDetection → ${commandDetection}`);
		const currentCommand = commandDetection?.currentCommand;
		if (currentCommand && (currentCommand as { id?: string }).id === commandId) {
			// Use commandExecutedMarker from partial command
			const executedMarker = currentCommand.commandExecutedMarker;
			if (executedMarker && !executedMarker.isDisposed) {
				try {
					// Get text from executed marker to current cursor position
					const raw = xterm.raw;
					const buffer = raw.buffer.active;
					const endLine = buffer.baseY + buffer.cursorY;
					const startLine = executedMarker.line;
					const lineCount = Math.max(endLine - startLine, 0);
					consoleObservableLogger.debug(`_capturePartialCommandOutput(instance=${instance},commandId=${commandId}): lineCount → ${lineCount}`);

					if (lineCount > 0) {
						const text = await xterm.getRangeAsVT(executedMarker, undefined, true);
						consoleObservableLogger.debug(`_capturePartialCommandOutput(instance=${instance},commandId=${commandId}): text → ${text}`);
						if (text) {
							return { text, lineCount };
						}
					}
				} catch (error) {
					this._logService.debug(`RunInTerminalTool: Failed to capture partial command output`, error);
				}
			}
		}

		return undefined;
	}

	private _applyTheme(toolSpecificData: IChatTerminalToolInvocationData, instance: ITerminalInstance): void {
		const theme = instance.xterm?.getXtermTheme();
		consoleObservableLogger.debug(`_applyTheme(toolSpecificData=${toolSpecificData},instance=${instance}): theme → ${theme}`);
		consoleObservableLogger.debug(`_applyTheme(toolSpecificData=${toolSpecificData},instance=${instance}): toolSpecificData.terminalTheme → ${toolSpecificData.terminalTheme}`);
		if (theme) {
			consoleObservableLogger.debug(`>>> Entering _applyTheme(toolSpecificData=${toolSpecificData},instance=${instance})`);
			toolSpecificData.terminalTheme = { background: theme.background, foreground: theme.foreground };
			consoleObservableLogger.debug(`<<< Exiting _applyTheme(toolSpecificData=${toolSpecificData},instance=${instance})`);
		}
	}

	private _createTerminalCommandUri(instance: ITerminalInstance, commandId: string): URI {
		consoleObservableLogger.debug(`>>> Entering _createTerminalCommandUri(instance=${instance},commandId=${commandId})`);
		const params = new URLSearchParams(instance.resource.query);
		params.set('command', commandId);
		consoleObservableLogger.debug(`<<< Exiting _createTerminalCommandUri(instance=${instance},commandId=${commandId})`);
		return instance.resource.with({ query: params.toString() });
	}

	private async _tryGetCommand(instance: ITerminalInstance, commandId: string) {
		consoleObservableLogger.debug(`>>> Entering _tryGetCommand(instance=${instance},commandId=${commandId})`);
		const commandDetection = instance.capabilities.get(TerminalCapability.CommandDetection);
		consoleObservableLogger.debug(`_tryGetCommand(instance=${instance},commandId=${commandId}): commandDetection → ${commandDetection}`);
		return commandDetection?.commands.find(c => c.id === commandId);
	}
}
