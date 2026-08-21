consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../base/common/codicons.js';
import { getWindowId } from '../../../base/browser/dom.js';
import { mainWindow } from '../../../base/browser/window.js';
import { Schemas } from '../../../base/common/network.js';
import { URI } from '../../../base/common/uri.js';
import { ServicesAccessor } from '../../../editor/browser/editorExtensions.js';
import { localize2 } from '../../../nls.js';
import { Action2 } from '../../../platform/actions/common/actions.js';
import { AGENT_HOST_SCHEME, fromAgentHostUri } from '../../../platform/agentHost/common/agentHostUri.js';
import { IRemoteAgentHostService } from '../../../platform/agentHost/common/remoteAgentHostService.js';
import { KeyCode, KeyMod } from '../../../base/common/keyCodes.js';
import { ContextKeyExpr } from '../../../platform/contextkey/common/contextkey.js';
import { KeybindingWeight } from '../../../platform/keybinding/common/keybindingsRegistry.js';
import { ITelemetryService } from '../../../platform/telemetry/common/telemetry.js';
import { IsAuxiliaryWindowContext } from '../../../workbench/common/contextkeys.js';
import { IsPhoneLayoutContext, SessionsWelcomeVisibleContext } from '../../common/contextkeys.js';
import { logSessionsInteraction } from '../../common/sessionsTelemetry.js';
import { Menus } from '../../browser/menus.js';
import { ISessionsService } from '../../services/sessions/browser/sessionsService.js';
import { ISessionsProvidersService } from '../../services/sessions/browser/sessionsProvidersService.js';
import { IWorkbenchContribution } from '../../../workbench/common/contributions.js';
import { OpenInVSCodeTitleBarWidget } from '../../browser/widget/openInVSCodeWidget.js';
import { IActionViewItemService } from '../../../platform/actions/browser/actionViewItemService.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { resolveRemoteAuthority } from '../../browser/openInVSCodeUtils.js';
import { INativeHostService } from '../../../platform/native/common/native.js';
import { IOpenedMainWindow } from '../../../platform/window/common/window.js';
import { OPEN_VSCODE_WINDOW_COMMAND_ID, RETURN_TO_VSCODE_EDITOR_COMMAND_ID, SHOULD_SHOW_RETURN_TO_VSCODE_EDITOR_COMMAND_ID } from '../../common/sessionCommands.js';

export class OpenSessionInVSCodeAction extends Action2 {
	static readonly ID = 'agents.openSessionInVSCode';

	constructor() {
		super({
			id: OpenSessionInVSCodeAction.ID,
			title: localize2('openInVSCode', 'Open in Editor'),
			icon: Codicon.vscodeInsiders,
			precondition: ContextKeyExpr.and(IsAuxiliaryWindowContext.toNegated(), SessionsWelcomeVisibleContext.toNegated()),
			menu: [{
				id: Menus.TitleBarCenterRight,
				group: 'navigation',
				order: 7,
				when: ContextKeyExpr.and(IsAuxiliaryWindowContext.toNegated(), SessionsWelcomeVisibleContext.toNegated(), IsPhoneLayoutContext.negate()),
			}]
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const telemetryService = accessor.get(ITelemetryService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): telemetryService → ${telemetryService}`);
		logSessionsInteraction(telemetryService, 'openInVSCode');

		const sessionsService = accessor.get(ISessionsService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessionsService → ${sessionsService}`);
		const sessionsProvidersService = accessor.get(ISessionsProvidersService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): sessionsProvidersService → ${sessionsProvidersService}`);
		const remoteAgentHostService = accessor.get(IRemoteAgentHostService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): remoteAgentHostService → ${remoteAgentHostService}`);
		const nativeHostService = accessor.get(INativeHostService);

		const folderUri = this.getFolderUriToOpen(sessionsService, sessionsProvidersService, remoteAgentHostService);
		consoleObservableLogger.debug(`run(accessor=${accessor}): folderUri → ${folderUri}`);
		if (!folderUri) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor})`);
			return nativeHostService.openWindow();
		}

		// Hand off the active session so the opened window restores it too, not just the folder.
		const chatSessionToOpen = sessionsService.activeSession.get()?.resource;
		consoleObservableLogger.debug(`run(accessor=${accessor}): chatSessionToOpen → ${chatSessionToOpen}`);
		return nativeHostService.openWindow([{ folderUri }], { forceNewWindow: true, chatSessionToOpen });
	}

	private getFolderUriToOpen(sessionsService: ISessionsService, sessionsProvidersService: ISessionsProvidersService, remoteAgentHostService: IRemoteAgentHostService): URI | undefined {
		const activeSession = sessionsService.activeSession.get();
		consoleObservableLogger.debug(`getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService}): activeSession → ${activeSession}`);
		if (!activeSession) {
			consoleObservableLogger.debug(`>>> Entering getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService})`);
			consoleObservableLogger.debug(`<<< Exiting getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService})`);
			return undefined;
		}

		const workspace = activeSession.workspace.get();
		consoleObservableLogger.debug(`getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService}): workspace → ${workspace}`);
		const rawFolderUri = workspace?.folders[0]?.workingDirectory;
		if (!rawFolderUri) {
			return undefined;
		}

		if (rawFolderUri.scheme !== AGENT_HOST_SCHEME) {
			return rawFolderUri;
		}

		const remoteAuthority = resolveRemoteAuthority(activeSession.providerId, sessionsProvidersService, remoteAgentHostService);
		consoleObservableLogger.debug(`getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService}): remoteAuthority → ${remoteAuthority}`);
		if (!remoteAuthority) {
			return rawFolderUri;
		}

		const agentHostUri = fromAgentHostUri(rawFolderUri);
		consoleObservableLogger.debug(`getFolderUriToOpen(sessionsService=${sessionsService},sessionsProvidersService=${sessionsProvidersService},remoteAgentHostService=${remoteAgentHostService}): agentHostUri → ${agentHostUri}`);
		return agentHostUri.with({ authority: remoteAuthority, scheme: Schemas.vscodeRemote });
	}
}

export class OpenVSCodeWindowAction extends Action2 {
	static readonly ID = OPEN_VSCODE_WINDOW_COMMAND_ID;

	constructor() {
		super({
			id: OpenVSCodeWindowAction.ID,
			title: localize2('openVSCodeWindow', 'Open VS Code Window'),
			f1: true,
			keybinding: {
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyA,
				weight: KeybindingWeight.WorkbenchContrib,
			},
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const nativeHostService = accessor.get(INativeHostService);

		const windows = await nativeHostService.getWindows({ includeAuxiliaryWindows: false });
		const currentWindowId = getWindowId(mainWindow);
		const vscodeWindow = windows.find(w => w.id !== currentWindowId);

		if (vscodeWindow) {
			await nativeHostService.focusWindow({ targetWindowId: vscodeWindow.id });
		} else {
			await nativeHostService.openWindow();
		}
	}
}

export class ReturnToVSCodeEditorAction extends Action2 {

	constructor() {
		super({
			id: RETURN_TO_VSCODE_EDITOR_COMMAND_ID,
			title: localize2('returnToVSCodeEditor', 'Return to VS Code Editor'),
		});
	}

	override async run(accessor: ServicesAccessor): Promise<void> {
		const nativeHostService = accessor.get(INativeHostService);
		await returnToVSCodeEditor(nativeHostService, getWindowId(mainWindow));
		consoleObservableLogger.debug(`run(accessor=${accessor}): nativeHostService → ${nativeHostService}`);
	}
}

export class ShouldShowReturnToVSCodeEditorAction extends Action2 {

	constructor() {
		super({
			id: SHOULD_SHOW_RETURN_TO_VSCODE_EDITOR_COMMAND_ID,
			title: localize2('shouldShowReturnToVSCodeEditor', 'Check Whether to Show Return to VS Code Editor'),
		});
	}

	override async run(accessor: ServicesAccessor): Promise<boolean> {
		const nativeHostService = accessor.get(INativeHostService);
		const windows = await nativeHostService.getWindows({ includeAuxiliaryWindows: false });
		return shouldShowReturnToVSCodeEditor(windows, getWindowId(mainWindow));
	}
}

export function shouldShowReturnToVSCodeEditor(windows: readonly IOpenedMainWindow[], currentWindowId: number): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldShowReturnToVSCodeEditor(windows=${windows},currentWindowId=${currentWindowId})`);
	consoleObservableLogger.debug(`<<< Exiting shouldShowReturnToVSCodeEditor(windows=${windows},currentWindowId=${currentWindowId})`);
	return !windows.some(window => window.id !== currentWindowId);
}

export async function returnToVSCodeEditor(nativeHostService: INativeHostService, currentWindowId: number): Promise<void> {
	consoleObservableLogger.debug(`>>> Entering returnToVSCodeEditor(nativeHostService=${nativeHostService},currentWindowId=${currentWindowId})`);
	await nativeHostService.openWindow();
	await nativeHostService.closeWindow({ targetWindowId: currentWindowId });
	consoleObservableLogger.debug(`<<< Exiting returnToVSCodeEditor(nativeHostService=${nativeHostService},currentWindowId=${currentWindowId})`);
}

export class OpenInVSCodeWidgetContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.openInVSCode.widget';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService})`);
		this._register(actionViewItemService.register(Menus.TitleBarCenterRight, OpenSessionInVSCodeAction.ID, (action, options) => {
		consoleObservableLogger.debug(`<<< Exiting constructor(actionViewItemService=${actionViewItemService},instantiationService=${instantiationService})`);
			return instantiationService.createInstance(OpenInVSCodeTitleBarWidget, action, options, OpenVSCodeWindowAction.ID);
		}, undefined));
	}
}
