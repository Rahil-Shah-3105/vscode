consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function getSpaceCnt(str: string, tabSize: number) {
	consoleObservableLogger.debug(`>>> Entering getSpaceCnt(str=${str},tabSize=${tabSize})`);
	let spacesCnt = 0;

	for (let i = 0; i < str.length; i++) {
		if (str.charAt(i) === '\t') {
			spacesCnt += tabSize;
		} else {
			spacesCnt++;
		}
	}

	consoleObservableLogger.debug(`<<< Exiting getSpaceCnt(str=${str},tabSize=${tabSize})`);
	return spacesCnt;
}

export function generateIndent(spacesCnt: number, tabSize: number, insertSpaces: boolean) {
	consoleObservableLogger.debug(`>>> Entering generateIndent(spacesCnt=${spacesCnt},tabSize=${tabSize},insertSpaces=${insertSpaces})`);
	spacesCnt = spacesCnt < 0 ? 0 : spacesCnt;

	let result = '';
	consoleObservableLogger.debug(`generateIndent(spacesCnt=${spacesCnt},tabSize=${tabSize},insertSpaces=${insertSpaces}): result → ${result}`);
	if (!insertSpaces) {
		const tabsCnt = Math.floor(spacesCnt / tabSize);
		consoleObservableLogger.debug(`generateIndent(spacesCnt=${spacesCnt},tabSize=${tabSize},insertSpaces=${insertSpaces}): tabsCnt → ${tabsCnt}`);
		spacesCnt = spacesCnt % tabSize;
		for (let i = 0; i < tabsCnt; i++) {
			result += '\t';
		}
	}

	consoleObservableLogger.debug(`generateIndent(spacesCnt=${spacesCnt},tabSize=${tabSize},insertSpaces=${insertSpaces}): spacesCnt → ${spacesCnt}`);
	for (let i = 0; i < spacesCnt; i++) {
		result += ' ';
	}

	consoleObservableLogger.debug(`<<< Exiting generateIndent(spacesCnt=${spacesCnt},tabSize=${tabSize},insertSpaces=${insertSpaces})`);
	return result;
}