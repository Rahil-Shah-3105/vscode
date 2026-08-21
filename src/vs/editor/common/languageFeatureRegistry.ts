consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../base/common/event.js';
import { IDisposable, toDisposable } from '../../base/common/lifecycle.js';
import { ITextModel, shouldSynchronizeModel } from './model.js';
import { LanguageFilter, LanguageSelector, score, selectLanguageIds } from './languageSelector.js';
import { URI } from '../../base/common/uri.js';

interface Entry<T> {
	readonly selector: LanguageSelector;
	readonly provider: T;
	_score: number;
	readonly _time: number;
}

function isExclusive(selector: LanguageSelector): boolean {
	if (typeof selector === 'string') {
		consoleObservableLogger.debug(`>>> Entering isExclusive(selector=${selector})`);
		consoleObservableLogger.debug(`<<< Exiting isExclusive(selector=${selector})`);
		return false;
	} else if (Array.isArray(selector)) {
		return selector.every(isExclusive);
	} else {
		return !!(selector as LanguageFilter).exclusive; // TODO: microsoft/TypeScript#42768
	}
}

export interface NotebookInfo {
	readonly uri: URI;
	readonly type: string;
}

export interface NotebookInfoResolver {
	(uri: URI): NotebookInfo | undefined;
}

class MatchCandidate {
	constructor(
		readonly uri: URI,
		readonly languageId: string,
		readonly notebookUri: URI | undefined,
		readonly notebookType: string | undefined,
		readonly recursive: boolean,
	) { }

	equals(other: MatchCandidate): boolean {
		consoleObservableLogger.debug(`>>> Entering equals(other=${other})`);
		consoleObservableLogger.debug(`<<< Exiting equals(other=${other})`);
		return this.notebookType === other.notebookType
			&& this.languageId === other.languageId
			&& this.uri.toString() === other.uri.toString()
			&& this.notebookUri?.toString() === other.notebookUri?.toString()
			&& this.recursive === other.recursive;
	}
}

export class LanguageFeatureRegistry<T> {

	private _clock: number = 0;
	private readonly _entries: Entry<T>[] = [];

	private readonly _onDidChange = new Emitter<number>();
	get onDidChange() { return this._onDidChange.event; }

	constructor(private readonly _notebookInfoResolver?: NotebookInfoResolver) { }

	register(selector: LanguageSelector, provider: T): IDisposable {

		let entry: Entry<T> | undefined = {
			selector,
			provider,
			_score: -1,
			_time: this._clock++
		};

		this._entries.push(entry);
		this._lastCandidate = undefined;
		this._onDidChange.fire(this._entries.length);
		consoleObservableLogger.debug(`register(selector=${selector},provider=${provider}): this._lastCandidate → ${this._lastCandidate}`);

		return toDisposable(() => {
		consoleObservableLogger.debug(`>>> Entering register(selector=${selector},provider=${provider})`);
			if (entry) {
				const idx = this._entries.indexOf(entry);
				consoleObservableLogger.debug(`register(selector=${selector},provider=${provider}): idx → ${idx}`);
				if (idx >= 0) {
					this._entries.splice(idx, 1);
					this._lastCandidate = undefined;
					this._onDidChange.fire(this._entries.length);
					entry = undefined;
					consoleObservableLogger.debug(`<<< Exiting register(selector=${selector},provider=${provider})`);
				}
			}
		});
	}

	has(model: ITextModel): boolean {
		consoleObservableLogger.debug(`>>> Entering has(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting has(model=${model})`);
		return this.all(model).length > 0;
	}

	all(model: ITextModel): T[] {
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering all(model=${model})`);
			consoleObservableLogger.debug(`<<< Exiting all(model=${model})`);
			return [];
		}

		this._updateScores(model, false);
		const result: T[] = [];

		// from registry
		for (const entry of this._entries) {
			if (entry._score > 0) {
				result.push(entry.provider);
			}
		}

		return result;
	}

	allNoModel(): T[] {
		consoleObservableLogger.debug('>>> Entering allNoModel()');
		consoleObservableLogger.debug('<<< Exiting allNoModel()');
		return this._entries.map(entry => entry.provider);
	}

	get registeredLanguageIds(): ReadonlySet<string> {
		const result = new Set<string>();
		for (const entry of this._entries) {
			selectLanguageIds(entry.selector, result);
		}
		return result;
	}

	ordered(model: ITextModel, recursive = false): T[] {
		consoleObservableLogger.debug(`>>> Entering ordered(model=${model},recursive=${recursive})`);
		const result: T[] = [];
		this._orderedForEach(model, recursive, entry => result.push(entry.provider));
		consoleObservableLogger.debug(`<<< Exiting ordered(model=${model},recursive=${recursive})`);
		return result;
	}

	orderedGroups(model: ITextModel): T[][] {
		const result: T[][] = [];
		let lastBucket: T[];
		let lastBucketScore: number;

		this._orderedForEach(model, false, entry => {
			consoleObservableLogger.debug(`>>> Entering orderedGroups(model=${model})`);
			if (lastBucket && lastBucketScore === entry._score) {
				lastBucket.push(entry.provider);
			} else {
				lastBucketScore = entry._score;
				lastBucket = [entry.provider];
				result.push(lastBucket);
			consoleObservableLogger.debug(`<<< Exiting orderedGroups(model=${model})`);
			}
		});

		return result;
	}

	private _orderedForEach(model: ITextModel, recursive: boolean, callback: (provider: Entry<T>) => void): void {

		this._updateScores(model, recursive);

		for (const entry of this._entries) {
			if (entry._score > 0) {
				callback(entry);
			}
		}
	}

	private _lastCandidate: MatchCandidate | undefined;

	private _updateScores(model: ITextModel, recursive: boolean): void {

		const notebookInfo = this._notebookInfoResolver?.(model.uri);
		consoleObservableLogger.debug(`_updateScores(model=${model},recursive=${recursive}): notebookInfo → ${notebookInfo}`);

		// use the uri (scheme, pattern) of the notebook info iff we have one
		// otherwise it's the model's/document's uri
		const candidate = notebookInfo
			? new MatchCandidate(model.uri, model.getLanguageId(), notebookInfo.uri, notebookInfo.type, recursive)
			: new MatchCandidate(model.uri, model.getLanguageId(), undefined, undefined, recursive);

		if (this._lastCandidate?.equals(candidate)) {
			consoleObservableLogger.debug(`>>> Entering _updateScores(model=${model},recursive=${recursive})`);
			// nothing has changed
			consoleObservableLogger.debug(`<<< Exiting _updateScores(model=${model},recursive=${recursive})`);
			return;
		}

		this._lastCandidate = candidate;

		consoleObservableLogger.debug(`_updateScores(model=${model},recursive=${recursive}): this._lastCandidate → ${this._lastCandidate}`);
		for (const entry of this._entries) {
			entry._score = score(entry.selector, candidate.uri, candidate.languageId, shouldSynchronizeModel(model), candidate.notebookUri, candidate.notebookType);

			if (isExclusive(entry.selector) && entry._score > 0) {
				if (recursive) {
					entry._score = 0;
				} else {
					// support for one exclusive selector that overwrites
					// any other selector
					for (const entry of this._entries) {
						entry._score = 0;
					}
					entry._score = 1000;
					break;
				}
			}
		}

		// needs sorting
		this._entries.sort(LanguageFeatureRegistry._compareByScoreAndTime);
	}

	private static _compareByScoreAndTime(a: Entry<unknown>, b: Entry<unknown>): number {
		if (a._score < b._score) {
			consoleObservableLogger.debug(`>>> Entering _compareByScoreAndTime(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting _compareByScoreAndTime(a=${a},b=${b})`);
			return 1;
		} else if (a._score > b._score) {
			return -1;
		}

		// De-prioritize built-in providers
		if (isBuiltinSelector(a.selector) && !isBuiltinSelector(b.selector)) {
			return 1;
		} else if (!isBuiltinSelector(a.selector) && isBuiltinSelector(b.selector)) {
			consoleObservableLogger.debug(`<<< Exiting isBuiltinSelector(selector=${selector})`);
			return -1;
		}

		if (a._time < b._time) {
			return 1;
		} else if (a._time > b._time) {
			return -1;
		} else {
			return 0;
		}
	}
}

function isBuiltinSelector(selector: LanguageSelector): boolean {
	if (typeof selector === 'string') {
		return false;
	}

	if (Array.isArray(selector)) {
		return selector.some(isBuiltinSelector);
	}

	return Boolean((selector as LanguageFilter).isBuiltin);
}
