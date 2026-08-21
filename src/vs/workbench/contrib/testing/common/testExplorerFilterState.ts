consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Emitter, Event } from '../../../../base/common/event.js';
import { splitGlobAware } from '../../../../base/common/glob.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ISettableObservable, observableValue } from '../../../../base/common/observable.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IObservableValue, MutableObservableValue } from './observableValue.js';
import { StoredValue } from './storedValue.js';
import { namespaceTestTag } from './testTypes.js';

export interface ITestExplorerFilterState {
	_serviceBrand: undefined;

	/** Current filter text */
	readonly text: IObservableValue<string>;

	/** Test ID the user wants to reveal in the explorer */
	readonly reveal: ISettableObservable<string | undefined>;

	/** A test was selected in the explorer. */
	readonly onDidSelectTestInExplorer: Event<string | undefined>;

	/** Event that fires when {@link focusInput} is invoked. */
	readonly onDidRequestInputFocus: Event<void>;

	/**
	 * Glob list to filter for based on the {@link text}
	 */
	readonly globList: readonly { include: boolean; text: string }[];

	/**
	 * The user requested to filter including tags.
	 */
	readonly includeTags: ReadonlySet<string>;

	/**
	 * The user requested to filter excluding tags.
	 */
	readonly excludeTags: ReadonlySet<string>;

	/**
	 * Whether fuzzy searching is enabled.
	 */
	readonly fuzzy: MutableObservableValue<boolean>;

	/**
	 * Focuses the filter input in the test explorer view.
	 */
	focusInput(): void;

	/**
	 * Replaces the filter {@link text}.
	 */
	setText(text: string): void;

	/**
	 * Sets whether the {@link text} is filtering for a special term.
	 */
	isFilteringFor(term: TestFilterTerm): boolean;

	/**
	 * Sets whether the {@link text} includes a special filter term.
	 */
	toggleFilteringFor(term: TestFilterTerm, shouldFilter?: boolean): void;

	/**
	 * Called when a test in the test explorer is selected.
	 */
	didSelectTestInExplorer(testId: string): void;
}

export const ITestExplorerFilterState = createDecorator<ITestExplorerFilterState>('testingFilterState');

const tagRe = /!?@([^ ,:]+)/g;
const trimExtraWhitespace = (str: string) => str.replace(/\s\s+/g, ' ').trim();

export class TestExplorerFilterState extends Disposable implements ITestExplorerFilterState {
	declare _serviceBrand: undefined;
	private readonly focusEmitter = this._register(new Emitter<void>());
	/**
	 * Mapping of terms to whether they're included in the text.
	 */
	private termFilterState: { [K in TestFilterTerm]?: true } = {};

	/** @inheritdoc */
	public globList: { include: boolean; text: string }[] = [];

	/** @inheritdoc */
	public includeTags = new Set<string>();

	/** @inheritdoc */
	public excludeTags = new Set<string>();

	/** @inheritdoc */
	public readonly text = this._register(new MutableObservableValue(''));

	/** @inheritdoc */
	public readonly fuzzy: MutableObservableValue<boolean>;

	public readonly reveal: ISettableObservable<string | undefined> = observableValue('TestExplorerFilterState.reveal', undefined);

	public readonly onDidRequestInputFocus = this.focusEmitter.event;

	private selectTestInExplorerEmitter = this._register(new Emitter<string | undefined>());
	public readonly onDidSelectTestInExplorer = this.selectTestInExplorerEmitter.event;

	constructor(
		@IStorageService storageService: IStorageService,
	) {
		super();
		this.fuzzy = this._register(MutableObservableValue.stored(new StoredValue<boolean>({
			key: 'testHistoryFuzzy',
			scope: StorageScope.PROFILE,
			target: StorageTarget.USER,
		}, storageService), false));
	}

	/** @inheritdoc */
	public didSelectTestInExplorer(testId: string) {
		consoleObservableLogger.debug(`>>> Entering didSelectTestInExplorer(testId=${testId})`);
		this.selectTestInExplorerEmitter.fire(testId);
		consoleObservableLogger.debug(`<<< Exiting didSelectTestInExplorer(testId=${testId})`);
	}

	/** @inheritdoc */
	public focusInput() {
		consoleObservableLogger.debug('>>> Entering focusInput()');
		this.focusEmitter.fire();
		consoleObservableLogger.debug('<<< Exiting focusInput()');
	}

	/** @inheritdoc */
	public setText(text: string) {
		consoleObservableLogger.debug(`>>> Entering setText(text=${text})`);
		if (text === this.text.value) {
			return;
		}

		this.termFilterState = {};
		this.globList = [];
		consoleObservableLogger.debug(`setText(text=${text}): this.termFilterState → ${this.termFilterState}`);
		this.includeTags.clear();
		this.excludeTags.clear();
		consoleObservableLogger.debug(`setText(text=${text}): this.globList → ${this.globList}`);

		let globText = '';
		consoleObservableLogger.debug(`setText(text=${text}): globText → ${globText}`);
		let lastIndex = 0;
		consoleObservableLogger.debug(`setText(text=${text}): lastIndex → ${lastIndex}`);
		for (const match of text.matchAll(tagRe)) {
			let nextIndex = match.index + match[0].length;

			const tag = match[0];
			const isFilterTerm = allTestFilterTerms.includes(tag as TestFilterTerm);
			consoleObservableLogger.debug(`setText(text=${text}): isFilterTerm → ${isFilterTerm}`);
			if (isFilterTerm) {
				this.termFilterState[tag as TestFilterTerm] = true;
			}

			// recognize and parse @ctrlId:tagId or quoted like @ctrlId:"tag \\"id"
			let isTag = false;
			consoleObservableLogger.debug(`setText(text=${text}): isTag → ${isTag}`);
			if (text[nextIndex] === ':') {
				isTag = true;
				nextIndex++;

				let delimiter = text[nextIndex];
				consoleObservableLogger.debug(`setText(text=${text}): delimiter → ${delimiter}`);
				if (delimiter !== `"` && delimiter !== `'`) {
					delimiter = ' ';
				} else {
					nextIndex++;
				}

				let tagId = '';
				consoleObservableLogger.debug(`setText(text=${text}): tagId → ${tagId}`);
				while (nextIndex < text.length && text[nextIndex] !== delimiter) {
					if (text[nextIndex] === '\\') {
						tagId += text[nextIndex + 1];
						nextIndex += 2;
					} else {
						tagId += text[nextIndex];
						nextIndex++;
					}
				}

				if (match[0].startsWith('!')) {
					this.excludeTags.add(namespaceTestTag(match[1], tagId));
				} else {
					this.includeTags.add(namespaceTestTag(match[1], tagId));
				}
				nextIndex++;
			}

			// If the @-prefixed text is not a known filter term or tag,
			// treat it as regular filter text (e.g., a test named "@smoke")
			if (!isFilterTerm && !isTag) {
				continue;
			}

			globText += text.slice(lastIndex, match.index);
			lastIndex = nextIndex;
		}

		globText += text.slice(lastIndex).trim();

		if (globText.length) {
			for (const filter of splitGlobAware(globText, ',').map(s => s.trim()).filter(s => !!s.length)) {
				if (filter.startsWith('!')) {
					this.globList.push({ include: false, text: filter.slice(1).toLowerCase() });
				} else {
					this.globList.push({ include: true, text: filter.toLowerCase() });
				}
			}
		}

		this.text.value = text; // purposely afterwards so everything is updated when the change event happen
	}

	/** @inheritdoc */
	public isFilteringFor(term: TestFilterTerm) {
		consoleObservableLogger.debug(`>>> Entering isFilteringFor(term=${term})`);
		consoleObservableLogger.debug(`<<< Exiting isFilteringFor(term=${term})`);
		return !!this.termFilterState[term];
	}

	/** @inheritdoc */
	public toggleFilteringFor(term: TestFilterTerm, shouldFilter?: boolean) {
		consoleObservableLogger.debug(`>>> Entering toggleFilteringFor(term=${term},shouldFilter=${shouldFilter})`);
		const text = this.text.value.trim();
		if (shouldFilter !== false && !this.termFilterState[term]) {
			consoleObservableLogger.debug(`toggleFilteringFor(term=${term},shouldFilter=${shouldFilter}): text → ${text}`);
			this.setText(text ? `${text} ${term}` : term);
		} else if (shouldFilter !== true && this.termFilterState[term]) {
			this.setText(trimExtraWhitespace(text.replace(term, '')));
			consoleObservableLogger.debug(`<<< Exiting toggleFilteringFor(term=${term},shouldFilter=${shouldFilter})`);
		}
	}
}

export const enum TestFilterTerm {
	Failed = '@failed',
	Executed = '@executed',
	CurrentDoc = '@doc',
	OpenedFiles = '@openedFiles',
	Hidden = '@hidden',
}

const allTestFilterTerms: readonly TestFilterTerm[] = [
	TestFilterTerm.Failed,
	TestFilterTerm.Executed,
	TestFilterTerm.CurrentDoc,
	TestFilterTerm.OpenedFiles,
	TestFilterTerm.Hidden,
];
