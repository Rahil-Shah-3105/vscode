/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// import * as DOM from 'vs/base/browser/dom';

class NotebookLogger {
	constructor() {
		instance.debug('>>> Entering constructor()');
		this._domFrameLog();
		instance.debug('<<< Exiting constructor()');
	}
	private _frameId = 0;
	private _domFrameLog() {
		instance.debug('>>> Entering _domFrameLog()');
		// DOM.scheduleAtNextAnimationFrame(() => {
		// 	this._frameId++;

		instance.debug('<<< Exiting _domFrameLog()');
		// 	this._domFrameLog();
		// }, 1000000);
	}

	debug(...args: unknown[]) {
		instance.debug(`>>> Entering debug(args=${args})`);
		const date = new Date();
		console.log(`${date.getSeconds()}:${date.getMilliseconds().toString().padStart(3, '0')}`, `frame #${this._frameId}: `, ...args);
		instance.debug(`<<< Exiting debug(args=${args})`);
	}
}

const instance = new NotebookLogger();
export function notebookDebug(...args: unknown[]) {
	instance.debug(`>>> Entering notebookDebug(args=${args})`);
	instance.debug(...args);
	instance.debug(`<<< Exiting notebookDebug(args=${args})`);
}

