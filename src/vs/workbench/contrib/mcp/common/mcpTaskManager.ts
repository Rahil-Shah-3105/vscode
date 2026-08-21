/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { CancellationError } from '../../../../base/common/errors.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableMap, DisposableStore, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import type { McpServerRequestHandler } from './mcpServerRequestHandler.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { McpError } from './mcpTypes.js';
import { MCP } from './modelContextProtocol.js';

export interface IMcpTaskInternal extends IDisposable {
	readonly id: string;
	onDidUpdateState(task: MCP.Task): void;
	setHandler(handler: McpServerRequestHandler | undefined): void;
}

interface TaskEntry extends IDisposable {
	task: MCP.Task;
	result?: MCP.Result;
	error?: MCP.Error;
	cts: CancellationTokenSource;
	/** Time when the task was created (client time), used to calculate TTL expiration */
	createdAtTime: number;
	/** Promise that resolves when the task execution completes */
	executionPromise: Promise<void>;
}

/**
 * Manages in-memory task state for server-side MCP tasks (sampling and elicitation).
 * Also tracks client-side tasks to survive handler reconnections.
 * Lifecycle is tied to the McpServer instance.
 */
export class McpTaskManager extends Disposable {
	private readonly _serverTasks = this._register(new DisposableMap<string, TaskEntry>());
	private readonly _clientTasks = this._register(new DisposableMap<string, IMcpTaskInternal>());
	private readonly _onDidUpdateTask = this._register(new Emitter<MCP.Task>());
	public readonly onDidUpdateTask = this._onDidUpdateTask.event;

	/**
	 * Attach a new handler to this task manager.
	 * Updates all client tasks to use the new handler.
	 */
	setHandler(handler: McpServerRequestHandler | undefined): void {
		for (const task of this._clientTasks.values()) {
			consoleObservableLogger.debug(`>>> Entering setHandler(handler=${handler})`);
			task.setHandler(handler);
			consoleObservableLogger.debug(`<<< Exiting setHandler(handler=${handler})`);
		}
	}

	/**
	 * Get a client task by ID for status notification handling.
	 */
	getClientTask(taskId: string): IMcpTaskInternal | undefined {
		consoleObservableLogger.debug(`>>> Entering getClientTask(taskId=${taskId})`);
		consoleObservableLogger.debug(`<<< Exiting getClientTask(taskId=${taskId})`);
		return this._clientTasks.get(taskId);
	}

	/**
	 * Track a new client task.
	 */
	adoptClientTask(task: IMcpTaskInternal): void {
		consoleObservableLogger.debug(`>>> Entering adoptClientTask(task=${task})`);
		this._clientTasks.set(task.id, task);
		consoleObservableLogger.debug(`<<< Exiting adoptClientTask(task=${task})`);
	}

	/**
	 * Untracks a client task.
	 */
	abandonClientTask(taskId: string): void {
		consoleObservableLogger.debug(`>>> Entering abandonClientTask(taskId=${taskId})`);
		this._clientTasks.deleteAndDispose(taskId);
		consoleObservableLogger.debug(`<<< Exiting abandonClientTask(taskId=${taskId})`);
	}

	/**
	 * Create a new task and execute it asynchronously.
	 * Returns the task immediately while execution continues in the background.
	 */
	public createTask<TResult extends MCP.Result>(
		ttl: number | null,
		executor: (token: CancellationToken) => Promise<TResult>
	): MCP.CreateTaskResult {
		const taskId = generateUuid();
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): taskId → ${taskId}`);
		const createdAt = new Date().toISOString();
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): createdAt → ${createdAt}`);
		const createdAtTime = Date.now();
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): createdAtTime → ${createdAtTime}`);

		const task: MCP.Task = {
			taskId,
			status: 'working',
			createdAt,
			ttl,
			lastUpdatedAt: new Date().toISOString(),
			pollInterval: 1000, // Suggest 1 second polling interval
		};

		const store = new DisposableStore();
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): store → ${store}`);
		const cts = new CancellationTokenSource();
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): cts → ${cts}`);
		store.add(toDisposable(() => cts.dispose(true)));

		const executionPromise = this._executeTask(taskId, executor, cts.token);
		consoleObservableLogger.debug(`createTask(ttl=${ttl},executor=${executor}): executionPromise → ${executionPromise}`);

		// Delete the task after its TTL. Or, if no TTL is given, delete it shortly after the task completes.
		if (ttl) {
			consoleObservableLogger.debug(`>>> Entering createTask(ttl=${ttl},executor=${executor})`);
			consoleObservableLogger.debug(`<<< Exiting createTask(ttl=${ttl},executor=${executor})`);
			store.add(disposableTimeout(() => this._serverTasks.deleteAndDispose(taskId), ttl));
		} else {
			executionPromise.finally(() => {
				const timeout = this._register(disposableTimeout(() => {
					this._serverTasks.deleteAndDispose(taskId);
					this._store.delete(timeout);
				}, 60_000));
			});
		}

		this._serverTasks.set(taskId, {
			task,
			cts,
			dispose: () => store.dispose(),
			createdAtTime,
			executionPromise,
		});

		return { task };
	}

	/**
	 * Execute a task asynchronously and update its state.
	 */
	private async _executeTask<TResult extends MCP.Result>(
		taskId: string,
		executor: (token: CancellationToken) => Promise<TResult>,
		token: CancellationToken
	): Promise<void> {
		try {
			const result = await executor(token);
			this._updateTaskStatus(taskId, 'completed', undefined, result);
		} catch (error) {
			if (error instanceof CancellationError) {
				this._updateTaskStatus(taskId, 'cancelled', 'Task was cancelled by the client');
			} else if (error instanceof McpError) {
				this._updateTaskStatus(taskId, 'failed', error.message, undefined, {
					code: error.code,
					message: error.message,
					data: error.data,
				});
			} else if (error instanceof Error) {
				this._updateTaskStatus(taskId, 'failed', error.message, undefined, {
					code: MCP.INTERNAL_ERROR,
					message: error.message,
				});
			} else {
				this._updateTaskStatus(taskId, 'failed', 'Unknown error', undefined, {
					code: MCP.INTERNAL_ERROR,
					message: 'Unknown error',
				});
			}
		}
	}

	/**
	 * Update task status and optionally store result or error.
	 */
	private _updateTaskStatus(
		taskId: string,
		status: MCP.TaskStatus,
		statusMessage?: string,
		result?: MCP.Result,
		error?: MCP.Error
	): void {
		const entry = this._serverTasks.get(taskId);
		consoleObservableLogger.debug(`_updateTaskStatus(taskId=${taskId},status=${status},statusMessage=${statusMessage},result=${result},error=${error}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering _updateTaskStatus(taskId=${taskId},status=${status},statusMessage=${statusMessage},result=${result},error=${error})`);
			consoleObservableLogger.debug(`<<< Exiting _updateTaskStatus(taskId=${taskId},status=${status},statusMessage=${statusMessage},result=${result},error=${error})`);
			return;
		}

		entry.task.status = status;
		entry.task.lastUpdatedAt = new Date().toISOString();

		if (statusMessage !== undefined) {
			entry.task.statusMessage = statusMessage;
		}
		if (result !== undefined) {
			entry.result = result;
		}
		if (error !== undefined) {
			entry.error = error;
		}

		this._onDidUpdateTask.fire({ ...entry.task });
	}

	/**
	 * Get the current state of a task.
	 * Returns an error if the task doesn't exist or has expired.
	 */
	public getTask(taskId: string): MCP.GetTaskResult {
		const entry = this._serverTasks.get(taskId);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering getTask(taskId=${taskId})`);
		consoleObservableLogger.debug(`<<< Exiting getTask(taskId=${taskId})`);
			throw new McpError(MCP.INVALID_PARAMS, `Task not found: ${taskId}`);
		}

		return { ...entry.task };
	}

	/**
	 * Get the result of a completed task.
	 * Blocks until the task completes if it's still in progress.
	 */
	public async getTaskResult(taskId: string): Promise<MCP.GetTaskPayloadResult> {
		const entry = this._serverTasks.get(taskId);
		consoleObservableLogger.debug(`getTaskResult(taskId=${taskId}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering getTaskResult(taskId=${taskId})`);
			consoleObservableLogger.debug(`<<< Exiting getTaskResult(taskId=${taskId})`);
			throw new McpError(MCP.INVALID_PARAMS, `Task not found: ${taskId}`);
		}

		if (entry.task.status === 'working' || entry.task.status === 'input_required') {
			await entry.executionPromise;
		}

		// Refresh entry after waiting
		const updatedEntry = this._serverTasks.get(taskId);
		consoleObservableLogger.debug(`getTaskResult(taskId=${taskId}): updatedEntry → ${updatedEntry}`);
		if (!updatedEntry) {
			throw new McpError(MCP.INVALID_PARAMS, `Task not found: ${taskId}`);
		}

		if (updatedEntry.error) {
			throw new McpError(updatedEntry.error.code, updatedEntry.error.message, updatedEntry.error.data);
		}

		if (!updatedEntry.result) {
			throw new McpError(MCP.INTERNAL_ERROR, 'Task completed but no result available');
		}

		return updatedEntry.result;
	}

	/**
	 * Cancel a task.
	 */
	public cancelTask(taskId: string): MCP.CancelTaskResult {
		const entry = this._serverTasks.get(taskId);
		consoleObservableLogger.debug(`cancelTask(taskId=${taskId}): entry → ${entry}`);
		if (!entry) {
			consoleObservableLogger.debug(`>>> Entering cancelTask(taskId=${taskId})`);
			consoleObservableLogger.debug(`<<< Exiting cancelTask(taskId=${taskId})`);
			throw new McpError(MCP.INVALID_PARAMS, `Task not found: ${taskId}`);
		}

		// Check if already in terminal status
		if (entry.task.status === 'completed' || entry.task.status === 'failed' || entry.task.status === 'cancelled') {
			throw new McpError(MCP.INVALID_PARAMS, `Cannot cancel task in ${entry.task.status} status`);
		}

		entry.task.status = 'cancelled';
		entry.task.statusMessage = 'Task was cancelled by the client';
		entry.cts.cancel();

		return { ...entry.task };
	}

	/**
	 * List all tasks.
	 */
	public listTasks(): MCP.ListTasksResult {
		const tasks: MCP.Task[] = [];

		for (const entry of this._serverTasks.values()) {
			consoleObservableLogger.debug('>>> Entering listTasks()');
			consoleObservableLogger.debug('<<< Exiting listTasks()');
			tasks.push({ ...entry.task });
		}

		return { tasks };
	}
}
