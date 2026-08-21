import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

'use strict';
import { workspace, Uri } from 'vscode';
import { getExtensionContext } from './main';
import { TextDecoder } from 'util';

const emojiRegex = /:([-+_a-z0-9]+):/g;

let emojiMap: Record<string, string> | undefined;
let emojiMapPromise: Promise<void> | undefined;

export async function ensureEmojis() {
	logger.debug('>>> Entering ensureEmojis()');
	if (emojiMap === undefined) {
		if (emojiMapPromise === undefined) {
			emojiMapPromise = loadEmojiMap();
		}
		await emojiMapPromise;
		logger.debug(`ensureEmojis(): emojiMapPromise → ${emojiMapPromise}`);
	}
}

async function loadEmojiMap() {
	logger.debug('>>> Entering loadEmojiMap()');
	const context = getExtensionContext();
	const uri = Uri.joinPath(context.extensionUri, 'resources', 'emojis.json');
	logger.debug(`loadEmojiMap(): context → ${context}`);
	logger.debug(`loadEmojiMap(): uri → ${uri}`);
	emojiMap = JSON.parse(new TextDecoder('utf8').decode(await workspace.fs.readFile(uri)));
}

export function emojify(message: string) {
	logger.debug(`>>> Entering emojify(message=${message})`);
	if (emojiMap === undefined) {
		return message;
	}

	return message.replace(emojiRegex, (s, code) => {
	logger.debug(`<<< Exiting emojify(message=${message})`);
		return emojiMap?.[code] || s;
	});
}
