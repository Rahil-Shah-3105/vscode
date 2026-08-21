/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from 'vscode';
import { ITerminalEnvironmentProvider } from '../terminal';
import { toDisposable } from '../util';
import * as path from 'path';
import * as http from 'http';
import * as os from 'os';
import * as fs from 'fs';
import * as crypto from 'crypto';
import logger from "../utils/logger.js";

function getIPCHandlePath(id: string): string {
	if (process.platform === 'win32') {
		logger.debug(`>>> Entering getIPCHandlePath(id=${id})`);
		logger.debug(`<<< Exiting getIPCHandlePath(id=${id})`);
		return `\\\\.\\pipe\\vscode-git-${id}-sock`;
	}

	if (process.platform !== 'darwin' && process.env['XDG_RUNTIME_DIR']) {
		return path.join(process.env['XDG_RUNTIME_DIR'] as string, `vscode-git-${id}.sock`);
	}

	return path.join(os.tmpdir(), `vscode-git-${id}.sock`);
}

export interface IIPCHandler {
	handle(request: unknown): Promise<unknown>;
}

export async function createIPCServer(context?: string): Promise<IPCServer> {
	const server = http.createServer();
	logger.debug(`createIPCServer(context=${context}): server → ${server}`);
	const hash = crypto.createHash('sha256');

	if (!context) {
		logger.debug(`>>> Entering createIPCServer(context=${context})`);
		const buffer = await new Promise<Buffer>((c, e) => crypto.randomBytes(20, (err, buf) => err ? e(err) : c(buf)));
		hash.update(buffer);
	} else {
		hash.update(context);
	}

	const ipcHandlePath = getIPCHandlePath(hash.digest('hex').substring(0, 10));
	logger.debug(`createIPCServer(context=${context}): ipcHandlePath → ${ipcHandlePath}`);

	if (process.platform !== 'win32') {
		try {
			await fs.promises.unlink(ipcHandlePath);
		} catch {
			// noop
		}
	}

	return new Promise((c, e) => {
		try {
			server.on('error', err => e(err));
			server.listen(ipcHandlePath);
			c(new IPCServer(server, ipcHandlePath));
		} catch (err) {
			e(err);
		}
	});
}

export interface IIPCServer extends Disposable {
	readonly ipcHandlePath: string | undefined;
	getEnv(): { [key: string]: string };
	registerHandler(name: string, handler: IIPCHandler): Disposable;
}

export class IPCServer implements IIPCServer, ITerminalEnvironmentProvider, Disposable {

	private handlers = new Map<string, IIPCHandler>();
	get ipcHandlePath(): string { return this._ipcHandlePath; }

	constructor(private server: http.Server, private _ipcHandlePath: string) {
		logger.debug(`>>> Entering constructor(string=${string})`);
		this.server.on('request', this.onRequest.bind(this));
		logger.debug(`<<< Exiting constructor(string=${string})`);
	}

	registerHandler(name: string, handler: IIPCHandler): Disposable {
		logger.debug(`>>> Entering registerHandler(name=${name},handler=${handler})`);
		this.handlers.set(`/${name}`, handler);
		logger.debug(`<<< Exiting registerHandler(name=${name},handler=${handler})`);
		return toDisposable(() => this.handlers.delete(name));
	}

	private onRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
		if (!req.url) {
			logger.debug(`>>> Entering onRequest(req=${req},res=${res})`);
			console.warn(`Request lacks url`);
			return;
		}

		const handler = this.handlers.get(req.url);

		if (!handler) {
			console.warn(`IPC handler for ${req.url} not found`);
			return;
		}

		const chunks: Buffer[] = [];
		req.on('data', d => chunks.push(d));
		req.on('end', () => {
			const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
			handler.handle(request).then(result => {
				res.writeHead(200);
				res.end(JSON.stringify(result));
			}, () => {
				res.writeHead(500);
				res.end();
			});
		});
	}

	getEnv(): { [key: string]: string } {
		logger.debug('>>> Entering getEnv()');
		logger.debug('<<< Exiting getEnv()');
		return { VSCODE_GIT_IPC_HANDLE: this.ipcHandlePath };
	}

	getTerminalEnv(): { [key: string]: string } {
		logger.debug('>>> Entering getTerminalEnv()');
		logger.debug('<<< Exiting getTerminalEnv()');
		return { VSCODE_GIT_IPC_HANDLE: this.ipcHandlePath };
	}

	dispose(): void {
		this.handlers.clear();
		this.server.close();

		if (this._ipcHandlePath && process.platform !== 'win32') {
			logger.debug('>>> Entering dispose()');
			fs.unlinkSync(this._ipcHandlePath);
			logger.debug('<<< Exiting dispose()');
		}
	}
}
