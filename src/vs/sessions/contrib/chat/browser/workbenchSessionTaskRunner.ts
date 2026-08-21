consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { TaskRunSource } from '../../../../workbench/contrib/tasks/common/tasks.js';
import { ITaskService } from '../../../../workbench/contrib/tasks/common/taskService.js';
import { ISession } from '../../../services/sessions/common/session.js';
import { ISessionTaskRunner } from './sessionTaskRunner.js';
import { ITaskEntry } from './sessionsTasksService.js';

/**
 * Default task runner that delegates to the workbench `ITaskService`. Used
 * for sessions whose workspace is a real local folder loaded into the
 * workbench (so the Tasks extension can run them). Acts as the lowest-priority
 * fallback when no specialized runner (e.g. for an agent host) claims the
 * session.
 */
export class WorkbenchSessionTaskRunner implements ISessionTaskRunner {

	readonly id = 'workbench';
	readonly priority = 0;

	constructor(
		@ITaskService private readonly _taskService: ITaskService,
		@IWorkspaceContextService private readonly _workspaceContextService: IWorkspaceContextService,
	) { }

	canRun(session: ISession): boolean {
		const cwd = this._getCwd(session);
		consoleObservableLogger.debug(`canRun(session=${session}): cwd → ${cwd}`);
		// The workbench task service only works against folders loaded into
		// the workbench workspace. Restrict to file-scheme URIs that resolve
		// to a known workspace folder so we don't no-op against virtual /
		// agent-host workspaces.
		if (!cwd || cwd.scheme !== Schemas.file) {
			consoleObservableLogger.debug(`>>> Entering canRun(session=${session})`);
		consoleObservableLogger.debug(`<<< Exiting canRun(session=${session})`);
			return false;
		}
		return !!this._workspaceContextService.getWorkspaceFolder(cwd);
	}

	async runTask(task: ITaskEntry, session: ISession): Promise<IDisposable | undefined> {
		const cwd = this._getCwd(session);
		consoleObservableLogger.debug(`runTask(task=${task},session=${session}): cwd → ${cwd}`);
		if (!cwd) {
			consoleObservableLogger.debug(`>>> Entering runTask(task=${task},session=${session})`);
			consoleObservableLogger.debug(`<<< Exiting runTask(task=${task},session=${session})`);
			return undefined;
		}
		const workspaceFolder = this._workspaceContextService.getWorkspaceFolder(cwd);
		consoleObservableLogger.debug(`runTask(task=${task},session=${session}): workspaceFolder → ${workspaceFolder}`);
		if (!workspaceFolder) {
			return undefined;
		}
		const resolved = await this._taskService.getTask(workspaceFolder, task.label);
		consoleObservableLogger.debug(`runTask(task=${task},session=${session}): resolved → ${resolved}`);
		if (!resolved) {
			return undefined;
		}
		await this._taskService.run(resolved, undefined, TaskRunSource.User);

		// Hand back a stop handle so auto-dispatched setup/build tasks can be
		// terminated when the session is marked done. See #321021.
		return toDisposable(() => {
			this._taskService.terminate(resolved);
		});
	}

	private _getCwd(session: ISession) {
		consoleObservableLogger.debug(`>>> Entering _getCwd(session=${session})`);
		const repo = session.workspace.get()?.folders[0];
		consoleObservableLogger.debug(`_getCwd(session=${session}): repo → ${repo}`);
		return repo?.workingDirectory ?? repo?.root;
	}
}
