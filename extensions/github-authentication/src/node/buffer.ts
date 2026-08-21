import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function base64Encode(text: string): string {
	logger.debug(`>>> Entering base64Encode(text=${text})`);
	logger.debug(`<<< Exiting base64Encode(text=${text})`);
	return Buffer.from(text, 'binary').toString('base64');
}
