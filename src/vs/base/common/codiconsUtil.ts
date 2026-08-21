consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { ThemeIcon } from './themables.js';
import { isString } from './types.js';


const _codiconFontCharacters: { [id: string]: number } = Object.create(null);

export function register(id: string, fontCharacter: number | string): ThemeIcon {
	if (isString(fontCharacter)) {
		consoleObservableLogger.debug(`>>> Entering register(id=${id},fontCharacter=${fontCharacter})`);
		const val = _codiconFontCharacters[fontCharacter];
		if (val === undefined) {
			throw new Error(`${id} references an unknown codicon: ${fontCharacter}`);
		}
		consoleObservableLogger.debug(`<<< Exiting register(id=${id},fontCharacter=${fontCharacter})`);
		fontCharacter = val;
	}
	_codiconFontCharacters[id] = fontCharacter;
	return { id };
}

/**
 * Only to be used by the iconRegistry.
 */
export function getCodiconFontCharacters(): { [id: string]: number } {
	consoleObservableLogger.debug('>>> Entering getCodiconFontCharacters()');
	consoleObservableLogger.debug('<<< Exiting getCodiconFontCharacters()');
	return _codiconFontCharacters;
}
