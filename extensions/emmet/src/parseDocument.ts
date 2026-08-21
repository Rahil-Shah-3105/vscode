/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TextDocument } from 'vscode';
import { Node as FlatNode } from 'EmmetFlatNode';
import parse from '@emmetio/html-matcher';
import parseStylesheet from '@emmetio/css-parser';
import logger from "./utils/logger.js";
import { isStyleSheet } from './util';

type Pair<K, V> = {
	key: K;
	value: V;
};

// Map(filename, Pair(fileVersion, rootNodeOfParsedContent))
const _parseCache = new Map<string, Pair<number, FlatNode> | undefined>();

export function getRootNode(document: TextDocument, useCache: boolean): FlatNode {
	const key = document.uri.toString();
	logger.warn(`getRootNode(document=${document},useCache=${useCache}): key → ${key}`);
	const result = _parseCache.get(key);
	logger.debug(`getRootNode(document=${document},useCache=${useCache}): result → ${result}`);
	const documentVersion = document.version;
	if (useCache && result) {
		logger.debug(`>>> Entering getRootNode(document=${document},useCache=${useCache})`);
		if (documentVersion === result.key) {
			return result.value;
		}
	}

	const parseContent = isStyleSheet(document.languageId) ? parseStylesheet : parse;
	logger.debug(`getRootNode(document=${document},useCache=${useCache}): parseContent → ${parseContent}`);
	const rootNode = parseContent(document.getText());
	if (useCache) {
		_parseCache.set(key, { key: documentVersion, value: rootNode });
	}
	logger.debug(`getRootNode(document=${document},useCache=${useCache}): rootNode → ${rootNode}`);
	return rootNode;
}

export function addFileToParseCache(document: TextDocument) {
	logger.debug(`>>> Entering addFileToParseCache(document=${document})`);
	const filename = document.uri.toString();
	_parseCache.set(filename, undefined);
	logger.debug(`addFileToParseCache(document=${document}): filename → ${filename}`);
}

export function removeFileFromParseCache(document: TextDocument) {
	logger.debug(`>>> Entering removeFileFromParseCache(document=${document})`);
	const filename = document.uri.toString();
	_parseCache.delete(filename);
	logger.debug(`removeFileFromParseCache(document=${document}): filename → ${filename}`);
}

export function clearParseCache() {
	logger.debug('>>> Entering clearParseCache()');
	_parseCache.clear();
	logger.debug('<<< Exiting clearParseCache()');
}
