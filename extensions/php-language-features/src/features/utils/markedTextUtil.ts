import logger from "../../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MarkedString } from 'vscode';

export function textToMarkedString(text: string): MarkedString {
	logger.debug(`>>> Entering textToMarkedString(text=${text})`);
	logger.debug(`<<< Exiting textToMarkedString(text=${text})`);
	return text.replace(/[\\`*_{}[\]()#+\-.!]/g, '\\$&'); // escape markdown syntax tokens: http://daringfireball.net/projects/markdown/syntax#backslash
}