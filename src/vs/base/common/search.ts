/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as strings from './strings.js';
consoleObservableLogger = new ConsoleObservableLogger();

export function buildReplaceStringWithCasePreserved(matches: string[] | null, pattern: string): string {
	if (matches && (matches[0] !== '')) {
		consoleObservableLogger.debug(`>>> Entering buildReplaceStringWithCasePreserved(matches=${matches},pattern=${pattern})`);
		const containsHyphens = validateSpecificSpecialCharacter(matches, pattern, '-');
		const containsUnderscores = validateSpecificSpecialCharacter(matches, pattern, '_');
		consoleObservableLogger.debug(`buildReplaceStringWithCasePreserved(matches=${matches},pattern=${pattern}): containsHyphens → ${containsHyphens}`);
		consoleObservableLogger.debug(`buildReplaceStringWithCasePreserved(matches=${matches},pattern=${pattern}): containsUnderscores → ${containsUnderscores}`);
		if (containsHyphens && !containsUnderscores) {
			return buildReplaceStringForSpecificSpecialCharacter(matches, pattern, '-');
		} else if (!containsHyphens && containsUnderscores) {
			return buildReplaceStringForSpecificSpecialCharacter(matches, pattern, '_');
		}
		if (matches[0].toUpperCase() === matches[0]) {
			return pattern.toUpperCase();
		} else if (matches[0].toLowerCase() === matches[0]) {
			return pattern.toLowerCase();
		} else if (strings.containsUppercaseCharacter(matches[0][0]) && pattern.length > 0) {
			return pattern[0].toUpperCase() + pattern.substr(1);
		} else if (matches[0][0].toUpperCase() !== matches[0][0] && pattern.length > 0) {
			return pattern[0].toLowerCase() + pattern.substr(1);
		} else {
			// we don't understand its pattern yet.
			return pattern;
		consoleObservableLogger.debug(`<<< Exiting buildReplaceStringWithCasePreserved(matches=${matches},pattern=${pattern})`);
		}
	} else {
		return pattern;
	}
}

function validateSpecificSpecialCharacter(matches: string[], pattern: string, specialCharacter: string): boolean {
	consoleObservableLogger.debug(`>>> Entering validateSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter})`);
	const doesContainSpecialCharacter = matches[0].indexOf(specialCharacter) !== -1 && pattern.indexOf(specialCharacter) !== -1;
	consoleObservableLogger.debug(`validateSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter}): doesContainSpecialCharacter → ${doesContainSpecialCharacter}`);
	return doesContainSpecialCharacter && matches[0].split(specialCharacter).length === pattern.split(specialCharacter).length;
}

function buildReplaceStringForSpecificSpecialCharacter(matches: string[], pattern: string, specialCharacter: string): string {
	const splitPatternAtSpecialCharacter = pattern.split(specialCharacter);
	consoleObservableLogger.debug(`buildReplaceStringForSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter}): splitPatternAtSpecialCharacter → ${splitPatternAtSpecialCharacter}`);
	const splitMatchAtSpecialCharacter = matches[0].split(specialCharacter);
	consoleObservableLogger.debug(`buildReplaceStringForSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter}): splitMatchAtSpecialCharacter → ${splitMatchAtSpecialCharacter}`);
	let replaceString: string = '';
	splitPatternAtSpecialCharacter.forEach((splitValue, index) => {
		consoleObservableLogger.debug(`>>> Entering buildReplaceStringForSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter})`);
		consoleObservableLogger.debug(`<<< Exiting buildReplaceStringForSpecificSpecialCharacter(matches=${matches},pattern=${pattern},specialCharacter=${specialCharacter})`);
		replaceString += buildReplaceStringWithCasePreserved([splitMatchAtSpecialCharacter[index]], splitValue) + specialCharacter;
	});

	return replaceString.slice(0, -1);
}
