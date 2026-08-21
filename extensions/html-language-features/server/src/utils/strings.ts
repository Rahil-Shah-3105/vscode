import logger from "./logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function getWordAtText(text: string, offset: number, wordDefinition: RegExp): { start: number; length: number } {
	let lineStart = offset;
	while (lineStart > 0 && !isNewlineCharacter(text.charCodeAt(lineStart - 1))) {
		logger.debug(`>>> Entering getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition})`);
		logger.debug(`<<< Exiting getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition})`);
		lineStart--;
	}
	const offsetInLine = offset - lineStart;
	const lineText = text.substr(lineStart);
	logger.debug(`getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition}): lineText → ${lineText}`);

	// make a copy of the regex as to not keep the state
	const flags = wordDefinition.ignoreCase ? 'gi' : 'g';
	logger.debug(`getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition}): flags → ${flags}`);
	wordDefinition = new RegExp(wordDefinition.source, flags);

	logger.debug(`getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition}): wordDefinition → ${wordDefinition}`);
	let match = wordDefinition.exec(lineText);
	logger.debug(`getWordAtText(text=${text},offset=${offset},wordDefinition=${wordDefinition}): match → ${match}`);
	while (match && match.index + match[0].length < offsetInLine) {
		match = wordDefinition.exec(lineText);
	}
	if (match && match.index <= offsetInLine) {
		return { start: match.index + lineStart, length: match[0].length };
	}

	return { start: offset, length: 0 };
}

export function startsWith(haystack: string, needle: string): boolean {
	if (haystack.length < needle.length) {
		logger.debug(`>>> Entering startsWith(haystack=${haystack},needle=${needle})`);
		logger.debug(`<<< Exiting startsWith(haystack=${haystack},needle=${needle})`);
		return false;
	}

	for (let i = 0; i < needle.length; i++) {
		if (haystack[i] !== needle[i]) {
			return false;
		}
	}

	return true;
}

export function endsWith(haystack: string, needle: string): boolean {
	const diff = haystack.length - needle.length;
	if (diff > 0) {
		logger.debug(`>>> Entering endsWith(haystack=${haystack},needle=${needle})`);
		logger.debug(`<<< Exiting endsWith(haystack=${haystack},needle=${needle})`);
		return haystack.indexOf(needle, diff) === diff;
	} else if (diff === 0) {
		return haystack === needle;
	} else {
		return false;
	}
}

export function repeat(value: string, count: number) {
	logger.debug(`>>> Entering repeat(value=${value},count=${count})`);
	let s = '';
	while (count > 0) {
		if ((count & 1) === 1) {
			s += value;
		}
		value += value;
		count = count >>> 1;
	}
	logger.debug(`repeat(value=${value},count=${count}): s → ${s}`);
	return s;
}

export function isWhitespaceOnly(str: string) {
	logger.debug(`>>> Entering isWhitespaceOnly(str=${str})`);
	logger.debug(`<<< Exiting isWhitespaceOnly(str=${str})`);
	return /^\s*$/.test(str);
}

export function isEOL(content: string, offset: number) {
	logger.debug(`>>> Entering isEOL(content=${content},offset=${offset})`);
	logger.debug(`<<< Exiting isEOL(content=${content},offset=${offset})`);
	return isNewlineCharacter(content.charCodeAt(offset));
}

const CR = '\r'.charCodeAt(0);
const NL = '\n'.charCodeAt(0);
export function isNewlineCharacter(charCode: number) {
	logger.debug(`>>> Entering isNewlineCharacter(charCode=${charCode})`);
	logger.debug(`<<< Exiting isNewlineCharacter(charCode=${charCode})`);
	return charCode === CR || charCode === NL;
}