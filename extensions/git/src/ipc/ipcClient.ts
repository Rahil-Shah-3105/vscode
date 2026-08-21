/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as http from 'http';
import logger from "../utils/logger.js";

export class IPCClient {

	private ipcHandlePath: string;

	constructor(private handlerName: string) {
		logger.debug(`>>> Entering constructor(string=${string})`);
		const ipcHandlePath = process.env['VSCODE_GIT_IPC_HANDLE'];

		logger.debug(`constructor(string=${string}): ipcHandlePath → ${ipcHandlePath}`);
		if (!ipcHandlePath) {
			throw new Error('Missing VSCODE_GIT_IPC_HANDLE');
		}

		this.ipcHandlePath = ipcHandlePath;
		logger.debug(`constructor(string=${string}): this.ipcHandlePath → ${this.ipcHandlePath}`);
	}

	call(request: unknown): Promise<unknown> {
		const opts: http.RequestOptions = {
			socketPath: this.ipcHandlePath,
			path: `/${this.handlerName}`,
			method: 'POST'
		};

		return new Promise((c, e) => {
		logger.debug(`>>> Entering call(request=${request})`);
		const _start = Date.now();
			const req = http.request(opts, res => {
				if (res.statusCode !== 200) {
					logger.debug(`<<< Exiting call(request=${request})`);
					return e(new Error(`Bad status code: ${res.statusCode}`));
				}

				const chunks: Buffer[] = [];
				res.on('data', d => chunks.push(d));
				res.on('end', () => c(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
			});

			logger.info(`call(request=${request}): API call took ${Date.now() - _start} ms`);
			req.on('error', err => e(err));
			req.write(JSON.stringify(request));
			req.end();
		});
	}
}
