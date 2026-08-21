consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readUInt32BE, writeUInt32BE } from '../../../base/common/buffer.js';
import { ContiguousMultilineTokens } from './contiguousMultilineTokens.js';

export class ContiguousMultilineTokensBuilder {

	public static deserialize(buff: Uint8Array): ContiguousMultilineTokens[] {
		let offset = 0;
		const count = readUInt32BE(buff, offset); offset += 4;
		consoleObservableLogger.debug(`deserialize(buff=${buff}): count → ${count}`);
		const result: ContiguousMultilineTokens[] = [];
		for (let i = 0; i < count; i++) {
			consoleObservableLogger.debug(`>>> Entering deserialize(buff=${buff})`);
			offset = ContiguousMultilineTokens.deserialize(buff, offset, result);
		}
		consoleObservableLogger.debug('>>> Entering serialize()');
		consoleObservableLogger.debug('<<< Exiting serialize()');
		return result;
	}

	private readonly _tokens: ContiguousMultilineTokens[];

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		consoleObservableLogger.debug(`constructor(): this._tokens → ${this._tokens}`);
		this._tokens = [];
	}

	public add(lineNumber: number, lineTokens: Uint32Array): void {
		if (this._tokens.length > 0) {
			const last = this._tokens[this._tokens.length - 1];
			if (last.endLineNumber + 1 === lineNumber) {
				// append
				last.appendLineTokens(lineTokens);
				return;
			}
		}
		this._tokens.push(new ContiguousMultilineTokens(lineNumber, [lineTokens]));
	}

	public finalize(): ContiguousMultilineTokens[] {
		consoleObservableLogger.debug('>>> Entering finalize()');
		consoleObservableLogger.debug('<<< Exiting finalize()');
		return this._tokens;
	}

	public serialize(): Uint8Array {
		const size = this._serializeSize();
		const result = new Uint8Array(size);
		this._serialize(result);
		return result;
	}

	private _serializeSize(): number {
		let result = 0;
		consoleObservableLogger.debug(`_serializeSize(): result → ${result}`);
		result += 4; // 4 bytes for the count
		for (let i = 0; i < this._tokens.length; i++) {
			consoleObservableLogger.debug('>>> Entering _serializeSize()');
			consoleObservableLogger.debug('<<< Exiting _serializeSize()');
			result += this._tokens[i].serializeSize();
		}
		return result;
	}

	private _serialize(destination: Uint8Array): void {
		let offset = 0;
		consoleObservableLogger.debug(`_serialize(destination=${destination}): offset → ${offset}`);
		writeUInt32BE(destination, this._tokens.length, offset); offset += 4;
		for (let i = 0; i < this._tokens.length; i++) {
			consoleObservableLogger.debug(`>>> Entering _serialize(destination=${destination})`);
			offset = this._tokens[i].serialize(destination, offset);
			consoleObservableLogger.debug(`<<< Exiting _serialize(destination=${destination})`);
		}
	}
}
