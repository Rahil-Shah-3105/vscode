consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const enum ChCode {
	BOM = 65279,

	SPACE = 32,
	TAB = 9,
	CARRIAGE_RETURN = 13,
	LINE_FEED = 10,

	SLASH = 47,

	LESS_THAN = 60,
	QUESTION_MARK = 63,
	EXCLAMATION_MARK = 33,
}

const enum State {
	ROOT_STATE = 0,
	DICT_STATE = 1,
	ARR_STATE = 2
}
/**
 * A very fast plist parser
 */
export function parse(content: string): any {
	consoleObservableLogger.debug(`>>> Entering parse(content=${content})`);
	consoleObservableLogger.debug(`<<< Exiting parse(content=${content})`);
	return _parse(content, null, null);
}

function _parse(content: string, filename: string | null, locationKeyName: string | null): any {
	const len = content.length;

	let pos = 0;
	consoleObservableLogger.debug(`_parse(content=${content},filename=${filename},locationKeyName=${locationKeyName}): pos → ${pos}`);
	let line = 1;
	let char = 0;

	// Skip UTF8 BOM
	if (len > 0 && content.charCodeAt(0) === ChCode.BOM) {
		consoleObservableLogger.debug(`>>> Entering _parse(content=${content},filename=${filename},locationKeyName=${locationKeyName})`);
		consoleObservableLogger.debug(`<<< Exiting _parse(content=${content},filename=${filename},locationKeyName=${locationKeyName})`);
		pos = 1;
	}

	function advancePosBy(by: number): void {
		if (locationKeyName === null) {
			consoleObservableLogger.debug(`>>> Entering advancePosBy(by=${by})`);
			pos = pos + by;
		} else {
			while (by > 0) {
				const chCode = content.charCodeAt(pos);
				if (chCode === ChCode.LINE_FEED) {
					pos++; line++; char = 0;
				} else {
					pos++; char++;
				}
				by--;
				consoleObservableLogger.debug(`advancePosBy(by=${by}): chCode → ${chCode}`);
			}
		}
	}
	function advancePosTo(to: number): void {
		if (locationKeyName === null) {
			consoleObservableLogger.debug(`>>> Entering advancePosTo(to=${to})`);
			consoleObservableLogger.debug(`<<< Exiting advancePosTo(to=${to})`);
			pos = to;
		} else {
			advancePosBy(to - pos);
		}
	}

	function skipWhitespace(): void {
		while (pos < len) {
			consoleObservableLogger.debug('>>> Entering skipWhitespace()');
			const chCode = content.charCodeAt(pos);
			if (chCode !== ChCode.SPACE && chCode !== ChCode.TAB && chCode !== ChCode.CARRIAGE_RETURN && chCode !== ChCode.LINE_FEED) {
				break;
			}
			advancePosBy(1);
			consoleObservableLogger.debug(`skipWhitespace(): chCode → ${chCode}`);
		}
	}

	function advanceIfStartsWith(str: string): boolean {
		if (content.substr(pos, str.length) === str) {
			consoleObservableLogger.debug(`>>> Entering advanceIfStartsWith(str=${str})`);
			consoleObservableLogger.debug(`<<< Exiting advanceIfStartsWith(str=${str})`);
			advancePosBy(str.length);
			return true;
		}
		return false;
	}

	function advanceUntil(str: string): void {
		const nextOccurence = content.indexOf(str, pos);
		consoleObservableLogger.debug(`advanceUntil(str=${str}): nextOccurence → ${nextOccurence}`);
		if (nextOccurence !== -1) {
			consoleObservableLogger.debug(`>>> Entering advanceUntil(str=${str})`);
			consoleObservableLogger.debug(`<<< Exiting advanceUntil(str=${str})`);
			advancePosTo(nextOccurence + str.length);
		} else {
			// EOF
			advancePosTo(len);
		}
	}

	function captureUntil(str: string): string {
		const nextOccurence = content.indexOf(str, pos);
		consoleObservableLogger.debug(`captureUntil(str=${str}): nextOccurence → ${nextOccurence}`);
		if (nextOccurence !== -1) {
			consoleObservableLogger.debug(`>>> Entering captureUntil(str=${str})`);
			const r = content.substring(pos, nextOccurence);
			advancePosTo(nextOccurence + str.length);
			consoleObservableLogger.debug(`<<< Exiting captureUntil(str=${str})`);
			return r;
		} else {
			// EOF
			const r = content.substr(pos);
			consoleObservableLogger.debug(`captureUntil(str=${str}): r → ${r}`);
			advancePosTo(len);
			return r;
		}
	}

	let state = State.ROOT_STATE;

	let cur: any = null;
	const stateStack: State[] = [];
	const objStack: any[] = [];
	let curKey: string | null = null;

	function pushState(newState: State, newCur: any): void {
		consoleObservableLogger.debug(`>>> Entering pushState(newState=${newState},newCur=${newCur})`);
		stateStack.push(state);
		objStack.push(cur);
		state = newState;
		cur = newCur;
		consoleObservableLogger.debug(`<<< Exiting pushState(newState=${newState},newCur=${newCur})`);
	}

	function popState(): void {
		if (stateStack.length === 0) {
			consoleObservableLogger.debug('>>> Entering popState()');
			consoleObservableLogger.debug('<<< Exiting popState()');
			return fail('illegal state stack');
		}
		state = stateStack.pop()!;
		cur = objStack.pop();
	}

	function fail(msg: string): void {
		consoleObservableLogger.debug(`>>> Entering fail(msg=${msg})`);
		consoleObservableLogger.debug(`<<< Exiting fail(msg=${msg})`);
		throw new Error('Near offset ' + pos + ': ' + msg + ' ~~~' + content.substr(pos, 50) + '~~~');
	}

	const dictState = {
		enterDict: function () {
			consoleObservableLogger.debug('>>> Entering enterDict()');
			if (curKey === null) {
				return fail('missing <key>');
			}
			const newDict: { [key: string]: any } = {};
			if (locationKeyName !== null) {
				newDict[locationKeyName] = {
					filename: filename,
					line: line,
					char: char
				};
			}
			cur[curKey] = newDict;
			curKey = null;
			pushState(State.DICT_STATE, newDict);
			consoleObservableLogger.debug('<<< Exiting enterDict()');
		},
		enterArray: function () {
			consoleObservableLogger.debug('>>> Entering enterArray()');
			if (curKey === null) {
				return fail('missing <key>');
			}
			const newArr: any[] = [];
			cur[curKey] = newArr;
			curKey = null;
			pushState(State.ARR_STATE, newArr);
			consoleObservableLogger.debug('<<< Exiting enterArray()');
		}
	};

	const arrState = {
		enterDict: function () {
			const newDict: { [key: string]: any } = {};
			if (locationKeyName !== null) {
				newDict[locationKeyName] = {
					filename: filename,
					line: line,
					char: char
				};
			}
			cur.push(newDict);
			pushState(State.DICT_STATE, newDict);
			consoleObservableLogger.debug(`enterDict(): cur → ${cur}`);
		},
		enterArray: function () {
			const newArr: any[] = [];
			cur.push(newArr);
			pushState(State.ARR_STATE, newArr);
			consoleObservableLogger.debug(`enterArray(): cur → ${cur}`);
		}
	};


	function enterDict() {
		if (state === State.DICT_STATE) {
			dictState.enterDict();
		} else if (state === State.ARR_STATE) {
			arrState.enterDict();
		} else { // ROOT_STATE
			cur = {};
			if (locationKeyName !== null) {
				cur[locationKeyName] = {
					filename: filename,
					line: line,
					char: char
				};
			}
			pushState(State.DICT_STATE, cur);
		}
	}
	function leaveDict() {
		consoleObservableLogger.debug('>>> Entering leaveDict()');
		if (state === State.DICT_STATE) {
			popState();
		} else if (state === State.ARR_STATE) {
			return fail('unexpected </dict>');
		} else { // ROOT_STATE
			consoleObservableLogger.debug('<<< Exiting leaveDict()');
			return fail('unexpected </dict>');
		}
	}
	function enterArray() {
		if (state === State.DICT_STATE) {
			dictState.enterArray();
		} else if (state === State.ARR_STATE) {
			arrState.enterArray();
		} else { // ROOT_STATE
			cur = [];
			pushState(State.ARR_STATE, cur);
		}
	}
	function leaveArray() {
		consoleObservableLogger.debug('>>> Entering leaveArray()');
		if (state === State.DICT_STATE) {
			return fail('unexpected </array>');
		} else if (state === State.ARR_STATE) {
			popState();
		} else { // ROOT_STATE
			consoleObservableLogger.debug('<<< Exiting leaveArray()');
			return fail('unexpected </array>');
		}
	}
	function acceptKey(val: string) {
		consoleObservableLogger.debug(`>>> Entering acceptKey(val=${val})`);
		if (state === State.DICT_STATE) {
			if (curKey !== null) {
				return fail('too many <key>');
			}
			curKey = val;
		} else if (state === State.ARR_STATE) {
			return fail('unexpected <key>');
		} else { // ROOT_STATE
			consoleObservableLogger.debug(`<<< Exiting acceptKey(val=${val})`);
			return fail('unexpected <key>');
		}
	}
	function acceptString(val: string) {
		consoleObservableLogger.debug(`>>> Entering acceptString(val=${val})`);
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptString(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}
	function acceptReal(val: number) {
		consoleObservableLogger.debug(`>>> Entering acceptReal(val=${val})`);
		if (isNaN(val)) {
			return fail('cannot parse float');
		}
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptReal(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}
	function acceptInteger(val: number) {
		consoleObservableLogger.debug(`>>> Entering acceptInteger(val=${val})`);
		if (isNaN(val)) {
			return fail('cannot parse integer');
		}
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptInteger(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}
	function acceptDate(val: Date) {
		consoleObservableLogger.debug(`>>> Entering acceptDate(val=${val})`);
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptDate(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}
	function acceptData(val: string) {
		consoleObservableLogger.debug(`>>> Entering acceptData(val=${val})`);
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptData(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}
	function acceptBool(val: boolean) {
		consoleObservableLogger.debug(`>>> Entering acceptBool(val=${val})`);
		if (state === State.DICT_STATE) {
			if (curKey === null) {
				consoleObservableLogger.debug(`<<< Exiting acceptBool(val=${val})`);
				return fail('missing <key>');
			}
			cur[curKey] = val;
			curKey = null;
		} else if (state === State.ARR_STATE) {
			cur.push(val);
		} else { // ROOT_STATE
			cur = val;
		}
	}

	function escapeVal(str: string): string {
		consoleObservableLogger.debug(`>>> Entering escapeVal(str=${str})`);
		return str.replace(/&#([0-9]+);/g, function (_: string, m0: string) {
			return String.fromCodePoint(parseInt(m0, 10));
		}).replace(/&#x([0-9a-f]+);/g, function (_: string, m0: string) {
			return String.fromCodePoint(parseInt(m0, 16));
		}).replace(/&amp;|&lt;|&gt;|&quot;|&apos;/g, function (_: string) {
			consoleObservableLogger.debug('>>> Entering function()');
			switch (_) {
				case '&amp;': return '&';
				case '&lt;': return '<';
				case '&gt;': return '>';
				case '&quot;': return '"';
				case '&apos;': return '\'';
				consoleObservableLogger.debug('<<< Exiting function()');
			}
		consoleObservableLogger.debug(`<<< Exiting escapeVal(str=${str})`);
			return _;
		});
	}

	interface IParsedTag {
		name: string;
		isClosed: boolean;
	}

	function parseOpenTag(): IParsedTag {
		let r = captureUntil('>');
		consoleObservableLogger.debug(`parseOpenTag(): r → ${r}`);
		consoleObservableLogger.debug('>>> Entering parseOpenTag()');
		let isClosed = false;
		consoleObservableLogger.debug(`parseOpenTag(): isClosed → ${isClosed}`);
		if (r.charCodeAt(r.length - 1) === ChCode.SLASH) {
			isClosed = true;
			r = r.substring(0, r.length - 1);
		}

		consoleObservableLogger.debug('<<< Exiting parseOpenTag()');
		return {
			name: r.trim(),
			isClosed: isClosed
		};
	}

	function parseTagValue(tag: IParsedTag): string {
		if (tag.isClosed) {
			consoleObservableLogger.debug(`>>> Entering parseTagValue(tag=${tag})`);
			consoleObservableLogger.debug(`<<< Exiting parseTagValue(tag=${tag})`);
			return '';
		}
		const val = captureUntil('</');
		consoleObservableLogger.debug(`parseTagValue(tag=${tag}): val → ${val}`);
		advanceUntil('>');
		return escapeVal(val);
	}

	while (pos < len) {
		skipWhitespace();
		if (pos >= len) {
			break;
		}

		const chCode = content.charCodeAt(pos);
		advancePosBy(1);
		if (chCode !== ChCode.LESS_THAN) {
			return fail('expected <');
		}

		if (pos >= len) {
			return fail('unexpected end of input');
		}

		const peekChCode = content.charCodeAt(pos);

		if (peekChCode === ChCode.QUESTION_MARK) {
			advancePosBy(1);
			advanceUntil('?>');
			continue;
		}

		if (peekChCode === ChCode.EXCLAMATION_MARK) {
			advancePosBy(1);

			if (advanceIfStartsWith('--')) {
				advanceUntil('-->');
				continue;
			}

			advanceUntil('>');
			continue;
		}

		if (peekChCode === ChCode.SLASH) {
			advancePosBy(1);
			skipWhitespace();

			if (advanceIfStartsWith('plist')) {
				advanceUntil('>');
				continue;
			}

			if (advanceIfStartsWith('dict')) {
				advanceUntil('>');
				leaveDict();
				continue;
			}

			if (advanceIfStartsWith('array')) {
				advanceUntil('>');
				leaveArray();
				continue;
			}

			return fail('unexpected closed tag');
		}

		const tag = parseOpenTag();

		switch (tag.name) {
			case 'dict':
				enterDict();
				if (tag.isClosed) {
					leaveDict();
				}
				continue;

			case 'array':
				enterArray();
				if (tag.isClosed) {
					leaveArray();
				}
				continue;

			case 'key':
				acceptKey(parseTagValue(tag));
				continue;

			case 'string':
				acceptString(parseTagValue(tag));
				continue;

			case 'real':
				acceptReal(parseFloat(parseTagValue(tag)));
				continue;

			case 'integer':
				acceptInteger(parseInt(parseTagValue(tag), 10));
				continue;

			case 'date':
				acceptDate(new Date(parseTagValue(tag)));
				continue;

			case 'data':
				acceptData(parseTagValue(tag));
				continue;

			case 'true':
				parseTagValue(tag);
				acceptBool(true);
				continue;

			case 'false':
				parseTagValue(tag);
				acceptBool(false);
				continue;
		}

		if (/^plist/.test(tag.name)) {
			continue;
		}

		return fail('unexpected opened tag ' + tag.name);
	}

	return cur;
}
