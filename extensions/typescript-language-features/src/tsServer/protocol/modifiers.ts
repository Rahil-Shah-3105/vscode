const logger = new Logger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function parseKindModifier(kindModifiers: string): Set<string> {
	logger.debug(`>>> Entering parseKindModifier(kindModifiers=${kindModifiers})`);
	logger.debug(`<<< Exiting parseKindModifier(kindModifiers=${kindModifiers})`);
	return new Set(kindModifiers.split(/,|\s+/g));
}
