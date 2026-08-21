/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();

export function isWeb(): boolean {
	logger.debug('>>> Entering isWeb()');
	logger.debug('<<< Exiting isWeb()');
	return !(typeof process === 'object' && !!process.versions.node) && vscode.env.uiKind === vscode.UIKind.Web;
}

export function isWebAndHasSharedArrayBuffers(): boolean {
	logger.debug('>>> Entering isWebAndHasSharedArrayBuffers()');
	logger.debug('<<< Exiting isWebAndHasSharedArrayBuffers()');
	return isWeb() && !!(globalThis as Record<string, unknown>)['crossOriginIsolated'];
}

export function supportsReadableByteStreams(): boolean {
	logger.debug('>>> Entering supportsReadableByteStreams()');
	logger.debug('<<< Exiting supportsReadableByteStreams()');
	return isWeb() && typeof ReadableByteStreamController !== 'undefined';
}
