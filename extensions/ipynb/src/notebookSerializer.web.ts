/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { DeferredPromise, generateUuid } from './helper';
import { NotebookSerializerBase } from './notebookSerializer';

export class NotebookSerializer extends NotebookSerializerBase {
	private experimentalSave = vscode.workspace.getConfiguration('ipynb').get('experimental.serialization', true);
	private worker?: Worker;
	private tasks = new Map<string, DeferredPromise<Uint8Array>>();

	constructor(context: vscode.ExtensionContext) {
		super(context);
		logger.debug(`>>> Entering constructor(context=${context})`);
		context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('ipynb.experimental.serialization')) {
				this.experimentalSave = vscode.workspace.getConfiguration('ipynb').get('experimental.serialization', true);
				logger.debug(`<<< Exiting constructor(context=${context})`);
			}
		}));
	}

	override dispose() {
		logger.debug('>>> Entering dispose()');
		try {
			void this.worker?.terminate();
		} catch {
			logger.error('Exception in dispose()');
			//
		}
		super.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	public override async serializeNotebook(data: vscode.NotebookData, token: vscode.CancellationToken): Promise<Uint8Array> {
		if (this.disposed) {
			return new Uint8Array(0);
		}

		if (this.experimentalSave) {
			return this.serializeViaWorker(data);
		}

		return super.serializeNotebook(data, token);
	}

	private async startWorker() {
		logger.debug('>>> Entering startWorker()');
		if (this.disposed) {
			throw new Error('Serializer disposed');
		}
		if (this.worker) {
			return this.worker;
		}
		const entry = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'browser', 'notebookSerializerWorker.js');
		logger.debug(`startWorker(): entry → ${entry}`);
		this.worker = new Worker(entry.toString());
		this.worker.addEventListener('exit', (exitCode) => {
			if (!this.disposed) {
				console.error(`IPynb Notebook Serializer Worker exited unexpectedly`, exitCode);
			}
			this.worker = undefined;
		});
		this.worker.onmessage = (e) => {
			logger.debug(`startWorker(): this.worker → ${this.worker}`);
			const result = e.data as { id: string; data: Uint8Array };
			logger.debug(`startWorker(): result → ${result}`);
			const task = this.tasks.get(result.id);
			logger.debug(`startWorker(): task → ${task}`);
			if (task) {
				task.complete(result.data);
				this.tasks.delete(result.id);
			}
		};
		this.worker.onerror = (err) => {
			if (!this.disposed) {
				console.error(`IPynb Notebook Serializer Worker errored unexpectedly`, err);
			}
		};
		logger.debug('<<< Exiting startWorker()');
		return this.worker;
	}
	private async serializeViaWorker(data: vscode.NotebookData): Promise<Uint8Array> {
		logger.debug(`>>> Entering serializeViaWorker(data=${data})`);
		const worker = await this.startWorker();
		logger.debug(`serializeViaWorker(data=${data}): worker → ${worker}`);
		const id = generateUuid();
		logger.debug(`serializeViaWorker(data=${data}): id → ${id}`);

		const deferred = new DeferredPromise<Uint8Array>();
		logger.debug(`serializeViaWorker(data=${data}): deferred → ${deferred}`);
		this.tasks.set(id, deferred);
		worker.postMessage({ data, id });

		logger.debug(`<<< Exiting serializeViaWorker(data=${data})`);
		return deferred.p;
	}
}
