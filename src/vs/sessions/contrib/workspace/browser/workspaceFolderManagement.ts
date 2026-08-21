consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IWorkbenchContribution } from '../../../../workbench/common/contributions.js';
import { ISessionsService } from '../../../services/sessions/browser/sessionsService.js';
import { IWorkspaceContextService, WorkspaceFolder } from '../../../../platform/workspace/common/workspace.js';
import { IWorkspaceEditingService } from '../../../../workbench/services/workspaces/common/workspaceEditing.js';
import { IWorkspaceTrustManagementService } from '../../../../platform/workspace/common/workspaceTrust.js';
import { IUriIdentityService } from '../../../../platform/uriIdentity/common/uriIdentity.js';
import { URI } from '../../../../base/common/uri.js';
import { autorun } from '../../../../base/common/observable.js';
import { IWorkspaceFolderCreationData } from '../../../../platform/workspaces/common/workspaces.js';
import { Queue } from '../../../../base/common/async.js';
import { ISession } from '../../../services/sessions/common/session.js';
import { IWorkspaceFolderLabelService } from '../../../../workbench/services/workspaces/common/workspaceFolderLabelService.js';

export class WorkspaceFolderManagementContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.workspaceFolderManagement';
	private queue = this._register(new Queue<void>());

	constructor(
		@ISessionsService private readonly sessionsService: ISessionsService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IWorkspaceEditingService private readonly workspaceEditingService: IWorkspaceEditingService,
		@IWorkspaceTrustManagementService private readonly workspaceTrustManagementService: IWorkspaceTrustManagementService,
		@IWorkspaceFolderLabelService private readonly workspaceFolderLabelService: IWorkspaceFolderLabelService,
	) {
		super();
		this._register(autorun(reader => {
			const activeSession = this.sessionsService.activeSession.read(reader);
			consoleObservableLogger.debug(`constructor(sessionsService=${sessionsService},uriIdentityService=${uriIdentityService},workspaceContextService=${workspaceContextService},workspaceEditingService=${workspaceEditingService},workspaceTrustManagementService=${workspaceTrustManagementService},workspaceFolderLabelService=${workspaceFolderLabelService}): activeSession → ${activeSession}`);
			activeSession?.workspace.read(reader);
			this.queue.queue(() => this.updateWorkspaceFoldersForSession(activeSession));
		}));
	}

	private async updateWorkspaceFoldersForSession(session: ISession | undefined): Promise<void> {
		await this.manageTrustWorkspaceForSession(session);
		const activeSessionFolderData = this.getActiveSessionFolderData(session);
		consoleObservableLogger.debug(`updateWorkspaceFoldersForSession(session=${session}): activeSessionFolderData → ${activeSessionFolderData}`);
		const currentRepo = this.workspaceContextService.getWorkspace().folders[0]?.uri;
		consoleObservableLogger.debug(`updateWorkspaceFoldersForSession(session=${session}): currentRepo → ${currentRepo}`);

		if (!activeSessionFolderData) {
			consoleObservableLogger.debug(`>>> Entering updateWorkspaceFoldersForSession(session=${session})`);
			if (currentRepo) {
				await this.workspaceEditingService.removeFolders([currentRepo], true);
			}
			consoleObservableLogger.debug(`<<< Exiting updateWorkspaceFoldersForSession(session=${session})`);
			return;
		}

		if (!currentRepo) {
			await this.workspaceEditingService.addFolders([activeSessionFolderData], true);
			return;
		}

		if (this.uriIdentityService.extUri.isEqual(currentRepo, activeSessionFolderData.uri)) {
			return;
		}

		await this.workspaceEditingService.updateFolders(0, 1, [activeSessionFolderData], true);
	}

	private getActiveSessionFolderData(session: ISession | undefined): IWorkspaceFolderCreationData | undefined {
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering getActiveSessionFolderData(session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting getActiveSessionFolderData(session=${session})`);
			return undefined;
		}

		const workspace = session.workspace.get();
		consoleObservableLogger.debug(`getActiveSessionFolderData(session=${session}): workspace → ${workspace}`);
		const folder = workspace?.folders[0];

		if (!folder) {
			return undefined;
		}

		return {
			uri: folder.workingDirectory,
			name: this.workspaceFolderLabelService.getWorkspaceFolderLabel(
				new WorkspaceFolder({ uri: folder.workingDirectory, name: workspace.label, index: 0 }),
				true
			) ?? workspace.label
		};
	}

	private async manageTrustWorkspaceForSession(session: ISession | undefined): Promise<void> {
		const workspace = session?.workspace.get();
		consoleObservableLogger.debug(`manageTrustWorkspaceForSession(session=${session}): workspace → ${workspace}`);
		if (!workspace?.requiresWorkspaceTrust) {
			consoleObservableLogger.debug(`>>> Entering manageTrustWorkspaceForSession(session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting manageTrustWorkspaceForSession(session=${session})`);
			return;
		}

		const folder = workspace?.folders[0];
		if (!folder) {
			return;
		}

		if (!this.isUriTrusted(folder.workingDirectory)) {
			await this.workspaceTrustManagementService.setUrisTrust([folder.workingDirectory], true);
		}
	}

	private isUriTrusted(uri: URI): boolean {
		consoleObservableLogger.debug(`>>> Entering isUriTrusted(uri=${uri})`);
		consoleObservableLogger.debug(`<<< Exiting isUriTrusted(uri=${uri})`);
		return this.workspaceTrustManagementService.getTrustedUris().some(trustedUri => this.uriIdentityService.extUri.isEqual(trustedUri, uri));
	}
}
