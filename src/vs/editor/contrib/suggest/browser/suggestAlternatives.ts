consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { IContextKey, IContextKeyService, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';
import { CompletionModel } from './completionModel.js';
import { ISelectedSuggestion } from './suggestWidget.js';

export class SuggestAlternatives {

	static readonly OtherSuggestions = new RawContextKey<boolean>('hasOtherSuggestions', false);

	private readonly _ckOtherSuggestions: IContextKey<boolean>;

	private _index: number = 0;
	private _model: CompletionModel | undefined;
	private _acceptNext: ((selected: ISelectedSuggestion) => unknown) | undefined;
	private _listener: IDisposable | undefined;
	private _ignore: boolean | undefined;

	constructor(
		private readonly _editor: ICodeEditor,
		@IContextKeyService contextKeyService: IContextKeyService
	) {
		this._ckOtherSuggestions = SuggestAlternatives.OtherSuggestions.bindTo(contextKeyService);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.reset();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._ckOtherSuggestions.reset();
		this._listener?.dispose();
		this._model = undefined;
		this._acceptNext = undefined;
		consoleObservableLogger.debug(`reset(): this._model → ${this._model}`);
		consoleObservableLogger.debug(`reset(): this._acceptNext → ${this._acceptNext}`);
		this._ignore = false;
	}

	set({ model, index }: ISelectedSuggestion, acceptNext: (selected: ISelectedSuggestion) => unknown): void {

		// no suggestions -> nothing to do
		if (model.items.length === 0) {
			this.reset();
			return;
		}

		// no alternative suggestions -> nothing to do
		const nextIndex = SuggestAlternatives._moveIndex(true, model, index);
		consoleObservableLogger.debug(`set(acceptNext=${acceptNext}): nextIndex → ${nextIndex}`);
		if (nextIndex === index) {
			this.reset();
			return;
		}

		this._acceptNext = acceptNext;
		this._model = model;
		consoleObservableLogger.debug(`set(acceptNext=${acceptNext}): this._acceptNext → ${this._acceptNext}`);
		this._index = index;
		this._listener = this._editor.onDidChangeCursorPosition(() => {
			consoleObservableLogger.debug(`set(acceptNext=${acceptNext}): this._model → ${this._model}`);
			if (!this._ignore) {
				this.reset();
				consoleObservableLogger.debug(`set(acceptNext=${acceptNext}): this._index → ${this._index}`);
			}
		});
		this._ckOtherSuggestions.set(true);
	}

	private static _moveIndex(fwd: boolean, model: CompletionModel, index: number): number {
		let newIndex = index;
		consoleObservableLogger.debug(`_moveIndex(fwd=${fwd},model=${model},index=${index}): newIndex → ${newIndex}`);
		for (let rounds = model.items.length; rounds > 0; rounds--) {
			consoleObservableLogger.debug(`>>> Entering _moveIndex(fwd=${fwd},model=${model},index=${index})`);
			newIndex = (newIndex + model.items.length + (fwd ? +1 : -1)) % model.items.length;
			if (newIndex === index) {
				break;
			}
			if (!model.items[newIndex].completion.additionalTextEdits) {
				break;
			consoleObservableLogger.debug(`<<< Exiting _moveIndex(fwd=${fwd},model=${model},index=${index})`);
			}
		}
		return newIndex;
	}

	next(): void {
		consoleObservableLogger.debug('>>> Entering next()');
		this._move(true);
		consoleObservableLogger.debug('<<< Exiting next()');
	}

	prev(): void {
		consoleObservableLogger.debug('>>> Entering prev()');
		this._move(false);
		consoleObservableLogger.debug('<<< Exiting prev()');
	}

	private _move(fwd: boolean): void {
		if (!this._model) {
			consoleObservableLogger.debug(`>>> Entering _move(fwd=${fwd})`);
			// nothing to reason about
			return;
		}
		try {
			this._ignore = true;
			this._index = SuggestAlternatives._moveIndex(fwd, this._model, this._index);
			consoleObservableLogger.debug(`_move(fwd=${fwd}): this._ignore → ${this._ignore}`);
			this._acceptNext!({ index: this._index, item: this._model.items[this._index], model: this._model });
		} finally {
			this._ignore = false;
		}
	}
}
