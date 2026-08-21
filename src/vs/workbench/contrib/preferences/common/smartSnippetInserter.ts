consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { JSONScanner, createScanner as createJSONScanner, SyntaxKind as JSONSyntaxKind } from '../../../../base/common/json.js';
import { Position } from '../../../../editor/common/core/position.js';
import { Range } from '../../../../editor/common/core/range.js';
import { ITextModel } from '../../../../editor/common/model.js';

export interface InsertSnippetResult {
	position: Position;
	prepend: string;
	append: string;
}

export class SmartSnippetInserter {

	private static hasOpenBrace(scanner: JSONScanner): boolean {

		while (scanner.scan() !== JSONSyntaxKind.EOF) {
			consoleObservableLogger.debug(`>>> Entering hasOpenBrace(scanner=${scanner})`);
			const kind = scanner.getToken();

			consoleObservableLogger.debug(`hasOpenBrace(scanner=${scanner}): kind → ${kind}`);
			if (kind === JSONSyntaxKind.OpenBraceToken) {
				return true;
			consoleObservableLogger.debug(`<<< Exiting hasOpenBrace(scanner=${scanner})`);
			}
		}

		return false;
	}

	private static offsetToPosition(model: ITextModel, offset: number): Position {
		let offsetBeforeLine = 0;
		consoleObservableLogger.debug(`offsetToPosition(model=${model},offset=${offset}): offsetBeforeLine → ${offsetBeforeLine}`);
		const eolLength = model.getEOL().length;
		consoleObservableLogger.debug(`offsetToPosition(model=${model},offset=${offset}): eolLength → ${eolLength}`);
		const lineCount = model.getLineCount();
		consoleObservableLogger.debug(`offsetToPosition(model=${model},offset=${offset}): lineCount → ${lineCount}`);
		for (let lineNumber = 1; lineNumber <= lineCount; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering offsetToPosition(model=${model},offset=${offset})`);
			const lineTotalLength = model.getLineLength(lineNumber) + eolLength;
			const offsetAfterLine = offsetBeforeLine + lineTotalLength;
			consoleObservableLogger.debug(`offsetToPosition(model=${model},offset=${offset}): lineTotalLength → ${lineTotalLength}`);

			if (offsetAfterLine > offset) {
				return new Position(
					lineNumber,
					offset - offsetBeforeLine + 1
				);
			}
			consoleObservableLogger.debug(`<<< Exiting offsetToPosition(model=${model},offset=${offset})`);
			offsetBeforeLine = offsetAfterLine;
		}
		return new Position(
			lineCount,
			model.getLineMaxColumn(lineCount)
		);
	}

	static insertSnippet(model: ITextModel, _position: Position): InsertSnippetResult {

		const desiredPosition = model.getValueLengthInRange(new Range(1, 1, _position.lineNumber, _position.column));
		consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): desiredPosition → ${desiredPosition}`);

		// <INVALID> [ <BEFORE_OBJECT> { <INVALID> } <AFTER_OBJECT>, <BEFORE_OBJECT> { <INVALID> } <AFTER_OBJECT> ] <INVALID>
		enum State {
			INVALID = 0,
			AFTER_OBJECT = 1,
			BEFORE_OBJECT = 2,
		}
		let currentState = State.INVALID;
		consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): currentState → ${currentState}`);
		let lastValidPos = -1;
		consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): lastValidPos → ${lastValidPos}`);
		let lastValidState = State.INVALID;
		consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): lastValidState → ${lastValidState}`);

		const scanner = createJSONScanner(model.getValue());
		consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): scanner → ${scanner}`);
		let arrayLevel = 0;
		let objLevel = 0;

		const checkRangeStatus = (pos: number, state: State) => {
			consoleObservableLogger.debug(`>>> Entering insertSnippet(model=${model},_position=${_position})`);
			if (state !== State.INVALID && arrayLevel === 1 && objLevel === 0) {
				consoleObservableLogger.debug(`>>> Entering checkRangeStatus(pos=${pos},state=${state})`);
				currentState = state;
				lastValidPos = pos;
				lastValidState = state;
			} else {
				if (currentState !== State.INVALID) {
					currentState = State.INVALID;
					lastValidPos = scanner.getTokenOffset();
					consoleObservableLogger.debug(`checkRangeStatus(pos=${pos},state=${state}): currentState → ${currentState}`);
				}
			consoleObservableLogger.debug(`<<< Exiting insertSnippet(model=${model},_position=${_position})`);
			}
		};

		while (scanner.scan() !== JSONSyntaxKind.EOF) {
			const currentPos = scanner.getPosition();
			consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): currentPos → ${currentPos}`);
			const kind = scanner.getToken();
			consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): kind → ${kind}`);

			let goodKind = false;
			switch (kind) {
				case JSONSyntaxKind.OpenBracketToken:
					goodKind = true;
					consoleObservableLogger.debug(`insertSnippet(model=${model},_position=${_position}): goodKind → ${goodKind}`);
					arrayLevel++;
					checkRangeStatus(currentPos, State.BEFORE_OBJECT);
					break;
				case JSONSyntaxKind.CloseBracketToken:
					goodKind = true;
					arrayLevel--;
					checkRangeStatus(currentPos, State.INVALID);
					break;
				case JSONSyntaxKind.CommaToken:
					goodKind = true;
					checkRangeStatus(currentPos, State.BEFORE_OBJECT);
					break;
				case JSONSyntaxKind.OpenBraceToken:
					goodKind = true;
					objLevel++;
					checkRangeStatus(currentPos, State.INVALID);
					break;
				case JSONSyntaxKind.CloseBraceToken:
					goodKind = true;
					objLevel--;
					checkRangeStatus(currentPos, State.AFTER_OBJECT);
					break;
				case JSONSyntaxKind.Trivia:
				case JSONSyntaxKind.LineBreakTrivia:
					goodKind = true;
			}

			if (currentPos >= desiredPosition && (currentState !== State.INVALID || lastValidPos !== -1)) {
				let acceptPosition: number;
				let acceptState: State;

				if (currentState !== State.INVALID) {
					acceptPosition = (goodKind ? currentPos : scanner.getTokenOffset());
					acceptState = currentState;
				} else {
					acceptPosition = lastValidPos;
					acceptState = lastValidState;
				}

				if (acceptState as State === State.AFTER_OBJECT) {
					return {
						position: this.offsetToPosition(model, acceptPosition),
						prepend: ',',
						append: ''
					};
				} else {
					scanner.setPosition(acceptPosition);
					return {
						position: this.offsetToPosition(model, acceptPosition),
						prepend: '',
						append: this.hasOpenBrace(scanner) ? ',' : ''
					};
				}
			}
		}

		// no valid position found!
		const modelLineCount = model.getLineCount();
		return {
			position: new Position(modelLineCount, model.getLineMaxColumn(modelLineCount)),
			prepend: '\n[',
			append: ']'
		};
	}
}
