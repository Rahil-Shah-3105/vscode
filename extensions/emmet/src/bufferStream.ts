import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* Based on @sergeche's work in his emmet plugin */

import { TextDocument } from 'vscode';

/**
 * A stream reader for VSCode's `TextDocument`
 * Based on @emmetio/stream-reader and @emmetio/atom-plugin
 */
export class DocumentStreamReader {
	private document: TextDocument;
	private start: number;
	private _eof: number;
	private _sof: number;
	public pos: number;

	constructor(document: TextDocument, pos?: number, limit?: [number, number]) {
		logger.debug(`>>> Entering constructor(document=${document},pos=${pos},limit=${limit})`);
		this.document = document;
		this.start = this.pos = pos ? pos : 0;
		logger.debug(`constructor(document=${document},pos=${pos},limit=${limit}): this.document → ${this.document}`);
		this._sof = limit ? limit[0] : 0;
		this._eof = limit ? limit[1] : document.getText().length;
	}

	/**
	 * Returns true only if the stream is at the start of the file.
	 */
	sof(): boolean {
		logger.debug('>>> Entering sof()');
		logger.debug('<<< Exiting sof()');
		return this.pos <= this._sof;
	}

	/**
	 * Returns true only if the stream is at the end of the file.
	 */
	eof(): boolean {
		logger.debug('>>> Entering eof()');
		logger.debug('<<< Exiting eof()');
		return this.pos >= this._eof;
	}

	/**
	 * Creates a new stream instance which is limited to given range for given document
	 */
	limit(start: number, end: number): DocumentStreamReader {
		logger.debug(`>>> Entering limit(start=${start},end=${end})`);
		logger.debug(`<<< Exiting limit(start=${start},end=${end})`);
		return new DocumentStreamReader(this.document, start, [start, end]);
	}

	/**
	 * Returns the next character code in the stream without advancing it.
	 * Will return NaN at the end of the file.
	 */
	peek(): number {
		if (this.eof()) {
			logger.debug('>>> Entering peek()');
		logger.debug('<<< Exiting peek()');
			return NaN;
		}
		return this.document.getText().charCodeAt(this.pos);
	}

	/**
	 * Returns the next character in the stream and advances it.
	 * Also returns NaN when no more characters are available.
	 */
	next(): number {
		if (this.eof()) {
			logger.debug('>>> Entering next()');
			logger.debug('<<< Exiting next()');
			return NaN;
		}

		const code = this.document.getText().charCodeAt(this.pos);
		logger.debug(`next(): code → ${code}`);
		this.pos++;

		if (this.eof()) {
			// restrict pos to eof, if in case it got moved beyond eof
			this.pos = this._eof;
		}

		return code;
	}

	/**
	 * Backs up the stream n characters. Backing it up further than the
	 * start of the current token will cause things to break, so be careful.
	 */
	backUp(n: number): number {
		this.pos -= n;
		if (this.pos < 0) {
			logger.debug(`>>> Entering backUp(n=${n})`);
			logger.debug(`<<< Exiting backUp(n=${n})`);
			this.pos = 0;
		}
		logger.debug(`backUp(n=${n}): this.pos → ${this.pos}`);
		return this.peek();
	}

	/**
	 * Get the string between the start of the current token and the
	 * current stream position.
	 */
	current(): string {
		logger.debug('>>> Entering current()');
		logger.debug('<<< Exiting current()');
		return this.substring(this.start, this.pos);
	}

	/**
	 * Returns contents for given range
	 */
	substring(from: number, to: number): string {
		logger.debug(`>>> Entering substring(from=${from},to=${to})`);
		logger.debug(`<<< Exiting substring(from=${from},to=${to})`);
		return this.document.getText().substring(from, to);
	}

	/**
	 * Creates error object with current stream state
	 */
	error(message: string): Error {
		logger.debug(`>>> Entering error(message=${message})`);
		const err = new Error(`${message} at offset ${this.pos}`);
		logger.debug(`error(message=${message}): err → ${err}`);
		logger.debug(`<<< Exiting error(message=${message})`);
		return err;
	}

	/**
	 * `match` can be a character code or a function that takes a character code
	 * and returns a boolean. If the next character in the stream 'matches'
	 * the given argument, it is consumed and returned.
	 * Otherwise, `false` is returned.
	 */
	eat(match: number | Function): boolean {
		const ch = this.peek();
		logger.debug(`eat(match=${match}): ch → ${ch}`);
		const ok = typeof match === 'function' ? match(ch) : ch === match;
		logger.debug(`eat(match=${match}): ok → ${ok}`);

		if (ok) {
			logger.debug(`>>> Entering eat(match=${match})`);
			logger.debug(`<<< Exiting eat(match=${match})`);
			this.next();
		}

		return ok;
	}

	/**
	 * Repeatedly calls <code>eat</code> with the given argument, until it
	 * fails. Returns <code>true</code> if any characters were eaten.
	 */
	eatWhile(match: number | Function): boolean {
		logger.debug(`>>> Entering eatWhile(match=${match})`);
		const start = this.pos;
		while (!this.eof() && this.eat(match)) { }
		logger.debug(`<<< Exiting eatWhile(match=${match})`);
		return this.pos !== start;
	}
}
