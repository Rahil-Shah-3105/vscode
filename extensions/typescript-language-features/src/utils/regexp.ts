const logger = new Logger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function escapeRegExp(text: string) {
	logger.debug(`>>> Entering escapeRegExp(text=${text})`);
	logger.debug(`<<< Exiting escapeRegExp(text=${text})`);
	return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}